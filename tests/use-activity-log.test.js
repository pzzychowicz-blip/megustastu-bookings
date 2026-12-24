// @vitest-environment happy-dom
// tests/use-activity-log.test.js — v19.3.0 (#14)
//
// The activity log's two halves that need Firebase, RUN on the real SDK and the
// restaurant's own rules (tests/CLAUDE.md, "The saving hooks are RUN"): who wrote a line is
// the server's word, and what is deleted from the log is said in it.

import { describe, it, expect, vi } from "vitest";
import { firebase } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import {
  CLEAR_BATCH, CRASH_READ_MS, FEED_PAGE, PRUNE_BATCH,
  clearActivityAndLog, logActivity, pruneActivity, readCrashes, redactGuest, useActivityFeed, useActivityLog,
} from "../src/hooks/useActivityLog.js";
import { emitActivity } from "../src/lib/activitySink.js";
import { PRUNE_AFTER_MS } from "../src/lib/activity.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const NOON = new Date(2027, 0, 15, 12, 0);
const DAY = 24 * 60 * 60 * 1000;
const b = bench(NOON);
const at = (days) => NOON.getTime() - days * DAY;
const line = (days, extra) => ({ at: at(days), uid: "u2", email: "ben@test", kind: "booking", text: "d" + days, ...extra });
const lines = (n, from, each = 1000) => Object.fromEntries(Array.from({ length: n }, (_, i) => ["k" + String(i).padStart(5, "0"), { ...line(0), at: from + i * each, text: "n" + i }]));
const stored = () => Object.values(b.server.read("activity") || {});
const as = (role) => b.server.seed({ roles: { u1: { email: "staff@test", role } } });
const feed = (args) => mountHook(useActivityFeed, { from: null, to: null, enabled: true, ...args });
const texts = (hook) => hook.now.rows.map((r) => r.text).join(" ");
// A call that asks the server: what it comes back with, once the clock has let it.
async function got(call, ms = 1000) {
  let r = "nothing yet";
  call.then((v) => { r = v; }, (e) => { r = "threw: " + e.message; });
  await pass(ms);
  return r;
}

describe("writing a line", () => {
  it("is signed by the person and dated by the server, whatever the tablet's clock says", async () => {
    b.server.skew = -3600000;
    await mountHook(useActivityLog);
    await happens(() => emitActivity([{ kind: "booking", text: "Ana booked", bookings: { a: true } }]));
    await pass(100);
    const [row] = stored();
    expect(row).toMatchObject({ kind: "booking", text: "Ana booked", uid: "u1", email: "staff@test", bookings: { a: true } });
    expect(Math.round((row.at - NOON.getTime()) / 1000)).toBe(-3600);
  });

  it("does nothing for nobody, and nothing after the app has closed", async () => {
    const was = firebase.auth.currentUser;
    firebase.auth.currentUser = null;
    logActivity([{ kind: "booking", text: "x" }]);
    firebase.auth.currentUser = was;
    const hook = await mountHook(useActivityLog);
    await hook.unmount();
    emitActivity([{ kind: "booking", text: "y" }]);
    await pass(100);
    expect(b.server.writes).toEqual([]);
  });

  it("a line the server refuses is only warned about", async () => {
    logActivity([{ kind: "nonsense", text: "x" }, { kind: "table", text: "blocked 7" }]);
    await pass(100);
    expect(stored().map((r) => r.text)).toEqual(["blocked 7"]);
    expect(b.warned.filter((w) => w.includes("refused by the server")).length).toBe(1);
  });
});

