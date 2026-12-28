// tests/shortcuts.test.js
//
// v18.4.4 (ROADMAP #15). The letter, symbol and arrow shortcuts are a table,
// `SHORTCUT_LAYERS` in src/lib/shortcuts.js, read by the pure `resolveShortcut`.
// Until then they were about seventy `if`s inside a window listener, so their
// precedence — which key wins where — had never been run by a test.
//
// These are the precedence rules, one case each: what a key means depends on
// what is on top, and the table's ORDER is the answer. The move itself was
// checked another way (REFACTOR_LOG, v18.4.4): the old handler and the table
// were run side by side over 300,000 random keys and states per seed.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { resolveShortcut, shortcutDocs, ownShortcutDocs, keyHint, OWN_SHORTCUT_SECTIONS, SHORTCUT_LAYERS, SHORTCUT_GATES, SUMMARY_KEY, WEEK_KEY } from "../src/lib/shortcuts";
import { todayStr, addDays } from "../src/lib/day";
import { reshuffleOffer } from "../src/lib/booking-logic";

const TODAY = todayStr();
const ENV = { sandbox: false, today: TODAY, settingsTabs: () => ["general", "reminders", "admin"] };

const booking = (id, extra) => Object.assign({ id, status: "confirmed", date: TODAY, tables: [], history: [] }, extra);

// A context with every handler recording its call, over the state given.
function ctx(state) {
  const calls = [];
  const K = new Proxy(Object.assign({
    anyModal: false, topModalId: null, view: "timeline", viewDate: TODAY, today: TODAY, nowMins: 600,
    bookings: [], listDay: [], selectedListId: null, form: null, editId: null, showPrefPicker: false,
    settingsTab: "general", appWidth: 1200, timelineZoom: 1, tlFollowZoom: 2, tlMaxZoom: 3,
    followNow: false, autoOptimizer: true, hasModule: () => false,
  }, state), {
    get(target, name) {
      if (name in target) return target[name];
      return (...args) => { calls.push([name, ...args]); };
    },
  });
  return { K, calls };
}
// Press a key: what was prevented, and what was called.
function press(key, state, opts) {
  const { K, calls } = ctx(state);
  const found = resolveShortcut({ key, code: opts && opts.code, shiftKey: !!(opts && opts.shift) }, K, Object.assign({}, ENV, opts && opts.env));
  if (found && found.act) found.act(K);
  return { prevented: !!(found && found.prevent), calls, none: found === null };
}

describe("the shortcut table", () => {
  it("is well-formed: every row has keys and a run, and one-character keys are lower case", () => {
    let rows = 0;
    SHORTCUT_LAYERS.forEach((layer) => {
      expect(typeof layer.name).toBe("string");
      layer.rows.forEach((row) => {
        rows++;
        expect(Array.isArray(row.keys) && row.keys.length > 0, layer.name).toBe(true);
        expect(typeof row.run, layer.name + ":" + row.keys[0]).toBe("function");
        // A one-character key is matched against the pressed key LOWER-CASED,
        // so an upper-case entry could never match.
        row.keys.filter((k) => k.length === 1).forEach((k) => expect(k, layer.name).toBe(k.toLowerCase()));
      });
    });
    expect(rows).toBeGreaterThanOrEqual(38);
  });

  it("a key nobody owns is not prevented", () => {
    expect(press("y").none).toBe(true);
    expect(press("Tab").none).toBe(true);
  });

  it("letters match in either case", () => {
    expect(press("n").calls).toEqual([["openNew"]]);
    expect(press("N").calls).toEqual([["openNew"]]);
  });
});

describe("global over a modal: Shift+D, < and >, ?", () => {
  const overModal = { anyModal: true, topModalId: "history" };
  it("Shift+D toggles the theme with a modal open; plain D does not reach 'today' there", () => {
    expect(press("D", overModal, { shift: true }).calls).toEqual([["onToggleDark"]]);
    expect(press("d", overModal).none).toBe(true);
  });
  it("> widens the app and < narrows it, with Shift (US) or without (the ES and DE key)", () => {
    [true, false].forEach((shift) => {
      expect(press(">", overModal, { shift }).calls).toEqual([["onSetAppWidth", 1250]]);
      expect(press("<", overModal, { shift }).calls).toEqual([["onSetAppWidth", 1150]]);
    });
  });
  it("⇧+ and ⇧− are the Timeline's rows now: nothing over a modal", () => {
    ["+", "*", "_", "-"].forEach((k) => expect(press(k, overModal, { shift: true }).none, k).toBe(true));
  });
  it("? opens Settings over anything", () => {
    expect(press("?", overModal).calls).toEqual([["setShowSettings", true]]);
  });
});

