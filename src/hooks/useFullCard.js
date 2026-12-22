// src/hooks/useFullCard.js
// v19.1.0 (Patryk): what is on screen (Timeline, List, Plan, or a split's two) filling the
// device. `full` is the app's half: App draws a thin bar in place of its
// header. The browser's own full screen is asked for beside it and is a bonus: an
// iPhone has none, a device may refuse, and the card fills the app's window anyway.
//
// `busy`: something is open over the page (a menu is asked of the DOM as it happens). The browser keeps the first Escape (and a
// tablet's Back) for itself and only reports that it left, so with a dialog open that
// press must not take the card away from under it. With nothing open it is the way out.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { M } from "../lib/constants";
import { afterFrame, pageHidden } from "../lib/after-frame";
import { reduceMotionOn } from "../lib/reduce-motion";

// How long everything under the shell is drawn at its size and not eased to it, from the
// press and again from the browser's own change of size, which a tablet makes a moment later.
const STILL_MS = 600;

export function useFullCard({ busy }) {
  const [full, setFull] = useState(false);
  // The strip is folded away in full screen until the bar's bell opens it.
  const [notesOpen, setNotesOpen] = useState(false);
  const shellRef = useRef(null);
  const busyRef = useRef(busy);
  const asked = useRef(false);   // this hook put the browser in full screen
  const byKey = useRef(false);
  const was = useRef(false);
  const release = useRef(null);  // calls off the wait that lets the shell ease again

  useEffect(function () { busyRef.current = busy; }, [busy]);

  // One change is one motion, the fade (the review, A3): the rows are drawn at the height
  // the new page gives them. They eased to it for 385ms under a fade of 240. The class is
  // set by hand because the shell takes no className of React's, which would wipe it.
  function holdStill() {
    const el = shellRef.current;
    if (!el) return;
    if (release.current) release.current();
    el.classList.add("mgt-still");
    release.current = afterFrame(function () { release.current = null; el.classList.remove("mgt-still"); }, STILL_MS);
  }

  function setFullCard(on, fromKey) {
    byKey.current = !!fromKey;
    setNotesOpen(false);
    setFull(on);
    const root = document.documentElement;
    try {
      if (on) {
        if (!root.requestFullscreen || document.fullscreenElement) return;
        asked.current = true;
        const p = root.requestFullscreen({ navigationUI: "hide" });
        if (p && p.catch) p.catch(function () { asked.current = false; });
      } else if (asked.current && document.fullscreenElement) {
        asked.current = false;
        const p = document.exitFullscreen();
        if (p && p.catch) p.catch(function () {});
      }
    } catch { asked.current = false; }
  }

  useEffect(function () {
    function changed() {
      holdStill();
      if (document.fullscreenElement || !asked.current) return;
      asked.current = false;
      if (busyRef.current || document.querySelector('[role="menu"]')) return;
      setNotesOpen(false);
      setFull(false);
    }
    document.addEventListener("fullscreenchange", changed);
    return function () {
      document.removeEventListener("fullscreenchange", changed);
      if (release.current) release.current();
      // Somebody else took the device, or signed out: the bars come back with them.
      if (asked.current && document.fullscreenElement) {
        asked.current = false;
        const p = document.exitFullscreen();
        if (p && p.catch) p.catch(function () {});
      }
    };
  }, []);

  // Both ways alike: the page is another page, so it fades in, as a day change does.
  // A key's press hands focus to the button that undoes it; a tap must not (the ring).
  useLayoutEffect(function () {
    if (was.current === full) return;
    was.current = full;
    const el = shellRef.current;
    if (!el) return;
    holdStill();
    if (byKey.current) {
      byKey.current = false;
      const btn = el.querySelector(full ? "[data-full='exit']" : "[data-full='enter']");
      if (btn) btn.focus({ preventScroll: true });
    }
    if (el.animate && !reduceMotionOn() && !pageHidden()) {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: M.dur.move, easing: M.easeOut });   /* @motion */
    }
  }, [full]);

  return { full, setFullCard, notesOpen, setNotesOpen, shellRef };
}
