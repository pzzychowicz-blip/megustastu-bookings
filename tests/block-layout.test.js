// tests/block-layout.test.js
// v17.9.1 — the timeline block's width ladder (src/lib/block-layout.js).
//
// This exists because the live app cannot exercise the interesting cases. The
// timeline's zoom steps move a block 108px → 162px → 216px, so the rungs where
// exactly one or two flags survive fall BETWEEN two zoom levels and are
// unreachable by clicking. Both endpoints were verified in DEV and both match;
// everything in between is verified here.
//
// The rule under test is not "does it fit" — that is arithmetic. It is WHICH
// marker disappears first, which is a judgement about what a busy restaurant can
// least afford to lose, and the kind of thing a later reorder breaks silently.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { visibleRail, twoLineBlock, nameOutside, seatedLayout, tapPads, roomAfter } from "../src/lib/block-layout.js";
import { stripComments } from "../scripts/strip-comments.mjs";
import { timelineCode } from "./timeline-source.js";

// The measured widths from lib/timeline-look.js. Duplicated deliberately: this file
// tests the LADDER, not the measurements, and pinning them here means a retune
// of the real constants cannot quietly change what these cases assert.
const RING = 24;
const FLAG = 15;
const FIXED = 41 + 55;   // HANDLE_PX + NAME_MIN_PX, no chip

// Rail order (left → right on the block), with the drop priority TimelineView
// assigns. Lowest `keep` survives longest. v18.2.0 phase 22 (Patryk): deposit
// and the new indoor/outdoor preference are the last flags to drop — only the
// ring and overstaying outlast them. The "fixture matches the component" test
// at the bottom reads `railFlagsOf` so this list cannot drift from it.
const RAIL = [
  { k: "dep", keep: 2 },    // deposit
  { k: "zone", keep: 3 },   // prefers indoor / outdoor (v18.2.0)
  { k: "pref", keep: 6 },   // preferred tables — first to drop
  { k: "lock", keep: 5 },   // locked
  { k: "ns", keep: 4 },     // repeat no-show
  { k: "over", keep: 1 }    // overstaying      — the most urgent
];

const ks = (r) => r.flags.map((f) => f.k);

describe("visibleRail — the ladder", () => {
  it("drops everything but the name and handle on the narrowest block", () => {
    // 108px is the real width of a 90-minute booking at 1× zoom, measured live.
    const r = visibleRail(108, FIXED, RING, FLAG, RAIL);
    expect(r.showRing).toBe(false);
    expect(ks(r)).toEqual([]);
  });

  it("gives the party-size ring back before any flag", () => {
    // room = 24 — exactly the ring, nothing left over.
    const r = visibleRail(FIXED + RING, FIXED, RING, FLAG, RAIL);
    expect(r.showRing).toBe(true);
    expect(ks(r)).toEqual([]);
  });

  it("keeps the OVERSTAY flag when only one fits — not the deposit", () => {
    // The case the UI cannot reach, and the whole point of the ordering: the
    // marker that survives longest is the one saying someone is sitting in a
    // table the next booking needs, not the one saying money was taken.
    const r = visibleRail(FIXED + RING + FLAG, FIXED, RING, FLAG, RAIL);
    expect(r.showRing).toBe(true);
    expect(ks(r)).toEqual(["over"]);
  });

  it("then deposit and the indoor/outdoor preference, before every other flag (v18.2.0)", () => {
    const two = visibleRail(FIXED + RING + FLAG * 2, FIXED, RING, FLAG, RAIL);
    expect(ks(two)).toEqual(["dep", "over"]);
    const three = visibleRail(FIXED + RING + FLAG * 3, FIXED, RING, FLAG, RAIL);
    expect(ks(three)).toEqual(["dep", "zone", "over"]);
    const four = visibleRail(FIXED + RING + FLAG * 4, FIXED, RING, FLAG, RAIL);
    expect(ks(four)).toEqual(["dep", "zone", "ns", "over"]);
    const five = visibleRail(FIXED + RING + FLAG * 5, FIXED, RING, FLAG, RAIL);
    expect(ks(five)).toEqual(["dep", "zone", "lock", "ns", "over"]);
  });

  it("shows the whole rail once there is room, in RAIL order", () => {
    const r = visibleRail(FIXED + RING + FLAG * 6, FIXED, RING, FLAG, RAIL);
    expect(r.showRing).toBe(true);
    expect(ks(r)).toEqual(["dep", "zone", "pref", "lock", "ns", "over"]);
  });

  it("renders survivors in RAIL order, never in priority order", () => {
    // The specific regression this guards: returning the sorted slice would put
    // the deposit to the RIGHT of the preference on a narrow block and to its
    // LEFT on a wide one, so the rail's layout would depend on the zoom level.
    const r = visibleRail(FIXED + RING + FLAG * 3, FIXED, RING, FLAG, RAIL);
    expect(ks(r)).toEqual(["dep", "zone", "over"]);
    expect(ks(r)).not.toEqual(["over", "dep", "zone"]);
  });
});

