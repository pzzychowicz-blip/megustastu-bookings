// src/lib/pin-vault.js
//
// v19.0.0 phase 2 — the session vault: who is enrolled for PIN login on THIS
// device, and the Firebase sign-in each of them keeps here.
//
// ── Why a vault ──────────────────────────────────────────────────────────────
// Every booking-history line (`getUser()`) and every activity entry (the rule
// `uid === auth.uid && email === auth.token.email`) is stamped with the
// signed-in Firebase account, so "who did it" is only true if a PIN unlock
// really switches the Firebase sign-in to that person. With no server (the
// plan's choice; the server version is a ROADMAP idea), the device keeps each
// enrolled person's sign-in itself: ONE NAMED FIREBASE APP PER PERSON
// (`mgt-pin-<uid>`), auth only, persisted in IndexedDB. An unlock switches the
// main app to that person with `updateCurrentUser(auth, theirUser)`, which the
// installed SDK allows for any user of the same project (it checks the API key
// only, `@firebase/auth` index-4NFEPWkC.js:2904) and which copies the refresh
// token (`_clone`, line 1795). Measured on DEV (v19.0.0 step 0): the switch
// resolves in 53 ms and the day is drawn again in 314 ms.
//
// ── The DEV/PROD split cannot be bypassed from here ──────────────────────────
// A vault app is built from the MAIN app's own options (`auth.app.options`),
// never from a config of its own, so it always points at the database
// `firebase.js` chose. `tests/pin-vault.test.js` fails this file if it names a
// config or a tenant. The RTDB transport rule carries over by itself:
// `forceWebSockets()` (firebase.js) is a global switch, so a vault app's
// database, used for a manager's approval (phase 10), is WebSocket-only too.
//
// ── What this file holds ─────────────────────────────────────────────────────
// 1. The STORAGE SHAPE (pure, tested): this device's PIN-login record
//    (`mgt-pin-device`: id and name; present = PIN login on), the people
//    (`mgt-pin-vault`: uid, email, name, the PIN's check value from `pin.js`,
//    when it was set, wrong tries, pause, last unlock) and the lock
//    (`mgt-pin-lock`: locked, why, whose session and since when). All of it in
//    localStorage, NEVER in the database: `.read` is `auth != null` for every
//    account, and a 4-digit PIN's check value falls to anyone who holds it.
// 2. A module store over those three keys, for `useSyncExternalStore`
//    (`wa-reply-drafts.js`'s shape): every storage access is in a try, so a
//    full quota or blocked storage keeps the state in memory for the session.
// 3. The named-app operations (Firebase): enrol the person signed in now,
//    enrol someone by email and password, switch to a person, forget one or
//    everybody, and (phase 3) check the admin's own password before Settings
//    opens this device's half of PIN login.
//
// Signing a vault app out REVOKES NOTHING (measured in step 0: the main
// sign-in still refreshed afterwards), so forgetting a person removes this
// device's copy and leaves their account working elsewhere. A lost tablet is a
// password change for each person on it (RUNBOOK).

import { initializeApp, getApps, deleteApp } from "firebase/app";
import {
  initializeAuth, getAuth, indexedDBLocalPersistence, inMemoryPersistence,
  updateCurrentUser, signInWithEmailAndPassword, signOut,
  reauthenticateWithCredential, EmailAuthProvider,
} from "firebase/auth";
import { auth } from "../firebase";
import { isVerifier, afterWrongPin, CLEAR_AFTER, pauseLeft, waitText } from "./pin";
import { countLabel } from "./booking-logic";
import { todayStr, localDay, formatDay, clockTime } from "./day";

