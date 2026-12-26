// tests/delete-undo.test.js — v18.5.1 (ROADMAP #17)
//
// `planDelete` and `planUndo` are what Delete does to the list and what Undo
// puts back, moved out of BookingApp. When they moved, the old `delBooking` and
// `undoLastAction` (lifted from the commit before) and the new ones (lifted
// from App.jsx) were run over 120,000 generated cases with the same calls, the
// same return value and the same written list every time; that comparison is
// in REFACTOR_LOG, since it needs the old code. These are the cases that stay:
// one per outcome, each asserting what is ASKED or what is WRITTEN.
import { describe, it, expect, vi } from "vitest";
import { planDelete, planUndo, planCustomerDelete, withUndoDelta, movedNames, moveSentence, landedSentence, deleteWords, cancelWords, UNDO_CHANGED, UNDO_THINGS } from "../src/lib/delete-undo.js";
import * as undoLib from "../src/lib/delete-undo.js";
import { undoSnapshots, syncLiveDurations, sanitize } from "../src/lib/booking-logic.js";
import { BOOKING_FIELDS, isNoShow } from "../src/lib/booking-fields.js";
import { UNDO_CONFLICT } from "../src/lib/settings-undo.js";
import { planReshuffle } from "../src/lib/manual-assign.js";
import { guestTagMap, guestTagsOf } from "../src/lib/customers.js";
import { setHourExceptions } from "../src/lib/constants.js";
import { sanitizeVoucher } from "../src/lib/vouchers.js";
import { todayStr, addDays } from "../src/lib/day.js";
import { appCode } from "./app-source.js";
import { compiler, liftFunction } from "./lift.js";

const TODAY = todayStr();
const stamp = (action, user) => ({ action, by: user });
const bk = (id, time, tables, extra) => Object.assign(
  { id, name: id.toUpperCase(), phone: "", date: TODAY, time, scheduledTime: time, size: 2, duration: 90, originalDuration: 90,
    status: "confirmed", tables, notes: "", voucherCode: "", guestTags: [], guestTagsAt: 0, history: [] }, extra || {});
const ids = (list) => list.map((b) => b.id);
const byId = (list, id) => list.find((b) => b.id === id);

function del(id, bookings, more) {
  return planDelete(Object.assign({
    id, bookings, viewDate: TODAY, tableBlocks: [], autoOptimizer: false,
    redeemAsked: false, vouchersOn: true, vouchersByCode: {},
  }, more || {}));
}

// v18.14.0 (correction 21, Patryk): a confirm says what is true.
describe("what the Delete and Cancel confirms say", () => {
  const today = todayStr();
  const TABLES = " Tables will be re-optimised afterwards.";
  it("Delete names the Undo it is about to offer, for as long as the setting says", () => {
    expect(deleteWords({ date: today }, 10, true)).toBe("You can undo this for 10\u00a0seconds." + TABLES);
    expect(deleteWords({ date: today }, 45, false)).toBe("You can undo this for 45\u00a0seconds.");
  });
  it("names the re-optimise only where it happens: today with the Optimiser off, it does not", () => {
    expect(cancelWords({ date: today }, true)).toBe("The booking stays on the day, marked cancelled." + TABLES);
    expect(cancelWords({ date: today }, false)).toBe("The booking stays on the day, marked cancelled.");
  });
  it("reads the booking's own date: the Optimiser's off switch is today's alone", () => {
    expect(cancelWords({ date: "2099-01-01" }, false)).toContain(TABLES);
  });
  it("claims nothing about a booking it cannot find", () => {
    expect(deleteWords(null, 10, true)).toBe("You can undo this for 10\u00a0seconds.");
  });
  it("is what App draws, and the old sentences are gone", () => {
    const app = appCode();
    expect(app).toContain("deleteWords(delBooked,generalSettings.undoSecs||10,autoOptimizer)");
    expect(app).toContain("cancelWords(cancelBooked,autoOptimizer)");
    expect(app).not.toContain("This can't be undone. Tables");
  });
});