describe("Settings on top", () => {
  const settings = { anyModal: true, topModalId: "settings" };
  it("←/→ cycle the VISIBLE tabs and wrap", () => {
    expect(press("ArrowRight", Object.assign({ settingsTab: "general" }, settings)).calls).toEqual([["setSettingsTab", "reminders"]]);
    expect(press("ArrowRight", Object.assign({ settingsTab: "admin" }, settings)).calls).toEqual([["setSettingsTab", "general"]]);
    expect(press("ArrowLeft", Object.assign({ settingsTab: "general" }, settings)).calls).toEqual([["setSettingsTab", "admin"]]);
  });
  it("a tab that is no longer visible counts as the first", () => {
    expect(press("ArrowRight", Object.assign({ settingsTab: "vouchers" }, settings)).calls).toEqual([["setSettingsTab", "reminders"]]);
  });
  it("the arrows do not change the day behind Settings", () => {
    const r = press("ArrowLeft", settings);
    expect(r.calls.map((c) => c[0])).not.toContain("goToDate");
  });
  it("N adds a reminder on the Reminders tab only", () => {
    expect(press("n", Object.assign({ settingsTab: "reminders" }, settings)).calls).toEqual([["openNewReminder"]]);
    expect(press("n", Object.assign({ settingsTab: "general" }, settings)).none).toBe(true);
  });
  it("a modal above Settings takes the arrows away from it", () => {
    expect(press("ArrowRight", { anyModal: true, topModalId: "discard" }).none).toBe(true);
  });
});

describe("the booking form on top", () => {
  const form = { anyModal: true, topModalId: "form", form: { manualTables: [], preferredTables: [] } };
  it("A opens the table picker for the booking, or for a new one", () => {
    expect(press("a", Object.assign({}, form, { editId: "b1" })).calls).toEqual([["setManualTarget", "b1"]]);
    expect(press("a", form).calls).toEqual([["setManualTarget", "__new__"]]);
  });
  it("P opens the preferred-table picker", () => {
    expect(press("p", form).calls).toEqual([["setShowPrefPicker", true]]);
  });
  it("C clears hand-picked tables first", () => {
    const { K, calls } = ctx(Object.assign({}, form, { form: { manualTables: ["4"] } }));
    const found = resolveShortcut({ key: "c" }, K, ENV);
    found.act(K);
    expect(calls[0][0]).toBe("setForm");
    expect(calls[0][1]({ manualTables: ["4"], notes: "x" })).toEqual({ manualTables: [], notes: "x" });
    expect(calls[1]).toEqual(["setSwapAffected", null]);
  });
  it("C marks a placed booking cleared, once, and does nothing for an unplaced one", () => {
    const placed = [booking("b1", { _locked: true, tables: ["4"] })];
    const state = Object.assign({}, form, { editId: "b1", bookings: placed });
    const { K, calls } = ctx(state);
    resolveShortcut({ key: "c" }, K, ENV).act(K);
    expect(calls[0][1]({})).toEqual({ manualTables: [], _clearManual: true });
    expect(press("c", Object.assign({}, state, { form: { manualTables: [], _clearManual: true } })).none).toBe(true);
    expect(press("c", Object.assign({}, state, { bookings: [booking("b1")] })).none).toBe(true);
  });
  it("B books again only from a seated or completed booking; H needs history", () => {
    const done = booking("b1", { status: "completed", history: [{ at: 1 }] });
    const state = Object.assign({}, form, { editId: "b1", bookings: [done] });
    expect(press("b", state).calls).toEqual([["bookAgain", done]]);
    expect(press("h", state).calls).toEqual([["setShowHistory", true]]);
    const fresh = Object.assign({}, form, { editId: "b1", bookings: [booking("b1")] });
    expect(press("b", fresh).none).toBe(true);
    expect(press("h", fresh).none).toBe(true);
  });
  it("B and H are edit-only: on a NEW booking they do nothing", () => {
    expect(press("b", form).none).toBe(true);
    expect(press("h", form).none).toBe(true);
  });
  it("the form's keys do not fire through a modal above it", () => {
    const under = { anyModal: true, topModalId: "discard", form: { manualTables: ["4"] } };
    ["a", "p", "c", "b", "h"].forEach((k) => expect(press(k, under).none, k).toBe(true));
  });
});

describe("the preferred-table picker", () => {
  const picker = { anyModal: true, topModalId: "prefpicker", showPrefPicker: true, form: { preferredTables: ["6"], manualTables: ["4"] } };
  it("C clears the preferred tables, not the assigned ones", () => {
    const { K, calls } = ctx(picker);
    resolveShortcut({ key: "c" }, K, ENV).act(K);
    expect(calls.length).toBe(1);
    expect(calls[0][1]({ preferredTables: ["6"], manualTables: ["4"] })).toEqual({ preferredTables: [], manualTables: ["4"] });
  });
  it("C with nothing to clear is left alone", () => {
    expect(press("c", Object.assign({}, picker, { form: { preferredTables: [] } })).none).toBe(true);
  });
  it("no other letter gets past it, even with the form reported on top", () => {
    const state = Object.assign({}, picker, { topModalId: "form" });
    ["a", "p", "b", "h", "n", "t"].forEach((k) => expect(press(k, state).none, k).toBe(true));
  });
});

