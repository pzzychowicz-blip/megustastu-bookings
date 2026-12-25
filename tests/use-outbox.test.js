// @vitest-environment happy-dom
// tests/use-outbox.test.js — v19.3.0 (#1)
//
// Nothing made offline is lost: the saving hooks and `useOutbox` RUN together, as App
// mounts them, with the app closed and opened again in between (`closeApp`: every hook and
// the SDK's memory gone, the device's own storage kept).

import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, closeApp, happens, mountHook, pass } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { useWaitlist } from "../src/hooks/useWaitlist.js";
import { useVouchers } from "../src/hooks/useVouchers.js";
import { useOutbox } from "../src/hooks/useOutbox.js";
import { toldSentences } from "../src/lib/outbox.js";
import { claimUnsent, forgetAllUnsent, keepUnsent, resetUnsent, unsentState } from "../src/lib/outbox-store.js";
import { histEntry } from "../src/lib/booking-logic.js";
import { SCHEMA, setStoredSchema, resetSchemaGate } from "../src/lib/schema.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const b = bench(new Date(2027, 0, 15, 18, 0));
const TODAY = "2027-01-15";
const seed = () => b.server.seed({
  bookings: { a: booking("a", { updatedAt: 100, baseUpdatedAt: 0 }), b: booking("b", { name: "Ben", time: "21:00", updatedAt: 100, baseUpdatedAt: 0 }) },
  vouchers: { ABCD2345: { code: "ABCD2345", value: 50, remaining: 50, status: "open", origin: "manual", updatedAt: 100, baseUpdatedAt: 0 } },
});

// The savers and the outbox, wired as App does.
let did = [];
function useApp({ uid = "u1" }) {
  const P = usePersistence({ autoOptimizer: false, today: "2027-01-15", nowMins: 18 * 60 });
  const warn = P.setWriteWarning;
  const W = useWaitlist({ setWriteWarning: warn });
  const V = useVouchers({ setWriteWarning: warn, userEmail: "staff@test", currency: "€" });
  const O = useOutbox({ uid, connected: P.isOnline && P.hasConnected, act: {
    ready: () => P.firstLoadCount.current !== null && P.blocksLoaded.current && W.waitlistLoaded.current && V.vouchersLoaded.current,
    saveBookings: P.saveBookings, saveVouchers: V.saveVouchers, saveWaitlist: W.saveWaitlist, saveBlocks: P.saveBlocks,
    skipDay: (s) => did.push("skip " + s.ruleId + " " + s.date),
    hold: (a) => did.push("hold " + (a.waitlist || "nobody")),
    drop: (a) => did.push("drop " + a.waitlist),
    follow: (a, moved) => did.push("follow " + JSON.stringify(a) + (moved ? " " + moved.before.time + ">" + moved.after.time : "")),
    say: (told) => { const s = toldSentences(told, { me: "staff@test", roles: [] }); if (s.length) warn(s.join(" ")); },
  } });
  return { P, W, V, O };
}
async function open(args) {
  setStoredSchema(SCHEMA);   // `useSchemaGate`'s, in the app
  const hook = await mountHook(useApp, args || {});
  await pass(2500);
  return hook;
}
async function offline() {
  did = [];
  seed();
  const hook = await open();
  await happens(() => wifiOff(b.server));
  await pass(200);
  return hook;
}
async function reopened(args) {
  await closeApp(b.server);
  b.server.comeBack();
  return open(args);
}
const stored = (path) => b.server.read(path);
const waiting = () => unsentState("u1").n;
const onDevice = () => Object.keys(localStorage).filter((k) => k.startsWith("mgt-unsent:")).length;
const add = (id, o) => (prev) => prev.concat([booking(id, { name: "Cleo", time: "19:00", tables: ["5"], history: [histEntry("created")], ...o })]);
const change = (id, o, action = "changed") => { const line = histEntry(action); return (prev) => prev.map((x) => (x.id === id ? { ...x, ...o, history: x.history.concat([line]) } : x)); };

