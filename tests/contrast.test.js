// tests/contrast.test.js
//
// v17.8.0 — the fill/ink contrast guard.
//
// ── The bug this exists to prevent ───────────────────────────────────────────
// Every saturated fill in this app was written as `rgba(hue, 0.7–0.92)` and
// declared in `:root` only, with a comment stating the block/table/button
// tokens are "theme-invariant (saturated fills read on both themes)". They are
// not. An alpha fill composites toward whatever is BEHIND it, so the same token
// lands in a different place per theme: over dark-mode's near-black sheet it
// darkens and white text pops, over light-mode's near-white sheet it washes out
// and white text dissolves.
//
// Measured before the fix, white text in LIGHT mode:
//   --tbl-out-rgb (9 table pills)  2.15:1     --block-pending  1.84:1
//   --btn-nav (inactive view btns) 1.90:1     --btn-default    2.02:1
// The same tokens in dark mode: 3.54, 2.20, 7.65, 7.12. Dark mode passed, light
// mode failed, and light mode is the one running on a terrace tablet in Canary
// Islands daylight. Nobody had checked the light side in eight versions.
//
// The four fills that DID pass were the four authored as opaque and picked
// deliberately: --app-success-solid, --app-danger-solid, --app-warn-solid,
// --tag-flag. That is the whole lesson, and it is now the rule:
//
//   A fill that carries TEXT is chosen for its contrast against its ink, per
//   theme. Alpha is for decoration, never for a text-bearing surface.
//
// ── Why the registry lives here and not in the source ────────────────────────
// The pairing of a fill with the alpha it is USED at is the thing that goes
// stale — constants.js composes `rgba(var(--tbl-out-rgb), 0.8)` a long way from
// index.html, where the triplet is defined. Keeping both halves in one table is
// what lets the check see what the screen sees. If you change an alpha in
// constants.js, change it here, and the test will tell you what it cost.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "vite";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { timelineCode } from "./timeline-source.js";

// v17.15.1: the token blocks moved out of index.html into src/index.css (the
// service worker can cache a hashed asset; it re-sent the inline block on every
// open). Same bytes, same blocks — only the file changed.
const HTML = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src", "index.css"),
  "utf8"
);

// ── Theme token extraction ───────────────────────────────────────────────────
// Both blocks are flat `--name: value;` lists. Dark inherits from light, so the
// dark map is light overlaid with the dark block — which is exactly the
// inheritance the browser performs, and the reason a light-only token was able
// to be wrong in dark for so long without anyone noticing.
// v18.3.0 (A10): split in two so the @media (prefers-contrast: more) block can
// be taken apart the same way — `bodyOf` finds a rule's body (the FIRST match,
// brace-counted) in any source string, `block` reads its tokens.
function block(selector, src = HTML) {
  const out = {};
  for (const m of bodyOf(selector, src).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]] = m[2].trim();
  return out;
}
function bodyOf(selector, HTML) {
  const i = HTML.indexOf(selector);
  if (i < 0) throw new Error("no " + selector + " block in src/index.css");
  const open = HTML.indexOf("{", i);
  // /code-review: brace-counted, not sentinel-matched. This used to look for
  // the block's closing brace by its INDENTATION ("\n      }" when the rules
  // lived inside index.html's <style>), which the v17.15.1 move turned into a
  // column-0 "\n}" — an even weaker anchor, since it stops at the first line
  // starting with a brace. Both break the moment the file is reformatted or a
  // token block is wrapped in an at-rule, and they break by SILENTLY
  // truncating the token map, so the contrast pass would then measure a
  // partial palette instead of failing. Counting depth cannot be fooled by
  // whitespace.
  let depth = 0, end = -1;
  for (let j = open; j < HTML.length; j++) {
    if (HTML[j] === "{") depth++;
    else if (HTML[j] === "}" && --depth === 0) { end = j; break; }
  }
  if (end < 0) throw new Error("unbalanced " + selector + " block in src/index.css");
  return HTML.slice(open + 1, end);
}
// v18.2.0: a token may ALIAS another (`--btn-dismiss: var(--app-btn-slate)`),
// and the alias must resolve per theme, after the dark block has overridden the
// target — so resolution runs on each merged map, never on the raw blocks. The
// alternative was pasting slate's literal into --btn-dismiss in both themes,
// which is the "a literal duplicate of a token is a token that cannot be fixed"
// defect DESIGN.md records. Depth-limited, and a cycle or a dangling name
// THROWS rather than handing parse() a string it would misread.
function resolveAliases(map) {
  const out = {};
  for (const k of Object.keys(map)) {
    let v = map[k];
    for (let hop = 0; hop < 5; hop++) {
      const m = v.match(/^var\((--[a-z0-9-]+)\)$/);
      if (!m) break;
      if (!(m[1] in map)) throw new Error(k + " aliases " + m[1] + ", which src/index.css does not declare");
      v = map[m[1]];
      if (hop === 4) throw new Error(k + " is an alias chain five deep, or a cycle");
    }
    out[k] = v;
  }
  return out;
}
const RAW_LIGHT = block(":root {");
const RAW_DARK = block('[data-theme="dark"] {');
const LIGHT_VARS = resolveAliases(RAW_LIGHT);
const DARK_VARS = resolveAliases(Object.assign({}, RAW_LIGHT, RAW_DARK));

// ── v18.3.0 (A10): the THIRD and FOURTH theme states ────────────────────────
// Increase Contrast (`@media (prefers-contrast: more)`) overrides tokens in
// both themes. The overlay order is the cascade's: the media block comes after
// both base blocks at the same specificity, so in dark its `:root` rule beats
// the dark block and its own dark rule then beats that. Aliases resolve on the
// merged map, so `--border-soft: var(--text-muted)` takes each theme's ink.
const MORE_SRC = bodyOf("@media (prefers-contrast: more)", HTML);
const RAW_MORE_LIGHT = block(":root {", MORE_SRC);
const RAW_MORE_DARK = block('[data-theme="dark"] {', MORE_SRC);
const LIGHT_MORE_VARS = resolveAliases(Object.assign({}, RAW_LIGHT, RAW_MORE_LIGHT));
const DARK_MORE_VARS = resolveAliases(Object.assign({}, RAW_LIGHT, RAW_DARK, RAW_MORE_LIGHT, RAW_MORE_DARK));
const VARS = { light: LIGHT_VARS, dark: DARK_VARS, "light-more": LIGHT_MORE_VARS, "dark-more": DARK_MORE_VARS };
// the base theme a state is measured against (BASE, and a per-theme floor)
const baseOf = (theme) => (theme.startsWith("dark") ? "dark" : "light");

