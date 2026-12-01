// src/lib/lock-keys.js
//
// v19.0.0 phase 4 — while the lock screen is up, no key and no focus reaches
// the app underneath it.
//
// ── Why a guard of its own ───────────────────────────────────────────────────
// The lock is an opaque layer over a MOUNTED app (BookingApp stays mounted so
// the day keeps syncing and the same person gets their draft back), and the app
// listens to the keyboard in fifteen places, most of them on `window`, several
// in the capture phase, one (InboxPanel's) re-added on every render. Escape
// would close the modal under the lock, Ctrl+Z would undo a Settings change,
// an arrow would move a conversation. Asking each of the fifteen to check the
// lock is fifteen places to forget it, and the next listener would be the
// sixteenth. So ONE listener, registered on `window` in the capture phase
// before the app renders (`main.jsx`), runs before every other: listeners on
// one target run in the order they were added, and `window` is the first
// target of the capture path. While a lock layer is registered it stops every
// keydown there, and hands it to the lock screen's own handler instead.
//
// What still works, because stopping an event's PROPAGATION cancels no
// default action: typing into the lock screen's own fields, Backspace in
// them, Enter submitting a `<form>` (implicit submission), Enter or Space on
// a focused button. Tab is let through, so the dialog's focus trap
// (`useDialog`) sees it. A key whose target is OUTSIDE the layer also has its
// default action cancelled: a field behind the lock that still held focus
// must not take a digit meant for the pad.
//
// Focus: while the layer is up, focus that lands outside it (the app calling
// `focus()` on a field behind, a hot reload) is pulled back into it.

let layer = null;
let handler = null;

// The lock layer's element while the device is covered, else null. Set by the
// cover App draws, which exists before the lazy lock screen has loaded, so the
// keys are held from the first frame of a lock.
export function setLockLayer(el) {
  layer = el || null;
}

// The lock screen's own key handler (digits, Backspace, Escape), or null.
export function setLockKeyHandler(fn) {
  handler = typeof fn === "function" ? fn : null;
}

export function lockActive() {
  return !!layer;
}

// Is the event's target inside the lock layer? Anything `contains` cannot read
// is outside: it throws on a target that is not a node, and a key dispatched
// at `window` itself (a script, a browser extension; the keyboard always aims
// at an element) has exactly that target. v19.0.0 phase 5: the throw escaped
// this listener, so the key reached nobody and the crash report filed it.
function inside(target) {
  if (!layer || !target || typeof layer.contains !== "function") return false;
  try {
    return layer.contains(target);
  } catch {
    return false;
  }
}

export function lockKeyGuard(e) {
  if (!layer || e.key === "Tab") return;
  e.stopImmediatePropagation();
  const within = inside(e.target);
  if (!within) e.preventDefault();
  if (handler) handler(e, within);
}

export function lockFocusGuard(e) {
  if (!layer || inside(e.target)) return;
  if (typeof layer.focus === "function") layer.focus({ preventScroll: true });
}

let installed = null;

// Once, before the first render. A second call moves the guard rather than
// adding a second copy of it.
export function installLockKeys(win) {
  if (!win || typeof win.addEventListener !== "function") return;
  if (installed) {
    installed.removeEventListener("keydown", lockKeyGuard, true);
    installed.removeEventListener("focusin", lockFocusGuard, true);
  }
  win.addEventListener("keydown", lockKeyGuard, true);
  win.addEventListener("focusin", lockFocusGuard, true);
  installed = win;
}
