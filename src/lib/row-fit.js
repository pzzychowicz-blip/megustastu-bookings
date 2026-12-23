// src/lib/row-fit.js
// Fit height (v19.1.0): how tall a Timeline row is when every table should fit the
// screen, and whether the legend under the grid has room to stay. Pure, so the
// numbers a device measured can be checked without one (tests/row-fit.test.js);
// hooks/useRowFit.js does the measuring.

// Patryk's: rows grow to use a tall screen and stop here, leaving a little free
// rather than drawing huge blocks.
export const FIT_ROW_MAX = 72;
// The smallest row is this device's to choose (Settings → App → Smallest row).
export const FIT_ROW_MIN = { def: 32, min: 28, max: 44, step: 2 };
// A height set by hand (Patryk): the − and + beside the zoom, or the lower edge of the
// table column. It replaces the fit until Fit is pressed, and may go past what the
// fit draws by itself.
export const ROW_HAND = { min: 28, max: 96, step: 4 };
export function clampRow(px) {
  return Math.max(ROW_HAND.min, Math.min(ROW_HAND.max, Math.round(px)));
}
// From the height on screen, which a fit leaves anywhere, to the next whole step.
export function stepRow(rowH, up) {
  const s = ROW_HAND.step;
  return clampRow(up ? (Math.floor(rowH / s) + 1) * s : (Math.ceil(rowH / s) - 1) * s);
}

/**
 * @param {number|null} room  px for the rows and the legend together; null while
 *                            nothing has been measured, or nothing holds the view
 * @param {number} rows       table rows plus the Unplaced row's lanes
 * @param {number} base       the row's own height at this text size
 * @param {number} min        the smallest row
 * @param {number} keyH       the legend's natural height
 * @param {number|null} hand  the height set by hand, if one is
 * @returns {{rowH:number, showKey:boolean}} whole px, so rows and labels agree
 *
 * The legend stays only where the rows need not shrink for it. It is asked with
 * its NATURAL height, never the height it has right now, so folding it cannot be
 * the reason it comes back. At a height set by hand it goes only where that is what
 * keeps the last row on screen; where the rows scroll anyway it waits under them.
 */
export function rowFit({ room, rows, base, min, keyH, hand = null }) {
  if (room == null || !(rows > 0)) return { rowH: hand == null ? base : hand, showKey: true };
  if (hand != null) return { rowH: hand, showKey: hand * rows > room || hand * rows + keyH <= room };
  const withKey = Math.floor((room - keyH) / rows);
  if (withKey >= base) return { rowH: Math.min(FIT_ROW_MAX, withKey), showKey: true };
  return { rowH: Math.max(min, Math.min(FIT_ROW_MAX, Math.floor(room / rows))), showKey: false };
}

// The Plan (v19.1.0): the whole room on screen, so the floor is drawn as large as the
// height or the width allows, whichever is less. Under PLAN_MIN_SCALE (px per cm of
// room, where a 60cm table is 33px) it stops shrinking and the view scrolls (Patryk:
// on the restaurant tablet the whole room would draw tables 18px wide).
export const PLAN_MIN_SCALE = 0.55;
// What is written in a table is drawn in the room's own centimetres, so it shrinks
// with it. It is drawn larger to make that up, to the most a 60cm table holds.
export const PLAN_INK_MAX = 1.3;

/**
 * @returns {{width:number|null, ink:number, showKey:boolean}} the floor's drawn width
 * (null: the card's whole width), how much larger a table's writing is drawn, and
 * whether the hint under the floor stays. It stays while the floor need not go under
 * full size (one px per cm, or the card's width) for it.
 */
export function planFit({ room, wrapW, roomW, roomH, keyH }) {
  if (room == null || !(wrapW > 0)) return { width: null, ink: 1, showKey: true };
  const full = wrapW / roomW;
  const withKey = (room - keyH) / roomH;
  const showKey = withKey >= Math.min(1, full);
  const scale = Math.min(full, Math.max(PLAN_MIN_SCALE, showKey ? withKey : room / roomH));
  return {
    width: scale >= full ? null : Math.floor(scale * roomW),
    ink: Math.round(Math.min(PLAN_INK_MAX, Math.max(1, 1 / scale)) * 100) / 100,
    showKey: showKey,
  };
}

// A phone turned sideways is wide enough to pass for a tablet, and 13 rows cannot
// fit there at a readable size. The SCREEN's shorter side, not the window's: the
// on-screen keyboard shrinks a tablet's window, and must not turn the fit off.
const PHONE_SIDE = 500;
export function isPhoneScreen(scr) {
  return !!scr && Math.min(scr.width, scr.height) < PHONE_SIDE;
}
