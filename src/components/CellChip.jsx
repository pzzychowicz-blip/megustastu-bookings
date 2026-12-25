// src/components/CellChip.jsx
//
// ── CellChip — v18.16.0: a table and a time, said the same way everywhere ────
// The label an empty cell wears when it offers a booking, and the one a block
// carries while it is dragged to another time: the table's own badge (the label
// column's, zone colour and all) and the time on the ruler's hour pill. Both are
// the things they name, drawn as they are drawn where they live, so nothing new
// has to be learnt. No drawn "table" mark: the badge is the table's mark in this
// view, and Icons.jsx's rule is to reuse a mark that already means the thing.
//
// On the ruler's opaque surface, because the chip floats over whatever is beside
// its cell: a neighbouring block, the indoor tint, the lit cell itself. The badge
// is 0.8 alpha and the hour pill 0.9, so without a ground of their own their
// contrast would be a function of the neighbour (tests/contrast.test.js measures
// them on this surface).

import { TBL, R, FW } from "../lib/constants";
import { isIn } from "../lib/booking-logic";
import { HOUR_PILL } from "../lib/timeline-look";

export function CellChip({ tableId, time, sz }) {
  const tone = isIn(tableId) ? TBL.ind : TBL.out;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0,
      padding: 2, borderRadius: R.pill, whiteSpace: "nowrap",
      background: "var(--tl-ruler-bg)", boxShadow: "var(--shadow-flat)"
    }}>
      <span style={{
        minWidth: 20, padding: "2px 4px", borderRadius: R.pill, boxSizing: "border-box",
        textAlign: "center", fontSize: sz.time, fontWeight: FW.semi,
        fontVariantNumeric: "tabular-nums",
        background: tone.bg, color: tone.text, border: "1px solid " + tone.border
      }}>{tableId}</span>
      <span style={{ ...HOUR_PILL, fontSize: sz.time, boxShadow: "none" }}>{time}</span>
    </span>
  );
}
