// src/lib/pin-store.js
//
// v19.0.0 — what PIN login keeps on THIS device, and the store over it: the
// half App needs at BOOT (is the app covered? `lock-screen.js`'s `coverOf`),
// and `main.jsx` the app-start lock. Split out of `pin-vault.js` in phase 4,
// so the startup bundle reads the store without the Firebase sign-in
// operations, or the people's transforms and Settings' wording, which only a
// lazy screen uses (`pin-vault.js` holds those and re-exports everything here,
// so a caller that imports the vault changes nothing). Measured: REFACTOR_LOG,
// v19.0.0 phase 4. This file imports nothing from Firebase, and the tests hold
// it to that.
//
// What it holds:
// 1. The STORAGE SHAPE (pure, tested; the people's transforms are the vault's):
//    this device's PIN-login record
//    (`mgt-pin-device`: id and name; present = PIN login on), the people
//    (`mgt-pin-vault`: uid, email, name, the PIN's check value from `pin.js`,
//    when it was set, wrong tries, pause, last unlock) and the lock
//    (`mgt-pin-lock`: locked, why, whose session and since when). All of it in
//    localStorage, NEVER in the database: `.read` is `auth != null` for every
//    account, and a 4-digit PIN's check value falls to anyone who holds it.
// 2. A module store over those three keys, for `useSyncExternalStore`
//    (`wa-reply-drafts.js`'s shape): every storage access is in a try, so a
//    full quota or blocked storage keeps the state in memory for the session.
// 3. The lock's three writes that need no Firebase: unlocked for a person,
//    lock now, and the app-start lock.
// 4. (phase 5) This device's copy of the synced lock policy
//    (`mgt-pin-policy`), so the app-start lock is known at boot, before
//    anybody is signed in to read `settings/admin`.
// 5. (/code-review) When any page of this device was last used (`mgt-pin-use`),
//    so two pages that share the lock agree on whether anybody is using it.

import { isVerifier } from "./pin";
import { sanitizePinLock } from "./session-lock";

export const PIN_DEVICE_KEY = "mgt-pin-device";
export const PIN_VAULT_KEY = "mgt-pin-vault";
export const PIN_LOCK_KEY = "mgt-pin-lock";
export const PIN_POLICY_KEY = "mgt-pin-policy";
export const PIN_USE_KEY = "mgt-pin-use";

// ── 1. The storage shape (pure) ──────────────────────────────────────────────
// Everything read back is untrusted: another version, a hand edit, a broken
// write. Each sanitiser keeps the known keys in their known shape.

// A Firebase uid is 28 letters and digits; the range leaves room for an
// imported account's longer id without admitting a path or a space.
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const DEVICE_ID_RE = /^[a-z0-9]{6,24}$/;
export const NAME_MAX = 40;
const EMAIL_MAX = 254;

function stampOf(n) {
  return Number.isFinite(n) && n > 0 ? n : 0;
}
function countOf(n) {
  return Number.isInteger(n) && n > 0 ? n : 0;
}
function textOf(s, max) {
  return typeof s === "string" ? s.trim().slice(0, max) : "";
}
function isPlain(o) {
  return !!o && typeof o === "object" && !Array.isArray(o);
}

// This device's PIN-login record, or null (PIN login off). `since` is when it
// was turned on.
export function sanitizePinDevice(raw) {
  if (!isPlain(raw) || typeof raw.id !== "string" || !DEVICE_ID_RE.test(raw.id)) return null;
  return { id: raw.id, name: textOf(raw.name, NAME_MAX), since: stampOf(raw.since) };
}

// One enrolled person, or null. The key it is stored under must be its own uid,
// so a record cannot claim to be somebody else. `verifier` is null when no PIN
// is set (just enrolled, or cleared after too many wrong tries). `listedAt`
// (v19.0.0 phase 6) is when this device first saw them in People (`/roles`),
// 0 until then: only a person People listed and lists no more has LEFT
// (`pin-roster.js`), because somebody added with their password who has never
// signed in to the app is in nobody's People yet.
export function sanitizePinPerson(raw, uid) {
  if (!isPlain(raw) || typeof uid !== "string" || !UID_RE.test(uid) || raw.uid !== uid) return null;
  const email = textOf(raw.email, EMAIL_MAX);
  if (!email) return null;
  const v = raw.verifier;
  return {
    uid: uid,
    email: email,
    name: textOf(raw.name, NAME_MAX),
    verifier: isVerifier(v) ? { alg: v.alg, rounds: v.rounds, salt: v.salt, hash: v.hash } : null,
    setAt: stampOf(raw.setAt),
    fails: countOf(raw.fails),
    pausedUntil: stampOf(raw.pausedUntil),
    lastUnlockAt: stampOf(raw.lastUnlockAt),
    addedAt: stampOf(raw.addedAt),
    listedAt: stampOf(raw.listedAt),
  };
}

