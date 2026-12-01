// src/lib/pin-status.js
//
// v19.0.0 follow-up — what the status line of a PIN screen says (PinStatus.jsx:
// the lock screen and the approval dialog). Pure, and a file of its own for the
// startup bundle: `lock-screen.js` and `pin.js` are in the entry, while these
// two are read only by the two lazy screens.
import { pausedText } from "./pin.js";
import { optionText } from "./lock-screen.js";

// Did this answer of `unlockAs`, `checkAs` or `approveAs` start a pause, or meet
// one running? Its sentence is then HEARD and not drawn: the line below counts
// the pause down, and a sentence beside it that does not would soon name another
// time.
export function isPause(r) {
  if (!r) return false;
  return r.error === "paused" || (r.error === "wrong" && !!r.result && r.result.pausedUntil > 0);
}

// The line while this person's PIN cannot be typed: `opt` is `unlockOption`'s
// answer, `fails` their wrong tries in a row, `offlineText` who can, offline.
// A `tone` is a state that ends by itself and outranks an older refusal; with no
// PIN (cleared, or never set) there is none, so the refusal that says why stays.
export function blockedLine(opt, fails, offlineText) {
  switch (opt && opt.why) {
    case "paused": return { line: pausedText(opt.left, fails), tone: "danger", counting: true };
    case "offline": return { line: offlineText, tone: "offline", counting: false };
    default: return { line: optionText(opt), tone: null, counting: false };
  }
}
