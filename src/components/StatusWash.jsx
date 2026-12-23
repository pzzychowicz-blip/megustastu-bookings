// src/components/StatusWash.jsx
//
// v19.2.0 (Patryk) — the colour that passes behind a List card and the booking form's
// Status section when the status changes. The new status's colour flows in from the left
// behind the text with a soft front, covers the box, then dissolves. It replaces the
// v15.8.0 wipe, which put the whole box at half strength in one frame and cut it away
// along a hard edge, half of it gone in the first 157 of its 760ms.
//
// The parent is `position: relative` and draws its content above z-index 0. `color` is
// the colour of `status`. `quiet` is a change nobody watched (the catch-up after a
// reconnect): it shows no wash, and neither does one that lands on a hidden page.
//
// The change is seen DURING render, in state (useEnterLeave's shape), so the wash is in
// the same commit as the new status. The wipe was mounted by an effect, one render of
// the whole list later. A change during a wash starts a second one over the first, which
// goes on fading, so nothing jumps back. Each leaves at its own `animationend`: no timer
// to keep in step with the stylesheet.

import { useState } from "react";
import { pageHidden } from "../lib/after-frame";

export function StatusWash({ status, color, quiet = false }) {
  const [seen, setSeen] = useState({ status: status, n: 0, runs: [] });
  if (seen.status !== status) {
    const n = seen.n + 1;
    const shows = !quiet && !pageHidden();
    setSeen({ status: status, n: n, runs: shows ? seen.runs.concat([{ n: n, color: color }]) : [] });
  }
  function done(n) {
    setSeen(function (s) { return { ...s, runs: s.runs.filter(function (r) { return r.n !== n; }) }; });
  }
  return seen.runs.map(function (r) {
    return (
      <span key={r.n} aria-hidden="true" className="mgt-wash" style={{ "--wash": r.color }}
        onAnimationEnd={function (e) { if (e.target === e.currentTarget) done(r.n); }}>
        <span className="mgt-status-band" />
      </span>
    );
  });
}
