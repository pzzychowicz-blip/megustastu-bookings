// tests/recurring.test.js
//
// v18.3.3 — standing (weekly) bookings.
//
// B2: "Repeat weekly" wrote its rule BEFORE the new-booking save's capacity
// refusals, so a refused save left the rule behind, the generator then created
// the booking the form had just refused, and every further tap on Save added
// another rule. Measured on DEV before the fix: one refused save plus Confirm on
// the "Kitchen may be busy" its generated booking raised = two rules. There is
// no DOM test environment here (tests/CLAUDE.md), so the save's ORDER is pinned
// by reading `doSaveNew` with its comments stripped. v18.3.4: the save's
// decisions are `buildBooking` (src/lib/booking-save.js), run below; what is
// still read is the order App carries them out in.
//
// B3: a rule had no start, so the generator booked every matching weekday from
// TODAY. Measured on DEV before the fix: "Repeat weekly" on Thu 22 Oct also
// booked 1, 8 and 15 Oct. `dueOccurrences` is the generator's decision, pure.
// The dates below are arguments, never compared with a live clock, so they are
// arithmetic fixtures and safe as literals (tests/CLAUDE.md's date row).

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { dueOccurrences, weekComesBack, ruleStart, withOccurrences, rulesOfCustomer, sanitizeRule, sanitizeRecurring } from "../src/lib/recurring.js";
import { todayStr } from "../src/lib/day.js";
import { setWeekHours, DEFAULT_WEEK_HOURS, EMPTY_FORM, ALL_TABLES } from "../src/lib/constants.js";
import { buildBooking } from "../src/lib/booking-save.js";
import * as recurringLib from "../src/lib/recurring.js";
import * as activity from "../src/lib/activity.js";
import * as activitySink from "../src/lib/activitySink.js";
import * as dbError from "../src/lib/dbError.js";
import { liftFunction, compiler } from "./lift.js";
import { appCode } from "./app-source.js";

const APP = appCode();

// The body of `doSaveNew`, from its declaration to the next top-level function.
function doSaveNewBody() {
  const start = APP.indexOf("function doSaveNew(");
  const end = APP.indexOf("function doSave(", start);
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return APP.slice(start, end);
}

const followBody = () => APP.slice(APP.indexOf("function followBooking("), APP.indexOf("function doSaveNew("));

