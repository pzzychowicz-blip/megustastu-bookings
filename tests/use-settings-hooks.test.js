// @vitest-environment happy-dom
// tests/use-settings-hooks.test.js — v19.3.0 (#14)
//
// `useOperatingHours`, `useTagSettings` and `useSchemaGate` RUN on the real Firebase SDK
// and the restaurant's own rules (tests/CLAUDE.md, "The saving hooks are RUN"). The hours
// decide what every slot check in the app reads, and the gate whether anything is saved.
// And what every list and setting is saved through, `writeWithRev`, on a slow line.

import { afterEach, describe, it, expect, vi } from "vitest";
import { firebase, wifiOff, wifiOn } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import { useOperatingHours } from "../src/hooks/useOperatingHours.js";
import { useTagSettings } from "../src/hooks/useTagSettings.js";
import { useSchemaGate } from "../src/hooks/useSchemaGate.js";
import { useOptimizerSettings } from "../src/hooks/useOptimizerSettings.js";
import { useWaitlist } from "../src/hooks/useWaitlist.js";
import { useLayout } from "../src/hooks/useLayout.js";
import { barredInTableId, CLOSE, OPEN, hoursFor, setHourExceptions, setWeekHours, DEFAULT_WEEK_HOURS } from "../src/lib/constants.js";
import { resetSchemaGate, schemaAllows, SCHEMA, SCHEMA_ENFORCE_KEY } from "../src/lib/schema.js";
import { DEFAULT_TAG_LIST } from "../src/lib/tags.js";
import { writeWithRev } from "../src/lib/revGuard.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const FRIDAY = "2027-01-15", SATURDAY = "2027-01-16";
const b = bench(new Date(2027, 0, 15, 18, 0));
afterEach(() => { resetSchemaGate(); firebase.isDevDb = true; setWeekHours(DEFAULT_WEEK_HOURS); setHourExceptions({}); });

const sent = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => (w.ok ? "took " : "refused ") + w.paths.join(" "));
const log = () => b.logged.map((e) => e.text);
const asStaff = () => b.server.seed({ settings: { admin: { enforceRoles: true } }, roles: { u1: { email: "staff@test", role: "staff" } } });
const day = (open, close, closed = false) => ({ open, close, closed });
const week = (d) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((i) => [i, d]));

