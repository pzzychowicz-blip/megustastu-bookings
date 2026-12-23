// src/components/StatusFlow.jsx
//
// v19.2.0 (Patryk) — a Timeline block's fill changing with its status: the new colour
// flows in from the left with a soft front and STAYS, because a block is its status. One
// rule for every change, where Seated swept, Completed faded and Confirmed jumped.
//
// First in the block, under everything it draws. The block's own background is already the
// new colour, so this layer covers it with the old one and sends the new one across
// (StatusWash's band), then goes. It is seen during render, so the first frame of a change
// still shows the old colour. The overlay it replaces was mounted by an effect: the block
// was painted in the new colour, went back to the old, and only then swept (measured:
// 40ms, and 169ms with the CPU slowed four times).
//
// A change during a flow sends a second band over the first. The layer goes when the LAST
// one has crossed, so no colour comes back.

import { useState } from "react";
import { BLOCK_BG } from "../lib/constants";
import { pageHidden } from "../lib/after-frame";

const fillOf = (status) => BLOCK_BG[status] || BLOCK_BG.confirmed;

export function StatusFlow({ status, quiet = false }) {
  const [seen, setSeen] = useState({ status: status, n: 0, under: null, runs: [] });
  if (seen.status !== status) {
    const n = seen.n + 1;
    const shows = !quiet && !pageHidden();
    setSeen({
      status: status, n: n,
      under: shows ? seen.under || fillOf(seen.status) : null,
      runs: shows ? seen.runs.concat([{ n: n, color: fillOf(status) }]) : []
    });
  }
  function done(n) {
    setSeen(function (s) { return n === s.n ? { status: s.status, n: s.n, under: null, runs: [] } : s; });
  }
  if (!seen.under) return null;
  return (
    <span aria-hidden="true" className="mgt-flow" style={{ background: seen.under }}>
      {seen.runs.map(function (r) {
        return <span key={r.n} className="mgt-status-band" style={{ "--wash": r.color }} onAnimationEnd={function () { done(r.n); }} />;
      })}
    </span>
  );
}
