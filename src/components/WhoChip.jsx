// src/components/WhoChip.jsx
//
// v19.0.0 phase 8 — the who's-on chip: on a PIN device, who the app is signed in
// as and the way to lock it, "Ana · Lock", in the header beside the connection
// dot. One tap locks (`lockNow` with `{reason: "manual", by}`, so the lock screen
// says "Locked by Ana"); nothing is asked first, because a lock loses nothing:
// the same person unlocking gets everything back, a draft included, and anybody
// else is told about the draft before their unlock discards it.
//
// The name is `personName` (People's name, else the email's first part), cut
// with an ellipsis past CHIP_NAME_MAX px so a long one cannot push the header
// onto another row; the whole name is in the title. Measured at the tablet's
// size (998 × 507, WhatsApp on, today's Timeline with its zoom controls in the
// row): the line held the chip with a name drawn up to 77px and wrapped the
// actions onto a line of their own (+46px of header) at 78, where "Patryk" is
// 37.9 and an unnamed "patrykmgtbooking" 106. 72 leaves 5px for a wider zoom
// label or the tablet's own font, which was not measured. Text only, no
// padlock: `LockIcon` is a booking's "locked to its tables" mark, and one mark
// with two meanings is the thing the icon set's reuse rule is there to stop.
//
// The quiet button at `H.chrome`, the height of the search button and the dot
// it sits between. Its `aria-label` is the visible words exactly, never a
// paraphrase (the label-in-name rule): the name and "Lock" are separate flex
// items, and how a browser joins two items' text into one name is its own
// business, so the label settles it.

import { T, FW, H, SP } from "../lib/constants";
import { mkBtn } from "./atoms";

// The widest a name is drawn before its ellipsis (above).
const CHIP_NAME_MAX = 72;

export function WhoChip({ name, onLock }) {
  return (
    <button
      type="button"
      className="mgt-hover-scale"
      onClick={onLock}
      aria-label={name ? name + " · Lock" : "Lock"}
      title={(name ? name + " is signed in. " : "") + "Lock the app now, so the next person unlocks it with their PIN"}
      style={mkBtn({
        display: "inline-flex", alignItems: "center", gap: SP.snug, flexShrink: 0,
        minHeight: H.chrome, height: H.chrome, padding: "0 12px", fontSize: T.body,
      })}
    >
      {name ? (
        <>
          <span style={{ maxWidth: CHIP_NAME_MAX, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: FW.medium }}>{name}</span>
          <span>·</span>
        </>
      ) : null}
      <span>Lock</span>
    </button>
  );
}
