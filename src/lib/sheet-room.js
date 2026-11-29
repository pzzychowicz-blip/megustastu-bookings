// src/lib/sheet-room.js
//
// v19.0.0 follow-up — where a pill goes over a phone's sheet: above what the sheet
// keeps pinned at its bottom.
//
// On a phone a dialog is a sheet over the whole screen, and the refusal toast
// (RefusalToast) is drawn over it. It borrowed its place from the view UNDER the
// sheet, so "Approved by Ana: edit bookings" lay over the form's own fields
// (Patryk, 2026-11-29: with a dialog open, at the bottom of the screen, above the
// buttons). The pill cannot know where a sheet's buttons begin, so the part of the
// sheet that SCROLLS is handed in here, and what is under that part is the room:
// the buttons, an availability line over them, the on-screen keyboard's padding.
//
// The sheet on screen is the newest one added, and a sheet on its way out is taken
// out as its exit starts, so what opens as it leaves is already the one on top.
// With none left the room stays what it was: a pill still up does not drop to the
// edge of the screen because the dialog under it has gone.
//
// Measured in LAYOUT coordinates (`offsetTop`), which do not see a transform: a
// sheet is added while it is still below the screen, sliding in.
//
// Module state for `useSyncExternalStore`; a phone only, so nothing here runs on
// the tablet. `Overlay` adds each sheet, the inbox its open thread.

const sheets = [];
const listeners = new Set();
let room = 0;
let watcher = null;

// How much of the screen is under `el`, inside the fixed box it sits in.
export function roomUnder(el) {
  let bottom = el.offsetHeight;
  let box = el;
  while (box.offsetParent) {
    bottom += box.offsetTop;
    box = box.offsetParent;
  }
  return Math.max(0, box.offsetHeight - bottom);
}

function read() {
  if (!sheets.length) return;
  const next = roomUnder(sheets[sheets.length - 1].el);
  if (next === room) return;
  room = next;
  listeners.forEach(function (fn) { fn(); });
}

// Watch the sheet on top. Whatever changes under its scrolling part (a line that
// opens over the buttons, the keyboard) changes that part's own height.
function watchTop() {
  if (typeof ResizeObserver !== "undefined") {
    if (!watcher) watcher = new ResizeObserver(read);
    watcher.disconnect();
    if (sheets.length) watcher.observe(sheets[sheets.length - 1].el);
  }
  read();
}

// A sheet's scrolling part, for as long as the sheet is up. → a function that takes
// it out again.
export function addSheet(el) {
  const sheet = { el: el };
  sheets.push(sheet);
  watchTop();
  return function () {
    const i = sheets.indexOf(sheet);
    if (i < 0) return;
    sheets.splice(i, 1);
    watchTop();
  };
}

// Is a phone's sheet on screen?
export function sheetUp() {
  return sheets.length > 0;
}

export function roomNow() {
  return room;
}

export function subscribeRoom(fn) {
  listeners.add(fn);
  return function () { listeners.delete(fn); };
}
