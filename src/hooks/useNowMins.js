// src/hooks/useNowMins.js
//
// Phase D3 (v14.1.10): Real-time clock tick extracted from BookingApp.
// Owns the wall-clock minute-of-day value (0..1439) and the 15s setInterval
// that updates it, and (v19.2.1) the day those minutes are counted in. It also reads the
// clock the moment the app is looked at again.
//
// Hook signature:
//   const { nowMins, today } = useNowMins();
//
// **The two are one reading of the clock.** App asked `todayStr()` beside minutes up to
// 15s old. In the first seconds after midnight that was the new day's date with 23:59, and
// on a night that closes at 01:00 every seated party was completed there and then. A device
// asleep since after closing did the same to the next day's, when it was woken in service.
// Whatever puts a booking's date and `nowMins` together takes both from here.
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
    // v19.2.1: a device's sleep stops the 15s too, so a tablet woken at 13:50 went on with
    // the 13:05 it had slept at until the next tick, and a party seated meanwhile was
    // written at 13:05. Declared above `usePersistence`, so on the same wake this listener
    // runs before the one that fetches the day again.
    window.addEventListener("focus",tick);
    window.addEventListener("pageshow",tick);
    document.addEventListener("visibilitychange",tick);
    // v18.15.0: an admin changing the restaurant's zone moves "now" at once,
    // not on the next tick.
    const off=onTimeZoneChange(tick);
    return function(){
      clearInterval(t);
      window.removeEventListener("focus",tick);
      window.removeEventListener("pageshow",tick);
      document.removeEventListener("visibilitychange",tick);
      off();
    };
  },[]);
  return clock;
}
