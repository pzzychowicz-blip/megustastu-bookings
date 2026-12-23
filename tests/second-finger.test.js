// tests/second-finger.test.js — v19.1.0 (/code-review): a drag belongs to the finger that
// started it. On the tablet a second finger on the Timeline's row edge grew every row, on
// the split's divider it took the divider with it, and lifting it, there and on the inbox's
// edge, ended the first one's drag. The components' own handlers run here, on a small React.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stripComments } from "../scripts/strip-comments.mjs";

const h = vi.hoisted(() => ({ cells: [], i: 0 }));
vi.mock("react", async (orig) => {
  const cell = (v) => { const k = h.i++; if (!(k in h.cells)) h.cells[k] = v; return k; };
  return Object.assign({}, await orig(), {
    useRef: (v) => h.cells[cell({ current: v })],
    useState: (v) => { const k = cell(v); return [h.cells[k], (n) => { h.cells[k] = n; }]; },
    useLayoutEffect: () => {},
  });
});
const { RowEdge } = await import("../src/components/RowEdge.jsx");
const { SplitLayout } = await import("../src/components/SplitLayout.jsx");
const { PanelFrame } = await import("../src/components/PanelFrame.jsx");

beforeEach(() => { h.cells = []; h.i = 0; });
const target = { setPointerCapture: () => {}, releasePointerCapture: () => {} };
const at = (id, y, more) => ({ pointerId: id, pointerType: "touch", button: 0, buttons: 1, clientX: y, clientY: y, target, currentTarget: target, ...more });

describe("the Timeline's row edge", () => {
  const drags = [], kept = [];
  const props = () => { h.i = 0; return RowEdge({ rowH: 44, rows: 10, onDrag: (px) => drags.push(px), onSet: (px) => kept.push(px) }).props; };
  beforeEach(() => { drags.length = 0; kept.length = 0; });
  it("follows the finger that took it, whatever a second one does", () => {
    props().onPointerDown(at(1, 400));
    props().onPointerMove(at(1, 440));
    expect(drags).toEqual([48]);
    props().onPointerDown(at(2, 400));
    props().onPointerMove(at(2, 300));
    props().onPointerUp(at(2, 300));
    props().onPointerMove(at(1, 440));
    expect(drags, "nothing moved, nothing ended").toEqual([48]);
    props().onPointerMove(at(1, 460));
    props().onPointerUp(at(1, 460));
    expect(drags).toEqual([48, 50, null]);
    expect(kept).toEqual([50]);
  });
  it("is free again for the next finger, whichever it is", () => {
    props().onPointerDown(at(1, 400));
    props().onPointerCancel(at(1, 400));
    props().onPointerDown(at(7, 400));
    props().onPointerMove(at(7, 380));
    props().onLostPointerCapture(at(7, 380));
    expect(kept).toEqual([42]);
  });
});

describe("the split's divider", () => {
  const kept = [];
  const divider = () => {
    h.i = 0;
    const root = SplitLayout({ ratio: 0.5, onRatio: (r) => kept.push(r), paneA: null, paneB: null });
    const wrap = h.cells.find((c) => c && typeof c === "object" && "current" in c);
    wrap.current = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }) };
    return root.props.children.find((c) => c && c.props && c.props.onPointerDown).props;
  };
  beforeEach(() => { kept.length = 0; });
  it("stays with its finger, and a second one lifting does not let it go", () => {
    divider(); // the first render, so the box is there
    divider().onPointerDown(at(1, 500));
    divider().onPointerMove(at(1, 560));
    divider().onPointerDown(at(2, 700));
    divider().onPointerMove(at(2, 300));
    divider().onPointerUp(at(2, 300));
    expect(kept).toEqual([]);
    divider().onPointerMove(at(1, 600));
    divider().onPointerUp(at(1, 600));
    expect(kept).toEqual([0.6]);
  });
});

