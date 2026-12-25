// src/components/TableGrid.jsx
// Visual grid of all 13 tables grouped by physical cluster, showing live
// availability state. Tap to select / deselect.
//
// Used by ManualModal (assigning tables to an existing booking) and the
// walk-in form inside BookingApp (assigning tables to a new walk-in). Pure
// presentational — all state lives in the parent.
//
// Per-table colour states:
//   • selected  → orange       (currently in `selected`)
//   • blocked   → pale red     (busy and not swappable in this mode)
//   • busy/swap → yellow       (busy but swappable — only when swapBusy=true
//                               and the slot's booking is not seated)
//   • free      → outlined     (white with indoor/outdoor accent border)
//
// Phase B2 (v15-refactor): extracted from App.jsx and converted RC() → JSX.
// Behaviour, output markup, and all inline styles are byte-identical to the
// original.

import { S, TBL, TABLE_GROUPS, R, T, FW } from "../lib/constants";
import { isIn } from "../lib/booking-logic";
import { useLargeText } from "../lib/large-text";

// TABLE_GROUPS lives in ../lib/constants because it's also consumed by the
// inline "Preferred tables" picker in App.jsx (new-booking form). Two
// independent UI components reading the same layout descriptor → shared.

// v19.1.0 (the review, A2; Patryk): the groups stand side by side where the card has room for
// two, so the tablet shows six tables and not three before it scrolls. COL_MIN is three
// buttons and their gaps (208): narrower, a group of three would break in two. A phone's
// card holds one column, as before. The last of an odd number takes the whole width.
// v19.3.0 (#5, Patryk): `wide` is the short screen's wide window (`useWideCard`), whose four
// columns show all 13 tables at once: the rows stand closer, and no group takes a whole row.
const COL_MIN = 208;
// v19.3.0 (#10): at Larger text a button is 72 wide and not 64, or "selected" runs into the
// ends of its pill, so three of them take 232. The wide window's columns are then as wide as
// what stands in them, which keeps four and leaves the longest note on one line, and what
// the taller words take comes out of the space round them. Four need the tablet's 900px: in
// less, a phone on its side, they are 216 at least and so three, or every group of three
// tables breaks in two.
const LARGE = { btn: 72, col: 232, wideCols: "repeat(auto-fit, minmax(clamp(180px, 1080px - 100%, 216px), auto))" };

