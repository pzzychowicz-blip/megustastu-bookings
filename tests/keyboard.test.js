// tests/keyboard.test.js — v18.2.0: lib/keyboard.js's `activatesItself`.
//
// The global Enter chain (useKeyboardShortcuts.js) maps Enter to the topmost
// modal's primary action, and used to do it whatever held focus — Enter on a
// focused Back button in the booking form SAVED the booking. It now leaves the
// key to any element that activates on Enter by itself. No DOM in this suite
// (tests/CLAUDE.md), so the elements are the minimal shape the helper reads.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { activatesItself, isTyping, stepPress, liftPress, raisesKeyboard, focusedBlockOf } from "../src/lib/keyboard.js";

function el(tagName, attrs = {}) {
  return {
    tagName,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    hasAttribute: (k) => k in attrs,
  };
}

describe("activatesItself", () => {
  it("is true for the things Enter already presses", () => {
    expect(activatesItself(el("BUTTON"))).toBe(true);
    expect(activatesItself(el("A", { href: "#main" }))).toBe(true);
    expect(activatesItself(el("DIV", { role: "button" }))).toBe(true); // timeline block
    expect(activatesItself(el("g", { role: "button" }))).toBe(true);   // plan table
    expect(activatesItself(el("BUTTON", { role: "switch" }))).toBe(true); // Toggle atom
  });

  it("is false where the modal's Enter must still apply", () => {
    expect(activatesItself(el("DIV", { tabindex: "-1" })), "Overlay focuses the dialog container").toBe(false);
    expect(activatesItself(el("INPUT")), "Enter in a text field still saves").toBe(false);
    expect(activatesItself(el("SELECT"))).toBe(false);
    expect(activatesItself(el("A")), "an anchor without href is not a link").toBe(false);
    expect(activatesItself(el("DIV", { role: "dialog" }))).toBe(false);
    expect(activatesItself(null)).toBe(false);
  });

  it("does not overlap isTyping — a field is one or the other", () => {
    for (const t of ["INPUT", "TEXTAREA", "SELECT"]) {
      expect(isTyping(el(t)) && activatesItself(el(t))).toBe(false);
    }
  });

  it("is consulted by the Enter branch BEFORE the modal loop", () => {
    const src = stripComments(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "hooks", "useKeyboardShortcuts.js"), "utf8")).join("\n");
    const enter = src.indexOf('if(k==="Enter"){');
    expect(enter).toBeGreaterThan(-1);
    const guard = src.indexOf("if(activatesItself(e.target)) return;", enter);
    const loop = src.indexOf("for(let i=0;i<MODAL_ENTER_ORDER.length;i++)", enter);
    expect(guard, "the guard is in the Enter branch").toBeGreaterThan(enter);
    expect(guard, "and runs before any modal's Enter action").toBeLessThan(loop);
  });
});

describe("stepPress — a stepper that steps once per press, from a pointer OR a key", () => {
  const fake = (extra) => Object.assign({ preventDefault() { this.prevented = true; } }, extra);

  it("a pointer press steps once: on pointerdown, and NOT again on its click", () => {
    let n = 0;
    const h = stepPress(() => { n++; });
    const down = fake({});
    h.onPointerDown(down);
    h.onClick(fake({ detail: 1 }));
    expect(n).toBe(1);
    expect(down.prevented, "no focus on a tap, so nothing scrolls under the finger").toBe(true);
  });

  it("a keyboard click (detail 0) steps", () => {
    let n = 0;
    stepPress(() => { n++; }).onClick(fake({ detail: 0 }));
    expect(n).toBe(1);
  });
});

