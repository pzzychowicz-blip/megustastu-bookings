// tests/page-size.test.js — v19.1.0 (/code-review): turn an iPhone while its keyboard is going
// down and the app could keep the phone's layout on its side; turn an iPad with one up and it
// came back in the compact layout. The numbers are the simulators' own (iOS 27.3).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { stripComments } from "../scripts/strip-comments.mjs";

const box = vi.hoisted(() => ({ cells: [], at: 0, effects: [] }));
vi.mock("react", async (orig) => Object.assign({}, await orig(), {
  useState: (init) => {
    const i = box.at++;
    if (!(i in box.cells)) box.cells[i] = typeof init === "function" ? init() : init;
    return [box.cells[i], (next) => { box.cells[i] = typeof next === "function" ? next(box.cells[i]) : next; }];
  },
  useEffect: (fn) => { box.effects.push(fn); },
}));

import { grownTo, pageH, pageW } from "../src/lib/page-size.js";
import { useWinH as runHeight } from "../src/hooks/useWinH.js";
import { useWinW as runWidth } from "../src/hooks/useWinW.js";

const win = (inner, page) => ({
  innerWidth: inner[0], innerHeight: inner[1],
  document: { documentElement: { clientWidth: page[0], clientHeight: page[1] } },
});

describe("the page's size", () => {
  it("is the page's own while the window lags behind it in a turn", () => {
    const phone = win([402, 402], [874, 402]);
    expect([pageW(phone), pageH(phone)]).toEqual([874, 402]);
    const pad = win([1032, 502], [1032, 941]);
    expect([pageW(pad), pageH(pad)]).toEqual([1032, 941]);
  });
  it("is the window's where the two differ by a scrollbar or a browser's bars", () => {
    const pc = win([612, 900], [597, 900]);
    expect(pageW(pc)).toBe(612); // as `@media (min-width: 600px)` counts it
    const tab = win([998, 570], [998, 507]);
    expect(pageH(tab)).toBe(570);
  });
  it("is the window's without a page to ask", () => {
    expect(pageW({ innerWidth: 1200, innerHeight: 800 })).toBe(1200);
    expect(pageH({ innerWidth: 1200, innerHeight: 800, document: { documentElement: {} } })).toBe(800);
  });
  it("grows back by a keyboard, never by the browser's bars, and never shrinks", () => {
    expect([grownTo(502, 1000), grownTo(507, 570), grownTo(1000, 502)]).toEqual([1000, 507, 1000]);
  });
});

describe("the two hooks that hold it", () => {
  let page, heard;
  const send = (where, name, inner, size) => {
    Object.assign(page, { innerWidth: inner[0], innerHeight: inner[1] });
    Object.assign(page.document.documentElement, { clientWidth: size[0], clientHeight: size[1] });
    heard[where + ":" + name]?.();
  };
  function mount(hook, size) {
    heard = {};
    const on = (where) => ({
      addEventListener: (name, fn) => { heard[where + ":" + name] = fn; },
      removeEventListener: (name, fn) => { if (heard[where + ":" + name] === fn) delete heard[where + ":" + name]; },
    });
    page = Object.assign(win(size, size), on("win"), { visualViewport: on("vv") });
    vi.stubGlobal("window", page);
    Object.assign(box, { cells: [], at: 0, effects: [] });
    hook();
    const off = box.effects.map((fn) => fn());
    return { now: () => { box.at = 0; return hook(); }, off: () => off.forEach((fn) => fn && fn()) };
  }
  beforeEach(() => { vi.unstubAllGlobals(); });

  it("a phone turned as its keyboard goes gets the width of its side", () => {
    const w = mount(runWidth, [402, 812]);
    send("win", "resize", [402, 402], [874, 402]);
    expect(w.now()).toBe(874);
  });
  it("an iPad turned with its keyboard up is as tall as its page once the keyboard has gone", () => {
    const h = mount(runHeight, [1032, 1344]);
    send("vv", "resize", [1032, 941], [1032, 941]); // the keyboard comes up: nothing moves behind the form
    expect(h.now()).toBe(1344);
    send("win", "resize", [1376, 502], [1376, 502]); // turned
    send("vv", "resize", [1376, 1000], [1376, 1000]); // and gone: no `resize` on the window
    expect(h.now()).toBe(1000);
    h.off();
    expect(Object.keys(heard)).toEqual([]);
  });
});

it("nothing else in src asks the window how big the page is", () => {
  const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(d, e.name)) : [join(d, e.name)]);
  const asks = files("src").filter((f) => /\.jsx?$/.test(f) && /\binner(Width|Height)\b/.test(stripComments(readFileSync(f, "utf8")).join("\n")));
  // edge-scroll wants the bottom of what can be seen NOW, under a browser's bars.
  expect(asks.sort()).toEqual([join("src", "lib", "edge-scroll.js"), join("src", "lib", "page-size.js")]);
});
