// tests/block-face.test.js — v19.3.0 (#17)
//
// What a Timeline block shows, run rather than read. The ladder and the seated layout have
// their own cases in block-layout.test.js; these are the choices `blockFace` makes between
// them, and what the block is called when it is read aloud.
import { describe, it, expect, beforeAll } from "vitest";
import { blockFace, blockSays } from "../src/lib/block-face.js";
import { chipRoomFor, railFlagsOf } from "../src/components/blockFlags.jsx";
import { TL_NORMAL, TL_LARGE, sizedTo, shortChipFits, FLAG_PX, CLASH_PX, HANDLE_W, HANDLE_GAP, SHORT_END } from "../src/lib/timeline-look.js";
import { setWeekHours, setActiveDayHours } from "../src/lib/constants.js";

const DAY = "2027-06-16";
const booking = (more) => ({ id: "a", name: "Ana Prou", date: DAY, time: "20:00", size: 2, duration: 90, status: "confirmed", tables: ["3"], ...more });
const FIT = sizedTo(TL_NORMAL, 28), ROW = sizedTo(TL_NORMAL, 44);
const face = (b, { px = 2, now = 19 * 60, sz = ROW, room = Infinity, ...marks } = {}) => blockFace(
  b, { nowMins: now, today: DAY, totalMins: 600, pxPerMin: px, roomPx: room, sz },
  { warn: null, clash: null, late: null, flags: railFlagsOf(b, marks.noShows || 0, marks.warn, "€"), showChip: false, freeMin: null, namePx: 78, ...marks }
);
const ks = (f) => f.railFlags.map((x) => x.k);

beforeAll(() => { setWeekHours(null); setActiveDayHours(DAY); });

describe("the border", () => {
  const warn = { overdue: true, next: "Ben", nextTime: "21:00" }, soon = { ...warn, overdue: false };
  it("a double-booking outranks an overstay, and an overstay a late party", () => {
    expect(face(booking(), { clash: { names: ["B"], tables: [] }, warn: soon, late: "warn" }).rim).toBe("var(--tl-block-warn)");
    expect(face(booking(), { warn, late: "warn" }).rim).toBe("var(--tl-block-warn)");
    expect(face(booking(), { warn: soon, late: "warn" }).rim).toBe("var(--tl-block-warn-soon)");
    expect(face(booking(), { late: "noshow" }).rim).toBe("var(--tl-block-late)");
    expect(face(booking()).rim).toBeNull();
  });
});

describe("what a short row gives up, in order (v19.1.0, Patryk)", () => {
  const b = booking({ deposit: 20, _locked: true });
  const at = (px) => face(b, { px, sz: FIT, showChip: shortChipFits(90 * px, false, FIT) });
  it("the Assign button first, the flags next, the start time last", () => {
    const wide = at(4), narrower = at(2.2), tablet = at(1.8), least = at(1.6);
    expect([wide.hasHandle, ks(wide)]).toEqual([true, ["dep", "lock"]]);
    expect([narrower.hasHandle, ks(narrower)]).toEqual([false, ["dep", "lock"]]);
    expect([tablet.hasHandle, ks(tablet), tablet.showRing]).toEqual([false, ["dep"], true]);
    expect([least.hasHandle, ks(least)]).toEqual([false, []]);
    expect(shortChipFits(90 * 1.6, false, FIT)).toBe(true);
    expect(shortChipFits(90 * 1.5, false, FIT)).toBe(false);
  });
  it("only a party still to come gives its button up", () => {
    expect(face(booking({ status: "completed" }), { px: 1, sz: FIT }).hasHandle).toBe(true);
    expect(face(booking(), { px: 1, sz: FIT }).hasHandle).toBe(false);
    expect(face(booking(), { px: 1 }).hasHandle).toBe(true);
  });
  it("and is one line, where a taller one without the chip is two", () => {
    expect(face(booking(), { sz: FIT }).twoLine).toBe(false);
    expect(face(booking()).twoLine).toBe(true);
    expect(face(booking(), { showChip: true }).twoLine).toBe(false);
  });
});

describe("a seated party", () => {
  const b = booking({ status: "seated", originalDuration: 90 });
  it("has its outline up to its booked end, and no further than the next party", () => {
    expect(face(b, { now: 20 * 60 + 30 }).restPx).toBe(120);
    expect(face(b, { now: 20 * 60 + 30, room: 50 }).restPx).toBe(50);
    expect(face(b, { now: 22 * 60 }).restPx, "overstayed").toBe(0);
  });
  it("its button takes from the line only what the block has reached of it", () => {
    const early = face(b, { now: 20 * 60 + 30 }), late = face(b, { now: 21 * 60 + 25 });
    expect([early.hasHandle, early.slotPx]).toEqual([true, early.nameOut ? HANDLE_GAP : SHORT_END]);
    expect(late.slotPx).toBe(HANDLE_W + HANDLE_GAP - 10);
    expect(early.overPx).toBe(-120);
    expect(face(b, { now: 20 * 60 + 30, late: "warn" }).overPx, "less the border").toBe(-123);
  });
});

describe("the room a start-time chip needs", () => {
  it("is counted from the flags the block draws, one by one", () => {
    const bare = chipRoomFor(booking(), 0, null, false, ROW);
    for (const [b, noShows, warn] of [
      [booking({ deposit: 5 }), 0, null], [booking({ _locked: true, preferredTables: ["1"] }), 3, null],
      [booking({ deposit: 5, preference: "indoor" }), 2, { overdue: true, next: "B", nextTime: "21:00" }],
    ]) expect(chipRoomFor(b, noShows, warn, false, ROW)).toBe(bare + FLAG_PX * railFlagsOf(b, noShows, warn, "€").length);
    expect(chipRoomFor(booking(), 0, null, true, ROW)).toBe(bare + CLASH_PX);
    expect(chipRoomFor(booking(), 0, null, false, sizedTo(TL_LARGE, 52))).toBeGreaterThan(bare);
  });
});

describe("the block, read aloud", () => {
  it("says the state its marks show", () => {
    const says = (m) => blockSays(booking(), { tags: "", clash: null, warn: null, late: null, ...m });
    const plain = says({});
    expect(plain).toContain("Ana Prou");
    expect(says({ clash: {} })).toBe(plain + ", double-booked");
    expect(says({ warn: {}, late: "warn" })).toBe(plain + ", overstaying, running late");
    expect(says({ late: "noshow" })).toBe(plain + ", not arrived");
    expect(says({ tags: "Nut · sesame · Birthday" })).toBe(plain + ", tagged Nut, sesame, Birthday");
  });
});
