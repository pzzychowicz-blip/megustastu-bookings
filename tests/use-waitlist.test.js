// @vitest-environment happy-dom
// tests/use-waitlist.test.js — v19.3.0 (#14)
//
// `useWaitlist` RUN on the real Firebase SDK and the restaurant's own rules
// (tests/CLAUDE.md, "The saving hooks are RUN").

import { describe, it, expect, vi } from "vitest";
import { bench, mountHook, pass } from "./hook-rig.js";
import { useWaitlist } from "../src/hooks/useWaitlist.js";
import { unsentState } from "../src/lib/outbox-store.js";
import { NOT_LOADED_TEXT } from "../src/lib/dbError.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const b = bench(new Date(2027, 0, 15, 18, 0));
const TODAY = "2027-01-15";
const party = (id, extra) => ({ id, name: id, phone: "", size: 2, date: TODAY, prefTime: null, notes: "", createdAt: 5, status: "waiting", ...extra });

const warn = vi.fn();
const mount = (how) => mountHook(useWaitlist, { setWriteWarning: warn }, how);
async function start(list, how) {
  warn.mockClear();
  if (list) b.server.seed({ waitlist: list, waitlistRev: 3 });
  const hook = await mount(how);
  await pass(100);
  return hook;
}
const names = (hook) => hook.now.waitlist.map((w) => w.name);
const stored = () => Object.values(b.server.read("waitlist") || {}).map((w) => w.name);
const mine = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => w.ok);

describe("the waitlist", () => {
  it("takes a party, and leaves out what was not said about it", async () => {
    const hook = await start();
    const entry = await hook.run((h) => h.addToWaitlist({ name: "Ana", size: "4", date: TODAY, tags: [], preference: "auto" }));
    expect([entry.size, "tags" in entry, "preference" in entry]).toEqual([4, false, false]);
    expect(names(hook)).toEqual(["Ana"]);
    await pass(100);
    expect([stored(), b.server.read("waitlistRev"), b.logged.length]).toEqual([["Ana"], 1, 1]);
  });

  it("holds a party once on the dev server too, where React does everything twice", async () => {
    // What was stored twice in v16.0.0, from a write made inside a state updater.
    const hook = await start([party("Ana")], { strict: true });
    await hook.run((h) => h.addToWaitlist({ name: "Ben", date: TODAY }));
    await pass(100);
    expect([names(hook), stored(), mine()]).toEqual([["Ana", "Ben"], ["Ana", "Ben"], [true]]);
  });

  it("keeps two parties added in one go", async () => {
    const hook = await start([party("Ana")]);
    await hook.run((h) => { h.addToWaitlist({ name: "Ben", date: TODAY }); h.addToWaitlist({ name: "Cleo", date: TODAY }); });
    await pass(100);
    expect([stored(), mine(), b.server.read("waitlistRev")]).toEqual([["Ana", "Ben", "Cleo"], [true, true], 5]);
  });

  it("gives up the last party", async () => {
    const hook = await start([party("Ana")]);
    await hook.run((h) => h.removeFromWaitlist("Ana"));
    await pass(100);
    expect([names(hook), stored(), warn.mock.calls]).toEqual([[], [], []]);
  });

  // v19.3.0 (#1): it kept the first and said the second had to be made again, so a party
  // taken offline was gone with nobody's name said.
  it("changed on two devices at once keeps both devices' parties", async () => {
    const hook = await start([party("Ana")]);
    b.server.latency = 500;
    b.server.device("u2").replace("waitlist", [party("Ana"), party("Ben")]);
    await hook.run((h) => h.addToWaitlist({ name: "Cleo", date: TODAY }));
    expect(names(hook)).toEqual(["Ana", "Cleo"]);
    await pass(5000);
    expect([names(hook), stored(), mine()]).toEqual([["Ana", "Ben", "Cleo"], ["Ana", "Ben", "Cleo"], [false, true]]);
    expect([warn.mock.calls, b.logged.length, unsentState("u1").n]).toEqual([[], 1, 0]);
  });

  it("several refused at once all find their place", async () => {
    const hook = await start([party("Ana")]);
    b.server.latency = 500;
    b.server.device("u2").replace("waitlist", [party("Ben")]);
    await hook.run((h) => { h.addToWaitlist({ name: "Cleo", date: TODAY }); h.addToWaitlist({ name: "Dan", date: TODAY }); h.removeFromWaitlist("Ana"); });
    await pass(8000);
    expect([stored().sort(), warn.mock.calls, unsentState("u1").n]).toEqual([["Ben", "Cleo", "Dan"], [], 0]);
  });

  it("is said, and given up, when the server goes on refusing", async () => {
    const hook = await start([party("Ana")]);
    b.server.refuse = () => true;
    await hook.run((h) => h.addToWaitlist({ name: "Cleo", date: TODAY }));
    await pass(8000);
    expect([names(hook), mine()]).toEqual([["Ana"], [false, false, false, false]]);
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/redo the change/)]]);
    expect(unsentState("u1").n).toBe(0);
  });

  it("cannot be touched before it has been read", async () => {
    b.server.seed({ waitlist: [party("Ana")], waitlistRev: 3 });
    warn.mockClear();
    const hook = await mount();
    await hook.run((h) => h.addToWaitlist({ name: "Ben", date: TODAY }));
    expect(warn.mock.calls).toEqual([[NOT_LOADED_TEXT]]);
    await pass(100);
    expect([names(hook), stored(), mine()]).toEqual([["Ana"], ["Ana"], []]);
  });

  it("drops the parties of days gone by, by itself and in silence", async () => {
    const hook = await start([party("Old", { date: "2027-01-14" }), party("Ana"), party("Later", { date: "2027-01-16" })]);
    // The list is heard a moment before its number, so the first try is refused.
    expect([names(hook), stored(), mine(), warn.mock.calls]).toEqual([["Ana", "Later"], ["Ana", "Later"], [false, true], []]);
    expect(b.logged.every((e) => e.auto === true)).toBe(true);
  });
});

describe("a party that is being booked", () => {
  it("is not shown and stays stored, until it is removed or let go", async () => {
    const hook = await start([party("Ana"), party("Ben")]);
    await hook.run((h) => h.holdEntry("Ana"));
    await pass(100);
    expect([names(hook), stored(), mine()]).toEqual([["Ben"], ["Ana", "Ben"], []]);
    // Another party added meanwhile must not take the held one with it.
    await hook.run((h) => h.addToWaitlist({ name: "Cleo", date: TODAY }));
    await pass(100);
    expect(stored()).toEqual(["Ana", "Ben", "Cleo"]);
    await hook.run((h) => h.releaseEntry("Ana"));
    expect(names(hook)).toEqual(["Ana", "Ben", "Cleo"]);
  });
});
