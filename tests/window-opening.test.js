// tests/window-opening.test.js — v19.1.0 (commit 19, Patryk)
//
// The booking form used to open 49px too tall and fold, or 56px too short and grow,
// because what decides its height is two deferred scans. It opens once now, complete,
// and says it is working if that takes a moment. The suite mounts nothing
// (tests/CLAUDE.md), so these read the source; the frames are in REFACTOR_LOG.md.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

const read = (path) => stripComments(readFileSync(new URL("../src/" + path, import.meta.url), "utf8")).join("\n");
const Form = read("components/BookingFormModal.jsx");
const Walkin = read("components/WalkinForm.jsx");
const Line = read("components/AvailLine.jsx");
const Preview = read("components/TablesPreview.jsx");
const Atoms = read("components/atoms.jsx");
const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

describe("the booking form opens at the height it keeps", () => {
  it("waits for every answer its height follows from, and on a phone for the times too", () => {
    expect(Form).toContain("if(!opened&&!availScan.pending&&!(kitchenBusy&&kitchenScan.pending)&&!(isMobile&&timesPending)) setOpened(true);");
  });
  it("opens anyway after a second, so a scan that throws cannot keep it shut", () => {
    expect(Form).toContain("const OPEN_WAIT_MAX = 1000;");
    expect(Form).toMatch(/setTimeout\(function\(\)\{setOpened\(true\);\},OPEN_WAIT_MAX\);\s*return function\(\)\{clearTimeout\(t\);\};/);
  });
  it("mounts its body once, with the answers in it, and never closes again on a re-check", () => {
    expect(Form).toMatch(/\{opened\?<AutoHeight/);
    expect(Form).not.toContain("setOpened(false)");
    expect(Form).toContain('waiting={opened?null:"Checking the tables…"}');
  });
});

describe("Overlay's `waiting`", () => {
  const ov = Atoms.slice(Atoms.indexOf("export function Overlay("), Atoms.indexOf("function WaitPill("));
  it("hides the card by opacity, since the dialog takes the focus as it mounts", () => {
    expect(ov).toContain('const unseenCard = unseen ? { opacity: 0, pointerEvents: "none" } : null;');
    expect(ov.match(/\.\.\.unseenCard/g), "the phone's sheet and the card").toHaveLength(2);
  });
  it("is an opening only: once drawn, a window never goes back to waiting", () => {
    expect(ov).toContain("if (!waiting && !drawn && !leaving) setDrawn(true);");
    expect(ov).toContain("const unseen = !drawn && (!!waiting || leaving);");
    expect(ov).not.toContain("setDrawn(false)");
  });
  it("a click on the dimmed page does not close a window nobody has seen", () => {
    expect(ov).toContain("if (e.target === e.currentTarget && !unseen) onClose();");
  });
  it("the words wait out the grace, then arrive and leave", () => {
    expect(css).toMatch(/\.mgt-wait-in \{ animation: mgt-appear var\(--t-move\) var\(--ease-out\) var\(--t-tap\) both; \}/);
    const pill = Atoms.slice(Atoms.indexOf("function WaitPill("), Atoms.indexOf("function WaitPill(") + 900);
    expect(pill).toContain('className="mgt-wait-in"');
    expect(pill, "from the opacity it had reached, so a short wait never flashes it").toContain("getComputedStyle(el).opacity");
    expect(pill).toContain("reduceMotionOn()");
  });
});

// It takes focus so the first Tab lands inside it. Opened by a key the ring stood round the
// whole window; `main` and the Timeline's scroller are bare for the same reason.
describe("a window opened by a key", () => {
  it("has no ring of its own: a ring says which control a key would work", () => {
    expect(css).toContain('[role="dialog"][tabindex="-1"]:focus { outline: none; }');
    expect(Atoms, "what that rule matches").toContain('return { role: "dialog", "aria-modal": "true", tabIndex: -1, onKeyDown };');
    expect(css, "every control keeps its ring").toMatch(/^:focus-visible \{\s*outline: 2px solid var\(--focus-ring\);/m);
  });
});

describe("a check after that moves nothing", () => {
  it("is said in the Tables row, over the room the last answer held", () => {
    expect(Preview).toContain("Checking…");
    expect(Form.match(/cue=\{!lineShown\}/g), "not beside the line saying the same").toHaveLength(2);
  });
  it("no table is said before its other times are found, with their room kept", () => {
    expect(Form).toContain("looking={lineLooking}");
    expect(Walkin).toContain("looking={wLine.looking}");
    expect(Walkin, "both lists: lineTimes reads earlier and later").toContain("const NO_TIMES_YET = { earlier: [], later: [] };");
    expect(Line).toContain("{looking ? (");
    expect(Line).toContain("Looking for other times…");
  });
  it("the kitchen's red sentence is an answer, never said while its scan runs", () => {
    expect(Form).toContain('{kitchenScan.pending?<><BusyMark />Looking for quieter times…</>:"No kitchen-friendly alternatives found nearby."}');
  });
});
