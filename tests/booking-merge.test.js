// tests/booking-merge.test.js — v19.3.0 (#2)
//
// Two devices, one booking: what the booking form's save writes when another device has
// changed the row since the form showed it. The first group is the scan's proof
// (`stale-form.test.js`, 2026-12-24) turned round: a form that only typed a note put a
// seated party back to Confirmed, undid a new phone, a deposit and a table, and revived a
// cancelled and a finished booking.
import { afterEach, describe, it, expect, vi } from "vitest";
import { applyEdit, ERASED_REFUSAL } from "../src/lib/booking-save.js";
import { BOOKING_MERGE, NOT_MERGED } from "../src/lib/booking-merge.js";
import { draftFromBooking, sanitize } from "../src/lib/booking-fields.js";
import { anonymizeBooking } from "../src/lib/customers.js";
import { followRow, mergeOnto, settleForSave, startFollow } from "../src/lib/draft-merge.js";
import { changedLine, clashAsk, keptSentence, sameAsk, whoChanged } from "../src/lib/merge-copy.js";
import { addDays, todayStr } from "../src/lib/day.js";

const D = todayStr();
const T = addDays(D, 7);   // a day the Optimiser owns
const bk = (o) => sanitize({ id: "a1", name: "Ana", phone: "+34600111222", date: D, time: "20:00", scheduledTime: "20:00", size: 2, duration: 90, originalDuration: 90, status: "confirmed", tables: ["3"], notes: "", history: [], updatedAt: 1, ...o });
const TAGS = { guest: [], occasion: [{ id: "o-birthday", label: "Birthday" }, { id: "o-work", label: "Work" }] };
const save = (from, change, list, o = {}) => applyEdit({
  id: "a1", draft: Object.assign(draftFromBooking(from), change), list, live: list, blocks: [], swap: null,
  autoOptimizer: false, today: D, nowMins: 18 * 60, phonePrefix: "", getUser: () => "me@mgt.test", tagList: TAGS, ...o,
});
const a1 = (list) => list.find((b) => b.id === "a1");
const pick = (b, ...keys) => Object.fromEntries(keys.map((k) => [k, b[k]]));
const NOTE = { notes: "window seat" };

// Both ways a save can meet the other device's change: while its form is open, which
// follows it, or between the press and the write that lands (`next` on newer data, which
// is what a held or refused save does).
const CASES = [
  ["seated them", { status: "seated", time: "20:07" }, ["status", "time", "tables"]],
  ["made it four, with a deposit, another phone and another table", { size: 4, tables: ["9"], phone: "+34699999999", deposit: 20 }, ["size", "tables", "phone", "deposit"]],
  ["cancelled it", { status: "cancelled" }, ["status", "tables"]],
  ["completed it, with a voucher", { status: "completed", voucherCode: "ABCD2345" }, ["status", "voucherCode"]],
];
describe("the other device changed it, and this form only added a note", () => {
  it.each(CASES)("%s: all of it stands, and the note is saved", (what, change, keys) => {
    const now = bk(change);
    const opened = draftFromBooking(bk());
    const form = followRow(BOOKING_MERGE, startFollow(bk()), Object.assign({}, opened, NOTE), opened, now, {}).draft;
    const known = save(now, form, [now]);
    expect(known.refusal).toBeUndefined();
    expect(pick(a1(known.fin), "notes", ...keys)).toEqual({ ...NOTE, ...pick(now, ...keys) });
    const late = save(bk(), NOTE, [bk()]);
    expect(pick(a1(late.next([now])), "notes", ...keys)).toEqual({ ...NOTE, ...pick(now, ...keys) });
    expect(late.landed()).toMatchObject({ kept: [], before: { id: "a1" }, after: NOTE });
  });
  afterEach(() => { vi.useRealTimers(); });
  it("and its history says only what this save changed, signed by whoever pressed it, when they did", () => {
    vi.useFakeTimers({ now: new Date(D + "T18:00:00Z") });
    let me = "me@mgt.test";
    const plan = save(bk(), NOTE, [bk()], { getUser: () => me });
    // It goes out ten minutes later, on a PIN device somebody else has unlocked by then.
    vi.setSystemTime(Date.now() + 600000);
    me = "luis@mgt.test";
    const late = a1(plan.next([bk({ size: 4, history: [{ at: "x", by: "ana@mgt.test", action: "edited: size 2→4" }] })])).history;
    expect(late).toEqual([
      { at: "x", by: "ana@mgt.test", action: "edited: size 2→4" },
      { at: D + "T18:00:00.000Z", by: "me@mgt.test", action: "edited: notes updated" },
    ]);
  });
});

