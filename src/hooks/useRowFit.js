// src/hooks/useRowFit.js
// Fit height on the Timeline (v19.1.0): `{ rowH, showKey, still }`. The measuring and
// its rules are useFitRoom.js, the arithmetic is rowFit (lib/row-fit.js).
// `hand` is a height somebody set (or is dragging): it is drawn in the render that has
// it, with or without the fit, and never waits for the room to settle.

import { useCallback } from "react";
import { rowFit } from "../lib/row-fit";
import { useFitRoom } from "./useFitRoom";

export function useRowFit({ on, rows, gap, base, min, hand, noKey, cardRef, rowsRef, gridRef, keyBoxRef, keyRef, layout }) {
  const answer = useCallback(function (room, keyH) {
    return rowFit({ room: room == null ? null : room - gap, rows: rows, base: base, min: min, keyH: noKey ? 0 : keyH, hand: hand });
  }, [rows, gap, base, min, hand, noKey]);
  const { fit, still } = useFitRoom({ on, answer, cardRef, boxRef: rowsRef, frameRef: gridRef, keyBoxRef, keyRef, layout });
  return { rowH: hand != null ? hand : fit ? fit.rowH : base, showKey: !noKey && (fit ? fit.showKey : true), still: still };
}
