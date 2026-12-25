// @vitest-environment happy-dom
// tests/use-reminders.test.js — v19.3.0 (#14)
//
// `useReminders` RUN on the real Firebase SDK and the restaurant's own rules
// (tests/CLAUDE.md, "The saving hooks are RUN"). Its rows are read as the count and the
// keys it hands on, never drawn. The editor's state is App's, so the test holds it as
// App does.

import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { bench, mountHook, pass } from "./hook-rig.js";
import { useReminders } from "../src/hooks/useReminders.jsx";
import { NOT_LOADED_TEXT, NOT_LOADED_REMINDERS } from "../src/lib/dbError.js";
import { REMINDER_GONE, REMINDER_MERGE, reminderFireKey } from "../src/lib/reminders.js";
import { appCode } from "./app-source.js";

import { wifiOff, wifiOn } from "./memory-db.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const MIN = 60 * 1000;
const b = bench(new Date(2027, 0, 15, 21, 5));   // a Friday
const TODAY = "2027-01-15";
const daily = (id, extra) => ({
  id, text: id, active: true, times: ["21:00"], createdAt: 5,
  recurrence: { type: "weekly", days: [0, 1, 2, 3, 4, 5, 6] }, ...extra,
});

const warn = vi.fn();
function useWithEditor(args) {
  const [editor, setEditor] = useState(null);
  const [both, setBoth] = useState(null);   // "Changed on another device too"
  const r = useReminders({ ...args, setWriteWarning: warn, reminderEditor: editor, setReminderEditor: setEditor, setConfirmReminderDel: vi.fn(), setBothChanged: setBoth });
  return { ...r, editor, setEditor, both };
}
const mount = (args, how) => mountHook(useWithEditor, { nowMins: 21 * 60 + 5, today: TODAY, ...args }, how);
async function start(tree, how) {
  warn.mockClear();
  b.server.seed(tree || { reminders: [daily("bins")], remindersRev: 3 });
  const hook = await mount({}, how);
  await pass(100);
  return hook;
}
const due = (hook) => (hook.now.reminderBanners ? hook.now.reminderBanners.props.ids : []);
const row = (hook, key) => hook.now.reminderBanners.props.renderRow(key);
// The row's two buttons, by what they say: Snooze 15m and Done.
function press(el, label) {
  if (!el || typeof el !== "object") return false;
  if (Array.isArray(el)) return el.some((x) => press(x, label));
  if (el.type === "button" && el.props.children === label) { el.props.onClick(); return true; }
  return press(el.props && el.props.children, label);
}
const stored = (path = "reminders") => Object.values(b.server.read(path) || {});
const mine = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => (w.ok ? "took " : "refused ") + w.paths[0]);

