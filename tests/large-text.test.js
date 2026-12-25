// tests/large-text.test.js
// v18.14.0 (H2): Larger text. What it looks like is in REFACTOR_LOG, because that
// takes a browser. This holds what fails silently: a reader that still has the
// normal size, which draws a block that does not fit its row and no error.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { timelineCode } from "./timeline-source.js";
import { T, T_PX, T_PX_LARGE } from "../src/lib/constants.js";
import { stepPx } from "../src/lib/large-text.js";
import { TL_LARGE } from "../src/lib/timeline-look.js";

const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
const code = (f) => stripComments(read(f)).join("\n");
const Timeline = timelineCode();
const allCode = () => readdirSync(new URL("../src/", import.meta.url), { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f)).sort().map((f) => [f, code(f)]);

describe("one geometry, and nothing on the grid reads around it", () => {
  it("ROW_H is read once, by the normal set", () => {
    expect(Timeline.match(/\bROW_H\b/g).length).toBe(2);   // the import, and TL_NORMAL
    expect(Timeline).toMatch(/const TL_NORMAL = \{\s*rowH: ROW_H,/);
  });
  it("no text on the grid names a size outside the two sets and the hour pill's default", () => {
    const body = Timeline.slice(Timeline.indexOf("const TL_LARGE"));
    const rest = body.slice(body.indexOf("};") + 2);
    expect(rest).not.toMatch(/fontSize: T\.(micro|small|body|lead)/);
  });
  it("the widths are read through it", () => {
    const after = Timeline.slice(Timeline.indexOf("const TL_LARGE"));
    const rest = after.slice(after.indexOf("};") + 2);
    expect(rest).not.toMatch(/\b(CHIP_PX|RING_PX|FREE_PX|NAME_MIN_PX|LINE_TWO_PX)\b/);
  });
  it("every block, ghost and blocked bar is handed it", () => {
    expect(Timeline.match(/<TimelineBlock /g).length).toBe(Timeline.match(/<TimelineBlock sz=\{sz\}/g).length);
    expect(Timeline).toMatch(/<WaitGhost\s+sz=\{sz\}/);
    expect(Timeline).toMatch(/<BlockBar key=\{"blk" \+ i\} bl=\{bl\} totalMins=\{totalMins\} sz=\{sz\} \/>/);
  });
  it("is one comparison of a scalar, so the view's memo holds", () => {
    expect(Timeline).toMatch(/const textSz = largeText \? TL_LARGE : TL_NORMAL;/);
    // v19.1.0: Fit height changes the row and nothing else of it.
    expect(Timeline).toMatch(/const sz = sizedTo\(textSz, rowH\);/);
    expect(Timeline).toMatch(/\{ \.\.\.textSz, rowH: rowH, short: rowH < textSz\.twoLineRow \}/);
    expect(appCode()).toMatch(/largeText=\{largeText\}/);
  });
  it("the row's height eases both ways, on every part of the row", () => {
    expect(Timeline).toMatch(/const TL_MOVE = [^\n]*", height " \+ M\.shift/);
    expect(Timeline).toMatch(/const TL_SETTLE = [^\n]*", height " \+ M\.shift/);
    expect(Timeline.match(/transition: "height " \+ M\.shift/g).length).toBeGreaterThanOrEqual(4);
  });
  it("the ring grows with its digits, and the name's row still ignores it", () => {
    expect(Timeline).toMatch(/ring: 22, ringStyle: \{ width: 22, height: 22, fontSize: T_PX\.body \}/);
    expect(Timeline).toMatch(/height: sz\.ring, marginBottom: 2/);
    // 22 less the name's 17 at T.lead is the same 5px as 18 less 13, so one margin
    // holds both sizes. Change either size and this is what must change with it.
    expect(Timeline).toMatch(/marginBlock: -2\.5/);
  });
  it("the print sheet keeps its own geometry", () => {
    const sheet = code("components/TimelineSheet.jsx");
    expect(sheet).not.toMatch(/largeText/);
    expect(sheet).toMatch(/const ROW_H = 26;/);
  });
});

describe("it is this device's, not the account's", () => {
  const hook = code("hooks/useShellPrefs.js");

  it("stores only the non-default value", () => {
    expect(hook).toMatch(/const LARGE_TEXT_KEY="mgt-tl-largetext";/);
    expect(hook).toMatch(/if\(next\) localStorage\.setItem\(LARGE_TEXT_KEY,"1"\); else localStorage\.removeItem\(LARGE_TEXT_KEY\);/);
  });
  it("never reaches the database, so nothing is added to what is stored", () => {
    const toggle = hook.slice(hook.indexOf("function onToggleLargeText"), hook.indexOf("const [appWidth"));
    expect(toggle).not.toMatch(/saveUserPrefs/);
  });
  // v19.3.0 (#10): it stood in the Timeline's group while it was the Timeline's alone.
  it("has one switch, beside the theme and out of the Timeline group", () => {
    const settings = code("components/Settings.jsx");
    expect(settings.match(/<Toggle label="Larger text" description="[^"]+" on=\{largeText\} onClick=\{onToggleLargeText\} \/>/g)).toHaveLength(1);
    const at = (s) => { const i = settings.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
    expect(at('label="Larger text"')).toBeGreaterThan(at('label="Dark mode"'));
    expect(at('label="Larger text"')).toBeLessThan(at('label="Fit width"'));
  });
});

// v19.3.0 (#10): the scale is CSS variables, and the numbers beside it are for canvases.
describe("the type scale and its numbers say the same", () => {
  const css = read("index.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const sizes = (body) => Object.fromEntries([...body.matchAll(/--fs-(\w+):\s*(\d+)px/g)].map((m) => [m[1], Number(m[2])]));
  it("at rest", () => {
    expect(sizes(css.match(/:root \{[^}]*--fs-micro[^}]*\}/)[0])).toEqual(T_PX);
    Object.keys(T).forEach((k) => { expect(T[k]).toBe("var(--fs-" + k + ")"); expect(stepPx(T[k])).toBe(T_PX[k]); });
  });
  it("and at Larger text, inside a surface that asks for it alone", () => {
    const large = css.match(/:root\[data-text="large"\] \.mgt-larger \{[^}]*\}/)[0];
    expect({ ...T_PX, ...sizes(large) }).toEqual(T_PX_LARGE);
    Object.keys(T).forEach((k) => expect(stepPx(T[k], true)).toBe(T_PX_LARGE[k]));
  });
});

// v19.3.0 (#10, Patryk): beyond the Timeline. A surface nobody wrapped stays small, and a width
// measured at the small sizes puts a gap or a wrap where there was none: neither throws.
describe("what Larger text reaches", () => {
  const App = appCode();
  const Atoms = code("components/atoms.jsx");

  it("is a wrapper no layout sees", () => {
    const wrapper = code("components/LargerText.jsx");
    expect(wrapper).toContain('const NO_BOX = { display: "contents" };');
    expect(wrapper).toContain('<div className="mgt-larger" style={NO_BOX}>{children}</div>');
  });
  it("every window and popup, but Settings and the inbox", () => {
    expect(Atoms).toContain("{plainText ? el : <LargerText>{el}</LargerText>}");
    expect(Atoms).toContain("covered = false, waiting = null, plainText = false })");
    // The inbox is the panel, whose branch returns before the wrapper is asked.
    const panel = Atoms.slice(Atoms.indexOf("  if (panel) {"), Atoms.indexOf("  if (mob) {", Atoms.indexOf("  if (panel) {")));
    expect(panel).toContain("<PanelFrame");
    expect(panel).not.toMatch(/\bwrap\(|LargerText/);
    const plain = allCode().filter(([, s]) => /<Overlay [^>]*\bplainText\b/.test(s)).map(([f]) => f);
    expect(plain, "a window that keeps its size is a decision: DESIGN.md, Larger text").toEqual(["App.jsx"]);
    expect(App.match(/<Overlay plainText [^>]*onClose=\{requestCloseSettings\}/g)).toHaveLength(1);
    const popup = Atoms.slice(Atoms.indexOf("export function PopupShell("));
    expect(popup.slice(0, popup.indexOf("document.body"))).toContain('" mgt-larger"}');
  });
  it("and the page: the List, the notices, the messages, the opened Summary, an empty day", () => {
    for (const s of ["<LargerText><ListView", "<LargerText><NotificationStrip", "<LargerText><StatusToasts", "<LargerText><RefusalToast"]) expect(App.split(s), s).toHaveLength(2);
    expect(App.match(/<LargerText>/g), "one more is a decision: DESIGN.md, Larger text").toHaveLength(4);
    expect(App).toContain('<div ref={setSummaryBodySlot} className="mgt-larger"');
    expect(code("components/EmptyDay.jsx")).toContain("<LargerText><div");
  });
  it("App says it once, round everything it draws", () => {
    expect(App.match(/<LargeText\.Provider value=\{largeText\}>/g)).toHaveLength(1);
    expect(App).toMatch(/return \(\s*<LargeText\.Provider value=\{largeText\}><div\s+ref=\{shellRef\}/);
  });
  it("text measured on a canvas is measured at the size it is drawn at", () => {
    const calls = allCode().flatMap(([f, s]) => (s.match(/stepPx\([^)]*\)/g) || []).map((c) => f + " " + c)).filter((c) => !c.startsWith("lib/large-text.js"));
    expect(calls.sort()).toEqual([
      "components/ListView.jsx stepPx(NAME_FONT.fontSize)",       // T.title: the one step that does not grow
      "components/SearchPanel.jsx stepPx(font.fontSize, large)",
      "components/Summary.jsx stepPx(f.fontSize, large)",
    ]);
    expect(T_PX_LARGE.title).toBe(T_PX.title);
  });
  it("the ring is one size on a block and off it", () => {
    expect(Atoms).toContain("RING_W_LARGE = " + TL_LARGE.ring);
  });
  it("the reserved widths have room for the larger words", () => {
    const num = (f, name) => Number((code(f).match(new RegExp("\\b" + name + " = (\\d+)")) || [])[1]);
    expect(num("components/ParkedDiscard.jsx", "PARKED_ARMED_W_LARGE"), "Confirm — discard is 152.5").toBeGreaterThanOrEqual(153);
    expect(num("components/whatsapp/TemplatesEditor.jsx", "ARMED_W_LARGE"), "Confirm — delete is 155.3").toBeGreaterThanOrEqual(156);
    expect(num("components/whatsapp/TemplatesEditor.jsx", "REST_W_LARGE"), "Delete is 84.7").toBeGreaterThanOrEqual(85);
    expect(num("components/SearchPanel.jsx", "AGAIN_COL_LARGE"), "Book again is 125.8").toBeGreaterThanOrEqual(126);
    expect(Number(code("components/WeekView.jsx").match(/minWidth: large \? (\d+) : 56/)[1]), "30 · today is 61").toBeGreaterThanOrEqual(62);
  });
});