describe("visibleRail — edges", () => {
  it("never returns a negative count on a zero- or sub-zero-width block", () => {
    for (const w of [0, 1, 40, -20]) {
      const r = visibleRail(w, FIXED, RING, FLAG, RAIL);
      expect(r.showRing).toBe(false);
      expect(r.flags).toEqual([]);
    }
  });

  it("handles a block with no active flags", () => {
    const r = visibleRail(400, FIXED, RING, FLAG, []);
    expect(r.showRing).toBe(true);
    expect(r.flags).toEqual([]);
  });

  it("treats a missing flag list as empty rather than throwing", () => {
    // The WaitGhost call site passes [], but a future caller may pass nothing.
    expect(visibleRail(400, FIXED, RING, FLAG, undefined).flags).toEqual([]);
  });

  it("charges the start-time chip against the same budget", () => {
    // A block wide enough for the ring loses it again once a chip is added, and
    // that is correct: the chip is decided for the whole day by `chipsOn`, so
    // from this function's side it is simply more fixed cost.
    const w = FIXED + RING;
    expect(visibleRail(w, FIXED, RING, FLAG, RAIL).showRing).toBe(true);
    expect(visibleRail(w, FIXED + 42, RING, FLAG, RAIL).showRing).toBe(false);
  });

  it("passes the caller's own flag objects through untouched", () => {
    // TimelineView hangs `title` and a JSX `icon` off each entry; this function
    // must not rebuild them, or the icons would be recreated every render.
    const icon = {};
    const r = visibleRail(400, FIXED, RING, FLAG, [{ k: "dep", keep: 5, icon }]);
    expect(r.flags[0].icon).toBe(icon);
  });
});

