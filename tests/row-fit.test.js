// v19.1.0: Fit height on the Timeline. The arithmetic (lib/row-fit.js) against rooms
// measured on DEV; how it looks is in REFACTOR_LOG.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { rowFit, stepRow, clampRow, ROW_HAND, planFit, PLAN_MIN_SCALE, PLAN_INK_MAX, isPhoneScreen, FIT_ROW_MAX, FIT_ROW_MIN } from "../src/lib/row-fit.js";
import { IC } from "../src/lib/constants.js";
import { keyboardTook } from "../src/hooks/useFitRoom.js";
import { stripComments } from "../scripts/strip-comments.mjs";
import { timelineCode } from "./timeline-source.js";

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

describe("a height set by hand", () => {
  it("replaces the fit, and past what the fit draws", () => {
    expect(ask({ room: 685, hand: 90 }).rowH).toBe(90);
    expect(ask({ room: null, hand: 36 })).toEqual({ rowH: 36, showKey: true });
  });
  it("gives up the legend only where that keeps the last row on screen", () => {
    expect(ask({ room: 13 * 40 + 66, hand: 40 }).showKey).toBe(true);
    expect(ask({ room: 13 * 40 + 65, hand: 40 }).showKey).toBe(false);
    expect(ask({ room: 13 * 40 - 1, hand: 40 }).showKey).toBe(true);
  });
  it("steps to the next whole step from wherever the fit left the rows, and stops", () => {
    expect([stepRow(41, true), stepRow(41, false), stepRow(44, true), stepRow(44, false)]).toEqual([44, 40, 48, 40]);
    expect(stepRow(ROW_HAND.max, true)).toBe(ROW_HAND.max);
    expect(stepRow(ROW_HAND.min, false)).toBe(ROW_HAND.min);
    expect(clampRow(33.6)).toBe(34);
  });
  it("is kept on the device, apart for full screen, and never in the database", () => {
    const hook = code("hooks/useShellPrefs.js");
    expect(hook).toContain('{normal:"mgt-tl-rowh",full:"mgt-tl-rowh-full"}');
    const set = hook.slice(hook.indexOf("function storeRowSize("), hook.indexOf("const DEVICE_FLIPS"));
    expect(set).toMatch(/if\(v===null\) localStorage\.removeItem/);
    expect(set).not.toMatch(/saveUserPrefs/);
  });
  it("starts at the rows' own height, and Fit is Settings' Timeline switch (Patryk)", () => {
    const hook = code("hooks/useShellPrefs.js");
    expect(hook).toContain("const FIT_H_DEF={on:true,timeline:false,plan:true,list:true};");
    const set = hook.slice(hook.indexOf("function onSetRowSize("), hook.indexOf("const DEVICE_FLIPS"));
    expect(set).toContain('else onSetFitHeight("timeline",v==="fit");');
    expect(set).toContain('if(!full&&canFit&&fitHeight.timeline) onSetFitHeight("timeline",false);');
    expect(hook).toContain('if(name==="timeline") storeRowSize("normal",null);');
  });
  it("one press swaps Fit and the normal height, on the button and on the edge", () => {
    const view = timelineCode();
    expect(view).toContain('const pressRow = () => onRowSize(canFit && !fitRows ? "fit" : "base");');
    expect(view.match(/onPress=\{pressRow\}/g)).toHaveLength(2);
    expect(code("components/RowEdge.jsx")).toContain("onDoubleClick={onPress}");
    expect(code("components/TimelineRowControls.jsx")).toContain("onClick={onPress}");
  });
  it("the edge's drag tears down before it saves, and a press alone saves nothing", () => {
    const edge = code("components/RowEdge.jsx");
    const end = edge.slice(edge.indexOf("function end(e)"), edge.indexOf("return ("));
    expect(end.indexOf("grab.current = null")).toBeLessThan(end.indexOf("onSet("));
    expect(end).toContain("if (g.last !== g.rowH) onSet(g.last);");
    expect(edge).toContain("if (e.target === e.currentTarget) end(e);");
  });
});

