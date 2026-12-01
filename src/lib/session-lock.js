// src/lib/session-lock.js
//
// v19.0.0 phase 1 — WHEN a PIN device locks by itself, and what the lock
// screen says about why. Phase 5 added the synced policy's shape
// (`sanitizePinLock`) and what Settings calls each part of it; the hook that
// asks `dueLock` is `hooks/useLockTriggers.js`.
//
// A PIN device (PIN login, v19.0.0) shows the lock screen until somebody
// unlocks with their PIN, and goes back to it on its own at the moments Patryk
// chose (2026-11-28), each behind its own switch in Settings → Admin:
//   - idle: nobody has touched the screen for `idleMins` (default 10);
//   - opening, the Afternoon/Evening split, closing: the day's own hours, so a
//     special day and a closed day count (`hoursFor(date)`), and the split only
//     while the shifts are on and the split falls inside that day's hours (the
//     Summary's `splitInWindow`, the same three comparisons);
//   - the end of the day: `endOfDayHour` (0–6, default 4) on the NEXT calendar
//     day, so a day that closes after midnight is still that day;
//   - app start, which is not a moment and is the caller's (it is asked once,
//     at boot).
//
// ── How a moment locks ───────────────────────────────────────────────────────
// A moment locks a session that started BEFORE it, once, and only after a
// minute with no input (`LOCK_GRACE_MS`, fixed): somebody in the middle of a
// booking at 17:00 finishes it, and the lock comes with their first pause. A
// person who unlocks after the moment has a session that started after it, so
// the moment no longer counts: that is what "once" means, with no record of
// which moments have fired.
//
// While the device is OFFLINE no automatic lock fires (Patryk: an outage must
// not lock out everybody but the last person, who is the only one the tablet
// can switch to without the network). Nothing is lost by waiting: the same
// question asked on reconnect finds the idle time and the moment still there.
//
// ── Pure ─────────────────────────────────────────────────────────────────────
// No clock, no Firebase, no live binding: the caller hands in `now`, the
// person's last input, the session's start, `hoursOf` (App passes the real
// `hoursFor`) and the day shifts. The instants come from `day.js`, so a moment
// is the RESTAURANT's wall clock whatever the tablet's zone, and a clock change
// is handled there.

import { wallToInstant, addDays, todayStr } from "./day.js";
import { countLabel } from "./booking-logic.js";
import { hourLabel } from "./time-grid.js";

// The minute of no input a shift-change lock waits for. Fixed (Patryk).
export const LOCK_GRACE_MS = 60 * 1000;

// What the synced policy (`settings/admin.pinLock`) holds before an
// admin changes it: every switch on, idle after 10 minutes, the end of the day
// at 04:00 (Patryk), which is after the latest close the hours allow (25, i.e.
// 01:00), so it can never land in service.
export const IDLE_MINS_MIN = 1;
export const IDLE_MINS_MAX = 60;
export const END_OF_DAY_MIN = 0;
export const END_OF_DAY_MAX = 6;
export const PIN_LOCK_DEFAULTS = Object.freeze({
  idleOn: true,
  idleMins: 10,
  atOpen: true,
  atSplit: true,
  atClose: true,
  atEndOfDay: true,
  endOfDayHour: 4,
  onAppStart: true,
});

// ── The synced policy (phase 5) ──────────────────────────────────────────────
// `settings/admin.pinLock`, as `useRoles`' `sanitizeAdminSettings` reads it and
// this device's mirror keeps it (`pin-store.js`, `mgt-pin-policy`, read at boot
// for the app-start lock). A switch is off only when it says `false`: absent or
// junk reads as ON, which is both the default and the safe side for a lock. A
// number is rounded and held to its range, and anything that is not a number
// reads as its default, never its floor: `clampStep` turns null into the
// minimum, which for the idle lock is a tablet that locks every minute.
function wholeIn(v, min, max, def) {
  if (typeof v !== "number" || !Number.isFinite(v)) return def;
  return Math.min(max, Math.max(min, Math.round(v)));
}
export function sanitizePinLock(v) {
  const s = v && typeof v === "object" && !Array.isArray(v) ? v : {};
  return {
    idleOn: s.idleOn !== false,
    idleMins: wholeIn(s.idleMins, IDLE_MINS_MIN, IDLE_MINS_MAX, PIN_LOCK_DEFAULTS.idleMins),
    atOpen: s.atOpen !== false,
    atSplit: s.atSplit !== false,
    atClose: s.atClose !== false,
    atEndOfDay: s.atEndOfDay !== false,
    endOfDayHour: wholeIn(s.endOfDayHour, END_OF_DAY_MIN, END_OF_DAY_MAX, PIN_LOCK_DEFAULTS.endOfDayHour),
    onAppStart: s.onAppStart !== false,
  };
}

