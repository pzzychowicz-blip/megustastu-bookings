// src/hooks/useReshuffleSuggest.js
//
// v19.0.1 phase 1 — "Tables could be reshuffled": whether the notice and the
// Reshuffle button's orange are offered for the viewed day. Until v19.0.0 App
// asked `checkInefficent` in a memo, and that check saw only the day's unlocked
// parties, so the notice could be offered for a Reshuffle that then moved
// nobody ("No tables needed moving."). Now two halves, after the paint:
//
//   1. `checkInefficent(bookings, date, blocks)`, the cheap one (a `findBest`
//      per unlocked placed party), against what the optimiser works around;
//   2. only when it fires, `reshuffleFrees`, Reshuffle's own plain pass, which
//      must leave the day on fewer tables with nobody more left out.
//
//   const suggest = useReshuffleSuggest({ bookings, viewDate, tableBlocks, layout, turnBuffer, enabled });
//
// `enabled` is App's other conditions (the Settings switch, today or later, a
// day the Optimiser owns), so a day that cannot show the notice runs nothing.
//
// It runs through `useDeferredCompute` (one optimiser pass can take 500 ms:
// src/CLAUDE.md, "Availability scans in render"), which answers null while it
// recomputes. Read raw, the notice and the orange would vanish and come back
// around every save, so **the last answer is held for the same date** until
// the new one lands; another date starts from no suggestion.
//
// The clock is read at compute time (live durations, `todayStr()`), not taken
// as a dependency: App's 15-second tick would recompute four times a minute,
// and a seated party running over is picked up by the next booking change.
// `layout` is a dependency because the combos and priorities are live bindings
// the passes read (`setLayout`), and `turnBuffer` (App's scalar) for the same
// reason: both passes pad every end with the `TURN_BUFFER` binding (`bookEnd`,
// `applyOpt`), so a buffer switched on in Settings changes the answer with no
// booking changing (v19.0.1 /code-review: the orange stood until the next save).

import { useState } from "react";
import { useDeferredCompute } from "./useDeferredCompute";
import { checkInefficent } from "../lib/booking-logic";
import { reshuffleFrees } from "../lib/manual-assign";
import { todayStr, nowMinutes } from "../lib/day";

export function useReshuffleSuggest({ bookings, viewDate, tableBlocks, layout, turnBuffer, enabled }) {
  const r = useDeferredCompute(function () {
    if (!enabled || !bookings.length) return false;
    if (!checkInefficent(bookings, viewDate, tableBlocks)) return false;
    return reshuffleFrees({ bookings: bookings, viewDate: viewDate, tableBlocks: tableBlocks, today: todayStr(), nowMins: nowMinutes() });
  }, [bookings, viewDate, tableBlocks, layout, turnBuffer, enabled]);
  // The held answer: state adjusted during render (React's derived-state
  // pattern), so the landing answer and the held one never disagree for a frame.
  const [held, setHeld] = useState({ date: null, value: false });
  if (!r.pending && (held.date !== viewDate || held.value !== r.value)) setHeld({ date: viewDate, value: r.value === true });
  if (!enabled) return false;
  if (!r.pending) return r.value === true;
  return held.date === viewDate ? held.value : false;
}
