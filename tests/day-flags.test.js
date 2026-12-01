// tests/day-flags.test.js — v19.0.0 (Patryk): the flags of a day's blocks, explained
// under the Timeline's grid, only those a booking of the day carries.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dayFlagsOf, railFlagsOf, hasNoteCorner, RAIL_KEYS } from "../src/components/blockFlags.jsx";
import { INDOOR, OUTDOOR } from "../src/lib/constants.js";
import { identityKey } from "../src/lib/customers.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const at = (id, extra) => Object.assign({ id, name: id, phone: "+3460000000" + id.length, status: "confirmed", size: 2, tables: [OUTDOOR[0].id || OUTDOOR[0]], history: [] }, extra);
const noTags = () => "";
const words = (day, ns, warn, clash, tagsOf) => dayFlagsOf(day, ns || {}, warn || {}, clash || {}, tagsOf || noTags).map((f) => f.legend);
const inside = String(INDOOR[0].id || INDOOR[0]);

describe("dayFlagsOf", () => {
  it("a day whose bookings carry none has none", () => {
    expect(words([])).toEqual([]);
    expect(words([at("a"), at("bb")])).toEqual([]);
  });
  it("names each flag once, however many bookings carry it", () => {
    expect(words([at("a", { deposit: 20 }), at("bb", { deposit: 5 })])).toEqual(["Deposit taken"]);
  });
  it("reads the rail's own list, every slot of it", () => {
    const b = at("a", { deposit: 20, preference: "indoor", tables: [inside], preferredTables: ["3"], _locked: true });
    const ns = { [identityKey(b)]: 2 };
    const warn = { a: { overdue: true, next: "X", nextTime: "20:00" } };
    const rail = railFlagsOf(b, 2, warn.a, "€");
    expect(rail.map((f) => f.k)).toEqual(RAIL_KEYS);
    expect(words([b], ns, warn)).toEqual(rail.map((f) => f.legend));
  });
  it("is in the rail's order whatever order the bookings come in, so nothing is reordered", () => {
    const dep = at("a", { deposit: 20 }), pref = at("bb", { preferredTables: ["3"] });
    const inn = at("ccc", { preference: "indoor", tables: [inside] }), out = at("dddd", { preference: "outdoor" });
    const off = at("eeeee", { preference: "indoor" });
    const want = ["Deposit taken", "Not seated in the zone asked for", "Prefers indoor", "Prefers outdoor", "Asked for particular tables"];
    expect(words([dep, pref, inn, out, off])).toEqual(want);
    expect(words([off, out, inn, pref, dep])).toEqual(want);
  });
  it("a double-booking, which is no rail flag, is last, and only of this day's bookings", () => {
    expect(words([at("a", { deposit: 1 })], {}, {}, { a: { names: ["X"] } })).toEqual(["Deposit taken", "Double-booked"]);
    expect(words([at("a")], {}, {}, { zz: { names: ["X"] } })).toEqual([]);
  });
  it("a warning that is not an overstay yet is not one", () => {
    expect(words([at("a")], {}, { a: { overdue: false } })).toEqual([]);
  });
  it("an entry has a stable id and an icon", () => {
    dayFlagsOf([at("a", { deposit: 1, notes: "x" })], {}, {}, { a: {} }, noTags).forEach((f) => {
      expect(f.id).toBeTruthy();
      expect(f.icon).toBeTruthy();
    });
  });
});

describe("the note corner", () => {
  it("is a note or a tag, and spaces are no note", () => {
    expect(hasNoteCorner({ notes: "window seat" }, "")).toBe(true);
    expect(hasNoteCorner({ notes: "" }, "Allergy")).toBe(true);
    expect(hasNoteCorner({ notes: "window seat" }, "Allergy")).toBe(true);
    [{ notes: "   " }, { notes: "" }, { notes: null }, {}].forEach((b) => expect(hasNoteCorner(b, ""), JSON.stringify(b)).toBe(false));
  });
  it("is in the legend, first, when a booking of the day has it, and once", () => {
    const note = at("a", { notes: "window seat" }), dep = at("bb", { deposit: 5 }), both = at("ccc", { notes: "y", deposit: 1 });
    expect(words([dep, note, both], {}, {}, { a: {} })).toEqual(["Note or tag", "Deposit taken", "Double-booked"]);
    expect(words([both, note, dep], {}, {}, { a: {} })).toEqual(["Note or tag", "Deposit taken", "Double-booked"]);
    expect(words([dep, at("dddd", { notes: "  " })])).toEqual(["Deposit taken"]);
  });
  it("asks each booking's own tag line", () => {
    const tagsOf = (b) => (b.id === "bb" ? "Birthday" : "");
    expect(words([at("a"), at("bb")], {}, {}, {}, tagsOf)).toEqual(["Note or tag"]);
    expect(words([at("a")], {}, {}, {}, tagsOf)).toEqual([]);
  });
  it("is no rail flag, so the block's rail and the printed sheet do not draw it", () => {
    expect(railFlagsOf(at("a", { notes: "x" }), 0, null, "\u20ac")).toEqual([]);
  });
});

describe("the Timeline's legend", () => {
  const tv = stripComments(readFileSync(new URL("../src/components/TimelineView.jsx", import.meta.url), "utf8")).join("\n");
  it("the block and the legend ask one predicate, of one tag line", () => {
    expect(tv).toContain("const hasNote = hasNoteCorner(b, tags);");
    expect(tv.split("tags={tagLine(bookingTags(b, guestTags, tagList))}").length - 1).toBe(2);
  });
  it("draws them after the pills, of every booking drawn that day, at the legend's size", () => {
    expect(tv).toMatch(/\{legendEls\}\s*(\{\s*\}\s*)?<FoldRows key=\{date \+ \(bookingsReady \? "" : "\|loading"\)\} items=\{dayFlagsOf\(day, nsMap, warnings, clashes, \(b\) => tagLine\(bookingTags\(b, guestTags, tagList\)\)\)\} idOf=\{\(f\) => f\.id\} gap=\{8\}>/);
    expect(tv).toMatch(/fontSize: sz\.legend, color: S\.muted, paddingRight: 4 \}\}>\s*\{f\.icon\}\s*\{f\.legend\}/);
  });
});
