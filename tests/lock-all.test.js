// tests/lock-all.test.js — v19.0.0 phase 11: Lock all PIN devices.
//
// The rule each device asks (src/lib/lock-all.js), the order a press does things
// in, run with a write that echoes synchronously as RTDB's does, its separation
// from Settings' Undo, and what a PIN device says of itself in presence. The
// wiring that cannot be run without React is read from the source, comments
// stripped.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { pinState, setLockState, setPinDevice, setPinVault, resetPinStore, lockIfOpen } from "../src/lib/pin-store.js";
import { makeVerifier } from "../src/lib/pin.js";
import {
  PIN_LOCKALL_KEY, sanitizeLockAll, withoutLockAll, readLockAllSeen, keepLockAllSeen, hearLockAll, pressLockAll,
} from "../src/lib/lock-all.js";
import { lockReasonText, lockReasonDetail } from "../src/lib/session-lock.js";
import { sessionEntry } from "../src/lib/session-log.js";
import { setActivitySink } from "../src/lib/activitySink.js";
import { sanitizeAdminSettings, DEFAULT_ADMIN_SETTINGS } from "../src/hooks/useRoles.js";
import { settingsWriteEntry } from "../src/lib/activity.js";
import { recordStep, undoStep } from "../src/lib/settings-undo.js";
import { describeStep } from "../src/lib/settings-undo-labels.js";
import { presenceState, pinRecord, pinDevicesOf } from "../src/lib/presence-state.js";

const store = new Map();
const working = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
globalThis.localStorage = working;

const read = (rel) => stripComments(readFileSync(fileURLToPath(new URL("../src/" + rel, import.meta.url)), "utf8")).join("\n");

let logged = [];
let verifier = null;
beforeEach(async () => {
  store.clear();
  globalThis.localStorage = working;
  resetPinStore();
  keepLockAllSeen(null);
  logged = [];
  setActivitySink((entries) => { logged.push(...entries); });
  if (!verifier) verifier = await makeVerifier("4821");
});
afterEach(() => { setActivitySink(null); });

function pinDevice(locked) {
  setPinDevice({ id: "abc123", name: "Bar tablet", since: 1 });
  setPinVault({ people: { u1: { uid: "u1", email: "ana@example.com", name: "Ana", verifier } } });
  setLockState({ locked: !!locked, reason: locked ? { reason: "idle", mins: 10 } : null, uid: "u1", since: 5 });
}
const locked = () => pinState().lock.locked;
const said = () => logged.map((e) => e.text);

