// src/hooks/useStatusFlow.js
//
// v19.2.0 (Patryk) — a Timeline block's fill changing with its status (StatusFlow.jsx draws
// it). Answers {from, to, n} while the new colour is crossing, then null: for as long as it
// is not null the block's own background is `transparent`, because every block fill is 85%
// opaque and two of them, one over the other, are a shade denser than one.
//
// The change is seen DURING render, in state (useEnterLeave's reason), so the first frame
// of it still shows the old colour. The overlay this replaces was mounted by an effect: the
// block was painted in the new colour, went back to the old, and only then swept (measured:
// 40ms of it, and 169ms with the CPU slowed four times).
//
// `quiet` is a change nobody watched (the catch-up); so is one on a hidden page. With motion
// reduced there is no crossing: the system's setting gives the block's own background its
// short fade (index.css), which a fill coming back from `transparent` would have run too.

import { useState } from "react";
import { pageHidden } from "../lib/after-frame";
import { reduceMotionOn } from "../lib/reduce-motion";

export function useStatusFlow(status, quiet) {
  const [seen, setSeen] = useState({ status: status, n: 0, flow: null });
  if (seen.status !== status) {
    const n = seen.n + 1;
    setSeen({ status: status, n: n, flow: quiet || pageHidden() || reduceMotionOn() ? null : { from: seen.status, to: status, n: n } });
  }
  // A band that was replaced mid-way has gone without an end, so only the last one asks.
  function done() { setSeen(function (s) { return { status: s.status, n: s.n, flow: null }; }); }
  return [seen.flow, done];
}