describe("planDelete", () => {
  it("removes the booking and nobody else", () => {
    const list = [bk("a", "13:00", ["1"]), bk("b", "14:00", ["3"])];
    const plan = del("a", list);
    expect(plan.skip).toBe(null);
    expect(plan.voucherBack).toBe(undefined);
    expect(plan.transform(list)).toEqual([list[1]]);
  });
  it("a booking that is already gone changes nothing", () => {
    const list = [bk("a", "13:00", ["1"])];
    expect(ids(del("gone", list).transform(list))).toEqual(["a"]);
  });
  it("the transform is memoised by prev: the undo delta and the write share one pass", () => {
    const list = [bk("a", "13:00", ["1"]), bk("b", "14:00", ["3"])];
    const plan = del("a", list);
    expect(plan.transform(list)).toBe(plan.transform(list));
    const other = [bk("a", "13:00", ["1"]), bk("c", "15:00", ["4"])];
    expect(ids(plan.transform(other))).toEqual(["c"]);       // a replay runs on what it is handed
  });
  it("a standing booking's week names the rule and date to park, and still deletes", () => {
    const list = [bk("rR1_" + TODAY, "20:00", ["1"], { recurringId: "R1", recurringDate: TODAY })];
    const plan = del(list[0].id, list);
    expect(plan.skip).toEqual({ ruleId: "R1", date: TODAY });
    expect(plan.transform(list)).toEqual([]);
  });
  it("money taken for the visit is asked about first, and nothing is planned", () => {
    const list = [bk("a", "13:00", ["1"], { status: "completed", voucherCode: "USED2345" })];
    const v = sanitizeVoucher({ value: 50, remaining: 40, status: "active", issuedAt: 1,
      redemptions: { a: { amount: 10, at: 1, by: "x" } } }, "USED2345");
    const src = { vouchersByCode: { USED2345: v } };
    expect(del("a", list, src)).toEqual({ voucherBack: { id: "a", from: "delete" } });
    // Answered (`redeemAsked`), or the module off: the delete goes ahead.
    expect(del("a", list, Object.assign({ redeemAsked: true }, src)).transform(list)).toEqual([]);
    expect(del("a", list, Object.assign({ vouchersOn: false }, src)).transform(list)).toEqual([]);
  });
  it("a voucher attached with nothing taken is not asked about", () => {
    const list = [bk("a", "13:00", ["1"], { voucherCode: "USED2345" })];
    const v = sanitizeVoucher({ value: 50, remaining: 50, status: "active", issuedAt: 1 }, "USED2345");
    expect(del("a", list, { vouchersByCode: { USED2345: v } }).voucherBack).toBe(undefined);
  });
  it("the guest's tags move to their remaining booking when the one holding them goes", () => {
    const list = [
      bk("a", "13:00", ["1"], { phone: "+34 600 000 001", guestTags: ["g-allergy"], guestTagsAt: 5 }),
      bk("b", "14:00", ["3"], { phone: "+34 600 000 001" }),
    ];
    const after = del("a", list).transform(list);
    expect(ids(after)).toEqual(["b"]);
    expect(guestTagsOf(byId(after, "b"), guestTagMap(after))).toEqual(["g-allergy"]);
  });
  it("with the optimiser on, the day is re-placed in the same write", () => {
    const tomorrow = new Date(TODAY + "T00:00:00Z"); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const T = tomorrow.toISOString().slice(0, 10);
    const list = [bk("a", "13:00", ["1"], { date: T }), bk("b", "13:00", [], { date: T })];
    const after = del("a", list, { autoOptimizer: true, viewDate: T }).transform(list);
    expect(ids(after)).toEqual(["b"]);
    expect(byId(after, "b").tables.length).toBeGreaterThan(0);
  });
});

describe("planUndo", () => {
  const asked = [];
  const undo = (info, more) => planUndo(Object.assign(
    { info, getUser: () => { asked.push("user"); return "u@x"; }, today: TODAY, nowMins: 20 * 60, stamp }, more || {}));

  it("nothing pending is nothing to do, and the user is not asked for", () => {
    asked.length = 0;
    expect(undo(null)).toBe(null);
    expect(undo({ snapshots: [], primaryId: "a", kind: "delete" })).toBe(null);
    expect(asked).toEqual([]);
  });
  it("a delete: the booking is back, with the note on it and its date to go to", () => {
    const prev = [bk("a", "13:00", ["1"]), bk("b", "14:00", ["3"])];
    const post = [prev[1]];
    const plan = undo({ snapshots: undoSnapshots(prev, post), primaryId: "a", kind: "delete" });
    const back = plan.transform(post);
    expect(plan.party().date).toBe(TODAY);
    expect(ids(back).sort()).toEqual(["a", "b"]);
    expect(byId(back, "a").history).toEqual([{ action: "deletion undone", by: "u@x" }]);
    expect(byId(back, "b")).toEqual(prev[1]);
  });
  it("a cancel and an edit: what each changed goes back, each with its own note", () => {
    const prev = [bk("a", "13:00", ["1"])];
    const cancelled = [Object.assign({}, prev[0], { status: "cancelled" })];
    const c = undo({ snapshots: undoSnapshots(prev, cancelled), primaryId: "a", kind: "cancel" }).transform(cancelled);
    expect(byId(c, "a").status).toBe("confirmed");
    expect(byId(c, "a").history[0].action).toBe("cancellation undone");
    const edited = [Object.assign({}, prev[0], { size: 6 })];
    const e = undo({ snapshots: undoSnapshots(prev, edited), primaryId: "a", kind: "edit" }).transform(edited);
    expect(byId(e, "a").size).toBe(2);
    expect(byId(e, "a").history[0].action).toBe("edit undone");
  });
  it("only the booking acted on gets the note; one the optimiser moved is put back bare", () => {
    const prev = [bk("a", "13:00", ["1"]), bk("b", "14:00", ["3"])];
    const post = [Object.assign({}, prev[1], { tables: ["1"] })];
    const back = undo({ snapshots: undoSnapshots(prev, post), primaryId: "a", kind: "delete" }).transform(post);
    expect(byId(back, "b").tables).toEqual(["3"]);
    expect(byId(back, "b").history).toEqual([]);
  });
  it("a booking made since then keeps its table, and nothing is re-placed", () => {
    const prev = [bk("a", "13:00", ["1"])];
    const since = [bk("c", "13:00", ["1"])];
    const back = undo({ snapshots: undoSnapshots(prev, []), primaryId: "a", kind: "delete" }).transform(since);
    expect(byId(back, "a").tables).toEqual(["1"]);
    expect(byId(back, "c").tables).toEqual(["1"]);       // the reconciliation effect's to resolve
  });
  // v18.14.0 (H5): a move put back as it stood, every party in it.
  it("a move and an assign restore every party, and only the one acted on gets a note", () => {
    const prev = [bk("a", "13:00", ["1"]), bk("b", "13:00", ["2"]), bk("c", "14:00", ["3"])];
    const post = [
      Object.assign({}, prev[0], { tables: ["2"], _manual: true, _locked: true }),
      Object.assign({}, prev[1], { tables: ["3"] }),
      Object.assign({}, prev[2], { tables: ["1"] }),
    ];
    for (const [kind, note] of [["move", "move undone"], ["assign", "table change undone"]]) {
      const back = undo({ snapshots: undoSnapshots(prev, post), primaryId: "a", kind }).transform(post);
      expect(back.map((x) => x.tables)).toEqual([["1"], ["2"], ["3"]]);
      expect([byId(back, "a")._manual, byId(back, "a")._locked]).toEqual([false, false]);
      expect(byId(back, "a").history).toEqual([{ action: note, by: "u@x" }]);
      expect(byId(back, "b").history).toEqual([]);
    }
  });
  it("a reshuffle acted on nobody, so everything comes back with no note at all", () => {
    const prev = [bk("a", "13:00", ["1"]), bk("b", "13:00", ["2"])];
    const post = [Object.assign({}, prev[0], { tables: ["2"] }), Object.assign({}, prev[1], { tables: ["1"] })];
    const plan = undo({ snapshots: undoSnapshots(prev, post), primaryId: null, kind: "reshuffle" });
    const back = plan.transform(post);
    expect(plan.party().date).toBe(TODAY);
    expect(back.map((x) => x.tables)).toEqual([["1"], ["2"]]);
    expect(back.map((x) => x.history)).toEqual([[], []]);
  });
  it("with no primary among the snapshots, the first one names the date", () => {
    const tomorrow = new Date(TODAY + "T00:00:00Z"); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const T = tomorrow.toISOString().slice(0, 10);
    const x = bk("x", "13:00", ["1"], { date: T }), left = Object.assign({}, x, { size: 3 });
    const plan = undo({ snapshots: undoSnapshots([x], [left]), primaryId: "elsewhere", kind: "edit" });
    plan.transform([left]);
    expect(plan.party().date).toBe(T);
  });
});