describe("the Plan's floor", () => {
  const plan = (o) => planFit({ wrapW: 1306, roomW: 900, roomH: 700, keyH: 26, ...o });
  it("shows the whole room where the height allows it", () => {
    for (let room = 385; room < 1016; room += 9) {
      const f = plan({ room });
      expect(f.width / 900 * 700 + (f.showKey ? 26 : 0), String(room)).toBeLessThanOrEqual(room + 0.01);
    }
  });
  it("is never wider than its card, and says so with null", () => {
    expect(plan({ room: 5000 })).toEqual({ width: null, ink: 1, showKey: true });
    expect(plan({ room: 5000, wrapW: 300 })).toEqual({ width: null, ink: PLAN_INK_MAX, showKey: true });
  });
  it("stops at a table a finger can hit, and the view scrolls (Patryk)", () => {
    expect(plan({ room: 210 }).width).toBe(Math.floor(PLAN_MIN_SCALE * 900));
    expect(plan({ room: -50 }).width).toBe(Math.floor(PLAN_MIN_SCALE * 900));
  });
  it("draws what is written in a table larger, to what a 60cm table holds", () => {
    expect(plan({ room: 617 }).ink).toBeCloseTo(1.13, 2);
    expect(plan({ room: 300 }).ink).toBe(PLAN_INK_MAX);
    // The id pill is 26 wide, "to 19:30" 39.4 at ink 1 with the word at 8 (measured on DEV,
    // a computer's font; the tablet's is 37.2): 4 units left at either side of a table's 60.
    expect(39.4 * PLAN_INK_MAX).toBeLessThan(60 - 2 * 4);
    const view = code("components/PlanView.jsx");
    expect(view).toMatch(/const UNTIL_TO = 8;/);
    expect(view).toContain('<><tspan fontSize={UNTIL_TO}>{"to "}</tspan>{toTime(avail.until)}</>');
  });
  // The mark's shapes end at 21.5 of the icon's 24 (the chair's feet, with their stroke).
  it("keeps the status mark inside a 60cm table, however large the writing", () => {
    const view = code("components/PlanView.jsx"), num = (n) => Number(new RegExp("const " + n + " = ([\\d.]+);").exec(view)[1]);
    const foot = (top, size) => top + size * 21.5 / 24;
    expect(foot(num("MARK_TOP"), IC.control) * num("TIGHT_INK")).toBeLessThan(30 - 2);
    expect(foot(num("MARK_TOP") - 1, IC.inline) * PLAN_INK_MAX).toBeLessThan(30 - 2);
    expect(view).toContain("const markSize = tight ? IC.inline : IC.control;");
    expect(view).toContain('(tight ? MARK_TOP - 1 : MARK_TOP) + ")"}');
    expect(view).toContain("<StatusIcon status={markStatus} size={markSize} />");
  });
  it("gives a table on a shrunk floor a finger's target", () => {
    expect(code("components/PlanView.jsx")).toContain("const hitSize = narrow ? PHONE_HIT : floorW != null ? FINGER * fp.room.w / floorW : 0;");
  });
  it("is the card's width while nothing is measured", () => {
    expect(plan({ room: null })).toEqual({ width: null, ink: 1, showKey: true });
    expect(plan({ room: 500, wrapW: 0 })).toEqual({ width: null, ink: 1, showKey: true });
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
  it("pins through shellFixed, never a second layout, whatever size the rows or the floor are", () => {
    expect(hook).toContain("const shellFixed = navLocked || !!split || !!full || fitPins;");
    expect(hook).toContain('const fitPins=canFit&&(view!=="list"||fitHeight.list);');
  });
  it("has a switch for each of the three views", () => {
    expect(hook).toMatch(/const FIT_H_KEYS=\{on:"[\w-]+",timeline:"[\w-]+",plan:"[\w-]+",list:"[\w-]+"\};/);
    const set = code("components/Settings.jsx");
    ["on", "timeline", "plan", "list"].forEach((k) => expect(set).toContain('onSetFitHeight("' + k + '", !fitHeight.' + k + ')'));
  });
  it("never reaches the database", () => {
    const set = hook.slice(hook.indexOf("function onSetFitHeight("), hook.indexOf("const DEVICE_FLIPS"));
    expect(set.length).toBeGreaterThan(0);
    expect(set).not.toMatch(/saveUserPrefs/);
  });
  it("a move waits for the finger, and for a keyboard behind a dialog", () => {
    const fit = code("hooks/useFitRoom.js");
    expect(fit).toMatch(/if \(touching\.current \|\| covered\) \{ timer = setTimeout\(land, HELD_MS\); return; \}/);
    expect(fit).toMatch(/if \(on && !touching\.current\) apply\(\);/);
    expect(fit).toContain('const covered = card.closest("[inert]") && keyboardTook(drawnFor.current, pageSize());');
  });
  // Pages measured on the tablet and the iPad (v19.1.0 /code-review).
  it("knows a keyboard by what it took, not by a page that is short", () => {
    const page = (w, h) => ({ w, h });
    expect(keyboardTook(page(998, 507), page(998, 231))).toBe(true);
    expect(keyboardTook(page(1376, 1000), page(1376, 502))).toBe(true);
    expect(keyboardTook(page(1032, 1344), page(1032, 941))).toBe(true);
    expect(keyboardTook(page(998, 623), page(998, 507))).toBe(false);     // Android's own bars back
    expect(keyboardTook(page(1032, 1344), page(1376, 1000))).toBe(false); // turned on its side
    expect(keyboardTook(page(1376, 502), page(1376, 1000))).toBe(false);  // the keyboard has gone
    expect(keyboardTook(null, page(998, 231))).toBe(false);               // nothing drawn yet
  });
});
