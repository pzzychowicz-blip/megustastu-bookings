// src/hooks/useFitRoom.js
// Fit height (v19.1.0): the room a view's one stretching box has (the Timeline's
// rows, the Plan's floor), and when a new answer may land. `answer(room, keyH, box)`
// is the caller's arithmetic (lib/row-fit.js), memoised by it; what comes back here
// is `{ fit, still }`, `fit` null until something has been measured.
//
// The room is the scrollport's height less everything in it that is not the box: the
// notices, the card's toolbar, its paddings. All of it is measured, since a notice, a
// wrapped toolbar and a split pane change it and no breakpoint can say.
//
// Three rules (Patryk's):
//   - Notices resize the view; the opened Summary does not. Its slot is added back.
//   - A change waits until what moved has stopped (SETTLE_MS), then the view glides
//     once. Followed frame by frame, it would render on every one of them.
//   - Nothing moves under a finger, or behind a dialog whose keyboard shrank the page.
//
// `still` is true until the first answer has been drawn: the card takes `mgt-still`,
// or a view would open at its own size and shrink in front of the user.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { scrollPort } from "../lib/edge-scroll";
import { afterFrame } from "../lib/after-frame";
import { SPLIT_DIVIDER_PX } from "../lib/constants";

const SETTLE_MS = 80;
const HELD_MS = 250;   // how often a held change asks whether it may land
// How much shorter the page is, at the same width, once an on-screen keyboard is up. The
// tablet's takes 276px and an iPad's 400 to 500; leaving the browser's full screen, which
// is no keyboard, gives back about 120.
const KB_TAKES = 200;

// The opened Summary's share of this port: all of it, or a stacked pane's part.
function summaryPx(port) {
  const slot = document.querySelector("[data-summary-body]");
  const h = slot ? slot.getBoundingClientRect().height : 0;
  if (!h) return 0;
  const frame = port.closest("[data-split-pane]");
  const wrap = frame && frame.parentElement;
  if (!wrap || frame.offsetHeight >= wrap.clientHeight) return h;
  return h * frame.offsetHeight / (wrap.clientHeight - SPLIT_DIVIDER_PX);
}

// `frame` is the element round the box whose own bottom padding, border and (where
// the system draws one) scrollbar take height too. `keyBox` is the fold under it.
function roomFor(card, box, frame, keyBox) {
  const port = scrollPort(card);
  if (!port) return null;
  const top = box.getBoundingClientRect().top - port.getBoundingClientRect().top - port.clientTop + port.scrollTop;
  const under = card.getBoundingClientRect().bottom - keyBox.getBoundingClientRect().bottom;
  const pad = parseFloat(getComputedStyle(port).paddingBottom) || 0;
  const framePad = (parseFloat(getComputedStyle(frame).paddingBottom) || 0) + frame.offsetHeight - frame.clientHeight;
  return Math.floor(port.clientHeight + summaryPx(port) - top - under - pad - framePad);
}

function pageSize() {
  const root = document.documentElement;
  return { w: root.clientWidth, h: root.clientHeight };
}

// Did a keyboard take part of the page the last answer was drawn for? Never by whether what
// is left is short: an iPad's leaves 502 or 941px (v19.1.0 /code-review).
export function keyboardTook(was, now) {
  return !!was && was.w === now.w && was.h - now.h > KB_TAKES;
}

function same(a, b) {
  return !!a && Object.keys(b).every(function (k) { return a[k] === b[k]; });
}

export function useFitRoom({ on, answer, cardRef, boxRef, frameRef, keyBoxRef, keyRef, layout }) {
  const [fit, setFit] = useState(null);
  const [still, setStill] = useState(on);
  const answerRef = useRef(null);
  const touching = useRef(false);
  const drawnFor = useRef(null);   // the page the last answer was drawn for

  const apply = useCallback(function () {
    const card = cardRef.current, box = boxRef.current;
    if (!card || !box || !answerRef.current || !frameRef.current || !keyRef.current) return;
    drawnFor.current = pageSize();
    const next = answerRef.current(roomFor(card, box, frameRef.current, keyBoxRef.current), keyRef.current.offsetHeight, box);
    setFit(function (was) { return same(was, next) ? was : next; });
  }, [cardRef, boxRef, frameRef, keyBoxRef, keyRef]);

  // What the view itself changed: the rows, the text size, the setting. Before the
  // paint, so a row added and the height that makes room for it are one frame.
  useLayoutEffect(function () {
    answerRef.current = answer;
    if (on && !touching.current) apply();
  }, [on, answer, layout, apply]);

  useEffect(function () {
    if (!on) return undefined;
    return afterFrame(function () { setStill(false); }, 0);
  }, [on]);

  // What changed around it.
  useEffect(function () {
    const card = cardRef.current;
    if (!on || !card || typeof ResizeObserver === "undefined") return undefined;
    let timer = 0;
    function land() {
      const covered = card.closest("[inert]") && keyboardTook(drawnFor.current, pageSize());
      if (touching.current || covered) { timer = setTimeout(land, HELD_MS); return; }
      apply();
    }
    function soon() { clearTimeout(timer); timer = setTimeout(land, SETTLE_MS); }
    const ro = new ResizeObserver(soon);
    const port = scrollPort(card);
    // The port, and every box above this one inside it.
    for (let n = boxRef.current; n && n !== port && n !== document.body; n = n.parentElement) {
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) ro.observe(s);
    }
    if (port) ro.observe(port);
    if (keyRef.current) ro.observe(keyRef.current);
    const opts = { capture: true, passive: true };
    const ups = ["touchend", "touchcancel", "mouseup"];
    // A lift is told to what the touch began on, wherever that is by then. A block dropped
    // on another table has left the page, so the window never hears of it and the rows
    // stopped following the screen until the next touch: the node is asked as well.
    const pressed = new Set();
    function down(e) {
      if (!card.contains(e.target)) return;
      touching.current = true;
      pressed.add(e.target);
      ups.forEach(function (t) { e.target.addEventListener(t, up, opts); });
    }
    function letGo() {
      pressed.forEach(function (n) { ups.forEach(function (t) { n.removeEventListener(t, up, opts); }); });
      pressed.clear();
      touching.current = false;
    }
    function up(e) {
      if (e.touches && e.touches.length) return;
      if (touching.current) { letGo(); soon(); }
    }
    window.addEventListener("touchstart", down, opts);
    window.addEventListener("mousedown", down, opts);
    ups.forEach(function (t) { window.addEventListener(t, up, opts); });
    return function () {
      clearTimeout(timer);
      ro.disconnect();
      letGo();
      window.removeEventListener("touchstart", down, opts);
      window.removeEventListener("mousedown", down, opts);
      ups.forEach(function (t) { window.removeEventListener(t, up, opts); });
    };
  }, [on, layout, apply, cardRef, boxRef, keyRef]);

  return { fit: on ? fit : null, still: on && still };
}
