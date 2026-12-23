// src/lib/island-side.js — v19.1.0 (/code-review): which side an iPhone's island is on
// while the phone is on its side.
//
// iOS gives BOTH sides `env(safe-area-inset-*)` then (62px each on an iPhone 18 Pro) and
// only the island's side covers anything. Keeping clear of both would cost the Timeline a
// header line, on a page 402px tall. So the other side is told it has none: `data-island`
// on <html>, which index.css reads into `--side-l` and `--side-r`.
//
// iOS alone (`standalone` is its own): elsewhere each side's inset is already its own.
// `orientation` is 90 with the phone's top to the left. Turned straight from one side to
// the other the page sends no `resize`, only `orientationchange` (measured, iOS 27.3).
export function islandSide(win) {
  if (!("standalone" in win.navigator)) return "";
  return win.orientation === 90 ? "left" : win.orientation === -90 ? "right" : "";
}

export function watchIsland(win) {
  const mark = () => win.document.documentElement.setAttribute("data-island", islandSide(win));
  mark();
  win.addEventListener("orientationchange", mark);
}
