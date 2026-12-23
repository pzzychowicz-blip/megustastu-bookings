// src/hooks/useStatusBeat.js
//
// v19.2.0 (Patryk) — the clock of "colour first, then move" (lib/status-beat.js). Give it
// the day's list; it answers Map(id → the booking as it was) for STATUS_BEAT after a
// status changed, then NOT_HELD again, and the caller draws the new shape.
//
// The diff runs DURING render, in state (useEnterLeave's reason): decided in an effect,
// the new shape would be painted once before the old one came back, which is the flicker
// this version removes from the Timeline.
//
//   list      the day's bookings. A STABLE identity between two runs of one render (a memo),
//             or the update below never settles.
//   resetKey  a replacement of the list (the viewed date), which holds nobody.
//   quiet     a change nobody watched: the caller's catch-up window. So is one on a hidden
//             page. With motion reduced there is nothing to wait for either.

import { useEffect, useState } from "react";
import { NOT_HELD, STATUS_BEAT, heldAfter } from "../lib/status-beat";
import { afterFrame, pageHidden } from "../lib/after-frame";
import { reduceMotionOn } from "../lib/reduce-motion";

export function useStatusBeat(list, resetKey, quiet) {
  const [seen, setSeen] = useState({ list: list, key: resetKey, held: NOT_HELD });
  if (seen.list !== list || seen.key !== resetKey) {
    const still = seen.key !== resetKey || quiet || pageHidden() || reduceMotionOn();
    setSeen({ list: list, key: resetKey, held: still ? NOT_HELD : heldAfter(seen.held, seen.list, list) });
  }
  const held = seen.held;
  useEffect(function () {
    if (!held.size) return undefined;
    return afterFrame(function () {
      setSeen(function (s) { return s.held === held ? { list: s.list, key: s.key, held: NOT_HELD } : s; });
    }, STATUS_BEAT);
  }, [held]);
  return held;
}
