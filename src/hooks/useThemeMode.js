// src/hooks/useThemeMode.js
// v14.2.0: Dark-mode theming hook — ported from MGT Scheduling (its v0.11.0),
// keeping the shared cross-app contract identical:
//   useThemeMode(explicitPref) -> isDark
// `explicitPref` is true | false | undefined:
//   true      -> force dark
//   false     -> force light
//   undefined -> follow the OS `prefers-color-scheme` live
//
// The hook writes `document.documentElement.dataset.theme` ("dark"|"light"),
// so a theme flip is ONE DOM attribute change — zero React re-renders of the
// tree. Only `isDark` (the return value) lives in React, for the Settings
// Toggle's `on` state.
//
// In Bookings the preference is per-device localStorage (there is no Firebase
// settings node): useShellPrefs derives `explicitPref` via readThemePref() and
// the Settings toggle writes the key. The no-flash inline script in index.html
// paints the correct theme BEFORE React mounts — the hook alone runs too late
// to prevent the wrong-theme flash.

import { useEffect, useState } from "react";
import { freshEdge } from "../lib/edge-strip.js";

export function useThemeMode(explicitPref) {
  // Initial state mirrors the effect's resolution -> no first-render mismatch
  // between the rendered Toggle and the DOM theme attribute.
  const [isDark, setIsDark] = useState(function () {
    if (explicitPref === true) return true;
    if (explicitPref === false) return false;
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });

  useEffect(function () {
    function apply(dark) {
      const root = document.documentElement, was = root.dataset.theme;
      setIsDark(dark);
      root.dataset.theme = dark ? "dark" : "light";
      // v18.3.0 (N5): the status bar follows the APP's theme, which can differ
      // from the OS, so both scheme metas carry the resolved --bg-app, read
      // from CSS (no colour literal in JS).
      const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg-app").trim();
      if (bg) document.querySelectorAll('meta[name="theme-color"]').forEach(function (m) { m.setAttribute("content", bg); });
      // v19.1.0: an iPad has stopped reading the strip it had (lib/edge-strip.js).
      if (was && was !== root.dataset.theme) freshEdge(document);
    }
    // Explicit override -> write it, don't listen for OS changes.
    if (explicitPref === true || explicitPref === false) {
      apply(explicitPref);
      return;
    }
    // Follow system live.
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    apply(mq.matches);
    function onChange(e) { apply(e.matches); }
    mq.addEventListener("change", onChange);
    return function () { mq.removeEventListener("change", onChange); };
  }, [explicitPref]);

  return isDark;
}
