// tests/status-wash.test.js — v19.2.0 (Patryk)
//
// The colour behind a card or the form's Status section. The suite mounts nothing, so
// these hold what the films showed: the wash is in the commit that shows the new
// status, its solid part covers the box, and nothing of it needs a timer.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

const code = (p) => stripComments(readFileSync(p, "utf8")).join("\n");
const css = readFileSync("src/index.css", "utf8");
const rule = (sel) => { const m = css.match(new RegExp("\\n" + sel.replace(/[.]/g, "\\.") + " \\{([^}]*)\\}")); return m ? m[1] : ""; };

describe("StatusWash", () => {
  const src = code("src/components/StatusWash.jsx");
  it("sees the change during render, never in an effect", () => {
    expect(src).toContain("if (seen.status !== status) {");
    expect(src).not.toMatch(/useEffect|useLayoutEffect|setTimeout/);
  });
  it("shows nothing for a change nobody watched", () => {
    expect(src).toContain("const shows = !quiet && !pageHidden();");
  });
  it("leaves on its own animation's end, not on the band's, which bubbles", () => {
    expect(src).toContain("if (e.target === e.currentTarget) done(r.n);");
  });
  it("covers the box with its solid part once the band is in", () => {
    const band = rule(".mgt-status-band");
    const width = Number(band.match(/width: (\d+)%/)[1]);
    const solid = Number(band.match(/var\(--wash\) ([\d.]+)%/)[1]);
    expect(width * solid / 100).toBeCloseTo(100, 1);
    expect(css).toContain("@keyframes mgt-wash-in { from { transform: translateX(-100%); } to { transform: none; } }");
  });
  it("is unseen at rest, so one whose animation never runs shows nothing", () => {
    expect(rule(".mgt-wash")).toMatch(/opacity: 0;/);
    expect(rule(".mgt-wash")).toContain("pointer-events: none");
  });
  it("comes and goes in place where less motion is asked for", () => {
    const at = css.indexOf(".mgt-wash { animation-name: mgt-wash-glow; animation-duration: var(--t-wash) !important; }");
    expect(at).toBeGreaterThan(css.indexOf("@media (prefers-reduced-motion: reduce)"));
    expect(css.slice(at, at + 200)).toContain(".mgt-wash > .mgt-status-band { animation-name: none; }");
    expect(at, "the manual switch comes after it").toBeLessThan(css.indexOf(':root[data-motion="reduce"] *,'));
  });
});

describe("where it is drawn", () => {
  it("a List card, quiet through a catch-up", () => {
    expect(code("src/components/ListView.jsx")).toContain("<StatusWash status={live.status} color={BLOCK_BG[live.status]} quiet={catchingUp} />");
  });
  it("the form's Status section, following the DRAFT, so a tap that only asks shows none", () => {
    expect(code("src/components/BookingFormModal.jsx")).toContain("<StatusWash status={form.status} color={STATUS_BTN_BG[form.status]} />");
  });
});
