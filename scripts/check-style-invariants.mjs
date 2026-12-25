#!/usr/bin/env node
// scripts/check-style-invariants.mjs
//
// v17.8.0 — two of CLAUDE.md's style rules, enforced instead of described.
//
// Both rules were written after real bugs, and both were prose-only, which
// means the check was "someone remembers". CLAUDE.md listed the legitimate
// exceptions for each in a paragraph, so telling a deliberate exemption from a
// mistake meant opening every site and reasoning about it — I did exactly that
// during the v17.8.0 debt pass, across 39 sites, and it is not repeatable.
//
// ── Rule 1: no `borderRadius: <number>` ──────────────────────────────────────
// Radii come from the `R` scale, by ROLE. The exceptions are genuine — canvas
// geometry (timeline blocks, TimeAxis ticks, floor-plan glyphs), progress
// track/fill pairs whose two radii must stay equal, and the Kbd keycap — but an
// exception should be visible AT THE SITE, not in a document. Mark it:
//
//     borderRadius: 10,   /* @canvas */
//
// ── Rule 2: no WHITE-INSET shadow over a theme-flipping fill ─────────────────
// This is the one that shipped a bug. `--shadow-btn` carries
// `inset 0 1px 1px rgba(255,255,255,0.6)` in light and drops it to 0.05 in
// dark; a hard-coded white inset therefore ships the light-mode highlight into
// dark mode 3–8× too bright. v17.8.0 converted 24 such sites.
//
// The 22 that remain are all correct, because each sits on a SATURATED SOLID
// fill that is deliberately theme-invariant (BLOCK_BG, --app-*-solid, BTN.*, a
// literal rgba) — the same reasoning that exempts those blocks from the radius
// rule. So the check is not "no white insets"; it is "not over a fill that
// flips", which is the actual invariant and the one a future edit can violate.
//
// The heuristic: find the nearest `background`/`backgroundColor` above the
// shadow. Flag it if that fill is a THEME token (--bg-*, --warn-bg, …). Where
// the fill is genuinely not visible to a line-scanner, mark it:
//
//     boxShadow: "… inset 0 1px 1px rgba(255,255,255,0.15)",  /* @fixed-fill */
//
// ── Rule 6: no bare drop-shadow literal ─────────────────────────────────────
// v17.10.1. The v17.8.0 note here said plain dark drop-shadows were "a
// consistency nit, not a bug class", and that a rule for them would be noisy.
// The first half turned out to be wrong and the second half is no longer true.
//
// Wrong, because the literals were not one value repeated — they were THREE
// spellings of "raised control on a theme-invariant fill" (0 2px 6px/0.12,
// 0 1px 4px/0.1, 0 1px 3px/0.15), and none of them deepened for dark mode the
// way every --shadow-* token does. That is a bug class: a black shadow cannot
// invert out from under itself, but it can be invisible on the wrong ground.
// No longer noisy, because v17.10.1 tokenised all 20 remaining sites, so this
// guards the NEXT one rather than nagging about a backlog.
//
// Two things it must get right, and both come from how earlier sweeps MISSED
// sites. It matches the VALUE's shape anywhere on the line, not `boxShadow:` —
// v17.10.0's sweep grepped the property name and walked past `StatusToasts`'
// literal because it sat behind a `const`. And it requires a NON-ZERO blur,
// because `0 0 0 3px …` is a ring or a focus glow, not a drop shadow — the
// connection dot and the selection rings are not members of this scale.
//
//     boxShadow: "0 10px 24px rgba(0,0,0,0.3)",   /* @shadow */
//
// marks a genuine one-off (a block lifted under a finger; the Kbd keycap).

// ── Rule 7: no bare COLOUR literal ──────────────────────────────────────────
// v17.13.0, and it is the last unguarded axis. Six rules covered radius, type,
// spacing, height, white insets and drop shadows; none of them looked at a
// colour, in a codebase whose recorded history is a series of colour-literal
// defects — the Follow button's hard-coded copy of --app-btn-grey, the
// ReminderEditor buttons at 1.70:1, the four fills that carried white text and
// were invisible to tests/contrast.test.js because that file enumerates TOKENS.
// The file's most-repeated sentence is "grep the VALUE, not the name", and the
// gate encoded every lesson from that family except this one.
//
// v17.13.0 (1/n) cleared the debt: 26 copies of one rim value became
// --rim-solid, two text-bearing fills became tokens and are now measured, and
// one hard-coded white wash under an INVERTING ink was a live 1.70:1 defect in
// dark mode. What remains is deliberate, and each site says so:
//
//     background: "rgba(254,249,195,0.8)", color: KTXT_TIGHT,  /* @fixed-fill */
//
// ── The marker is @fixed-fill, shared with Rule 2, on purpose ───────────────
// Rule 2 asks "is the surface under this white inset theme-invariant". Rule 7
// asks "is the surface under this colour theme-invariant". That is the same
// question about the same line, and inventing a second word for it is precisely
// how "two names for one concept" let --app-btn-grey hide from a check written
// around the --btn-* prefix. The coupling is real and worth knowing: a marker
// added for a colour also blesses a white inset on that same line. It is
// coherent — both claims are the one claim — but read the whole line before
// marking it.
//
// @shadow exempts too, because a drop-shadow literal blessed as a one-off is
// necessarily a colour literal as well, and making the author write both
// markers would teach nothing.
//
// ── Two things it must NOT see ─────────────────────────────────────────────
// COMMENTS. Half of this repo's colour "literals" are prose ABOUT literals —
// the SIZE_RING note, the v17.8.0 lessons, the `rgba(0,0,0,0)` a class was
// measured at. A per-line startsWith("//") test is not enough: a JSX block
// comment's continuation lines start with ordinary words. So the file is
// scanned once, tracking block-comment and string state, and each line is
// judged on its CODE only.
//
// DEVTOOLS `%c` STYLING. firebase.js's DEV/PROD badge and App.jsx's boot banner
// are CSS declaration LISTS handed to console.log — not app UI, not themed, and
// not a surface at all. Rule 4 already faced this exact site and its comment
// says why marking it would be the wrong fix: "the rule would keep mis-firing
// on the next piece of console styling anyone writes." So the test is
// structural — a quoted `prop: value;` list, which a JSX style VALUE never is,
// because inline style values hold no semicolons.