describe("what a device does with a press it reads", () => {
  it("has never heard one: remembers it and locks nothing", () => {
    pinDevice(false);
    expect(readLockAllSeen()).toBeNull();
    expect(hearLockAll({ n: 7, by: "Patryk" })).toBe(false);
    expect(locked()).toBe(false);
    expect(readLockAllSeen()).toBe(7);
    expect(logged).toEqual([]);
  });

  it("a database that was never pressed counts as heard, so the first press ever locks", () => {
    pinDevice(false);
    hearLockAll(sanitizeLockAll(undefined));
    expect(readLockAllSeen()).toBe(0);
    expect(hearLockAll({ n: 1, by: "Patryk" })).toBe(true);
    expect(locked()).toBe(true);
  });

  it("a higher count locks an unlocked PIN device, keeps whose session it was, and is acted on once", () => {
    pinDevice(false);
    keepLockAllSeen(3);
    expect(hearLockAll({ n: 4, by: "Patryk" })).toBe(true);
    expect(pinState().lock).toEqual({ locked: true, reason: { reason: "remote", by: "Patryk" }, uid: "u1", since: 5 });
    expect(said()).toEqual(["locked · Bar tablet · by Patryk, from Settings"]);
    expect(logged[0].auto, "the device's doing").toBe(true);
    setLockState({ locked: false, reason: null, uid: "u1", since: 9 });
    expect(hearLockAll({ n: 4, by: "Patryk" }), "the same press read again").toBe(false);
    expect(locked()).toBe(false);
    expect(logged).toHaveLength(1);
  });

  it("several presses missed while off are one lock", () => {
    pinDevice(false);
    keepLockAllSeen(3);
    expect(hearLockAll({ n: 9, by: "Ana" })).toBe(true);
    expect(readLockAllSeen()).toBe(9);
  });

  it("a device locked already keeps its reason, and has heard the press", () => {
    pinDevice(true);
    keepLockAllSeen(3);
    expect(hearLockAll({ n: 4, by: "Patryk" })).toBe(false);
    expect(pinState().lock.reason).toEqual({ reason: "idle", mins: 10 });
    expect(logged).toEqual([]);
    expect(readLockAllSeen()).toBe(4);
  });

  it("a lower count (rolled back, or a restored backup) is remembered and locks nothing", () => {
    pinDevice(false);
    keepLockAllSeen(8);
    expect(hearLockAll({ n: 2, by: "Patryk" })).toBe(false);
    expect(locked()).toBe(false);
    expect(readLockAllSeen()).toBe(2);
    expect(hearLockAll({ n: 3, by: "Patryk" }), "and the next press locks").toBe(true);
  });

  it("a device that is not a PIN device hears it and locks nothing: PIN login turned on later is not late", () => {
    keepLockAllSeen(0);
    setLockState({ locked: false, reason: null, uid: "u1", since: 5 });
    expect(hearLockAll({ n: 1, by: "Patryk" })).toBe(false);
    setPinDevice({ id: "abc123", name: "Bar tablet", since: 1 });
    expect(hearLockAll({ n: 2, by: "Patryk" }), "nobody on it").toBe(false);
    pinDevice(false);
    expect(hearLockAll({ n: 2, by: "Patryk" })).toBe(false);
    expect(locked()).toBe(false);
    expect(logged).toEqual([]);
  });

  it("two tabs of one device act on a press once, whichever hears it late", () => {
    pinDevice(false);
    keepLockAllSeen(3);
    hearLockAll({ n: 4, by: "Patryk" });
    setLockState({ locked: false, reason: null, uid: "u1", since: 9 });   // somebody unlocked since
    // The other tab wakes. Its module never heard anything, but the storage did.
    expect(store.get(PIN_LOCKALL_KEY)).toBe("4");
    expect(hearLockAll({ n: 4, by: "Patryk" })).toBe(false);
    // And the other way round: storage moved on under a tab that had heard 4.
    store.set(PIN_LOCKALL_KEY, "5");
    expect(hearLockAll({ n: 5, by: "Patryk" })).toBe(false);
    expect(locked()).toBe(false);
  });

  it("junk in storage is a device that has never heard one, and blocked storage remembers for the page", () => {
    for (const junk of ["", "x", "-1", "1.5", "null", "NaN"]) {
      keepLockAllSeen(null);
      store.set(PIN_LOCKALL_KEY, junk);
      expect(readLockAllSeen(), JSON.stringify(junk)).toBeNull();
    }
    globalThis.localStorage = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); } };
    keepLockAllSeen(6);
    expect(readLockAllSeen()).toBe(6);
  });

  it("the app start and a press ask the same question of the device", () => {
    expect(lockIfOpen({ reason: "appStart" }), "PIN login off").toBe(false);
    pinDevice(true);
    expect(lockIfOpen({ reason: "remote", by: "x" }), "locked already").toBe(false);
    pinDevice(false);
    expect(lockIfOpen({ reason: "remote", by: "x" })).toBe(true);
  });
});

// ── The press ────────────────────────────────────────────────────────────────
// A database with the rev check left out: a write is applied locally at once and
// its echo heard synchronously (RTDB fires local listeners inside the write), then
// the server answers when the test says so.
function rig() {
  const db = { server: sanitizeLockAll(undefined), local: sanitizeLockAll(undefined), order: [], pending: null, answers: [] };
  const hear = (v) => { db.local = v; db.order.push("read " + v.n); hearLockAll(v); };
  return Object.assign(db, {
    hear,
    press(by) {
      pressLockAll({
        by,
        stored: () => db.local,
        write(next, refused, landed) {
          db.pending = { next, refused, landed };
          hear(next);
        },
        answered: (ok) => db.answers.push(ok),
      });
    },
    land() { db.server = db.pending.next; db.pending.landed(); },
    refuse(nowStored) { db.server = nowStored || db.server; hear(db.server); db.pending.refused(); },
  });
}

