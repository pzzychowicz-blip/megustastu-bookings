// tests/motion.test.js
//
// v17.15.0 — the exit-completeness guard.
//
// ── Why this exists ──────────────────────────────────────────────────────────
// An element that animates OUT has two independent halves: a CSS keyframe class
// that runs for some duration, and a JS timeout that decides when to unmount the
// node. They are written in different files, in different languages, and nothing
// connects them. When the timeout is shorter than the animation, the exit is not
// broken in any way a reviewer can see — it plays part of the way and the node
// blinks out of existence at whatever opacity it had reached. It still looks
// like "an animation happened".
//
// It was wrong in FOUR places at once, by four different hand-typed numbers:
//
//   Presence          outMs 200  vs 240ms  → 83%
//   Presence sites    outMs 190  vs 240ms  → 79%   (six of them)
//   Toast             outMs 210  vs 240ms  → 87%
//   ModalPresence     outMs 200  vs 240ms  → 83%   (every modal in the app)
//   Reveal            unmount 300 vs 385ms → 78%
//   useRevealRows     PRUNE_MS 350 vs 385ms → 91%
//
// Measured live before the fix: closing the booking form ran `mgt-scrim-out`
// (duration 240) and unmounted it at currentTime 167 — the scrim disappeared at
// 70% of its own fade, still plainly visible on screen.
//
// Exactly ONE site in the app had it right — ConnectionStatus, whose comment
// read "outMs must match --t-move (240ms) or the node unmounts mid-animation".
// The knowledge existed and had not propagated, which is the condition this
// guard replaces: the holds are derived from the tokens now, and this test is
// what stops the next literal from creeping back in.
//
// ── What this checks ─────────────────────────────────────────────────────────
// 1. Every derived hold strictly exceeds the animation it is holding for.
// 2. `M.dur`'s raw numbers still match index.html's tokens — they are the only
//    values in the motion system that can drift, because a JS timeout and a
//    WAAPI easing cannot read a CSS var.
// 3. No component passes a hand-typed `outMs` again.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { join } from "node:path";
import { M, EXIT_MS, REVEAL_EXIT_MS, exitHold } from "../src/lib/constants.js";
import { appCode } from "./app-source.js";

const ROOT = join(import.meta.dirname, "..");
// v17.15.1: duration tokens now live in src/index.css (moved out of the
// inline <style> so the service worker can cache them). Same tokens.
// v18.0.0 phase 4: this one stays RAW and the choice is deliberate. It is CSS,
// and `stripComments` is the JS/JSX stripper — a bare `//` in a CSS value (an
// unquoted `url(https://…)`) is not a comment there, and it would truncate the
// rest of the line. `tests/stylesheet.test.js` keeps its own CSS stripper for
// the same reason. Every JS/JSX read below goes through `code()`.
const html = readFileSync(join(ROOT, "src", "index.css"), "utf8");
// Prose that names the thing a matcher hunts for is indistinguishable from the
// thing (three occurrences in this repo), so every JS source read is stripped.
const code = (...a) => stripComments(readFileSync(...a)).join("\n");

function token(name) {
  const m = html.match(new RegExp("--" + name + ":\\s*(\\d+)ms"));
  if (!m) throw new Error("token --" + name + " not found in src/index.css");
  return Number(m[1]);
}

describe("motion tokens", () => {
  it("M.dur mirrors index.html's duration tokens", () => {
    // These are hand-kept in step on purpose (a timeout / WAAPI easing cannot
    // read a CSS var) and are therefore the one place the system can drift.
    expect(M.dur.tap).toBe(token("t-tap"));
    expect(M.dur.move).toBe(token("t-move"));
    expect(M.dur.shift).toBe(token("t-shift"));
    expect(M.dur.reveal).toBe(token("t-reveal"));
    expect(M.dur.wipe).toBe(token("t-wipe"));
    expect(M.dur.flow).toBe(token("t-flow"));
    expect(M.dur.wash).toBe(token("t-wash"));
  });

  it("a disclosure is slower than a bare geometry move", () => {
    // The whole reason --t-reveal is its own token rather than a bigger
    // --t-shift. If this ever inverts, the token has lost its meaning.
    expect(M.dur.reveal).toBeGreaterThan(M.dur.shift);
  });
});