// What Settings calls each part of the policy: the switch's name, or the list
// beside it. It is also what Settings' Undo says ("Lock at closing switched
// off", `settings-undo-labels.js`), so the two are one map and cannot drift.
export const PIN_LOCK_NAMES = Object.freeze({
  idleOn: "Lock when not in use",
  idleMins: "Time without use",
  atOpen: "Lock at opening",
  atSplit: "Lock at the shift change",
  atClose: "Lock at closing",
  atEndOfDay: "Lock at the end of the day",
  endOfDayHour: "End of the day",
  onAppStart: "Lock when the app starts",
});
// The parts that are switches (the rest are numbers).
export const PIN_LOCK_SWITCHES = Object.freeze(Object.keys(PIN_LOCK_DEFAULTS).filter(function (k) {
  return typeof PIN_LOCK_DEFAULTS[k] === "boolean";
}));

// The instant of `hour` o'clock on the service date `date` ("YYYY-MM-DD"), at
// the restaurant. `hour` may pass 24: a close at 25 is 01:00 the next day, and
// the end of the day is 24 + `endOfDayHour`.
export function momentAt(date, hour) {
  let d = date;
  let h = hour;
  while (h >= 24) { d = addDays(d, 1); h -= 24; }
  const p = d.split("-").map(Number);
  return wallToInstant(p[0], p[1], p[2], h, 0);
}

// The moments one service date holds under a policy, in the order they come:
// `[{kind, hour, date, at}]`. `hours` is `hoursFor(date)`, `shifts` the
// `{split, enabled}` of `settings/dayShifts`. A closed day keeps only its end
// of the day, which is a fact of the calendar rather than of service.
export function dayMoments(date, hours, shifts, policy) {
  const p = policy || PIN_LOCK_DEFAULTS;
  const open = !!hours && !hours.closed;
  const out = [];
  if (open && p.atOpen) out.push({ kind: "open", hour: hours.open });
  if (open && p.atSplit && shifts && shifts.enabled !== false &&
      shifts.split > hours.open && shifts.split < hours.close) {
    out.push({ kind: "split", hour: shifts.split });
  }
  if (open && p.atClose) out.push({ kind: "close", hour: hours.close });
  if (p.atEndOfDay) out.push({ kind: "endOfDay", hour: 24 + p.endOfDayHour });
  return out.map(function (m) {
    return { kind: m.kind, hour: m.hour, date: date, at: momentAt(date, m.hour) };
  });
}

// How many service dates back `lastMoment` looks, at most. A session older than
// this (idle locks off, nobody touching the tablet for a week) still finds the
// latest moment in the window, which is all the question needs: any moment
// after the session's start locks it.
const LOOKBACK_DAYS = 9;

// The latest moment `m` with `from < m.at <= to`, or null. Starts at the date
// BEFORE `from`'s, because yesterday's close (at 25) and yesterday's end of the
// day both fall on today's calendar date.
export function lastMoment(from, to, hoursOf, shifts, policy) {
  if (!(to > from)) return null;
  // A Date, not the number: a session start nobody can read is 0 (`stamp`,
  // below), and `todayStr(0)` is today, which would leave only two days to look
  // back over.
  const first = addDays(todayStr(new Date(from)), -1);
  let date = todayStr(to);
  let best = null;
  for (let i = 0; i < LOOKBACK_DAYS && date >= first; i++) {
    for (const m of dayMoments(date, hoursOf(date), shifts, policy)) {
      if (m.at > from && m.at <= to && (!best || m.at > best.at)) best = m;
    }
    date = addDays(date, -1);
  }
  return best;
}

