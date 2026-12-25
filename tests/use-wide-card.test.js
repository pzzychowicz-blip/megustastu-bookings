// @vitest-environment happy-dom
// tests/use-wide-card.test.js — v19.3.0 (#5)
//
// Walk-in and Assign open wide on a short screen, and the screen can change under them:
// a phone or a tablet is turned, or a keyboard takes its room. Both arrive as a `resize`.
// Measured before the fix: the tablet turned on its side with Walk-in open kept the narrow
// window and showed 0 of 13 tables, where one opened there showed all of them.
import { describe, it, expect } from "vitest";
import { bench, happens, mountHook } from "./hook-rig.js";
import { useWideCard } from "../src/hooks/useWideCard.js";

bench(new Date(2026, 11, 25, 18, 0));
const page = (w, h) => { window.innerWidth = w; window.innerHeight = h; };
const becomes = (w, h) => happens(() => { page(w, h); window.dispatchEvent(new Event("resize")); });
const openAt = (w, h) => { page(w, h); return mountHook(() => ({ wide: useWideCard() }), {}, { strict: true }); };

describe("the wide window follows the device it is open on", () => {
  it("the tablet turned on its side with the window open, and back", async () => {
    const rig = await openAt(570, 935);
    expect(rig.now.wide).toBe(false);
    await becomes(998, 507);
    expect(rig.now.wide).toBe(true);
    await becomes(570, 935);
    expect(rig.now.wide).toBe(false);
  });
  it("a phone too, in the page Chrome leaves it there as well", async () => {
    for (const side of [[956, 440], [826, 378]]) {
      const rig = await openAt(440, 840);
      expect(rig.now.wide).toBe(false);
      await becomes(...side);
      expect(rig.now.wide, side.join(" x ")).toBe(true);
    }
  });
  it("never a keyboard, which takes height alone: nothing moves under the field being typed in", async () => {
    const tall = await openAt(1280, 800);
    await becomes(1280, 450);
    expect(tall.now.wide).toBe(false);
    const short = await openAt(998, 570);
    await becomes(998, 240);
    expect(short.now.wide).toBe(true);
  });
});
