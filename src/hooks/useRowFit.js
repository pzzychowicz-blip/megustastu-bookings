// src/hooks/useRowFit.js
// Fit height on the Timeline (v19.1.0): `{ rowH, showKey, still }`. The measuring and
// its rules are useFitRoom.js, the arithmetic is rowFit (lib/row-fit.js).

import { useCallback } from "react";
import { rowFit } from "../lib/row-fit";
import { useFitRoom } from "./useFitRoom";

export function useRowFit({ on, rows, gap, base, min, cardRef, rowsRef, gridRef, keyBoxRef, keyRef, layout }) {
  const answer = useCallback(function (room, keyH) {
    return rowFit({ room: room == null ? null : room - gap, rows: rows, base: base, min: min, keyH: keyH });
  }, [rows, gap, base, min]);
  const { fit, still } = useFitRoom({ on, answer, cardRef, boxRef: rowsRef, frameRef: gridRef, keyBoxRef, keyRef, layout });
  return { rowH: fit ? fit.rowH : base, showKey: fit ? fit.showKey : true, still: still };
}
