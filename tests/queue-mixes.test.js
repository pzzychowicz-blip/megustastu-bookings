// @vitest-environment happy-dom
// tests/queue-mixes.test.js — v19.3.1
//
// The changes that wait, under random mixes: taps on this tablet, the wifi going and coming
// back, two minutes of sleep, and another device working on the same five parties. Every
// fault the queue has had needed three or four of those in one order, which nobody writes a
// case for (v19.3.0's commit 77, v19.3.1's commit 3).
//
// A mix is made from its number, so it is the same mix every time. More of them:
//   MIXES=5000 npx vitest run tests/queue-mixes.test.js
//   MIXES=1 FROM=1234 npx vitest run tests/queue-mixes.test.js      that one alone
// Split a large number over processes: one long run slows down as it goes.
import { describe, expect, it, vi } from "vitest";
import process from "node:process";
import { wifiOff, wifiOn } from "./memory-db.js";
import { MemorySocket } from "./memory-server.js";
import { bench, happens, mountHook, pass, sleep } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { hasUnsent, owesServer } from "../src/lib/outbox-store.js";
import { deleteRefusal, statusRefusal } from "../src/lib/outbox.js";
import { removesEveryText } from "../src/lib/dbError.js";
import { planDrop, planRetime } from "../src/lib/drop-plan.js";
import { planAssign } from "../src/lib/manual-assign.js";
import { movedRefusal, goneRefusal, applyEdit } from "../src/lib/booking-save.js";
import { draftFromBooking } from "../src/lib/booking-fields.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const FROM = Number(process.env.FROM || 0), MIXES = Number(process.env.MIXES || 150);
const FRI = "2027-01-15", SIX = 18 * 60;
const NAMES = { a: "Ana", b: "Ben", c: "Cleo", d: "Dina", e: "Emil" };
const b = bench(new Date(2027, 0, 15, 18, 0));
const row = (id, extra) => booking(id, { name: NAMES[id], updatedAt: 100, baseUpdatedAt: 0, ...extra });
const plain = (x) => ({ ...x, tables: Object.values(x.tables || {}), history: Object.values(x.history || {}) });
const alike = (x, y) => JSON.stringify(x) === JSON.stringify(y);

// The same numbers for the same mix (mulberry32).
function dice(seed) {
  let a = Math.imul(seed + 1, 2654435761) | 0;
  const next = () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { chance: next, pick: (xs) => xs[Math.floor(next() * xs.length)] };
}

// ── One tap, as App hands it to the save ─────────────────────────────────────
// → [transform, report], or null where the app would refuse it or not offer it. A note says
// what is in it and not what to add, so that one sent twice is still in once.
const TAPS = ["drop", "drop", "assign", "retime", "note", "note", "note", "seat", "complete", "form", "delete", "delete"];
function tapOf(kind, p, list, table, n) {
  const id = p.id, live = p.status === "confirmed", seated = p.status === "seated";
  const ctx = { id, liveBookings: list, bookings: list, viewDate: FRI, nowMins: SIX, today: FRI, tableBlocks: [], autoOptimizer: false, user: "staff@x" };
  const move = (plan) => (plan && plan.transform ? [plan.transform, { subject: id, replayRefusal: movedRefusal(id, list, plan.transform) }] : null);
  const change = (fields) => (prev) => prev.map((x) => (x.id === id ? { ...x, ...fields(x) } : x));
  const status = (to) => [change(() => ({ status: to })), { subject: id, replayRefusal: statusRefusal(id, list, to, {}) }];
  switch (kind) {
    case "drop": return live || seated ? move(planDrop({ ...ctx, targetId: table })) : null;
    case "retime": return live ? move(planRetime({ ...ctx, targetId: null, time: n % 2 ? "21:00" : "19:30" })) : null;
    case "assign": {
      const there = list.filter((x) => x.id !== id && ["confirmed", "seated"].includes(x.status) && x.tables.includes(table));
      if (!live || there.some((x) => x.status === "seated")) return null;
      return move(planAssign({ ...ctx, bookingId: id, tables: [table], locked: true, affected: there.map((x) => ({ id: x.id, tables: [table] })) }));
    }
    case "seat": return live ? status("seated") : null;
    case "complete": return seated ? status("completed") : null;
    case "note": return [change((x) => ({ notes: (x.notes || "").includes("n" + n + ".") ? x.notes : (x.notes || "") + "n" + n + "." })), { subject: id, replayRefusal: goneRefusal(id, list) }];
    case "delete": return [(prev) => prev.filter((x) => x.id !== id), { subject: id, replayRefusal: deleteRefusal(id, list) }];
    default: {
      const plan = live ? applyEdit({ id, draft: { ...draftFromBooking(p), manualTables: [table] }, list, live: list, blocks: [], swap: null, autoOptimizer: false, today: FRI, nowMins: SIX, phonePrefix: "", getUser: () => "staff@x", tagList: null }) : {};
      return plan.next ? [plan.next, { subject: id, replayRefusal: plan.replayRefusal }] : null;
    }
  }
}

