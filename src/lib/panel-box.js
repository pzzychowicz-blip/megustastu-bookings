// src/lib/panel-box.js
// v19.1.0 (Patryk): the WhatsApp inbox as a window somebody can size and move, the way a
// Mac's or Windows' is: any edge or corner, and the title bar to carry it. The
// arithmetic, with no DOM. A box is {x, y, w, h} in px of the screen; `view` is what it
// may stand in, {w, h}. PanelFrame draws it, InboxPanel keeps it.

export const PANEL_MIN_W = 380;
export const PANEL_MIN_H = 420;
// The app stays visible round it, and a finger can still reach the edge from outside. At
// the sides it is what the normal size has there, so the first resize moves nothing, and
// it is outside Android's Back: a pull starting up to 13px from the side of the tablet's
// screen is that, never ours (measured: 13 was Back, 14 was the edge).
export const PANEL_MARGIN = 8;
export const PANEL_SIDE = 16;
// The list (320) and a conversation beside it that can still be read.
export const PANEL_TWO_PANE = 720;
// What INBOX_COMPACT_HEIGHT (820, of the screen) and COMPACT_HEIGHT (640) leave a panel
// at its normal size: 90% of the one, the other less 8px above and below.
const PANEL_COMPACT_H = 738;
const PANEL_LOW_H = 624;
// Under this a conversation takes a phone's folds: the narrowest it had in two panes.
const VIEW_NARROW = 548;

export const PANEL_EDGES = ["n", "s", "w", "e", "nw", "ne", "sw", "se"];

function between(v, lo, hi) { return Math.max(lo, Math.min(Math.max(lo, hi), v)); }

// What the stored box is on this screen, now: it keeps its size while it fits, and its
// place while that is on the screen. Nothing is written, so a window made small for a
// moment (a keyboard, a turned tablet) gives the box back.
export function fitBox(box, view) {
  const m = PANEL_MARGIN, s = PANEL_SIDE;
  const w = Math.min(Math.max(box.w, PANEL_MIN_W), view.w - 2 * s);
  const h = Math.min(Math.max(box.h, PANEL_MIN_H), view.h - 2 * m);
  return { x: between(box.x, s, view.w - s - w), y: between(box.y, m, view.h - m - h), w: w, h: h };
}

// The edges held follow the pointer; the others stay where they are, so the box stops at
// its smallest size and at the screen instead of being pushed along.
export function resizeBox(start, edge, dx, dy, view) {
  const m = PANEL_MARGIN, s = PANEL_SIDE;
  let x = start.x, y = start.y, w = start.w, h = start.h;
  const right = start.x + start.w, bottom = start.y + start.h;
  const minW = Math.min(PANEL_MIN_W, start.w), minH = Math.min(PANEL_MIN_H, start.h);
  if (edge.includes("e")) w = between(start.w + dx, minW, view.w - s - start.x);
  if (edge.includes("s")) h = between(start.h + dy, minH, view.h - m - start.y);
  if (edge.includes("w")) { x = Math.min(right - minW, Math.max(Math.min(s, start.x), start.x + dx)); w = right - x; }
  if (edge.includes("n")) { y = Math.min(bottom - minH, Math.max(Math.min(m, start.y), start.y + dy)); h = bottom - y; }
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export function moveBox(start, dx, dy, view) {
  const m = PANEL_MARGIN, s = PANEL_SIDE;
  return {
    x: Math.round(between(start.x + dx, s, view.w - s - start.w)),
    y: Math.round(between(start.y + dy, m, view.h - m - start.h)),
    w: start.w, h: start.h,
  };
}

export function sameBox(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
}

// What a box of this size has room for, as one short string: a state that changes only
// when an answer does, so a drag re-draws the inbox a few times and not on every pixel.
//   two     — the list and the conversation side by side (`wide`: the screen allows it)
//   compact — the short screen's draft card and templates
//   low     — a header with no room for the number the list shows beside it
//   narrow  — a phone's folds in the conversation
export function panelFit(w, h, wide) {
  const two = wide && w >= PANEL_TWO_PANE;
  const view = two ? w - 320 : w;
  return [two && "two", h < PANEL_COMPACT_H && "compact", two && h < PANEL_LOW_H && "low", view < VIEW_NARROW && "narrow"].filter(Boolean).join(" ");
}

// ── This device's copy ───────────────────────────────────────────────────────
// {x, y, w, h, on}. `on` false is "back to the normal size", with the size somebody made
// kept for the next double-click. Anything unreadable is no size at all.
export function readPanel(raw) {
  try {
    const v = JSON.parse(raw);
    if (!v || ![v.x, v.y, v.w, v.h].every(Number.isFinite) || v.w <= 0 || v.h <= 0) return null;
    return { x: v.x, y: v.y, w: v.w, h: v.h, on: v.on === true };
  } catch { return null; }
}
