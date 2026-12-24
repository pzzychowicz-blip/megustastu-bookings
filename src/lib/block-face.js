// src/lib/block-face.js
//
// What one Timeline block shows, decided from the booking and the block's width before
// anything is drawn: its place, its border, one line or two, which side of its end a
// seated party's name stands on, and whether the ring, each flag and the Assign button
// are there. The rules themselves are in block-layout.js; this is the order they are
// asked in. TimelineBlock.jsx and its parts only draw the answer. (v19.3.0, #17: it was
// the first half of TimelineBlock.)

import { OPEN } from "./constants";
import { toMins, pct, liveBarDur, describeBooking } from "./booking-logic";
import { visibleRail, twoLineBlock, seatedLayout } from "./block-layout";
import { FLAG_PX, CLASH_PX, STATUS_PX, HANDLE_PX, HANDLE_W, HANDLE_GAP, SHORT_NAME, SHORT_END, OUT_GAP, chipRoom } from "./timeline-look";

export const waiting = (b) => b.status === "confirmed" || b.status === "pending";
// The least width with room for the status mark and the button.
const HANDLE_ROOM = STATUS_PX + HANDLE_PX + SHORT_END;
// Any block that is not a seated one: its button is in it.
const NOT_SEATED = { nameOut: false, button: true, handleIn: HANDLE_PX, outPx: 0 };
// A seated block is drawn at no less than this (`liveBarDur`).
const SEATED_MIN = 15;

/**
 * @param {object} b         the booking in the shape it is drawn in (useStatusBeat)
 * @param {object} at        {nowMins, today, totalMins, pxPerMin, roomPx, sz}: the grid. `roomPx`
 *                           is what is free after the block on its table (`roomAfter`)
 * @param {object} marks     {warn, clash, late, flags, showChip, freeMin, namePx}: what it
 *                           carries. `flags` is `railFlagsOf`'s list, `namePx` the whole name's width
 */
export function blockFace(b, { nowMins, today, totalMins, pxPerMin, roomPx, sz }, { warn, clash, late, flags, showChip, freeMin, namePx }) {
  const d = liveBarDur(b, nowMins, today);
  const sm = toMins(b.time) - OPEN * 60;
  const left = pct(OPEN * 60 + sm);
  const w = Math.max((d / totalMins) * 100, 0.5) + "%";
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
  const restPx = !seated ? 0 : Math.min(roomPx, Math.max(0, ((b.originalDuration || b.duration) - d) * pxPerMin));
  const { nameOut, button, handleIn, outPx } = !seated ? NOT_SEATED : seatedLayout(
    blockPx, restPx, SEATED_MIN * pxPerMin, STATUS_PX + SHORT_END + (clash ? CLASH_PX : 0), freeMin != null ? sz.freePx : 0,
    HANDLE_PX, OUT_GAP, namePx
  );
  // The ring goes where the whole name still fits beside it, or where the name is cut anyway.
  const outRoom = outPx - sz.ringPx;
  const ringOut = outRoom >= namePx || (outPx < namePx && outRoom >= sz.nameMinPx);
  // No button where it would leave a finger nothing of the block to open it by.
  const hasHandle = blockPx + restPx >= HANDLE_ROOM && (seated ? button
    : !sz.short || !waiting(b) || blockPx >= chipRoom(flags.length, !!clash, sz));
  // What the button takes of the block: all of it, or what the block has reached of it.
  const overPx = -restPx - (rim && restPx ? 3 : 0);
  const handlePx = !hasHandle ? SHORT_END : seated ? Math.max(SHORT_END, handleIn) : HANDLE_PX;
  const nameFloor = nameOut ? 0 : hasHandle ? sz.nameMinPx : sz.nameMinPx * SHORT_NAME;
  // On two lines the name starts where the fold is, and its inset is the one-line
  // block's (Patryk), so the fold gives way. A 3px border takes it further in,
  // because the fold is clipped to the padding box while the name moves with it.
  const fold = !twoLine ? 14 : rim ? 8 : 11;
  // One consequence of the ladder: this produces a MIXED grid by design (two blocks side by
  // side can carry different numbers of markers), the opposite of the all-or-nothing rule
  // `chipsOn` follows. Both are right: the chip rule exists so the DAY reads consistently,
  // this one so a block stays legible, and where they disagree the block wins.
  const { showRing, flags: railFlags } = visibleRail(
    blockPx,
    handlePx + (twoLine ? sz.lineTwoPx : nameFloor + (showChip ? sz.chipPx : 0)) + (freeMin != null ? sz.freePx : 0)
      + STATUS_PX + (clash ? CLASH_PX : 0),
    nameOut ? Infinity : sz.ringPx, FLAG_PX, flags
  );
  // The room the button takes of the block's line; the button is drawn over it.
  const endPx = nameOut ? HANDLE_GAP : SHORT_END;
  const slotPx = !hasHandle ? endPx : Math.max(endPx, HANDLE_W + HANDLE_GAP - restPx);
  return { left, w, rim, twoLine, fold, showRing, railFlags, seated, restPx, nameOut, ringOut, hasHandle, overPx, slotPx };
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
//
// `live` is the booking as it is, whatever shape the block is still drawn in.
export function blockSays(live, { tags, clash, warn, late }) {
  return describeBooking(live) +
    // v18.5.0: the booking's tags ("Allergy, VIP · Birthday"), which the block
    // draws no mark for (Patryk): they are here and in the hover title only.
    // Every " · " becomes a comma, not the first: `replace` with a string stops
    // at one, and a tag's own name may hold the mark ("Nut · sesame").
    (tags ? ", tagged " + tags.split(" · ").join(", ") : "") +
    (clash ? ", double-booked" : "") +
    (warn ? ", overstaying" : "") +
    (late === "warn" ? ", running late" : late === "noshow" ? ", not arrived" : "");
}