describe("with any modal open, the page's shortcuts are off", () => {
  it("N, W, T, /, the arrows, the zoom keys", () => {
    const state = { anyModal: true, topModalId: "week", view: "timeline" };
    ["n", "w", "t", "l", "p", "/", "ArrowLeft", "ArrowRight", "+", "-", "0", "f", "o", "r", "s", "m", "i", "x"].forEach((k) => {
      expect(press(k, state, { env: { sandbox: true } }).none, k).toBe(true);
    });
  });
});

describe("List view", () => {
  const day = [booking("a"), booking("b"), booking("c")];
  const list = { view: "list", listDay: day, bookings: day };
  it("↓ and ↑ move the focus ring and stop at the ends", () => {
    expect(press("ArrowDown", list).calls).toEqual([["setSelectedListId", "a"], ["bumpListFocus"]]);
    expect(press("ArrowUp", list).calls).toEqual([["setSelectedListId", "c"], ["bumpListFocus"]]);
    expect(press("ArrowDown", Object.assign({ selectedListId: "c" }, list)).calls[0]).toEqual(["setSelectedListId", "c"]);
    expect(press("ArrowUp", Object.assign({ selectedListId: "b" }, list)).calls[0]).toEqual(["setSelectedListId", "a"]);
  });
  it("on an empty day the arrows are taken and do nothing", () => {
    const r = press("ArrowDown", { view: "list", listDay: [] });
    expect(r.prevented).toBe(true);
    expect(r.calls).toEqual([]);
  });
  const focused = Object.assign({ selectedListId: "b" }, list);
  it("A, E act on the focused card", () => {
    expect(press("a", focused).calls).toEqual([["setManualTarget", "b"]]);
    expect(press("e", focused).calls).toEqual([["openEdit", day[1]]]);
  });
  it("S seats it, C completes it, Shift+C cancels it", () => {
    expect(press("s", focused).calls).toEqual([["updateStatus", "b", "seated"]]);
    expect(press("c", focused).calls).toEqual([["updateStatus", "b", "completed"]]);
    expect(press("C", focused, { shift: true }).calls).toEqual([["updateStatus", "b", "cancelled"]]);
  });
  it("a PENDING card takes S and C and does nothing; Shift+C still cancels", () => {
    const pend = [booking("b", { status: "pending" })];
    const state = { view: "list", listDay: pend, bookings: pend, selectedListId: "b" };
    ["s", "c"].forEach((k) => {
      const r = press(k, state);
      expect(r.prevented, k).toBe(true);
      expect(r.calls, k).toEqual([]);
    });
    expect(press("c", state, { shift: true }).calls).toEqual([["updateStatus", "b", "cancelled"]]);
  });
  it("S does not seat on a day whose close has passed", () => {
    const old = [booking("b", { date: addDays(TODAY, -1) })];
    const r = press("s", { view: "list", listDay: old, bookings: old, selectedListId: "b" });
    expect(r.prevented).toBe(true);
    expect(r.calls).toEqual([]);
  });
  it("D deletes through requestDelete, which carries the capability gate", () => {
    expect(press("d", focused).calls).toEqual([["requestDelete", "b"]]);
  });
  it("with no card focused, S toggles the Summary and D goes to today", () => {
    const r = press("s", list);
    expect(r.calls[0][0]).toBe("setSummaryOpen");
    expect(r.calls[0][1](false)).toBe(true);
    expect(press("d", list).calls).toEqual([["goToDate", TODAY]]);
  });
  it("a selection that is not on this day counts as none", () => {
    expect(press("d", Object.assign({ selectedListId: "zzz" }, list)).calls).toEqual([["goToDate", TODAY]]);
  });
  it("←/→ still change the day", () => {
    expect(press("ArrowRight", focused).calls).toEqual([["goToDate", addDays(TODAY, 1)]]);
  });
});

