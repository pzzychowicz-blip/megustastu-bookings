// tests/lock-triggers.test.js — v19.0.0 phase 5: a PIN device's automatic
// locks (src/hooks/useLockTriggers.js), and the policy's way to them.
//
// WHEN a lock is due is `dueLock`'s, tested in tests/session-lock.test.js.
// This file holds the parts around it: what counts as use, when the question
// is asked, that an answer locks the device (and a locked one keeps its
// reason), the policy's copy on the device for the app-start lock, and the
// wiring from App down to the hook, read from the source with comments
// stripped.
import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { Linter } from "eslint";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { setTimeZone } from "../src/lib/day.js";
import { PIN_LOCK_DEFAULTS, dueLock } from "../src/lib/session-lock.js";
import { withoutLockAll } from "../src/lib/lock-all.js";
import { DEFAULT_ADMIN_SETTINGS } from "../src/hooks/useRoles.js";
import {
  pinState, setLockState, setPinDevice, resetPinStore, PIN_POLICY_KEY, readPinPolicy, writePinPolicy,
  PIN_USE_KEY, USE_EVERY_MS, readPinUse, writePinUse, clearPinStorage,
} from "../src/lib/pin-store.js";
import { setActivitySink } from "../src/lib/activitySink.js";
import {
  listenForUse, askEvery, lockIfDue, dueOnReconnect, lockOrHold, LOCK_TICK_MS, USE_EVENTS,
} from "../src/hooks/useLockTriggers.js";
import { HOLD_MS, holdUp, subscribeHold, raiseHold, dropHold } from "../src/lib/lock-hold.js";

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
  // The hold is for a page that has just been shown, so the asking says which it is.
  it("says whether it is asking because the page was shown", () => {
    const win = fakeTarget();
    const doc = fakeTarget();
    const shown = [];
    const stop = askEvery(win, doc, LOCK_TICK_MS, (s) => { shown.push(s); });
    [...win.timers.values()][0].fn("a lateness some browsers pass");
    doc.fire("visibilitychange");
    stop();
    expect(shown).toEqual([false, false, true]);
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

// v19.0.0 follow-up (the tablet test): a tablet waking up is offline for about two
// seconds, and offline nothing locks, so it showed the app before the lock came.
describe("the hold: covered while it reconnects", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { dropHold(); vi.useRealTimers(); });

  it("is up for five seconds at most, and says each change once", () => {
    expect(HOLD_MS).toBe(5000);
    const seen = [];
    const stop = subscribeHold(() => { seen.push(holdUp()); });
    expect(holdUp()).toBe(false);
    raiseHold();
    expect(holdUp()).toBe(true);
    vi.advanceTimersByTime(HOLD_MS - 1);
    expect(holdUp()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(holdUp()).toBe(false);
    dropHold();
    expect(seen, "dropping what is down says nothing").toEqual([true, false]);
    stop();
    raiseHold();
    expect(seen).toHaveLength(2);
  });
  it("a page shown again has its own five seconds", () => {
    raiseHold();
    vi.advanceTimersByTime(4000);
    raiseHold();
    vi.advanceTimersByTime(4000);
    expect(holdUp()).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(holdUp()).toBe(false);
  });
  it("dropped, it leaves no timer to end the next one early", () => {
    raiseHold();
    vi.advanceTimersByTime(4000);
    dropHold();
    raiseHold();
    vi.advanceTimersByTime(4000);
    expect(holdUp()).toBe(true);
  });

  const START = Date.UTC(2026, 10, 28, 15, 0);
  const MIN = 60000;
  const ctx = (extra) => ({
    policy: { ...PIN_LOCK_DEFAULTS, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false },
    online: false, hoursOf: () => ({ open: 13, close: 22, closed: false }), shifts: { split: 17, enabled: true },
    lastInputAt: START, now: START + 11 * MIN, ...extra,
  });
  const unlocked = () => setLockState({ locked: false, reason: null, uid: "uidA", since: START });

  it("is asked for only offline, unlocked, with a lock due", () => {
    unlocked();
    expect(dueOnReconnect(ctx())).toBe(true);
    expect(dueOnReconnect(ctx({ now: START + 9 * MIN })), "nothing due").toBe(false);
    expect(dueOnReconnect(ctx({ online: true })), "online, the lock itself").toBe(false);
    setLockState({ locked: true, reason: null, uid: "uidA", since: START });
    expect(dueOnReconnect(ctx()), "locked already").toBe(false);
    expect(pinState().lock.locked).toBe(true);
  });
  it("measures from the session's start in the store", () => {
    setLockState({ locked: false, reason: null, uid: "uidA", since: START + 10 * MIN });
    expect(dueOnReconnect(ctx({ sessionStart: 0 }))).toBe(false);
  });
  it("comes when the page is shown, not on a tick", () => {
    unlocked();
    lockOrHold(ctx(), false);
    expect(holdUp(), "an outage in the middle of the day").toBe(false);
    lockOrHold(ctx(), true);
    expect(holdUp()).toBe(true);
    expect(pinState().lock.locked, "it is not a lock").toBe(false);
  });
  it("a tick during it neither ends it nor makes it longer", () => {
    unlocked();
    lockOrHold(ctx(), true);
    vi.advanceTimersByTime(3000);
    lockOrHold(ctx({ now: START + 12 * MIN }), false);
    expect(holdUp()).toBe(true);
    vi.advanceTimersByTime(2000);
    expect(holdUp()).toBe(false);
  });
  it("the connection back with the lock due: the lock first, then the hold goes", () => {
    unlocked();
    lockOrHold(ctx(), true);
    const order = [];
    const stop = subscribeHold(() => { order.push(pinState().lock.locked); });
    lockOrHold(ctx({ online: true, now: START + 11 * MIN + 2000 }), false);
    stop();
    expect(holdUp()).toBe(false);
    expect(pinState().lock).toMatchObject({ locked: true, reason: { reason: "idle", mins: 10 } });
    expect(order, "never a frame with neither").toEqual([true]);
  });
  it("the connection back with no lock due: the app as it was", () => {
    unlocked();
    lockOrHold(ctx(), true);
    lockOrHold(ctx({ online: true, policy: { ...ctx().policy, idleOn: false } }), false);
    expect(holdUp()).toBe(false);
    expect(pinState().lock.locked).toBe(false);
  });
  it("shown again with nothing due, nothing comes", () => {
    unlocked();
    lockOrHold(ctx({ now: START + 2 * MIN }), true);
    expect(holdUp()).toBe(false);
  });
});

// v19.0.0 /code-review: two pages of the app on one device share one lock, and
// each heard only its own presses, so the one nobody was touching locked the
// device in the middle of a booking in the other.
describe("the last use, shared by the device's pages", () => {
  const START = Date.UTC(2026, 10, 28, 15, 0);
  const MIN = 60000;
  const IDLE_ONLY = { ...PIN_LOCK_DEFAULTS, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false };
  const ctx = (extra) => ({
    policy: IDLE_ONLY, online: true, hoursOf: () => ({ open: 13, close: 22, closed: false }),
    shifts: { split: 17, enabled: true }, lastInputAt: START, ...extra,
  });
  const unlocked = () => setLockState({ locked: false, reason: null, uid: "uidA", since: START });
  // What another page of this device wrote.
  const otherPage = (at) => store.set(PIN_USE_KEY, JSON.stringify(at));

  it("reads back what was written, and anything else as nobody's", () => {
    expect(PIN_USE_KEY).toBe("mgt-pin-use");
    expect(readPinUse()).toBe(0);
    writePinUse(START);
    expect(readPinUse()).toBe(START);
    for (const junk of ["{not json", '"17"', "null", "-5", "[1]", "{}"]) {
      store.set(PIN_USE_KEY, junk);
      expect(readPinUse(), junk).toBe(0);
    }
  });
  it("is written at most every five seconds, and at once after a clock set back", () => {
    expect(USE_EVERY_MS).toBe(5000);
    writePinUse(START);
    writePinUse(START + USE_EVERY_MS - 1);
    expect(readPinUse(), "a press a moment later").toBe(START);
    writePinUse(START + USE_EVERY_MS);
    expect(readPinUse()).toBe(START + USE_EVERY_MS);
    writePinUse(START - 60 * MIN);
    expect(readPinUse(), "the clock went back an hour").toBe(START - 60 * MIN);
  });
  it("a page nobody touches does not lock the device while another page is in use", () => {
    unlocked();
    otherPage(START + 10 * MIN);
    expect(lockIfDue(ctx({ now: START + 11 * MIN })), "pressed a minute ago, over there").toBeNull();
    expect(pinState().lock.locked).toBe(false);
    // Read again each time, so the last press of the other page is what counts.
    otherPage(START + 12 * MIN);
    expect(lockIfDue(ctx({ now: START + 21 * MIN }))).toBeNull();
    expect(lockIfDue(ctx({ now: START + 22 * MIN }))).toMatchObject({ reason: "idle", dueAt: START + 22 * MIN });
    expect(pinState().lock.locked, "and then nobody used either").toBe(true);
  });
  it("a moment waits for the page in use too", () => {
    const close = Date.UTC(2026, 10, 28, 22, 0);
    const pol = { ...PIN_LOCK_DEFAULTS, idleOn: false };
    unlocked();
    otherPage(close + 20000);
    expect(lockIfDue(ctx({ policy: pol, now: close + 61000 })), "41 s without use").toBeNull();
    expect(lockIfDue(ctx({ policy: pol, now: close + 80000 }))).toMatchObject({ reason: "close" });
  });
  it("an old one changes nothing: this page's own use still counts", () => {
    unlocked();
    otherPage(START - 60 * MIN);
    expect(lockIfDue(ctx({ lastInputAt: START + 10 * MIN, now: START + 11 * MIN }))).toBeNull();
    expect(lockIfDue(ctx({ lastInputAt: START + 10 * MIN, now: START + 20 * MIN }))).toMatchObject({ reason: "idle" });
  });
  it("the cover while it reconnects asks it too", () => {
    unlocked();
    otherPage(START + 10 * MIN);
    expect(dueOnReconnect(ctx({ online: false, now: START + 11 * MIN }))).toBe(false);
    expect(dueOnReconnect(ctx({ online: false, now: START + 20 * MIN }))).toBe(true);
  });
  it("turning PIN login off takes it, and the next use is written at once", () => {
    writePinUse(START);
    clearPinStorage();
    expect(store.has(PIN_USE_KEY)).toBe(false);
    writePinUse(START + 1);
    expect(readPinUse()).toBe(START + 1);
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
  // v19.0.0 /code-review: useRoles' state started at the defaults, every lock on,
  // and useLockTriggers asks it before settings/admin has been read. Opened
  // offline with the idle lock off, left for ten minutes, and the connection back:
  // that asking locked the device.
  describe("is what useRoles starts from", () => {
    const ROLES = read("hooks/useRoles.js");
    // The state's own initialiser, run with the real parts.
    const start = () => {
      const m = /const \[adminSettings, setAdminSettings\] = useState\((function \(\) \{[\s\S]*?\n {2}\})\);/.exec(ROLES);
      expect(m, "useRoles' initialiser").not.toBeNull();
      const free = new Linter().verify("const f = " + m[1] + ";", [{ rules: { "no-undef": "error" }, languageOptions: { ecmaVersion: "latest", sourceType: "script", globals: { Object: "readonly" } } }])
        .filter((x) => x.ruleId === "no-undef").map((x) => /'(\w+)'/.exec(x.message)[1]);
      expect([...new Set(free)].sort()).toEqual(["DEFAULT_ADMIN_SETTINGS", "readPinPolicy", "withoutLockAll"]);
      return new Function("DEFAULT_ADMIN_SETTINGS", "readPinPolicy", "withoutLockAll", "return (" + m[1] + ")();")(DEFAULT_ADMIN_SETTINGS, readPinPolicy, withoutLockAll);
    };
    it("the policy as this device last read it, and the rest at the defaults", () => {
      writePinPolicy({ ...PIN_LOCK_DEFAULTS, idleOn: false, idleMins: 25 });
      const s = start();
      expect(s.pinLock).toEqual({ ...PIN_LOCK_DEFAULTS, idleOn: false, idleMins: 25 });
      const { lockAll, ...rest } = DEFAULT_ADMIN_SETTINGS;
      expect(lockAll).toBeDefined();
      expect({ ...s, pinLock: null }, "and no press").toEqual({ ...rest, pinLock: null });
    });
    it("a device that has never read one starts with every lock on", () => {
      expect(start().pinLock).toEqual(PIN_LOCK_DEFAULTS);
    });
    it("does not change the defaults it starts from", () => {
      writePinPolicy({ ...PIN_LOCK_DEFAULTS, idleOn: false });
      start();
      expect(DEFAULT_ADMIN_SETTINGS.pinLock).toEqual(PIN_LOCK_DEFAULTS);
      expect(DEFAULT_ADMIN_SETTINGS.lockAll).toBeDefined();
    });
    it("opened offline with the idle lock off, nothing is due as the connection comes back", () => {
      const at = Date.UTC(2026, 10, 28, 15, 0);
      const policy = { ...PIN_LOCK_DEFAULTS, idleOn: false, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false };
      const due = (pinLock) => dueLock({
        now: at + 11 * 60000, lastInputAt: at, sessionStart: at, online: true, policy: pinLock,
        hoursOf: () => ({ open: 13, close: 22, closed: false }), shifts: { split: 17, enabled: true },
      });
      writePinPolicy(policy);
      expect(due(start().pinLock)).toBeNull();
      expect(due(DEFAULT_ADMIN_SETTINGS.pinLock), "the defaults lock it").toMatchObject({ reason: "idle" });
    });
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
    expect(app).toContain("locked={pin.covered} pinOn={pin.pinOn} pinHeld={pin.held} pinOnline={pin.online}");
    expect(app).toContain("export function BookingApp({uid, locked, pinOn, pinHeld, pinOnline, onDraft}){");
  });
  it("BookingApp asks only while the device is unlocked, with the synced policy and the shifts", () => {
    // Held is unlocked, and covered: what asks here is also what ends the hold.
    expect(app).toContain("useLockTriggers({on:!!pinOn&&(!locked||!!pinHeld),online:pinOnline,policy:pinLock,split:dayShifts.split,shiftsOn:dayShifts.enabled});");
  });
  it("every use is written for the device's other pages, the mount and the unlock among them", () => {
    const i = HOOK.indexOf("function used() {");
    const j = HOOK.indexOf("listenForUse(window", i);
    expect(i).toBeGreaterThan(0);
    expect(HOOK.slice(i, j).replace(/\s+/g, " ")).toBe(
      "function used() { lastUse.current = Date.now(); writePinUse(lastUse.current); } used(); const stop = ");
    expect(HOOK.match(/lastUse\.current = /g), "nothing counts as use without it").toHaveLength(1);
  });
  it("a tap on the hold's cover is not use, and the hold goes with the asking", () => {
    expect(HOOK).toContain("listenForUse(window, function () { if (!holdUp()) used(); });");
    expect(HOOK).toContain("return function () { stop(); dropHold(); };");
    expect(HOOK).toContain("askEvery(window, document, LOCK_TICK_MS, function (shown) {");
    expect(HOOK).toMatch(/lockOrHold\(\{[^}]*shifts: \{ split: split, enabled: shiftsOn \},\s*\}, shown\);/);
  });
  it("App draws the hold as its cover, at once and blank but for what it waits for", () => {
    expect(app).toContain("<LockCover fadeIn={!bootCover&&!pin.held}>{pin.screen?(");
    expect(app).toContain('<div style={COVER_WAIT}><BusyMark />{pin.held?"Reconnecting…":"Loading…"}</div>');
    const PIN = read("hooks/usePinLock.js");
    expect(PIN).toContain("const hold = useSyncExternalStore(subscribeHold, holdUp, holdUp);");
    expect(PIN).toContain("const cover = withHold(coverOf(state, user, checking), hold);");
    expect(PIN).toContain("return { pinOn: pinOn, covered: cover.covered, screen: cover.screen, held: cover.held, state: state, online: online };");
  });
  it("nothing stores it: it is not a lock", () => {
    expect(read("lib/lock-hold.js")).not.toMatch(/localStorage|firebase|import /);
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
