// src/hooks/useDropHint.js
//
// What the row under a dragged Timeline block says (v18.14.0, H5): which row the drag is
// over, and what a release there would do. TimelineView draws the answer (`DropHint`, the
// row's tint); the block reports through `hoverRow` and `hoverTime` every frame
// (useBlockDrag.js). `cellRef` is the cell marker's handle, which a drag takes away.
// The rules it must keep are in src/components/CLAUDE.md, under TimelineView.jsx. (v19.3.0,
// #17: it was in TimelineView.)

import { useState, useRef, useEffect, useMemo } from "react";

const DROP_REST_MS = 200;  // still for this long, and the row asks the real plan
const DROP_REST_SLOP = 8;  // a resting finger trembles; this far is a move
const NO_CHECKS = {};      // one object, so the end of a drag cannot re-render it again

export function useDropHint({ cellRef, onDropPreview, onDropCheck, onRetimePreview, onRetimeCheck }) {
  // v17.0.0 correction: the table row a drag currently hovers (highlight).
  const [dragHover, setDragHover] = useState(null);
  // v18.14.0 (H5): the booking dragged over that row, null over its own row,
  // which is no target. Two plain values rather than one object: a block reports
  // every frame, and a value that has not moved must not re-render the grid.
  const [dragOver, setDragOver] = useState(null);
  // v18.14.0 (correction 17, Patryk): what a settled finger has been told this drag,
  // per row, and where it has been still since.
  const [dropChecks, setDropChecks] = useState(NO_CHECKS);
  const dropRest = useRef({ y: 0, at: 0 });
  // v18.16.0: the time a sideways drag has reached ("19:30"), null in a table
  // drag and while the block stands on its own minute. A third plain value, for
  // the reason the other two are: it changes once a quarter, not once a frame.
  const [dragTime, setDragTime] = useState(null);
  function hoverRow(table, id, home, y) {
    // v18.16.0: a drag over the rows takes the cell marker with it.
    if (table != null && cellRef.current) cellRef.current.hide();
    setDragHover(table);
    setDragOver(table == null || table === home ? null : id);
    setDragTime(null);
    if (table == null) { setDropChecks(NO_CHECKS); return; }
    if (Math.abs(y - dropRest.current.y) > DROP_REST_SLOP) dropRest.current = { y: y, at: performance.now() };
  }
  // v18.16.0: the same report from a time drag. The row is the block's own, which
  // `hoverRow` treats as no target, so this has its own door: the row lights and
  // says what the release would do at `time`. Null is the block back on its own
  // minute, where a release changes nothing. `x` is where the finger is, for the
  // same "has it stopped" clock the table drag keeps on `y` (one drag has one
  // axis, so the two never share it at once).
  function hoverTime(home, id, time, x) {
    if (cellRef.current) cellRef.current.hide();
    setDragHover(time == null ? null : home);
    setDragOver(time == null ? null : id);
    setDragTime(time);
    if (time == null) { setDropChecks(NO_CHECKS); return; }
    if (Math.abs(x - dropRest.current.y) > DROP_REST_SLOP) dropRest.current = { y: x, at: performance.now() };
  }
  // Asked once per row, not per pointer frame: it changes with the row, and with
  // nothing else, for as long as the finger stays on one.
  // v18.16.0: and once per quarter in a time drag, which asks the other question.
  const dropHint = useMemo(() => {
    if (dragHover == null || dragOver == null) return null;
    if (dragTime != null) return onRetimePreview ? onRetimePreview(dragOver, dragTime) : null;
    return onDropPreview ? onDropPreview(dragOver, dragHover) : null;
  }, [dragHover, dragOver, dragTime, onDropPreview, onRetimePreview]);
  // v18.14.0 (correction 17, Patryk): with the Optimiser on, "Moves …" is a guess, and
  // the real answer is too heavy for a drag (`dropPreview`'s header has the numbers).
  // So the row asks once the finger has stopped: amber at once, then the plan once
  // per row per drag. Stopped means still, not merely on the row, because a slow drag
  // across rows spends longer than `DROP_REST_MS` on each, and this is the one call
  // here that can hold a frame. A check that agrees leaves the row exactly as it was.
  const unsureRow = dropHint && dropHint.unsure ? dragOver + "|" + dragHover + (dragTime != null ? "|" + dragTime : "") : null;
  const rowHint = (unsureRow && dropChecks[unsureRow]) || dropHint;
  useEffect(() => {
    const ask = dragTime != null ? onRetimeCheck : onDropCheck;
    if (!unsureRow || dropChecks[unsureRow] || !ask) return undefined;
    let timer = 0;
    function check() {
      const left = dropRest.current.at + DROP_REST_MS - performance.now();
      if (left > 0) { timer = setTimeout(check, left); return; }
      const sure = ask(dragOver, dragTime != null ? dragTime : dragHover);
      if (!sure) return;
      const said = sure.text === dropHint.text ? dropHint : { ...sure, corrects: true };
      setDropChecks((c) => ({ ...c, [unsureRow]: said }));
    }
    timer = setTimeout(check, DROP_REST_MS);
    return () => clearTimeout(timer);
  }, [unsureRow, dropChecks, dropHint, dragOver, dragHover, dragTime, onDropCheck, onRetimeCheck]);

  return { dragHover, rowHint, hoverRow, hoverTime };
}
