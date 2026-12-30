// @vitest-environment happy-dom
//
// tests/keep-place.test.js — v19.3.3 (Patryk): a view comes back where it was left
// (`useKeepPlace`). The hook itself runs here, in a page whose heights are given; the real
// ones are tests/e2e/comes-back.spec.js.
import { beforeEach, describe, expect, it } from "vitest";
import { mountHook } from "./hook-rig.js";
import { useKeepPlace } from "../src/hooks/useKeepPlace.js";

// A scroller whose top is at 100 on the screen, with `above` px of notices over the view.
let port, root, above, room;
beforeEach(() => {
  document.body.innerHTML = "";
  port = document.createElement("main");
  port.style.overflowY = "auto";
  root = document.createElement("div");
  port.append(root); document.body.append(port);
  above = 0; room = 1000;
  let top = 0;
  Object.defineProperty(port, "scrollTop", { get: () => top, set: (v) => { top = Math.max(0, Math.min(room, v)); } });
  port.getBoundingClientRect = () => ({ top: 100 });
  root.getBoundingClientRect = () => ({ top: 100 + above - top });
});
const show = (place, date = "2026-12-30") => mountHook((a) => useKeepPlace({ current: root }, place, a.date), { date }, { strict: true });
// The List left at `at`, another view that lets the page scroll only `other` px, and back.
async function away(at, { other = 0, meanwhile = () => {}, date } = {}) {
  const place = { current: {} };
  const list = await show(place);
  port.scrollTop = at;
  await list.unmount();
  room = other; port.scrollTop = Math.min(port.scrollTop, other); room = 1000;
  meanwhile();
  await show(place, date);
  return port.scrollTop;
}

describe("a view's place", () => {
  it("is put back after a view with nothing to scroll", async () => { expect(await away(300)).toBe(300); });
  it("is put back after one that was scrolled somewhere else", async () => {
    expect(await away(300, { other: 900, meanwhile: () => { port.scrollTop = 800; } })).toBe(300);
  });
  it("is the view's own, whatever the notices above it have done", async () => {
    expect(await away(300, { meanwhile: () => { above = 90; } })).toBe(390);
  });
  it("is the very top for a view left there, so a new notice is seen", async () => {
    expect(await away(0, { other: 200, meanwhile: () => { port.scrollTop = 200; above = 90; } })).toBe(0);
  });
  it("is one day's: another day stays where the page is", async () => {
    expect(await away(300, { other: 50, date: "2026-12-31" })).toBe(50);
  });
});