describe("a press", () => {
  it("raises the count by one and names the admin", () => {
    const db = rig();
    db.hear({ n: 4, by: "Ana" });
    db.press("  Patryk  ");
    expect(db.pending.next).toEqual({ n: 5, by: "Patryk" });
  });

  it("does not lock this device on its own echo: only once it has landed", () => {
    pinDevice(false);
    const db = rig();
    db.hear(db.server);
    db.press("Patryk");
    expect(db.order).toEqual(["read 0", "read 1"]);
    expect(locked(), "before the server has said").toBe(false);
    expect(logged).toEqual([]);
    db.land();
    expect(pinState().lock.reason).toEqual({ reason: "remote", by: "Patryk" });
    expect(said()).toEqual(["locked all PIN devices", "locked · Bar tablet · by Patryk, from Settings"]);
    expect(logged[0].auto, "the press is the admin's").toBeUndefined();
    expect(db.answers).toEqual([true]);
  });

  it("from a device that is not a PIN device: logged, and nothing locks here", () => {
    const db = rig();
    db.hear(db.server);
    db.press("Patryk");
    db.land();
    expect(said()).toEqual(["locked all PIN devices"]);
    expect(db.answers).toEqual([true]);
  });

  it("refused: nothing logged or locked, and the next press from anybody still locks here", () => {
    pinDevice(false);
    const db = rig();
    db.hear({ n: 2, by: "Ana" });
    db.server = { n: 2, by: "Ana" };
    db.press("Patryk");
    db.refuse();
    expect(locked()).toBe(false);
    expect(logged).toEqual([]);
    expect(db.answers).toEqual([false]);
    expect(readLockAllSeen()).toBe(2);
    expect(hearLockAll({ n: 3, by: "Ana" })).toBe(true);
  });

  it("refused because somebody else pressed first, with the same count: this device still locks, by them", () => {
    pinDevice(false);
    const db = rig();
    db.hear(db.server);
    db.press("Patryk");
    db.refuse({ n: 1, by: "Ana" });
    expect(pinState().lock.reason).toEqual({ reason: "remote", by: "Ana" });
    expect(said()).toEqual(["locked · Bar tablet · by Ana, from Settings"]);
    expect(db.answers).toEqual([false]);
    expect(readLockAllSeen()).toBe(1);
  });

  it("a device locked already when it presses keeps its reason", () => {
    pinDevice(true);
    const db = rig();
    db.hear(db.server);
    db.press("Patryk");
    db.land();
    expect(pinState().lock.reason).toEqual({ reason: "idle", mins: 10 });
    expect(said()).toEqual(["locked all PIN devices"]);
  });
});

// ── The stored node, and Settings' Undo ──────────────────────────────────────
describe("what is stored", () => {
  it("settings/admin keeps the press, through a whole-node write of anything else", () => {
    const pressed = sanitizeAdminSettings({ lockAll: { n: 3, by: "Patryk" } });
    expect(pressed.lockAll).toEqual({ n: 3, by: "Patryk" });
    expect(sanitizeAdminSettings(Object.assign({}, pressed, { enforceRoles: true })).lockAll).toEqual({ n: 3, by: "Patryk" });
    expect(sanitizeAdminSettings(undefined)).toEqual(DEFAULT_ADMIN_SETTINGS);
  });
  it("junk reads as never pressed", () => {
    for (const junk of [undefined, null, 5, "x", [], {}, { n: "3" }, { n: -1 }, { n: 1.5 }, { n: NaN }]) {
      expect(sanitizeLockAll(junk), JSON.stringify(junk)).toEqual({ n: 0, by: "" });
    }
    expect(sanitizeLockAll({ n: 2, by: "x".repeat(90) }).by).toHaveLength(40);
  });
});

