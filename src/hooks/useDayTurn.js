// ── useDayTurn ───────────────────────────────────────────────────────────────
// The view goes on to the new day by itself (v19.3.0, #3, Patryk): `dayTurn`
// (lib/day-turn.js) decides, this asks it at every tick of the clock (`nowMins`, 15s),
// when the day on screen changes and when a window opens or closes (`busy`).
//
// The lock is not a window: a locked tablet goes on under its cover, so the morning's
// first unlock finds today. A day turned while the page was asleep is seen at the first
// tick after it wakes.
import { useEffect, useRef } from "react";
import { todayStr } from "../lib/day";
import { dayTurn, serviceDay } from "../lib/day-turn";

export function useDayTurn({ viewDate, nowMins, busy, goToDate }) {
  const day = serviceDay(todayStr(), nowMins);
  const keptRef = useRef(null);
  useEffect(() => {
    const look = dayTurn(keptRef.current || { day, left: null }, { day, viewDate, busy });
    keptRef.current = look.kept;
    if (look.go) goToDate(day);
  }, [day, viewDate, busy, goToDate]);
}