// ── v19.3.0 (#21, Patryk): an Undo, and what another device has done since ───────
// The Undo put whole rows back. These are the cases it was measured to get wrong (4 guests
// and an allergy note back to 2 and none, a cancelled booking confirmed again, a deleted
// one back), turned round, and the ones his answer settles: refuse, and say so.
describe("an Undo, and what another device has done since", () => {
  const ME = "me@mgt.test", ANA = "ana@mgt.test";
  const NOW = 20 * 60;
  const S = (id, time, tables, extra) => sanitize(bk(id, time, tables, extra));
  let n = 0;
  const line = (action, by) => ({ at: "2026-12-24T12:00:" + String(++n).padStart(2, "0") + ".000Z", by, action });
  // One change to one party, with the line it leaves in the party's history.
  const does = (list, id, fields, by, action) => list.map((b) => (b.id !== id ? b
    : Object.assign({}, b, fields, by ? { history: b.history.concat([line(action || "edited", by)]) } : null)));
  // Up to the press: `act` is this device's action, `since` what happened after it.
  function undone({ list, act, since, primary = "a", kind = "move", nowMins = NOW }) {
    const post = act(list);
    const now = since ? since(post) : post;
    const plan = planUndo({ info: { snapshots: undoSnapshots(list, post), primaryId: primary, kind }, getUser: () => ME, today: todayStr(), nowMins, stamp });
    const back = plan.transform(now);
    return { now, back, plan, said: plan.refusal(), a: byId(back, "a"), b: byId(back, "b") };
  }
  const refused = (r) => { expect(r.back, "nothing is written").toBe(r.now); return r.said; };
  const two = () => [S("a", "19:00", ["3"]), S("b", "19:00", ["5"])];
  const moved = (l) => does(l, "a", { tables: ["5"], _manual: true, _locked: true }, ME, "moved to 5 (dragged)");

  it("puts the table back, and leaves the guests, the note and the deposit as they are now", () => {
    const r = undone({ list: two(), act: moved, since: (l) => does(l, "a", { size: 4, duration: 120, originalDuration: 120, notes: "Allergic to nuts", deposit: 20 }, ANA) });
    expect(r.a).toMatchObject({ tables: ["3"], _manual: false, _locked: false, size: 4, duration: 120, notes: "Allergic to nuts", deposit: 20 });
    expect(r.a.history.map((h) => h.action)).toEqual(["edited", "move undone"]);
    expect(r.said).toBe("");
  });
  it("does not bring back a booking that was deleted or cancelled there", () => {
    expect(refused(undone({ list: two(), act: moved, since: (l) => l.filter((b) => b.id !== "a") }))).toBe(UNDO_CONFLICT);
    expect(refused(undone({ list: two(), act: moved, since: (l) => does(l, "a", { status: "cancelled" }, ANA, "cancelled") }))).toBe(UNDO_CONFLICT);
  });
  it("refuses when the very thing it would put back was changed there", () => {
    const r = undone({ list: two(), act: moved, since: (l) => does(l, "a", { tables: ["7"] }, ANA, "moved to 7 (dragged)") });
    expect(refused(r)).toBe("Changed on another device, can't undo");
    expect(r.a.tables).toEqual(["7"]);
  });

  // The columns that say one thing: another device can change it without the column we wrote.
  it.each([
    ["the lock, on a party moved here", moved, { _locked: false }],
    ["the hour, on a party given another day here", (l) => does(l, "a", { date: addDays(TODAY, 1) }, ME), { time: "21:00", scheduledTime: "21:00" }],
    ["the length, on a party made bigger here", (l) => does(l, "a", { size: 6, duration: 120, originalDuration: 120 }, ME), { duration: 150, originalDuration: 150, customDur: 150 }],
  ])("%s, is the same thing changed again", (_, act, fields) => {
    expect(refused(undone({ list: two(), act, since: (l) => does(l, "a", fields, ANA) }))).toBe(UNDO_CONFLICT);
  });
  it("every stored field is one thing or part of one, but for three", () => {
    const all = UNDO_THINGS.flat();
    expect(new Set(all).size).toBe(all.length);
    expect(BOOKING_FIELDS.map((f) => f.key).filter((k) => !all.includes(k))).toEqual(["id", "history", "updatedAt"]);
    expect(all.filter((k) => !BOOKING_FIELDS.some((f) => f.key === k))).toEqual([]);
  });

  // Where it sat is what happened. A held Unlock is refused for the same reason (`planUnlock`).
  it("a party that has sat down or left since keeps its table and its hour, and still takes back a note", () => {
    const sits = (l) => does(l, "a", { status: "seated" }, ANA, "status confirmed→seated");
    expect(refused(undone({ list: two(), act: moved, since: sits }))).toBe(UNDO_CONFLICT);
    const later = (l) => does(l, "a", { time: "19:30", scheduledTime: "19:30" }, ME);
    expect(refused(undone({ list: two(), act: later, since: sits }))).toBe(UNDO_CONFLICT);
    const note = undone({ list: two(), act: (l) => does(l, "a", { notes: "window" }, ME), since: sits, kind: "edit" });
    expect(note.a).toMatchObject({ notes: "", status: "seated", tables: ["3"] });
    // Moved while it sat there already: that table is this action's, and goes back.
    const sitting = [S("a", "19:00", ["3"], { status: "seated" }), S("b", "19:00", ["5"])];
    expect(undone({ list: sitting, act: moved }).a.tables).toEqual(["3"]);
    expect(refused(undone({ list: sitting, act: moved, since: (l) => does(l, "a", { status: "completed", stayedMin: 60 }, ANA) }))).toBe(UNDO_CONFLICT);
  });

  it("asks it of every party: one changed there, and none of them goes back", () => {
    const swap = (l) => does(does(l, "a", { tables: ["5"] }, ME), "b", { tables: ["3"] }, ME);
    const guests = undone({ list: two(), act: swap, since: (l) => does(l, "b", { size: 6 }, ANA) });
    expect([guests.a.tables, guests.b.tables, guests.b.size]).toEqual([["3"], ["5"], 6]);
    const gone = undone({ list: two(), act: swap, since: (l) => does(l, "b", { tables: ["8"] }, ANA) });
    expect(refused(gone)).toBe(UNDO_CONFLICT);
    expect([gone.a.tables, gone.b.tables]).toEqual([["5"], ["8"]]);
  });
  it("a deleted booking always comes back, with whoever can still go back with it", () => {
    const list = two().concat([S("c", "19:00", ["8"])]);
    const act = (l) => does(does(l.filter((b) => b.id !== "a"), "b", { tables: ["3"] }), "c", { tables: ["5"] });
    const r = undone({ list, act, kind: "delete", since: (l) => does(l, "b", { tables: ["9"], _locked: true }, ANA) });
    expect(r.said).toBe("");
    expect(r.a).toMatchObject({ tables: ["3"], history: [{ action: "deletion undone", by: ME }] });
    expect([r.b.tables, byId(r.back, "c").tables]).toEqual([["9"], ["8"]]);
  });

  it("what is back already is not written again, and a second press adds no line", () => {
    const r = undone({ list: two(), act: moved });
    const again = undone({ list: two(), act: moved, since: () => r.back });
    expect(again.said).toBe("");
    expect(again.back.every((b, i) => b === r.back[i])).toBe(true);
    // Somebody took it back by hand there, and added a note: only the note is left to respect.
    const byHand = undone({ list: two(), act: moved, since: (l) => does(l, "a", { tables: ["3"], _manual: false, _locked: false, notes: "x" }, ANA) });
    expect(byHand.a).toBe(byId(byHand.now, "a"));
  });
  it("a seated party's length grows by itself, which is nobody's change", () => {
    const list = [S("a", "13:00", ["3"], { status: "seated" })];
    const at = (mins) => (l) => syncLiveDurations(l, TODAY, mins);
    const act = (l) => at(15 * 60)(does(l, "a", { size: 4, duration: 100, originalDuration: 100 }, ME));
    const r = undone({ list, act, since: at(15 * 60 + 1), kind: "edit", nowMins: 15 * 60 + 1 });
    expect(r.said).toBe("");
    expect(r.a).toMatchObject({ size: 2, originalDuration: 90, duration: 121 });
  });
  it("a row still without the defaults a read fills in is not a changed one", () => {
    const act = (l) => l.map((b) => (b.id === "a" ? Object.assign({}, b, { tables: ["5"], _conflict: undefined, _manual: undefined }) : b));
    expect(undone({ list: two(), act, since: (l) => l.map((b) => sanitize(b)) }).a.tables).toEqual(["3"]);
  });

  it("the action's own lines go with it, so an undone no-show is not counted later", () => {
    const noShow = (l) => does(l, "a", { status: "cancelled", noShow: true }, ME, "no show");
    const r = undone({ list: two(), act: noShow, kind: "cancel", since: (l) => does(l, "a", { notes: "called" }, ANA, "edited: notes updated") });
    expect(r.a).toMatchObject({ status: "confirmed", noShow: false, notes: "called" });
    expect(r.a.history.map((h) => h.action)).toEqual(["edited: notes updated", "cancellation undone"]);
    // Cancelled the next week for another reason, with the flag gone, its history is what is read.
    expect(isNoShow(Object.assign({}, r.a, { status: "cancelled" }))).toBe(false);
  });

  it("blames another device only when it knows: you may have done it here, or the Optimiser", () => {
    const again = (by) => (l) => does(l, "a", { tables: ["7"] }, by, "moved to 7");
    const said = (by) => refused(undone({ list: two(), act: moved, since: again(by) }));
    expect([said(ANA), said(ME), said(null), said("auto")]).toEqual([UNDO_CONFLICT, UNDO_CHANGED, UNDO_CHANGED, UNDO_CHANGED]);
  });
  it("one that waited for the connection asks again, and the strip names who is in the way", () => {
    const late = (since) => {
      const post = moved(two());
      const plan = planUndo({ info: { snapshots: undoSnapshots(two(), post), primaryId: "a", kind: "move" }, getUser: () => ME, today: todayStr(), nowMins: NOW, stamp });
      plan.transform(post);
      return plan.report.replayRefusal(since(post));
    };
    expect(late((l) => does(l, "a", { size: 4 }, ANA))).toBe(null);
    expect(late((l) => does(l, "a", { tables: ["7"] }, ANA))).toBe("The Undo was not saved: A, 19:00 was changed on another device.");
    expect(late((l) => does(l, "a", { status: "cancelled" }, ANA))).toBe("The Undo was not saved: A, 19:00 was cancelled on another device.");
    expect(late((l) => l.filter((b) => b.id !== "a"))).toBe("The Undo was not saved: A, 19:00 was deleted on another device.");
  });

  // App's own function, run: what it does with the answer.
  describe("in App", () => {
    function press({ onScreen, found, held }) {
      const list = two(), post = moved(list), did = [];
      const env = {
        undoInfo: { snapshots: undoSnapshots(list, post), primaryId: "a", kind: "move" }, getUser: () => ME, today: todayStr(), nowMins: NOW,
        bookings: onScreen ? onScreen(post) : post,
        saveBookings: (next, silent, report) => { next(found ? found(post) : env.bookings); did.push(["save", silent, Object.keys(report)]); return !held; },
        dropUndo: () => did.push("pill down"), flashDragMsg: (t) => did.push(t), todayStr, nowMinutes: () => NOW, setViewDate: (d) => did.push(["day", d]),
        wa: { undoMovedReply: (id, b) => did.push(["reply", id, b.tables.join()]) },
      };
      compiler({ "delete-undo": undoLib })(APP_UNDO, [liftFunction(APP_UNDO, "undoLastAction")], env).undoLastAction();
      return did;
    }
    const APP_UNDO = appCode();
    const there = (l) => does(l, "a", { tables: ["7"] }, ANA);
    const saved = ["save", false, ["subject", "replayRefusal"]];
    it("saves it, takes the pill down and goes to the day the party is on", () => {
      expect(press({})).toEqual([saved, "pill down", ["day", TODAY], ["reply", "a", "3"]]);
    });
    it("refused on the day it shows: nothing is saved, and the sentence stands in the pill's place", () => {
      expect(press({ onScreen: there })).toEqual(["pill down", UNDO_CONFLICT]);
    });
    it("refused by the list the write found, a frame newer: said all the same", () => {
      expect(press({ found: there })).toEqual([saved, "pill down", UNDO_CONFLICT]);
    });
    it("held: the pill stays, as it always has", () => {
      expect(press({ held: true })).toEqual([saved]);
    });
  });
});

