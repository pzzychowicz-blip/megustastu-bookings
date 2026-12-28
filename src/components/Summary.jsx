// src/components/Summary.jsx
// Collapsible day-summary panel — total covers (guests expected) for the
// selected date, broken down by hour and by the two editable shifts. Sits
// between the date-nav row and the main view; reflects `viewDate`. Helps with
// prep ("how many covers, and when").
//
// Covers = Σ booking.size over non-cancelled bookings (see `daySummary` in
// booking-logic.js). Shift split is the editable `splitHour` (Settings →
// General → Shifts): Afternoon = OPEN..split, Evening = split..CLOSE.
//
// Controlled: `open` + `onToggle` are owned by BookingApp (so the global `g`
// keyboard shortcut can toggle it too). Collapsed = a one-line headline;
// expanded = per-shift chips + an hourly cover breakdown.
//
// Note: the panel lifts via `.mgt-hover-scale` only when COLLAPSED — a compact
// bar in the date-nav row, consistent with the date controls beside it. When
// expanded it's a tall content panel, so the lift is suppressed (an 8% scale on
// a large surface reads as a jarring jump — the timeline scroller skips it too).
//
// v14.6.0.

import { useMemo, useRef, useEffect, memo } from "react";
import { createPortal } from "react-dom";
import { daySummary, countLabel, depositSummary, depositParts, guestsLabel } from "../lib/booking-logic";
import { BTN, TOTAL_SEATS, hoursFor, R, T, FW, IC, SP, H, M } from "../lib/constants";
import { dayNotes } from "../lib/day-notes";
import { mkBtn, Presence, Reveal, TBadge, SizeRing, TurnChevron, textWidth } from "./atoms";
import { OptimiserControls } from "./OptimiserControls";
// v17.9.0: the local `hh` was one of six copies of this label — see lib/time-grid.js.
import { hourLabel as hh } from "../lib/time-grid";
import { PrintIcon, DepositIcon } from "./Icons";
import { money } from "../lib/vouchers";
import { keyHint } from "../lib/shortcuts";
import { stepPx, useLargeText } from "../lib/large-text";
function coversLabel(n){ return countLabel(n, "cover", "covers"); }
function bookingsLabel(n){ return countLabel(n, "booking", "bookings"); }

// The opened panel's label column: "13:00–14:00" on an hourly bar and, since
// v18.5.0, "Deposits" on the line under them. One number, so the figures of
// both start at the same x.
const LABEL_COL = 104;

// v16.3.0: "freeing soon" entries from the freeing list ([{id,tables,inMin}]),
// capped at 3 entries + a "+N" tail. Each entry is its own no-wrap unit, so the
// line wraps BETWEEN entries (never mid-token) when several tables are freeing
// at once, instead of overflowing the card (v16.3.0-correction).
//
// v18.2.0 (Patryk): each table is a TABLE BADGE (`TBadge`), the one the List
// card and the booking form print, rather than its id as text ("5A+5B
// (~6m)"). The badge's indoor/outdoor fill is the same cue it is everywhere
// else, and a multi-table booking reads as its badges side by side, as it
// does on the card. A booking with no table keeps the "?" it always had, as
// TEXT: a badge would give it an outdoor fill it has no claim to.
const FREEING_SHOWN = 3;
function FreeingEntry({ f }) {
  const tables = f.tables && f.tables.length ? f.tables : null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: SP.tight, whiteSpace: "nowrap", verticalAlign: "middle" }}>
      {tables ? tables.map(function(t){ return <TBadge key={t} id={t} />; }) : "?"}
      <span>{"~" + f.inMin + "m"}</span>
    </span>
  );
}