describe("global keys", () => {
  it("T, L, P go through App's view picker", () => {
    expect(press("t", { view: "plan" }).calls).toEqual([["goView", "timeline"]]);
    expect(press("l").calls).toEqual([["goView", "list"]]);
    expect(press("p").calls).toEqual([["goView", "plan"]]);
  });
  it("without one, they slide in the direction of the view order and set the view", () => {
    expect(press("t", { view: "plan", goView: undefined }).calls).toEqual([["bumpSlide", "mgt-view-in-left"], ["setView", "timeline"]]);
    expect(press("p", { view: "list", goView: undefined }).calls).toEqual([["bumpSlide", "mgt-view-in-right"], ["setView", "plan"]]);
    expect(press("l", { view: "list", goView: undefined }).calls).toEqual([["setView", "list"]]);
  });
  it("N, W, /, the Summary and Week keys", () => {
    expect(press("w").calls).toEqual([["openWalkin"]]);
    expect(press("/").calls).toEqual([["setShowSearch", true]]);
    expect(press(WEEK_KEY).calls).toEqual([["setShowWeek", true]]);
    expect(press(SUMMARY_KEY, { view: "plan" }).calls[0][0]).toBe("setSummaryOpen");
  });
  // v18.16.0: with a Timeline block focused, N books after that booking.
  it("N is a new booking, and with a Timeline block focused it is one after that booking", () => {
    const focusedBlock = { id: "b7", tableId: "5" };
    expect(press("n").calls).toEqual([["openNew"]]);
    expect(press("n", null, { env: { focusedBlock } }).calls).toEqual([["openNewAfter", "b7", "5"]]);
    expect(press("N", null, { env: { focusedBlock } }).calls).toEqual([["openNewAfter", "b7", "5"]]);
    // a block has focus only in the Timeline; anywhere else the key is the plain one
    expect(press("n", { view: "list" }, { env: { focusedBlock } }).calls).toEqual([["openNew"]]);
    expect(press("n", { view: "plan" }, { env: { focusedBlock } }).calls).toEqual([["openNew"]]);
    expect(press("n", null, { env: { focusedBlock: null } }).calls).toEqual([["openNew"]]);
  });
  // v18.19.0: B books a guest again from a selected List card or a focused
  // Timeline block, where bookAgainOffered says so (seated or completed).
  it("B on a selected List card books that guest again, seated or completed only", () => {
    const listDay = [booking("s", { status: "seated" }), booking("c", { status: "completed" }), booking("k", { status: "confirmed" })];
    const on = (id) => press("b", { view: "list", listDay, selectedListId: id });
    expect(on("s").calls).toEqual([["bookAgain", listDay[0]]]);
    expect(on("c").calls).toEqual([["bookAgain", listDay[1]]]);
    // taken and ignored on a confirmed card, and nothing without a selection
    expect([on("k").prevented, on("k").calls]).toEqual([true, []]);
    expect(press("b", { view: "list", listDay }).calls).toEqual([]);
  });
  it("B on a selected Timeline block books that guest again, seated or completed only", () => {
    const bookings = [booking("s", { status: "seated" }), booking("k", { status: "confirmed" })];
    const at = (id, view) => press("b", { view: view || "timeline", bookings }, { env: { selectedBlock: id } });
    expect(at("s").calls).toEqual([["bookAgain", bookings[0]]]);
    expect([at("k").prevented, at("k").calls]).toEqual([true, []]);
    // a block has focus only in the Timeline, and a modal stops it like every global key
    expect(at("s", "plan").calls).toEqual([]);
    expect(press("b", { bookings, anyModal: true, topModalId: "week" }, { env: { selectedBlock: "s" } }).calls).toEqual([]);
  });
  it("…and never through a modal, like the plain N", () => {
    expect(press("n", { anyModal: true, topModalId: "week" }, { env: { focusedBlock: { id: "b7", tableId: "5" } } }).calls).toEqual([]);
  });
  it("←/→ step the viewed day, and an unreadable day steps from today", () => {
    expect(press("ArrowLeft", { viewDate: "2026-03-29" }).calls).toEqual([["goToDate", "2026-03-28"]]);
    expect(press("ArrowRight", { viewDate: "2026-03-29" }).calls).toEqual([["goToDate", "2026-03-30"]]);
    expect(press("ArrowRight", { viewDate: "" }).calls).toEqual([["goToDate", addDays(TODAY, 1)]]);
  });
  it("I opens the inbox only when the whatsapp MODULE is on — the sandbox flag does not open it", () => {
    expect(press("i", { hasModule: (id) => id === "whatsapp" }).calls).toEqual([["setShowInbox", true]]);
    expect(press("i", { hasModule: () => false }, { env: { sandbox: true } }).none).toBe(true);
    expect(press("i", { hasModule: undefined }).none).toBe(true);
  });
  it("X opens the simulator only in a sandbox build — the module does not open it", () => {
    expect(press("x", {}, { env: { sandbox: true } }).calls).toEqual([["setShowSim", true]]);
    expect(press("x", { hasModule: () => true }).none).toBe(true);
  });
});

