// src/components/ViewSwitcher.jsx
//
// v17.5.0 — the Timeline / List / Plan buttons, extracted from App.jsx's inline
// .map so the Split View gesture and toolbar live with them rather than adding
// a fourth concern to a 2400-line render.
//
// ── Gestures ─────────────────────────────────────────────────────────────────
// Right-click (desktop) or press-and-hold 450ms (touch) on a view button opens
// SplitMenu — the same affordance as the timeline's / plan's quick-status, so
// there's one "hold for more" idea in the app rather than two.
//
// The hard part is CANCELLING the hold. SplitMenu portals a scrim to <body>
// ABOVE the button, so once it opens the button's own pointerup/click may never
// fire (CLAUDE.md: "A portalled scrim swallows the pointerup"). Relying on the
// button's pointerup to clear the timer would therefore leave it armed. So the
// timer is cleared from a WINDOW-level pointerup/pointercancel installed for
// the life of the press, plus the usual >8px move cancel.
//
// `didLongRef` suppresses the click that a touch-end would otherwise deliver
// after a completed hold — same flag, same purpose, as TimelineView's.
//
// Both gestures no-op entirely when split is disabled or on a phone; the plain
// left-click behaviour below is then exactly what App.jsx did before.

import { useState, useRef, useEffect } from "react";
import { BTN, T, IC, H } from "../lib/constants";
import { mkBtn, Presence, SEG_TRACK, SegLabel, segStyle } from "./atoms";
import { beginHold } from "../lib/holdSelection";
import { keyHint } from "../lib/shortcuts";
import { SPLIT_NARROW_TEXT } from "../hooks/useShellPrefs";
import { CloseIcon, SplitSideIcon, SplitStackIcon, SwapIcon } from "./Icons";

const ORD = ["timeline", "list", "plan"];
// v18.18.0 (Part 2): each button's hover description and the shortcut row that
// names its key. The split gesture is added only where it works.
const VIEW_WORD = { timeline: "Timeline: the day as rows of tables", list: "List: the day's bookings as cards", plan: "Plan: the floor at a chosen time" };
const VIEW_KEY = { timeline: keyHint("viewTimeline"), list: keyHint("viewList"), plan: keyHint("viewPlan") };
const HOLD_MS = 450;
const MOVE_CANCEL_PX = 8;

