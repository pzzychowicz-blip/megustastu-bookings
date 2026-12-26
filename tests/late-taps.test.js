// @vitest-environment happy-dom
// tests/late-taps.test.js — v19.3.1
//
// Every button that changes one party, pressed with no connection, against everything
// another device may do to that party meanwhile. As in late-moves.test.js, two ways lead to
// the server, and **both must end the same**: the app stays open and makes its change again
// on the newest data (`saveBookings`' queue and each tap's `replayRefusal`), or it was closed
// and the next one puts in what was kept (`applyKept`).
//
// A new button that changes one party joins HERE, handed over as App hands it to the save.
import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { planDrop, planRetime } from "../src/lib/drop-plan.js";
import { planAssign } from "../src/lib/manual-assign.js";
import { planStatus, planCancel, completeCleared } from "../src/lib/status-change.js";
import { movedRefusal, applyEdit, walkinBooking } from "../src/lib/booking-save.js";
import { planDelete, planUndo } from "../src/lib/delete-undo.js";
import { draftFromBooking } from "../src/lib/booking-fields.js";
import { BOOKING_MERGE } from "../src/lib/booking-merge.js";
import { keptSentence } from "../src/lib/merge-copy.js";
import { undoSnapshots } from "../src/lib/booking-logic.js";
import { rowsBetween, applyKept, toldSentences, statusRefusal, deleteRefusal } from "../src/lib/outbox.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const FRI = "2027-01-15", NOW = 1205;
const b = bench(new Date(2027, 0, 15, 20, 5));
const row = (id, extra) => booking(id, { updatedAt: 100, baseUpdatedAt: 0, ...extra });
const plain = (x) => ({ ...x, tables: Object.values(x.tables || {}), history: Object.values(x.history || {}) });
const ctx = (list) => ({ id: "a", liveBookings: list, bookings: list, viewDate: FRI, nowMins: NOW, today: FRI, tableBlocks: [], autoOptimizer: false,
  user: "ana@x", getUser: () => "ana@x", vouchersByCode: {}, vouchersOn: false, now: 0, tagList: null });

// What is pressed here. → [transform, the report]
const moved = (plan, list) => [plan.transform, { subject: "a", replayRefusal: movedRefusal("a", list, plan.transform) }];
const status = (to) => (list) => [planStatus({ ...ctx(list), status: to }).transform, { subject: "a", replayRefusal: statusRefusal("a", list, to, {}) }];
const cancel = (noShow) => (list) => [planCancel({ ...ctx(list), noShow }).transform, { subject: "a", replayRefusal: statusRefusal("a", list, "cancelled", {}) }];
const removeOf = (id) => (list) => [planDelete({ ...ctx(list), id }).transform, { subject: id, replayRefusal: deleteRefusal(id, list) }];
const remove = removeOf("a");
const drop = (targetId) => (list) => moved(planDrop({ ...ctx(list), targetId }), list);
const retime = (time) => (list) => moved(planRetime({ ...ctx(list), targetId: null, time }), list);
const assign = (table) => (list) => moved(planAssign({ ...ctx(list), bookingId: "a", tables: [table], locked: true, affected: [] }), list);
const form = (more) => (list, say) => {
  const plan = applyEdit({ ...ctx(list), draft: { ...draftFromBooking(list.find((x) => x.id === "a")), ...more }, list, live: list, blocks: [], swap: null, phonePrefix: "" });
  return [plan.next, { subject: "a", replayRefusal: plan.replayRefusal, onLanded: () => { const end = plan.landed(); if (end.kept.length) say(keptSentence(BOOKING_MERGE, "Ana, 20:00", end.kept, end.by, {})); } }];
};

const HERE = {
  confirmed: {
    "Seated": status("seated"), "Cancel": cancel(false), "No show": cancel(true), "Delete": remove,
    "a drag to 5": drop("5"), "a drag to 21:00": retime("21:00"), "Assign 5": assign("5"),
    "a note in the form": form({ notes: "window" }), "3 guests in the form": form({ size: 3 }), "table 5 in the form": form({ manualTables: ["5"] }),
    "Cancelled in the form": form({ status: "cancelled" }), "Seated in the form": form({ status: "seated" }),
  },
  seated: {
    "Completed": status("completed"), "Confirmed": status("confirmed"), "Cancel": cancel(false), "Delete": remove,
    "a drag to 5": drop("5"), "Assign 5": assign("5"),
    "a note in the form": form({ notes: "window" }), "table 5 in the form": form({ manualTables: ["5"] }), "Completed in the form": form({ status: "completed" }),
  },
};
const HAND = { _manual: true, _locked: true };
const THERE = {
  confirmed: {
    "seated": { status: "seated" }, "completed": { status: "completed" }, "cancelled": { status: "cancelled" }, "moved to 9": { tables: ["9"], ...HAND },
    "moved to 9 and seated": { tables: ["9"], ...HAND, status: "seated" }, "given 13:00": { time: "13:00", scheduledTime: "13:00" }, "given a deposit": { deposit: 50 }, "deleted": null,
  },
  seated: {
    "completed": { status: "completed" }, "un-seated": { status: "confirmed" }, "cancelled": { status: "cancelled" },
    "moved to 9": { tables: ["9"], ...HAND }, "given a deposit": { deposit: 50 }, "deleted": null,
  },
};
const ALL = Object.entries(HERE).flatMap(([start, taps]) => Object.keys(taps).flatMap((tap) => Object.keys(THERE[start]).map((there) => [start, tap, there])));

