// src/hooks/useIntoView.js
//
// v19.0.0 follow-up — `useIntoView(ref)`: what opens under a row, in a `Reveal`
// and with a field that raises the keyboard, is brought into view.
//
// Settings' PIN boxes ask. On an iPhone they opened under the fold: the row that
// asked for them can be the last thing above it, and the keyboard then takes the
// lower half of the screen. Twice, because either can come last:
//   - once the `Reveal` has opened (before that the scroller is too short to show
//     its end);
//   - when the scroller gets SHORTER with focus inside, which is the keyboard
//     arriving. Never when it grows: that is the keyboard leaving, or a footer
//     easing, and it would restart a smooth scroll on every frame of it.
//
// Not on a short screen whose keyboard resized the page (the Android tablet):
// there `Overlay` puts the field at the top of the body itself, and two scrolls
// one after the other are seen as two. On an iPad, whose keyboard also takes its
// share from the page and leaves one that is not short, it is this box that moves
// and `Overlay` that leaves it: the mark on it says so (v19.1.0).

import { useEffect } from "react";
import { exitHold } from "../lib/constants";
import { afterFrame } from "../lib/after-frame";
import { scrollPort } from "../lib/edge-scroll";
import { OWN_VIEW_ATTR, intoView } from "../lib/into-view";
import { reduceMotionOn } from "../lib/reduce-motion";
import { keyboardInsetOf } from "./useKeyboardInset";
import { shortViewportOf } from "./useShortViewport";

export function useIntoView(ref) {
  useEffect(function () {
    const el = ref.current;
    const port = el ? scrollPort(el) : null;
    if (!port) return undefined;
    el.setAttribute(OWN_VIEW_ATTR, "");
    function show() {
      if (shortViewportOf(window) && !keyboardInsetOf(window).bottom) return;
      intoView(el, !reduceMotionOn());
    }
    const stop = afterFrame(show, exitHold("reveal"));
    if (typeof ResizeObserver === "undefined") return stop;
    let h = port.clientHeight;
    const ro = new ResizeObserver(function () {
      const was = h;
      h = port.clientHeight;
      if (h < was && el.contains(document.activeElement)) show();
    });
    ro.observe(port);
    return function () { stop(); ro.disconnect(); };
  }, [ref]);
}
