// src/components/TimelineView.jsx
// Timeline (Gantt-style) view of the day's bookings — horizontal scrollable
// grid with one row per table, blocks rendered as positioned divs along a
// time axis (OPEN – GRID_CLOSE, i.e. 13:00 – 23:00). Tap a block to edit,
// tap the assign handle on a block to manually assign tables, long-press to
// change status, tap a table label on the left to block / unblock.
//
// Sub-components (ALL module-scope as of v17.1.0 — an inline component is a
// new type every render and React remounts its whole subtree):
//   • GridLines     — vertical hour / quarter-hour lines, drawn into each row.
//   • TimelineBlock — one booking, in TimelineBlock.jsx since v19.3.0.
//   • BlockBar      — one table-block (date+from+to range) drawn as a striped
//                     red bar with a "blocked" caption.
//
// Follow-now mode (today only) auto-scrolls the grid so the current minute
// sits `followLeadMins` from the left edge, and bumps zoom to `followZoom` if
// it's below that (both per-device Settings since v17.2.0; were 30 min / 4×).
// `scrollPosRef` (a ref owned by BookingApp) persists scroll position across
// renders without triggering re-renders on scroll — this is why the scroll
// handler writes directly to the ref rather than calling setState.
//
// Long-press status popup (`quickStatus`) is a fixed-position overlay at
// z-index 300 — sits above the timeline content but below all modals
// (Settings = 200 base, ReminderEditor = 250, popups = 300; modals win
// because they paint on top of the page after this in the React tree).
//
// Phase B4 (v15-refactor): extracted from App.jsx and converted RC() → JSX.
// Behaviour, output markup, and all inline styles are byte-identical to the
// original.
//
// Phase C1 (v15-refactor): helper consolidation + cleanup.
//   • `pct` and `liveDur` (now `liveBarDur`) moved to booking-logic.js.
//   • Unused `blockEl = useRef(null)` dropped from the `Block` sub-component.
//   • Follow-now button now reads "Following" when active and "Follow" when
//     idle — fixes the previous "Follow"/"Follow" duplicate that relied on
//     colour alone to convey state.

import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, useImperativeHandle, memo, Fragment } from "react";
import { createPortal } from "react-dom";
import {
  OPEN, GRID_CLOSE, QUARTER_HOURS,
  LABEL_W, H, STATUS_COLORS, BLOCK_BG, BLOCK_INK,
  S, TBL, TIMELINE_TABLES, R, M, FW, IC, SP, RIM_SOLID, exitHold } from "../lib/constants";
import { useStatusBeat } from "../hooks/useStatusBeat";
import { drawnList } from "../lib/status-beat";
import { TimelineBlock } from "./TimelineBlock"; // v19.3.0
import { CellChip } from "./CellChip";
import { toMins, toTime, isIn, pct, liveBarDur, isReadableBlock, guestsLabel, firstStartOf } from "../lib/booking-logic";
import { chipRoomFor, dayFlagsOf } from "./blockFlags";
import { FoldRows } from "./FoldRows";
import { noShowMap, identityKey, bookingTags, tagLine } from "../lib/customers";
import { Reveal, useFlip, SizeRing, ModalPresence, Presence, ALERT_TONES } from "./atoms";
import { TimelineZoomControls } from "./TimelineZoomControls";
import { TimelineRowControls } from "./TimelineRowControls"; // v19.1.0
import { RowEdge } from "./RowEdge"; // v19.1.0
import { FullCardButton } from "./FullCardButton"; // v19.1.0
import { OptimiserControls } from "./OptimiserControls";
import { useRevealRows } from "../hooks/useRevealRows";
import { useEnterLeave } from "../hooks/useEnterLeave";
import { WaitIcon, AssignIcon, StatusIcon } from "./Icons";
import { QuickStatusPopup } from "./QuickStatusPopup";
import { EmptyDay } from "./EmptyDay";
import { hourLabelAt, isHourMark } from "../lib/time-grid";
import { visibleRail, tapPads, roomAfter } from "../lib/block-layout";
import { waiting } from "../lib/block-face"; // v19.3.0
import { TL_MOVE, HOUR_PILL, FLAG_PX, TL_NORMAL, TL_LARGE, sizedTo, shortChipFits } from "../lib/timeline-look";
import { useRowFit } from "../hooks/useRowFit";
import { FIT_ROW_MIN } from "../lib/row-fit";
import { unplacedOf, primaryGridTable, packLanes, unplacedHeight } from "../lib/unplaced";
import { rowProbeY } from "../lib/edge-scroll";
import { afterFrame, everyFrame, pageHidden } from "../lib/after-frame";
import { CELL_MINS, cellAt, cellOffer } from "../lib/cell-offer";

const NO_PAD = { left: 0, right: 0 };
// ── DropHint — v18.14.0 (H5): the row says what the release will do ──────────
// Sits at the row's left end and stays there as the row scrolls, and above the
// dragged block (30), which would otherwise cover it whenever a party starts at
// the left of the view. `aria-hidden` because a drag is pointer-only, and the
// toast that follows the release is the announced result.
//
// The ruler's opaque surface under the role's tint, with the role's border as
// the edge: the row wears the same tint, so the tint alone would leave the words
// floating on it, and a tint over a block is unreadable.
// v18.14.0 (correction 17): a check that changes the words fades the new ones in,
// because they replace the old ones under a finger that has stopped moving, and
// the change is the news. The row's tint eases on its own transition.
const DROP_REST_MS = 200;  // still for this long, and the row asks the real plan
const DROP_REST_SLOP = 8;  // a resting finger trembles; this far is a move
const NO_CHECKS = {};      // one object, so the end of a drag cannot re-render it again
function hintRole(hint) {
  return !hint || !hint.text ? null : hint.tone === "danger" ? ALERT_TONES.danger : ALERT_TONES.warn;
}
function DropHint({ hint, sz }) {
  const role = hintRole(hint);
  return (
    <Presence
      show={!!role}
      inClass="mgt-appear"
      outClass="mgt-ghost-out"
      style={{ position: "sticky", left: SP.snug, zIndex: 31, width: "fit-content", maxWidth: "100%", height: "100%", display: "flex", alignItems: "center", pointerEvents: "none" }}
    >
      {role ? (
        <div key={hint.text} className={hint.corrects ? "mgt-appear" : undefined} aria-hidden="true" style={{
          padding: "4px 8px", borderRadius: R.pill, whiteSpace: "nowrap",
          fontSize: sz.legend, fontWeight: FW.semi, color: role.tone,
          background: "linear-gradient(" + role.tint + ", " + role.tint + "), var(--tl-ruler-bg)",
          border: "1px solid " + (hint.tone === "danger" ? "var(--danger-border)" : "var(--warn-border)")
        }}>{hint.text}</div>
      ) : null}
    </Presence>
  );
}

// ── GridLines / BlockBar — hoisted to module scope (v17.1.0 perf) ────────────
// These were inline components inside TimelineView, which made React see a NEW
// component TYPE every render — so their entire subtrees (≈40 grid-line divs ×
// 13 rows) were UNMOUNTED and REBUILT on every render (every form keystroke,
// every 15s tick). Same bug class as the v15.8.0 TimelineBlock hoist. Both read
// the live bindings (QUARTER_HOURS / OPEN / GRID_CLOSE via pct) at render time,
// so hoisting preserves the operating-hours reactivity; BlockBar's former
// `totalMins` closure is now a prop.
function GridLines() {
  return (
    <div data-grid-lines="" style={{ position: "absolute", inset: 0 }}>
      {QUARTER_HOURS.map((m) => {
        const isH = isHourMark(m);
        return (
          <div
            key={m}
            style={{
              position: "absolute", top: 0, bottom: 0, left: pct(m),
              borderLeft: isH ? "2px solid var(--tl-gridline-hour)" : "0.5px solid var(--tl-gridline-quarter)",
              opacity: 1
            }}
          />
        );
      })}
      <div style={{
        position: "absolute", top: 0, bottom: 0, right: 0,
        borderLeft: "2px solid var(--tl-gridline-hour)"
      }} />
    </div>
  );
}

// ── ClashBand (v17.11.0) — the minutes two bookings both claim ───────────────
// The review's finding was not that a double-booking is unlabelled; it is that
// the timeline actively DRAWS IT AS SOMETHING ELSE. The two blocks share a row,
// the later one paints over the earlier, and what is left on screen is two tidy
// consecutive sittings. Measured on a seeded day: 288px of overlap, hidden.
//
// A marker on each block says "this booking is in a clash". Only a band across
// the shared span says WHICH MINUTES are double-claimed, which is the thing the
// painting-over destroyed and the thing a host needs to decide what to move.
//
// Drawn AFTER the blocks, so it paints on top of whichever one is hiding the
// other — being underneath would reproduce the very problem.
//
// It is an UNDERLINE, not a wash, and the first version was the wash. Full
// height at 0.55 with a hatch, it marked the span correctly and sat directly on
// the later booking's name and start-time chip: "20:30 Rita Ca…" went behind
// diagonal stripes. A marker that obscures the label it is warning about has
// traded one unreadable block for another, which is the same defect this whole
// change is about — and there is no opacity that fixes it, because anything
// faint enough to read through is too faint to be the alarm.
//
// So it is a 5px stripe INSIDE the block, low enough to clear the label (which
// is vertically centred, measured to end ~4px above it) and high enough to
// clear the block's own 3px border. That gap is the whole point of the
// placement: the border is ALSO danger red, so a stripe flush against it just
// read as a thicker border and added nothing. Tried at the row's bottom edge
// first, where the 5px of gutter left by the blocks' `top: 3` / `ROW_H - 8`
// inset is not enough to separate them.
//
// Solid rather than the blocked bar's hatch: at 5px a 45° stripe reads as
// noise, and the two bands mean different things anyway — blocked is a table
// taken out of service, this is two parties promised the same minutes.
//
// What it is actually FOR, which the border cannot do: the stripe runs from the
// later booking's start to the EARLIER one's end, so its right-hand edge is the
// exact minute the earlier booking finishes — the fact the later block is
// painting over. Verified live: the stripe ends at Pau's right edge, 72px short
// of Rita's, on a pair where Pau is otherwise invisible past 20:30.
//
// v18.14.0 (D1): on a two-line day the label fills the block, so "low enough to
// clear the label" moves. Measured: at the old height the stripe covered the lower
// half of "20:30". It drops 3px onto the bottom border, clear of the digits, and
// the casing is what keeps it a stripe there rather than a thicker border.
function ClashBand({ from, to, totalMins, twoLine = false, open = true }) {
  const left = pct(from);
  const w = Math.max(((to - from) / totalMins) * 100, 0.5) + "%";
  return (
    <div aria-hidden="true" style={{
      position: "absolute", bottom: 8, height: 4,   /* @canvas */
      left, width: w,
      transform: twoLine ? "translateY(3px)" : "none", opacity: open ? 1 : 0,
      transition: "transform " + M.reveal + ", opacity " + M.move,
      background: "var(--tl-clash-a)",
      // /code-review fix: a 1px casing, because the red core does NOT contrast
      // with the fills it is drawn on — 1.02:1 on a seated block, 1.34 on a
      // confirmed one. A zero-blur ring is not a drop shadow (check:style's
      // rule 6 matches non-zero blur by construction) and it is the standard
      // way to make a marker read over a variable background: the boundary
      // carries 1.4.11's 3:1, the fill carries the meaning.
      boxShadow: "0 0 0 1px var(--tl-clash-edge)",
      borderRadius: R.pill,
      pointerEvents: "none"
    }} />
  );
}

const NO_SPANS = [];

// v18.14.0 (correction 24, Patryk): a row's bands fade in and out, on the border's
// speed, so the two read as one change. An id carries a band's whole geometry, which is
// what lets a span that has gone be drawn on its way out.
function ClashBands({ spans, totalMins, twoLine, date, quiet }) {
  const { renderIds, openIds } = useRevealRows(spans.map((sp) => sp.from + "-" + sp.to), date, { speed: "move", quiet });
  return renderIds.map((id) => {
    const [from, to] = id.split("-").map(Number);
    return <ClashBand key={id} from={from} to={to} totalMins={totalMins} twoLine={twoLine} open={openIds.has(id)} />;
  });
}