export function TableGrid({ selected, toggle, busy, seatedBusy, swapBusy, wide = false }) {
  const seatedBusySet = seatedBusy || new Set();
  const swapBusyFlag = !!swapBusy;
  const large = useLargeText();
  const snug = wide && large;

  // A table is "blocked" (red, not selectable) when it's in `busy` AND either
  // we're not in swap mode OR the slot occupying it is seated. In swap mode,
  // tables held by non-seated bookings show as "swap" (yellow, selectable).
  function isBlocked(id) {
    if (!busy.has(id)) return false;
    if (swapBusyFlag && !seatedBusySet.has(id)) return false;
    return true;
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: snug ? LARGE.wideCols : "repeat(auto-fit, minmax(" + (large ? LARGE.col : COL_MIN) + "px, 1fr))", gap: snug ? 8 : wide ? "8px 16px" : 16, marginBottom: 16 }}>
      {TABLE_GROUPS.map((grp, i) => (
        <div key={grp.name} style={{ gridColumn: !wide && i % 2 === 0 && i === TABLE_GROUPS.length - 1 ? "1 / -1" : undefined }}>
          <div style={{ fontSize: T.body, fontWeight: FW.bold, color: grp.color, marginBottom: snug ? 0 : 2, textAlign: "center" }}>
            {grp.name}
          </div>
          {grp.note ? (
            <div style={{ fontSize: T.body, color: S.text, marginBottom: snug ? 4 : 6, fontStyle: "italic", textAlign: "center" }}>
              {grp.note}
            </div>
          ) : null}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            {grp.tables.map((t) => {
              const blocked = isBlocked(t.id);
              const isSel = selected.includes(t.id);
              const isBusyT = busy.has(t.id) && !blocked;
              const indoor = isIn(t.id);
              const tc = indoor ? TBL.ind : TBL.out;
              let bg, clr, brd;
              // v17.8.0: these three were hard-coded fills with white text and
              // NO token, so the contrast pass could not see them at all —
              // measured 2.31 (selected), 3.13 (blocked) and ~1.4 (swap, white
              // on a bright yellow). The blocked red was also a stale copy of
              // --btn-del's value from BEFORE that pass retuned it.
              // Consolidated onto tokens the app already has rather than three
              // new near-duplicate hues, and the rim is now neutral
              // --border-glass per the solid-label convention (the fill carries
              // the colour; a matching border is a second copy of one signal).
              // `selected` takes the ACCENT because accent means primary action
              // or CURRENT SELECTION — which is literally this state, and it is
              // free now that table badges are teal and purple.
              if (isSel)        { bg = S.accent;                 clr = "var(--text-on-accent)"; brd = "2px solid var(--border-glass)"; }
              // v18.14.0 (M4): a busy table is the danger pane's pair and no longer a
              // solid red at half opacity, which took the text down with it: 1.7–1.94:1
              // on the number and the word. Pale is what "dimmed" looked like, and now
              // the ink stands at full strength on it, registered in contrast.test.js.
              else if (blocked) { bg = "var(--danger-bg)";       clr = "var(--danger-text)";    brd = "2px solid transparent"; }
              else if (isBusyT) { bg = "var(--app-warn-solid)";  clr = "var(--text-on-accent)"; brd = "2px solid var(--border-glass)"; }
              else              { bg = "var(--bg-input)";       clr = S.text; brd = "2px solid " + tc.bg; }
              // v17.1.1: isSel first — a Plan-view pre-selected table can be
              // selected AND busy; it paints orange (isSel wins above), so the
              // label must agree.
              const label = isSel ? "selected" : blocked ? "busy" : isBusyT ? "swap" : "cap " + t.cap;
              const subClr = blocked && !isSel ? clr : isSel || isBusyT ? "rgba(255,255,255,0.8)" : S.text;  /* @fixed-fill */
              return (
                <button
                  key={t.id}
                  onClick={() => toggle(t.id)}
                  title={isSel ? "Leave out table " + t.id : blocked ? "Table " + t.id + " is taken then, so it cannot be picked" : "Pick table " + t.id + (isBusyT ? ", moving its party elsewhere" : "")}
                  // v17.8.0: a blocked cell is inert but NOT `disabled`, so the
                  // universal button press-scale would animate a tap that does
                  // nothing. .mgt-nopress opts it out, for the same reason the
                  // hover lift is withheld here.
                  className={blocked && !isSel ? "mgt-nopress" : "mgt-hover-scale"}
                  style={{
                    width: large ? LARGE.btn : 64, height: 52,   /* @canvas */ padding: 0, borderRadius: R.pill,
                    border: brd, background: bg, color: clr,
                    fontWeight: FW.semi, fontSize: T.lead,
                    cursor: blocked && !isSel ? "not-allowed" : "pointer",
                    display: "flex", flexDirection: "column",
                    alignItems: "center", justifyContent: "center",
                    gap: 2, boxSizing: "border-box",
                    boxShadow: blocked && !isSel ? "none" : "var(--shadow-btn)"
                  }}
                >
                  <span>{t.id}</span>
                  {/* v19.3.0 (#5): 12px, from 10, the smallest text in the window and the
                      word that says whether the table can be had. "selected" is 11: at 12 it
                      runs to the edge of the pill. */}
                  <span style={{ fontSize: isSel ? T.small : T.body, fontWeight: FW.medium, color: subClr }}>{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