describe("exit holds outlast their animations", () => {
  it("EXIT_MS outlasts every *-out keyframe class", () => {
    // Every `.mgt-*-out` rule runs for --t-move. Assert that rather than trust
    // it: a future exit class on a different duration must fail here loudly
    // instead of being truncated silently.
    const outRules = [...html.matchAll(/\.mgt-[\w-]+-out\s*\{\s*animation:\s*[\w-]+\s+var\(--([\w-]+)\)/g)]
      .map((m) => m[1]);
    expect(outRules.length).toBeGreaterThan(0);
    for (const varName of outRules) {
      expect(EXIT_MS, "`.mgt-*-out` on var(--" + varName + ") outlives EXIT_MS")
        .toBeGreaterThan(token(varName));
    }
  });

  it("REVEAL_EXIT_MS outlasts a Reveal collapse", () => {
    expect(REVEAL_EXIT_MS).toBeGreaterThan(M.dur.reveal);
  });

  it("useRevealRows keeps a departed row alive past its own Reveal", () => {
    // A row contains a Reveal, so it must outlive it — not merely match it.
    const src = code(join(ROOT, "src/hooks/useRevealRows.js"), "utf8");
    expect(src).toMatch(/PRUNE_MS\s*=\s*REVEAL_EXIT_MS/);
    expect(src).not.toMatch(/PRUNE_MS\s*=\s*\d/);
  });

  // v18.3.2 (O3): measured on DEV, deleting the List's last card through its
  // confirm held the page ~380ms before the first frame; the fold began then and
  // a prune timed from the effect cut it at half height. Both holds under a
  // folding row start on the frame the fold starts on, and a change that lands
  // while the page is hidden snaps (it would otherwise play on wake).
  it("useRevealRows times its prune from the fold's first frame", () => {
    const src = code(join(ROOT, "src/hooks/useRevealRows.js"), "utf8");
    expect(src).toMatch(/import \{ afterFrame, pageHidden \} from "\.\.\/lib\/after-frame";/);
    expect(src).toMatch(/timers\.current\[id\] = afterFrame\(function \(\) \{\s*delete timers\.current\[id\];[\s\S]*?\}, pruneMs\);/);
    expect(src, "no prune timed from the effect").not.toMatch(/setTimeout\(/);
    expect(src, "timers hold afterFrame's cancel").not.toMatch(/clearTimeout\(/);
  });
  it("Reveal times its unmount and its reveal from the frame their transition starts on", () => {
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const body = atoms.slice(atoms.indexOf("export function Reveal("), atoms.indexOf("export function AutoHeight("));
    expect(atoms.indexOf("export function AutoHeight(")).toBeGreaterThan(atoms.indexOf("export function Reveal("));
    expect(body.length).toBeGreaterThan(0);
    expect(body).toMatch(/setOpen\(true\);\s*stopHold = afterFrame\(function \(\) \{ setRevealed\(true\); \}, exitHold\(speed\)\);/);
    expect(body).toMatch(/if \(pageHidden\(\)\) \{ setMounted\(false\); return undefined; \}\s*return afterFrame\(function \(\) \{ setMounted\(false\); \}, exitHold\(speed\)\);/);
    expect(body).toMatch(/if \(pageHidden\(\)\) \{ setOpen\(true\); setRevealed\(true\); return undefined; \}/);
    expect(body, "no hold started in the effect").not.toMatch(/setTimeout\(/);
  });

  // v18.14.0: the opening's half of the v18.3.3 pin below. The effect's two rAFs
  // can run before a render the effect schedules, so `mounted` has to be settled
  // in the render that receives show={true}, or a slow click mounts the node
  // already open and nothing eases: measured 2 of 8 at 1× CPU, 0 of 8 at 4×.
  it("Reveal mounts closed from the render that receives show={true}", () => {
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const body = atoms.slice(atoms.indexOf("export function Reveal("), atoms.indexOf("export function AutoHeight("));
    expect(body).toMatch(/if \(show && !mounted\) \{\s*setMounted\(true\);\s*if \(pageHidden\(\)\) \{ setOpen\(true\); setRevealed\(true\); \}\s*\}\s*if \(!mounted\) return null;/);
    const effect = body.slice(body.indexOf("useEffect("), body.indexOf("}, [show]);"));
    expect(effect.length).toBeGreaterThan(0);
    expect(effect, "the effect runs after the commit that mounts the node, never beside it").not.toContain("setMounted(true)");
    expect(effect).toContain("requestAnimationFrame");
  });

  // v18.3.3: those holds start after a commit, so the fold has to be drawn BY
  // that commit. Read from state, it began a render later (two, for a
  // useRevealRows row), which a busy main thread pushes frames later: measured
  // headless at 4× CPU, a cancelled List card was unmounted with ~35ms of its
  // fold left, and the tablet cut one at 3px. Both halves read `show` itself.
  it("Reveal draws closed from the render that receives show={false}", () => {
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const body = atoms.slice(atoms.indexOf("export function Reveal("), atoms.indexOf("export function AutoHeight("));
    expect(body).toMatch(/const isOpen = show && open;/);
    expect(body).toMatch(/const isRevealed = show && revealed;/);
    expect(body).toMatch(/gridTemplateRows: isOpen \? "1fr" : "0fr"/);
    expect(body).toMatch(/gridTemplateColumns: isOpen \? "1fr" : "0fr"/);
    expect(body).toMatch(/opacity: isOpen \? 1 : 0/);
    expect(body.match(/overflow: isRevealed \?/g)).toHaveLength(2);
    expect(body, "no wrapper reads the state alone").not.toMatch(/[(:] open \?|overflow: revealed \?/);
  });
  it("useRevealRows reports a departed id closed in the render that loses it", () => {
    const src = code(join(ROOT, "src/hooks/useRevealRows.js"), "utf8");
    expect(src).toMatch(/return \{ renderIds, openIds: openNow \};/);
    expect(src).toMatch(/const openNow = gone \? new Set\(Array\.from\(openIds\)\.filter\(function \(id\) \{ return ids\.indexOf\(id\) !== -1; \}\)\) : openIds;/);
  });

  // v18.3.0 (O1): the timeline's arrivals and departures. Both holds clear the
  // entrance/exit classes, so a short one cancels the entrance (a class removed
  // mid-animation snaps to full) or unmounts the leaving copy mid-fade.
  it("useEnterLeave holds both halves for exitHold(speed), never a literal", () => {
    const src = code(join(ROOT, "src/hooks/useEnterLeave.js"), "utf8");
    expect(src).toMatch(/const hold = exitHold\(/);
    expect((src.match(/afterFrame\(function \(\) \{ set(?:Leaving|Arriving)\(NO_(?:SNAPS|IDS)\); \}, hold\)/g) || []).length,
      "both clears are timed by the derived hold").toBe(2);
    // …starting on the frame the animation starts on, not in the effect: a
    // tap's passive effects run before the paint (lib/after-frame.js).
    expect(src).toMatch(/import \{ afterFrame(, pageHidden)? \} from "\.\.\/lib\/after-frame"/);
    expect(src).not.toMatch(/\},\s*\d+\s*\)/);
    // …and the timeline asks for the speed its classes run on (--t-move).
    const tl = code(join(ROOT, "src/components/TimelineView.jsx"), "utf8");
    expect(tl).toMatch(/useEnterLeave\([\s\S]*?\{ speed: "move"(, quiet: catchingUp)? \}\s*\)/);
    // /code-review: the snapshots' lanes follow the layout and the clock too.
    expect(tl).toMatch(/\[bookings, late, warnings, clashes, freeing, chipsOn, sz\.short, layoutSig, nowMins\],/);
    expect(token("t-move")).toBe(M.dur.move);
  });

  // /review-animations: the shared primitive under every Presence, Toast and
  // ModalPresence. Its hold started in the effect that SETS `leaving`, one render
  // before the `-out` class commits, and a status pick blocks the page between
  // the two: the quick-status card's exit ran 170 of 240ms and vanished at 0.55.
  it("usePresenceLifecycle times its hold from the leaving frame", () => {
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const body = atoms.slice(atoms.indexOf("function usePresenceLifecycle("), atoms.indexOf("export function Presence("));
    expect(body.length).toBeGreaterThan(0);
    expect(body).toMatch(/if \(!leaving\) return undefined;\s*return afterFrame\(function \(\) \{\s*if \(wanted\.current\) return;\s*setRender\(false\); setLeaving\(false\);\s*\}, outMs\);\s*\}, \[leaving, outMs\]\)/);
    expect(body, "no hold started in the effect that sets leaving").not.toMatch(/setTimeout\(/);
    const lib = code(join(ROOT, "src/lib/after-frame.js"), "utf8");
    expect(lib).toMatch(/requestAnimationFrame\(function \(\) \{ t = setTimeout\(fn, ms\); \}\)/);
  });

  // v19.1.0 (the review, A1): a tap on the page 0 to 260ms after Done did nothing, because
  // the leaving scrim took it. Three things have to hold for the tap to be right.
  it("a leaving card lets taps through, and what it opens is new", () => {
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const overlay = atoms.slice(atoms.indexOf("export function Overlay("), atoms.indexOf("function WaitPill("));
    expect(overlay, "a phone's sheet keeps them: + New stands under Save").toContain('const tapsPass = leaving && !mob ? "none" : undefined;');
    expect(overlay.match(/style=\{\{ \.\.\.scrimFrom, pointerEvents: tapsPass, position: "fixed", inset: 0, background: "var\(--scrim\)"/g) || []).toHaveLength(2);
    // /code-review: all but the second half of a double tap, which came through the button
    // that closed the window and pressed what lay under it.
    expect(overlay.match(/onPointerDownCapture=\{notePress\}/g), "the panel and the card").toHaveLength(2);
    expect(overlay.match(/\{spot\}\s*<\/div>/g), "last in each, over the card").toHaveLength(2);
    expect(overlay).toContain('const spot = tapsPass && out && from.spot ? <div aria-hidden="true" style={{ position: "absolute", ...from.spot, pointerEvents: "auto" }} /> : null;');
    expect(atoms, "a window opened again mid-exit holds nothing of the last").toContain("if (shown !== show) { setShown(show); if (show && render) setTurn(turn + 1); }");
    expect(atoms).toContain("<PresenceContext.Provider key={turn} value={{ leaving: leaving && !show,");
    expect(atoms, "the leaving one does not take focus back from it").toContain("if (at && at !== document.body && !(el && el.contains(at))) return;");
  });

  // v19.1.0 (the review, A6): the exits began at full view, so a window closed while it was
  // arriving jumped there first (0.80 to 1). Overlay reads what is drawn and hands it over.
  it("a window's exit starts from what is drawn", () => {
    const css = readFileSync(join(ROOT, "src/index.css"), "utf8");
    expect(css).toContain("@keyframes mgt-scrim-out { from { opacity: var(--from-o, 1); }");
    expect(css).toContain("@keyframes mgt-card-out  { from { opacity: var(--from-o, 1); transform: var(--from-t, none); }");
    expect(css).toContain("@keyframes mgt-sheet-out { from { transform: var(--from-t, translateY(0)); }");
    for (const v of ["--from-o", "--from-t"]) expect(css, v + " must not reach a window inside a leaving one").toContain("@property " + v + ' { syntax: "*"; inherits: false; }');
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const overlay = atoms.slice(atoms.indexOf("export function Overlay("), atoms.indexOf("function WaitPill("));
    expect(overlay).toContain("if (leaving) setFrom({ scrim: drawnNow(scrimRef.current), card: drawnNow(dialogRef.current), spot: spotOf(press.current) });");
    expect(overlay, "the exit class waits for it").toContain("const out = leaving && !!from;");
    for (const c of ["sheet", "scrim", "card"]) expect(overlay).toContain('out ? "mgt-' + c + '-out" : "mgt-' + c + '-in"');
    expect(overlay.match(/\.\.\.cardFrom/g), "the panel, both sheets, both cards").toHaveLength(5);
    expect(overlay, "one never drawn leaves unseen").toContain("const unseen = !drawn && (!!waiting || leaving);");
  });

  // /review-animations: a popup closed by a PICK hands off to its result (the
  // wipe, a form, the split) and leaves at once; only a dismiss plays the exit.
  // The skip must be asked BEFORE the close, in the same handler, so the render
  // that closes already knows. Measured before: the quick-status card sat 88%+
  // opaque over the wipe's first 39%, the Plan popover over the booking form.
  it("a popup's picks skip the exit, and only ModalPresence honours it", () => {
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    expect(atoms).toMatch(/const skip = instant \|\| handoff;/);
    expect(atoms).toMatch(/if \(!render \|\| \(!show && skip\)\) return null;/);
    expect(atoms, "a skip is cleared while the surface is open").toMatch(/if \(show && instant\) setInstant\(false\);/);
    // /code-review: a close from OUTSIDE the popup hands off through the prop.
    // The timeline's drag arm closes the card that way, and the parent clears it on reopening.
    const tl = code(join(ROOT, "src/components/TimelineView.jsx"), "utf8");
    expect(tl).toMatch(/<ModalPresence show=\{!!quickStatus\} handoff=\{quickHandoff\}>/);
    expect(tl).toMatch(/if \(quickStatus && quickHandoff\) setQuickHandoff\(false\);/);
    expect(tl).toMatch(/if \(handOffQuick\) handOffQuick\(\); else setQuickStatus\(null\);/);
    expect((tl.match(/handOffQuick=\{handOffQuick\}/g) || []).length, "both live block sites get the hand-off").toBe(2);
    const sites = [
      ["src/components/QuickStatusPopup.jsx", ["onStatus(booking.id, st)", "onNoShow(booking.id)", "onUnlock(booking.id)", "onBookAgain(booking)", "onDelete(booking.id)"]],
      ["src/components/PlanView.jsx", ["onPick(b)", "onWalkinHere()"]],
      ["src/components/SplitMenu.jsx", ["onConfirm({"]],
    ];
    for (const [file, picks] of sites) {
      const src = code(join(ROOT, file), "utf8");
      expect((src.match(/skipExit\(\);/g) || []).length, file + ": one skip per pick").toBe(picks.length);
      for (const pick of picks) {
        const at = src.indexOf(pick);
        expect(at, file + " still has " + pick).toBeGreaterThan(0);
        // v18.3.1: the ⋯ card's `handBack()` (focus only, it renders nothing) may sit between.
        expect(src.slice(Math.max(0, at - 80), at), file + ": skipExit() right before " + pick).toMatch(/skipExit\(\);\s*(handBack\(\);\s*)?$/);
      }
    }
  });

  // The hook compares its deps by IDENTITY during render, so a map prop that
  // defaults to `{}` is a new object on every pass and the body never settles.
  it("the timeline's snapshotted maps default to one frozen object", () => {
    const tl = code(join(ROOT, "src/components/TimelineView.jsx"), "utf8");
    for (const name of ["warnings", "clashes", "late", "freeing"]) {
      expect(tl, name).toMatch(new RegExp("\\b" + name + " = NO_MARKS\\b"));
    }
  });
});

// v17.15.0 — `Reveal` takes a `speed` naming an entry of the M scale, because
// the notification strip's PANE arriving is not the disclosure --t-reveal was
// written for (see the token's own note in index.html). The name buys one thing
// over a duration: the CSS timing and the unmount hold cannot be given
// separately, which is the exact defect this file was created for.
//
// A typo fails in complete silence and in BOTH halves at once. `M["slide"]` is
// undefined, so the transition string reads "grid-template-rows undefined" and
// the browser drops the declaration — no animation. `M.dur["slide"]` is
// undefined too, so the hold is NaN, `setTimeout` coerces that to 0 and the node
// unmounts on the next tick. A Reveal that neither animates nor waits, from one
// misspelt word.
describe("Reveal speeds name a real entry of the scale", () => {
  it("every M.dur entry has its CSS pair and a hold that outlasts it", () => {
    for (const speed of Object.keys(M.dur)) {
      expect(M[speed], "M." + speed + " has no CSS string").toBeTruthy();
      expect(exitHold(speed), "exitHold(" + speed + ") must outlast its own animation")
        .toBeGreaterThan(M.dur[speed]);
    }
  });

  it("Reveal derives both halves from the speed it was given", () => {
    const src = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    // The hold, twice (settle + unmount), and the easing — all from `speed`.
    expect((src.match(/exitHold\(speed\)/g) || []).length,
      "Reveal's two timeouts must both derive from its speed").toBe(2);
    expect(src).toMatch(/const ease = M\[speed\]/);
  });

  it("no call site names a speed that does not exist", () => {
    const names = new Set(Object.keys(M.dur));
    const offenders = [];
    // ALL of src/, recursively (/code-review). Scanning only `src/components`
    // and `src/App.jsx` left `src/hooks/` out, and `useReminders.jsx` is the one
    // hook that returns JSX — so the single place in the app where a Reveal can
    // be written outside a component file was the one place unguarded.
    const files = [];
    (function walk(dir, label) {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(dir, e.name), label + e.name + "/");
        else if (/\.jsx?$/.test(e.name)) files.push([label + e.name, join(dir, e.name)]);
      }
    })(join(ROOT, "src"), "src/");
    for (const [label, full] of files) {
      for (const m of code(full, "utf8").matchAll(/\bspeed="([^"]*)"/g)) {
        if (!names.has(m[1])) offenders.push(label + ': speed="' + m[1] + '"');
      }
    }
    expect(offenders, "a speed must be a key of M.dur").toEqual([]);
  });
});

describe("no hand-typed exit delays", () => {
  it("no component passes a literal outMs", () => {
    // The defect was never one wrong number; it was that the number was
    // writable at the call site at all. Defaults come from the token now.
    const dir = join(ROOT, "src/components");
    const offenders = [];
    for (const f of readdirSync(dir)) {
      if (!/\.jsx?$/.test(f)) continue;
      if (/outMs=\{\d+\}/.test(code(join(dir, f), "utf8"))) offenders.push(f);
    }
    const app = appCode();
    if (/outMs=\{\d+\}/.test(app)) offenders.push("App.jsx");
    expect(offenders, "pass no outMs and take the EXIT_MS default").toEqual([]);
  });
});

// ── v18.5.0: the tag chip's check mark ───────────────────────────────────────
// It shipped for five phases as `{pressed ? <CheckIcon /> : null}`: there or
// gone between two frames, the chip 16px wider or narrower in that frame and
// every chip after it jumping with it (Patryk's report; measured on DEV as
// 58.7 → 74.7px in one commit). A conditional mount looks finished in source,
// which is why this is pinned: nothing else in the repo can see it come back.
describe("a pressed tag chip's mark arrives and leaves", () => {
  const chips = code(join(ROOT, "src/components/TagChips.jsx"), "utf8");

  it("the mark sits in a horizontal Reveal, never a conditional mount", () => {
    expect(chips).toContain('<Reveal horizontal show={pressed} speed="move"><span style={MARK}><CheckIcon size={IC.inline} /></span></Reveal>');
    // No second mark, and none that mounts on the state: `? <CheckIcon` is the
    // shape that snaps, in either branch order.
    expect((chips.match(/<CheckIcon\b/g) || []).length).toBe(1);
    expect(chips).not.toMatch(/\?\s*<CheckIcon\b/);
    expect(chips).not.toMatch(/&&\s*<CheckIcon\b/);
  });

  it("the gap to the name is inside the reveal, so the whole 16px eases", () => {
    // With the atom's own gap the Reveal is a flex child from mount to unmount,
    // and the chip jumps 4px at each end of a 12px ease.
    const pressable = chips.slice(chips.indexOf("const PRESSABLE"), chips.indexOf("const MARK"));
    expect(pressable).toMatch(/\bgap: 0\b/);
    expect(chips).toMatch(/const MARK = \{[^}]*paddingRight: SP\.tight[^}]*\}/);
  });

  it("the ring and the ink ease with it, for every chip that is a button", () => {
    // The ease is the ATOM's (Patryk, 2026-10-09: the activity log's filter
    // chips are the same control and must not differ), so the tag chip names no
    // transition of its own: an inline one there would replace the atom's.
    expect(chips).not.toMatch(/\btransition\b/);
    expect(chips).toContain('className="mgt-hover-scale" style={PRESSABLE}');
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const ease = atoms.slice(atoms.indexOf("const CHIP_BUTTON_EASE"), atoms.indexOf("export function OutlineChip"));
    expect(ease).toContain('", border-color " + M.move + ", color " + M.move');
    expect(atoms).toContain('...(as === "button" ? { cursor: rest.disabled ? "default" : "pointer", transition: CHIP_BUTTON_EASE } : null),');
  });

  it("a disabled chip does not show the hand", () => {
    // The lift and the press dim skip `:disabled` in the stylesheet; the cursor
    // is the atom's inline style, which a class cannot reach. The Customers
    // row passes `disabled` for an account that may not edit bookings.
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    expect(atoms).toContain('cursor: rest.disabled ? "default" : "pointer"');
    const customers = code(join(ROOT, "src/components/CustomersSettings.jsx"), "utf8");
    expect(customers).toContain("disabled={!canEditGuestTags || !onSetCustomerTag}");
    const css = code(join(ROOT, "src/index.css"), "utf8");
    expect(css).toContain(".mgt-hover-scale:hover:not(:disabled)");
  });

  it("the chip's inline transition names everything the hover and press classes animate", () => {
    // An inline `transition` REPLACES a class's, so the atom restates the list
    // of `.mgt-hover-scale, .mgt-press`. Read out of the stylesheet, not typed
    // again here: a property added to the class and not to the atom would snap
    // on every button chip, and nothing else can see that.
    const rule = html.match(/\.mgt-hover-scale, \.mgt-press \{\s*transition:([^;]+);/);
    expect(rule, "the shared interaction transition is still one rule").not.toBeNull();
    const props = rule[1].split(",").map((p) => p.trim().split(/\s+/)[0]);
    expect(props).toEqual(["transform", "background-color", "color", "border-color", "box-shadow", "filter"]);
    const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
    const ease = atoms.slice(atoms.indexOf("const CHIP_BUTTON_EASE"), atoms.indexOf("export function OutlineChip"));
    for (const prop of props) {
      // The chip eases its ring and ink on M.move, slower than the class, on
      // purpose: there the tone is the change. Named is what this is about.
      const speed = prop === "color" || prop === "border-color" ? "M.move" : "M.tap";
      expect(ease, prop).toContain((prop === "transform" ? '"' : '", ') + prop + ' " + ' + speed);
    }
  });
});

// ── v18.5.0: an opened customer's tag chips stay under the finger ────────────
// The tag words under the phone number mounted ABOVE the chips of the opened
// row, so the first tag tapped (and the last removed) moved the chips 11px in
// the commit the tap caused (measured on DEV: 735.5 → 746.5 and back). The
// words are the closed row's now and fold away as it opens (Patryk's choice,
// 2026-10-09), so nothing above the chips changes while they can be tapped.
describe("a customer's tag words belong to the closed row", () => {
  const customers = code(join(ROOT, "src/components/CustomersSettings.jsx"), "utf8");

  it("the words sit in a Reveal that is shut while the row is open", () => {
    expect(customers).toContain('<Reveal show={!open && tagNames.length > 0}>{tagNames.length ? <div');
    // One place draws them, and it is that one.
    expect((customers.match(/tagNames\.join\(/g) || []).length).toBe(1);
    const at = customers.indexOf("tagNames.join(");
    expect(customers.lastIndexOf("<Reveal show={!open && tagNames.length > 0}>", at)).toBeGreaterThan(customers.lastIndexOf("</Reveal>", at));
  });

  it("it folds on the body's clock, so the row and its words move as one", () => {
    // The body is a default-speed Reveal; a `speed` on the words would finish
    // the header's 11px before or after the body beneath it.
    const words = customers.slice(customers.indexOf("<Reveal show={!open && tagNames.length > 0}"), customers.indexOf("tagNames.join("));
    expect(words).not.toContain("speed=");
    expect(customers).toContain("<Reveal show={open}>");
  });
});

// ── v18.19.0 (the motion sweep): the reminder rows fold like the strip's others ─
// Reminders were the one row section of the notification strip that was a plain
// map, so a reminder marked Done or snoozed vanished in a frame and the rows
// under it jumped. They go through BannerRows now. Doing so found a defect in
// BannerRows itself: the row was wrapped in a padding div inside its Reveal, so
// Reveal's cache kept the WRAPPER, and a caller whose `renderRow` answers null
// for a departed id (its data left with it) folded an empty box. Measured on DEV
// with two reminders: Done dropped the first to 0px in one frame and the second
// jumped 53px; after, the row eased 52 → 0 over ~510ms, the next row with it.
describe("the strip's row sections fold the row as it looked", () => {
  const rows = code(join(ROOT, "src/components/BannerRows.jsx"), "utf8");
  const reminders = code(join(ROOT, "src/hooks/useReminders.jsx"), "utf8");

  it("the wrapper is null when the row is, so Reveal's cache keeps the wrapper WITH the row", () => {
    expect(rows).toContain("const row = renderRow(id);");
    expect(rows).toMatch(/<Reveal key=\{id\} show=\{openIds\.has\(id\)\} inert=\{!openIds\.has\(id\)\}>\s*(?:\{\s*\}\s*)?\{row \? \(\s*<div style=\{\{[^\n]*\}\}>\s*\{row\}\s*<\/div>\s*\) : null\}\s*<\/Reveal>/);
  });

  it("the hairline never changes width, only colour, so no row steps 1px (code review)", () => {
    // Measured with the real BannerRows in a scratch root: a third row arriving
    // held the content below at 202 for the first frames, then eased to 243;
    // the first row leaving held the survivor at 162, then eased to 121.
    expect(rows).toContain('borderTop: "1px solid", borderTopColor: i > 0 ? "var(--border-soft)" : "transparent", transition: "border-top-color " + M.move');
    expect(rows).not.toMatch(/i > 0 \? \{ borderTop:/);
  });

  it("rows are drawn in the caller's order, a leaving one kept in place", () => {
    expect(rows).toContain("const order = useLeavingOrder(ids, renderIds);");
    expect(rows).toContain("{order.map(function (id) {");
  });

  it("the reminder rows go through BannerRows, never a plain map", () => {
    expect(reminders).toMatch(/<BannerRows ids=\{activeReminderBanners\.map\(function\(ab\)\{return ab\.fireKey;\}\)\} renderRow=\{reminderRow\} \/>/);
    expect(reminders).not.toMatch(/activeReminderBanners\.map\(function\(ab\)\{\s*return\s*\(?\s*</);
  });
});

// ── v18.19.0 (the motion sweep): a count badge arrives and leaves ─────────────
// CountBadge appeared and vanished in a frame (the WhatsApp unread count, the
// gear's crashes, a Settings tab's alert, the inbox's Needs action, and two
// inline counts). Measured on DEV with the real atom mounted in a scratch root:
// a float badge scaled 0.6 → 1 and faded in over ~260ms and out over ~254ms,
// showing its last number to the end; an inline one widened 65 → 89px over
// ~300ms with the next element easing along, and was inert while leaving; a
// number change (3 → 4) replayed nothing.
describe("a count badge arrives and leaves", () => {
  const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
  const badge = atoms.slice(atoms.indexOf("export function CountBadge"), atoms.indexOf("export function InlineAlert"));

  it("float rides a Presence on the badge pair, positioned on the wrapper", () => {
    expect(badge).toMatch(/<Presence show=\{on\} tag="span" inClass="mgt-badge-in" outClass="mgt-badge-out"\s+style=\{\{ position: "absolute", top: "var\(--badge-top, -6px\)", right: -6, display: "inline-flex" \}\}>\s*\{pill\}\s*<\/Presence>/);
  });

  it("inline rides a horizontal span Reveal, so the label beside it eases", () => {
    expect(badge).toContain('<Reveal horizontal tag="span" speed="move" show={on} inert={!on}>{pill}</Reveal>');
  });

  it("the pill is the wrapper's own child and null at zero, so the last count is cached", () => {
    expect(badge).toMatch(/const pill = on \? \(/);
    expect(badge).not.toMatch(/if \(!\(typeof n === "number" && n > 0\)\) return null;/);
  });

  it("the pair exists, scale and fade only, on the move token", () => {
    expect(html).toMatch(/@keyframes mgt-badge-in\s*\{ from \{ opacity: 0; transform: scale\(\.6\); \} to \{ opacity: 1; transform: none; \} \}/);
    expect(html).toMatch(/@keyframes mgt-badge-out\s*\{ from \{ opacity: 1; transform: none; \} to \{ opacity: 0; transform: scale\(\.6\); \} \}/);
    expect(html).toContain(".mgt-badge-in  { animation: mgt-badge-in var(--t-move) var(--ease-out) both; }");
    expect(html).toContain(".mgt-badge-out { animation: mgt-badge-out var(--t-move) var(--ease-in) both; }");
  });

  it("no caller mounts a badge conditionally, which would cut its exit", () => {
    const dir = join(ROOT, "src");
    const files = [];
    (function walk(d) {
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) walk(join(d, e.name));
        else if (/\.jsx?$/.test(e.name)) files.push(join(d, e.name));
      }
    })(dir);
    const offenders = [];
    for (const f of files) {
      const src = code(f, "utf8");
      // A ternary or && whose branch IS the badge. ActivityLogModal's
      // `k === "crash" ?` picks which chip carries one, a fixed fact per chip,
      // never a count, so it is the one shape allowed.
      const re = /(\?|&&)\s*<CountBadge\b/g;
      let m;
      while ((m = re.exec(src))) {
        const before = src.slice(Math.max(0, m.index - 20), m.index);
        if (!/k === "crash" $/.test(before)) offenders.push(f.slice(ROOT.length + 1));
      }
    }
    expect(offenders).toEqual([]);
  });
});

// ── v18.19.0 (the motion sweep): a control confirming itself cross-fades ─────
// Copy → check on a voucher's number, Add to waitlist → On the waitlist on the
// WhatsApp draft card: the mark swapped in a frame. Measured on DEV with the
// real atom in a scratch root: both directions cross-fade over ~145ms (the old
// mark to opacity 0 and scale 0.6, the new one from there), the control's width
// unchanged. The voucher button's own press could not be driven in the Browser
// pane: it refuses the clipboard write, so the button never reaches "Copied".
describe("a control confirming itself cross-fades its mark", () => {
  const atoms = code(join(ROOT, "src/components/atoms.jsx"), "utf8");
  const swap = atoms.slice(atoms.indexOf("export function IconSwap"), atoms.indexOf("export function TurnChevron"));

  it("IconSwap stacks both marks in one cell, easing opacity and transform on M.tap", () => {
    expect(swap).toContain('gridArea: "1 / 1"');
    expect(swap).toContain('transition: "opacity " + M.tap + ", transform " + M.tap');
    expect(swap).toContain('opacity: on ? 0 : 1, transform: on ? "scale(.6)" : "none"');
    expect(swap).toContain('opacity: on ? 1 : 0, transform: on ? "none" : "scale(.6)"');
  });

  it("both sites use it, and neither swaps its mark with a ternary", () => {
    const vouchers = code(join(ROOT, "src/components/VouchersSettings.jsx"), "utf8");
    expect(vouchers).toContain("<IconSwap on={done} offIcon={<CopyIcon size={IC.chrome} />} onIcon={<CheckIcon size={IC.chrome} />} />");
    expect(vouchers).not.toMatch(/done \? <CheckIcon/);
    const card = code(join(ROOT, "src/components/whatsapp/DraftCard.jsx"), "utf8");
    expect(card).toContain("<IconSwap on={onTheWaitlist} offIcon={<WaitIcon size={IC.inline} />} onIcon={<CheckIcon size={IC.inline} />} />");
    expect(card).not.toMatch(/onTheWaitlist \? <CheckIcon/);
  });
});