export function ViewSwitcher({
  view, split, focusedPane, splitEnabled, isMobile,
  onPickView,        // (v) — plain left-click / tap
  onOpenSplitMenu,   // (v) — RMB / long-press
  onSwapSides, onToggleDir, onExitSplit,
  // v19.0.0: false when a tap on the direction button would put a Timeline side by
  // side where it does not fit. The tap still arrives, and App answers it
  // (useShellPrefs' toggleSplitDir).
  canTurn = true,
}) {
  // What the tools are drawn from: the split they were last about, kept while they
  // leave. Read off `split` itself, the direction button changed its icon (and
  // would have lost its dimming) on the way out.
  const [tools, setTools] = useState({ dir: split ? split.dir : null, canTurn: canTurn });
  if (split && (tools.dir !== split.dir || tools.canTurn !== canTurn)) setTools({ dir: split.dir, canTurn: canTurn });
  const side = tools.dir === "v";
  const pressRef = useRef(null);
  const startRef = useRef(null);
  const didLongRef = useRef(false);
  const cleanupRef = useRef(null);

  // Clear any armed press if this unmounts mid-hold.
  useEffect(() => () => { if (cleanupRef.current) cleanupRef.current(); }, []);

  const gesturesOn = splitEnabled && !isMobile;

  function clearPress() {
    if (pressRef.current) { clearTimeout(pressRef.current); pressRef.current = null; }
    if (cleanupRef.current) { cleanupRef.current(); cleanupRef.current = null; }
    startRef.current = null;
  }

  function startPress(v, e) {
    if (!gesturesOn || e.pointerType !== "touch") return;
    clearPress();
    beginHold();   // v17.16.12 — see lib/holdSelection
    didLongRef.current = false;
    startRef.current = { x: e.clientX, y: e.clientY };
    // Window-level release listeners: see the header note — the popup's scrim
    // can swallow the button's own pointerup.
    const onUp = () => clearPress();
    const onMove = (ev) => {
      const s = startRef.current;
      if (!s) return;
      if (Math.abs(ev.clientX - s.x) > MOVE_CANCEL_PX || Math.abs(ev.clientY - s.y) > MOVE_CANCEL_PX) clearPress();
    };
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    window.addEventListener("pointermove", onMove);
    cleanupRef.current = () => {
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.removeEventListener("pointermove", onMove);
    };
    pressRef.current = setTimeout(() => {
      pressRef.current = null;
      didLongRef.current = true;
      clearPress();
      onOpenSplitMenu(v);
    }, HOLD_MS);
  }

  function onCtx(v, e) {
    if (!gesturesOn) return;
    e.preventDefault();
    clearPress();
    onOpenSplitMenu(v);
  }

  function handleClick(v) {
    // A completed hold already acted; the trailing click must not switch views.
    if (didLongRef.current) { didLongRef.current = false; return; }
    onPickView(v);
  }

  // Active = the accent fill. In a split BOTH panes' views are active, and the
  // focused one is the one keyboard shortcuts act on.
  function isActive(v) { return split ? (split.a === v || split.b === v) : view === v; }
  function isFocusedPaneView(v) { return !!split && split[focusedPane] === v; }

  // v17.8.0: the three split tools are single glyphs, so they get a SQUARE box
  // and become true circles under --r-pill (CSS clamps an oversized radius to
  // half the box — equal sides are the whole condition). They were
  // `minHeight: 40` + horizontal padding, which on a one-character label gives
  // ~30x40: a vertical egg, and the odd one out beside the perfectly round 34x34
  // 🔍/⚙ pair one row down. 40 (not 34) keeps them level with the T/L/P buttons
  // they sit beside. `width`/`height` rather than min-*, or the flex row
  // stretches them back into an egg.
  const toolBtn = (extra) => mkBtn(Object.assign({
    width: 40, height: 40, minHeight: 40, padding: 0, fontSize: T.lead,
    background: BTN.quiet,
    display: "inline-flex", alignItems: "center", justifyContent: "center",
    flexShrink: 0, lineHeight: 1
  }, extra));

  return (
    <>
      {/* v18.2.0: ONE segmented control instead of three solid pills. The
          active view was solid accent blue, and "+ New" beside it is the same
          blue, so where-you-are and what-you-can-do read as one thing — the
          design critique's finding. The chosen view is now LIFTED (Settings'
          TabBar treatment, shared through atoms' SEG_TRACK / segStyle) and
          "+ New" is the only solid blue in the header. `role="group"` names
          the three as one control; each keeps `aria-pressed`, which is what
          says which one is on. In a split BOTH pane views are lifted, and the
          focused pane's carries the inset underline it always had. */}
      <div role="group" aria-label="View" style={SEG_TRACK}>
      {ORD.map((v) => (
        <button
          key={v}
          className="mgt-hover-scale"
          onClick={() => handleClick(v)}
          onContextMenu={(e) => onCtx(v, e)}
          onPointerDown={(e) => startPress(v, e)}
          onPointerUp={clearPress}
          onPointerCancel={clearPress}
          aria-pressed={isActive(v)}
          aria-current={isFocusedPaneView(v) ? "true" : undefined}
          title={gesturesOn ? "Show the " + VIEW_WORD[v] + "; right-click or hold to add it to a split view" + VIEW_KEY[v] : "Show the " + VIEW_WORD[v] + VIEW_KEY[v]}
          style={Object.assign(
            segStyle(isActive(v)),
            { textTransform: "capitalize", minHeight: H.chrome, padding: "6px 14px" },
            {
              WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none",
              touchAction: "manipulation",
            },
            isFocusedPaneView(v)
              ? { boxShadow: "inset 0 -3px 0 var(--accent), var(--shadow-btn)" }
              : null
          )}
        ><SegLabel>{v}</SegLabel></button>
      ))}
      </div>
      <Presence show={!!split} inClass="mgt-slide-in" outClass="mgt-slide-out" tag="span">
        <span style={{ display: "inline-flex", gap: 6 }}>
          <button className="mgt-hover-scale" onClick={onSwapSides}
            title="Swap the two views" aria-label="Swap the two views"
            style={toolBtn()}><SwapIcon size={IC.chrome} /></button>
          {/* aria-disabled, never disabled: a tap has to arrive to be answered.
              Dimmed as the split menu's refused direction is. */}
          <button className={tools.canTurn ? "mgt-hover-scale" : "mgt-nopress"} onClick={onToggleDir}
            title={!tools.canTurn ? SPLIT_NARROW_TEXT : side ? "Switch to top and bottom" : "Switch to side by side"}
            aria-label="Change split direction" aria-disabled={tools.canTurn ? undefined : "true"}
            style={toolBtn(tools.canTurn ? null : { opacity: 0.45, cursor: "default" })}>{side ? <SplitStackIcon size={IC.chrome} /> : <SplitSideIcon size={IC.chrome} />}</button>
          <button className="mgt-hover-scale" onClick={onExitSplit}
            title="Leave split view" aria-label="Leave split view"
            style={toolBtn({ background: BTN.quiet })}><CloseIcon size={IC.control} /></button>
        </span>
      </Presence>
    </>
  );
}