// ── The day's notes (v18.18.0, Patryk) ───────────────────────────────────────
// First in the opened panel: every booking of the day with a note, a tag or
// (v19.0.1) a deposit, each with the booking it belongs to, and a tap on one
// opens that booking.
// Which bookings, in what order and what each says are `dayNotes`
// (lib/day-notes.js); the note is the day sheet's Notes cell (`DaySheet.jsx`),
// the tags in bold, then the note.
//
// COLUMNS (Patryk, 2026-11-19: "align vertically in columns the time, name of
// the guest, tables, number of guests", the List as the reference): time ·
// name · size · tables · the note, the size right after the name as on the List
// card, the timeline block and the day sheet, and the size as the List's ring.
// Each column is as wide as the widest of its kind in the list, measured in the
// font it is drawn in (`textWidth`, Find a booking's `widest`), so every row's
// cells start at the same x and a short list leaves no gap. The name is capped
// at NOTE_NAME_CAP and wraps inside it, never clipped (the List's rule). The
// note fills the rest; where that is under NOTE_MIN (a phone) it takes a line
// of its own under the name, and with the same widths in every row it does so
// in every row, so the columns still line up. The time stays its own column on
// both. The cells sit on one BASELINE, so the time, the name, the ring's number,
// the badges' ids and the note's first line read as one line of text.
//
// Each row is a button whose text is its name (no `aria-label`, so the visible
// text is what a screen reader and a voice-control user both have). The ring
// and the badges show bare numbers, so a hidden word goes with each ("2
// guests", "table 1"), and `title` says what a tap does. It takes the tint, not
// the lift: a lift would be clipped when the panel scrolls (src/CLAUDE.md), and
// the press dip slid a row this wide inward (Find a booking's reason).
//
// v19.0.1 (Patryk, 2026-12-03): "Notes and deposits". A DEPOSIT column after
// the tables, the List card's banknote and `money`'s "20 €" (the List's flag
// and the timeline block's title say it the same way). Measured into the
// columns like the rest, and empty at the same width on a row without one, so
// the notes still start at one x; a list with no deposit at all draws no column
// and no gap for it. A hidden "deposit" goes before the amount, since the mark
// says it only to the eye. The ink is the row's own: no new pairing on the
// row's fill (`tests/contrast.test.js`).
const NOTE_TIME_FONT = { fontWeight: FW.bold, fontSize: T.body };
const NOTE_NAME_FONT = { fontWeight: FW.semi, fontSize: T.body };
// TBadge's own font, and what its box adds to the id: 10px of padding and a
// 1px border each side (atoms.jsx).
const NOTE_BADGE_FONT = { fontWeight: FW.semi, fontSize: T.body };
const NOTE_BADGE_EDGE = 22;
const NOTE_DEP_FONT = { fontWeight: FW.bold, fontSize: T.body };
// The banknote and the gap after it.
const NOTE_DEP_MARK = IC.control + SP.tight;
const NOTE_NAME_CAP = 160;
const NOTE_COL_GAP = SP.wide;
const NOTE_MIN = 200;
const NO_NAME = "(no name)";
// The columns' widths for this list, or `{}` (each cell its natural width)
// with no canvas: a test importing this file. The font stack is read from
// <body> once, as the List's `nameWidth` does: it never changes, and the panel
// re-renders with every booking change.
let noteFamily = null;
function noteColumns(notes, currency, large) {
  if (typeof document === "undefined") return {};
  if (!noteFamily) noteFamily = getComputedStyle(document.body).fontFamily;
  const w = function (s, f) { return textWidth(s, f.fontWeight, stepPx(f.fontSize, large) + "px", noteFamily); };
  let time = 0, name = 0, tables = 0, deposit = 0;
  notes.forEach(function (n) {
    time = Math.max(time, w(n.time, NOTE_TIME_FONT));
    name = Math.max(name, w(n.name || NO_NAME, NOTE_NAME_FONT));
    tables = Math.max(tables, n.tables.reduce(function (sum, id, i) {
      return sum + w(String(id), NOTE_BADGE_FONT) + NOTE_BADGE_EDGE + (i ? SP.tight : 0);
    }, 0));
    if (n.deposit > 0) deposit = Math.max(deposit, NOTE_DEP_MARK + w(money(n.deposit, currency), NOTE_DEP_FONT));
  });
  return { time: time || undefined, name: name ? Math.min(NOTE_NAME_CAP, name) : undefined, tables: tables || undefined, deposit: deposit || undefined };
}
function NotesList({ notes, onEdit, currency }) {
  const cur = currency || "€";
  const cols = noteColumns(notes, cur, useLargeText());
  const depCol = notes.some(function (n) { return n.deposit > 0; });
  return (
    <div style={{ marginBottom: SP.wide }}>
      <div style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)", marginBottom: SP.snug }}>
        {"Notes and deposits "}<span style={{ fontWeight: FW.regular, color: "var(--text-muted)" }}>{"(" + notes.length + ")"}</span>
      </div>
      {notes.map(function (n, i) {
        return <NoteRow key={n.id} n={n} cols={cols} depCol={depCol} cur={cur} last={i === notes.length - 1} onEdit={onEdit} />;
      })}
    </div>
  );
}
function NoteRow({ n, cols, depCol, cur, last, onEdit }) {
  return (
    <button /* @no-lift a row as wide as the panel, which scrolls when it is taller than the screen: .mgt-ac-row tints it through --row-bg */
      type="button"
      onClick={function () { onEdit(n.booking); }}
      title={"Open " + (n.name ? n.name + "'s booking" : "this booking")}
      className="mgt-ac-row mgt-nopress"
      style={{
        display: "flex", alignItems: "baseline", columnGap: NOTE_COL_GAP,
        width: "100%", boxSizing: "border-box", textAlign: "left",
        padding: "8px 12px", marginBottom: last ? 0 : SP.snug, cursor: "pointer",
        "--row-bg": "var(--bg-input)", "--row-bg-hover": "var(--bg-hover-card)",
        border: "1px solid var(--border-soft)", borderRadius: R.inset,
        fontSize: T.body, color: "var(--text-primary)"
      }}>
      <span style={{ ...NOTE_TIME_FONT, width: cols.time, flexShrink: 0 }}>{n.time}</span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexWrap: "wrap", alignItems: "baseline", columnGap: NOTE_COL_GAP, rowGap: SP.tight }}>
        <span style={{ ...NOTE_NAME_FONT, flex: cols.name ? "0 1 " + cols.name + "px" : "0 1 auto", minWidth: 0, overflowWrap: "anywhere" }}>{n.name || NO_NAME}</span>
        <span style={{ flexShrink: 0 }}>
          {/* The List card's rim: the ring's own 0.55 white is measured
              against a saturated block and all but vanishes on a card. */}
          <span aria-hidden="true"><SizeRing n={n.size} rim="var(--chip-neutral-border)" /></span>
          <span className="mgt-sr-only">{guestsLabel(n.size)}</span>
        </span>
        <span style={{ width: cols.tables, flexShrink: 0, display: "flex", flexWrap: "wrap", alignItems: "baseline", gap: SP.tight }}>
          {n.tables.length ? <span className="mgt-sr-only">{n.tables.length > 1 ? "tables" : "table"}</span> : null}
          {n.tables.map(function (t) { return <TBadge key={t} id={t} />; })}
        </span>
        {depCol ? (
          <span style={{ ...NOTE_DEP_FONT, width: cols.deposit, flexShrink: 0, whiteSpace: "nowrap", display: "inline-flex", alignItems: "baseline", gap: SP.tight }}>
            {n.deposit > 0 ? <>
              <span aria-hidden="true" style={{ alignSelf: "center", display: "inline-flex", color: "var(--text-secondary)" }}><DepositIcon size={IC.control} /></span>
              <span className="mgt-sr-only">deposit</span>
              {money(n.deposit, cur)}
            </> : null}
          </span>
        ) : null}
        <span style={{ flex: "1 1 " + NOTE_MIN + "px", minWidth: 0, color: "var(--text-secondary)", overflowWrap: "anywhere" }}>
          {n.tags ? <span style={{ fontWeight: FW.bold, color: "var(--text-primary)" }}>{n.tags}</span> : null}
          {n.tags && n.note ? " — " : ""}
          {n.note}
        </span>
      </span>
    </button>
  );
}

