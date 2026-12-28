// src/lib/view-keys.js
//
// v19.3.2 — what a view can do for a KEY, when only the view can do it: the rows'
// height the Timeline has measured, the Plan's selected time, a status card's own
// state, which booking comes next on screen. App holds none of these, so the shortcut
// table (lib/shortcuts.js) could not reach them.
//
// A view hands its answers over while it is on screen (`useViewKeys`) and the keyboard
// hook looks them up as the key is pressed. A view that is not mounted has none, and the
// key does nothing. This is the keyboard's door only: nothing else reads it.

const views = {};

// → the undo, which takes away its own answers and never a newer registration's.
export function registerView(name, api) {
  views[name] = api;
  return function () { if (views[name] === api) delete views[name]; };
}

export function viewKeys(name) {
  return views[name] || null;
}

// ── ↑ / ↓ from one thing on screen to the next ───────────────────────────────
// `at` is -1 with nothing selected: ↓ starts at the first and ↑ at the last, and
// neither end wraps, as in the List.
export function stepStop(at, count, down) {
  if (count < 1) return -1;
  if (at < 0) return down ? 0 : count - 1;
  return Math.max(0, Math.min(count - 1, at + (down ? 1 : -1)));
}

// The stops in reading order, top row first and left to right in it, each `idOf` once
// (a booking on two tables is drawn twice and is one stop). `box` is asked, not the
// DOM's order, because a row draws its blocks in the order they were booked.
export function readingOrder(els, idOf) {
  const seen = new Set();
  return Array.from(els)
    .map(function (el) { const r = el.getBoundingClientRect(); return { el: el, id: idOf(el), top: r.top, left: r.left }; })
    .sort(function (a, b) { return Math.abs(a.top - b.top) > 2 ? a.top - b.top : a.left - b.left; })
    .filter(function (s) { if (!s.id || seen.has(s.id)) return false; seen.add(s.id); return true; });
}

// Move the keyboard's focus to the stop after (or before) the one `current` names.
export function focusStop(stops, current, down) {
  const at = stops.findIndex(function (s) { return s.id === current; });
  const next = stops[stepStop(at, stops.length, down)];
  if (next) next.el.focus();
}
