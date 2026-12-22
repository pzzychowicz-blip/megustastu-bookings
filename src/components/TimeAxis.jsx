// src/components/TimeAxis.jsx
//
// v17.5.0 — the Plan view's time scrubber: a tape-measure ruler that scrolls
// under a FIXED centre marker. Replaced the original `<input type="range">`,
// then (v17.5.0 correction) the first attempt at this, which was a row of
// discrete tappable blocks — legible, but it read as a segmented control
// rather than a picker and gave no sense of sliding through the service.
//
// ── The interaction ──────────────────────────────────────────────────────────
// Scroll or drag the ruler; whatever sits under the centre marker is selected,
// snapping to the nearest 15 minutes when you let go. Tapping anywhere on the
// ruler scrolls that time to the centre (a mouse gets a direct hit instead of
// having to drag). One continuous gesture, no small targets to aim at — which
// is what makes this work on the tablets.
//
// ── Why scrolling is cheap ───────────────────────────────────────────────────
// The browser owns the scroll; React re-renders only when the selected QUARTER
// changes, which is at most a few times a second even during a fast flick. That
// matters because every selection change re-runs PlanView's occupancy scan and
// repaints the floor SVG — a per-pixel update would be visibly janky.
//
// ── The 50% padding trick ────────────────────────────────────────────────────
// The scroller carries `padding-inline: 50%`, so the first and last ticks can
// reach the centre. It also makes the maths fall out: with half a viewport of
// padding on each side, the track position under the centre marker is exactly
// `scrollLeft`. So time = OPEN + (scrollLeft / trackW) * span, and centring a
// time is the same expression inverted — no measurement of the marker needed.
//
// ── Live bindings ────────────────────────────────────────────────────────────
// OPEN / GRID_CLOSE / QUARTER_HOURS hold the ACTIVE VIEW DAY's hours and are
// read at render time — never captured into a module-scope local (the
// constants.js live-binding gotcha). The span matches TimelineView's exactly
// (OPEN…GRID_CLOSE), so a mark here is the same minute as on the timeline.
//
// NOT memo'd, on purpose: it reads those live bindings, which React.memo cannot
// see. Gating belongs in its memo'd parent, which already takes `hoursSig`.
// Module scope IS load-bearing — an inline component would remount every tick
// on each 15s clock tick (the v17.1.0 GridLines lesson).

import { useRef, useLayoutEffect, useEffect } from "react";
import { OPEN, GRID_CLOSE, QUARTER_HOURS, S, R, T, FW } from "../lib/constants";
import { hourLabelAt, isHourMark } from "../lib/time-grid";
import { reduceMotionOn } from "../lib/reduce-motion";
// v17.5.0 correction: no toTime here any more — the selected-time badge moved
// up into PlanView's Now/legend row, so the tape renders no text of its own
// beyond the hour labels.

// Ruler density: one 15-minute step every 24px → an hour is 96px. Wide enough
// that hour labels never collide, tight enough that a whole service fits in a
// couple of flicks.
const PX_PER_QUARTER = 24;
const H = 62;             // tape height
// v18.3.0 (A6): the snap to the nearest quarter waits for the browser's own
// `scrollend` — fired once a fling has finished decelerating AND the finger is
// up. It used to be a 130ms idle timer after the last scroll event, which on
// iOS fired while a finger held the tape still (measured: it slid the tape
// 4px under the finger) and let a fling stand still for 183–217ms before the
// snap moved it again; `scrollend` cuts that pause to 134–150ms. Native CSS
// scroll-snap was measured too and rejected: it lands in one motion, but
// WebKit decelerates a snapping scroller faster, so a fling travelled about a
// fifth as far (88–112px against 423–548px) and a service took ~9 flicks.
// Where a browser has no `scrollend` (Chrome before 114, Safari before 26),
// the timer stands in. So does it for a WHEEL or trackpad: Chrome fires
// `scrollend` after each notch's own little animation, so snapping there
// glided between notches and swallowed the next one (measured: three notches
// travelled 96px instead of 120). A wheel's momentum arrives as wheel events,
// so the idle timer already waits for it.
const HAS_SCROLLEND = typeof window !== "undefined" && "onscrollend" in window;
const SNAP_MS = 130;      // the fallback: idle time after scrolling before we snap

