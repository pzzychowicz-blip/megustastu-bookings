// src/lib/pin.js
//
// v19.0.0 phase 1 — the PIN itself: which PINs are allowed, the value stored
// to check one, and what a run of wrong tries does.
//
// ── Where this sits ──────────────────────────────────────────────────────────
// PIN login lets several people share the restaurant tablet, each unlocking
// their OWN Firebase sign-in with a 4-digit PIN (the session vault,
// `pin-vault.js`). The PIN is checked on the tablet, never on a server, so
// everything here runs in the browser, and it is pure apart from WebCrypto:
// no Firebase, no storage, no clock (the caller passes `now`). Its one import
// is `countLabel`, the rule for a count on screen.

import { countLabel } from "./booking-logic.js";
//
// ── Why a PBKDF2 check value, and what it does NOT buy ───────────────────────
// The device keeps, per person, a salted PBKDF2-SHA256 hash of the PIN and
// never the PIN, so nothing on screen or in storage can show it: an admin
// REPLACES a PIN and never sees one (Patryk, 2026-11-28), because people reuse
// a 4-digit PIN for their phone or their bank card.
//
// Be honest about the limit. A 4-digit PIN has 10,000 values, so anyone who can
// read the stored check value (USB debugging on the tablet) can try them all in
// seconds whatever the round count. The rounds are therefore set for UNLOCK
// SPEED, not strength: 100,000 (Patryk's pick over OWASP's 600,000, measured at
// 8 ms vs 45 ms in Node on a Mac; the tablet is several times slower). What
// protects a PIN is that guessing it at the pad is slowed and then stopped (the
// pause schedule below), and that the check value never leaves the tablet. It
// never goes to the database, where `.read` is `auth != null` for everybody.
//
// The round count is stored WITH each check value, so raising PIN_ROUNDS later
// re-hashes a person at their next good unlock (`needsRehash`) without
// resetting anyone.

export const PIN_LENGTH = 4;

// ── Which PINs are allowed ───────────────────────────────────────────────────
// Patryk's rule: four digits, and the easy ones refused, meaning one digit four
// times (0000…9999) and a straight run up or down (0123…6789, 9876…3210). That
// is 24 of the 10,000. Runs do not wrap: 7890 and 8901 are allowed.
const PIN_RE = /^\d{4}$/;

export function isEasyPin(pin) {
  if (!PIN_RE.test(pin)) return false;
  const d = pin.split("").map(Number);
  const same = d.every((x) => x === d[0]);
  const up = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  const down = d.every((x, i) => i === 0 || x === d[i - 1] - 1);
  return same || up || down;
}

// null when the PIN may be set, else the sentence that says why not.
export function pinRefusal(pin) {
  if (typeof pin !== "string" || !PIN_RE.test(pin)) return "A PIN is 4 digits.";
  if (isEasyPin(pin)) return "That PIN is too easy to guess. Avoid ones like 1111, 1234 or 4321.";
  return null;
}

// ── Wrong tries ──────────────────────────────────────────────────────────────
// Patryk's schedule: the 5th wrong try in a row pauses that person for 30 s,
// and every wrong try after it doubles the pause, capped at 15 minutes: 30 s,
// 1, 2, 4, 8, then 15 min for the 10th to the 14th. The 15th wrong try in a
// row CLEARS the PIN, and that person signs in with email and password to set a
// new one. A good PIN resets the count. The pauses before the clear add up to
// 90.5 minutes (pinned in the tests), so a guesser gets 15 of the 10,000.
export const PAUSE_AFTER = 5;
export const CLEAR_AFTER = 15;
export const FIRST_PAUSE_MS = 30 * 1000;
export const MAX_PAUSE_MS = 15 * 60 * 1000;

// A stored count read back from storage may be anything: junk counts as none.
function failCount(n) {
  return Number.isInteger(n) && n > 0 ? n : 0;
}

// How long the `fails`-th wrong try in a row pauses for: 0 before the 5th.
export function pauseMs(fails) {
  const n = failCount(fails);
  if (n < PAUSE_AFTER) return 0;
  // 2^(n-5) overflows nothing at these sizes, but cap the exponent anyway so a
  // junk count of a million cannot make Infinity, which the min would hide but
  // a reader of the number should never have to reason about.
  const doublings = Math.min(n - PAUSE_AFTER, 16);
  return Math.min(FIRST_PAUSE_MS * Math.pow(2, doublings), MAX_PAUSE_MS);
}

// What one more wrong try does: the new count, when the pause ends (0 = none),
// and whether the PIN is now cleared. `fails` is the count BEFORE this try.
export function afterWrongPin(fails, now) {
  const n = failCount(fails) + 1;
  if (n >= CLEAR_AFTER) return { fails: n, pausedUntil: 0, cleared: true };
  const ms = pauseMs(n);
  return { fails: n, pausedUntil: ms ? now + ms : 0, cleared: false };
}

// A clock that corrects itself by seconds moves behind the pause it has just set.
const CLOCK_SLACK_MS = 60 * 1000;

