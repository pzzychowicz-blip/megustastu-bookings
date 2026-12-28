// src/lib/keyboard.js
//
// v17.10.2 — the shared keyboard guard. `isTyping(el)` answers the one question
// every key handler in this app has to ask first: is focus inside something the
// user is typing into, so should this keystroke be left alone?
//
// It lived twice — `useKeyboardShortcuts.js` (the global shortcuts) and
// `ManualModal.jsx` (its local S / C / Enter handling) — with identical bodies.
// One concern, two implementations, and the failure mode of a drift between them
// is subtle in the way that costs a service: a key that is correctly ignored
// while typing in one place and silently swallows a keystroke in the other.
//
// `SELECT` is in the list although you do not type into it: a `<select>` handles
// its own letter keys for type-ahead, so treating it as a text field is what
// stops the app's single-letter shortcuts from stealing them.
export function isTyping(el) {
  if (!el) return false;
  const t = el.tagName;
  return t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || el.isContentEditable;
}

// v18.4.0 — `raisesKeyboard(el)`: is this a field somebody TYPES TEXT into, the
// kind an on-screen keyboard comes up for? Narrower than `isTyping`, which is
// about shortcuts: a checkbox, a radio, a slider, a date or a time input (a
// picker, not a keyboard) and a `<select>` are all not it. `Overlay` and the
// WhatsApp inbox make room on a short screen while one of these has the focus
// (found by `/code-review`: both tested the tag alone, so ticking a checkbox
// with the keyboard up counted as typing and was scrolled to the top).
const NO_KEYBOARD = { checkbox: 1, radio: 1, range: 1, button: 1, submit: 1, reset: 1, file: 1, color: 1, image: 1, hidden: 1, date: 1, time: 1, "datetime-local": 1, month: 1, week: 1 };
export function raisesKeyboard(el) {
  if (!el) return false;
  if (el.tagName === "TEXTAREA") return true;
  return el.tagName === "INPUT" && !NO_KEYBOARD[String(el.type || "text").toLowerCase()];
}

// v18.2.0 — `activatesItself(el)`: does Enter on this element already DO
// something of its own, so a global Enter handler must leave the key alone?
//
// The Enter chain in `useKeyboardShortcuts.js` maps Enter to the topmost
// modal's primary action — the booking form's Save — whatever held focus, and
// it `preventDefault()`s the keydown, which also cancels the focused button's
// own activation. So Enter on a focused Back, Assign or − / + saved the booking
// instead of pressing the button under the keyboard. A focused control wins now.
//
// It does not change what Enter does on a freshly opened modal: `Overlay`
// focuses the dialog CONTAINER, not a control, precisely so a destructive
// button is never one Enter away — the chain still owns that case, and Enter
// from a text field still saves.
//
// Only elements the browser (or the app's own `role` wiring) ACTIVATES on
// Enter: a <button>, a link with an href, and the widget roles this app gives a
// key handler of their own (the timeline block and the plan table are
// `role="button"`, the Toggle atom is `role="switch"`). Checkbox and radio
// inputs are deliberately not in it — Enter does not toggle them natively.
const SELF_ACTIVATING_ROLES = ["button", "switch", "link", "menuitem", "option", "tab"];
export function activatesItself(el) {
  if (!el || !el.tagName) return false;
  if (el.tagName === "BUTTON") return true;
  if (el.tagName === "A" && el.hasAttribute && el.hasAttribute("href")) return true;
  const role = el.getAttribute ? el.getAttribute("role") : null;
  return !!role && SELF_ACTIVATING_ROLES.includes(role);
}

