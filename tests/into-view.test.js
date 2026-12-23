// tests/into-view.test.js — v19.0.0 follow-up
//
// What opens under a row, with a field that raises the keyboard, is brought into
// view: Settings' PIN boxes opened under the fold on an iPhone. `nearestScroll` is
// the arithmetic, `intoView` the move (run here against a box and a scroller made of
// plain objects), and the hook and its callers are read from source.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { nearestScroll, intoView } from "../src/lib/into-view.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = (...p) => stripComments(readFileSync(join(ROOT, "src", ...p), "utf8")).join("\n");

describe("nearestScroll", () => {
  it("leaves alone what is already inside", () => {
    expect(nearestScroll({ top: 100, bottom: 200 }, 62, 467)).toBe(0);
    expect(nearestScroll({ top: 62, bottom: 467 }, 62, 467)).toBe(0);
  });
  it("scrolls down by what is under the bottom, and up by what is over the top", () => {
    expect(nearestScroll({ top: 400, bottom: 500 }, 62, 467)).toBe(33);
    expect(nearestScroll({ top: 20, bottom: 120 }, 62, 467)).toBe(-42);
  });
  it("shows the top of what cannot all show", () => {
    // 500 tall in 405: scrolling down by all 133 would take its top off.
    expect(nearestScroll({ top: 100, bottom: 600 }, 62, 467)).toBe(38);
    expect(nearestScroll({ top: 62, bottom: 900 }, 62, 467)).toBe(0);
    expect(nearestScroll({ top: 10, bottom: 900 }, 62, 467)).toBe(-52);
  });
});

describe("intoView, against a scroller", () => {
  const body = { parentElement: null };
  let port, el;
  const rect = (top, bottom) => () => ({ top, bottom });
  beforeEach(() => {
    vi.stubGlobal("document", { body });
    vi.stubGlobal("window", { visualViewport: { height: 796 } });
    vi.stubGlobal("getComputedStyle", (n) => n.css || { overflowY: "visible" });
    port = { css: { overflowY: "scroll", paddingTop: "62px", paddingBottom: "16px" }, parentElement: body, getBoundingClientRect: rect(0, 725), scrollTop: 1810, scrollTo: vi.fn() };
    // The Reveal's clipped box between them is not a scroller.
    const reveal = { css: { overflowY: "hidden" }, parentElement: port };
    el = { parentElement: reveal, getBoundingClientRect: rect(701, 830) };
  });
  afterEach(() => vi.unstubAllGlobals());

  it("moves the scroller, and only by what is hidden", () => {
    // The iPhone before the keyboard: the boxes' 701 to 830 under a body ending at 725.
    intoView(el, true);
    expect(port.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1810 + 830 - (725 - 16), behavior: "smooth" });
  });
  it("counts the keyboard: the scroller's own box, cut to what can be seen", () => {
    port.getBoundingClientRect = rect(0, 483);
    window.visualViewport.height = 554;
    intoView(el, true);
    expect(port.scrollTo.mock.calls[0][0].top).toBe(1810 + 830 - (483 - 16));
    // One that runs past the keyboard stops at what can be seen.
    port.scrollTo.mockClear();
    port.getBoundingClientRect = rect(0, 900);
    intoView(el, true);
    expect(port.scrollTo.mock.calls[0][0].top).toBe(1810 + 830 - (554 - 16));
  });
  it("brings a box back from over the top, clear of the scroller's own padding", () => {
    // An installed iPhone's status bar is that padding.
    el.getBoundingClientRect = rect(-20, 88);
    intoView(el, true);
    expect(port.scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 1810 - 20 - 62, behavior: "smooth" });
  });
  it("jumps where animations are reduced, and stays still where nothing is hidden", () => {
    intoView(el, false);
    expect(port.scrollTo.mock.calls[0][0].behavior).toBe("auto");
    port.scrollTo.mockClear();
    el.getBoundingClientRect = rect(500, 709);
    intoView(el, true);
    el.getBoundingClientRect = rect(500, 709.6);
    intoView(el, true);
    expect(port.scrollTo).not.toHaveBeenCalled();
  });
  it("does nothing with no element or no scroller", () => {
    intoView(null, true);
    intoView({ parentElement: body, getBoundingClientRect: rect(701, 830) }, true);
    expect(port.scrollTo).not.toHaveBeenCalled();
  });
});

describe("useIntoView and its callers", () => {
  const Hook = src("hooks", "useIntoView.js");
  const Pin = src("components", "PinSettings.jsx");

  it("shows the box once its Reveal has opened", () => {
    expect(Hook).toContain('const stop = afterFrame(show, exitHold("reveal"));');
  });
  it("shows it again when the keyboard takes room, never when the room comes back", () => {
    expect(Hook).toContain("if (h < was && el.contains(document.activeElement)) show();");
  });
  it("says it asks for itself, so Overlay leaves the field in it alone on an iPad", () => {
    expect(Hook).toMatch(/if \(!port\) return undefined;\s*el\.setAttribute\(OWN_VIEW_ATTR, ""\);/);
  });
  it("leaves the Android tablet's field to Overlay, which places it", () => {
    expect(Hook).toContain("if (shortViewportOf(window) && !keyboardInsetOf(window).bottom) return;");
    expect(src("components", "atoms.jsx")).toMatch(/if \(!tight \|\| kb\.bottom \|\| !field\) return undefined;/);
  });
  it("both of Settings' boxes ask: a person's PIN, and Add someone", () => {
    expect(Pin.match(/useIntoView\(root\);/g)).toHaveLength(2);
    expect(Pin.match(/<div ref=\{root\} style=\{\{ paddingTop: SP\.base \}\}>/g)).toHaveLength(2);
    ["AddSomeone", "PinBoxes"].forEach((name) => {
      const at = Pin.indexOf("function " + name + "(");
      const body = Pin.slice(at, Pin.indexOf("\n}\n", at));
      expect(body, name).toContain("useIntoView(root);");
    });
  });
  it("a closed person's row comes back, and an opening does not scroll it", () => {
    const at = Pin.indexOf("function PersonRow(");
    const row = Pin.slice(at, Pin.indexOf("\n}\n", at));
    expect(row).toContain("const closed = was.current && !editing;");
    expect(row).toContain("if (!closed) return undefined;");
    expect(row).toContain('intoView(row.current, !reduceMotionOn()); }, exitHold("reveal"));');
    expect(row).toContain("<div ref={row} style=");
  });
});
