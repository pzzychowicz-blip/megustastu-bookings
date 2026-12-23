// tests/keyboard-ground.test.js — v19.1.0 (/code-review)
//
// An iPhone's keyboard takes its room from the page (iOS 27), and round the bar over its
// keys <body> shows. In the page's own colour it was a band between a window's buttons and
// the keys, so <body> takes the colour of the phone surface on top (index.css, by its
// `data-ground`). Two places name each colour, and this holds them together.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (...p) => readFileSync(join(SRC, ...p), "utf8");
const code = (...p) => stripComments(read(...p)).join("\n");
const css = read("index.css");
const rules = [...css.matchAll(/^body:has\(\[data-ground="(\w+)"\]\) \{ background: var\((--[\w-]+)\); \}$/gm)].map((m) => [m[1], m[2]]);

const block = (open) => css.slice(css.indexOf("\n" + open) + 1).split("\n}")[0];
const token = (name, src) => {
  const m = src.match(new RegExp("\\n\\s*" + name + ": ([^;]+);"));
  return m ? m[1].trim() : null;
};
const rgba = (v) => {
  const hex = /^#([0-9a-f]{6})$/i.exec(v);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1);
  const n = v.match(/[\d.]+/g).map(Number);
  return n.length === 3 ? n.concat(1) : n;
};
const over = (top, under) => under.slice(0, 3).map((c, i) => top[3] * top[i] + (1 - top[3]) * c).concat(1);

describe("what stands round an iPhone's keyboard bar", () => {
  it("has a rule for every phone surface, the topmost one last", () => {
    // The lock covers a form that is still open, and a dialog stands over the inbox.
    expect(rules).toEqual([["inbox", "--wa-reply-ground"], ["window", "--bg-sheet-mobile"], ["lock", "--bg-app"]]);
  });

  it("is named by the surface that is painted with it", () => {
    const atoms = code("components", "atoms.jsx");
    expect(atoms).toMatch(/className="mgt-sheet-edge" data-ground="window"/);
    expect(atoms.match(/\{sheetEdge\("var\(--bg-sheet-mobile\)"\)\}/g)).toHaveLength(2);
    // The panel's only on a phone: on a tablet its card is not the page's lower edge.
    expect(atoms).toContain('cardProps={mob ? { ...dialogProps, "data-ground": "inbox" } : dialogProps}');
    const cover = code("components", "LockCover.jsx");
    expect(cover).toContain('data-ground="lock"');
    expect(cover).toContain('background: "var(--bg-app)"');
  });

  it("is the reply bar's colour as it is drawn, in both themes", () => {
    // The bar is two washes over the panel, and <body> has to be solid.
    expect(code("components", "whatsapp", "ReplyComposer.jsx")).toContain('padding: "10px 12px", background: "var(--wa-list-bg)"');
    expect(code("components", "whatsapp", "ConversationView.jsx")).toContain('height: "100%", minWidth: 0, background: "var(--wa-list-bg)"');
    for (const theme of [":root {", '[data-theme="dark"] {']) {
      const src = block(theme);
      const get = (name) => rgba(token(name, src));
      const wash = get("--wa-list-bg");
      const drawn = over(wash, over(wash, over(get("--wa-panel-bg"), get("--bg-app"))));
      const ground = get("--wa-reply-ground");
      expect(ground[3], theme).toBe(1);
      ground.slice(0, 3).forEach((c, i) => expect(Math.abs(c - drawn[i]), theme + " " + drawn.map(Math.round)).toBeLessThanOrEqual(2));
    }
  });
});
