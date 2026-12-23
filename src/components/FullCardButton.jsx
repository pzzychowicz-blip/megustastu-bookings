// src/components/FullCardButton.jsx
// v19.1.0 (Patryk): the button that makes a card fill the screen, last on each card's
// own controls, and the one on the full-screen bar that puts it back.

import { BTN, H, IC } from "../lib/constants";
import { keyHint } from "../lib/shortcuts";
import { mkBtn } from "./atoms";
import { ExpandIcon, ShrinkIcon } from "./Icons";

// `split` is the one beside a split's tools: it fills the screen with both views, at the
// size of the round buttons it stands with.
export function FullCardButton({ exit = false, split = false, onPress }) {
  const size = split ? H.control : H.chrome;
  const Mark = exit ? ShrinkIcon : ExpandIcon;
  return (
    <button
      // detail 0 is a key's press: only that one moves the focus (useFullCard).
      onClick={(e) => onPress(e.detail === 0)}
      data-full={exit ? "exit" : "enter"}
      aria-label={exit ? "Leave full screen" : "Full screen"}
      title={(exit ? "Leave full screen" : split ? "Fill the whole screen with both views" : "Fill the whole screen with this view") + keyHint("fullCard")}
      className="mgt-hover-scale mgt-press"
      style={mkBtn({
        background: BTN.quiet, width: size, height: size, minHeight: size, padding: 0,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
      })}
    >
      <Mark size={IC.chrome} />
    </button>
  );
}
