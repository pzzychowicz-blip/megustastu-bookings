// tests/edge-strip.test.js — v19.1.0 (/code-review): a theme change gives iOS a new
// strip to read (lib/edge-strip.js), because an iPad stops reading the one it had.
// The hook's own effect runs here, against a fake document.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ fx: [] }));
vi.mock("react", async (orig) => Object.assign({}, await orig(), {
  useState: (v) => [typeof v === "function" ? v() : v, () => {}],
  useEffect: (fn) => { h.fx.push(fn); },
}));
const { useThemeMode: runHook } = await import("../src/hooks/useThemeMode.js");
const { freshEdge } = await import("../src/lib/edge-strip.js");

let edge, first, swaps, mq, root;
const strip = () => ({
  cloneNode: (deep) => { expect(deep).toBe(false); return strip(); },
  replaceWith: (next) => { swaps++; edge = next; },
});
const run = (pref) => { h.fx = []; runHook(pref); h.fx.forEach((f) => f()); };
beforeEach(() => {
  swaps = 0; first = edge = strip();
  root = { dataset: { theme: "light" } };       // what index.html's boot script painted
  mq = { matches: false, addEventListener: (n, f) => { mq.change = f; }, removeEventListener: () => {} };
  vi.stubGlobal("document", { documentElement: root, querySelector: (s) => (s === ".mgt-edge" ? edge : null), querySelectorAll: () => [] });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  vi.stubGlobal("window", { matchMedia: () => mq });
});
afterEach(() => vi.unstubAllGlobals());

describe("the strip behind an installed app's clock", () => {
  it("is a new element after each change of theme, both ways", () => {
    run(true);
    expect([root.dataset.theme, swaps]).toEqual(["dark", 1]);
    expect(edge).not.toBe(first);
    run(false);
    expect([root.dataset.theme, swaps]).toEqual(["light", 2]);
  });
  it("hears the system's own change as well as the switch in Settings", () => {
    run(undefined);
    expect(swaps).toBe(0);
    mq.change({ matches: true });
    expect([root.dataset.theme, swaps]).toEqual(["dark", 1]);
  });
  it("is left alone at a start that paints what the boot script did", () => {
    run(false);
    expect(edge).toBe(first);
  });
  it("is not missed where there is none", () => {
    edge = null;
    expect(() => freshEdge(document)).not.toThrow();
  });
});
