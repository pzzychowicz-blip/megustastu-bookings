// src/lib/pin-dots.js
//
// v19.0.0 follow-up — a PIN typed on a keyboard, in a box that holds a dot for each
// digit (PinField.jsx, which says why the box does not hold the digits). Pure: the
// digits are the owner's, and this says what they are after an edit of the dots.
//
// Its own module because `pin.js` is in the startup bundle and this is only Settings'.

import { PIN_LENGTH } from "./pin.js";

export const PIN_DOT = "•";

export function dotsOf(digits) {
  return PIN_DOT.repeat(digits.length);
}

// The digits after an edit. `digits` is what they were, `shown` what the box reads now
// (a dot for each digit that was there, and whatever was typed or pasted), `caret` where
// its cursor stands.
//
// The dots before what was typed and the dots after it were not touched, so each is
// the digit it stood for. With nothing typed something was deleted, and every dot looks
// alike: the cursor says where from, since a deletion leaves it there.
export function pinEdit(digits, shown, caret) {
  let head = 0;
  while (shown[head] === PIN_DOT) head++;
  let typed = "";
  let tail = 0;
  if (head === shown.length) {
    head = caret == null ? shown.length : caret;
    tail = shown.length - head;
  } else {
    while (shown[shown.length - 1 - tail] === PIN_DOT) tail++;
    typed = shown.slice(head, shown.length - tail).replace(/\D/g, "");
  }
  return (digits.slice(0, head) + typed + digits.slice(Math.max(0, digits.length - tail))).slice(0, PIN_LENGTH);
}
