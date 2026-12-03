// src/lib/off-hours.js — v19.0.1 phase 5
//
// The strip's "Outside the hours" section: the viewed day's bookings whose
// time the day's hours refuse. Patryk (2026-12-03): a booking made before a
// special day was saved over it, or before the day's hours changed, keeps its
// time (bookings are kept, `src/CLAUDE.md`, Special days), and the Timeline
// draws a block by its start from OPEN, stretching only the grid's END
// (`extendActiveGrid`). So a 13:00 party on an 18:00 day was drawn left of the
// grid, where nobody could see it, and nothing said so.
//
//   offHoursOf(bookings, date) → [{ b, why }]
//
// WHICH bookings: the date's CONFIRMED and PENDING ones, the parties still to
// come. A seated party's time is the minute it sat down (`applySeatedShift`),
// and a finished or cancelled one has nothing left to do with the hours.
//
// WHAT counts as refused is the form's own rule, `timeRefusal`
// (lib/booking-save.js): a closed day, before opening, after the close, or after
// the last start. It is ASKED, never copied, so this list and Save cannot
// disagree about a time (`tests/off-hours.test.js` runs every quarter of a day
// against it, the way `tests/cell-offer.test.js` holds the Timeline's cells).
//
// `why` is the short phrase the row prints after the booking:
//   "closed this day" · "before opening at 18:00" · "after the last start, 21:45"
//
// ORDER: by time, then by id, so the rows keep their places between renders.
// A time that cannot be read is left out: there is no minute to ask about, and
// the form shows the booking's own error when it is opened.

import { timeRefusal } from "./booking-save.js";
import { toMins, toTime, lastStartMins } from "./booking-logic.js";
import { isReadableTime } from "./booking-fields.js";
import { hoursFor } from "./constants.js";

export function offHoursWhy(date, mins) {
  if (!timeRefusal(date, mins)) return null;
  const h = hoursFor(date);
  if (h.closed) return "closed this day";
  if (mins < h.open * 60) return "before opening at " + toTime(h.open * 60);
  return "after the last start, " + toTime(lastStartMins(h.close));
}

export function offHoursOf(bookings, date) {
  const out = [];
  (bookings || []).forEach(function (b) {
    if (!b || b.date !== date) return;
    if (b.status !== "confirmed" && b.status !== "pending") return;
    if (!isReadableTime(b.time)) return;
    const why = offHoursWhy(date, toMins(b.time));
    if (why) out.push({ b: b, why: why });
  });
  return out.sort(function (x, y) {
    return toMins(x.b.time) - toMins(y.b.time) || String(x.b.id).localeCompare(String(y.b.id));
  });
}
