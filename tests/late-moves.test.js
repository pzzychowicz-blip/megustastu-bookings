// @vitest-environment happy-dom
// tests/late-moves.test.js — v19.3.0
//
// Parties moved on this device with no connection, while another device does something to
// the same ones. Two ways lead from there to the server: the app stays open and makes its
// change again on the newest data (`saveBookings`' queue, `movedRefusal`), or it was closed
// and the next one puts in what was kept (`applyKept`). **Both must end the same**, which is
// what every case here asks, and a move that does not go in is said. The one exception is a
// party the Optimiser moved there: see its own test.
//
// Ana is at table 3 and Ben at table 4, both at 20:00. The Optimiser is off, as it is in
// service, so nobody is moved but by hand.
import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { planDrop, planRetime } from "../src/lib/drop-plan.js";
import { planAssign } from "../src/lib/manual-assign.js";
import { movedRefusal, goneRefusal, applyEdit } from "../src/lib/booking-save.js";
import { draftFromBooking } from "../src/lib/booking-fields.js";
import { BOOKING_MERGE } from "../src/lib/booking-merge.js";
import { keptSentence } from "../src/lib/merge-copy.js";
import { rowsBetween, applyKept, toldSentences } from "../src/lib/outbox.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const FRI = "2027-01-15";
const b = bench(new Date(2027, 0, 15, 18, 0));
const row = (id, extra) => booking(id, { updatedAt: 100, baseUpdatedAt: 0, ...extra });
const plain = (x) => ({ ...x, tables: Object.values(x.tables || {}), history: Object.values(x.history || {}) });

// What is done here, each as App hands it to the save. → [transform, the report]
const ctx = (id, list) => ({ id, liveBookings: list, bookings: list, viewDate: FRI, nowMins: 1080, today: FRI, tableBlocks: [], autoOptimizer: false, user: "ana@x" });
const moved = (id, list, plan) => [plan.transform, { subject: id, replayRefusal: movedRefusal(id, list, plan.transform) }];
const drop = (id, targetId) => (list) => moved(id, list, planDrop({ ...ctx(id, list), targetId }));
const retime = (id, time) => (list) => moved(id, list, planRetime({ ...ctx(id, list), targetId: null, time }));
const assign = (id, tables, affected) => (list) => moved(id, list, planAssign({ ...ctx(id, list), bookingId: id, tables, locked: true, affected }));
const edit = (id, fields, action) => (list) => [
  (prev) => prev.map((x) => (x.id === id ? { ...x, ...fields, history: x.history.concat([{ at: 5, by: "ana@x", action }]) } : x)),
  { subject: id, replayRefusal: goneRefusal(id, list) },
];
const seat = (id) => edit(id, { status: "seated" }, "status → seated");
const note = (id) => edit(id, { notes: "window" }, "notes");
// The booking form's own save, and what App says once it has landed.
const form = (draft, swap = null) => (list, say) => {
  const plan = applyEdit({
    id: "a", draft: { ...draftFromBooking(list.find((x) => x.id === "a")), ...draft }, list, live: list, blocks: [], swap,
    autoOptimizer: false, today: FRI, nowMins: 1080, phonePrefix: "", getUser: () => "ana@x", tagList: null,
  });
  return [plan.next, { subject: "a", replayRefusal: plan.replayRefusal, onLanded: () => { const end = plan.landed(); if (end.kept.length) say(keptSentence(BOOKING_MERGE, "Ana, 20:00", end.kept, end.by, {})); } }];
};

const ana = (fields) => ["a", fields], ben = (fields) => ["b", fields];
const placed = (table) => ({ tables: [table], _manual: true, _locked: true });   // by somebody's hand

