// src/lib/reduce-motion.js
// v19.1.0: out of atoms.jsx, which draws PanelFrame while PanelFrame asked atoms this
// question: the app's one import cycle (tests/import-cycles.test.js).

// ── reduceMotionOn — the WAAPI half of the motion kill-switch (v17.15.0) ────
// index.html's reduced-motion rules rewrite CSS `animation-duration` and
// `transition-duration`; NEITHER reaches a Web-Animations `animate()` call, so
// anything driven from JS has to ask in JS. Two things now do — `useFlip`'s
// list reorder and `NotificationStrip`'s date swap — which is one more than the
// number of copies of this expression that may exist.
//
// Both inputs matter and they are different intents: `data-motion="reduce"` is
// the per-device "Reduce animations" toggle, whose stated job is weak tablet
// hardware where the cheapest frame is no frame; `prefers-reduced-motion` is the
// OS-level request. Read at call time, never cached — the toggle can flip while
// the app is running.
export function reduceMotionOn() {
  return document.documentElement.dataset.motion === "reduce"
    || !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
}
