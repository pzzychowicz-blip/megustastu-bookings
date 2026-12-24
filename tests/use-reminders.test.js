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
import { NOT_LOADED_TEXT } from "../src/lib/dbError.js";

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
  const r = useReminders({ ...args, setWriteWarning: warn, reminderEditor: editor, setReminderEditor: setEditor, setConfirmReminderDel: vi.fn() });
  return { ...r, editor, setEditor };
}
const mount = (args, how) => mountHook(useWithEditor, { nowMins: 21 * 60 + 5, ...args }, how);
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

  it("before they have been read is refused, said, and answered with nothing", async () => {
    b.server.seed({ reminders: [daily("bins")], remindersRev: 3 });
    warn.mockClear();
    const hook = await mount();
    expect(await hook.run((h) => h.toggleReminderActive("bins"))).toBeNull();
    expect(warn.mock.calls).toEqual([[NOT_LOADED_TEXT]]);
    await pass(100);
    expect([mine(), stored().length]).toEqual([[], 1]);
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
    expect([due(hook), Object.keys(b.server.read("reminderFires")), mine()]).toEqual([[], [KEY], ["took reminderFires"]]);
  });
});
