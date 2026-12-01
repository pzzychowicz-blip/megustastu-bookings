// src/lib/lock-hold.js
//
// v19.0.0 follow-up — the HOLD: an unlocked PIN device covered while it reconnects,
// because a lock was due when it was shown again (Patryk: cover it).
//
// A tablet waking up is offline for a moment, and offline nothing locks by itself
// (session-lock.js), so a tablet left out overnight showed the day's bookings for the
// two seconds until the connection was back and the lock could come (measured). The
// hold covers those seconds and is not a lock: nothing is stored, nobody's session
// ends, and it goes by itself. It ends at the first of: the lock it was waiting for,
// the connection back with no lock due, and `HOLD_MS`. After that there is no network
// to wait for, and the app is there as it was.
//
// `useLockTriggers` raises and drops it, `usePinLock` draws it as App's cover.
// Module state for `useSyncExternalStore`, like the store it stands beside.

export const HOLD_MS = 5000;

let up = false;
let timer = 0;
const listeners = new Set();

function set(v) {
  if (up === v) return;
  up = v;
  listeners.forEach(function (fn) { fn(); });
}

export function holdUp() {
  return up;
}

export function subscribeHold(fn) {
  listeners.add(fn);
  return function () { listeners.delete(fn); };
}

// Up, for `HOLD_MS` from now: a page shown again has its own five seconds.
export function raiseHold() {
  clearTimeout(timer);
  timer = setTimeout(dropHold, HOLD_MS);
  set(true);
}

export function dropHold() {
  clearTimeout(timer);
  timer = 0;
  set(false);
}
