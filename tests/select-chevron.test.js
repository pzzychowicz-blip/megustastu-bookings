// tests/select-chevron.test.js — v19.0.0: every droplist draws the app's own chevron at
// one inset. A browser's arrow ignores `paddingRight` in some engines (Chrome on the
// Mac), so it sat on the pill's border. Read from the source: the suite has no DOM.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { mkInp, mkSel, SEL_CHEVRON_INSET } from "../src/components/atoms.jsx";
import { IC } from "../src/lib/constants.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const src = (rel) => readFileSync(new URL("../src/" + rel, import.meta.url), "utf8");
const CSS = src("index.css");
const files = [];
(function walk(dir) {
  readdirSync(new URL("../src/" + dir, import.meta.url), { withFileTypes: true }).forEach(function (e) {
    if (e.isDirectory()) walk(dir + e.name + "/");
    else if (e.name.endsWith(".jsx")) files.push(dir + e.name);
  });
})("");

// The token's value inside the block `selector` opens.
function block(selector) {
  const i = CSS.indexOf("\n" + selector + " {");
  return CSS.slice(i, CSS.indexOf("\n}", i));
}
const tokenOf = (body, name) => body.match(new RegExp("\\n\\s*" + name + ":\\s*([^\\n]+?);"))[1];

describe("the select's chevron", () => {
  it.each([[":root"], ['[data-theme="dark"]']])("is --text-muted in %s, because an image cannot read it", (sel) => {
    const body = block(sel);
    const ink = tokenOf(body, "--text-muted");
    expect(ink).toMatch(/^#[0-9a-f]{6}$/);
    expect(tokenOf(body, "--select-chevron")).toContain("stroke='%23" + ink.slice(1) + "'");
  });
  it("is the same drawing in both themes: ChevronDownIcon's, at a small icon's stroke", () => {
    [":root", '[data-theme="dark"]'].forEach(function (sel) {
      const v = tokenOf(block(sel), "--select-chevron");
      // Icons.jsx turns "M9 5l7 7-7 7" by 90 degrees about the middle.
      expect(v).toContain("d='M5 9l7 7 7-7'");
      expect(v).toContain("stroke-width='2.2'");
    });
    expect(src("components/Icons.jsx")).toContain('<path d="M9 5l7 7-7 7" />');
  });
  it("mkSel takes the browser's arrow away and leaves the chevron its room", () => {
    const s = mkSel();
    expect(s.appearance).toBe("none");
    expect(s.background).toBe("var(--select-chevron) no-repeat right " + SEL_CHEVRON_INSET + "px center / " + IC.inline + "px, " + mkInp().background);
    expect(s.paddingRight).toBeGreaterThanOrEqual(SEL_CHEVRON_INSET + IC.inline + 4);
  });
});

describe("every droplist takes it", () => {
  it("each <select> is styled by mkSel or Layout's small SEL_INP, and nothing paints over it", () => {
    let n = 0;
    files.forEach(function (f) {
      const code = stripComments(src(f)).join("\n");
      let i = -1;
      while ((i = code.indexOf("<select", i + 1)) >= 0) {
        // The opening tag: up to its first <option> or a child expression.
        const tag = code.slice(i, code.indexOf("<option", i));
        const style = tag.match(/style=\{(mkSel\(\)|\{ \.\.\.mkSel\(\), [^}]*\}|[A-Z_]+)\}/);
        expect(style, f + ": " + tag.slice(0, 120)).toBeTruthy();
        // A named style is mkSel with a layout of its own, or SEL_INP.
        const name = /^[A-Z_]+$/.test(style[1]) && style[1] !== "SEL_INP" ? style[1] : null;
        const made = name ? (code.match(new RegExp("const " + name + " = (\\{ \\.\\.\\.mkSel\\(\\), [^}]*\\});")) || [])[1] : style[1];
        expect(made, f + ": " + style[1]).toBeTruthy();
        expect(made, f).not.toMatch(/background|padding|appearance/);
        n++;
      }
    });
    expect(n).toBeGreaterThan(14);
  });
  it("SEL_INP draws the same chevron", () => {
    const code = src("components/LayoutSettings.jsx");
    const inp = code.slice(code.indexOf("const SEL_INP = {"), code.indexOf("};", code.indexOf("const SEL_INP = {")));
    expect(inp).toContain('appearance: "none", background: "var(--select-chevron) no-repeat right 8px center / 12px, var(--bg-input)"');
    expect(inp).toContain("paddingRight: 24");
  });
  it.each([["CountryPicker"], ["TimeZonePicker"]])("%s, which draws the icon itself, puts it at the same inset", (name) => {
    expect(src("components/" + name + ".jsx")).toContain("paddingRight: SEL_CHEVRON_INSET");
  });
});