describe("the opening hours", () => {
  const stored = () => b.server.read("settings/operatingHours");
  const mount = async (tree, how) => {
    if (tree) b.server.seed({ "settings/operatingHours": tree, "settings/operatingHoursRev": 7 });
    const hook = await mountHook((a) => useOperatingHours(a.date), { date: FRIDAY }, how);
    await pass(100);
    return hook;
  };

  it("are what every slot check reads, for the day on screen", async () => {
    const hook = await mount({ days: { ...week(day(13, 22)), 5: day(12, 24), 6: day(18, 23) } });
    expect([OPEN, CLOSE]).toEqual([12, 24]);
    await hook.render({ date: SATURDAY });
    expect([OPEN, CLOSE, hoursFor(FRIDAY).close]).toEqual([18, 23, 24]);
    await happens(() => b.server.device("u2").update("settings", { operatingHours: { days: week(day(10, 20)) }, operatingHoursRev: 8 }));
    await pass(100);
    expect([OPEN, CLOSE, hook.now.weekHours[1]]).toEqual([10, 20, day(10, 20)]);
  });

  it("nothing is saved before they have been read", async () => {
    b.server.seed({ "settings/operatingHours": { days: week(day(12, 24)) }, "settings/operatingHoursRev": 7 });
    const hook = await mountHook((a) => useOperatingHours(a.date), { date: FRIDAY });
    expect(await hook.run((h) => [h.saveDayHours(5, { open: 9 }), h.saveAllDays(day(9, 20)), h.saveException(null, { from: SATURDAY, open: 9, close: 20 })])).toEqual([false, false, false]);
    await pass(100);
    expect([sent(), stored().days[5]]).toEqual([[], day(12, 24)]);
  });

  it("one day is changed, two days in a row, or all of them", async () => {
    const hook = await mount({ days: week(day(13, 22)) }, { strict: true });
    await hook.run((h) => { h.saveDayHours(5, { close: 24 }); h.saveDayHours(6, { closed: true }); });
    expect([CLOSE, hook.now.weekHours[6].closed]).toEqual([24, true]);
    await pass(200);
    expect([stored().days[5], stored().days[6], b.server.read("settings/operatingHoursRev")]).toEqual([day(13, 24), day(13, 22, true), 9]);
    await hook.run((h) => h.saveAllDays({ open: 12, close: 23 }));
    await pass(100);
    expect(Object.values(stored().days)).toEqual(Array(7).fill(day(12, 23)));
    expect(log().length).toBe(3);
  });

  it("a special day is put in, changed and taken out, each said in the log; one long over goes by itself", async () => {
    const hook = await mount({ days: week(day(13, 22)), exceptions: { old: { from: "2026-12-01", to: "2026-12-01", closed: true, open: 13, close: 22, note: "" } } });
    await hook.run((h) => h.saveException(null, { from: SATURDAY, to: SATURDAY, open: 18, close: 24, note: " Concert " }));
    const [id] = Object.keys(hook.now.exceptions);
    expect([Object.keys(hook.now.exceptions).length, hoursFor(SATURDAY).open, hoursFor(FRIDAY).open]).toEqual([1, 18, 13]);
    await hook.run((h) => h.saveException(id, { from: SATURDAY, to: SATURDAY, closed: true, open: 18, close: 24, note: "Concert" }));
    expect(hoursFor(SATURDAY).closed).toBe(true);
    await pass(200);
    expect(log().map((t) => t.split(" ·")[0])).toEqual(["added a special day", "changed a special day"]);
    expect(Object.keys(stored().exceptions)).toEqual([id]);
    // The two are one node, so a change of the week has to carry the special days along.
    await hook.run((h) => { h.saveDayHours(1, { open: 12 }); h.saveAllDays(day(13, 22)); });
    await pass(200);
    expect([Object.keys(stored().exceptions), hoursFor(SATURDAY).closed]).toEqual([[id], true]);
    b.logged.length = 0;
    await hook.run((h) => h.removeException(id));
    await pass(100);
    expect([stored().exceptions, hoursFor(SATURDAY).closed, stored().days[6]]).toEqual([undefined, false, day(13, 22)]);
    expect(log().map((t) => t.split(" ·")[0])).toEqual(["removed a special day"]);
    expect(await hook.run((h) => h.saveException(null, { from: "soon" }))).toBe(false);
  });

  it("hours the server refuses go back to what is stored, and the slot checks with them", async () => {
    asStaff();
    const hook = await mount({ days: week(day(13, 22)) });
    await hook.run((h) => h.saveDayHours(5, { close: 24 }));
    expect(CLOSE).toBe(24);
    await pass(100);
    expect([CLOSE, hook.now.weekHours[5].close, log()]).toEqual([22, 22, []]);
  });

  it("Undo puts the week and the special days back in one write", async () => {
    const hook = await mount({ days: week(day(13, 22)) });
    const was = { week: hook.now.weekHours, exceptions: hook.now.exceptions };
    await hook.run((h) => { h.saveAllDays(day(9, 15)); h.saveException("x1", { from: SATURDAY, to: SATURDAY, closed: true, open: 9, close: 15 }); });
    await pass(100);
    await hook.run((h) => h.restoreHours(was));
    await pass(100);
    expect([stored(), sent().length]).toEqual([{ days: week(day(13, 22)) }, 3]);
  });
});

describe("the layout", () => {
  // Each character a keyboard has, in a table's name, saved on the real SDK.
  it("a table's name is refused exactly where it could not be stored, and | which joins two", async () => {
    const hook = await mountHook(useLayout);
    await pass(100);
    const asItWas = hook.now.layout, thrown = [], barred = [];
    for (let c = 33; c < 127; c++) {
      const id = "a" + String.fromCharCode(c) + "b";
      if (barredInTableId(id)) barred.push(id[1]);
      try { await hook.run((h) => h.saveLayout({ ...asItWas, tables: asItWas.tables.concat([{ id, capacity: 2, zone: "indoor" }]) })); } catch { thrown.push(id[1]); }
      await pass(30);   // answered, or the next one waits its turn and throws nothing here
    }
    expect(barred).toEqual(thrown.concat(["|"]));
    expect(barred.join("")).toBe("#$./[]|");
    expect(barredInTableId("Bar 12")).toBe("");
  });
});

