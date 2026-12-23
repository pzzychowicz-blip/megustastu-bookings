// tests/wa-sandbox-integrity.test.js
//
// ── Why this file exists ─────────────────────────────────────────────────────
// **v18.0.0 phase 5 changed the world this file was written for, and the
// framing below is kept because the mechanism did not change — only who it
// protects.** The WhatsApp module now lives on `main`; most of what these
// assertions guard is production code, and the sync they warn about runs the
// other way, from a `main` that already contains these files into the sandbox.
// The guards still hold because what they pin is a set of small edits that a
// merge can silently revert, and a merge is still how these two branches meet.
// One assertion is now genuinely sandbox-only: the `X` shortcut. One is now
// genuinely production-only: `I` must NOT be WA_SANDBOX-gated.
//
// The original reason, unchanged in substance:
//
// The sandbox's own edits to files that PROD also owns are the one thing a
// production sync can silently revert, and at the 17.15.0 sync it reverted two
// of them at once.
//
// The mechanism is worth stating exactly, because it is not obvious and it will
// recur: when a shared file conflicts, the fast resolution is to take prod's
// copy — `git checkout --theirs`. That does not resolve the conflicted HUNK, it
// discards the ENTIRE ours-side of the file, **including hunks that never
// conflicted**. `useKeyboardShortcuts.js` conflicted on ONE line (`anyModal`)
// and lost the module's only two keyboard entry points with it. `atoms.jsx`
// conflicted on `Overlay` and lost a `minWidth: 0` nine lines of comment
// explained, eight versions after it was added to fix the exact bug it came
// back as.
//
// Neither loss is reachable from any other test, and — this is the part that
// makes a guard necessary rather than nice — **prod will never reintroduce
// them**. They are fixes for problems only the sandbox has, so every future
// sync pulls a prod file that has never contained them, and the reverting
// commit looks like a clean merge.
//
// The mount card has always carried this as a prose checklist ("after every
// sync, re-check ..."). A checklist that runs in a human's head once per sync
// is exactly the shape of thing this repo has repeatedly found written down and
// read past. These are the same facts as a build gate.
//
// ── Entry criterion ──────────────────────────────────────────────────────────
// Same as tests/stylesheet.test.js' CRITICAL_SELECTORS: does it fail SILENTLY
// when missing? A dropped `minWidth: 0` still builds, still passes lint, still
// renders — it just renders wrongly, on one surface, at one width. A dropped
// key handler does nothing at all until someone presses the key. Anything whose
// absence throws, or that another test already covers, does not belong here.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { resolveShortcut } from "../src/lib/shortcuts";

// v18.0.0 phase 5: COMMENTS OFF, the `settings-tabs.test.js` convention — and
// this file needed it more than most, because every guard below greps for a
// GATE and the comment above a gate habitually quotes it. Two of the assertions
// here now check that an old gating shape is ABSENT, which a raw read would
// fail the moment someone explained the change in a comment beside it. That is
// this repo's recorded trap (`tests/csp.test.js`' boot block; `src/index.css`'s
// header) arriving in the one file whose whole job is to survive a merge.
const read = (p) => stripComments(readFileSync(new URL("../" + p, import.meta.url), "utf8")).join("\n");

