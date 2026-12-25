// tests/toast-layer.test.js — v19.0.0 follow-up: the toasts, the Undo pill among
// them, stay on screen while the view under them scrolls (StatusToasts).
//
// The layer was absolute in the wrapper round the view, so it scrolled away with
// it: an Undo armed low on the List could not be seen. It is sticky now, and two
// facts make that invisible at rest: it takes no height, and it is the first thing
// in the wrapper. `StatusToasts` has no hooks, so it is called as the function it
// is and its element tree read.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { StatusToasts } from "../src/components/StatusToasts.jsx";
import { SP } from "../src/lib/constants.js";
import { appCode } from "./app-source.js";

const APP = appCode();
const flat = (s) => s.replace(/\s+/g, " ");
const SRC = flat(stripComments(readFileSync(new URL("../src/components/StatusToasts.jsx", import.meta.url), "utf8")).join("\n"));
const CSS = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

describe("the toast layer", () => {
  const layer = (o) => StatusToasts({ bookingsReady: true, onUndo: () => {}, stickAt: 6, ...o });

  it("sticks, where it would have scrolled away", () => {
    const { style } = layer().props;
    expect(style.position).toBe("sticky");
    expect(style.top).toBe(6);
    expect(layer({ stickAt: 0 }).props.style.top).toBe(0);
  });

  it("takes no room at all, so nothing under it moves", () => {
    const { style } = layer().props;
    expect(style.height).toBe(0);
    expect(style.flexShrink).toBe(0);
    ["padding", "margin", "border", "minHeight", "left", "right", "inset"].forEach((k) => expect(style).not.toHaveProperty(k));
  });

  it("has its space in the inner box: 480 of pill in 12 either side, 6 from the top", () => {
    const inner = layer().props.children;
    expect(inner.props.style).toMatchObject({ width: "100%", maxWidth: 504, boxSizing: "border-box", padding: "6px 12px 0" });
  });

  it("is over the view, takes no taps of its own, and is still the live region", () => {
    const { props } = layer();
    expect(props.style.zIndex).toBe(60);
    expect(props.style.pointerEvents).toBe("none");
    expect(props.role).toBe("status");
    expect(props["aria-live"]).toBe("polite");
  });

  it("lends its own box to the refusal toast, so the two stand in one place", () => {
    expect(SRC).toContain("return <div ref={anchorRef}");
    expect(APP).toContain("anchorRef={toastAnchorRef}");
    expect(APP).not.toContain("<div ref={toastAnchorRef}");
    expect(APP.match(/toastAnchorRef/g)).toHaveLength(3);
    expect(APP).toContain("const el=toastAnchorRef.current;");
  });
});

describe("where it stops", () => {
  // `LargerText` is `display: contents`: the layer's box is still the wrapper's first.
  it("is first in the wrapper, which does not clip it", () => {
    expect(flat(APP)).toContain('<div style={shellFixed?{position:"relative",flex:1,minHeight:split?0:"auto",display:"flex",flexDirection:"column"}:{position:"relative"}}><LargerText><StatusToasts');
  });

  it("clears the installed app's strip over a scrolled page", () => {
    const edge = Number(CSS.match(/:root\s*\{\s*--edge-h:\s*([1-9]\d*)px/)[1]);
    expect(SP.snug + 6).toBeGreaterThanOrEqual(edge);
  });

  it("is not moved in a split, where nothing under <main> scrolls", () => {
    expect(APP).toContain("stickAt={split?0:SP.snug}");
  });
});