export function sanitizePinVault(raw) {
  const people = {};
  const src = isPlain(raw) && isPlain(raw.people) ? raw.people : {};
  Object.keys(src).forEach(function (uid) {
    const p = sanitizePinPerson(src[uid], uid);
    if (p) people[uid] = p;
  });
  return { people: people };
}

// Why the device is locked, as `session-lock.js` says it. Only the fields a
// reason uses are kept, so an old record cannot carry junk onto the screen.
const MOMENT_REASONS = ["open", "split", "close", "endOfDay"];
const REASONS = ["idle", "appStart", "manual", "remote"].concat(MOMENT_REASONS);
function sanitizeReason(r) {
  if (!isPlain(r) || REASONS.indexOf(r.reason) < 0) return null;
  const out = { reason: r.reason };
  if (r.reason === "idle") out.mins = Number.isInteger(r.mins) && r.mins >= 1 && r.mins <= 60 ? r.mins : 10;
  if (MOMENT_REASONS.indexOf(r.reason) >= 0 && Number.isInteger(r.hour) && r.hour >= 0 && r.hour <= 30) out.hour = r.hour;
  if (r.reason === "manual" || r.reason === "remote") {
    const by = textOf(r.by, NAME_MAX);
    if (by) out.by = by;
  }
  return out;
}

// The lock: `locked`, `reason`, and whose session it is or was (`uid`, the last
// person to unlock, kept through a lock: offline only they can unlock) with its
// start (`since`, which the lock moments are measured from). ANYTHING BUT AN
// EXPLICIT `locked: false` READS AS LOCKED: when the record is unreadable, a
// lock locks (session-lock.js's rule for junk stamps, for the same reason).
export function sanitizeLockState(raw) {
  const src = isPlain(raw) ? raw : {};
  return {
    locked: src.locked !== false,
    reason: sanitizeReason(src.reason),
    uid: typeof src.uid === "string" && UID_RE.test(src.uid) ? src.uid : null,
    since: stampOf(src.since),
  };
}

// ── 2. The store ─────────────────────────────────────────────────────────────

let cache = null;
const listeners = new Set();

function readKey(key) {
  try {
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : null;
  } catch {
    // Unreadable JSON or blocked storage: the sanitisers turn null into their
    // safe answer (no device, nobody enrolled, locked).
    return null;
  }
}
function writeKey(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* kept in memory for this session */ }
}

function load() {
  if (cache) return cache;
  cache = {
    device: sanitizePinDevice(readKey(PIN_DEVICE_KEY)),
    vault: sanitizePinVault(readKey(PIN_VAULT_KEY)),
    lock: sanitizeLockState(readKey(PIN_LOCK_KEY)),
  };
  return cache;
}

function commit(part, value, key, stored) {
  const cur = load();
  if (cur[part] === value) return;
  cache = Object.assign({}, cur, { [part]: value });
  writeKey(key, stored);
  listeners.forEach(function (fn) { fn(); });
}

// `{device, vault, lock}`: the same object until one of them changes, which
// `useSyncExternalStore` requires of a snapshot.
export function pinState() {
  return load();
}

// Turn PIN login on (a record) or off (null) on this device. Off does not
// forget anybody's sign-in by itself: the vault's `turnPinOff` is what does both.
export function setPinDevice(device) {
  const d = device === null ? null : sanitizePinDevice(device);
  commit("device", d, PIN_DEVICE_KEY, d);
}

export function setPinVault(vault) {
  const v = sanitizePinVault(vault);
  commit("vault", v, PIN_VAULT_KEY, Object.keys(v.people).length ? v : null);
}

export function setLockState(lock) {
  const l = sanitizeLockState(lock);
  commit("lock", l, PIN_LOCK_KEY, l);
}

// Everything PIN login keeps in localStorage, gone (turning the device off).
export function clearPinStorage() {
  [PIN_DEVICE_KEY, PIN_VAULT_KEY, PIN_LOCK_KEY, PIN_USE_KEY].forEach(function (k) { writeKey(k, null); });
  cache = null;
  useWritten = 0;
  listeners.forEach(function (fn) { fn(); });
}