describe("the app closed before the connection came back", () => {
  it("a new booking arrives when it is opened again, once, with what its landing sets off", async () => {
    const hook = await offline();
    const report = { subject: "c", after: { id: "c", waitlist: "w1" }, onLanded: () => did.push("landed here") };
    expect(await hook.run((h) => h.P.saveBookings(add("c"), false, report))).toBe(true);
    expect([waiting(), onDevice(), stored("bookings/c") || null]).toEqual([1, 1, null]);
    const again = await reopened();
    expect(stored("bookings/c")).toMatchObject({ name: "Cleo", time: "19:00", tables: { 0: "5" } });
    expect(again.now.P.bookings.map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect([waiting(), onDevice(), again.now.P.writeWarning]).toEqual([0, 0, null]);
    expect(did).toEqual(["hold w1", 'follow {"id":"c","waitlist":"w1"}']);
    expect(again.now.O.sent).toBe(1);
    await pass(5000);
    expect([again.now.O.sent, b.server.writes.filter((w) => w.paths.includes("bookings/c")).length]).toEqual([0, 1]);
  });

  it("a day's work arrives in the order it was made: a booking, its change, its table, a delete", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings(add("c"), false, { subject: "c" }));
    await hook.run((h) => h.P.saveBookings(change("c", { size: 6 }), false, { subject: "c" }));
    await hook.run((h) => h.P.saveBookings(change("a", { tables: ["7"], time: "20:30", scheduledTime: "20:30" }), false, { subject: "a", after: { moved: true } }));
    await hook.run((h) => h.P.saveBookings((prev) => prev.filter((x) => x.id !== "b"), false, { skip: { ruleId: "r1", date: TODAY } }));
    expect(waiting()).toBe(4);
    const again = await reopened();
    expect([stored("bookings/c").size, stored("bookings/a").time, stored("bookings/b") || null]).toEqual([6, "20:30", null]);
    expect(did).toEqual(["hold nobody", "skip r1 " + TODAY, 'follow {"moved":true} 20:00>20:30']);
    expect([waiting(), again.now.O.sent, again.now.P.writeWarning]).toEqual([0, 4, null]);
  });

  it("an edit meets what another device did to the same booking, and says what stayed", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6, notes: "window" }), false, { subject: "a" }));
    b.server.device("u2").change("bookings", "a", { size: 3, status: "seated" });
    const again = await reopened();
    expect(stored("bookings/a")).toMatchObject({ size: 3, status: "seated", notes: "window" });
    expect(again.now.P.writeWarning).toBe("Ana, 20:00: guests stayed 3, because another device changed it too. Your 6 was not saved.");
    expect(waiting()).toBe(0);
  });

  it("a waitlist party, a table block and a redeemed voucher arrive too", async () => {
    const hook = await offline();
    await hook.run((h) => h.W.addToWaitlist({ name: "Dan", date: TODAY }));
    await hook.run((h) => h.P.saveBlocks((prev) => prev.concat([{ id: "x", tableId: "7", date: TODAY, from: "18:00", to: "20:00" }])));
    await hook.run((h) => h.V.redeemVoucher("ABCD2345", "a", 20));
    expect(waiting()).toBe(3);
    b.server.device("u2").replace("waitlist", [{ id: "w9", name: "Eva", date: TODAY }]);
    await reopened();
    expect(Object.values(stored("waitlist")).map((w) => w.name)).toEqual(["Eva", "Dan"]);
    expect([Object.values(stored("tableBlocks")).length, stored("vouchers/ABCD2345").remaining, waiting()]).toEqual([1, 30, 0]);
  });

  it("opened with still no connection, everything stays, and goes when it returns", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings(add("c"), false, { subject: "c" }));
    await closeApp(b.server);
    const again = await open();
    expect([again.now.O.unsent.n, again.now.P.hasConnected, again.now.P.bookingsReady]).toEqual([1, false, false]);
    await pass(20000);
    expect(again.now.O.slow).toBe(true);
    await happens(() => wifiOn(b.server));
    // The SDK spaces its tries by chance: nearly always within 20 seconds.
    for (let waited = 0; waited < 120 && waiting(); waited++) await pass(1000);
    await pass(100);
    expect([stored("bookings/c").name, waiting(), again.now.O.slow]).toEqual(["Cleo", 0, false]);
  });

  it("the server had it and only the answer was lost: nothing goes twice", async () => {
    seed();
    did = [];
    const hook = await open();
    b.server.latency = 3000;
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a", after: { moved: true } }));
    await pass(3500);                       // taken, and the answer still on its way
    expect([stored("bookings/a").size, waiting()]).toEqual([6, 1]);
    await closeApp(b.server);
    b.server.latency = 10;
    await open();
    expect([waiting(), b.server.writes.length, stored("bookings/a").history ? Object.keys(stored("bookings/a").history).length : 0]).toEqual([0, 1, 1]);
    expect(did.at(-1)).toMatch(/^follow/);
  });
});

