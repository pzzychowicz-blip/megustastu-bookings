// src/components/NoteCorner.jsx
//
// The folded corner of a Timeline block: there is a note, or a tag, to read (`hasNoteCorner`,
// blockFlags.jsx). It is no part of the block's line, so it never truncates on a narrow one.
//
// v15.8.2: top-LEFT dog-ear note marker (clear of the right-edge "=" handle). The
// block's overflow:hidden + borderRadius clip it into a clean folded corner. The
// white triangle (14px) sits in the top ~14px of the 36px block, so it never
// overlaps the vertically-centred guest name (`fold`: on two lines it must
// shrink to stay that true). A small dark note/pencil glyph nests
// in the corner where the triangle is thickest. Near-solid white + dark icon give
// strong contrast on every saturated BLOCK_BG fill in both themes.
// v18.14.0 (correction 24, Patryk): always drawn, at nothing without a note, so
// the corner grows from the block's own corner and the pencil fades with it.

import { M } from "../lib/constants";

export function NoteCorner({ hasNote, fold }) {
  return (
    <>
      <div style={{
        position: "absolute", top: 0, left: 0, width: 0, height: 0,
        borderTop: (hasNote ? fold : 0) + "px solid rgba(255,255,255,0.95)",  /* @fixed-fill */
        borderRight: (hasNote ? fold : 0) + "px solid transparent",
        pointerEvents: "none", transition: "border-width " + M.reveal
      }} />
      <svg viewBox="0 0 24 24" width={fold < 11 ? 6 : 8} height={fold < 11 ? 6 : 8} style={{
        position: "absolute", top: "0.5px", left: "0.5px", pointerEvents: "none",
        opacity: hasNote ? 1 : 0, transition: "opacity " + M.reveal
      }}>
        <path
          d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 000-1.41l-2.34-2.34a1 1 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z"
          fill={"#1f2937" /* @fixed-fill */}
        />
      </svg>
    </>
  );
}