// ── v18.18.0 commit 16: a Reshuffle is always taken back by Undo ─────────────
// Reshuffle now runs on today and every later day, whatever the Optimiser switch
// says (Patryk: "Make sure the Reshuffle run can be reverted by Undo"). Each case
// runs App's own pipeline end to end: `planReshuffle`, the write through
// `withUndoDelta` with App's `undoDelta` (the prev side synced first), and the
// Undo through `planUndo`, with no
// Optimiser pass (that is what makes it safe on a day the Optimiser owns). The
// fixtures go through `sanitize`, the shape every stored booking is read in: a
// hand-made row lacks the flags a pass writes, and they would read as moves.
describe("a Reshuffle, undone", () => {
  const D = addDays(TODAY, 2);
  const NOW = 600;
  const stored = (id, time, size, tables, extra) => sanitize(Object.assign(
    { id, name: id.toUpperCase(), date: D, time, size, duration: 90, status: "confirmed", tables, history: [] }, extra || {}));
  const asMap = (list) => Object.fromEntries(list.map((b) => [b.id, b]));
  // saveMove's write and armUndo's info, then undoLastAction's plan.
  function reshuffleThenUndo(list, ctx) {
    const nowMins = (ctx && ctx.nowMins) || NOW;
    const plan = planReshuffle(Object.assign({ viewDate: D, tableBlocks: [], today: TODAY, nowMins, bookings: list, user: "u@x", stamp }, ctx || {}));
    const move = withUndoDelta(plan.transform, (prev, post) => undoSnapshots(syncLiveDurations(prev, TODAY, nowMins), post));
    const post = move.transform(list);
    const delta = move.delta();
    const undo = planUndo({ info: delta.length ? { snapshots: delta, primaryId: null, kind: "reshuffle" } : null, getUser: () => "u@x", today: todayStr(), nowMins, stamp });
    return { plan, post, delta, back: undo ? undo.transform(post) : null, undo };
  }
  // Four parties a keep pass left where they were put: each moves on a fresh pass.
  const scattered = () => [
    stored("a", "19:00", 2, ["13"]), stored("b", "19:00", 2, ["12"]),
    stored("c", "19:00", 4, ["10", "11"]), stored("d", "20:00", 2, ["9"]),
  ];

  it("a later day: every party moved, and Undo puts every one back as it was", () => {
    const list = scattered();
    const r = reshuffleThenUndo(list);
    expect(r.delta.map((b) => b.id).sort()).toEqual(["a", "b", "c", "d"]);
    const before = asMap(list);
    r.post.forEach((b) => expect(b.tables.join("+"), b.id).not.toBe(before[b.id].tables.join("+")));
    expect(asMap(r.back)).toEqual(asMap(list));
  });

  it("the Undo takes the view back to the reshuffled day, from wherever it is pressed", () => {
    expect(reshuffleThenUndo(scattered()).undo.party().date).toBe(D);
  });

  it("Reshuffle and unlock: the tables, the lock, the hand-placed flag and the history all come back", () => {
    const list = [stored("drag", "19:00", 2, ["13"], { _locked: true, _manual: true })].concat(scattered().slice(1));
    const r = reshuffleThenUndo(list, { unlock: true });
    const freed = r.post.find((b) => b.id === "drag");
    expect(freed._locked).toBe(false);
    expect(freed.history).toEqual([{ action: "unlocked by Reshuffle", by: "u@x" }]);
    const back = asMap(r.back).drag;
    expect(back).toEqual(list[0]);
    expect(back.history).toEqual([]);
    expect(asMap(r.back)).toEqual(asMap(list));
  });

  it("today: a seated party running over is not in the Undo, and everyone else comes back", () => {
    const nowMins = 15 * 60 + 20;
    const T = planReshuffle({ viewDate: TODAY, tableBlocks: [], today: TODAY, nowMins: 600 })
      .transform([stored("x", "15:15", 2, [], { date: TODAY })])[0].tables;
    const list = [
      stored("sat", "13:00", 2, T, { date: TODAY, status: "seated" }),   // booked to 14:30
      stored("next", "15:15", 2, ["9"], { date: TODAY }),
      stored("n2", "15:15", 2, ["13"], { date: TODAY }),
    ];
    const r = reshuffleThenUndo(list, { viewDate: TODAY, nowMins });
    expect(r.delta.map((b) => b.id).sort()).toEqual(["n2", "next"]);
    expect(r.undo.party().date).toBe(TODAY);
    // Every write syncs a seated party's live duration, the Undo's too: what comes
    // back is the day as the screen showed it before the press.
    expect(asMap(r.back)).toEqual(asMap(syncLiveDurations(list, TODAY, nowMins)));
    expect(asMap(r.back).sat.tables).toEqual(T);
  });

  it("a day with nothing to gain moves nobody, so there is no Undo to offer", () => {
    const settled = reshuffleThenUndo(scattered()).post;
    const r = reshuffleThenUndo(settled);
    expect(r.delta).toEqual([]);
    expect(r.undo).toBe(null);
  });

  it("a held Reshuffle that replays on a fresher list undoes to the fresher list", () => {
    const list = scattered();
    const plan = planReshuffle({ viewDate: D, tableBlocks: [], today: TODAY, nowMins: NOW, bookings: list, user: "u@x", stamp });
    const move = withUndoDelta(plan.transform, (prev, post) => undoSnapshots(syncLiveDurations(prev, TODAY, NOW), post));
    move.transform(list);
    // Meanwhile another device put b on table 11 by hand and locked it.
    const fresh = list.map((b) => (b.id === "b" ? Object.assign({}, b, { tables: ["11"], _manual: true, _locked: true }) : b));
    const post = move.transform(fresh);
    const back = planUndo({ info: { snapshots: move.delta(), primaryId: null, kind: "reshuffle" }, getUser: () => "u@x", today: todayStr(), nowMins: NOW, stamp }).transform(post);
    expect(asMap(back)).toEqual(asMap(fresh));
  });
});

