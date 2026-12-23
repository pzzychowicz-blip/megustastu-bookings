// src/components/PanelFrame.jsx
// v19.1.0 (Patryk): Overlay's `panel` card, and the window somebody can make of it. It
// stands where it always did (centred, at the caller's size) until a box is handed in or
// an edge is dragged. The arithmetic is lib/panel-box.js.
//
// The box of a drag is THIS component's state, so a pointer frame re-draws the frame
// alone: `children` is the caller's element, the same one from frame to frame. The caller
// hears `onLive` with each box, and keeps of it only what it has to draw differently.
//
// `frame`: {box, onBox(box), onSwap() or null, onLive(box)}. Absent, there is nothing
// to hold. A bar that carries the window is marked `data-panel-bar`.

import { useLayoutEffect, useRef, useState } from "react";
import { M, R } from "../lib/constants";
import { PANEL_EDGES, fitBox, moveBox, resizeBox, sameBox } from "../lib/panel-box";
import { reduceMotionOn } from "../lib/reduce-motion";

const CURSOR = { n: "ns-resize", s: "ns-resize", w: "ew-resize", e: "ew-resize", nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize" };
// A press on the bar that moves less than this is a press, half of a double one perhaps.
const SLOP = 4;
const DOUBLE_MS = 400;
// What the bar holds that somebody presses for itself.
const HELD = "button, a, input, select, textarea, [role=\"menu\"]";
const noClick = (e) => { if (e.cancelable) e.preventDefault(); };

export function PanelFrame({ frame, view, mob, width, height, cardRef, cardProps, cardClass, cardStyle, children }) {
  const wrapRef = useRef(null);
  const grab = useRef(null);
  const lastPress = useRef(0);
  const [drag, setDrag] = useState(null);
  const free = !!frame && !mob;
  const box = free ? (drag || (frame.box ? fitBox(frame.box, view) : null)) : null;

  // ── The double-click's way there and back ─────────────────────────────────
  // Measured before the change and eased after it, both ways: the normal size is the
  // page's own centring, which no transition can start from. While it is centred its
  // middle holds still as the width grows; at a box of its own, its corner does.
  const from = useRef(null);
  const placed = !!box;
  useLayoutEffect(() => {
    const a = from.current, el = wrapRef.current;
    from.current = null;
    if (!a || !el || !el.animate || reduceMotionOn()) return;
    const b = el.getBoundingClientRect();
    const dx = placed ? a.left - b.left : (a.left + a.width / 2) - (b.left + b.width / 2);
    const dy = placed ? a.top - b.top : (a.top + a.height / 2) - (b.top + b.height / 2);
    const at = (r, x, y) => ({ width: r.width + "px", height: r.height + "px", maxWidth: "none", flexShrink: 0, transform: "translate(" + x + "px, " + y + "px)" });
    el.animate([at(a, dx, dy), at(b, 0, 0)], { duration: M.dur.shift, easing: M.easeOut });   /* @motion */
  }, [placed]);

  // No `onSwap` is nowhere to go: a start noted then would wait for the next change of
  // place, which is the first drag, and play under the finger holding the edge.
  function swap(pressed) {
    if (!frame.onSwap) return;
    from.current = wrapRef.current ? wrapRef.current.getBoundingClientRect() : null;
    // A finger's click comes after its lift and asks again what is under it: the window's
    // own ✕, sliding past, or a chat. Stopped on the pressed node itself, because the
    // change of size can take that out of the page before its `touchend` comes.
    if (pressed) pressed.addEventListener("touchend", noClick, { once: true, passive: false });
    frame.onSwap();
  }

  // ── The drag ──────────────────────────────────────────────────────────────
  function down(e, edge) {
    if (grab.current || (e.pointerType === "mouse" && e.button !== 0)) return;
    const r = wrapRef.current.getBoundingClientRect();
    const start = { x: r.left, y: r.top, w: r.width, h: r.height };
    grab.current = { id: e.pointerId, edge, px: e.clientX, py: e.clientY, start, last: null, node: e.pointerType === "mouse" ? null : e.target };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  }
  function move(e) {
    const g = grab.current;
    if (!g || e.pointerId !== g.id) return;
    if (e.pointerType === "mouse" && e.buttons === 0) { end(); return; }
    const dx = e.clientX - g.px, dy = e.clientY - g.py;
    if (!g.last && Math.hypot(dx, dy) < (g.edge ? 1 : SLOP)) return;
    const next = g.edge ? resizeBox(g.start, g.edge, dx, dy, view) : moveBox(g.start, dx, dy, view);
    if (sameBox(next, g.last)) return;
    g.last = next;
    setDrag(next);
    frame.onLive(next);
  }
  // Teardown first, the save last. What was drawn last is what is kept, so a lost
  // capture and a release say the same thing.
  function end() {
    const g = grab.current;
    if (!g) return false;
    grab.current = null;
    setDrag(null);
    if (g.last) frame.onBox(g.last);
    return !g.last;
  }
  // Two presses of the bar, counted here: a finger's double tap makes no `dblclick`
  // everywhere, and one rule for both cannot disagree with itself.
  function barUp(e) {
    const g = grab.current;
    if (!g || e.pointerId !== g.id) return;
    const still = end();
    const t = e.timeStamp;
    if (still && t - lastPress.current < DOUBLE_MS) { lastPress.current = 0; swap(g.node); }
    else lastPress.current = still ? t : 0;
  }
  // The finger that holds it is the one whose lift ends it: a second one's, on the same
  // edge, left the first pulling at nothing.
  const mine = (e) => !!grab.current && e.pointerId === grab.current.id;
  function up(e) { if (mine(e)) end(); }
  function lost(e) { if (e.target === e.currentTarget) up(e); }

  const barOf = (e) => {
    const bar = e.target.closest ? e.target.closest("[data-panel-bar]") : null;
    return bar && !e.target.closest(HELD) ? bar : null;
  };
  // On the card, since the bar is the caller's; the capture is the BAR's, or the clicks
  // of what stands on it would come to the card.
  const barProps = free ? {
    onPointerDown: (e) => { const bar = barOf(e); if (bar) down({ pointerId: e.pointerId, pointerType: e.pointerType, button: e.button, clientX: e.clientX, clientY: e.clientY, target: e.target, currentTarget: bar }, null); },
    onPointerMove: (e) => { if (grab.current && !grab.current.edge) move(e); },
    onPointerUp: (e) => { if (grab.current && !grab.current.edge) barUp(e); },
    onPointerCancel: (e) => { if (grab.current && !grab.current.edge) up(e); },
    onLostPointerCapture: (e) => { if (grab.current && !grab.current.edge && e.target.hasAttribute("data-panel-bar")) up(e); },
  } : null;

  const place = box
    ? { position: "absolute", left: box.x, top: box.y, width: box.w, height: box.h }
    : { position: "relative", width: "100%", maxWidth: mob ? "none" : width, height };
  return (
    <div ref={wrapRef} style={place}>
      <div ref={cardRef} className={cardClass} {...cardProps} {...barProps} style={{ ...cardStyle, width: "100%", height: "100%", borderRadius: mob ? 0 : R.sheet }}>
        {children}
      </div>
      {free ? PANEL_EDGES.map((edge) => (
        <div
          key={edge}
          aria-hidden="true"
          className={"mgt-panel-grip mgt-panel-grip-" + edge}
          onPointerDown={(e) => down(e, edge)}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={lost}
          style={{ cursor: CURSOR[edge] }}
        />
      )) : null}
    </div>
  );
}