describe("without closing the app", () => {
  it("counts a tap once however much it wrote, and says how many went", async () => {
    const hook = await offline();
    await hook.run((h) => { h.P.saveBookings(change("a", { status: "completed" }), false, { subject: "a" }); h.V.redeemVoucher("ABCD2345", "a", 20); });
    await hook.run((h) => h.P.saveBookings(change("b", { size: 4 }), false, { subject: "b" }));
    expect([hook.now.O.unsent.n, hook.now.O.unsent.late, onDevice()]).toEqual([2, 2, 3]);
    await happens(() => wifiOn(b.server));
    await pass(1500);
    expect([hook.now.O.unsent.n, hook.now.O.sent, onDevice()]).toEqual([0, 2, 0]);
  });
  it("an ordinary save says nothing of the kind", async () => {
    seed();
    const hook = await open();
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a" }));
    await pass(1000);
    expect([stored("bookings/a").size, hook.now.O.sent, hook.now.O.slow, onDevice()]).toEqual([6, 0, false, 0]);
  });
  it("Discard takes it off the device, and so does Log out", async () => {
    seed();
    const hook = await open();
    b.server.refuse = () => true;
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a" }));
    await pass(5000);
    expect([hook.now.P.parkedWrites, hook.now.O.unsent.n, hook.now.O.unsent.stuck, onDevice()]).toEqual([["Ana, 20:00"], 1, 1, 1]);
    await hook.run((h) => h.P.discardParked());
    expect([hook.now.O.unsent.n, onDevice()]).toEqual([0, 0]);
    await hook.run((h) => h.P.saveBookings(change("a", { size: 7 }), false, { subject: "a" }));
    await happens(() => forgetAllUnsent("u1"));
    await pass(5000);
    expect([hook.now.O.unsent.n, onDevice()]).toEqual([0, 0]);
  });
  it("what this device cannot keep makes the browser ask before the page goes", async () => {
    const hook = await offline();
    const asks = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a" }));
    expect(asks()).toBe(false);
    await hook.run((h) => h.P.saveBookings(change("b", { size: 6 }), false, { keep: false }));
    expect([hook.now.O.unsent.loose, onDevice(), asks()]).toEqual([1, 1, true]);
    await happens(() => wifiOn(b.server));
    await pass(1500);
    expect([hook.now.O.unsent.loose, asks()]).toEqual([0, false]);
  });
  it("a write the app makes by itself is kept only on top of one that is waiting", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings((prev) => prev.map((x) => (x.id === "b" ? { ...x, duration: 120 } : x)), true));
    expect(onDevice()).toBe(0);
    await hook.run((h) => h.P.saveBookings(change("a", { status: "seated" }), false, { subject: "a" }));
    await hook.run((h) => h.P.saveBookings((prev) => prev.map((x) => (x.id === "a" ? { ...x, tables: ["8"] } : x)), true));
    await hook.run((h) => h.P.saveBookings(change("a", { notes: "window" }), false, { subject: "a" }));
    expect([onDevice(), waiting()]).toEqual([3, 2]);
    await reopened();
    expect(stored("bookings/a")).toMatchObject({ status: "seated", notes: "window", tables: { 0: "8" } });
  });
});