describe("WA sandbox — edits to shared PROD files survive a sync", () => {
  it("Reveal's VERTICAL inner track keeps minWidth: 0", () => {
    const atoms = read("src/components/atoms.jsx");
    // The vertical branch is the one that reads `gridTemplateRows`; its inner
    // style is the `: { overflow ... }` arm of the `horizontal ? ... : ...`.
    const vertical = atoms.match(/:\s*\{\s*overflow:\s*isRevealed[^}]*\}/g) || [];
    expect(vertical.length, "Reveal's inner-style ternary changed shape — re-read this test").toBe(1);
    expect(
      /minWidth:\s*0/.test(vertical[0]),
      "Reveal's vertical inner track has lost `minWidth: 0`. It is a GRID ITEM, so its " +
      "default `min-width: auto` is its content's MIN-CONTENT width — wrap `white-space: nowrap` " +
      "text (the WA conversation rows) and every row renders as wide as its own longest line " +
      "instead of filling the pane, with the ellipsis dead. Fixed in b9fc8d0 (17.6.0-wa-sandbox), " +
      "reverted by the 17.15.0 sync, restored. Prod will never put it back for you."
    ).toBe(true);
  });

  it("both Reveal branches hold their width, and only the horizontal one its height", () => {
    // The original defect was the vertical branch without `minWidth`, so both are
    // asked. Until v19.1.0 this asked both for `minHeight` too, and on iOS that zero
    // is what kept an open Reveal at its old height when the width changed
    // (tests/fold-width.test.js): a vertical fold needs only its `overflow: hidden`.
    const atoms = read("src/components/atoms.jsx");
    const arms = atoms.match(/[?:]\s*\{\s*overflow:\s*isRevealed[^}]*\}/g) || [];
    expect(arms.length, "expected exactly two Reveal inner-style arms").toBe(2);
    arms.forEach((arm) => expect(/minWidth:\s*0/.test(arm), "a Reveal inner track lost its width: " + arm).toBe(true));
    expect(arms.map((arm) => /minHeight/.test(arm)), "horizontal, then vertical").toEqual([true, false]);
  });

  it("the I and X shortcuts exist, and each is gated on the RIGHT thing", () => {
    // v18.0.0 phase 5 split these two. They were both WA_SANDBOX-gated while the
    // module could only exist in a sandbox build; now the INBOX ships to
    // production behind the module switch and only the SIMULATOR is sandbox-only.
    // The invariant this test was written for is unchanged and is the reason it
    // still checks each one separately: gated, not merely present — an ungated
    // handler is a second door to a surface whose front door is gated, and
    // gating one door is gating none.
    const kb = read("src/hooks/useKeyboardShortcuts.js");
    expect(kb, "the WA_SANDBOX import is gone, so the X gate below cannot be honoured")
      .toContain('from "../lib/waSandbox"');
    // v18.4.4: the two keys are rows in lib/shortcuts.js, and the hook hands
    // the build constant over. So the gates are ASKED here, each one against
    // the other's flag, and the hand-over is read.
    expect(kb, "the hook no longer hands WA_SANDBOX to the shortcut table, so X is dead in the sandbox too")
      .toContain("sandbox:WA_SANDBOX");
    const press = (key, moduleOn, sandbox) => resolveShortcut({ key }, { hasModule: (id) => moduleOn && id === "whatsapp" },
      { sandbox, today: "2026-01-01", settingsTabs: () => [] });
    expect(press("i", true, false),
      "the `I` shortcut (open inbox) is missing or no longer gated on the whatsapp MODULE").not.toBe(null);
    expect(press("i", false, true),
      "the `I` shortcut is WA_SANDBOX-gated — that flag is false in every production " +
      "build, so the module switch could be ON and the shortcut would still do nothing").toBe(null);
    expect(press("x", false, true),
      "the `X` shortcut (open simulator) is missing").not.toBe(null);
    expect(press("x", true, false),
      "the `X` shortcut is no longer WA_SANDBOX-gated — the " +
      "simulator must stay structurally unreachable in production").toBe(null);
  });

  it("useFlip still accepts the isQuiet predicate", () => {
    // Not superseded by v17.15.0's container-relative measurement: that cancels
    // a shift OF the container, this covers a sibling's height transition
    // easing rows WITHIN it. Losing it replays a move the user already watched.
    expect(read("src/components/atoms.jsx")).toMatch(/export function useFlip\(deps,\s*isQuiet\)/);
  });

  it("useRevealRows still accepts { speed, instantIn }", () => {
    const src = read("src/hooks/useRevealRows.js");
    expect(src).toMatch(/export function useRevealRows\(ids,\s*resetKey,\s*opts\)/);
    expect(src).toContain("instantIn");
    expect(src, "the prune window must derive from the caller's named speed").toContain("exitHold(speed)");
  });

  it("Reveal still offers `presentational`, and the conversation list still uses it", () => {
    // Without it the list stops OWNING its items — three levels of generic div
    // between `role="list"` and each `role="listitem"` — and a screen reader
    // loses the count and position the role exists to give. Nothing throws.
    expect(read("src/components/atoms.jsx")).toMatch(/export function Reveal\(\{[^}]*presentational[^}]*\}\)/);
    expect(read("src/components/whatsapp/ConversationList.jsx")).toMatch(/^\s*presentational\s*$/m);
  });

  it("Overlay still offers panel mode, and the inbox still uses it", () => {
    expect(read("src/components/atoms.jsx")).toMatch(/export function Overlay\(\{[^}]*panel[^}]*\}\)/);
    expect(read("src/components/whatsapp/InboxPanel.jsx")).toMatch(/<Overlay[^>]*panel=\{/);
  });

  it("AlertPanel still offers `action` and `onHeaderClick`, and both panes use them", () => {
    // v17.15.3. AlertPanel is a PROD file the sandbox extended, so it is now a
    // shared merge file and inherits this file's whole reason for existing.
    //
    // It meets the entry criterion exactly — does it fail SILENTLY when missing.
    // Both props are optional and read only through destructuring, so a sync
    // that took prod's copy wholesale would drop them and React would pass the
    // callers' `action={…}` / `onHeaderClick={…}` straight into the void: the
    // draft banner loses its only dismiss, the intent banner loses its Apply /
    // Handled buttons AND its collapse toggle, and the build, the lint and the
    // other 649 tests all stay green.
    const ap = read("src/components/AlertPanel.jsx");
    expect(ap).toMatch(/export function AlertPanel\(\{[^}]*\baction\b[^}]*\}\)/);
    expect(ap).toMatch(/export function AlertPanel\(\{[^}]*\bonHeaderClick\b[^}]*\}\)/);
    // …and it is actually RENDERED, not merely accepted and dropped.
    expect(ap).toMatch(/\{action \?/);
    expect(ap).toMatch(/onClick=\{onHeaderClick\}/);
    expect(read("src/components/whatsapp/DraftCard.jsx")).toMatch(/action=\{/);
    const ib = read("src/components/whatsapp/IntentBanner.jsx");
    expect(ib).toMatch(/action=\{/);
    // v18.2.0 phase 49: the toggle is passed whenever the banner HAS a body to
    // disclose; a linked cancel request is one line with nothing to open.
    expect(ib).toMatch(/onHeaderClick=\{opens \? toggle : undefined\}/);
  });

  it("the WhatsApp settings tab is spliced into the ONE tab list", () => {
    // Lose this and the whole WhatsApp settings tab disappears, taking
    // auto-archive-on-complete's only control with it — silently, since
    // SETTINGS_TABS is also what drives the ←/→ tab cycle.
    //
    // v18.0.0 phase 5: the splice became a declaration. `WA_SANDBOX ? [...] : []`
    // removed the tab from the list at BUILD time; `module: "whatsapp"` leaves it
    // in the one list and lets `visibleTabs` hide it, which is what makes the
    // ←/→ cycle and the tab bar agree without either knowing about WhatsApp.
    const chrome = read("src/components/SettingsChrome.jsx");
    expect(chrome).toMatch(/id: "whatsapp",\s*label: "WhatsApp",\s*module: "whatsapp"/);
    expect(chrome, "the WA tab is back to a build-time splice — an admin could not switch it on")
      .not.toMatch(/WA_SANDBOX \?[^:]*id: "whatsapp"/);
  });

  it("firebase.js keeps the VITE_FB_TARGET override, and forceWebSockets runs BEFORE getDatabase", () => {
    // The highest-stakes line in the sandbox: the override is what points the
    // DEPLOYED sandbox at DEV Firebase. Lose it and
    // megustastu-bookings-wa-sandbox.vercel.app writes to PROD.
    const fb = read("src/firebase.js");
    expect(fb, "the VITE_FB_TARGET override is gone — a deployed sandbox build would hit PROD Firebase")
      .toContain("VITE_FB_TARGET");
    // Ordering is a real SDK constraint, not style: transports must be chosen
    // before the first Database instance exists.
    expect(fb.indexOf("forceWebSockets()")).toBeGreaterThan(-1);
    expect(
      fb.indexOf("forceWebSockets()") < fb.indexOf("getDatabase(app)"),
      "forceWebSockets() must be called before getDatabase()"
    ).toBe(true);
  });

  it("every relative import in the Node ESM chain carries its .js extension", () => {
    // The 17.16.12 sync's own break, generalised so the next one cannot be new.
    //
    // src/lib/whatsapp.js is imported by the BACKEND — api/_lib/inbound-core.js
    // and the :3999 harness — so every file reachable from it through relative
    // imports is loaded by Node ESM, which does NOT resolve an extensionless
    // specifier. Vite does not care either way, so the whole class is invisible
    // to the build, to lint, and to the running app: prod's v17.4.1 added an
    // extensionless "./booking-logic" to customers.js and killed the backend
    // outright, and prod's v17.16.2 did it again with "./day" in constants.js,
    // a file the sandbox had never had to touch before.
    //
    // Pinning the two known files would have missed the second one, because the
    // second one was a file joining the chain rather than a file changing. So
    // this WALKS the chain: whatever prod adds next is already covered, and the
    // failure names the exact import to fix.
    const seen = new Set();
    const bad = [];
    const walk = (rel) => {
      if (seen.has(rel)) return;
      seen.add(rel);
      const src = read(rel);
      const dir = rel.slice(0, rel.lastIndexOf("/"));
      // Both `import ... from "./x"` and `export ... from "./x"`.
      const re = /(?:^|\n)\s*(?:import|export)[\s\S]*?from\s+"(\.[^"]*)"/g;
      let m;
      while ((m = re.exec(src)) !== null) {
        const spec = m[1];
        if (!spec.endsWith(".js")) { bad.push(rel + ' -> "' + spec + '"'); continue; }
        walk(dir + "/" + spec.replace(/^\.\//, ""));
      }
    };
    walk("src/lib/whatsapp.js");

    // Tautology guard: if the walk stops finding files, every assertion above
    // passes by looking at nothing. The chain is whatsapp -> customers ->
    // booking-logic -> constants -> day, so four hops beyond the entry point.
    expect(seen.size, "the ESM walk should reach the whole lib chain — if this " +
      "drops the guard has stopped looking").toBeGreaterThanOrEqual(5);

    expect(bad, "a relative import with no .js extension in the chain the WA " +
      "backend loads: " + bad.join(", ") + " — Node ESM cannot resolve it, and " +
      "nothing else in the repo will tell you (build, lint and the browser app " +
      "are all fine). Add the extension.").toEqual([]);
  });

  it("the phone primitives are still imported from customers.js, with the explicit extension", () => {
    // The complementarity contract: ONE phone-identity primitive, never two.
    // The `.js` is load-bearing — this file is imported by Node ESM server code.
    expect(read("src/lib/whatsapp.js")).toMatch(
      /export \{[^}]*matchCustomerByPhone[^}]*\} from "\.\/customers\.js"/
    );
  });
});