describe("Repeat weekly writes its rule only once the save cannot be refused (B2)", () => {
  it("calls addRule exactly once in doSaveNew", () => {
    // v19.3.0 (#1): in what its landing calls, which a page opened later calls too.
    expect(doSaveNewBody()).not.toContain("addRule(");
    expect(followBody().split("addRule(").length - 1).toBe(1);
  });

  // v18.4.6: and only once the booking has LANDED. The one `addRule` is the
  // booking write's `onLanded`, so it cannot run for a refused save (nothing
  // is dispatched) or for a booking that never reaches the server.
  it("calls it from the booking write's onLanded, after every refusal", () => {
    const body = doSaveNewBody();
    const lastRefusal = body.lastIndexOf("setError(");
    const write = body.indexOf("saveBookings(plan.next,false,");
    expect(lastRefusal).toBeGreaterThan(-1);
    expect(write).toBeGreaterThan(lastRefusal);
    // v18.4.8: the report carries more than the rule (the waitlist party).
    // v19.3.0 (#1): all of it is `followBooking`, from the data kept beside the booking.
    expect(body).toMatch(/const after=\{id:plan\.id,rule:plan\.rule\|\|null,/);
    expect(body.slice(write)).toMatch(/onLanded:function\(\)\{followBooking\(after\);\}/);
    // And never a second rule for one booking, whose answer can be lost and asked again.
    expect(followBody()).toContain("if(after.rule&&!recurring.rules.some(function(r){return r.id===after.rule.id;})) addRule(after.rule);");
  });

  // v18.3.4: the rule and the booking are `buildBooking`'s, so these run it.
  const D = "2099-06-17";   // a Wednesday the optimiser owns
  const save = (list, o) => buildBooking({
    list, draft: Object.assign({}, EMPTY_FORM, { name: "Weekly", date: D, time: "20:00", repeatWeekly: true }, o),
    blocks: [], swap: null, autoOptimizer: true, phonePrefix: "+34", getUser: () => "t",
  });

  it("stamps the first occurrence with the id the rule is written under", () => {
    const plan = save([]);
    const first = plan.fin.find((b) => b.id === plan.id);
    expect(plan.rule.id).toBeTruthy();
    expect(first.recurringId).toBe(plan.rule.id);
    expect(first.recurringDate).toBe(D);
  });

  it("a refused save has no rule to write", () => {
    // Every table held at 20:00 by a party nobody can move.
    const full = ALL_TABLES.map((t, i) => ({
      id: "f" + i, name: "F" + i, date: D, time: "20:00", size: 2, duration: 90, status: "confirmed",
      tables: [t.id], _locked: true, _manual: true, preferredTables: [], history: [],
    }));
    expect(save(full)).toEqual({ refusal: { message: "Could not assign a table — try manual assignment." } });
    expect(save([], { repeatWeekly: false }).rule).toBe(null);
  });
});

// ── B3: where a rule starts ─────────────────────────────────────────────────

const TODAY = "2026-10-01";          // a Thursday (getUTCDay 4)
const rule = (over) => Object.assign(
  { id: "R1", name: "Ana", phone: "", size: 2, weekday: 4, time: "20:00",
    preference: "auto", notes: "", active: true, skipDates: [], createdAt: 1 }, over);
// The booking "Repeat weekly" was ticked on: a genId id, stamped with the rule.
const formBooking = (date) => ({ id: "m" + date, recurringId: "R1", recurringDate: date, date });
// One the generator made: the deterministic id.
const genBooking = (date) => ({ id: "rR1_" + date, recurringId: "R1", recurringDate: date, date });
const dates = (due) => due.map((o) => o.date);

describe("ruleStart", () => {
  it("is the rule's own startDate when it has one", () => {
    expect(ruleStart(rule({ startDate: "2026-10-22" }), [])).toBe("2026-10-22");
  });
  it("is the earliest booking the FORM stamped, for an older rule", () => {
    expect(ruleStart(rule(), [genBooking("2026-10-08"), formBooking("2026-10-22"), formBooking("2026-10-29")]))
      .toBe("2026-10-22");
  });
  it("ignores the generator's own bookings", () => {
    expect(ruleStart(rule(), [genBooking("2026-10-01"), genBooking("2026-10-08")])).toBe(null);
  });
  it("ignores another rule's bookings and a malformed startDate", () => {
    const other = { id: "x", recurringId: "R2", recurringDate: "2026-09-01" };
    expect(ruleStart(rule({ startDate: "22.10.2026" }), [other])).toBe(null);
  });
});

describe("dueOccurrences", () => {
  it("never books the rule's own start date, even before its booking arrives", () => {
    // The race measured on DEV: the rule reached a device ahead of its booking.
    expect(dates(dueOccurrences([rule({ startDate: "2026-10-08" })], [], TODAY, 14)))
      .toEqual(["2026-10-15"]);
  });
  it("does not book the weeks before a rule starts (the DEV measurement)", () => {
    const due = dueOccurrences([rule({ startDate: "2026-10-22" })], [formBooking("2026-10-22")], TODAY, 28);
    expect(dates(due)).toEqual(["2026-10-29"]);
  });
  it("derives the start for an older rule from its form booking", () => {
    const due = dueOccurrences([rule()], [formBooking("2026-10-15")], TODAY, 28);
    expect(dates(due)).toEqual(["2026-10-22", "2026-10-29"]);
  });
  it("keeps the old behaviour for a rule with no start to find", () => {
    expect(dates(dueOccurrences([rule()], [], TODAY, 14)))
      .toEqual(["2026-10-01", "2026-10-08", "2026-10-15"]);
  });
  it("skips existing, skipped and paused occurrences", () => {
    const r = rule({ startDate: TODAY, skipDates: ["2026-10-08"] });
    expect(dates(dueOccurrences([r], [formBooking(TODAY)], TODAY, 14))).toEqual(["2026-10-15"]);
    expect(dueOccurrences([rule({ active: false })], [], TODAY, 14)).toEqual([]);
  });
  it("skips a closed day, and a time past the day's last start", () => {
    try {
      setWeekHours(Object.assign({}, DEFAULT_WEEK_HOURS, { 4: { open: 13, close: 22, closed: true } }));
      expect(dueOccurrences([rule()], [], TODAY, 14)).toEqual([]);
      // 22:00 close: the last start is 21:45, which the form, the Time field
      // and findTimes all name. The loop tested the close itself.
      setWeekHours(DEFAULT_WEEK_HOURS);
      expect(dates(dueOccurrences([rule({ time: "21:45" })], [], TODAY, 0))).toEqual([TODAY]);
      expect(dueOccurrences([rule({ time: "21:50" })], [], TODAY, 0)).toEqual([]);
    } finally { setWeekHours(DEFAULT_WEEK_HOURS); }
  });
});

// v18.4.4 (ROADMAP #17): what the generator's write does to the list. It was
// the body of a `saveBookings` updater inside a useEffect, reachable only by
// `tests/save-path.test.js`, which lifts the effect out of App's source and
// runs it. Those cases still run, through the effect; these call it directly.
describe("withOccurrences", () => {
  const FUTURE = "2099-06-17";               // a day the optimiser owns
  const due = (date, over) => ({ rule: rule(over), date });
  const party = (id, over) => Object.assign({
    id, name: id, phone: "", date: FUTURE, time: "20:00", scheduledTime: "20:00", size: 2, duration: 90,
    originalDuration: 90, status: "confirmed", tables: [], preference: "auto", preferredTables: [], history: [],
  }, over);

  it("adds each due occurrence under its deterministic id, stamped and placed", () => {
    const next = withOccurrences([], [due(FUTURE)], [], true);
    expect(next.length).toBe(1);
    expect(next[0].id).toBe("rR1_" + FUTURE);
    expect(next[0].recurringId).toBe("R1");
    expect(next[0].recurringDate).toBe(FUTURE);
    expect(next[0].tables.length).toBeGreaterThan(0);
  });

  it("with nothing due it hands back the list it was given", () => {
    const prev = [party("a", { tables: ["4"] })];
    expect(withOccurrences(prev, [], [], true)).toBe(prev);
  });

  it("a replayed write does not add an occurrence twice: by its id, or by its stamps once it has moved", () => {
    const first = withOccurrences([], [due(FUTURE)], [], true);
    expect(withOccurrences(first, [due(FUTURE)], [], true).length).toBe(1);
    // Moved to another day by hand: a different date, the same stamps.
    const moved = [Object.assign({}, first[0], { id: "moved1", date: "2099-06-18" })];
    const again = withOccurrences(moved, [due(FUTURE)], [], true);
    expect(again.map((b) => b.id)).toEqual(["moved1"]);
  });

  it("two rules due on one date are both added, on different tables", () => {
    const next = withOccurrences([], [due(FUTURE), due(FUTURE, { id: "R2", name: "Bo" })], [], true);
    expect(next.map((b) => b.id).sort()).toEqual(["rR1_" + FUTURE, "rR2_" + FUTURE]);
    expect(next[0].tables.some((t) => next[1].tables.includes(t))).toBe(false);
  });

  // v18.3.5: today with the optimiser OFF is the one day it does not own.
  describe("today, after the cutoff", () => {
    const TODAY = todayStr();
    it("places the new occurrence by itself and moves nobody else", () => {
      const other = party("other", { date: TODAY, tables: ["9"] });
      const next = withOccurrences([other], [due(TODAY)], [], false);
      const made = next.find((b) => b.id === "rR1_" + TODAY);
      expect(made.tables.length).toBeGreaterThan(0);
      expect(made.tables).not.toContain("9");
      expect(next.find((b) => b.id === "other").tables).toEqual(["9"]);
    });
    it("with no table free it is flagged, not left silently unplaced", () => {
      const wall = ALL_TABLES.map((t) => ({ id: "bl" + t.id, date: TODAY, tableId: t.id, allDay: true }));
      const made = withOccurrences([], [due(TODAY)], wall, false)[0];
      expect(made.tables).toEqual([]);
      expect(made._conflict).toBe(true);
    });
  });
});

describe("the wiring", () => {
  it("App's generator hands the write to withOccurrences and builds no occurrence itself", () => {
    expect(APP).toContain("saveBookings(function(prev){return withOccurrences(prev,toCreate,tableBlocks,autoOptimizer);},true);");
    expect(APP).not.toContain("occurrenceBooking");
  });
  it("App's generator asks dueOccurrences, and a new rule carries startDate", () => {
    expect(APP).toMatch(/const toCreate=dueOccurrences\(recurring\.rules,bookings,todayStr\(\),recurring\.horizonWeeks\*7\)/);
    // v18.3.4: the rule is `buildBooking`'s, and App writes what it is handed.
    const plan = buildBooking({
      list: [], draft: Object.assign({}, EMPTY_FORM, { name: "Weekly", date: "2099-06-17", time: "20:00", repeatWeekly: true }),
      blocks: [], swap: null, autoOptimizer: true, phonePrefix: "+34", getUser: () => "t",
    });
    expect(plan.rule.startDate).toBe("2099-06-17");
    expect(plan.rule.weekday, "a Wednesday").toBe(3);
    expect(doSaveNewBody()).toMatch(/onLanded:function\(\)\{followBooking\(after\);\}/);
  });
});

// v18.13.0 (#31): the whitelist, moved out of useRecurring.js and run. A key it does not
// list is deleted by the next write to `recurring`, from every rule.
describe("sanitizeRule", () => {
  const RULE = { id: "r1", name: "Ana", phone: "+34600", size: 4, weekday: 3, time: "19:30", preference: "indoor",
    notes: "n", active: true, skipDates: ["2026-11-04"], createdAt: 5, startDate: "2026-10-28" };

  it("keeps every key of a stored rule, and drops what it does not know", () => {
    expect(sanitizeRule(RULE)).toEqual(RULE);
    expect(sanitizeRule({ ...RULE, stray: 1 })).toEqual(RULE);
  });
  it("what it returns reads back as itself", () => {
    expect(sanitizeRule(sanitizeRule(RULE))).toEqual(RULE);
  });
  it("is not a rule unless it is an object", () => {
    [null, undefined, "x", 5].forEach((r) => expect(sanitizeRule(r), String(r)).toBe(null));
  });
  it("fills a rule with nothing in it", () => {
    const r = sanitizeRule({ createdAt: 5 });
    expect(r.id).toBeTruthy();
    const { id: _, ...rest } = r;
    expect(rest).toEqual({ name: "", phone: "", size: 2, weekday: 0, time: "20:00", preference: "auto",
      notes: "", active: true, skipDates: [], createdAt: 5 });
  });
  it("clamps the size and the weekday, and rounds", () => {
    expect(sanitizeRule({ size: 99, weekday: 9 })).toMatchObject({ size: 40, weekday: 6 });
    expect(sanitizeRule({ size: 0, weekday: -1 })).toMatchObject({ size: 1, weekday: 0 });
    expect(sanitizeRule({ size: "x", weekday: "y" })).toMatchObject({ size: 2, weekday: 0 });
    expect(sanitizeRule({ size: 3.6 }).size).toBe(4);
  });
  it("only an explicit false pauses a rule", () => {
    expect(sanitizeRule({ active: false }).active).toBe(false);
    [undefined, null, 0, "no"].forEach((active) => expect(sanitizeRule({ active }).active, String(active)).toBe(true));
  });
  it("a date that is not a date is omitted, because RTDB refuses undefined", () => {
    ["soon", "2026-1-1", "", 5, null].forEach((startDate) => {
      expect(sanitizeRule({ startDate }), String(startDate)).not.toHaveProperty("startDate");
    });
  });
  it("skipDates is a list of something", () => {
    expect(sanitizeRule({ skipDates: ["a", "", null, "b"] }).skipDates).toEqual(["a", "b"]);
    expect(sanitizeRule({ skipDates: "a" }).skipDates).toEqual([]);
  });
});

describe("sanitizeRecurring", () => {
  it("is off unless it says true", () => {
    [undefined, null, "x", {}, { enabled: 1 }, { enabled: "true" }].forEach((raw) => {
      expect(sanitizeRecurring(raw).enabled, JSON.stringify(raw)).toBe(false);
    });
    expect(sanitizeRecurring({ enabled: true }).enabled).toBe(true);
  });
  it("holds the horizon to 1–12 weeks, 4 when unset", () => {
    expect(sanitizeRecurring({}).horizonWeeks).toBe(4);
    expect(sanitizeRecurring({ horizonWeeks: 99 }).horizonWeeks).toBe(12);
    expect(sanitizeRecurring({ horizonWeeks: 0 }).horizonWeeks).toBe(1);
  });
  it("drops what is not a rule, and a rules key that is not a list", () => {
    expect(sanitizeRecurring({ rules: [null, "x", { id: "r1", createdAt: 5 }] }).rules.map((r) => r.id)).toEqual(["r1"]);
    expect(sanitizeRecurring({ rules: { 0: { id: "r1" } } }).rules).toEqual([]);
  });
  it("has one shape, whatever came in", () => {
    expect(Object.keys(sanitizeRecurring({ stray: 1 })).sort()).toEqual(["enabled", "horizonWeeks", "rules", "v"]);
    expect(sanitizeRecurring(null).v).toBe(1);
  });
});

// v18.3.5: the form's "Repeat weekly" toggle was shown to an account without
// `recurringManage`. With roles enforced the booking saved stamped with the
// rule's id while `database.rules.json` refused the rule, and the banner blamed
// out-of-date data. The toggle is hidden instead (Patryk), at the one prop the
// form reads.
describe("the form's Repeat weekly toggle", () => {
  it("is offered only where standing bookings are on AND the account may manage them", () => {
    const props = APP.match(/standingEnabled=\{([^}]*)\}/g);
    expect(props).toEqual(["standingEnabled={standingOn()}"]);
    expect(APP).toContain('function standingOn(){return recurring.enabled!==false&&can("recurringManage");}');
  });
  // /code-review: hiding the toggle did not stop a rule for a draft that already
  // had it on (the capability removed while the form was open). The save asks
  // the same question, and hands `buildBooking` a draft without it.
  it("is asked again by the save, which drops repeatWeekly where the toggle would not show", () => {
    expect(APP).toContain("const f=f0.repeatWeekly&&!standingOn()?Object.assign({},f0,{repeatWeekly:false}):f0;");
    expect(APP).toMatch(/function doSaveNew\(f0\)\{\s*if\(refused\("bookingCreate",\{again:later\("doSave"\)\}\)\) return;\s*const f=f0\.repeatWeekly[^\n]*\n\s*const plan=planNew\(f\);/);
    expect(APP).toMatch(/function planNew\(f\)\{\s*return buildBooking\(\{list:bookings,draft:f,/);
  });
  it("is the only way the form sets repeatWeekly, behind that prop", () => {
    const FORM = stripComments(
      readFileSync(new URL("../src/components/BookingFormModal.jsx", import.meta.url), "utf8")).join("\n");
    expect(FORM.match(/repeatWeekly:/g)).toEqual(["repeatWeekly:"]);
    expect(FORM).toMatch(/!editId&&standingEnabled\?/);
  });
});

// v18.5.1: "Delete customer" left the customer's standing booking. Measured on
// DEV in v18.5.0 (a booking with a phone and a note, Repeat weekly, then Delete
// customer): both bookings read "Data removed", the rule kept the name, the
// phone and the note, and the next generated week carried all three.
describe("rulesOfCustomer", () => {
  const ana = rule({ id: "RA", name: "Ana", phone: "+34 600 555 181", notes: "nut allergy" });
  const bea = rule({ id: "RB", name: "Bea", phone: "+34 600 000 002" });
  const noPhone = rule({ id: "RN", name: "Nil", phone: "" });
  const rules = [ana, bea, noPhone];

  it("takes the rule whose phone is the customer's, however it was typed", () => {
    expect(rulesOfCustomer(rules, [], { phone: "+34600555181" })).toEqual(["RA"]);
    expect(rulesOfCustomer(rules, [], { phone: "+34 600 555 181" })).toEqual(["RA"]);
  });
  it("takes every rule the customer has, and nobody else's", () => {
    const second = rule({ id: "RA2", name: "Ana", phone: "+34600555181", weekday: 2 });
    expect(rulesOfCustomer(rules.concat([second]), [], { phone: "+34 600 555 181" })).toEqual(["RA", "RA2"]);
  });
  it("reaches a phone-less rule through the guest's own stamped booking", () => {
    const joined = { id: "b1", name: "Nil", phone: "", guestId: "gb1", recurringId: "RN", recurringDate: "2026-10-10" };
    expect(rulesOfCustomer(rules, [joined], { phone: "", guestId: "gb1" })).toEqual(["RN"]);
    expect(rulesOfCustomer(rules, [joined], { phone: "", guestIds: ["gx", "gb1"] })).toEqual(["RN"]);
  });
  it("does not take a phone-less rule from a booking that is somebody else's", () => {
    const other = { id: "b2", name: "Nil", phone: "", guestId: "gother", recurringId: "RN", recurringDate: "2026-10-10" };
    expect(rulesOfCustomer(rules, [other], { phone: "", guestId: "gb1" })).toEqual([]);
  });
  it("one week given to a friend's number does not hand the friend the standing booking", () => {
    const week = { id: "rRB_2026-10-10", name: "Friend", phone: "+34 600 555 181", recurringId: "RB", recurringDate: "2026-10-10" };
    expect(rulesOfCustomer(rules, [week], { phone: "+34 600 555 181" })).toEqual(["RA"]);
  });
  it("an identity with nothing in it takes nothing", () => {
    expect(rulesOfCustomer(rules, [], {})).toEqual([]);
    expect(rulesOfCustomer(rules, [], { phone: "" })).toEqual([]);
    expect(rulesOfCustomer(null, null, { phone: "+34600555181" })).toEqual([]);
  });
  // v18.6.0: paused first and removed once the anonymise has landed
  // (tests/delete-undo.test.js holds the plan).
  it("App pauses them before it anonymises, stops when that is refused, and removes them only on landed", () => {
    const at = APP.indexOf("function deleteCustomer(");
    const body = APP.slice(at, APP.indexOf("function openNewWith(", at));
    const pauseAt = body.indexOf("if(plan.pause.length&&!setRulesActive(plan.pause,false)) return;");
    expect(body).toContain("const plan=planCustomerDelete(recurring.rules,bookings,o);");
    expect(pauseAt).toBeGreaterThan(-1);
    expect(pauseAt).toBeLessThan(body.indexOf("saveBookings("));
    expect(body.indexOf("removeRules(")).toBeGreaterThan(body.indexOf("onLanded:function(){"));
  });
  // v18.6.0 round 2: a refused removal is tried again by itself. Measured on
  // DEV: one refusal, removed 553 ms after the tap; nine, four attempts and
  // then the banner.
  it("useRecurring retries a refused removal three times, and only the last refusal reaches the banner", () => {
    const HOOK = stripComments(
      readFileSync(new URL("../src/hooks/useRecurring.js", import.meta.url), "utf8")).join("\n");
    expect(HOOK).toContain("export const REMOVE_RETRIES = 3;");
    expect(HOOK).toContain("function removeRules(ids) { return removeAttempt(ids, 0); }");
    const at = HOOK.indexOf("function removeAttempt(ids, n) {");
    const fn = HOOK.slice(at, HOOK.indexOf("function setRulesActive(", at));
    // the last attempt passes no handler, so its refusal is the banner's
    expect(fn).toContain("n >= REMOVE_RETRIES ? undefined : function () {");
    // /code-review: and only while the hook is mounted, so a sign-out inside
    // the wait does not write from a dead closure.
    expect(fn).toContain("setTimeout(function () { if (alive.current) removeAttempt(ids, n + 1); }, REMOVE_RETRY_MS * (n + 1));");
    expect(HOOK).toContain("useEffect(function () { alive.current = true; return function () { alive.current = false; }; }, []);");
    // and a handler REPLACES the banner, it does not come after it
    const saveAt = HOOK.indexOf("function saveRecurring(");
    const save = HOOK.slice(saveAt, HOOK.indexOf("useEffect(", saveAt));
    expect(save.indexOf("if (onRefused) { onRefused(); return; }")).toBeGreaterThan(-1);
    expect(save.indexOf("if (onRefused) { onRefused(); return; }")).toBeLessThan(save.indexOf("if (!isSilent) setWriteWarning(\"Couldn't save"));
  });
});

// v19.0.0 phase 10: an approved delete of a standing week writes its skip date over
// the approver's connection too, before the delete and on the same one (Patryk). The
// hook's own code, with its setters and Firebase recorded.
describe("addSkipDate over an approver's connection", () => {
  const HOOK = stripComments(readFileSync(new URL("../src/hooks/useRecurring.js", import.meta.url), "utf8")).join("\n");
  const compile = compiler({ recurring: recurringLib, activity, activitySink, dbError });
  const RULE = { id: "R", name: "Ana", phone: "", size: 2, weekday: 5, time: "20:00", preference: "auto", notes: "", active: true, skipDates: [], createdAt: 1 };
  const STORED = { v: 1, enabled: true, horizonWeeks: 4, rules: [RULE] };
  function hook(o) {
    const opts = o || {};
    const log = [];
    const h = { log, refs: { loaded: { current: opts.loaded !== false }, alive: { current: true }, recurringRef: { current: sanitizeRecurring(STORED) }, revRef: { current: 3 } } };
    const env = {
      ...h.refs, db: "db", ref: (db, path) => path,
      console: { warn: () => {} },
      get: (path) => { log.push("get " + path); return Promise.resolve({ val: () => opts.stored || STORED }); },
      setRecurring: (v) => log.push("state " + (v.rules[0].skipDates.join() || "none")),
      setWriteWarning: () => log.push("warning"),
      writeWithRev: (path, value, rev, onReject, onDone, via) => {
        log.push((via ? "via " : "own ") + path + " " + (value.rules[0].skipDates.join() || "none"));
        h.reject = onReject; h.done = onDone;
      },
    };
    h.fn = compile(HOOK, ["saveRecurring", "readAgain", "addSkipDate"].map((n) => liftFunction(HOOK, n)), env);
    return h;
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const via = () => Promise.resolve();
  const skips = (h) => h.refs.recurringRef.current.rules[0].skipDates;

  it("goes there, and shows at once as any save does", () => {
    const h = hook();
    expect(h.fn.addSkipDate("R", "2026-12-04", true, via)).not.toBe(null);
    expect(h.log).toEqual(["state 2026-12-04", "via recurring 2026-12-04"]);
    expect(skips(h)).toEqual(["2026-12-04"]);
  });
  it("refused, the stored node is read and put back, with no banner for a silent one", async () => {
    const h = hook();
    h.fn.addSkipDate("R", "2026-12-04", true, via);
    h.reject();
    await flush();
    expect(h.log.slice(2)).toEqual(["get recurring", "state none"]);
    expect(skips(h)).toEqual([]);
  });
  it("refused after the hook has gone, it writes nothing", async () => {
    const h = hook();
    h.fn.addSkipDate("R", "2026-12-04", true, via);
    h.refs.alive.current = false;
    h.reject();
    await flush();
    expect(h.log.slice(2)).toEqual(["get recurring"]);
  });
  it("this connection's own refusal is the SDK's to roll back: nothing is read", async () => {
    const h = hook();
    h.fn.addSkipDate("R", "2026-12-04", true);
    expect(h.log[1]).toBe("own recurring 2026-12-04");
    h.reject();
    await flush();
    expect(h.log.slice(2)).toEqual([]);
  });
  it("before the first read it answers null, and the delete stops", () => {
    const h = hook({ loaded: false });
    expect(h.fn.addSkipDate("R", "2026-12-04", true, via)).toBe(null);
    expect(h.log).toEqual([]);
  });
});

// v19.0.0: deleting one of the generator's bookings needs the rule's skip date, which
// only an account that may manage standing bookings can write. This is when.
describe("weekComesBack", () => {
  const T = "2026-12-01"; // a Tuesday
  const rule = (o) => sanitizeRule({ id: "R", weekday: 2, time: "20:00", startDate: "2026-11-03", ...o });
  const wk = (date, o) => ({ id: "rR_" + date, date, recurringId: "R", recurringDate: date, status: "confirmed", ...o });
  it("a week from today on, of a rule that exists", () => {
    expect(weekComesBack([rule()], wk(T), [wk(T)], T)).toBe(true);
    expect(weekComesBack([rule()], wk("2026-12-08"), [], T)).toBe(true);
  });
  it("agrees with the generator: the week deleted with nothing said is due again", () => {
    const list = [wk(T), wk("2026-12-08")];
    list.forEach((b) => {
      const left = list.filter((x) => x.id !== b.id);
      const again = dueOccurrences([rule()], left, T, 7).some((d) => d.date === b.recurringDate);
      expect(again, b.id).toBe(weekComesBack([rule()], b, list, T));
      const skipped = rule({ skipDates: [b.recurringDate] });
      expect(dueOccurrences([skipped], left, T, 7).some((d) => d.date === b.recurringDate)).toBe(false);
      expect(weekComesBack([skipped], b, list, T)).toBe(false);
    });
  });
  it("a paused rule's week does: it can be resumed", () => {
    expect(weekComesBack([rule({ active: false })], wk(T), [], T)).toBe(true);
  });
  it.each([
    ["a booking of no rule", [rule()], { id: "x", date: T }],
    ["a rule that is gone", [], wk(T)],
    ["a past week", [rule()], wk("2026-11-24")],
    ["the first booking, which the generator never makes", [rule({ startDate: T })], wk(T, { id: "mine" })],
    ["nothing", [rule()], null],
    ["no rules at all", undefined, wk(T)],
  ])("not %s", (_, rules, b) => {
    expect(weekComesBack(rules, b, [], T)).toBe(false);
  });
  it("the date is the rule's, not where the booking was moved to", () => {
    expect(weekComesBack([rule()], wk(T, { date: "2026-12-05" }), [], T)).toBe(true);
    expect(weekComesBack([rule()], wk("2026-11-24", { date: "2026-12-05" }), [], T)).toBe(false);
  });
  it("an older rule's start is read without the booking, as the generator will", () => {
    const old = { ...rule(), startDate: undefined };
    const first = wk(T, { id: "mine" });
    expect(weekComesBack([old], first, [first], T), "its first booking gone, it has no start").toBe(true);
    expect(dueOccurrences([old], [], T, 6).map((d) => d.date)).toEqual([T]);
    const two = [wk("2026-11-03", { id: "mine0" }), first];
    expect(weekComesBack([old], first, two, T), "an earlier one is left").toBe(true);
    const later = [first, wk("2026-12-08", { id: "mine2" })];
    expect(weekComesBack([old], first, later, T), "the next is the start now").toBe(false);
  });
});
