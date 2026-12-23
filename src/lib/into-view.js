// src/lib/into-view.js
//
// v19.0.0 follow-up — bring a box into view inside the scroller that holds it, by
// the least that shows all of it, and its top where it cannot all show.
//
// Only that scroller moves, which is why this is not `scrollIntoView`: that one
// moves every scroller up the chain, the window included, and a window left
// scrolled on iOS paints the next dialog short (`useWindowAtTop`).
//
// What can be seen is read in a rect's own coordinates: the scroller's box, cut
// to the visible area (0 to `visualViewport.height` on iOS too, however far the
// page has panned: `useMenuRoom`), inside the scroller's own padding.

import { scrollPort } from "./edge-scroll.js";

// On a box that asks for itself (`useIntoView`), so that `Overlay` leaves the field in it
// alone: two scrolls one after the other are seen as two.
export const OWN_VIEW_ATTR = "data-own-view";

// How far to scroll so `rect` is inside `top`..`bottom`; 0 where it already is.
export function nearestScroll(rect, top, bottom) {
  if (rect.top < top) return rect.top - top;
  if (rect.bottom > bottom) return Math.min(rect.bottom - bottom, rect.top - top);
  return 0;
}

export function intoView(el, smooth) {
  const port = el ? scrollPort(el) : null;
  if (!port) return;
  const box = port.getBoundingClientRect();
  const pad = getComputedStyle(port);
  const vv = window.visualViewport;
  const d = nearestScroll(
    el.getBoundingClientRect(),
    Math.max(0, box.top) + parseFloat(pad.paddingTop),
    Math.min(box.bottom, vv ? vv.height : box.bottom) - parseFloat(pad.paddingBottom)
  );
  if (Math.abs(d) > 1) port.scrollTo({ top: port.scrollTop + d, behavior: smooth ? "smooth" : "auto" });
}