describe("the tag list", () => {
  const VIP = { v: 1, guest: [{ id: "g-vip", label: "VIP" }], occasion: [] };
  const names = (hook) => hook.now.tagList.guest.map((t) => t.label).join(" ");
  const stored = () => (b.server.read("settings/tags").guest || []);
  const mount = async (tree) => {
    if (tree) b.server.seed({ "settings/tags": tree, "settings/tagsRev": 2 });
    const hook = await mountHook(useTagSettings);
    await pass(100);
    return hook;
  };

  it("is the app's own until somebody changes it, and reading it writes nothing", async () => {
    const hook = await mount();
    expect([names(hook), sent()]).toEqual([DEFAULT_TAG_LIST.guest.map((t) => t.label).join(" "), []]);
  });

  it("is saved with its number and logged once it has landed; the same list again is no write", async () => {
    const hook = await mount(VIP);
    const next = { ...VIP, guest: VIP.guest.concat([{ id: "g-dog", label: "Dog" }]) };
    expect(await hook.run((h) => h.saveTagList(next))).toBe(true);
    expect([names(hook), log().length]).toEqual(["VIP Dog", 0]);
    await pass(100);
    expect(await hook.run((h) => h.saveTagList(next))).toBe(true);
    await pass(100);
    expect([Object.values(stored()).map((t) => t.id), b.server.read("settings/tagsRev"), sent().length, log().length]).toEqual([["g-vip", "g-dog"], 3, 1, 1]);
  });

  it("is not saved before it has been read, and says so", async () => {
    b.server.seed({ "settings/tags": VIP, "settings/tagsRev": 2 });
    const hook = await mountHook(useTagSettings);
    expect(await hook.run((h) => h.saveTagList(DEFAULT_TAG_LIST))).toBe(false);
    expect(hook.now.tagError).toContain("has not loaded yet");
    await pass(100);
    expect([names(hook), sent()]).toEqual(["VIP", []]);
  });

  it("a refusal says why and shows what is stored; the next save that works takes the words away", async () => {
    asStaff();
    const hook = await mount(VIP);
    await hook.run((h) => h.saveTagList({ ...VIP, guest: [] }));
    await pass(100);
    expect([names(hook), hook.now.tagError, log()]).toEqual(["VIP", "The tag list was not saved: the database refused the change (permission denied).", []]);
    b.server.seed({ "settings/admin/enforceRoles": null });
    await hook.run((h) => h.saveTagList({ ...VIP, guest: [] }));
    await pass(100);
    expect([names(hook), hook.now.tagError]).toEqual(["", null]);
  });
});

describe("the schema gate", () => {
  const start = async (tree, prod = true, how) => {
    firebase.isDevDb = !prod;
    if (tree) b.server.seed(tree);
    const hook = await mountHook(useSchemaGate, {}, how);
    expect(schemaAllows()).toBe(false);          // nothing is sent before the number is known
    await pass(200);
    return hook;
  };
  const stored = () => [b.server.read("schema/v"), b.server.read("schemaRev")];
  // Any saver behind the gate: the tag list's.
  async function saveThrough() {
    const tags = await mountHook(useTagSettings);
    await pass(100);
    await tags.run((h) => h.saveTagList({ v: 1, guest: [], occasion: [] }));
    await pass(100);
    return b.server.read("settings/tagsRev");
  }

  it("a newer app tells the database its number, once", async () => {
    const hook = await start({ schema: { v: SCHEMA - 1 }, schemaRev: 4 }, true, { strict: true });
    expect([stored(), sent(), hook.now.blocked, schemaAllows()]).toEqual([[SCHEMA, 5], ["took schema schemaRev"], false, true]);
  });

  it("the first app there ever was does too", async () => {
    await start(null);
    expect(stored()).toEqual([SCHEMA, 1]);
  });

  it("an app that has fallen behind stops saving, the moment the number goes up", async () => {
    const hook = await start({ schema: { v: SCHEMA }, schemaRev: 4 });
    expect([hook.now.blocked, sent()]).toEqual([false, []]);
    await happens(() => b.server.device("u2").update("", { schema: { v: SCHEMA + 1 }, schemaRev: 5 }));
    await pass(100);
    expect([hook.now.blocked, schemaAllows(), await saveThrough(), sent()]).toEqual([true, false, null, []]);
    // Lowered by hand in the console, after a rollback: it saves again, with no reload.
    b.server.seed({ "schema/v": SCHEMA });
    await pass(100);
    expect([hook.now.blocked, schemaAllows(), await saveThrough()]).toEqual([false, true, 1]);
  });

  it("staff on a newer app are not held up by a number they may not raise, and it is asked once", async () => {
    asStaff();
    const hook = await start({ schema: { v: SCHEMA - 1 }, schemaRev: 4 });
    await happens(() => wifiOff(b.server));
    await happens(() => wifiOn(b.server));
    await pass(2000);
    b.server.seed({ "schema/v": SCHEMA - 2 });      // heard again, and still not asked again
    await pass(100);
    expect([stored(), sent(), hook.now.blocked, schemaAllows()]).toEqual([[SCHEMA - 2, 4], ["refused schema schemaRev"], false, true]);
  });

  it("on DEV it only warns and never tells, unless this browser is told to be strict", async () => {
    const hook = await start({ schema: { v: SCHEMA + 1 }, schemaRev: 4 }, false);
    expect([hook.now.blocked, schemaAllows(), await saveThrough()]).toEqual([false, true, 1]);
    expect(b.warned.filter((w) => w.includes("Advisory on DEV")).length).toBe(1);
    await hook.unmount();
    resetSchemaGate();
    b.server.seed({ schema: { v: SCHEMA - 1 } });
    const older = await start(null, false);
    expect(stored()[0]).toBe(SCHEMA - 1);
    await older.unmount();
    resetSchemaGate();
    localStorage.setItem(SCHEMA_ENFORCE_KEY, "1");
    b.server.seed({ schema: { v: SCHEMA + 1 } });
    expect((await start(null, false)).now.blocked).toBe(true);
  });
});

