// src/hooks/useLockTriggers.js
//
// v19.0.0 phase 5 — a PIN device's automatic locks: after a time without use,
// and at the day's moments (opening, the shift change, closing, the end of the
// day). WHEN is `lib/session-lock.js`'s `dueLock`, pure and tested; this hook
// hands it the clock, the last use, the session's start and the connection,
// and locks the device when it answers. BookingApp runs it, because the policy
// (`settings/admin.pinLock`) and the shifts are its settings, and only while
// the device is unlocked (`on`): a locked device has nothing left to lock.
//
// ── What counts as use ──────────────────────────────────────────────────────
// A press, a key, a wheel turn or a touch anywhere on the page, heard on
// `window` in the capture phase, so no handler in the app can stop it from
// counting, and passive, so it never holds up a scroll. Mounting counts too,
// and so does unlocking (`on` turning true): the app was used a moment ago. A
// key pressed on the lock screen is stopped before it reaches this listener
// (`lib/lock-keys.js`), which is right: nothing here listens while locked.
//
// ── When it asks ────────────────────────────────────────────────────────────
// At once, every 15 seconds, and each time the page is shown again. A tablet
// waking from sleep ran no timers while it slept, and the page is shown before
// a finger can touch it, so the question is asked before that first touch can
// count as use. `dueLock` answers from the clock, so a tick lost while the
// page was hidden loses nothing.
//
// ── Offline ─────────────────────────────────────────────────────────────────
// `online === false` pauses every automatic lock (Patryk), inside `dueLock`;
// the first tick after the connection is back catches up.
//
// The three parts are plain functions taking the window and the document, so
// `tests/lock-triggers.test.js` drives them with fakes and a fake clock.

import { useEffect, useRef } from "react";
import { dueLock } from "../lib/session-lock";
import { pinState, lockNow } from "../lib/pin-store";
import { logSession } from "../lib/session-log";
import { hoursFor } from "../lib/constants";

export const LOCK_TICK_MS = 15000;
export const USE_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"];
const USE_OPTS = { capture: true, passive: true };

// Hear every use of the page. → a function that stops listening.
export function listenForUse(win, onUse) {
  USE_EVENTS.forEach(function (t) { win.addEventListener(t, onUse, USE_OPTS); });
  return function () {
    USE_EVENTS.forEach(function (t) { win.removeEventListener(t, onUse, USE_OPTS); });
  };
}

// Ask `check` now, every `ms`, and whenever the page is shown again. → a
// function that stops asking.
export function askEvery(win, doc, ms, check) {
  function shown() { if (doc.visibilityState === "visible") check(); }
  check();
  const timer = win.setInterval(check, ms);
  doc.addEventListener("visibilitychange", shown);
  return function () {
    win.clearInterval(timer);
    doc.removeEventListener("visibilitychange", shown);
  };
}

// Lock the device if a lock is due. → what `dueLock` answered, or null. The
// session's start is read from the store as it is asked, never from a render:
// the unlock that began the session can be newer than any render. A device the
// store already holds locked keeps the reason it was locked for. v19.0.0 phase
// 9: the lock goes in the sign-in log as the device's doing, with its reason.
export function lockIfDue(ctx) {
  const lock = pinState().lock;
  if (lock.locked) return null;
  const due = dueLock(Object.assign({}, ctx, { sessionStart: lock.since }));
  if (due) {
    lockNow(due);
    logSession("lock", { reason: due });
  }
  return due;
}

export function useLockTriggers({ on, online, policy, split, shiftsOn }) {
  const lastUse = useRef(0);

  // Use, from mount or the unlock. Kept apart from the asking below, so a
  // policy that changes re-arms the question without counting as use.
  useEffect(function () {
    if (!on) return undefined;
    lastUse.current = Date.now();
    return listenForUse(window, function () { lastUse.current = Date.now(); });
  }, [on]);

  useEffect(function () {
    if (!on) return undefined;
    return askEvery(window, document, LOCK_TICK_MS, function () {
      lockIfDue({
        now: Date.now(),
        lastInputAt: lastUse.current,
        online: online,
        policy: policy,
        hoursOf: hoursFor,
        shifts: { split: split, enabled: shiftsOn },
      });
    });
  }, [on, online, policy, split, shiftsOn]);
}
