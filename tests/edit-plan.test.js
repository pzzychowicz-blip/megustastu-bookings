// tests/edit-plan.test.js — v19.0.1: two service faults in the edit form's save,
// each run through `applyEdit` (lib/booking-save.js), the plan `doSaveEdit`
// writes. Dates are derived from today: "Optimiser off" only means anything for
// today (`optimizerActiveFor`).
import { describe, it, expect } from "vitest";
import { applyEdit, draftRefusal, ERASED_REFUSAL } from "../src/lib/booking-save.js";
import { anonymizeBooking } from "../src/lib/customers.js";
import { draftFromBooking } from "../src/lib/booking-fields.js";
import { todayStr } from "../src/lib/day.js";
import { unplacedReason } from "../src/lib/unplaced.js";
import { bookingsAfterAction } from "../src/lib/booking-logic.js";
import { ALL_TABLES } from "../src/lib/constants.js";

const D = todayStr();
const base = { phone: "", preference: "auto", notes: "", history: [], preferredTables: [], customDur: null, deposit: 0, voucherCode: "", tags: [], guestTags: [] };
const mk = (id, over) => Object.assign({}, base, { id, name: id, date: D, time: "19:00", scheduledTime: "19:00", size: 2, duration: 90, originalDuration: 90, status: "confirmed", tables: [], _locked: false, _manual: false, _conflict: false }, over);
const edit = (list, id, change, o) => applyEdit(Object.assign({
  list, live: list, id, draft: Object.assign(draftFromBooking(list.find((b) => b.id === id)), change),
  blocks: [], swap: null, autoOptimizer: true, today: D, nowMins: 13 * 60, phonePrefix: "", getUser: () => "t", tagList: [],
}, o));
const after = (plan, list, id) => plan.next(list).find((b) => b.id === id);

// Phase 2: a party seated at 12:50 (its seat time is its time) completes from
// the form. `draftRefusal` no longer asks an unchanged time the hours, and the
// plan itself accepted it all along, with the Optimiser on and off.
describe("an early-seated party completes from the form (v19.0.1 phase 2)", () => {
  for (const autoOptimizer of [true, false]) {
    it("Optimiser " + (autoOptimizer ? "on" : "off"), () => {
      const s = mk("s", { time: "12:50", scheduledTime: "12:50", status: "seated", tables: ["4"], _locked: true });
      const list = [s];
      const draft = Object.assign(draftFromBooking(s), { status: "completed" });
      expect(draftRefusal(draft, null, s)).toBe(null);
      const plan = edit(list, "s", { status: "completed" }, { autoOptimizer, nowMins: 14 * 60 });
      expect(plan.refusal).toBeFalsy();
      const out = after(plan, list, "s");
      expect(out.status).toBe("completed");
      expect(out.tables).toStrictEqual(["4"]);
    });
  }
});

// Phase 3: Rick, Tue 01.12, from Patryk's PROD backup. A walk-in on table 8 ran
// over Rick's 20:00 start, the reconciler took Rick off it at 20:01 (`tables:
// []`, `_conflict: true`), the walk-in was completed at 20:25, and at 20:28 Rick
// was given table 8 three times in the FORM. With the Optimiser off the flag
// stayed, and he was drawn on 8 and in the Unplaced row at once.
describe("a table picked in the form takes the booking out of Unplaced (v19.0.1 phase 3)", () => {
  const grid = new Set(ALL_TABLES.map((t) => t.id));
  const walkin = mk("w8", { name: "Walkin", time: "18:19", scheduledTime: "18:19", size: 3, duration: 126, status: "completed", tables: ["8"], _locked: true, _manual: true });
  const rick = mk("rick", { name: "Rick", time: "20:00", scheduledTime: "20:00", tables: [], _conflict: true });
  for (const autoOptimizer of [false, true]) {
    it("Rick's own save, Optimiser " + (autoOptimizer ? "on" : "off"), () => {
      const list = [walkin, rick];
      const plan = edit(list, "rick", { manualTables: ["8"] }, { autoOptimizer, nowMins: 20 * 60 + 28 });
      expect(plan.refusal).toBeFalsy();
      const out = after(plan, list, "rick");
      expect(out.tables).toStrictEqual(["8"]);
      expect(out._conflict).toBe(false);
      expect(unplacedReason(out, grid)).toBe(null);
    });
  }
  it("an edit that picks no table leaves the flag as it was", () => {
    const list = [walkin, rick];
    const out = after(edit(list, "rick", { notes: "window" }, { autoOptimizer: false, nowMins: 20 * 60 + 28 }), list, "rick");
    expect(out.tables).toStrictEqual([]);
    expect(out._conflict).toBe(true);
  });
  it("the belt: the Optimiser-off pass derives the changed booking's flag from its tables, and only its", () => {
    const placed = Object.assign({}, rick, { tables: ["8"] });
    const other = mk("o", { time: "20:00", tables: ["5"], _conflict: true });
    const out = bookingsAfterAction([walkin, placed, other], D, [], "rick", false, false);
    expect(out.find((b) => b.id === "rick")._conflict).toBe(false);
    expect(out.find((b) => b.id === "o")._conflict).toBe(true);
    // Nothing to change: the input comes back, so no caller sees a write.
    const clean = [walkin, Object.assign({}, placed, { _conflict: false })];
    expect(bookingsAfterAction(clean, D, [], "rick", false, false)).toBe(clean);
  });
});

// v19.0.3 /code-review: "+ N earlier" opens Settings → Customers over the form,
// where Delete customer anonymises the booking the form is editing. The draft
// still holds the name, phone and notes, and a Save wrote them back.
describe("an erased guest's data is not saved back from an open form (v19.0.3)", () => {
  const live = mk("e", { name: "Hugo Castillo", phone: "+34 644038762", notes: "window seat" });
  const draft = draftFromBooking(live);
  const erased = anonymizeBooking(live);
  const run = (list, change) => applyEdit({
    list, live: list, id: "e", draft: Object.assign({}, draft, change),
    blocks: [], swap: null, autoOptimizer: true, today: D, nowMins: 13 * 60, phonePrefix: "", getUser: () => "t", tagList: [],
  });
  it("Save is refused once the row is anonymised", () => {
    expect(erased.anonymized).toBe(true);
    const plan = run([erased], { size: 3 });
    expect(plan.refusal && plan.refusal.message).toBe(ERASED_REFUSAL);
  });
  it("an anonymised booking whose draft carries nothing of the person still saves", () => {
    const plan = run([erased], Object.assign(draftFromBooking(erased), { status: "completed" }));
    expect(plan.refusal).toBeFalsy();
    expect(after(plan, [erased], "e").name).toBe(erased.name);
  });
  it("a replay after another device's Delete customer is refused", () => {
    const plan = run([live], { size: 3 });
    expect(plan.refusal).toBeFalsy();
    expect(plan.replayRefusal([live])).toBe(null);
    expect(plan.replayRefusal([erased])).toMatch(/data was removed/);
    expect(plan.replayRefusal([])).toMatch(/deleted/);
  });
});
