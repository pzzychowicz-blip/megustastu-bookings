// src/hooks/useFullCard.js
// v19.1.0 (Patryk): what is on screen (Timeline, List, Plan, or a split's two) filling the
// device. `full` is the app's half: App draws a thin bar in place of its
// header. The browser's own full screen is asked for beside it and is a bonus: an
// iPhone has none, an iPad's is not wanted (`follow`), a device may refuse, and the card
// fills the app's window anyway.
//
// `busy`: a window is open over the page (a menu and a status card are asked of the DOM as
// it happens). The browser keeps the first Escape, and a tablet's Back, for itself and only
// reports that it left, so with something open that press must not take the card away from
// under it. With nothing open it is the way out.
//
// `warning` and `parked`: what did not save (usePersistence's `writeWarning`, and how many
// writes are parked). The strip waits behind the bar's bell, but not for these.

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { M } from "../lib/constants";
import { afterFrame, pageHidden } from "../lib/after-frame";
import { reduceMotionOn } from "../lib/reduce-motion";

// How long everything under the shell is drawn at its size and not eased to it, from the
// press and again from the browser's own change of size, which a tablet makes a moment later.
const STILL_MS = 600;

// The browser's own half, and it is always late: half a second on the tablet. `want` is
// where the card is now, `ours` that the browser is in full screen because of this hook,
// `moving` that it is on its way. It makes one move at a time, and once a move has landed
// it is asked again if the card has gone the other way meanwhile (/code-review: a quick
// exit left the browser in full screen over the normal view).
//
// An iPad is not asked: Safari would grant it and draw a ✕ and the clock over the bar's
// first two buttons, so a tap on Previous day left full screen. `standalone` is iOS's alone.
function follow(b) {
  if (b.moving || "standalone" in navigator) return;
  const root = document.documentElement, there = !!document.fullscreenElement;
  try {
    let move = null;
    if (b.want && !there && root.requestFullscreen) move = root.requestFullscreen({ navigationUI: "hide" });
    else if (!b.want && there && b.ours) move = document.exitFullscreen();
    if (!move) return;
    b.moving = true;
    b.ours = b.want;
    move.then(function () { b.moving = false; follow(b); }, function () { b.moving = b.ours = false; });
  } catch { b.moving = b.ours = false; }
}

export function useFullCard({ busy, warning = null, parked = 0 }) {
  const [full, setFull] = useState(false);
  // The strip is folded away in full screen until the bar's bell opens it ("asked"), or
  // something that did not save does ("failed").
  const [notes, setNotes] = useState(null);
  function setNotesOpen(open) { setNotes(open ? "asked" : null); }
  // /code-review: a lost save was one more on the bell's count, while the booking went back
  // on screen to what it was. So it opens the strip by itself, and the strip goes by itself
  // once it is settled, unless somebody has used the bell meanwhile. Adjusted during
  // render, so the notice and the booking going back are one frame.
  const [told, setTold] = useState({ warning: null, parked: 0 });
  if (told.warning !== warning || told.parked !== parked) {
    setTold({ warning: warning, parked: parked });
    if (parked > told.parked || (warning && warning !== told.warning)) { if (!notes) setNotes("failed"); }
    else if (!warning && !parked && notes === "failed") setNotes(null);
  }
  const shellRef = useRef(null);
  const busyRef = useRef(busy);
  const browser = useRef({ want: false, ours: false, moving: false });   // `follow`'s
  const byKey = useRef(false);
  const was = useRef(false);
  const release = useRef(null);  // calls off the wait that lets the shell ease again

  useEffect(function () { busyRef.current = busy; }, [busy]);

  // One change is one motion, the fade (the review, A5): the rows are drawn at the height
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
    setNotes(on && (warning || parked) ? "failed" : null);
    setFull(on);
    browser.current.want = on;
    follow(browser.current);
  }

  useEffect(function () {
    const b = browser.current;
    function changed() {
      holdStill();
      // While it moves, the change is one this hook asked for and nobody's Escape or Back:
      // the news of a way out can arrive after the next way in was asked for.
      if (b.moving || document.fullscreenElement || !b.ours) return;
      b.ours = false;
      if (busyRef.current || document.querySelector('[role="menu"], [data-popup]')) return;
      b.want = false;
      setNotes(null);
      setFull(false);
    }
    document.addEventListener("fullscreenchange", changed);
    return function () {
      document.removeEventListener("fullscreenchange", changed);
      if (release.current) release.current();
      // Somebody else took the device, or signed out: the bars come back with them.
      b.want = false;
      follow(b);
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

  return { full, setFullCard, notesOpen: !!notes, setNotesOpen, shellRef };
}