// v18.14.0 (H5). The Undo is armed when the write lands, and a held write
// replays on a fresh list, so the delta has to be read inside the transform.
describe("withUndoDelta", () => {
  const moveA = (list) => list.map((b) => b.id === "a" ? Object.assign({}, b, { tables: ["9"] }) : b);
  const delta = (prev, post) => undoSnapshots(prev, post);

  it("has nothing to say until the transform has run", () => {
    expect(withUndoDelta(moveA, delta).delta()).toEqual([]);
  });
  it("answers for the list the write really ran on, after a replay on a fresh one", () => {
    const first = [bk("a", "13:00", ["1"])];
    const fresh = [bk("a", "13:00", ["2"])];
    const move = withUndoDelta(moveA, delta);
    move.transform(first);
    expect(move.delta()[0].before.tables).toEqual(["1"]);
    move.transform(fresh);
    expect(move.delta()[0].before.tables).toEqual(["2"]);
  });
  // An approved delete's toast is chosen from `delta` and `post` together. If `post`
  // kept the first run's list, it could claim a reshuffle that did not happen.
  it("hands back the list the replay produced", () => {
    const first = [bk("a", "13:00", ["1"])];
    const fresh = [bk("a", "13:00", ["2"]), bk("b", "14:00", ["3"])];
    const move = withUndoDelta(moveA, delta);
    expect(move.post()).toEqual([]);
    const ran = move.transform(first);
    expect(move.post()).toBe(ran);
    const replayed = move.transform(fresh);
    expect(move.post()).toBe(replayed);
    expect(move.post().map((b) => b.id)).toEqual(["a", "b"]);
  });
  it("runs the transform once per list, so the delta and the write share one optimiser pass", () => {
    let runs = 0;
    const move = withUndoDelta((list) => { runs++; return moveA(list); }, delta);
    const list = [bk("a", "13:00", ["1"])];
    const post = move.transform(list);
    expect(move.transform(list)).toBe(post);
    expect(runs).toBe(1);
  });
  it("knows how old it is, for a landing too late to offer an Undo", () => {
    vi.useFakeTimers();
    try {
      const move = withUndoDelta(moveA, delta);
      expect(move.age()).toBe(0);
      vi.advanceTimersByTime(11000);
      expect(move.age()).toBe(11000);
    } finally { vi.useRealTimers(); }
  });
  it("an action that moved nobody leaves an empty delta, which arms nothing", () => {
    const move = withUndoDelta((list) => list, delta);
    move.transform([bk("a", "13:00", ["1"])]);
    expect(move.delta()).toEqual([]);
  });
});

