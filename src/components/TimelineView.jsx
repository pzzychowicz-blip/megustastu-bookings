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
//   • TimelineBlock — one booking, with touch handlers for long-press status
//                     popup (400ms hold) and short-tap edit. Holds its own
//                     timer / drag-detection refs (per-instance).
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
  ROW_H, LABEL_W, H, STATUS_COLORS, BLOCK_BG, BLOCK_INK,
  S, TBL, TIMELINE_TABLES, R, M, T, FW, IC, SP, RIM_SOLID, exitHold } from "../lib/constants";
import { useStatusBeat } from "../hooks/useStatusBeat";
import { useStatusFlow } from "../hooks/useStatusFlow";
import { drawnList } from "../lib/status-beat";
import { StatusFlow } from "./StatusFlow";
import { toMins, toTime, isIn, pct, liveBarDur, describeBooking, isReadableBlock, guestsLabel, firstStartOf } from "../lib/booking-logic";
import { railFlagsOf, dayFlagsOf, hasNoteCorner, RAIL_KEYS } from "./blockFlags";
import { FoldRows } from "./FoldRows";
import { noShowMap, identityKey, bookingTags, tagLine } from "../lib/customers";
import { Reveal, useFlip, SizeRing, ModalPresence, Presence, ALERT_TONES, textWidth } from "./atoms";
import { TimelineZoomControls } from "./TimelineZoomControls";
import { TimelineRowControls } from "./TimelineRowControls"; // v19.1.0
import { RowEdge } from "./RowEdge"; // v19.1.0
import { FullCardButton } from "./FullCardButton"; // v19.1.0
import { OptimiserControls } from "./OptimiserControls";
import { useRevealRows } from "../hooks/useRevealRows";
import { useEnterLeave } from "../hooks/useEnterLeave";
// v17.9.0: OverlapIcon is a REUSE, not a near-duplicate — the block's ex-"!!"
// and the notification strip's Overlap section render the same `warnings` entry.
import { WaitIcon, ClashIcon, AssignIcon, StatusIcon } from "./Icons";
import { QuickStatusPopup } from "./QuickStatusPopup";
import { beginHold } from "../lib/holdSelection";
import { pulse } from "../lib/haptics";
import { dragHoldMs } from "../lib/drag-hold";
import { EmptyDay } from "./EmptyDay";
import { hourLabelAt, isHourMark } from "../lib/time-grid";
import { visibleRail, twoLineBlock, seatedLayout, tapPads } from "../lib/block-layout";
import { useRowFit } from "../hooks/useRowFit";
import { FIT_ROW_MIN } from "../lib/row-fit";
import { unplacedOf, primaryGridTable, packLanes, unplacedHeight } from "../lib/unplaced";
import { edgeVelocity, edgeStep, scrollParentY, scrollBounds, scrollBoundsX, rowProbeY, dropY, rowTopOf } from "../lib/edge-scroll";
import { afterFrame, everyFrame, pageHidden } from "../lib/after-frame";
import { CELL_MINS, cellAt, cellOffer, dragAxis, draggedStart } from "../lib/cell-offer";

// A block moves in two ways at once and they are NOT the same kind of motion:
// left/width is the schedule changing (geometry — M.shift), transform is the
// hover/group lift answering a pointer (M.tap). One shared constant because
// four call sites paint a block or its ghost and they must lift in lockstep —
// the :has() ghost rule in index.css depends on exactly that.
// (Below the imports: it worked above them only because imports hoist, which is
// the kind of thing that stops being true the day a circular import appears.)
// v18.14.0 (correction 24, Patryk): and the warning border, which arrives and leaves
// with nobody pressing anything, so it takes M.move in both constants.
const TL_RIM = ", border-width " + M.move + ", border-color " + M.move;
const TL_MOVE = "left " + M.shift + ", width " + M.shift + ", height " + M.shift + ", transform " + M.tap + TL_RIM;
// v18.3.0 (M4): a RELEASED block travelling home. TL_MOVE's transform runs on
// M.tap because at rest a transform is the hover lift answering a pointer — but
// after a drag the same property carries the block back from wherever the
// finger left it, up to rows away, and anything that TRAVELS takes --t-move or
// --t-shift (DESIGN.md). Measured before: an 18px release went home in 145ms,
// and the drag's opacity and shadow switched off on the release frame. So for
// exitHold("shift") after a release the block uses this, and its opacity comes
// back on the same curve as the move. Then TL_MOVE again, so the hover lift
// stays quick. /review-animations: NOT the shadow. `box-shadow` repaints on
// every frame it animates (a 24px blur here, on the tablet, on a gesture used
// every service), and the eye is on the block travelling home; the drag shadow
// drops on the release frame, as it did before phase 4.
const TL_SETTLE = "left " + M.shift + ", width " + M.shift + ", height " + M.shift + ", transform " + M.shift + ", opacity " + M.shift + TL_RIM;

// v17.9.0: the hour-pill look, once. Three places in this file paint a time on
// --tl-hour-pill — the ruler's hour labels, a block's start-time chip, and a
// waitlist ghost's — and the two chips were byte-identical copies. The v17.8.0
// decision they encode is that a time is the same object wherever it appears, so
// the chip deliberately matches the ruler above it; that intent only survives if
// the fill, ink, radius and type live in ONE place.
//
// Deliberately NOT in lib/time-grid.js: every user is in this file, and there is
// no reason to export a style across a module boundary that nothing else reads.
// The two block chips drop to FW.medium — see the note at the block chip for why
// they are quieter than the ruler's, and why that is weight and not opacity.
const HOUR_PILL = {
  padding: "2px 4px", borderRadius: R.pill,
  fontSize: T.micro, fontWeight: FW.semi,
  fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap",
  background: "var(--tl-hour-pill)", color: "var(--text-on-accent)",
  boxShadow: "var(--shadow-flat)"
};

