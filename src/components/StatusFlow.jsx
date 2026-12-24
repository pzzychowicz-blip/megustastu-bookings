// src/components/StatusFlow.jsx
//
// v19.2.0 (Patryk) — a Timeline block's fill while its status changes: the new colour flows
// in from the left with a soft front and STAYS, because a block is its status. One rule for
// every change, where Seated swept, Completed faded and Confirmed jumped.
//
// ONE band with both colours, the new at its left and the old at its right, sliding across
// a block whose own background is clear meanwhile (hooks/useStatusFlow.js, which also says
// why). First in the block, under everything it draws. `n` re-keys it, so a change during
// a flow starts the next one.

import { BLOCK_BG } from "../lib/constants";

const fillOf = (status) => BLOCK_BG[status] || BLOCK_BG.confirmed;

export function StatusFlow({ flow, onDone }) {
  if (!flow) return null;
  return (
    <span aria-hidden="true" className="mgt-flow">
      <span key={flow.n} className="mgt-flow-band" onAnimationEnd={onDone}
        style={{ "--flow-from": fillOf(flow.from), "--flow-to": fillOf(flow.to) }} />
    </span>
  );
}