describe("writing a reminder", () => {
  it("saves the draft with its times in order and once each", async () => {
    const hook = await start();
    await hook.run((h) => h.openNewReminder());
    expect([hook.now.editor.id, hook.now.reminderDirty]).toEqual(["new", false]);
    await hook.run((h) => h.setEditor((e) => ({ ...e, draft: { ...e.draft, text: "  lock up ", times: ["23:00", "22:00", "23:00"] } })));
    expect(hook.now.reminderDirty).toBe(true);
    await hook.run((h) => h.saveReminderFromEditor());
    await pass(100);
    expect(hook.now.editor).toBeNull();
    expect(stored().map((r) => [r.text, Object.values(r.times)])).toEqual([["bins", ["21:00"]], ["lock up", ["22:00", "23:00"]]]);
    expect([mine(), b.logged.length]).toEqual([["took reminders"], 1]);
  });

  it("changes the one that was opened, switches it off, and removes it", async () => {
    const hook = await start({ reminders: [daily("bins"), daily("gas")], remindersRev: 3 });
    await hook.run((h) => h.openEditReminder(h.reminders[1]));
    await hook.run((h) => h.setEditor((e) => ({ ...e, draft: { ...e.draft, text: "gas off" } })));
    await hook.run((h) => h.saveReminderFromEditor());
    await pass(100);
    await hook.run((h) => h.toggleReminderActive("bins"));
    await pass(100);
    expect(stored().map((r) => [r.text, r.active])).toEqual([["bins", false], ["gas off", true]]);
    await hook.run((h) => h.doDeleteReminder("bins"));
    await pass(100);
    expect(stored().map((r) => r.text)).toEqual(["gas off"]);
  });

  it("on two devices at once keeps the first, and says the second has to be made again", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").replace("reminders", [daily("bins"), daily("gas")]);
    await hook.run((h) => h.toggleReminderActive("bins"));
    await pass(5000);
    expect(hook.now.reminders.map((r) => [r.text, r.active])).toEqual([["bins", true], ["gas", true]]);
    expect([mine(), warn.mock.calls]).toEqual([["refused reminders"], [[expect.stringMatching(/redo the change/)]]]);
  });

  // "Please redo the change", over a switch that is as it was asked: redone, it is off again.
  it("the very same change on two devices at once is stored, and nobody is asked to make it again", async () => {
    const hook = await start({ reminders: [daily("bins", { active: false })], remindersRev: 3 });
    b.server.latency = 300;
    b.server.device("u2").update("", { reminders: [daily("bins", { active: true })], remindersRev: 4 });
    await hook.run((h) => h.toggleReminderActive("bins"));
    await pass(3000);
    expect([mine(), stored().map((r) => r.active), hook.now.reminders.map((r) => r.active)]).toEqual([["refused reminders"], [true], [true]]);
    expect([warn.mock.calls, b.logged.length]).toEqual([[], 1]);
    await hook.run((h) => h.toggleReminderActive("bins"));
    await pass(3000);
    expect([stored().map((r) => r.active), b.server.read("remindersRev")]).toEqual([[false], 5]);
  });

  it("before they have been read is refused, said, and answered with nothing", async () => {
    b.server.seed({ reminders: [daily("bins")], remindersRev: 3 });
    warn.mockClear();
    const hook = await mount();
    expect(await hook.run((h) => h.toggleReminderActive("bins"))).toBeNull();
    expect(warn.mock.calls).toEqual([[NOT_LOADED_TEXT]]);
    await pass(100);
    expect([mine(), stored().length]).toEqual([[], 1]);
  });

  it("pressed too early in the editor is said in the editor, which keeps the text and takes the next press", async () => {
    b.server.seed({ reminders: [daily("bins")], remindersRev: 3 });
    warn.mockClear();
    wifiOff(b.server);
    const hook = await mount();
    await hook.run((h) => h.openNewReminder());
    await hook.run((h) => h.setEditor((e) => ({ ...e, draft: { ...e.draft, text: "bread", times: ["22:00"] } })));
    expect(await hook.run((h) => h.saveReminderFromEditor())).toBeNull();
    expect([hook.now.editor.draft.text, hook.now.editor.refused, warn.mock.calls]).toEqual(["bread", NOT_LOADED_REMINDERS, []]);
    wifiOn(b.server);
    await pass(3000);
    expect(hook.now.editor.refused, "gone once they are loaded").toBe("");
    await hook.run((h) => h.saveReminderFromEditor());
    await pass(100);
    expect([hook.now.editor, stored().map((r) => r.text)]).toEqual([null, ["bins", "bread"]]);
    // The window draws it, with Save still there, and the next change takes it away.
    expect(appCode()).toContain('{draft:d,refused:""}');
    expect(appCode()).toContain("refused={reminderEditor.refused}");
  });
});

