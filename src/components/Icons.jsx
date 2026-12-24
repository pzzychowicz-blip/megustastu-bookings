// src/components/Icons.jsx
// v17.8.0 — the app's icon set.
//
// ── Why this exists ──────────────────────────────────────────────────────────
// The app drew its icons with emoji: 🔍 ⏳ ⚠ ⇄ ⬓ ◧. Two problems, one of them
// not cosmetic.
//
// 1. They are not ONE medium. `ViewTools` put a full-colour OS emoji (🔍)
//    directly beside a hand-drawn monochrome SVG (CogIcon) in the same 34px
//    pair. No amount of sizing reconciles a colour glyph with a hairline
//    stroke — they are drawn by different renderers, in different weights, and
//    only one of them follows `currentColor`.
// 2. They render DIFFERENTLY per platform. An emoji is painted from the OS
//    font, so 🔍 is one shape on the iPads, another on the Android tablet, and
//    a third in the Chrome tab. U+26A0 ⚠ is worse: Unicode defaults it to text
//    presentation, macOS honours that, and Android's Chrome substitutes the
//    colour emoji anyway — so the same warning marker is a thin outline on one
//    device in the restaurant and a yellow sign on another.
//
// ── v17.9.0: the rule above was narrowed, on purpose ─────────────────────────
// v17.8.0 drew the line at "does this render as a colour emoji", and kept
// ✕ ‹ › ▲ ▼ ▸ ▾ ✓ ★ as text on the grounds that they inherit colour and weight
// for free and truncate with their label. That reasoning is sound and it was
// still the wrong line, for a reason the emoji argument obscures: **an icon set
// that covers only the glyphs with a rendering BUG is not an icon set, it is a
// patch.** The app ended up drawing its dismiss control as a text ✕ two
// millimetres from a hand-drawn SVG cog — the exact "not one medium" complaint
// in point 1 above, just with a monochrome glyph instead of a colour one.
//
// So every CONTROL mark is now drawn here. TWO things stay text, and they are a
// category, not an exception list:
//
//   • Prose arrows inside sentences — "Settings → Opening hours", the history
//     entries ("status → completed"), the shift labels. These are punctuation
//     in a text run. An SVG in the middle of a sentence is a rendering bug, not
//     an icon.
//   • Keycap labels in Shortcuts.jsx (← → ↑ ↓ ⇧). They depict the key you press.
//     Replacing them with drawn arrows breaks the mapping to the physical
//     keyboard, which is the entire content of that screen.
//
// It was THREE. The timeline's bracketed `[L]` / `[!]` / `!!` were defended as
// "ASCII, not glyphs, and deliberately part of the truncating label string" —
// see the second-pass note further down for why neither half of that survived.
//
// The truncation cost is real and is paid explicitly: TimelineView's ★ moved
// OUT of the label string into the marker row (where the note dog-ear and the
// waitlist ⏳ already live), so it no longer truncates with the name — it is now
// a fixed-width marker that survives a narrow block, which is what a "this party
// has preferred tables" flag should do anyway.
//
// House style, inherited from CogIcon (SettingsChrome.jsx, the one icon that
// was already drawn properly): 24×24 viewBox, no fill, `currentColor` stroke,
// round caps and joins. `strokeWidth` scales down as the icon does, or a 14px
// icon at stroke-2 reads heavier than a 20px one.

// v17.13.0: the three `size = 20` defaults in this file are now IC.chrome. They
// were the only numeric icon sizes left anywhere — off the IC scale (12/14/18)
// and reachable by any caller that omits the prop. All 31 exports are currently
// called with an explicit size, so nothing on screen moves; what changes is that
// the fallback is a member of the scale rather than a fourth value. Enforced by
// check:style Rule 8.
import { IC } from "../lib/constants";