// v18.18.0 (Patryk): in the pinned layout (Lock navigation, Split View) the
// opened body stops at the bottom of the screen and scrolls inside, notes first
// and in full, and the view below gives way while it is open. App makes its slot
// a column that may shrink (`fit` is its `shellFixed`); this is the scroller in
// it, a flex item that shrinks with it (a scroll container's minimum height is
// 0). It wraps the Reveal, so the Reveal stays a plain block and eases exactly
// as before: made a flex item itself, its `fr` row would be sized against its
// own flexed height and the card would lag the space it opens.
//
// The scroller clips what it holds, the card's shadow (`--shadow-soft`, a 12px
// blur) included, so it pads both sides by that reach and takes it back with
// negative margins: the card keeps its place and its side shadows. Above the
// card the shadow now stops at the card's own top edge, the one place a gutter
// would have to reach into the date row. Measured on the tablet: Print and More
// were 63px below the screen without it.
const SHADOW_REACH = SP.wide;
const FIT_SCROLL = {
  flex: "0 1 auto", minHeight: 0, overflowY: "auto",
  paddingLeft: SHADOW_REACH, paddingRight: SHADOW_REACH,
  marginLeft: -SHADOW_REACH, marginRight: -SHADOW_REACH
};

// The Details button while the Summary is open: lit, since it is what closes it.
const OPEN_LOOK = { background: "var(--bg-ac-hover)", color: "var(--accent-text)", border: "1px solid transparent" };

