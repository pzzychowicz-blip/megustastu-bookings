// src/lib/timeline-look.js
//
// What the parts of the Timeline share: how a block moves, the hour pill, and the
// measured widths and the row for each text size. It was at the top of TimelineView.jsx
// until v19.3.0 (#17), when the block became files of its own; a value two of them read
// is here, so neither can hold a copy.

import { ROW_H, R, M, T, T_PX, FW } from "./constants";
import { toMins, isReadableBlock } from "./booking-logic";

// A block moves in two ways at once and they are NOT the same kind of motion:
// left/width is the schedule changing (geometry — M.shift), transform is the
// hover/group lift answering a pointer (M.tap). One shared constant because
// every block and waitlist ghost lifts alike.
// v18.14.0 (correction 24, Patryk): and the warning border, which arrives and leaves
// with nobody pressing anything, so it takes M.move in both constants.
const TL_RIM = ", border-width " + M.move + ", border-color " + M.move;
export const TL_MOVE = "left " + M.shift + ", width " + M.shift + ", height " + M.shift + ", transform " + M.tap + ", filter " + M.tap + TL_RIM;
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
export const TL_SETTLE = "left " + M.shift + ", width " + M.shift + ", height " + M.shift + ", transform " + M.shift + ", opacity " + M.shift + TL_RIM;

// v17.9.0: the hour-pill look, once. Several parts of the Timeline paint a time on
// --tl-hour-pill — the ruler's hour labels, a block's start-time chip, and a
// waitlist ghost's — and the two chips were byte-identical copies. The v17.8.0
// decision they encode is that a time is the same object wherever it appears, so
// the chip deliberately matches the ruler above it; that intent only survives if
// the fill, ink, radius and type live in ONE place.
//
// The two block chips drop to FW.medium — see the note at the block chip for why
// they are quieter than the ruler's, and why that is weight and not opacity.
export const HOUR_PILL = {
  padding: "2px 4px", borderRadius: R.pill,
  fontSize: T.micro, fontWeight: FW.semi,
  fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap",
  background: "var(--tl-hour-pill)", color: "var(--text-on-accent)",
  boxShadow: "var(--shadow-flat)"
};

// v19.3.0 (#8): where an hour's label stands against its line. Centred on it, but for the
// day's first hour, whose line is the ruler's left edge: centred there it would lose its
// left half, so it starts 6px before the line, inside the ruler's 8px of padding. `off` is
// how far its centre then is from the line, in px, which the now-pill's rule needs: a pill
// is `clear` wide, to within a pixel (TL_NORMAL and TL_LARGE below).
const FIRST_LABEL_PX = -6;
export function hourLabelSpot(first, clear) {
  return first
    ? { transform: "translateX(" + FIRST_LABEL_PX + "px)", off: clear / 2 + FIRST_LABEL_PX }
    : { transform: "translateX(-50%)", off: 0 };
}

// Where the now-pill's centre stands, in px of a ruler `width` wide: on its minute, but
// never so near an end that the ruler cuts it. Its first minutes after opening showed half
// a time (7px of the pill at 13:02). `left` says the same to the browser, whose ruler may be
// wider than `width`.
export function nowPillSpot(share, width, clear) {
  const near = hourLabelSpot(true, clear).off;
  return {
    left: "clamp(" + near + "px, " + share * 100 + "%, calc(100% - " + near + "px))",
    x: Math.min(Math.max(share * width, near), width - near)
  };
}