function Svg({ size = IC.chrome, stroke, children }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor"
      // Optical compensation: 2 is right at 20px, too heavy below ~16px.
      strokeWidth={stroke != null ? stroke : size >= 18 ? 2 : 2.2}
      strokeLinecap="round" strokeLinejoin="round"
      style={{ display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

// ── v17.9.0: the control marks (ex ✕ ✓ ★ ▲ ▼ ▸ ▾ ‹ › 🖨 ⬇ ✎ and the ASCII = / >)
// Chevrons are ONE shape at four rotations rather than four hand-drawn paths, so
// a disclosure that turns and a nav arrow that points can never drift apart.
function Chevron({ deg, ...rest }) {
  return (
    <Svg {...rest}>
      <g transform={"rotate(" + deg + " 12 12)"}><path d="M9 5l7 7-7 7" /></g>
    </Svg>
  );
}
export function ChevronRightIcon(props) { return <Chevron deg={0} {...props} />; }
export function ChevronDownIcon(props) { return <Chevron deg={90} {...props} />; }
export function ChevronLeftIcon(props) { return <Chevron deg={180} {...props} />; }
export function ChevronUpIcon(props) { return <Chevron deg={270} {...props} />; }

// v18.19.1: the drag grip (Settings → Layout's reorderable lists), six dots in
// two columns, the mark every touch platform uses for "hold here and drag".
// Filled dots, not stroked points: at 14px a round cap is 2.2 units across and
// reads as dust; a radius of 1.6 stays a dot. Judged rasterised at IC.control.
export function GripIcon(props) {
  return (
    <Svg {...props}>
      {[6, 12, 18].map(function (y) {
        return [9, 15].map(function (x) {
          return <circle key={x + "-" + y} cx={x} cy={y} r={1.6} fill="currentColor" stroke="none" />;
        });
      })}
    </Svg>
  );
}

// v19.1.0: into full screen and out of it (FullCardButton).
export function ExpandIcon(props) {
  return (
    <Svg {...props}>
      <path d="M14.5 4H20v5.5M20 4l-6.5 6.5M9.5 20H4v-5.5M4 20l6.5-6.5" />
    </Svg>
  );
}

export function ShrinkIcon(props) {
  return (
    <Svg {...props}>
      <path d="M19 10.5h-5.5V5M13.5 10.5L20 4M5 13.5h5.5V19M10.5 13.5L4 20" />
    </Svg>
  );
}

// The full-screen bar's WhatsApp mark: there is no room there for the word.
export function ChatIcon(props) {
  return (
    <Svg {...props}>
      <path d="M12 4a8 8 0 0 0-6.9 12L4 20l4-1.1A8 8 0 1 0 12 4z" />
    </Svg>
  );
}

// v19.1.0: the Timeline's row height. Two rules and the arrow between them, so it is
// not the zoom beside it. Judged rasterised at IC.inline.
export function RowHeightIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 3h16M4 21h16M12 7.5v9M9 10l3-3 3 3M9 14l3 3 3-3" />
    </Svg>
  );
}

// v19.1.0: the three views, for the full-screen bar's button (ViewMenu.jsx). Each is
// what its view draws: bars along a day, lines of bookings, a table and its chairs.
export function TimelineViewIcon(props) {
  return (
    <Svg {...props}>
      <path d="M3.5 3v18M7.5 6.5h7M11 12h9.5M7.5 17.5h5" />
    </Svg>
  );
}
export function ListViewIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 6h.01M4 12h.01M4 18h.01M9 6h11.5M9 12h11.5M9 18h11.5" />
    </Svg>
  );
}
export function PlanViewIcon(props) {
  return (
    <Svg {...props}>
      <rect x="6.5" y="6.5" width="11" height="11" rx="2" />
      <path d="M9.5 2.5h5M9.5 21.5h5M2.5 9.5v5M21.5 9.5v5" />
    </Svg>
  );
}

// v19.1.0: RowHeightIcon turned: how wide. The Plan at the width of its card, and the
// Timeline's zoom where the row height stands beside it (the full-screen bar).
export function WidthIcon(props) {
  return (
    <Svg {...props}>
      <path d="M3 4v16M21 4v16M7.5 12h9M10 9l-3 3 3 3M14 9l3 3-3 3" />
    </Svg>
  );
}

export function CloseIcon(props) {
  return (
    <Svg {...props}>
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </Svg>
  );
}

export function CheckIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 12.5l5.5 5.5L20 6.5" />
    </Svg>
  );
}

// The preferred-tables marker. FILLED, unlike every other icon here, because it
// replaces ★ (U+2605, the solid star) rather than ☆ — and because it is a flag
// on a saturated block where an outline star at 10px closes up into a blob.
export function StarIcon({ size = IC.chrome }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24"
      fill="currentColor" stroke="none"
      style={{ display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      <path d="M12 2.6l2.9 5.9 6.5.95-4.7 4.58 1.11 6.47L12 17.44l-5.81 3.06 1.11-6.47-4.7-4.58 6.5-.95z" />
    </svg>
  );
}

export function PrintIcon(props) {
  return (
    <Svg {...props}>
      <path d="M6 9V3h12v6" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="8" rx="1.5" />
    </Svg>
  );
}

export function DownloadIcon(props) {
  return (
    <Svg {...props}>
      <path d="M12 3v12" />
      <path d="M7 10.5l5 5 5-5" />
      <path d="M3.5 20.5h17" />
    </Svg>
  );
}

// v18.2.0 phase 62: the mark on every Delete and Remove — a bin with a lid and
// two staves. It was the WhatsApp inbox's own (WaIcons.jsx, drawn for its two
// Deletes) and moved here, unchanged, when Patryk made it the app's: one
// drawing, so the inbox's Delete and the booking form's cannot drift.
export function TrashIcon(props) {
  return (
    <Svg {...props}>
      <line x1="4" y1="6.5" x2="20" y2="6.5" />
      <path d="M9 6.5V4.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 4.5v2" />
      <path d="M6.5 6.5l1 13a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l1-13" />
      <line x1="10.5" y1="10.5" x2="10.8" y2="17" />
      <line x1="13.5" y1="10.5" x2="13.2" y2="17" />
    </Svg>
  );
}

// Rename / edit. A pencil on a baseline rather than a bare nib — at 14px a
// lone diagonal reads as a slash, which is what the ex-✎ looked like next to
// the ✓ it sits beside.
export function EditIcon(props) {
  return (
    <Svg {...props}>
      <path d="M14.5 4.5l5 5L9 20H4v-5z" />
      <path d="M13 6l5 5" />
    </Svg>
  );
}

// v19.0.0: the note corner, for the legend under the Timeline's grid. A block with
// its top-left corner folded, where the block draws it; on the block the corner is
// white on a colour, which cannot show on the page. No pencil: rasterised at the
// 14px it ships at, the block's 8px pencil is a smudge inside the triangle, and a
// pencil alone is EditIcon, which means rename. Five others were tried (a break in
// the outline around the corner, the bare triangle, an outlined one with a nib).
export function NoteCornerIcon(props) {
  return (
    <Svg {...props}>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M3.6 13.5v-7a3 3 0 0 1 3-3h7z" fill="currentColor" />
    </Svg>
  );
}

// Manual table assignment (ex the ASCII `=`). A grid of tables with one picked,
// which is literally what the modal it opens asks you to do. The `=` it replaces
// was meant to evoke two pushed-together tables and read as an equals sign.
export function AssignIcon(props) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="4" width="8" height="7" rx="1.6" />
      <rect x="13.5" y="4" width="8" height="7" rx="1.6" />
      <rect x="2.5" y="14" width="8" height="7" rx="1.6" />
      <path d="M14 17.5l2.5 2.5 5-5" />
    </Svg>
  );
}