export const PIN_DEVICE_KEY = "mgt-pin-device";
export const PIN_VAULT_KEY = "mgt-pin-vault";
export const PIN_LOCK_KEY = "mgt-pin-lock";
// A vault app's name is this plus the person's uid. Exported so the main app's
// name can never be mistaken for one (it is "[DEFAULT]").
export const VAULT_APP_PREFIX = "mgt-pin-";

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
// is set (just enrolled, or cleared after too many wrong tries).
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
const REASONS = ["idle", "appStart", "manual"].concat(MOMENT_REASONS);
function sanitizeReason(r) {
  if (!isPlain(r) || REASONS.indexOf(r.reason) < 0) return null;
  const out = { reason: r.reason };
  if (r.reason === "idle") out.mins = Number.isInteger(r.mins) && r.mins >= 1 && r.mins <= 60 ? r.mins : 10;
  if (MOMENT_REASONS.indexOf(r.reason) >= 0 && Number.isInteger(r.hour) && r.hour >= 0 && r.hour <= 30) out.hour = r.hour;
  if (r.reason === "manual") {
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

// The people, for a list: by name (else email), then uid, the same on every
// render. Names come in phase 7; until then the name is whatever was stored.
export function peopleOf(vault) {
  const v = vault && vault.people ? vault.people : {};
  return Object.keys(v).map(function (k) { return v[k]; }).sort(function (a, b) {
    const x = (a.name || a.email).toLowerCase(), y = (b.name || b.email).toLowerCase();
    return x < y ? -1 : x > y ? 1 : a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0;
  });
}

// When something happened, for Settings' lines: "today at 14:05" on the
// restaurant's today, else the house date ("Thu 26.11"), and "" for no stamp.
export function stampText(at, now) {
  if (!(at > 0)) return "";
  const day = localDay(at);
  if (!day) return "";
  const today = todayStr(now);
  return day === today ? "today at " + clockTime(at) : formatDay(day, { today: today });
}

// What Settings says under a person on this device (v19.0.0 phase 3), worst
// state first, with the tone to say it in: a PIN cleared after too many wrong
// tries and a pause are the admin's to act on (phase 6 releases them), no PIN
// yet means the person cannot unlock, and the rest is when it was set and used.
export function personStatus(p, now) {
  if (!p) return { text: "", tone: "muted" };
  if (!p.verifier && p.fails >= CLEAR_AFTER) {
    return { text: "PIN cleared after " + countLabel(p.fails, "wrong try", "wrong tries"), tone: "danger" };
  }
  if (!p.verifier) return { text: "No PIN yet", tone: "warn" };
  const left = pauseLeft(p.pausedUntil, now);
  if (left > 0) {
    return { text: "Paused for " + waitText(left) + " after " + countLabel(p.fails, "wrong try", "wrong tries"), tone: "warn" };
  }
  const set = stampText(p.setAt, now);
  const used = stampText(p.lastUnlockAt, now);
  return {
    text: (set ? "PIN set " + set : "PIN set") + " · " + (used ? "last unlock " + used : "not used yet"),
    tone: "muted",
  };
}

// ── Pure transforms. Each returns a NEW vault (sanitised), or the same one when
// the person is not there, so a caller can tell nothing happened.

function withPeople(vault, people) {
  return sanitizePinVault({ people: people });
}
function patchPerson(vault, uid, patch) {
  const cur = vault.people[uid];
  if (!cur) return vault;
  const people = Object.assign({}, vault.people);
  people[uid] = Object.assign({}, cur, patch);
  return withPeople(vault, people);
}

// Enrol (or re-enrol) a person: a new sign-in for someone already listed keeps
// their PIN and history; a new person starts with no PIN.
export function withPerson(vault, person, now) {
  const cur = vault.people[person.uid];
  const people = Object.assign({}, vault.people);
  people[person.uid] = Object.assign(
    { verifier: null, setAt: 0, fails: 0, pausedUntil: 0, lastUnlockAt: 0, addedAt: now },
    cur || {},
    { uid: person.uid, email: person.email, name: person.name !== undefined ? person.name : (cur ? cur.name : "") },
  );
  return withPeople(vault, people);
}

export function withoutPerson(vault, uid) {
  if (!vault.people[uid]) return vault;
  const people = Object.assign({}, vault.people);
  delete people[uid];
  return withPeople(vault, people);
}

// A new PIN: its check value, when it was set, and a clean slate of tries.
export function withPin(vault, uid, verifier, now) {
  return patchPerson(vault, uid, { verifier: verifier, setAt: now, fails: 0, pausedUntil: 0 });
}

// A good PIN: the tries reset and the unlock is recorded.
export function withUnlock(vault, uid, now) {
  return patchPerson(vault, uid, { fails: 0, pausedUntil: 0, lastUnlockAt: now });
}

// A wrong PIN: `{vault, result}`, where `result` is `pin.js`'s `afterWrongPin`.
// The 15th in a row clears the PIN (the person signs in with their password to
// set a new one) and keeps the count, so the screen can say why.
export function withWrongPin(vault, uid, now) {
  const cur = vault.people[uid];
  if (!cur) return { vault: vault, result: null };
  const r = afterWrongPin(cur.fails, now);
  const patch = r.cleared
    ? { verifier: null, setAt: 0, fails: r.fails, pausedUntil: 0 }
    : { fails: r.fails, pausedUntil: r.pausedUntil };
  return { vault: patchPerson(vault, uid, patch), result: r };
}

// A fresh id for this device's record. Only this device reads it; it names the
// device in the sign-in log (phase 9), not in any path.
export function newDeviceId() {
  const b = crypto.getRandomValues(new Uint8Array(8));
  let s = "";
  for (let i = 0; i < b.length; i++) s += (b[i] % 36).toString(36);
  return s + Date.now().toString(36).slice(-4);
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
// forget anybody's sign-in by itself: `forgetAll` does, and the caller runs it.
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
  [PIN_DEVICE_KEY, PIN_VAULT_KEY, PIN_LOCK_KEY].forEach(function (k) { writeKey(k, null); });
  cache = null;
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

// ── 3. The named apps (Firebase) ─────────────────────────────────────────────

const AUTHS = new Map();

// The Auth of one person's vault app, created on first use. IndexedDB
// persistence and NO popup resolver, so no auth iframe ever loads for it.
function vaultAuth(uid) {
  const known = AUTHS.get(uid);
  if (known) return known;
  const name = VAULT_APP_PREFIX + uid;
  const app = getApps().find(function (a) { return a.name === name; }) || initializeApp(auth.app.options, name);
  let a;
  try {
    a = initializeAuth(app, { persistence: indexedDBLocalPersistence });
  } catch (err) {
    // Initialised already, by an earlier copy of this module (a hot reload):
    // take that instance rather than fail.
    if (err && err.code === "auth/already-initialized") a = getAuth(app);
    else throw err;
  }
  AUTHS.set(uid, a);
  return a;
}

// Copy the sign-in on screen now into that person's vault app: "Add me". The
// copy has its own token refresh, so it lives on after the main app switches
// to somebody else.
export async function enrolCurrent() {
  const u = auth.currentUser;
  if (!u) throw new Error("Nobody is signed in on this device.");
  const a = vaultAuth(u.uid);
  await a.authStateReady();
  await updateCurrentUser(a, u);
  return { uid: u.uid, email: u.email || "" };
}

// Sign someone in with their email and password straight into their own vault
// app, leaving the main sign-in alone: "Add someone", and "Forgot PIN" for a
// person already enrolled. The uid is only known after the sign-in, so it runs
// in a throwaway app kept in memory, then copies the result into the person's
// own app and deletes the throwaway. A wrong password throws Firebase's error.
export async function enrolWithPassword(email, password) {
  const tmp = initializeApp(auth.app.options, "mgt-pin-add-" + newDeviceId());
  try {
    const t = initializeAuth(tmp, { persistence: inMemoryPersistence });
    const cred = await signInWithEmailAndPassword(t, email, password);
    const a = vaultAuth(cred.user.uid);
    await a.authStateReady();
    await updateCurrentUser(a, cred.user);
    return { uid: cred.user.uid, email: cred.user.email || email };
  } finally {
    await deleteApp(tmp).catch(function () {});
  }
}

// Make `uid` the signed-in person on this device.
//   { same: true }      — they are signed in already: nothing changes, no
//                         remount, and it works offline.
//   { switched: true }  — the main app now holds their sign-in.
//   { error: "offline" } — their sign-in needs a fresh token and the network
//                         is down (offline only the last person unlocks).
//   { error: "signedOut" } — this device no longer holds a working sign-in for
//                         them (removed elsewhere, password changed, account
//                         disabled): they sign in with their password again.
// The token is checked BEFORE the switch, so a dead sign-in can never replace a
// working one on screen and drop the device to the login screen.
export async function switchTo(uid) {
  if (auth.currentUser && auth.currentUser.uid === uid) return { same: true };
  const a = vaultAuth(uid);
  await a.authStateReady();
  const u = a.currentUser;
  if (!u || u.uid !== uid) return { error: "signedOut" };
  try {
    await u.getIdToken();
  } catch (err) {
    return { error: err && err.code === "auth/network-request-failed" ? "offline" : "signedOut" };
  }
  await updateCurrentUser(auth, u);
  return { switched: true };
}

// Does this device still hold a sign-in for `uid`? (Its token may still need a
// refresh; `switchTo` is what proves it.)
export async function hasSession(uid) {
  const a = vaultAuth(uid);
  await a.authStateReady();
  return !!a.currentUser && a.currentUser.uid === uid;
}

// Remove this device's copy of a person's sign-in. Revokes nothing.
export async function forget(uid) {
  const a = vaultAuth(uid);
  await a.authStateReady();
  await signOut(a);
  AUTHS.delete(uid);
  await deleteApp(a.app);
}

// Everybody's, for turning PIN login off. One failure does not stop the rest;
// the uids that could not be forgotten come back.
export async function forgetAll(uids) {
  const failed = [];
  for (const uid of uids) {
    try { await forget(uid); } catch { failed.push(uid); }
  }
  return failed;
}

// The admin's own password, asked before Settings opens this device's half of
// PIN login (v19.0.0 phase 3; once each time Settings opens, which is
// SettingsContent's to remember). Without it, anyone at a tablet an admin left
// signed in could "Add me" (copying the ADMIN's sign-in) with a PIN of their
// choosing, and be the admin from then on. A re-authentication of the person
// signed in now: it proves the password against Firebase and changes nobody's
// sign-in. Firebase's error is thrown as it came; `passwordError` words it.
export async function confirmPassword(password) {
  const u = auth.currentUser;
  if (!u || !u.email) {
    const err = new Error("No signed-in account with an email address.");
    err.code = "mgt/no-email";
    throw err;
  }
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password));
}

// The sentence for a password that did not check. The four codes Firebase
// uses for a wrong password are one fact to a person, as on the login screen.
const WRONG_PASSWORD = ["auth/invalid-credential", "auth/wrong-password", "auth/invalid-login-credentials", "auth/missing-password"];
export function passwordError(err) {
  const code = err && typeof err.code === "string" ? err.code : "";
  if (WRONG_PASSWORD.indexOf(code) >= 0) return "Wrong password.";
  if (code === "auth/too-many-requests") return "Too many attempts. Please wait a moment.";
  if (code === "auth/network-request-failed") return "No connection. A password can only be checked online.";
  if (code === "auth/user-disabled") return "This account is disabled.";
  if (code === "auth/user-mismatch" || code === "auth/user-not-found" || code === "mgt/no-email") {
    return "This account's password cannot be checked here. Log out and sign in again.";
  }
  return "Couldn't check the password. Please try again.";
}
