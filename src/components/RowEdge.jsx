// src/components/RowEdge.jsx
// v19.1.0 (Patryk): the lower edge of the Timeline's table column, dragged to stretch
// or squeeze every row at once. The drag is SplitLayout's divider's: a press keeps
// where it took hold and changes nothing by itself, the release commits, and a
// double-click is the toolbar's middle button. − / Fit / + does the same from a keyboard.
// The finger that took hold has it until it lifts: a second one on the edge does nothing.

import { useRef, useState } from "react";
import { M, R, SP } from "../lib/constants";
import { clampRow } from "../lib/row-fit";

// How far the target reaches past the edge. Little of it goes up, or the last table's
// label could not be tapped; the rest hangs over the card's own padding.
const UP = 6;
const DOWN = 22;

// `onDrag(px)` is every whole px on the way (null when the drag ends), `onSet(px)`
// what the release keeps, `onPress` the double-click.
export function RowEdge({ rowH, rows, onDrag, onSet, onPress }) {
  const grab = useRef(null);
  const [held, setHeld] = useState(false);

  function at(e) {
    const g = grab.current;
    return clampRow(g.rowH + (e.clientY - g.y) / Math.max(1, rows));
  }
  function down(e) {
    if (grab.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    grab.current = { id: e.pointerId, y: e.clientY, rowH: rowH, last: rowH };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    setHeld(true);
  }
  function move(e) {
    const g = grab.current;
    if (!g || e.pointerId !== g.id) return;
    if (e.pointerType === "mouse" && e.buttons === 0) { end(e); return; }
    const next = at(e);
    if (next !== g.last) { g.last = next; onDrag(next); }
  }
  // Teardown first, the save last. What was drawn last is what is kept, so a lost
  // capture and a release say the same thing.
  function end(e) {
    const g = grab.current;
    if (!g || e.pointerId !== g.id) return;
    grab.current = null;
    setHeld(false);
    onDrag(null);
    if (g.last !== g.rowH) onSet(g.last);
  }
  return (
    <div
      aria-hidden="true"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={(e) => { if (e.target === e.currentTarget) end(e); }}
      onDoubleClick={onPress}
      title="Drag to make the rows taller or shorter · double-click to swap Fit and the normal height"
      style={{
        position: "absolute", left: 0, right: 0, bottom: -DOWN, height: UP + DOWN,
        cursor: "ns-resize", touchAction: "none", zIndex: 2,
        display: "flex", justifyContent: "center", paddingTop: UP - SP.hair, boxSizing: "border-box"
      }}
    >
      <div style={{
        width: 32, height: SP.tight, borderRadius: R.pill,
        background: held ? "var(--accent)" : "var(--chip-neutral-border)",
        transition: "background-color " + M.tap
      }} />
    </div>
  );
}