export function SearchIcon(props) {
  return (
    <Svg {...props}>
      <circle cx={11} cy={11} r={7} />
      <path d="M20 20l-3.9-3.9" />
    </Svg>
  );
}

// The waitlist marker (ex-⏳). An hourglass, not a clock: the waitlist is about
// a party WAITING, not about a time of day — which is the distinction the
// reminder banner's ex-⏰ blurred.
export function WaitIcon(props) {
  return (
    <Svg {...props}>
      <path d="M6 2h12" />
      <path d="M6 22h12" />
      <path d="M6 2v5l6 5 6-5V2" />
      <path d="M6 22v-5l6-5 6 5v5" />
    </Svg>
  );
}

export function SwapIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 8h13" />
      <path d="M13 4l4 4-4 4" />
      <path d="M20 16H7" />
      <path d="M11 20l-4-4 4-4" />
    </Svg>
  );
}

// Split-direction glyphs (ex-◧ / ⬓). The filled half is the pane the label
// names, so the icon is a diagram of the resulting layout rather than a symbol
// to memorise. Filled with currentColor at low opacity, which the stroke-only
// Svg wrapper can't express, hence the local <svg>.
function SplitGlyph({ size = IC.chrome, vertical }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round"
      style={{ display: "block", flexShrink: 0 }}
      aria-hidden="true"
    >
      <rect x={3} y={3} width={18} height={18} rx={3} />
      {vertical
        ? <><path d="M12 3v18" /><rect x={3} y={3} width={9} height={18} rx={3} fill="currentColor" opacity={0.35} stroke="none" /></>
        : <><path d="M3 12h18" /><rect x={3} y={3} width={18} height={9} rx={3} fill="currentColor" opacity={0.35} stroke="none" /></>}
    </svg>
  );
}

/** Side-by-side split (two panes left/right). */
export function SplitSideIcon(props) { return <SplitGlyph {...props} vertical />; }
/** Top-and-bottom split (two panes stacked). */
export function SplitStackIcon(props) { return <SplitGlyph {...props} />; }

// ── v17.8.0: the notification-section icons ──────────────────────────────────
// One per section of NotificationStrip, replacing the 8px semantic dot. The dot
// said "something", coloured; these say WHICH something, and keep the colour —
// every one is `currentColor`, so the strip tints them with the same `tone` the
// dot used and nothing about the colour system changes.
//
// They also do a second job the dot could not: collapsed, the strip lists an
// icon + count per live section, so "2 late, 1 waiting" is legible without
// expanding. That only works if every section has a mark of its own, which is
// why the four the brief didn't name are drawn here too.

// The strip's lid when several sections are live — a plain bell, the generic
// "notifications" mark. Deliberately the QUIET one of the two bells: it labels
// the container, and the container must not out-shout the reminder inside it.
export function BellIcon(props) {
  return (
    <Svg {...props}>
      <path d="M18 8a6 6 0 1 0-12 0c0 6-2 7-2 7h16s-2-1-2-7" />
      <path d="M13.7 20a2 2 0 0 1-3.4 0" />
    </Svg>
  );
}

// Reminders — the same bell RINGING. A reminder is a bell that has gone off, so
// it is the plain bell plus motion arcs rather than a different object; the two
// read as one family at 14px, which a bell-vs-clock pairing would not.
export function BellRingIcon(props) {
  return (
    <Svg {...props}>
      <path d="M17 9a5 5 0 0 0-10 0c0 5-1.8 6.2-1.8 6.2h13.6S17 14 17 9" />
      <path d="M13.4 19a2 2 0 0 1-2.8 0" />
      <path d="M20.2 5.4a7.5 7.5 0 0 1 1.5 3.4M3.8 5.4a7.5 7.5 0 0 0-1.5 3.4" />
    </Svg>
  );
}

