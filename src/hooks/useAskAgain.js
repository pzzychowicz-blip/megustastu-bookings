// src/hooks/useAskAgain.js
// v19.1.0 (Patryk): a button that asks the server again has to show it. "Reload"
// on "Couldn't load bookings" restarted the page, and "Reconnect now" kicked the
// socket, and neither changed anything on screen, so a press that was working
// looked like a press that was lost.
//
// `useAskAgain({ answered, refused, ms })` → `{ state, start }`:
//   state   — null (nothing asked, or it was answered) | "asking" | "failed"
//   start   — start(fn): run `fn` and count as asking; a press while asking does
//             nothing, since the first one is still on its way
//   answered — true once what was asked for is here: ends it, whoever answered
//   refused  — true when the server said no: there is nothing to wait out
//   ms       — how long an answer may take before the press counts as failed
//
// `answered` and `refused` are adjusted during render rather than in an effect,
// so no frame is drawn saying "Reloading…" over bookings that have arrived.
import { useEffect, useState } from "react";

// How long "Reloading bookings…" and "Reconnecting…" may stand. Under the first
// load's 15s watchdog (LOAD_TIMEOUT_MS): somebody pressed this one and is waiting.
export const ASK_MS = 10000;

// What a press stands at once these are known: answered ends it, a refusal fails it.
export function askAfter(state, answered, refused) {
  if (answered) return null;
  return refused && state === "asking" ? "failed" : state;
}

export function useAskAgain({ answered, refused = false, ms = ASK_MS }) {
  const [state, setState] = useState(null);
  const now = askAfter(state, answered, refused);
  if (now !== state) setState(now);

  useEffect(function () {
    if (state !== "asking") return;
    const t = setTimeout(function () { setState("failed"); }, ms);
    return function () { clearTimeout(t); };
  }, [state, ms]);

  function start(fn) {
    if (state === "asking" || answered) return;
    setState("asking");
    fn();
  }
  return { state: now, start };
}