function BlockBar({ bl, totalMins, sz }) {
  const bS = bl.allDay ? OPEN * 60 : toMins(bl.from);
  const bE = bl.allDay ? GRID_CLOSE * 60 : toMins(bl.to);
  const left = pct(bS);
  const w = Math.max(((bE - bS) / totalMins) * 100, 0.5) + "%";
  return (
    <div style={{
      position: "absolute", top: 1, height: sz.rowH - 4 + "px",
      left, width: w, transition: "height " + M.shift,
      background: "repeating-linear-gradient(45deg,var(--tl-blocked-a),var(--tl-blocked-a) 4px,var(--tl-blocked-b) 4px,var(--tl-blocked-b) 8px)",
      borderRadius: 4, opacity: 0.6,   /* @canvas */
      display: "flex", alignItems: "center", justifyContent: "center",
      pointerEvents: "none"
    }}>
      <span style={{ fontSize: sz.note, fontWeight: FW.bold, color: "var(--text-on-accent)", textTransform: "uppercase", letterSpacing: 1 }}>
        blocked
      </span>
    </div>
  );
}

// ── v17.8.0: waitlist ghost block (restyled v17.8.0) ─────────────────────────
// A preview of where a waiting party WOULD go, drawn on the table row that
// waitAvail picked for them.
//
// v17.8.0: it IS a pending block now — same geometry, radius, border, shadow,
// label typography and label GRAMMAR ("Name (size)") as TimelineBlock, in
// BLOCK_BG.pending because a waiting party is precisely awaiting a decision —
// and the whole element is simply turned down with `opacity`.
//
// The v17.8.0 version instead layered a 0.3-alpha fill under a full-strength
// label, and got two things wrong. The label had to pick its own colour, so it
// used `--text-secondary` — a token that INVERTS between themes, which is why
// the ghost's text visibly changed colour on a theme flip while every real
// block's `--text-on-accent` stayed put. And with its own font size, weight and
// separator it read as a different kind of object rather than a quieter version
// of the same one. Dimming the whole block fixes both at once: nothing has to
// choose a second set of values, so nothing can drift from the block it mirrors.
//
// The ⏳ follows the block's own marker convention — preferred, repeat no-show,
// locked, deposit and overstay are all drawn marks on the same block (v17.9.0
// moved the last four off the label string) — rather than inventing a badge
// that only the ghost uses.
//
// `resh` = the match only exists AFTER re-optimising (the reshuffling trialFits
// branch in App's waitAvail effect). Those tables can be visibly occupied right
// now, so it is dimmer still and takes a dashed edge in the block's own
// rgba-white border family: "there is room here, once the day is re-shuffled".
//
// Hoisted to module scope per CLAUDE.md's inline-sub-component rule (a component
// defined inside another's body is a new TYPE every render → full remount).
function WaitGhost({ g, totalMins, pxPerMin = 1, onBook, leaving = false, focusFallbackRef = null, sz = TL_NORMAL }) {
  // v17.15.3: a LEAVING cell is still mounted (useRevealRows holds it so this
  // fade can finish) but its ghost is already gone from waitGhosts, so `g` is
  // undefined. Cache the last real one, the `last.current` idiom Presence uses
  // — BlockModal gets the same thing free because Reveal caches its children,
  // and there is no Reveal here.
  const last = useRef(null);
  const elRef = useRef(null);
  if (g) last.current = g;
  g = g || last.current;
  // /code-review: hand focus back when a ghost leaves while HOLDING it. Going
  // inert means `aria-hidden`, and an element that is focused AND hidden from
  // the a11y tree is a state assistive tech is not required to make sense of —
  // then it unmounts and focus falls to <body>, dropping the keyboard user at
  // the top of the document. Reachable: Tab onto a ghost to consider it, and
  // the match evaporates (the quarter ticks, the party is booked from the
  // panel, the table gets blocked) before you press Enter.
  //
  // The target is the grid SCROLLER, which takes tabIndex={-1} for exactly this
  // — the `<main tabIndex={-1}>` skip-link precedent: programmatically
  // focusable, never in the tab order. Focus lands in the timeline, so the next
  // Tab continues from here instead of restarting. `preventScroll` because
  // focusing otherwise scrolls the target into view, which on a horizontal
  // scroller would yank the grid sideways under the user.
  //
  // Must sit ABOVE the two early returns below — hooks run unconditionally.
  useLayoutEffect(() => {
    if (!leaving) return;
    const el = elRef.current;
    if (!el || document.activeElement !== el) return;
    const fb = focusFallbackRef && focusFallbackRef.current;
    if (fb) fb.focus({ preventScroll: true });
    else el.blur();
  }, [leaving, focusFallbackRef]);
  if (!g) return null;
  const gS = toMins(g.time);
  // Clamp to the grid's right edge, exactly as the turnaround tail does — an
  // absolutely-positioned child past GRID_CLOSE still counts toward the
  // scroller's scrollWidth and would add empty scroll that grows with zoom.
  const gE = Math.min(gS + g.dur, GRID_CLOSE * 60);
  const mins = gE - gS;
  if (mins <= 0) return null;
  // v17.9.1: the ring follows the block's width budget, for the reason this whole
  // component exists — a quieter version of X dims X, it does not re-specify it.
  // A ghost that kept piling its ring where the block it mirrors had stopped
  // would be re-specifying by omission. Only the ring half applies: a ghost has
  // no flags and no handle, and its time chip is unconditional because the time
  // IS the proposal (a ghost without one says nothing).
  const { showRing } = visibleRail(
    mins * pxPerMin, sz.chipPx + FLAG_PX + sz.nameMinPx, sz.ringPx, FLAG_PX, []
  );
  // v17.8.0 correction: group hover-lift, TimelineBlock's mechanism verbatim.
  // A ghost for a party that needs two tables renders one cell per row exactly
  // as a real multi-table booking does, so hovering one cell has to lift both —
  // otherwise the ghost breaks the very block behaviour it is a quiet copy of.
  // Own attribute rather than data-bk: a waitlist id and a booking id come from
  // the same genId(), and one shared namespace is one collision away from a
  // ghost lifting an unrelated booking.
  function setGroupHover(on) {
    document.querySelectorAll('[data-wg="' + g.id + '"]').forEach(function (el) {
      el.classList.toggle("mgt-group-hover", on);
    });
  }

  return (
    <div
      // mgt-appear: a ghost is a SUGGESTION that comes and goes as the day's
      // availability shifts — a party joins the waitlist, a table completes, the
      // clock crosses a quarter — so it should arrive rather than blink into
      // existence next to blocks that never move on their own.
      //
      // v17.15.3: and it now LEAVES the same way. v17.8.0 called the asymmetry
      // deliberate, on the grounds that a ghost disappears when a real booking
      // takes that table and the eye belongs on the block that appeared. That
      // argument is sound and covers exactly ONE of the four ways a ghost goes;
      // in the other three — the party leaves the waitlist, the clock crosses a
      // quarter, the table gets blocked, the match moves to another table —
      // nothing replaces it and it simply blinked out.
      //
      // The booking case still needs no special handling, and not by luck: the
      // ghosts in a row are rendered BEFORE the real blocks (see the row below),
      // so a ghost fading underneath the block that replaced it is hidden by
      // paint order. Measured in DEV, not assumed.
      //
      // mgt-ghost-out is mgt-appear's exact mirror — see index.css for why it
      // alone takes `forwards`.
      ref={elRef}
      className={"mgt-blk " + (leaving ? "mgt-ghost-out" : "mgt-hover-scale mgt-appear")}
      data-wg={g.id}
      /* v17.12.0: a ghost is a proposal you can accept, so it is a button like
         the blocks around it. Its name says WAITING first — the dimming and the
         ⏳ are the only things separating it from a real booking visually, and
         neither survives being read aloud. */
      /* v17.15.3: a departing ghost is INERT. For the length of its hold it
         would otherwise still be a focusable button offering to book a party
         that may have just left the waitlist. */
      role={leaving ? undefined : "button"}
      tabIndex={leaving ? -1 : 0}
      aria-hidden={leaving ? true : undefined}
      aria-label={leaving ? undefined
        : "Waiting: " + g.name + ", " + guestsLabel(g.size)
        + ", " + g.time + (g.resh ? ", fits after re-optimising" : "") + ". Book this table."}
      onKeyDown={leaving ? undefined : (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onBook(g.id);
      }}
      /* Same as TimelineBlock above: keyboard-focusable, not pointer-focusable. */
      onMouseDown={(e) => { e.preventDefault(); }}
      onMouseEnter={leaving ? undefined : () => setGroupHover(true)}
      onMouseLeave={leaving ? undefined : () => setGroupHover(false)}
      onClick={leaving ? undefined : () => onBook(g.id)}
      /* v18.2.0 phase 43 (C2): the hover title says "25 guests", as the
         spoken label above it does — it said "(25)", which phase 38's sweep
         for "pax" could not see.
         v18.18.0 (Part 2 batch 3, Patryk): rewritten to the hover rules, a
         verb first and no full stop. It read "Waiting: …. Tap to book.", and
         a tooltip is a mouse's. */
      title={"Book " + g.name + " from the waitlist: " + guestsLabel(g.size) + ", at " + g.time
        + (g.resh ? ", fits after re-optimising" : "")}
      style={{
        // Geometry, radius, border, shadow: TimelineBlock's, verbatim.
        position: "absolute", top: 3, height: (sz.rowH - 8) + "px",
        left: pct(gS), width: Math.max((mins / totalMins) * 100, 0.3) + "%",
        background: BLOCK_BG.pending, borderRadius: 10, overflow: "hidden",   /* @canvas */
        // v17.15.3: the other half of "inert while leaving" — the handlers are
        // gone above, this stops it swallowing a press aimed at what is behind.
        pointerEvents: leaving ? "none" : undefined,
        // Dims the real block, does not re-specify it — so it takes the pending
        // fill's ink too, or the v17.8.0 contrast pass would have fixed the
        // block and left its own ghost white-on-yellow.
        color: BLOCK_INK.pending,
        display: "flex", alignItems: "center", boxSizing: "border-box",
        border: g.resh ? "1px dashed var(--rim-solid-strong)" : RIM_SOLID,
        boxShadow: "var(--shadow-btn-solid)",
        cursor: "pointer",
        // The one deliberate difference from a real block. A reshuffle-only match
        // is turned down further because it can sit over a table that is visibly
        // occupied right now.
        opacity: g.resh ? 0.4 : 0.55,
        transition: TL_MOVE
      }}
    >
      {/* The start-time chip, in TimelineBlock's exact chip style. A real block
          wears it on the name's line only when the whole day's blocks are wide
          enough (the all-or-nothing `chipsOn` rule), and otherwise under the name;
          a ghost has one line and always shows it there, because the time
          is the entire proposal — a ghost without one says nothing useful. */}
      <span style={{
        ...HOUR_PILL,
        fontSize: sz.time, flexShrink: 0, marginLeft: 6, lineHeight: sz.timeLine + "px", fontWeight: FW.medium
      }}>{g.time}</span>
      {/* v17.8.0 correction: the ⏳ sits BETWEEN the time and the name, not
          trailing it. Trailing, it was the first thing the ellipsis ate — the
          marker that says "this is a proposal, not a booking" vanished on
          exactly the narrow blocks where the dimming is hardest to read. Here
          it is fixed-width and unclippable, and it lines up with the marker
          column a real block uses for its preferred-tables star. */}
      <span aria-hidden="true" style={{
        flexShrink: 0, marginLeft: 6, display: "flex", alignItems: "center"
      }}><WaitIcon size={IC.control} /></span>
      {/* v17.9.0: the name span and the size ring, TimelineBlock's verbatim —
          when the block stopped concatenating "(size)" into its label, the
          ghost had to stop too, or the "dims X, does not re-specify X" rule
          this component is built on would have lasted exactly one version. */}
      <span style={{
        flex: "1 1 0%", minWidth: 0, paddingLeft: 4, paddingRight: 8,
        display: "flex", alignItems: "center", position: "relative"
      }}>
        <span style={{
          minWidth: 0, fontSize: sz.name, fontWeight: FW.bold,
          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis"
        }}>{g.name}</span>
        {showRing ? <SizeRing n={g.size} style={{ marginLeft: 6, ...sz.ringStyle }} /> : null}
      </span>
    </div>
  );
}