// ── The party-size ring (v17.9.0) ────────────────────────────────────────────
// v17.15.5: `SIZE_RING` moved to atoms.jsx as the `SizeRing` component — the
// List card is now a third consumer, and a style object imported from one view
// into another is not sharing, it is coupling. The recorded 0.55 white rim, and
// the measurements behind it, travelled with it; the block and the ghost pass
// no `rim` and are unchanged.


// ── How wide a block must be before it may wear a start-time chip (v17.9.0) ──
// Everything on a block except the name is flexShrink:0, so the name gets
// whatever is left. These are the measured widths of the fixed parts; the rule
// is "the name must still have NAME_MIN after all of them".
const CHIP_PX = 42;      // the start-time chip + its margin
const HANDLE_PX = 41;    // the assign handle (28 min-width + padding + rule)
const RING_PX = 24;      // the party-size ring + its margin (v17.9.0)
const FLAG_PX = 18;      // one IC.control (14px) flag icon + its 4px margin (v17.9.1)
const FREE_PX = 36;      // the "~Nm" table-turn pill + its margin (v17.9.1)
const CLASH_PX = 18;     // the double-booked marker + its margin (v17.11.0)
const STATUS_PX = 18;    // the status mark + its margin (v17.11.0) — on EVERY block
const NAME_MIN_PX = 55;  // ~6 characters and an ellipsis
// v18.14.0 (D1): what a two-line block spends before its second line's marks: the
// inset, the chip, and enough over for a 3px warn border's two extra sides.
const LINE_TWO_PX = 52;
// v18.16.0: the cell chip (table badge + time) and the gap that holds it off its
// cell, which is what the marker needs free beside a cell before it flips.
// Measured on DEV: 69.6px for a two-digit table, plus the 4px gap.
const CELL_CHIP_PX = 78;

// ── v18.14.0 (H2): Larger text ───────────────────────────────────────────────
// One geometry per text size, chosen once in TimelineView and handed down, so no
// block can disagree with the row it sits in. The widths above are measurements of
// this file's DOM at the normal size, and the large set is the same measurements
// taken again. Names, times and table numbers go up two steps, the rest of the
// Timeline one, and the icons stay: they are read by shape. The print sheet has its
// own geometry and is not touched.
const TL_NORMAL = {
  rowH: ROW_H, name: T.small, time: T.micro, timeLine: 12, label: T.small, note: T.micro, legend: T.small,
  ring: 18, ringStyle: null, twoLineRow: 41,
  chipPx: CHIP_PX, ringPx: RING_PX, freePx: FREE_PX, nameMinPx: NAME_MIN_PX, lineTwoPx: LINE_TWO_PX,
  cellChipPx: CELL_CHIP_PX, nowClear: 38
};
const TL_LARGE = {
  rowH: 52, name: T.lead, time: T.body, timeLine: 14, label: T.lead, note: T.small, legend: T.body,
  ring: 22, ringStyle: { width: 22, height: 22, fontSize: T.body }, twoLineRow: 49,   /* @canvas */
  chipPx: 49, ringPx: 28, freePx: 44, nameMinPx: 70, lineTwoPx: 58,
  cellChipPx: 86 /* 77.3 measured, plus the gap */, nowClear: 44
};

// v19.1.0: `twoLineRow` is the shortest row a two-line block fits: the name's line
// (13 / 17), line 2 (`ring`), its 2px, and the 8 a block leaves of its row. Under
// Fit height a row can be shorter, and there every block is one line (`short`).

// One object per height, kept, so every block's `sz` holds its identity between
// renders. Not a useMemo: the React Compiler cannot keep one here, and skips the view.
const SIZED = new Map();
function sizedTo(textSz, rowH) {
  const key = textSz.rowH + "|" + rowH;
  if (!SIZED.has(key)) SIZED.set(key, { ...textSz, rowH: rowH, short: rowH < textSz.twoLineRow });
  return SIZED.get(key);
}

// v17.9.1: the rail's flags as DATA, so "how many fit" and "which ones
// survive" are two questions with two separate answers.
//
// TWO ORDERS, ONE LIST. The ARRAY order is the RAIL order (left to right on the
// block). `keep` is the DROP priority (lowest survives longest); see
// block-layout.js. They are one literal on purpose: held apart, they drift.
//
// v18.2.0 phase 22 — built HERE, once, for both readers. TimelineBlock draws
// these and `chipRoomFor` counts them, and the count was a second hand-kept
// list of the same five conditions: a flag added to the rail and not to it
// would let the day's start-time chips claim room a block does not have. The
// same phase added a flag, which is when that would have happened.
//
// Also phase 22, Patryk: deposit and the NEW indoor/outdoor preference should
// be visible on booking blocks. At 1× on a 1280px tablet a 90-minute block is
// 126px and its fixed parts take 114, so no flag fits there at all; he chose
// to make these two the LAST flags to drop — only the size ring and the
// overstaying mark outlast them — over squeezing the name for them or moving
// them off the rail. So the ladder is no longer "informational first, then the
// exception states": deposit and the preference now outrank locked and repeat
// no-show, which still outrank the preferred-tables star. Overstaying stays on
// top — a party sitting in the next booking's table, the one mark a host acts on
// before anything else.
// v18.4.0: `railFlagsOf` lives in ./blockFlags.jsx, where the printed timeline
// (TimelineSheet) reads the same list.
function chipRoomFor(b, noShows, warn, clash, sz) {
  const flags = railFlagsOf(b, noShows, warn, "").length;
  return sz.chipPx + HANDLE_PX + sz.ringPx + sz.nameMinPx + STATUS_PX + (clash ? CLASH_PX : 0) + FLAG_PX * flags;
}