const has = (field, value) => (x) => !!x && String(x[field]) === value;
const IS_IN = {
  "Seated": has("status", "seated"), "Completed": has("status", "completed"), "Confirmed": has("status", "confirmed"), "Cancel": has("status", "cancelled"),
  "No show": (x) => !!x && x.status === "cancelled" && x.noShow === true,
  "Delete": (x) => !x,
  "a drag to 5": has("tables", "5"), "a drag to 21:00": has("time", "21:00"), "Assign 5": has("tables", "5"),
  "a note in the form": has("notes", "window"), "3 guests in the form": has("size", "3"), "table 5 in the form": has("tables", "5"),
  "Cancelled in the form": has("status", "cancelled"), "Seated in the form": has("status", "seated"), "Completed in the form": has("status", "completed"),
};

// Ana at 3 and Ben at 4, both at 20:00; Ana's status is `start`. `taps` here with no
// connection, `there` on another device, and the connection back.
async function late(start, taps, there) {
  b.server.seed({ bookings: { a: row("a", { name: "Ana", tables: ["3"], status: start }), b: row("b", { name: "Ben", tables: ["4"] }) } });
  const hook = await mountHook(usePersistence, { autoOptimizer: false, today: FRI, nowMins: NOW });
  await pass(200);
  await happens(() => wifiOff(b.server));
  const words = [], kept = [], ok = [];
  for (const tap of taps) {
    const list = hook.now.bookings, [transform, report] = tap(list, (s) => words.push(s));
    kept.push({ node: "bookings", subject: report ? report.subject : null, rows: rowsBetween(list, transform(list)) });
    ok.push(await hook.run((h) => h.saveBookings(transform, false, report)));
    await pass(1000);
  }
  const seen = hook.now.bookings;
  if (there !== undefined) b.server.device("u2").change("bookings", "a", there);
  await pass(1000);
  let closed = Object.values(b.server.read("bookings") || {}).map(plain), told = [];
  for (const entry of kept) { const r = applyKept(closed, entry); closed = r.list; told = told.concat(r.told); }
  await happens(() => wifiOn(b.server));
  await pass(6000);
  expect([hook.now.parkedWrites, hook.now.resyncing]).toEqual([[], false]);
  const stored = Object.values(b.server.read("bookings") || {}).map(plain);
const seats = (list) => list.map((x) => [x.id, x.status, x.tables]).sort();
  expect(seats(hook.now.bookings), "the screen is what is stored").toEqual(seats(stored));
  return { ok, seen, open: { list: stored, said: [hook.now.writeWarning].concat(words).filter(Boolean).join(" ") }, closed: { list: closed, said: toldSentences(told, {}).join(" ") } };
}
const ana = (list) => {
  const x = list.find((y) => y.id === "a");
  return x ? [x.status, "at", x.tables.join("+"), x.time, x.size + "p", x.notes, x.deposit ? "deposit" : "", x.noShow ? "no-show" : ""].filter(Boolean).join(" ") : "gone";
};

describe("pressed here with no connection, and something done there meanwhile", () => {
  it.each(ALL)("%s: %s here, %s there", async (start, tap, there) => {
    const { open, closed } = await late(start, [HERE[start][tap]], THERE[start][there]);
    expect(ana(open.list)).toBe(ana(closed.list));
    // Nothing said, and what was pressed is in; and the open app says nothing a closed one
    // does not. (That one also names the minute a seat set by itself, or a table the app chose.)
    if (open.said) expect(closed.said).not.toBe("");
    else expect(IS_IN[tap](open.list.find((x) => x.id === "a"))).toBe(true);
  });
});