describe("changes quicker than the line", () => {
  const stepper = async (latency) => {
    b.server.seed({ "settings/optimizer": { cutoff: 10, autoSwitch: true }, "settings/optimizerRev": 3 });
    const hook = await mountHook(useOptimizerSettings);
    await pass(100);
    b.server.latency = latency;
    return { hook, up: () => hook.run((h) => h.saveOptimizerSettings({ cutoff: h.optimizerSettings.cutoff + 1 })) };
  };

  it("a stepper goes up by one with every tap, and never back", async () => {
    const { hook, up } = await stepper(150);
    const seen = [];
    for (let i = 0; i < 6; i++) { await up(); await pass(140); seen.push(hook.now.optimizerSettings.cutoff); }
    await pass(3000);
    expect(seen).toEqual([11, 12, 13, 14, 15, 16]);
    expect([b.server.read("settings/optimizer/cutoff"), sent().filter((w) => w.startsWith("refused")), log().length]).toEqual([16, [], 6]);
  });

  it("the first is on its way and only the newest waits, however many came between", async () => {
    const { up } = await stepper(1000);
    for (let i = 0; i < 6; i++) await up();
    await pass(10000);
    expect([sent().length, b.server.read("settings/optimizerRev"), b.server.read("settings/optimizer/cutoff")]).toEqual([2, 5, 16]);
  });

  it("another device's change came first: none of them goes over it, and none is logged", async () => {
    const { hook, up } = await stepper(500);
    b.server.device("u2").update("settings", { optimizer: { cutoff: 20, autoSwitch: false }, optimizerRev: 4 });
    for (let i = 0; i < 3; i++) await up();
    await pass(5000);
    expect([hook.now.optimizerSettings, sent().length, log()]).toEqual([{ cutoff: 20, autoSwitch: false }, 1, []]);
    await up();
    await pass(5000);
    expect([b.server.read("settings/optimizer/cutoff"), b.server.read("settings/optimizerRev")]).toEqual([21, 5]);
  });

  it("another device made the very same change first: the one after it here still goes in", async () => {
    const { hook, up } = await stepper(300);
    b.server.device("u2").update("settings", { optimizer: { cutoff: 11, autoSwitch: true }, optimizerRev: 4 });
    for (let i = 0; i < 3; i++) await up();
    await pass(5000);
    expect([hook.now.optimizerSettings.cutoff, b.server.read("settings/optimizer/cutoff"), b.server.read("settings/optimizerRev")]).toEqual([13, 13, 5]);
    await up();
    await pass(5000);
    expect([b.server.read("settings/optimizer/cutoff"), sent().map((w) => w.split(" ")[0])]).toEqual([14, ["refused", "took", "took"]]);
  });

  // The SDK throws at once at a key it has no place for ("1.5"), and the write that never
  // left stood in the way of every one after it until the page was reloaded.
  it.each([["alone", 0], ["behind one on its way", 1]])("a change that cannot be stored at all, %s, does not stop the next one", async (_, before) => {
    const { up } = await stepper(300);
    const bad = () => writeWithRev("settings/optimizer", { cutoff: 11, "1.5": true }, revRef, () => told.push("refused"));
    const revRef = { current: 3 }, told = [];
    if (before) { await up(); await happens(bad); } else expect(bad).toThrow(/invalid key/);
    await pass(3000);
    expect([told, revRef.current]).toEqual(before ? [["refused"], 4] : [[], 3]);
    await up();
    await pass(3000);
    expect([b.server.read("settings/optimizer/cutoff"), sent()]).toEqual([11 + before, Array(1 + before).fill("took settings/optimizer settings/optimizerRev")]);
  });

  it("three parties added offline stay on the screen while they are sent", async () => {
    b.server.seed({ waitlist: [], waitlistRev: 3 });
    const hook = await mountHook(useWaitlist, { setWriteWarning: () => {} });
    await pass(100);
    await happens(() => wifiOff(b.server));
    for (const name of ["Ana", "Ben", "Cleo"]) await hook.run((h) => h.addToWaitlist({ name, date: FRIDAY }));
    b.server.latency = 100;
    await happens(() => wifiOn(b.server));
    const seen = new Set();
    for (let i = 0; i < 40; i++) { seen.add(hook.now.waitlist.length); await pass(50); }
    expect([[...seen], Object.keys(b.server.read("waitlist")).length, b.server.read("waitlistRev")]).toEqual([[3], 3, 5]);
  });
});
