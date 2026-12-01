// tests/lock-keys.test.js — v19.0.0 phase 4: while the lock is up, no key and
// no focus reaches the app underneath (src/lib/lock-keys.js).
//
// No DOM here (tests/CLAUDE.md): a target is anything with `contains`, and an
// event is a plain object recording what was called on it. The ordering claim
// the guard rests on (first listener on `window` in the capture phase runs
// before every other) is the platform's, so what is tested is what the guard
// does with an event, and that `main.jsx` installs it before rendering.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { setLockLayer, setLockKeyHandler, lockActive, lockKeyGuard, lockFocusGuard, installLockKeys } from "../src/lib/lock-keys.js";

function node(name, parent) {
  const n = { name, parent, focused: 0 };
  n.contains = (other) => { for (let x = other; x; x = x.parent) if (x === n) return true; return false; };
  n.focus = () => { n.focused++; };
  return n;
}
function key(k, target) {
  return {
    key: k, target, stopped: false, prevented: false,
    stopImmediatePropagation() { this.stopped = true; },
    preventDefault() { this.prevented = true; },
  };
}

const page = node("page");
const field = node("booking-field", page);
const layer = node("lock-layer");
const padKey = node("pad-key", layer);

beforeEach(() => { setLockLayer(null); setLockKeyHandler(null); });

describe("the key guard", () => {
  it("does nothing at all while no lock layer is up", () => {
    const e = key("Escape", field);
    lockKeyGuard(e);
    expect(e).toMatchObject({ stopped: false, prevented: false });
    expect(lockActive()).toBe(false);
  });
  it("stops every key inside the layer from reaching the app, and hands it to the lock screen", () => {
    const seen = [];
    setLockLayer(layer);
    setLockKeyHandler((e, within) => seen.push([e.key, within]));
    for (const k of ["Escape", "z", "5", "Enter", "ArrowDown"]) {
      const e = key(k, padKey);
      lockKeyGuard(e);
      expect(e.stopped, k).toBe(true);
      expect(e.prevented, k + ": a key inside keeps its default (typing, a button, a form)").toBe(false);
    }
    expect(seen).toEqual([["Escape", true], ["z", true], ["5", true], ["Enter", true], ["ArrowDown", true]]);
  });
  it("cancels a key aimed OUTSIDE the layer, so a field behind the lock cannot take a digit", () => {
    const seen = [];
    setLockLayer(layer);
    setLockKeyHandler((e, within) => seen.push([e.key, within]));
    const e = key("7", field);
    lockKeyGuard(e);
    expect(e).toMatchObject({ stopped: true, prevented: true });
    expect(seen, "the pad still hears it: focus may be on the page body").toEqual([["7", false]]);
  });
  // v19.0.0 phase 5, measured on DEV: a key dispatched at `window` made the
  // DOM's `contains` throw inside the guard, so the pad never heard it and the
  // crash report filed a TypeError.
  it("a key aimed at something that is not a node is held as outside, and never throws", () => {
    const strict = node("strict-layer");
    const inner = strict.contains;
    strict.contains = (o) => { if (!o || typeof o.name !== "string") throw new TypeError("parameter 1 is not of type 'Node'"); return inner(o); };
    const seen = [];
    setLockLayer(strict);
    setLockKeyHandler((e, within) => seen.push([e.key, within]));
    const win = {};
    const e = key("5", win);
    expect(() => lockKeyGuard(e)).not.toThrow();
    expect(e).toMatchObject({ stopped: true, prevented: true });
    expect(seen).toEqual([["5", false]]);
    expect(() => lockFocusGuard({ target: win })).not.toThrow();
    expect(strict.focused, "and stray focus is still pulled back in").toBe(1);
  });
  it("lets Tab through, for the dialog's focus trap", () => {
    setLockLayer(layer);
    const e = key("Tab", padKey);
    lockKeyGuard(e);
    expect(e).toMatchObject({ stopped: false, prevented: false });
  });
  it("holds keys before the lock screen has loaded: a layer with no handler yet", () => {
    setLockLayer(layer);
    const e = key("Escape", padKey);
    lockKeyGuard(e);
    expect(e.stopped).toBe(true);
  });
});

describe("the focus guard", () => {
  it("pulls focus that lands outside the layer back into it, and leaves focus inside alone", () => {
    const l = node("layer2");
    const inside = node("inside", l);
    setLockLayer(l);
    lockFocusGuard({ target: field });
    expect(l.focused).toBe(1);
    lockFocusGuard({ target: inside });
    expect(l.focused).toBe(1);
    setLockLayer(null);
    lockFocusGuard({ target: field });
    expect(l.focused, "unlocked: nothing is pulled").toBe(1);
  });
});

describe("installing it", () => {
  it("registers both guards in the capture phase, once", () => {
    const added = [], removed = [];
    const win = {
      addEventListener: (t, fn, cap) => added.push([t, fn, cap]),
      removeEventListener: (t, fn, cap) => removed.push([t, fn, cap]),
    };
    installLockKeys(win);
    expect(added).toEqual([["keydown", lockKeyGuard, true], ["focusin", lockFocusGuard, true]]);
    installLockKeys(win);
    expect(removed, "a second install moves it rather than adding a copy").toHaveLength(2);
  });
  it("main.jsx installs it before it renders anything, so it runs before every key listener of the app", () => {
    const src = stripComments(readFileSync(fileURLToPath(new URL("../src/main.jsx", import.meta.url)), "utf8")).join("\n");
    const at = src.indexOf("installLockKeys(window)");
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(src.indexOf(".render("));
  });
});