// ── CellMarker — v18.16.0: the lit quarter and its label ─────────────────────
// ONE marker for the whole grid, and its state is its own: the view tells it
// where to be through a handle (`show` / `hide`), so a pointer crossing cells
// re-renders this leaf and never the grid (13 rows of blocks, memoised for
// exactly this reason; the group hover is a DOM class for the same one). No
// per-cell DOM either: 13 rows × 40 quarters would be 500 nodes to say "here".
//
// Two ways in, by what the pointer can do:
//   • a MOUSE hovers: the marker follows it, takes no events itself
//     (`pointerEvents: none`, or the chip would sit between the pointer and the
//     next cell), and the click on the grid is what opens the form;
//   • a FINGER has no hover, so its first tap SELECTS the cell (`tap`) and shows
//     what a second tap will do; the marker is then a real button, cell and chip
//     together, and that second tap is a plain click on it. Wet hands and a busy
//     pass: a stray touch on the grid must not open a form (Patryk).
//
// A selected cell is let go by a press anywhere else and by any scroll, both
// heard in the capture phase, because the grid's own scroller and the page's are
// different elements and a tap on a block never reaches a listener down here.
// A scroll lets a HOVERED one go too (/code-review): the marker lives in the
// grid, so a wheel or trackpad scroll carried the lit cell away from a mouse
// that had not moved, and Chrome sends no pointermove after a scroll to bring
// it back. Measured on DEV: 120px of scroll and the chip still read "1 · 13:15"
// over a pointer standing on 14:15, which is what a click would have booked.
// The next move of the mouse lights the cell it is really over.
//
// `tabIndex={-1}`: a keyboard has no cell under it, and `N` is its door. The
// button stays in the accessibility tree while shown, so a screen reader on a
// touch device finds "New booking, table 5, 18:15" after the first tap.
function sameCell(a, b) {
  return a.tableId === b.tableId && a.mins === b.mins && a.top === b.top && a.height === b.height
    && a.flip === b.flip && a.tap === b.tap;
}
function CellMarker({ ref, sz, totalMins, onOpen }) {
  const [cell, setCell] = useState(null);     // kept after `hide`, for the fade out
  const [shown, setShown] = useState(false);
  const btnRef = useRef(null);
  useImperativeHandle(ref, () => ({
    show(next) { setCell((c) => (c && sameCell(c, next) ? c : next)); setShown(true); },
    hide() { setShown(false); }
  }), []);
  const tapLive = shown && !!cell && cell.tap;
  useEffect(() => {
    if (!tapLive) return undefined;
    function away(e) { if (!(btnRef.current && btnRef.current.contains(e.target))) setShown(false); }
    window.addEventListener("pointerdown", away, true);
    return () => { window.removeEventListener("pointerdown", away, true); };
  }, [tapLive]);
  useEffect(() => {
    if (!shown) return undefined;
    function gone() { setShown(false); }
    window.addEventListener("scroll", gone, true);
    return () => { window.removeEventListener("scroll", gone, true); };
  }, [shown]);
  if (!cell) return null;
  const leftPct = ((cell.mins - OPEN * 60) / totalMins) * 100;
  const widthPct = (CELL_MINS / totalMins) * 100;
  // The chip stands beside its cell, clear of it by the gap, so the lit quarter
  // stays visible; near the right end of what is on screen it stands on the left.
  // The cell's width is the button's own padding, as a PERCENTAGE: padding
  // resolves against the containing block's width, which is this marker's box,
  // the whole grid. A pixel width read at the pointer event was stale for the
  // length of a zoom's ease (measured on DEV: 42px against a cell that settled
  // at 36), and this one cannot be.
  const pad = "calc(" + widthPct + "% + " + SP.tight + "px)";
  const side = cell.flip
    ? { right: (100 - leftPct - widthPct) + "%", paddingRight: pad }
    : { left: leftPct + "%", paddingLeft: pad };
  return (
    <Presence
      show={shown}
      inClass="mgt-appear"
      outClass="mgt-ghost-out"
      style={{ position: "absolute", left: 0, right: 0, top: cell.top, height: cell.height, zIndex: 5, pointerEvents: "none" }}
    >
      {/* The row's own 2px rule stays the row's: the light stops above it. */}
      <div aria-hidden="true" style={{
        position: "absolute", top: 0, bottom: 2, left: leftPct + "%", width: widthPct + "%",
        background: "var(--bg-ac-hover)"
      }} />
      <button /* @no-lift the marker IS the cell under the pointer: a lift would slide the chip off the quarter it names */
        ref={btnRef}
        type="button"
        tabIndex={-1}
        aria-hidden={shown ? undefined : true}
        aria-label={"New booking, table " + cell.tableId + ", " + cell.time}
        title={"Start a new booking at table " + cell.tableId + ", " + cell.time}
        onClick={() => { setShown(false); onOpen(cell.tableId, cell.time); }}
        style={{
          position: "absolute", top: 0, height: "100%",
          paddingBlock: 0, margin: 0, ...side,
          background: "none", border: 0, font: "inherit", color: "inherit",
          display: "flex", alignItems: "center", cursor: "pointer",
          pointerEvents: shown && cell.tap ? "auto" : "none"
        }}
      >
        <CellChip tableId={cell.tableId} time={cell.time} sz={sz} />
      </button>
    </Presence>
  );
}

// v18.14.0 (H6): keeps the ruler's clipped inner over the grid's minute. Out here
// because a function in the component body that calls it stops counting as stable
// to the deps rule, which `centerNow` has to.
function syncRuler(grid, clip) {
  if (grid && clip) clip.scrollLeft = grid.scrollLeft;
}

// v17.1.0 perf: React.memo — BookingApp re-renders on every form keystroke /
// banner tick, and the timeline is its heaviest subtree. All function props are
// the stable VA wrappers (App.jsx viewActionsRef pattern); `hoursSig` and
// `layoutSig` are identity-only props that bust the memo when the operating
// hours or table layout change (this component reads OPEN/GRID_CLOSE/
// QUARTER_HOURS/TIMELINE_TABLES as live module bindings the memo can't see).
// v18.3.0 (O1): the default for the four maps useEnterLeave snapshots from.
// A `= {}` default is a NEW object on every call, and the hook compares those
// maps by identity — so an omitted prop would re-run its diff on every pass of
// the body, forever ("Too many re-renders"). App passes all four; this makes a
// caller that does not (a preview, a test) safe too.
const NO_MARKS = Object.freeze({});