// Running late — a stopwatch, not a clock face. The crown and side buttons are
// what separate "elapsed time is the problem" from "here is the time", which is
// the whole distinction between this section and Reminders.
export function LateIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="13.5" r="7.5" />
      <path d="M12 9.5v4l2.6 2.1" />
      <path d="M9.6 2.5h4.8" />
      <path d="M12 2.5v3" />
      <path d="M19.6 5.2l1.6 1.6M4.4 5.2L2.8 6.8" />
    </Svg>
  );
}

// Overlap warnings — two blocks sharing a span, which is literally the fault:
// the top bar's tail runs under the bottom bar's head. A warning triangle would
// have described the severity, which the colour already does.
export function OverlapIcon(props) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="5" width="13" height="5.5" rx="1.6" />
      <rect x="8.5" y="13.5" width="13" height="5.5" rx="1.6" />
      <path d="M12 10.5v3" />
    </Svg>
  );
}

// Double-booked (v17.11.0) — two overlapping rounded squares: the same slot
// claimed twice, which is exactly the fault.
//
// It could NOT reuse OverlapIcon, even though that icon's own comment ("two
// blocks sharing a span, which is literally the fault") describes a clash at
// least as well as it describes the overstay it was drawn for. The strip lists
// an icon + count PER SECTION in its collapsed tally, so two sections wearing
// one mark would render "⧉2 ⧉1" and say nothing. An icon there is an identity,
// not a decoration.
//
// The two marks split along what the two sections actually mean: OverlapIcon's
// offset bars are a TIME fault (one booking running into the next), and this is
// an ASSIGNMENT fault (two bookings holding one table). Squares rather than
// block-proportioned rectangles on purpose — made wider and offset diagonally
// they converge on OverlapIcon's silhouette, which is the one shape in the set
// this must not be confused with.
//
// Chosen by rasterising six candidates at the 14px it ships at and magnifying,
// per the DepositIcon lesson. Four failed there and would have looked fine at
// 24: two arrowheads facing each other merged into a pair of plus signs; a
// bar-with-dots merged into one blob; two chevrons facing made a BOWTIE, which
// at 14px is WaitIcon's hourglass — the mark of the waitlist section sitting in
// the same tally row; and two bars on one baseline read as a single long bar
// with holes punched in it, a domino rather than a collision.
export function ClashIcon(props) {
  return (
    <Svg {...props}>
      <rect x="2.5" y="7.5" width="12" height="12" rx="2.5" />
      <rect x="9.5" y="4.5" width="12" height="12" rx="2.5" />
    </Svg>
  );
}

// More actions (v18.2.0) — the List card's ⋯, which opens the quick-status
// card. Three FILLED dots: a zero-length round-capped stroke is exactly the
// stroke width, which at the 14px this ships at is ~1.3px — a dot you cannot
// aim at or see. r 1.4 plus the house stroke gives ~2.5px dots at 14px.
export function MoreIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" />
    </Svg>
  );
}

// Not on the grid (v18.2.0) — the notification strip's section for bookings the
// timeline's Unplaced row holds. A DASHED table: dashes are already this app's
// word for "not really there" — the Unplaced row's own border, the seated
// ghost's original-duration outline, the resh waitlist ghost's edge — so the
// mark reuses a vocabulary instead of inventing one. It is an IDENTITY in the
// strip's collapsed tally (see ClashIcon above), so it must not read as any
// neighbour there: ClashIcon is two SOLID squares, ClosedIcon a slashed circle,
// OverlapIcon two bars. One square, broken. Dash length is chosen for the 14px
// it ships at (IC.control): four dashes a side read as a broken edge there,
// where eight blur back into a solid square.
export function UnplacedIcon(props) {
  return (
    <Svg {...props}>
      <rect x="4" y="4" width="16" height="16" rx="3" strokeDasharray="3.2 2.8" />
    </Svg>
  );
}

// v19.0.1 — "Outside the hours": a booking whose time the day's hours refuse.
// A clock, because it is about the TIME, with a dashed rim, because the block
// is not really on the grid (`UnplacedIcon`'s "dashes mean not really there").
// The strip's tally is one mark per section, so it must not read as
// `LateIcon` (a clock with a stem and a bell's ears) or `ClosedIcon` (a struck
// circle); both stay solid. The hands are the time mark the app already uses.
// Judged rasterised at 14px, magnified, beside those three (DESIGN.md's method).
export function OffHoursIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" strokeDasharray="3.4 3.2" />
      <path d="M12 7.5V12l3 2" />
    </Svg>
  );
}

