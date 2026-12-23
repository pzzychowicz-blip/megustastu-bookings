// src/components/LockCover.jsx
//
// v19.0.0 phase 4 — the opaque layer App draws over the whole app while a PIN
// device is locked. The lock screen (lazy) is drawn inside it; until that
// chunk is here, the cover alone is up, so nothing of anybody's day shows
// through for a frame.
//
// While it is up (and not leaving) it:
//   - registers itself with the key guard (lib/lock-keys.js), so no key reaches
//     the app under it and focus that lands outside is pulled back in;
//   - takes focus, unless something inside it has it already, so a field
//     behind the lock that still held focus cannot take typing, and gives it
//     back when the lock ends (`afterLock`, lib/focus-return.js);
//   - stops the page under it scrolling (lib/scroll-lock.js).
// All three in a LAYOUT effect, so they hold from the commit that covers.
//
// It fades in and out (`mgt-scrim-in` / `-out`, --t-move), read from the
// wrapping `ModalPresence`, except when it is up from the first frame: App
// passes `fadeIn={false}` then, because fading in over an app that was never
// on screen would show it. A leaving cover lets taps through (PopupShell's
// reason: a fading layer that swallows the next tap) and is hidden from
// assistive technology, and the guard is off from the first frame of the fade.
//
// The email form's fields raise an on-screen keyboard, which on iOS covers a
// fixed box instead of resizing it. The cover keeps its edges and pads by what
// is covered (`useKeyboardInset`), below and, where iOS moved the box up to show
// the field, above, so the card stays centred in what can be seen.
//
// z-index 600: above everything the app draws, the refusal toast (400) and
// the "refresh this device" card (350) included.
import { useLayoutEffect, useRef, useState } from "react";
import { S, SP } from "../lib/constants";
import { useModalPresence } from "./atoms";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { setLockLayer } from "../lib/lock-keys";
import { lockPageScroll } from "../lib/scroll-lock";
import { afterLock, heldAtLock } from "../lib/focus-return";

export function LockCover({ fadeIn, children }) {
  const { leaving } = useModalPresence();
  const kb = useKeyboardInset();
  const [enter] = useState(!!fadeIn);
  const ref = useRef(null);
  // What had focus when the lock came (`heldAtLock`). Kept across StrictMode's
  // second run of the effect, which finds focus on the cover already, or asks the
  // same question again.
  const held = useRef(null);
  useLayoutEffect(function () {
    if (leaving) {
      // Given back HERE, in the commit that uncovers, and not in the cleanup
      // below: a cleanup runs among the DOM changes, and React puts focus back
      // where it was before them (measured: the form's dialog had it, then
      // <body>). `inert` left the app in those same changes.
      const back = afterLock(held.current);
      if (back) back.focus({ preventScroll: true });
      return undefined;
    }
    const el = ref.current;
    setLockLayer(el);
    const release = lockPageScroll(document);
    if (el && !el.contains(document.activeElement)) {
      held.current = heldAtLock(el);
      el.focus({ preventScroll: true });
    }
    return function () { setLockLayer(null); release(); };
  }, [leaving]);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      data-ground="lock"
      aria-hidden={leaving ? true : undefined}
      className={leaving ? "mgt-scrim-out" : enter ? "mgt-scrim-in" : undefined}
      style={{
        position: "fixed", inset: 0, zIndex: 600,
        display: "flex", flexDirection: "column",
        overflowY: "auto", overscrollBehavior: "contain",
        padding: SP.pane, paddingTop: SP.pane + kb.top, paddingBottom: SP.pane + kb.bottom, boxSizing: "border-box",
        background: "var(--bg-app)",
        fontFamily: "var(--font-app)", color: S.text,
        outline: "none",
        pointerEvents: leaving ? "none" : undefined,
      }}
    >
      {children}
    </div>
  );
}
