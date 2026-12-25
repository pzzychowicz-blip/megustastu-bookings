// src/hooks/useOperatingHours.js
//
// v14.4.0: Operating-hours subsystem — the app's FIRST Firebase `settings` node,
// shared across devices (theme stays per-device in localStorage; only
// restaurant-wide config goes to Firebase — see CLAUDE.md).
//
// v15.0.0: opening hours are now PER-WEEKDAY. The node was reshaped from a flat
// `{open, close}` to `{ days: { "0":{open,close,closed}, … "6":{…} } }` (keys 0–6
// = Sun–Sat, matching Date#getUTCDay). A legacy flat value is read as
// all-7-days-uniform and migrated to the new shape on the next save (sanitizeWeek
// handles both). Each weekday can also be marked `closed`.
//
// On each snapshot the hook (a) pushes the schedule into constants.js via
// setWeekHours(), then (b) points the live ESM bindings OPEN/CLOSE/GRID_CLOSE/
// QUARTER_HOURS at the ACTIVE view-day via setActiveDayHours(viewDate). That call
// runs on every render (the hook takes viewDate) so navigating days repaints the
// timeline/forms with that day's hours — booking-logic's pure functions read
// hoursFor(date) for any OTHER date, so a booking whose date ≠ viewDate stays
// correct. setActiveDayHours mutates module bindings only (no setState), so
// calling it during render is a safe, idempotent side-effect.
//
// Write-guard mirrors usePersistence: a `loaded` ref refuses writes until the
// initial read completes. The empty-array guard doesn't apply (small object).
//
// v18.10.0: SPECIAL DAYS ride in the same node, `exceptions` beside `days`
// (lib/special-days.js): one date or a run of dates, closed or with its own
// hours. Every write carries both halves, so a weekday edit never drops a
// special day and a special day never resets a weekday; and every write drops
// the special days that ended more than 30 days ago (`pruneExceptions`). The
// snapshot hands the date index to constants.js (`setHourExceptions`), which is
// how `hoursFor(date)` follows them. SCHEMA 3 → 4 for this: an older build's
// whitelist has no `exceptions` and its next weekday edit would write them away.

import { useState, useRef, useEffect } from "react";
import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { attachRev, writeWithRev } from "../lib/revGuard";
import { setWeekHours, setActiveDayHours, setHourExceptions, markHoursRead } from "../lib/constants";
import { dbError } from "../lib/dbError";
// v18.0.0 session 8: the activity log.
import { settingsWriteEntry, specialDayEntry, hoursRestoreEntries } from "../lib/activity";
import { emitActivity } from "../lib/activitySink";
import { todayStr } from "../lib/day";
import { genId } from "../lib/booking-fields";
import { sanitizeException, sanitizeExceptions, exceptionIndex, pruneExceptions } from "../lib/special-days";
import { sanitizeDay, sanitizeWeek } from "../lib/operating-hours";

// Make `next` the hours everywhere: the ref the savers read, the module schedule
// and special-day index that hoursFor reads, and the state that repaints.
// Module scope (it reads only what it is handed), so the listener's effect can
// call it with no dependency to list.
function applyHours(next, hoursRef, setHours){
  hoursRef.current = next;
  setWeekHours(next.week);
  setHourExceptions(exceptionIndex(next.exceptions));
  setHours(next);
}

