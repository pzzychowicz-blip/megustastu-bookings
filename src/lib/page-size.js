// src/lib/page-size.js
// v19.1.0 (/code-review) — `pageW(win)` and `pageH(win)`: how wide and how tall the page is,
// for every "is this a phone?" and "is this screen short?".
//
// `innerWidth` and `innerHeight`, except while they lag behind the page. As an iPhone or an iPad
// turns with its keyboard up or going down, a `resize` can arrive while they still give the old
// size (measured, iOS 27.3: 402 wide on a page of 874 for some 30 ms, 502 tall on one of 941).
// When that `resize` was the turn's last, App kept the phone's layout on its side until the next
// turn. `documentElement`'s own size was right at every one of them.
//
// The window's numbers stay the answer where the two are close: they count a computer's
// scrollbar, as the stylesheet's breakpoints do.
//
// What needs the bottom of the visible screen NOW (lib/edge-scroll.js) asks the window itself.

// More than a scrollbar or a browser's own bars take, less than any turn or keyboard.
const BARS = 100;

function sizeOf(win, client, inner) {
  const el = win.document ? win.document.documentElement : null;
  const page = el ? el[client] : 0;
  return page && Math.abs(win[inner] - page) > BARS ? page : win[inner];
}

export function pageW(win) { return sizeOf(win, "clientWidth", "innerWidth"); }
export function pageH(win) { return sizeOf(win, "clientHeight", "innerHeight"); }

// The height to go on with once the page has grown back from an on-screen keyboard. Only
// growing: following the keyboard up as well would change the layout behind the window being
// typed in.
export function grownTo(was, now) { return now - was > BARS ? now : was; }