// ── Colour maths ─────────────────────────────────────────────────────────────
function parse(v) {
  const hex = v.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const short = v.match(/^#([0-9a-f]{3})$/i);
  if (short) {
    const [x, y, z] = short[1].split("");
    return { r: parseInt(x + x, 16), g: parseInt(y + y, 16), b: parseInt(z + z, 16), a: 1 };
  }
  const n = v.match(/-?[\d.]+/g);
  if (!n) throw new Error("unparseable colour: " + v);
  return { r: +n[0], g: +n[1], b: +n[2], a: n[3] !== undefined ? +n[3] : 1 };
}
const chan = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = (c) => 0.2126 * chan(c.r) + 0.7152 * chan(c.g) + 0.0722 * chan(c.b);
const over = (fg, bg) => ({
  r: fg.a * fg.r + (1 - fg.a) * bg.r,
  g: fg.a * fg.g + (1 - fg.a) * bg.g,
  b: fg.a * fg.b + (1 - fg.a) * bg.b,
  a: 1,
});
function ratio(a, b) {
  const [L1, L2] = [lum(a), lum(b)];
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}

// The surface a fill sits on. Both are the app's real sheet/panel colour with
// its own alpha already resolved, and both are now the LIGHTEST plausible base.
// Measured in the running app, not assumed: a table badge and a View button
// both composite against pure WHITE, because the card they sit in is itself
// translucent all the way down to the sheet. An earlier version of this file
// guessed --bg-soft (248,250,253) and every solved value came out ~0.06 short
// of the bar — right maths, wrong backdrop.
//
// ── v18.0.0 session 8: the DARK base was the wrong extreme ──────────────────
// It was #24252a, and this comment described the pair as "the LIGHTEST (light)
// and DARKEST (dark) plausible base, i.e. the worst case for washout in each
// theme". The second half was false, and false in the direction that hides
// failures. Washout is a pale ink losing its surface, so a pale ink gets WORSE
// as the surface behind it gets LIGHTER — and in dark theme essentially every
// ink is pale. Taking the darkest sheet therefore measured the entire dark half
// of this registry OPTIMISTICALLY: it is the worst case for a dark ink on a
// light fill, which is the LIGHT theme's problem, and the best case for the one
// dark actually has. One sentence, applied to both themes, correct for one.
//
// The new value is measured rather than reasoned. A sweep in the running app
// (dark, Settings open) walked every element with a TRANSLUCENT background that
// carries text, composited its whole ancestor chain to an opaque colour, and
// took the lightest: **rgb(50,50,52)** — a Section panel over the modal sheet
// over --bg-app. That sweep also reproduces the figure this change was reported
// against: the voucher row's disclosure control paints rgb(57,57,59), exactly
// as ROADMAP.md recorded it.
//
// What it cost, and it is the point of doing it: FOUR pairs were below their
// bar the moment the base was honest, having read as passing for versions —
// --text-muted on --bg-soft at 3.92:1 (genuine secondary TEXT, not the chevron
// the ROADMAP entry assumed), --btn-disabled at 4.17, --tbl-out-rgb at 4.41 and
// --block-seated at 4.44. All four tokens were nudged by 1–5% in the dark block
// of src/index.css, which is invisible on screen and is what makes this half of
// the registry a floor instead of a ceiling.
//
// ONE limitation is left, deliberately, and it is named here rather than
// discovered later. A single base per theme measures every fill on the lightest
// surface in the app, including a fill that can never reach it: --block-seated
// only ever paints on the timeline grid (rgb(33,35,39)), where it was already at
// 4.56:1. It was nudged anyway — a 1% shift is cheaper than a second way of
// measuring, and --tbl-out-rgb proves the instinct to except such a fill is not
// safe, since TBL.out turned out to be painted in BlockModal, PrefPickerModal
// and TableGrid as well as on the grid. If that ever costs a colour worth
// keeping, the answer is a per-entry `on:` surface, not a second base.
const BASE = { light: { r: 255, g: 255, b: 255, a: 1 }, dark: { r: 50, g: 50, b: 52, a: 1 } };

// ── The registry ─────────────────────────────────────────────────────────────
// alpha  — what constants.js actually composes the token at (null = the token
//          carries its own alpha, so it is used verbatim).
// ink    — the token painted ON it.
// role   — `label` is small bold text (<18.66px) and takes the full AA 4.5:1.
//          `button` is a solid control with a word on it. It took 3:1 from v17.8.0
//          on the argument that position and shape carry the meaning, and takes
//          the same 4.5:1 since v18.14.0 (M1, Patryk's decision of 2026-10-31):
//          the tablet sits in a dim room in front of someone who struggles with
//          small text, and a 36px pill is not large. Amber and yellow stay exempt
//          by the same decision (below).
const FILLS = [
  // Table badges — 11px/600, the most-read label in the app.
  { fill: "--tbl-out-rgb", alpha: 0.8, ink: "--text-on-accent", role: "label", what: "outdoor table badge" },
  { fill: "--tbl-ind-rgb", alpha: 0.8, ink: "--text-on-accent", role: "label", what: "indoor table badge" },

  // Timeline blocks. Each fill names its OWN ink via BLOCK_INK, and all five
  // currently take white.
  //
  // Three of them are held to the label bar. The AMBER PAIR is a recorded
  // exemption (`role: "exempt"`), not an oversight — see below.
  { fill: "--block-confirmed", alpha: null, ink: "--ink-confirmed", role: "exempt", what: "confirmed block" },
  { fill: "--block-pending", alpha: null, ink: "--ink-pending", role: "exempt", what: "pending block" },
  { fill: "--block-completed", alpha: null, ink: "--ink-completed", role: "exempt", what: "completed block" },
  { fill: "--block-seated", alpha: null, ink: "--ink-seated", role: "label", what: "seated block" },
  { fill: "--block-cancelled", alpha: null, ink: "--ink-cancelled", role: "label", what: "cancelled block" },

  // v17.15.0: the SOFT semantic pane and the ink on it — the notification
  // strip's danger sections and the modal InlineAlert that copies their shape.
  // Registered because the pairing was WRONG when it was measured: the tone was
  // --status-offline, which is #ff3b30 in both themes while --danger-bg inverts,
  // giving 3.03:1 in light against 4.31:1 in dark. Neither the coverage guard
  // below nor check:style could see it — the guard's prefixes do not match
  // `--danger-bg`, and a token pair is not a literal. So it is named here, and
  // whoever adds the warn or suggest pane should name theirs too.
  { fill: "--danger-bg", alpha: null, ink: "--danger-text", role: "label", what: "danger pane (strip section + InlineAlert)" },

  // v17.15.2: the OTHER four semantic panes, which the entry above told the
  // next person to add — "whoever adds the warn or suggest pane should name
  // theirs too". They existed already; nobody had named them, which is how the
  // offline pane shipped BELOW AA in both themes (see its entry) and how the
  // warn ink's light/dark hue split survived. A pane is registered here the
  // moment it exists, not the moment someone suspects it.
  { fill: "--app-overlap-bg", alpha: null, ink: "--warn-text", role: "label", what: "warn pane (strip overlap/late/reminders/closed/reshuffle)" },
  { fill: "--warn-bg", alpha: null, ink: "--warn-text", role: "label", what: "warn pane (form: no-shows, duplicate phone, closed day, kitchen)" },
  { fill: "--suggest-bg-soft", alpha: null, ink: "--success-text", role: "label", what: "success pane (strip waitlist section)" },
  { fill: "--suggest-bg", alpha: null, ink: "--success-text", role: "label", what: "success pane (form: past bookings)" },
  // v17.15.2: the offline pane, registered with the tone it now SHIPS. Its tone
  // was --status-offline — #ff3b30 in BOTH themes while --app-offline-bg
  // inverts — giving 3.13:1 light and 3.90:1 dark: below AA in EITHER theme,
  // not merely swinging between them. It is the third section to have worn that
  // token; v17.15.0 caught two of the three and this one sat two lines away.
  { fill: "--app-offline-bg", alpha: null, ink: "--app-offline-text", role: "label", what: "offline pane (strip)" },

  // v17.15.5 — the LIST CARD as a text-bearing surface. Until now nothing
  // painted semantic ink directly onto a card: every flag in that row was a
  // SOLID pill, so the pairing being measured was fill-vs-white and the card
  // underneath was irrelevant. Dropping the fills makes the card itself the
  // surface, which is a pairing neither guard in this repo could have seen —
  // `check:style` sees literals and the coverage check below sees a list of
  // PREFIXES, and `--bg-card-strong` matches neither. That is the same blind
  // spot that shipped the strip's danger sections at 3.03:1.
  //
  // Both card fills are alpha over the sheet, so in LIGHT they composite to the
  // same white and the two rows are identical by construction — kept apart
  // anyway, because the day one of them stops being alpha is the day that stops
  // being true and nobody will re-derive it.
  { fill: "--bg-card-strong", alpha: null, ink: "--text-secondary", role: "label", what: "card flag, neutral (locked / ★ / manual / stayed)" },
  { fill: "--bg-card-strong", alpha: null, ink: "--warn-text", role: "label", what: "card flag, warn (no-show / late)" },
  { fill: "--bg-card-strong", alpha: null, ink: "--success-text", role: "label", what: "card flag, success (deposit / live duration)" },
  { fill: "--bg-card-strong", alpha: null, ink: "--danger-text", role: "label", what: "card flag, danger (double-booked)" },
  { fill: "--bg-card-dim", alpha: null, ink: "--text-secondary", role: "label", what: "card flag, neutral (seated/completed/cancelled card)" },
  { fill: "--bg-card-dim", alpha: null, ink: "--warn-text", role: "label", what: "card flag, warn (seated/completed/cancelled card)" },
  { fill: "--bg-card-dim", alpha: null, ink: "--success-text", role: "label", what: "card flag, success (seated/completed/cancelled card)" },
  { fill: "--bg-card-dim", alpha: null, ink: "--danger-text", role: "label", what: "card flag, danger (double-booked, dim card)" },
  // v18.2.0 phase 21: the Plan view's availability label, drawn on a FREE
  // table, whose fill is PlanView's FREE_FILL = --bg-card. Secondary ink for
  // "until 19:30", the warn ink when that window is too short for a walk-in.
  { fill: "--bg-card", alpha: null, ink: "--text-secondary", role: "label", what: "plan: a free table's 'until 19:30'" },
  { fill: "--bg-card", alpha: null, ink: "--warn-text", role: "label", what: "plan: a free table too short for a walk-in" },

  // v18.0.0 session 8 — the SECTION PANEL as a text-bearing surface, registered
  // for the reason the card fills above were: something finally painted
  // semantic ink straight onto it, and neither guard in this repo could see it.
  // `check:style` sees literals and the coverage check below enumerates the
  // --block/--btn/--tbl/--tl/--wa prefixes, so `--bg-soft` matches neither.
  //
  // What was actually wrong: the vouchers list's disclosure control carried
  // `--btn-nav`, which is declared once and is therefore theme-invariant dark
  // slate, while its contents are OutlineChips and a chevron in inks that flip.
  // Measured in the running app in LIGHT theme — --success-text 2.37:1,
  // --text-secondary 2.51:1, --text-muted 1.99:1 — against 6.83 / 7.21 / 5.74
  // once the fill flips with them. Dark was fine, which is why it was reported
  // as a light-mode bug and why nothing here caught it: --btn-nav's only
  // registered ink is white, at exactly the 3:1 button bar.
  //
  // All four chip tones are reachable on this surface (STATE_TONE maps open →
  // success, expired → warn, void → danger, spent → neutral), so all four are
  // named rather than only the one in the screenshot — the half-a-family
  // omission this file has already been caught by twice.
  { fill: "--bg-soft", alpha: null, ink: "--text-secondary", role: "label", what: "panel chip, neutral (voucher row: balance left / manual)" },
  { fill: "--bg-soft", alpha: null, ink: "--success-text", role: "label", what: "panel chip, success (voucher row: open)" },
  { fill: "--bg-soft", alpha: null, ink: "--warn-text", role: "label", what: "panel chip, warn (voucher row: expired); the form's past date" },
  { fill: "--bg-soft", alpha: null, ink: "--danger-text", role: "label", what: "panel chip, danger (voucher row: void)" },
  { fill: "--bg-soft", alpha: null, ink: "--text-muted", role: "label", what: "panel secondary text + the voucher row's disclosure chevron" },
  { fill: "--bg-soft", alpha: null, ink: "--text-primary", role: "label", what: "panel body text (redemption rows, customer history)" },
  // v18.2.0 phase 47: the voucher picker's list names a voucher already on
  // another live booking in the warn ink, on the autocomplete menu's fill.
  { fill: "--bg-ac-menu", alpha: null, ink: "--warn-text", role: "label", what: "voucher suggestion: already on another booking" },

  // v18.2.0 — the SEGMENTED CONTROL (atoms' SEG_TRACK / segStyle): Settings'
  // TabBar since v16.2.0, and now the main view switcher in the header, which
  // is the app's most-pressed control. Neither pair was registered — `--bg-*`
  // matches none of the coverage guard's prefixes, the blind spot the two
  // blocks above already record — so they were unmeasured on the one surface
  // every shift uses.
  // The chosen segment's ink was --accent: 4.02:1 light, 2.25:1 dark, measured
  // by THIS entry the first time it existed. Primary text since v18.2.0.
  { fill: "--bg-tab-active", alpha: null, ink: "--text-primary", role: "label", what: "segmented control, the chosen segment (view switcher, Settings tabs)" },
  { fill: "--bg-tabbar", alpha: null, ink: "--text-muted", role: "label", what: "segmented control, an unchosen segment" },

  // Solid semantic fills — already correct before this pass; here so they stay so.
  { fill: "--app-success-solid", alpha: null, ink: "--text-on-accent", role: "label", what: "success tag" },
  { fill: "--app-danger-solid", alpha: null, ink: "--text-on-accent", role: "label", what: "danger tag" },
  { fill: "--app-warn-solid", alpha: null, ink: "--text-on-accent", role: "label", what: "warn tag" },
  { fill: "--tag-flag", alpha: null, ink: "--text-on-accent", role: "label", what: "booking flag tag" },

  // Buttons.
  // v18.14.0 (correction 5): every secondary grey is one quiet button, on the field's
  // pale fill with --text-secondary, and the rows for the seven greys it replaced
  // went with their tokens. Translucent, so this reading is over BASE alone: "the
  // quiet button on what it sits on", below, is the screen's.
  { fill: "--btn-quiet", alpha: null, ink: "--text-secondary", role: "button", what: "the quiet button" },
  { fill: "--btn-tables", alpha: null, ink: "--text-on-accent", role: "button", what: "Assign tables" },
  { fill: "--btn-edit", alpha: null, ink: "--text-on-accent", role: "button", what: "Edit" },
  { fill: "--btn-today", alpha: null, ink: "--text-on-accent", role: "button", what: "Today" },
  { fill: "--btn-del", alpha: null, ink: "--text-on-accent", role: "button", what: "Delete" },
  { fill: "--btn-orange", alpha: null, ink: "--text-on-accent", role: "button", what: "walk-in / count" },
  // v18.2.0 phase 28: a row's destructive button at rest (mkDangerBtn, the
  // Layout ×) is the danger pane's pair used as a button; and Layout's Cancel ×
  // left the red for the stepper's neutral, which the form's ± steppers have
  // always drawn on and nothing had registered.
  { fill: "--danger-bg", alpha: null, ink: "--danger-text", role: "button", what: "row delete at rest (mkDangerBtn)" },
  // v18.14.0 (M4): it was solid red at half opacity, white on it, 1.7–1.94:1.
  { fill: "--danger-bg", alpha: null, ink: "--danger-text", role: "label", what: "a busy table in the picker (TableGrid): the number and the word" },
  { fill: "--bg-stepper", alpha: null, ink: "--text-primary", role: "button", what: "stepper ± and Layout's Cancel ×" },
  // v18.2.0 phase 34: the Week / Month / Stats cells, opaque now. Today's
  // number has a test of its own below ("blue words"): the worst ground under it
  // is the fullest day's wash, which is no token.
  { fill: "--bg-cal-cell", alpha: null, ink: "--text-primary", role: "label", what: "calendar cell: the day, the covers" },
  { fill: "--bg-cal-cell", alpha: null, ink: "--text-secondary", role: "label", what: "calendar cell: a month day's cover count" },
  { fill: "--bg-cal-cell", alpha: null, ink: "--text-muted", role: "label", what: "calendar cell: an empty day's 0, a week day's bookings (v19.1.0: 4.12 in Dark on the faint ink)" },

  // The --app-btn-* family. These were missed by the first pass of this file
  // because the coverage check below only knew the --btn-* prefix, and the one
  // that matters most — the INACTIVE View button, the control staff look at on
  // every screen — is --app-btn-grey, not --btn-nav. It measured 1.94:1. Two
  // names for one concept is how a fill hides from its own audit.
  { fill: "--app-btn-grey", alpha: null, ink: "--text-on-accent", role: "button", what: "a Completed button (--btn-completed), a tab's count badge" },
  { fill: "--app-btn-grey-strong", alpha: null, ink: "--text-on-accent", role: "button", what: "a neutral title pill" },

  // v17.13.0 — two fills that reached this file only because the colour rule
  // in check:style forced them out of the components. Both carried white text
  // as hand-written literals, i.e. in the one form this file cannot see: it
  // enumerates TOKENS, and "an audit that enumerates tokens has a blind spot
  // exactly the size of the literals."
  { fill: "--app-btn-dark", alpha: null, ink: "--text-on-accent", role: "button", what: "timeline Follow, while following" },
  // v18.14.0 (M1): the primary button of every form, unregistered until now because
  // it is a text-bearing use of a token whose name says nothing about buttons. An
  // `exempt` entry only in Dark: EXEMPT_FLOOR holds Light at the bar. See there.
  { fill: "--accent", alpha: null, ink: "--text-on-accent", role: "exempt", what: "the primary button (Save booking, Assign, the blue modal titles)" },
  // v18.14.0 (M1): the status buttons, through STATUS_BTN_BG. The other four are the
  // block's own fill and already measured above.
  { fill: "--btn-completed", alpha: null, ink: "--ink-completed", role: "button", what: "the Completed status button" },
  // The greyed-out primary in both form footers, ReminderEditor and ManualModal.
  //
  // v17.13.0 recorded this as an EXEMPTION: WCAG 1.4.3 exempts inactive
  // components, and white on this fill measured 1.31:1 in light — at which the
  // label is not dim, it is GONE, so a staff member who had not filled the date
  // saw an empty pill rather than a greyed-out "Save booking". It was left as a
  // design question rather than answered inside a gate-closing commit.
  //
  // **v17.14.0 answered it, and it is no longer an exemption.** The ink is
  // `--btn-disabled-ink`, which is per-theme because the FILL is :root-only and
  // composites toward whatever is behind it — so its effective colour flips WITH
  // the theme even though its declaration does not. That is why `--text-muted`
  // was the wrong answer despite being the obvious one: it inverts the same way
  // the composite does, measuring 4.59:1 light but 2.30:1 dark, which would have
  // swapped which theme was broken rather than fixing either. White was the
  // mirror image: 1.30:1 light, 6.42:1 dark.
  //
  // The light ink is a step darker than --text-muted, and the reason is a limit
  // of THIS FILE worth stating: in LIGHT, BASE is the lightest surface, which is
  // the worst case for WHITE ink and the BEST case for dark ink. The real modal
  // sheet is translucent over a tinted app background, so the fill composites to
  // rgb(211,211,217) on screen against rgb(225,225,229) here — a dark ink
  // measures LOWER in the app than in this file. --text-muted read 4.59 here and
  // 4.02 live. The shipped light pair measures 5.14 in the running app, and is a
  // `label` entry held to 4.5 rather than an exemption.
  //
  // v18.0.0 session 8: that limit is exactly what the DARK base got wrong, and
  // this entry is where it bit hardest — a pale ink on a fill that composites
  // toward the base. Against #24252a the dark pair read 4.70 and this comment
  // said so; against the lightest painted panel it was 4.17, i.e. the number
  // quoted here as reassurance was the one number the file could not see. The
  // ink is now #e4e4e8 and measures 4.53. See BASE's note above.
  { fill: "--btn-disabled", alpha: null, ink: "--btn-disabled-ink", role: "label", what: "disabled primary button" },

  // The two PRIMARY header buttons. Named --app-* rather than --btn-*, which is
  // the only reason they were not in the first draft of this list.
  { fill: "--app-new", alpha: null, ink: "--text-on-accent", role: "button", what: "+ New" },
  { fill: "--app-walkin", alpha: null, ink: "--text-on-accent", role: "button", what: "Walk-in" },

  // The timeline's own pills — a THIRD naming family, and the third time this
  // file has been caught by one. --tl-hour-pill in particular became
  // load-bearing in the same version this file shipped: the amber blocks are a
  // recorded exemption precisely BECAUSE the start time moved onto this pill,
  // so the exemption's whole justification was resting on a fill nothing
  // measured. It passes (4.73 light / 6.87 dark) — but it passed by luck, and
  // --tl-now-pill, sitting eight lines from it in index.html, did not.
  { fill: "--tl-hour-pill", alpha: null, ink: "--text-on-accent", role: "label", what: "timeline hour pill / block start time" },
  { fill: "--tl-now-pill", alpha: null, ink: "--text-on-accent", role: "label", what: "timeline now-time pill" },
  { fill: "--tl-blocked-badge", alpha: null, ink: "--text-on-accent", role: "label", what: "blocked table badge" },

  // ── The WhatsApp module (sandbox) ──────────────────────────────────────────
  // A FOURTH naming family, and it was outside this file entirely — so the
  // module reproduced the exact defect this file exists to catch, under a
  // comment in index.html asserting almost word for word that its saturated
  // fills were "theme-invariant". They were rgba(hue, 0.78-0.85): --wa-green
  // measured 2.90:1 in light against 4.79 in dark, --wa-btn-open 2.98 / 5.42,
  // and the outgoing chat bubble — the most-read text in the module — 3.15 /
  // 5.13. All four are opaque now, which is why each pair below reads the same
  // number in both themes: an opaque fill composites against nothing.
  //
  // --wa-green is held to the LABEL bar even though it is mostly a button,
  // because its strictest use is the needs-action count chip at 10px bold.
  // Register a fill by its hardest job, not its most common one.
  { fill: "--wa-green", alpha: null, ink: "--text-on-accent", role: "label", what: "WA brand / needs-action count" },
  { fill: "--wa-green-dark", alpha: null, ink: "--text-on-accent", role: "button", what: "Send" },
  { fill: "--wa-btn-open", alpha: null, ink: "--text-on-accent", role: "button", what: "Accept & open / Apply changes" },
  { fill: "--wa-btn-handled", alpha: null, ink: "--text-on-accent", role: "button", what: "Mark as handled / Restore" },
  { fill: "--wa-bubble-out", alpha: null, ink: "--text-on-accent", role: "label", what: "outgoing chat bubble" },
  { fill: "--wa-unread-dot", alpha: null, ink: "--text-on-accent", role: "label", what: "unread count badge" },
  { fill: "--wa-sim-accent", alpha: null, ink: "--text-on-accent", role: "label", what: "simulator pill" },

  // The module's SOFT fills. These already flipped correctly — they are here so
  // that stays true, and because leaving half a family out of a coverage check
  // is how the other half got missed.
  { fill: "--wa-bubble-in", alpha: null, ink: "--text-primary", role: "label", what: "incoming chat bubble" },
  { fill: "--wa-draft-bg", alpha: null, ink: "--wa-draft-text", role: "label", what: "draft card" },
  { fill: "--wa-draft-bg", alpha: null, ink: "--wa-draft-text-dim", role: "label", what: "draft card (dim ink)" },
  // v18.8.0 phase 8: the draft check's status line, plain text in its tone on
  // the card's own fill ("Fits at 20:00" · "Kitchen may be busy…" · "No tables…").
  { fill: "--wa-draft-bg", alpha: null, ink: "--success-text", role: "label", what: "draft check: fits" },
  { fill: "--wa-draft-bg", alpha: null, ink: "--warn-text", role: "label", what: "draft check: kitchen may be busy" },
  { fill: "--wa-draft-bg", alpha: null, ink: "--danger-text", role: "label", what: "draft check: no tables" },
  // --wa-accept-* and --wa-teal-* were deleted when the accepted-booking notice,
  // the linked-booking card and the past-bookings disclosure moved onto the
  // waitlist palette — the point of not keeping a second and third green.
  // What that exposed: the NOTIFICATION-PANE tints were never registered at
  // all, in prod either. Every in-flow banner in the app puts a semantic ink on
  // one of these three, and the coverage check could not see them because it
  // enumerates by the --block/--btn/--tbl/--tl/--wa prefixes and these carry
  // none of them — the same prefix-blindness that hid --app-btn-grey. Three WA
  // surfaces now depend on them too, so they are measured here.
  { fill: "--suggest-bg-soft", alpha: null, ink: "--success-text", role: "label", what: "notification pane, suggest/green" },
  { fill: "--app-overlap-bg", alpha: null, ink: "--warn-text", role: "label", what: "notification pane, warn/amber" },
  { fill: "--danger-bg-soft", alpha: null, ink: "--danger-text", role: "label", what: "notification pane, danger/red" },
  { fill: "--wa-panel-bg", alpha: null, ink: "--text-primary", role: "label", what: "inbox panel" },
  { fill: "--wa-row-bg", alpha: null, ink: "--text-primary", role: "label", what: "conversation row" },
  { fill: "--wa-row-bg-hover", alpha: null, ink: "--text-primary", role: "label", what: "conversation row (hover)" },
  { fill: "--wa-row-active-bg", alpha: null, ink: "--text-primary", role: "label", what: "conversation row (selected)" },
  // v18.10.0: a row's "Draft:" label (ConversationRow), on the row's resting
  // and hover fills, and the selected fill a row in select mode wears.
  { fill: "--wa-row-bg", alpha: null, ink: "--success-text", role: "label", what: "conversation row: Draft:" },
  { fill: "--wa-row-bg-hover", alpha: null, ink: "--success-text", role: "label", what: "conversation row (hover): Draft:" },
  { fill: "--wa-row-active-bg", alpha: null, ink: "--success-text", role: "label", what: "conversation row (selected): Draft:" },
  // v18.16.0: the linked booking's status mark on a row (ConversationRow's
  // STATUS_INK). A mark, held to the label bar anyway: it is 14px and it is the
  // only thing on the row that says the booking was cancelled. `--success-text`
  // is the three entries above.
  { fill: "--wa-row-bg", alpha: null, ink: "--warn-text", role: "label", what: "conversation row: booking pending mark" },
  { fill: "--wa-row-bg-hover", alpha: null, ink: "--warn-text", role: "label", what: "conversation row (hover): booking pending mark" },
  { fill: "--wa-row-active-bg", alpha: null, ink: "--warn-text", role: "label", what: "conversation row (selected): booking pending mark" },
  { fill: "--wa-row-bg", alpha: null, ink: "--danger-text", role: "label", what: "conversation row: booking cancelled mark" },
  { fill: "--wa-row-bg-hover", alpha: null, ink: "--danger-text", role: "label", what: "conversation row (hover): booking cancelled mark" },
  { fill: "--wa-row-active-bg", alpha: null, ink: "--danger-text", role: "label", what: "conversation row (selected): booking cancelled mark" },
  { fill: "--wa-row-bg", alpha: null, ink: "--text-secondary", role: "label", what: "conversation row: booking completed mark" },
  { fill: "--wa-row-bg-hover", alpha: null, ink: "--text-secondary", role: "label", what: "conversation row (hover): booking completed mark" },
  { fill: "--wa-row-active-bg", alpha: null, ink: "--text-secondary", role: "label", what: "conversation row (selected): booking completed mark" },
  { fill: "--wa-list-bg", alpha: null, ink: "--text-primary", role: "label", what: "conversation-list pane" },
  // v18.9.0: the thread's day separators ("Today", "Sun 06.09") stand on the
  // thread's own surface, which is this token, with no fill of their own.
  { fill: "--wa-list-bg", alpha: null, ink: "--text-secondary", role: "label", what: "a thread's day separator" },
  { fill: "--wa-header-bg", alpha: null, ink: "--text-primary", role: "label", what: "panel header strip" },
];

const NEED = { label: 4.5, button: 4.5 };

// ── The recorded exemption ───────────────────────────────────────────────────
// `exempt` fills are measured and REPORTED but not asserted against a bar. Both
// options for the amber pair were tried on the running app and Patryk chose the
// third thing — neither.
//
//   Darken the fills so white text clears AA: destroys the matched-intensity
//   confirmed/pending pair v17.0.0 engineered. One goes brown, the other olive,
//   and the yellow that distinguishes them at a glance is gone.
//   Keep the fills and switch to dark ink: shipped for exactly one commit and
//   read as DISABLED next to the white-inked seated and cancelled blocks beside
//   it, so a status change looked like a state change.
//
// So the fills and the white ink both stay, at 2.9:1 and 1.8:1. What makes that
// defensible is that a block's meaning is carried by its colour, its position
// on the time axis and its width — the name on it is a label, not the
// information — and the one part that IS information, the start time, was moved
// onto its own opaque --tl-hour-pill chip so it is unaffected by the fill.
//
// This is a judgement about this restaurant's timeline, not a general licence.
// It lives in the registry so it is visible at the site, the number is printed
// on every run, and a REGRESSION still fails: an exempt fill that gets worse
// than its recorded floor breaks the build.
//
// ── v17.10.0: --block-pending's exemption now covers MORE than a block ───────
// The waitlist chrome moved onto this fill with white ink — the ⏳ count badge in
// the date-nav row, both "Add to waitlist" buttons, and the Waitlist panel's
// title pill — because a party on the waitlist is a pending thing and this is
// the app's colour for pending things (it previously shared the burnt orange
// with No show / Reassign / Reshuffle / the swap family, which said the wrong
// thing).
//
// **The justification above does NOT stretch to cover these**, and saying so is
// the point of this note. A block's meaning is carried by its colour, position
// and width, and the one part that is information moved onto an opaque chip. On
// a button, the label IS the content: "Add to waitlist" at 1.82:1 in light /
// 2.20:1 in dark has nothing else carrying it.
//
// All three candidates were built into the running app and compared side by side
// in both themes — an outline treatment (amber border + amber text, the
// "Save pending" shape, no exemption needed), a solid fill with dark amber ink
// (3.76 light / 3.12 dark, clears the 3:1 button bar), and this one. Patryk
// chose this one, informed, after seeing the numbers and the pixels. It is
// recorded here rather than argued away: the floors below still gate a
// regression, and an accepted contrast is not a licence to keep going.
// ── v17.16.10: the same pairing, judged against a DIFFERENT criterion ───────
// v17.11.0 put `StatusIcon` on the timeline block's rail and v17.15.7 put it on
// the floor-plan table, both to stop status being carried by colour alone. The
// mark is `BLOCK_INK[status]` on `BLOCK_BG[status]` — the very token pairs
// above — but the criterion that applies to it is not the one they are measured
// against. Text is WCAG 1.4.3; a mark is a graphical object, WCAG 1.4.11, and
// the bar is 3:1.
//
// Measured v17.16.10, composited over BASE (the extreme of each theme, as
// everything here is):
//
//   pending    1.82 light / 2.20 dark      confirmed  2.90 / 3.58
//   seated     4.52 light / 4.56 dark
//
// Three of six under 3:1. **Patryk's decision: record it, do not change it.**
// Fixing it means a `paint-order: stroke` halo or a `--block-*` outline on the
// mark — a NEW treatment, and one that has to land on the timeline rail, SBadge
// and the plan table in the same version or the app ends up with two status
// vocabularies that disagree about what a status looks like. That is its own
// release, not a rider on this one.
//
// **No entry is added to EXEMPT_FLOOR for this, deliberately.** The mark reuses
// tokens the registry already carries — `--block-confirmed`/`--block-pending`
// are exempt with floors 2.8 / 1.75, `--block-seated` is a `label` held to the
// full 4.5 and clears it at 4.52 — so a regression in exactly these pairs
// already breaks the build on every run. A second entry would be a second
// answer to one question, which is the defect this file keeps finding elsewhere.
//
// What makes the number defensible here is narrower than the text argument
// above and does not inherit from it: the mark was never the only carrier of
// status. The fill is still there, `PlanView`'s `ariaLabel` names the status in
// words, and `STATUS_LABEL` puts it in the block's accessible name. The mark
// removes a colour-ONLY failure; it is not asked to survive alone.
//
// A number may be a scalar (both themes) or a {light, dark} pair. The per-theme
// form arrived for --btn-disabled, whose two themes were 5x apart so a single
// floor could not have seen a dark-mode regression at all; that entry is no
// longer an exemption (v17.14.0), but the pair form stays, because the next fill
// whose themes diverge should not have to rediscover why one number is not
// enough.
//
// ── v18.14.0 (M1): --accent, an exemption in one theme ───────────────────────
// The first entry to use the pair for that. Light is held to the button bar through
// its floor (4.5, at 5.42 since #0066d6), so the entry is `exempt` only in the sense
// that Dark is: Dark's #0a84ff reads 3.65:1 under white. Patryk's M1 decision was to
// darken Light and leave Dark's fills alone. Dark's other buttons all clear the bar,
// and --accent is also text and rings there, where Light's value would be the wrong
// way round: against Dark's surface #0066d6 reads 2.36:1, and #0a84ff 3.51:1. The
// number is recorded, not forgotten: it cannot fall.
const EXEMPT_FLOOR = {
  "--block-confirmed": 2.8,
  "--block-pending": 1.75,
  "--block-completed": 2.1,
  "--accent": { light: 4.5, dark: 3.65 },
};
const exemptFloor = (fill, theme) => {
  const f = EXEMPT_FLOOR[fill];
  return typeof f === "number" ? f : f[theme];
};

function measure(entry, theme) {
  const vars = VARS[theme];
  const rawFill = vars[entry.fill];
  const rawInk = vars[entry.ink];
  expect(rawFill, entry.fill + " missing in " + theme).toBeTruthy();
  expect(rawInk, entry.ink + " missing in " + theme).toBeTruthy();
  const fill = parse(rawFill);
  if (entry.alpha != null) fill.a = entry.alpha;
  const surface = over(fill, BASE[baseOf(theme)]);
  const ink = over(parse(rawInk), surface);
  return +ratio(ink, surface).toFixed(2);
}

// ── v17.9.0: the hour pill measured where it ACTUALLY SITS ───────────────────
// The FILLS entry above measures --tl-hour-pill over the page background, and
// reported 4.73 light / 6.87 dark. That is the RULER's pill. The block start-time
// chip is the same token in a different place — composited over a saturated
// BLOCK, and until v17.9.0 also at `opacity: 0.8`. Measured as it renders, it
// was 3.72–4.62:1 across the ten status×theme cases: below AA, on all ten, while
// this file reported the token as passing.
//
// That is the v17.8.0 lesson recurring one level down. The comment above says
// the amber exemption's "whole justification was resting on a fill nothing
// measured" — and the fix measured the fill but not the COMPOSITE the argument
// actually depends on. A token's number is not the screen's number wherever the
// token is reused over something else.
//
// v17.9.0 dropped the 0.8 (the hierarchy is carried by FW.medium instead).
//
// The opacity is read back OUT OF the block's own file rather than assumed, because
// the first version of this test asserted "if the opacity comes back, this
// fails" and that was not true: the opacity lives in JSX and this file only ever
// read index.html, so re-adding it would have left all ten cases green. A guard
// that names the thing it is guarding and then does not look at it is the same
// defect as the v17.8.0 marker check. Now the number the test uses is the number
// the component renders.
// v18.0.0 phase 4: comments stripped before matching. `strip-comments.mjs`
// was written for exactly this file's hazard — its own header says "half the
// apparent colour literals are prose about colour literals" — and this was
// one of two source-scanning tests still reading raw when the new
// `tests/test-hygiene.test.js` guard first ran.
const BLOCK_FILLS = ["--block-confirmed", "--block-pending", "--block-seated",
                     "--block-completed", "--block-cancelled"];

const TIMELINE_SRC = timelineCode();

// v17.15.5: `SIZE_RING` moved to atoms.jsx when the List card became its third
// consumer, so `ringAlpha()` reads THIS file now. Re-anchored rather than
// deleted, which is what the throw in `ringAlpha()` asks the next person to do
// — and it is what happened: the move made that guard fail loudly instead of
// measuring a default, which is the entire reason it throws.
const ATOMS_SRC = stripComments(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "src", "components", "atoms.jsx"),
  "utf8"
)).join("\n");

