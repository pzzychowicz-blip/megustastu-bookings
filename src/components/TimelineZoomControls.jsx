// src/components/TimelineZoomControls.jsx
// Follow and the zoom buttons (− · 1×/reset · +). v18.14.0 (H7): out of
// TimelineView, which draws them on its toolbar row. On a short screen App's
// header draws them instead (`toolbarFolded`, lib/compact-shell.js), and the two
// must not differ. Every value here is App's state already, so nothing moved
// but the markup.

import { BTN, IC, SP, T } from "../lib/constants";
import { mkBtn, Reveal } from "./atoms";
import { WidthIcon } from "./Icons";
import { keyHint } from "../lib/shortcuts";

// v18.14.0 (correction 26, Patryk): "Following" at T.small with 10px of padding, 75.2
// measured and rounded up. Follow keeps that width, or a tap on it moved the three zoom
// buttons beside it 17px, under the thumb that was about to use them.
const FOLLOW_W = 76;

// v18.16.0 (follow-up, Patryk): the reset button shows the zoom it would reset, "2x"
// or "2x · Whole day". Steps are halves, so the level is "1x", "1.5x" … "5x".
// v19.1.0 (`mark`): in the full-screen bar the row height's −/+ stand right beside
// these, so each says which way it stretches, ↕ on the rows and ↔ here. Not on a phone:
// at 390px the 16px made the bar a line taller, for one table row.
function zoomLevel(zoom) { return zoom + "x"; }
// Its box is as wide as the widest level ("2.5x") in even-width digits, so a − or +
// press that changes "1.5x" to "2x" does not pull the + beside it from under the
// thumb pressing it: correction 26's reason for Follow's fixed width.
const LEVEL = { display: "inline-block", minWidth: "4ch", textAlign: "center", fontVariantNumeric: "tabular-nums", whiteSpace: "pre" };

export function TimelineZoomControls({ zoom, setZoom, maxZoom, followZoom, followNow, setFollowNow, isToday, terse = false, mark = false }) {
  // Follow-now button: today only. Phase C1 — label flips between "Following"
  // and "Follow" so screen-readers and quick visual scans get the state from
  // the text, not just the background colour. Background still flips for
  // emphasis.
  const followBtn = isToday ? (
    <button
      onClick={() => {
        if (!followNow) {
          setFollowNow(true);
          if (zoom < followZoom) setZoom(followZoom);
        } else {
          setFollowNow(false);
        }
      }}
      title={"Keep the now-line in view as the time passes" + keyHint("follow")}
      className="mgt-hover-scale mgt-press"
      style={mkBtn({
        minHeight: 36, minWidth: FOLLOW_W, padding: "4px 10px", fontSize: T.small,
        // v17.8.0: the idle fill was a hard-coded copy of --app-btn-grey's old
        // value, so the contrast pass fixed every other secondary button and
        // left this one at 1.82:1 — the lowest on the screen, on the control
        // that follows the clock during service. A literal duplicate of a token
        // is a token that cannot be fixed.
        background: followNow ? "var(--app-btn-dark)" : BTN.quiet
      })}
    >
      {followNow ? "Following" : "Follow"}
    </button>
  ) : null;

  // Zoom buttons (− · 1×/reset · +) — minimum 1× (i.e. never zoom below the
  // "fit one full service into the screen" baseline).
  return (
    <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
      {followBtn}
      {/* v18.2.0: named. Their whole content is a glyph, so they announced as
          "-" and "+" — the LayoutSettings `Stepper` defect (v17.15.5), and the
          same reasoning: a glyph doing an icon's job carries no word a voice-
          control user could say, so a name in words takes nothing away. The
          reset button below DOES carry text, so its name leads with it. */}
      <button
        onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
        aria-label="Zoom out"
        title={"Zoom the timeline out, to see more hours" + keyHint("zoomOut")}
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 36, minWidth: 36, padding: "4px 10px", fontSize: T.title, background: BTN.quiet })}
      >
        −
      </button>
      {/* v18.16.0 (follow-up, Patryk): the level is always on it, with "· Whole day"
          after it while zoomed, so the button says both how far in the day is and
          what a press does. The level changes in place; the words open sideways.
          v18.14.0 (L4): "Whole day" while zoomed, because that is what a press does.
          "1.5x → 1x" was the arithmetic of it, in the one place staff reach for
          when they have lost the evening off the side of the screen. At 1x the
          day is already whole, so it says the zoom instead.
          v17.2.0 follow-up: the label's change used to SNAP and shove the whole
          toolbar group sideways, so each word rides a horizontal Reveal (the
          start-time-chip pattern) and the button's width eases. */}
      <button
        onClick={() => { setZoom(1); setFollowNow(false); }}
        aria-label={zoomLevel(zoom) + (zoom !== 1 ? " · Whole day" : "") + " (reset zoom)"}
        title={"Show the whole day again, at 1×" + keyHint("zoomReset")}
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 36, padding: "4px 10px", fontSize: T.small, background: BTN.quiet, display: "inline-flex", alignItems: "center", justifyContent: "center" })}
      >
        {/* NB each child must be NULL (not an empty span) when closed — Reveal
            caches its last truthy children for the exit ease; an always-mounted
            span would overwrite that cache with empty text and the collapse would
            animate a blank box (the text snapping away instead of easing out). */}
        {mark ? <span style={{ marginRight: SP.tight }}><WidthIcon size={IC.inline} /></span> : null}
        <span style={LEVEL}>{zoomLevel(zoom)}</span>
        <Reveal horizontal show={zoom !== 1 && !terse}>
          {zoom !== 1 && !terse ? <span style={{ whiteSpace: "pre" }}> · Whole day</span> : null}
        </Reveal>
      </button>
      <button
        onClick={() => setZoom((z) => Math.min(maxZoom, z + 0.5))}
        aria-label="Zoom in"
        title={"Zoom the timeline in, to see fewer hours larger" + keyHint("zoomIn")}
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 36, minWidth: 36, padding: "4px 10px", fontSize: T.title, background: BTN.quiet })}
      >
        +
      </button>
    </div>
  );
}
