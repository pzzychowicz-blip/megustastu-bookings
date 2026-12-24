// src/lib/message-time.js — v19.3.0
//
// How long a message that leaves by itself stays on the screen.

// Take it down after `ms`, counted from NOW: a message that comes while the one before is
// still up starts the count again. Without that the first one's timer ran on and took the
// second away with it: "Booking saved." twice, 2.8s apart, and the second stood 350ms
// (measured, scan of 2026-12-24). `timer` is a ref, one for each message's place.
export function restart(timer, hide, ms) {
  clearTimeout(timer.current);
  timer.current = setTimeout(hide, ms);
}