// How much of a pause is left, in ms: 0 when there is none. One further off than
// any the pad gives is none either: the tablet's clock was set back since (v19.0.0
// /code-review), and a fast clock that corrected itself kept the person out until
// it caught up, hours for a pause of 30 seconds. The count stays, so their next
// wrong try pauses them again.
export function pauseLeft(pausedUntil, now) {
  const left = pausedUntil - now;   // junk is NaN, which is none
  return left > 0 && left <= MAX_PAUSE_MS + CLOCK_SLACK_MS ? left : 0;
}

// A wait as people say it: "30 seconds", "1 minute", "15 minutes". Rounded UP
// to the next whole unit, because "0 minutes" or "1 minute" for 1 min 20 s left
// would send someone back to the pad early. Screen text, so every count goes
// through `countLabel` (a no-break space between the number and its word).
export function waitText(ms) {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s < 60) return countLabel(s, "second", "seconds");
  return countLabel(Math.ceil(s / 60), "minute", "minutes");
}

// What the pad says after a wrong try, given the result of `afterWrongPin`.
export function wrongPinText(r) {
  if (r.cleared) return "PIN cleared after " + countLabel(CLEAR_AFTER, "wrong try", "wrong tries") + ". Sign in with email to set a new one.";
  const left = PAUSE_AFTER - r.fails;
  if (left > 0) return "Wrong PIN. " + countLabel(left, "try", "tries") + " left before a pause.";
  return "Wrong PIN. " + pausedText(pauseMs(r.fails), r.fails);
}

// A pause, with `left` ms of it to go: the pad's line while it counts down, and
// the end of the sentence above. Both halves are in it, because the line is all
// that is drawn while the pause runs.
export function pausedText(left, fails) {
  return "Paused for " + waitText(left) + ". The PIN is cleared after " +
    countLabel(CLEAR_AFTER - failCount(fails), "more wrong try", "more wrong tries") + ".";
}

// ── The check value ──────────────────────────────────────────────────────────
export const PIN_ROUNDS = 100000;
// What a stored check value may say. Anything outside is junk: below the floor
// a value would check fast enough to be no check at all, and above the ceiling
// one corrupted number would freeze the tablet for minutes on every unlock.
const ROUNDS_MIN = 10000;
const ROUNDS_MAX = 2000000;
const SALT_BYTES = 16;
const HASH_BYTES = 32;
const ALG = "PBKDF2-SHA256";

function toB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}
function fromB64(s) {
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function derive(pin, salt, rounds) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt, iterations: rounds }, key, HASH_BYTES * 8);
  return new Uint8Array(bits);
}

// Is `v` a check value this build can use? A shape test only: it says nothing
// about which PIN it checks.
export function isVerifier(v) {
  if (!v || typeof v !== "object") return false;
  if (v.alg !== ALG) return false;
  if (!Number.isInteger(v.rounds) || v.rounds < ROUNDS_MIN || v.rounds > ROUNDS_MAX) return false;
  if (typeof v.salt !== "string" || typeof v.hash !== "string") return false;
  const salt = fromB64(v.salt), hash = fromB64(v.hash);
  return !!salt && !!hash && salt.length === SALT_BYTES && hash.length === HASH_BYTES;
}

// The check value for a PIN. Refuses (throws) a PIN `pinRefusal` turns down, so
// no path can store an easy one: the screens ask `pinRefusal` first and show its
// sentence, and this is the backstop. `opts.salt` / `opts.rounds` are for tests.
export async function makeVerifier(pin, opts) {
  const why = pinRefusal(pin);
  if (why) throw new Error(why);
  const o = opts || {};
  const salt = o.salt || crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const rounds = o.rounds || PIN_ROUNDS;
  const hash = await derive(pin, salt, rounds);
  return { alg: ALG, rounds: rounds, salt: toB64(salt), hash: toB64(hash) };
}

// Does `pin` match? False for any junk on either side, never a throw: this runs
// on the lock screen, and a corrupted value must read as a wrong PIN there.
// Compared in constant time, out of habit more than need (the comparison is
// local, and the PBKDF2 dwarfs it).
export async function checkPin(pin, verifier) {
  if (typeof pin !== "string" || !PIN_RE.test(pin) || !isVerifier(verifier)) return false;
  let got;
  try {
    got = await derive(pin, fromB64(verifier.salt), verifier.rounds);
  } catch {
    return false;
  }
  const want = fromB64(verifier.hash);
  let diff = got.length ^ want.length;
  for (let i = 0; i < want.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

// A check value made with fewer rounds than this build uses: re-hash it at the
// person's next good unlock, when the PIN is in hand.
export function needsRehash(verifier) {
  return isVerifier(verifier) && verifier.rounds < PIN_ROUNDS;
}

// Can this page make and check a PIN at all? Web Crypto's `subtle`, which
// `derive` needs, exists only on a SECURE page: https, or localhost. The
// production and sandbox deployments are https; the dev server opened by the
// Mac's LAN address (http://192.168.…) is not secure, and there `subtle` is
// undefined (`getRandomValues` is not, so a device id could still be made). v19.0.0
// phase 3: Settings asks this first and says why, rather than letting PIN login
// be turned on where the first PIN would fail.
export function pinSupported() {
  return typeof crypto !== "undefined" && !!crypto && !!crypto.subtle && typeof crypto.subtle.deriveBits === "function";
}
