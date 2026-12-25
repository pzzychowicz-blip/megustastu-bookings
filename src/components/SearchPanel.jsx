// src/components/SearchPanel.jsx
//
// v16.3.0 — global booking search. An Overlay with an auto-focused input that
// matches any booking by name or phone ACROSS ALL DATES (searchBookings in
// customers.js — upcoming-first, then past). Tapping a result jumps to that
// booking's day and focuses it in the List (onPick). A quick "when is Maria's
// booking?" lookup the Customers tab doesn't cover.
//
// Props:
//   bookings   — full bookings list
//   todayStr   — today's ISO date (upcoming/past split; all-UTC)
//   guestTags  — `guestTagMap(bookings)`, and
//   tagList    — the tag list (v18.5.1): 3+ letters of a tag's name match too
//   isMobile   — App's `winW < 600`: the phone's two-line rows (v18.2.0 phase 76)
//   onPick(b)  — jump to the booking (App: setViewDate + select + close)
//   onClose()  — close the panel
//   onBookAgain(b) — v18.19.0: Book again from a seated or completed result
//                (App: close the panel, then `bookAgain`). Absent = no button.

import { useState, useRef, useEffect } from "react";
import { BTN, S, R, T, FW, IC } from "../lib/constants";
import { searchBookings, matchedTagLabels, formatPhone } from "../lib/customers";
import { formatDay, showsYear } from "../lib/day";
import { keyHint } from "../lib/shortcuts";
import { stepPx, useLargeText } from "../lib/large-text";
import { WIDE_CARD_W } from "../lib/compact-shell";
import { useWinW } from "../hooks/useWinW";
import { guestsLabel, bookAgainOffered } from "../lib/booking-logic";
import { BookAgainIcon } from "./Icons";
import { Overlay, ModalTitle, mkInp, mkBtn, AutoHeight, SBadge, SBADGE_W, SBADGE_W_LARGE, textWidth } from "./atoms";

// ── Fixed columns (v18.2.0 phase 76, round 2's X7) ───────────────────────────
// A result's guests, phone and status followed its name's width: measured at
// 1280×800 the guests began anywhere from 259 to 265px, 363 on a row with no
// phone, because the name took whatever the cells after it left. And on the
// 580px card there was no room to fix them: one result from another year widens
// every date to 104px, which cut the names to ~68px ("Hugo M…") already, and
// fixed guests, phone and status would have left 48. Patryk's pick of three:
// a wider card on a tablet, and each cell is a column.
//   · the name column is the widest name in the results, as the List card's is
//     (phase 18), so a short list leaves no gap — capped at NAME_CAP, where a
//     longer one wraps;
//   · guests and phone are the widest of each in the results, measured in the
//     fonts they are drawn in (NAME_FONT / CELL_FONT, spread into the spans);
//   · the status sits in an SBADGE_W cell, so every row's total is the same and
//     the name, the one cell that may shrink, shrinks the same in each.
// v19.3.0 (#10, Patryk): no name is cut. The card was 720 wide, Book again's
// column (v18.19.0) came out of the names, and from January, when a date
// carries its year, nearly every one ended in "…". It is the wide windows' now:
// 950 − 2 × 24 (the card's padding) − 135 (Book again at Larger text) − 2 × 12
// − 2 (the row's padding and border) = 741, less a year's date, the time,
// "88 guests", a 15-digit phone, the badge and five 10px gaps (456, and 54 more
// at Larger text) leaves NAME_CAP there. Where the row wraps (a phone) the name
// asks for its whole column, so it takes a line with the guests at its end,
// phone and status under it. The widths are the same, so each still lines up.
const NAME_CAP = 220;
const TIME_COL = 44;
// v18.19.0: the Book again button's column, the List slot's measured width
// ("Book again" with its mark, 116.28px in mkBtn's font; ListView's NEXT_COL).
// EVERY row reserves it while any result offers Book again (Patryk), so the
// name column gives up the same room on every row and the columns stay lined
// up; with no such result it is not there at all.
const AGAIN_COL = 117, AGAIN_COL_LARGE = 127;
// The narrowest page that holds a result's cells on one line at Larger text.
const ONE_LINE_MIN = 840;
const DATE_FONT = { fontWeight: FW.bold, fontSize: T.body };
const NAME_FONT = { fontWeight: FW.bold, fontSize: T.lead };
const CELL_FONT = { fontWeight: FW.regular, fontSize: T.body };
// v18.5.1: the tag a result matched by, under its name.
const TAG_FONT = { fontWeight: FW.regular, fontSize: T.small };

