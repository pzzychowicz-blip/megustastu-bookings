// tests/layout-emptied.test.js — v19.0.0: an emptied layout list stays empty.
//
// RTDB stores no empty array and no empty object, so a layout saved with no join
// groups comes back with no `joinGroups` at all, which `sanitizeLayout` read as
// "a node from before combos" and answered with the DEFAULT's: 4 groups or 30
// cross-group combos reappeared on the echo, the optimiser used them, and Settings'
// Undo said "Changed on another device". `v` (the marker `priorities` and
// `pickRules` carry) is what tells an emptied list from one never stored.
import { describe, it, expect } from "vitest";
import { sanitizeLayout } from "../src/hooks/useLayout.js";
import { DEFAULT_LAYOUT, buildLayout } from "../src/lib/constants.js";
import { undoStep, recordStep, stableKey } from "../src/lib/settings-undo.js";
import { describeStep } from "../src/lib/settings-undo-labels.js";
import { changedKeys, settingsWriteEntry } from "../src/lib/activity.js";

// What RTDB hands back: keys sorted, no empty array, object or null at any depth.
function asRtdb(v) {
  if (v === null || v === undefined) return undefined;
  if (Array.isArray(v)) { const a = v.map(asRtdb).filter((x) => x !== undefined); return a.length ? a : undefined; }
  if (typeof v === "object") {
    const o = {};
    Object.keys(v).sort().forEach((k) => { const x = asRtdb(v[k]); if (x !== undefined) o[k] = x; });
    return Object.keys(o).length ? o : undefined;
  }
  return v;
}
const copy = (v) => JSON.parse(JSON.stringify(v));
const base = () => sanitizeLayout(copy(DEFAULT_LAYOUT));
const EMPTY = { joinGroups: [], comboCaps: {}, megaCombos: [] };

describe("a list emptied on purpose", () => {
  Object.keys(EMPTY).forEach((k) => {
    it(k + " comes back empty, and the other lists as they were", () => {
      const wrote = sanitizeLayout({ ...base(), [k]: EMPTY[k] });
      const echo = asRtdb(wrote);
      expect(k in echo).toBe(false);                 // the trap: it is not stored at all
      const read = sanitizeLayout(echo);
      expect(read[k]).toEqual(EMPTY[k]);
      Object.keys(EMPTY).filter((o) => o !== k).forEach((o) => expect(read[o], o).toEqual(base()[o]));
      expect(stableKey(read)).toBe(stableKey(wrote));
    });
  });
  it("all three at once, and the live layout has no combos", () => {
    const read = sanitizeLayout(asRtdb(sanitizeLayout({ ...base(), ...EMPTY })));
    expect([read.joinGroups, read.comboCaps, read.megaCombos]).toEqual([[], {}, []]);
    expect(buildLayout(read).VALID_COMBOS).toEqual([]);
  });
  it("the last group removed through the sanitizer alone counts too (its tables are gone)", () => {
    const l = base();
    const read = sanitizeLayout(asRtdb(sanitizeLayout({ ...l, joinGroups: [["nope", "gone"]] })));
    expect(read.joinGroups).toEqual([]);
  });
});

describe("a layout stored before the marker", () => {
  const old = (more) => { const l = { ...copy(DEFAULT_LAYOUT), ...more }; delete l.v; return l; };
  it("with its lists reads exactly as they are", () => {
    const l = old({ joinGroups: [["1", "2"]], megaCombos: [{ ids: ["1", "9"], cap: 6 }], comboCaps: { "1|2": 5 } });
    const read = sanitizeLayout(asRtdb(l));
    expect([read.joinGroups, read.megaCombos, read.comboCaps]).toEqual([[["1", "2"]], [{ ids: ["1", "9"], cap: 6 }], { "1|2": 5 }]);
  });
  it("without one of them still reads the default's, as it always has", () => {
    Object.keys(EMPTY).forEach((k) => {
      const l = old({}); delete l[k];
      expect(sanitizeLayout(asRtdb(l))[k], k).toEqual(base()[k]);
    });
  });
  it("only a number is the marker", () => {
    ["1", true, null, {}].forEach((v) => {
      const l = { ...old({}), v }; delete l.joinGroups;
      expect(sanitizeLayout(l).joinGroups, JSON.stringify(v)).toEqual(base().joinGroups);
    });
  });
  it("carries the marker from its next save, whatever changed", () => {
    expect(sanitizeLayout(old({})).v).toBe(1);
    expect(sanitizeLayout(undefined).v).toBe(1);
    expect(sanitizeLayout({ tables: [] }).v).toBe(1);
  });
});

describe("what hears about it", () => {
  it("Settings' Undo of the last group is allowed, and puts it back", () => {
    const before = sanitizeLayout({ ...base(), joinGroups: [["1", "2"]] });
    const after = sanitizeLayout({ ...before, joinGroups: [] });
    const stack = recordStep([], { node: "settings/layout", tab: "layout", before, after, via: "layout" }, describeStep);
    expect(stack).toHaveLength(1);
    const back = undoStep(stack, () => sanitizeLayout(asRtdb(after)));   // the node as the echo reads it
    expect(back.refuse).toBeUndefined();
    expect(back.restore.joinGroups).toEqual([["1", "2"]]);
  });
  it("the activity log names the list and never the marker", () => {
    const before = base();
    const after = sanitizeLayout({ ...before, megaCombos: [] });
    expect(changedKeys(before, after)).toEqual(["megaCombos"]);
    expect(settingsWriteEntry("settings/layout", before, after).text).toBe("changed the floor plan · megaCombos");
  });
});