// Copy the voucher number (v18.0.0 session 8) — Patryk supplied the mark: two
// overlapping sheets inside a ring.
//
// ── THE RING IS LOAD-BEARING, NOT DECORATION ────────────────────────────────
// Two overlapping squares on their own ARE `ClashIcon` directly above, and that
// icon is an IDENTITY in the notification strip's collapsed tally rather than a
// decoration — its own note explains that two sections wearing one mark would
// render "⧉2 ⧉1" and say nothing. `VouchersSettings.jsx` had declined an icon
// here for precisely that reason and shipped the word "Copy" instead. The
// enclosure is what makes the two marks separable: a ring reads as an action you
// can take, where ClashIcon sits bare in a tally row. Drop the circle and this
// becomes the collision the set spent a version avoiding.
//
// ── THE FRONT SHEET IS FILLED ───────────────────────────────────────────────
// The second deliberate exception to the set's no-fill rule after `StarIcon`,
// and for StarIcon's reason: three nested outlines inside a 24-unit ring close
// up into a blob at the sizes this ships at. The fill is also what carries the
// "one sheet in front of another" read — with both sheets outlined, the overlap
// is ambiguous about which is on top.
//
// ── THE BACK SHEET IS AN L, AND THAT IS THE LOAD-BEARING PART ───────────────
// It is an L rather than a whole square because that is what is VISIBLE of it:
// the front sheet covers its lower-left corner. The first version of this
// comment stopped there and called it "fewer strokes for the same silhouette",
// which was true and was not the reason.
//
// **Judged rasterised at 18px and magnified, against four candidates** — the
// DepositIcon lesson, and it rejected the first drawing that shipped in this
// commit rather than confirming it. What the magnification showed:
//
//   • The first attempt put the ring at r=10 (inner edge r=9) with the L's
//     corner 7.78 from centre — barely one device pixel of clearance at 18px —
//     so the L FUSED with the ring and the mark read as one filled square in a
//     circle. At 14px the L vanished outright.
//   • Pulling the sheets inward as a full RECT (two candidates, corners 6.0 and
//     6.6 from centre) came out WORSE, not better: the back rect's strokes sit
//     directly behind the filled front and the pair merged into a single tall
//     notched blob. So clearance alone was never the fix.
//   • The L pulled in wins because it does both things at once — it clears the
//     ring, AND it is missing precisely the two strokes that would otherwise
//     collide with the front sheet's fill.
//
// Every interior corner now sits within ~6.2 of centre, i.e. about 2.8 units
// clear of the ring's inner edge. Checked side by side against ClashIcon at the
// same size: ring plus filled front against two bare outlines, distinguishable
// at a glance, which is the whole point of the enclosure.
//
// Ships at `IC.chrome` (18) in an icon-only button — HistoryIcon's precedent one
// note down, and for the same measured reason rather than by copying it. At 14px
// every candidate degraded, so it is NOT a candidate for a block flag or a List
// row tag, where the set's marks render at `IC.control`.
export function CopyIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="10" />
      <path d="M9.2 6.8h5.9v5.9" />
      <rect x="7.2" y="10.4" width="6.8" height="6.8" rx="1.1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

// Working offline — a struck-through cloud. The slash is the load-bearing part
// (a cloud alone reads as "syncing"), and it runs corner to corner so it stays
// legible at 14px where the cloud's own outline is nearly closed.
export function OfflineIcon(props) {
  return (
    <Svg {...props}>
      <path d="M17.5 18.5H7a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.6 9.2" />
      <path d="M3 3l18 18" />
    </Svg>
  );
}

// Couldn't save — the one triangle in the set, and it earns it: this is the
// only section that reports the app failing rather than the restaurant needing
// something. The bar-and-dot inside is the standard alert interior.
export function AlertIcon(props) {
  return (
    <Svg {...props}>
      <path d="M10.3 3.6L1.9 18a2 2 0 0 0 1.7 3h16.8a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </Svg>
  );
}

