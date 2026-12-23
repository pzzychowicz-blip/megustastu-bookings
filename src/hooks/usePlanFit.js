// src/hooks/usePlanFit.js
// Fit height on the Plan (v19.1.0): `{ width, ink, showKey, still }`, `width` null
// where the floor takes the card's whole width as it always did. The measuring and its
// rules are useFitRoom.js, the arithmetic is planFit (lib/row-fit.js).

import { useCallback } from "react";
import { planFit } from "../lib/row-fit";
import { useFitRoom } from "./useFitRoom";

export function usePlanFit({ on, roomW, roomH, noKey, cardRef, wrapRef, keyBoxRef, keyRef, layout }) {
  const answer = useCallback(function (room, keyH, wrap) {
    return planFit({ room: room, wrapW: wrap.clientWidth, roomW: roomW, roomH: roomH, keyH: noKey ? 0 : keyH });
  }, [roomW, roomH, noKey]);
  const { fit, still } = useFitRoom({ on, answer, cardRef, boxRef: wrapRef, frameRef: wrapRef, keyBoxRef, keyRef, layout });
  return { width: fit ? fit.width : null, ink: fit ? fit.ink : 1, showKey: !noKey && (fit ? fit.showKey : true), still: still };
}
