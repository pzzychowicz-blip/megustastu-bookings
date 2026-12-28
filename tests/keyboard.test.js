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
import { activatesItself, isTyping, stepPress, liftPress, raisesKeyboard, focusedBlockOf, selectedBlockOf, focusedTableOf } from "../src/lib/keyboard.js";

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
  const key = (name) => ({ name, contains(t) { return t === this; } });
  let id = 0;
  const finger = (target, x = 132, y = 232) => ({ identifier: ++id, target, screenX: x, screenY: y });
  const at = (f, x, y) => ({ ...f, screenX: x, screenY: y });
  const ev = (el, changedTouches, cancelable = true) => ({ cancelable, currentTarget: el, changedTouches, preventDefault() { this.prevented = true; } });
  // A key, what it has counted, and its four touch handlers by name.
  function pad(name = "5") {
    const el = key(name), got = { n: 0 };
    const h = liftPress(() => { got.n++; });
    const on = (type, touches, cancelable) => { const e = ev(el, touches, cancelable); h["onTouch" + type](e); return e; };
    return { el, got, on, h };
  }

  it("counts the finger that came down on it, and cancels the click that would count again", () => {
    const { el, got, on } = pad();
    const f = finger(el);
    expect(on("Start", [f]).prevented, "a press is not refused its scroll").toBeUndefined();
    expect(got.n, "not before it lifts").toBe(0);
    expect(on("End", [f]).prevented).toBe(true);
    expect(got.n).toBe(1);
  });

  it("cancels the click BEFORE it acts, which may take the key away", () => {
    const el = key("5"), f = finger(el);
    const e = ev(el, [f]);
    const h = liftPress(() => { expect(e.prevented).toBe(true); });
    h.onTouchStart(ev(el, [f]));
    h.onTouchEnd(e);
    expect.assertions(1);
  });

  // Chrome on the restaurant tablet: the first thumb to lift, with the other still down.
  it("counts a lift that cannot be cancelled, and does not try to cancel it", () => {
    const { el, got, on } = pad();
    const f = finger(el);
    on("Start", [f]);
    expect(on("End", [f], false).prevented).toBeUndefined();
    expect(got.n).toBe(1);
  });

  it("two thumbs, either lifting first: each key counts its own, once", () => {
    for (const first of [0, 1]) {
      const keys = [pad("5"), pad("7")];
      const f = keys.map((k) => finger(k.el));
      keys.forEach((k, i) => k.on("Start", [f[i]]));
      for (const i of [first, 1 - first]) keys[i].on("End", [f[i]], i !== first);
      expect(keys.map((k) => k.got.n)).toEqual([1, 1]);
    }
  });

  it("two fingers lifted in one event, which each key hears: each counts its own", () => {
    const a = pad("5"), b = pad("7");
    const fa = finger(a.el), fb = finger(b.el);
    // One event for both landings too: a key keeps only the finger that is on it.
    a.on("Start", [fa, fb]); b.on("Start", [fa, fb]);
    a.on("End", [fa, fb]); b.on("End", [fa, fb]);
    expect([a.got.n, b.got.n]).toEqual([1, 1]);
  });

  it("two fingers of one key lifted in one event count once", () => {
    const { el, got, on } = pad();
    const f = [finger(el), finger(el, 140, 240)];
    on("Start", f);
    on("End", f);
    expect(got.n).toBe(1);
  });

  it("a finger that moved a little still counts, up to 16 screen px", () => {
    const { el, got, on } = pad();
    for (const [x, y] of [[132, 248], [116, 232], [143, 243], [132, 232]]) {
      const f = finger(el);
      on("Start", [f]);
      on("Move", [at(f, x, y)]);
      on("End", [at(f, x, y)]);
    }
    expect(got.n).toBe(4);
  });

  it("one that moved farther types nothing, and whatever click is left is the browser's", () => {
    const { el, got, on } = pad();
    for (const [x, y] of [[132, 249], [115, 232], [144, 244], [132, 100]]) {
      const f = finger(el);
      on("Start", [f]);
      const e = on("End", [at(f, x, y)]);
      expect(e.prevented, x + "," + y).toBeUndefined();
    }
    expect(got.n).toBe(0);
  });

  it("nor one that went farther on its way and came back, a scroll up and down", () => {
    const { el, got, on } = pad();
    const f = finger(el);
    on("Start", [f]);
    on("Move", [at(f, 132, 210)]);
    on("Move", [at(f, 132, 232)]);
    expect(on("End", [f]).prevented).toBeUndefined();
    expect(got.n).toBe(0);
  });

  it("a pinch is judged on the screen: the page goes along under the fingers", () => {
    const { el, got, on } = pad();
    const f = { ...finger(el), clientX: 132, clientY: 232 };
    on("Start", [f]);
    on("End", [{ ...at(f, 60, 232), clientX: 132, clientY: 232 }]);
    expect(got.n).toBe(0);
  });

  it("a finger that came down on another key is that key's, wherever it lifts", () => {
    const a = pad("5"), b = pad("6");
    const f = finger(b.el);
    b.on("Start", [f]);
    a.on("Start", [f]);                // as a touchstart both fingers share would put it
    a.on("End", [f]);
    expect(a.got.n).toBe(0);
    b.on("End", [f]);
    expect(b.got.n).toBe(1);
  });

  it("a touch the system took, or one nobody saw land, types nothing", () => {
    const { el, got, on } = pad();
    const f = finger(el);
    on("Start", [f]);
    on("Cancel", [f]);
    on("End", [f]);
    on("End", [finger(el)]);
    expect(got.n).toBe(0);
  });

  it("a lift is counted once, and its identifier is free for the next finger", () => {
    const a = pad("5"), b = pad("7");
    const f = finger(a.el), g = { ...finger(b.el, 300, 300), identifier: f.identifier };
    a.on("Start", [f]); a.on("End", [f]); a.on("End", [f]);
    b.on("Start", [g]); b.on("End", [g]);
    a.on("End", [f]);
    expect([a.got.n, b.got.n]).toEqual([1, 1]);
  });

  it("the handlers made by the next drawing of the key carry on with the same finger", () => {
    const el = key("5");
    let n = 0;
    const f = finger(el);
    liftPress(() => { n += 100; }).onTouchStart(ev(el, [f]));
    liftPress(() => { n++; }).onTouchEnd(ev(el, [f]));
    expect(n).toBe(1);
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

// v19.3.2 (Patryk): the letters change the booking the ring is round, and only then.
describe("selectedBlockOf — the block that shows the focus ring", () => {
  const at = (ring, id) => ({ matches: (s) => s === ":focus-visible" && ring, closest: (s) => (s === "[data-bk]" && id ? { getAttribute: () => id } : null) });
  it("is the block's booking while the ring shows, and nothing when the focus is unseen", () => {
    expect(selectedBlockOf(at(true, "b1"))).toBe("b1");
    expect(selectedBlockOf(at(false, "b1"))).toBeNull();
    expect(selectedBlockOf(at(true, null))).toBeNull();
    for (const el of [null, {}, globalThis]) expect(selectedBlockOf(el)).toBeNull();
  });
  it("focusedTableOf is the table named beside a row or drawn on the Plan", () => {
    expect(focusedTableOf({ closest: (s) => (s === "[data-table]" ? { getAttribute: () => "7" } : null) })).toBe("7");
    expect(focusedTableOf({ closest: () => null })).toBeNull();
    expect(focusedTableOf(globalThis)).toBeNull();
  });
});
