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
// The named-app operations (Firebase): enrol the person signed in now, enrol
// someone by email and password, switch to a person, forget one or everybody,
// (phase 3) check the admin's own password before Settings opens this device's
// half of PIN login, (phase 4) unlock with a PIN, and (phase 6) manage one
// person: a PIN checked without unlocking, a new PIN, the copy an email login
// leaves, and taking somebody off the device. What the device KEEPS
// (the storage shape and the store) is `pin-store.js` since phase 4, which
// this file re-exports, so the startup bundle can read the store without the
// Firebase half.
//
// Signing a vault app out REVOKES NOTHING (measured in step 0: the main
// sign-in still refreshed afterwards), so forgetting a person removes this
// device's copy and leaves their account working elsewhere. A lost tablet is a
// password change for each person on it (RUNBOOK).
//
// ── A vault app's database (v19.0.0 phase 9) ─────────────────────────────────
// What a person does on the lock screen goes in the sign-in log under THEIR
// sign-in, written over their vault app's own connection (`logAs`), never the
// main one: right after an unlock switches the main app to them, the main
// connection may still be signed in as the person before, and the rule
// (`uid === auth.uid`) would refuse the entry with the sink swallowing it. The
// vault app has held their sign-in all along. Opened for the write and closed
// once nothing waits on it, so a device keeps one connection at rest. Phase 10:
// an approver's line, and the write they approve where the rules check the
// right (`updateAs`), go the same way.

import { initializeApp, getApps, deleteApp } from "firebase/app";
import {
  initializeAuth, indexedDBLocalPersistence, inMemoryPersistence,
  updateCurrentUser, signInWithEmailAndPassword, signOut,
  reauthenticateWithCredential, EmailAuthProvider,
} from "firebase/auth";
import { getDatabase, ref, push, set, update, serverTimestamp, goOnline, goOffline } from "firebase/database";
import { auth } from "../firebase";
import { checkPin, makeVerifier, needsRehash, afterWrongPin, CLEAR_AFTER, pauseLeft, pauseMs, waitText } from "./pin";
import { countLabel } from "./booking-logic";
import { todayStr, localDay, formatDay, clockTime } from "./day";
import { pinState, setPinVault, sanitizePinVault, markUnlocked, clearPinStorage } from "./pin-store";
import { shortName } from "./lock-screen";
import { sessionLine, logSession } from "./session-log";
import { emitActivity } from "./activitySink";
import { forgetAllUnsent } from "./outbox-store";
import { logOut } from "./leave";

export * from "./pin-store";

// A vault app's name is this plus the person's uid. Exported so the main app's
// name can never be mistaken for one (it is "[DEFAULT]").
export const VAULT_APP_PREFIX = "mgt-pin-";

// ── The people (pure) ────────────────────────────────────────────────────────
// How the vault changes and how Settings words a person: needed only by the
// lazy screens (Settings, the lock screen's unlock), so here rather than in the
// boot half (`pin-store.js`).

// The people, for a list: by name (else email), then uid, the same on every
// render. The name is People's, copied onto the device (`pin-roster.js`).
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
    { verifier: null, setAt: 0, fails: 0, pausedUntil: 0, lastUnlockAt: 0, addedAt: now, listedAt: 0 },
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

// A check value made again with this build's round count (`needsRehash`), for
// the same PIN: nothing else about the person changes, `setAt` included.
export function withVerifier(vault, uid, verifier) {
  return patchPerson(vault, uid, { verifier: verifier });
}