// ── How wide a block must be before it may wear a start-time chip (v17.9.0) ──
// Everything on a block except the name is flexShrink:0, so the name gets
// whatever is left. These are the measured widths of the fixed parts; the rule
// is "the name must still have NAME_MIN after all of them".
const CHIP_PX = 42;      // the start-time chip + its margin
export const HANDLE_PX = 41;    // the assign handle (28 min-width + padding + rule)
const RING_PX = 24;      // the party-size ring + its margin (v17.9.0)
export const FLAG_PX = 18;      // one IC.control (14px) flag icon + its 4px margin (v17.9.1)
const FREE_PX = 36;      // the "~Nm" table-turn pill + its margin (v17.9.1)
export const CLASH_PX = 18;     // the double-booked marker + its margin (v17.11.0)
export const STATUS_PX = 18;    // the status mark + its margin (v17.11.0) — on EVERY block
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
// the block's DOM at the normal size, and the large set is the same measurements
// taken again. Names, times and table numbers go up two steps, the rest of the
// Timeline one, and the icons stay: they are read by shape. The print sheet has its
// own geometry and is not touched.
export const TL_NORMAL = {
  rowH: ROW_H, name: T_PX.small, time: T_PX.micro, timeLine: 12, label: T_PX.small, note: T_PX.micro, legend: T_PX.small,
  ring: 18, ringStyle: null, twoLineRow: 41,
  chipPx: CHIP_PX, ringPx: RING_PX, freePx: FREE_PX, nameMinPx: NAME_MIN_PX, lineTwoPx: LINE_TWO_PX,
  cellChipPx: CELL_CHIP_PX, nowClear: 38
};
export const TL_LARGE = {
  rowH: 52, name: T_PX.lead, time: T_PX.body, timeLine: 14, label: T_PX.lead, note: T_PX.small, legend: T_PX.body,
  ring: 22, ringStyle: { width: 22, height: 22, fontSize: T_PX.body }, twoLineRow: 49,   /* @canvas */
  chipPx: 49, ringPx: 28, freePx: 44, nameMinPx: 70, lineTwoPx: 58,
  cellChipPx: 86 /* 77.3 measured, plus the gap */, nowClear: 44
};

// v19.1.0: `twoLineRow` is the shortest row a two-line block fits: the name's line
// (13 / 17), line 2 (`ring`), its 2px, and the 8 a block leaves of its row. Under
// Fit height a row can be shorter, and there every block is one line (`short`).

// One object per height, kept, so every block's `sz` holds its identity between
// renders. Not a useMemo: the React Compiler cannot keep one here, and skips the view.
const SIZED = new Map();
export function sizedTo(textSz, rowH) {
  const key = textSz.rowH + "|" + rowH;
  if (!SIZED.has(key)) SIZED.set(key, { ...textSz, rowH: rowH, short: rowH < textSz.twoLineRow });
  return SIZED.get(key);
}

// What a block of `flagCount` flags needs before its line may hold the start-time chip too.
// `chipRoomFor` (blockFlags.jsx) counts the flags.
export function chipRoom(flagCount, clash, sz) {
  return sz.chipPx + HANDLE_PX + sz.ringPx + sz.nameMinPx + STATUS_PX + (clash ? CLASH_PX : 0) + FLAG_PX * flagCount;
}

// v19.1.0 (Patryk): a short row has one line, so what does not fit there leaves in
// this order: the Assign button first, then the flags (`visibleRail`), and the start
// time last, because the block's place under the hours still tells it. At the
// tablet's 1.5x a 90-minute block is 162px and the four parts that stay fit it.
// Tables are still assigned by dragging, or from the booking.
export const SHORT_NAME = 0.85;   // of the name's floor: Larger text needs 9px less than it
export const SHORT_END = 6;       // what the button leaves behind it, between the status and the edge
export function shortChipFits(widthPx, clash, sz) {
  return widthPx >= sz.chipPx + sz.nameMinPx * SHORT_NAME + sz.ringPx + STATUS_PX + SHORT_END + (clash ? CLASH_PX : 0);
}

// The Assign button's width as it is drawn (HandleFace.jsx), and the gap before it.
export const HANDLE_W = 42;
export const HANDLE_GAP = 4;
// A seated party's name in its outline (`nameOutside`): its inset from the block's end.
export const OUT_GAP = 8;

// From where to where a table block's bar is drawn, in minutes, or null when none of it is
// on the grid (`openM` to `endM`). It may be stored to any time ("until 23:59" on a day that
// closes at 22:00), and a bar past the grid's end made the grid scroll further than its
// ruler, so at the far right every hour label stood over another hour (v19.3.0).
// `least` is the shortest a bar may be drawn, taken from before its end.
export function barSpan(bl, openM, endM, least = 0) {
  if (!isReadableBlock(bl)) return null;
  const from = bl.allDay ? openM : Math.max(toMins(bl.from), openM);
  const to = bl.allDay ? endM : Math.min(toMins(bl.to), endM);
  return to > from ? { from: Math.min(from, Math.max(openM, to - least)), to } : null;
}