// How far ahead of the clock a stamp may be and still be one: a clock that
// corrects itself by seconds moves behind the last press it stamped.
const AHEAD_MS = 60 * 1000;

// A stamp read back from storage may be anything, and one further ahead of the
// clock than that (the tablet's clock was set back since) says no more about
// how long ago it was than junk does: the idle time it gives is negative, so no
// lock would come until the clock caught up (v19.0.0 /code-review). Both become
// 0 (1970), which makes the lock DUE: when this cannot tell how long the tablet
// has been idle, the safe answer for a lock is to lock.
function stamp(v, now) {
  return Number.isFinite(v) && v - now <= AHEAD_MS ? v : 0;
}

// Is an automatic lock due, and why?
//   ctx = { now, lastInputAt, sharedInputAt, sessionStart, online, policy,
//           hoursOf, shifts }
// → null, or { reason: "idle", mins, dueAt } or
//   { reason: "open" | "split" | "close" | "endOfDay", hour, dueAt }.
// `lastInputAt` is the asking page's last use, `sharedInputAt` the last one any
// page of this device has written (pin-store.js): the device was last used at
// the later of the two.
// `online === false` pauses every automatic lock. When idle and a moment are
// both due, the one that came due FIRST is the reason, so the screen says what
// actually happened to a tablet that slept through both.
export function dueLock(ctx) {
  if (ctx.online === false) return null;
  const p = ctx.policy || PIN_LOCK_DEFAULTS;
  const now = Number.isFinite(ctx.now) ? ctx.now : 0;
  const start = stamp(ctx.sessionStart, now);
  // Unlocking is input (the pad's taps), so the quiet time never starts before
  // the session does, even if a stale `lastInputAt` is handed in.
  const quietSince = Math.max(stamp(ctx.lastInputAt, now), stamp(ctx.sharedInputAt, now), start);
  let best = null;
  if (p.idleOn) {
    const dueAt = quietSince + p.idleMins * 60000;
    if (now >= dueAt) best = { reason: "idle", mins: p.idleMins, dueAt: dueAt };
  }
  if (now - quietSince >= LOCK_GRACE_MS) {
    const m = lastMoment(start, now, ctx.hoursOf, ctx.shifts, p);
    if (m) {
      const dueAt = Math.max(m.at, quietSince + LOCK_GRACE_MS);
      if (!best || dueAt < best.dueAt) best = { reason: m.kind, hour: m.hour, dueAt: dueAt };
    }
  }
  return best;
}

// The lock screen's first line: why it is locked. `lock` is what `dueLock`
// returned, or `{reason: "appStart"}`, or `{reason: "manual", by: name}`. A
// heading, so no full stop.
export function lockReasonText(lock) {
  const d = lockReasonDetail(lock);
  return d ? "Locked " + d : "Locked";
}

// What follows "Locked" in that line: "after 10 minutes without use", "for
// opening, 13:00", "by Ana", or "" for a lock with no reason. v19.0.0 phase 9:
// apart, because the sign-in log says it after its own words ("locked · Bar
// tablet · after 10 minutes without use", `sessionEntry`).
export function lockReasonDetail(lock) {
  switch (lock && lock.reason) {
    case "idle": return "after " + countLabel(lock.mins, "minute", "minutes") + " without use";
    case "open": return "for opening, " + hourLabel(lock.hour);
    case "split": return "for the evening shift, " + hourLabel(lock.hour);
    case "close": return "at closing, " + hourLabel(lock.hour);
    case "endOfDay": return "at the end of the day";
    case "appStart": return "when the app started";
    case "manual": return lock.by ? "by " + lock.by : "";
    // v19.0.0 phase 11: Lock all PIN devices, pressed in Settings on some device.
    case "remote": return (lock.by ? "by " + lock.by + ", " : "") + "from Settings";
    default: return "";
  }
}
