// ── DurationReset ────────────────────────────────────────────────────────────
// Back to the length the party's size gives. v19.2.0 (Patryk): at the right end of its
// own row, in both forms. It floated on the label line, over the field's corner
// (v18.14.0), because a two-column form's cell has no room for it beside "End:", and
// there it seemed to belong to neither field. So Duration takes the form's whole width,
// where the row keeps its height and nothing in it moves when this comes or goes. It
// says what it does; on a phone, where the sentence does not fit (nor the mark, at 360px),
// it is the word alone, and the hover text and the name say the rest. Enter and Space reach it through stepPress, as they reach the steppers.
import { Presence, mkBtn } from "./atoms";
import { ResetIcon } from "./Icons";
import { stepPress } from "../lib/keyboard";
import { countLabel } from "../lib/booking-logic";
import { BTN, H, IC } from "../lib/constants";

export function DurationReset({ show, mins, short, onReset }) {
  const words = "Reset to " + countLabel(mins, "min");
  return (
    <Presence show={show} inClass="mgt-appear" outClass="mgt-ghost-out" style={{ marginLeft: "auto" }}>
      <button
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ background: BTN.quiet, minHeight: H.control, padding: short ? "4px 10px" : "4px 14px", display: "flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" })}
        aria-label={words}
        title="Go back to the length the party's size gives"
        {...stepPress(onReset)}>{short ? null : <ResetIcon size={IC.control} />}{short ? "Reset" : words}</button>
    </Presence>
  );
}
