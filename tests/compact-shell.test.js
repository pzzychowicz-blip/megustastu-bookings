// tests/compact-shell.test.js
// v18.14.0 (H7): the compact layout's one question, and what hangs off it.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { isCompact, COMPACT_HEIGHT } from "../src/lib/compact-shell";
import { SP } from "../src/lib/constants.js";
import { timelineCode } from "./timeline-source.js";

const read = (f) => stripComments(readFileSync(new URL("../src/" + f, import.meta.url), "utf8")).join("\n");

describe("isCompact", () => {
  it("is the tablet with and without Chrome's bars", () => {
    expect(isCompact(507, false)).toBe(true);
    expect(isCompact(570, false)).toBe(true);
  });
  it("leaves a laptop's browser window alone", () => {
    expect(isCompact(650, false)).toBe(false);
    expect(isCompact(COMPACT_HEIGHT, false)).toBe(false);
    expect(isCompact(COMPACT_HEIGHT - 1, false)).toBe(true);
  });
  it("is never a phone, which has its own layout", () => {
    expect(isCompact(507, true)).toBe(false);
  });
});

describe("the installed app's top strip covers padding, never the header", () => {
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

  // v18.14.2: `.mgt-edge` paints over the page in an installed app, so a shell
  // with less top padding than the strip's height loses the top of its buttons.
  // The Chrome tab has no strip, which is how 8px got through v18.14.0.
  it("every shell's top padding is at least the strip's height", () => {
    const strip = Number(css.match(/:root \{ --edge-h: ([1-9]\d*)px; \}/)[1]);
    const shell = appCode().match(/padding:isMobile\?"(\d+)px [^"]*":compact\?"(\d+)px [^"]*":"(\d+)px"/);
    expect(shell).not.toBeNull();
    const [, phone, compact, roomy] = shell.map(Number);
    expect(phone).toBeGreaterThanOrEqual(strip);
    expect(compact).toBeGreaterThanOrEqual(strip);
    expect(roomy).toBeGreaterThanOrEqual(strip);
  });

  // v19.1.0: iOS colours the strip round the camera from a thin fixed box at the top
  // edge. A window as tall as the screen is not one, so a phone's window brings its own.
  it("a phone's window has one too, in its own colour, over padding", () => {
    const rule = css.match(/\n\.mgt-sheet-edge \{([^}]*)\}/)[1];
    const tall = Number(rule.match(/height: (\d+)px/)[1]);
    expect(tall).toBeGreaterThanOrEqual(12);
    expect(rule).toMatch(/position: fixed;\s*top: 0;\s*left: 0;\s*right: 0;/);
    expect(rule).not.toMatch(/pointer-events/);
    const atoms = read("components/atoms.jsx");
    // The footed sheet and the footless one, each in the fill it is painted with.
    expect(atoms.match(/\{sheetEdge\("var\(--bg-sheet-mobile\)"\)\}/g)).toHaveLength(2);
    expect(atoms.match(/zIndex: 200, background: "var\(--bg-sheet-mobile\)"/g)).toHaveLength(2);
    expect(atoms).toContain('paddingTop: "max(16px, env(safe-area-inset-top))"');
    expect(atoms).toContain("const pad = mob ? SP.wide : SP.gutter;");
    expect(SP.wide).toBeGreaterThanOrEqual(tall);
  });

  // v19.1.0: Safari on an iPhone colours what is behind its own bar the same way.
  it("and one at its bottom for the browser's bar, read and never drawn", () => {
    const rule = css.match(/\n\.mgt-sheet-foot \{([^}]*)\}/)[1];
    expect(rule).toMatch(/top: auto; bottom: 0;/);
    // Drawn, it cuts the shadow of what stands in the footer.
    expect(rule).toContain("mask-image: linear-gradient(transparent, transparent)");
    expect(css).toMatch(/@media \(display-mode: standalone\) \{(?:[^{}]*\{[^{}]*\})*\s*\.mgt-sheet-foot \{ display: none; \}/);
    const atoms = read("components/atoms.jsx");
    // It takes the taps it covers, so only where the footer has its 12px under it.
    expect(atoms).toContain('{tight ? null : <div className="mgt-sheet-edge mgt-sheet-foot"');
    expect(atoms).toContain('(tight ? SP.snug : "max(12px, env(safe-area-inset-bottom))")');
  });

  // v19.1.0: the count on the cog stands 6px over its button, so it is what the strip cut.
  it("brings the counts of the first row down out of it", () => {
    const strip = Number(css.match(/:root \{ --edge-h: ([1-9]\d*)px; \}/)[1]);
    expect(css).toContain(".mgt-top-row { --badge-top: calc(var(--edge-h) / 2 - 6px); }");
    expect(12 + (strip / 2 - 6)).toBeGreaterThanOrEqual(strip);
    expect(appCode()).toMatch(/<header className="mgt-top-row"/);
    expect(read("components/FullBar.jsx")).toContain('className="mgt-top-row"');
  });
});