describe("the inbox's window", () => {
  const kept = [];
  let onSwap = null;
  const parts = () => {
    h.i = 0;
    const frame = { box: null, onBox: (b) => kept.push(b), onSwap, onLive: () => {} };
    const root = PanelFrame({ frame, view: { w: 998, h: 507 }, mob: false, width: 1060, height: 491, children: null });
    h.cells[0].current = { getBoundingClientRect: () => ({ left: 16, top: 8, width: 966, height: 491 }) };
    return { bar: root.props.children[0].props, edge: root.props.children[1].find((g) => g.key === "e").props };
  };
  const onBar = { setPointerCapture: () => {}, hasAttribute: () => true, closest: (q) => (q === "[data-panel-bar]" ? onBar : null) };
  const press = (id, x) => ({ ...at(id, x), clientY: 20, target: onBar });
  beforeEach(() => { kept.length = 0; onSwap = null; });
  // The double tap acts at the lift, and the tap's own click comes some 80ms later, to
  // whatever slid under the finger: on the tablet that was the ✕, and the window closed.
  // The pressed node hears its `touchend` even when the change of size took it out of the
  // page, and there nobody else does (measured on the tablet).
  it("a double tap that moves the window keeps the click that follows it to itself", () => {
    let swaps = 0;
    onSwap = () => { swaps++; };
    const lift = (id, t, pointerType) => {
      let stopped = 0, heard = null;
      const node = { closest: onBar.closest, addEventListener: (type, f, o) => { expect([type, o]).toEqual(["touchend", { once: true, passive: false }]); heard = f; } };
      parts().bar.onPointerDown({ ...press(id, 900), target: node, pointerType: pointerType || "touch" });
      parts().bar.onPointerUp({ ...press(id, 900), timeStamp: t });
      if (heard) heard({ cancelable: true, preventDefault: () => { stopped++; } });
      return stopped;
    };
    expect([lift(1, 1000), swaps], "the first tap is an ordinary one").toEqual([0, 0]);
    expect([lift(2, 1150), swaps], "the second moves the window, and its click stops here").toEqual([1, 1]);
    expect([lift(3, 3000), swaps], "the next tap is an ordinary one again").toEqual([0, 1]);
    expect([lift(4, 4000, "mouse"), lift(5, 4100, "mouse"), swaps], "a mouse's click goes to the bar that holds it").toEqual([0, 0, 2]);
    onSwap = null;
    expect([lift(6, 5000), lift(7, 5100)], "with nowhere to go nothing moves, so nothing is stopped").toEqual([0, 0]);
  });
  it("an edge goes on with its finger once a second one has lifted", () => {
    parts().edge.onPointerDown(at(1, 982));
    parts().edge.onPointerMove(at(1, 942));
    parts().edge.onPointerDown(at(2, 942));
    parts().edge.onPointerMove(at(2, 800));
    parts().edge.onPointerUp(at(2, 800));
    parts().edge.onLostPointerCapture(at(2, 800));
    expect(kept, "nothing ended").toEqual([]);
    parts().edge.onPointerMove(at(1, 902));
    parts().edge.onPointerUp(at(1, 902));
    expect(kept.map((b) => b.w)).toEqual([886]);
  });
  it("and so does the bar, when the browser takes the second one for its own", () => {
    parts().edge.onPointerDown(at(1, 982)); // smaller first, or the window has nowhere to go
    parts().edge.onPointerMove(at(1, 782));
    parts().bar.onPointerDown(press(3, 300));
    parts().bar.onPointerCancel(press(3, 300));
    parts().edge.onPointerUp(at(1, 782));
    expect(kept.map((b) => b.w)).toEqual([766]);
    parts().bar.onPointerDown(press(4, 300));
    parts().bar.onPointerCancel(press(5, 500));
    parts().bar.onLostPointerCapture(press(5, 500));
    expect(h.cells[1].current, "the first still has it").toMatchObject({ id: 4 });
    parts().bar.onPointerCancel(press(4, 300));
    expect(h.cells[1].current).toBe(null);
  });
});

describe("the floor plan editor", () => {
  const src = stripComments(readFileSync("src/components/FloorPlanEditor.jsx", "utf8")).join("\n");
  it("keeps the pointer with the drag and the pan, and asks it on every move and release", () => {
    expect(src).toContain("dragRef.current = { id: e.pointerId,");
    expect(src).toContain("panRef.current = { id: e.pointerId,");
    expect(src).toContain("if(!d || e.pointerId !== d.id) return;");
    expect(src).toContain("if(e.pointerId !== panRef.current.id) return;");
    expect(src).toMatch(/function onUp\(e\)\{\s*const g = panRef\.current \|\| dragRef\.current;\s*if\(g && e\.pointerId !== g\.id\) return;/);
  });
  it("a second finger starts nothing, and a lone one always can", () => {
    expect(src).toContain("function secondFinger(e){ return !e.isPrimary && !!(dragRef.current || panRef.current); }");
    expect(src.match(/secondFinger\(e\)\) return;/g)).toHaveLength(2);
  });
});