// When a delete first left this device: the server takes any, so a change it already had by
// then, with time to arrive here, must not be under one.
const left = {};
const send = MemorySocket.prototype.send;
MemorySocket.prototype.send = function (text) {
  const m = /"a":"m"/.test(text) && JSON.parse(text).d.b;
  if (m && /^\/?bookings$/.test(m.p)) for (const id of Object.keys(m.d)) if (m.d[id] === null) left[id] ??= Date.now();
  return send.call(this, text);
};

// ── One mix ──────────────────────────────────────────────────────────────────
async function mix(seed) {
  const { chance, pick } = dice(seed), log = [], wrong = [];
  Object.keys(left).forEach((id) => { delete left[id]; });
  b.server.latency = pick([5, 10, 60, 300]);
  b.server.gap = pick([1, 3, 20]);
  b.server.seed({ bookings: Object.fromEntries(Object.keys(NAMES).map((id, i) => [id, row(id, { tables: [String(i + 1)] })])) });
  const hook = await mountHook(usePersistence, { autoOptimizer: false, today: FRI, nowMins: SIX });
  await pass(2000);
  const stored = () => Object.values(b.server.read("bookings") || {}).map(plain);
  const tap = (of) => hook.run((h) => h.saveBookings(of[0], false, of[1]));

  const notes = [], deposits = {}, deleted = {};
  // What the other device did that this screen does not show yet: {id: {field: {value, at}}}.
  const unheard = {};
  const hear = () => hook.now.bookings.forEach((x) => Object.keys(unheard[x.id] || {}).forEach((k) => { if (alike(x[k], unheard[x.id][k].value)) delete unheard[x.id][k]; }));
  let online = true, thereAtAll = false;

  for (let i = 0, steps = 3 + Math.floor(chance() * 10); i < steps; i++) {
    const what = chance(), shown = hook.now.bookings;
    if (what < 0.56 && shown.length) {
      const p = pick(shown), kind = pick(TAPS), of = tapOf(kind, p, shown, String(1 + Math.floor(chance() * 9)), i);
      if (of) {
        log.push(kind + " " + p.id);
        hear();
        if (kind === "note") notes.push([p.id, "n" + i + "."]);
        if (kind === "delete") deleted[p.id] = { was: p, there: Object.entries(unheard[p.id] || {}).map(([k, x]) => ({ at: x.at, fields: { [k]: x.value } })) };
        await tap(of);
      }
    } else if (what < 0.8) {
      await pass(2);   // never in the same millisecond as a tap (tests/CLAUDE.md)
      const id = pick(Object.keys(NAMES)), table = String(6 + Math.floor(chance() * 4)), hand = { _manual: true, _locked: true };
      const fields = pick([{ deposit: i + 1 }, { deposit: i + 1 }, { status: "seated" }, { tables: [table], ...hand }, { tables: [table], status: "seated" }, { status: "completed" }]);
      const before = b.server.read("bookings/" + id);
      // Only a person moves a party that sits, and the app marks it. (Before she sits the
      // Optimiser may have, which marks nothing.)
      if (fields.tables && before && before.status !== "confirmed") Object.assign(fields, hand);
      // The rules let nobody change a booking that has gone, and what is so already is no change.
      if (before && !Object.keys(fields).every((k) => alike(plain(before)[k], fields[k]))) {
        b.server.device("u2").change("bookings", id, fields);
        log.push("THERE " + id + " " + JSON.stringify(fields));
        thereAtAll = true;
        if (fields.deposit) deposits[id] = fields.deposit;
        Object.keys(fields).forEach((k) => { (unheard[id] ??= {})[k] = { value: fields[k], at: Date.now() }; });
        if (deleted[id] && !shown.some((x) => x.id === id)) deleted[id].there.push({ at: Date.now(), fields });
      }
    } else if (what < 0.91) {
      online = !online;
      log.push(online ? "wifi on" : "wifi off");
      await happens(() => (online ? wifiOn : wifiOff)(b.server));
    } else if (what < 0.94) { log.push("asleep"); sleep(120000); }
    else {
      log.push("the app's own write");
      await hook.run((h) => h.saveBookings((prev) => prev.map((x) => (x.status === "seated" ? { ...x, duration: (x.duration || 90) + 15 } : x)), true));
    }
    const wait = pick([1, 2, 5, 12, 30, 120, 700, 3000]);
    log.push(wait + "ms");
    await pass(wait);
    hear();
  }
  if (!online) { log.push("wifi on"); await happens(() => wifiOn(b.server)); }
  await pass(40000);

  // Nothing waits, and the screen is what the server has.
  const server = stored(), strip = String(hook.now.writeWarning);
  const drawn = (list) => JSON.stringify(list.map((x) => [x.id, x.status, x.time, x.tables, x.notes || "", x.deposit || 0]).sort());
  if (hook.now.resyncing) wrong.push("still syncing");
  if (hook.now.parkedWrites.length) wrong.push("given up on: " + hook.now.parkedWrites.join(" · "));
  if (hasUnsent("u1") || owesServer()) wrong.push("something is still on the device");
  if (drawn(server) !== drawn(hook.now.bookings)) wrong.push("the screen is not what the server has");
  // Nothing typed here is lost, and nothing the other device did.
  const at = (id) => server.find((x) => x.id === id);
  notes.forEach(([id, n]) => { if (!deleted[id] && !(at(id).notes || "").includes(n)) wrong.push("lost: note " + n + " of " + id); });
  Object.keys(deposits).forEach((id) => { if (!deleted[id] && at(id).deposit !== deposits[id]) wrong.push("lost: their deposit of " + id); });
  // Whoever was deleted here is gone where nobody there had touched them, and named where they
  // stay. (A party moved along by a move that did not go in is not as it was deleted: it stays.)
  Object.entries(deleted).forEach(([id, { was, there }]) => {
    // What the server had by the time the delete left here, and a whole answer's time before.
    const known = Object.assign({}, ...there.filter((x) => left[id] - x.at > 2 * (b.server.latency + 8 * b.server.gap) + 5).map((x) => x.fields));
    if (at(id)) {
      if (!strip.includes(NAMES[id] + ", ") && !strip.includes(removesEveryText("booking"))) wrong.push(id + " stays, and nobody is told");
      if (!thereAtAll && server.length > 1) wrong.push(id + " stays, and nobody had touched it");
    } else if (Object.keys(known).some((k) => !alike(was[k], known[k]))) wrong.push("deleted over what the other device had done: " + id);
  });
  // And a tap still goes out.
  if (hook.now.bookings.length) {
    const p = hook.now.bookings[0];
    if (!await tap(tapOf("note", p, hook.now.bookings, "1", 999))) wrong.push("a new tap is held");
    await pass(3000);
    if (!(at(p.id) && stored().find((x) => x.id === p.id).notes.includes("n999."))) wrong.push("a new tap does not go out");
  }
  return { wrong, log: log.join(" · ") };
}

describe("whatever order it all happens in, everything goes in and nobody loses anything", () => {
  it.each(Array.from({ length: MIXES }, (_, i) => FROM + i))("mix %i", async (seed) => {
    const { wrong, log } = await mix(seed);
    expect(wrong, log).toEqual([]);
  });
});
