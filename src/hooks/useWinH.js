// src/hooks/useWinH.js
// `useWinH` — React hook that returns the current viewport height in pixels
// and re-renders any consumer when the window is resized. The height sibling
// of useWinW; the single source of truth for "how tall is the screen right
// now".
//
// On the server / pre-hydration, where `window` is not defined, the hook
// seeds at 768 (a reasonable desktop default). After mount, the resize
// listener takes over and reports the real height.
//
// Used by the WhatsApp InboxPanel to derive a `compact` flag (winH <
// INBOX_COMPACT_HEIGHT) so the draft card + composer template chips collapse
// on short screens (tablet) without changing the tall/laptop layout, and by
// App for the compact layout (lib/compact-shell.js).

import { useState, useEffect } from "react";
import { pageH, grownTo } from "../lib/page-size";

export function useWinH(){
  // v18.3.2: destructured, so the lint can see `setH` is a state setter (it
  // could not through `hs[1]`, and asked for it as a dependency).
  const [h, setH] = useState(typeof window !== "undefined" ? pageH(window) : 768);
  useEffect(function(){
    const vv = window.visualViewport;
    function onResize(){ setH(pageH(window)); }
    // v19.1.0 (/code-review): an iOS keyboard takes its room from the page and only
    // `visualViewport` hears it go, so an iPad turned with one up kept the 502px over the
    // keys and stayed in the compact layout.
    function onGrow(){ const now = pageH(window); setH(function(was){ return grownTo(was, now); }); }
    window.addEventListener("resize", onResize);
    if (vv) vv.addEventListener("resize", onGrow);
    return function(){
      window.removeEventListener("resize", onResize);
      if (vv) vv.removeEventListener("resize", onGrow);
    };
  }, []);
  return h;
}
