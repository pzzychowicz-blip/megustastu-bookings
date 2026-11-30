// src/components/PinPad.jsx
//
// v19.0.0 phase 4 — the lock screen's PIN pad: four dots and twelve keys.
//
// A controlled component: the lock screen owns the digits typed so far
// (`count` is how many) and decides what a full PIN does. The keys are
// `H.pad` (64) tall, the size of a phone's own pad, because they are tapped
// four times in a row by somebody standing at the pass, often with wet hands
// (DESIGN.md, the lock screen). They take the quiet button's look, which is a
// registered pair in both themes, at `T.display`.
//
// The dots are a picture of the count, so they are hidden from assistive
// technology, and an always-mounted `role="status"` says the count in words
// instead ("2 of 4 digits"). They are also what shakes after a wrong PIN:
// `shakeKey` changes, the row is a new element, and its animation runs again.
// They shake FILLED, and the owner empties them at `onShaken` (its end) or at the
// next digit: emptied in the frame the shake began, what shook was four empty
// rings. An event, not a timer, so with animations off they empty at once.
//
// `disabled` is for a PIN that cannot be typed (a pause, offline, no PIN), never
// for the moment one is being checked: greying twelve keys and bringing them back
// on every fourth digit was two flashes of the whole pad, 80 to 200ms apart, and a
// disabled button loses its focus. The owner's handlers take no digit meanwhile.
//
// A digit and Delete count when their own finger lifts (`liftPress`), so two
// thumbs whose taps overlap type every digit: as clicks, both were lost. Back is
// a click, because it takes away what is under the finger.
//
// Hardware keys (digits, Backspace) do not come through here: on the lock
// screen every keydown is the key guard's (lib/lock-keys.js), which hands it
// to the lock screen, which calls the same two functions these keys do.
import { H, T, FW, SP } from "../lib/constants";
import { PIN_LENGTH } from "../lib/pin";
import { liftPress } from "../lib/keyboard";
import { mkBtn } from "./atoms";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "delete"];

const GRID = {
  display: "grid",
  gridTemplateColumns: "repeat(3, " + H.pad + "px)",
  gap: SP.wide,
  justifyContent: "center",
};
const DOTS = { display: "flex", justifyContent: "center", gap: SP.gutter, marginBottom: SP.pane };
const DOT_SIZE = 14;
const DOT = {
  width: DOT_SIZE, height: DOT_SIZE, borderRadius: "50%", boxSizing: "border-box",
  border: "2px solid var(--text-secondary)",
};
// Greyed through `filter`, which the keys' own transition eases
// (`.mgt-hover-scale`) and `opacity` is not in: when a pause ended the whole pad
// came back in one frame.
const OFF = { filter: "opacity(0.5)", cursor: "default" };
// How tall it draws: the dots' row, then four rows of keys. The lock screen's
// names are at least this tall beside it (LockScreen.jsx), so the card does not
// change size when a name is tapped.
export const PIN_PAD_HEIGHT = DOT_SIZE + SP.pane + 4 * H.pad + 3 * SP.wide;

// `backLabel` and `backTitle` (v19.0.0 phase 6) are the bottom-left key's words:
// "Back" to the names by default, "Not now" on the PIN chosen after an email
// sign-in, where that key unlocks without one. With no `onBack` the cell is empty
// (phase 10: an approval with one approver, whose way out is the dialog's Cancel).
export function PinPad({ count, onDigit, onDelete, onBack, backLabel, backTitle, disabled, shakeKey, onShaken }) {
  const dots = [];
  for (let i = 0; i < PIN_LENGTH; i++) {
    dots.push(<span key={i} style={Object.assign({}, DOT, i < count ? { background: "var(--text-secondary)" } : null)} />);
  }
  return (
    <div>
      <div key={shakeKey} aria-hidden="true" className={shakeKey ? "mgt-shake" : undefined} onAnimationEnd={onShaken} style={DOTS}>{dots}</div>
      <div role="status" className="mgt-sr-only">{count + " of " + PIN_LENGTH + " digits"}</div>
      <div style={GRID}>
        {KEYS.map(function (k) {
          if (k === "back" && !onBack) return <span key={k} aria-hidden="true" />;
          if (k === "back") {
            return (
              <button key={k} type="button" onClick={onBack} title={backTitle || "Back to the names"}
                className="mgt-hover-scale"
                style={mkBtn({ minHeight: H.pad, padding: 0, fontSize: T.body })}>{backLabel || "Back"}</button>
            );
          }
          if (k === "delete") {
            return (
              <button key={k} type="button" {...(disabled || count === 0 ? null : liftPress(onDelete))} disabled={disabled || count === 0}
                title="Delete the last digit" className="mgt-hover-scale"
                style={Object.assign(mkBtn({ minHeight: H.pad, padding: 0, fontSize: T.body }), disabled || count === 0 ? OFF : null)}>Delete</button>
            );
          }
          return (
            <button key={k} type="button" {...(disabled ? null : liftPress(function () { onDigit(k); }))} disabled={disabled}
              title={"Type " + k} className="mgt-hover-scale"
              style={Object.assign(mkBtn({ minHeight: H.pad, padding: 0, fontSize: T.display, fontWeight: FW.semi }), disabled ? OFF : null)}>{k}</button>
          );
        })}
      </div>
    </div>
  );
}
