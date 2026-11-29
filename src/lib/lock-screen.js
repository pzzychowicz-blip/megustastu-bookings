// src/lib/lock-screen.js
//
// v19.0.0 phase 4 — what the lock screen decides, as pure functions: whether
// the app is covered, who can unlock right now, and the sentences it says.
// No storage, no Firebase, no clock (the caller passes `now`); the state comes
// from `pin-vault.js`'s store as `{device, vault, lock}`.

import { countLabel } from "./booking-logic.js";
import { pauseLeft, waitText, wrongPinText, CLEAR_AFTER } from "./pin.js";
import { emailFirstPart } from "./roles.js";

// ── Is the app covered? ──────────────────────────────────────────────────────
// PIN login is ON when this device has its record and at least one person.
// Not "one person with a PIN": a device whose only PIN was cleared after too
// many wrong tries must stay locked (the person signs in with their password),
// or fifteen wrong guesses would OPEN it.
//
// While it is on, the app is covered unless it is unlocked AND the person
// signed in is the one who unlocked it. Anything else covers: locked, nobody
// signed in, a sign-in that is somebody else's, an unlock with no uid. And
// while Firebase is still reading the sign-in (`checking`), it covers too,
// because the app must not show a frame of anybody's day before the lock is
// known. `screen` says whether the cover holds the lock screen or stays blank:
// an UNLOCKED device opening is about to show the person who had it, so the
// names would only flash.
export function coverOf(state, user, checking) {
  const device = state && state.device;
  const people = state && state.vault ? Object.keys(state.vault.people) : [];
  if (!device || !people.length) return { pinOn: false, covered: false, screen: false };
  const lock = state.lock || { locked: true };
  const covered = !!checking || lock.locked !== false || !user || !lock.uid || user.uid !== lock.uid;
  return { pinOn: true, covered: covered, screen: covered && (!checking || lock.locked !== false) };
}

// The cover with the hold over it (lock-hold.js): an unlocked PIN device covered
// while it reconnects, blank. `held` says it is the hold's alone, which is not a
// lock: the automatic locks go on asking under it, and it must never be asked for
// what only a lock answers (`screen`, the log, presence).
export function withHold(cover, hold) {
  const held = cover.pinOn && !cover.covered && !!hold;
  return { pinOn: cover.pinOn, covered: cover.covered || held, screen: cover.screen, held: held };
}

// ── Names ────────────────────────────────────────────────────────────────────
// A person as the lock screen names them: the name stored with them, else
// their email's first part. The stored name is People's (v19.0.0 phase 7),
// copied onto the device on every read of People (`pin-roster.js`), because
// nothing can read People while nobody is signed in. `personName` (roles.js)
// says the same for a screen that has People.
export function shortName(p) {
  if (!p) return "";
  return p.name || emailFirstPart(p.email);
}

// ── Who can unlock now ───────────────────────────────────────────────────────
// `ctx = {now, online, sessionUid}`, `sessionUid` the last person to unlock.
// → {ok: true}, or {ok: false, why, left?}, the reasons in the order they win:
// no PIN (cleared after the 15th wrong try, or never set), a pause, and
// offline, where only the last person can unlock (Patryk): switching to
// anybody else needs the network to prove their sign-in.
export function unlockOption(p, ctx) {
  if (!p.verifier) return { ok: false, why: p.fails >= CLEAR_AFTER ? "cleared" : "noPin" };
  const left = pauseLeft(p.pausedUntil, ctx.now);
  if (left > 0) return { ok: false, why: "paused", left: left };
  if (ctx.online === false && p.uid !== ctx.sessionUid) return { ok: false, why: "offline" };
  return { ok: true };
}

// The line under a name that cannot unlock now.
export function optionText(o) {
  switch (o && o.why) {
    case "cleared": return "PIN cleared. Sign in with email";
    case "noPin": return "No PIN yet";
    case "paused": return "Paused for " + waitText(o.left);
    case "offline": return "Offline";
    default: return "";
  }
}

// What the pad says when an unlock did not happen. `r` is `unlockAs`'s answer,
// `name` the person tried, `owner` the last person to unlock (offline, the
// only one who can).
export function unlockErrorText(r, name, owner) {
  switch (r && r.error) {
    case "wrong": return wrongPinText(r.result);
    case "paused": return "Paused for " + waitText(r.left) + " after too many wrong tries.";
    case "noPin": return "No PIN is set for " + name + " on this device.";
    case "offline": return owner ? "Offline: only " + owner + " can unlock right now." : "Offline: nobody can unlock right now.";
    case "network": return "No connection, so this device can't switch to " + name + ". Try again online.";
    case "signedOut": return "This device no longer holds " + name + "'s sign-in. Sign in with email.";
    case "gone": return name + " is no longer on this device.";
    default: return "Couldn't unlock. Please try again.";
  }
}

// ── The unsaved draft ────────────────────────────────────────────────────────
// What is unsaved on screen, for the warning a different person sees before
// unlocking (their unlock remounts the app as them, which discards it; the same
// person gets it back). `f` is BookingApp's dirty flags: the seven drafting
// surfaces of the unsaved-changes guard, plus the booking form's time and
// whether it is an edit. No guest name: a lock screen is read by anybody.
// → null, or {what, n}: the first thing unsaved, and how many there are.
const TIME_RE = /^\d{1,2}:\d{2}$/;
export function draftNoteOf(f) {
  if (!f) return null;
  const at = typeof f.formTime === "string" && TIME_RE.test(f.formTime) ? " for " + f.formTime : "";
  const list = [];
  if (f.form) list.push(f.editing ? "unsaved changes to a booking" + at : "an unsaved booking" + at);
  if (f.walkin) list.push("an unsaved walk-in");
  if (f.manual) list.push("unsaved table choices");
  if (f.reminder) list.push("an unsaved reminder");
  if (f.block) list.push("an unsaved table block");
  if (f.special) list.push("an unsaved special day");
  if (f.settings) list.push("unsaved changes in Settings");
  return list.length ? { what: list[0], n: list.length } : null;
}

// "Ana has an unsaved booking for 20:00. Unlocking as Ben discards it." With
// no `other`, the email sign-in's version: whoever signs in may not be Ana.
export function draftWarning(note, owner, other) {
  const more = note.n > 1 ? " and " + countLabel(note.n - 1, "other unsaved change", "other unsaved changes") : "";
  const it = note.n > 1 ? "them" : "it";
  const act = other ? "Unlocking as " + other : "Signing in as somebody else";
  return owner + " has " + note.what + more + ". " + act + " discards " + it + ".";
}