// ── v19.3.2 (Patryk): the app without a mouse ───────────────────────────────
describe("a booking selected on the Timeline answers the List card's letters", () => {
  const bookings = [booking("b"), booking("p", { status: "pending" })];
  const on = (key, id, opts) => press(key, { bookings }, Object.assign({}, opts, { env: { selectedBlock: id } }));
  it("A, E, S, C, ⇧C and D act on it", () => {
    expect(on("a", "b").calls).toEqual([["setManualTarget", "b"]]);
    expect(on("e", "b").calls).toEqual([["openEdit", bookings[0]]]);
    expect(on("s", "b").calls).toEqual([["updateStatus", "b", "seated"]]);
    expect(on("c", "b").calls).toEqual([["updateStatus", "b", "completed"]]);
    expect(on("c", "b", { shift: true }).calls).toEqual([["updateStatus", "b", "cancelled"]]);
    expect(on("d", "b").calls).toEqual([["requestDelete", "b"]]);
  });
  it("a pending one takes S and C and does nothing, as on a card", () => {
    for (const k of ["s", "c"]) expect([on(k, "p").prevented, on(k, "p").calls]).toEqual([true, []]);
  });
  it("with none selected S is the Summary and D is today, whatever has the focus unseen", () => {
    const env = { focusedBlock: { id: "b", tableId: "5" }, selectedBlock: null };
    expect(press("s", { bookings }, { env }).calls[0][0]).toBe("setSummaryOpen");
    expect(press("d", { bookings }, { env }).calls).toEqual([["goToDate", TODAY]]);
  });
  it("the List's own selection means nothing on the Timeline, nor a block's on the Plan", () => {
    expect(press("d", { bookings, listDay: bookings, selectedListId: "b" }).calls).toEqual([["goToDate", TODAY]]);
    expect(press("d", { view: "plan", bookings }, { env: { selectedBlock: "b" } }).calls).toEqual([["goToDate", TODAY]]);
  });
});

describe("the keys a view carries out itself", () => {
  // Every answer of a view, recorded beside App's.
  const withView = (key, state, opts) => {
    const did = [];
    const viewDo = new Proxy({}, { get: (t, name) => (...a) => { did.push([name, ...a]); } });
    const r = press(key, state, Object.assign({}, opts, { env: Object.assign({ viewDo }, opts && opts.env) }));
    return Object.assign(r, { did });
  };
  it("⇧+ and ⇧− step the rows on every layout's key, and the plain ones still zoom", () => {
    for (const k of ["+", "=", "*"]) expect(withView(k, {}, { shift: true }).did, k).toEqual([["stepRows", true]]);
    for (const k of ["_", "-"]) expect(withView(k, {}, { shift: true }).did, k).toEqual([["stepRows", false]]);
    expect(withView("+").calls[0][0]).toBe("setTimelineZoom");
    expect(withView("+", { view: "plan" }, { shift: true }).none).toBe(true);
  });
  it("⇧0 fits the rows by the KEY pressed: it types ) in the US, and in Spain the = that means taller", () => {
    for (const k of [")", "=", "0"]) expect(withView(k, {}, { shift: true, code: "Digit0" }).did, k).toEqual([["fitRows"]]);
    expect(withView("0", {}, { code: "Digit0" }).calls[0]).toEqual(["setTimelineZoom", 1]);
  });
  it("↑ and ↓ select on the Timeline and on the Plan", () => {
    for (const view of ["timeline", "plan"]) {
      expect(withView("ArrowDown", { view }).did).toEqual([["move", true]]);
      expect(withView("ArrowUp", { view }).did).toEqual([["move", false]]);
    }
  });
  it("Q opens the status card of the selected booking or table, and is nobody's without one", () => {
    const bookings = [booking("b")];
    expect(withView("q", { bookings }, { env: { selectedBlock: "b" } }).did).toEqual([["status", "b"]]);
    expect(withView("q", { view: "list", listDay: bookings, selectedListId: "b" }).did).toEqual([["status", "b"]]);
    expect(withView("q", { view: "plan" }, { env: { focusedTable: "7" } }).did).toEqual([["status", "7"]]);
    for (const view of ["timeline", "list", "plan"]) expect(withView("q", { view }).none, view).toBe(true);
  });
  it("K blocks the selected booking's table, or goes to the tables' names to pick one", () => {
    expect(withView("k", {}, { env: { focusedBlock: { id: "b", tableId: "5" } } }).calls).toEqual([["setBlockTarget", "5"]]);
    expect(withView("k", {}, { env: { focusedTable: "6" } }).calls).toEqual([["setBlockTarget", "6"]]);
    expect(withView("k").did).toEqual([["tables"]]);
    expect(withView("k", { view: "plan" }, { env: { focusedTable: "7" } }).calls).toEqual([["setBlockTarget", "7"]]);
    expect(withView("k", { view: "plan" }).none).toBe(true);
  });
  it(", and . move the Plan's time and nothing elsewhere", () => {
    expect(withView(",", { view: "plan" }).did).toEqual([["step", -1]]);
    expect(withView(".", { view: "plan" }).did).toEqual([["step", 1]]);
    expect(withView(".").none).toBe(true);
  });
  it("a view that is not there does nothing", () => {
    expect(press("ArrowDown").none).toBe(true);
    expect(press("+", {}, { shift: true }).none).toBe(true);
  });
});