async function late(taps, there) {
  b.server.seed({ bookings: { a: row("a", { name: "Ana", tables: ["3"] }), b: row("b", { name: "Ben", tables: ["4"] }) } });
  const hook = await mountHook(usePersistence, { autoOptimizer: false, today: FRI, nowMins: 1080 });
  await pass(200);
  await happens(() => wifiOff(b.server));
  const kept = [], words = [];
  for (const tap of taps) {
    const list = hook.now.bookings, [transform, report] = tap(list, (s) => words.push(s));
    kept.push({ node: "bookings", subject: report.subject, rows: rowsBetween(list, transform(list)) });
    await hook.run((h) => h.saveBookings(transform, false, report));
    await pass(1000);
  }
  if (there) b.server.device("u2").change("bookings", ...there);
  await pass(1000);
  let closed = Object.values(b.server.read("bookings")).map(plain), told = [];
  for (const entry of kept) { const r = applyKept(closed, entry); closed = r.list; told = told.concat(r.told); }
  await happens(() => wifiOn(b.server));
  await pass(5000);
  expect([hook.now.parkedWrites, hook.now.resyncing]).toEqual([[], false]);
  return {
    open: { list: Object.values(b.server.read("bookings")).map(plain), said: [hook.now.writeWarning].concat(words).filter(Boolean).join(" ") },
    closed: { list: closed, said: toldSentences(told, {}).join(" ") },
  };
}
const at = (list, id) => { const x = list.find((y) => y.id === id); return x.tables.join("+") + (x.time === "20:00" ? "" : " " + x.time) + (x.status === "confirmed" ? "" : " " + x.status); };

// [what, the taps here, the other device's change, where Ana and Ben are afterwards, does Ana's move not go in?]
const CASES = [
  ["a swap, and nothing else", [drop("a", "4")], null, "4", "3"],
  ["a swap; Ben is moved there", [drop("a", "4")], ben(placed("9")), "4", "9"],
  ["a swap; the Optimiser moves Ben there", [drop("a", "4")], ben({ tables: ["9"] }), "4", "9"],
  ["a swap; Ben is given another hour there", [drop("a", "4")], ben({ time: "13:00", scheduledTime: "13:00" }), "4", "3 13:00"],
  // They share the table then, which the strip says (commit 70).
  ["a swap; Ben sits down there", [drop("a", "4")], ben({ status: "seated" }), "4", "4 seated"],
  ["a swap; Ana sits down there", [drop("a", "4")], ana({ status: "seated" }), "3 seated", "4", true],
  ["a swap; Ana has left there", [drop("a", "4")], ana({ status: "completed" }), "3 completed", "4", true],
  ["a swap; Ana is cancelled there", [drop("a", "4")], ana({ status: "cancelled" }), "3 cancelled", "4", true],
  ["a swap; Ana is moved there", [drop("a", "4")], ana(placed("9")), "9", "4", true],
  ["a move; Ana sits down there", [drop("a", "5")], ana({ status: "seated" }), "3 seated", "4", true],
  ["a move; Ana is moved there", [drop("a", "5")], ana(placed("9")), "9", "4", true],
  ["a move; Ana is moved there to that very table", [drop("a", "5")], ana(placed("5")), "5", "4"],
  ["a move; Ana is moved and sits down there", [drop("a", "5")], ana({ tables: ["9"], status: "seated" }), "9 seated", "4", true],
  ["a move; Ana sits down there at that very table", [drop("a", "5")], ana({ tables: ["5"], status: "seated" }), "5 seated", "4"],
  ["a move; Ana is given another hour there", [drop("a", "5")], ana({ time: "21:00", scheduledTime: "21:00" }), "5 21:00", "4"],
  ["a new hour; Ana is moved there", [retime("a", "21:00")], ana(placed("9")), "9 21:00", "4"],
  ["a new hour; Ana is given another there", [retime("a", "21:00")], ana({ time: "19:00", scheduledTime: "19:00" }), "3 19:00", "4", true],
  ["a new hour; Ana sits down there", [retime("a", "21:00")], ana({ status: "seated" }), "3 seated", "4", true],
  ["two moves; Ana gets a note there", [drop("a", "5"), drop("a", "6")], ana({ notes: "nut allergy" }), "6", "4"],
  ["two moves; Ana sits down there", [drop("a", "5"), drop("a", "6")], ana({ status: "seated" }), "3 seated", "4", true],
  ["there and back; Ana sits down there", [drop("a", "5"), drop("a", "3")], ana({ status: "seated" }), "3 seated", "4", true],
  ["two moves and a seat; Ana gets a note there", [drop("a", "5"), drop("a", "6"), seat("a")], ana({ notes: "nut allergy" }), "6 seated", "4"],
  ["a move and a seat; Ana is moved and sits down there", [drop("a", "5"), seat("a")], ana({ tables: ["9"], status: "seated" }), "9 seated", "4", true],
  ["a swap, then Ben on to 9; Ana gets a note there", [drop("a", "4"), drop("b", "9")], ana({ notes: "nut allergy" }), "4", "9"],
  ["a swap, then a note on Ben; Ben is moved there", [drop("a", "4"), note("b")], ben({ tables: ["9"] }), "4", "9"],
  ["a swap, then a seat; Ben is moved there", [drop("a", "4"), seat("a")], ben({ tables: ["9"] }), "4 seated", "9"],
  // Assign, on another table and on the one she has already, which only pins her there.
  ["Assign with Swap; Ben is moved there", [assign("a", ["4"], [{ id: "b", tables: ["4"] }])], ben(placed("9")), "4", "9"],
  ["Assign on her own table; Ana gets a note there", [assign("a", ["3"])], ana({ notes: "nut allergy" }), "3", "4"],
  ["Assign on her own table; Ana is moved there", [assign("a", ["3"])], ana(placed("9")), "9", "4", true],
  ["Assign on her own table; Ana is moved and sits down there", [assign("a", ["3"])], ana({ tables: ["9"], status: "seated" }), "9 seated", "4", true],
  // The booking form, saved with no connection.
  ["another table by hand; Ana sits down there", [form({ manualTables: ["5"], notes: "window" })], ana({ status: "seated" }), "3 seated", "4", true],
  ["Swap busy in the form; Ana sits down there", [form({ manualTables: ["4"], notes: "window" }, [{ id: "b", name: "Ben", tables: ["4"] }])], ana({ status: "seated" }), "3 seated", "4", true],
  ["another table by hand; Ana is moved there", [form({ manualTables: ["5"], notes: "window" })], ana(placed("9")), "9", "4", true],
  ["another hour in the form; Ana sits down there", [form({ time: "21:00", notes: "window" })], ana({ status: "seated" }), "3 seated", "4", true],
  ["another hour in the form; Ana is cancelled there", [form({ time: "21:00", notes: "window" })], ana({ status: "cancelled" }), "3 cancelled", "4", true],
  ["more guests in the form; Ana sits down there", [form({ size: 3, notes: "window" })], ana({ status: "seated" }), "3 seated", "4"],
];

