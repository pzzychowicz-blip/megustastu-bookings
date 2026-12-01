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
import { planDelete, planUndo, planCustomerDelete, withUndoDelta, movedNames, moveSentence, landedSentence, deleteWords, cancelWords } from "../src/lib/delete-undo.js";
import { undoSnapshots, syncLiveDurations, sanitize } from "../src/lib/booking-logic.js";
import { planReshuffle } from "../src/lib/manual-assign.js";
import { guestTagMap, guestTagsOf } from "../src/lib/customers.js";
import { sanitizeVoucher } from "../src/lib/vouchers.js";
import { todayStr, addDays } from "../src/lib/day.js";
import { appCode } from "./app-source.js";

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
    { info, getUser: () => { asked.push("user"); return "u@x"; }, nowMins: 20 * 60, stamp }, more || {}));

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
    expect(plan.date).toBe(TODAY);
    const back = plan.transform(post);
    expect(ids(back).sort()).toEqual(["a", "b"]);
    expect(byId(back, "a").history).toEqual([{ action: "deletion undone", by: "u@x" }]);
    expect(byId(back, "b")).toEqual(prev[1]);
  });
  it("a cancel and an edit: the snapshot replaces what is there, each with its own note", () => {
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
  it("restores verbatim: a booking made since then keeps its table, and nothing is re-placed", () => {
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
      expect(byId(back, "a")._locked).toBe(prev[0]._locked);
      expect(byId(back, "a").history).toEqual([{ action: note, by: "u@x" }]);
      expect(byId(back, "b").history).toEqual([]);
    }
  });
  it("a reshuffle acted on nobody, so everything comes back with no note at all", () => {
    const prev = [bk("a", "13:00", ["1"]), bk("b", "13:00", ["2"])];
    const post = [Object.assign({}, prev[0], { tables: ["2"] }), Object.assign({}, prev[1], { tables: ["1"] })];
    const plan = undo({ snapshots: undoSnapshots(prev, post), primaryId: null, kind: "reshuffle" });
    expect(plan.date).toBe(TODAY);
    const back = plan.transform(post);
    expect(back.map((x) => x.tables)).toEqual([["1"], ["2"]]);
    expect(back.map((x) => x.history)).toEqual([[], []]);
  });
  it("with no primary among the snapshots, the first one names the date", () => {
    const tomorrow = new Date(TODAY + "T00:00:00Z"); tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    const T = tomorrow.toISOString().slice(0, 10);
    const plan = undo({ snapshots: [bk("x", "13:00", ["1"], { date: T })], primaryId: "elsewhere", kind: "edit" });
    expect(plan.date).toBe(T);
  });
});

// ── v18.18.0 commit 16: a Reshuffle is always taken back by Undo ─────────────
// Reshuffle now runs on today and every later day, whatever the Optimiser switch
// says (Patryk: "Make sure the Reshuffle run can be reverted by Undo"). Each case
// runs App's own pipeline end to end: `planReshuffle`, the write through
// `withUndoDelta` with App's `undoDelta` (the prev side synced first), and the
// Undo through `planUndo`, which restores the snapshots verbatim, with no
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
    const undo = planUndo({ info: delta.length ? { snapshots: delta, primaryId: null, kind: "reshuffle" } : null, getUser: () => "u@x", nowMins, stamp });
    return { plan, post, delta, undo, back: undo ? undo.transform(post) : null };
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
    expect(reshuffleThenUndo(scattered()).undo.date).toBe(D);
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
    expect(r.undo.date).toBe(TODAY);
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
    const back = planUndo({ info: { snapshots: move.delta(), primaryId: null, kind: "reshuffle" }, getUser: () => "u@x", nowMins: NOW, stamp }).transform(post);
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
    expect(move.delta()[0].tables).toEqual(["1"]);
    move.transform(fresh);
    expect(move.delta()[0].tables).toEqual(["2"]);
  });
  // A held write's sentence is finished from `delta` and `post` together. If `post`
  // kept the first run's list, a party moved only on the replay would go unnamed.
  it("hands back the list the replay produced, the one the sentence reads", () => {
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
    expect(landedSentence({ done: "A and B — tables swapped." }, "A and B — tables swapped.", before, before, "d"))
      .toBe("A and B — tables swapped.");
    expect(landedSentence(undefined, "Tables re-optimised.", before, before, null)).toBe("Tables re-optimised.");
  });
  it("finishes a lead from what the write moved", () => {
    expect(landedSentence({ lead: "David moved to 6", moved: [] }, "stale", [before[1]], seat("m", ["7"]), "d"))
      .toBe("David moved to 6 — Mike moved.");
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
    const saveAt = body.indexOf("constok=move?saveBookings(move.transform,false,{via:via,onLanded:function(){");
    expect(skipAt).toBeGreaterThan(-1);
    expect(saveAt).toBeGreaterThan(skipAt);
    expect(body.slice(skipAt, saveAt)).toContain("if(!okSkip){setWriteWarning(");
    // A person holding the right writes exactly what they did before phase 10.
    expect(body).toContain("}}):saveBookings(plan.transform);setConfirmDel(null);");
    // v18.17.0 (I): the toast claims a reshuffle only when the pass moved somebody else.
    expect(body).toContain('functiondone(moved,delta){flash(moved?null:"saved");armUndo(delta,id,"delete",false);}');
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
    expect(body).toContain("saveBookings(move.transform,false,{via:via,onLanded:function(){if(move.age()<=(generalSettings.undoSecs||10)*1000)done(movedOthers(move.delta(),move.post(),[id]),move.delta());}})");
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
  it("undoLastAction asks planUndo and never re-places the day", () => {
    const body = slice("functionundoLastAction(", "functionmanualAssign(");
    expect(body).toContain("constplan=planUndo({info:undoInfo,getUser:getUser,nowMins:nowMins});");
    expect(body).toContain("constok=saveBookings(plan.transform);");
    expect(body).toContain("setViewDate(plan.date);");
    expect(body).not.toContain("bookingsAfterAction(");
    expect(body).not.toContain("applyUndo(");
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