describe("the fixture matches the component (v18.2.0 phase 22)", () => {
  // RAIL above is a copy of `railFlagsOf` (blockFlags.jsx), and a copy of an
  // order is the kind of thing that drifts: this reads the component's own
  // keys and priorities, in rail order, and compares.
  const tv = timelineCode();
  // v18.4.0: the list is in blockFlags.jsx, which the printed timeline reads too.
  const bf = stripComments(readFileSync(new URL("../src/components/blockFlags.jsx", import.meta.url), "utf8")).join("\n");
  const body = bf.slice(bf.indexOf("function railFlagsOf("));

  it("same keys, same order, same drop priority", () => {
    const found = [...body.matchAll(/\{ k: "(\w+)", keep: (\d+)/g)].map((m) => ({ k: m[1], keep: Number(m[2]) }));
    expect(found).toEqual(RAIL);
  });

  it("the chip's room is counted from the SAME list the rail draws", () => {
    // How much each flag adds is run in tests/block-face.test.js.
    expect(bf).toMatch(/function chipRoomFor\(b, noShows, warn, clash, sz\) \{\s*return chipRoom\(railFlagsOf\(b, noShows, warn, ""\)\.length, clash, sz\);/);
    expect(tv).toContain("flags: railFlagsOf(b, noShows, warn, currency), showChip,");
  });

  it("there is ONE list, in its own module, and the grid imports it", () => {
    expect(tv).not.toMatch(/function railFlagsOf\(/);
    expect(tv).toMatch(/import \{ [^}]*railFlagsOf[^}]* \} from "\.\/blockFlags";/);
  });

  // v18.14.0 (correction 23, Patryk): a key missing from the slots is a flag that is
  // counted against the block's width and never drawn, and nothing would say so.
  it("every flag has a slot, in rail order", () => {
    const keys = [...bf.match(/export const RAIL_KEYS = \[([^\]]*)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
    expect(keys).toEqual(RAIL.map((f) => f.k));
  });

  it("the flags, the clash mark, the ring and the pill open sideways, and none snaps", () => {
    expect(tv).toMatch(/<Reveal key=\{k\} horizontal speed="shift" show=\{!!f\} style=\{\{ flexShrink: 0 \}\}>/);
    expect(tv).toMatch(/<Reveal horizontal speed="shift" show=\{!!clash\} style=\{\{ flexShrink: 0 \}\}>/);
    expect(tv).toMatch(/<Reveal horizontal speed="shift" show=\{showRing\} style=\{\{ flexShrink: 0 \}\}>/);
    expect(tv).toMatch(/<Reveal horizontal speed="shift" show=\{freeMin != null\} style=\{\{ flexShrink: 0 \}\}>/);
    expect(tv).not.toContain("railFlags.map(");
  });
});

// v18.14.0 (D1): the rule is Patryk's, and each half of it fails without a sound.
// A seated block on two lines reopens v16.0.0; a mixed grid is the v16.0.0 defect.
describe("two-line blocks", () => {
  const tv = timelineCode();

  it("a day without chips puts every confirmed and pending block on two lines", () => {
    expect(twoLineBlock("confirmed", false)).toBe(true);
    expect(twoLineBlock("pending", false)).toBe(true);
  });
  it("a block wearing its chip stays on one line", () => {
    expect(twoLineBlock("confirmed", true)).toBe(false);
    expect(twoLineBlock("pending", true)).toBe(false);
  });
  it("seated and completed blocks never go to two lines", () => {
    for (const s of ["seated", "completed", "cancelled"]) expect(twoLineBlock(s, false)).toBe(false);
  });
  it("is decided from showChip, so a leaving copy's snapshot decides it too", () => {
    expect(tv).toMatch(/const twoLine = !sz\.short && twoLineBlock\(b\.status, showChip\);/);
    expect(tv).toMatch(/chip: chipFor\(b\)/);
  });
  it("line 2's start takes the name's place in the budget, and only there", () => {
    expect(tv).toMatch(/handlePx \+ \(twoLine \? sz\.lineTwoPx : nameFloor \+ \(showChip \? sz\.chipPx : 0\)\)/);
  });
  it("a short row gives up the Assign button before the start time (v19.1.0, Patryk)", () => {
    // The order is run in tests/block-face.test.js.
    expect(tv).toMatch(/return chipsOn \|\| \(sz\.short && shortChipFits\(/);
    // The tablet's 1.5x: 90 minutes are 162px, at both text sizes (chip, name, ring, status, end).
    expect(42 + 55 * 0.85 + 24 + 18 + 6).toBeLessThanOrEqual(162);
    expect(49 + 70 * 0.85 + 28 + 18 + 6).toBeLessThanOrEqual(162);
  });
  // v19.2.0 (Patryk): a party that has just sat down has its name in the outline.
  it("a seated name stands in the outline until the block has room for it", () => {
    expect(nameOutside(-40, 120, 78), "just seated").toBe(true);
    expect(nameOutside(16, 64, 78), "45 minutes in, at the tablet's zoom").toBe(true);
    expect(nameOutside(52, 28, 78), "more room inside than out").toBe(false);
    expect(nameOutside(80, 200, 78), "the whole name fits inside").toBe(false);
    expect(nameOutside(-40, 20, 78), "no room for one in the outline").toBe(false);
    expect(nameOutside(-40, -30, 78), "overstayed: there is no outline left").toBe(false);
  });
  it("that label is the block's own child, so a tap, a hold and a drag on it are the block's", () => {
    const block = tv.slice(tv.indexOf("ref={elRef}"), tv.indexOf("<Presence\n", tv.indexOf("ref={elRef}")));
    expect(block, "between the block's own tag and its button's, which closes it").toMatch(/\{seated \|\| live\.status === "seated" \? <SeatedOutline [^>]*\/> : null\}[\s{}]*<button[\s\S]*?\/>\s*<\/div>[\s{}]*$/);
    const outline = tv.slice(tv.indexOf("function SeatedOutline("));
    expect(outline).toMatch(/return \(\s*<div aria-hidden="true" style=\{\{/);
    expect(outline.slice(0, 900)).toContain('left: "calc(100% + " + (rim ? 3 : 0) + "px)", width: restPx');
  });
  // The figures are the drawn ones: a 90-minute booking is 162px at 1.5x and 131px at 1x.
  it("the Assign button is at the booked end from the first minute to the last (Patryk)", () => {
    // 122px: seated 22 minutes late at 1.5x (the booked end does not move).
    for (const [full, px] of [[131, 131 / 90], [162, 1.8], [122, 1.8], [216, 2.4]]) for (let m = 15; m <= 120; m += 0.5) {
      const block = px * m, rest = Math.max(0, full - block);
      for (const name of [30, 78, 140]) for (const pill of [0, rest < 15 * px ? 36 : 0]) {
        const l = seatedLayout(block, rest, 15 * px, 24, pill, 41, 8, name), what = `${full}px, ${m} min, name ${name}`;
        expect(l.button, what).toBe(true);
        expect(l.handleIn, what).toBe(Math.max(0, 41 - rest));
        const inside = block - 24 - pill - l.handleIn, beside = rest - 57;
        if (inside < name) expect(l.nameOut ? l.outPx : inside, `${what}: the side with more room`).toBeGreaterThanOrEqual(Math.max(inside, beside));
      }
    }
  });
  it("where three letters did not fit beside it as they sat down it waits, and once there it stays", () => {
    expect(seatedLayout(22, 65, 22, 24, 0, 41, 8, 78), "an hour's booking at 1x, just seated").toEqual({ nameOut: true, button: false, handleIn: 0, outPx: 49 });
    for (const mins of [30, 45, 60, 68, 75, 90]) for (const px of [1.2, 131 / 90, 1.8, 2.4]) for (const name of [30, 78]) {
      let shown = false;
      for (let m = 15; m <= mins + 20; m += 0.5) {
        const l = seatedLayout(m * px, Math.max(0, mins - m) * px, 15 * px, 24, m > mins - 15 ? 36 : 0, 41, 8, name);
        if (shown) expect(l.button, `${mins} min at ${px.toFixed(2)}px, ${m} in`).toBe(true);
        shown = shown || l.button;
      }
      expect(shown).toBe(true);
    }
  });
  it("a narrow block takes a finger's width of taps, never a neighbour's", () => {
    const at = (spans) => tapPads(spans, 1000, 44);
    expect(at([{ id: "a", from: 100, to: 118 }]).a, "alone").toEqual({ left: 13, right: 13 });
    expect(at([{ id: "a", from: 100, to: 200 }]), "wide enough").toEqual({});
    const next = at([{ id: "a", from: 100, to: 118 }, { id: "b", from: 122, to: 300 }]);
    expect(next, "a neighbour 4px on: the rest is taken before it").toEqual({ a: { left: 22, right: 4 } });
    const two = at([{ id: "b", from: 126, to: 140 }, { id: "a", from: 100, to: 118 }]);
    expect(two.a.right + two.b.left, "two narrow ones share their gap").toBeLessThanOrEqual(8);
    expect(at([{ id: "a", from: 990, to: 1000 }]).a, "nothing past the grid's end").toEqual({ left: 34, right: 0 });
    expect(at([{ id: "a", from: 0, to: 10 }]).a).toEqual({ left: 0, right: 34 });
    expect(at([{ id: "a", from: 100, to: 120 }, { id: "b", from: 110, to: 300 }]).a.right, "a clash").toBe(0);
  });
  it("a seated party's outline stops where the next booking on its table starts", () => {
    const a = { id: "a", from: 100, live: 127, to: 262 };
    const at = (...rest) => roomAfter([...rest, a], "a");
    expect(at(), "nothing after it").toBe(Infinity);
    expect(at({ id: "z", from: 0, live: 90, to: 90 }), "one before it").toBe(Infinity);
    expect(at({ id: "b", from: 262, live: 424, to: 424 }), "back to back: the whole outline").toBe(135);
    expect(at({ id: "b", from: 208, live: 370, to: 370 }), "a double-booking").toBe(81);
    expect(at({ id: "b", from: 110, live: 272, to: 272 }), "one over the block's own end").toBe(0);
    expect(tv).toContain("Math.min(roomPx, Math.max(0, ((b.originalDuration || b.duration) - d) * pxPerMin))");
  });
  it("the Unplaced row keeps that outline clear too, packing a seated party by its booked end", () => {
    expect(tv).toContain('const booked = b.status === "seated" ? b.originalDuration || b.duration : 0;');
    expect(tv).toContain("e: s + Math.max(liveBarDur(b, nowMins, today), booked, 1)");
  });
  it("is one button over two drawings held at one place, eased as the block's width is", () => {
    expect(tv.match(/<HandleFace /g)).toHaveLength(2);
    expect(tv).toContain('<HandleFace show={hasHandle} right={overPx} ink="inherit" rule="var(--blk-rule)" />');
    expect(tv).toContain('<HandleFace show={hasHandle && live.status === "seated"} right={0} ink="inherit" rule={BLOCK_BG.seated} />');
    expect(tv).toContain("right: overPx, width: HANDLE_W");
    expect(tv).toMatch(/const TL_MOVE = "left " \+ M\.shift \+ ", width " \+ M\.shift/);
    expect(tv).toContain('overflow: "hidden", color: S.text, transition: "width " + M.shift');
  });
  it("and what it would let out is clipped by a box inside the block", () => {
    expect(tv).toContain('<div style={{ position: "absolute", inset: 0, borderRadius: "inherit", overflow: "hidden", display: "flex", alignItems: "center" }}>');
  });
  it("the status mark and the flags are on one of the two lines, never neither", () => {
    expect(tv).toMatch(/<Reveal speed="shift" show=\{twoLine\}>[\s\S]*?\{marks\}[\s\S]*?<\/Reveal>/);
    expect(tv).toMatch(/<Reveal horizontal speed="shift" show=\{!twoLine\} style=\{\{ flexShrink: 0 \}\}>\{marks\}<\/Reveal>/);
  });
  it("the ring on the name's row does not make that row taller", () => {
    expect(tv).toMatch(/show=\{showRing && !twoLine\} style=\{\{ flexShrink: 0, marginBlock: -2\.5/);
    expect(tv).toMatch(/paddingLeft: nameOut \? 0 : 6, overflowX: "clip"/);
  });
  it("the fold gives way to the name, not the name to the fold", () => {
    expect(tv).toMatch(/const fold = !twoLine \? 14 : rim \? 8 : 11;/);
    expect(tv).toMatch(/flex: "1 1 0%", minWidth: 0, paddingLeft: nameOut \? 0 : 6, overflowX/);
  });
  it("the clash band drops clear of the time on a two-line day", () => {
    expect(tv).toMatch(/twoLine=\{!chipsOn && !sz\.short\}/);
    expect(tv).toMatch(/transform: twoLine \? "translateY\(3px\)" : "none", opacity: open \? 1 : 0,\s*transition: "transform " \+ M\.reveal/);
  });
  // v18.14.0 (correction 24, Patryk): three things that took no room and snapped.
  it("the warning border eases: always solid, 0 or 3px", () => {
    expect(tv).toMatch(/borderStyle: "solid", borderWidth: rim \? 3 : 0, borderColor: rim \|\| "transparent"/);
    expect(tv).toMatch(/const TL_MOVE = [^\n]*\+ TL_RIM;/);
    expect(tv).toMatch(/const TL_SETTLE = [^\n]*\+ TL_RIM;/);
  });
  it("the note corner stays mounted and grows from nothing", () => {
    expect(tv).toMatch(/borderTop: \(hasNote \? fold : 0\) \+ "px solid/);
    expect(tv).toMatch(/opacity: hasNote \? 1 : 0, transition: "opacity " \+ M\.reveal/);
  });
  it("a clash band fades out from an id that carries its geometry", () => {
    expect(tv).toMatch(/useRevealRows\(spans\.map\(\(sp\) => sp\.from \+ "-" \+ sp\.to\), date, \{ speed: "move", quiet \}\)/);
    expect(tv).not.toContain('key={"cb" + i}');
  });
});