describe("G, J, H, ⇧P, U, V", () => {
  it("G is the waitlist, H the day's hours, and ⇧P prints where P is the Plan", () => {
    expect(press("g").calls).toEqual([["setShowWaitlist", true]]);
    expect(press("h", { viewDate: "2027-01-02" }).calls).toEqual([["openSpecialDay", "2027-01-02"]]);
    expect(press("p", {}, { shift: true }).calls).toEqual([["openPrint"]]);
    expect(press("p").calls).toEqual([["goView", "plan"]]);
  });
  it("J folds the strip, or the notices behind the full screen's bell, and is nobody's with no strip", () => {
    let n = 0;
    press("j", { full: false }, { env: { stripDo: { toggle: () => { n++; } } } });
    expect(n).toBe(1);
    expect(press("j", { full: true, notesOpen: false }).calls).toEqual([["setNotesOpen", true]]);
    expect(press("j", { full: true, notesOpen: true }).calls).toEqual([["setNotesOpen", false]]);
    expect(press("j", { full: false }).none).toBe(true);
  });
  it("U takes back what the pill names, and nothing once it has gone or a message covers it", () => {
    expect(press("u", { undoShown: true }).calls).toEqual([["undoLastAction"]]);
    expect(press("u", { undoShown: false }).none).toBe(true);
  });
  it("V opens the split menu for the view on screen, closes a split, and ⇧V swaps its sides", () => {
    expect(press("v", { split: null, canSplit: true }).calls).toEqual([["setSplitMenuFor", { view: "timeline", byKey: true }]]);
    expect(press("v", { split: null, canSplit: false }).none).toBe(true);
    expect(press("v", { split: { a: "timeline", b: "list" }, canSplit: true }).calls).toEqual([["exitSplit"]]);
    expect(press("v", { split: { a: "timeline", b: "list" } }, { shift: true }).calls).toEqual([["swapSides"]]);
    expect(press("v", { split: null, canSplit: true }, { shift: true }).none).toBe(true);
  });
  it("with a status card or a table's popover up, no letter reaches the view behind it", () => {
    for (const k of ["d", "s", "t", "n", "g", "u", "k", "ArrowDown", "ArrowLeft"]) expect(press(k, { undoShown: true, bookings: [booking("b")] }, { env: { popup: true, selectedBlock: "b" } }).none, k).toBe(true);
    expect(press("D", {}, { shift: true, env: { popup: true } }).calls).toEqual([["onToggleDark"]]);
  });
});

describe("Timeline only", () => {
  const other = { view: "timeline", viewDate: addDays(TODAY, 1) };
  it("the zoom keys clamp between 1 and the device's maximum", () => {
    const zin = press("+", { view: "timeline", tlMaxZoom: 3 }).calls[0];
    expect(zin[0]).toBe("setTimelineZoom");
    expect(zin[1](2.75)).toBe(3);
    expect(press("=", { view: "timeline" }).calls[0][1](1)).toBe(1.5);
    expect(press("-", { view: "timeline" }).calls[0][1](1.25)).toBe(1);
    expect(press("0", { view: "timeline" }).calls).toEqual([["setTimelineZoom", 1], ["setFollowNow", false]]);
  });
  it("they do nothing in the other views", () => {
    ["+", "-", "0", "f", "o", "r"].forEach((k) => expect(press(k, { view: "plan" }).none, k).toBe(true));
  });
  it("F turns follow-now on (zooming in to its zoom) and off, today only", () => {
    expect(press("f", { view: "timeline", followNow: false, timelineZoom: 1, tlFollowZoom: 2 }).calls)
      .toEqual([["setFollowNow", true], ["setTimelineZoom", 2]]);
    expect(press("f", { view: "timeline", followNow: false, timelineZoom: 3, tlFollowZoom: 2 }).calls).toEqual([["setFollowNow", true]]);
    expect(press("f", { view: "timeline", followNow: true }).calls).toEqual([["setFollowNow", false]]);
    expect(press("f", other).none).toBe(true);
  });
  it("O toggles the optimiser today, and does nothing on another day", () => {
    expect(press("o", { view: "timeline" }).calls[0][1](true)).toBe(false);
    expect(press("o", other).none).toBe(true);
  });
  // v18.18.0 commit 16 (Patryk): R works where the Reshuffle button shows, today
  // and every later day, whatever the switch says. Until then it was today with
  // the Optimiser OFF only, and this test said so.
  it("R asks to reshuffle on today and every later day, whatever the switch says", () => {
    // Commit 15: through App's one door, which asks Move tables.
    [true, false].forEach((on) => {
      expect(press("r", { view: "timeline", autoOptimizer: on }).calls, "today " + on).toEqual([["openReshuffle"]]);
      expect(press("r", Object.assign({ autoOptimizer: on }, other)).calls, "tomorrow " + on).toEqual([["openReshuffle"]]);
      expect(press("r", { view: "timeline", viewDate: addDays(TODAY, 30), autoOptimizer: on }).calls, "a month on " + on).toEqual([["openReshuffle"]]);
    });
  });
  it("R does nothing on a past day", () => {
    [true, false].forEach((on) => {
      const past = press("r", { view: "timeline", viewDate: addDays(TODAY, -1), autoOptimizer: on });
      expect(past.calls, "yesterday " + on).toEqual([]);
      expect(past.none, "yesterday " + on).toBe(true);
    });
  });
  it("R and the button ask one rule (`reshuffleOffer`), on every day either side of today", () => {
    for (let d = -3; d <= 3; d++) {
      [true, false].forEach((on) => {
        const viewDate = addDays(TODAY, d);
        const offered = reshuffleOffer({ viewDate, today: TODAY, autoOptimizer: on }) !== null;
        expect(press("r", { view: "timeline", viewDate, autoOptimizer: on }).calls.length, d + " " + on).toBe(offered ? 1 : 0);
      });
    }
  });
});

