// src/components/PinField.jsx
//
// v19.0.0 follow-up — a PIN typed on a keyboard: a box showing a dot for each digit
// (Settings → Admin → PIN login; on the lock screen a PIN is tapped on the pad).
//
// ── Why it is not a password box ─────────────────────────────────────────────
// A browser takes a password box for an account's. On an iPhone or an iPad Safari
// opened "Use a strong password?" over the keyboard at every focus, and its password
// is not four digits. Measured on iOS 27.2: neither `autocomplete="off"` nor
// `one-time-code` stops it, and a text box under a CSS mask (`-webkit-text-security`)
// is taken for one too, even a mask put on after the first digit, once the box is
// focused again. So the box holds the dots themselves and the digits stay in the
// owner's state (`pinEdit`, lib/pin-dots.js): there is nothing in it to offer a
// password for, and nothing to copy, look up or have read out either.
import { T } from "../lib/constants";
import { PIN_LENGTH } from "../lib/pin";
import { dotsOf, pinEdit } from "../lib/pin-dots";
import { mkInp } from "./atoms";

const BOX = { flex: "0 1 120px", minWidth: 0 };
// A dot at the field's own size is 6px across; the pad's are 14.
const FILLED = { fontSize: T.display };

export function PinField({ digits, onDigits, inputRef, label, description, placeholder, onKeyDown }) {
  return (
    <input
      ref={inputRef}
      className="mgt-hover-scale"
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={PIN_LENGTH}
      aria-label={label}
      title={description}
      placeholder={placeholder}
      value={dotsOf(digits)}
      onChange={function (e) { onDigits(pinEdit(digits, e.target.value, e.target.selectionStart)); }}
      onKeyDown={onKeyDown}
      style={{ ...mkInp(), ...BOX, ...(digits ? FILLED : null) }}
    />
  );
}