// v19.1.0 (Patryk): a short row has one line, so what does not fit there leaves in
// this order: the Assign button first, then the flags (`visibleRail`), and the start
// time last, because the block's place under the hours still tells it. At the
// tablet's 1.5x a 90-minute block is 162px and the four parts that stay fit it.
// Tables are still assigned by dragging, or from the booking.
const SHORT_NAME = 0.85;   // of the name's floor: Larger text needs 9px less than it
const SHORT_END = 6;       // what the button leaves behind it, between the status and the edge
const waiting = (b) => b.status === "confirmed" || b.status === "pending";
// v19.2.0: a seated party's name in its outline (`nameOutside`). The label's inset from the
// block's end, and the least a block needs to draw its status mark and the button both.
const OUT_GAP = 8;
// The least width with room for the status mark and the button.
const HANDLE_ROOM = STATUS_PX + HANDLE_PX + SHORT_END;
// Any block that is not a seated one: its button is in it.
const NOT_SEATED = { nameOut: false, button: true, handleIn: HANDLE_PX, outPx: 0 };
// The button as it is drawn. It is drawn twice, white on the block and in the card's ink in
// the outline, both held at the same place, so the block's edge turns the one into the other.
const HANDLE_W = 42;
const HANDLE_GAP = 4;
const NO_PAD = { left: 0, right: 0 };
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
function shortChipFits(widthPx, clash, sz) {
  return widthPx >= sz.chipPx + sz.nameMinPx * SHORT_NAME + sz.ringPx + STATUS_PX + SHORT_END + (clash ? CLASH_PX : 0);
}

// v17.9.1: what a block can afford to show at its current width is decided by
// `visibleRail` (src/lib/block-layout.js) — a priority ladder, extracted so it
// is reachable by a test. The five measured widths above are what this file
// feeds it; the ladder itself, and the reasoning for its order, live there.
//
// One consequence worth stating where the render is: this produces a MIXED grid
// by design — two blocks side by side can carry different numbers of markers —
// which is the opposite of the all-or-nothing rule `chipsOn` follows two hundred
// lines down. Both are right. The chip rule exists so the DAY reads
// consistently; this one exists so an individual block stays legible; and where
// they disagree, the block wins, because an unreadable block is not consistent
// with anything.

// v17.11.0: the word for each status, for the status mark's accessible name and
// hover title. It is the LIST CARD's vocabulary, not a new one — the badge there
// has always said "Seated" / "Confirmed", and the whole point of putting a mark
// on the block is that the two views stop describing one attribute two ways.
// `cancelled` is here for completeness; the timeline filters those out.
const STATUS_LABEL = {
  pending: "Pending — awaiting confirmation",
  confirmed: "Confirmed",
  seated: "Seated",
  completed: "Completed",
  cancelled: "Cancelled",
};