describe("moved here with no connection, and something done there meanwhile", () => {
  it.each(CASES)("%s", async (what, taps, there, anaAt, benAt, refused) => {
    const { open, closed } = await late(taps, there);
    expect({ open: [at(open.list, "a"), at(open.list, "b")], closed: [at(closed.list, "a"), at(closed.list, "b")] })
      .toEqual({ open: [anaAt, benAt], closed: [anaAt, benAt] });
    // Not said, and somebody would look for the party where they had put it.
    if (refused) expect([open.said, closed.said]).toEqual([expect.stringContaining("Ana, "), expect.stringContaining("Ana, ")]);
    else expect(open.said).toBe("");
    // What was written in the form besides goes in all the same.
    if (/form|by hand/.test(what)) expect([open, closed].map((w) => w.list.find((x) => x.id === "a").notes)).toEqual(["window", "window"]);
    // What the other device did besides is never lost.
    for (const w of [open, closed]) for (const [k, v] of Object.entries(there ? there[1] : {})) if (!["tables", "time", "scheduledTime"].includes(k)) expect(w.list.find((x) => x.id === there[0])[k], k).toEqual(v);
  });

  // Nobody decided that, so the drag stands. After the app was closed theirs is kept even so,
  // and that is said.
  it("a move; the Optimiser moves Ana there", async () => {
    const { open, closed } = await late([drop("a", "5")], ana({ tables: ["9"] }));
    expect([at(open.list, "a"), open.said, at(closed.list, "a"), closed.said]).toEqual(["5", "", "9", expect.stringMatching(/^Ana, 20:00: tables stayed 9/)]);
  });

  it("nor does Ana's say she was given the table she is not at", async () => {
    const { closed } = await late([assign("a", ["3"])], ana({ tables: ["9"] }));
    const a = closed.list.find((x) => x.id === "a");
    expect([a.tables, !!a._manual, a.history.map((h) => h.action)]).toEqual([["9"], false, ["tables manually assigned: 3 (sent later, not all of it saved)"]]);
  });

  it("nobody's history says Ben was swapped when he was not, and his lock there stays", async () => {
    const { open } = await late([drop("a", "4")], ben(placed("9")));
    const [a, x] = ["a", "b"].map((id) => open.list.find((y) => y.id === id));
    expect([a.history.map((h) => h.action), x.history, x._locked]).toEqual([["moved to 4 (drag)"], [], true]);
  });
});