describe("reading the log", () => {
  it("is newest first, follows what is written, and stops when it is closed", async () => {
    b.server.seed({ activity: { a: line(2), c: line(0.1), b: line(1) } });
    const hook = await feed();
    expect([hook.now.loading, texts(hook)]).toEqual([true, ""]);
    await pass(100);
    expect([hook.now.loading, texts(hook), hook.now.hasMore]).toEqual([false, "d0.1 d1 d2", false]);
    await happens(() => logActivity([{ kind: "table", text: "now" }]));
    await pass(100);
    expect(texts(hook)).toBe("now d0.1 d1 d2");
    await hook.render({ enabled: false });
    await pass(100);
    expect([texts(hook), [...b.server.sockets].flatMap((s) => [...s.listens.keys()])]).toEqual(["", []]);
  });

  it("asks for the days shown and no others, and never shows the last days' lines under new ones", async () => {
    b.server.seed({ activity: { a: line(2), b: line(1), c: line(0) } });
    const hook = await feed({ from: at(1.5), to: at(0.5) });
    await pass(100);
    expect(texts(hook)).toBe("d1");
    await hook.render({ from: at(2.5), to: at(1.5) });
    expect([hook.now.loading, texts(hook)]).toEqual([true, ""]);
    await pass(100);
    expect(texts(hook)).toBe("d2");
  });

  it("a long log comes a page at a time, and the page before stays while the next is read", async () => {
    b.server.seed({ activity: lines(FEED_PAGE + 20, at(3)) });
    const hook = await feed();
    await pass(200);
    expect([hook.now.rows.length, hook.now.rows[0].text, hook.now.hasMore]).toEqual([FEED_PAGE, "n" + (FEED_PAGE + 19), true]);
    await hook.run((h) => h.loadOlder());
    expect([hook.now.loadingMore, hook.now.rows.length]).toEqual([true, FEED_PAGE]);
    await pass(200);
    expect([hook.now.loadingMore, hook.now.rows.length, hook.now.hasMore]).toEqual([false, FEED_PAGE + 20, false]);
  });

  it("the crashes are the crashes, and a read nobody answers says so", async () => {
    b.server.seed({ activity: { a: line(2), b: line(1, { kind: "crash", text: "boom" }) } });
    expect((await got(readCrashes())).map((r) => r.text)).toEqual(["boom"]);
    b.server.latency = 60000;
    expect(await got(readCrashes(), CRASH_READ_MS + 100)).toBe("threw: the crash read timed out");
  });
});

describe("deleting from the log", () => {
  it("the yearly prune takes what is over a year old, a batch at a time, and nothing newer", async () => {
    as("admin");
    const year = NOON.getTime() - PRUNE_AFTER_MS;
    b.server.seed({ activity: { ...lines(PRUNE_BATCH + 5, year - 10 * DAY), new: line(364) } });
    expect(await got(pruneActivity())).toBe(PRUNE_BATCH);
    expect(stored().length).toBe(6);
    expect(await got(pruneActivity())).toBe(5);
    expect(await got(pruneActivity())).toBe(0);
    expect(stored().map((r) => r.text)).toEqual(["d364"]);
  });

  it("a prune by staff takes nothing and says it took nothing", async () => {
    as("staff");
    b.server.seed({ activity: { old: line(400) } });
    expect([await got(pruneActivity()), stored().length]).toEqual([0, 1]);
  });

  it("clearing a range takes all of it, only it, and says so in the log", async () => {
    as("admin");
    b.server.seed({ activity: { ...lines(CLEAR_BATCH * 2 + 3, at(3)), before: line(4), after: line(1) } });
    await mountHook(useActivityLog);
    const hook = await feed();
    await pass(200);
    expect(await got(clearActivityAndLog(at(3), at(2), "2027-01-12", "2027-01-13"), 3000)).toEqual({ removed: CLEAR_BATCH * 2 + 3, refused: false, truncated: false });
    expect(stored().length).toBe(3);
    // The open log has what is left, the line about it first.
    expect(hook.now.rows.map((r) => r.kind + " " + r.email)).toEqual(["data staff@test", "booking ben@test", "booking ben@test"]);
    expect(hook.now.rows[0].text).toContain(String(CLEAR_BATCH * 2 + 3));
  });

  it("a clear the server refuses is told apart from an empty one, and neither is logged", async () => {
    as("manager");
    b.server.seed({ activity: { a: line(3) } });
    await mountHook(useActivityLog);
    expect(await got(clearActivityAndLog(at(4), at(2), "x", "y"))).toEqual({ removed: 0, refused: true, truncated: false });
    expect(await got(clearActivityAndLog(at(9), at(8), "x", "y"))).toEqual({ removed: 0, refused: false, truncated: false });
    expect(stored().map((r) => r.text)).toEqual(["d3"]);
  });

  it("a deleted customer's name goes from every line about them, and the lines stay", async () => {
    const about = (key, name) => ({ guestKey: key, subject: { name, date: "2027-01-10" } });
    b.server.seed({ activity: { a: line(2, about("p:1", "Ana")), b: line(1, about("p:1", "Ana Puig")), c: line(0, about("p:2", "Ben")) } });
    redactGuest(["p:1", null]);
    await pass(200);
    expect(stored().map((r) => r.subject.name + " " + r.subject.date)).toEqual(["Data removed 2027-01-10", "Data removed 2027-01-10", "Ben 2027-01-10"]);
  });
});
