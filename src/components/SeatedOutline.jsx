// src/components/SeatedOutline.jsx
//
// v19.2.0 (Patryk): the rest of a seated party's booked time: its dashed outline, the name
// and the size while the block has no room for them, and the part of the Assign button the
// block has not reached. A child of the block, so a tap, a hold and a drag anywhere on it are
// the block's, and it goes where the block goes: a drag, a drop, a swap, a hover. In a List
// card's ink, since it stands on the card. Mounted from the tap (`live`) at no width, in px,
// and eased as the block's own width is, so its right edge never moves while the block draws
// back. The block's own label says the name, so this is not said twice.
// `face` is `blockFace`'s answer (lib/block-face.js).

import { BLOCK_BG, S, M, FW } from "../lib/constants";
import { OUT_GAP, HANDLE_W } from "../lib/timeline-look";
import { SizeRing } from "./atoms";
import { HandleFace } from "./HandleFace";

export function SeatedOutline({ b, live, face, sz }) {
  const { rim, seated, restPx, nameOut, ringOut, hasHandle } = face;
  return (
    <div aria-hidden="true" style={{
      position: "absolute", top: 0, bottom: 0, left: "calc(100% + " + (rim ? 3 : 0) + "px)", width: restPx,
      overflow: "hidden", color: S.text, transition: "width " + M.shift
    }}>
      {/* The booked time's dashed outline. It comes as the block draws back and goes from
          the tap, never under a block that is still whole. */}
      <div style={{
        position: "absolute", inset: 0, boxSizing: "border-box", borderRadius: "0 10px 10px 0",   /* @canvas */
        border: "2px dashed " + BLOCK_BG.seated, borderLeft: 0,
        opacity: seated && live.status === "seated" ? 1 : 0, transition: "opacity " + M.move
      }} />
      <div style={{
        position: "absolute", top: 0, bottom: 0, left: OUT_GAP, width: Math.max(0, restPx - 2 * OUT_GAP - (hasHandle ? HANDLE_W : 0)),
        display: "flex", alignItems: "center",
        opacity: nameOut ? 1 : 0, transition: "opacity " + M.move + (nameOut ? " var(--t-move)" : "")
      }}>
        <span style={{ minWidth: 0, fontSize: sz.name, fontWeight: FW.bold, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{b.name}</span>
        {ringOut ? <SizeRing n={b.size} rim="var(--chip-neutral-border)" style={{ marginLeft: 6, ...sz.ringStyle }} /> : null}
      </div>
      <HandleFace show={hasHandle && live.status === "seated"} right={0} ink="inherit" rule={BLOCK_BG.seated} />
    </div>
  );
}
