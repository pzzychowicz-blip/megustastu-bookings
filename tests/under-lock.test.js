// tests/under-lock.test.js — v19.0.0 (/security-review): what a PIN device's
// lock keeps the app under it from giving away.
//
// The lock is an opaque cover over a MOUNTED app (LockCover.jsx), and an opaque
// cover answers only the eye. What is tested here is the rest.
import { describe, it, expect } from "vitest";
import { createElement, useContext } from "react";
import { renderToString } from "react-dom/server";
import { readFileSync, readdirSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { UnderLock } from "../src/components/UnderLock.jsx";
import { UnderLockContext } from "../src/components/atoms.jsx";
import { timelineCode } from "./timeline-source.js";

const raw = (rel) => readFileSync(new URL("../" + rel, import.meta.url), "utf8");
const code = (rel) => stripComments(raw(rel)).join("\n");
const COMPONENTS = readdirSync(new URL("../src/components", import.meta.url), { recursive: true })
  .map(String).filter((f) => f.endsWith(".jsx"));

describe("nothing prints while the device is locked", () => {
  // Measured on the tablet before this: Cmd+P (or the browser menu's Print) on
  // the lock screen printed the day sheet, 7 rows with names and phone numbers,
  // because the print stylesheet hides #root and shows the sheet beside it.
  const app = appCode();
  it("neither sheet is in the page under the lock", () => {
    expect(app).toMatch(/const daySheet=locked\?null:<DaySheet /);
    expect(app).toMatch(/const timelineSheet=TimelineSheet&&!locked\?<TimelineSheet /);
    expect(app.match(/<DaySheet\b/g), "one door").toHaveLength(1);
    expect(app.match(/<TimelineSheet\b/g), "one door").toHaveLength(1);
  });
  it("and they are the only things the print stylesheet shows: a third sheet joins this list, and App's gate", () => {
    const css = raw("src/index.css");
    const print = css.slice(css.lastIndexOf("@media print")).replace(/\/\*[\s\S]*?\*\//g, "");
    const shown = new Set();
    for (const m of print.matchAll(/([^{}]+)\{([^{}]*display:\s*block[^{}]*)\}/g)) {
      for (const c of m[1].match(/\.mgt-[\w-]+/g) || []) shown.add(c.slice(1));
    }
    expect([...shown].sort()).toEqual(["mgt-print-sheet", "mgt-print-timeline"]);
    for (const c of shown) {
      const files = COMPONENTS.filter((f) => new RegExp('className="' + c + '"').test(code("src/components/" + f)));
      expect(files, c).toEqual([c === "mgt-print-sheet" ? "DaySheet.jsx" : "TimelineSheet.jsx"]);
    }
    expect(print).toMatch(/#root \{ display: none !important; \}/);
  });
});

describe("everything under the lock is closed, not only covered", () => {
  // Measured on DEV before this: with a booking form open under the lock, the
  // form was in the accessibility tree with the guest's name and phone, and
  // `window.find` found the guest.
  function Said() { return createElement("p", null, useContext(UnderLockContext) ? "under the lock" : "open"); }
  it("locked, what is inside is inert and told so; unlocked, neither", () => {
    expect(renderToString(createElement(UnderLock, { locked: true }, createElement(Said))))
      .toBe('<div inert="" style="display:contents"><p>under the lock</p></div>');
    expect(renderToString(createElement(UnderLock, { locked: false }, createElement(Said))))
      .toBe('<div style="display:contents"><p>open</p></div>');
  });
  it("App puts the whole app in it and the cover outside it", () => {
    const app = appCode();
    const at = app.indexOf("<UnderLock locked={pin.covered}>{app}</UnderLock>");
    expect(at).toBeGreaterThan(-1);
    expect(app.match(/\{app\}/g), "the app is drawn once").toHaveLength(1);
    expect(app.indexOf("<LockCover ", at), "after it, not in it").toBeGreaterThan(at);
  });
  it("what is portalled out of it closes itself, or is not there: a new portal joins this list", () => {
    const files = COMPONENTS.filter((f) => /\bcreatePortal\(/.test(code("src/components/" + f))).sort();
    expect(files).toEqual(["DaySheet.jsx", "Settings.jsx", "Summary.jsx", "TimelineSheet.jsx", "TimelineView.jsx", "atoms.jsx"]);
    // The two sheets: App does not mount them while locked (above). The Summary's
    // body goes into a slot of App's own, which is inside.
    expect(code("src/components/Summary.jsx")).toMatch(/createPortal\(placed, bodySlot\)/);
    // v19.1.0: Settings' tab bar, into its own window's header, inside too.
    expect(code("src/components/Settings.jsx")).toMatch(/createPortal\(tabBar, tabsSlot\)/);
    // v19.1.0: the Timeline's controls, into the full-screen bar, App's own and inside.
    expect(timelineCode()).toMatch(/barSlot \? createPortal\(<>\{zoomBtns\}\{rowBtns\}<\/>, barSlot\) : null/);
    // PopupShell, the only portal in atoms, asks.
    const atoms = code("src/components/atoms.jsx");
    expect(atoms.match(/\bcreatePortal\(/g)).toHaveLength(1);
    const shell = atoms.slice(atoms.indexOf("export function PopupShell("), atoms.indexOf("document.body", atoms.indexOf("export function PopupShell(")));
    expect(shell).toMatch(/const underLock = useContext\(UnderLockContext\);/);
    expect(shell).toMatch(/inert=\{underLock\}/);
  });
});
