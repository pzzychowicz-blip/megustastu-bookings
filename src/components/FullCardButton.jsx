// src/components/FullCardButton.jsx
// v19.1.0 (Patryk): the button that makes a card fill the screen, last on each card's
// own controls, and the one on the full-screen bar that puts it back.

import { BTN, H, IC } from "../lib/constants";
import { keyHint } from "../lib/shortcuts";
import { mkBtn } from "./atoms";
import { ExpandIcon, ShrinkIcon } from "./Icons";

export function FullCardButton({ exit = false, onPress }) {
  const Mark = exit ? ShrinkIcon : ExpandIcon;
  return (
    <button
      // detail 0 is a key's press: only that one moves the focus (useFullCard).
      onClick={(e) => onPress(e.detail === 0)}
      data-full={exit ? "exit" : "enter"}
      aria-label={exit ? "Leave full screen" : "Full screen"}
      title={(exit ? "Leave full screen" : "Fill the whole screen with this view") + keyHint("fullCard")}
      className="mgt-hover-scale mgt-press"
      style={mkBtn({
        background: BTN.quiet, width: H.chrome, height: H.chrome, minHeight: H.chrome, padding: 0,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
      })}
    >
      <Mark size={IC.chrome} />
    </button>
  );
}