// ── Rule 10: an interactive control carries the hover lift ──────────────────
// v18.0.0 phase 3. `.mgt-hover-scale` is opt-in per element, which means the
// only thing standing between a new control and the app's shared hover identity
// is somebody remembering a class name. Measured when this rule was written:
// 224 of 242 controls carried it, and the Admin tab shipped with 1 of 11 — the
// convention was universal enough that its absence read as intentional and was
// invisible in review.
//
// Unlike every other rule here this one is TAG-scoped rather than line-scoped,
// because a JSX opening tag routinely spans five lines and the class may sit on
// any of them. The extent is found by brace/quote-aware scanning of the
// COMMENT-STRIPPED source — prose naming a `<button>` is not a button, which is
// the trap tests/csp.test.js and the v17.15.1 stylesheet header both hit.
//
// The exemption marker is `@no-lift`, and it is deliberately unlike the other
// four: those sit inside a style object, this one sits anywhere in the tag,
// because there is no style property it attaches to. Real exemptions exist and
// this repo already documents two of them — a full-width row cannot lift inside
// an `overflow:hidden` card (Collapsible's header comment), and a control
// nested in something that already lifts as a group would double-scale
// (TimelineBlock's assign handle).
//
// ── Rule 11: <ModalTitle> must name its background ──────────────────────────
// v18.0.0 phase 3. The atom takes `background` with NO DEFAULT, deliberately —
// "a default would be a silent eighth answer to that question" — and its ink is
// a hard-coded `--text-on-accent`. So omitting the prop is not a missing colour,
// it is WHITE TEXT ON A TRANSPARENT PILL: an invisible heading that throws no
// error, fails no type check and renders at full size in the DOM.
//
// Shipped exactly once, on the Capabilities modal, and spotted on a screenshot
// rather than in review. The rule that was already written down could not
// enforce itself, so now it can.
//
// ── Rule 12: a modal eases its own height ──────────────────────────────────
// v18.0.0 phase 3. Ten of eleven `<Overlay>` bodies in this app are wrapped in
// `<AutoHeight>`; the Capabilities modal was the one that was not, and picking
// a different person there resized the card by 23px in a single frame under the
// finger that had just clicked the list. Nobody spotted it in review because a
// missing wrapper is an ABSENCE, and the nine that legitimately have none look
// exactly the same in a diff.
//
// So the rule is stated the way the codebase already behaves — a modal wraps
// its body — and the exceptions say why, one line each:
//
//     <Overlay /* @static-height <reason> */ onClose={…}>
//
// The nine are real and each claim was checked rather than assumed: seven
// confirm dialogs in App.jsx whose body is one fixed sentence, the Settings
// overlay (which delegates to `SettingsContent`'s own `AutoHeight watch={cur}`),
// `HistoryPopup` (a list built once per open), and `VoucherRedeemModal`, whose
// only variable content is a `Reveal` — and a Reveal eases its own height, so
// the card follows it smoothly with nothing above to do it.
//
// That last one is why this rule cannot be "does the body change height": it
// is not statically decidable, and a rule that tried would be wrong about the
// one modal in the list that solves the problem another way. What IS decidable
// is "is the house pattern applied, and if not, has somebody said why".
//
// ── Rule 13: a search input never carries the hover lift ───────────────────
// v18.0.0 session 11, and it is the narrow EXCEPTION to Rule 10 rather than a
// new idea. An `<input type="search">` is not a leaf control: the platform
// paints `::-webkit-search-cancel-button` inside it. Scale the field on hover
// and that button scales with it — measured in the Activity log, a 530px field
// grew [53, 583] → [31.8, 604.2] and cleared only 21px to the RIGHT of where
// the glyph was drawn, the two boxes not overlapping at all. The control was
// never clickable where it was painted.
//
// index.css already states the rule this breaks — the hover lift is for
// CONTROLS, the tint is for CONTAINERS OF CONTROLS — and it was learned on the
// List card sliding its own Edit and Delete buttons out from under the cursor.
// Nothing could see it happening again one element down, because a container
// whose contained control is drawn by the BROWSER looks like a leaf in source.
//
// There is no exemption marker. `SearchField` (atoms.jsx) is the shape that is
// wanted — pill tinted, ✕ lifted — and a second answer to this question is the
// thing worth preventing. Rule 10 then requires the bare input inside it to say
// `@no-lift`, so the two rules meet.
//
// ── Rule 14: every control carries a hover description ─────────────────────
// v18.18.0 (Part 2, Patryk 2026-11-19). The search box's "Search conversations
// (/)" was the model: a mouse resting on a control is told what it does, in the
// browser's own tooltip (`title`). Mouse only, so it never shows on the
// restaurant's tablets, and DESIGN.md's rule still stands that the meaning is ON
// the control; the tooltip is the longer description (DESIGN.md, "A control's
// meaning is on the control").
//
// Rule 10's tag reader again, one level wider. A CONTROL is:
//   · a <button>, <input> (not type="hidden"), <select> or <textarea>;
//   · an <a> with an href;
//   · any tag with an interactive `role` (button, switch, menuitem,
//     menuitemradio, menuitemcheckbox, tab, option, link, checkbox, radio), or a
//     `tabIndex` that is not a literal -1;
//   · a call site of an atom that DRAWS one (`DESCRIBED_ATOMS`), which takes a
//     `description` and renders it as its control's `title` — the atom's own
//     tag then passes on `title={…}` like any other;
//   · an `<OutlineChip as="button">`, which hands `title` through to its button.
// A control passes with a `title=` (or, at an atom's call site, `description=`).
// An SVG element has no `title` attribute: it passes with a `<title>` child
// straight after its opening tag, which is what the browser reads.
//
// It also counts a description that TYPES a key in parentheses ("Inbox (I)"):
// a key comes from the shortcut table through `keyHint(id)` (lib/shortcuts.js),
// so the tooltip cannot name a key the table has moved.
//
// It lands with a CEILING, the way `lint` has `--max-warnings`: each batch of
// Part 2 describes a set of screens and lowers it, and the last sets it to 0.
// Batch 7 (v18.18.0 commit 14) did: every control in the tree has one, so the
// ceiling now holds at 0 and the next undescribed control fails the gate.
// The ceiling is exact in both directions on the app's own tree. Over it is a
// control added without a description; under it is a batch that forgot to
// lower it, which would let the next undescribed control in for free. A fixture
// directory (`node check-style-invariants.mjs <dir>`, tests/style-check.test.js)
// has a ceiling of 0. `MGT_HOVER_LIST=1` lists every site, at or under it.
//
// Excluded: the WhatsApp simulator (sandbox builds only, stripped from
// production by vite.config.js's `stripSimulator`).
const HOVER_CEILING = 0;
const DESCRIBED_ATOMS = ["Toggle", "Stepper", "MiniStepper", "HourStepper", "TimeChip", "SearchField", "DateField", "CountryPicker", "TagChips"];
const HOVER_SKIP = [/[\\/]WaSimulator\.jsx$/];
const CONTROL_ROLES = /^(button|switch|menuitem|menuitemradio|menuitemcheckbox|tab|option|link|checkbox|radio)$/;
const SVG_TAGS = /^(svg|g|rect|circle|ellipse|path|polygon|line|text)$/;
// A parenthesised key at the END of a description: "(I)", "(/)", "(⇧D)", "(Esc)".
const TYPED_KEY = /\(\s*⇧?\s*(?:[A-Z0-9]|[/?=+\-−←→↑↓]|Esc|Enter|Space)\s*\)\s*$/;

