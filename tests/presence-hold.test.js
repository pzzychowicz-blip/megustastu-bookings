// tests/presence-hold.test.js — v19.1.0 (/code-review): a window opened again before it
// had gone is drawn, whatever the old exit's timer does. On the tablet that timer came
// due while the new window was still being built, and fired before its cleanup could run:
// the page stayed inert under nothing. ModalPresence itself runs here, on a small React.
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ cells: [], i: 0, fx: [], set: false, holds: [] }));
vi.mock("react", async (orig) => {
  const cell = (init) => { const k = h.i++; if (!(k in h.cells)) h.cells[k] = init(); return k; };
  const eff = (fn, deps) => {
    const k = cell(() => ({ deps: null, stop: null })), c = h.cells[k];
    if (!c.deps || deps.some((d, n) => !Object.is(d, c.deps[n]))) h.fx.push(() => { if (c.stop) c.stop(); c.deps = deps; c.stop = fn() || null; });
  };
  return Object.assign({}, await orig(), {
    useState: (v) => {
      const k = cell(() => (typeof v === "function" ? v() : v));
      return [h.cells[k], (n) => { if (!Object.is(n, h.cells[k])) { h.cells[k] = n; h.set = true; } }];
    },
    useRef: (v) => h.cells[cell(() => ({ current: v }))],
    useEffect: eff,
  });
});
// A hold is only ever fired by the test: due, and not stopped by then.
vi.mock("../src/lib/after-frame.js", async (orig) => Object.assign({}, await orig(), {
  afterFrame: (fn) => { const hold = { fn, on: true }; h.holds.push(hold); return () => { hold.on = false; }; },
}));
const { ModalPresence } = await import("../src/components/atoms.jsx");

const due = () => h.holds.filter((x) => x.on).forEach((x) => { x.on = false; x.fn(); });
// One commit: the render, again while it sets its own state, then its effects.
const commit = (show) => {
  let out;
  do { h.set = false; h.i = 0; h.fx = []; out = ModalPresence({ show, children: show ? "window" : null }); } while (h.set);
  h.fx.forEach((f) => f());
  return out;
};
const settle = (show) => { let out; do { out = commit(show); } while (h.set); return out; };
beforeEach(() => { h.cells = []; h.holds = []; });

describe("a window's exit", () => {
  it("holds it until the exit has played, then lets it go", () => {
    expect(settle(true).props.children).toBe("window");
    expect(settle(false).props.value.leaving).toBe(true);
    due();
    expect(settle(false)).toBe(null);
  });
  it("cannot take away the window opened again meanwhile", () => {
    settle(true);
    const old = settle(false).key;
    commit(true);                          // opened again: this commit's effects have run…
    due();                                 // …and the old hold is due before the next render
    const now = settle(true);
    expect(now, "the page is inert under it, so it has to be there").not.toBe(null);
    expect(now.props.value.leaving).toBe(false);
    expect(now.key, "and it is a new one").not.toBe(old);
  });
  it("still plays for that window, and lets it go as well", () => {
    settle(true); settle(false); commit(true); due(); settle(true);
    expect(settle(false).props.value.leaving).toBe(true);
    due();
    expect(settle(false)).toBe(null);
  });
});
