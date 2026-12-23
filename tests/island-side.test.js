// tests/island-side.test.js — v19.1.0 (/code-review): on an iPhone on its side the island
// covered the left edge of the app: the table numbers, the notices' marks, the first
// chip. iOS gives both sides the same inset, so the side without an island takes it back.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { islandSide, watchIsland } from "../src/lib/island-side.js";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";

const code = (f) => stripComments(readFileSync(f, "utf8")).join("\n");

// An iPhone, and anything else: `standalone` in navigator is iOS's alone.
function page(orientation, ios = true) {
  const heard = {};
  const attrs = {};
  return {
    orientation, attrs, heard,
    navigator: ios ? { standalone: true } : {},
    document: { documentElement: { setAttribute: (k, v) => { attrs[k] = v; } } },
    addEventListener: (name, fn) => { heard[name] = fn; },
  };
}

describe("the island's side", () => {
  it("is the side the phone's top points to, and none upright", () => {
    expect([90, -90, 0, 180, undefined].map((o) => islandSide(page(o)))).toEqual(["left", "right", "", "", ""]);
  });
  it("is asked of iOS alone: elsewhere a side with nothing in it has no inset to take back", () => {
    expect([90, -90].map((o) => islandSide(page(o, false)))).toEqual(["", ""]);
  });
  it("is marked before the first render, and again when the phone is turned", () => {
    const win = page(90);
    watchIsland(win);
    expect(win.attrs).toEqual({ "data-island": "left" });
    // Straight from one side to the other: iOS sends this and no `resize`.
    win.orientation = -90;
    win.heard.orientationchange();
    expect(win.attrs).toEqual({ "data-island": "right" });
    const main = code("src/main.jsx");
    expect(main.indexOf("watchIsland(window)")).toBeGreaterThan(-1);
    expect(main.indexOf("watchIsland(window)")).toBeLessThan(main.indexOf(".render("));
  });
  it("and only the island's side keeps its room", () => {
    const css = readFileSync("src/index.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).toMatch(/:root\[data-island="left"\]\s*\{\s*--side-r: 0px;\s*\}/);
    expect(css).toMatch(/:root\[data-island="right"\]\s*\{\s*--side-l: 0px;\s*\}/);
  });
});

describe("whatever keeps clear at the sides", () => {
  const files = readdirSync("src", { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f));
  it("asks the page's two variables, never iOS's inset", () => {
    expect(files.filter((f) => /safe-area-inset-(left|right)/.test(code(join("src", f))))).toEqual([]);
  });
  it("is the shell in both its small layouts, and every kind of window", () => {
    const app = appCode();
    expect(app).toContain('compact?"12px max(16px, var(--side-r)) 0 max(16px, var(--side-l))"');
    expect(app).toContain('"12px max(12px, var(--side-r)) calc(12px + env(safe-area-inset-bottom)) max(12px, var(--side-l))"');
    // The phone's sheet with and without a footer (head, body, foot, whole), the inbox and the card.
    const atoms = code("src/components/atoms.jsx");
    expect(atoms.match(/var\(--side-l\)/g)).toHaveLength(6);
    expect(atoms.match(/var\(--side-r\)/g)).toHaveLength(6);
  });
});
