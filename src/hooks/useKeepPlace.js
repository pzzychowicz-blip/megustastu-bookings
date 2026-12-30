// src/hooks/useKeepPlace.js
//
// v19.3.3 (Patryk): a view comes back where it was left.
//
// The three views take turns in ONE scroller (<main> in the fixed shell, <body> without
// it, a pane of a split), and a view that is shorter than the scroll it is given cuts it
// off. A Plan fitted to the screen has next to nothing to scroll, so a List left at 300
// came back at 107; the Timeline seemed to keep the place only while it was tall enough.
//
// `placeRef` is the caller's (App's), since the view itself is unmounted meanwhile. The
// place is the view's own distance from the top of its scroller, not the scroller's
// number: the notification strip stands above the views in there, and can be another
// height by the time the view is back. A view left at the very top comes back to the very
// top, so a notice that arrived meanwhile is seen.
//
// It holds for ONE date. Another day is another list.

import { useLayoutEffect } from "react";
import { scrollPort } from "../lib/edge-scroll";

const portOf = (root) => scrollPort(root) || document.body;
const offsetIn = (root, port) => root.getBoundingClientRect().top - port.getBoundingClientRect().top;

export function placeOf(root) {
  const port = portOf(root);
  return { top: port.scrollTop, at: offsetIn(root, port) };
}

export function putBack(root, place) {
  const port = portOf(root);
  port.scrollTop = place.top > 0 ? port.scrollTop + offsetIn(root, port) - place.at : 0;
}

export function useKeepPlace(rootRef, placeRef, date) {
  // Layout effects, both ways: the place is put back before the first paint, and read
  // while the leaving view is still in the page and the next one is not.
  useLayoutEffect(function () {
    const root = rootRef.current, place = placeRef.current;
    if (!root) return undefined;
    if (place.date === date) putBack(root, place);
    return function () { Object.assign(place, placeOf(root), { date }); };
  }, [rootRef, placeRef, date]);
}
