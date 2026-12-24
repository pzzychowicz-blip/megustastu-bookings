// tests/status-beat.test.js — v19.2.0 (Patryk): colour first, then move.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { NOT_HELD, STATUS_BEAT, drawnList, heldAfter } from "../src/lib/status-beat.js";
import { M } from "../src/lib/constants.js";
import { timelineCode } from "./timeline-source.js";

const code = (p) => stripComments(readFileSync(p, "utf8")).join("\n");
const b = (id, status, more) => ({ id, status, time: "20:00", duration: 90, tables: ["2"], ...more });

describe("which bookings are drawn as they were", () => {
  it("one whose status changed", () => {
    const was = b("a", "confirmed"), is = b("a", "seated", { time: "20:05", duration: 85 });
    const held = heldAfter(NOT_HELD, [was, b("x", "confirmed")], [is, b("x", "confirmed")]);
    expect(Array.from(held)).toEqual([["a", was]]);
    expect(drawnList([is], held)).toEqual([was]);
  });
  it("and every one it moved with it, or they would set off before the colour", () => {
    const x = b("x", "confirmed", { tables: ["7"] });
    const held = heldAfter(NOT_HELD, [b("a", "seated"), x], [b("a", "completed"), b("x", "confirmed", { tables: ["2"] })]);
    expect(held.get("x")).toBe(x);
  });
  it("nobody for a change with no status in it, however far it moves", () => {
    expect(heldAfter(NOT_HELD, [b("a", "confirmed")], [b("a", "confirmed", { time: "21:00", tables: ["9"] })])).toBe(NOT_HELD);
  });
  it("a hold that is running keeps its identity through such a change, so its clock does not start again", () => {
    const held = heldAfter(NOT_HELD, [b("a", "confirmed")], [b("a", "seated")]);
    expect(heldAfter(held, [b("a", "seated")], [b("a", "seated", { duration: 91 })])).toBe(held);
  });
  it("a second change within the beat keeps the FIRST shape, the one on the screen", () => {
    const first = b("a", "confirmed");
    const held = heldAfter(NOT_HELD, [first], [b("a", "seated")]);
    const again = heldAfter(held, [b("a", "seated")], [b("a", "completed")]);
    expect(again).not.toBe(held);
    expect(again.get("a")).toBe(first);
  });
  it("lets go of one that has left, and of nobody else", () => {
    const list = [b("a", "confirmed"), b("c", "confirmed")];
    const held = heldAfter(NOT_HELD, list, [b("a", "seated"), b("c", "seated")]);
    expect(Array.from(heldAfter(held, [b("a", "seated"), b("c", "seated")], [b("c", "seated")]).keys())).toEqual(["c"]);
    expect(heldAfter(heldAfter(NOT_HELD, [list[0]], [b("a", "seated")]), [b("a", "seated")], [])).toBe(NOT_HELD);
  });
  it("a booking new to the list is not a change of status", () => {
    expect(heldAfter(NOT_HELD, [], [b("a", "seated")])).toBe(NOT_HELD);
  });
  it("hands back the SAME list when nobody is held", () => {
    const list = [b("a", "confirmed")];
    expect(drawnList(list, NOT_HELD)).toBe(list);
  });
});

describe("the beat", () => {
  it("is over while the wash still runs, and before its colour starts to go", () => {
    expect(STATUS_BEAT).toBeGreaterThan(M.dur.move);
    expect(STATUS_BEAT).toBeLessThan(M.dur.wash / 2);
  });
  it("is diffed during render and timed from the frame that shows the colour", () => {
    const hook = code("src/hooks/useStatusBeat.js");
    expect(hook).toContain("if (seen.list !== list || seen.key !== resetKey) {");
    expect(hook).toMatch(/return afterFrame\(function \(\) \{[\s\S]*?\}, STATUS_BEAT\);/);
    expect(hook).not.toMatch(/setTimeout/);
  });
  it("a new day, a catch-up, a hidden page and reduced motion hold nobody", () => {
    expect(code("src/hooks/useStatusBeat.js")).toContain("const still = seen.key !== resetKey || quiet || pageHidden() || reduceMotionOn();");
  });
});