// ── Rules 8 & 9: the icon scale and the motion scale ────────────────────────
// v17.13.0. CLAUDE.md states both as rules — "No new numeric `size={n}` on an
// icon", and `grep -rn "ms ease\|ms linear\|cubic-bezier" src/` must come back
// empty apart from M's own WAAPI values — and neither was enforced by anything.
//
// They are added here precisely BECAUSE compliance is already 100%: 0 numeric
// icon sizes at 31 icon exports' call sites, and every motion match in `src/`
// inside a comment save one. A rule adopted at 100% costs nothing and guards
// the next edit; a rule adopted against a backlog gets muted. That asymmetry is
// why these two waited for a version with no debt to clear rather than shipping
// alongside the axes that had some.
//
// Rule 8 is JSX-attribute and destructured-default position only — `size={14}`
// and `{ size = 20 }`. NOT `size: <number>` in an object, which in this app is
// overwhelmingly a PARTY size (`EMPTY_FORM`, every booking, every waitlist
// entry). A rule that fires on a booking's guest count would be muted within a
// day, and it would be right to mute it.
//
// Rule 9 flags a `cubic-bezier(` or a CSS time followed by an easing keyword.
// `M.resize`'s `"var(--t-shift) linear"` is deliberately NOT caught: it is a
// token composition, and the thing this guards is a hand-written duration/curve
// pair. The one genuine escape hatch — `M.easeOut`, which useFlip needs as a
// literal because WAAPI cannot read a CSS var — is marked:
//
//     easeOut:"cubic-bezier(0.33, 1, 0.68, 1)"   /* @motion */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { stripComments } from "./strip-comments.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// An explicit directory argument exists so the checker can be pointed at a
// fixture (tests/style-check.test.js). That test is not ceremony: the first
// version of the spacing rule required the property to be preceded by `{` or
// `,`, which silently skipped every key in a MULTI-LINE style object — i.e.
// most of the codebase — while still printing "OK". A checker that has gone
// blind is worse than no checker, because it also carries the authority of
// having passed. Same lesson as the v17.8.0 marker-placement bug.
const SRC = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, "src");
const LOOKBACK = 10;   // lines to search upward for the governing fill

