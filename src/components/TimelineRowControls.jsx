// src/components/TimelineRowControls.jsx
// v19.1.0 (Patryk): the Timeline's row height by hand, − / Fit / + beside the zoom.
// The middle button says the height the rows are at, as the zoom's says its level:
// "Fit" while they follow the screen, else the px. A press swaps the fit and the normal
// height (TimelineView's `pressRow`).

import { BTN, IC, T } from "../lib/constants";
import { mkBtn } from "./atoms";
import { RowHeightIcon } from "./Icons";
import { stepRow } from "../lib/row-fit";
import { keyHint } from "../lib/shortcuts";

// As wide as "96px", so a − or + that changes the words leaves both buttons where the
// thumb is (TimelineZoomControls' LEVEL, for the same reason).
const SIZE = { display: "inline-block", minWidth: "4ch", textAlign: "center", fontVariantNumeric: "tabular-nums", whiteSpace: "pre" };

export function TimelineRowControls({ rowH, fit, canFit, onRowSize, onPress }) {
  const word = fit ? "Fit" : rowH + "px";
  return (
    <div role="group" aria-label="Row height" style={{ display: "flex", gap: 4, alignItems: "center" }}>
      <button
        onClick={() => onRowSize(stepRow(rowH, false))}
        aria-label="Shorter rows"
        title={"Make the rows shorter, to see more tables" + keyHint("rowShorter")}
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 36, minWidth: 36, padding: "4px 10px", fontSize: T.title, background: BTN.quiet })}
      >
        −
      </button>
      <button
        onClick={onPress}
        aria-label={word + (canFit && !fit ? " (fit the rows to the screen)" : " (normal row height)")}
        title={(canFit && !fit ? "Fit the rows to the screen" : "Put the rows back to their normal height") + keyHint("rowFit")}
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 36, padding: "4px 10px", fontSize: T.small, background: BTN.quiet, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4 })}
      >
        <RowHeightIcon size={IC.inline} />
        <span style={SIZE}>{word}</span>
      </button>
      <button
        onClick={() => onRowSize(stepRow(rowH, true))}
        aria-label="Taller rows"
        title={"Make the rows taller, to read them more easily" + keyHint("rowTaller")}
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 36, minWidth: 36, padding: "4px 10px", fontSize: T.title, background: BTN.quiet })}
      >
        +
      </button>
    </div>
  );
}