// The wrong tries forgotten and any pause over (v19.0.0 phase 6): an admin's
// Release, and a right PIN that does not unlock (`checkAs`), since a good PIN
// resets the count (pin.js). The same vault when there is nothing to forget, so
// a right PIN with a clean count writes nothing.
export function withTriesReset(vault, uid) {
  const cur = vault.people[uid];
  if (!cur || (!cur.fails && !cur.pausedUntil)) return vault;
  return patchPerson(vault, uid, { fails: 0, pausedUntil: 0 });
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

// ── 1. The named apps (Firebase) ─────────────────────────────────────────────

const AUTHS = new Map();

// The Auth of one person's vault app, created on first use. IndexedDB
// persistence and NO popup resolver, as the main app's (firebase.js). Asked a
// second time with the same options (an earlier copy of this module, after a
// hot reload), the SDK answers with the instance it has.
function vaultAuth(uid) {
  const known = AUTHS.get(uid);
  if (known) return known;
  const name = VAULT_APP_PREFIX + uid;
  const app = getApps().find(function (a) { return a.name === name; }) || initializeApp(auth.app.options, name);
  const a = initializeAuth(app, { persistence: indexedDBLocalPersistence });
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

// Sign somebody in with their email and password in a throwaway app kept in
// memory, so the main sign-in is left alone until `work(user)` has said what
// becomes of theirs (the uid is only known after the sign-in). The throwaway is
// deleted either way. A wrong password throws Firebase's error.
async function signInApart(email, password, work) {
  const tmp = initializeApp(auth.app.options, "mgt-pin-add-" + newDeviceId());
  try {
    const t = initializeAuth(tmp, { persistence: inMemoryPersistence });
    const cred = await signInWithEmailAndPassword(t, email, password);
    return await work(cred.user);
  } finally {
    await deleteApp(tmp).catch(function () {});
  }
}

// "Add someone": their sign-in straight into their own vault app, nobody's on
// screen changed. `wanted()` is asked once they are signed in, which takes as
// long as the network does: by then Cancel, Settings closing or PIN login going
// off on this device may have called it off, and nothing is kept. Called off while
// the copy itself is being written, the caller drops it (`dropCopy`).
// → {uid, email}, or null when it was called off.
export async function enrolWithPassword(email, password, wanted) {
  return signInApart(email, password, async function (user) {
    if (!pinState().device || (wanted && !wanted())) return null;
    const a = vaultAuth(user.uid);
    await a.authStateReady();
    await updateCurrentUser(a, user);
    return { uid: user.uid, email: user.email || email };
  });
}

// The lock screen's email sign-in: the MAIN app's, once `wanted()` still says so
// when the password has been taken. Apart until then, because the answer comes as
// long after the press as the network takes, and somebody who went back meanwhile
// has called it off: straight on the main app (LoginForm's own), it switched the
// device's sign-in under the names, to a person nobody had unlocked for.
// → {uid, email}, or null when it was called off.
export async function signInMain(email, password, wanted) {
  return signInApart(email, password, async function (user) {
    if (!wanted()) return null;
    await updateCurrentUser(auth, user);
    return { uid: user.uid, email: user.email || email };
  });
}

// Put somebody whose sign-in this device now holds (`enrolCurrent`,
// `enrolWithPassword`) on it: the one way in, for Settings and the lock screen
// alike. It asks whether PIN login is still on, because the copy took a moment:
// somebody written to the vault after it was turned off stayed on a device that
// says off, with their sign-in. Their copy is forgotten instead.
// → {ok: true, before} (the person as this device had them, or null), or
// {error: "off"}.
export function joinDevice(r) {
  const st = pinState();
  if (!st.device) {
    forget(r.uid).catch(function () { /* nothing more can be done with it here */ });
    return { error: "off" };
  }
  setPinVault(withPerson(st.vault, { uid: r.uid, email: r.email }, Date.now()));
  return { ok: true, before: st.vault.people[r.uid] || null };
}

// A copy that nobody wants after all (Cancel, pressed while it was being written):
// forgotten, or it stays on the device for somebody no list on it names, and turning
// PIN login off would leave it too. Unless they are on the device, where it is their
// renewed sign-in. Never rejects.
export function dropCopy(uid) {
  if (pinState().vault.people[uid]) return Promise.resolve();
  return forget(uid).catch(function () { /* nothing more can be done with it here */ });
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
  // v19.0.0 phase 4: the lock screen can be used while Firebase is still
  // reading the main sign-in at boot, when `currentUser` is null for a moment,
  // and the same person unlocking would then look like a switch.
  await auth.authStateReady();
  if (auth.currentUser && auth.currentUser.uid === uid) return { same: true };
  const s = await workingSession(uid);
  if (s.error) return s;
  await updateCurrentUser(auth, s.user);
  return { switched: true };
}

// The sign-in this device keeps for `uid`, proven: a fresh token when the old
// one has run out. → {user} or {error: "offline" | "signedOut"}. Asked before a
// switch, and (phase 10) before an approval, whose writes go over it.
async function workingSession(uid) {
  const a = vaultAuth(uid);
  await a.authStateReady();
  const u = a.currentUser;
  if (!u || u.uid !== uid) return { error: "signedOut" };
  try {
    await u.getIdToken();
  } catch (err) {
    return { error: err && err.code === "auth/network-request-failed" ? "offline" : "signedOut" };
  }
  return { user: u };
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

// ── 2. Unlock (v19.0.0 phase 4) ──────────────────────────────────────────────

// Unlock as `uid` with `pin`. `ctx.online` is the connection as App knows it.
//   { ok: true, switched }      unlocked (and `switched` when the sign-in changed)
//   { error: "gone" }           the person is no longer on this device
//   { error: "noPin" }          no PIN to check (cleared, or never set)
//   { error: "paused", left }   too many wrong tries; `left` ms of pause
//   { error: "offline" }        offline, and they are not the last person
//   { error: "wrong", result }  `withWrongPin`'s result, already stored
//   { error: "network" }        the PIN was right, but switching needs the network
//   { error: "signedOut" }      the PIN was right, but this device no longer
//                               holds a working sign-in for them
// The checks that need no PIN come first, so a paused or offline try is never
// counted as wrong. Everything after an await reads the store afresh: the PIN
// check takes a noticeable time on the tablet, and Settings in another tab can
// change the vault meanwhile. Since phase 6 it is `checkAs` and then
// `unlockChecked`, the two halves the lock screen's Change PIN uses apart.
export async function unlockAs(uid, pin, ctx) {
  const c = await checkAs(uid, pin, ctx);
  if (!c.ok) return c;
  return unlockChecked(uid, { pin: pin, verifier: c.verifier });
}

// Is `pin` right for `uid`? The first half of `unlockAs`, and on its own the
// lock screen's question before Change PIN and Remove me (v19.0.0 phase 6):
// the same refusals in the same order, and a wrong PIN counted exactly as it is
// there, so neither is a way round the pause. → `{ok: true, verifier}` (the
// value it checked), or the errors gone · noPin · paused · offline · wrong. A
// right PIN resets the count (`withTriesReset`), as a good unlock does.
export async function checkAs(uid, pin, ctx) {
  const online = !ctx || ctx.online !== false;
  const st = pinState();
  const p = st.vault.people[uid];
  if (!p) return { error: "gone" };
  if (!p.verifier) return { error: "noPin" };
  const left = pauseLeft(p.pausedUntil, Date.now());
  if (left > 0) return { error: "paused", left: left };
  if (!online && uid !== st.lock.uid) return { error: "offline" };
  const verifier = p.verifier;
  const right = await checkPin(pin, verifier);
  if (!pinState().vault.people[uid]) return { error: "gone" };
  if (!right) {
    const w = withWrongPin(pinState().vault, uid, Date.now());
    setPinVault(w.vault);
    noteWrongTry(uid, w.result);
    return { error: "wrong", result: w.result };
  }
  setPinVault(withTriesReset(pinState().vault, uid));
  return { ok: true, verifier: verifier };
}

// v19.0.0 phase 9: a wrong try that pauses a PIN, or clears it, goes in the
// sign-in log as the device's doing (`auto`), under the account the device
// holds: whoever typed is not signed in, and need not be who they picked. Only
// the tries that change something are logged, not each wrong PIN.
function noteWrongTry(uid, r) {
  if (!r || !(r.cleared || r.pausedUntil > 0)) return;
  const p = pinState().vault.people[uid];
  const ctx = { name: p ? shortName(p) : "", self: !!auth.currentUser && auth.currentUser.uid === uid };
  if (r.cleared) logSession("clear", ctx);
  else logSession("pause", Object.assign(ctx, { fails: r.fails, ms: pauseMs(r.fails) }));
}

// The second half: `uid`'s PIN was right, so make them the person signed in,
// record the unlock and start a new session. → `{ok: true, switched}`, or
// `{error: "network" | "signedOut"}` (switchTo's), changing nothing. `rehash`
// is `{pin, verifier}` when the PIN that was checked is in hand: a check value
// from an older round count is made again then, AFTER the unlock, so the second
// PBKDF2 never delays it.
export async function unlockChecked(uid, rehash) {
  const from = tookOverFrom(uid);
  const sw = await switchTo(uid);
  if (sw.error) return { error: sw.error === "offline" ? "network" : sw.error };
  setPinVault(withUnlock(pinState().vault, uid, Date.now()));
  markUnlocked(uid);
  // v19.0.0 phase 9: under their own sign-in, over their own connection.
  logAs(uid, [sessionLine("unlock", { how: "pin", from: sw.switched ? from : "" })]);
  const verifier = rehash && rehash.verifier;
  if (verifier && needsRehash(verifier)) {
    makeVerifier(rehash.pin).then(function (v) {
      const cur = pinState().vault.people[uid];
      if (cur && cur.verifier && cur.verifier.hash === verifier.hash) setPinVault(withVerifier(pinState().vault, uid, v));
    }).catch(function () { /* the old value still checks */ });
  }
  return { ok: true, switched: !!sw.switched };
}

// ── 3. PIN management (v19.0.0 phase 6) ─────────────────────────────────────
// What Settings and the lock screen do to one person beyond unlocking: a new
// PIN, the sign-in an email login leaves, and taking somebody off the device.

// A new PIN for `uid`, typed in full and checked by `pinRefusal` already
// (`makeVerifier` refuses an easy one anyway). → `{ok: true}`, or
// `{error: "gone"}` when they left the device while the hash ran.
export async function setNewPin(uid, pin) {
  const v = await makeVerifier(pin);
  const cur = pinState().vault;
  const next = withPin(cur, uid, v, Date.now());
  if (next === cur) return { error: "gone" };
  setPinVault(next);
  return { ok: true };
}

// Does the main app hold `uid`'s sign-in right now? The lock screen asks before it
// unlocks for somebody who signed in with their email a moment ago: another tab of
// the app may have signed somebody else in since.
export function mainIs(uid) {
  return !!auth.currentUser && auth.currentUser.uid === uid;
}

// After somebody signs in with their email on the lock screen, the main app
// holds THEIR sign-in: keep a copy on this device (`enrolCurrent`), adding
// them when they are new, and with `pin` give them that PIN. The copy is made
// for everybody already on the device too, because an email login is how a
// person whose copy stopped working ("This device no longer holds…") gets one
// that works. `uid` is who the lock screen saw sign in: if the main app holds
// somebody else by now, nothing is kept. → `{ok: true}`, or `{error: "changed"
// | "enrol" | "gone" | "off"}` (PIN login turned off on this device meanwhile).
export async function keepSignedIn(uid, pin) {
  // Asked before the copy, or somebody else's would be made and left here.
  if (auth.currentUser && !mainIs(uid)) return { error: "changed" };
  let r;
  try {
    r = await enrolCurrent();
  } catch {
    return { error: "enrol" };
  }
  const j = joinDevice(r);
  if (!j.ok) return j;
  return pin ? setNewPin(uid, pin) : { ok: true };
}

// Take `uid` off this device: their sign-in's copy forgotten, then the person.
// Settings' Remove, the lock screen's Remove me and a leaver (pin-roster.js).
// A copy that cannot be forgotten keeps the person, so the list never reads
// "gone" over a sign-in the device still holds (turning PIN login off's rule).
// → `{ok: true}` or `{error: "forget"}`.
export async function removePerson(uid) {
  try {
    await forget(uid);
  } catch {
    return { error: "forget" };
  }
  setPinVault(withoutPerson(pinState().vault, uid));
  // v19.3.0 (#1): it names guests, and only they could send it. Whoever the main app holds
  // still can: Settings takes them off the list and leaves them signed in.
  if (!mainIs(uid)) forgetAllUnsent(uid);
  return { ok: true };
}

// Turn PIN login off on this device: everybody's sign-in forgotten, then all it
// keeps in localStorage. It asks again until nobody is left to forget, because
// somebody can join while it runs (Add someone, an email sign-in in another tab).
// → the uids whose sign-in could not be removed: with any, PIN login stays on and
// lists exactly them, so it never reads "off" over sign-ins the device still holds.
export async function turnPinOff() {
  const failed = [];
  function left() {
    return Object.keys(pinState().vault.people).filter(function (u) { return failed.indexOf(u) < 0; });
  }
  for (let uids = left(); uids.length; uids = left()) {
    for (const uid of uids) {
      const r = await removePerson(uid);
      if (!r.ok) failed.push(uid);
    }
  }
  if (!failed.length) clearPinStorage();
  return failed;
}

// Sign the MAIN app out, when the person it holds must not stay on a locked
// device (`pin-roster.js`'s `mainSignInGoes`): their copy is gone, so nobody
// could switch back to them, and with nobody left on the device PIN login is
// off and the app would open on it.
export async function signOutMain() {
  await logOut();
}

// ── 4. The sign-in log, as a person (v19.0.0 phase 9) ───────────────────────

// Whose session the device held before `uid` unlocks it, for "took over from
// Ana": the lock's person (`markUnlocked`'s), named as the lock screen names
// them, or "" when it was `uid`'s own, nobody's, or somebody no longer here.
// Asked BEFORE the unlock is recorded, which replaces it.
export function tookOverFrom(uid) {
  const was = pinState().lock.uid;
  if (!was || was === uid) return "";
  const p = pinState().vault.people[was];
  return p ? shortName(p) : "";
}

// The writes waiting on each connection, so the last to settle closes it. By the
// DATABASE, not by the person (v19.0.0 /code-review): a write given up with its
// sign-in (Remove me, offline) never settles once `forget` has deleted the
// database under it, so counted by person its one stayed, and that person's next
// connection on this device was never closed.
const WAITING = new WeakMap();

// How long Remove me waits for its entry before it forgets the sign-in the
// entry is written with (`logAs`'s `waitMs`). Online it takes a fraction of
// this; offline the entry is given up rather than the person kept waiting.
export const LOG_WAIT_MS = 4000;

// Write `entries` under `uid`'s own sign-in: over their vault app's database
// (the header says why not the main one), or, when the device keeps no working
// copy of it (somebody who said Not now to a PIN, a copy that stopped working),
// through the activity sink if the main app is theirs. Resolves true when the
// server took them or they were handed to the sink, false when nothing could
// sign them; never rejects. Offline, a write waits for the connection, as the
// main app's do. `waitMs`: resolve false by then at the latest, for a caller
// about to forget this sign-in (Remove me), which takes a waiting write with it.
export function logAs(uid, entries, waitMs) {
  const done = writeAs(uid, entries);
  if (!(waitMs > 0)) return done;
  return new Promise(function (resolve) {
    const t = setTimeout(function () { resolve(false); }, waitMs);
    done.then(function (ok) { clearTimeout(t); resolve(ok); });
  });
}

async function writeAs(uid, entries) {
  const list = (Array.isArray(entries) ? entries : []).filter(function (e) { return e && e.kind && e.text; });
  if (!list.length) return false;
  if (await overVault(uid, list)) return true;
  // By now the main connection has caught up with any switch to them.
  if (auth.currentUser && auth.currentUser.uid === uid) {
    emitActivity(list);
    return true;
  }
  return false;
}

// Over the vault app's connection: false when `uid` is not on the device (so no
// vault app is made for nobody), holds no sign-in there, or the server refused.
async function overVault(uid, list) {
  try {
    return await withConnection(uid, async function (vdb, u) {
      await Promise.all(list.map(function (e) {
        // The three fields `logActivity` adds, from this sign-in: the rules want
        // the server's clock and the author's own uid and email.
        return set(push(ref(vdb, "activity")), Object.assign({}, e, { at: serverTimestamp(), uid: u.uid, email: u.email }));
      }));
      return true;
    });
  } catch (err) {
    console.warn("[activity] a sign-in entry was refused", err);
    return false;
  }
}

// Run `work(database, user)` over `uid`'s own connection, opened for it and
// closed once nothing waits on it. false when there is no such connection to
// have (not on the device, or no working copy of their sign-in with an email,
// which the rules ask of every log line); otherwise what `work` answers, and a
// refused write rejects.
async function withConnection(uid, work) {
  if (!pinState().vault.people[uid]) return false;
  const a = vaultAuth(uid);
  await a.authStateReady();
  const u = a.currentUser;
  if (!u || u.uid !== uid || !u.email) return false;
  const vdb = getDatabase(a.app);
  WAITING.set(vdb, (WAITING.get(vdb) || 0) + 1);
  try {
    goOnline(vdb);
    return await work(vdb, u);
  } finally {
    const n = WAITING.get(vdb) - 1;
    WAITING.set(vdb, n);
    if (n === 0) {
      // A database deleted meanwhile (`forget`) has no connection to close.
      try { goOffline(vdb); } catch { /* deleted */ }
    }
  }
}

// ── 5. A manager's approval (v19.0.0 phase 10) ──────────────────────────────

// `uid` approves one action of the person signed in, with their PIN: the lock
// screen's own question, so a wrong PIN counts and pauses exactly as it does
// there, and a right one resets the count. Their copy of the sign-in must WORK
// too (`workingSession`), because what they approve goes over it: their line in
// the log always (`logAs`, the dialog's, once the approval is really given), and
// the write itself for a right the database checks (`updateAs`).
// → {ok: true}, or {error}: checkAs's gone · noPin · paused · offline · wrong,
// then network · signedOut, where the PIN was right.
export async function approveAs(uid, pin, ctx) {
  const c = await checkAs(uid, pin, ctx);
  if (!c.ok) return c;
  const s = await workingSession(uid);
  if (s.error) return { error: s.error === "offline" ? "network" : s.error };
  return { ok: true };
}

// The write of an approved action over `uid`'s own connection, so the rules ask
// THEM for the right: `update(node, patch)`, with "" for the root. Rejects as
// the main app's `update` does, and with no connection to have, so the caller's
// own failure path (usePersistence's retry queue) runs either way.
export async function updateAs(uid, node, patch) {
  const done = await withConnection(uid, function (vdb) {
    return update(node ? ref(vdb, node) : ref(vdb), patch).then(function () { return true; });
  });
  if (!done) throw new Error("This device holds no working sign-in for the approver.");
}

// The sentence for Settings' Add someone when the email and password did not
// sign in (`enrolWithPassword` throws Firebase's error as it came). The wrong
// email-or-password codes are one fact to a person, in the login screen's words
// (LoginForm, which the lock screen's own email login uses).
export function signInError(err) {
  const code = err && typeof err.code === "string" ? err.code : "";
  if (WRONG_PASSWORD.indexOf(code) >= 0 || code === "auth/user-not-found") return "Invalid email or password.";
  if (code === "auth/invalid-email" || code === "auth/missing-email") return "That is not an email address.";
  if (code === "auth/too-many-requests") return "Too many attempts. Please wait a moment.";
  if (code === "auth/network-request-failed") return "No connection. Signing in needs the network.";
  if (code === "auth/user-disabled") return "This account is disabled.";
  return "Couldn't sign in. Please try again.";
}
