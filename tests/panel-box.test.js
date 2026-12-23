// tests/panel-box.test.js — v19.1.0 (Patryk): the WhatsApp inbox is sized and moved like
// a computer's window. The arithmetic (lib/panel-box.js), and what the frame and the inbox
// must keep doing with it. The dragging itself was done in a browser; the log has it.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { PANEL_EDGES, PANEL_MARGIN as M, PANEL_MIN_H, PANEL_MIN_W, PANEL_SIDE as MX, fitBox, moveBox, panelFit, readPanel, resizeBox, sameBox } from "../src/lib/panel-box.js";
import { INBOX_COMPACT_HEIGHT, INBOX_TWO_PANE_BREAKPOINT } from "../src/lib/whatsapp.js";
import { COMPACT_HEIGHT } from "../src/lib/compact-shell.js";
import { SP } from "../src/lib/constants.js";

const code = (f) => stripComments(readFileSync(new URL("../src/" + f, import.meta.url), "utf8")).join("\n");
const view = { w: 1400, h: 900 };
const box = { x: 200, y: 100, w: 1000, h: 700 };
const right = (b) => b.x + b.w, bottom = (b) => b.y + b.h;

describe("an edge moves alone", () => {
  it.each(PANEL_EDGES)("%s: the edges not held stay where they are", (edge) => {
    for (const [dx, dy] of [[30, 20], [-30, -20], [5000, 5000], [-5000, -5000]]) {
      const b = resizeBox(box, edge, dx, dy, view);
      if (!edge.includes("w")) expect(b.x).toBe(box.x);
      if (!edge.includes("e")) expect(right(b)).toBe(right(box));
      if (!edge.includes("n")) expect(b.y).toBe(box.y);
      if (!edge.includes("s")) expect(bottom(b)).toBe(bottom(box));
      expect(b.w).toBeGreaterThanOrEqual(PANEL_MIN_W);
      expect(b.h).toBeGreaterThanOrEqual(PANEL_MIN_H);
      expect(b.x).toBeGreaterThanOrEqual(MX);
      expect(b.y).toBeGreaterThanOrEqual(M);
      expect(right(b)).toBeLessThanOrEqual(view.w - MX);
      expect(bottom(b)).toBeLessThanOrEqual(view.h - M);
    }
  });
  it("the one held follows the pointer", () => {
    expect(resizeBox(box, "se", 40, -60, view)).toEqual({ x: 200, y: 100, w: 1040, h: 640 });
    expect(resizeBox(box, "nw", -50, 25, view)).toEqual({ x: 150, y: 125, w: 1050, h: 675 });
  });
  it("a screen smaller than the smallest window never makes it jump", () => {
    const small = { x: 16, y: 8, w: 700, h: 300 };
    expect(resizeBox(small, "s", 0, 0, { w: 732, h: 316 })).toEqual(small);
    expect(resizeBox(small, "n", 0, 0, { w: 732, h: 316 })).toEqual(small);
  });
  // On the tablet the normal size stands at 16, 8 and fills the rest (measured).
  it("the normal size, sized for the first time, moves nothing it was not asked to", () => {
    const tablet = { w: 998, h: 507 }, normal = { x: 16, y: 8, w: 966, h: 491 };
    expect(fitBox(normal, tablet)).toEqual(normal);
    expect(fitBox(resizeBox(normal, "s", 0, -40, tablet), tablet)).toEqual({ ...normal, h: 451 });
    expect(code("components/atoms.jsx"), "the panel's own space").toContain("const scrimPad = mob ? 0 : SP.gutter;");
    expect(SP.gutter).toBe(MX);
  });
  it("no edge ends where Android's Back begins", () => {
    expect(MX).toBeGreaterThan(13);
    for (const dx of [-9999, 9999]) {
      const b = moveBox({ ...box, w: 500 }, dx, 0, view);
      expect(Math.min(b.x, view.w - right(b))).toBe(MX);
    }
  });
});

describe("moving, and another screen", () => {
  it("keeps the size and stays on the screen", () => {
    expect(moveBox(box, 40, -30, view)).toEqual({ ...box, x: 240, y: 70 });
    expect(moveBox(box, -9999, 9999, view)).toEqual({ ...box, x: MX, y: view.h - M - box.h });
  });
  it("fits a smaller screen, and is itself again on the bigger one", () => {
    const b = fitBox(box, { w: 998, h: 507 });
    expect(b).toEqual({ x: MX, y: M, w: 966, h: 491 });
    expect(fitBox(box, view)).toEqual(box);
  });
  it("says when nothing changed", () => {
    expect(sameBox(box, { ...box })).toBe(true);
    expect(sameBox(box, { ...box, w: 1001 })).toBe(false);
    expect(sameBox(box, null)).toBe(false);
  });
});

