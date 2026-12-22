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

/**
 * @param {number|null} room  px for the rows and the legend together; null while
 *                            nothing has been measured, or nothing holds the view
 * @param {number} rows       table rows plus the Unplaced row's lanes
 * @param {number} base       the row's own height at this text size
 * @param {number} min        the smallest row
 * @param {number} keyH       the legend's natural height
 * @returns {{rowH:number, showKey:boolean}} whole px, so rows and labels agree
 *
 * The legend stays only where the rows need not shrink for it. It is asked with
 * its NATURAL height, never the height it has right now, so folding it cannot be
 * the reason it comes back.
 */
export function rowFit({ room, rows, base, min, keyH }) {
  if (room == null || !(rows > 0)) return { rowH: base, showKey: true };
  const withKey = Math.floor((room - keyH) / rows);
  if (withKey >= base) return { rowH: Math.min(FIT_ROW_MAX, withKey), showKey: true };
  return { rowH: Math.max(min, Math.min(FIT_ROW_MAX, Math.floor(room / rows))), showKey: false };
}

// A phone turned sideways is wide enough to pass for a tablet, and 13 rows cannot
// fit there at a readable size. The SCREEN's shorter side, not the window's: the
// on-screen keyboard shrinks a tablet's window, and must not turn the fit off.
const PHONE_SIDE = 500;
export function isPhoneScreen(scr) {
  return !!scr && Math.min(scr.width, scr.height) < PHONE_SIDE;
}