// A CSS shadow value: <x> <y> <blur> <colour>, where x/y are `0` or `Npx`. The
// blur must be NON-ZERO — `0 0 0 3px` is a ring, not a drop shadow. A leading
// `inset` is matched too (a groove is still a shadow literal). Requiring the
// colour to follow is what keeps this off `padding`, `transform` and friends.
//
// The leading alternation is load-bearing and was found by running the rule
// against a fixture rather than by reading it: without it the pattern SLIDES,
// so `0 0 0 2px rgba(...)` — a ring, and the thing the non-zero-blur condition
// exists to exclude — matched by starting at the second `0` and reading
// `0 0 2px rgba(`. A shadow value must begin at a quote, after `inset`, or
// after the comma separating it from the previous shadow in a list.
//
// /code-review: the COLOUR alternation and the decimal handling were both too
// narrow in the first version — `0 2px 6px var(--x)`, `0 2px 6px black` and
// `0 1.5px 3px rgba(…)` are all exactly the literal this rule exists to catch,
// and all three made it print OK. That is the "a checker with a blind spot
// still prints OK" failure this repo has now hit three times, so the colour is
// rgb/hsl/var/hex/bare-identifier and the lengths accept decimals. The blur is
// still required to be non-zero, now via a negative lookahead so `0px` is
// excluded as well as `0` — a ring is not a drop shadow.
const SHADOW_VALUE = /(?:["'`]|inset\s+|,\s*)(?:0|-?[\d.]+px)\s+(?:0|-?[\d.]+px)\s+(?!0(?:px)?[\s,)])[\d.]+px\s+(?:rgba?\(|hsla?\(|var\(|#[0-9a-fA-F]|[a-z]{3,})/;

// v17.9.0 — must match SP and H in src/lib/constants.js. Hand-synced: this
// script runs standalone (no bundler, no JSX transform), so it cannot import
// from src/. Same class of hand-kept pair as M.dur vs the CSS motion tokens.
const SPACING_STEPS = new Set([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 24, 32]);
const HEIGHT_STEPS = new Set([28, 32, 36, 40, 44]);

// The WA module's saturated, TEXT-BEARING fills. Declared in `:root` ONLY, with
// no dark override, deliberately: the 17.8.0-wa-sandbox contrast pass made them
// OPAQUE precisely so one value works in both themes, which is what
// "theme-invariant" has to mean in order to be true. Everything else under
// --wa-* (panes, rows, banners, rims) DOES flip.
//
// One list, two regexes built from it — the fixed set and its complement. The
// classification is checked below as `!fixed || flips`, so BOTH have to agree:
// a name matched by both lists still counts as flipping. The first attempt put
// the bare `--wa-` prefix in THEME_FILL under a comment asserting the whole
// family flipped, which would have failed a CORRECT white inset over
// --wa-green citing a dark override that has never existed.
const WA_OPAQUE = "green|green-dark|btn-open|btn-cancel|btn-handled|bubble-out|sim-accent|unread-dot";

// Fills that do NOT flip with the theme: saturated solids, block colours, and
// raw colour literals. A white inset is correct over any of these.
const FIXED_FILL = [
  /rgba?\(/, /#[0-9a-fA-F]{3,8}/,
  /BLOCK_BG\b/, /\bBTN\./, /S\.accent/, /TBL\./,
  /var\(--app-[a-z-]*(solid|walkin|new|btn-[a-z-]+)\)/,
  /var\(--accent\)/, /var\(--btn-[a-z-]+\)/, /var\(--tag-flag\)/,
  new RegExp("var\\(--wa-(?:" + WA_OPAQUE + ")\\)"),
];
// Fills that DO flip. Anything matching here under a white inset is the bug.
const THEME_FILL = [
  /var\(--bg-[a-z-]+\)/, /var\(--(warn|danger|suggest)-bg[a-z-]*\)/,
  /var\(--border-[a-z-]+\)/, /var\(--text-[a-z-]+\)/,
  // The REST of the --wa-* family (WA sandbox) — soft surfaces, rows, panes,
  // banners and rims, every one of which has a dark override. A white inset
  // over these is the bug this rule exists for; without this the checker walked
  // past the module entirely (the --app-btn-grey prefix-blindness again).
  // The lookahead is the complement of WA_OPAQUE, and it needs the closing
  // paren inside it: --wa-bubble-out is opaque, --wa-bubble-out-border flips,
  // and only the `)` tells them apart.
  new RegExp("var\\(--wa-(?!(?:" + WA_OPAQUE + ")\\))[a-z-]+\\)"),
];

// Read a style value: everything after `key:` up to the first TOP-LEVEL comma.
// These are one-line JSX style objects, so a naive "rest of the line" grab
// swallows every sibling property — including the `border:"1px solid
// rgba(255,255,255,0.2)"` that sits next to almost every one of these shadows,
// which made a correct site look like it had a white fill. Track quote and
// paren depth and stop where the property actually ends.
function styleValue(line, key) {
  const m = line.match(new RegExp(key + "\\s*:\\s*"));
  if (!m) return null;
  let i = m.index + m[0].length;
  let depth = 0, quote = null, out = "";
  for (; i < line.length; i++) {
    const c = line[i];
    if (quote) { out += c; if (c === quote && line[i - 1] !== "\\") quote = null; continue; }
    if (c === '"' || c === "'" || c === "`") { quote = c; out += c; continue; }
    if (c === "(" || c === "{" || c === "[") depth++;
    if (c === ")" || c === "}" || c === "]") { if (depth === 0) break; depth--; }
    if (c === "," && depth === 0) break;
    out += c;
  }
  return out.trim();
}

// ── Rule 7's two helpers ────────────────────────────────────────────────────
// An `rgb()`/`rgba()` with a NUMERIC first argument (so `rgba(var(--x), 0.8)` —
// the composed-token idiom in constants.js — is not a literal), or a `#` hex of
// 3/4/6/8 digits. The hex arm refuses a leading `&` so an HTML entity such as
// `&#8249;` is not read as a colour: the app had exactly that shape until
// v17.9.0, and an entity being invisible to a glyph grep is already one of the
// recorded lessons — this is the same fact pointed the other way.
const COLOUR_LITERAL = /\brgba?\(\s*[\d.]|(?<![&\w])#[0-9a-fA-F]{3,8}\b/;

// Rule 8: a numeric icon size, in the two positions an icon's size is WRITTEN —
// a JSX attribute, and a destructured default.
//
// /code-review: the second arm was `\bsize\s*=\s*-?\d`, which also matches a
// plain `let size = 20` or `obj.size = 4` — neither of which is an icon, and the
// header above this rule says the rule is those two positions only. Nothing in
// src/ has such a variable today, so CI was green and the false positive was
// waiting for the first `const size = 4` anyone wrote for a party size or a
// canvas dimension. Same shape as the defect this file's own comments name three
// times: a check written around the form the violations happened to take.
//
// A destructured default is distinguished by what PRECEDES it — `{` or `,` (with
// optional whitespace), i.e. the start of a binding in an object pattern — which
// a declaration (`let `, `const `) and a member assignment (`.size`) never have.
const ICON_SIZE = /\bsize=\{\s*-?\d|[{,]\s*size\s*=\s*-?\d/;

// Rule 9: a hand-written duration/curve. `var(--t-shift) linear` is a token
// composition and must not match, so a TIME is required before the keyword.
const MOTION_LITERAL = /cubic-bezier\s*\(|\b\d+(?:\.\d+)?m?s\s+(?:ease|linear|steps)\b/;

// A quoted CSS DECLARATION LIST — `prop: value;` — i.e. devtools `%c` styling.
// A JSX inline style VALUE never contains a semicolon, which is what makes this
// structural rather than a guess. See the header note.
//
// It tests the CONTENTS of each quoted string, and that is not fussiness. The
// first version was one regex across the whole line — quote, anything, `prop:`,
// anything, `;` — and on a dense JSX line it started at a CLOSING quote and ran
// through the markup to the STATEMENT's trailing semicolon, so
// `border:"1.5px solid rgba(220,38,38,0.4)"` in BookingFormModal read as
// console styling and was silently not reported. Caught only by diffing the
// rule's output against a plain grep. That is this repo's most-repeated
// checker defect — blind exactly where it was meant to bite, while printing OK
// — and tests/style-check.test.js pins the case.
const DECL_LIST = /[a-z-]+\s*:[^;]*;/;
function quotedStrings(line) {
  const out = [];
  let quote = null, cur = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === "\\") { i++; continue; }
      if (c === quote) { out.push(cur); cur = ""; quote = null; continue; }
      cur += c;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
  }
  return out;
}
const isDevtoolsCss = (line) => quotedStrings(line).some((str) => DECL_LIST.test(str));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|jsx)$/.test(p)) out.push(p);
  }
  return out;
}

// Index of the `>` closing the JSX opening tag that starts at `i`, ignoring
// anything inside an expression container or a string — `style={{a:">"}}` is
// not the end of the tag.
function tagEnd(src, i) {
  let depth = 0, j = i, quote = null;
  while (j < src.length) {
    const c = src[j];
    if (quote) {
      if (c === "\\") { j += 2; continue; }
      if (c === quote) quote = null;
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return j;
    j++;
  }
  return -1;
}

const problems = [];
const hover = [];   // Rule 14's sites, judged against the ceiling at the end

// Rule 14: the value of an attribute in an opening tag, as written — a quoted
// string, or the text of a balanced `{…}`. null when the tag does not carry it.
function attrValue(tag, name) {
  const re = new RegExp("(?<![\\w-])" + name + "\\s*=\\s*", "g");
  const m = re.exec(tag);
  if (!m) return null;
  let i = m.index + m[0].length;
  const c = tag[i];
  if (c === '"' || c === "'") return tag.slice(i + 1, tag.indexOf(c, i + 1));
  if (c !== "{") return "";
  let depth = 0, j = i, quote = null;
  for (; j < tag.length; j++) {
    const d = tag[j];
    if (quote) { if (d === "\\") j++; else if (d === quote) quote = null; continue; }
    if (d === '"' || d === "'" || d === "`") quote = d;
    else if (d === "{") depth++;
    else if (d === "}" && --depth === 0) break;
  }
  return tag.slice(i + 1, j);
}

// Rule 14: is this opening tag a control, and if so which attribute describes
// it? → null (not a control), or { attr: "title" | "description" }.
function hoverDue(name, tag) {
  if (DESCRIBED_ATOMS.includes(name)) return { attr: "description" };
  if (name === "OutlineChip") return attrValue(tag, "as") === "button" ? { attr: "title" } : null;
  if (name === "button" || name === "select" || name === "textarea") return { attr: "title" };
  if (name === "input") return attrValue(tag, "type") === "hidden" ? null : { attr: "title" };
  if (name === "a" && attrValue(tag, "href") !== null) return { attr: "title" };
  // A role is a quoted literal, or an expression whose QUOTED strings are the
  // roles it can take (`role={on ? "button" : undefined}`); an identifier in it
  // is not a role.
  const role = tag.match(/(?<![\w-])role\s*=\s*(?:"([^"]*)"|\{([^}]*)\})/);
  if (role) {
    const roles = role[1] !== undefined ? [role[1]] : (role[2].match(/["'`]([^"'`]*)["'`]/g) || []).map((s) => s.slice(1, -1));
    if (roles.some((r) => CONTROL_ROLES.test(r))) return { attr: "title" };
  }
  const tab = attrValue(tag, "tabIndex");
  if (tab !== null && !/^\s*-1\s*$/.test(tab)) return { attr: "title" };
  return null;
}

for (const file of walk(SRC)) {
  const rel = relative(ROOT, file);
  const raw = readFileSync(file, "utf8");
  const lines = raw.split("\n");
  const codeLines = stripComments(raw);

  lines.forEach((line, i) => {
    // ── Rule 1 ──────────────────────────────────────────────────────────────
    if (/borderRadius:\s*[0-9]/.test(line) && !/@canvas/.test(line)) {
      problems.push({
        file: rel, line: i + 1, rule: "radius",
        text: line.trim().slice(0, 90),
        hint: "use the R scale (R.pill/card/inset/sheet), or mark the geometry exception /* @canvas */",
      });
    }

    // ── Rule 0: an exemption marker must be INSIDE the style object ─────────
    // The v17.8.0 markers were appended to the end of the line, which for a
    // line ending in `>` or `/>` puts them in JSX CHILDREN position — where
    // React renders `/* @canvas */` as literal text. Eight of them shipped
    // that way, printing comment syntax across the Plan view's time ruler and
    // the Stats popover's bars.
    //
    // It shipped because this script only ever asked whether the marker was
    // PRESENT on the line, never where — so the sites it was meant to bless
    // were the exact sites it broke, and it reported OK on all of them. A
    // checker that cannot see its own annotation is worth less than none.
    if (/(?:\/>|[^{,\s])>\s*\/\*\s*@(?:canvas|fixed-fill|shadow)/.test(line)) {
      problems.push({
        file: rel, line: i + 1, rule: "marker-placement",
        text: line.trim().slice(0, 90),
        hint: "this marker is in JSX children position and RENDERS as text — move it inside the style object, next to the property it exempts",
      });
    }

    // ── Rule 3: no bare `fontSize` / `fontWeight` number ────────────────────
    // v17.8.0. Same shape as Rule 1 and for the same reason: 497 inline size
    // literals in thirteen values, and 359 weight literals, had accreted into
    // sixteen distinct type styles on the app's emptiest screen. Use T and FW
    // (lib/constants.js); mark a genuine one-off with /* @canvas */.
    //
    // The value must START with T. or FW. — matching a bare DIGIT is not
    // enough. The first version of this rule did exactly that, and three sites
    // walked through it because their value is COMPUTED:
    //   fontSize: isMobile ? 18 : 22        (the wordmark)
    //   fontSize: d >= 36 ? 20 : 17         (mkStep's glyph)
    //   fontWeight: active ? 700 : 600      (Settings' TabBar)
    // Two of those numbers were not even on the scale. Same shape as the
    // marker-placement bug: a check written around the form the violations
    // happened to take, rather than around the invariant.
    //
    // Read the whole VALUE with styleValue, then judge it — two cheaper
    // approaches were both wrong. Matching a bare digit after the colon misses
    // a computed value (`fontSize: isMobile ? 18 : 22` — and 18 is not even on
    // the scale). A negative lookahead misses too: `\s*` backtracks, so on
    // `fontSize: T.body` it gives the space back, the lookahead reads " T."
    // which does not start with "T.", and every correct site reports.
    //
    // So: strip the legitimate T./FW. references out of the value, then look
    // for a number sitting where a font value would sit — the whole value, or
    // a ternary branch. That leaves comparison operands alone, which is what
    // makes `d >= 36 ? T.display : T.title` read as correct.
    const bareType = ["fontSize", "fontWeight"].some((k) => {
      const v = styleValue(line, k);
      if (v == null) return false;
      return /(^|[?:])\s*"?\d/.test(v.replace(/\b(?:T|FW)\.[a-zA-Z]+/g, ""));
    });
    if (bareType && !/@canvas/.test(line)) {
      problems.push({
        file: rel, line: i + 1, rule: "type-scale",
        text: line.trim().slice(0, 90),
        hint: "use the T scale (T.micro/small/body/lead/title/display) and FW (FW.regular/medium/semi/bold)",
      });
    }

    // ── Rules 4 & 5: the spacing and control-height scales ──────────────────
    // v17.9.0. These two are enforced DIFFERENTLY from rules 1 and 3, and the
    // difference is deliberate.
    //
    // R and T replaced every literal at every call site, because they are
    // SEMANTIC: `borderRadius: 12` genuinely did not say whether it meant
    // "control" or "card", so only a role name could. `gap: 8` says exactly what
    // it is. Tokenising ~600 spacing literals would buy indirection and nothing
    // else, and forcing the 84 one-off padding strings into an invented role
    // vocabulary would be 84 judgement calls that are invisible until someone
    // opens that one screen.
    //
    // So the source keeps readable literals and the CHECK is the contract: parse
    // the value, pull out every px component, and fail on anything that is not a
    // step. That kills the drift the audit actually found — eight values (1, 3,
    // 5, 7, 9, 11, 17, 20, 22) nobody chose, sitting beside their on-scale
    // neighbours: "5px 11px" in three files, "6px 9px" next to "6px 8px",
    // "9px 14px" next to "8px 14px".
    //
    // Keep both lists in step with SP and H in src/lib/constants.js by hand —
    // this script cannot import from src/ (it runs before any bundling), which
    // makes these the same kind of hand-synced pair as M.dur.
    const SPACING_PROPS = /^(padding|margin)(Top|Bottom|Left|Right|Inline|Block)?$|^gap$/;
    for (const key of ["padding", "paddingTop", "paddingBottom", "paddingLeft",
                       "paddingRight", "paddingInline", "paddingBlock", "gap",
                       "margin", "marginTop", "marginBottom", "marginLeft",
                       "marginRight"]) {
      if (!SPACING_PROPS.test(key)) continue;
      // The key must be an object KEY, not CSS inside a string literal. Without
      // this, firebase.js's DEV/PROD console badge — a plain
      // `"…;padding:2px 6px;border-radius:3px;…"` handed to console.log — reports
      // as an off-scale padding. It is devtools formatting, not app UI, and
      // exempting the site with /* @canvas */ would have been the wrong fix: the
      // rule would keep mis-firing on the next piece of console styling anyone
      // writes. So require the preceding non-space character to be `{` or `,` —
      // which a CSS declaration inside a string never has (it has `;`) — or
      // nothing at all, which is the multi-line style-object case:
      //     style={{
      //       padding: "3px 8px",       <- prefix is whitespace only
      // Getting that second branch wrong makes the rule silently blind to most
      // of the codebase while still reporting OK, which is worse than not having
      // it. tests/style-check.test.js exists to prove it still bites.
      const at = line.search(new RegExp("\\b" + key + "\\s*:"));
      if (at > 0 && !/(^|[{,])\s*$/.test(line.slice(0, at))) continue;
      const v = styleValue(line, key);
      if (v == null || /@canvas/.test(line)) continue;
      // Only judge literals. A token (SP.base), a variable, a ternary of
      // tokens, or a calc()/env() expression is out of scope — the same
      // reasoning as Rule 3's "strip the legitimate references first".
      const comps = /"/.test(v)
        ? [...v.matchAll(/(-?\d+)px/g)].map((m) => Math.abs(+m[1]))
        : (/^-?\d+$/.test(v.trim()) ? [Math.abs(+v.trim())] : []);
      const off = comps.filter((n) => !SPACING_STEPS.has(n));
      if (off.length) {
        problems.push({
          file: rel, line: i + 1, rule: "spacing-scale",
          text: line.trim().slice(0, 90),
          hint: "off-scale spacing " + off.join("/") + " — snap to the nearest SP step ("
                + [...SPACING_STEPS].join(", ") + "), or mark a layout dimension /* @canvas */",
        });
        break;   // one report per line is enough to act on
      }
    }

    for (const key of ["height", "minHeight"]) {
      const v = styleValue(line, key);
      if (v == null || /@canvas/.test(line)) continue;
      if (!/^-?\d+$/.test(String(v).trim())) continue;   // %, vh, tokens, calc()
      const n = +String(v).trim();
      // Only CONTROL-sized numbers are in scope. A 7px dot, a 200px popover
      // max-height and a 1px rule are not controls, and sweeping them in would
      // make this noisy — and a noisy check gets muted (the v17.8.0 lesson that
      // kept plain drop-shadows out of Rule 2).
      if (n < 24 || n > 56) continue;
      if (!HEIGHT_STEPS.has(n)) {
        problems.push({
          file: rel, line: i + 1, rule: "height-scale",
          text: line.trim().slice(0, 90),
          hint: "off-scale control height " + n + " — use the H scale ("
                + [...HEIGHT_STEPS].join(", ") + "; 44 is a FLOOR for decision "
                + "surfaces, not a target), or mark a layout dimension /* @canvas */",
        });
      }
    }

    // ── Rule 2 ──────────────────────────────────────────────────────────────
    const whiteInset = /inset[^"']*rgba\(\s*255,\s*255,\s*255/.test(line);
    if (whiteInset && !/@fixed-fill/.test(line)) {
      // Nearest governing fill, searching upward.
      let fill = null;
      for (let k = i; k >= Math.max(0, i - LOOKBACK) && fill === null; k--) {
        fill = styleValue(lines[k], "background(?:Color)?");
      }
      const fixed = fill !== null && FIXED_FILL.some((re) => re.test(fill));
      const flips = fill !== null && THEME_FILL.some((re) => re.test(fill));
      if (!fixed || flips) {
        problems.push({
          file: rel, line: i + 1, rule: "white-inset",
          text: line.trim().slice(0, 90),
          hint: fill === null
            ? "no fill found within " + LOOKBACK + " lines — mark /* @fixed-fill */ if the surface really is theme-invariant"
            : "fill `" + fill.trim().slice(0, 50) + "` flips with the theme; use var(--shadow-btn) instead",
        });
      }
    }

    // ── Rule 7 ──────────────────────────────────────────────────────────────
    // `code` is this line with comment text removed (see codeLines below), so
    // prose about a colour is not a colour. Markers are read off the RAW line,
    // which is where they live.
    const code = codeLines[i];
    if (!/@fixed-fill|@shadow/.test(line) && !isDevtoolsCss(code) && COLOUR_LITERAL.test(code)) {
      problems.push({
        file: rel, line: i + 1, rule: "colour-literal",
        text: line.trim().slice(0, 90),
        hint: "bare colour literal — use a var(--…) token (constants.js composes them; "
              + "index.html declares them), or mark /* @fixed-fill */ if the surface "
              + "under it is theme-invariant",
      });
    }

    // ── Rule 8 ──────────────────────────────────────────────────────────────
    if (ICON_SIZE.test(code) && !/@canvas/.test(line)) {
      problems.push({
        file: rel, line: i + 1, rule: "icon-scale",
        text: line.trim().slice(0, 90),
        hint: "numeric icon size — use the IC scale (IC.inline 12 / IC.control 14 / "
              + "IC.chrome 18), or mark a drawn-in-place marker /* @canvas */",
      });
    }

    // ── Rule 9 ──────────────────────────────────────────────────────────────
    if (MOTION_LITERAL.test(code) && !/@motion/.test(line)) {
      problems.push({
        file: rel, line: i + 1, rule: "motion-scale",
        text: line.trim().slice(0, 90),
        hint: "hand-written duration/curve — use the M scale (M.tap/move/shift/"
              + "status/exit, M.resize for AutoHeight only), or mark the WAAPI "
              + "escape hatch /* @motion */",
      });
    }

    // ── Rule 6 ──────────────────────────────────────────────────────────────
    const bare = line.trim();
    const isComment = bare.startsWith("//") || bare.startsWith("*") || bare.startsWith("/*");
    if (!isComment && !/@shadow/.test(line) && SHADOW_VALUE.test(line)) {
      problems.push({
        file: rel, line: i + 1, rule: "shadow-literal",
        text: bare.slice(0, 90),
        hint: "bare drop-shadow literal — use a --shadow-* token (btn / btn-solid / "
              + "flat / card / popover / well / btn-accent / btn-success), or mark a "
              + "genuine one-off /* @shadow */",
      });
    }
  });

  // ── Rule 10 ───────────────────────────────────────────────────────────────
  // Tag-scoped, so it runs once per file rather than inside the line loop.
  if (file.endsWith(".jsx")) {
    const code = codeLines.join("\n");
    for (const m of code.matchAll(/<(button|input|select|textarea)\b/g)) {
      const end = tagEnd(code, m.index);
      if (end < 0) continue;
      if (code.slice(m.index, end).includes("mgt-hover-scale")) continue;
      // The marker is read off the RAW lines the tag spans — markers live in
      // comments, which `codeLines` has removed by design.
      const from = code.slice(0, m.index).split("\n").length - 1;
      const to = code.slice(0, end).split("\n").length - 1;
      if (lines.slice(from, to + 1).some((l) => /@no-lift/.test(l))) continue;
      problems.push({
        file: rel, line: from + 1, rule: "hover-lift",
        text: lines[from].trim().slice(0, 90),
        hint: "interactive control without .mgt-hover-scale — add "
              + 'className="mgt-hover-scale" (it must set its own border-radius; '
              + "see index.css), or mark the exception /* @no-lift <reason> */",
      });
    }

    // ── Rule 13 ─────────────────────────────────────────────────────────────
    // The inverse of Rule 10, for the one tag that is a container dressed as a
    // control. Same tag-scoped scan, so a multi-line opening tag is read whole.
    for (const m of code.matchAll(/<input\b/g)) {
      const end = tagEnd(code, m.index);
      if (end < 0) continue;
      const tag = code.slice(m.index, end);
      if (!/type\s*=\s*"search"/.test(tag)) continue;
      if (!tag.includes("mgt-hover-scale")) continue;
      const from = code.slice(0, m.index).split("\n").length - 1;
      problems.push({
        file: rel, line: from + 1, rule: "search-hover-lift",
        text: lines[from].trim().slice(0, 90),
        hint: "an <input type=\"search\"> carries the browser's own clear button, "
              + "and the hover lift scales that button out from under the cursor "
              + "— use the SearchField atom, which tints the pill and lifts the \u2715",
      });
    }

    // ── Rule 12 ─────────────────────────────────────────────────────────────
    for (const m of code.matchAll(/<Overlay\b/g)) {
      const end = tagEnd(code, m.index);
      if (end < 0) continue;
      if (code[end - 1] === "/") continue;              // self-closing: no body
      // Walk to the MATCHING close. Nothing nests an Overlay today; without
      // this the first `</Overlay>` would end the body early and the rule would
      // silently read the wrong span.
      // The depth scan matches `<Overlay` the SAME way the outer loop does —
      // with a word boundary. A bare `indexOf("<Overlay")` also matches
      // `<OverlayScrollContext` (which atoms.jsx renders), so a file holding
      // both would count the context provider as a nested modal, run past the
      // real close, and report a compliant file as a violation.
      const nest = /<Overlay\b/g;
      let depth = 1, k = end + 1;
      while (k < code.length && depth > 0) {
        nest.lastIndex = k;
        const m2 = nest.exec(code);
        const open = m2 ? m2.index : -1;
        const close = code.indexOf("</Overlay>", k);
        if (close < 0) break;
        if (open >= 0 && open < close) { depth++; k = open + 8; }
        else { depth--; k = close + 10; }
      }
      const body = code.slice(end, depth === 0 ? k - 10 : code.length);
      if (/<AutoHeight\b/.test(body)) continue;
      // The marker is read off the RAW lines the opening tag spans — markers
      // live in comments, which `codeLines` has removed by design.
      const from = code.slice(0, m.index).split("\n").length - 1;
      const to = code.slice(0, end).split("\n").length - 1;
      if (lines.slice(from, to + 1).some((l) => /@static-height/.test(l))) continue;
      problems.push({
        file: rel, line: from + 1, rule: "modal-auto-height",
        text: lines[from].trim().slice(0, 90),
        hint: "an <Overlay> body that is not wrapped in <AutoHeight> resizes the "
              + "card in one frame when its contents change — wrap it, passing "
              + "`watch` if the body is SWAPPED rather than grown, or mark the "
              + "exception /* @static-height <reason> */",
      });
    }

    // ── Rule 14 ─────────────────────────────────────────────────────────────
    // Every opening tag, read whole. The character before `<` must not be part
    // of an expression (`i<n` is a comparison, not a tag).
    if (!HOVER_SKIP.some((re) => re.test(file))) {
      for (const m of code.matchAll(/(?<![\w)\]$])<([A-Za-z][\w.]*)(?=[\s/>])/g)) {
        const name = m[1];
        const end = tagEnd(code, m.index);
        if (end < 0) continue;
        const tag = code.slice(m.index, end + 1);
        const due = hoverDue(name, tag);
        if (!due) continue;
        const at = code.slice(0, m.index).split("\n").length;
        const site = { file: rel, line: at, text: lines[at - 1].trim().slice(0, 90) };
        let value = attrValue(tag, due.attr);
        if (value === null && due.attr === "title" && SVG_TAGS.test(name) && code[end - 1] !== "/") {
          // An SVG element is described by a <title> child, first in it.
          const child = code.slice(end + 1).match(/^\s*<title>([\s\S]*?)<\/title>/);
          if (child) value = child[1];
        }
        if (value === null) {
          hover.push(Object.assign(site, { rule: "hover-description",
            hint: due.attr === "description"
              ? "<" + name + "> draws a control: pass `description` — what pressing it does, a verb first (DESIGN.md)"
              : "control without a hover description — add `title`: what it does, a verb first, no full stop (DESIGN.md)" }));
        } else if (TYPED_KEY.test(value.replace(/["'`]\s*$/, ""))) {
          hover.push(Object.assign(site, { rule: "hover-typed-key",
            hint: "a key typed into a description — append keyHint(\"<row id>\") from lib/shortcuts.js instead" }));
        }
      }
    }

    // ── Rule 11 ─────────────────────────────────────────────────────────────
    for (const m of code.matchAll(/<ModalTitle\b/g)) {
      const end = tagEnd(code, m.index);
      if (end < 0) continue;
      if (/\bbackground\s*=/.test(code.slice(m.index, end))) continue;
      const at = code.slice(0, m.index).split("\n").length;
      problems.push({
        file: rel, line: at, rule: "modal-title-background",
        text: lines[at - 1].trim().slice(0, 90),
        hint: "<ModalTitle> without `background` renders --text-on-accent (white) "
              + "on a TRANSPARENT pill — an invisible heading. A create/act surface "
              + "takes its action's own colour; a configure/read one takes "
              + "var(--app-btn-grey-strong)",
      });
    }
  }
}