// Closed this day — the universal "no". Not a padlock (that reads as a
// permission problem) and not a calendar (which is what every DATE control in
// the app already is); a struck circle is the one mark that says "not today"
// without competing with either.
// v18.0.0 session 8 (item 6) — the per-booking history, as a mark. Patryk chose
// a clock with a counter-clockwise arrow over the other candidates: the button
// was the words "History (4)" and took the width of three controls in a footer
// that already holds Book Again and Delete.
//
// Three shapes, and the arc is what carries the meaning. A plain clock face is
// "time", not "what happened to this"; the anticlockwise sweep is the "back
// through time" convention every restore/undo-history control uses. The gap in
// the arc sits at the top-LEFT so the corner arrowhead reads as returning, and
// the hands point to 7:30 rather than 3:00 — a horizontal hand at this size
// merges with the arrowhead's own horizontal stroke.
//
// **Judged rasterised, magnified 10×, beside ClosedIcon and WaitIcon** — the
// DepositIcon lesson, and it decided the size rather than confirming it. At
// **14px** (`IC.control`) the hands merge into the arc's lower-left and the
// mark reads as a filled disc with a notch out of it; at **18px**
// (`IC.chrome`) all three shapes stay distinct. So it ships at `IC.chrome`, in
// an icon-only button — which is the size such a button wants anyway — and it
// is NOT a candidate for a timeline block flag or a List row tag, where the
// set's marks render at `IC.control`.
export function HistoryIcon(props) {
  return (
    <Svg {...props}>
      <path d="M3.2 12a8.8 8.8 0 1 0 2.8-6.5" />
      <path d="M3 3.6v4.8h4.8" />
      <path d="M12 7.4V12l3.4 2" />
    </Svg>
  );
}
// v19.2.0 — Reset: back to what it was. An arrow that turns back, with no clock in it
// (HistoryIcon) and no second arrow (SwapIcon). Judged at the 14px it ships at.
export function ResetIcon(props) {
  return (
    <Svg {...props}>
      <path d="M4 9h10a6 6 0 0 1 0 12H9" />
      <path d="M8 5L4 9l4 4" />
    </Svg>
  );
}
// v18.19.0 — Book again: a new booking for a guest who has already been. A
// calendar (the app's "a booking on a date") with a clockwise return arrow
// inside it ("the same again"). Judged rasterised at the 14px it ships at
// (IC.control), against three other drawings: a calendar's header rule left
// the arrow a 3.4 radius, and at 14px it closed up into a "G" with its head
// merged in. Without the rule the rings and the body still say calendar, and
// the arrow takes the whole face (r 4.3) with its head clear of the arc. It
// is on every Book again button: the form, the quick-status card, the List
// card's slot and Find a booking.
export function BookAgainIcon(props) {
  return (
    <Svg {...props}>
      <rect x="3.5" y="4.5" width="17" height="16.5" rx="2.5" />
      <path d="M8 2.5v4M16 2.5v4" />
      <path d="M14.76 9.91A4.3 4.3 0 1 1 9.85 9.48" />
      <path d="M7.29 9.02L9.85 9.48L8.96 11.92" />
    </Svg>
  );
}
export function ClosedIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="12" r="9" />
      <path d="M5.6 5.6l12.8 12.8" />
    </Svg>
  );
}

// ── v17.9.0 (second pass): the timeline block's last three ASCII markers ─────
// `[L]` / `[!]` / `!!` were the one category this file's header still defended
// as text, on the grounds that they are ASCII and belong to the truncating
// label string. Both halves of that stopped being true in the same change: the
// label no longer carries flags at all (they moved to the block's right-hand
// rail, where they are fixed-width and survive a narrow block), and "it is
// ASCII" was never a reason to look different from every other mark on the
// same 36px surface — it is the emoji argument's mistake in a plainer costume.
//
// Note there are only TWO new icons for three markers. `!!` means a seated
// party is overstaying INTO the next booking on that table — the identical
// `warnings` entry the Overlap section of the notification strip renders — so
// it takes OverlapIcon. Same data, same mark, in both places it appears.

// Locked to its tables — a walk-in, or a manual assignment the optimizer must
// not move. Body and shackle only: a keyhole is invisible at the 10px this
// renders at on a block, and closes the body up into a filled square.
export function LockIcon(props) {
  return (
    <Svg {...props}>
      <rect x="4" y="10.5" width="16" height="10.5" rx="2.2" />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
    </Svg>
  );
}

// Repeat no-show (2+ past no-shows on this phone). A struck-through person, and
// the slash is the load-bearing half — it runs corner to corner rather than
// neatly around the figure, for the same reason OfflineIcon's does: at 10px the
// figure alone is nearly closed and only a full-length diagonal still reads.
export function NoShowIcon(props) {
  return (
    <Svg {...props}>
      <circle cx="12" cy="8" r="3.6" />
      <path d="M5.2 20.5a6.8 6.8 0 0 1 13.6 0" />
      <path d="M3 3l18 18" />
    </Svg>
  );
}

