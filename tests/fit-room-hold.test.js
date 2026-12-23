// tests/fit-room-hold.test.js — v19.1.0 (/code-review): the rows hold still under a finger,
// and follow the screen again when it lifts. A booking dropped on another table takes the
// touched block out of the page, and a touch's end goes to that block alone: the window
// never heard it, and the rows stopped following until the next touch (measured on the
// tablet). useFitRoom itself runs here, on a small React and a page of plain objects.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ cells: [], i: 0, fx: [], ro: null }));
vi.mock("react", async (orig) => {
  const cell = (v) => { const k = h.i++; if (!(k in h.cells)) h.cells[k] = v; return k; };
  return Object.assign({}, await orig(), {
    useState: (v) => { const k = cell(v); return [h.cells[k], (n) => { h.cells[k] = typeof n === "function" ? n(h.cells[k]) : n; }]; },
    useRef: (v) => h.cells[cell({ current: v })],
    useCallback: (f) => h.cells[cell(f)],
    useEffect: (f) => { h.fx.push(f); },
    useLayoutEffect: (f) => { h.fx.push(f); },
  });
});
vi.mock("../src/lib/edge-scroll.js", async (orig) => Object.assign({}, await orig(), { scrollPort: () => port }));
vi.mock("../src/lib/after-frame.js", async (orig) => Object.assign({}, await orig(), { afterFrame: () => () => {} }));
const { useFitRoom: runHook } = await import("../src/hooks/useFitRoom.js");

const box = (more) => ({
  on: {},
  addEventListener(t, f) { (this.on[t] = this.on[t] || new Set()).add(f); },
  removeEventListener(t, f) { if (this.on[t]) this.on[t].delete(f); },
  tell(t, e) { [...(this.on[t] || [])].forEach((f) => f({ target: this, ...e })); },
  heard() { return Object.values(this.on).reduce((n, s) => n + s.size, 0); },
  getBoundingClientRect: () => ({ top: 0, bottom: 400, height: 400 }),
  clientTop: 0, scrollTop: 0, clientHeight: 400, offsetHeight: 400, previousElementSibling: null, parentElement: null,
  ...more,
});
let port, win, block, answers, stop;
beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(h, { cells: [], i: 0, fx: [], ro: null });
  answers = 0; port = box(); win = box(); block = box();
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", { documentElement: { clientWidth: 998, clientHeight: 507 }, body: {}, querySelector: () => null });
  vi.stubGlobal("getComputedStyle", () => ({ paddingBottom: "0px" }));
  vi.stubGlobal("ResizeObserver", class { constructor(f) { h.ro = f; } observe() {} disconnect() {} });
  const ref = (o) => ({ current: o });
  runHook({
    on: true, answer: () => ({ rowH: 40 + answers++ }), layout: "",
    cardRef: ref(box({ contains: (n) => n === block, closest: () => null })),
    boxRef: ref(box({ parentElement: port })), frameRef: ref(box()), keyBoxRef: ref(box()), keyRef: ref(box()),
  });
  stop = h.fx.map((f) => f()).filter(Boolean);
  answers = 0;
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
const moved = () => { h.ro(); vi.advanceTimersByTime(1000); return answers; };

describe("the rows and a finger on them", () => {
  it("follow what moved round them, once it has stopped", () => {
    expect(moved()).toBe(1);
  });
  it("wait for the lift, and land then", () => {
    win.tell("touchstart", { target: block, touches: [1] });
    expect(moved(), "a notice opened under a finger").toBe(0);
    win.tell("touchend", { target: block, touches: [] });
    vi.advanceTimersByTime(1000);
    expect(answers).toBeGreaterThan(0);
  });
  it("hear the lift from a block that has left the page", () => {
    win.tell("touchstart", { target: block, touches: [1] });
    block.tell("touchend", { touches: [] });       // the block alone: it is in no page any more
    vi.advanceTimersByTime(1000);
    answers = 0;
    expect(moved()).toBe(1);
    expect(block.heard(), "nothing left on the block").toBe(0);
  });
  it("wait for the last finger, wherever the others are", () => {
    win.tell("touchstart", { target: block, touches: [1] });
    win.tell("touchstart", { target: win, touches: [1, 2] });
    win.tell("touchend", { target: win, touches: [1] });
    expect(moved()).toBe(0);
    win.tell("touchend", { target: block, touches: [] });
    vi.advanceTimersByTime(1000);
    expect(answers).toBeGreaterThan(0);
  });
  it("leave nothing behind when the view goes", () => {
    win.tell("touchstart", { target: block, touches: [1] });
    stop.forEach((f) => f());
    expect(block.heard() + win.heard()).toBe(0);
  });
});