export function useOperatingHours(viewDate){
  // Seed from the defaults (all days 13/22, open) until Firebase responds.
  // v18.10.0: the week and the special days are ONE state, so a change to
  // either is one new object — App hands it to the memoised views as `hoursSig`.
  const [hours, setHours] = useState(() => ({ week: sanitizeWeek(null), exceptions: {} }));
  // The latest of both, read by the savers: two edits in one render must build
  // on each other, not on the same stale state.
  const hoursRef = useRef(hours);
  const loaded = useRef(false);
  // v16.0.0: revision-CAS ref (lib/revGuard.js) — a stale device's overwrite is
  // rejected server-side; the rollback echo restores state via onValue.
  const revRef = useRef(0);
  useEffect(function(){ return attachRev("settings/operatingHours", revRef); }, []);

  useEffect(function(){
    const unsub = onValue(ref(db, "settings/operatingHours"), function(snap){
      const val = snap.val();
      if(val && typeof val === "object"){
        applyHours({ week: sanitizeWeek(val), exceptions: sanitizeExceptions(val.exceptions) }, hoursRef, setHours);
      }
      // Node absent (first run): keep the default week already applied at import.
      loaded.current = true;
      markHoursRead(); // v19.2.1: from here what the app writes by itself may go by them
    },dbError("settings/operatingHours"));
    return unsub;
  }, []);

  // Apply the ACTIVE view-day's hours to the live bindings on every render so the
  // timeline/forms (which read OPEN/CLOSE at render time) repaint when viewDate
  // changes. Module-side-effect only — no setState — so it's safe in render.
  setActiveDayHours(viewDate || todayStr());

  // The one writer. `entry` builds the activity line from the state before and
  // after (one entry, or a list of them); the default is the key diff of the
  // weekdays.
  function persist(nextWeek, nextEx, entry){
    if(!loaded.current){
      console.warn("[SAFE] Refused to write operatingHours — initial read has not completed yet.");
      return false;
    }
    const prev = hoursRef.current;
    const exceptions = pruneExceptions(nextEx, todayStr());
    applyHours({ week: nextWeek, exceptions }, hoursRef, setHours);
    setActiveDayHours(viewDate || todayStr());
    // `prev` is wrapped to match the SHAPE that is written (`{ days }`), not the
    // state it comes from. Diffing `weekHours` against `{ days: next }` would
    // report every one of the seven day keys as changed on every edit, which is
    // a log entry that is technically produced and tells you nothing.
    writeWithRev("settings/operatingHours", { days: nextWeek, exceptions }, revRef, undefined, function () {
      const e = entry ? entry(prev) : settingsWriteEntry("settings/operatingHours", { days: prev.week }, { days: nextWeek });
      const list = [].concat(e || []);
      if (list.length) emitActivity(list);
    });
    // v18.20.0: the hours as stored, in the state's shape, for Settings' Undo
    // (false above: a refused save records nothing). Callers that only ask
    // whether it went out (SpecialDayModal's `!== false`) read it as truthy.
    return { week: nextWeek, exceptions };
  }

  // Persist one day (partial patch merged onto the current day). Writes the whole
  // {days} object so the node always carries the new shape.
  function saveDayHours(weekdayKey, patch){
    const cur = hoursRef.current;
    const k = Number(weekdayKey);
    const next = { ...cur.week };
    next[k] = sanitizeDay({ ...cur.week[k], ...(patch || {}) });
    return persist(next, cur.exceptions);
  }

  // "Copy to all days" — set every weekday to one day's full config.
  function saveAllDays(dayConfig){
    const clean = sanitizeDay(dayConfig);
    const next = {};
    for(let i = 0; i < 7; i++) next[i] = { ...clean };
    return persist(next, hoursRef.current.exceptions);
  }

  // v18.10.0: add (id null) or replace one special day. The caller has asked
  // `specialDayRefusal` and the person has seen the bookings it leaves outside
  // the hours. Returns whether the write was dispatched.
  function saveException(id, draft){
    const ex = sanitizeException(draft);
    if(!ex) return false;
    const cur = hoursRef.current;
    const key = id || genId();
    const had = cur.exceptions[key];
    return persist(cur.week, { ...cur.exceptions, [key]: ex }, function () { return specialDayEntry(had ? "changed" : "added", ex); });
  }

  function removeException(id){
    const cur = hoursRef.current;
    const had = cur.exceptions[id];
    if(!had) return false;
    const next = { ...cur.exceptions };
    delete next[id];
    return persist(cur.week, next, function () { return specialDayEntry("removed", had); });
  }

  // v18.20.0: Settings' Undo puts the whole node back, week and special days,
  // through the one writer (its guard, rev CAS and activity entry). The entry
  // names each special day it brings back or takes away (`hoursRestoreEntries`,
  // /code-review: with the default, the weekday diff, an Undo of a special day
  // logged nothing).
  function restoreHours(v){
    if(!v || !v.week) return false;
    const ex = pruneExceptions(v.exceptions || {}, todayStr());
    return persist(v.week, ex, function (prev) { return hoursRestoreEntries(prev, { week: v.week, exceptions: ex }); });
  }

  return { weekHours: hours.week, exceptions: hours.exceptions, hoursSig: hours, saveDayHours, saveAllDays, saveException, removeException, restoreHours };
}
