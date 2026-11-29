// tests/day-flags.test.js — v19.0.0 (Patryk): the flags of a day's blocks, explained
// under the Timeline's grid, only those a booking of the day carries.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dayFlagsOf, railFlagsOf, RAIL_KEYS } from "../src/components/blockFlags.jsx";
import { INDOOR, OUTDOOR } from "../src/lib/constants.js";
import { identityKey } from "../src/lib/customers.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const at = (id, extra) => Object.assign({ id, name: id, phone: "+3460000000" + id.length, status: "confirmed", size: 2, tables: [OUTDOOR[0].id || OUTDOOR[0]], history: [] }, extra);
const words = (day, ns, warn, clash) => dayFlagsOf(day, ns || {}, warn || {}, clash || {}).map((f) => f.legend);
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
    dayFlagsOf([at("a", { deposit: 1 })], {}, {}, { a: {} }).forEach((f) => {
      expect(f.id).toBeTruthy();
      expect(f.icon).toBeTruthy();
    });
  });
});

describe("the Timeline's legend", () => {
  const tv = stripComments(readFileSync(new URL("../src/components/TimelineView.jsx", import.meta.url), "utf8")).join("\n");
  it("draws them after the pills, of every booking drawn that day, at the legend's size", () => {
    expect(tv).toMatch(/\{legendEls\}\s*(\{\s*\}\s*)?<FoldRows key=\{date \+ \(bookingsReady \? "" : "\|loading"\)\} items=\{dayFlagsOf\(day, nsMap, warnings, clashes\)\} idOf=\{\(f\) => f\.id\} gap=\{8\}>/);
    expect(tv).toMatch(/fontSize: sz\.legend, color: S\.muted, paddingRight: 4 \}\}>\s*\{f\.icon\}\s*\{f\.legend\}/);
  });
});