// The deposit marker. Until v17.9.0 this was the CURRENCY SYMBOL from
// settings/general appended to the label — so the flag for "money has been
// taken" was a different shape per restaurant setting, and on a narrow block it
// truncated away with the name. Whatever replaces it has to stay
// currency-NEUTRAL, which is the whole property that change bought; a drawn "$"
// would hand the defect straight back in a shape that merely looks deliberate.
//
// v17.9.1: a banknote, not the coin v17.9.0 drew. Two concentric circles at the
// 11px this renders at on a timeline block are not read as money — they are a
// target, or a button. A note has an outline nothing else in the set shares
// (every other icon here is round, diagonal, or a chevron), so it is
// identifiable by silhouette before any detail resolves.
//
// TWO shapes and no more. Corner ticks, a value line, a second circle — all of
// them turn to mush at 11px, which is the size that decides this icon, not the
// 24 it is drawn at. Verify at 11.
//
// v17.9.1 correction — the first banknote was unreadable, and for two reasons
// that only show up at the shipped size:
//
//   • It used HALF the viewBox height (y 6→18, 12 of 24) where every other flag
//     on the rail uses ~70–80% of it. Drawn to the same nominal `size`, it was
//     optically much smaller than the star and the lock beside it.
//   • The inner circle was r 2.6 against a stroke of 2.2, leaving a hole about
//     1.4 units across. At 11px that is **0.6 of a pixel** — it fills in solid,
//     so the note read as a rectangle with a dot rather than as a note.
//
// The fix was geometry, not scale: a taller note and a bigger circle, which left
// a hole ~2.5× wider that survives the stroke. STROKE WIDTH IS THE CONSTRAINT ON
// DETAIL at these sizes — an interior shape has to be at least ~3× the stroke or
// it closes up. That is the same reason LockIcon carries no keyhole.
//
// v17.9.1 round 2 — that correction over-shot into 19×15, a ratio of 1.27:1,
// which is a rounded SQUARE. The whole argument for a banknote is a silhouette
// nothing else in the set shares, and a square gives that back. So 20×13
// (1.54:1), which is unmistakably wider than tall.
//
// It does NOT go flatter, and the reason is the same constraint as above.
// Rasterised at the 14px this actually ships at and magnified, 20×12 and 21×11
// are better note SHAPES — but the rectangle can only get flatter by squeezing
// the circle, and at 20×12 the hole is back to ~2.3px, which is what the first
// correction was about. 20×13 keeps a ~2.7px hole and ~0.5px of clear gap above
// and below the circle. **Aspect ratio and interior detail are in direct
// competition here; the interior wins, because a note-shaped blob is not a
// banknote either.** Judge it rasterised at the shipped size, not drawn at 24.
export function DepositIcon(props) {
  return (
    <Svg {...props}>
      <rect x="2" y="5.5" width="20" height="13" rx="2.5" />
      <circle cx="12" cy="12" r="3.4" />
    </Svg>
  );
}

// v18.0.0 — the gift voucher: a gift CARD with a ribbon and a tie. Redrawn
// from a reference Patryk supplied, replacing a price tag (/code-review).
//
// **The bow is a V, not two loops, and that is a measurement rather than a
// simplification made for convenience.** Seven candidates were rasterised at
// the 14px this ships at and magnified 8×, which is the method `DepositIcon`
// records. Two of them drew the reference's actual bow — one as a pair of
// closed loops on the card, one as two circles inside it — and **both closed
// into a solid dark blob**: an interior shape needs ~3× the stroke to stay
// open, and at 14px a bow loop is under it. That is the same wall `LockIcon`'s
// missing keyhole and `DepositIcon`'s own two redraws hit. A V is open
// geometry, so it survives at any size, and it reads as the tie the bow sits
// in.
//
// **The V is also what keeps this distinct from `DepositIcon`**, which was the
// whole argument for the tag it replaces. Both are landscape rounded rects at
// almost the same ratio (this is 20×13, the reference's own 1.56:1), so as
// closed outlines they would be confusable — and they sit in the SAME flag rail
// on the SAME card. The V rises ABOVE the card's outline, so the two differ in
// silhouette before any interior detail resolves, which is a stronger
// separation than the tag's point gave: a tag is still one closed shape.
//
// A horizontal ribbon was tried too (candidate C, closest to the reference,
// which has a divider across the card). At 14px the four quadrants read busy
// and the extra line competes with the card's own edges. Dropped.
export function VoucherIcon(props) {
  return (
    <Svg {...props}>
      <rect x="2" y="7.5" width="20" height="13" rx="2.5" />
      <path d="M12 7.5v13" />
      <path d="M8 3.5 12 7.5 16 3.5" />
    </Svg>
  );
}

// v18.2.0 phase 22 — the seating preference, Patryk's own marks: "a house with
// an arrow drawn inside the house for Indoor, and a house with an arrow drawn
// outside the house for Outdoor". A booking's `preference` ("indoor" /
// "outdoor"; "auto" draws nothing) on the timeline block's rail and the List
// card.
//
// Judged rasterised at the 14px they ship at and magnified 8×, the
// `DepositIcon` method, and the indoor mark needed three rounds for the reason
// that note records — an interior shape closes up under a 2.2 stroke:
//   • a SHORT arrow in the body (shaft 7 units) filled into a blob at 14px;
//   • a bare chevron read as an envelope, not as "in";
//   • so the arrow starts up in the ROOF and runs the house's full height, in
//     the widest house the box allows (walls 4→20), which leaves the gaps
//     either side of it open. It still reads as a house with an arrow in it.
// The outdoor house is SMALLER, on the left, so its arrow has room to be
// outside it. The two differ in silhouette before any detail resolves — a
// full-width house against a narrow one with a tail — which is what tells them
// apart at a glance, and neither shares an outline with the rail's banknote,
// lock, star or no-show mark. The arrows also point the way they mean: down
// into the house, and out of it.
export function IndoorIcon(props) {
  return (
    <Svg {...props}>
      <path d="M1.5 11.5 12 2.5l10.5 9" />
      <path d="M4 9.5V21.5h16V9.5" />
      <path d="M12 7.5v10.5" />
      <path d="M8 14l4 4 4-4" />
    </Svg>
  );
}
export function OutdoorIcon(props) {
  return (
    <Svg {...props}>
      <path d="M2 12 8.5 5.5 15 12" />
      <path d="M4 10.5V20h9v-9.5" />
      <path d="M16 15.5h6" />
      <path d="M19.5 12.5l3 3-3 3" />
    </Svg>
  );
}