// Today's live numbers in the headline: at rest, and on their way out.
const STATUS = { fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", minWidth: 0, textAlign: "right" };
const STATUS_LEAVING = { ...STATUS, position: "absolute", right: "calc(100% + 8px)", whiteSpace: "nowrap", pointerEvents: "none" };
const STATUS_GONE = { display: "none" };
// A phone: the numbers on a line of their own, under the headline and the button.
const STATUS_PHONE = { ...STATUS, order: 1, flexBasis: "100%", textAlign: "left", paddingBottom: SP.tight };
const CLUSTER_PHONE = { display: "contents" };

// v17.1.0 perf: React.memo — Summary sits in the always-visible date-nav row,
// so it used to re-render on every BookingApp render. Function props are App's
// stable VA wrappers; hoursSig/layoutSig are identity-only props that bust the
// memo on an hours/layout edit (hoursFor + TOTAL_SEATS are live bindings).
//
// v18.18.0: `guestTags` is App's `guestTagMap` memo and `tagList` its state,
// so both change only with what they read; `onEdit` is `VA.onEdit`; `fit` is a
// boolean.
export const Summary = memo(function Summary({ bookings, date, splitHour, shiftsEnabled, isToday, open, freeing, unplacedCount = 0, currency, onToggle, onOpenWeek, onPrint, onSpecialHours, compact = false, showOptimiser = false, reshuffleLit = false, autoOptimizer = true, setAutoOptimizer, onReshuffle , bodySlot = null, guestTags = null, tagList = null, onEdit = null, fit = false, beside = false, isMobile = false}) {
  // v18.18.0: another day opens at its top, its notes first, rather than
  // wherever the last day's panel was scrolled to.
  const scrollRef = useRef(null);
  useEffect(function () { if (scrollRef.current) scrollRef.current.scrollTop = 0; }, [date]);
  // v17.1.0 perf: Summary lives in the always-visible date-nav row, so this
  // used to walk all bookings on EVERY BookingApp render; memoized.
  const s = useMemo(() => daySummary(bookings, date, splitHour), [bookings, date, splitHour]);
  const hasData = s.totalBookings > 0;
  // v18.5.0: the day's deposits, held and forfeited. Its own pass, since
  // `daySummary` drops the cancelled bookings half of it is about. `currency`
  // is a scalar prop (settings/general), so the memo sees a change of it.
  const dep = useMemo(() => depositSummary(bookings, date), [bookings, date]);
  const depParts = depositParts(dep, currency || "€");
  // v18.18.0: the day's notes, listed first in the opened body. Only with a
  // way to open a booking: a row that could not would be a button doing nothing.
  const notes = useMemo(() => (onEdit ? dayNotes(bookings, date, guestTags, tagList) : []), [onEdit, bookings, date, guestTags, tagList]);
  // v15.0.0: per-weekday hours. The Afternoon/Evening split is ONE global value, so
  // on a day whose window excludes it (or a closed day) the two shift chips are
  // meaningless — hide them and show only the hourly bars. Read hoursFor(date) so
  // this is correct for the viewed day regardless of the live active-day binding.
  const dh = hoursFor(date);
  const splitInWindow = !dh.closed && splitHour > dh.open && splitHour < dh.close;
  const showShifts = shiftsEnabled !== false && splitInWindow; // Shifts toggle (Settings → General → Shifts)
  const maxHourCovers = s.hours.reduce(function(m, h){ return Math.max(m, h.covers); }, 0) || 1;

  // Expanded body — shift chips + hourly bars. Wrapped in Reveal (v15.8.0) so the
  // panel eases open/closed instead of snapping the column below it. Its margin is
  // inside the Reveal, so the gap under it eases too, and a closed body takes no
  // height at all.
  //
  // v18.14.0 (L5): its own full-width card, in a slot App keeps under the date row,
  // rather than the bottom of this one. It used to stretch this card down, which
  // left the area under the date controls empty and moved them 9px to stay centred
  // against the taller card. `bodySlot` is null for a caller with no slot, which
  // draws it in place.
  const body = (
    <Reveal show={open}>
      <div style={{
        padding: "12px 14px 14px", marginBottom: compact ? SP.base : SP.wide,
        background: "var(--bg-soft)", border: "1px solid var(--border-soft)",
        borderRadius: R.card, boxShadow: "var(--shadow-soft)"
      }}>
        {/* v19.0.1 (Patryk, 2026-12-03): on a SPECIAL day only, the day's hours
            come first, in the Deposits line's shape (the label in the hour
            column, the figures beside it): "Hours  18:00–22:00 · Private
            event", or "Closed · note". A weekday's hours are the header's and
            say nothing new, so they are not drawn. `dh` is `hoursFor(date)`,
            read at render, and App's `hoursSig` busts the memo when a special
            day is saved, so the line follows it. */}
        {dh.special ? (
          <div style={{ display: "flex", alignItems: "baseline", gap: SP.base, marginBottom: SP.wide, fontSize: T.body }}>
            <span style={{ color: "var(--text-secondary)", fontWeight: FW.medium, minWidth: LABEL_COL, flexShrink: 0 }}>Hours</span>
            <span style={{ minWidth: 0, color: "var(--text-muted)", overflowWrap: "anywhere" }}>
              <span style={{ color: "var(--text-primary)", fontWeight: FW.bold, whiteSpace: "nowrap" }}>{dh.closed ? "Closed" : hh(dh.open) + "–" + hh(dh.close)}</span>
              {dh.note ? " · " + dh.note : ""}
            </span>
          </div>
        ) : null}
        {notes.length ? <NotesList notes={notes} onEdit={onEdit} currency={currency} /> : null}
        {hasData ? (
          <div>
            {showShifts ? (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
                <ShiftChip label={"Afternoon " + hh(dh.open) + "–" + hh(splitHour)} covers={s.afternoon.covers} count={s.afternoon.count} />
                <ShiftChip label={"Evening " + hh(splitHour) + "–" + hh(dh.close)} covers={s.evening.covers} count={s.evening.count} />
              </div>
            ) : null}
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {s.hours.map(function(h){
                return (
                  <div key={h.hour} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: T.body }}>
                    <span style={{ color: "var(--text-secondary)", fontWeight: FW.medium, minWidth: LABEL_COL, flexShrink: 0 }}>
                      {hh(h.hour) + "–" + hh(h.hour + 1)}
                    </span>
                    <div style={{ flex: 1, height: 7, background: "var(--bg-input)", borderRadius: 4,   /* @canvas */  overflow: "hidden", minWidth: 40 }}>
                      <div style={{ width: ((h.covers / maxHourCovers) * 100) + "%", height: "100%", background: "var(--accent)", opacity: 0.8, borderRadius: 4,   /* @canvas */ }} />
                    </div>
                    <span style={{ color: "var(--text-primary)", fontWeight: FW.bold, minWidth: 70, textAlign: "right", flexShrink: 0 }}>
                      {coversLabel(h.covers)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: T.body, color: "var(--text-muted)", padding: "4px 0 2px" }}>No bookings for this day.</div>
        )}
        {/* v18.5.0 (Patryk): the day's deposits, under the hourly bars. Shown
            only on a day that has one, and a side with nothing is left out.
            Outside the `hasData` branch on purpose: a day whose only booking
            was cancelled reads "No bookings for this day." and can still
            hold a forfeited deposit. Laid out as one more row of the bars:
            the label in the hour column, the figures beside it. Each part is
            its own no-wrap unit, so a narrow panel puts "forfeited" under
            "held" in the same column, and no separator is drawn that a wrap
            could leave at the start of a line. The words are `depositParts`,
            which the printed day sheet joins into its own header line. */}
        {depParts.length ? (
          <div style={{ display: "flex", alignItems: "baseline", gap: SP.base, marginTop: SP.wide, fontSize: T.body }}>
            <span style={{ color: "var(--text-secondary)", fontWeight: FW.medium, minWidth: LABEL_COL, flexShrink: 0 }}>Deposits</span>
            <div style={{ display: "flex", flexWrap: "wrap", columnGap: SP.wide, rowGap: SP.hair, minWidth: 0, color: "var(--text-muted)" }}>
              {depParts.map(function(p){
                return (
                  <span key={p.key} style={{ whiteSpace: "nowrap" }}>
                    <span style={{ color: "var(--text-primary)", fontWeight: FW.bold }}>{p.amount}</span>
                    {" " + p.word + " (" + p.count + ")"}
                  </span>
                );
              })}
            </div>
          </div>
        ) : null}
        {/* The day's two actions, right-aligned: print it, or step back and
            look at the week/month around it. More takes Print's exact button
            shape rather than the 36px/T.small one it wore in the header —
            two buttons sharing a row that disagree on height and type size
            read as one control and one afterthought. */}
        {onPrint || onOpenWeek || onSpecialHours || showOptimiser ? (
          <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
            {/* v18.14.0 (H7): where the Optimiser goes on a short screen, while
                Follow and zoom take the header. Left, so the day's own actions
                keep their places at the right. */}
            {showOptimiser ? (
              <div style={{ marginRight: "auto" }}>
                <OptimiserControls autoOptimizer={autoOptimizer} setAutoOptimizer={setAutoOptimizer} onReshuffle={onReshuffle} isToday={isToday} lit={reshuffleLit} />
              </div>
            ) : null}
            {/* v18.10.0: this date's own hours — a special day (closed, or
                other hours) through SpecialDayModal. Only for `hoursEdit`
                (App passes null otherwise). First, so Print and More keep
                their places at the right. */}
            {onSpecialHours ? (
              <button
                onClick={onSpecialHours}
                title={"Give this day hours of its own, or close it" + keyHint("dayHours")}
                className="mgt-hover-scale mgt-press"
                style={mkBtn({ fontSize: T.body, minHeight: H.compact, padding: "4px 12px", background: BTN.quiet })}>Hours for this day</button>
            ) : null}
            {onPrint ? (
              <button
                onClick={onPrint}
                title={"Print the day sheet, the timeline or both" + keyHint("print")}
                className="mgt-hover-scale mgt-press"
                style={mkBtn({ fontSize: T.body, minHeight: 32, padding: "4px 12px", background: BTN.quiet, display: "inline-flex", alignItems: "center", gap: 6 })}><PrintIcon size={IC.control} />Print</button>
            ) : null}
            {onOpenWeek ? (
              <button
                onClick={onOpenWeek}
                title={"See the week and the month at a glance, with their numbers" + keyHint("more")}
                className="mgt-hover-scale mgt-press"
                style={mkBtn({ fontSize: T.body, minHeight: 32, padding: "4px 12px", background: BTN.quiet })}>More</button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Reveal>
  );
  // v18.18.0: always this wrapper, so turning Lock navigation on or off changes
  // a style and never remounts the Reveal inside it.
  const placed = <div ref={scrollRef} style={fit ? FIT_SCROLL : undefined}>{body}</div>;

  return (
    <>
    <div
      /* v17.9.1 (Patryk): a tint, not a lift — "friendlier for the user". The
         Summary is a PANEL holding a toggle, a chevron, Print and More, so it is
         a container of controls: scaling it moved those controls out from under
         the cursor, the same defect measured on the List card.
         Applied in BOTH states (Patryk): an expanded panel is still the thing
         you point at to collapse it again, so it should answer the pointer the
         same way. Withholding the class while open was also a live BUG — the
         resting fill arrives through `--row-bg`, which nothing but this class
         consumes, so an open Summary rendered fully transparent
         (measured `rgba(0, 0, 0, 0)`). A custom property is only a value; the
         rule that reads it is what paints. */
      className="mgt-ac-row"
      /* v19.3.2 (Patryk): the whole strip opens and closes it. Its numbers used to
         tint under the pointer and do nothing. The Details button has no handler of
         its own: a press on it, and its Enter and Space, arrive here by bubbling, so
         one press can never toggle twice (AlertPanel's header, for its reason). */
      onClick={onToggle}
      title={"Show or hide the day's numbers and notes" + keyHint("summary")}
      style={{
        cursor: "pointer", WebkitUserSelect: "none", userSelect: "none",
        "--row-bg": "var(--bg-soft)",
        "--row-bg-hover": "var(--bg-hover-card)",
        border: "1px solid var(--border-soft)",
        borderRadius: R.card,
        boxShadow: "var(--row-lift, var(--shadow-soft))",
        overflow: "hidden",
        // v18.14.0 (H7): on a short screen the card is the date controls' height,
        // which is also what leaves their 9px drop nothing to centre against.
        ...(compact ? { minHeight: H.control, boxSizing: "border-box", display: "flex", flexDirection: "column", justifyContent: "center" } : null)
      }}
    >
      {/* Header: the headline, today's live numbers, and the button that says what a
          press does. Until v19.3.2 the headline was a button and a bare chevron at the
          end was another, two tab stops for one action, and nothing on an open Summary
          said where to close it (Patryk). On a phone the numbers take the second line
          (`order`), so the button keeps the headline's. */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: compact ? "0 14px" : "10px 14px", flexWrap: "wrap" }}>
        <div
          style={{
            // v18.2.0: basis "auto" (its own content), where it was 200px over
            // ~138px of "14 covers  7 bookings". The date row decides whether
            // this panel fits beside the date controls from its ONE-LINE width
            // (App's summary slot, flexBasis "auto"), and that width counts the
            // headline's content; this row broke its line on the 200px basis.
            // Between the two (about 784–846px wide, the tablet in portrait
            // included) the panel sat beside the controls as the two-line card
            // the slot's own rule exists to prevent. It still grows to fill.
            flex: "1 1 auto", minWidth: 0, boxSizing: "border-box", padding: 0,
            // 36 to match the controls beside it: 44 made the card visibly taller than the
            // date row (v17.8.0).
            minHeight: 36,
            display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap",
            textAlign: "left"
          }}
        >
          <span style={{ fontSize: T.lead, fontWeight: FW.bold, color: "var(--accent-text)" }}>{coversLabel(s.totalCovers)}</span>
          <span style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)" }}>{bookingsLabel(s.totalBookings)}</span>
          {/* v18.2.0: said only when it differs. The headline counted 12
              bookings while the grid drew 4 and nothing reconciled the two;
              "on the grid" is lib/unplaced.js's definition (not in the
              timeline's Unplaced row), and App passes the count so this panel
              and the strip read ONE derivation. */}
          {unplacedCount > 0 ? (
            <span style={{ fontSize: T.body, fontWeight: FW.semi, color: "var(--danger-text)" }}>
              {Math.max(s.totalBookings - unplacedCount, 0) + " of " + s.totalBookings + " on the grid"}
            </span>
          ) : null}
        </div>
        {/* Right cluster: the live numbers (today only) and the Details button, at the
            right; it wraps below the headline as a unit. A phone lays the two out itself. */}
        <div style={isMobile ? CLUSTER_PHONE : { display: "flex", alignItems: "center", gap: 8, position: "relative", marginLeft: "auto", flexShrink: 1, minWidth: 0, flexWrap: "wrap", justifyContent: "flex-end" }}>
          {/* v19.3.2 (Patryk): the live numbers belong to today, and they came and
              went in one frame. They fade. On the way out they take no room, or the
              panel would keep its width while the Today button needs it and drop to a
              line of its own for the length of the fade. Where the panel has a line of
              its own already (`beside` false: a phone), what is out of the flow would
              lie over the headline, so there they go at once. */}
          <Presence show={isToday} inClass="mgt-appear" outClass="mgt-ghost-out" style={isToday ? (isMobile ? STATUS_PHONE : STATUS) : beside ? STATUS_LEAVING : STATUS_GONE}>
          {isToday ? (<>
              {/* Occupancy metrics stay together as one no-wrap unit (short line). */}
              <span style={{ whiteSpace: "nowrap" }}>
                <span style={{ fontWeight: FW.bold, color: "var(--status-seated-text)" }}>{s.seated.count}</span> seated
                <span style={{ margin: "0 4px", color: "var(--text-faint)" }}>·</span>
                <span style={{ fontWeight: FW.bold, color: "var(--text-primary)" }}>{s.upcoming.count}</span> upcoming
                <span style={{ margin: "0 4px", color: "var(--text-faint)" }}>·</span>
                <span style={{ fontWeight: FW.bold, color: "var(--text-primary)" }}>{s.seated.covers}/{TOTAL_SEATS}</span> seats filled
              </span>
              {/* freeing soon — each entry is its own no-wrap span so the list
                  wraps BETWEEN tables (never mid-token) when it gets long. */}
              {freeing && freeing.length ? (
                <span style={{ color: "var(--success-text)", fontWeight: FW.semi }}>
                  <span style={{ margin: "0 4px", color: "var(--text-faint)", fontWeight: FW.regular }}>·</span>
                  <span style={{ whiteSpace: "nowrap" }}>freeing soon:</span>{" "}
                  {freeing.slice(0, FREEING_SHOWN).map(function(f, i){
                    return (
                      <span key={f.id}>{i > 0 ? ", " : ""}<FreeingEntry f={f} /></span>
                    );
                  })}
                  {freeing.length > FREEING_SHOWN ? ", +" + (freeing.length - FREEING_SHOWN) : null}
                </span>
              ) : null}
          </>) : null}
          </Presence>
          {/* v17.9.0 (Patryk): the More button moved OUT of this header and
              down beside Print in the expanded body. The header is
              the day's numbers plus the control that reveals them; More opens a
              different screen entirely (Week / Month), and sitting here it was
              a second, unrelated destination inside the summary's own headline.
              Beside Print it is what it actually is — one of the two things you
              can do FROM the day's figures once you are looking at them.

              It is therefore only visible while the summary is expanded, which
              Patryk chose knowingly: the `M` shortcut still opens the popover
              from anywhere, and that is the path staff use. */}
          <button
            aria-expanded={open}
            aria-label={(open ? "Hide" : "Details") + ", the day's summary"}
            title={"Show or hide the day's numbers and notes" + keyHint("summary")}
            className="mgt-hover-scale mgt-press"
            style={mkBtn({ minHeight: H.compact, padding: "4px 8px 4px 12px", fontSize: T.body, flexShrink: 0, display: "inline-flex", alignItems: "center", gap: 4, background: BTN.quiet, ...(open ? OPEN_LOOK : null) })}
          >
            {/* Both words in one cell, so the button keeps its width and its place under
                the finger, and the next press undoes the last. */}
            <span style={{ display: "inline-grid", justifyItems: "center" }}>
              <span aria-hidden={open} style={{ gridArea: "1 / 1", opacity: open ? 0 : 1, transition: "opacity " + M.move }}>Details</span>
              <span aria-hidden={!open} style={{ gridArea: "1 / 1", opacity: open ? 1 : 0, transition: "opacity " + M.move }}>Hide</span>
            </span>
            <TurnChevron open={open} flip size={IC.inline} />
          </button>
        </div>
      </div>
    </div>
    {bodySlot ? createPortal(placed, bodySlot) : placed}
    </>
  );
});

// One shift total (Afternoon / Evening): label + cover count + booking count.
function ShiftChip({ label, covers, count }) {
  return (
    <div style={{
      flex: "1 1 160px", minWidth: 150,
      padding: "8px 12px",
      background: "var(--bg-input)", border: "1px solid var(--border-soft)", borderRadius: R.inset
    }}>
      <div style={{ fontSize: T.small, fontWeight: FW.medium, color: "var(--text-muted)", marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: T.title, fontWeight: FW.bold, color: "var(--text-primary)" }}>{coversLabel(covers)}</div>
      <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)" }}>{bookingsLabel(count)}</div>
    </div>
  );
}
