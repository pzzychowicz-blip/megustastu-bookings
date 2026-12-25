// src/lib/day-turn.js
//
// ── v19.3.0 (#3, Patryk): the view goes on to the new day by itself ─────────
// The app showed the day it had been opened on until somebody changed it, reloaded or
// signed in as somebody else. A tablet on the wall gets none of those overnight, so it
// showed yesterday in the morning, and "+ New" booked for it without a word.
//
// Imports only what the startup bundle holds. `tests/day-turn.test.js`.
import { hoursFor } from "./constants.js";
import { pastCloseMins } from "./booking-logic.js";
import { addDays } from "./day.js";

// The day whose service this is. Hours may close at 24 or 25, and until then the night
// still belongs to the day it began on: at 00:20 the parties being served are yesterday's.
export function serviceDay(today, nowMins) {
  const before = addDays(today, -1);
  return !hoursFor(before).closed && pastCloseMins(before, today, nowMins) === null ? before : today;
}

// A day whose service is over, which the booking form says under its date. A year being
// typed reads "0002" and "0020" on its way, which is no day anybody means.
export function isPastDay(date, today, nowMins) {
  return typeof date === "string" && date >= "2000" && date < today && pastCloseMins(date, today, nowMins) !== null;
}

// What to do at one look at the clock. `kept` is what the last look left: `day`, the
// service day it was, and `left`, the day still on the screen from before it turned.
//   Only a view that was ON the day that turned goes along: somebody reading next Friday
// stays there, and so does somebody who went back to yesterday this morning. With a
// window open (`busy`) it waits, so no form changes its ground under anybody.
// → {kept, go}   `go`: show `day` now
export function dayTurn(kept, { day, viewDate, busy }) {
  let left = day !== kept.day && viewDate === kept.day ? viewDate : kept.left;
  if (left !== viewDate) left = null;
  const go = left !== null && left !== day && !busy;
  return { kept: { day, left: go ? null : left }, go };
}
