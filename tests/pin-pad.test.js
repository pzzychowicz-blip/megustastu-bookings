// tests/pin-pad.test.js — v19.0.0 follow-up: the PIN pad's drawing (PinPad.jsx) and the
// lock card that keeps one size round it (LockScreen.jsx). The pad is called as the
// function it is and its element tree read; nothing is mounted.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { PinPad, PIN_PAD_HEIGHT } from "../src/components/PinPad.jsx";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const LOCK = read("components/LockScreen.jsx");
const APPROVE = read("components/ApprovalModal.jsx");

function all(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => all(n, out));
  else if (node && typeof node === "object" && node.props) { out.push(node); all(node.props.children, out); }
  return out;
}
const pad = (o) => PinPad({ count: 0, onDigit: () => {}, onDelete: () => {}, onBack: () => {}, ...o });

describe("the lock card keeps one size", () => {
  // A name is tapped and the pad comes in its place: at 560 × 281 the card jumped to
  // 660 × 374 in that frame, and back (measured on the tablet).
  it("the height the names stand on is the one the pad draws", () => {
    const [dots, , grid] = pad().props.children;
    const keys = all(grid).filter((e) => e.type === "button");
    const rows = keys.length / 3;
    expect(rows).toBe(4);
    const dot = all(dots).filter((e) => e.type === "span")[0].props.style;
    const row = keys[0].props.style.minHeight;
    expect(keys.every((k) => k.props.style.minHeight === row)).toBe(true);
    expect(PIN_PAD_HEIGHT).toBe(dot.height + dots.props.style.marginBottom + rows * row + (rows - 1) * grid.props.style.gap);
  });
  it("on the tablet the names and the pad share a width, and the names stand on that height", () => {
    expect(LOCK).toContain('maxWidth: side && (kind === "pad" || kind === "names") ? 660 : 380,');
    expect(LOCK).toContain('const NAMES_SIDE = { minHeight: PIN_PAD_HEIGHT, display: "flex", flexDirection: "column", justifyContent: "center" };');
    expect(LOCK).toMatch(/<div style=\{side \? NAMES_SIDE : undefined\}>\s*\{header\}\s*<h2[^>]*>\{lockReasonText\(state\.lock\.reason\)\}<\/h2>/);
  });
  // `auto-fill` kept room for a third name, so two stood in two thirds of the row.
  it("two names fill the row, on the lock screen and in the approval dialog", () => {
    for (const src of [LOCK, APPROVE]) {
      expect(src).toContain('"repeat(auto-fit, minmax(150px, 1fr))"');
      expect(src).not.toContain("auto-fill");
    }
  });
});