// The BLOCK chip's own opacity, as authored.
//
// /code-review fix: this used to scan every `...HOUR_PILL` spread in the file
// and take the minimum. There are THREE — TimelineBlock's chip, WaitGhost's
// chip, and the ruler's headerLabels — and only the first is what these ten
// cases measure. So dimming the ruler's pills, a change with nothing to do with
// blocks, would have failed all ten with a message insisting the BLOCK chip is
// below AA and sending the next reader to the wrong element. It failed safe
// (strictest wins) and it failed misleadingly, which is the defect the comment
// above warns about wearing a different hat: a guard that names one thing and
// looks at another.
//
// Anchored on `const timeChip` — TimelineBlock's declaration, and the only one
// of the three that is a named binding — so the scan cannot wander. If that
// declaration is ever renamed the test throws here rather than silently
// measuring nothing, which is the failure mode to prefer.
// v18.14.0 (D1): a second block chip, on line 2 of a two-line block, and the common
// one in service. Same anchor rule, so it is passed its own.
function chipOpacity(anchor = /const\s+timeChip\s*=/) {
  const lines = TIMELINE_SRC.split("\n");
  const start = lines.findIndex((l) => anchor.test(l));
  if (start < 0) {
    throw new Error(
      "contrast.test: could not find `const timeChip` in the Timeline's files. " +
      "The block start-time chip was renamed or moved — re-anchor chipOpacity() " +
      "on it rather than deleting this guard."
    );
  }
  const pill = lines.findIndex((l, i) => i >= start && /\.\.\.HOUR_PILL/.test(l));
  if (pill < 0 || pill > start + 60) {
    throw new Error("contrast.test: no ...HOUR_PILL spread inside the timeChip declaration.");
  }
  let worst = 1;
  for (let k = pill; k < Math.min(pill + 4, lines.length); k++) {
    const m = lines[k].match(/opacity:\s*([\d.]+)/);
    if (m) worst = Math.min(worst, parseFloat(m[1]));
    if (/\}\}/.test(lines[k]) && k > pill) break;
  }
  return worst;
}