describe("the hook carries the decision out and decides nothing itself", () => {
  const hook = stripComments(readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "src", "hooks", "useKeyboardShortcuts.js"), "utf8")).join("\n");
  it("it compares the key itself for Escape and Enter only", () => {
    // A branch added back to the handler would run before, or instead of, the
    // table — and no test here would see it.
    const compared = [...hook.matchAll(/\bk===("[^"]*")/g)].map((m) => m[1]);
    expect(compared).toEqual(['"Escape"', '"Enter"']);
  });
  it("it hands over the sandbox constant, the wall clock's day and the visible tabs", () => {
    expect(hook).toContain("sandbox:WA_SANDBOX");
    expect(hook).toContain("today:todayStr()");
    expect(hook).toMatch(/settingsTabs:function\(\)\{return visibleTabs\(K\.can,K\.hasModule\)/);
    expect(hook).toContain("if(typing) return;");
  });
  it("…and what is under the focus, read off the event's target, with the view's own answers", () => {
    expect(hook).toContain("focusedBlock:focusedBlockOf(e.target)");
    expect(hook).toContain("selectedBlock:selectedBlockOf(e.target)");
    expect(hook).toContain("focusedTable:focusedTableOf(e.target)");
    expect(hook).toContain("viewDo:viewKeys(K.view)");
    expect(hook).toContain('popup:!!document.querySelector("[data-popup]")');
  });
});

// ── The Shortcuts tab is drawn from the table (v18.4.5) ──────────────────────
// Settings → Shortcuts listed its keys by hand, held to the table by nothing.
// It reads `shortcutDocs()` now, so these hold the table to being listable.
describe("every key in the table is listed on the Shortcuts tab", () => {
  const docs = shortcutDocs();
  const rows = SHORTCUT_LAYERS.flatMap((l) => l.rows.map((r) => Object.assign({ layer: l.name }, r)));

  it("every row says how it is printed: keycaps and a label", () => {
    const bare = rows.filter((r) => !(Array.isArray(r.caps) && r.caps.length && r.caps.every((c) => typeof c === "string" && c) && typeof r.label === "string" && r.label));
    expect(bare.map((r) => r.layer + ":" + r.keys.join(","))).toEqual([]);
  });

  // /code-review: rows merge into one line only when they share the gate too,
  // or a gated key is listed wherever the ungated one is.
  it("a gated row does not join an ungated line with the same label", () => {
    const global = SHORTCUT_LAYERS.find((l) => l.name === "global");
    global.rows.push({ keys: ["y"], caps: ["Y"], label: "Jump to today", gate: "whatsapp", run: () => null });
    try {
      const lines = shortcutDocs().find((d) => d.title === "Navigation").rows.filter((r) => r.label === "Jump to today");
      expect(lines.map((r) => [r.keys, r.when])).toEqual([[["D"], undefined], [["Y"], "whatsapp"]]);
    } finally { global.rows.pop(); }
  });

  it("every layer is in exactly one section", () => {
    const placed = docs.flatMap((sec) => sec.layers);
    expect(placed.slice().sort()).toEqual(SHORTCUT_LAYERS.map((l) => l.name).sort());
  });

  it("every row's label is a line of its layer's section, carrying its caps and its gate", () => {
    rows.forEach((r) => {
      const sec = docs.find((d) => d.layers.includes(r.layer));
      const line = sec.rows.find((d) => d.label === r.label);
      expect(line, r.layer + ": " + r.label).toBeTruthy();
      r.caps.forEach((c) => expect(line.keys).toContain(c));
      expect(line.when).toBe(r.gate);
    });
  });

  it("rows sharing a label are one line: the two arrows, the two app-width keys", () => {
    const nav = docs.find((d) => d.title === "Navigation").rows;
    expect(nav.find((r) => r.label === "Previous / next day").keys).toEqual(["←", "→"]);
    expect(nav.find((r) => r.label === "Adjust app width (±50 px)").keys).toEqual([">", "<"]);
    expect(docs.find((d) => d.title === "Timeline").rows.find((r) => r.label === "Taller / shorter rows").keys).toEqual(["⇧+", "⇧−"]);
    expect(new Set(nav.map((r) => r.label)).size).toBe(nav.length);
  });

  it("a gate is one of the two the table knows, and is what stops the key", () => {
    const gated = rows.filter((r) => r.gate);
    expect(gated.map((r) => r.gate).sort()).toEqual(["sandbox", "whatsapp"]);
    gated.forEach((r) => expect(typeof SHORTCUT_GATES[r.gate]).toBe("function"));
    const K = (on) => ({ hasModule: (id) => on && id === "whatsapp" });
    const env = (sandbox) => ({ sandbox, today: "2026-01-01", settingsTabs: () => [] });
    expect(resolveShortcut({ key: "i" }, K(false), env(true))).toBe(null);
    expect(resolveShortcut({ key: "i" }, K(true), env(false))).not.toBe(null);
    expect(resolveShortcut({ key: "x" }, K(true), env(false))).toBe(null);
    expect(resolveShortcut({ key: "x" }, K(false), env(true))).not.toBe(null);
  });

  it("a letter prints as its capital, so the cap on the tab is the key that is pressed", () => {
    rows.filter((r) => r.keys.every((k) => /^[a-z]$/.test(k)) && r.keys.length === 1).forEach((r) => {
      expect(r.caps, r.label).toEqual([(r.shift ? "⇧" : "") + r.keys[0].toUpperCase()]);
    });
  });
});

// ── A key in a hover description comes from here (v18.18.0) ──────────────────
// A control's `title` ends with `keyHint(id)`, so every row a control can name
// has an id, ids are unique across the table and the own sections, and every
// id the app asks for is a row. check:style Rule 14 fails a key typed by hand.
describe("keyHint: the key a hover description names", () => {
  const all = SHORTCUT_LAYERS.flatMap((l) => l.rows).concat(OWN_SHORTCUT_SECTIONS.flatMap((s) => s.rows));

  it("every row has an id, and no two rows share one", () => {
    expect(all.filter((r) => typeof r.id !== "string" || !r.id).map((r) => r.label)).toEqual([]);
    const seen = new Set();
    const dup = all.filter((r) => (seen.has(r.id) ? true : (seen.add(r.id), false))).map((r) => r.id);
    expect(dup).toEqual([]);
  });

  it("prints the row's caps as the Shortcuts tab does, in parentheses after a space", () => {
    expect(keyHint("inbox")).toBe(" (I)");
    expect(keyHint("find")).toBe(" (/)");
    expect(keyHint("darkMode")).toBe(" (⇧D)");
    expect(keyHint("prevDay")).toBe(" (←)");
    expect(keyHint("inboxSearch")).toBe(" (/)");
    expect(keyHint("close")).toBe(" (Esc)");
    expect(keyHint("moreWeek")).toBe(" (W)");
    expect(keyHint("listMove")).toBe(" (↑ / ↓)");
  });

  it("gives nothing for an id that is not a row, rather than throwing in render", () => {
    expect(keyHint("no-such-row")).toBe("");
    expect(keyHint(undefined)).toBe("");
  });

  it("every keyHint call in src/ names a row", () => {
    const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
    const files = [];
    (function walk(d) {
      for (const n of readdirSync(d)) {
        const p = join(d, n);
        if (statSync(p).isDirectory()) walk(p); else if (/\.(js|jsx)$/.test(n)) files.push(p);
      }
    })(SRC);
    const ids = new Set(all.map((r) => r.id));
    const bad = [];
    files.forEach((f) => {
      const code = stripComments(readFileSync(f, "utf8")).join("\n");
      for (const m of code.matchAll(/keyHint\(([^)]*)\)/g)) {
        if (/function keyHint/.test(code.slice(Math.max(0, m.index - 9), m.index + 8))) continue;
        const lit = m[1].match(/^\s*"([^"]+)"\s*$/);
        if (!lit || !ids.has(lit[1])) bad.push(f.slice(SRC.length + 1) + ": keyHint(" + m[1] + ")");
      }
    });
    expect(bad).toEqual([]);
  });

  it("the own sections print as they did when they were written in the tab", () => {
    const more = ownShortcutDocs().find((s) => s.title === "More popover (Week / Month)");
    expect(more.rows[0]).toEqual({ keys: ["W", "M"], label: "Week / Month view" });
    const inbox = ownShortcutDocs().find((s) => s.title === "WhatsApp Inbox");
    expect(inbox.when).toBe("whatsapp");
    expect(inbox.rows).toHaveLength(11);
  });
});
