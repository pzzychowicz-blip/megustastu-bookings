// tests/split-turn.test.js — v19.0.0
//
// ── THE SPLIT BUTTON SAYS WHY IT CANNOT TURN ────────────────────────────────
// On a shell too narrow for a side-by-side Timeline (the restaurant tablet, 998
// wide) the header's direction button wrote `v` and the repair effect wrote `h`
// straight back, with the title still offering "Switch to side by side". Patryk
// (2026-11-29): dimmed, and a tap says why.
//
// The predicate runs here. The wiring is read from the source, comment-stripped:
// what fails silently is the button and the repair asking two different questions,
// and a `disabled` that would swallow the tap the toast answers.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { sideBySideFits, SPLIT_NARROW_TEXT } from "../src/hooks/useShellPrefs.js";
import { SPLIT_DIVIDER_PX } from "../src/lib/constants.js";

const read = (f) => readFileSync(new URL("../src/" + f, import.meta.url), "utf8");
const code = (f) => stripComments(read(f)).join("\n");
const hook = code("hooks/useShellPrefs.js");
const switcher = code("components/ViewSwitcher.jsx");

const tl = (over) => Object.assign({ a: "timeline", b: "list", dir: "h", ratio: 0.5 }, over);

describe("may a split be drawn side by side", () => {
  it("not on the tablet, whichever pane the Timeline is in", () => {
    expect(sideBySideFits(998, tl())).toBe(false);
    expect(sideBySideFits(998, tl({ a: "plan", b: "timeline" }))).toBe(false);
    // Nor at the widest share the divider allows.
    expect(sideBySideFits(998, tl({ ratio: 0.8 }))).toBe(false);
  });

  it("from 1050px of Timeline pane, to the pixel", () => {
    const at = 2 * 1050 + SPLIT_DIVIDER_PX;
    expect(sideBySideFits(at, tl())).toBe(true);
    expect(sideBySideFits(at - 1, tl())).toBe(false);
  });

  it("at the split's own ratio, on the Timeline's own side", () => {
    // 1600 wide: the Timeline fits at 0.8 of it and not at 0.2 or at half.
    expect(sideBySideFits(1600, tl({ ratio: 0.8 }))).toBe(true);
    expect(sideBySideFits(1600, tl({ ratio: 0.5 }))).toBe(false);
    expect(sideBySideFits(1600, tl({ a: "list", b: "timeline", ratio: 0.8 }))).toBe(false);
    expect(sideBySideFits(1600, tl({ a: "list", b: "timeline", ratio: 0.2 }))).toBe(true);
  });

  it("a List and Plan split always may, whatever the width", () => {
    expect(sideBySideFits(998, { a: "list", b: "plan", dir: "h", ratio: 0.5 })).toBe(true);
    expect(sideBySideFits(600, { a: "plan", b: "list", dir: "h", ratio: 0.2 })).toBe(true);
  });

  it("asks nothing of the direction the split is in now", () => {
    expect(sideBySideFits(998, tl({ dir: "v" }))).toBe(false);
    expect(sideBySideFits(2400, tl({ dir: "h" }))).toBe(true);
  });
});

describe("the hook", () => {
  it("asks that one question in the button, the repair and fitTimeline", () => {
    expect(hook).toContain('const canTurnSplit=!split||split.dir==="v"||sideBySideFits(shellW,split);');
    expect(hook).toContain('if(!split||split.dir!=="v"||sideBySideFits(shellW,split)) return;');
    expect(hook).toContain('if(next.dir!=="v"||sideBySideFits(shellW,next)) return next;');
    // tlPaneOk is under it, and SplitMenu's answer (a new split, at half): no third asker.
    expect(hook.match(/tlPaneOk\(/g)).toHaveLength(3);
  });

  it("refuses the turn and says why before it writes anything", () => {
    const fn = hook.slice(hook.indexOf("function toggleSplitDir(){"), hook.indexOf("function exitSplit()"));
    expect(fn).toContain("if(!canTurnSplit){flashRefusal(SPLIT_NARROW_TEXT);return;}");
    expect(fn.indexOf("canTurnSplit")).toBeLessThan(fn.indexOf("applySplit("));
  });

  it("App hands the switcher the answer", () => {
    const app = appCode();
    expect(app).toContain("canTurn={canTurnSplit}");
    expect(app).toContain("onToggleDir={toggleSplitDir}");
  });
});

describe("the button", () => {
  const at = switcher.indexOf("onClick={onToggleDir}");
  const btn = switcher.slice(switcher.lastIndexOf("<button", at), switcher.indexOf("</button>", at));

  it("is aria-disabled and never disabled, so the tap is answered", () => {
    expect(btn).toContain('aria-disabled={tools.canTurn ? undefined : "true"}');
    expect(btn).not.toMatch(/\sdisabled=/);
    expect(btn).toContain("onClick={onToggleDir}");
  });

  it("is dimmed, without the lift, and its hover text is the toast's", () => {
    expect(btn).toContain('className={tools.canTurn ? "mgt-hover-scale" : "mgt-nopress"}');
    expect(btn).toContain("toolBtn(tools.canTurn ? null : { opacity: 0.45, cursor: \"default\" })");
    expect(btn).toContain("title={!tools.canTurn ? SPLIT_NARROW_TEXT :");
    expect(SPLIT_NARROW_TEXT).toBe("Too narrow to put the timeline side by side.");
  });

  it("keeps the last split's look while it leaves", () => {
    expect(switcher).toContain("if (split && (tools.dir !== split.dir || tools.canTurn !== canTurn)) setTools(");
    expect(btn).not.toContain("split.dir");
  });
});
