// src/components/TimelineRuler.jsx
//
// The Timeline's sticky ruler (v18.14.0, H6): the hours, and now. TimelineView holds
// `clipRef` over the grid's minute (`syncRuler`) and measures `rulerRef`.
//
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

import { OPEN, GRID_CLOSE, QUARTER_HOURS, LABEL_W, R, M, FW, SP } from "../lib/constants";
import { toTime, pct } from "../lib/booking-logic";
import { hourLabelAt, isHourMark } from "../lib/time-grid";
import { HOUR_PILL, hourLabelSpot, nowPillSpot } from "../lib/timeline-look";

export function TimelineRuler({ rulerRef, clipRef, gridW, totalMins, pxPerMin, isToday, nowMins, sz, folded }) {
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
  // v19.3.0 (#8, Patryk): the label stands ON its hour's line, as in the Plan and in
  // print. It stood at half past, so a 13:30 booking began right under "13:00". Where it
  // is drawn and where the now-pill meets it are one answer, `hourLabelSpot`.
  const NOW_PILL_CLEAR = sz.nowClear;
  const nowShown = isToday && nowMins >= OPEN * 60 && nowMins <= GRID_CLOSE * 60;
  const pill = nowPillSpot((nowMins - OPEN * 60) / totalMins, totalMins * pxPerMin, NOW_PILL_CLEAR);
  const headerLabels = QUARTER_HOURS
    .filter((m) => isHourMark(m) && m < GRID_CLOSE * 60)
    .map((m) => {
      const spot = hourLabelSpot(m === OPEN * 60, NOW_PILL_CLEAR);
      const covered = nowShown && Math.abs((m - OPEN * 60) * pxPerMin + spot.off - pill.x) < NOW_PILL_CLEAR;
      return (
        <span
          key={"h" + m}
          aria-hidden={covered ? "true" : undefined}
          style={{
            ...HOUR_PILL,
            fontSize: sz.time,
            position: "absolute", top: 3, left: ((m - OPEN * 60) / totalMins) * 100 + "%", transform: spot.transform,
            pointerEvents: "none", zIndex: 1,
            opacity: covered ? 0 : 1, transition: "opacity " + M.tap
          }}
        >
          {hourLabelAt(m)}
        </span>
      );
    });
  // v18.14.0 (H6): the pill rides the ruler, so "now" stays readable with the
  // ruler stuck. The line under it stays with the rows.
  const nowPill = nowShown ? (
    <div style={{
      position: "absolute", top: 3, left: pill.left, transform: "translateX(-50%)",
      fontSize: sz.time, fontWeight: FW.semi, color: "var(--text-on-accent)",
      background: "var(--tl-now-pill)",
      padding: "2px 4px", borderRadius: R.pill, whiteSpace: "nowrap", zIndex: 11,
      boxShadow: "var(--shadow-btn)"
    }}>
      {toTime(nowMins)}
    </div>
  ) : null;

  const rulerPad = folded ? SP.tight : SP.base;
  return (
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
      <div ref={clipRef} style={{ flex: 1, minWidth: 0, overflow: "hidden", padding: "0 8px" }}>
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
}
