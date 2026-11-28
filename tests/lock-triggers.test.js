// tests/lock-triggers.test.js — v19.0.0 phase 5: a PIN device's automatic
// locks (src/hooks/useLockTriggers.js), and the policy's way to them.
//
// WHEN a lock is due is `dueLock`'s, tested in tests/session-lock.test.js.
// This file holds the parts around it: what counts as use, when the question
// is asked, that an answer locks the device (and a locked one keeps its
// reason), the policy's copy on the device for the app-start lock, and the
// wiring from App down to the hook, read from the source with comments
// stripped.
import { describe, it, expect, beforeEach, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { setTimeZone } from "../src/lib/day.js";
import { PIN_LOCK_DEFAULTS } from "../src/lib/session-lock.js";
import {
  pinState, setLockState, setPinDevice, resetPinStore, PIN_POLICY_KEY, readPinPolicy, writePinPolicy,
} from "../src/lib/pin-store.js";
import { setActivitySink } from "../src/lib/activitySink.js";
import { listenForUse, askEvery, lockIfDue, LOCK_TICK_MS, USE_EVENTS } from "../src/hooks/useLockTriggers.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
beforeEach(() => { store.clear(); resetPinStore(); });
beforeAll(() => { setTimeZone("Atlantic/Canary"); });
afterAll(() => { setTimeZone(null); });

const read = (rel) => stripComments(readFileSync(fileURLToPath(new URL("../src/" + rel, import.meta.url)), "utf8")).join("\n");

// A window and a document that record what is added to them. Like the real
// ones, a listener is removed by its type, its function and its capture flag.
function fakeTarget() {
  const t = {
    listeners: [],
    timers: new Map(),
    next: 1,
    visibilityState: "visible",
    addEventListener(type, fn, opts) { t.listeners.push({ type, fn, opts }); },
    removeEventListener(type, fn, opts) {
      const cap = (o) => !!(o === true || (o && o.capture));
      t.listeners = t.listeners.filter((l) => !(l.type === type && l.fn === fn && cap(l.opts) === cap(opts)));
    },
    fire(type) { t.listeners.filter((l) => l.type === type).forEach((l) => l.fn({ type })); },
    setInterval(fn, ms) { const id = t.next++; t.timers.set(id, { fn, ms }); return id; },
    clearInterval(id) { t.timers.delete(id); },
  };
  return t;
}

describe("what counts as use", () => {
  it("a press, a key, a wheel turn and a touch, in the capture phase and passive", () => {
    expect(USE_EVENTS).toEqual(["pointerdown", "keydown", "wheel", "touchstart"]);
    const win = fakeTarget();
    let used = 0;
    const stop = listenForUse(win, () => { used++; });
    expect(win.listeners.map((l) => l.type)).toEqual(USE_EVENTS);
    win.listeners.forEach((l) => expect(l.opts, l.type).toEqual({ capture: true, passive: true }));
    USE_EVENTS.forEach((type) => win.fire(type));
    expect(used).toBe(4);
    stop();
    expect(win.listeners, "all four come off again").toEqual([]);
  });
});

describe("when it asks", () => {
  it("at once, every 15 seconds, and when the page is shown again; never after it stops", () => {
    expect(LOCK_TICK_MS).toBe(15000);
    const win = fakeTarget();
    const doc = fakeTarget();
    let asked = 0;
    const stop = askEvery(win, doc, LOCK_TICK_MS, () => { asked++; });
    expect(asked, "at once").toBe(1);
    const timers = [...win.timers.values()];
    expect(timers.map((t) => t.ms)).toEqual([15000]);
    timers[0].fn();
    expect(asked, "on the tick").toBe(2);
    doc.visibilityState = "hidden";
    doc.fire("visibilitychange");
    expect(asked, "not when the page is hidden").toBe(2);
    doc.visibilityState = "visible";
    doc.fire("visibilitychange");
    expect(asked, "when it is shown again").toBe(3);
    stop();
    expect(win.timers.size).toBe(0);
    expect(doc.listeners).toEqual([]);
  });
});

describe("lockIfDue", () => {
  const START = Date.UTC(2026, 10, 28, 15, 0); // a winter Saturday, Canary time is UTC
  const MIN = 60000;
  const IDLE_ONLY = { ...PIN_LOCK_DEFAULTS, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false };
  const NORMAL = () => ({ open: 13, close: 22, closed: false });
  const ctx = (extra) => ({ policy: IDLE_ONLY, online: true, hoursOf: NORMAL, shifts: { split: 17, enabled: true }, ...extra });

  it("locks when a lock is due, keeping whose session it was and saying why", () => {
    setLockState({ locked: false, reason: null, uid: "uidA", since: START });
    expect(lockIfDue(ctx({ now: START + 9 * MIN, lastInputAt: START }))).toBeNull();
    expect(pinState().lock.locked).toBe(false);
    const due = lockIfDue(ctx({ now: START + 11 * MIN, lastInputAt: START }));
    expect(due).toMatchObject({ reason: "idle", mins: 10 });
    expect(pinState().lock).toEqual({ locked: true, reason: { reason: "idle", mins: 10 }, uid: "uidA", since: START });
  });
  it("measures from the session's start in the store, not from what the caller holds", () => {
    // A stale use from before this session would make the lock due; the
    // session that started a minute ago (an unlock) is what counts.
    setLockState({ locked: false, reason: null, uid: "uidA", since: START + 10 * MIN });
    expect(lockIfDue(ctx({ now: START + 11 * MIN, lastInputAt: START, sessionStart: 0 }))).toBeNull();
    expect(pinState().lock.locked).toBe(false);
  });
  it("a moment locks a session that started before it, after a minute without use", () => {
    const pol = { ...PIN_LOCK_DEFAULTS, idleOn: false };
    setLockState({ locked: false, reason: null, uid: "uidA", since: Date.UTC(2026, 10, 28, 21, 30) });
    const close = Date.UTC(2026, 10, 28, 22, 0);
    expect(lockIfDue(ctx({ policy: pol, now: close + 30 * 1000, lastInputAt: close - 10 * 1000 })), "still in use").toBeNull();
    expect(lockIfDue(ctx({ policy: pol, now: close + 61 * 1000, lastInputAt: close - 10 * 1000 }))).toMatchObject({ reason: "close", hour: 22 });
    expect(pinState().lock.reason).toEqual({ reason: "close", hour: 22 });
  });
  it("offline, nothing locks by itself", () => {
    setLockState({ locked: false, reason: null, uid: "uidA", since: START });
    expect(lockIfDue(ctx({ online: false, now: START + 60 * MIN, lastInputAt: START }))).toBeNull();
    expect(pinState().lock.locked).toBe(false);
  });
  it("a device the store already holds locked keeps the reason it was locked for", () => {
    setLockState({ locked: true, reason: { reason: "manual", by: "Ana" }, uid: "uidA", since: START });
    expect(lockIfDue(ctx({ now: START + 60 * MIN, lastInputAt: START }))).toBeNull();
    expect(pinState().lock.reason).toEqual({ reason: "manual", by: "Ana" });
  });
  // v19.0.0 phase 9: a lock by itself is one sign-in entry, the device's
  // (`auto`), with its reason; no lock is no entry.
  it("a lock goes in the sign-in log as the device's, with its reason, and only a lock does", () => {
    const sunk = [];
    setActivitySink((entries) => { sunk.push(...entries); });
    try {
      setPinDevice({ id: "dev123", name: "Bar tablet", since: 1 });
      setLockState({ locked: false, reason: null, uid: "uidA", since: START });
      lockIfDue(ctx({ now: START + 9 * MIN, lastInputAt: START }));
      expect(sunk, "not due").toEqual([]);
      lockIfDue(ctx({ now: START + 11 * MIN, lastInputAt: START }));
      expect(sunk).toEqual([{ kind: "session", auto: true, text: "locked · Bar tablet · after 10 minutes without use" }]);
      lockIfDue(ctx({ now: START + 12 * MIN, lastInputAt: START }));
      expect(sunk, "locked already").toHaveLength(1);
    } finally {
      setActivitySink(null);
    }
  });
});

describe("the policy's copy on this device", () => {
  it("is the defaults when absent or unreadable, and reads back what was written, sanitised", () => {
    expect(readPinPolicy()).toEqual(PIN_LOCK_DEFAULTS);
    store.set(PIN_POLICY_KEY, "{not json");
    expect(readPinPolicy()).toEqual(PIN_LOCK_DEFAULTS);
    writePinPolicy({ onAppStart: false, idleMins: 25, mystery: 1 });
    expect(JSON.parse(store.get(PIN_POLICY_KEY))).toEqual({ ...PIN_LOCK_DEFAULTS, onAppStart: false, idleMins: 25 });
    expect(readPinPolicy()).toEqual({ ...PIN_LOCK_DEFAULTS, onAppStart: false, idleMins: 25 });
    expect(PIN_POLICY_KEY).toBe("mgt-pin-policy");
  });
  it("main.jsx asks it for the app-start lock, before the first render", () => {
    const MAIN = read("main.jsx");
    expect(MAIN).toContain("lockAtAppStart(readPinPolicy().onAppStart);");
    expect(MAIN.indexOf("lockAtAppStart(")).toBeLessThan(MAIN.indexOf(".render("));
  });
  it("useRoles writes it from every read of settings/admin, and from nowhere else", () => {
    const ROLES = read("hooks/useRoles.js");
    const i = ROLES.indexOf('onValue(ref(db, "settings/admin")');
    const j = ROLES.indexOf('dbError("settings/admin")', i);
    expect(i).toBeGreaterThan(0);
    expect(ROLES.slice(i, j)).toContain("writePinPolicy(next.pinLock);");
    expect(ROLES.match(/writePinPolicy\(/g)).toHaveLength(1);
  });
});

describe("the wiring", () => {
  const app = appCode();
  const HOOK = read("hooks/useLockTriggers.js");
  it("App hands BookingApp whether this is a PIN device and whether it is online", () => {
    expect(app).toContain("locked={pin.covered} pinOn={pin.pinOn} pinOnline={pin.online}");
    expect(app).toContain("export function BookingApp({uid, locked, pinOn, pinOnline, onDraft}){");
  });
  it("BookingApp asks only while the device is unlocked, with the synced policy and the shifts", () => {
    expect(app).toContain("useLockTriggers({on:!!pinOn&&!locked,online:pinOnline,policy:pinLock,split:dayShifts.split,shiftsOn:dayShifts.enabled});");
  });
  it("the hook counts the mount as use BEFORE it first asks, and asks with the restaurant's hours", () => {
    expect(HOOK.indexOf("listenForUse(window")).toBeGreaterThan(0);
    expect(HOOK.indexOf("listenForUse(window")).toBeLessThan(HOOK.indexOf("askEvery(window"));
    expect(HOOK).toContain("hoursOf: hoursFor,");
    expect(HOOK).toContain("lastInputAt: lastUse.current,");
  });
  it("Settings' policy saver is a tracked one, so every change to it has an Undo", () => {
    expect(app).toContain('pinLock:["settings/admin",setPinLock],');
    expect(app).toContain("onSetPinLock={settingsUndo.save.pinLock}");
  });
});