describe("whose it is", () => {
  it("is sent by the person who made it, and the next one is told", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings(add("c"), false, { subject: "c" }));
    const ben = await reopened({ uid: "u2" });
    expect([stored("bookings/c") || null, ben.now.O.unsent.n, ben.now.O.unsent.others]).toEqual([null, 0, [{ uid: "u1", by: "staff@test", n: 1 }]]);
    await ben.run((h) => h.P.saveBookings(change("a", { size: 4 }), false, { subject: "a" }));
    await pass(500);
    expect((await claimUnsent("u2")).length, "what somebody else left is not taken").toBe(0);
    await ben.unmount();
    await open();
    expect([stored("bookings/c").name, onDevice()]).toEqual(["Cleo", 0]);
  });
  it("kept by an older version of the app, it waits for a person", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings(add("c"), false, { subject: "c" }));
    const k = Object.keys(localStorage).find((x) => x.startsWith("mgt-unsent:"));
    localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k)), schema: SCHEMA - 1 }));
    const again = await reopened();
    expect([again.now.O.olderLabels, stored("bookings/c") || null]).toEqual([["Cleo, 19:00"], null]);
    await again.run((h) => h.O.sendOlder());
    await pass(1000);
    expect([again.now.O.olderLabels, stored("bookings/c").name, onDevice()]).toEqual([[], "Cleo", 0]);
  });
  it("is not sent by a build the database has gone ahead of, and is not lost either", async () => {
    const hook = await offline();
    await hook.run((h) => h.P.saveBookings(add("c"), false, { subject: "c" }));
    await closeApp(b.server);
    b.server.comeBack();
    const again = await mountHook(useApp, {});
    setStoredSchema(SCHEMA + 1);
    await pass(5000);
    expect([stored("bookings/c") || null, again.now.O.unsent.n, onDevice()]).toEqual([null, 1, 1]);
    resetSchemaGate();
  });
});

