// tests/view-keys.test.js — v19.3.2: what a view does for a key (lib/view-keys.js).
import { describe, it, expect } from "vitest";
import { registerView, viewKeys, stepStop, readingOrder, focusStop } from "../src/lib/view-keys.js";

describe("the views' answers", () => {
  it("are there while the view is, and a late goodbye never takes a newer one's away", () => {
    expect(viewKeys("plan")).toBeNull();
    const old = {}, now = {};
    const offOld = registerView("plan", old);
    const offNow = registerView("plan", now);
    offOld();
    expect(viewKeys("plan")).toBe(now);
    offNow();
    expect(viewKeys("plan")).toBeNull();
  });
});

describe("↑ and ↓ over what is on screen", () => {
  const el = (id, top, left) => ({ id, focused: 0, focus() { this.focused++; }, getBoundingClientRect: () => ({ top, left }) });
  it("starts at the near end and stops at both", () => {
    expect([stepStop(-1, 3, true), stepStop(-1, 3, false)]).toEqual([0, 2]);
    expect([stepStop(1, 3, true), stepStop(2, 3, true), stepStop(0, 3, false)]).toEqual([2, 2, 0]);
    expect(stepStop(-1, 0, true)).toBe(-1);
  });
  it("goes row by row, left to right, and a booking on two tables is one stop", () => {
    const els = [el("late", 0, 500), el("early", 0, 100), el("two", 40, 50), el("two", 80, 50), el("last", 80.5, 10), el("", 90, 0)];
    const stops = readingOrder(els, (e) => e.id);
    expect(stops.map((s) => s.id)).toEqual(["early", "late", "two", "last"]);
    focusStop(stops, "late", true);
    expect(els[2].focused).toBe(1);
    focusStop([], null, true);
  });
});