describe("a save that goes out late, where both changed one thing", () => {
  const ana = [{ at: "2026-01-01T13:42:00.000Z", by: "ana@mgt.test", action: "edited" }];
  it("theirs stays, the rest is saved, and it is named", () => {
    const plan = save(bk(), { size: 4, ...NOTE }, [bk()]);
    const row = a1(plan.next([bk({ size: 5, history: ana })]));
    expect(pick(row, "size", "notes")).toEqual({ size: 5, ...NOTE });
    expect(row.history.map((h) => h.action)).toEqual(["edited", "edited: notes updated"]);
    const end = plan.landed();
    expect(keptSentence(BOOKING_MERGE, "Ana, 20:00", end.kept, end.by, { roles: [] })).toBe("Ana, 20:00: guests stayed 5, because ana changed it too. Your 4 was not saved.");
  });
  it("nothing of its own left to write: the list comes back as it was", () => {
    const plan = save(bk(), { size: 4 }, [bk()]);
    const fresh = [bk({ size: 5 })];
    expect(plan.next(fresh)).toBe(fresh);
    expect(plan.landed().kept.map((k) => k.key)).toEqual(["size"]);
  });
  it("a party that sat down meanwhile stays on its day", () => {
    const plan = save(bk(), { date: T, ...NOTE }, [bk()]);
    const row = a1(plan.next([bk({ status: "seated" })]));
    expect(pick(row, "date", "status", "notes")).toEqual({ date: D, status: "seated", ...NOTE });
    expect(plan.landed().kept.map((k) => k.key)).toEqual(["date"]);
  });
  it("nobody gives up a table to a Swap picked for a time that is no longer this booking's", () => {
    const holder = bk({ id: "b2", name: "Luis", time: "21:00", scheduledTime: "21:00", tables: ["4"] });
    const plan = save(bk(), { time: "21:00", manualTables: ["4"] }, [bk(), holder], { swap: [{ id: "b2", tables: ["4"] }] });
    expect(plan.refusal).toBeUndefined();
    const again = plan.next([bk({ time: "19:00", scheduledTime: "19:00" }), holder]);
    expect(a1(again).time).toBe("19:00");
    expect(again.find((b) => b.id === "b2").tables).toEqual(["4"]);
  });
  it("a lock put on it there stays, though the size changed here needs other tables", () => {
    const row = a1(save(bk(), { size: 5 }, [bk()]).next([bk({ tables: ["4"], _locked: true, _manual: true })]));
    expect(pick(row, "size", "_locked", "_manual")).toEqual({ size: 5, _locked: true, _manual: true });
    expect(row.tables).not.toEqual(["4"]);
  });
  it("an erased guest's booking takes nothing back", () => {
    const plan = save(bk({ notes: "n" }), { size: 4 }, [bk({ notes: "n" })]);
    expect(plan.replayRefusal([anonymizeBooking(bk({ notes: "n" }))])).toMatch(/this guest's data was removed/);
    expect(save(bk({ notes: "n" }), { size: 4 }, [anonymizeBooking(bk({ notes: "n" }))]).refusal.message).toBe(ERASED_REFUSAL);
  });
});

describe("what two devices changing one field means", () => {
  const open = (from, mine, to) => followRow(BOOKING_MERGE, startFollow(from), Object.assign(draftFromBooking(from), mine), draftFromBooking(from), to, {});
  const clashes = (from, mine, to) => { const f = open(from, mine, to); return f ? Object.keys(f.follow.clash) : []; };

  it("every key of the form is decided: merged, or left out with a reason", () => {
    const taken = BOOKING_MERGE.fields.flatMap((f) => (f.take ? Object.keys(f.take({})) : [f.key]));
    const form = Object.keys(draftFromBooking(bk()));
    expect(form.filter((k) => !taken.includes(k) && !NOT_MERGED[k])).toEqual([]);
    expect(taken.filter((k) => NOT_MERGED[k])).toEqual([]);
    Object.entries(NOT_MERGED).forEach(([k, why]) => { expect(form).toContain(k); expect(why.length).toBeGreaterThan(10); });
  });
  it("each one can be told apart, followed and said", () => {
    const other = { name: "Eva", phone: "+34699", date: T, time: "21:00", size: 5, preference: "indoor", customDur: 150, status: "pending", preferredTables: ["4"], notes: "Nuts", tags: ["o-work"], deposit: "20", voucherCode: "ABCD2345", guestId: "g9", tables: ["9"] };
    const was = { ...BOOKING_MERGE.view(bk()) };
    BOOKING_MERGE.fields.forEach((f) => {
      expect(Object.keys(other), f.key).toContain(f.key);
      const now = { ...was, [f.key]: other[f.key] };
      const same = f.same || ((a, b) => a[f.key] === b[f.key]);
      expect([same(was, was, {}), same(was, now, {})], f.key).toEqual([true, false]);
      if (f.text) expect(f.text(now, { tagList: TAGS }), f.key).not.toBe(f.text(was, { tagList: TAGS }));
      else expect(f.told(), f.key).toBe(false);
    });
  });

  it("tables: only somebody's own choice there is a clash, and a line", () => {
    const pickHere = { manualTables: ["5"] };
    expect(clashes(bk(), pickHere, bk({ tables: ["4"] }))).toEqual([]);
    expect(clashes(bk(), pickHere, bk({ tables: ["4"], _locked: true }))).toEqual(["tables"]);
    expect(clashes(bk(), { _clearManual: true }, bk({ tables: ["4"], _manual: true }))).toEqual(["tables"]);
    expect(clashes(bk(), pickHere, bk({ tables: ["5"], _locked: true }))).toEqual([]);
    const moved = open(bk(), {}, bk({ tables: ["4"] })), placed = open(bk(), {}, bk({ tables: ["4"], _locked: true }));
    expect(changedLine(BOOKING_MERGE, moved.follow, moved.draft, {})).toBe(null);
    expect(changedLine(BOOKING_MERGE, placed.follow, placed.draft, {}).items).toEqual(["tables 3 → 4"]);
    expect([placed.draft.manualTables, placed.draft._clearManual]).toEqual([[], undefined]);
  });
  it("tables: theirs is no pick and no Clear", () => {
    expect(BOOKING_MERGE.fields.find((f) => f.key === "tables").take()).toEqual({ manualTables: [], _clearManual: false });
  });
  it("duration: a seat that moved the start did not choose another length", () => {
    const seated = bk({ status: "seated", time: "19:45", duration: 105, originalDuration: 105, customDur: 105 });
    expect(clashes(bk(), { customDur: 120 }, seated)).toEqual([]);
    expect(clashes(bk(), { customDur: 120 }, bk({ duration: 150, originalDuration: 150, customDur: 150 }))).toEqual(["customDur"]);
    // Not touched here, the form shows what is stored, as it would opened now.
    expect(open(bk(), {}, seated).draft).toMatchObject({ customDur: 105, time: "19:45", status: "seated" });
  });
  // The app writes a party that stays on longer, every minute (usePersistence).
  it("duration: a party still at the table past its time is not somebody's change", () => {
    const seated = bk({ status: "seated", time: "19:45", duration: 105, originalDuration: 105, customDur: 105 });
    const later = sanitize({ ...seated, duration: 131, customDur: 131 });
    expect(open(seated, {}, later)).toBe(null);
    expect(open(seated, { customDur: 150 }, later)).toBe(null);
  });
  it("phone: the same number typed two ways is one number", () => {
    expect(open(bk(), {}, bk({ phone: "+34 600 111 222" }))).toBe(null);
    expect(clashes(bk(), { phone: "+34 600 000 000" }, bk({ phone: "+34600000000" }))).toEqual([]);
  });
  it("occasions: both devices' taps apply, an added one and one taken off", () => {
    const m = mergeOnto(BOOKING_MERGE, bk({ tags: ["o-birthday"] }), Object.assign(draftFromBooking(bk()), { tags: [] }), bk({ tags: ["o-birthday", "o-work"] }), {});
    expect([m.draft.tags, m.kept]).toEqual([["o-work"], []]);
  });
  it("notes: both are saved, and nothing is asked", () => {
    const f = open(bk(), { notes: "Birthday" }, bk({ notes: "Nuts" }));
    expect(settleForSave(BOOKING_MERGE, f.follow, f.draft, {})).toMatchObject({ asks: [], draft: { notes: "Nuts\nBirthday" } });
    expect(a1(save(bk(), { notes: "Birthday" }, [bk()]).next([bk({ notes: "Nuts" })])).notes).toBe("Nuts\nBirthday");
  });
});

// ── The words ────────────────────────────────────────────────────────────────
describe("what is said about it", () => {
  const ROLES = [{ uid: "u1", email: "ana@mgt.test", name: "Ana" }, { uid: "u2", email: "luis@mgt.test" }];
  const ctx = { me: "me@mgt.test", roles: ROLES, currency: "€", tagList: TAGS };
  const at = "2026-01-01T13:42:00.000Z";
  const by = (who, o) => bk({ ...o, history: [{ at, by: who, action: "edited" }] });
  const open = (from, mine, to) => followRow(BOOKING_MERGE, startFollow(from), Object.assign(draftFromBooking(from), mine), draftFromBooking(from), to, {});
  const lineOf = (f) => changedLine(BOOKING_MERGE, f.follow, f.draft, ctx);

  it("names whoever is known and is not you", () => {
    expect(whoChanged(["ana@mgt.test"], ctx)).toBe("Ana");
    expect(whoChanged(["ana@mgt.test", "luis@mgt.test"], ctx)).toBe("Ana and luis");
    expect(whoChanged(["auto"], ctx)).toBe("the app");
    [[], null, ["ME@mgt.test"], ["staff"], [""], ["ana@mgt.test", "me@mgt.test"]].forEach((x) => expect(whoChanged(x, ctx)).toBe(""));
  });
  it("the line: who, when, and each field from and to", () => {
    const l = lineOf(open(bk(), {}, by("ana@mgt.test", { size: 5, deposit: 20, notes: "Nuts", tags: ["o-birthday"] })));
    expect(l.lead).toMatch(/^Ana changed this booking at \d\d:42:$/);
    expect(l.items).toEqual(["guests 2 → 5", "notes updated", "occasion none → Birthday", "deposit 0\u00a0€ → 20\u00a0€"]);
    expect(lineOf(open(bk(), {}, by("me@mgt.test", { size: 5 }))).lead).toMatch(/^Changed on another device at \d\d:42:$/);
    expect(lineOf(open(bk({ status: "seated" }), {}, by("auto", { status: "completed" }))).lead).toMatch(/^The app changed this booking at/);
    expect(lineOf(open(bk({ status: "seated" }), {}, by("auto", { status: "completed" }))).items).toEqual(["status Seated → Completed"]);
  });
  it("the line shows a note this person cannot see in the box they are typing in", () => {
    const f = open(bk(), { notes: "Birthday" }, by("ana@mgt.test", { notes: "Allergic to nuts" }));
    expect(lineOf(f)).toEqual({ lead: "", items: [], also: "Ana added to the notes: “Allergic to nuts”. Save keeps both texts." });
    const long = open(bk(), { notes: "Birthday" }, by("me@mgt.test", { notes: "x".repeat(200) }));
    expect(lineOf(long).also).toMatch(/^Another device added to the notes: “x{89}…”/);
    expect(changedLine(BOOKING_MERGE, null, {}, ctx)).toBe(null);
  });
  it("the window: one field, several, and somebody unnamed", () => {
    const one = clashAsk(BOOKING_MERGE, open(bk(), { size: 4 }, by("ana@mgt.test", { size: 5 })).follow, Object.assign(draftFromBooking(bk()), { size: 4 }), ctx);
    expect(one).toMatchObject({ keys: ["size"], rows: [{ key: "size", label: "Guests", mine: "4", theirs: "5" }], sentence: "You and Ana both changed the number of guests of this booking. Which is right?" });
    expect(one.theirs).toMatch(/^Theirs · Ana, \d\d:42$/);
    const mine = { size: 4, time: "21:00", notes: "Rewritten" };
    const f = open(bk({ notes: "Window" }), mine, by("me@mgt.test", { size: 5, time: "20:30", notes: "Nuts" }));
    const many = clashAsk(BOOKING_MERGE, f.follow, f.draft, ctx);
    expect(many.sentence).toBe("The time, number of guests and notes of this booking were changed on another device too. Which are right?");
    expect(many.theirs).toMatch(/^Theirs · \d\d:42$/);
    const status = open(bk(), { status: "seated" }, by("me@mgt.test", { status: "cancelled" }));
    expect(clashAsk(BOOKING_MERGE, status.follow, status.draft, ctx).sentence).toBe("The status of this booking was changed on another device too. Which is right?");
    // Notes are "they", one field or not.
    const notes = open(bk({ notes: "Window" }), { notes: "Rewritten" }, by("ana@mgt.test", { notes: "Nuts" }));
    expect(clashAsk(BOOKING_MERGE, notes.follow, notes.draft, ctx).sentence).toBe("You and Ana both changed the notes of this booking. Which are right?");
    expect(sameAsk(one, one) && !sameAsk(one, many) && !sameAsk(one, null)).toBe(true);
    expect(clashAsk(BOOKING_MERGE, startFollow(bk()), draftFromBooking(bk()), ctx)).toBe(null);
  });
  it("the strip: several at once, and a note is quoted because it is gone", () => {
    const m = mergeOnto(BOOKING_MERGE, bk({ notes: "Window" }), Object.assign(draftFromBooking(bk()), { size: 4, notes: "Rewritten" }), bk({ size: 5, notes: "Nuts" }), {});
    expect(keptSentence(BOOKING_MERGE, "Ana, 20:00", m.kept, [], ctx)).toBe("Ana, 20:00: another device changed the same things. Kept: guests 5, notes “Nuts”. Not saved: your guests 4, notes “Rewritten”.");
    expect(keptSentence(BOOKING_MERGE, "", m.kept.slice(1), ["ana@mgt.test"], ctx)).toBe("notes stayed “Nuts”, because Ana changed them too. Your “Rewritten” was not saved.");
    expect(keptSentence(BOOKING_MERGE, "x", [], [], ctx)).toBe(null);
  });
});
