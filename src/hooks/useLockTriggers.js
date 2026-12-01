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
// A use counts for every page of the app on this device (v19.0.0 /code-review):
// they share one lock, so it is written to storage too (`writePinUse`) and read
// from there each time this asks. Before, the page nobody was touching locked
// the device under the one in use.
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
// A tablet waking up is offline for a moment, so the lock that was due came
// seconds after the app was on screen. Shown again offline with a lock due, the
// app is covered while it reconnects, for five seconds at most (lib/lock-hold.js),
// and then the lock comes, or the app is there as it was. A tap on that cover is
// not use, or it would put off the very lock it stands in for.
//
// The parts are plain functions taking the window and the document, so
// `tests/lock-triggers.test.js` drives them with fakes and a fake clock.

import { useEffect, useRef } from "react";
import { dueLock } from "../lib/session-lock";
import { pinState, lockNow, readPinUse, writePinUse } from "../lib/pin-store";
import { logSession } from "../lib/session-log";
import { holdUp, raiseHold, dropHold } from "../lib/lock-hold";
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

// Ask `check` now, every `ms`, and whenever the page is shown again, which is
// the one it is told (`check(true)`). → a function that stops asking.
export function askEvery(win, doc, ms, check) {
  function shown() { if (doc.visibilityState === "visible") check(true); }
  function ask() { check(false); }
  ask();
  const timer = win.setInterval(ask, ms);
  doc.addEventListener("visibilitychange", shown);
  return function () {
    win.clearInterval(timer);
    doc.removeEventListener("visibilitychange", shown);
  };
}

// The question with what the device's storage says as it is asked, never from a
// render: the session's start (the unlock that began it can be newer than any
// render), and the last use of any of the device's pages.
function asked(ctx, lock) {
  return Object.assign({}, ctx, { sessionStart: lock.since, sharedInputAt: readPinUse() });
}

// Lock the device if a lock is due. → what `dueLock` answered, or null. A
// device the store already holds locked keeps the reason it was locked for.
// v19.0.0 phase 9: the lock goes in the sign-in log as the device's doing, with
// its reason.
export function lockIfDue(ctx) {
  const lock = pinState().lock;
  if (lock.locked) return null;
  const due = dueLock(asked(ctx, lock));
  if (due) {
    lockNow(due);
    logSession("lock", { reason: due });
  }
  return due;
}

// Would a lock be due if the connection were back? Offline only: online,
// `lockIfDue` has just answered it.
export function dueOnReconnect(ctx) {
  const lock = pinState().lock;
  if (ctx.online !== false || lock.locked) return false;
  return !!dueLock(Object.assign(asked(ctx, lock), { online: true }));
}

// One asking: lock if a lock is due, else cover the app while it reconnects
// when the page has just been shown and one will be. The hold goes as soon as
// there is nothing left to wait for.
export function lockOrHold(ctx, shown) {
  if (lockIfDue(ctx) || ctx.online !== false) dropHold();
  else if (shown && dueOnReconnect(ctx)) raiseHold();
}

export function useLockTriggers({ on, online, policy, split, shiftsOn }) {
  const lastUse = useRef(0);

  // Use, from mount or the unlock. Kept apart from the asking below, so a
  // policy that changes re-arms the question without counting as use.
  useEffect(function () {
    if (!on) return undefined;
    function used() {
      lastUse.current = Date.now();
      writePinUse(lastUse.current);
    }
    used();
    const stop = listenForUse(window, function () { if (!holdUp()) used(); });
    return function () { stop(); dropHold(); };
  }, [on]);

  useEffect(function () {
    if (!on) return undefined;
    return askEvery(window, document, LOCK_TICK_MS, function (shown) {
      lockOrHold({
        now: Date.now(),
        lastInputAt: lastUse.current,
        online: online,
        policy: policy,
        hoursOf: hoursFor,
        shifts: { split: split, enabled: shiftsOn },
      }, shown);
    });
  }, [on, online, policy, split, shiftsOn]);
}