// The widest of `labels` in `font`, or undefined (the cells' natural widths)
// with no canvas — a test importing this file.
function widest(labels, font, large) {
  if (typeof document === "undefined") return undefined;
  const family = getComputedStyle(document.body).fontFamily;
  let w = 0;
  labels.forEach(function (l) { w = Math.max(w, textWidth(l, font.fontWeight, stepPx(font.fontSize, large) + "px", family)); });
  return w || undefined;
}

export function SearchPanel({ bookings, todayStr, isMobile, guestTags, tagList, onPick, onClose, onBookAgain = null }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef(null);
  const large = useLargeText();
  const winW = useWinW();
  // At Larger text a screen with no room for one line of cells wraps the row, as a phone does.
  const stacked = isMobile || (large && winW < ONE_LINE_MIN);
  const againW = large ? AGAIN_COL_LARGE : AGAIN_COL;
  useEffect(function () { if (inputRef.current) inputRef.current.focus(); }, []);

  const tagArg = tagList ? { map: guestTags, list: tagList } : null;
  const results = query.trim() ? searchBookings(bookings, query, todayStr, 30, tagArg) : [];
  // v18.5.1 (Patryk): the tags a result matched by, under its name, whether or
  // not the name matched too. "" on a row found by its name or phone alone,
  // which then has no second line.
  const tagOf = {};
  results.forEach(function (b) { tagOf[b.id] = matchedTagLabels(b, query, tagArg).join(", "); });

  // v18.2.0 (the design critique, C1): the date column is as wide as the widest
  // date the results hold — "Wed 24.09" is 66px in this bold and
  // "Wed 24.09.2025" 103 (measured on DEV) — so the times stay a column when a
  // booking from another year is among them. Phase 76 MEASURES it, like the
  // columns after it, so a wider system font (Roboto on the Android tablet)
  // cannot push the times out of line; the two numbers are the fallback with no
  // canvas.
  const dateCol = widest(results.map(function (b) { return formatDay(b.date); }), DATE_FONT, large)
    || (results.some(function (b) { return showsYear(b.date); }) ? 104 : 68);
  const nameW = widest(results.map(function (b) { return b.name || "(no name)"; }), NAME_FONT, large);
  // v18.5.1: the tag line is in the name column, so the column fits it too.
  const tagW = widest(results.map(function (b) { return tagOf[b.id]; }), TAG_FONT, large) || 0;
  const nameCol = nameW ? Math.min(NAME_CAP, Math.max(nameW, tagW)) : NAME_CAP;
  const paxCol = widest(results.map(function (b) { return guestsLabel(b.size); }), CELL_FONT, large);
  const phones = results.filter(function (b) { return b.phone; }).map(function (b) { return formatPhone(b.phone); });
  // v18.2.0 /code-review: "auto" when the width cannot be measured (no 2D
  // canvas), never undefined. The render tests `phoneCol` for WHETHER there is
  // a phone column, so an unmeasurable width used to hide every number.
  const phoneCol = phones.length ? (widest(phones, CELL_FONT, large) || "auto") : 0;

  // v18.19.0: does any result offer Book again? Then every row reserves its column.
  const againCol = onBookAgain && results.some(bookAgainOffered);

  const rows = results.map(function (b) {
    const row = (
      <button /* @no-lift a result row as wide as the card: .mgt-ac-row tints it through --row-bg */
        onClick={function () { onPick(b); }}
        title={"Go to " + formatDay(b.date) + " and show " + (b.name || "(no name)") + "'s booking in the List"}
        // v18.4.0 (Patryk): a wide row takes the tint and neither the lift nor the press dip (DESIGN.md, Press feedback).
        // At 8% a 690px row grew 28px a side, and at 96% its date slid inward.
        className="mgt-ac-row mgt-nopress"
        style={{
          // v18.19.0: a flex item of the result's own row (below), sharing it
          // with Book again; `minWidth: 0` so the name column can give way.
          display: "flex", alignItems: "center", gap: 10, flexWrap: stacked ? "wrap" : "nowrap", flex: "1 1 0%", minWidth: 0,
          padding: "10px 12px", borderRadius: R.inset, cursor: "pointer",
          "--row-bg": "var(--bg-soft)", "--row-bg-hover": "var(--bg-hover-card)", border: "1px solid var(--border-soft)", textAlign: "left",
          boxShadow: "var(--shadow-input)"
        }}>
        <span style={{ ...DATE_FONT, color: S.text, width: dateCol, flexShrink: 0 }}>{formatDay(b.date)}</span>
        <span style={{ fontSize: T.body, color: S.text, width: TIME_COL, flexShrink: 0 }}>{b.scheduledTime || b.time}</span>
        {/* v18.2.0 (C1): a BASIS, never a zero one. A wrapping line is packed by basis, so
            a name that asked for 0px stayed on line one with what the phone and the badge
            left it: 21.5px at 375, "C…". v19.3.0: where the row wraps the basis is the
            whole name column. It was 64px, which kept a word and cut the rest (104px
            beside a date with a year). On the card the name is a column too, the one cell
            that may give way, and there it wraps (the note above the component). */}
        <span style={{ flex: (stacked ? "1 1 " : "0 1 ") + nameCol + "px", minWidth: 0, display: "flex", flexDirection: "column" }}>
          <span style={{ ...NAME_FONT, color: S.text, overflowWrap: "anywhere" }}>{b.name || "(no name)"}</span>
          {tagOf[b.id] ? <span style={{ ...TAG_FONT, color: S.muted, overflowWrap: "anywhere" }}>{tagOf[b.id]}</span> : null}
        </span>
        <span style={{ ...CELL_FONT, color: S.muted, width: paxCol, flexShrink: 0, whiteSpace: "nowrap" }}>{guestsLabel(b.size)}</span>
        {phoneCol ? <span style={{ ...CELL_FONT, color: S.muted, width: phoneCol, flexShrink: 0, whiteSpace: "nowrap" }}>{b.phone ? formatPhone(b.phone) : ""}</span> : null}
        {/* v17.15.6: it IS `SBadge`. v17.7.0 gave this copy "the same fill, text
            and metrics as SBadge" and the sentence stopped being true the moment
            the atom moved: the icon arrived in v17.15.5 and the rim and metrics
            in v17.15.6, and none of it could reach a span typed out by hand.
            **A comment claiming parity with an atom is not parity with it.** */}
        <span style={{ width: large ? SBADGE_W_LARGE : SBADGE_W, flexShrink: 0, display: "flex" }}><SBadge status={b.status} /></span>
      </button>
    );
    // v18.19.0 (Patryk): Book again beside a seated or completed result. A
    // SIBLING of the row, never inside it (a button cannot hold a button). On
    // a phone it takes a line of its own under the result; a row that does
    // not offer it keeps the column empty, so its columns stay in line.
    const again = againCol && bookAgainOffered(b) ? (
      <button
        className="mgt-hover-scale"
        style={mkBtn({ background: "var(--app-success-solid)", color: "var(--text-on-accent)", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6, minWidth: againW, flex: stacked ? "1 1 100%" : "0 0 auto" })}
        title={"Start a new booking for " + (b.name || "(no name)") + ", their details filled in"}
        onClick={function () { onBookAgain(b); }}
      >
        <BookAgainIcon size={IC.control} />Book again
      </button>
    ) : againCol && !stacked ? <span aria-hidden="true" style={{ width: againW, flexShrink: 0 }} /> : null;
    return (
      <div key={b.id} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: stacked ? "wrap" : "nowrap", marginBottom: 6 }}>
        {row}{again}
      </div>
    );
  });

  const footerEl = (
    <div style={{ display: "flex", justifyContent: "flex-end" }}><button
      className="mgt-hover-scale mgt-press"
      style={mkBtn({ minHeight: 44, padding: "10px 18px", background: BTN.quiet })}
      title={"Close Find a booking" + keyHint("close")}
      onClick={onClose}>Done</button></div>
  );

  return (
    <Overlay onClose={onClose} footer={footerEl} footerYields maxWidth={WIDE_CARD_W}
      header={<ModalTitle background="var(--app-btn-grey-strong)">Find a booking</ModalTitle>}
      headerKeep={<input
        ref={inputRef}
        aria-label="Search bookings by name, phone number or tag"
        title="Type part of a guest's name, phone number or tag: every date is searched, upcoming first"
        value={query}
        onChange={function (e) { setQuery(e.target.value); }}
        placeholder="Search by name, phone or tag, any date…"
        className="mgt-hover-scale"
        style={mkInp()} />}>
      <AutoHeight>
        <div>
          {query.trim()
            ? (rows.length ? rows : <div style={{ textAlign: "center", padding: "18px 0", color: S.muted, fontSize: T.body }}>No bookings match.</div>)
            : <div style={{ textAlign: "center", padding: "16px 0", color: S.muted, fontSize: T.body }}>Type a name, a phone number or a tag to search every date.</div>}
        </div>
      </AutoHeight>
    </Overlay>
  );
}
