// tests/row-press.test.js
//
// v18.4.0 (Patryk): a button that is a wide ROW answers a press with the tint
// and takes neither the hover lift nor the press dip. Both are proportions of
// the element, so on a row they move its text by tens of pixels (DESIGN.md,
// Press feedback). Each row below is read out of its source, because nothing
// else can see this: check:style accepts any tag marked @no-lift.

import { readFileSync, readdirSync } from "node:fs";
import { describe, it, expect } from "vitest";
import { stripComments } from "../scripts/strip-comments.mjs";

function raw(rel) { return readFileSync(new URL("../" + rel, import.meta.url), "utf8"); }
// Comments out first: several of these tags carry a note about the rule.
function read(rel) { return stripComments(raw(rel)).join("\n"); }

// The opening tag that contains `marker`, from its "<button" to its ">".
function tagWith(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const start = src.lastIndexOf("<button", at);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0 && src[i - 1] !== "=") return src.slice(start, i + 1);
  }
  return null;
}

const ROWS = [
  // file, a piece of CODE only that row's tag holds, what it is
  ["src/components/atoms.jsx", 'width: "calc(100% + 20px)"', "every Collapsible header"],
  ["src/components/SearchPanel.jsx", "onClick={function () { onPick(b); }}", "a Find a booking result"],
  ["src/components/WeekView.jsx", "onClick={function(){ onPick(r.date); }}", "a day in the More popover"],
  ["src/components/PlanView.jsx", "skipExit(); onPick(b);", "a booking in the Plan popover"],
  ["src/components/AdminSettings.jsx", "onClick={function () { onSelect(id); }}", "a person in the Admin tab"],
  ["src/components/ActivityLogModal.jsx", "onOpenCustomer(goneName);", "a booking in the Activity log"],
];

describe("a wide row tints on press and takes no scale", () => {
  for (const [file, marker, what] of ROWS) {
    it(what + " (" + file + ")", () => {
      const tag = tagWith(read(file), marker);
      expect(tag, "the row's tag").not.toBeNull();
      expect(tag).toMatch(/className="mgt-ac-row mgt-nopress"/);
      expect(tag).not.toMatch(/mgt-hover-scale/);
      // The tint is `background-color` on the class; an inline `background`
      // beats it and the row would answer nothing (`background: undefined`
      // clears mkBtn's own and sets none).
      expect(tag.replace(/background: undefined/g, "")).not.toMatch(/[^-]background:/);
      expect(tag).toMatch(/"--row-bg":/);
      expect(tag).toMatch(/"--row-bg-hover":/);
    });
  }

  // v19.3.2 (Patryk): the whole strip is the toggle, and one button says so.
  it("the Summary strip toggles once, whatever part of it is pressed", () => {
    const src = read("src/components/Summary.jsx");
    expect(src.match(/onClick=\{onToggle\}/g), "one handler: a second one on the button would toggle twice").toHaveLength(1);
    const strip = src.slice(src.indexOf('className="mgt-ac-row"\n'), src.indexOf("onClick={onToggle}") + 20);
    expect(strip.length, "the handler is on the tinted strip").toBeLessThan(400);
    const tag = tagWith(src, "aria-expanded={open}");
    expect(tag).not.toBeNull();
    expect(tag).not.toMatch(/onClick/);
    expect(tag).toMatch(/aria-label=\{\(open \? "Hide" : "Details"\) \+ /);
  });

  it("the press rules still honour the opt-out", () => {
    const css = raw("src/index.css");
    expect(css).toMatch(/button:active:not\(:disabled\):not\(\.mgt-nopress\)/);
    expect(css).toMatch(/\.mgt-ac-row:active:not\(:disabled\)\s*\{\s*background-color/);
  });
});

describe("a Collapsible's count and subtitle ease with its body", () => {
  const atoms = read("src/components/atoms.jsx");
  it("each sits in a Reveal, and neither is mounted bare on `open`", () => {
    expect(atoms).toMatch(/<Reveal horizontal show=\{!open\}><span[^>]*>\{summary\}<\/span><\/Reveal>/);
    expect(atoms).toMatch(/<Reveal show=\{open\}><div[^>]*>\{subtitle\}<\/div><\/Reveal>/);
    expect(atoms).not.toMatch(/\{!open && summary \?/);
    expect(atoms).not.toMatch(/\{open && subtitle \?/);
  });
});

// v19.3.2 (Patryk): one press for every button, and one for every row.
describe("one press everywhere", () => {
  const css = raw("src/index.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const bodyOf = (head) => {
    const at = css.indexOf(head);
    expect(at, head).toBeGreaterThan(-1);
    return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  };

  it("every button dips and dims, and so does a link drawn as one", () => {
    const rule = bodyOf("button:active:not(:disabled):not(.mgt-nopress),\na.mgt-press:active,");
    expect(rule).toContain("transform: scale(0.96)");
    expect(rule).toContain("filter: brightness(0.86)");
    expect(bodyOf('button, [role="button"]:not(.mgt-glyph) {')).toMatch(/transform var\(--t-tap\)[\s\S]*filter var\(--t-tap\)/);
  });

  it("a row's own press is past its hover, sinks, and stands down for a control inside it", () => {
    const head = ".mgt-ac-row:active:not(:disabled):not(:has(";
    const at = css.indexOf(head);
    expect(css.slice(at, css.indexOf("{", at))).toMatch(/button, a, input/);
    const rule = bodyOf(head);
    expect(rule).toMatch(/color-mix\(in srgb, var\(--row-bg-hover[^;]*var\(--press-ink\) var\(--press-mix\)\)/);
    expect(rule).toContain("transform: translateY(1.5px)");
    expect(rule).not.toMatch(/scale/);
  });

  it("a card that draws a shadow and is a row lets it go down with the press", () => {
    for (const f of ["Summary", "ListView", "whatsapp/ConversationRow"]) {
      expect(read("src/components/" + f + ".jsx"), f).toMatch(/var\(--row-lift, var\(--shadow-(soft|card)\)\)/);
    }
  });

  // An inline `transition` replaces the stylesheet's, so what it leaves out snaps.
  it("a button that states its own transition eases both halves of the press", () => {
    const files = readdirSync(new URL("../src", import.meta.url), { recursive: true }).map(String).filter((f) => f.endsWith(".jsx"));
    const short = [];
    let seen = 0;
    for (const f of files) {
      const src = read("src/" + f);
      for (let at = src.indexOf("<button"); at >= 0; at = src.indexOf("<button", at + 1)) {
        const tag = tagWith(src, src.slice(at, at + 400)) || "";
        const own = tag.match(/[{\s,]transition: ("[^\n]*)/);
        if (!own) continue;
        seen++;
        if (/pointerEvents|"right " \+ M\.shift/.test(own[1])) continue;   // the Assign handle: HandleFace answers for it
        if (!/transform/.test(own[1]) || !/filter/.test(own[1])) short.push(f + ": " + own[1].slice(0, 90));
      }
    }
    expect(seen, "found none: the reader is broken").toBeGreaterThan(3);
    expect(short).toEqual([]);
    expect(read("src/components/atoms.jsx")).toMatch(/export function segStyle[\s\S]{0,700}filter " \+ M\.tap/);
  });

  it("a dragged block keeps its status colour", () => {
    expect(read("src/components/TimelineBlock.jsx")).toMatch(/zIndex: 30, opacity: 0\.85, filter: "none"/);
  });
});
