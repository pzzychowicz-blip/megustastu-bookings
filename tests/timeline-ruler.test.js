// tests/timeline-ruler.test.js
// v18.14.0 (H6): the sticky hour ruler. Live behaviour is in REFACTOR_LOG (it needs
// a browser); this holds the parts of the mechanism that fail silently.

import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { scrollBounds } from "../src/lib/edge-scroll.js";
import { timelineCode } from "./timeline-source.js";
import { barSpan, hourLabelSpot, nowPillSpot, TL_NORMAL, TL_LARGE } from "../src/lib/timeline-look.js";

const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
const code = (f) => stripComments(read(f)).join("\n");

describe("the ruler is one strip, kept over the grid's minute", () => {
  const Timeline = timelineCode();

  it("sticks, and is what a drag's edge scroll looks for", () => {
    expect(Timeline).toMatch(/data-sticky-top="" style=\{\{\s*position: "sticky"/);
  });
  it("at the very top of what scrolls, or under an installed app's strip", () => {
    expect(Timeline).toMatch(/position: "sticky", top: "calc\(var\(--edge-h, 0px\) - " \+ rulerPad \+ "px\)", zIndex: 20,/);
    expect(Timeline).toContain("paddingTop: rulerPad, background");
  });
  it("is painted above the grid and not inside it, whose scroller clips both axes", () => {
    // Mounted once, straight before the row that holds the labels and the scroller.
    expect(Timeline.match(/<TimelineRuler /g)).toHaveLength(1);
    expect(Timeline).toMatch(/<TimelineRuler [^>]*\/>\s*<div ref=\{rowsRef\} style=\{\{ display: "flex" \}\}>\s*\{labelCol\}\s*\{gridCol\}/);
  });
  it("shares the grid's side padding, so one scrollLeft means one minute", () => {
    expect(Timeline).toContain("clipRef={rulerClipRef}");
    expect(Timeline).toMatch(/ref=\{clipRef\} style=\{\{ flex: 1, minWidth: 0, overflow: "hidden", padding: "0 8px" \}\}/);
    expect(Timeline).toMatch(/overflowY: "hidden", padding: "0 8px 8px"/);
  });
  it("is told of every way the grid scrolls", () => {
    const both = String.raw`syncRuler\(scrollRef\.current, rulerClipRef\.current\);`;
    // v18.16.0: the scroll handler's half that the ruler needs is `syncGridScroll`,
    // because a time drag's edge scroll writes scrollLeft from a frame loop and
    // calls it in that frame.
    expect(Timeline).toMatch(new RegExp(String.raw`function syncGridScroll\(\) \{[\s\S]*?` + both + String.raw`\s*\}\s*function onGridScroll\(\) \{\s*syncGridScroll\(\);`));
    expect(Timeline).toMatch(/sc\.scrollLeft = Math\.min\(before \+ next\.step, d\.sxMax\);[\s\S]{0,260}?if \(syncGridScroll\) syncGridScroll\(\);/);
    expect(Timeline).toContain("syncGridScroll={syncGridScroll}");
    expect(Timeline).toMatch(/el\.scrollLeft = fraction \* el\.scrollWidth;\s*syncRuler\(el, rulerClipRef\.current\);/);
    expect(Timeline).toMatch(new RegExp(String.raw`scrollRef\.current\.scrollLeft = scrollPosRef\.current;\s*` + both));
    expect(Timeline).toMatch(new RegExp(String.raw`useLayoutEffect\(\(\) => \{\s*` + both + String.raw`\s*\}, \[gridW, date\]\);`));
  });
});

// v19.3.0 (#8): a label stood at half past its hour, so 13:30 began under "13:00".
describe("an hour's label stands on its line", () => {
  const Ruler = code("components/TimelineRuler.jsx");

  it("centred there, except the first, which would be cut in half at the ruler's edge", () => {
    for (const { nowClear } of [TL_NORMAL, TL_LARGE]) {
      expect(hourLabelSpot(false, nowClear)).toEqual({ transform: "translateX(-50%)", off: 0 });
      const first = hourLabelSpot(true, nowClear);
      const left = Number(/^translateX\((-?\d+)px\)$/.exec(first.transform)[1]);
      expect(left).toBeLessThan(0);
      expect(left, "the clip's own padding is 8px").toBeGreaterThan(-8);
      expect(first.off, "the centre the now-pill is measured from").toBe(left + nowClear / 2);
    }
  });
  it("placed by its own minute, as the line and the now-pill are", () => {
    expect(Ruler).toMatch(/left: \(\(m - OPEN \* 60\) \/ totalMins\) \* 100 \+ "%", transform: spot\.transform,/);
    expect(Ruler).toMatch(/hourLabelSpot\(m === OPEN \* 60, NOW_PILL_CLEAR\)/);
    expect(Ruler).not.toMatch(/\+ 30/);
  });
});

describe("the now-pill", () => {
  it("stands on its minute, and whole inside the ruler at either end of the day", () => {
    for (const { nowClear } of [TL_NORMAL, TL_LARGE]) {
      const at = (share) => nowPillSpot(share, 900, nowClear).x;
      expect([at(0.25), at(0.5)]).toEqual([225, 450]);
      // The pill is no wider than `nowClear`, and the clip has 8px of padding.
      expect(at(0) - nowClear / 2).toBeGreaterThan(-8);
      expect(at(1) + nowClear / 2).toBeLessThan(908);
      expect(at(0.002)).toBe(at(0));
    }
  });
  it("says the same to the browser, in the ruler's real width", () => {
    expect(nowPillSpot(0.25, 900, 38).left).toBe("clamp(13px, 25%, calc(100% - 13px))");
    expect(code("components/TimelineRuler.jsx")).toMatch(/left: pill\.left, transform: "translateX\(-50%\)",/);
  });
});

describe("what the sticking depends on", () => {
  it("no scroller it sticks to carries top padding: Chrome measures from inside it", () => {
    expect(appCode()).not.toMatch(/paddingInline:"4%",paddingBlock/);
    expect(code("components/SplitLayout.jsx")).not.toMatch(/paddingBlock/);
  });
  it("SlideView clips without becoming a scroll container", () => {
    const atoms = code("components/atoms.jsx");
    const slide = atoms.slice(atoms.indexOf("export function SlideView"), atoms.indexOf("useFlip", atoms.indexOf("export function SlideView")));
    expect(slide).toMatch(/overflow: animating \? "clip" : "visible"/);
    expect(slide).not.toMatch(/"hidden"/);
  });
  it("its ground is opaque in both themes: rows pass under it", () => {
    const css = read("index.css");
    const values = [...css.matchAll(/--tl-ruler-bg:\s*([^;]+);/g)].map((m) => m[1]);
    expect(values.length).toBe(2);
    for (const v of values) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
  });
});

// v19.0.0: with Lock navigation off the page itself scrolls, and an installed app
// paints 12px of the page's colour over its top. Half of the hour labels were there.
describe("the installed app's strip", () => {
  const css = read("index.css").replace(/\/\*[^]*?\*\//g, "");

  it("is as tall as what sticks under it is told, and only in an installed app", () => {
    expect(css.match(/--edge-h:\s*[^;]+;/g)).toEqual(["--edge-h: 0px;", "--edge-h: 12px;"]);
    const app = css.slice(css.indexOf("@media (display-mode: standalone)"));
    expect(css.indexOf(":root { --edge-h: 0px; }")).toBeLessThan(css.indexOf("@media (display-mode: standalone)"));
    expect(app).toMatch(/^@media \(display-mode: standalone\) \{\s*:root \{ --edge-h: 12px; \}\s*\.mgt-edge \{[^}]*\bheight: var\(--edge-h\);/);
  });

  it("covers nothing that scrolls inside main, which starts below the header", () => {
    expect(appCode().replace(/\s+/g, " ")).toMatch(/<main id="mgt-main" tabIndex=\{-1\} style=\{shellFixed\?Object\.assign\(\{flex:1,minHeight:0,display:"flex",flexDirection:"column", "--edge-h":"0px"\},[^]*?\):undefined\}>/);
    expect(appCode().match(/"--edge-h"/g)).toHaveLength(1);
  });
});

describe("scrollBounds: the top of the band under a stuck ruler", () => {
  afterEach(() => vi.unstubAllGlobals());
  function scrollerWith(rulerRect) {
    vi.stubGlobal("window", { innerHeight: 570 });
    vi.stubGlobal("document", { querySelector: () => null, body: {}, documentElement: {}, scrollingElement: {} });
    return {
      getBoundingClientRect: () => ({ top: 104, bottom: 570 }),
      querySelector: () => ({ getBoundingClientRect: () => rulerRect }),
    };
  }
  it("starts below it while it is stuck", () => {
    expect(scrollBounds(scrollerWith({ top: 100, bottom: 128 })).top).toBe(128);
  });
  it("ignores it at rest, further down the page", () => {
    expect(scrollBounds(scrollerWith({ top: 162, bottom: 190 })).top).toBe(104);
  });

  // v19.0.0: the page itself scrolling, in an installed app and out of one. The
  // strip is hidden outside it, and a hidden box's bottom is 0.
  function page(strip, rulerRect) {
    const body = { querySelector: () => (rulerRect ? { getBoundingClientRect: () => rulerRect } : null) };
    vi.stubGlobal("window", { innerHeight: 594 });
    vi.stubGlobal("document", {
      body, documentElement: {}, scrollingElement: {},
      querySelector: (sel) => (sel === ".mgt-edge" && strip != null ? { getBoundingClientRect: () => ({ bottom: strip }) } : null),
    });
    return body;
  }
  it("under the strip, a ruler stuck below its top is stuck", () => {
    expect(scrollBounds(page(12, { top: 8, bottom: 36 })).top).toBe(36);
    expect(scrollBounds(page(12, { top: 4, bottom: 36 })).top).toBe(36);
    expect(scrollBounds(page(12, { top: 162, bottom: 190 })).top).toBe(12);
    expect(scrollBounds(page(12, null)).top).toBe(12);
  });
  it("in a browser tab nothing changes", () => {
    expect(scrollBounds(page(0, { top: -4, bottom: 24 })).top).toBe(24);
    expect(scrollBounds(page(0, { top: 162, bottom: 190 })).top).toBe(0);
    expect(scrollBounds(page(null, null)).top).toBe(0);
  });
  it("and the strip is not over a scroller that starts below the header", () => {
    const sc = scrollerWith({ top: 100, bottom: 128 });
    vi.stubGlobal("document", { querySelector: (sel) => (sel === ".mgt-edge" ? { getBoundingClientRect: () => ({ bottom: 400 }) } : null), body: {}, documentElement: {}, scrollingElement: {} });
    expect(scrollBounds(sc).top).toBe(128);
  });
});

describe("a table block's bar ends where the grid ends (v19.3.0)", () => {
  const at = (from, to, more) => barSpan({ from, to, ...more }, 13 * 60, 23 * 60);
  it("whatever it is stored to, or the grid scrolls further than its ruler", () => {
    expect(at("19:00", "23:59")).toEqual({ from: 19 * 60, to: 23 * 60 });
    expect(at("8:00", "25:00")).toEqual({ from: 13 * 60, to: 23 * 60 });
    expect(at("14:00", "16:00")).toEqual({ from: 14 * 60, to: 16 * 60 });
    expect(at("", "", { allDay: true })).toEqual({ from: 13 * 60, to: 23 * 60 });
  });
  it("the shortest bar drawn is taken from before the end", () => {
    expect(barSpan({ from: "22:59", to: "23:59" }, 13 * 60, 23 * 60, 3)).toEqual({ from: 23 * 60 - 3, to: 23 * 60 });
    expect(barSpan({ from: "13:00", to: "13:01" }, 13 * 60, 23 * 60, 3)).toEqual({ from: 13 * 60, to: 13 * 60 + 1 });
  });
  it("and one wholly outside it draws none", () => {
    expect(at("09:00", "12:00")).toBe(null);
    expect(at("23:15", "23:45")).toBe(null);
    expect(at("junk", "23:45")).toBe(null);
  });
  it("the bar asks it", () => {
    expect(timelineCode()).toContain("barSpan(bl, OPEN * 60, GRID_CLOSE * 60, totalMins * 0.005)");
  });
});