describe("the Timeline", () => {
  const tl = timelineCode();
  it("draws the day from the held shapes, in lists that keep their identity", () => {
    expect(tl).toMatch(/const dayNow = useMemo\(\(\) => bookings\.filter\([\s\S]*?\), \[bookings, date\]\);/);
    expect(tl).toContain("const held = useStatusBeat(dayNow, date, catchingUp);");
    expect(tl).toContain("const day = useMemo(() => drawnList(dayNow, held), [dayNow, held]);");
  });
  it("a block's colour, its mark, its name and what a tap opens are the LIVE booking's", () => {
    expect(tl.match(/live=\{liveOf\(b\)\} quiet=\{catchingUp\}/g)).toHaveLength(2);
    for (const s of ["BLOCK_BG[live.status]", "BLOCK_INK[live.status]", "<StatusIcon status={live.status}", "describeBooking(live)", "onEdit(live)", "useStatusFlow(live.status, quiet)"]) expect(tl).toContain(s);
    expect(tl.match(/setQuickStatus\(\{ booking: live,/g)).toHaveLength(2);
  });
  it("what folds in a block closes with its width, not after it", () => {
    const block = tl.slice(tl.indexOf("function TimelineBlock("), tl.indexOf("function ClashBand"));
    expect(block.length).toBeGreaterThan(0);
    const reveals = block.match(/<Reveal\b[^>]*/g);
    expect(reveals.length).toBeGreaterThanOrEqual(8);
    for (const r of reveals) expect(r).toContain('speed="shift"');
  });
  it("the seated outline is part of its block, so nothing the block does leaves it behind (Patryk)", () => {
    const block = tl.slice(tl.indexOf("function TimelineBlock("), tl.indexOf("function ClashBand"));
    expect(tl.match(/2px dashed " \+ BLOCK_BG\.seated/g)).toHaveLength(1);
    expect(block).toContain('border: "2px dashed " + BLOCK_BG.seated, borderLeft: 0,');
    expect(block).toContain('opacity: seated && live.status === "seated" ? 1 : 0, transition: "opacity " + M.move');
    expect(tl).not.toContain("__ghost");
  });
});

describe("the List", () => {
  const list = code("src/components/ListView.jsx");
  const css = readFileSync("src/index.css", "utf8");
  it("sorts and splits the day from the held shapes, so a finished card colours before it folds", () => {
    expect(list).toContain("const dayNow = useMemo(() => bookings.filter((b) => b.date === date), [bookings, date]);");
    expect(list).toContain("const held = useStatusBeat(dayNow, date, catchingUp);");
    expect(list).toMatch(/const dayAll = useMemo\(\(\) => drawnList\(dayNow, held\)\.slice\(\)[\s\S]*?\}\), \[dayNow, held\]\);/);
    expect(list).toMatch(/const day = useMemo\(\(\) => filterByTags\(dayAll, /);
  });
  it("a card's rim, badge, name and what a tap opens are the LIVE booking's", () => {
    for (const s of ["STATUS_COLORS[live.status]", "<SBadge status={live.status} />", "describeBooking(live)"]) expect(list).toContain(s);
    expect(list.match(/onEdit\(live\);/g)).toHaveLength(2);
    expect(list, "the card behind the ⋯ too").toContain("dayNow.find((x) => x.id === menuFor)");
  });
  it("a card on its way is opaque, and the one that changed goes over the rest", () => {
    expect(css).toMatch(/\.mgt-ac-row\[data-flying\] \{\s*background-image: linear-gradient\(var\(--row-bg\), var\(--row-bg\)\), linear-gradient\(var\(--bg-app\), var\(--bg-app\)\);/);
    expect(css).toContain(".mgt-ac-row[data-flying][data-lead] { z-index: 3; }");
    const flip = code("src/components/atoms.jsx");
    expect(flip).toContain('el.setAttribute("data-flying", "");');
    expect(flip).toContain('if (!moving) el.removeAttribute("data-flying");');
  });
});

// Measured on DEV: a late party seated from the Timeline left a row reading "0 min late".
describe("the Running late row of a party that has just sat down", () => {
  it("folds as it last looked, drawn from Reveal's cache", () => {
    expect(code("src/components/LateBanner.jsx")).toContain("if (!b || !(id in lateMap)) return null;");
  });
});

describe("a block's fill on its way", () => {
  const hook = code("src/hooks/useStatusFlow.js");
  const css = readFileSync("src/index.css", "utf8");
  it("is seen during render, so the first frame still shows the old colour", () => {
    expect(hook).toContain("if (seen.status !== status) {");
    expect(hook).toContain("flow: quiet || pageHidden() || reduceMotionOn() ? null : { from: seen.status, to: status, n: n }");
    expect(hook).not.toMatch(/useEffect|useLayoutEffect|setTimeout/);
  });
  it("is the ONLY fill while it runs, since every fill is see-through", () => {
    expect(timelineCode()).toContain('const bgc = flow ? "transparent" : BLOCK_BG[live.status] || BLOCK_BG.confirmed;');
    expect(css).toMatch(/--block-seated: rgba\([^)]*0\.85\)/);
  });
  it("starts on the old colour alone and ends on the new alone", () => {
    const band = css.match(/\.mgt-flow-band \{[^}]*\}/)[0];
    const width = Number(band.match(/width: (\d+)%/)[1]);
    const [to, from] = [...band.matchAll(/var\(--flow-(?:to|from)\) ([\d.]+)%/g)].map((m) => Number(m[1]));
    const start = Number(css.match(/@keyframes mgt-flow \{ from \{ transform: translateX\(-([\d.]+)%\)/)[1]);
    expect(width * to / 100).toBeCloseTo(100, 1);
    expect(start).toBeCloseTo(from, 2);
    expect(width * (100 - from) / 100).toBeCloseTo(100, 1);
  });
});