export function TimeAxis({
  selected, onSelect, nowMins = 0, isToday = false,
  autoScrollKey = 0,
  // v17.6.0: whether THIS programmatic re-centre glides or jumps. No ref needed —
  // PlanView bumps the key and sets this from one state object, so both arrive in
  // the same render and the effect below closes over the matching value.
  autoScrollSmooth = false,
  occupancy = null,       // {quarterMins: 0..1} — share of tables busy
}) {
  const scrollRef = useRef(null);
  const snapTimer = useRef(null);
  const guardTimer = useRef(null);     // lifts snappingRef when a snap settles
  const snappingRef = useRef(false);   // ignore scroll events we caused ourselves
  const wheelRef = useRef(false);      // the last input was a wheel or trackpad: the timer snaps
  const selRef = useRef(selected);
  selRef.current = selected;

  const totalMins = (GRID_CLOSE - OPEN) * 60;
  const trackW = Math.max(320, QUARTER_HOURS.length * PX_PER_QUARTER);
  const openM = OPEN * 60;
  // v18.3.2: the tape's scale, for the re-centre below. 1.6 on any grid longer
  // than three hours, so a later close (the grid stretched to a late booking)
  // leaves it alone; only the 320px floor makes it move.
  const pxPerMin = trackW / totalMins;

  const xOf = (m) => ((m - openM) / totalMins) * trackW;
  const minsAt = (x) => openM + (x / trackW) * totalMins;
  const clampQ = (m) => Math.max(openM, Math.min(openM + totalMins, Math.round(m / 15) * 15));

  // Centre a time without notifying the parent (this IS the parent's value).
  //
  // v17.6.0: honours the app's "Reduce animations" setting, like every other
  // scripted scroll in the app (ListView's focus-into-view does the same check).
  // A smooth scroll is an animation; the setting exists because it costs real
  // frames on the restaurant's weaker tablets.
  // v18.3.0 (M2): and the OS reduced-motion setting too, through
  // reduceMotionOn(). A glide is TRAVEL, which is exactly what the OS intent
  // removes, and neither Chromium nor iOS Safari turns a scripted smooth
  // scroll into a jump by itself (measured: the tape still glided 288px).
  function centre(m, smooth) {
    const el = scrollRef.current;
    if (!el) return;
    const glide = smooth && !reduceMotionOn();
    snappingRef.current = true;
    el.scrollTo({ left: xOf(m), behavior: glide ? "smooth" : "auto" });
    // Smooth scrolling keeps firing scroll events; let them settle before we
    // start listening again, or the snap re-arms itself in a loop.
    window.clearTimeout(guardTimer.current);
    guardTimer.current = window.setTimeout(() => { snappingRef.current = false; }, glide ? 320 : 60);
  }

  // v17.5.0 review fix: the guard above used to lift ONLY on its timer, so a
  // second scrub started within ~320ms of the previous snap was ignored —
  // measured: scrub to 16:00, release, scrub to 20:00, and the badge and the
  // floor plan sat on 16:00 until the window expired. Any fresh user input on
  // the scroller means the snap is over (a touch or a wheel also cancels the
  // browser's smooth scroll), so drop the guard immediately on those.
  function releaseSnapGuard() {
    window.clearTimeout(guardTimer.current);
    snappingRef.current = false;
  }

  // Programmatic re-centre only (date change, clock follow, the Now button).
  // Never on a user scroll — yanking the ruler under a finger is exactly what
  // makes a scrubber feel broken.
  //
  // v17.6.0: the Now button asks for a SMOOTH return (same glide as a tap-to-jump
  // or a scrub snap) instead of teleporting; the date change and the per-minute
  // clock follow stay instant. A per-minute follow step is ~1.6px, where a glide
  // would be indistinguishable from a jump but would keep the snap guard armed
  // for 320ms every minute.
  //
  // v18.3.2: and when the tape moves under the selection, which only a new
  // opening hour does (or the floor above). Keyed on the request alone, the tape
  // kept its scroll while every time on it moved: measured on DEV, Thursday's
  // open moved from 13 to 12 with the scrubber on 17:00, and the badge and the
  // floor plan said 17:00 while the tape showed 16:00 under its marker.
  useLayoutEffect(() => {
    centre(selected, autoScrollSmooth);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a request, or the scale moving: PlanView sets `selected` and `smooth` in the batch that bumps the key, watching `selected` would yank the tape under a finger mid-scrub, and `centre` is new each render
  }, [autoScrollKey, openM, pxPerMin]);

  useEffect(() => () => {
    window.clearTimeout(snapTimer.current);
    window.clearTimeout(guardTimer.current);
  }, []);

  function onScroll() {
    if (snappingRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    const q = clampQ(minsAt(el.scrollLeft));
    if (q !== selRef.current) onSelect(q);
    if (HAS_SCROLLEND && !wheelRef.current) return;   // onScrollEnd snaps
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(snapToQuarter, SNAP_MS);
  }

  function onScrollEnd() {
    if (!wheelRef.current) snapToQuarter();
  }

  // The snap: once the scroll is over, glide the nearest quarter to the
  // centre. A scroll WE caused (a glide) is left alone, which is also what
  // stops the glide's own `scrollend` from snapping again; and a tape already
  // on a mark does not glide at all.
  function snapToQuarter() {
    const el = scrollRef.current;
    if (!el || snappingRef.current) return;
    const q = clampQ(minsAt(el.scrollLeft));
    if (q !== selRef.current) onSelect(q);
    if (Math.abs(xOf(q) - el.scrollLeft) < 0.5) return;
    centre(q, true);
  }

  // Tap to jump: the click's x within the track, centred.
  function onTrackClick(e) {
    const el = scrollRef.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const x = el.scrollLeft + (e.clientX - b.left) - b.width / 2;
    const q = clampQ(minsAt(x));
    if (q !== selRef.current) onSelect(q);
    centre(q, true);
  }

  const nowInRange = isToday && nowMins >= openM && nowMins <= openM + totalMins;

  return (
    // v17.5.0 correction: no lane above the tape. The selected-time badge used
    // to live here on its own row; it now sits in PlanView's Now/legend row,
    // which was mostly empty anyway — same information, ~30px less height, and
    // the tape starts directly under the status chips.
    <div style={{ position: "relative", marginBottom: 8 }}>
      <div
        ref={scrollRef}
        onScroll={onScroll}
        onScrollEnd={HAS_SCROLLEND ? onScrollEnd : undefined}
        onClick={onTrackClick}
        onPointerDown={() => { wheelRef.current = false; releaseSnapGuard(); }}
        onWheel={() => { wheelRef.current = true; releaseSnapGuard(); }}
        style={{
          overflowX: "auto", overflowY: "hidden",
          paddingInline: "50%",               // lets the ends reach the centre
          touchAction: "pan-x", WebkitOverflowScrolling: "touch",
          scrollbarWidth: "none",             // the centre marker IS the affordance
          cursor: "pointer",
          background: "var(--bg-soft)",
          borderRadius: R.card,
          border: "1px solid var(--border-soft)",
        }}
      >
        <div style={{ width: trackW + "px", height: H, position: "relative" }}>
          {/* Occupancy — a full-height tint behind each quarter rather than a
              separate bar, so the busy stretches read as shading ON the tape
              instead of a second chart competing with it. */}
          {occupancy ? QUARTER_HOURS.map((m) => {
            const v = occupancy[m] || 0;
            if (v <= 0) return null;
            return (
              <div key={"o" + m} style={{
                position: "absolute", top: 0, bottom: 0, left: xOf(m), width: PX_PER_QUARTER,
                background: "rgba(var(--status-confirmed-rgb), " + (0.05 + v * 0.22).toFixed(3) + ")",
              }} />
            );
          }) : null}

          {/* Tape ticks — mirrored top and bottom, tall on the hour. The pair
              of edges is what makes it read as a tape measure rather than a
              chart axis. */}
          {QUARTER_HOURS.map((m) => {
            const isHour = isHourMark(m);
            const x = xOf(m);
            const col = isHour ? "var(--tl-gridline-hour)" : "var(--tl-gridline-quarter)";
            const len = isHour ? 13 : 7;
            const w = isHour ? 2 : 1;
            return (
              <div key={"t" + m}>
                <div style={{ position: "absolute", top: 0, left: x, width: w, height: len, background: col, borderRadius: 1,   /* @canvas */ }} />
                <div style={{ position: "absolute", bottom: 0, left: x, width: w, height: len, background: col, borderRadius: 1,   /* @canvas */ }} />
              </div>
            );
          })}

          {/* Hour labels, centred between the two tick rows. */}
          {QUARTER_HOURS.filter(isHourMark).map((m) => (
            <div key={"h" + m} style={{
              position: "absolute", left: xOf(m), top: "50%",
              transform: "translate(-50%,-50%)",
              fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)",
              fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", pointerEvents: "none",
            }}>{hourLabelAt(m)}</div>
          ))}

          {/* Now marker — a full-height accent tick so you can always see where
              the clock is, even scrubbed far away from it. */}
          {nowInRange ? (
            <div style={{
              position: "absolute", left: xOf(nowMins), top: 0, bottom: 0,
              width: 2, background: "var(--tl-now-line)",
              borderRadius: 1, pointerEvents: "none", opacity: 0.9,   /* @canvas */
            }} />
          ) : null}
        </div>
      </div>

      {/* The fixed centre marker: a line straight down through the tape,
          outside the scroller so it stays put while the tape moves under it.
          `key={selected}` remounts it so the detent squash replays each time a
          mark passes. */}
      <div
        key={selected}
        className="mgt-detent"
        style={{
          position: "absolute", left: "50%", top: 4, height: H - 8,
          transform: "translateX(-50%)", transformOrigin: "center",
          width: 2, borderRadius: 1,   /* @canvas */
          background: S.accent, pointerEvents: "none",
        }}
      />
    </div>
  );
}
