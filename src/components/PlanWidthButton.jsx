// src/components/PlanWidthButton.jsx
// v19.1.0 (Patryk): the Plan at the width of its card, as it was before Fit height, or
// the whole room on screen. A toggle with one name, so `on` is said by aria-pressed.

import { BTN, H, IC } from "../lib/constants";
import { mkBtn } from "./atoms";
import { FillWidthIcon } from "./Icons";

export function PlanWidthButton({ on, onPress }) {
  return (
    <button
      onClick={() => onPress(!on)}
      aria-pressed={on}
      aria-label="Fill the width"
      title={on ? "Shrink the floor so the whole room is on screen" : "Draw the floor as wide as the screen, and scroll to see all of it"}
      className="mgt-hover-scale mgt-press"
      style={mkBtn({
        background: on ? "var(--app-btn-dark)" : BTN.quiet, width: H.chrome, height: H.chrome, minHeight: H.chrome, padding: 0,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
      })}
    >
      <FillWidthIcon size={IC.chrome} />
    </button>
  );
}