function onStorage(e) {
  if (e.key !== null && e.key !== PIN_DEVICE_KEY && e.key !== PIN_VAULT_KEY && e.key !== PIN_LOCK_KEY) return;
  cache = null;
  listeners.forEach(function (fn) { fn(); });
}

export function subscribePin(fn) {
  listeners.add(fn);
  if (listeners.size === 1 && typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return function () {
    listeners.delete(fn);
    if (listeners.size === 0 && typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}

// For tests: forget the cached reading so the next one reads storage again.
export function resetPinStore() {
  cache = null;
  useWritten = 0;
}

// Ask the browser not to evict this origin's storage under pressure: the vault
// lives in it, and an evicted vault is everybody signing in again. A request,
// not a guarantee; a browser that says no is answered with false, never a throw.
export function keepStorage() {
  try {
    if (typeof navigator !== "undefined" && navigator.storage && navigator.storage.persist) {
      return navigator.storage.persist().catch(function () { return false; });
    }
  } catch { /* unsupported */ }
  return Promise.resolve(false);
}

// ── 3. Lock (v19.0.0 phase 4) ────────────────────────────────────────────────
// The lock is App's opaque cover over a mounted app (`lock-screen.js`'s
// `coverOf`). These and `pin-vault.js`'s `unlockAs` are the only writers of
// `mgt-pin-lock` besides Settings turning PIN login on.

// The device is now unlocked for `uid`, whose session starts now: every unlock
// is a new session, which is what makes a lock moment fire once (session-lock.js).
export function markUnlocked(uid) {
  setLockState({ locked: false, reason: null, uid: uid, since: Date.now() });
}

// Lock now, keeping whose session it was: offline, only they can unlock.
// `reason` is `session-lock.js`'s shape: `{reason: "manual", by}`, `dueLock`'s
// answer, `{reason: "appStart"}`, `{reason: "remote", by}`.
export function lockNow(reason) {
  const l = pinState().lock;
  setLockState({ locked: true, reason: reason || null, uid: l.uid, since: l.since });
}

// At boot, once (`main.jsx`): lock a PIN device that was left unlocked, when the
// policy says the app start locks. A device locked already keeps its reason.
// `on` is the policy's `onAppStart`, from its mirror below. → whether it locked.
export function lockAtAppStart(on) {
  return !!on && lockIfOpen({ reason: "appStart" });
}

// Lock an unlocked PIN device. One locked already keeps its reason, and a device
// with PIN login off, or nobody on it, has no lock to take. → whether it locked.
// The app start asks it, and Lock all PIN devices (`lock-all.js`).
export function lockIfOpen(reason) {
  const s = pinState();
  if (!s.device || !Object.keys(s.vault.people).length || s.lock.locked) return false;
  lockNow(reason);
  return true;
}

// ── 4. The policy's mirror (v19.0.0 phase 5) ─────────────────────────────────
// `settings/admin.pinLock` as this device last read it. `useRoles` writes it
// from every read of the node (never from the default its state starts at),
// and `main.jsx` reads it once, before the first render. Absent or unreadable,
// it is the defaults, every lock on: a device that has never read the policy
// locks at the app start, which is the safe side. Not in the store: nothing
// renders from it, and the hook that locks reads the live policy instead.
export function readPinPolicy() {
  return sanitizePinLock(readKey(PIN_POLICY_KEY));
}
export function writePinPolicy(policy) {
  writeKey(PIN_POLICY_KEY, sanitizePinLock(policy));
}

// ── 5. The last use, shared by this device's pages (v19.0.0 /code-review) ────
// Two pages of the app on one device (two tabs, or a tab and the installed app)
// share ONE lock, and each hears only its own presses: the page nobody was
// touching locked the device in the middle of a booking in the other. So a use
// is written here too, and `useLockTriggers` reads it each time it asks, from
// storage and never a copy. Not in the store: nothing renders from it.
//
// Written at most every `USE_EVERY_MS` (one turn of a wheel is many events), so
// another page reads a use at most that much too old. The page in use goes by
// its own, and where storage is blocked that is all there is.
export const USE_EVERY_MS = 5000;
let useWritten = 0;
export function readPinUse() {
  return stampOf(readKey(PIN_USE_KEY));
}
export function writePinUse(now) {
  // A `now` before the last write is a clock set back: written, or no use would
  // be until the clock caught up.
  if (now >= useWritten && now - useWritten < USE_EVERY_MS) return;
  useWritten = now;
  writeKey(PIN_USE_KEY, now);
}