// Two windows of the app on one device: each holds a lock for as long as it lives.
describe("two windows", () => {
  const held = new Set();
  const locks = {
    request: async (name, fn) => { held.add(name); const r = fn(); if (name.startsWith("mgt-window:")) return new Promise(() => {}); const v = await r; held.delete(name); return v; },
    query: async () => ({ held: [...held].map((name) => ({ name })) }),
  };
  it("each says what it sent itself: the other's change is not waited for once that has gone", async () => {
    const hook = await offline();
    const there = (value) => happens(() => {
      if (value) localStorage.setItem("mgt-unsent:zz", value); else localStorage.removeItem("mgt-unsent:zz");
      window.dispatchEvent(new StorageEvent("storage", { key: "mgt-unsent:zz", newValue: value }));
    });
    await there(JSON.stringify({ id: "zz", uid: "u1", by: "staff@test", win: "other", tap: "other1", at: 1, schema: SCHEMA, node: "waitlist", rows: [{ id: "w", base: null, mine: { id: "w" } }] }));
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a" }));
    expect([hook.now.O.unsent.n, hook.now.O.unsent.late]).toEqual([2, 2]);
    await there(null);
    expect([hook.now.O.unsent.n, hook.now.O.unsent.late]).toEqual([1, 1]);
    await happens(() => wifiOn(b.server));
    await pass(1500);
    expect([stored("bookings/a").size, hook.now.O.sent, hook.now.O.unsent.late]).toEqual([6, 1, 0]);
  });
  // It looks for what was left behind just as the other window takes its own off: by the time
  // the browser says so, this one no longer knew it, and waited for it for good.
  it("…also when this one looks between the two", async () => {
    const hook = await offline();
    const entry = JSON.stringify({ id: "zz", uid: "u1", by: "staff@test", win: "other", tap: "other1", at: 1, schema: SCHEMA, node: "waitlist", rows: [{ id: "w", base: null, mine: { id: "w" } }] });
    const said = (value) => window.dispatchEvent(new StorageEvent("storage", { key: "mgt-unsent:zz", newValue: value }));
    await happens(() => { localStorage.setItem("mgt-unsent:zz", entry); said(entry); });
    expect(hook.now.O.unsent.late).toBe(1);
    localStorage.removeItem("mgt-unsent:zz");
    await claimUnsent("u1");
    await happens(() => said(null));
    expect([hook.now.O.unsent.n, hook.now.O.unsent.late]).toEqual([0, 0]);
  });
  it("one leaves alone what the other is seeing through, and takes it over when that has gone", async () => {
    vi.stubGlobal("navigator", { ...navigator, locks });
    try {
      const id = keepUnsent({ node: "bookings", rows: [{ id: "a", base: null, mine: { id: "a" } }], label: "Ana" });
      const mine = JSON.parse(localStorage.getItem("mgt-unsent:" + id)).win;
      resetUnsent();
      // The other window's: the same entry under another name, whose lock is held.
      localStorage.setItem("mgt-unsent:" + id, JSON.stringify({ ...JSON.parse(localStorage.getItem("mgt-unsent:" + id)), win: "other" }));
      held.add("mgt-window:other");
      expect([mine === "other", await claimUnsent("u1")]).toEqual([false, []]);
      held.delete("mgt-window:other");
      expect((await claimUnsent("u1")).map((e) => e.label)).toEqual(["Ana"]);
      expect(await claimUnsent("u1"), "and only once").toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("a device that will not store anything", () => {
  it("counts a change that is waiting its turn, until it is sent or given up", async () => {
    const hook = await offline();
    const loose = () => hook.now.O.unsent.loose;
    vi.setSystemTime(Date.now() + 5 * 60 * 1000);   // asleep: a change waits for fresh data first
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a", keep: false }));
    expect([hook.now.P.bookings.find((x) => x.id === "a").size, loose()]).toEqual([6, 1]);
    b.server.refuse = () => true;
    await happens(() => wifiOn(b.server));
    await pass(20000);
    expect([hook.now.P.parkedWrites.length, loose()], "it waits for a person").toEqual([1, 1]);
    await hook.run((h) => h.P.discardParked());
    expect([hook.now.P.parkedWrites.length, loose()]).toEqual([0, 0]);

    await hook.run((h) => h.P.saveBookings(change("a", { size: 8 }), false, { subject: "a", keep: false }));
    await pass(20000);
    b.server.refuse = null;
    await hook.run((h) => h.P.retryParked());
    await pass(5000);
    expect([stored("bookings/a").size, hook.now.P.parkedWrites.length, loose()]).toEqual([8, 0, 0]);
  });
  it("still saves, and asks before the page goes", async () => {
    const hook = await offline();
    vi.stubGlobal("localStorage", { length: 0, key: () => null, getItem: () => null, removeItem() {}, clear() {}, setItem() { throw new Error("QuotaExceededError"); } });
    await hook.run((h) => h.P.saveBookings(change("a", { size: 6 }), false, { subject: "a" }));
    expect([hook.now.O.unsent.n, hook.now.O.unsent.loose]).toEqual([0, 1]);
    vi.unstubAllGlobals();
    await happens(() => wifiOn(b.server));
    await pass(1500);
    expect([stored("bookings/a").size, hook.now.O.unsent.loose]).toEqual([6, 0]);
  });
});
