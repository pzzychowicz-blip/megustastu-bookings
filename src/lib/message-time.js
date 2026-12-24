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

// How long a sentence stays that nobody expected and that is not said again: a refusal, an
// approval, a drop's answer. They all left after 3.5s, and the longest has 17 words.
// Patryk's numbers, 2026-12-24: 3.5s up to seven words, half a second for each word after
// that, ten seconds at most. A dash or an arrow standing by itself is not a word.
export function readingMs(text) {
  const words = String(text == null ? "" : text).split(/\s+/).filter(function (w) { return /[\p{L}\p{N}]/u.test(w); }).length;
  return Math.min(10000, 3500 + Math.max(0, words - 7) * 500);
}

// A count that can stand still: `hold` stops it, `run` goes on from where it stood, `stop`
// calls it off. For the Undo pill, whose seconds are seconds on the screen (useUndoPill).
export function countdown(ms, done) {
  let left = ms, from = 0, timer = null, over = false;
  const count = {
    run() {
      if (over || timer !== null) return;
      from = Date.now();
      timer = setTimeout(function () { over = true; done(); }, left);
    },
    hold() {
      if (over || timer === null) return;
      clearTimeout(timer);
      timer = null;
      left -= Date.now() - from;
    },
    stop() { over = true; clearTimeout(timer); },
  };
  count.run();
  return count;
}

// Is a refusal (App's `permMsg`) drawn over StatusToasts' slot? Its layer is, but not for one
// over a phone's sheet (`low`), nor for an approval (`good`), seen only over a dialog.
export function refusalOver(msg) {
  return !!(msg && msg.show && !msg.good && !msg.low);
}

// Does a message stand in the Undo pill's place? The ones that leave by themselves and rank
// above it in that slot. A device catching up with the server (loading, syncing) covers it too
// and is left out on purpose: that can take minutes, and Undo puts back what the bookings were
// when it was armed.
export function coversUndo({ refusal, reconnected, syncFix, waitAdded, dragMsg, reshuffled }) {
  return !!(refusal || reconnected || syncFix || waitAdded || dragMsg || reshuffled === "unmoved");
}