// v19.3.0 (#2, Patryk): the editor is held open while somebody else changes the same one.
describe("another device changes the reminder that is open", () => {
  const GAS = daily("gas", { times: ["21:00", "22:00"] });
  const type = (hook, change) => hook.run((h) => h.setEditor((e) => ({ ...e, draft: { ...e.draft, ...change } })));
  async function open(change) {
    const hook = await start({ reminders: [daily("bins"), GAS], remindersRev: 3 });
    await hook.run((h) => h.openEditReminder(h.reminders[1]));
    if (change) await type(hook, change);
    return hook;
  }
  const there = async (extra) => {
    b.server.device("u2").replace("reminders", extra ? [daily("bins"), { ...GAS, ...extra }] : [daily("bins")]);
    await pass(100);
  };
  const gas = () => { const r = stored().find((x) => x.id === "gas"); return [r.text, Object.values(r.times), r.active]; };

  it("what was not touched here follows, is said, and is not undone by Save", async () => {
    const hook = await open({ text: "gas off" });
    await there({ active: false, times: ["23:00"] });
    expect(hook.now.editor.draft).toMatchObject({ text: "gas off", times: ["23:00"], active: false });
    expect(hook.now.reminderChanged).toEqual({ lead: "Changed on another device:", items: ["times 21:00, 22:00 → 23:00", "status Active → Inactive"], also: "" });
    await hook.run((h) => h.saveReminderFromEditor());
    await pass(100);
    expect([gas(), hook.now.editor, hook.now.both]).toEqual([["gas off", ["23:00"], false], null, null]);
  });

  it("an editor nobody has touched is not an unsaved change for it", async () => {
    const hook = await open();
    await there({ text: "gas and water", recurrence: { type: "weekly", days: [1] } });
    expect([hook.now.editor.draft.text, hook.now.reminderDirty]).toEqual(["gas and water", false]);
    expect(hook.now.reminderChanged.items).toEqual(["text updated", "recurrence Weekly: Sun, Mon, Tue, Wed, Thu, Fri, Sat → Weekly: Mon"]);
  });

  it("the same one changed in both stops Save, which goes on with either answer", async () => {
    for (const [side, times] of [["theirs", ["23:30"]], ["mine", ["20:00"]]]) {
      const hook = await open({ text: "gas off", times: ["20:00"] });
      await there({ times: ["23:30"], active: false });
      expect(await hook.run((h) => h.saveReminderFromEditor())).toBeNull();
      expect(hook.now.both).toMatchObject({ of: "reminder", keys: ["times"], rows: [{ label: "Times", mine: "20:00", theirs: "23:30" }], theirs: "Theirs" });
      expect(hook.now.both.sentence).toBe("The times of this reminder were changed on another device too. Which are right?");
      expect([mine(), hook.now.editor.id]).toEqual([[], "gas"]);
      const saved = await hook.run((h) => h.saveReminderFromEditor({ keys: h.both.keys, side }));
      expect(saved.length).toBe(2);
      await pass(100);
      expect([gas(), hook.now.editor]).toEqual([["gas off", times, false], null]);
      await hook.unmount();
      b.server.writes.length = 0;
    }
  });

  it("an answer that makes a reminder Save refuses stays open to be put right", async () => {
    const once = (date, times) => ({ recurrence: { type: "once", date, days: [] }, times });
    const hook = await start({ reminders: [daily("gas", once("2027-01-20", ["09:00"]))], remindersRev: 3 });
    await hook.run((h) => h.openEditReminder(h.reminders[0]));
    await type(hook, { times: ["20:00"], recurrence: { type: "once", date: "2027-01-21", days: [] } });
    b.server.device("u2").replace("reminders", [daily("gas", once(TODAY, ["09:00"]))]);
    await pass(100);
    await hook.run((h) => h.saveReminderFromEditor());
    expect(hook.now.both.rows).toEqual([{ key: "recurrence", label: "Recurrence", mine: "Once on Thu\u00a021.01", theirs: "Once on Fri\u00a015.01" }]);
    // Theirs is today, and 20:00 has gone by.
    expect(await hook.run((h) => h.saveReminderFromEditor({ keys: ["recurrence"], side: "theirs" }))).toBeNull();
    expect([mine(), hook.now.editor.draft.recurrence.date, hook.now.editor.draft.times]).toEqual([[], TODAY, ["20:00"]]);
  });

  // The press comes a frame before the change is drawn, so it is the editor as it WAS that
  // saves, on a list that has already moved on. Nobody can be asked.
  it("a change that lands under the very press is kept as well, and that is said", async () => {
    const hook = await open({ text: "gas off", times: ["20:00"] });
    const before = hook.now;
    await there({ times: ["23:30"], active: false });
    await hook.run(() => before.saveReminderFromEditor());
    await pass(100);
    expect(gas()).toEqual(["gas off", ["23:30"], false]);
    expect(warn.mock.calls).toEqual([["Reminder: times stayed 23:30, because another device changed them too. Your 20:00 was not saved."]]);
  });

  it("is told only what changes when it comes up: not an order, nor the half that is not in use", () => {
    const same = (key, a, b) => REMINDER_MERGE.fields.find((f) => f.key === key).same(a, b);
    const rec = (type, date, days) => ({ recurrence: { type, date, days } });
    expect(same("times", { times: ["21:00", "20:00"] }, { times: ["20:00", "21:00", "20:00"] })).toBe(true);
    expect(same("recurrence", rec("once", TODAY, [1]), rec("once", TODAY, []))).toBe(true);
    expect(same("recurrence", rec("weekly", TODAY, [4, 1]), rec("weekly", "2027-02-01", [1, 4]))).toBe(true);
    expect(same("recurrence", rec("weekly", TODAY, [1]), rec("weekly", TODAY, [1, 4]))).toBe(false);
    expect(same("recurrence", rec("weekly", TODAY, [1]), rec("once", TODAY, [1]))).toBe(false);
  });

  it("deleted there, it says so and cannot be saved", async () => {
    const hook = await open({ text: "gas off" });
    expect(hook.now.reminderGone).toBe("");
    await there(null);
    expect(hook.now.reminderGone).toBe(REMINDER_GONE);
    expect(await hook.run((h) => h.saveReminderFromEditor())).toBeNull();
    await pass(100);
    expect([mine(), hook.now.editor.draft.text, stored().length]).toEqual([[], "gas off", 1]);
    // The next one opened is a new one, and there is nothing it could have lost.
    await hook.run((h) => h.openNewReminder());
    expect([hook.now.reminderGone, hook.now.reminderChanged]).toEqual(["", null]);
  });
});