describe("timeline start-time chip — the hour pill over each block, as rendered", () => {
  it("is full strength on a two-line block too: the ten cases below hold for both chips", () => {
    expect(chipOpacity(/<Reveal speed="shift" show=\{twoLine\}>/)).toBe(chipOpacity());
  });
  for (const theme of ["light", "dark"]) {
    for (const blockTok of BLOCK_FILLS) {
      it(`${blockTok} start-time chip is legible in ${theme}`, () => {
        const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
        const block = over(parse(vars[blockTok]), BASE[theme]);
        const a = chipOpacity();
        // element opacity composites the ALREADY-COMPOSED chip (fill + its ink)
        // back over the block, so fill and label fade together.
        const chipFull = over(parse(vars["--tl-hour-pill"]), block);
        const chip = over({ ...chipFull, a }, block);
        const inkFull = over(parse(vars["--text-on-accent"]), chipFull);
        const ink = over({ ...inkFull, a }, block);
        const got = +ratio(ink, chip).toFixed(2);
        expect(
          got,
          `start-time chip on ${blockTok} in ${theme}: ${got}:1, needs 4.5:1. ` +
          `This is the one piece of INFORMATION a block carries, and the amber ` +
          `exemption is recorded on the grounds that it stays legible.`
        ).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

// v18.3.0 (A10): and under Increase Contrast in each, which must never read
// WORSE than at rest — a user who asked for more contrast is the last one who
// should get less.
describe("fill/ink contrast — every text-bearing fill, both themes, at rest and under more contrast", () => {
  for (const entry of FILLS) {
    for (const theme of ["light", "dark", "light-more", "dark-more"]) {
      it(`${entry.what} (${entry.fill}) is legible in ${theme}`, () => {
        const got = measure(entry, theme);
        if (theme.endsWith("-more")) {
          const rest = measure(entry, baseOf(theme));
          expect(got, `${entry.what} reads ${got}:1 under more contrast, ${rest}:1 at rest in ${baseOf(theme)}`).toBeGreaterThanOrEqual(rest);
        }
        if (entry.role === "exempt") {
          // Not asserted against the bar — asserted against ITSELF, so the
          // exemption cannot quietly rot into something worse.
          const floor = exemptFloor(entry.fill, baseOf(theme));
          expect(
            got,
            `${entry.what} in ${theme} is a recorded exemption at ${got}:1, but it ` +
            `has dropped below its floor of ${floor}:1 — an accepted contrast is ` +
            `not a licence to keep going`
          ).toBeGreaterThanOrEqual(floor);
          return;
        }
        const need = NEED[entry.role];
        expect(
          got,
          `${entry.what} in ${theme}: ${got}:1, needs ${need}:1 (${entry.role})`
        ).toBeGreaterThanOrEqual(need);
      });
    }
  }
});

// v18.14.0 (correction 1): the Unplaced row's rose ground carries one word,
// "Unplaced", in --danger-text. A tint is no fill's partner in the registry, so
// its pair is written out here, over the card's opaque ground.
describe("the Unplaced word on its rose ground", () => {
  for (const theme of ["light", "dark"]) {
    it(`reads in ${theme}`, () => {
      const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
      const ground = over(parse(vars["--tl-unplaced-bg"]), parse(vars["--tl-ruler-bg"]));
      const got = +ratio(parse(vars["--danger-text"]), ground).toFixed(2);
      expect(got, `Unplaced in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
    });
  }
});

// v18.14.0 (correction 2): the indoor table's number sits on its row's tint, and the
// badge's fill is 0.8 alpha, so the tint is under the number too. In Dark it lightens
// the badge a little, which is the direction that could fail.
describe("the indoor table number on its tinted row", () => {
  for (const theme of ["light", "dark"]) {
    it(`reads in ${theme}`, () => {
      const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
      const rgb = vars["--tbl-ind-rgb"];
      const row = over(parse(vars["--tl-indoor-bg"].replace("var(--tbl-ind-rgb)", rgb)), parse(vars["--tl-ruler-bg"]));
      const badge = over(parse(`rgba(${rgb}, 0.8)`), row);
      const got = +ratio(parse(vars["--text-on-accent"]), badge).toFixed(2);
      expect(got, `the indoor number in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
    });
  }
});

// v18.14.0 (H5): the words on a row under a dragged block. The pill is its role's
// tint over the ruler's opaque surface, because the row under it wears the same
// tint and a tint alone would float. The surface is the point of the test: over
// BASE these two read like the registry's panes, and they are not on BASE.
describe("the drop hint on its row", () => {
  for (const theme of ["light", "dark"]) {
    for (const role of ["warn", "danger"]) {
      it(`--${role}-text on its tint over the ruler's surface reads in ${theme}`, () => {
        const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
        const pane = over(parse(vars[`--${role}-bg`]), parse(vars["--tl-ruler-bg"]));
        const got = +ratio(parse(vars[`--${role}-text`]), pane).toFixed(2);
        expect(got, `the drop hint, ${role}, in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
      });
    }
  }
});

// v18.16.0: the cell chip, a table badge and an hour pill that float beside an
// empty cell (and ride a block dragged to another time). Both fills are
// translucent, 0.8 and 0.9, and the chip can stand over anything in the row, so it
// carries the ruler's opaque surface as its own ground and these are measured on
// THAT, not on BASE. Without the ground the pair would be a function of whatever
// block the chip happened to overlap.
describe("the cell chip on its own ground", () => {
  for (const theme of ["light", "dark"]) {
    const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
    const ground = parse(vars["--tl-ruler-bg"]);
    for (const zone of ["out", "ind"]) {
      it(`the ${zone === "out" ? "outdoor" : "indoor"} table number reads in ${theme}`, () => {
        const badge = over(parse(`rgba(${vars[`--tbl-${zone}-rgb`]}, 0.8)`), ground);
        const got = +ratio(parse(vars["--text-on-accent"]), badge).toFixed(2);
        expect(got, `the chip's ${zone} badge in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
      });
    }
    it(`the time reads in ${theme}`, () => {
      const pill = over(parse(vars["--tl-hour-pill"]), ground);
      const got = +ratio(parse(vars["--text-on-accent"]), pill).toFixed(2);
      expect(got, `the chip's time in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
    });
  }
  it("the chip is drawn on that ground, and takes its two fills from where they live", () => {
    const chip = TIMELINE_SRC.slice(TIMELINE_SRC.indexOf("function CellChip("), TIMELINE_SRC.indexOf("function sameCell("));
    expect(chip).toMatch(/background: "var\(--tl-ruler-bg\)"/);
    expect(chip).toMatch(/const tone = isIn\(tableId\) \? TBL\.ind : TBL\.out;/);
    expect(chip).toMatch(/\.\.\.HOUR_PILL/);
  });
});

describe("registry coverage", () => {
  // The guard for the NEXT fill, not this batch. The failure mode was never a
  // wrong number someone typed — it was a token added to :root, assumed to work
  // in both themes, and never measured. So a new text-bearing fill must be
  // registered above before it can ship; the check above then measures it.
  //
  // Same philosophy as scripts/check-style-invariants.mjs: an exemption is
  // visible at the site (here, an entry in DECORATIVE with a reason) rather
  // than in a paragraph someone has to remember to read.
  const DECORATIVE = {
    // Fills that never sit under text. Each is a wash, a rail, or a rim.
    "--btn-nav-quiet": "date-arrow rail, glyph is --text-primary not white",
    "--tl-blocked-badge-border": "rim of the blocked badge, not its fill",
    // WhatsApp module — rims, rails, scrims and two shadow values.
    "--wa-bubble-in-border": "rim of the incoming bubble",
    "--wa-bubble-out-border": "rim of the outgoing bubble",
    "--wa-row-active-border": "rim of the selected row",
    "--wa-divider": "hairline between rows / header strips",
    "--wa-unread-ring": "a box-shadow, not a fill",
    "--wa-row-active-glow": "a box-shadow, not a fill",
    "--wa-media-wait": "the box a loading photo stands in (v18.8.0): an icon, never text",
    "--wa-reply-ground": "what shows round an iPhone's keyboard bar (v19.1.0): the keyboard's own marks, never the app's text",
  };
  // v17.14.0: tokens matching the fill prefixes that are INK, not fill. Listing
  // one here is not an exemption — the assertion below requires it to be some
  // registered fill's `ink`, so it is measured, just from the other side.
  //
  // The alternative was to name it outside the `--btn-` prefix so the sweep
  // would not see it, which is precisely how `--app-btn-grey` once hid from a
  // check written around `--btn-*`. A token should not be renamed to escape an
  // audit.
  const INKS = {
    "--btn-disabled-ink": "the ink ON --btn-disabled, per-theme (see its FILLS entry)",
  };
  const registered = new Set(FILLS.map((f) => f.fill));
  const usedAsInk = new Set(FILLS.map((f) => f.ink));

  it("every --block-* / --btn-* / --tbl-*-rgb / timeline pill+badge token is registered or declared decorative", () => {
    // The `--tl-.*(pill|badge)` clause is the v17.8.0 review fix. The rest of
    // the --tl-* family is gridlines, rails, scrims and borders, so matching
    // the whole prefix would mean fifteen DECORATIVE entries of noise; the
    // shape that actually carries text on this view is a pill or a badge, and
    // that is what the next one will be called too.
    const candidates = Object.keys(LIGHT_VARS).filter((k) =>
      /^--(block-|btn-|app-btn-|app-new|app-walkin|tbl-.*-rgb|tl-.*(pill|badge)|wa-)/.test(k)
    );
    // `*-text*` tokens are INKS, not fills — they are checked by the
    // ink-exists test below and measured as the ink half of a pair above.
    // Two ways of saying that, both live: prod's explicit INKS map names one
    // token at a time and makes it prove it is used as an ink, while the
    // `-text` suffix rule covers the `--wa-*-text` family, which is named by
    // convention rather than enumerated. A WA ink that ever stops being an ink
    // is caught by the fill sweep the moment it is put on a surface.
    const missing = candidates.filter(
      (k) => !registered.has(k) && !(k in DECORATIVE) && !(k in INKS) && !/-text(-dim)?$/.test(k)
    );
    expect(
      missing,
      "unregistered text-bearing fill(s): " + missing.join(", ") +
      " — add them to FILLS so their contrast is measured, to INKS if the token is" +
      " ink rather than fill, or to DECORATIVE with a reason"
    ).toEqual([]);
  });

  it("every token declared an INK is actually used as one", () => {
    // INKS is not a hiding place: a token listed there must appear as some
    // registered fill's `ink`, so it is measured from the other side. Without
    // this, "it is an ink" would be a sentence anyone could write to silence
    // the sweep above.
    const unused = Object.keys(INKS).filter((k) => !usedAsInk.has(k));
    expect(
      unused,
      "declared INK but never used as one: " + unused.join(", ")
    ).toEqual([]);
  });

  // v18.3.0 (A10): a typo'd name in the Increase Contrast block would set a
  // property nothing reads, silently; and a token the light rule sets that the
  // dark rule does not would hand the dark theme a LIGHT value, since the
  // media's :root rule outranks the dark base block.
  it("the Increase Contrast block overrides tokens that exist, in both themes", () => {
    expect(Object.keys(RAW_MORE_LIGHT).length).toBeGreaterThan(0);
    expect(Object.keys(RAW_MORE_LIGHT).filter((k) => !(k in RAW_LIGHT))).toEqual([]);
    expect(Object.keys(RAW_MORE_DARK).filter((k) => !(k in RAW_LIGHT) && !(k in RAW_DARK))).toEqual([]);
    expect(Object.keys(RAW_MORE_LIGHT).filter((k) => !(k in RAW_MORE_DARK))).toEqual([]);
  });

  it("the glass it overrides is opaque in both themes", () => {
    for (const vars of [LIGHT_MORE_VARS, DARK_MORE_VARS]) {
      for (const k of ["--tl-card-bg", "--bg-sheet", "--bg-sheet-mobile", "--tl-popup-bg"]) {
        expect(parse(vars[k]).a, k).toBe(1);
      }
    }
  });

  it("every ink token a fill names actually exists in both themes", () => {
    const bad = [];
    for (const e of FILLS) {
      if (!LIGHT_VARS[e.ink]) bad.push(e.ink + " (light)");
      if (!DARK_VARS[e.ink]) bad.push(e.ink + " (dark)");
    }
    expect([...new Set(bad)]).toEqual([]);
  });
});

// v18.14.0 (M3): the faint ink is not a fill's partner, so the registry has no row for
// it, and it read 2.7–3.0:1 for as long as nothing asked. These are the surfaces it was
// found on, walking every view and Settings tab. Dark joined in correction 12, at 3.51.
// The second assertion is the point of having two inks: a faint that reaches the bar by
// turning into --text-muted has stopped being a level.
describe("--text-faint on the cards it sits on", () => {
  for (const [theme, vars] of Object.entries({ Light: LIGHT_VARS, Dark: DARK_VARS })) {
    const app = parse(vars["--bg-app"]);
    const sheet = over(parse(vars["--bg-sheet"]), app);
    const SURFACES = {
      "a Section in a dialog": over(parse(vars["--bg-soft"]), sheet),
      "the main card": over(parse(vars["--tl-card-bg"]), app),
      "a dialog's sheet": sheet,
    };
    for (const [what, bg] of Object.entries(SURFACES)) {
      it(`reads on ${what} in ${theme}, a step under --text-muted`, () => {
        const faint = ratio(parse(vars["--text-faint"]), bg);
        const muted = ratio(parse(vars["--text-muted"]), bg);
        expect(faint).toBeGreaterThanOrEqual(4.5);
        expect(muted / faint).toBeGreaterThanOrEqual(1.1);
      });
    }
  }
});

// v18.14.0 (correction 12): two small inks with no fill of their own. Section is the
// lightest ground a field label sits on, and a field in a Section the lightest fill in
// Dark, so these are the worst readings of each; the words read 4.35 and 3.94 there.
describe("the required mark and a field's prompt", () => {
  for (const [theme, vars] of Object.entries({ Light: LIGHT_VARS, Dark: DARK_VARS })) {
    const sheet = over(parse(vars["--bg-sheet"]), parse(vars["--bg-app"]));
    const section = over(parse(vars["--bg-soft"]), sheet);
    it(`the * reads on a Section in ${theme}`, () => {
      const got = +ratio(parse(vars["--text-required"]), section).toFixed(2);
      expect(got, `the * in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
    });
    it(`"Code" reads on a field in a Section in ${theme}`, () => {
      const got = +ratio(parse(vars["--field-prompt"]), over(parse(vars["--bg-input"]), section)).toFixed(2);
      expect(got, `"Code" in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
    });
  }
});

// v18.14.0 (correction 6): the ⋯ menu's rows are inks on a popup, so no fill names them.
// Opaque in every theme, because nothing dims behind it: --tl-popup-bg's 95% in Dark let
// the buttons under it read through, behind the word Delete.
describe("the conversation menu's words", () => {
  const THEMES = { Light: LIGHT_VARS, Dark: DARK_VARS, "Light, Increase Contrast": LIGHT_MORE_VARS, "Dark, Increase Contrast": DARK_MORE_VARS };
  for (const [theme, vars] of Object.entries(THEMES)) {
    for (const ink of ["--text-primary", "--text-muted", "--danger-text"]) {
      it(`${ink} reads on the menu in ${theme}`, () => {
        const card = parse(vars["--menu-bg"]);
        expect(card.a).toBe(1);
        expect(ratio(parse(vars[ink]), card)).toBeGreaterThanOrEqual(NEED.label);
      });
    }
  }
});

// v18.14.0 (correction 11): a heading's ink has no fill of its own, so the registry has
// no row for it, and the outdoor one read 4.46:1 for as long as nothing asked. Both
// pickers, the walk-in and Assign, draw it straight on the sheet. v19.1.0: a phone's sheet
// is the greyer one, and it read 4.14 there while this asked about the tablet's alone.
describe("the table picker's group headings on a dialog's sheet", () => {
  const THEMES = { Light: LIGHT_VARS, Dark: DARK_VARS, "Light, Increase Contrast": LIGHT_MORE_VARS, "Dark, Increase Contrast": DARK_MORE_VARS };
  for (const [theme, vars] of Object.entries(THEMES)) {
    for (const ink of ["--tbl-out-text", "--tbl-ind-text"]) {
      it(`${ink} reads in ${theme}`, () => {
        for (const k of ["--bg-sheet", "--bg-sheet-mobile"]) {
          const got = +ratio(parse(vars[ink]), over(parse(vars[k]), parse(vars["--bg-app"]))).toFixed(2);
          expect(got, `${ink} on ${k} in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
        }
      });
    }
  }
});

// v19.1.0: the two ways an ink slips past the registry above, both found as one small text
// at a time. A blue WORD took --accent, which is registered as a fill (3.65 in Dark, by
// exemption) and so was never asked about as an ink. And a text faded with `opacity` is
// drawn at a contrast its token does not have.
describe("blue words, and inks at full strength", () => {
  const THEMES = { Light: LIGHT_VARS, Dark: DARK_VARS, "Light, Increase Contrast": LIGHT_MORE_VARS, "Dark, Increase Contrast": DARK_MORE_VARS };
  const WEEK_SRC = stripComments(readFileSync("src/components/WeekView.jsx", "utf8")).join("\n");
  const HEAT = Number(/const HEAT = ([\d.]+);/.exec(WEEK_SRC)[1]);
  for (const [theme, vars] of Object.entries(THEMES)) {
    it(`--accent-text reads wherever a blue word stands in ${theme}`, () => {
      const app = parse(vars["--bg-app"]);
      for (const k of ["--bg-sheet", "--bg-sheet-mobile"]) {
        const sheet = over(parse(vars[k]), app);
        const section = over(parse(vars["--bg-soft"]), sheet);
        const SURFACES = {
          "a dialog's sheet": sheet,
          "a Section": section,
          "a quiet button in a Section": over(parse(vars["--bg-stepper"]), section),
          "the Summary card": over(parse(vars["--bg-soft"]), app),
          // v19.3.2: the Details button while the Summary is open, at rest and hovered.
          "the lit Details button": over(parse(vars["--bg-ac-hover"]), over(parse(vars["--bg-soft"]), app)),
          "the lit Details button, strip hovered": over(parse(vars["--bg-ac-hover"]), parse(vars["--bg-hover-card"])),
          "the fullest day of the month": over({ ...parse(vars["--accent"]), a: HEAT }, parse(vars["--bg-cal-cell"])),
        };
        for (const [what, bg] of Object.entries(SURFACES)) {
          const got = +ratio(parse(vars["--accent-text"]), bg).toFixed(2);
          expect(got, `on ${what} (${k}) in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
        }
      }
    });
  }

  // v19.3.2: a pressed row's fill is its hover fill mixed with --press-ink, which no token
  // names. The quietest ink on the Summary strip and the List card is --text-muted.
  for (const [theme, vars] of Object.entries(THEMES)) {
    it(`a pressed row keeps its words readable in ${theme}`, () => {
      const hover = parse(vars["--bg-hover-card"]), ink = parse(vars["--press-ink"]);
      const f = parseFloat(vars["--press-mix"]) / 100;
      const fill = { r: hover.r * (1 - f) + ink.r * f, g: hover.g * (1 - f) + ink.g * f, b: hover.b * (1 - f) + ink.b * f, a: 1 };
      expect(+ratio(parse(vars["--text-muted"]), fill).toFixed(2)).toBeGreaterThanOrEqual(NEED.label);
      expect(ratio(hover, fill), "past the hover, or a mouse sees nothing").toBeGreaterThan(1.1);
    });
  }

  // Read off the tree, not the text: a style object is any object with a type key in it.
  const styled = [];
  const files = readdirSync("src", { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f));
  for (const f of files) {
    const src = readFileSync(join("src", f), "utf8");
    const walk = (node, off) => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach((n) => walk(n, off)); return; }
      // A control that is refused is outside the bar (WCAG 1.4.3): its fade says so.
      if (node.type === "JSXOpeningElement") off = node.attributes.some((a) => a.name && a.name.name === "disabled");
      if (node.type === "ObjectExpression") {
        const p = Object.fromEntries(node.properties.filter((q) => q.key).map((q) => [q.key.name || q.key.value, src.slice(q.value.start, q.value.end)]));
        if ("color" in p || "fontSize" in p || "fontWeight" in p) styled.push({ at: f + ":" + src.slice(0, node.start).split("\n").length, p, off });
      }
      for (const k in node) if (k !== "type") walk(node[k], off);
    };
    walk(parseAst(src, { lang: "jsx" }), false);
  }
  it("finds the styles it checks", () => {
    expect(styled.length).toBeGreaterThan(500);
  });
  it("no word is written in --accent", () => {
    expect(styled.filter((s) => /--accent\)/.test(s.p.color || "")).map((s) => s.at)).toEqual([]);
  });
  it("no ink is faded with a fixed opacity: a quieter ink, or a lighter weight", () => {
    const faded = styled.filter((s) => !s.off && Number(s.p.opacity) > 0 && Number(s.p.opacity) < 1);
    expect(faded.map((s) => s.at + " at " + s.p.opacity)).toEqual([]);
  });
});

// v19.0.0: the PIN screens' status line (PinStatus.jsx) is ink on the card itself: the
// lock screen's, and the approval dialog's sheet on a tablet and on a phone. An alert
// pane's two inks, so their own ground (registered above) says nothing about this one.
describe("the PIN status line on the card it sits on", () => {
  const THEMES = { Light: LIGHT_VARS, Dark: DARK_VARS, "Light, Increase Contrast": LIGHT_MORE_VARS, "Dark, Increase Contrast": DARK_MORE_VARS };
  for (const [theme, vars] of Object.entries(THEMES)) {
    for (const ink of ["--danger-text", "--app-offline-text", "--text-muted", "--text-primary"]) {
      it(`${ink} reads in ${theme}`, () => {
        for (const k of ["--bg-sheet", "--bg-sheet-mobile"]) {
          const got = +ratio(parse(vars[ink]), over(parse(vars[k]), parse(vars["--bg-app"]))).toFixed(2);
          expect(got, `${ink} on ${k} in ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
        }
      });
    }
  }
});

// v18.14.0 (correction 13): the worker's offline page is a document of its own, so no
// token reaches it and it kept the old blue, 4.02:1 under white, after M1. Its button
// is one value on two pages, so it has to read against both.
describe("the worker's offline page", () => {
  const SW_SRC = stripComments(readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "public", "sw.js"), "utf8"
  )).join("\n");
  const css = (re) => {
    const m = re.exec(SW_SRC);
    if (!m) throw new Error("the offline page's CSS changed shape: " + re);
    return parse(m[1]);
  };
  const button = css(/button\{[^}]*background:(#[0-9a-fA-F]{6})/);
  it("its button's white word clears the bar", () => {
    expect(ratio({ r: 255, g: 255, b: 255, a: 1 }, button)).toBeGreaterThanOrEqual(NEED.button);
  });
  it("its button stands clear of the page in both themes", () => {
    for (const page of [css(/html\{background:(#[0-9a-fA-F]{6})/), css(/prefers-color-scheme:dark\)\{html\{background:(#[0-9a-fA-F]{6})/)]) {
      expect(ratio(button, page)).toBeGreaterThanOrEqual(3);
    }
  });
});

// ── A field's edge — a NON-TEXT boundary (v18.14.0, M6) ──────────────────────────
// The party-size ring's shape again (below): there is no ink, so it is not a row in
// FILLS. A white rim drew a field at 1.02:1 on a Section. M6 then held it to WCAG
// 1.4.11's 3:1, and Patryk took that back on seeing it (correction 4): a near-black
// outline round every field. So a field at rest is a quiet edge, above the white rim
// and well below an outline, and 3:1 is Increase Contrast's. These are the surfaces
// fields sit on, the page itself included, because the date pill in the header is
// one. Light only: Dark's fill shows the field.
describe("a field's edge against what it sits on, in Light", () => {
  const app = parse(LIGHT_VARS["--bg-app"]);
  const sheet = over(parse(LIGHT_VARS["--bg-sheet"]), app);
  const SURFACES = {
    "a Section in a dialog": over(parse(LIGHT_VARS["--bg-soft"]), sheet),
    "a dialog's sheet": sheet,
    "the main card": over(parse(LIGHT_VARS["--tl-card-bg"]), app),
    "the page": app,
  };
  for (const [what, bg] of Object.entries(SURFACES)) {
    it(`is a quiet edge on ${what}, and clears 3:1 with Increase Contrast`, () => {
      const rest = ratio(parse(LIGHT_VARS["--field-edge"]), bg);
      expect(rest, `at rest on ${what}: ${rest.toFixed(2)}:1`).toBeGreaterThanOrEqual(1.3);
      expect(rest, `at rest on ${what}: ${rest.toFixed(2)}:1`).toBeLessThan(2);
      expect(ratio(parse(LIGHT_MORE_VARS["--field-edge"]), bg)).toBeGreaterThanOrEqual(3);
    });
  }
  it("the header's date pill and mkInp both draw it", () => {
    expect(LIGHT_VARS["--app-date-border"]).toBe(LIGHT_VARS["--field-edge"]);
    const start = ATOMS_SRC.indexOf("export function mkInp");
    expect(start).toBeGreaterThan(-1);
    expect(ATOMS_SRC.slice(start, ATOMS_SRC.indexOf("}", start + 40))).toContain("var(--field-edge)");
  });
});

// v18.14.0 (correction 5): the quiet button's fill is translucent, so the registry's
// one reading over BASE is not the screen's, and the ink is an ink that flips. These
// are the surfaces it lands on, the strip's two panes included, because Dismiss and
// Snooze sit on them.
describe("the quiet button on what it sits on", () => {
  for (const theme of ["light", "dark"]) {
    const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
    const app = parse(vars["--bg-app"]);
    const card = over(parse(vars["--tl-card-bg"]), app);
    const sheet = over(parse(vars["--bg-sheet"]), app);
    const SURFACES = {
      "the page": app,
      "the main card": card,
      "a dialog's sheet": sheet,
      "a Section in a dialog": over(parse(vars["--bg-soft"]), sheet),
      "the inbox header": over(parse(vars["--wa-header-bg"]), app),
      "a danger pane": over(parse(vars["--danger-bg"]), card),
      "a warn pane": over(parse(vars["--warn-bg"]), card),
    };
    for (const [what, ground] of Object.entries(SURFACES)) {
      it(`reads on ${what} in ${theme}`, () => {
        const face = over(parse(vars["--btn-quiet"]), ground);
        const got = +ratio(parse(vars["--text-secondary"]), face).toFixed(2);
        expect(got, `quiet on ${what}, ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.button);
      });
    }
  }
});

// v18.14.0 (L6): at 0.72 an amber block behind a dialog moved the sheet's blue channel
// by 34 levels, and everything on the sheet read against that. Two facts hold the fix:
// a dialog's sheet stays as opaque as the phone sheet, and each Increase Contrast value
// stays that token's composite over --bg-app, which DESIGN.md promises and which a
// change to the token does not carry along by itself.
describe("a dialog's sheet does not show what is behind it", () => {
  for (const [theme, vars, more] of [["light", LIGHT_VARS, LIGHT_MORE_VARS], ["dark", DARK_VARS, DARK_MORE_VARS]]) {
    it(`both sheets are near-opaque in ${theme}`, () => {
      for (const k of ["--bg-sheet", "--bg-sheet-mobile"]) expect(parse(vars[k]).a, k).toBeGreaterThanOrEqual(0.98);
    });
    it(`the Increase Contrast sheet is its composite over the page in ${theme}`, () => {
      const got = over(parse(vars["--bg-sheet"]), parse(vars["--bg-app"]));
      const want = parse(more["--bg-sheet"]);
      for (const ch of ["r", "g", "b"]) expect(Math.abs(got[ch] - want[ch]), ch).toBeLessThanOrEqual(1);
    });
    // v18.18.0 commit 19 (Patryk): at 0.98 with no blur the phone's sheet let the
    // page ghost through (the Summary's "Afternoon" behind the Week view, on an
    // iPhone). Solid, at the value 0.98 drew over --bg-app, which is what
    // Increase Contrast already gave it, so the sheet's colour does not move.
    it(`the phone's sheet is solid, at its old composite, in ${theme}`, () => {
      expect(parse(vars["--bg-sheet-mobile"]).a).toBe(1);
      const was = theme === "light" ? { r: 240, g: 243, b: 248, a: 0.98 } : { r: 28, g: 28, b: 30, a: 0.98 };
      const got = over(was, parse(vars["--bg-app"]));
      const now = parse(vars["--bg-sheet-mobile"]);
      for (const ch of ["r", "g", "b"]) expect(Math.abs(got[ch] - now[ch]), ch).toBeLessThanOrEqual(1);
    });
  }
});

// v18.18.0 commit 19 (Patryk): --border-input is a WHITE rim, and inside a sheet at
// 0.98 or more it reads on nothing: the Week rows and the Month grid measured 1.01:1
// against the desktop card, so a desktop or tablet showed neither. A surface's edge
// is --border-soft, as the comment over --bg-sheet has said since v18.14.0. The token
// stays for Dark's --field-edge, which points at it, so it is the components that
// may not draw it.
function componentFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return componentFiles(path);
    return /\.jsx?$/.test(path) ? [path] : [];
  });
}
describe("a white rim is no surface's edge", () => {
  it("no component draws --border-input", () => {
    const src = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
    const drawn = componentFiles(join(src, "components")).filter((f) => stripComments(readFileSync(f, "utf8")).join("\n").includes("--border-input"));
    expect(drawn).toEqual([]);
    expect(appCode()).not.toContain("--border-input");
  });
});

// ── The party-size ring — a NON-TEXT boundary (v17.9.1) ──────────────────────
// Everything above measures a fill against the INK painted on it. This measures
// a 1px white ring against the fill it is drawn on, which is a different shape:
// WCAG 1.4.11 asks 3:1 of a component boundary, and there is no ink involved.
// That is why it is a separate block rather than one more row in FILLS — the
// registry's `measure()` takes a fill/ink pair and there is no ink here.
//
// It exists because `SIZE_RING`'s border alpha was documented and unmeasured.
// The comment on it in `TimelineView.jsx` records why 0.55 and not
// `--blk-rule`'s 0.3 (at 0.3 the ring does not render at all on the amber
// fills), and records that 3:1 is unreachable on those two fills — pure white
// over the pending yellow tops out below 2:1. All true, and none of it stopped
// anyone from setting the alpha back to 0.3: every test passed.
//
// The house rule is that **an accepted contrast is not a licence to keep
// going**, which is exactly what the amber fill/ink exemption above is asserted
// against. This is that same treatment applied one element down: not asserted
// against the 3:1 bar it cannot meet, asserted against ITSELF, so it cannot rot.
//
// Floors are the values measured at the shipped 0.55, per theme. At 0.3 every
// one of the ten drops below its floor, which is the regression this catches.
const RING_FLOOR = {
  light: {
    "--block-confirmed": 1.83, "--block-pending": 1.39, "--block-seated": 2.48,
    "--block-completed": 1.58, "--block-cancelled": 2.48
  },
  // v18.0.0 session 8: the dark five are re-recorded against the corrected
  // BASE (see its note above). Every one moves DOWN — a lighter base lifts the
  // block under a fixed white rule, so the rim's own contrast falls — and each
  // is the value measured at the shipped 0.55, not a rounded-down cushion.
  dark: {
    "--block-confirmed": 2.07, "--block-pending": 1.54, "--block-seated": 2.46,
    "--block-completed": 2.64, "--block-cancelled": 2.79
  }
};

// Read the alpha back OUT of the component, for the reason chipOpacity() does:
// a guard that names the thing it is guarding and then uses a number typed into
// the test is not guarding it. Anchored on `const SIZE_RING`, and it THROWS if
// that declaration is gone rather than silently measuring a default.
function ringAlpha() {
  const lines = ATOMS_SRC.split("\n");
  const start = lines.findIndex((l) => /const\s+SIZE_RING\s*=/.test(l));
  if (start < 0) {
    throw new Error(
      "contrast.test: could not find `const SIZE_RING` in atoms.jsx. " +
      "The party-size ring was renamed or moved — re-anchor ringAlpha() on it " +
      "rather than deleting this guard."
    );
  }
  for (let k = start; k < Math.min(start + 12, lines.length); k++) {
    // v17.13.0: the ring's rim became `--rim-solid-strong` when the 26 copies of
    // its 0.2 sibling were tokenised, so this resolves the token out of
    // index.html rather than reading a number out of the component. That is
    // strictly what this guard was already trying to be — the number the test
    // uses is the number the app renders — and it now catches a retune of the
    // TOKEN as well as a retune of the call site. A raw rgba is still accepted,
    // because reverting to one must not silently disable the guard.
    const tok = lines[k].match(/border:\s*"[^"]*var\((--[a-z0-9-]+)\)/);
    if (tok) {
      const raw = LIGHT_VARS[tok[1]];
      if (!raw) {
        throw new Error(
          "contrast.test: SIZE_RING's border names " + tok[1] +
          ", which is not declared in index.html's :root."
        );
      }
      // /code-review: the rgba branch below matches `rgba(255,255,255,…)`
      // explicitly, so a ring that stopped being WHITE threw. The token branch
      // returned only the alpha and let the caller composite a hard-coded white,
      // which silently accepts any colour — the guard would then report a white
      // ring that is not on screen. This function's own throw message promises
      // otherwise ("If the ring stopped being a white rule, this guard needs
      // rewriting, not removing"), so the token has to prove it is white too.
      const c = parse(raw);
      if (c.r !== 255 || c.g !== 255 || c.b !== 255) {
        throw new Error(
          "contrast.test: SIZE_RING's border resolves to " + raw + " via " + tok[1] +
          ", which is not white. The ring stopped being a white rule — this guard " +
          "needs rewriting (it composites pure white), not removing."
        );
      }
      return c.a;
    }
    const m = lines[k].match(/border:\s*"[^"]*rgba\(255,\s*255,\s*255,\s*([\d.]+)\)/);
    if (m) return parseFloat(m[1]);
    if (/^\};/.test(lines[k]) && k > start) break;
  }
  throw new Error(
    "contrast.test: no white rule found inside the SIZE_RING declaration. " +
    "If the ring stopped being a white rule, this guard needs rewriting, not removing."
  );
}

describe("party-size ring — the boundary over each block, as rendered", () => {
  for (const theme of ["light", "dark"]) {
    for (const blockTok of BLOCK_FILLS) {
      it(`${blockTok} size ring is visible in ${theme}`, () => {
        const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
        const block = over(parse(vars[blockTok]), BASE[theme]);
        const ring = over({ r: 255, g: 255, b: 255, a: ringAlpha() }, block);
        const got = +ratio(ring, block).toFixed(2);
        const floor = RING_FLOOR[theme][blockTok];
        expect(
          got,
          `size ring on ${blockTok} in ${theme}: ${got}:1, recorded floor ${floor}:1. ` +
          `3:1 is unreachable on the amber fills and that is a documented ` +
          `exemption — but an accepted contrast is not a licence to keep going. ` +
          `If the border alpha went back to --blk-rule's 0.3, the ring is absent ` +
          `on the yellow blocks; put it back.`
        ).toBeGreaterThanOrEqual(floor);
      });
    }
  }
});

// ── The double-booked band's casing — the other NON-TEXT boundary (v17.11.0) ──
// Found by /code-review, and it is the SIZE_RING lesson recurring one element
// along: a marker was given a single opaque colour, documented as sitting
// somewhere "where nothing competes with it", and never measured against what
// it actually paints on. It paints on BLOCK_BG. Measured, the red core is
// 1.02–1.63:1 across the four statuses in both themes — invisible on a seated
// block — and this bar is the one part of the double-booking treatment carrying
// information the block border cannot (it runs from the later booking's start
// to the EARLIER one's end, so its right edge is the minute the hidden booking
// really finishes).
//
// Unlike SIZE_RING this is NOT an exemption: a near-black casing clears 3:1
// everywhere, so the bar is asserted against the real bar. The red keeps the
// meaning; the casing carries the boundary.
//
// It needs its own block for two reasons. `measure()` takes a fill/ink pair and
// there is no ink here — the same reason the size ring has one. And the
// registry's coverage guard matches `--tl-.*(pill|badge)`, so it cannot see a
// `--tl-clash-*` token at all: this family is exactly the blind spot that guard
// documents itself as having, which is why the band shipped unmeasured.
describe("double-booked band — the casing over each block, as rendered", () => {
  for (const theme of ["light", "dark"]) {
    for (const blockTok of BLOCK_FILLS) {
      it(`${blockTok} clash-band casing is visible in ${theme}`, () => {
        const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
        const block = over(parse(vars[blockTok]), BASE[theme]);
        const edge = over(parse(vars["--tl-clash-edge"]), block);
        const got = +ratio(edge, block).toFixed(2);
        expect(
          got,
          `clash-band casing on ${blockTok} in ${theme}: ${got}:1, needs 3:1 ` +
          `(WCAG 1.4.11, non-text boundary). The band's own red is 1.02–1.63:1 ` +
          `on these fills — if the casing is dropped, the one marker that says ` +
          `WHERE the two bookings collide becomes invisible on a seated block.`
        ).toBeGreaterThanOrEqual(3);
      });
    }
  }

  // The core is not asserted against 3:1 — it cannot meet it and does not need
  // to, because the casing is the boundary. It IS asserted to still be a
  // distinguishable red, so "simplifying" the pair down to one flat neutral
  // (which would pass the casing test on its own) does not go unnoticed.
  it("the band core is still a red, distinct from its casing", () => {
    for (const theme of ["light", "dark"]) {
      const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
      const core = parse(vars["--tl-clash-a"]);
      const edge = parse(vars["--tl-clash-edge"]);
      expect(core.r, `clash core in ${theme} is not red-dominant`).toBeGreaterThan(core.g + 60);
      expect(core.r, `clash core in ${theme} is not red-dominant`).toBeGreaterThan(core.b + 60);
      expect(+ratio(core, edge).toFixed(2), `core vs casing in ${theme}`).toBeGreaterThanOrEqual(2);
    }
  });
});

// ── The waitlist ghost — a DIMMED copy of the worst fill in the app (v17.13.0)
//
// This is the gap the file above declares it has, and the design-system pass
// went and measured it: the ghost's guest name renders at **1.50:1**, the
// lowest text contrast in the application, on a fill (`--block-pending`) that
// is ALREADY this registry's worst recorded exemption at 1.82:1.
//
// It arrived through the same door as the v17.9.0 hour-pill defect, one level
// further along. `chipOpacity()` above is anchored on `const timeChip` — a
// deliberate /code-review fix, and correct for what it set out to do — and its
// own comment names the three `...HOUR_PILL` spreads and says only the first is
// measured. `WaitGhost` is the second. So the component that dims an exempt
// fill by a further 45% was, by construction, outside everything this file
// looks at. **A token's number is not the screen's number wherever that token
// is reused over something else** — and an element-level `opacity` is exactly
// such a reuse, invisible to a registry that reads `index.html`.
//
// Asserted against ITSELF, like SIZE_RING and unlike the clash band: a 0.55
// dimming cannot reach 4.5:1 over any fill this app owns, so a 4.5 bar here
// would be a permanently red test, which is a muted test. The floors are the
// values measured at the shipped opacities. What they buy is that the dimming
// cannot deepen, and that raising it shows up as a number rather than a
// feeling.
//
// **The 1.50 is recorded, not endorsed.** The amber exemption's justification —
// a block's meaning is carried by colour, position and width, and the one part
// that is INFORMATION moved onto an opaque chip — does not reach here: the
// chip is inside the ghost and dims with it, so on a ghost every element is
// below the bar at once. See ROADMAP.md.
//
// Both opacities are read out of the component for `chipOpacity()`'s reason: a
// guard that names the thing it guards and then uses a number typed into the
// test is not guarding it.
function ghostOpacity() {
  const lines = TIMELINE_SRC.split("\n");
  const start = lines.findIndex((l) => /function\s+WaitGhost\s*\(/.test(l));
  if (start < 0) {
    throw new Error(
      "contrast.test: could not find `function WaitGhost` in TimelineView.jsx. " +
      "The waitlist ghost was renamed or moved — re-anchor ghostOpacity() on it " +
      "rather than deleting this guard."
    );
  }
  for (let k = start; k < lines.length; k++) {
    // `opacity: g.resh ? 0.4 : 0.55` — the reshuffle-only match is turned down
    // further because it can sit over a table that is visibly occupied now.
    const m = lines[k].match(/opacity:\s*g\.resh\s*\?\s*([\d.]+)\s*:\s*([\d.]+)/);
    if (m) return { resh: parseFloat(m[1]), plain: parseFloat(m[2]) };
    if (/^}/.test(lines[k]) && k > start) break;
  }
  throw new Error(
    "contrast.test: no `opacity: g.resh ? … : …` inside WaitGhost. If the ghost " +
    "stopped being drawn by element opacity, this guard needs rewriting, not removing."
  );
}

// Measured at the shipped 0.55 / 0.4. Everything on a ghost is dimmed together,
// so all three are below the bar at once — which is the finding, not a rounding.
//
// The review measured the light guest name at 1.50:1 from the live DOM and this
// file computes 1.39. Both are right and the gap is the BASE: this registry
// takes the extreme of each theme (pure white / the darkest sheet) as the worst
// case for washout, while the timeline row has its own faint tint under the
// ghost. Recording the stricter of the two is the point of choosing an extreme.
const GHOST_FLOOR = {
  light: { plain: { name: 1.39, chip: 2.22, ring: 1.2 }, resh: { name: 1.27, chip: 1.74, ring: 1.14 } },
  // v18.0.0 session 8: re-recorded against the corrected dark BASE, same as
  // RING_FLOOR above. The ghost is --block-pending dimmed, so it moves with it.
  dark:  { plain: { name: 1.79, chip: 3.05, ring: 1.38 }, resh: { name: 1.6, chip: 2.37, ring: 1.29 } },
};

describe("waitlist ghost — the dimmed block, as rendered", () => {
  for (const theme of ["light", "dark"]) {
    for (const kind of ["plain", "resh"]) {
      it(`${kind} ghost stays at or above its recorded floors in ${theme}`, () => {
        const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
        const a = ghostOpacity()[kind];
        const base = BASE[theme];
        // Element opacity composites the already-painted element back over the
        // page, so fill, chip and ink all fade together — the same shape as the
        // start-time-chip block above, with the block itself as the thing faded.
        const fillFull = over(parse(vars["--block-pending"]), base);
        const fill = over({ ...fillFull, a }, base);

        const nameFull = over(parse(vars["--ink-pending"]), fillFull);
        const name = over({ ...nameFull, a }, base);

        const chipFull = over(parse(vars["--tl-hour-pill"]), fillFull);
        const chip = over({ ...chipFull, a }, base);
        const chipInkFull = over(parse(vars["--text-on-accent"]), chipFull);
        const chipInk = over({ ...chipInkFull, a }, base);

        const ringFull = over({ r: 255, g: 255, b: 255, a: ringAlpha() }, fillFull);
        const ring = over({ ...ringFull, a }, base);

        const got = {
          name: +ratio(name, fill).toFixed(2),
          chip: +ratio(chipInk, chip).toFixed(2),
          ring: +ratio(ring, fill).toFixed(2),
        };
        const floor = GHOST_FLOOR[theme][kind];
        for (const part of ["name", "chip", "ring"]) {
          expect(
            got[part],
            `waitlist ghost ${part} (${kind}, ${theme}): ${got[part]}:1, recorded ` +
            `floor ${floor[part]}:1. These are BELOW the bar by design of the ` +
            `dimming and are asserted against themselves so they cannot get ` +
            `worse — an accepted contrast is not a licence to keep going. If the ` +
            `opacity was turned down further, the guest name on a proposal is no ` +
            `longer readable at all.`
          ).toBeGreaterThanOrEqual(floor[part]);
        }
      });
    }
  }
});

// ── v19.2.0: "Save pending" is the quiet button with the pending ink ─────────
describe("Save pending's words on the quiet button", () => {
  for (const theme of ["light", "dark"]) {
    it(`clears 4.5:1 in ${theme}`, () => {
      const vars = theme === "light" ? LIGHT_VARS : DARK_VARS;
      const face = over(parse(vars["--btn-quiet"]), BASE[theme]);
      const got = ratio(parse(vars["--status-pending-text"]), face);
      expect(got, `Save pending in ${theme}: ${got.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("is drawn that way", () => {
    expect(stripComments(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "src", "components", "BookingFormModal.jsx"), "utf8")).join("\n"))
      .toMatch(/background:BTN\.quiet,cursor:canSave\?"pointer":"not-allowed",color:canSave\?"var\(--status-pending-text\)"/);
  });
});

describe("the alias resolver (v18.2.0)", () => {
  it("--btn-quiet ALIASES the field's fill, so Dark's arrives with it and nothing is copied", () => {
    expect(RAW_LIGHT["--btn-quiet"]).toBe("var(--bg-input)");
    expect(LIGHT_VARS["--btn-quiet"]).toBe(LIGHT_VARS["--bg-input"]);
    expect(DARK_VARS["--btn-quiet"], "resolved AFTER the dark block overrides the fill").toBe(DARK_VARS["--bg-input"]);
  });

  it("refuses a dangling name instead of passing a string to parse()", () => {
    expect(() => resolveAliases({ "--a": "var(--nope)" })).toThrow(/does not declare/);
    expect(() => resolveAliases({ "--a": "var(--b)", "--b": "var(--a)" })).toThrow(/cycle/);
  });
});

// v19.2.0 (Patryk): a seated party's name in its outline has no fill of its own: it is read
// on the row, on an indoor row's tint, and on the turnaround tail, which starts where the
// block ends and is the seated fill at 0.28.
describe("a seated name in the outline", () => {
  for (const [theme, vars] of Object.entries({ Light: LIGHT_VARS, Dark: DARK_VARS })) {
    const card = over(parse(vars["--tl-card-bg"]), parse(vars["--bg-app"]));
    const indoor = over(parse(vars["--tl-indoor-bg"].replace("var(--tbl-ind-rgb)", vars["--tbl-ind-rgb"])), card);
    const fill = parse(vars["--block-seated"]);
    const tail = over({ ...fill, a: fill.a * 0.28 }, indoor);
    for (const [what, ground] of Object.entries({ "a row": card, "an indoor row": indoor, "the turnaround tail": tail })) {
      it(`reads on ${what} in ${theme}`, () => {
        const got = +ratio(parse(vars["--text-primary"]), ground).toFixed(2);
        expect(got, `the seated name on ${what}, ${theme}: ${got}:1`).toBeGreaterThanOrEqual(NEED.label);
      });
    }
  }
});