describe("what a window of this size has room for", () => {
  it("both panes, then one at a time, then a phone's folds", () => {
    expect(panelFit(1200, 800, true)).toBe("two");
    expect(panelFit(720, 800, true)).toBe("two narrow");
    expect(panelFit(719, 800, true)).toBe("");
    expect(panelFit(380, 420, true)).toBe("compact narrow");
    expect(panelFit(1000, 500, true)).toBe("two compact low");
  });
  it("a screen that shows one pane shows one at any size of window", () => {
    expect(panelFit(860, 800, false)).toBe("");
  });
  // The normal size has its own rule (the screen's), and picking an edge up must not
  // change what is on screen. These are the two rules at the sizes where they meet.
  it("agrees with the normal size it is dragged from", () => {
    expect(panelFit(INBOX_TWO_PANE_BREAKPOINT - 32, 800, true)).toBe("two");
    expect(panelFit(1000, INBOX_COMPACT_HEIGHT * 0.9, true)).toBe("two");
    expect(panelFit(1000, (INBOX_COMPACT_HEIGHT - 1) * 0.9, true)).toBe("two compact");
    expect(panelFit(1000, COMPACT_HEIGHT - 2 * M, true)).toBe("two compact");
    expect(panelFit(1000, COMPACT_HEIGHT - 1 - 2 * M, true)).toBe("two compact low");
  });
});

describe("this device's copy", () => {
  it("reads what was written, and nothing it cannot read", () => {
    expect(readPanel(JSON.stringify({ ...box, on: true }))).toEqual({ ...box, on: true });
    expect(readPanel(JSON.stringify(box)).on).toBe(false);
    for (const raw of [null, "", "x", "null", "[]", '{"x":1}', '{"x":0,"y":0,"w":0,"h":5}', '{"x":"0","y":0,"w":5,"h":5}']) expect(readPanel(raw)).toBe(null);
  });
});

describe("the frame", () => {
  const Frame = code("components/PanelFrame.jsx");
  const Inbox = code("components/whatsapp/InboxPanel.jsx");
  const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
  it("tears down before it saves, and a lost capture ends the drag", () => {
    expect(Frame).toMatch(/grab\.current = null;\s*setDrag\(null\);\s*if \(g\.last\) frame\.onBox\(g\.last\);/);
    expect(Frame).toContain("onLostPointerCapture={lost}");
    expect(Frame).toContain('if (e.pointerType === "mouse" && e.buttons === 0) { end(); return; }');
  });
  // The start of a swap is played by the next change of place. With no swap to follow it
  // that was the first drag, and the edge ran 80ms behind the finger.
  it("a double press with no size to go to leaves nothing for the next drag to play", () => {
    expect(Frame).toMatch(/function swap\(pressed\) \{\s*if \(!frame\.onSwap\) return;\s*from\.current = /);
    expect(Inbox).toContain("onSwap: box ? () => keepBox({ ...box, on: !box.on }) : null,");
  });
  // An iPhone on its side is 874 wide: it had the grips, and a window of its own size.
  it("a phone has nothing to hold, upright or on its side", () => {
    expect(Frame).toContain("const free = !!frame && !mob;");
    expect(Inbox).toContain("const sizable = winW >= 600 && !isPhoneScreen(window.screen);");
    expect(Inbox).toContain("const frame = !sizable ? null : {");
    expect(Inbox).toContain("sizable ? BAR_HELD : null");
    expect(Inbox).toContain("const own = box && box.on && sizable ? fitBox(");
    expect(Inbox).toContain("const barTitle = !sizable ? undefined");
  });
  it("every edge has its grip, wider under a finger", () => {
    for (const e of PANEL_EDGES) expect(css).toContain(".mgt-panel-grip-" + e);
    expect(css).toMatch(/@media \(any-pointer: coarse\) \{ \.mgt-panel-grip \{ --out: 16px/);
  });
  it("the conversation keeps its place in the tree across one pane and two", () => {
    expect(Inbox).toMatch(/\{twoPane \|\| activeKey \? <div key="view"[^\n]*\{viewEl\}<\/div> : null\}/);
    expect(Inbox.match(/\{viewEl\}/g)).toHaveLength(1);
  });
});