describe("a reminder that is due", () => {
  const KEY = "rem_bins_" + TODAY + "_21:00";

  it("is shown until Done, on every device, and stays done", async () => {
    const hook = await start();
    expect([due(hook), hook.now.reminderCount]).toEqual([[KEY], 1]);
    await hook.run(() => press(row(hook, KEY), "Done"));
    expect(due(hook)).toEqual([]);
    await pass(100);
    expect([mine(), b.server.read("reminderFires/" + KEY).status]).toEqual([["took reminderFires"], "done"]);
    await pass(60 * MIN);
    expect(due(hook)).toEqual([]);
  });

  // App's clock ticks every 15 seconds, so just after midnight it still says 23:59, of the
  // day before. With the new day's date beside it that whole day's reminders were due.
  it("in the first seconds after midnight is last night's, never the new day's", async () => {
    const hook = await start();
    vi.setSystemTime(new Date(2027, 0, 16, 0, 0, 5));
    await hook.render({ nowMins: 23 * 60 + 59 });
    expect(due(hook)).toEqual([reminderFireKey("bins", TODAY, "21:00")]);
    await hook.render({ nowMins: 0, today: "2027-01-16" });
    expect(due(hook)).toEqual([]);
    expect(appCode()).toContain("useReminders({ nowMins, today,");
  });
  it("comes back fifteen minutes after Snooze, with nothing touched", async () => {
    const hook = await start();
    await hook.run(() => press(row(hook, KEY), "Snooze 15m"));
    expect(due(hook)).toEqual([]);
    await pass(14 * MIN);
    expect(due(hook)).toEqual([]);
    await pass(2 * MIN);
    expect(due(hook)).toEqual([KEY]);
  });

  it("leaves no trace of the days before, cleared by itself and once", async () => {
    const old = "rem_bins_2027-01-14_21:00";
    const hook = await start({
      reminders: [daily("bins")], remindersRev: 3,
      reminderFires: { [old]: { status: "done", at: 5 }, [KEY]: { status: "done", at: 5 } }, reminderFiresRev: 8,
    });
    await pass(5 * MIN);
    // The list is heard a moment before its number, so the first try is refused.
    expect([due(hook), Object.keys(b.server.read("reminderFires")), mine()]).toEqual([[], [KEY], ["refused reminderFires", "took reminderFires"]]);
  });
});