// ── nextMenuIndex ─────────────────────────────────────────────
// v18.14.0: which row of a menu a key moves to, `null` for a key that is not the
// menu's. ↑ and ↓ wrap, as a menu's do. `at` is -1 when focus is on none of the rows,
// which is where a menu opened by a tap starts, so ↓ lands on the first and ↑ on
// the last.
export function nextMenuIndex(at, key, count) {
  if (count < 1) return null;
  if (key === "ArrowDown") return at < 0 ? 0 : (at + 1) % count;
  if (key === "ArrowUp") return at < 0 ? count - 1 : (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

// ── stepPress ────────────────────────────────────────────────────────────────
// v18.2.0: the press handlers for a − / + stepper button (the booking form's
// and the walk-in form's guests and duration).
//
// They stepped on `pointerdown` with `preventDefault()` — which keeps a tap from
// focusing the button (and so from scrolling it under the finger, the Gotchas
// row in src/CLAUDE.md) and makes a quick run of taps step once per touch. But
// the KEYBOARD never fires a pointer event: Enter and Space on a focused button
// fire `click` and nothing else, so the party size and the duration could not be
// changed from the keyboard at all (WCAG 2.1.1). Measured in the critique:
// `.click()` left guests at 2, a dispatched pointerdown moved it to 3.
//
// `onClick` acts only when `detail === 0`, i.e. a click no pointer produced
// (a key, or assistive tech activating the control). A pointer click carries
// `detail >= 1` and has ALREADY stepped on its pointerdown, so acting on it too
// would step twice per tap.
export function stepPress(apply) {
  return {
    onPointerDown: function (e) { e.preventDefault(); apply(); },
    onClick: function (e) { if (e.detail === 0) apply(); },
  };
}

// ── liftPress ────────────────────────────────────────────────────────────────
// v19.0.0: the press handlers for a key somebody types with (the PIN pad's).
//
// A browser makes a `click` of a touch only when that finger was alone on the
// screen. Typed with two thumbs, the next finger lands before the last one lifts
// and NEITHER gets a click, so both digits were lost, with an overlap of 2ms as
// with one of 80 (measured, Chromium and iOS 27.2). `touchend` comes for every
// finger, on the key it came down on, so a touch counts there. Its click is
// cancelled: it would count again, or land on what the last digit put in the
// key's place.
//
// A finger that has moved more than PRESS_TRAVEL is not pressing any more: it slid
// off the key, or it is scrolling or pinching. Judged by the finger itself, in
// SCREEN px (a pinch takes the page along under it), and never by whether the
// `touchend` can be cancelled. That is right for one finger, whose scroll ends in
// one that cannot be; but on Android Chrome gives the first of two thumbs to lift
// one that cannot be either, while the other is down, and its digit was lost
// (measured with real touches on the restaurant tablet). Everything else (a mouse, a
// key, assistive tech) comes as a click. React does not listen to `touchend`
// passively, so it can be cancelled.
const PRESS_TRAVEL = 16;     // about twice what a browser itself takes for a scroll
const landed = new Map();    // a finger's identifier → the key it came down on, and where

// How many fingers of this event are pressing this key. One that has moved too far is
// forgotten for good, so a scroll that comes back to where it began is not a press.
function pressing(e, over) {
  let n = 0;
  for (const t of Array.from(e.changedTouches)) {
    const p = landed.get(t.identifier);
    if (!p || p.el !== e.currentTarget) continue;
    const near = Math.hypot(t.screenX - p.x, t.screenY - p.y) <= PRESS_TRAVEL;
    if (near) n++;
    if (over || !near) landed.delete(t.identifier);
  }
  return n;
}

export function liftPress(apply) {
  return {
    onTouchStart: function (e) {
      for (const t of Array.from(e.changedTouches)) {
        if (e.currentTarget.contains(t.target)) landed.set(t.identifier, { el: e.currentTarget, x: t.screenX, y: t.screenY });
      }
    },
    onTouchMove: function (e) { pressing(e, false); },
    onTouchCancel: function (e) { pressing(e, true); },
    onTouchEnd: function (e) {
      if (!pressing(e, true)) return;
      if (e.cancelable) e.preventDefault();
      apply();
    },
    onClick: function () { apply(); },
  };
}

// v18.16.0: the Timeline block that has the keyboard's focus, for `N` ("a new
// booking after this one"). → null | { id, tableId }. The block's outer element
// carries `data-bk` (its booking) and `data-tbl` (its row); focus sits on the
// `role="button"` inside it, so this looks up from the event's target. A block
// in the Unplaced row has no `data-tbl` and answers null: it has no table to
// book after. Read by the hook and handed to the table as `env.focusedBlock`,
// like the visible tabs: the table itself never touches the DOM.
export function focusedBlockOf(el) {
  const blk = el && typeof el.closest === "function" ? el.closest("[data-bk][data-tbl]") : null;
  if (!blk) return null;
  const id = blk.getAttribute("data-bk"), tableId = blk.getAttribute("data-tbl");
  return id && tableId ? { id: id, tableId: tableId } : null;
}

// v19.3.2 (Patryk): the booking SELECTED on the Timeline, whose status the List's letters
// change: the block with the focus ring on it, in the Unplaced row too. Only while the
// ring shows: focus can come back to a block unseen after a window closes, and D would
// then delete a booking nobody can see is chosen.
export function selectedBlockOf(el) {
  if (!el || typeof el.closest !== "function" || !el.matches(":focus-visible")) return null;
  const blk = el.closest("[data-bk]");
  return blk ? blk.getAttribute("data-bk") : null;
}

// The table the focus is on, by its name beside the Timeline's row or on the Plan.
export function focusedTableOf(el) {
  const t = el && typeof el.closest === "function" ? el.closest("[data-table]") : null;
  return t ? t.getAttribute("data-table") : null;
}
