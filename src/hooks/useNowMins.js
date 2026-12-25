// src/hooks/useNowMins.js
//
// Phase D3 (v14.1.10): Real-time clock tick extracted from BookingApp.
// Owns the wall-clock minute-of-day value (0..1439) and the 15s setInterval
// that updates it, and (v19.3.0) the day those minutes are counted in.
//
// Hook signature:
//   const { nowMins, today } = useNowMins();
//
// **The two are one reading of the clock.** App asked `todayStr()` beside minutes up to
// 15s old, so a render in the first seconds after midnight had today's date with 23:59:
// with a close at 01:00 every seated party was completed there and then, and the view
// went on to tomorrow and back. Whatever puts a booking's date and `nowMins` together
// takes both from here.
//
// Why 15s: the smallest unit consumers care about is one minute (seated-
// duration math is minute-resolution). Ticking every 15s detects a minute
// boundary within at most 15s of crossing it, without four renders per
// minute. Reminders need a tighter cadence than nowMins for snooze-expiry;
// that's handled by the 30s tick inside useReminders.
//
// Why the setter isn't exposed: nothing outside the tick effect writes to
// it. There is no test-clock or fast-forward facility in the app; staff
// use the system clock. Keeping the setter internal makes that explicit.

import { useState, useEffect } from "react";
// v18.15.0: minutes since the RESTAURANT's midnight (`nowMinutes`, lib/day.js),
// not the device's, so a phone in another zone draws the same now-line.
import { nowMinutes, onTimeZoneChange, todayStr } from "../lib/day";

function readClock(){
  const at=Date.now();
  return { today: todayStr(at), nowMins: nowMinutes(at) };
}

export function useNowMins(){
  const [clock, setClock] = useState(readClock);
  useEffect(function(){
    const tick=function(){
      setClock(function(was){
        const now=readClock();
        return now.nowMins===was.nowMins&&now.today===was.today?was:now;
      });
    };
    const t=setInterval(tick,15000);
    // v18.15.0: an admin changing the restaurant's zone moves "now" at once,
    // not on the next tick.
    const off=onTimeZoneChange(tick);
    return function(){clearInterval(t);off();};
  },[]);
  return clock;
}
