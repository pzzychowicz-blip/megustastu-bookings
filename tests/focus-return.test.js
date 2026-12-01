// tests/focus-return.test.js — v18.3.1
//
// Which element a dialog hands focus back to when it closes. The decision is
// pure (`pickOpener`) and tested here; the DOM half and its two wiring sites are
// pinned at the source. Measured in the rig from the keyboard, StrictMode off:
// Settings, Find a booking and the List card's ⋯ confirms all returned focus to
// <body> before this, and to their opener after it. Comments stripped
// (tests/test-hygiene.test.js).
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { RECENT_MS, pickOpener, afterLock, heldAtLock, trackBlurs } from "../src/lib/focus-return.js";

const src = (p) => stripComments(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "src", p), "utf8")).join("\n");

// Elements as plain tags; the predicates are what the DOM half passes.
const BODY = { tag: "body" };
const cog = { tag: "cog" }, find = { tag: "find" }, inside = { tag: "search box" };
const field = { tag: "notes", typing: true }, gone = { tag: "gone", detached: true };
const isBody = (el) => el === BODY;
const inDialog = (el) => el === inside;
const usable = (el) => !el.detached && !el.typing;
const pick = (active, blurs, now = 1000) => pickOpener(active, isBody, inDialog, usable, blurs, now);

describe("pickOpener", () => {
  it("keeps the element that still holds focus (+ New, Walk-in)", () => {
    expect(pick(cog, [{ el: find, t: 990 }])).toBe(cog);
  });

  it("falls back to the latest blur when focus is on <body> (Settings, the ⋯ confirms)", () => {
    expect(pick(BODY, [{ el: find, t: 900 }, { el: cog, t: 990 }])).toBe(cog);
  });

  it("falls back when focus is already inside the dialog (Find a booking's search box)", () => {
    expect(pick(inside, [{ el: find, t: 990 }, { el: inside, t: 995 }])).toBe(find);
  });

  it("skips a blur that is <body>, in the dialog, detached or a text field", () => {
    const blurs = [{ el: cog, t: 950 }, { el: field, t: 960 }, { el: gone, t: 970 }, { el: inside, t: 980 }, { el: BODY, t: 990 }];
    expect(pick(BODY, blurs)).toBe(cog);
  });

  it("never reaches past RECENT_MS: an old blur is not this dialog's opener", () => {
    expect(pick(BODY, [{ el: cog, t: 1000 - RECENT_MS - 1 }])).toBe(null);
    expect(pick(BODY, [{ el: cog, t: 1000 - RECENT_MS }])).toBe(cog);
  });

  it("returns null with nothing to go back to", () => {
    expect(pick(BODY, [])).toBe(null);
    expect(pick(null, [])).toBe(null);
  });
});

// v19.0.0: what a PIN device's lock hands focus back to.
describe("afterLock", () => {
  const dialog = { tag: "dialog" };
  const el = (over) => Object.assign({ isConnected: true, tagName: "BUTTON", focus() {}, closest: () => dialog }, over);
  it("the control that held focus when the lock came", () => {
    const b = el();
    expect(afterLock(b)).toBe(b);
  });
  it("a text field answers with the dialog around it, so no on-screen keyboard rises by itself", () => {
    for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) expect(afterLock(el({ tagName })), tagName).toBe(dialog);
    const asked = [];
    afterLock(el({ tagName: "INPUT", closest: (q) => { asked.push(q); return dialog; } }));
    expect(asked).toEqual(['[role="dialog"]']);
  });
  it("a field in no dialog, something gone (another person's unlock remounts the app), or nothing at all: nothing", () => {
    expect(afterLock(el({ tagName: "INPUT", closest: () => null }))).toBeNull();
    expect(afterLock(el({ isConnected: false }))).toBeNull();
    expect(afterLock(null)).toBeNull();
    expect(afterLock({ isConnected: true })).toBeNull();
  });
  it("the cover keeps what had focus as it takes it, and gives it back in the effect of the commit that uncovers", () => {
    const cover = src("components/LockCover.jsx");
    expect(cover).toMatch(/held\.current = heldAtLock\(el\);\s*el\.focus\(\{ preventScroll: true \}\);/);
    // Not in the cleanup: React moves focus back to where it was before the
    // commit's DOM changes, which is after a cleanup has run (measured).
    const effect = cover.slice(cover.indexOf("useLayoutEffect(function () {"), cover.indexOf("}, [leaving]);"));
    expect(effect).toMatch(/if \(leaving\) \{\s*const back = afterLock\(held\.current\);\s*if \(back\) back\.focus\(\{ preventScroll: true \}\);\s*return undefined;\s*\}/);
    expect(effect.match(/afterLock\(/g)).toHaveLength(1);
  });
});