export const TimelineView = memo(function TimelineView({
  bookings, date, onEdit, onManual, onStatus,
  blocks = [], onBlock, nowMins = 0, warnings = NO_MARKS,
  // v17.11.0: double-bookings on the viewed day, from App's findClashes memo.
  //   clashes    {bookingId: {names:[…], tables:[…]}} — the block's marker/border
  //   clashSpans {tableId: [{from,to}…]}              — the hatched overlap bands
  // Two shapes because they answer two questions: which BOOKINGS are in a clash,
  // and which MINUTES of which ROW are double-claimed. Deriving one from the
  // other here would mean re-running the pair scan in the render path.
  clashes = NO_MARKS, clashSpans = {},
  // v18.5.0: the tag list and App's guest-tag map, for the block's title.
  tagList = null, guestTags = null,
  // v17.11.0: the empty-day prompt (EmptyDay.jsx), which shipped in List only.
  // v17.14.0: `emptyWalkin`, not `onWalkin` — PlanView already had an
  // `onWalkin(tableId)` of its own for its table popover, so the empty-day
  // callback had two names across three views and the next surface would have
  // guessed wrong and got a silently missing button. One input, one name.
  onNew = null, emptyWalkin = null, dayClosed = false, isEmpty = false,
  // v17.16.2: TODAY (App's single `todayStr()`), which is NOT `date` — that is
  // the day being VIEWED. liveBarDur needs both to put now on a booking's axis.
  today = "",
  late = NO_MARKS, freeing = NO_MARKS, onNoShow = () => {}, onUnlock = null,
  // v18.19.0: Book again, handed to the quick-status card (App's VA.onBookAgain).
  onBookAgain = null,
  zoom = 1, setZoom,
  // v17.2.0: per-device Timeline settings (App's tlSettings — scalars, memo-safe).
  followZoom = 4,      // zoom the Follow button jumps to (was hard-coded 4)
  followLeadMins = 30, // minutes of past shown behind the now-line while Following
  maxZoom = 5,         // the + button's ceiling (was hard-coded 5)
  followNow, setFollowNow,
  scrollPosRef,
  // v18.2.0: which DATE the grid was last placed for (a ref owned by BookingApp,
  // like scrollPosRef). The once-per-date scroll to the first booking checks
  // it, so a remount — switching to List and back — restores your position
  // instead of jumping away from it.
  scrollDateRef = null,
  autoOptimizer = true,
  setAutoOptimizer = () => {},
  currency = "€", // v17.0.0: settings/general deposit marker
  onDropOnTable = null, // v17.0.0 correction: drag&drop move/swap handler (App)
  onDropPreview = null, // v18.14.0 (H5): what a drop on a row would do (App's previewDrop)
  onDropCheck = null,   // v18.14.0 (correction 17): the same, with the real plan (App's checkDrop)
  onReshuffle = () => {},
  // v18.18.0 commit 16: App's `reshuffleOffer`, as two SCALARS for React.memo.
  // `reshuffleOn` draws Reshuffle (today and every later day, never a past one),
  // `reshuffleLit` paints it orange (today with the Optimiser off, or while the
  // "Tables could be reshuffled" check fires).
  reshuffleOn = false,
  reshuffleLit = false,
  // v17.6.0: separation between bookings, in minutes (0 = feature off). A SCALAR
  // from App rather than the TURN_BUFFER live binding, because React.memo cannot
  // see a live binding — the same reason hoursSig/layoutSig exist.
  turnBuffer = 0,
  // v17.8.0: waitlist ghost blocks — one entry per waiting party the viewed day
  // currently has room for, [{id,name,size,time,dur,tables,resh}]. Computed and
  // MEMOISED in App (an inline array literal would defeat this component's
  // React.memo on every BookingApp render), scoped there to the viewed date.
  waitGhosts = [],
  onBookWait = () => {},
  // v18.3.0 (O1): false until the first bookings snapshot lands. Before it
  // `bookings` is [] whatever the database holds, so the load itself would read
  // as every block on the day ARRIVING; it is part of useEnterLeave's resetKey
  // instead, which makes it a replacement.
  bookingsReady = true,
  // v18.3.1: App's `reconnectShown || resyncing`, the window in which bookings
  // changed elsewhere while this device slept arrive all at once. A change
  // then is a catch-up, not something happening now, so it does not fade
  // (useEnterLeave's opts.quiet; measured on the tablet in its header).
  catchingUp = false,
  // The memo-busting layout identity (App's `layout` state; the note above the component).
  // /code-review: read here too, as one of useEnterLeave's deps.
  layoutSig = null,
  // v18.14.0 (H7): App draws this card's toolbar elsewhere (lib/compact-shell.js).
  toolbarFolded = false,
  rowSize = null, onRowSize, showRowBtns = false, zoomMark = false,   // v19.1.0
  // v19.1.0: `full` is the full-screen card, whose controls draw in the bar's slot.
  full = false, barSlot = null, onFull = null,
  // v19.1.0: Fit height, this device's (hooks/useRowFit.js), and its smallest row.
  // Scalars, so the memo holds.
  fitRows = false, canFit = false, minRow = FIT_ROW_MIN.def,
  // v18.14.0 (H2): Larger text, this device's setting. A scalar, so the memo holds.
  largeText = false,
  // v18.14.0 (correction 2): Tint indoor tables, the same kind of setting.
  indoorTint = true,
  // v18.16.0: an empty cell starts a booking. `cellBook` is this device's switch
  // (useShellPrefs, a scalar); `onNewAt(tableId, time)` is App's `newAtCell`.
  cellBook = true, onNewAt = null,
  // v18.16.0: a block dragged sideways takes another time. `onRetime(id, time)`
  // is App's `retimeBooking`; the other two are what the row says first, as
  // `onDropPreview` / `onDropCheck` are for a drop on another table.
  onRetime = null, onRetimePreview = null, onRetimeCheck = null,
}) {
  const textSz = largeText ? TL_LARGE : TL_NORMAL;
  const scrollRef = useRef(null);
  // v18.14.0 (H6): the sticky ruler and its clipped inner, which `syncRuler` holds
  // at the grid's scrollLeft.
  const rulerRef = useRef(null);
  const rulerClipRef = useRef(null);
  const followRafRef = useRef(0);   // v15.8.1: pending rAF id for the follow re-assert loop
  const [quickStatus, setQuickStatus] = useState(null);
  // /code-review: the drag closes the card as a HAND-OFF (ModalPresence's
  // `handoff`): the block it lifts is the result, so the card goes at once
  // instead of fading over it. Cleared when a card opens again.
  const [quickHandoff, setQuickHandoff] = useState(false);
  if (quickStatus && quickHandoff) setQuickHandoff(false);
  function handOffQuick() { setQuickHandoff(true); setQuickStatus(null); }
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
  // v18.16.0: the cell marker's handle (CellMarker, above), and which kind of
  // pointer pressed an empty cell, so the click that follows knows whether it is
  // a mouse's (open) or a finger's (select). Null when the press began anywhere
  // else: the click that ends a drag lands on the grid too.
  const cellRef = useRef(null);
  const cellDown = useRef(null);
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
  const isToday = date === today;
  const totalMins = (GRID_CLOSE - OPEN) * 60;
  const gridW = Math.max(320, totalMins * zoom * 1.2);
  // v16.0.0: px-per-minute estimate for the time-chip decision (gridW is a
  // lower bound — minWidth:100% can stretch wider — so the hide errs
  // conservative) + the repeat-no-show map (full bookings list, all dates).
  const pxPerMin = gridW / totalMins;
  // v18.17.0 (L): what a block can wear is decided at the width it is DRAWN at.
  // `minWidth: 100%` stretches the grid to the scroller, so at 1× on a 1280px
  // screen a 90-minute block is drawn 172px wide while `gridW` says 108: its
  // fixed parts take 111 of those, and the size ring and every flag, the padlock
  // among them, were dropped from a block with room for them (measured on DEV).
  // At 1.5× and above the grid is wider than the screen and the two agree. The
  // scroller's content box is what 100% resolves against, and it changes only
  // with the window, not with a zoom's ease, so this re-renders on a resize only.
  // The chip decision and the now-pill keep the lower bound, which errs their way.
  const [fillW, setFillW] = useState(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver((entries) => { setFillW(Math.round(entries[0].contentRect.width)); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const railPxPerMin = Math.max(gridW, fillW) / totalMins;
  // v17.1.0 perf: noShowMap walks EVERY booking (all dates — grows with
  // history); memo on the bookings ref so it no longer reruns per render.
  const nsMap = useMemo(() => noShowMap(bookings), [bookings]);

  // v18.14.0 (H6): the ruler cannot sit inside the grid's scroller and stick to
  // the page: that scroller clips both axes (`overflow-x: auto` makes y auto
  // too), so `position: sticky` would stick to IT. So the ruler is a strip of its
  // own, above the rows, and this keeps its inner over the same minute as the
  // grid. The swipe itself runs off the main thread, so during a fling the ruler
  // can trail by a frame and settles at rest.
  //
  // A new width changes where the scroll lands without a scroll event of its own
  // to rely on, and a remount starts the clip at 0.
  useLayoutEffect(() => {
    syncRuler(scrollRef.current, rulerClipRef.current);
  }, [gridW, date]);

  // ── Follow-now scroll synchronisation ────────────────────────────────────
  // When followNow is on (today only), keep the current minute ~30 min from
  // the left edge. Otherwise restore the last known scroll position from the
  // ref — this lets the user navigate away and back without losing context.
  //
  // v15.8.1: centre the now-line, in LOCKSTEP with the grid's `width` transition.
  // Both Follow (zoom 1×→4×) and the +/- zoom buttons ease the grid width over
  // ~340ms (the v15.8.0 zoom transition). Pinning scrollLeft to a target computed
  // from the FINAL width fights the still-transitioning width — the scroll clamps,
  // jumps, and corrects, so the grid visibly jitters back and forth (the reported
  // bug). `centerNow` instead takes a FRACTION and re-derives scrollLeft from the
  // grid's CURRENT (live, mid-transition) width each frame, so the scroll and the
  // width animate together and the now-line stays put — the zoom eases smoothly
  // around it with no fighting. Runs for a short window (covers the transition) then
  // stops. On a mount / 15s tick the width is already final, so each frame writes
  // the same value (idempotent — no visible motion). prefers-reduced-motion zeroes
  // the width transition, so the grid is final immediately and this stays instant.
  function centerNow(fraction) {
    cancelAnimationFrame(followRafRef.current);
    const start = performance.now();
    function step() {
      const el = scrollRef.current;
      if (!el) return;
      el.scrollLeft = fraction * el.scrollWidth;
      // In this frame, not on the scroll event: that lands in the next one, and
      // the ruler would trail the now-line through the whole ease.
      syncRuler(el, rulerClipRef.current);
      if (performance.now() - start < 500) {
        followRafRef.current = requestAnimationFrame(step);
      }
    }
    step();
  }
  useEffect(() => {
    if (!scrollRef.current) return undefined;
    if (followNow && isToday && nowMins >= OPEN * 60 && nowMins <= GRID_CLOSE * 60) {
      const targetMins = Math.max(OPEN * 60, nowMins - followLeadMins);
      const fraction = (targetMins - OPEN * 60) / totalMins;
      centerNow(fraction);
      if (scrollPosRef) scrollPosRef.current = fraction * gridW;
    } else if (scrollPosRef && scrollPosRef.current > 0) {
      scrollRef.current.scrollLeft = scrollPosRef.current;
      syncRuler(scrollRef.current, rulerClipRef.current);
    }
    return () => cancelAnimationFrame(followRafRef.current);
    // v18.3.2 (the stale-closure triage): `totalMins` joins the list. `gridW`
    // follows it everywhere except under its 320px floor (a grid shorter than
    // about 4½ hours at 1×), where the hours could change with `gridW` standing
    // still and the fraction computed from the old span. `scrollPosRef` is
    // App's ref, the same object every render, so listing it costs nothing.
  }, [followNow, isToday, nowMins, gridW, followLeadMins, totalMins, scrollPosRef]);

  // What a move of the grid's scroller owes the rest of the view: App's
  // remembered position and the ruler. v18.16.0: its own function, because a time
  // drag's edge scroll writes `scrollLeft` from a frame loop and calls this in the
  // same frame; the scroll event would bring the ruler along one frame late.
  function syncGridScroll() {
    if (scrollRef.current && scrollPosRef) {
      scrollPosRef.current = scrollRef.current.scrollLeft;
    }
    syncRuler(scrollRef.current, rulerClipRef.current);
  }
  function onGridScroll() {
    syncGridScroll();
    if (quickStatus) setQuickStatus(null);
  }

  // ── v18.16.0: an empty cell starts a booking ─────────────────────────────
  // One set of handlers on the grid, not one per row: a pointer crossing from
  // row to row is then a move like any other, where a leave on one row and an
  // enter on the next would be a hide and a show, and the marker would blink.
  //
  // The cell is offered only where the pointer is on the ROW ITSELF or on its
  // grid lines. Everything a row holds that is somebody's (a block, a waitlist
  // ghost, the assign handle) is the target instead and is not this; everything
  // that is only drawn there (a blocked bar, a turnaround tail, a seated
  // outline, a clash band, a leaving copy) takes no pointer events, so the row
  // is still the target under it and `cellOffer` is what answers for a block.
  const cellOn = cellBook && !!onNewAt;
  function cellUnder(e) {
    const t = e.target;
    const row = t && t.closest ? t.closest("[data-row]") : null;
    if (!row) return null;
    const lines = t === row ? null : t.closest("[data-grid-lines]");
    if (t !== row && !(lines && lines.parentElement === row)) return null;
    const rect = row.getBoundingClientRect();
    const perMin = rect.width / totalMins;
    const mins = cellAt(e.clientX - rect.left, perMin, OPEN * 60);
    const offer = mins == null ? null : cellOffer(row.getAttribute("data-row"), mins, { date: date, blocks: blocks });
    if (!offer) return null;
    // Flipped where the chip would run past what is on screen, or past the grid.
    const sc = scrollRef.current;
    const edge = sc ? Math.min(sc.getBoundingClientRect().right, rect.right) : rect.right;
    const cellRight = rect.left + (mins + CELL_MINS - OPEN * 60) * perMin;
    return {
      tableId: offer.tableId, time: offer.time, mins: mins,
      top: row.offsetTop, height: row.offsetHeight,
      flip: cellRight + sz.cellChipPx > edge
    };
  }
  function onCellMove(e) {
    if (e.pointerType !== "mouse" || !cellRef.current) return;
    // Not with a button down: that is a drag, a block's or the split divider's.
    const c = e.buttons === 0 ? cellUnder(e) : null;
    e.currentTarget.style.cursor = c ? "pointer" : "";
    if (c) cellRef.current.show({ ...c, tap: false }); else cellRef.current.hide();
  }
  function onCellLeave(e) {
    if (e.pointerType !== "mouse" || !cellRef.current) return;
    e.currentTarget.style.cursor = "";
    cellRef.current.hide();
  }
  function onCellDown(e) {
    cellDown.current = (e.pointerType !== "mouse" || e.button === 0) && cellUnder(e) ? e.pointerType : null;
  }
  function onCellClick(e) {
    const kind = cellDown.current;
    cellDown.current = null;
    if (!kind || !cellRef.current) return;
    const c = cellUnder(e);
    if (!c) return;
    if (kind === "mouse") { cellRef.current.hide(); onNewAt(c.tableId, c.time); }
    else cellRef.current.show({ ...c, tap: true });
  }

  // v19.2.0 (Patryk): colour first, then move. `dayNow` is the day as it is; `day`, which
  // everything below is drawn from, keeps a booking whose status has just changed in its
  // old shape for a beat. `liveOf` is what a block's colour and its taps read.
  const dayNow = useMemo(() => bookings.filter((b) => b.date === date && b.status !== "cancelled"), [bookings, date]);
  const held = useStatusBeat(dayNow, date, catchingUp);
  const day = useMemo(() => drawnList(dayNow, held), [dayNow, held]);
  const liveOf = (b) => (held.has(b.id) ? dayNow.find((x) => x.id === b.id) || b : b);

  // ── v18.2.0: open the day where its bookings are ─────────────────────────
  // A day opened wherever the LAST day was scrolled — for a future evening
  // service at 13:00, so on a phone the first screen held nothing, and on the
  // tablet the eye started at the empty half. Now, once per viewed date: today
  // opens on the now-line, any other day on its first booking, each with the
  // same lead Follow uses (`followLeadMins`) so the start is not flush against
  // the edge. Not while Following (that owns the scroll), and not again after
  // a remount for the same date (`scrollDateRef`). An EMPTY non-today day does
  // not mark itself done: its bookings may simply not have loaded yet.
  //
  // Through `centerNow`, not a plain scrollLeft write, because the grid WIDTH
  // may be easing to a new value in this same commit (a day that reaches later
  // widens the grid — constants.js `extendActiveGrid`), and centerNow is the
  // helper that re-derives scrollLeft from the live width for that window.
  // v18.2.0 phase 67: the rule lives in booking-logic, shared with the Plan.
  const firstStart = firstStartOf(bookings, date);
  useEffect(() => {
    if (!scrollDateRef || !scrollRef.current) return;
    if (scrollDateRef.current === date) return;
    if (followNow && isToday) { scrollDateRef.current = date; return; }
    let target = null;
    if (isToday && nowMins >= OPEN * 60 && nowMins <= GRID_CLOSE * 60) target = nowMins - followLeadMins;
    else if (Number.isFinite(firstStart)) target = firstStart - followLeadMins;
    if (target == null) return;
    scrollDateRef.current = date;
    const fraction = Math.max(0, (target - OPEN * 60) / totalMins);
    centerNow(fraction);
    // …and record it where the RESTORE effect above reads, as Follow does. That
    // effect re-applies `scrollPosRef` whenever its deps change, and it reads
    // the ref synchronously — before the scroll event that would have updated
    // it. Measured in DEV: StrictMode's re-run put the old day's 200px back
    // over this placement every time. Production runs it on the 15s tick and
    // on a width change, which is the same race with a longer fuse.
    if (scrollPosRef) scrollPosRef.current = fraction * gridW;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per date: nowMins / totalMins are read, not watched
  }, [date, firstStart, isToday, followNow]);
  // v17.16.6 (/code-review): filtered through the SAME predicate getBlockSlots
  // uses, because BlockBar below calls toMins(bl.from) itself. Guarding only the
  // placement path left an unreadable block throwing during RENDER, where the
  // error boundary unmounts the whole app — the day stayed unusable and the
  // crash simply moved somewhere worse.
  const dayBlocks = blocks.filter((bl) => isReadableBlock(bl) && bl.date === date);

  // ── v17.15.3: the waitlist ghost's departure ────────────────────────────────
  // A ghost draws one CELL per matched table, so the tracked identity is the
  // cell — waitlist id + table — not the ghost. That is what makes a match
  // MOVING from table 3 to table 5 read correctly: a departure on 3 and an
  // arrival on 5, which is exactly what it looks like on screen.
  //
  // The separator is the ASCII unit separator, written as the ESCAPE and never
  // the raw byte (undoKey / clashRowId's rule — a raw control character is
  // invisible in every editor, grep and diff). A table id cannot contain it.
  //
  // ONE hook call for the whole grid, deliberately not one per row: 13 rows
  // would mean 13 independent lifecycles, and a two-table ghost would be
  // tracked twice.
  //
  // `date` is the resetKey, and it is mandatory rather than tidy — a date
  // change REPLACES the ghost list wholesale, which is the exact case v17.15.0
  // added resetKey for. Without it, stepping to the next day fades yesterday's
  // ghosts out under today's grid.
  //
  // Accepted, and stated rather than hidden: useRevealRows prunes at
  // REVEAL_EXIT_MS (540ms) while this fade runs for --t-move (240ms), so a
  // departed cell stays mounted ~300ms longer than it strictly needs. That is
  // not the failure those holds guard against — they exist to stop a hold being
  // SHORTER than its animation and truncating it. The extra node is invisible
  // and inert (see WaitGhost's `leaving`), so the hook is left alone; if it ever
  // matters the fix is a `speed` param mirroring Reveal's.
  const GHOST_SEP = "\u001f";
  const ghostCells = [];
  waitGhosts.forEach((g) => {
    (g.tables || []).forEach((t) => { ghostCells.push({ key: g.id + GHOST_SEP + t, table: t, g: g }); });
  });
  // `openIds` is deliberately NOT destructured. v17.15.3's own /code-review
  // replaced the one place that read it with the `!cell` test documented at the
  // WaitGhost call site below, and left the binding behind — where it was an
  // unused variable, i.e. a lint ERROR, and lint is a hard CI gate here.
  const { renderIds: ghostRenderIds } = useRevealRows(
    ghostCells.map((c) => c.key), date
  );
  const ghostByKey = new Map(ghostCells.map((c) => [c.key, c]));
  // Rows read this: every cell still MOUNTED for this table, live or leaving.
  const ghostKeysFor = (tableId) => ghostRenderIds.filter(
    (k) => k.slice(k.indexOf(GHOST_SEP) + 1) === tableId
  );
  // v18.2.0: the Unplaced row — every booking not properly drawn on the grid
  // (no tables, a table the layout does not have, or an optimiser conflict),
  // decided by lib/unplaced.js so the strip and the summary agree with it. It
  // was the "unassigned" row, which missed the middle case entirely: a booking
  // on a table with no row was drawn NOWHERE.
  const gridIds = new Set(TIMELINE_TABLES.map((t) => t.id));
  const unplaced = unplacedOf(day, gridIds).map((u) => u.b);
  // One LANE per overlapping booking (lib/unplaced.js `packLanes`): a table
  // row holds one party at a time, this row holds everything unplaced, and in
  // one lane nine of them painted over each other. Lanes use the same width
  // a block and its outline are drawn at, so two blocks in a lane never touch.
  const unplacedLanes = packLanes(unplaced.map((b) => {
    const s = toMins(b.time);
    // v19.2.0 (/code-review): a seated party draws the rest of its booked time here too.
    const booked = b.status === "seated" ? b.originalDuration || b.duration : 0;
    return { id: b.id, s: s, e: s + Math.max(liveBarDur(b, nowMins, today), booked, 1), b: b };
  })).map((lane) => lane.map((it) => it.b));
  // Rows sit below the header strip AND, when it is there, below the Unplaced
  // row — `tableForClientY` needs the offset, or every drop lands rows low.
  const UNPLACED_GAP = 4;
  // v19.1.0: the row's height is the text size's, or what lets every row fit the
  // screen. One object still, so nothing on the grid can disagree with its row.
  const cardRef = useRef(null);
  const rowsRef = useRef(null);
  const keyBoxRef = useRef(null);
  const keyRef = useRef(null);
  // A height set by hand replaces the fit, and the one being dragged replaces both.
  const [dragRow, setDragRow] = useState(null);
  const handRow = dragRow != null ? dragRow : rowSize;
  // The middle button, and a double-click on the edge: the fit from any other height, and
  // from the fit the normal height (Patryk). Where nothing can fit it is only the second.
  const pressRow = () => onRowSize(canFit && !fitRows ? "fit" : "base");
  const rowCount = TIMELINE_TABLES.length + unplacedLanes.length;
  const { rowH, showKey, still } = useRowFit({
    on: fitRows, rows: rowCount, hand: handRow,
    gap: unplacedLanes.length ? UNPLACED_GAP : 0, base: textSz.rowH, min: minRow,
    cardRef, rowsRef, gridRef: scrollRef, keyBoxRef, keyRef, layout: toolbarFolded
  });
  const sz = sizedTo(textSz, rowH);
  // What the marker was placed against has changed: the day, the grid's width (a
  // zoom is easing), the row's height or text size, or what is booked or blocked under it.
  useEffect(() => {
    if (cellRef.current) cellRef.current.hide();
  }, [date, gridW, sz, bookings, blocks, cellOn]);
  const unplacedH = unplacedHeight(unplacedLanes.length, sz.rowH, UNPLACED_GAP);
  // v18.3.2 (O4): the row EASES to that height, in both columns at once, so
  // the table rows below it, their labels and their blocks travel together.
  // Measured on DEV before: it mounted at full height, so the labels and row
  // lines jumped 48px in one frame; and when a booking's tables changed in the
  // same commit, useFlip read the shift as a move, so a block on 1B started
  // over 1A and slid down into its own row (−48px, −16 by 165ms, 0 at 385ms).
  // `unplacedRow` is how many lanes the row is heading for, whether it is on
  // its way there (`moving`, and `grow` while the last change made it taller)
  // and the most lanes it has drawn since it last stood still (`held`). While
  // it moves the height transitions on --t-shift from wherever it was, so
  // nothing below has moved yet when useFlip measures the commit that started
  // it, and a change that lands mid-way carries on from there: a row opened
  // and emptied again inside the 385ms closes from where it got to. (The first
  // version compared the target with the height it last SETTLED at, which
  // calls that second change "no change" and snaps the row shut.) It settles a
  // frame-timed hold after the last change (`afterFrame`, then exitHold), which
  // also re-baselines useFlip (below). A replacement goes straight to the new
  // height, as useEnterLeave treats one: a date change or the first load (the
  // same key), a catch-up nobody watched, or a change while the page is
  // hidden, which would otherwise ease on wake.
  const unplacedKey = date + (bookingsReady ? "" : "|loading");
  const unplacedCount = unplacedLanes.length;
  const [unplacedRow, setUnplacedRow] = useState({ key: unplacedKey, lanes: unplacedCount, moving: false, grow: false, held: unplacedCount });
  if (unplacedRow.key !== unplacedKey || (unplacedRow.lanes !== unplacedCount && (catchingUp || pageHidden()))) {
    setUnplacedRow({ key: unplacedKey, lanes: unplacedCount, moving: false, grow: false, held: unplacedCount });
  } else if (unplacedRow.lanes !== unplacedCount) {
    setUnplacedRow({ key: unplacedKey, lanes: unplacedCount, moving: true, grow: unplacedCount > unplacedRow.lanes, held: Math.max(unplacedRow.held, unplacedCount) });
  }
  useEffect(function () {
    if (!unplacedRow.moving) return undefined;
    return afterFrame(function () {
      setUnplacedRow(function (r) { return { key: r.key, lanes: r.lanes, moving: false, grow: false, held: r.lanes }; });
    }, exitHold("shift"));
  }, [unplacedRow]);
  const unplacedEasing = unplacedRow.moving;
  // While it moves, the row keeps the lanes it is leaving: the label column
  // clips its word away instead of dropping it first, and a booking that left
  // the day from a held lane fades where it was. A held lane draws no live
  // block: a booking placed again is on its table, and useFlip carries it
  // there on the same curve as this height, so it does not move on screen.
  const heldLanes = Math.max(unplacedCount, unplacedRow.held);
  // v18.14.0 (H2): the row's height also follows the text size, and it eases with
  // the table rows beside it, which carry the same transition at all times. This
  // box needs the hold because a date change must still snap it.
  const [easedRowH, setEasedRowH] = useState(sz.rowH);
  const sizeEasing = easedRowH !== sz.rowH;
  useEffect(function () {
    if (!sizeEasing) return undefined;
    return afterFrame(function () { setEasedRowH(sz.rowH); }, exitHold("shift"));
  }, [sizeEasing, sz.rowH]);
  const unplacedBox = {
    position: "relative",
    height: unplacedH + "px",
    transition: unplacedEasing || sizeEasing ? "height " + M.shift : "none"
  };
  // The label column clips while the row eases, so "Unplaced" never draws over
  // the 1A label sliding under it. The grid column does not: clipped, a booking
  // that lost its table on 1A vanished at the commit (the box starts at 0) and
  // wiped back in where it already stood (measured on DEV), and one coming up
  // from a lower row was hidden for most of its slide. While the row GROWS its
  // blocks paint over the table rows instead, or 1A's grid lines cross the one
  // that just arrived. Not while it shrinks: the booking that left it is on a
  // table row then, and lifted, the emptying row's lines crossed it (measured).
  const unplacedLabelBox = { ...unplacedBox, overflow: unplacedEasing ? "hidden" : "visible" };
  const unplacedGridBox = { ...unplacedBox, zIndex: unplacedEasing && unplacedRow.grow ? 1 : undefined };
  // The row's edge, in both columns: its dashed line and (in the grid) its grid
  // lines, over the box less the gap. At rest that is the lanes' height; while
  // the row eases it follows the box, so the line travels with the table rows
  // and the grid lines (semi-transparent) are never drawn twice over theirs. It
  // clips, so below 1px the line is gone rather than lying on the header's edge.
  // v18.14.0 (correction 1): it carries the row's rose ground too, so the tint
  // stops on the dashed line and eases with the row, and neither column needs
  // a hold of its own.
  const unplacedEdge = {
    position: "absolute", top: 0, left: 0, right: 0,
    height: "calc(100% - " + UNPLACED_GAP + "px)",
    overflow: "hidden",
    background: "var(--tl-unplaced-bg)"
  };
  // Drawn over the last lane's last pixel, never below the lanes, so the box,
  // the label column and `unplacedH` agree to the pixel (v18.2.0 measured: a
  // border that added 1px put the rows 1px below where `tableForClientY` and
  // the label column believed they were).
  const unplacedLine = (
    <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, borderBottom: "1px dashed var(--tl-unassigned-border)" }} />
  );
  // The grid half's box: `tableForClientY` reads its live bottom.
  const unplacedRef = useRef(null);

  // v16.0.0 follow-up: start-time chips are CONFIRMED-ONLY (a seated/completed
  // party has arrived — the start time is no longer at-a-glance info, so those
  // blocks never carry a chip) and ALL-OR-NOTHING across the day's CONFIRMED
  // blocks — shown only when every confirmed block is wide enough that its name
  // keeps ≥~55px after the chip (~42px) and the fixed assign handle
  // (~41px), i.e. ≥140px. A per-block decision left a mixed grid, which read
  // messy in live QA; and scoping the every() to confirmed blocks means a
  // status change (seated/completed durations shrink/stretch) can never kill
  // the other bookings' chips (the reported bug). Each flip animates per block
  // via Presence.
  // v17.0.0: pending joins the chip family (treated same as confirmed).
  //
  // v17.9.0: the "140" above is gone, because the fixed cost it stood for is no
  // longer one number. The block's right-hand rail gained a size ring (always
  // present) and one marker per ACTIVE flag, every one of them flexShrink:0 —
  // so the room left for the name now depends on how flagged the booking is.
  // With the flat threshold, a 150px block carrying a deposit and a preferred
  // star kept its chip and rendered the guest name at literally zero width:
  // "18:30 ⑥ ⊙ ★ ▦", no name at all. That is worse than the crowding the chip
  // rule exists to prevent — the name is the thing you read a block FOR, and
  // dropping the chip gives 42px straight back to it.
  //
  // Same all-or-nothing shape as before (one mixed grid read messy in live QA);
  // the per-block part is only what each block needs, and the worst one decides.
  //
  // v18.14.0 (D1): off no longer means no time. It means the day is two-line
  // (`twoLineBlock`), so the time moves under the name instead of leaving, and the
  // name gets the whole line. At Patryk's 1.5x a 90-minute block is 162px against
  // the 180 this needs, so in service that is the usual layout, not the exception.
  const confirmedDay = day.filter((b) => b.status === "confirmed" || b.status === "pending");
  const chipsOn = confirmedDay.length > 0 && confirmedDay.every(function (b) {
    return liveBarDur(b, nowMins, today) * pxPerMin >= chipRoomFor(b, nsMap[identityKey(b)] || 0, warnings[b.id], !!clashes[b.id], sz);
  });
  // v19.1.0: a short row has no second line to put the time on, so there each block
  // answers for itself (`shortChipFits`).
  function chipFor(b) {
    if (!waiting(b)) return false;
    return chipsOn || (sz.short && shortChipFits(liveBarDur(b, nowMins, today) * railPxPerMin, !!clashes[b.id], sz));
  }

  // ── v18.3.0 (O1): a booking leaving or joining the day fades ────────────────
  // "No show" took a block from full opacity to gone between two frames, and
  // Undo put it back the same way; so did a cancel, a delete, a save, a walk-in
  // and any of those from another device. The ghost's pair fixes it: a leaving
  // copy on `mgt-ghost-out`, an arrival on `mgt-appear`.
  //
  // Keyed per booking id across the WHOLE day, never per row. A booking that
  // changed tables is neither leaving nor arriving — useFlip carries it — and a
  // per-row lifecycle would fade a copy out of the old row and one into the new
  // row while FLIP slid it between them. The resetKey is the viewed date (a
  // date change is a replacement, not a change: DESIGN.md) plus the first load.
  //
  // A snapshot is what a leaving copy needs to look as it did — the booking and
  // the marks it wore. After the change they are gone from every map below: the
  // late border is usually WHY a block is leaving (No show), and without the
  // snapshot it would lose that border on the fade's first frame. It is purely
  // visual: `day` never contains it, so it counts toward no lane, clash, chip
  // decision or `tableForClientY`. `lane` is its Unplaced-row lane, if it had one.
  // /code-review: the lanes also move with the layout (which tables have rows)
  // and the clock (a seated block's live width), so both are deps: without
  // them a layout edit left every snapshot on its old lane until a booking
  // changed, and a booking leaving then faded in the wrong lane or not at all.
  const { leaving: leavingCells, arriving } = useEnterLeave(
    date + (bookingsReady ? "" : "|loading"),
    [day, late, warnings, clashes, freeing, chipsOn, sz.short, layoutSig, nowMins],
    function () {
      const laneOf = new Map();
      unplacedLanes.forEach((lane, li) => { lane.forEach((b) => { laneOf.set(b.id, li); }); });
      return new Map(day.map((b) => [b.id, {
        b: b, late: late[b.id] || null, warnings: warnings, clash: clashes[b.id] || null,
        noShows: nsMap[identityKey(b)] || 0, chip: chipFor(b),
        freeMin: freeing[b.id] != null ? freeing[b.id] : null,
        lane: laneOf.has(b.id) ? laneOf.get(b.id) : null
      }]));
    },
    { speed: "move", quiet: catchingUp }
  );

  // v15.8.0 cont.4: FLIP the blocks so a table REASSIGNMENT (a vertical row move the
  // CSS left/width transition can't cover — the block re-parents into a new row) eases
  // into place. Keyed on the assignment signature ONLY, so it fires on a table change —
  // never on the 15s width/nowMins tick or a horizontal time-shift (those stay pure
  // CSS). useFlip matches by data-flip-id (translateY only), so a re-parented block
  // still eases from its old row to the new one.
  // cont.4 fix: a booking on N tables renders N cells — tagging every cell with the
  // same b.id made useFlip's id→top map collide (last cell wins), so on EVERY change
  // (open/date/view switch, add/edit) the booking spuriously animated. So only the
  // booking's PRIMARY cell (its first table ON THE GRID — `primaryGridTable` —
  // or the Unplaced row's cell when none of its tables has a row)
  // carries data-flip-id — one element per id, no collision, animates only a real move.
  const assignSig = day.map((b) => b.id + "@" + (b.tables || []).join("-")).join(",");
  // v18.3.2 (O4): and whether the Unplaced row is moving. That row moves the
  // table rows INSIDE this container with no table changing, which leaves the
  // baseline stale by its height (DESIGN.md's container note, from inside), so
  // when it settles one QUIET pass re-measures. Quiet means no table changed
  // since the last pass: `flipSig` is the assignment the last commit drew, and
  // it is written in a passive effect, after useFlip's layout effect has read it.
  const flipSig = useRef(assignSig);
  // v19.1.0: a row height that eases moves every row the same way.
  const rowsMoving = unplacedRow.moving || sizeEasing;
  const flipRef = useFlip([assignSig, rowsMoving], function () { return flipSig.current === assignSig; });
  useEffect(function () { flipSig.current = assignSig; }, [assignSig]);
  // While the row moves, the baseline follows it a frame at a time (useFlip's
  // `rebase`), so a table change landing mid-way slides only the blocks it
  // moved; the settle pass above still takes the final tops.
  useEffect(function () {
    if (!rowsMoving) return undefined;
    return everyFrame(function () { if (flipRef.rebase) flipRef.rebase(); });
  }, [rowsMoving, flipRef]);
  // v18.3.0 (M1): a drop hands useFlip its release position (see useFlip's
  // `seed`). Reads the method at CALL time: it is attached in an effect, after
  // the first render.
  const seedFlip = useCallback(function (id, top) { if (flipRef.seed) flipRef.seed(id, top); }, [flipRef]);

  // GridLines / BlockBar / TimelineBlock are all HOISTED to module scope (top
  // of file) so their DOM nodes persist across TimelineView re-renders — the
  // v15.8.0 TimelineBlock lesson, extended to the grid chrome in v17.1.0
  // (inline component = new type every render = full subtree remount).

  // ── Header lines + labels (drawn once at top of grid column) ─────────────
  // v14.4.1: map over QUARTER_HOURS only (NOT concat([GRID_CLOSE*60])). The
  // right-edge line is now drawn separately as a `right:0` div in the header
  // strip below — matching the grid rows' GridLines convention so the rightmost
  // header line aligns with the body's (the old left:pct(100%) line sat ~2px to
  // the right of the body's right:0 line).
  const headerLines = QUARTER_HOURS.map((m) => {
    const isH = isHourMark(m);
    return (
      <div
        key={"l" + m}
        style={{
          position: "absolute", top: 0, left: pct(m), bottom: 0,
          borderLeft: isH ? "2px solid var(--tl-gridline-hour)" : "0.5px solid var(--tl-gridline-quarter)"
        }}
      />
    );
  });

  // v18.2.0: an hour label the now-pill is sitting on steps aside. The two are
  // the same shape on the same baseline, so "15:17" drawn over "15:00" read as
  // one smudged pill (the design critique). Measured: hour pill 38.2px wide,
  // now-pill 34.2px, so they touch when their centres are within ~36px; 38
  // leaves a hair of air. `pxPerMin` is gridW's LOWER bound (the grid can
  // stretch wider), so the error is towards hiding a label a little early,
  // never towards leaving it under the pill. It fades both ways on M.tap, so
  // the label that comes back as the clock moves on eases in, not snaps.
  // (`nowInRange` is declared further down; this reads the same condition
  // inline rather than a const above its declaration — the TDZ gotcha.)
  const NOW_PILL_CLEAR = sz.nowClear;
  const nowShown = isToday && nowMins >= OPEN * 60 && nowMins <= GRID_CLOSE * 60;
  const headerLabels = QUARTER_HOURS
    .filter((m) => isHourMark(m) && m < GRID_CLOSE * 60)
    .map((m) => {
      const center = ((m + 30 - OPEN * 60) / totalMins) * 100;
      const covered = nowShown && Math.abs(m + 30 - nowMins) * pxPerMin < NOW_PILL_CLEAR;
      return (
        <span
          key={"h" + m}
          aria-hidden={covered ? "true" : undefined}
          style={{
            ...HOUR_PILL,
            fontSize: sz.time,
            position: "absolute", top: 3, left: center + "%", transform: "translateX(-50%)",
            pointerEvents: "none", zIndex: 1,
            opacity: covered ? 0 : 1, transition: "opacity " + M.tap
          }}
        >
          {hourLabelAt(m)}
        </span>
      );
    });

  // ── Labels column (left) — sticky table IDs + optional Unplaced row ──────
  const labelCol = (
    // v18.14.0 (H6): its corner of the header moved to the ruler strip.
    <div style={{ width: LABEL_W + "px", flexShrink: 0, position: "relative" }}>
      <RowEdge rowH={sz.rowH} rows={rowCount} onDrag={setDragRow} onSet={onRowSize} onPress={pressRow} />
      {/* v18.2.0: the Unplaced row leads, directly under the header — it holds
          the bookings the rows below cannot show, so it is the first thing to
          read rather than the last thing below eleven rows of tables.
          v18.3.2 (O4): its box is always mounted, so it can ease open and shut
          beside the grid's (`unplacedBox`); the gap is the box's last 4px. */}
      <div style={unplacedLabelBox}>
        {heldLanes > 0 ? (
          <>
            <div style={unplacedEdge}>{unplacedLine}</div>
            {/* Less the line's 1px, which this box's own border took when the
                line was drawn here, so the word stays where it always was.
                Positioned, or the absolute tint above it paints over the word. */}
            <div style={{
              position: "relative",
              height: (heldLanes * sz.rowH - 1) + "px",
              display: "flex", alignItems: "center", justifyContent: "flex-end",
              paddingRight: 6,
              boxSizing: "border-box"
            }}>
              <span style={{ fontSize: sz.note, fontWeight: FW.semi, color: "var(--danger-text)" }}>
                Unplaced
              </span>
            </div>
          </>
        ) : null}
      </div>
      {TIMELINE_TABLES.map((tbl) => {
        const id = tbl.id;
        const indoor = isIn(id);
        const hasBlock = dayBlocks.some((bl) => bl.tableId === id);
        return (
          <div
            key={id}
            onClick={() => { if (onBlock) onBlock(id); }}
            style={{
              height: sz.rowH + "px",
              display: "flex", alignItems: "center", justifyContent: "flex-end",
              paddingRight: 6,
              borderBottom: "2px solid var(--tl-row-border)",
              cursor: "pointer", boxSizing: "border-box",
              // v18.14.0 (correction 2): the row's tint reaches the label, so the
              // zone is one band, and it eases when the switch flips.
              backgroundColor: indoorTint && indoor ? "var(--tl-indoor-bg)" : undefined,
              transition: "height " + M.shift + ", background-color " + M.tap
            }}
          >
            <span className="mgt-hover-scale" style={{
              fontSize: sz.label, fontWeight: FW.semi, padding: "2px 0", borderRadius: R.pill,
              background: hasBlock ? "var(--tl-blocked-badge)" : indoor ? TBL.ind.bg : TBL.out.bg,
              color: hasBlock ? "var(--text-on-accent)" : indoor ? TBL.ind.text : TBL.out.text,
              border: "1px solid " + (hasBlock ? "var(--tl-blocked-badge-border)" : indoor ? TBL.ind.border : TBL.out.border),
              width: 32, textAlign: "center", display: "inline-block",
              boxSizing: "border-box",
              // --shadow-btn, matching atoms' TBadge (/code-review fix). This is
              // the SAME badge over the same theme-flipping TBL fill, and it is
              // itself a .mgt-hover-scale control, so it takes the raised
              // treatment; shipping the two on different tokens put one table
              // label at two elevations depending on which view you were in.
              boxShadow: "var(--shadow-btn)"
            }}>
              {id}
            </span>
          </div>
        );
      })}
    </div>
  );

  // ── Grid rows (one per table) ────────────────────────────────────────────
  // Each row holds GridLines, the day's table-blocks for this table, ghost
  // outlines (showing original duration for seated bookings — the dashed
  // border helps staff see how long the guest was originally booked for vs.
  // how long they've actually stayed), and the actual booking blocks.
  // v17.0.0 correction: map a pointer's clientY to the table row under it —
  // rows are exactly ROW_H tall inside the grid body (flipRef.current), after
  // the 24px header strip and (v18.2.0) the Unplaced row when it is shown.
  // Returns null outside the table rows (header / Unplaced row / off-grid) so a
  // drop there is a no-op snap-back.
  // v18.3.2 (O4): the rows start at the Unplaced box's LIVE bottom, which is
  // right while it eases too; `unplacedH` is only where it is heading.
  function tableForClientY(clientY) {
    const el = flipRef.current;
    if (!el) return null;
    const u = unplacedRef.current;
    const gridTop = el.getBoundingClientRect().top;
    const top = u ? u.getBoundingClientRect().bottom : gridTop + unplacedH;
    const ruler = rulerRef.current;
    const idx = Math.floor((rowProbeY(clientY, ruler ? ruler.getBoundingClientRect().bottom : null, gridTop) - top) / sz.rowH);
    return idx >= 0 && idx < TIMELINE_TABLES.length ? TIMELINE_TABLES[idx].id : null;
  }

  // One booking's cell in one table row: its turnaround tail, its seated
  // outline and the block. v18.3.0 (O1): a function now, because a LEAVING
  // booking draws the same three things from its snapshot `snap` (see
  // useEnterLeave above); `snap` is null for a live one.
  function cellFor(b, id, snap, pad = NO_PAD, roomPx = Infinity) {
    // The fade the tail and the outline share with their block, so the three
    // leave and arrive as one thing: both are opacity-only (from and to the
    // element's own opacity, which is how the tail keeps its 0.28).
    const fx = snap ? "mgt-ghost-out" : arriving.has(b.id) ? "mgt-appear" : undefined;
    const primary = primaryGridTable(b, gridIds) === id;
    // v17.6.0: the turnaround tail — the table is held for `turnBuffer`
    // minutes after the party's end, so the separation is visible rather
    // than just being an invisible refusal when you try to book. Rendered
    // as its OWN low-opacity sibling instead of lengthening the block:
    // the block's width comes from liveBarDur, which also gates the
    // start-time chips and is read by List, so growing it would move
    // unrelated behaviour. Completed bookings get no tail — a completed
    // visit's table reads as free everywhere else in the app.
    let tail = null;
    if (turnBuffer > 0 && b.status !== "completed") {
      // /code-review: clamp the tail to the grid's right edge. A booking
      // that ends at (or past) GRID_CLOSE would otherwise place its tail
      // entirely OUTSIDE the grid — an absolutely-positioned child still
      // counts toward the scroller's scrollWidth, so it added a strip of
      // empty scroll past the end of the day that grew with zoom.
      const tStart = toMins(b.time) + liveBarDur(b, nowMins, today);
      const tEnd = Math.min(tStart + turnBuffer, GRID_CLOSE * 60);
      const tMins = tEnd - tStart;
      tail = tMins <= 0 ? null : (
        <div
          className={fx}
          aria-hidden="true"
          style={{
            position: "absolute", top: 3, height: (sz.rowH - 8) + "px",
            left: pct(tStart),
            width: Math.max((tMins / totalMins) * 100, 0.3) + "%",
            background: BLOCK_BG[b.status] || BLOCK_BG.confirmed,
            opacity: 0.28,
            borderRadius: "0 10px 10px 0",
            boxSizing: "border-box", pointerEvents: "none",
            transition: "left " + M.shift + ", width " + M.shift + ", height " + M.shift
          }}
        />
      );
    }
    // A leaving copy is keyed apart from the live block, so React never hands
    // one's instance (its drag, its settle, its timers) to the other. It wears
    // its snapshot's marks, no status overlay and no flip id, and takes no
    // handlers (TimelineBlock's `leaving`).
    if (snap) {
      return (
        <Fragment key={"leaving-" + b.id}>
          {tail}
          <TimelineBlock sz={sz} leaving b={b} pxPerMin={railPxPerMin} flipId={null} nowMins={nowMins} today={today} totalMins={totalMins} warnings={snap.warnings} clash={snap.clash} currency={currency} late={snap.late} noShows={snap.noShows} showChip={snap.chip} freeMin={primary ? snap.freeMin : null} />
        </Fragment>
      );
    }
    return (
      <Fragment key={b.id}>
        {tail}
        <TimelineBlock sz={sz} arriving={arriving.has(b.id)} focusFallbackRef={scrollRef} b={b} pxPerMin={railPxPerMin} live={liveOf(b)} quiet={catchingUp} flipId={primary ? b.id : null} nowMins={nowMins} today={today} totalMins={totalMins} warnings={warnings} clash={clashes[b.id] || null} currency={currency} late={late[b.id] || null} noShows={nsMap[identityKey(b)] || 0} tags={tagLine(bookingTags(b, guestTags, tagList))} showChip={chipFor(b)} freeMin={primary ? (freeing[b.id] != null ? freeing[b.id] : null) : null} onEdit={onEdit} onManual={onManual} setQuickStatus={setQuickStatus} homeTable={id} tableAtY={tableForClientY} setDragHover={hoverRow} onDropOnTable={onDropOnTable} seedFlip={seedFlip} handOffQuick={handOffQuick} onRetime={onRetime} setDragTime={hoverTime} syncGridScroll={syncGridScroll} padL={pad.left} padR={pad.right} roomPx={roomPx} />
      </Fragment>
    );
  }

  const gridRows = TIMELINE_TABLES.map((tbl) => {
    const id = tbl.id;
    const rows = day.filter((b) => (b.tables || []).includes(id));
    const tblBlocks = dayBlocks.filter((bl) => bl.tableId === id);
    const spans = rows.map((b) => {
      const from = toMins(b.time) - OPEN * 60, sat = liveBarDur(b, nowMins, today);
      return { id: b.id, from: from * railPxPerMin, live: (from + sat) * railPxPerMin, to: (from + (b.status === "seated" ? Math.max(sat, b.originalDuration || b.duration) : sat)) * railPxPerMin };
    });
    const pads = tapPads(spans, totalMins * railPxPerMin, H.touch);
    return (
      <div
        key={id}
        data-row={id}
        style={{
          height: sz.rowH + "px", position: "relative",
          borderBottom: "2px solid var(--tl-row-border)",
          boxSizing: "border-box", transition: "height " + M.shift + ", background-color " + M.tap,
          // drag&drop target highlight (subtle accent tint while hovered).
          // v18.14.0 (H5): amber when the drop would move somebody, red when it
          // would be refused, so a busy row no longer looks like an empty one.
          // v18.14.0 (correction 2): the indoor tint is the row's resting ground,
          // so a hint replaces it and hands it back.
          backgroundColor: dragHover !== id ? (indoorTint && isIn(id) ? "var(--tl-indoor-bg)" : undefined)
            : hintRole(rowHint) ? hintRole(rowHint).tint : "var(--bg-ac-hover)"
        }}
      >
        <DropHint hint={dragHover === id ? rowHint : null} sz={sz} />
        <GridLines />
        {tblBlocks.map((bl, i) => <BlockBar key={"blk" + i} bl={bl} totalMins={totalMins} sz={sz} />)}
        {/* v17.8.0: waitlist ghosts — rendered BEFORE the real blocks so a live
            booking always paints on top of a preview. */}
        {ghostKeysFor(id).map((k) => {
          const cell = ghostByKey.get(k);
          // A departed cell is no longer in ghostByKey — it renders from the
          // snapshot WaitGhost cached, and `leaving` puts it on the fade out.
          //
          // /code-review: `leaving` is the ABSENCE OF A LIVE CELL, deliberately
          // NOT `!ghostOpenIds.has(k)`. useRevealRows adds a NEWCOMER to
          // renderIds one commit BEFORE its rAF opener adds it to openIds, so
          // the openIds test called an ARRIVING ghost "leaving" for exactly one
          // frame — which painted it at full 0.55 on the exit keyframe, inert
          // and aria-hidden, before mgt-appear restarted it from 0. A pop, then
          // a fade. `!cell` is also right on the opposite edge: a cell that has
          // just left starts fading in the same commit rather than waiting for
          // the openIds removal.
          return (
            <WaitGhost
              sz={sz}
              key={"wg" + k}
              g={cell ? cell.g : null}
              leaving={!cell}
              focusFallbackRef={scrollRef}
              pxPerMin={railPxPerMin}
              totalMins={totalMins}
              onBook={onBookWait}
            />
          );
        })}
        {rows.map((b) => cellFor(b, id, null, pads[b.id], b.status === "seated" ? roomAfter(spans, b.id) : undefined))}
        {/* v18.3.0 (O1): bookings that have just LEFT the day and drew a cell
            in this row, fading out from their snapshot. After the live blocks,
            as the plan has it: a copy fading over whatever slides into its
            place reads as a hand-over, and it takes no presses on the way. */}
        {leavingCells.filter((s) => (s.b.tables || []).includes(id)).map((s) => cellFor(s.b, id, s))}
        {/* LAST in the row, so it paints over the blocks — the whole point is
            that it marks the span the later block is hiding the earlier one on. */}
        <ClashBands spans={clashSpans[id] || NO_SPANS} totalMins={totalMins} twoLine={!chipsOn && !sz.short} date={date} quiet={catchingUp} />
      </div>
    );
  });

  // ── Unplaced grid row (parallels the Unplaced label row in labelCol) ─────
  // v18.2.0: at the TOP, and holding the missing-table case as well. A block
  // here is a normal block — tap to edit, the assign handle, the quick-status
  // hold — and drags onto a table row like any other: `homeTable={null}` makes
  // every row a move target, and `tableForClientY` skips this row's height.
  // v18.3.2 (O4): always mounted inside `unplacedGridBox`, which eases its
  // height in step with the label column's, and drawing `heldLanes` while it
  // does. The grid lines are the edge's, one set over the whole row, so they
  // follow the eased height; the lanes hold only the blocks.
  const unplacedGrid = (
    <div ref={unplacedRef} style={unplacedGridBox}>
      {heldLanes > 0 ? (
    <>
      <div style={unplacedEdge}>{unplacedLine}<GridLines /></div>
      {Array.from({ length: heldLanes }, (_, li) => unplacedLanes[li] || []).map((lane, li) => (
        <div key={"ul" + li} style={{ height: sz.rowH + "px", position: "relative", boxSizing: "border-box", transition: "height " + M.shift }}>
          {lane.map((b) => <TimelineBlock sz={sz} key={b.id} arriving={arriving.has(b.id)} focusFallbackRef={scrollRef} b={b} pxPerMin={railPxPerMin} live={liveOf(b)} quiet={catchingUp} flipId={primaryGridTable(b, gridIds) ? null : b.id} nowMins={nowMins} today={today} totalMins={totalMins} warnings={warnings} clash={clashes[b.id] || null} currency={currency} late={late[b.id] || null} noShows={nsMap[identityKey(b)] || 0} tags={tagLine(bookingTags(b, guestTags, tagList))} showChip={chipFor(b)} onEdit={onEdit} onManual={onManual} setQuickStatus={setQuickStatus} homeTable={null} tableAtY={tableForClientY} setDragHover={hoverRow} onDropOnTable={onDropOnTable} seedFlip={seedFlip} handOffQuick={handOffQuick} />)}
          {/* v18.3.0 (O1): a booking that left while in THIS lane. v18.3.2
              (O4): a lane the row is easing away from is still drawn, so the
              last booking leaving it fades there while the row shrinks. */}
          {leavingCells.filter((s) => s.lane === li).map((s) => <TimelineBlock sz={sz} key={"leaving-" + s.b.id} leaving b={s.b} pxPerMin={railPxPerMin} flipId={null} nowMins={nowMins} today={today} totalMins={totalMins} warnings={s.warnings} clash={s.clash} currency={currency} late={s.late} noShows={s.noShows} showChip={s.chip} />)}
        </div>
      ))}
    </>
      ) : null}
    </div>
  );

  // ── Now line (today only) ────────────────────────────────────────────────
  const nowInRange = isToday && nowMins >= OPEN * 60 && nowMins <= GRID_CLOSE * 60;
  const nowLine = nowInRange ? (
    <div
      key="now"
      style={{
        position: "absolute", top: 0, bottom: 0, left: pct(nowMins),
        zIndex: 10, pointerEvents: "none"
      }}
    >
      <div style={{
        position: "absolute", top: 0, bottom: 0, left: "50%", transform: "translateX(-50%)",
        width: 2, background: "var(--tl-now-line)"
      }} />
    </div>
  ) : null;
  // v18.14.0 (H6): the pill rides the ruler, so "now" stays readable with the
  // ruler stuck. The line under it stays with the rows.
  const nowPill = nowInRange ? (
    <div style={{
      position: "absolute", top: 3, left: pct(nowMins), transform: "translateX(-50%)",
      fontSize: sz.time, fontWeight: FW.semi, color: "var(--text-on-accent)",
      background: "var(--tl-now-pill)",
      padding: "2px 4px", borderRadius: R.pill, whiteSpace: "nowrap", zIndex: 11,
      boxShadow: "var(--shadow-btn)"
    }}>
      {toTime(nowMins)}
    </div>
  ) : null;

  // ── The sticky ruler (v18.14.0, H6) ──────────────────────────────────────
  // Scrolled to tables 6–13 the ruler was 198px above the screen, so a booking
  // late in the day could not be read against the clock. It sticks to the nearest
  // scrollport, whichever that is: `main` with the lock on, a pane in a split, the
  // body with it off, which is why this is not the Timeline owning its own
  // vertical scroll: that needs a definite height, which only two of the three
  // have, and it would have pinned the notification strip above the grid.
  // Opaque (DESIGN.md: a surface that carries data), because rows pass under it.
  // `top` is its own padding negated, so that gap scrolls away and the ticks sit
  // at the very top, or under an installed app's strip where the page itself is
  // what scrolls (`--edge-h`, 0 everywhere else). `data-sticky-top` is how a drag's
  // edge scroll finds it.
  const rulerPad = toolbarFolded ? SP.tight : SP.base;
  const ruler = (
    <div ref={rulerRef} data-sticky-top="" style={{
      position: "sticky", top: "calc(var(--edge-h, 0px) - " + rulerPad + "px)", zIndex: 20, display: "flex",
      paddingTop: rulerPad, background: "var(--tl-ruler-bg)"
    }}>
      <div style={{
        width: LABEL_W + "px", flexShrink: 0,
        height: 24,   /* @canvas */ background: "var(--tl-header-strip)",
        borderRadius: "6px 0 0 0",
        borderBottom: "2px solid var(--tl-header-border)",
        boxSizing: "border-box"
      }} />
      {/* The same side padding and the same inner width as the grid's scroller, so
          the two share a scroll range and one scrollLeft means one minute. */}
      <div ref={rulerClipRef} style={{ flex: 1, minWidth: 0, overflow: "hidden", padding: "0 8px" }}>
        <div style={{
          width: gridW + "px", minWidth: "100%", transition: "width " + M.shift,
          position: "relative",
          borderBottom: "2px solid var(--tl-header-border)",
          background: "var(--tl-header-strip)",
          borderRadius: "0 6px 0 0",
          height: 24,   /* @canvas */ overflow: "visible", boxSizing: "border-box"
        }}>
          {headerLines}
          <div style={{ position: "absolute", top: 0, bottom: 0, right: 0, borderLeft: "2px solid var(--tl-gridline-hour)" }} />
          {headerLabels}
          {nowPill}
        </div>
      </div>
    </div>
  );

  // ── Grid column (right, scrollable) ──────────────────────────────────────
  const gridCol = (
    <div
      ref={scrollRef}
      onScroll={onGridScroll}
      /* /code-review (v17.15.3): programmatic focus target, never in the tab
         order — where focus goes when a ghost leaves while holding it (see
         WaitGhost). The `<main tabIndex={-1}>` pattern; `.mgt-tl-scroll` in
         index.css suppresses the ring, because this is a container and not a
         control. */
      tabIndex={-1}
      className="mgt-tl-scroll"
      // v14.3.1 (Fix 3): pad the scroller so a hover-scaled block at the grid
      // edges (first/last minute, bottom row) doesn't clip on any side. No top
      // pad since v18.14.0: the top row's lift stays inside its 3px gutter, and
      // the ruler above is what a pad would separate it from.
      style={{ flex: 1, overflowX: "auto", overflowY: "hidden", padding: "0 8px 8px" }}
    >
      {/* v15.8.0: width transitions so a zoom change (+/− / 1× / Follow) eases to
          the new scale. Blocks/gridlines are %-positioned against this width, so
          they re-scale with it for free. (A layout-bound animation, on M.shift,
          and not the only one: the blocks' left/width, the Toggle knob's left,
          Reveal's grid rows, AutoHeight's height and the notification strip's
          WAAPI height are the others. See REFACTOR_LOG's perf note; the global
          prefers-reduced-motion guard zeroes it.) */}
      {/* v18.3.0 (M1): `data-flip-root` lets a dropped block find this
          container without a second ref, to seed its release position. */}
      <div
        ref={flipRef}
        data-flip-root=""
        onPointerMove={cellOn ? onCellMove : undefined}
        onPointerLeave={cellOn ? onCellLeave : undefined}
        onPointerDown={cellOn ? onCellDown : undefined}
        onClick={cellOn ? onCellClick : undefined}
        style={{ width: gridW + "px", minWidth: "100%", position: "relative", transition: "width " + M.shift }}
      >
        {unplacedGrid}
        {gridRows}
        {nowLine}
        {cellOn ? <CellMarker ref={cellRef} sz={sz} totalMins={totalMins} onOpen={onNewAt} /> : null}
      </div>
    </div>
  );

  // ── Header controls (top row above the grid) ─────────────────────────────
  // v18.14.0 (H7): their own components, because on a short screen they leave
  // this card: Follow and zoom for App's header, Optimiser for the Summary.
  // `toolbarFolded` is App's, and the state they drive was App's already.
  const zoomBtns = (
    <TimelineZoomControls terse={full} mark={zoomMark}
      zoom={zoom} setZoom={setZoom} maxZoom={maxZoom} followZoom={followZoom}
      followNow={followNow} setFollowNow={setFollowNow} isToday={isToday} />
  );
  const rowBtns = showRowBtns ? (
    <TimelineRowControls rowH={sz.rowH} fit={fitRows && dragRow == null} canFit={canFit} onRowSize={onRowSize} onPress={pressRow} />
  ) : null;
  // v18.18.0 commit 16: on today and every later day (App decides, `reshuffleOn`);
  // the Optimiser toggle inside it is today's alone.
  const optBtns = reshuffleOn ? (
    <OptimiserControls autoOptimizer={autoOptimizer} setAutoOptimizer={setAutoOptimizer} onReshuffle={onReshuffle} isToday={isToday} lit={reshuffleLit} />
  ) : null;

  // ── Legend chips (status colours + indoor/outdoor + blocked) ─────────────
  const legendEls = [];
  Object.keys(STATUS_COLORS).forEach((s) => {
    legendEls.push(
      <span
        key={s}
        style={{
          fontSize: sz.legend, padding: "2px 8px", borderRadius: R.pill,
          background: BLOCK_BG[s] || BLOCK_BG.confirmed,
          color: BLOCK_INK[s] || "var(--text-on-accent)",
          border: RIM_SOLID,
          fontWeight: FW.semi, textTransform: "capitalize",
          boxShadow: "var(--shadow-flat)",
          display: "inline-flex", alignItems: "center", gap: 4
        }}
      >
        {/* v17.11.0: the legend chip carries the MARK as well as the colour and
            the word, so it teaches the pairing a block now uses. A legend that
            listed only colours while the blocks had gained a second encoding
            would explain the half that never needed explaining. */}
        <StatusIcon status={s} size={IC.inline} />
        {s}
      </span>
    );
  });
  legendEls.push(
    <span key="in" style={{ fontSize: sz.legend, padding: "2px 8px", borderRadius: R.pill, background: TBL.ind.bg, color: "var(--text-on-accent)", border: RIM_SOLID, fontWeight: FW.semi }}>
      indoor
    </span>
  );
  legendEls.push(
    <span key="out" style={{ fontSize: sz.legend, padding: "2px 8px", borderRadius: R.pill, background: TBL.out.bg, color: "var(--text-on-accent)", border: RIM_SOLID, fontWeight: FW.semi }}>
      outdoor
    </span>
  );
  legendEls.push(
    <span key="blocked" style={{ fontSize: sz.legend, padding: "2px 8px", borderRadius: R.pill, background: "var(--tl-blocked-badge)", color: "var(--text-on-accent)", border: RIM_SOLID, fontWeight: FW.semi }}>
      blocked
    </span>
  );

  // ── Quick-status popup (long-press → choose new status) ──────────────────
  // v17.0.0: the popup body moved VERBATIM to QuickStatusPopup.jsx so PlanView
  // shares the same status-gating (pending → Confirmed/Cancel; late no-show).
  // v18.3.0 (M3): in ModalPresence, so it animates out (PopupShell).
  const quickPopup = (
    <ModalPresence show={!!quickStatus} handoff={quickHandoff}>
      {quickStatus ? (
        <QuickStatusPopup
          booking={quickStatus.booking}
          late={late}
          today={today}
          nowMins={nowMins}
          onStatus={onStatus}
          onNoShow={onNoShow}
          onUnlock={onUnlock}
          onBookAgain={onBookAgain}
          onClose={() => setQuickStatus(null)} />
      ) : null}
    </ModalPresence>
  );

  // ── Final assembly ───────────────────────────────────────────────────────
  return (
    <div ref={cardRef} className={still ? "mgt-still" : undefined} style={{
      background: "var(--tl-card-bg)",
      // v18.3.0 (A9): no backdrop blur. The card sits over the flat --bg-app, where a
      // blur changes nothing (≤5/255 measured), and it spent the tablet's ≤4 budget.
      borderRadius: R.sheet,
      border: "1px solid var(--tl-card-border)",
      padding: toolbarFolded ? "4px 12px" : "10px 12px",
      boxShadow: "var(--shadow-soft)"
    }}>
      {barSlot ? createPortal(<>{zoomBtns}{rowBtns}</>, barSlot) : null}
      {toolbarFolded ? null : (
        <div style={{
          display: "flex", alignItems: "center", justifyContent: "space-between",
          marginBottom: 8, gap: 8, flexWrap: "wrap"
        }}>
          {optBtns || <div />}
          {/* v18.14.2 (Patryk): on a phone this wraps to a line of its own, where
              `space-between` has nothing to spread it against and leaves it left. */}
          <div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 12 }}>{zoomBtns}{rowBtns}{onFull ? <FullCardButton onPress={onFull} /> : null}</div>
        </div>
      )}
      {/* v17.8.0: the "Closed this day" notice that used to sit here moved to
          NotificationStrip. It was a day-level fact drawn per-view — here and,
          differently worded, in PlanView — while List had none. One section now
          says it once, above whichever view is showing. */}
      {/* v17.11.0: the empty-day prompt, which until now existed only in List.
          ABOVE the grid rather than instead of it — the grid is a picture of the
          room and an empty room is what you want to see on an empty day, plus
          the label column still lets you block a table. See EmptyDay.jsx. */}
      {/* v17.15.0: eased, not snapped — same `Reveal` as the notification strip.
          The `null` on the false branch is what lets the exit animate at all
          (Reveal caches only truthy children and collapses that cache). */}
      {/* The plain box is what useRowFit watches: a closed Reveal is no box at all. */}
      <div><Reveal show={isEmpty}>{isEmpty ? <EmptyDay closed={dayClosed} onNew={onNew} onWalkin={emptyWalkin} /> : null}</Reveal></div>
      {ruler}
      <div ref={rowsRef} style={{ display: "flex" }}>
        {labelCol}
        {gridCol}
      </div>
      {/* v19.1.0 (Patryk): the legend and the hint fold away where the rows would have
          to shrink for them. A fold of its own rather than a Reveal, because it stays
          mounted: useRowFit asks its natural height while it is shut. */}
      <div ref={keyBoxRef} aria-hidden={showKey ? undefined : true} style={{
        display: "grid", gridTemplateRows: showKey ? "1fr" : "0fr", opacity: showKey ? 1 : 0,
        transition: "grid-template-rows " + M.shift + ", opacity " + M.shift
      }}>
      <div style={{ overflow: "hidden", paddingInline: SP.tight, marginInline: -SP.tight }}>
      <div ref={keyRef} style={{ display: "flow-root" }}>
      <div style={{
        marginTop: 10, display: "flex", gap: 8, alignItems: "center",
        justifyContent: "space-between", flexWrap: "wrap"
      }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", flex: "1 1 auto", minWidth: 0 }}>
          {legendEls}
          {/* v19.0.0 (Patryk): the day's flags and the note corner, icon and words, only
              those a booking of the day carries. No pill: the pills stand for a block's colours, and
              a flag has none. Keyed to the day, so a day change replaces the list and
              only a flag that comes or goes on the day on screen slides. */}
          <FoldRows key={date + (bookingsReady ? "" : "|loading")} items={dayFlagsOf(day, nsMap, warnings, clashes, (b) => tagLine(bookingTags(b, guestTags, tagList)))} idOf={(f) => f.id} gap={8}>{(f) => (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: sz.legend, color: S.muted, paddingRight: 4 }}>
              {f.icon}
              {f.legend}
            </span>
          )}</FoldRows>
        </div>
        {/* v17.0.0 round 8: the Find/Settings pair moved OUT of this legend,
            first to App's date-nav row and (v17.9.0) up into App's header, so
            it sits in one place for all three views. The WA sandbox simulator
            button did NOT follow them — it lives in InboxPanel's own header. */}
      </div>
      {/* v17.9.0: this line said "= assign" and described a glyph that no longer
          exists — the block's handle is AssignIcon now. Exactly the trap
          CLAUDE.md records from the first icon pass ("update the COPY with the
          glyphs"), caught by a rendered-text sweep rather than by reading the
          diff, because nothing about the handle's change touches this file's
          hint string. It shows the icon inline instead of naming a character, so
          the two cannot come apart again. */}
      <div style={{ marginTop: 6, fontSize: sz.legend, color: S.muted, display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
        <span>tap booking to edit</span>
        <span aria-hidden="true">·</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}><AssignIcon size={IC.inline} />assign</span>
        <span aria-hidden="true">·</span>
        <span>hold to change status</span>
        <span aria-hidden="true">·</span>
        <span>tap table label to block</span>
        {cellOn ? (
          <>
            <span aria-hidden="true">·</span>
            <span>tap an empty cell to book</span>
          </>
        ) : null}
      </div>
      </div>
      </div>
      </div>
      {quickPopup}
    </div>
  );
}
);