// ── Rule 14's verdict: the ceiling ──────────────────────────────────────────
const ownTree = !process.argv[2];
const ceiling = ownTree ? HOVER_CEILING : 0;
if (process.env.MGT_HOVER_LIST) {
  for (const p of hover) console.log("  " + p.file + ":" + p.line + "  [" + p.rule + "]  " + p.text);
}
if (hover.length > ceiling) {
  for (const p of hover) problems.push(p);
  problems.push({ file: "scripts/check-style-invariants.mjs", line: 0, rule: "hover-ceiling",
    text: hover.length + " controls without a hover description, over the ceiling of " + ceiling,
    hint: "describe the new control, or MGT_HOVER_LIST=1 npm run check:style to list every site" });
} else if (hover.length < ceiling) {
  problems.push({ file: "scripts/check-style-invariants.mjs", line: 0, rule: "hover-ceiling",
    text: "HOVER_CEILING is " + ceiling + " and " + hover.length + " controls are left",
    hint: "lower HOVER_CEILING to " + hover.length + ", so the next undescribed control cannot take the room" });
}

if (problems.length === 0) {
  console.log("style invariants: OK (radius + type + spacing + height scales, "
            + "white-inset-over-fixed-fill, shadow + colour literals, icon + motion "
            + "scales, marker placement, control hover-lift, modal-title background, "
            + "modal auto-height, search-field lift, hover descriptions: "
            + hover.length + " left of ceiling " + ceiling + ")");
  process.exit(0);
}

console.error("\nstyle-invariant violations (" + problems.length + "):\n");
for (const p of problems) {
  console.error("  " + p.file + ":" + p.line + "  [" + p.rule + "]");
  console.error("    " + p.text);
  console.error("    → " + p.hint + "\n");
}
console.error("See CLAUDE.md → \"Style tokens\" and the shadow-token rule.\n");
process.exit(1);