// v18.14.2: "David moved to 8 — Reilly reassigned." while seven others had moved too.
describe("what a move says", () => {
  const before = [
    { id: "d", name: "David", tables: ["6"] },
    { id: "m", name: "Mike", tables: ["1", "2"] },
    { id: "r", name: "Reilly", tables: ["8"] },
    { id: "s", name: "Sue", tables: ["3"], notes: "x" },
  ];
  const seat = (id, tables) => before.map((b) => b.id === id ? Object.assign({}, b, { tables }) : b);
  const delta = (post) => undoSnapshots(before, post);

  it("says the lead alone when nobody else moved", () => {
    expect(moveSentence("David moved to 8", [])).toBe("David moved to 8.");
  });
  it("names one party, then two, then the first and a count", () => {
    expect(moveSentence("D moved to 8", ["R"])).toBe("D moved to 8 — R moved.");
    expect(moveSentence("D moved to 8", ["R", "M"])).toBe("D moved to 8 — R and M moved.");
    expect(moveSentence("David moved to 8", ["Reilly", "A", "B", "C", "E", "F", "G"]))
      .toBe("David moved to 8 — Reilly and 6 others moved.");
  });
  it("leaves out the party the action moved, and leads with whoever it displaced", () => {
    const post = [{ id: "d", name: "David", tables: ["8"] }, { id: "m", name: "Mike", tables: ["4", "5"] },
      { id: "r", name: "Reilly", tables: ["6"] }, before[3]];
    expect(movedNames(before.slice(0, 3), post, "d", [{ id: "r" }])).toEqual(["Reilly", "Mike"]);
  });
  it("counts a table moved, not a field changed: a delta entry can be anything else", () => {
    const post = seat("x", []);
    expect(movedNames([before[3]], post, "d", [])).toEqual([]);
  });
  it("does not count the same tables handed back in another order", () => {
    expect(movedNames([before[1]], seat("m", ["2", "1"]), "d", [])).toEqual([]);
  });
  it("skips a party the write removed", () => {
    expect(movedNames([before[3]], before.filter((b) => b.id !== "s"), "d", [])).toEqual([]);
  });
  it("keeps a plan's own sentence when it has no lead: a swap has already named both", () => {
    expect(landedSentence({ done: "A and B — tables swapped." }, "A and B — tables swapped.", delta(seat("m", ["7"])), "d"))
      .toBe("A and B — tables swapped.");
    expect(landedSentence(undefined, "Tables re-optimised.", delta(seat("m", ["7"])), null)).toBe("Tables re-optimised.");
  });
  it("finishes a lead from what the write moved, whoever else it changed or removed", () => {
    expect(landedSentence({ lead: "David moved to 6", moved: [] }, "stale", delta(seat("m", ["7"])), "d"))
      .toBe("David moved to 6 — Mike moved.");
    const more = seat("m", ["7"]).filter((b) => b.id !== "r").map((b) => b.id === "s" ? Object.assign({}, b, { notes: "y" }) : b);
    expect(landedSentence({ lead: "D · 19:00 → 19:30", moved: [], retime: true }, "stale", delta(more), "d")).toBe("D · 19:00 → 19:30 · moved Mike");
  });
});

