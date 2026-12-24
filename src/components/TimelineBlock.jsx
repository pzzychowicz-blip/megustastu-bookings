// src/components/TimelineBlock.jsx
//
// One booking on the Timeline's grid: its box, its outline once it is seated, its hold,
// tap and drag. What it shows is decided by `blockFace` (lib/block-face.js). TimelineView
// draws one per table row a booking stands in, and one in the Unplaced row. (v19.3.0, #17:
// it was the first half of TimelineView.jsx.)

import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { OPEN, GRID_CLOSE, BLOCK_BG, BLOCK_INK, S, R, M, FW, IC, SP, exitHold } from "../lib/constants";
import { useStatusFlow } from "../hooks/useStatusFlow";
import { StatusFlow } from "./StatusFlow";
import { toMins, toTime, pct } from "../lib/booking-logic";
import { blockFace, blockSays } from "../lib/block-face";
import { TL_MOVE, TL_SETTLE, HANDLE_W, OUT_GAP, TL_NORMAL } from "../lib/timeline-look";
import { railFlagsOf, hasNoteCorner } from "./blockFlags";
import { BlockLabel } from "./BlockLabel";
import { CellChip } from "./CellChip";
import { SizeRing, Presence, textWidth } from "./atoms";
import { AssignIcon } from "./Icons";
import { beginHold } from "../lib/holdSelection";
import { pulse } from "../lib/haptics";
import { dragHoldMs } from "../lib/drag-hold";
import { edgeVelocity, edgeStep, scrollParentY, scrollBounds, scrollBoundsX, dropY, rowTopOf } from "../lib/edge-scroll";
import { dragAxis, draggedStart } from "../lib/cell-offer";

function HandleFace({ show, right, ink, rule }) {
  return (
    <div aria-hidden="true" style={{
      position: "absolute", top: 0, bottom: 0, right, width: HANDLE_W, boxSizing: "border-box",
      display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none",
      color: ink, borderLeft: "2px solid " + rule,
      opacity: show ? 1 : 0, transition: "right " + M.shift + ", opacity " + M.move
    }}><AssignIcon size={IC.control} /></div>
  );
}
let nameFamily = null;
function nameWidth(name, size) {
  if (typeof document === "undefined") return 0;
  if (!nameFamily) nameFamily = getComputedStyle(document.body).fontFamily;
  return textWidth(String(name || ""), FW.bold, size + "px", nameFamily);
}


// ── TimelineBlock — one booking block (v15.8.0: hoisted to module scope) ───────
// Previously an inline component inside TimelineView, which made React remount it
// every render (new function identity) — so its DOM node was recreated each time,
// breaking CSS position transitions and per-instance long-press refs. As a stable
// module-level component the node persists, so `transition: left/width` eases a
// reposition (seated-shift / reshuffle) and the status colour + long-press
// work reliably. Former closures are now props.

// The fingers that came down on this block, first one first. `e.touches` is every finger
// on the glass, a thumb holding the tablet among them.
const touchesOn = (e) => Array.from(e.touches).filter((t) => e.currentTarget.contains(t.target));

