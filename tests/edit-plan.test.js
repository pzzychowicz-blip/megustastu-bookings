// tests/edit-plan.test.js — v19.0.1: two service faults in the edit form's save,
// each run through `applyEdit` (lib/booking-save.js), the plan `doSaveEdit`
// writes. Dates are derived from today: "Optimiser off" only means anything for
// today (`optimizerActiveFor`).
import { describe, it, expect } from "vitest";
import { applyEdit, draftRefusal } from "../src/lib/booking-save.js";
import { draftFromBooking } from "../src/lib/booking-fields.js";
import { todayStr } from "../src/lib/day.js";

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