// ── v17.10.0: the STATUS marks ───────────────────────────────────────────────
// Every button that moves a booking to another status used to be prefixed with
// the SAME ChevronRightIcon — ">Confirmed", ">Seated", ">Completed" — which is
// a mark for "there is more this way", not for what you are about to do. Four
// buttons in a row, one glyph, no information. And the quick-status popup (the
// one you reach on the timeline and the floor plan, i.e. during service) had no
// marks at all, so the same five decisions looked different in three places.
//
// Four of the six were already drawn: a status button is not a reason to invent
// a shape when the app already has one meaning the same thing.
//
//   confirmed → CheckIcon      seated    → ChairIcon      (new)
//   completed → DoubleCheckIcon (new)    cancelled → CloseIcon
//   pending   → WaitIcon       — the hourglass already means "waiting", which is
//                                exactly what awaiting-confirmation is
//   no show   → NoShowIcon     — already the timeline's repeat-offender flag

// Seated. A chair, front-on rather than in profile, and every dimension here was
// picked by rasterising candidates at the size this ships at and magnifying —
// the DepositIcon rule. Five variants were compared; four failed:
//
//   • A profile chair (back post · seat · front leg) is a vertical, a horizontal
//     and a short vertical. At 12px that is a lowercase "h", not a chair.
//   • The same with the seat overhanging behind reads as a plus sign.
//   • Two back posts instead of a solid backrest reads as a capital "H".
//   • A solid backrest WIDER at the seat than at the back reads as a table with
//     something standing on it — the overhang is what makes it a tabletop.
//
// What survives is the backrest and the seat at the SAME width, so the two read
// as one object rather than as a thing on a surface, with the legs below as two
// ticks. That silhouette — a broad open rect standing on legs — is not shared by
// anything else in the set. The backrest's interior is 8 units against a 2.2
// stroke, which is the ~3× minimum an enclosed shape needs before it fills in
// solid (LockIcon's missing keyhole, DepositIcon's circle).
export function ChairIcon(props) {
  return (
    <Svg {...props}>
      <rect x="5.5" y="3" width="13" height="8" rx="1.6" />
      <path d="M5.5 12.5h13" />
      <path d="M6.5 12.5v8" />
      <path d="M17.5 12.5v8" />
    </Svg>
  );
}

// Completed. Two checks — the read-receipt idiom — so it reads as a SUPERSET of
// the single check that means confirmed, which is what the status machine
// actually does: completed is confirmed, plus the visit happened.
//
// The two strokes are offset along their own diagonal rather than stacked
// vertically. Stacked, the gap has to survive the stroke (2.2 units, ~1.1px at
// the size this ships) and the pair closes into one fat tick; offset, the second
// check's tail is clear of the first's head and the shape stays legible as two.
export function DoubleCheckIcon(props) {
  return (
    <Svg {...props}>
      <path d="M1.5 12.5l4.5 4.5L14 7.5" />
      <path d="M10.5 16l1.5 1.5L22 7" />
    </Svg>
  );
}

// The one place the status→mark mapping lives. Three surfaces render status
// buttons (the List card, the edit form's Status row, the quick-status popup)
// and they must not drift — the SETTINGS_TABS discipline.
//
// It is exposed as a COMPONENT rather than as the bare map, for two reasons.
// The mechanical one: this file exports only components, and adding a plain
// const export breaks Fast Refresh — `react-refresh/only-export-components` is
// a lint ERROR, and CI gates on zero. The better one: a call site should ask for
// "the mark for this status" and not hold a table it could index wrongly. An
// unrecognised status renders nothing rather than throwing.
const STATUS_ICON = {
  pending: WaitIcon,
  confirmed: CheckIcon,
  seated: ChairIcon,
  completed: DoubleCheckIcon,
  cancelled: CloseIcon,
};

export function StatusIcon({ status, ...rest }) {
  const Ico = STATUS_ICON[status];
  return Ico ? <Ico {...rest} /> : null;
}

// v17.9.0: the cog moved here from SettingsChrome.jsx. It was the ONE icon
// already drawn properly (v17.1.0) and this file's house style was copied from
// it — but it stayed outside the set, hard-coded at 20×20 with its own <svg>,
// so it took none of the optical stroke compensation and could not be sized.
// In ViewTools' pair that showed: a 17px search beside a 20px cog, which is a
// smaller version of the very mismatch the header of this file is about.
// SettingsChrome re-exports it, so the lazy-Settings import boundary is
// unchanged — Icons.jsx has no imports of its own to drag along.
export function CogIcon(props) {
  return (
    <Svg {...props}>
      <circle cx={12} cy={12} r={3} />
      <path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 01-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 010-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 012.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 014 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 010 4h-.09a1.65 1.65 0 00-1.51 1z" />
    </Svg>
  );
}