describe("the toolbar has one home at a time", () => {
  const App = appCode();
  const Timeline = timelineCode();
  const SummarySrc = read("components/Summary.jsx");

  it("folds on a lone Timeline only, so a split's panes keep their own", () => {
    expect(App).toMatch(/const toolbarFolded=compact&&!split&&view==="timeline";/);
  });
  it("the card drops its row exactly when the header and the Summary take it", () => {
    expect(Timeline).toMatch(/\{toolbarFolded \? null : \(/);
    expect(App).toMatch(/show=\{toolbarFolded\}/);
    // v18.18.0 commit 16: on the Reshuffle button's days (`reshuffleOffer`, today
    // and every later day), where it was today only.
    expect(App).toMatch(/showOptimiser=\{toolbarFolded&&!!reshuffleBtn\}/);
  });
  // v18.14.2 (Patryk): a phone wraps Follow and zoom under the Optimiser, and alone on
  // a line `space-between` leaves an item at the start.
  it("keeps Follow and zoom on the right when they wrap to a line of their own", () => {
    expect(Timeline).toContain('<div style={{ marginLeft: "auto", display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 12 }}>{zoomBtns}{rowBtns}{onFull ? <FullCardButton onPress={onFull} /> : null}</div>');
  });
  // v18.18.0 commit 17 (Patryk): on the folded header they lead the controls,
  // right before Timeline/List/Plan, where after the name they sat on the left
  // of a screen that shows them on the right everywhere else.
  it("puts Follow and zoom first in the header's controls, before Timeline/List/Plan", () => {
    const group = App.slice(App.indexOf("ref={headCtrlRef}"), App.indexOf("<ViewSwitcher"));
    expect(group).toContain('<Reveal horizontal end speed="move" show={toolbarFolded}>');
    // The box that keeps the fold from squeezing "· Whole day" first (measured:
    // without it "−" slid 69px while "+" held).
    // `terse` (v19.1.0, the review, A4): beside WhatsApp's button the words wrapped the row.
    expect(group).toContain("{toolbarFolded?<div style={{flexShrink:0}}><TimelineZoomControls terse ");
    expect(App).not.toContain('show={toolbarFolded} style={{marginRight:"auto"}}');
  });
  // The group's LEFT edge is the one that folds there, so the Reveal holds its
  // content to the end, and that takes two alignments: in a flex row the box's
  // width resolves first, and the grid then applies the fraction to it again
  // (measured: a 28px box, a 4px track). Either one alone and the buttons move.
  it("a Reveal held to its end aligns its track AND its content there", () => {
    const atoms = read("components/atoms.jsx");
    expect(atoms).toContain('justifyContent: end ? "end" : undefined');
    expect(atoms).toContain('justifyContent: end ? "flex-end" : undefined');
  });
  it("the Summary takes scalars and stable functions, never an element (its memo)", () => {
    expect(App).not.toMatch(/optimiser=\{</i);
    expect(SummarySrc).toMatch(/<OptimiserControls autoOptimizer=\{autoOptimizer\}/);
  });
  it("the 9px drop does not apply, with nothing taller to centre against", () => {
    expect(App).toMatch(/const dateCtrlShift=\(compact\|\|/);
  });
});