// The same, where Safari has dropped focus before the cover can ask: the app is
// inert from the commit before it (measured on iOS 27.2).
describe("heldAtLock", () => {
  const body = { tag: "body" }, html = { tag: "html" };
  const el = (over) => Object.assign({ isConnected: true, tagName: "BUTTON", focus() {}, closest: () => null }, over);
  const cover = el({ contains(x) { return x === this || x === inCover; } });
  const inCover = el();
  let onBlur = null, now = 0;
  const blur = (x) => onBlur({ target: x });
  const page = (active) => {
    vi.stubGlobal("document", { body, documentElement: html, activeElement: active, addEventListener: (name, fn) => { if (name === "focusout") onBlur = fn; } });
    vi.stubGlobal("performance", { now: () => now });
    trackBlurs();
  };
  afterEach(() => { vi.unstubAllGlobals(); now += 10 * RECENT_MS; });

  it("what still has focus (Chrome)", () => {
    const save = el();
    page(save);
    blur(el());
    expect(heldAtLock(cover)).toBe(save);
  });
  it("what lost it a moment ago, when the page has it (Safari)", () => {
    const save = el();
    page(body);
    blur(save);
    now += 8;
    expect(heldAtLock(cover)).toBe(save);
  });
  it("a text field too: the dialog round it is what gets it back", () => {
    const dialog = { tag: "dialog" }, name = el({ tagName: "INPUT", closest: () => dialog });
    page(html);
    blur(name);
    expect(heldAtLock(cover)).toBe(name);
    expect(afterLock(heldAtLock(cover))).toBe(dialog);
  });
  it("asked twice, as StrictMode does: what the cover itself dropped meanwhile is not it", () => {
    const save = el();
    page(body);
    blur(save);
    blur(cover);
    blur(inCover);
    expect(heldAtLock(cover)).toBe(save);
  });
  it("nothing that is gone, and nothing from long before", () => {
    page(body);
    blur(el({ isConnected: false }));
    expect(heldAtLock(cover)).toBeNull();
    blur(el());
    now += RECENT_MS + 1;
    expect(heldAtLock(cover)).toBeNull();
  });
});

describe("the wiring", () => {
  const lib = src("lib/focus-return.js");
  const atoms = src("components/atoms.jsx");
  const popup = src("components/QuickStatusPopup.jsx");

  it("the blur record is installed when the module loads, not by the first dialog", () => {
    // Installed from useDialog, it missed the first dialog's own opener: Find,
    // opened first, blurred its button before the dialog mounted.
    expect(lib).toMatch(/\ntrackBlurs\(\);\s*$/);
    expect(atoms).not.toMatch(/trackBlurs/);
  });

  it("useDialog asks openerFor, not document.activeElement", () => {
    expect(atoms).toMatch(/restoreRef\.current = openerFor\(el\);/);
    expect(atoms).not.toMatch(/restoreRef\.current = document\.activeElement/);
  });

  it("a ⋯ pick hands focus back in the handler, before the confirm makes the page inert", () => {
    // v18.17.0: four picks, with Unlock. v18.19.0: five, with Book again.
    expect(popup.match(/skipExit\(\);\s*handBack\(\);/g).length).toBe(5);
  });
});
