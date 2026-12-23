// tests/line-gap.test.js — v19.1.0 (the 2026-12-22 review): a description stands clear of
// the line that starts the first row under it. In Settings → Admin → Modules its last line
// sat ON that line (0px), the PIN devices' lock had 4 and Layout's table count 2, while the
// sections beside them keep 6 or 8. A row draws its own line over itself, so the room is
// the description's to leave, and nothing else would ask. Read off the source, one row per
// place; found by a sweep of every Settings tab on the tablet.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stripComments } from "../scripts/strip-comments.mjs";

const flat = (f) => stripComments(readFileSync("src/components/" + f, "utf8")).join("\n").replace(/\s+/g, " ");

describe("a description leaves room before the first row's line", () => {
  it("Admin: Modules, as People has it", () => {
    const src = flat("AdminSettings.jsx");
    expect(src).toContain('marginTop: 2, marginBottom: SP.base }}> Whole features this restaurant uses');
    expect(src).toContain('marginTop: 2, marginBottom: SP.base }}> A name here is what the lock screen');
  });
  it("Admin: when a PIN device locks by itself", () => {
    expect(flat("PinSettings.jsx")).toContain('carries their name. </div> <div style={{ marginTop: SP.base }}>');
  });
  it("Layout: the tables counted", () => {
    expect(flat("LayoutSettings.jsx")).toMatch(/marginBottom: SP\.snug \}\}> \{outdoorCount\} outdoor/);
  });
});