describe("Settings' Undo never notices a press", () => {
  // What App's adapter holds, the state without the press; what the writer returns.
  const value = (s) => withoutLockAll(s);
  it("a step recorded before a press is still taken back after it, and the count stays", () => {
    const before = sanitizeAdminSettings({ lockAll: { n: 2, by: "Ana" } });
    const after = sanitizeAdminSettings(Object.assign({}, before, { enforceRoles: true }));
    const stack = recordStep([], { node: "settings/admin", tab: "admin", via: "enforceRoles", before: value(before), after: value(after) }, describeStep);
    expect(stack).toHaveLength(1);
    const pressed = sanitizeAdminSettings(Object.assign({}, after, { lockAll: { n: 3, by: "Patryk" } }));
    const u = undoStep(stack, () => value(pressed));
    expect(u.refuse).toBeUndefined();
    // restoreAdmin: merged onto the mirror, which holds the press.
    const restored = sanitizeAdminSettings(Object.assign({}, pressed, u.restore));
    expect(restored.enforceRoles).toBe(false);
    expect(restored.lockAll).toEqual({ n: 3, by: "Patryk" });
    // Held with the press in it, the same Undo would have been refused.
    const withIt = recordStep([], { node: "settings/admin", tab: "admin", via: "enforceRoles", before, after }, describeStep);
    expect(undoStep(withIt, () => pressed).refuse).toBeDefined();
  });

  it("a press alone is no settings change in the log", () => {
    const a = sanitizeAdminSettings({ lockAll: { n: 2, by: "Ana" } });
    const b = sanitizeAdminSettings(Object.assign({}, a, { enforceRoles: true }));
    expect(JSON.stringify(settingsWriteEntry("settings/admin", a, b))).not.toContain("lockAll");
  });

  it("useRoles: the state, the writers' return and the listener all leave it out; only the mirror holds it", () => {
    const hook = read("hooks/useRoles.js");
    expect(hook.match(/setAdminSettings\(/g)).toHaveLength(2);
    expect(hook.match(/setAdminSettings\(withoutLockAll\(next\)\)/g)).toHaveLength(2);
    expect(hook).toContain("return Object.assign(withoutLockAll(DEFAULT_ADMIN_SETTINGS), { pinLock: readPinPolicy() });");
    expect(hook).toContain("return withoutLockAll(next);");
    expect(hook.match(/adminRef\.current = next;/g)).toHaveLength(3);
    // Heard in the listener, so only what was read, and nowhere else in the hook.
    expect(hook.match(/hearLockAll\(/g)).toHaveLength(1);
    expect(hook.indexOf("hearLockAll(next.lockAll);")).toBeGreaterThan(hook.indexOf('onValue(ref(db, "settings/admin")'));
    expect(hook.indexOf("hearLockAll(next.lockAll);")).toBeLessThan(hook.indexOf('dbError("settings/admin")'));
  });

  it("the press asks the read guard and the schema gate before it changes anything", () => {
    const hook = read("hooks/useRoles.js");
    const fn = hook.slice(hook.indexOf("const lockAllPinDevices"), hook.indexOf("pressLockAll({"));
    expect(fn).toContain("if (!adminLoaded.current)");
    expect(fn).toContain('if (writesBlocked("settings/admin")) return false;');
  });

  it("App hands it to Settings outside the tracked savers, with the admin's name on any device", () => {
    const app = appCode();
    expect(app).toContain("onLockAllPin={lockAllPin}");
    expect(app).toContain("online={isOnline}");
    const at = app.indexOf("function lockAllPin(");
    expect(app.slice(at, app.indexOf("\n", at))).toContain("lockAllPinDevices(personName(");
  });
});

// ── The words ────────────────────────────────────────────────────────────────
describe("the words", () => {
  it("the lock screen and the log say who and from where", () => {
    expect(lockReasonText({ reason: "remote", by: "Patryk" })).toBe("Locked by Patryk, from Settings");
    expect(lockReasonDetail({ reason: "remote" })).toBe("from Settings");
    expect(sessionEntry("lockAll", { device: "Bar tablet" })).toEqual({ kind: "session", text: "locked all PIN devices" });
  });
  it("a stored reason keeps who, and nothing else", () => {
    setLockState({ locked: true, reason: { reason: "remote", by: " Patryk ", hour: 3, mins: 9 }, uid: "u1", since: 5 });
    expect(pinState().lock.reason).toEqual({ reason: "remote", by: "Patryk" });
  });
});

// ── Who is connected ─────────────────────────────────────────────────────────
describe("what a PIN device says of itself in presence", () => {
  const user = { uid: "u1" };
  it("its id, its name and whether the app is covered; nothing with PIN login off or nobody on it", () => {
    expect(pinRecord(pinState(), user)).toBeNull();
    setPinDevice({ id: "abc123", name: "Bar tablet", since: 1 });
    expect(pinRecord(pinState(), user), "nobody on it").toBeNull();
    pinDevice(false);
    expect(pinRecord(pinState(), user)).toEqual({ id: "abc123", name: "Bar tablet", locked: false });
    pinDevice(true);
    expect(pinRecord(pinState(), user)).toEqual({ id: "abc123", name: "Bar tablet", locked: true });
    pinDevice(false);
    expect(pinRecord(pinState(), { uid: "other" }).locked, "somebody else's sign-in is covered").toBe(true);
  });

  const NOW = 1_700_000_000_000;
  const child = (over) => Object.assign({ email: "ana@example.com", ua: "Android · Chrome", since: NOW - 5000, lastSeen: NOW - 1000 }, over);
  const devicesOf = (node) => presenceState(node, NOW, "me", false).devices;

  it("is read through a whitelist, and an older build's child has none", () => {
    const d = devicesOf({
      a: child(),
      b: child({ pin: { id: "t1", name: "Bar tablet", locked: false, extra: "x" } }),
      c: child({ pin: "junk" }),
      d: child({ pin: {} }),
    });
    expect(d.map((x) => x.pin)).toEqual([null, { id: "t1", name: "Bar tablet", locked: false }, null, { id: "d", name: "", locked: true }]);
  });

  it("one row per device, its newest tab speaking, in an order a lock does not change", () => {
    const tab = (id, name, isLocked, over) => child(Object.assign({ pin: { id, name, locked: isLocked } }, over));
    const node = {
      phone: child(),
      k1: tab("t1", "Kitchen tablet", false, { lastSeen: NOW - 9000, email: "old@example.com" }),
      k2: tab("t1", "Kitchen tablet", true, { lastSeen: NOW - 1000 }),
      me: tab("t2", "Bar tablet", false, {}),
    };
    const rows = pinDevicesOf(devicesOf(node), "me");
    expect(rows.map((r) => [r.id, r.name, r.locked, r.email, r.mine])).toEqual([
      ["t2", "Bar tablet", false, "ana@example.com", true],
      ["t1", "Kitchen tablet", true, "ana@example.com", false],
    ]);
    const flipped = pinDevicesOf(devicesOf(Object.assign({}, node, { me: tab("t2", "Bar tablet", true, {}) })), "me");
    expect(flipped.map((r) => r.id)).toEqual(["t2", "t1"]);
    // The newest speaks whichever comes first in the node.
    const first = pinDevicesOf(devicesOf({ k1: tab("t1", "x", true, { lastSeen: NOW - 10 }), k2: tab("t1", "x", false, { lastSeen: NOW - 9000 }) }), "me");
    expect(first.map((r) => r.locked)).toEqual([true]);
    // My tab keeps the row mine when another of my tabs is the newest.
    const both = pinDevicesOf(devicesOf({ me: tab("t1", "x", false, { lastSeen: NOW - 9000 }), k: tab("t1", "x", false, {}) }), "me");
    expect(both.map((r) => r.mine)).toEqual([true]);
    expect(pinDevicesOf(undefined, null)).toEqual([]);
  });

  it("the hook writes the whole child from one place, for the connect, the beat and a PIN change", () => {
    const hook = read("hooks/usePresence.js");
    expect(hook).toContain("set(myRef,record(serverTimestamp()))");
    expect(hook.match(/update\(r,record\(sinceRef\.current\|\|serverTimestamp\(\)\)\)/g)).toHaveLength(2);
    expect(hook.match(/lastSeen:serverTimestamp\(\)/g)).toHaveLength(1);
    expect(hook).toContain("if(!r||JSON.stringify(pinNow())===toldPin) return;");
    expect(hook).toContain("offPin();");
  });
});

// ── The button ───────────────────────────────────────────────────────────────
describe("Settings", () => {
  const src = read("components/PinSettings.jsx");
  const fn = src.slice(src.indexOf("function ConnectedDevices("), src.indexOf("function LockPolicy("));
  it("is off without a connection, and while an answer is awaited", () => {
    expect(fn).toContain("if (busy || !online) return;");
    expect(fn).toContain("disabled={!online || busy}");
  });
  it("says what happened in a region that is always mounted", () => {
    expect(fn).toContain('<div role="status">');
    expect(fn.indexOf('<div role="status">')).toBeLessThan(fn.indexOf("<Reveal show={!!note}>"));
  });
  it("sits above the switches, under one heading", () => {
    expect(src.match(/>All PIN devices</g)).toHaveLength(1);
    expect(src.indexOf("<ConnectedDevices ")).toBeLessThan(src.indexOf("<LockPolicy "));
  });
});