describe("what another device has made of the party stays", () => {
  const says = "Ana, 20:00: status stayed Seated, because another device changed it too. Your Cancelled was not saved.";
  it.each([["Cancel", cancel(false)], ["No show", cancel(true)]])("%s here, seated there: she sits where she is, and it is said", async (what, tap) => {
    const { open } = await late("confirmed", [tap], { status: "seated" });
    expect([ana(open.list), open.said]).toEqual(["seated at 3 20:00 2p", says]);
  });
  it("a tap that stands on one of this device's own goes in after it", async () => {
    const { open } = await late("confirmed", [status("seated"), status("completed")], { deposit: 50 });
    expect([ana(open.list), open.said]).toEqual([expect.stringMatching(/^completed at 3 .* deposit$/), ""]);
  });
  it("and does not where that one does not", async () => {
    const { open } = await late("confirmed", [status("seated"), status("completed")], { status: "cancelled" });
    expect([ana(open.list), open.said]).toEqual(["cancelled at 3 20:00 2p", expect.stringContaining("status stayed Cancelled")]);
  });
  it("seated and then dragged here, moved by hand there: she sits where they put her", async () => {
    const { open, closed } = await late("confirmed", [status("seated"), drop("5")], { tables: ["9"], ...HAND });
    expect([ana(open.list), ana(closed.list)]).toEqual(["seated at 9 20:05 2p", "seated at 9 20:05 2p"]);
    expect(open.said).toBe("The move of Ana, 20:05 was not saved: it was moved on another device.");
  });
  it("a delete: she is in her chair, still on the list, and it is said", async () => {
    const { ok, seen, open } = await late("confirmed", [remove], { status: "seated" });
    expect([ok, ana(seen)], "gone from the screen at the tap, which counts as gone out").toEqual([[true], "gone"]);
    expect([ana(open.list), open.said]).toEqual(["seated at 3 20:00 2p", "Ana, 20:00 was not deleted: the booking was changed on another device since."]);
  });
  it("a delete with nothing done there meanwhile, and what was tapped after it", async () => {
    const { ok, open } = await late("confirmed", [remove, () => [(prev) => prev.map((x) => (x.id === "b" ? { ...x, notes: "window" } : x)), {}]], undefined);
    expect([ok, ana(open.list), open.list.map((x) => x.notes), open.said]).toEqual([[true, true], "gone", ["window"], ""]);
  });
  // What waits behind a delete is on the screen as the button made it, without the fields a
  // stored booking is read with.
  it("a walk-in added behind a delete, and deleted too", async () => {
    let id = null;
    const walkIn = () => { const made = walkinBooking({ size: 2, notes: "", tables: ["7"], time: "20:05", customDur: null }, 1, FRI, "ana@x"); id = made.id; return [(prev) => prev.concat([made]), { subject: id }]; };
    const { open } = await late("confirmed", [removeOf("b"), walkIn, (list) => removeOf(id)(list)], undefined);
    expect([open.list.map((x) => x.id), open.said]).toEqual([["a"], ""]);
  });
  it("a delete of a party this device had changed itself", async () => {
    const { open } = await late("confirmed", [status("seated"), remove], undefined);
    expect([ana(open.list), open.said]).toEqual(["gone", ""]);
  });
  // The Undo pill, pressed before there is a connection again.
  const undo = (() => {
    let before = null;
    return {
      remove: (list) => { before = list; return remove(list); },
      press: (list) => { const plan = planUndo({ info: { snapshots: undoSnapshots(before, list), primaryId: "a", kind: "delete" }, getUser: () => "ana@x", today: FRI, nowMins: NOW }); plan.transform(list); return [plan.transform, plan.report]; },
    };
  })();
  it("a delete taken back: she is as she was", async () => {
    const { seen, open } = await late("confirmed", [undo.remove, undo.press], undefined);
    expect([ana(seen), ana(open.list), open.said]).toEqual(["confirmed at 3 20:00 2p", "confirmed at 3 20:00 2p", ""]);
  });
  it("and where she has sat down there meanwhile, she is seated", async () => {
    const { open } = await late("confirmed", [undo.remove, undo.press], { status: "seated" });
    expect(ana(open.list)).toBe("seated at 3 20:00 2p");
  });
  // "Complete them & seat" writes the parties that leave by itself, with no report.
  it("Complete them & seat: a party that is not seated any more is left as it is", async () => {
    const { open } = await late("seated", [() => [completeCleared({ ids: ["a"], today: FRI, nowM: NOW, user: "ana@x" }), undefined]], { status: "cancelled" });
    expect(ana(open.list)).toBe("cancelled at 3 20:00 2p");
  });
});
