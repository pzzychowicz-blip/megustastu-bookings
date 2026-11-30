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

// v19.0.0 follow-up: typed with two thumbs, both digits were lost as clicks.
describe("the pad's keys count the lift", () => {
  const keyed = (o) => Object.fromEntries(all(pad(o)).filter((e) => e.type === "button").map((b) => [b.props.children, b.props]));
  const el = { contains: () => true };
  let id = 0;
  // A finger down on a key and up again.
  const tap = (key) => {
    const t = { identifier: ++id, target: el, screenX: 32, screenY: 32 };
    const e = () => ({ cancelable: true, currentTarget: el, changedTouches: [t], preventDefault() {} });
    key.onTouchStart(e());
    key.onTouchEnd(e());
  };

  it("every digit, by a finger and by a click, and each its own", () => {
    const got = [];
    const keys = keyed({ onDigit: (d) => got.push(d) });
    for (const d of "1234567890") { tap(keys[d]); keys[d].onClick({ detail: 1 }); }
    expect(got.join("")).toBe("11223344556677889900");
  });

  it("Delete too, so it can overlap a digit", () => {
    let n = 0;
    const { Delete } = keyed({ count: 2, onDelete: () => { n++; } });
    tap(Delete);
    Delete.onClick({ detail: 0 });
    expect(n).toBe(2);
  });

  it("but Back is a click alone: it takes away what is under the finger", () => {
    const { Back } = keyed({});
    expect(Back.onTouchEnd).toBeUndefined();
    expect(typeof Back.onClick).toBe("function");
  });

  it("a key that cannot be pressed hears nothing at all", () => {
    const off = keyed({ count: 2, disabled: true });
    for (const k of [..."1234567890", "Delete"]) {
      expect(off[k].onTouchEnd, k).toBeUndefined();
      expect(off[k].onTouchStart, k).toBeUndefined();
      expect(off[k].onClick, k).toBeUndefined();
    }
    const none = keyed({ count: 0 }).Delete;
    expect(none.disabled).toBe(true);
    expect(none.onTouchEnd).toBeUndefined();
  });
});

describe("the pad's motion", () => {
  const rowOf = (o) => pad(o).props.children[0];
  const keysOf = (o) => all(pad(o)).filter((e) => e.type === "button");

  // Emptied in the frame the shake began, what shook was four empty rings.
  it("the dots shake as they are, and the owner hears when it is over", () => {
    let heard = 0;
    const row = rowOf({ count: 4, shakeKey: 1, onShaken: () => { heard++; } });
    expect(row.props.className).toBe("mgt-shake");
    expect(all(row).filter((e) => e.type === "span" && e.props.style.background).length).toBe(4);
    row.props.onAnimationEnd();
    expect(heard).toBe(1);
    expect(rowOf({ count: 0, shakeKey: 0 }).props.className, "at rest nothing animates").toBeUndefined();
  });
  it("both screens keep them filled through it, and take whatever is typed by then", () => {
    for (const src of [LOCK, APPROVE]) {
      expect(src).toContain('if (!shake) setDigits("");');
      expect(src).toContain("function shaken() { setDigits(typed.current); }");
      expect(src).toContain("onShaken={shaken}");
    }
    // A new PIN refused: `go` empties the dots, so it fills them again for the shake.
    expect(LOCK).toMatch(/go\(Object\.assign\(\{\}, v, \{ step: "new" \}\), n\.retry\);\s*setDigits\(pin\);\s*setShakeKey/);
  });

  // Twelve keys to half and back on every fourth digit, 80 to 200ms apart.
  it("a PIN being checked greys nothing; one that cannot be typed greys every key but Back", () => {
    expect(keysOf({ count: 4 }).every((k) => !k.props.disabled)).toBe(true);
    const off = keysOf({ count: 2, disabled: true });
    expect(off.filter((k) => !k.props.disabled).map((k) => k.props.children)).toEqual(["Back"]);
    expect(LOCK).toContain("disabled={noPad} shakeKey={shakeKey}");
    expect(APPROVE).toContain("disabled={!!blocked} shakeKey={shakeKey}");
    expect(LOCK).not.toMatch(/disabled=\{busy \|\| noPad\}/);
    // So the two buttons under the lock's pad refuse in their handlers instead.
    expect(LOCK.match(/if \(!busyRef\.current\) go\(\{ kind: "pad", uid: view\.uid, mode: "check"/g)).toHaveLength(2);
  });

  // `opacity` is not in the shared transition and `filter` is, so a greyed key eases.
  it("greys through what the keys' own transition eases", () => {
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    const rule = /\.mgt-hover-scale, \.mgt-press \{\s*transition:([^;]+);/.exec(css)[1];
    expect(rule).toContain("filter var(--t-tap) var(--ease-out)");
    expect(rule).not.toContain("opacity");
    for (const k of keysOf({ count: 2, disabled: true }).filter((k) => k.props.disabled)) {
      expect(k.props.style.filter).toBe("opacity(0.5)");
      expect(k.props.style.opacity).toBeUndefined();
      expect(k.props.className).toBe("mgt-hover-scale");
    }
    for (const src of [LOCK, APPROVE, read("components/PinPad.jsx")]) {
      expect(src).toContain('const OFF = { filter: "opacity(0.5)", cursor: "default" };');
      expect(src).not.toContain("opacity: 0.5");
    }
  });
});
