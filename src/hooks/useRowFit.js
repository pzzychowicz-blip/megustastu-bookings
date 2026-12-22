// src/hooks/useRowFit.js
// Fit height on the Timeline (v19.1.0): measures the room the rows have and answers
// `{ rowH, showKey, still }`. The arithmetic is lib/row-fit.js.
//
// The room is the scrollport's height less everything in it that is not a row: the
// notices, the card's toolbar, the ruler, its paddings. All of it is measured, since
// a notice, a wrapped toolbar and a split pane change it and no breakpoint can say.
//
// Three rules (Patryk's):
//   - Notices resize the rows; the opened Summary does not. Its slot is added back.
//   - A change waits until what moved has stopped (SETTLE_MS), then the rows glide
//     once. Followed frame by frame, the grid would render on every one of them.
//   - Nothing moves under a finger, or behind a dialog whose keyboard shrank the page.
//
// `still` is true until the first answer has been drawn: the card takes `mgt-still`,
// or a view would open at its text size's row and shrink in front of the user.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { rowFit } from "../lib/row-fit";
import { scrollPort } from "../lib/edge-scroll";
import { afterFrame } from "../lib/after-frame";
import { shortViewportOf } from "./useShortViewport";
import { SPLIT_DIVIDER_PX } from "../lib/constants";

const SETTLE_MS = 80;
const HELD_MS = 250;   // how often a held change asks whether it may land

// The opened Summary's share of this port: all of it, or a stacked pane's part.
function summaryPx(port) {
  const slot = document.querySelector("[data-summary-body]");
  const h = slot ? slot.getBoundingClientRect().height : 0;
  if (!h) return 0;
  const frame = port.closest("[data-split-pane]");
  const wrap = frame && frame.parentElement;
  if (!wrap || frame.offsetHeight >= wrap.clientHeight) return h;
  return h * frame.offsetHeight / (wrap.clientHeight - SPLIT_DIVIDER_PX);
}

export function roomFor(card, rowsEl, grid, keyBox) {
  const port = scrollPort(card);
  if (!port) return null;
  const top = rowsEl.getBoundingClientRect().top - port.getBoundingClientRect().top - port.clientTop + port.scrollTop;
  const under = card.getBoundingClientRect().bottom - keyBox.getBoundingClientRect().bottom;
  const pad = parseFloat(getComputedStyle(port).paddingBottom) || 0;
  // The grid's own bottom padding, and a scrollbar where the system draws one.
  const gridPad = (parseFloat(getComputedStyle(grid).paddingBottom) || 0) + grid.offsetHeight - grid.clientHeight;
  return Math.floor(port.clientHeight + summaryPx(port) - top - under - pad - gridPad);
}

export function useRowFit({ on, rows, gap, base, min, cardRef, rowsRef, gridRef, keyBoxRef, keyRef, layout }) {
  const [fit, setFit] = useState(null);
  const [still, setStill] = useState(on);
  const asked = useRef(null);
  const touching = useRef(false);

  const apply = useCallback(function () {
    const card = cardRef.current, q = asked.current;
    if (!card || !q || !rowsRef.current || !gridRef.current || !keyRef.current) return;
    const room = roomFor(card, rowsRef.current, gridRef.current, keyBoxRef.current);
    const next = rowFit({ room: room == null ? null : room - q.gap, rows: q.rows, base: q.base, min: q.min, keyH: keyRef.current.offsetHeight });
    setFit(function (was) { return was && was.rowH === next.rowH && was.showKey === next.showKey ? was : next; });
  }, [cardRef, rowsRef, gridRef, keyBoxRef, keyRef]);

  // What the view itself changed: the rows, the text size, the setting. Before the
  // paint, so a row added and the height that makes room for it are one frame.
  useLayoutEffect(function () {
    asked.current = { rows: rows, gap: gap, base: base, min: min };
    if (on && !touching.current) apply();
  }, [on, rows, gap, base, min, layout, apply]);

  useEffect(function () {
    if (!on) return undefined;
    return afterFrame(function () { setStill(false); }, 0);
  }, [on]);

  // What changed around it.
  useEffect(function () {
    const card = cardRef.current;
    if (!on || !card || typeof ResizeObserver === "undefined") return undefined;
    let timer = 0;
    function land() {
      const covered = card.closest("[inert]") && shortViewportOf(window);
      if (touching.current || covered) { timer = setTimeout(land, HELD_MS); return; }
      apply();
    }
    function soon() { clearTimeout(timer); timer = setTimeout(land, SETTLE_MS); }
    const ro = new ResizeObserver(soon);
    const port = scrollPort(card);
    // The port, and every box above the rows inside it.
    for (let n = rowsRef.current; n && n !== port && n !== document.body; n = n.parentElement) {
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) ro.observe(s);
    }
    if (port) ro.observe(port);
    if (keyRef.current) ro.observe(keyRef.current);
    function down(e) { touching.current = card.contains(e.target); }
    function up(e) {
      if (e.touches && e.touches.length) return;
      if (touching.current) { touching.current = false; soon(); }
    }
    const opts = { capture: true, passive: true };
    const ups = ["touchend", "touchcancel", "mouseup"];
    window.addEventListener("touchstart", down, opts);
    window.addEventListener("mousedown", down, opts);
    ups.forEach(function (t) { window.addEventListener(t, up, opts); });
    return function () {
      clearTimeout(timer);
      ro.disconnect();
      touching.current = false;
      window.removeEventListener("touchstart", down, opts);
      window.removeEventListener("mousedown", down, opts);
      ups.forEach(function (t) { window.removeEventListener(t, up, opts); });
    };
  }, [on, layout, apply, cardRef, rowsRef, keyRef]);

  const said = on && fit ? fit : { rowH: base, showKey: true };
  return { rowH: said.rowH, showKey: said.showKey, still: on && still };
}