// ── TimelineBlock — one booking block (v15.8.0: hoisted to module scope) ───────
// Previously an inline component inside TimelineView, which made React remount it
// every render (new function identity) — so its DOM node was recreated each time,
// breaking CSS position transitions and per-instance long-press refs. As a stable
// module-level component the node persists, so `transition: left/width` eases a
// reposition (seated-shift / reshuffle) and the status colour + long-press
// work reliably. Former closures are now props.
// v17.9.0: one wrapper for every marker on the block's right-hand flag rail.
// Module scope, per the inline-sub-component rule — a component declared inside
// TimelineBlock's body would be a new TYPE on every render and remount all four
// flags each time. `title` carries what the glyph cannot: the deposit's amount,
// the no-show count, which booking an overstay is blocking.
//
// /code-review fix: `role="img"` + `aria-label`, not `title` alone. These four
// flags used to be TEXT inside the label string ("[L]", the currency symbol,
// "!!"), so a screen reader read them out as part of the block. As bare SVGs
// they are `aria-hidden` (every icon in Icons.jsx is, correctly — an icon beside
// its own label must not be announced twice), and a plain `<span title>` with no
// role gets no reliable accessible name, so the information simply left the
// accessibility tree. These are the block's EXCEPTION states — locked against
// the optimizer, money taken, someone sitting in a table the next booking needs
// — i.e. exactly what this whole change argued was too important to let the
// ellipsis eat. Losing them to a screen reader instead is the same loss by
// another route. The label text already existed; only the attribute was missing.
function BlockFlag({ title, children }) {
  return (
    <span role="img" aria-label={title} title={title} style={{
      flexShrink: 0, marginLeft: 4, display: "flex", alignItems: "center",
      position: "relative"
    }}>{children}</span>
  );
}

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
function TimelineBlock({ b, live = b, quiet = false, flipId, nowMins, today, totalMins, warnings, clash = null, late = null, noShows = 0, tags = "", showChip = false, freeMin = null, currency = "€", pxPerMin = 1, onEdit, onManual, setQuickStatus, homeTable = null, tableAtY = null, setDragHover = null, onDropOnTable = null, seedFlip = null, handOffQuick = null, leaving = false, arriving = false, focusFallbackRef = null, sz = TL_NORMAL, onRetime = null, setDragTime = null, syncGridScroll = null, padL = 0, padR = 0 }) {
  const d = liveBarDur(b, nowMins, today);
  const sm = toMins(b.time) - OPEN * 60;
  const left = pct(OPEN * 60 + sm);
  const w = Math.max((d / totalMins) * 100, 0.5) + "%";
  const warn = warnings[b.id];
  const [flow, flowDone] = useStatusFlow(live.status, quiet);
  const bgc = flow ? "transparent" : BLOCK_BG[live.status] || BLOCK_BG.confirmed;
  // v16.1.0: running-late amber border (confirmed booking past its time — the
  // `late` prop is "warn"/"noshow" from App's lateMap). Seated-overstay
  // warnings keep precedence (they carry the more urgent red tier).
  // v17.11.0: a DOUBLE-BOOKING outranks both. It is not a prediction like the
  // overstay warning or the late timer — it is the schedule already being
  // wrong, and one of these two parties is going to be turned away.
  //
  // It reuses the overstay's danger red rather than introducing a sixth block
  // border colour. The two are told apart by the things that carry the meaning:
  // the ClashIcon on the rail, and the hatched band drawn across the minutes
  // both bookings claim. Adding a red-adjacent hue here would have made the
  // border the distinguishing signal, which is the colour-only-status mistake
  // this release exists to fix.
  const rim = clash
    ? "var(--tl-block-warn)"
    : warn
      ? (warn.overdue ? "var(--tl-block-warn)" : "var(--tl-block-warn-soon)")
      : (late ? "var(--tl-block-late)" : null);
  // v15.8.2: note marker — bookings with a note get a subtle "dog-ear" folded
  // corner. Kept OUT of the label string so it never truncates on narrow blocks.
  // v18.5.1 (Patryk): a booking with a tag shows the corner too, note or no
  // note. "Allergy" is the note that matters most at the table, and until now a
  // tagged booking with nothing typed in Notes looked like one with nothing to
  // read. `tags` is the block's tag line, the guest's and the occasion's.
  const hasNote = hasNoteCorner(b, tags);
  // v17.9.0 (second pass): the label carries the NAME and nothing else.
  //
  // It used to accumulate four flags — " [L]" locked, " [!]" repeat no-show,
  // " €" deposit, " !!" overstaying — and the v17.9.0 first pass defended them
  // as "ASCII, not glyphs, and deliberately part of the truncating label
  // string" while moving ★ out for the opposite reason. Both halves of that
  // defence were wrong in the same way the emoji argument had been:
  //
  //   • Truncating with the name was never correct FOR THESE. They are the
  //     exception state — locked means the optimizer must not move this party,
  //     !! means someone is sitting in a table the next booking needs — and the
  //     ellipsis ate them first, so the flags vanished on exactly the crowded
  //     day when they matter. That is the argument that moved ★ out; it applies
  //     here with more force, because a preferred table is a preference and an
  //     overstay is a problem.
  //   • "It is ASCII" is not a reason to look different from every other mark
  //     on the same 36px surface. `[L]` in brackets beside a drawn star and a
  //     drawn hourglass is the "not one medium" complaint in a plainer costume.
  //
  // The deposit marker was the worst of the four: it printed the CURRENCY
  // SYMBOL from settings/general, so the flag for "money has been taken" was a
  // different shape per restaurant setting. It is a banknote now (v17.9.1 —
  // v17.9.0's coin read as a target at 11px), and the amount — which the symbol
  // never showed anyway — is in the hover title.
  // …and then the label stopped being a string at all: `name + " (size)"` is
  // now a name span and a size ring, so nothing is concatenated here.
  // The rail's flags — `railFlagsOf` (module scope) builds them, because
  // `chipRoomFor` has to count the same list. v17.9.1's notes on the two
  // orders, and phase 22's new drop order, are there.
  const allFlags = railFlagsOf(b, noShows, warn, currency);
  // v17.9.1 review fix: the freeing-soon pill is part of the FIXED cost when it
  // is showing. It is `flexShrink: 0` like everything else on the rail, and the
  // comment at its render site — "the seated block is near full width this late,
  // so there's room" — only holds at the DEFAULT 15-minute window. `freeSoonWindow`
  // goes to 60, and `freeingSoon` shows the pill whenever `end - now <= window`,
  // so on a 60-minute booking with a 60-minute window it is on screen from the
  // first minute of the visit, when a seated block is a few pixels wide. Leaving
  // it out reproduced the exact pile-up this budget exists to prevent.
  // v17.11.0: the clash marker is part of the FIXED cost, not a rail flag, so
  // it can never be dropped. The ladder in block-layout.js sheds informational
  // flags first and exception flags last, and a double-booking is not on that
  // scale at all: it is the one marker that says this booking's table is
  // already promised to somebody else. A seated block starts a few pixels wide
  // and grows, so anything droppable is invisible for the first stretch of
  // every visit — which for this marker would mean it disappears exactly while
  // a host is deciding where to put the party who just walked in.
  // v18.14.0 (D1): a two-line block's name has a line to itself, so line 2's start
  // takes the name's place in this sum, and the ring and flags still drop in the
  // ladder's order.
  const twoLine = !sz.short && twoLineBlock(b.status, showChip);
  // v19.2.0 (Patryk): a party that has just sat down has its name in the outline, and its
  // Assign button at the outline's end for the whole visit (`seatedLayout`).
  const blockPx = d * pxPerMin;
  const seated = b.status === "seated";
  const restPx = !seated ? 0 : Math.max(0, ((b.originalDuration || b.duration) - d) * pxPerMin);
  const fullName = nameWidth(b.name, sz.name);
  const { nameOut, button, handleIn, outPx } = !seated ? NOT_SEATED : seatedLayout(
    blockPx, restPx, STATUS_PX + SHORT_END + (clash ? CLASH_PX : 0), freeMin != null ? sz.freePx : 0,
    HANDLE_PX, OUT_GAP, fullName
  );
  // The ring goes where the whole name still fits beside it, or where the name is cut anyway.
  const outRoom = outPx - sz.ringPx;
  const ringOut = outRoom >= fullName || (outPx < fullName && outRoom >= sz.nameMinPx);
  // No button where it would leave a finger nothing of the block to open it by.
  const hasHandle = blockPx + restPx >= HANDLE_ROOM && (seated ? button
    : !sz.short || !waiting(b) || blockPx >= chipRoomFor(b, noShows, warnings[b.id], !!clash, sz));
  // What the button takes of the block: all of it, or what the block has reached of it.
  const overPx = -restPx - (rim && restPx ? 3 : 0);
  const handlePx = !hasHandle ? SHORT_END : seated ? Math.max(SHORT_END, handleIn) : HANDLE_PX;
  const nameFloor = nameOut ? 0 : hasHandle ? sz.nameMinPx : sz.nameMinPx * SHORT_NAME;
  // On two lines the name starts where the fold is, and its inset is the one-line
  // block's (Patryk), so the fold gives way. A 3px border takes it further in,
  // because the fold is clipped to the padding box while the name moves with it.
  const fold = !twoLine ? 14 : rim ? 8 : 11;
  const { showRing, flags: railFlags } = visibleRail(
    blockPx,
    handlePx + (twoLine ? sz.lineTwoPx : nameFloor + (showChip ? sz.chipPx : 0)) + (freeMin != null ? sz.freePx : 0)
      + STATUS_PX + (clash ? CLASH_PX : 0),
    nameOut ? Infinity : sz.ringPx, FLAG_PX, allFlags
  );
  // v16.0.0: at-a-glance start-time chip. Compact translucent pill before the
  // name. The show/hide decision (`showChip`) is made ONCE at the TimelineView
  // level for the WHOLE day — all blocks show chips or none do (a mixed grid
  // read messy in live QA). marginLeft clears the v15.8.2 dog-ear corner so a
  // noted booking's fold never overlaps. v18.14.0 (D1): a day without this chip
  // wears the time on line 2 instead, so a block always shows it.
  // v16.1.1: wrapped in a HORIZONTAL Reveal (eases occupied width 0↔full) rather
  // than Presence (transform slide). Presence only translated the chip, so the
  // flexbox reserved/released the chip's width in one frame and the sibling name
  // span SNAPPED. With the width easing, the flex:1 name slides in lockstep.
  const timeChip = (
    <Reveal show={showChip} horizontal speed="shift" style={{ pointerEvents: "none" }}>
      {/* v17.8.0 correction (Patryk): the chip now matches the HOUR PILLS on the
          ruler above the grid — same --tl-hour-pill fill, same white text, same
          radius. It used to be a translucent white wash, which meant its
          appearance was a function of whatever block it happened to sit on: pale
          on amber, bright on green, and legible on neither at 10px. A time is a
          time wherever it appears, so it should look identical to the ruler that
          labels the same axis. This is also what lets the amber blocks keep
          white ink at 1.8:1 without the START TIME becoming unreadable — the
          chip carries its own opaque background and is not affected.
          v17.8.0 held this at `opacity: 0.8`, because at full strength an opaque
          slate pill on every block out-shouted the guest NAME beside it — the
          thing you actually read a block for. The goal was right; the mechanism
          was not, and v17.9.0 measured why.

          Opacity conflates QUIET with FAINT. Composited over each block fill it
          put the chip at 3.72–4.62:1 in every status and both themes — below AA
          in all ten cases, on the one piece of INFORMATION a block carries and
          the exact element the amber exemption in constants.js leans on. At full
          strength the same chip is 5.15–6.10:1, comfortably AA, with no token
          touched.

          And the diagnosis underneath: the chip was not too loud in absolute
          terms. It out-shouted the name because the NAME sits at 1.86–2.97:1 on
          the amber fills (the recorded exemption). Dimming the one legible
          element to match the illegible ones is levelling down.

          So the hierarchy is set by WEIGHT instead, which is what separates the
          two ideas: the chip drops to FW.medium against the name's FW.bold, so
          it recedes without going faint. Type weight is the app's own answer to
          this — it is the whole argument behind the v17.8.0 `T`/`FW` scale, that
          weight carries emphasis so size (or here, opacity) does not have to. */}
      <span style={{
        ...HOUR_PILL,
        fontSize: sz.time, flexShrink: 0, marginLeft: 6, lineHeight: sz.timeLine + "px", fontWeight: FW.medium,
        pointerEvents: "none", position: "relative"
      }}>{b.time}</span>
    </Reveal>
  );

  // The rail's marks, drawn once and placed by the line count: at the end of the
  // line on a one-line block, after the ring on line 2 on a two-line one.
  const marks = (
    <>
        {/* v17.9.0: the flag rail — the four markers that used to be appended to
            the label string, plus the ★ that was floating on the left. Order is
            Patryk's: deposit, preferred, then the exception flags, then the
            Assign handle. All flexShrink:0 — the name truncates, these survive.
            v17.9.1: …up to the point where they stop fitting, at which they are
            dropped rather than clipped on top of each other. See blockBudget. */}
        {/* v17.11.0: the STATUS mark leads the rail — on every block, never
            dropped, and the one marker here that is not conditional.

            A block's status was `BLOCK_BG[b.status]` and nothing else: no text,
            no mark, a WCAG 1.4.1 failure that three of the review's seven passes
            found independently. The legend at the bottom of the view is a lookup,
            not an in-context indicator, and it does nothing at all for a screen
            reader. `StatusIcon` shipped in v17.10.0 for exactly this and went
            onto buttons only.

            It leads because it is not a flag: the flags say what is unusual about
            a booking, and this says what the booking IS. It is also the only part
            of the rail that answers the question the three views used to answer
            three different ways — List names the status in a badge, Plan uses
            occupancy fills, and Timeline said it in colour alone.

            Fixed cost, like the clash marker, for the same reason: a seated block
            is drawn at its LIVE duration, so it starts a few pixels wide and
            grows, and a droppable status mark would be missing from every block
            for the first stretch of every visit — i.e. exactly while the party is
            being seated. `role="img"` + `aria-label` come from BlockFlag, so the
            status finally reaches the accessibility tree too. */}
        <BlockFlag title={STATUS_LABEL[live.status] || live.status}>
          <StatusIcon status={live.status} size={IC.control} />
        </BlockFlag>
        {/* v18.14.0 (correction 23, Patryk): a slot per flag, in rail order, so one
            that arrives or leaves opens sideways and the name slides with it.
            Mapped from `railFlags` they snapped, on a save and on a zoom, while the
            chip beside them eased. Everything that folds in a block takes the speed
            its width changes at (v19.2.0: they took --t-reveal's 520ms, so a seated
            block had closed 135ms before what was folding inside it). A flag gone from the list leaves on the copy
            its Reveal kept. */}
        {RAIL_KEYS.map((k) => {
          const f = railFlags.find((x) => x.k === k);
          return (
            <Reveal key={k} horizontal speed="shift" show={!!f} style={{ flexShrink: 0 }}>
              {f ? <BlockFlag title={f.title}>{f.icon}</BlockFlag> : null}
            </Reveal>
          );
        })}
        {/* The double-booked marker sits LAST among the markers, nearest the
            handle. v17.9.0's rail order is facts first, exception states last
            (deposit, preferred, then locked / repeat-no-show / overstaying), and
            a clash is the most severe exception of all — so it takes the end of
            that run rather than jumping the queue to the front. Outside
            `railFlags` because it is never dropped; the title names the other
            party, which is the question anyone who sees this marker asks next and
            the one thing the stripe cannot say. */}
        <Reveal horizontal speed="shift" show={!!clash} style={{ flexShrink: 0 }}>
          {clash ? (
            <BlockFlag title={"Double-booked with " + clash.names.join(", ")
              + (clash.tables.length ? " on " + (clash.tables.length === 1 ? "table " : "tables ") + clash.tables.join(", ") : "")}>
              <ClashIcon size={IC.control} />
            </BlockFlag>
          ) : null}
        </Reveal>
    </>
  );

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

  // v17.12.0: what the block SAYS. Unlike the List card this is a leaf control
  // — its flags are decorative spans, not buttons — so `role="button"` is both
  // correct and safe here, and ARIA's children-presentational rule costs
  // nothing because every mark's meaning is folded into this string instead.
  //
  // It carries the two states v17.11.0 made visible, since they are the whole
  // reason a host looks at this block twice: a clash means two parties are
  // already promised one table, and late is the prediction that leads to one.
  // /code-review: the identity half comes from `describeBooking` — the one
  // source ListView's card and PlanView's table read too. Only the STATE
  // clauses are local, and correctly so: they describe how this block is being
  // drawn right now, not what the booking is.
  const a11yLabel =
    describeBooking(live) +
    // v18.5.0: the booking's tags ("Allergy, VIP · Birthday"), which the block
    // draws no mark for (Patryk): they are here and in the hover title only.
    // Every " · " becomes a comma, not the first: `replace` with a string stops
    // at one, and a tag's own name may hold the mark ("Nut · sesame").
    (tags ? ", tagged " + tags.split(" · ").join(", ") : "") +
    (clash ? ", double-booked" : "") +
    (warn ? ", overstaying" : "") +
    (late === "warn" ? ", running late" : late === "noshow" ? ", not arrived" : "");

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
        // The seated ghost outline mirrors this exact transition so the two lift together.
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
      {/* ── v17.9.0 (Patryk): WHO on the left, WHAT ABOUT THEM on the right ────
          The block used to interleave the two: a ★ between the time and the
          name, the party size in brackets inside the name string, and the rest
          of the flags appended after it. So the one line you scan a grid of
          blocks for — the name — began at a position that depended on whether
          this particular party had preferred tables, and ended wherever its
          flags happened to stop.

          Now the left is identity and never varies (time · name · size) and
          everything else is a fixed-width rail on the right. The name is the
          only element that shrinks, which is the correct thing to lose. */}
      {/* v17.12.0 (/code-review): `role="button"` lives HERE, on everything
          except the assign handle — not on the block itself.
          ARIA makes a button's children PRESENTATIONAL, and this block CONTAINS
          a control: the manual-assign handle below. Putting the role on the
          outer element hid that control from assistive technology, which is the
          precise rule this same version wrote into CLAUDE.md after refusing to
          make the List card a button for the identical reason. The first pass
          justified it with "its flags are decorative spans, not buttons" — true
          of the flags, false of the handle four elements further down.
          Splitting it costs nothing in layout: this wrapper takes the same
          `1 1 0%` the name group used to take against the handle, and the name
          group keeps that basis inside it, so the grow/shrink distribution is
          arithmetically what it was. The absolutely-positioned children (the
          status colour, the note dog-ear) stay OUTSIDE it — they are painted
          against the block's own box and have nothing to do with its name.
          Enter and Space go through `handleClick`, so they inherit its
          `didLong` guard and cannot fire the edit form on the tail of a
          press-and-hold. */}
      <div
        role={leaving ? undefined : "button"}
        tabIndex={leaving ? -1 : 0}
        aria-label={leaving ? undefined : a11yLabel}
        /* v18.18.0 (Part 2 batch 3): the hover description. This wrapper is
           most of the block, so its title is what a resting mouse finds, and
           the innermost title wins: it carries the tags the outer `title`
           shows, or they would be seen only over the rail's edges. */
        title={leaving ? undefined : "Open " + (b.name || "(no name)") + "'s booking to edit it; right-click for its status, drag to move it" + (tags ? " · " + tags : "")}
        onKeyDown={leaving ? undefined : (e) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          handleClick();
        }}
        style={{ flex: "1 1 0%", minWidth: 0, height: "100%", display: "flex", alignItems: "center" }}
      >
      {timeChip}
      {/* Name + size as ONE `flex: 1` group, and the `1 1 0%` basis is
          load-bearing rather than shorthand convenience. With a `0 1 auto`
          basis the group's content counts toward the line's base size, which
          tips a narrow block into flexbox's SHRINK phase — and shrink is
          distributed across every item with a non-zero basis, so the start-time
          chip gets squeezed too. It rendered "19:0" on a 144px block. A zero
          basis keeps the line in the GROW phase: the group takes whatever is
          left over, the name ellipsises inside it, and nothing else is touched.
          (This is exactly what the old `flex: 1` name span did; the regression
          came from splitting it in two without carrying the basis over.)

          The group also pushes the flag rail right on its own, so there is no
          spacer element and no marginLeft:auto that would have to be moved onto
          whichever conditional flag happens to render first. */}
      <div style={{
        flex: "1 1 0%", minWidth: 0, paddingLeft: nameOut ? 0 : 6, overflowX: "clip",
        display: "flex", flexDirection: "column", position: "relative",
        opacity: nameOut ? 0 : 1, transition: "opacity " + M.move
      }}>
        <span style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
          <span style={{
            minWidth: 0, fontSize: sz.name, fontWeight: FW.bold,
            whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis"
          }}>{b.name}</span>
          {/* The party size. It was "(6)" inside the name string, which put a pair
              of parentheses in the middle of the block's one bold text run and
              made the size the first thing the ellipsis took after the name. A
              ring is the same fact at a glance and it is flexShrink:0, so it
              survives. Transparent fill: it is a count, not a status, and a
              filled pill here would compete with the time chip. */}
          {/* The negative margin is what keeps this row the height of the name. The
              ring is 18 tall to the name's 13, and this Reveal is on the row while
              line 2 eases, so without it line 2 steps 2.5px as the Reveal goes.
              `overflowX: clip` above is for the same reason: `hidden` would cut the
              ring's top and bottom off, where `clip` leaves the other axis alone. */}
          <Reveal horizontal speed="shift" show={showRing && !twoLine} style={{ flexShrink: 0, marginBlock: -2.5 /* @canvas */ }}>
            <SizeRing n={b.size} style={{ marginLeft: 6, ...sz.ringStyle }} />
          </Reveal>
        </span>
        {/* v18.14.0 (D1): line 2. A day whose blocks cannot all fit the chip used
            to drop the time from every block, and ring and flags then cut the
            names shorter still. Now that day is two-line: the name alone above,
            and the time, ring, status and flags under it, the time at the name's
            own left edge. A change of zoom eases: this line opens as the one-line
            rail and chip close, and the name rises with it because the group is
            centred in the block. */}
        <Reveal speed="shift" show={twoLine}>
          <span style={{
            display: "flex", alignItems: "center",
            height: sz.ring, marginBottom: 2
          }}>
            <span style={{
              ...HOUR_PILL,
              fontSize: sz.time, flexShrink: 0, lineHeight: sz.timeLine + "px", fontWeight: FW.medium,
              pointerEvents: "none"
            }}>{b.time}</span>
            <Reveal horizontal speed="shift" show={showRing} style={{ flexShrink: 0 }}>
              <SizeRing n={b.size} style={{ marginLeft: 4, ...sz.ringStyle }} />
            </Reveal>
            {marks}
          </span>
        </Reveal>
      </div>
      <Reveal horizontal speed="shift" show={!twoLine} style={{ flexShrink: 0 }}>{marks}</Reveal>
      {/* v16.3.0: table-turn countdown pill — a seated block within ~15 min of
          its scheduled end shows "~Nm" (translucent, like the start-time chip).
          Flex item before the assign handle (no absolute overlap of the name); the
          seated block is near full width this late, so there's room. */}
      <Reveal horizontal speed="shift" show={freeMin != null} style={{ flexShrink: 0 }}>
        {freeMin != null ? (
          <span style={{
            flexShrink: 0, marginRight: 2, padding: "2px 4px", borderRadius: R.pill,
            fontSize: sz.time, fontWeight: FW.bold, lineHeight: sz.timeLine + "px", fontVariantNumeric: "tabular-nums",
            whiteSpace: "nowrap", position: "relative",
            background: "var(--blk-wash)",
            pointerEvents: "none"
          }}>{"~" + freeMin + "m"}</span>
        ) : null}
      </Reveal>
      {/* The room the button takes of the block; it is drawn over it, below. */}
      <div style={{
        flexShrink: 0, width: !hasHandle ? (nameOut ? HANDLE_GAP : SHORT_END) : Math.max(nameOut ? HANDLE_GAP : SHORT_END, HANDLE_W + HANDLE_GAP - restPx),
        transition: "width " + M.shift
      }} />
      </div>
      <HandleFace show={hasHandle} right={overPx} ink="inherit" rule="var(--blk-rule)" />
      </div>
      {/* v19.2.0 (Patryk): the rest of the booked time, inside the outline: the name and the
          size while the block has no room for them, and the part of the button the block has
          not reached. A child of the block, so a tap, a hold and a drag anywhere on it are
          the block's, and it travels with it. In a List card's ink, since it stands on the
          card. Mounted from the tap (`live`) at no width, in px, and eased as the block's
          own width is, so its right edge never moves while the block draws back. The block's
          own label says the name, so this is not said twice. */}
      {seated || live.status === "seated" ? (
        <div aria-hidden="true" style={{
          position: "absolute", top: 0, bottom: 0, left: "calc(100% + " + (rim ? 3 : 0) + "px)", width: restPx,
          overflow: "hidden", color: S.text, transition: "width " + M.shift
        }}>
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
function CellChip({ tableId, time, sz }) {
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
  // the block is drawn at (`liveBarDur`), so two blocks in a lane never touch.
  const unplacedLanes = packLanes(unplaced.map((b) => {
    const s = toMins(b.time);
    return { id: b.id, s: s, e: s + Math.max(liveBarDur(b, nowMins, today), 1), b: b };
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
  function cellFor(b, id, snap, pad = NO_PAD) {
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
    // v19.2.0: always there, and seen only while the party sits, so it fades both ways.
    // It comes as the block draws back, not from the tap: the fill over it is see-through,
    // and green dashes showed on an amber block. It goes from the tap.
    const sits = b.status === "seated" && (snap ? b : liveOf(b)).status === "seated";
    const origD = b.originalDuration || b.duration;
    const sm = toMins(b.time) - OPEN * 60;
    const gLeft = pct(OPEN * 60 + sm);
    const gW = Math.max((origD / totalMins) * 100, 0.5) + "%";
    const ghost = (
      <div
        className={"mgt-tlghost" + (fx ? " " + fx : "")}
        // Never on a leaving copy: one element per id in useFlip's map.
        data-flip-id={primary && !snap && sits ? b.id + "__ghost" : undefined}
        style={{
          position: "absolute", top: 3, height: (sz.rowH - 8) + "px",
          left: gLeft, width: gW,
          background: "transparent", borderRadius: 10,   /* @canvas */
          border: "2px dashed " + BLOCK_BG.seated,
          boxSizing: "border-box", pointerEvents: "none",
          opacity: sits ? 1 : 0,
          transition: TL_MOVE + ", opacity " + M.move
        }}
      />
    );
    // A leaving copy is keyed apart from the live block, so React never hands
    // one's instance (its drag, its settle, its timers) to the other. It wears
    // its snapshot's marks, no status overlay and no flip id, and takes no
    // handlers (TimelineBlock's `leaving`).
    if (snap) {
      return (
        <Fragment key={"leaving-" + b.id}>
          {tail}
          {ghost}
          <TimelineBlock sz={sz} leaving b={b} pxPerMin={railPxPerMin} flipId={null} nowMins={nowMins} today={today} totalMins={totalMins} warnings={snap.warnings} clash={snap.clash} currency={currency} late={snap.late} noShows={snap.noShows} showChip={snap.chip} freeMin={primary ? snap.freeMin : null} />
        </Fragment>
      );
    }
    return (
      <Fragment key={b.id}>
        {tail}
        {ghost}
        <TimelineBlock sz={sz} arriving={arriving.has(b.id)} focusFallbackRef={scrollRef} b={b} pxPerMin={railPxPerMin} live={liveOf(b)} quiet={catchingUp} flipId={primary ? b.id : null} nowMins={nowMins} today={today} totalMins={totalMins} warnings={warnings} clash={clashes[b.id] || null} currency={currency} late={late[b.id] || null} noShows={nsMap[identityKey(b)] || 0} tags={tagLine(bookingTags(b, guestTags, tagList))} showChip={chipFor(b)} freeMin={primary ? (freeing[b.id] != null ? freeing[b.id] : null) : null} onEdit={onEdit} onManual={onManual} setQuickStatus={setQuickStatus} homeTable={id} tableAtY={tableForClientY} setDragHover={hoverRow} onDropOnTable={onDropOnTable} seedFlip={seedFlip} handOffQuick={handOffQuick} onRetime={onRetime} setDragTime={hoverTime} syncGridScroll={syncGridScroll} padL={pad.left} padR={pad.right} />
      </Fragment>
    );
  }

  const gridRows = TIMELINE_TABLES.map((tbl) => {
    const id = tbl.id;
    const rows = day.filter((b) => (b.tables || []).includes(id));
    const tblBlocks = dayBlocks.filter((bl) => bl.tableId === id);
    const pads = tapPads(rows.map((b) => {
      const from = toMins(b.time) - OPEN * 60, sat = liveBarDur(b, nowMins, today);
      return { id: b.id, from: from * railPxPerMin, to: (from + (b.status === "seated" ? Math.max(sat, b.originalDuration || b.duration) : sat)) * railPxPerMin };
    }), totalMins * railPxPerMin, H.touch);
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
        {/* v15.8.1: render each seated booking's dashed "ghost" (original-duration
            outline) IMMEDIATELY BEFORE its block, so the ghost mirrors EVERY cell
            effect: (1) reposition — same left/width + transform transition; (2) vertical
            reassign — FLIP on the PRIMARY cell only (distinct `__ghost` id namespace so
            it never collides with the block's data-flip-id={b.id}); (3) hover-lift — the
            ghost paints under its block but, being its immediate preceding sibling, is
            scaled by the `.mgt-tlghost:has(+ .mgt-hover-scale:hover)` rule (index.css)
            so it lifts in lockstep with the block. */}
        {rows.map((b) => cellFor(b, id, null, pads[b.id]))}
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