// What App still does itself, read from its source (no DOM here).
describe("the wiring", () => {
  const APP = appCode().replace(/\s+/g, "");
  const slice = (from, to) => { const i = APP.indexOf(from); return APP.slice(i, APP.indexOf(to, i)); };

  it("delBooking asks planDelete, parks the skipDate before the write and stops when it is refused", () => {
    const body = slice("functiondelBooking(", "constanyModal");
    expect(body.startsWith('functiondelBooking(id){if(deleteRefused(id,"delBooking"))returnfalse;')).toBe(true);
    const skipAt = body.indexOf("constokSkip=addSkipDate(plan.skip.ruleId,plan.skip.date,true,via||undefined);");
    const saveAt = body.indexOf("constok=move?saveBookings(move.transform,false,deleteReport(id,{via:via,onLanded:function(){");
    expect(skipAt).toBeGreaterThan(-1);
    expect(saveAt).toBeGreaterThan(skipAt);
    expect(body.slice(skipAt, saveAt)).toContain("if(!okSkip){setWriteWarning(");
    // A person holding the right writes exactly what they did before phase 10.
    expect(body).toContain("}})):saveBookings(plan.transform,false,deleteReport(id,{skip:marks&&plan.skip?plan.skip:null,onDiscarded:function(){withdrawUndo(pill);}}));setConfirmDel(null);");
    // v18.17.0 (I): the toast claims a reshuffle only when the pass moved somebody else.
    expect(body).toContain('functiondone(moved,delta){flash(moved?null:"saved");pill=armUndo(delta,id,"delete",false);}');
    expect(body).toContain("if(ok&&!via)done(movedOthers(bookings,postDel,[id]),undoDelta(bookings,postDel));");
    expect(body).not.toContain("rehomeGuestTags(");
    expect(body).not.toContain("bookingsAfterAction(");
  });
  // v19.0.0 phase 10. The rules ask Delete bookings of the account that WRITES, so
  // an approved delete goes over the approver's connection, its skip date with it
  // and first. That connection's write has no copy on this one, so its Undo waits
  // for the landing, from the delta its transform made, and a landing later than
  // the pill would have lasted offers nothing.
  it("an approved delete writes over the approver's connection and arms its Undo when it lands", () => {
    const body = slice("functiondelBooking(", "constanyModal");
    expect(body).toContain('constmarks=can("recurringManage");constvia=can("bookingDelete")&&(marks||!weekReturns(bookings.find(function(x){returnx.id===id;})))?null:approvalVia("bookingDelete");');
    // The mark is written only by somebody who may.
    expect(body).toContain("if(plan.skip&&(via||marks)){");
    expect(body.indexOf("constvia=")).toBeLessThan(body.indexOf("addSkipDate("));
    expect(body).toContain("constmove=via?withUndoDelta(plan.transform,undoDelta):null;");
    expect(body).toContain("saveBookings(move.transform,false,deleteReport(id,{via:via,onLanded:function(){if(move.age()<=(generalSettings.undoSecs||10)*1000)done(movedOthers(move.delta().map(function(s){returns.before;}),move.post(),[id]),move.delta());}}))");
    expect(body.match(/done\(/g), "declared, armed on landing, armed at the dispatch").toHaveLength(3);
  });
  it("both doors ask the one question, and a standing booking's approver holds standing bookings too", () => {
    expect(APP).toContain('functionrequestDelete(id){if(deleteRefused(id,"requestDelete"))return;setConfirmDel(id);}');
    const body = slice("functiondeleteRefused(", "functiondelBooking(");
    expect(body).toContain('returnrefused("bookingDelete",Object.assign({again:later(door,id),must:b&&b.recurringId&&b.recurringDate?["recurringManage"]:[],own:weekReturns(b)?["recurringManage"]:[],why:"Thisisoneweekofastandingbooking."},askAbout(id)));');
    // `skip` is the same pair of fields, so the rule asked for is the rule written.
    const standing = bk("s", "20:00", ["3"], { recurringId: "R", recurringDate: TODAY });
    expect(del("s", [standing]).skip).toEqual({ ruleId: "R", date: TODAY });
    expect(del("s", [bk("s", "20:00", ["3"], { recurringId: "R" })]).skip).toBe(null);
  });
  // The date came from the clock and the minutes from the app, up to 15 seconds behind it: on
  // a night that closes at one, 23:59 of the wrong day, and a visit's length read as changed.
  it("an Undo pressed just after midnight, before the app's clock has ticked, is not refused", () => {
    const EVE = "2027-01-15";
    setHourExceptions({ [EVE]: { open: 13, close: 25, closed: false } });
    vi.useFakeTimers({ now: new Date(2027, 0, 16, 0, 0, 5) });
    try {
      const was = sanitize({ ...bk("a", "22:00", ["3"], { status: "seated", duration: 118, originalDuration: 90, customDur: 118 }), date: EVE });
      const left = { ...was, duration: 60, customDur: 60 }, grown = { ...left, duration: 119, customDur: 119 };
      const plan = planUndo({ info: { snapshots: undoSnapshots([was], [left]), primaryId: "a", kind: "edit" }, getUser: () => "u@x", today: EVE, nowMins: 1439, stamp });
      plan.transform([grown]);
      expect(plan.refusal()).toBe("");
    } finally { vi.useRealTimers(); setHourExceptions({}); }
  });
  it("an Undo that waited gives a seated party the length it has by then", () => {
    const was = sanitize(bk("a", "18:00", ["3"], { status: "seated", duration: 60, originalDuration: 60 }));
    const left = { ...was, duration: 90, customDur: 90 }, grown = { ...left, duration: 140, customDur: 140 };
    const plan = planUndo({ info: { snapshots: undoSnapshots([was], [left]), primaryId: "a", kind: "edit" }, getUser: () => "u@x",
      today: TODAY, nowMins: 20 * 60, clock: () => ({ today: TODAY, nowMins: 20 * 60 + 20 }), stamp });
    plan.transform([left]);
    expect(plan.report.replayRefusal([grown])).toBe(null);
  });
  it("undoLastAction asks planUndo and never re-places the day", () => {
    const body = slice("functionundoLastAction(", "functionmanualAssign(");
    expect(body).toContain("constplan=planUndo({info:undoInfo,getUser:getUser,today:today,nowMins:nowMins,clock:function(){constat=newDate();return{today:todayStr(at),nowMins:nowMinutes(at)};}});");
    expect(body).not.toContain("bookingsAfterAction(");
  });
});

// v18.6.0: Delete customer. The rules are paused before the anonymise and
// removed after it lands; a discard resumes the ones this delete paused.
describe("planCustomerDelete", () => {
  const PHONE = "+34 600 555 186";
  const rule = (id, extra) => Object.assign({ id, name: "Ana", phone: PHONE, active: true, weekday: 5, time: "20:00", size: 2 }, extra || {});
  const book = (id, extra) => Object.assign({ id, name: "Ana", phone: PHONE, date: "2026-10-17", time: "20:00", size: 2, status: "confirmed", notes: "nut allergy", history: [] }, extra || {});
  const rules = [rule("RA"), rule("RP", { active: false }), rule("RX", { phone: "+34 600 000 999" })];
  const list = [book("b1", { recurringId: "RA" }), book("b2"), book("x1", { name: "Other", phone: "+34 600 000 999" })];
  const plan = planCustomerDelete(rules, list, { phone: PHONE });

  it("removes every rule of the customer, and pauses only the ones running now", () => {
    expect(plan.remove).toEqual(["RA", "RP"]);
    expect(plan.pause).toEqual(["RA"]);
  });
  it("anonymises their bookings and nobody else's", () => {
    const out = plan.transform(list);
    expect(out[0].name).toBe("Data removed");
    expect(out[0].phone).toBe("");
    expect(out[1].name).toBe("Data removed");
    expect(out[2]).toBe(list[2]);
  });
  it("a customer with no standing booking has nothing to pause or remove", () => {
    const p = planCustomerDelete(rules, list, { phone: "+34 600 000 111" });
    expect(p.remove).toEqual([]);
    expect(p.pause).toEqual([]);
    expect(planCustomerDelete(null, list, { phone: PHONE }).pause).toEqual([]);
  });
  it("App erases nothing until the write has landed, and resumes the paused rules on a discard", () => {
    const APP = appCode().replace(/\s+/g, "");
    const at = APP.indexOf("functiondeleteCustomer(");
    const body = APP.slice(at, APP.indexOf("functionopenNewWith(", at));
    const landed = body.indexOf("onLanded:function(){");
    const discarded = body.indexOf("onDiscarded:function(){if(plan.pause.length)setRulesActive(plan.pause,true);}");
    expect(landed).toBeGreaterThan(body.indexOf("saveBookings(plan.transform,false,{"));
    expect(discarded).toBeGreaterThan(landed);
    for (const erase of ["removeRules(plan.remove)", "saveWaitlist(", "wa.eraseConversation(key)", "redactGuest("]) {
      const i = body.indexOf(erase);
      expect(i, erase).toBeGreaterThan(landed);
      expect(i, erase).toBeLessThan(discarded);
      expect(body.indexOf(erase, i + 1), erase + " once").toBe(-1);
    }
  });
});
