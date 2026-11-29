// tests/under-lock.test.js — v19.0.0 (/security-review): what a PIN device's
// lock keeps the app under it from giving away.
//
// The lock is an opaque cover over a MOUNTED app (LockCover.jsx), and an opaque
// cover answers only the eye. What is tested here is the rest.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";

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
