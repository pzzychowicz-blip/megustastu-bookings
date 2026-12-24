// src/components/TimelineKey.jsx
//
// What the Timeline's colours and marks mean, and what a tap does, under the grid.
// `flags` is the day's (`dayFlagsOf`, blockFlags.jsx), `flagsKey` the day they are of.
//
// v19.1.0 (Patryk): the legend and the hint fold away where the rows would have
// to shrink for them. A fold of its own rather than a Reveal, because it stays
// mounted: useRowFit asks its natural height while it is shut.

import { STATUS_COLORS, BLOCK_BG, BLOCK_INK, S, TBL, R, M, FW, IC, SP, RIM_SOLID } from "../lib/constants";
import { FoldRows } from "./FoldRows";
import { AssignIcon, StatusIcon } from "./Icons";

export function TimelineKey({ boxRef, keyRef, show, flags, flagsKey, cellOn, sz }) {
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

  return (
    <div ref={boxRef} aria-hidden={show ? undefined : true} style={{
      display: "grid", gridTemplateRows: show ? "1fr" : "0fr", opacity: show ? 1 : 0,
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
        <FoldRows key={flagsKey} items={flags} idOf={(f) => f.id} gap={8}>{(f) => (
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
  );
}
