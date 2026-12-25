// src/hooks/useUnplacedRow.js
//
// The height of the Timeline's Unplaced row, on its way (v18.3.2, O4): what its two halves
// wear, how many lanes to draw meanwhile, and whether the table rows under it are moving.
//   unplacedKey     a change of it is a replacement, not a change
//   unplacedCount   how many lanes the row holds now (`packLanes`)
//   rowH            one lane's height, a table row's
//   heldLanes       lanes to draw, the ones it is leaving among them
//   rowsMoving      TimelineView re-measures useFlip's baseline while it is true
// The rules it must keep are in src/components/CLAUDE.md, under TimelineView.jsx. (v19.3.0,
// #17: it was in TimelineView.)

import { useState, useEffect } from "react";
import { M, exitHold } from "../lib/constants";
import { unplacedHeight, UNPLACED_GAP } from "../lib/unplaced";
import { afterFrame, pageHidden } from "../lib/after-frame";

export function useUnplacedRow({ unplacedKey, unplacedCount, rowH, catchingUp }) {
  const unplacedH = unplacedHeight(unplacedCount, rowH, UNPLACED_GAP);
  // v18.3.2 (O4): the row EASES to that height, in both columns at once, so
  // the table rows below it, their labels and their blocks travel together.
  // Measured on DEV before: it mounted at full height, so the labels and row
  // lines jumped 48px in one frame; and when a booking's tables changed in the
  // same commit, useFlip read the shift as a move, so a block on 1B started
  // over 1A and slid down into its own row (−48px, −16 by 165ms, 0 at 385ms).
  // `unplacedRow` is how many lanes the row is heading for, whether it is on
  // its way there (`moving`, and `grow` while the last change made it taller)
  // and the most lanes it has drawn since it last stood still (`held`). While
  // it moves the height transitions on --t-shift from wherever it was, so
  // nothing below has moved yet when useFlip measures the commit that started
  // it, and a change that lands mid-way carries on from there: a row opened
  // and emptied again inside the 385ms closes from where it got to. (The first
  // version compared the target with the height it last SETTLED at, which
  // calls that second change "no change" and snaps the row shut.) It settles a
  // frame-timed hold after the last change (`afterFrame`, then exitHold), which
  // also re-baselines TimelineView's useFlip. A replacement goes straight to the new
  // height, as useEnterLeave treats one: a date change or the first load (the
  // same key), a catch-up nobody watched, or a change while the page is
  // hidden, which would otherwise ease on wake.
  const [unplacedRow, setUnplacedRow] = useState({ key: unplacedKey, lanes: unplacedCount, moving: false, grow: false, held: unplacedCount });
  if (unplacedRow.key !== unplacedKey || (unplacedRow.lanes !== unplacedCount && (catchingUp || pageHidden()))) {
    setUnplacedRow({ key: unplacedKey, lanes: unplacedCount, moving: false, grow: false, held: unplacedCount });
  } else if (unplacedRow.lanes !== unplacedCount) {
    setUnplacedRow({ key: unplacedKey, lanes: unplacedCount, moving: true, grow: unplacedCount > unplacedRow.lanes, held: Math.max(unplacedRow.held, unplacedCount) });
  }
  useEffect(function () {
    if (!unplacedRow.moving) return undefined;
    return afterFrame(function () {
      setUnplacedRow(function (r) { return { key: r.key, lanes: r.lanes, moving: false, grow: false, held: r.lanes }; });
    }, exitHold("shift"));
  }, [unplacedRow]);
  const unplacedEasing = unplacedRow.moving;
  // While it moves, the row keeps the lanes it is leaving: the label column
  // clips its word away instead of dropping it first, and a booking that left
  // the day from a held lane fades where it was. A held lane draws no live
  // block: a booking placed again is on its table, and useFlip carries it
  // there on the same curve as this height, so it does not move on screen.
  const heldLanes = Math.max(unplacedCount, unplacedRow.held);
  // v18.14.0 (H2): the row's height also follows the text size, and it eases with
  // the table rows beside it, which carry the same transition at all times. This
  // box needs the hold because a date change must still snap it.
  const [easedRowH, setEasedRowH] = useState(rowH);
  const sizeEasing = easedRowH !== rowH;
  useEffect(function () {
    if (!sizeEasing) return undefined;
    return afterFrame(function () { setEasedRowH(rowH); }, exitHold("shift"));
  }, [sizeEasing, rowH]);
  const unplacedBox = {
    position: "relative",
    height: unplacedH + "px",
    transition: unplacedEasing || sizeEasing ? "height " + M.shift : "none"
  };
  // The label column clips while the row eases, so "Unplaced" never draws over
  // the 1A label sliding under it. The grid column does not: clipped, a booking
  // that lost its table on 1A vanished at the commit (the box starts at 0) and
  // wiped back in where it already stood (measured on DEV), and one coming up
  // from a lower row was hidden for most of its slide. While the row GROWS its
  // blocks paint over the table rows instead, or 1A's grid lines cross the one
  // that just arrived. Not while it shrinks: the booking that left it is on a
  // table row then, and lifted, the emptying row's lines crossed it (measured).
  const unplacedLabelBox = { ...unplacedBox, overflow: unplacedEasing ? "hidden" : "visible" };
  const unplacedGridBox = { ...unplacedBox, zIndex: unplacedEasing && unplacedRow.grow ? 1 : undefined };
  // The row's edge, in both columns: its dashed line and (in the grid) its grid
  // lines, over the box less the gap. At rest that is the lanes' height; while
  // the row eases it follows the box, so the line travels with the table rows
  // and the grid lines (semi-transparent) are never drawn twice over theirs. It
  // clips, so below 1px the line is gone rather than lying on the header's edge.
  // v18.14.0 (correction 1): it carries the row's rose ground too, so the tint
  // stops on the dashed line and eases with the row, and neither column needs
  // a hold of its own.
  const unplacedEdge = {
    position: "absolute", top: 0, left: 0, right: 0,
    height: "calc(100% - " + UNPLACED_GAP + "px)",
    overflow: "hidden",
    background: "var(--tl-unplaced-bg)"
  };
  // v19.1.0: a row height that eases moves every row the same way.
  const rowsMoving = unplacedRow.moving || sizeEasing;

  return { unplacedH, heldLanes, unplacedLabelBox, unplacedGridBox, unplacedEdge, rowsMoving };
}
