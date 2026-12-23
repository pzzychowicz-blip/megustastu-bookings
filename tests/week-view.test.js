// tests/week-view.test.js — v18.2.0, the design critique's X2 (and the X3 + S3
// phase after it): the Week / Month / Stats popover.
//
// X2, measured on DEV: the month's day cells were rgba(255,255,255,0.5) over a
// translucent sheet, so the page behind the modal coloured the calendar —
// days 18–20 and 25–27 amber over the Timeline, grey over the List — and the
// blue busyness shading had no key. After: every cell rgb(251, 252, 253)
// (light) at opacity 1, the out-of-month days fading only their number (0.4),
// and "Fewer covers ▭ More" under the grid.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (rel) => stripComments(readFileSync(join(SRC, rel), "utf8")).join("\n");
const Week = read("components/WeekView.jsx");
const CSS = readFileSync(join(SRC, "index.css"), "utf8");

describe("X2 — the calendar is opaque, and its shading has a key", () => {
  it("defines an opaque cell in both themes", () => {
    const light = CSS.slice(0, CSS.indexOf('[data-theme="dark"] {'));
    const dark = CSS.slice(CSS.indexOf('[data-theme="dark"] {'));
    expect(light).toMatch(/--bg-cal-cell: #[0-9a-f]{6};/);
    expect(dark).toMatch(/--bg-cal-cell: #[0-9a-f]{6};/);
  });

  it("paints every cell with it, and none with the translucent input fill", () => {
    expect(Week).toMatch(/const CELL = "var\(--bg-cal-cell\)";/);
    expect(Week).not.toMatch(/background: "var\(--bg-input\)"/);
  });

  // v18.18.0 commit 19 (Patryk): measured, a cell was 1.01:1 against the
  // desktop card (98% white since v18.14.0) with the white rim, so a desktop or
  // tablet showed no rows and no grid; the phone's grey sheet kept them
  // (1.09:1). The edge is --border-soft, 1.30:1 on the card, at all four sites.
  it("edges every cell with --border-soft, never the white rim that vanished on the desktop card", () => {
    expect(Week).toMatch(/const EDGE = "var\(--border-soft\)";/);
    expect(Week).not.toMatch(/--border-input/);
    expect(Week.match(/\(isFocused \|\| isSel \? "var\(--accent\)" : EDGE\)/g)).toHaveLength(2);
    expect(Week.match(/border: "1px solid " \+ EDGE/g)).toHaveLength(2);
  });

  it("fades an out-of-month day's number, never the cell, which would be see-through again", () => {
    expect(Week).not.toMatch(/opacity: c\.inMonth \? 1 : 0\.4/);
    expect(Week).toMatch(/<div style=\{\{ position: "relative", opacity: c\.inMonth \? 1 : OUT_OF_MONTH \}\}>/);
  });

  it("draws the key from the SAME scale the cells use", () => {
    expect(Week).toMatch(/opacity: intensity \* HEAT/);
    expect(Week).toMatch(/color-mix\(in srgb, var\(--accent\) " \+ \(HEAT \* 100\) \+ "%, " \+ CELL \+ "\)\)"/);
    expect(Week).toMatch(/<span>Fewer covers<\/span>/);
  });
});

// X3 + S3, measured on DEV: Week / Month / Stats marked the chosen mode with a
// solid rgb(0, 122, 255) fill — a third segmented style beside the view
// switcher and Settings, which lift a white segment — and none of its buttons,
// nor Settings' nine tabs, exposed which one was on. After: the chosen segment
// rgba(255, 255, 255, 0.95) with primary ink on the shared track, aria-pressed
// true on it and false on the others, in both places.
const Settings = read("components/Settings.jsx");

describe("X3 + S3 — one segmented look, and its state said", () => {
  it("Week / Month / Stats is atoms' SEG_TRACK and segStyle, not a third style", () => {
    expect(Week).toMatch(/<div role="group" aria-label="Show" style=\{SEG_TRACK\}>/);
    expect(Week).toMatch(/aria-pressed=\{active\}\s*style=\{\{ \.\.\.segStyle\(active\), padding: "6px 18px", minHeight: H\.compact \}\}/);
    expect(Week).not.toMatch(/background: active \? S\.accent/);
  });

  it("Settings' tabs say which one is showing", () => {
    const bar = Settings.slice(Settings.indexOf("export function TabBar"), Settings.indexOf("export function TabBar") + 6000);
    expect(bar).toMatch(/onClick=\{\(\) => onSelect\(t\.id\)\}\s*aria-pressed=\{active\}/);
  });
});

// v18.2.0 phase 61 (Patryk): More opens like Settings. Centred, the card's top
// followed its body's height, so the Week / Month / Stats control moved each
// time it was used; measured on DEV at 1280×800, hung from the top it holds at
// 40px through Week (623px tall), Month (552), Stats (684) and a six-week month
// (610), and only the bottom edge moves.
describe("phase 61 — More hangs from the top, and its body eases", () => {
  // v19.1.0: a header is what hangs a card, and the mode control is in it.
  it("anchors the card to the top, its mode control pinned", () => {
    expect(Week).toMatch(/<Overlay onClose=\{onClose\} footer=\{footer\} header=\{headerEl\}>/);
    const head = Week.slice(Week.indexOf("const headerEl = ("), Week.indexOf("<Overlay "));
    expect(head).toMatch(/modeBtn\("week", "Week"\)/);
    expect(head).toMatch(/weekRangeLabel\(/);
  });

  it("re-measures a replaced body before paint (Settings' watch)", () => {
    expect(Week).toMatch(/<AutoHeight watch=\{mode \+ "\|" \+ ref\}>/);
  });
});

// v18.19.0 (iPhone check, Patryk): the key hints under More's body are for a
// keyboard, and a phone has none. Measured in the Browser pane: absent from the
// sheet at 440px wide, present at the tablet's 998.
describe("the key hints", () => {
  it("are left out on a phone and kept everywhere else", () => {
    expect(Week).toMatch(/\{isMobile \? null : \(\s*<div style=\{\{ marginTop: 18, fontSize: T\.small, color: "var\(--text-faint\)", textAlign: "center" \}\}>\s*\{isStats\s*\? "W\/M\/S view/);
  });
});
