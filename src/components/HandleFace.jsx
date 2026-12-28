// src/components/HandleFace.jsx
//
// The Assign button of a Timeline block, as it is drawn. It is drawn twice, white on the block
// and in the card's ink in the outline, both held at the same place, so the block's edge turns
// the one into the other. The <button> that is pressed is TimelineBlock's. (v19.2.0)

import { M, IC } from "../lib/constants";
import { HANDLE_W } from "../lib/timeline-look";
import { AssignIcon } from "./Icons";

export function HandleFace({ show, right, ink, rule }) {
  return (
    <div aria-hidden="true" className="mgt-handle-face" style={{
      position: "absolute", top: 0, bottom: 0, right, width: HANDLE_W, boxSizing: "border-box",
      display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none",
      color: ink, borderLeft: "2px solid " + rule,
      opacity: show ? 1 : 0, transition: "right " + M.shift + ", opacity " + M.move
    }}><AssignIcon size={IC.control} /></div>
  );
}
