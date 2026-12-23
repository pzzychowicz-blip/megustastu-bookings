// tests/fold-width.test.js — v19.1.0 (/code-review): what folds by `gridTemplateRows` has
// no `minHeight: 0` on the box inside. While a grid item has one, iOS (27.3, iPhone and
// iPad) does not measure its row again when the width changes, so every open fold kept
// the height its content had before the phone was turned: "Book" stood half cut off in
// the strip, and the other way round a gap stayed under it. No browser here shows it, so
// the rule is read off the source. `overflow: hidden` lets the box fold without the zero.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stripComments } from "../scripts/strip-comments.mjs";

const files = readdirSync("src/components", { recursive: true }).map(String).filter((f) => f.endsWith(".jsx"));
const code = (f) => stripComments(readFileSync(join("src/components", f), "utf8")).join("\n");
const ROWS = /gridTemplateRows:/g;
// The element that folds, and the style of the box inside it.
const FOLD = /<div[^>]*gridTemplateRows:[^>]*>\s*<div style=\{\{([^}]*)\}\}/g;

describe("a fold is as tall as what is in it, at any width", () => {
  it("in every fold written out by hand", () => {
    const boxes = files.flatMap((f) => [...code(f).matchAll(FOLD)].map((m) => [f, m[1]]));
    expect(boxes.map(([f]) => f).sort()).toEqual(["PlanView.jsx", "TimelineView.jsx", "atoms.jsx"]);
    boxes.forEach(([f, style]) => {
      expect(style, f).toContain('overflow: "hidden"');
      expect(style, f).not.toContain("minHeight");
    });
  });
  it("in Reveal, which is every other one", () => {
    const all = files.reduce((n, f) => n + (code(f).match(ROWS) || []).length, 0);
    expect(all, "a new fold is a Reveal, or joins the list above").toBe(4);
    expect(code("atoms.jsx")).toContain(': { overflow: isRevealed ? "visible" : "hidden", minWidth: 0 };');
  });
});
