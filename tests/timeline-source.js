// The one place a test reads the Timeline's source (v19.3.0, #17), for app-source.js's
// reason: TimelineView.jsx is files of its own now, and a negative or an order pin over a
// file its subject has left passes while checking nothing. A new part of the Timeline
// joins by one line in its list, and `tests/test-hygiene.test.js` fails a test that reads
// TimelineView.jsx round this.
//
// Two lists, because some pins are about the block alone ("every fold in a block closes
// with its width") and some about the view alone ("one marker for the whole grid").
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

// One booking's block: what it shows, how it is drawn, how it is held and dragged.
export const BLOCK_FILES = [
  "lib/timeline-look.js",
  "lib/block-face.js",
  "components/TimelineBlock.jsx",
  "components/NoteCorner.jsx",
  "components/BlockLabel.jsx",
  "components/SeatedOutline.jsx",
  "components/HandleFace.jsx",
  "hooks/useBlockDrag.js",
];
// The view the blocks stand in. TimelineView.jsx stays last: a slice from
// `export const TimelineView` runs to the end of it and of nothing else.
export const VIEW_FILES = [
  "components/CellChip.jsx",
  "components/TimelineRuler.jsx",
  "components/TimelineKey.jsx",
  "hooks/useDropHint.js",
  "hooks/useUnplacedRow.js",
  "components/TimelineView.jsx",
];
export const TIMELINE_FILES = [...BLOCK_FILES, ...VIEW_FILES];

const code = (files) => files.map((f) => stripComments(readFileSync(new URL("../src/" + f, import.meta.url), "utf8")).join("\n")).join("\n");
export const blockCode = () => code(BLOCK_FILES);
export const viewCode = () => code(VIEW_FILES);
export const timelineCode = () => code(TIMELINE_FILES);
