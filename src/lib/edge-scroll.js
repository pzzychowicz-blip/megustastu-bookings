// src/lib/edge-scroll.js — v18.3.1 (ROADMAP A5, the motion & touch audit)
//
// Scrolling while a timeline block is dragged near the top or bottom edge. An
// armed drag stops the page scrolling (the block's non-passive touchmove
// blocker), so before this a block could only reach the rows already on
// screen: on the tablet i3 and i4 sit below an 800px screen, and on a phone
// everything from table 6 down.
//
// Pure except `scrollParentY` / `scrollPort` / `scrollBounds`, which read the DOM. The loop
// that drives them lives in TimelineView's TimelineBlock, because it has to
// move the drag's own translateY by exactly what it scrolled.

// How deep the band is, from each edge of the visible scrollport. The ROADMAP
// entry's "about 48px": a fingertip's width, so a finger resting on a row near
// the edge does not scroll by accident.
export const EDGE_BAND = 48;

// px per millisecond at (or past) the edge, ramping linearly from 0 at the
// band's inner line. 0.6 = 600px a second: one 44px row in ~70ms at full
// depth, and a finger just inside the band crawls, so it can stop on a row.
export const EDGE_MAX_SPEED = 0.6;

// Signed velocity for a pointer at `y`, with the scrollport visible from `top`
// to `bottom` (viewport coordinates). Negative scrolls up. A pointer past the
// edge (over a fixed bottom bar, say) runs at full speed rather than stopping.
export function edgeVelocity(y, top, bottom) {
  if (!(bottom - top > 2 * EDGE_BAND)) return 0;
  if (y < top + EDGE_BAND) return -EDGE_MAX_SPEED * Math.min(1, (top + EDGE_BAND - y) / EDGE_BAND);
  if (y > bottom - EDGE_BAND) return EDGE_MAX_SPEED * Math.min(1, (y - (bottom - EDGE_BAND)) / EDGE_BAND);
  return 0;
}

// Whole pixels to scroll this frame, carrying the fraction to the next one:
// at slow speeds a frame moves well under a pixel, and a scrollTop that is
// rounded each time would never move at all.
export function edgeStep(carry, velocity, dt) {
  const total = carry + velocity * dt;
  const step = Math.trunc(total);
  return { step, carry: total - step };
}

// The nearest ancestor that actually scrolls vertically: the body in the
// default layout, the inner region under the fixed shell (nav lock, Split
// View), a pane in Split View. `overflow-x: auto` computes `overflow-y` to
// auto too, so the timeline's own horizontal scroller matches on style and is
// skipped by the size test.
export function scrollParentY(el) {
  for (let n = el && el.parentElement; n; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === "auto" || oy === "scroll") && n.scrollHeight > n.clientHeight + 1) return n;
  }
  const root = document.scrollingElement;
  return root && root.scrollHeight > root.clientHeight + 1 ? root : null;
}

// The nearest ancestor that scrolls BY STYLE, with or without anything to scroll
// yet. Moved here from atoms.jsx (v18.14.2), which clamps an animation to it. A
// box asks this where it wants what will clip it, so a form that happens to fit
// right now still counts: the keyboard is about to shrink it.
export function scrollPort(box) {
  let p = box.parentElement;
  while (p && p !== document.body) {
    const oy = getComputedStyle(p).overflowY;
    if (oy === "auto" || oy === "scroll") return p;
    p = p.parentElement;
  }
  return null;
}

// Where the scrollport is visible, in viewport coordinates. The body and the
// root scroll the viewport itself, from under an installed app's strip (v19.0.0:
// `.mgt-edge`, 0 tall anywhere else); anything else is clipped to its own box and
// to the window. Either way the bottom stops at a fixed bar marked
// `data-fixed-bottom` (the phone's Walk-in / + New bar): rows under it are
// hidden, so the lowest row a finger can SEE must already be in the band.
export function scrollBounds(sc) {
  let top = 0, bottom = window.innerHeight;
  if (sc === document.body || sc === document.documentElement || sc === document.scrollingElement) {
    const strip = document.querySelector(".mgt-edge");
    if (strip) top = Math.max(top, strip.getBoundingClientRect().bottom);
  } else {
    const r = sc.getBoundingClientRect();
    top = Math.max(top, r.top);
    bottom = Math.min(bottom, r.bottom);
  }
  const bar = document.querySelector("[data-fixed-bottom]");
  if (bar) {
    const br = bar.getBoundingClientRect();
    if (br.height > 0) bottom = Math.min(bottom, br.top);
  }
  // v18.14.0 (H6): and the top starts under a stuck ruler, the same reasoning:
  // the top row a finger can see must be in the band. Only while it IS stuck:
  // at rest it is somewhere down the page, with the band's job still ahead of it.
  const stuck = (sc.querySelector ? sc.querySelector("[data-sticky-top]") : null);
  if (stuck) {
    const sr = stuck.getBoundingClientRect();
    if (sr.top <= top + 1 && sr.bottom > top) top = sr.bottom;
  }
  return { top, bottom };
}

// v18.16.0: the same band, sideways, for a block dragged to another TIME. The
// grid's own scroller is the scrollport (the label column is outside it), clipped
// to the window: in a split the scroller can run past the screen's edge, and the
// band has to be where a finger can reach. `edgeVelocity` and `edgeStep` are
// axis-free and serve both.
export function scrollBoundsX(sc) {
  const r = sc.getBoundingClientRect();
  return { left: Math.max(0, r.left), right: Math.min(window.innerWidth, r.right) };
}

// Which y to look a table row up at (v18.14.0, H6). A row passing under the stuck
// ruler is still in the geometry, so a finger resting on the ruler would land a
// drop on a row it cannot see. While the ruler is stuck (the grid's top has gone
// up behind it) the finger counts as being just under it. At rest nothing changes,
// so above the grid is still nowhere: that is how a drag is called off.
export function rowProbeY(clientY, rulerBottom, gridTop) {
  if (rulerBottom == null || !(rulerBottom > gridTop + 1)) return clientY;
  return Math.max(clientY, rulerBottom);
}

// ── Where a table drag is (v19.1.0, /code-review) ───────────────────────────
// The y its block is drawn at: the finger's, plus whatever the rows have moved by since
// the press for a reason of their own. `row0` and `rowNow` are the top of the block's own
// row at the press and now, and `scrolled` what the drag's edge scroll has done, which
// moved the rows too and is the finger's own doing. So a finger that never moved is on
// the row it pressed, however far that row has slid.
export function dropY(y, row0, rowNow, scrolled) {
  return y + (rowNow - row0) + scrolled;
}
// A block's row, which a block's own lift does not move.
export function rowTopOf(block) {
  const row = block && block.parentElement;
  return row ? row.getBoundingClientRect().top : 0;
}
