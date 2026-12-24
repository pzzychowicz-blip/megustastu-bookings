// src/components/TimelineBlock.jsx
//
// One booking on the Timeline's grid: its box, its outline once it is seated, its hold,
// tap and drag. What it shows is decided by `blockFace` (lib/block-face.js). TimelineView
// draws one per table row a booking stands in, and one in the Unplaced row. (v19.3.0, #17:
// it was the first half of TimelineView.jsx.)

import { useRef, useLayoutEffect } from "react";
import { BLOCK_BG, BLOCK_INK, M, FW, SP } from "../lib/constants";
import { useStatusFlow } from "../hooks/useStatusFlow";
import { useBlockDrag } from "../hooks/useBlockDrag";
import { StatusFlow } from "./StatusFlow";
import { toTime, pct } from "../lib/booking-logic";
import { blockFace, blockSays } from "../lib/block-face";
import { TL_MOVE, TL_SETTLE, HANDLE_W, TL_NORMAL } from "../lib/timeline-look";
import { railFlagsOf, hasNoteCorner } from "./blockFlags";
import { BlockLabel } from "./BlockLabel";
import { SeatedOutline } from "./SeatedOutline";
import { HandleFace } from "./HandleFace";
import { CellChip } from "./CellChip";
import { Presence, textWidth } from "./atoms";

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
//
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
  const { left, w, rim, fold, seated, hasHandle, overPx } = face;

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

  const says = blockSays(live, { tags, clash, warn, late });

  const { handlers, press, lifted, tx, dragX, dragDy, settling } = useBlockDrag({
    elRef, b, live, leaving, flipId, homeTable, totalMins, onEdit, setQuickStatus, handOffQuick,
    tableAtY, setDragHover, onDropOnTable, seedFlip, onRetime, setDragTime, syncGridScroll
  });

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
      <BlockLabel b={b} live={live} face={face} says={says} showChip={showChip} freeMin={freeMin} clash={clash} tags={tags} sz={sz} leaving={leaving} onOpen={press} />
      <HandleFace show={hasHandle} right={overPx} ink="inherit" rule="var(--blk-rule)" />
      </div>
      {/* The rest of the booked time (SeatedOutline.jsx): a child of the block, so nothing the
          block does leaves it behind. Mounted from the tap (`live`). */}
      {seated || live.status === "seated" ? <SeatedOutline b={b} live={live} face={face} sz={sz} /> : null}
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