// v18.3.0 (O1): `leaving` draws a booking that has just left the day (a no-show,
// a cancel, a delete, a change from another device) from its last snapshot, on
// the waitlist ghost's exit, and INERT: WaitGhost's `leaving` branch, property
// for property. `arriving` puts a booking new to the day on the ghost's entrance.
// TimelineView's useEnterLeave decides both; see there.
// v19.2.0 (Patryk): `live` is the booking as it is, `b` the shape it is drawn in. They
// differ for STATUS_BEAT after a status change (useStatusBeat): the colour, the status
// mark and what a tap opens are the live one's, and the block keeps its old length and
// place until the colour is under way. `quiet` is TimelineView's catch-up window.
export function TimelineBlock({ b, live = b, quiet = false, flipId, nowMins, today, totalMins, warnings, clash = null, late = null, noShows = 0, tags = "", showChip = false, freeMin = null, currency = "€", pxPerMin = 1, onEdit, onManual, setQuickStatus, homeTable = null, tableAtY = null, setDragHover = null, onDropOnTable = null, seedFlip = null, handOffQuick = null, leaving = false, arriving = false, focusFallbackRef = null, sz = TL_NORMAL, onRetime = null, setDragTime = null, syncGridScroll = null, padL = 0, padR = 0, roomPx = Infinity }) {
  const warn = warnings[b.id];
  const [flow, flowDone] = useStatusFlow(live.status, quiet);
  const bgc = flow ? "transparent" : BLOCK_BG[live.status] || BLOCK_BG.confirmed;
  // v15.8.2: note marker — bookings with a note get a subtle "dog-ear" folded
  // corner. Kept OUT of the label string so it never truncates on narrow blocks.
  // v18.5.1 (Patryk): a booking with a tag shows the corner too, note or no
  // note. "Allergy" is the note that matters most at the table, and until now a
  // tagged booking with nothing typed in Notes looked like one with nothing to
  // read. `tags` is the block's tag line, the guest's and the occasion's.
  const hasNote = hasNoteCorner(b, tags);
  const face = blockFace(
    b, { nowMins, today, totalMins, pxPerMin, roomPx, sz },
    { warn, clash, late, flags: railFlagsOf(b, noShows, warn, currency), showChip, freeMin, namePx: nameWidth(b.name, sz.name) }
  );
  const { left, w, rim, fold, seated, restPx, nameOut, ringOut, hasHandle, overPx } = face;

  // v18.3.0 (O1): a block that UNMOUNTS while holding focus hands it to the grid
  // scroller — WaitGhost's focusFallbackRef, moved to where focus actually is.
  // A departing booking's leaving copy is a NEW instance (keyed "leaving-" + id,
  // so no live block's state rides into a ghost), so the element holding focus
  // is the live block, and it is removed rather than made inert; focus would
  // fall to <body> and drop a keyboard user at the top of the document. A layout
  // cleanup, because it runs while the node is still attached (passive ones run
  // after removal). It fires on any unmount, and each is better off: a move to
  // another row or a date change also used to drop focus to <body>.
  const elRef = useRef(null);
  useLayoutEffect(() => {
    const el = elRef.current;
    return () => {
      if (!el || !el.contains(document.activeElement)) return;
      // Read at unmount ON PURPOSE. On the grid's first mount this effect runs
      // before the scroller's own ref is attached (a parent's ref lands after
      // its children's layout effects), so a value captured above is null.
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the scroller node at unmount time is the one wanted
      const fb = focusFallbackRef && focusFallbackRef.current;
      if (fb) fb.focus({ preventScroll: true });
    };
  }, [focusFallbackRef]);

  // Per-instance refs for long-press detection.
  const pressTimer = useRef(null);
  const didLong = useRef(false);
  const touchStartPos = useRef(null);

  // ── v17.0.0 correction: drag & drop to another table row ──────────────────
  // Mouse: vertical movement > 6px starts the drag (below it, click→edit wins).
  // Touch: the 400ms long-press opens quick-status as before; KEEP HOLDING to
  // ~800ms (unmoved) and the popup is dismissed and the block lifts at once,
  // then follows the finger. Dropping on a row calls onDropOnTable(bookingId, tableId); App
  // decides move vs swap. Vertical offset lives in local state (translateY).
  //
  // v18.16.0: and SIDEWAYS, to another time. One direction per drag (Patryk): the
  // first 6px decide whether this is a table drag or a time drag, and it stays
  // that for its whole life, so a diagonal hand cannot change a party's table
  // while it is moving their time. A time drag steps by the quarter, the block
  // carries the candidate time (`CellChip`), and the release calls
  // `onRetime(bookingId, time)`; App's `planRetime` decides what that does. Not
  // from the Unplaced row (`homeTable` null): a booking with no row has no table
  // to keep, and the row warning has no row to be drawn on.
  const dragRef = useRef(null);            // {y0, x0, pid, el, active, lastY, lastX, axis}
  const [dragDy, setDragDy] = useState(null);
  // The time drag's offset: `{mins, px, live}`, the snapped start and how far
  // that is from where the block stands. Set only when the STEP changes, so a
  // finger moving inside one quarter re-renders nothing. Kept after the release
  // with `live: false`, because the chip fades out showing the time it had.
  const [dragX, setDragX] = useState(null);
  const tx = dragX && dragX.live ? dragX : null;
  const lifted = dragDy != null || !!tx;
  const canRetime = !!onRetime && homeTable != null;
  const dragHoldTimer = useRef(null);      // touch: the 800ms drag-mode timer
  const dragRafRef = useRef(0);            // v17.0.0 review fix #4: coalesce moves to one render/frame
  // v18.3.1 (A5): the edge-scroll loop — its frame, and the last frame's
  // timestamp (0 = not running), for a time-based speed on any refresh rate.
  const edgeRafRef = useRef(0);
  const edgeLastRef = useRef(0);
  // v18.17.0 (G): the Escape listener a live drag holds (`armEscape`).
  const escRef = useRef(null);
  // v18.14.0 (/code-review): a block can leave under a held drag, when another device
  // deletes or moves it. No pointerup reaches it then, so `endDrag` never ran, and the
  // row kept its warning about a party that had gone. Measured past the release, until
  // the next tap.
  useEffect(() => () => {
    cancelAnimationFrame(edgeRafRef.current);
    cancelAnimationFrame(dragRafRef.current);
    clearTimeout(dragHoldTimer.current);
    if (escRef.current) { window.removeEventListener("keydown", escRef.current, true); escRef.current = null; }
    if (dragRef.current && dragRef.current.active && setDragHover) setDragHover(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, at unmount: `hoverRow` is new each render and only calls setters, and watching it would tear a live drag down
  }, []);
  // The armed drag's hold on the page: a native, NON-PASSIVE touchmove listener
  // that cancels the move while a drag is live (React attaches touchmove
  // passively at the root, where `preventDefault` does nothing).
  // v18.16.0: on the block from MOUNT, where it was added at the 800ms arm. For
  // the vertical drag the difference never showed: `touch-action: pan-x` already
  // keeps the browser off a vertical move. A sideways move is exactly what
  // `pan-x` hands to the browser, so there the listener is the only thing in the
  // way, and a browser decides at `touchstart` whether a touch's moves wait for
  // a handler's answer. One added mid-touch can be told about moves it is no
  // longer allowed to cancel. Outside a live drag it does nothing, so a swipe
  // that starts on a block still scrolls the timeline. NOT MEASURED ON A DEVICE:
  // a synthetic touch arms nothing here (mgt-measurement-traps), so the hold and
  // the sideways drag under a finger are for the tablet and the iPhone to settle.
  useEffect(() => {
    const el = elRef.current;
    if (!el || leaving) return undefined;
    function hold(ev) { if (dragRef.current && dragRef.current.active && ev.cancelable) ev.preventDefault(); }
    el.addEventListener("touchmove", hold, { passive: false });
    return () => { el.removeEventListener("touchmove", hold); };
  }, [leaving]);
  // v18.3.0 (M4): non-zero for exitHold("shift") after a released drag, while
  // the block travels home on TL_SETTLE (see there). A COUNT of releases, not a
  // boolean, so each release restarts the hold, and the hold is timed from the
  // COMMIT that starts the transition, not from the pointerup: a drop runs
  // App's dropOnTable synchronously in between (measured on a Mac: 19ms for a
  // refusal that returns early, ~110ms for one that walks the candidates, more
  // on the tablet), and a hold counted from the event would cut the fade and
  // the z-order short by that much. The phase 3 wipe window's lesson, again.
  const [settling, setSettling] = useState(0);
  useEffect(() => {
    if (!settling) return undefined;
    const t = setTimeout(() => { setSettling(0); }, exitHold("shift"));
    return () => { clearTimeout(t); };
  }, [settling]);

  // v18.3.1 (A5): the drag's offset is the finger's travel PLUS whatever the
  // scrollport has scrolled since the arm: the block lives in the scrolled
  // content, so without the second term an edge scroll would carry it away
  // from under the finger.
  function dragDyOf(d) {
    return d.lastY - d.y0 + (d.sc ? d.sc.scrollTop - d.s0 : 0);
  }
  // v19.1.0 (/code-review): the row a drag is over is the one its block is DRAWN over.
  // It was the one under the finger, and a notice opening above the grid during the
  // hold slides another row under a finger that never moved: letting go then seated
  // the party there (measured on the tablet, table 3 to 2). The hover asks this too,
  // so the row that lights is the row the release takes.
  function rowUnder(d, y) {
    return tableAtY(dropY(y, d.row0, rowTopOf(d.el), d.sc ? d.sc.scrollTop - d.s0 : 0));
  }
  // v18.3.1 (A5): one frame of the edge scroll. Runs while an armed drag's
  // finger is inside the band at the scrollport's top or bottom edge (the
  // ROADMAP entry: an armed drag blocks the page's own scroll, so i3/i4 on the
  // tablet and the rows below table 6 on a phone were out of reach). It moves
  // the drag and its hover row with the scroll, and stops at the scroll's end
  // or when the finger leaves the band. `tableAtY` reads live row geometry,
  // so the drop needs nothing: the row under the finger is the row it lands on.
  // v18.16.0: the same loop serves a time drag, on the other axis: the grid's own
  // scroller and its left and right edges (`scrollBoundsX`). It writes
  // `scrollLeft`, so it tells the view in the same frame (`syncGridScroll`: the
  // ruler and App's remembered position; the scroll event lands a frame late),
  // and the block's offset grows by what it scrolled (`dragStartOf`).
  function edgeFrame(ts) {
    edgeRafRef.current = 0;
    const d = dragRef.current;
    const horiz = !!d && d.axis === "x";
    const sc = d && d.active ? (horiz ? d.scx : d.sc) : null;
    const box = !sc ? null : horiz ? scrollBoundsX(sc) : scrollBounds(sc);
    const v = !box ? 0 : horiz ? edgeVelocity(d.lastX, box.left, box.right) : edgeVelocity(d.lastY, box.top, box.bottom);
    if (!v) { edgeLastRef.current = 0; return; }
    const dt = edgeLastRef.current ? Math.min(ts - edgeLastRef.current, 50) : 16;
    edgeLastRef.current = ts;
    const next = edgeStep(d.carry || 0, v, dt);
    d.carry = next.carry;
    if (next.step) {
      const before = horiz ? sc.scrollLeft : sc.scrollTop;
      if (horiz) sc.scrollLeft = Math.min(before + next.step, d.sxMax); else sc.scrollTop = before + next.step;
      if ((horiz ? sc.scrollLeft : sc.scrollTop) === before) { edgeLastRef.current = 0; d.carry = 0; return; }   // at the end
      if (horiz) {
        if (syncGridScroll) syncGridScroll();
        stepX(d);
      } else {
        // A finger armed in the top or bottom band and held still has chosen:
        // the rows are moving under it, so this is a table drag from here on.
        if (!d.axis) d.axis = "y";
        setDragDy(dragDyOf(d));
        if (setDragHover) setDragHover(rowUnder(d, d.lastY), b.id, homeTable, d.lastY);
      }
    }
    edgeRafRef.current = requestAnimationFrame(edgeFrame);
  }
  // ── v18.16.0: the time drag ───────────────────────────────────────────────
  // The start the finger has reached, on the quarter (`draggedStart`,
  // lib/cell-offer.js). Travel is the finger's plus what the grid has scrolled
  // since the axis was chosen, in minutes at the row's LIVE width (`ppm`, read
  // then: `pxPerMin` is the grid's lower bound).
  function dragStartOf(d) {
    const px = d.lastX - d.x0 + (d.scx ? d.scx.scrollLeft - d.sx0 : 0);
    return draggedStart(toMins(b.time), px, d.ppm, OPEN * 60, GRID_CLOSE * 60);
  }
  // One step of it: the block's offset, a pulse when the quarter changes, and the
  // row's warning for that time (the view asks once per time, not per frame).
  function stepX(d) {
    const start = toMins(b.time);
    const mins = dragStartOf(d);
    if (d.step !== mins) {
      pulse();
      d.step = mins;
      setDragX({ mins: mins, px: (mins - start) * d.ppm, live: true });
    }
    if (setDragTime) setDragTime(homeTable, b.id, mins === start ? null : toTime(mins), d.lastX);
  }
  // Which way this drag goes, once, from its first 6px. Sideways only where a
  // time drag exists; anything else is the table drag it always was.
  function chooseAxis(d) {
    d.axis = dragAxis(d.lastX - d.x0, d.lastY - d.y0, canRetime);
    if (d.axis !== "x") return;
    d.scx = d.el.closest(".mgt-tl-scroll");
    d.sx0 = d.scx ? d.scx.scrollLeft : 0;
    // How far the grid scrolls AT REST, read before the block moves. A block
    // dragged past the grid's last hour hangs over its end and widens the
    // scroller by that much, so an edge scroll that asked the scroller for its
    // end chased its own block into empty space (measured on DEV: 172px past
    // the grid's end at 22:45). The edge scroll stops here instead.
    d.sxMax = d.scx ? d.scx.scrollWidth - d.scx.clientWidth : 0;
    d.ppm = d.el.parentElement.getBoundingClientRect().width / totalMins;
    d.step = toMins(b.time);
    d.carry = 0;
    // The lift moves from the table drag's state to this one's in one commit,
    // so the block is never down for a frame between them.
    setDragDy(null);
    setDragX({ mins: d.step, px: 0, live: true });
    // A booking on several tables: this cell follows the finger and the others
    // show they belong to it, as on a hover, and move when the time lands.
    setGroupHover(true);
  }
  function kickEdge() {
    if (!edgeRafRef.current) edgeRafRef.current = requestAnimationFrame(edgeFrame);
  }
  function beginDrag(el, pid) {
    // v18.3.1 (A5): the scrollport the edge scroll moves, and where it stood.
    // Mutated IN PLACE, not replaced: `onDragPointerMove` holds the object it
    // read before calling this and writes `lastY` to it on the next line, so a
    // replacement lost the mouse drag's first move (the frame read undefined).
    const sc = scrollParentY(el);
    const d = dragRef.current || {};
    Object.assign(d, { active: true, sc, s0: sc ? sc.scrollTop : 0, carry: 0 });
    if (d.lastY == null) d.lastY = d.y0;
    if (d.lastX == null) d.lastX = d.x0;
    dragRef.current = d;
    didLong.current = true;                // suppress the click→edit on release
    // Capturing on the block itself is safe (the PlanView gotcha was capturing
    // on a PARENT, which redirects child clicks) — and needed so a fast mouse
    // that leaves the block mid-drag keeps sending us moves.
    try { el.setPointerCapture(pid); } catch { /* no-op */ }
    armEscape();
  }
  // v18.17.0 (G): Escape puts a lifted block back. A drag could only be called
  // off by carrying the block home, which a mouse far down the grid cannot do
  // without scrolling back. The listener is on `window` in the CAPTURE phase and
  // stops the key there, because Escape is `useKeyboardShortcuts`' on the way
  // back up, where it would also drop the List's selection. It lives only while
  // a drag is armed: `endDrag` takes it off on every way out, and so does the
  // unmount. The capture is released, so the pointer's later moves are no longer
  // the block's; the click that ends the press is swallowed by `didLong`, as
  // after any drag.
  function armEscape() {
    if (escRef.current) return;
    const onKey = (ev) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      const d = dragRef.current;
      if (d && d.el) { try { d.el.releasePointerCapture(d.pid); } catch { /* no-op */ } }
      endDrag(null, false);
    };
    escRef.current = onKey;
    window.addEventListener("keydown", onKey, true);
  }
  function disarmEscape() {
    if (!escRef.current) return;
    window.removeEventListener("keydown", escRef.current, true);
    escRef.current = null;
  }
  function onDragPointerDown(e) {
    // v19.1.0 (/code-review): the finger that holds the block has it. A second one on the
    // same block replaced the drag: the carried booking froze where it was and letting go
    // dropped nothing. A lone finger is always primary, so a press whose release never
    // arrived cannot shut the block.
    if (dragRef.current && e.pointerId !== dragRef.current.pid && !e.isPrimary) return;
    // v17.16.12: the click-suppression flag is re-armed HERE — on the one event
    // every input path fires, and ABOVE the early returns. It was set in
    // `beginDrag` and cleared ONLY in `onTouchStart`, so a MOUSE drag set it and
    // nothing ever put it back: `handleClick` then returned early for the whole
    // life of the component instance, and the block sat there looking perfectly
    // normal while refusing to open the edit form until a page refresh. Reached
    // by every drag that leaves the block mounted — a refused drop, a drop back
    // on its own row, or a swap that keeps one of the booking's tables.
    // The ordering is pointerdown → move → beginDrag(true) → pointerup → click,
    // so the click that ENDS a drag is still suppressed; only the next press
    // starts clean. (`onTouchStart` keeps its own reset — both write `false`,
    // so the two cannot disagree, and touch has a second entry point in the
    // 400ms press timer.)
    didLong.current = false;
    if (!onDropOnTable || !tableAtY) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    dragRef.current = { y0: e.clientY, x0: e.clientX, row0: rowTopOf(e.currentTarget), pid: e.pointerId, el: e.currentTarget, active: false, axis: null };
    if (e.pointerType !== "mouse") {
      clearTimeout(dragHoldTimer.current);
      // v18.17.0 (H): how long the hold is, is this device's choice, read as the
      // timer is set (`lib/drag-hold.js`): Short 600, Normal 800, Long 1000.
      dragHoldTimer.current = setTimeout(() => {
        const d = dragRef.current;
        if (!d || d.active) return;
        // The 400ms popup opened — drag wins, and the card goes at once
        // (/code-review: TimelineView's hand-off), not over the lifted block.
        if (handOffQuick) handOffQuick(); else setQuickStatus(null);
        beginDrag(d.el, d.pid);
        // v18.16.0: a block with no time drag has one direction, and follows the
        // finger from its first pixel as it always did. One that has both waits
        // for 6px to say which (`chooseAxis`), lifted and still.
        if (!canRetime) d.axis = "y";
        // v18.3.0 (A4): the lift at ARM time, so a still finger sees the drag
        // take over from the vanished card. The lift keyed on `dragDy`, which
        // only the first MOVE set, so for a finger holding still the card
        // disappeared at 800ms and nothing else changed. Transition is "none"
        // while dragDy is set, so it lifts in one frame, as on a first move; a
        // release without moving lands on the home row (no drop) and the
        // phase 4 settle lowers it again.
        setDragDy(0);
        pulse();                           // v18.14.0 (L7): the finger is on the block, so tell the hand
        // The page is held still by the block's own non-passive touchmove
        // listener (the effect above), which acts from this moment: `active`.
        kickEdge();                        // v18.3.1 (A5): armed while already in the band
      }, dragHoldMs());
    }
  }
  function onDragPointerMove(e) {
    const d = dragRef.current;
    if (!d || e.pointerId !== d.pid) return;
    if (!d.active) {
      // v18.16.0: 6px either way starts a mouse drag where a time drag exists;
      // elsewhere only a vertical 6px does, as before.
      if (e.pointerType === "mouse" && dragAxis(e.clientX - d.x0, e.clientY - d.y0, canRetime)) beginDrag(e.currentTarget, d.pid);
      else return;
    }
    // v17.0.0 review fix #4: coalesce the render+hover work to one rAF/frame —
    // a raw pointermove fires far more often than the display refreshes, and
    // each one setState-d. (A drag only runs while the tab is visible, so the
    // "rAF never fires when hidden" trap doesn't apply here.)
    d.lastY = e.clientY;
    d.lastX = e.clientX;
    if (!d.axis) chooseAxis(d);
    kickEdge();                            // v18.3.1 (A5): a no-op outside the band
    if (dragRafRef.current) return;
    dragRafRef.current = requestAnimationFrame(function () {
      dragRafRef.current = 0;
      const dd = dragRef.current;
      if (!dd || !dd.active) return;
      // No axis yet: an armed finger that has not travelled 6px. The block is
      // lifted and waits to be told which way.
      if (dd.axis === "x") { stepX(dd); return; }
      if (dd.axis !== "y") return;
      setDragDy(dragDyOf(dd));
      if (setDragHover) setDragHover(rowUnder(dd, dd.lastY), b.id, homeTable, dd.lastY);
    });
  }
  function endDrag(e, commit) {
    if (e && dragRef.current && e.pointerId !== dragRef.current.pid) return;   // a second finger lifting
    disarmEscape();
    clearTimeout(dragHoldTimer.current);
    if (dragRafRef.current) { cancelAnimationFrame(dragRafRef.current); dragRafRef.current = 0; }
    if (edgeRafRef.current) { cancelAnimationFrame(edgeRafRef.current); edgeRafRef.current = 0; }
    edgeLastRef.current = 0;
    const d = dragRef.current;
    dragRef.current = null;
    // v17.16.12: TEAR DOWN FIRST, DISPATCH LAST — and the order is the fix.
    // `onDropOnTable` reaches App's `dropOnTable`, which walks up to 8 candidate
    // table sets running a full `bookingsAfterAction` trial on each; a throw
    // anywhere in there is a throw inside a React EVENT HANDLER, which no error
    // boundary catches (CLAUDE.md's Gotchas). With the dispatch sitting ABOVE
    // these two setStates, one such throw skipped both and left `dragDy`
    // non-null for good: the block kept its `translateY`, `zIndex: 30`, 0.85
    // opacity and drag shadow AND kept `didLong` true — misdrawn and unclickable
    // at once, from one cause, curable only by a page refresh. Clearing first
    // makes the block's resting state independent of whether the drop succeeds.
    // The target is READ before the clear (it measures live row geometry, which
    // the pending setState has not touched yet) and USED after it.
    // v19.1.0 (/code-review): only a block that was carried somewhere is dropped. One
    // with no axis, or drawn on its own row still (`dragDyOf` 0), goes home.
    const timeDrag = !!d && d.axis === "x";
    const target = d && d.active && commit && d.axis === "y" && dragDyOf(d) ? rowUnder(d, e.clientY) : null;
    // v18.16.0: a time drag's answer, read before the clear for the same reason:
    // the start the finger reached, at the release point itself.
    if (timeDrag && commit && Number.isFinite(e.clientX)) d.lastX = e.clientX;
    const newStart = timeDrag && d.active && commit ? dragStartOf(d) : null;
    setDragDy(null);
    setDragX((x) => (x && x.live ? { ...x, live: false } : x));
    if (timeDrag) setGroupHover(false);
    if (setDragHover) setDragHover(null);
    // v18.3.0 (M4): a block that stays mounted (a same-row release, a refused
    // drop, a swap that keeps one of its tables) glides home on TL_SETTLE.
    if (d && d.active) setSettling((n) => n + 1);
    // v18.3.0 (M1): a drop to another row re-parents the block, and useFlip
    // would animate it from its row before the drag. Seed the release position
    // instead. Below the teardown, which stays first, and still exact: the
    // setStates above reach the DOM only at this event's commit, so the rect
    // still carries the live translateY, i.e. where the finger left the block.
    // Only the cell that carries the flip id (a multi-table booking's other
    // cells carry none, and keep today's flip).
    if (target && target !== homeTable && seedFlip && flipId === b.id && d.el) {
      const c = d.el.closest("[data-flip-root]");
      if (c) seedFlip(b.id, d.el.getBoundingClientRect().top - c.getBoundingClientRect().top);
    }
    if (target && target !== homeTable) {
      pulse();                             // v18.14.0 (L7)
      // Swallowed deliberately, and only here: the teardown above has already
      // run, so the block recovers either way, and an uncaught handler error
      // would be just as silent in production while risking the batch these
      // setStates are in. The console line is what makes it findable.
      try { onDropOnTable(b.id, target); }
      catch (err) { console.error("[drag] drop on " + target + " failed", err); }
    }
    // v18.16.0: the time drag's dispatch, last and swallowed for the same reason.
    // A release on the minute it began is no change and asks nothing.
    if (newStart != null && newStart !== toMins(b.time)) {
      pulse();
      try { onRetime(b.id, toTime(newStart)); }
      catch (err) { console.error("[drag] re-time to " + toTime(newStart) + " failed", err); }
    }
  }

  function onTouchStart(e) {
    // v17.16.12: nothing in the document is selectable for the duration of this
    // hold — see lib/holdSelection for why the at-rest `user-select` rule on
    // controls could not be enough. Self-terminating on release, so there is no
    // matching call here or on any of the four other paths out of a hold.
    beginHold();
    const on = touchesOn(e);
    if (on.length > 1) return;             // the hold is the first finger's
    didLong.current = false;
    const t = on[0];
    touchStartPos.current = { x: t.clientX, y: t.clientY };
    const el = e.currentTarget;
    pressTimer.current = setTimeout(() => {
      didLong.current = true;
      const rect = el.getBoundingClientRect();
      setQuickStatus({ booking: live, x: rect.left, y: rect.top, w: rect.width, h: rect.height });
    }, 400);
  }
  function onTouchMove(e) {
    if (!touchStartPos.current) return;
    const t = touchesOn(e)[0];
    const dx = Math.abs(t.clientX - touchStartPos.current.x);
    const dy = Math.abs(t.clientY - touchStartPos.current.y);
    if (dx > 8 || dy > 8) {
      clearTimeout(pressTimer.current);
      pressTimer.current = null;
      // moving before the drag-hold fires (dragHoldMs) = a scroll, not a drag
      if (!(dragRef.current && dragRef.current.active)) clearTimeout(dragHoldTimer.current);
    }
  }
  function onTouchEnd(e) {
    clearTimeout(pressTimer.current);
    pressTimer.current = null;
    if (didLong.current) e.preventDefault();
  }
  // v15.8.0: right-click opens the same quick-action menu as long-press/tap.
  // v17.0.0 round 7 (Android fix): the native LONG-PRESS also fires contextmenu
  // (~500ms, MagicOS/Chrome) — mid-hold it must not reopen the popup the 800ms
  // drag-arm just dismissed, and must not cancel the pointer stream. A pending
  // or active drag (dragRef set) swallows it.
  function onCtx(e) {
    e.preventDefault();
    if (dragRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setQuickStatus({ booking: live, x: rect.left, y: rect.top, w: rect.width, h: rect.height });
  }
  function handleClick() {
    if (didLong.current) return;
    onEdit(live);
  }
  // v17.2.0: group hover-lift — a multi-table booking renders one cell per row;
  // toggle .mgt-group-hover (index.css, hover-capable media guard) on ALL cells
  // sharing this booking's data-bk so they lift together. DOM-class approach on
  // purpose: React state here would re-render the whole memoized timeline per
  // hover. Booking ids are path-safe ([0-9a-z] + the r…_date recurring shape) —
  // no selector escaping needed. mouseenter/leave don't fire on touch taps
  // (and the CSS is guarded anyway), so touch behaviour is unchanged.
  function setGroupHover(on) {
    document.querySelectorAll('[data-bk="' + b.id + '"]').forEach(function (el) {
      el.classList.toggle("mgt-group-hover", on);
    });
  }

  const says = blockSays(live, { tags, clash, warn, late });

  // v18.3.0 (O1): every handler in one object, so a LEAVING block drops all of
  // them in one place and a handler added later cannot be missed there.
  const handlers = leaving ? null : {
    /* v17.12.0 fix: focusable by KEYBOARD, not by pointer. The browser
       focuses on mousedown and focusing scrolls the element into view — and
       this scroller is the TIMELINE, so the measured jump was 1000–2000px
       SIDEWAYS on a single click. `preventDefault` here suppresses only the
       focus; it does not cancel the click and does not touch pointer events,
       so the 6px drag threshold and the touch hold are untouched (both are
       armed on `pointerdown`, which has already fired). Tab still focuses. */
    onMouseDown: (e) => { e.preventDefault(); },
    onMouseEnter: () => setGroupHover(true),
    onMouseLeave: () => setGroupHover(false),
    onClick: handleClick,
    onTouchStart: onTouchStart,
    onTouchMove: onTouchMove,
    onTouchEnd: onTouchEnd,
    onContextMenu: onCtx,
    onPointerDown: onDragPointerDown,
    onPointerMove: onDragPointerMove,
    onPointerUp: (e) => endDrag(e, true),
    onPointerCancel: (e) => endDrag(e, false),
    /* v17.16.12: the third way a drag can end — belt-and-braces for capture
       lost while this element STAYS MOUNTED, which is the only case it can
       actually help with. /code-review corrected the first version of this
       comment, which justified itself with a mid-drag re-parent (a reshuffle
       moving the booking to another row): that case needs no net and this
       handler could not provide one anyway. React unmounts the Fragment in
       the old row, so `dragDy` is destroyed with the component and nothing
       can strand — and the node is detached before `lostpointercapture`
       fires, where React's root-container listener does not see it. Kept
       because it costs nothing and the teardown is idempotent: on the normal
       path it fires AFTER `pointerup`, by which point `dragRef` is null, so
       it re-clears already-cleared state and commits nothing.
       v18.3.1: ONLY the block's own loss, never a child's. `lostpointercapture`
       BUBBLES, and a touch pointer is implicitly captured to the element the
       finger landed on — the time or name <span>, not the block. Chrome 154
       on the tablet fires `gotpointercapture` for that implicit capture as
       soon as the finger moves at all before the 800ms arm (a 1px tremble),
       so when `beginDrag` moved the capture to the block, the SPAN's loss
       bubbled here and tore down the drag it had just armed: the block lifted
       and then ignored the finger. Measured on the tablet over 11 real drags:
       every failure had that early capture, both successes had none, and a
       CDP touch with one 1px move reproduced it every time. */
    onLostPointerCapture: (e) => { if (e.target === e.currentTarget) endDrag(e, false); },
  };

  return (
    <>
    <div
      ref={elRef}
      // v18.3.0 (O1): a leaving copy takes the ghost's exit (on --ease-in, Plan
      // 01) and loses the hover lift; an arriving block takes the ghost's
      // entrance, which is opacity-only with NO fill — a fill would pin the
      // lift off for good (index.css, mgt-appear).
      className={leaving ? "mgt-blk mgt-ghost-out" : "mgt-hover-scale mgt-blk" + (arriving ? " mgt-appear" : "")}
      data-flip-id={flipId || undefined}
      // v18.16.0: the row this block stands on, for `N` ("a new booking after
      // this one", lib/keyboard.js `focusedBlockOf`). Absent in the Unplaced
      // row, which has no table to book after, and on a leaving copy.
      data-tbl={leaving || homeTable == null ? undefined : homeTable}
      // Not on a leaving copy: setGroupHover lifts every [data-bk] of an id.
      data-bk={leaving ? undefined : b.id}
      aria-hidden={leaving ? true : undefined}
      // v18.5.0: the tags, as the hover title. Each mark inside keeps its own.
      title={leaving || !tags ? undefined : tags}
      {...handlers}
      style={{
        position: "absolute", top: 3, height: sz.rowH - 8 + "px",
        left, width: w,
        // v19.2.0: what must not leave the block is clipped by the box inside it, because
        // the name's label stands beside the block and belongs to it.
        background: bgc, borderRadius: 10,   /* @canvas */
        // v17.8.0: the block owns its ink; every text child inherits it via
        // currentColor. Every fill takes white today (see BLOCK_INK) — the
        // indirection is here because fill and ink are ONE decision, not
        // because the values currently differ.
        color: BLOCK_INK[live.status] || BLOCK_INK.confirmed,
        boxSizing: "border-box",
        cursor: lifted ? "grabbing" : "pointer",
        // v18.3.0 (O1): the other half of "inert while leaving", as on the
        // ghost — a press aimed at the grid behind a fading block reaches it.
        pointerEvents: leaving ? "none" : undefined,
        // v18.14.0 (correction 24, Patryk): always a solid border, 0 or 3px, so it can
        // ease. The shorthand went from "none" to 3px in one frame.
        borderStyle: "solid", borderWidth: rim ? 3 : 0, borderColor: rim || "transparent",
        WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none",
        // v17.0.0 round 7 (Android fix): without this, the browser claims any
        // vertical touch movement on a block for page scroll and fires
        // pointercancel BEFORE the 800ms drag-hold arms — drag never started on
        // MagicOS/Chrome. pan-x keeps horizontal timeline scrolling from a block
        // while reserving vertical gestures for the drag.
        touchAction: "pan-x",
        // v17.10.1: the resting shadow is --shadow-btn-solid (raised, on a
        // theme-invariant BLOCK_BG fill — exactly what that token is for), so
        // the old /* @fixed-fill */ marker is gone with the white-inset literal
        // it was blessing. The DRAG shadow stays a literal: a block lifted under
        // a finger is a one-off depth, not a member of the scale.
        boxShadow: lifted ? "0 10px 24px rgba(0,0,0,0.3)" /* @shadow */ : "var(--shadow-btn-solid)",
        // v17.0.0: while dragging, the inline transform/zIndex/opacity lift the
        // block and follow the pointer (inline transform beats the hover class).
        ...(lifted ? { transform: tx ? "translateX(" + tx.px + "px)" : "translateY(" + dragDy + "px)", zIndex: 30, opacity: 0.85 } : null),
        // v18.3.0 (M4): and it stays above the grid until it LANDS. z-index cannot
        // fade, and dropped on the release frame it slid the travelling block
        // under every later row (measured: a refused drop from i1 passed under the
        // rows below 5A and under the booking's own 5B cell for most of its trip).
        ...(!lifted && settling ? { zIndex: 30 } : null),
        // v15.8.0: reposition eases (seated-shift / reshuffle). v15.8.1: `transform`
        // re-added so the .mgt-hover-scale lift eases again — the inline transition had
        // been overriding the class's `transform 120ms`, making the hover scale instant.
        // v18.3.0 (M4): TL_SETTLE for a moment after a released drag.
        // v18.16.0: a time drag moves in quarter steps, so each step glides on
        // M.tap where a table drag, which follows the finger, has none.
        transition: tx ? "transform " + M.tap : lifted ? "none" : settling ? TL_SETTLE : TL_MOVE
      }}
    >
      {/* v19.2.0 (Patryk): a narrow block takes a finger's width of taps (`tapPads`), the
          height of its row, and looks the same. */}
      {padL + padR > 0 && !leaving ? <div aria-hidden="true" style={{ position: "absolute", top: -3, bottom: -5, left: -padL, right: -padR }} /> : null}
      <div style={{ position: "absolute", inset: 0, borderRadius: "inherit", overflow: "hidden", display: "flex", alignItems: "center" }}>
      <StatusFlow flow={flow} onDone={flowDone} />
      {/* v15.8.2: top-LEFT dog-ear note marker (clear of the right-edge "=" handle). The
          block's overflow:hidden + borderRadius clip it into a clean folded corner. The
          white triangle (14px) sits in the top ~14px of the 36px block, so it never
          overlaps the vertically-centred guest name (`fold`: on two lines it must
          shrink to stay that true). A small dark note/pencil glyph nests
          in the corner where the triangle is thickest. Near-solid white + dark icon give
          strong contrast on every saturated BLOCK_BG fill in both themes. */}
      {/* v18.14.0 (correction 24, Patryk): always drawn, at nothing without a note, so
          the corner grows from the block's own corner and the pencil fades with it. */}
      <div style={{
        position: "absolute", top: 0, left: 0, width: 0, height: 0,
        borderTop: (hasNote ? fold : 0) + "px solid rgba(255,255,255,0.95)",  /* @fixed-fill */
        borderRight: (hasNote ? fold : 0) + "px solid transparent",
        pointerEvents: "none", transition: "border-width " + M.reveal
      }} />
      <svg viewBox="0 0 24 24" width={fold < 11 ? 6 : 8} height={fold < 11 ? 6 : 8} style={{
        position: "absolute", top: "0.5px", left: "0.5px", pointerEvents: "none",
        opacity: hasNote ? 1 : 0, transition: "opacity " + M.reveal
      }}>
        <path
          d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
          fill={"#1f2937" /* @fixed-fill */}
        />
      </svg>
      <BlockLabel b={b} live={live} face={face} says={says} showChip={showChip} freeMin={freeMin} clash={clash} tags={tags} sz={sz} leaving={leaving} onOpen={handleClick} />
      <HandleFace show={hasHandle} right={overPx} ink="inherit" rule="var(--blk-rule)" />
      </div>
      {/* v19.2.0 (Patryk): the rest of the booked time: its dashed outline, the name and the
          size while the block has no room for them, and the part of the button the block has
          not reached. A child of the block, so a tap, a hold and a drag anywhere on it are
          the block's, and it goes where the block goes: a drag, a drop, a swap, a hover. In a List card's ink, since it stands on the
          card. Mounted from the tap (`live`) at no width, in px, and eased as the block's
          own width is, so its right edge never moves while the block draws back. The block's
          own label says the name, so this is not said twice. */}
      {seated || live.status === "seated" ? (
        <div aria-hidden="true" style={{
          position: "absolute", top: 0, bottom: 0, left: "calc(100% + " + (rim ? 3 : 0) + "px)", width: restPx,
          overflow: "hidden", color: S.text, transition: "width " + M.shift
        }}>
          {/* The booked time's dashed outline. It comes as the block draws back and goes from
              the tap, never under a block that is still whole. */}
          <div style={{
            position: "absolute", inset: 0, boxSizing: "border-box", borderRadius: "0 10px 10px 0",   /* @canvas */
            border: "2px dashed " + BLOCK_BG.seated, borderLeft: 0,
            opacity: seated && live.status === "seated" ? 1 : 0, transition: "opacity " + M.move
          }} />
          <div style={{
            position: "absolute", top: 0, bottom: 0, left: OUT_GAP, width: Math.max(0, restPx - 2 * OUT_GAP - (hasHandle ? HANDLE_W : 0)),
            display: "flex", alignItems: "center",
            opacity: nameOut ? 1 : 0, transition: "opacity " + M.move + (nameOut ? " var(--t-move)" : "")
          }}>
            <span style={{ minWidth: 0, fontSize: sz.name, fontWeight: FW.bold, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{b.name}</span>
            {ringOut ? <SizeRing n={b.size} rim="var(--chip-neutral-border)" style={{ marginLeft: 6, ...sz.ringStyle }} /> : null}
          </div>
          <HandleFace show={hasHandle && live.status === "seated"} right={0} ink="inherit" rule={BLOCK_BG.seated} />
        </div>
      ) : null}
      {/* The manual-assign button: one real <button> over the two drawings of it, so its
          place is one place whichever of them shows. v17.12.0: OUTSIDE the button-role
          wrapper, whose children are presentational. The UA look is reset; the block lifts
          as a group (data-bk), so it takes no lift of its own. */}
      <button /* @no-lift the block already lifts as a group (data-bk) — a nested lift double-scales */
        type="button"
        tabIndex={leaving || !hasHandle ? -1 : undefined}
        aria-hidden={hasHandle ? undefined : true}
        onClick={leaving ? undefined : (e) => { e.stopPropagation(); onManual(b.id); }}
        title={"Choose tables for " + (b.name || "(no name)") + " by hand"}
        aria-label={"Assign tables for " + b.name}
        style={{
          position: "absolute", top: 0, bottom: 0, right: overPx, width: HANDLE_W, padding: 0,
          background: "none", border: 0, cursor: "pointer",
          visibility: hasHandle ? "visible" : "hidden", transition: "right " + M.shift
        }}
      />
    </div>
    {/* v18.16.0: the time this drag would give the booking, with its table: the
        cell marker's chip, standing at the block's leading edge, which is the
        start it names. A SIBLING of the block, not a child: the block clips its
        content and is drawn at 0.85 while lifted, and this has to be read at a
        glance over whatever is behind it. Placed by the minute rather than by
        the block's offset, so after the release it fades where it stood while
        the block's own `left` moves under it (or eases home, on a refusal).
        Below the row's warning (31), which matters more than the time when the
        two meet at the left of the view. */}
    <Presence
      show={!!tx}
      inClass="mgt-appear"
      outClass="mgt-ghost-out"
      style={{
        position: "absolute", top: 0, bottom: 2, left: dragX ? pct(dragX.mins) : left, zIndex: 30,
        paddingLeft: SP.tight, display: "flex", alignItems: "center", pointerEvents: "none",
        transition: "left " + M.tap
      }}
    >
      {dragX ? <span aria-hidden="true" style={{ display: "flex" }}><CellChip tableId={homeTable} time={toTime(dragX.mins)} sz={sz} /></span> : null}
    </Presence>
    </>
  );
}