// v19.0.0 follow-up: two thumbs on the PIN pad. A browser makes no click of a touch
// that overlapped another, so both digits were lost.
describe("liftPress — a key that counts when its own finger lifts", () => {
  // A 64px key at (100, 200), as it is drawn, and a finger on it.
  const key = (name) => ({ name, contains(t) { return t === this; }, getBoundingClientRect: () => ({ left: 100, top: 200, right: 164, bottom: 264 }) });
  const touch = (target, x = 132, y = 232) => ({ target, clientX: x, clientY: y });
  const lift = (el, changedTouches, cancelable = true) => ({ cancelable, currentTarget: el, changedTouches, preventDefault() { this.prevented = true; } });
  const on = (h, e) => { h.onTouchEnd(e); return e; };

  it("counts the finger that came down on it, and cancels the click that would count again", () => {
    let n = 0;
    const el = key("5");
    const e = on(liftPress(() => { n++; }), lift(el, [touch(el)]));
    expect(n).toBe(1);
    expect(e.prevented).toBe(true);
  });

  it("cancels the click BEFORE it acts, which may take the key away", () => {
    const el = key("5");
    const e = lift(el, [touch(el)]);
    liftPress(() => { expect(e.prevented).toBe(true); }).onTouchEnd(e);
    expect.assertions(1);
  });

  it("another finger still on the screen changes nothing: the touch is its own", () => {
    let n = 0;
    const el = key("5"), other = key("7");
    const e = Object.assign(lift(el, [touch(el)]), { touches: [touch(other, 300, 300)] });
    on(liftPress(() => { n++; }), e);
    expect(n).toBe(1);
  });

  it("a finger that slid off it types nothing, and whatever click is left is the browser's", () => {
    let n = 0;
    const el = key("5");
    for (const [x, y] of [[91, 232], [173, 232], [132, 191], [132, 273]]) {
      const e = on(liftPress(() => { n++; }), lift(el, [touch(el, x, y)]));
      expect(e.prevented, x + "," + y).toBeUndefined();
    }
    expect(n).toBe(0);
  });

  it("a finger that rolled over its edge as it lifted still counts", () => {
    let n = 0;
    const el = key("5");
    for (const [x, y] of [[92, 232], [172, 232], [132, 192], [132, 272]]) on(liftPress(() => { n++; }), lift(el, [touch(el, x, y)]));
    expect(n).toBe(4);
  });

  it("a finger that came down on another key is that key's, wherever it lifts", () => {
    let n = 0;
    const el = key("5");
    on(liftPress(() => { n++; }), lift(el, [touch(key("6"))]));
    expect(n).toBe(0);
  });

  it("two fingers lifted in one event: each key counts its own, once", () => {
    let n = 0;
    const el = key("5");
    on(liftPress(() => { n++; }), lift(el, [touch(key("6")), touch(el)]));
    expect(n).toBe(1);
    on(liftPress(() => { n++; }), lift(el, [touch(el), touch(el, 140, 240)]));
    expect(n).toBe(2);
  });

  it("a swipe that scrolled types nothing: its touchend cannot be cancelled", () => {
    let n = 0;
    const el = key("5");
    const e = on(liftPress(() => { n++; }), lift(el, [touch(el)], false));
    expect(n).toBe(0);
    expect(e.prevented).toBeUndefined();
  });

  it("a click counts, from a mouse, a key or assistive tech, whatever its detail", () => {
    let n = 0;
    const h = liftPress(() => { n++; });
    h.onClick({ detail: 1 });
    h.onClick({ detail: 0 });
    h.onClick();
    expect(n).toBe(3);
  });
});

// v18.4.0 `/code-review`: what Overlay and the WhatsApp inbox make room for.
describe("raisesKeyboard — a field somebody types text into", () => {
  const f = (tagName, type) => ({ tagName, type });
  it("is a textarea and the text-like inputs", () => {
    expect(raisesKeyboard(f("TEXTAREA"))).toBe(true);
    for (const t of [undefined, "", "text", "search", "tel", "email", "url", "number", "password", "TEXT"]) {
      expect(raisesKeyboard(f("INPUT", t)), String(t)).toBe(true);
    }
  });
  it("is not a control that is ticked, dragged or picked from", () => {
    for (const t of ["checkbox", "radio", "range", "date", "time", "datetime-local", "month", "week", "file", "color", "button", "submit", "reset", "hidden"]) {
      expect(raisesKeyboard(f("INPUT", t)), t).toBe(false);
    }
    expect(raisesKeyboard(f("SELECT"))).toBe(false);
    expect(raisesKeyboard(f("BUTTON"))).toBe(false);
    expect(raisesKeyboard(null)).toBe(false);
  });
});

// v18.16.0: `N` with a Timeline block focused books after that booking.
describe("focusedBlockOf — the Timeline block under the keyboard's focus", () => {
  const block = (attrs) => ({ getAttribute: (n) => (n in attrs ? attrs[n] : null) });
  const inside = (blk) => ({ closest: (sel) => (sel === "[data-bk][data-tbl]" ? blk : null) });
  it("reads the booking and its row off the block the focus is inside", () => {
    expect(focusedBlockOf(inside(block({ "data-bk": "b1", "data-tbl": "5" })))).toEqual({ id: "b1", tableId: "5" });
  });
  it("is nothing outside a block, and nothing for a block with no row (the Unplaced row)", () => {
    expect(focusedBlockOf(inside(null))).toBeNull();
    expect(focusedBlockOf(inside(block({ "data-bk": "b1", "data-tbl": "" })))).toBeNull();
  });
  it("survives a target that is not an element", () => {
    expect(focusedBlockOf(null)).toBeNull();
    expect(focusedBlockOf({})).toBeNull();
    expect(focusedBlockOf(globalThis)).toBeNull();
  });
});
