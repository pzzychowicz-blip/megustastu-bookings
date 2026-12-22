// v19.1.0: Fit height on the Timeline. The arithmetic (lib/row-fit.js) against rooms
// measured on DEV; how it looks is in REFACTOR_LOG.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { rowFit, isPhoneScreen, FIT_ROW_MAX, FIT_ROW_MIN } from "../src/lib/row-fit.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const code = (f) => stripComments(readFileSync(new URL("../src/" + f, import.meta.url), "utf8")).join("\n");
const ask = (o) => rowFit({ rows: 13, base: 44, min: FIT_ROW_MIN.def, keyH: 66, ...o });

describe("the row's height", () => {
  it("grows where there is room, and stops", () => {
    expect(ask({ room: 685 })).toEqual({ rowH: 47, showKey: true });
    expect(ask({ room: 5000 })).toEqual({ rowH: FIT_ROW_MAX, showKey: true });
  });
  it("folds the legend before it shrinks a row under the text's own height", () => {
    expect(ask({ room: 13 * 44 + 66 })).toEqual({ rowH: 44, showKey: true });
    expect(ask({ room: 13 * 44 + 65 })).toEqual({ rowH: 49, showKey: false });
    expect(ask({ room: 561 })).toEqual({ rowH: 43, showKey: false });
  });
  it("never goes under the smallest row: the Timeline scrolls there", () => {
    expect(ask({ room: 200 })).toEqual({ rowH: 32, showKey: false });
    expect(ask({ room: 200, min: 28 }).rowH).toBe(28);
    expect(ask({ room: -40 }).rowH).toBe(32);
  });
  it("every row fits whenever it is above the smallest", () => {
    for (let room = 13 * 32; room < 1200; room += 7) {
      const f = ask({ room });
      expect(f.rowH * 13 + (f.showKey ? 66 : 0)).toBeLessThanOrEqual(room);
    }
  });
  it("is the text's own height while nothing is measured, or with no rows", () => {
    expect(ask({ room: null })).toEqual({ rowH: 44, showKey: true });
    expect(ask({ room: 500, rows: 0 })).toEqual({ rowH: 44, showKey: true });
  });
});

describe("a phone has none, upright or turned", () => {
  it("asks the screen's shorter side", () => {
    expect(isPhoneScreen({ width: 402, height: 874 })).toBe(true);
    expect(isPhoneScreen({ width: 874, height: 402 })).toBe(true);
    expect(isPhoneScreen({ width: 998, height: 624 })).toBe(false);
    expect(isPhoneScreen(undefined)).toBe(false);
  });
});

describe("it is this device's, and joins the one fixed shell", () => {
  const hook = code("hooks/useShellPrefs.js");
  it("pins through shellFixed, never a second layout", () => {
    expect(hook).toContain("const shellFixed = navLocked || !!split || fitHeightOn(view);");
  });
  it("never reaches the database", () => {
    const set = hook.slice(hook.indexOf("function onSetFitHeight("), hook.indexOf("const DEVICE_FLIPS"));
    expect(set.length).toBeGreaterThan(0);
    expect(set).not.toMatch(/saveUserPrefs/);
  });
  it("a move waits for the finger, and for a keyboard behind a dialog", () => {
    const fit = code("hooks/useRowFit.js");
    expect(fit).toMatch(/if \(touching\.current \|\| covered\) \{ timer = setTimeout\(land, HELD_MS\); return; \}/);
    expect(fit).toMatch(/if \(on && !touching\.current\) apply\(\);/);
  });
});
