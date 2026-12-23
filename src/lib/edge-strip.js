// src/lib/edge-strip.js
// v19.1.0 (/code-review): the strip behind an installed app's clock, after a theme
// change.
//
// iOS colours that strip from `.mgt-edge` (index.html, index.css). An iPad stops
// reading it at the first TAP on a page that listens for touches, which React always
// does, and paints the last colour it read until the app is restarted: Dark mode turned
// on in Settings left a light bar over a dark page (measured on the iOS 27.3
// simulator; a swipe does not do it, and an iPhone goes on reading). Nothing set on
// the element, on <body> or in the metas reaches it after that, and neither does
// leaving the app and coming back.
//
// A NEW element does: iOS lets go of the old colour and shows the page through, an
// eighth of the old colour left in it, with a clock that can be read, and the strip
// follows every change from then on. Where iOS still reads (an iPhone, an iPad nobody
// has tapped yet) the new element is read like the old one.
export function freshEdge(doc) {
  const edge = doc.querySelector(".mgt-edge");
  if (edge) edge.replaceWith(edge.cloneNode(false));
}
