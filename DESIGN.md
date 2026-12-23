# DESIGN.md

The visual system of **Me Gustas Tú Bookings** — the token scales, the surface
and colour rules, hover/press/motion, and the accessibility contract. Extracted
from `CLAUDE.md` in v17.13.0.

**Read this when you are about to change how something LOOKS or BEHAVES on
screen**: adding a control, a badge, a banner, a modal, an icon, an animation,
a colour, or anything a screen reader has to describe. `CLAUDE.md` keeps the
architecture, the data rules and the gotchas, and points here.

## Why it moved out

`CLAUDE.md` is auto-loaded into every session, and 57% of it had become the
visual system — 817 of 1,436 lines. Every one of those lines was earned, and
none of them is needed to answer "how does the booking optimizer decide a
table" or "why does that write get refused". Splitting the file is not a
demotion of the design rules; it is the recognition that they are consulted at
a different moment than the rest.

**That split has one hazard, and it is the whole reason this file opens with
the paragraph below.** A rule nobody loads is a rule nobody follows. So the
non-negotiables — the ones that ship a bug when unseen — stayed in `CLAUDE.md`
under "Design system", and the *enforcement* is not a document at all: seven of
these rules are `npm run check:style` (`scripts/check-style-invariants.mjs`),
the fill/ink pairings are `tests/contrast.test.js`, the stylesheet's own
integrity is `tests/stylesheet.test.js`, and the accessibility wiring is
`tests/a11y.test.js`. **If you find yourself writing a rule here that a test
could hold instead, write the test.** Everything below that is not enforced is
either a judgement (which needs the reasoning, hence the length) or a
measurement someone had to take live.

## How to read the long entries

Most sections carry more history than a style guide normally would, and the
history is the load-bearing part. Nearly every rule here is the residue of a
specific shipped defect — a light-mode fill at 1.8:1, a stray `*/` that deleted
a CSS rule, a `scale(1.08)` on an 820px card that moved the button out from
under the cursor. The number and the story are what stop the rule being
"simplified" back into the bug. When a rule looks fussy, the sentence
explaining why is usually the one to read.

---

## Style tokens
- All colours, spacing, button styles, badge styles, **corner radii**, **motion** and **type** flow through `src/lib/constants.js` exports (`S`, `BTN`, `BLOCK_BG`, `BLOCK_INK`, `STATUS_BTN_BG`, `STATUS_COLORS`, `TBL`, `R`, `M`, `T`, `FW`).
- **`R` = the v17.7.0 pill-radius scale** (`R.pill`/`auth`/`sheet`/`card`/`inset` → the `--r-*` tokens in `src/index.css`'s `:root`; radii are theme-agnostic, so they are NOT duplicated into the dark block). Assign **by role, never by the old number** — the same `12` meant "control" in one file and "card" in another. `--r-pill` is `999px` because CSS clamps an oversized radius to half the box, so one token is a true pill at every control height. **No new `borderRadius: <number>` literal.** **v17.8.0: ENFORCED, not described** — `npm run check:style` (`scripts/check-style-invariants.mjs`, a CI gate after lint) fails on any bare numeric radius unless its line carries an inline `/* @canvas */`. **The 26 genuine exceptions are marked at their sites**, so an exemption is visible where you are reading rather than in a paragraph three files away — timeline blocks + their manual-assign handle, folded corner and hour strip (7) · TimeAxis ticks, heat bar and now-marker (4) · WeekView's calendar cells and covers bars (5) · the Toggle track, `Kbd` and the safe-area `calc()` (3) · Summary's progress track+fill pair (2) · the two table-picker cells (2) · the split divider (1) · LayoutSettings' alignment indents (2). **v17.10.2 refreshed this count, which had drifted from a documented 17 while the code reached 26** — an exemption list that drifts is how a rule quietly stops meaning anything, which is the whole reason the markers are at their sites. Note the grep says 27: one hit is `constants.js`'s own PROSE about the marker, not an exemption. **Grep for the marker on a line that also carries an exempted property**, or the doc drifts again in the other direction.
  **Hard rule for any box holding WRAPPING or SCROLLING text (v17.7.1): its radius must be ≤ its horizontal padding.** A rounded box is narrowest at its top and bottom edges, so a radius past the padding clips the first/last visible line — and no vertical-centring trick saves it, because centring stops applying the moment the content overflows (that is exactly how the v17.7.0 `mkArea` fix passed QA and still shipped a bug: it was only ever tested with short content). Pills are for SINGLE-LINE controls, where the text is centred by line-height and never reaches the curve. Multi-line ⇒ `R.inset` (10px, inside mkInp's 12px padding) — see `mkArea`, and the chat bubble / reply composer in the WA sandbox. **A `<select>` draws its own chevron** (v19.0.0, Patryk): `mkSel` and Layout's `SEL_INP` take the browser's arrow away (`appearance: none`) and draw the app's ChevronDownIcon as `--select-chevron`, in `--text-muted`. v17.8.0 had padded the browser's arrow left of the pill's curve instead, which Chrome on the Mac ignores: measured, its arrow stayed 5px from the edge at any `padding-right`, on the border of a wide pill and inside the curve of a narrow one. **Every droplist's chevron ends 17px from the pill's edge** (inset 14 + the icon's own margin), the two pickers that draw the icon included (`SEL_CHEVRON_INSET`); the 28px `SEL_INP` uses 8, which ends it at 11. The select's text starts at `mkInp`'s 12 like any field's, where the browser's own padding had put it at 16.
- **`T` = the v17.8.0 type scale, `FW` the weight scale.** Six role-named steps
  (`micro`/`small`/`body`/`lead`/`title`/`display`) and four named weights.
  Assign by role, never by the old number. **No new `fontSize:`/`fontWeight:`
  literal** — `npm run check:style` fails on one unless the line carries
  `/* @canvas */`. Before this there were 497 size literals in THIRTEEN values
  and sixteen distinct size/weight combinations on the app's emptiest screen,
  nine of the sizes between 9 and 18px where 11→12 is a ratio of 1.09 — below
  the threshold at which a reader perceives a step. The result is many type
  styles and no hierarchy, which does not look broken, it looks flat.
  **The two halves are one change.** There was no regular weight: 93 of 95
  elements were 500+. When everything is semibold, weight cannot carry
  emphasis, so size carries all of it, so sizes multiply and crowd. `FW.regular`
  on descriptive text is what lets the scale have six steps instead of thirteen.
  When merging sizes, **collapse DOWNWARD** — a size that shrinks cannot
  overflow its box; a size that grows can, in ways a mechanical sweep cannot be
  verified against.
- **`SP` = the v17.9.0 spacing scale, `H` the control-height scale — and these
  two are LINTED, not tokenised.** That difference from `R`/`T`/`FW` is
  deliberate and worth understanding before "finishing the job" by sweeping
  tokens through. `R` and `T` are SEMANTIC: `borderRadius: 12` genuinely did not
  say whether it meant "control" or "card", so only a role name could
  disambiguate it. `gap: 8` is not ambiguous; it is eight pixels. So spacing
  stays readable literals and `npm run check:style` is the contract — it parses
  every `padding`/`gap`/`margin` and every `height`/`minHeight` in the 24–56px
  control range, and fails on anything off the scale. `SP` and `H` are exported
  from `constants.js` for computed cases and shared style objects.
  **The audit that motivated this overstated it, and the correction is the
  lesson.** "97 distinct padding strings" sounds like chaos; the underlying
  numbers were already an even 2px progression, and the real defect was eight
  values nobody chose (1, 3, 5, 7, 9, 11, 17, 20, 22) sitting beside their
  on-scale neighbours — `"5px 11px"` in three files, `"9px 14px"` next to
  `"8px 14px"`. The other 89 strings are different paddings for different boxes.
  Forcing them into an invented role vocabulary would have been 84 judgement
  calls, each invisible until someone opened that one screen. **Count the
  DISTINCT VALUES, not the distinct strings, before deciding a scale is missing.**
  Snap DOWNWARD, as `T` does. `H` is mostly v17.8.0's sizing rule written down
  (44 is a floor, not a target), plus one step above the linted range, `H.pad`
  (64, v19.0.0): the lock screen's PIN keys and name buttons, a phone's own pad
  size, because they are pressed in fours, standing, often with wet hands; `/* @canvas */` exempts genuine layout
  dimensions — the Toggle track, table-picker cells, the timeline hour strip,
  WeekView's calendar cell, alignment indents, safe-area `calc()`.
  **v18.0.0 makes ONE of those a target rather than a floor: `mkInp` pins
  `height: H.touch`, so every single-line form control in the app is exactly
  44.** Before it, `mkInp` set no height at all and each control took the UA's
  INTRINSIC height for its type — measured in Chromium under `mkInp`'s own
  style, text/tel/number/email/search 42, a bare date input and a `<select>` 44,
  `input[type="time"]` 45.84. Whether a row lined up therefore depended on which
  input TYPES happened to sit in it, which is not a property a caller can see or
  a reviewer can read; it showed as the booking form's Date and Time sitting
  1.84px apart at the bottom while sharing a top edge. Native date and time
  controls are precisely where UA intrinsic heights diverge, so pinning is also
  what makes a row's alignment the same on the Android tablet, the iPads and a
  desk browser instead of three different answers. `mkArea` returns `height` to
  `auto` — a textarea is sized by its `rows` — and that one line is the whole of
  the exception. The steppers stay at `H.control` (40) beside a 44 field: a
  round ± button is a different control idiom, not a ragged row, and raising
  them was offered and declined.

- **`--rim-solid` / `--rim-solid-strong` = the v17.13.0 rim tokens.** The
  hairline white edge on a theme-INVARIANT solid fill — a `BLOCK_BG` block, an
  `--app-*-solid` button, a `BTN.*` pill. `RIM_SOLID` in `constants.js` is the
  whole `1px solid var(--rim-solid)` declaration, because that is the shape all
  26 hand-written copies took. **Not `--border-glass`**, which means the same
  thing on a surface that FLIPS (0.3 light / 0.14 dark) and is right there and
  wrong here. Both are declared in `:root` only, and that is the mechanism:
  a token is theme-invariant when you decline to redeclare it, which is the
  property `SIZE_RING`'s old "a literal because BLOCK_BG is theme-invariant"
  comment was reaching for and missed.

- **The colour rule (v17.13.0), `check:style` Rule 7.** No `rgb()`/`rgba()`
  with a numeric first argument and no hex anywhere in `src/`, unless the line
  carries `/* @fixed-fill */` or `/* @shadow */`. `rgba(var(--tbl-out-rgb),0.8)`
  is a token reference, not a literal, and is untouched. Comments and devtools
  `%c` styling are excluded structurally, not by marker. **The marker is shared
  with Rule 2 deliberately** — "is the surface under this theme-invariant" is
  one question about one line — so marking a colour also blesses a white inset
  on that line; read the whole line before marking it. 23 deliberate literals
  remain and each says so at its site: the kitchen chips in both forms, the
  print sheet, and white on a saturated block or badge.

- **`@fixed-fill` is a QUESTION, not a label (v17.13.0 `/code-review`).** Before
  marking a line, answer it literally: *what is the fill directly under this
  colour, and is that fill the same in both themes?* Marking to mean "I looked
  and it seems fine" is how the first use of the rule went wrong —
  `ManualModal`'s idle swap panel is `S.bg`, i.e. `"transparent"`, so the rim
  sits on the modal sheet and flips; the white 0.5 literal measures 1.00:1
  against the light sheet and the marker would have certified it forever. Where
  the fill is behind a ternary, read BOTH branches. Where it is a token, check
  whether that token is redeclared in the dark block. If the answer is "it
  flips", the fix is a token that flips with it, not a marker.

- **The icon and motion rules (v17.13.0), Rules 8 and 9.** No numeric
  `size={n}` or `{ size = n }` on an icon — but never `size: <number>` in an
  object, which in this app is a PARTY size. No hand-written duration/curve; a
  TIME must precede the easing keyword, or the rule would report `M.resize`'s
  own `var(--t-shift) linear`. `M.easeOut` is the one escape hatch (`WAAPI`
  cannot read a CSS var) and carries `/* @motion */`. **Both were adopted at
  100% compliance**, which is the argument for adopting them: a rule at zero
  debt guards the next edit, a rule against a backlog gets muted.

- **The weight ratchet (v17.13.0).** `FW.regular + FW.medium` must stay at or
  above 30% of all `FW.` references (`tests/style-check.test.js`); it is 32.5%.
  The criterion behind the pass that got it there: **a run coloured as
  secondary must not also be weighted as primary.** It is a ratchet and not a
  per-line rule on purpose — a quiet section heading (muted colour, bold,
  letterspaced) is a legitimate device, there are ~17 of them, and a rule with
  a 24% exemption rate teaches people to type the marker instead of thinking.

- **`IC` = the v17.9.1 icon-size scale** (`inline` 12 · `control` 14 · `chrome` 18,
  in `constants.js`). The last unscaled axis, and the tell was not the COUNT of
  sizes (eight, between 10 and 18) but that **one control wore four of them** —
  `CloseIcon` rendered at 12, 13, 14 and 15 in different corners. Assign by role:
  a mark inside a text run or dense row · the standard mark ON a control · header
  and nav furniture where the icon IS the button. The 2px/4px gaps are the point;
  13→14 was never perceptible. No new numeric `size={n}` on an icon. (The
  timeline note dog-ear stays a hard-coded 8px inline SVG — a decorative marker
  drawn in place, not a member of the set.)

- **A checker with a blind spot still prints OK, which is worse than no checker
  (v17.9.0).** The first spacing rule required the property to be preceded by
  `{` or `,`, to skip CSS inside string literals. That condition is FALSE for a
  key in a multi-line style object — i.e. most of the codebase — so the rule saw
  almost nothing and `check:style` reported clean. Exactly the v17.8.0
  marker-placement shape: worthless precisely where it was meant to bite, while
  carrying the authority of having passed. **Reading the script cannot catch
  this; running it against known-bad input can.** `tests/style-check.test.js`
  now does, and `check-style-invariants.mjs` takes an optional directory
  argument so a fixture can be pointed at it. Any new rule gets a fixture in
  that file, both a violating case and a legitimate one.

- **An exemption marker must live INSIDE the style object (v17.8.0).**
  Appending `/* @canvas */` to the end of a line that ends in `>` or `/>` puts
  it in JSX **children** position, where React renders it as literal text —
  eight of them shipped, printing comment syntax across the Plan view's ruler
  and the Stats popover's bars. Worse, `check:style` only asked whether the
  marker was PRESENT, so the sites it was meant to bless were the sites it
  broke and it reported OK on all of them. Rule 0 now rejects the placement.
  **A checker that cannot see its own annotation is worth less than none**,
  because it also carries the authority of having passed.
- **Two exemption markers go in the OPENING TAG instead, and both take a REASON
  that is checked.** What they exempt is the tag rather than a declaration:
  `<button /* @no-lift <reason> */ …>` (Rule 10, the hover lift) and
  `<Overlay /* @static-height <reason> */ …>` (Rule 12 — a modal body not wrapped
  in `<AutoHeight>`, which resizes the card in one frame when its contents
  change). Rule 12 shipped with nine, and each was verified by reading the body
  before it was written — seven confirm dialogs whose body is one fixed sentence,
  the Settings overlay (which delegates to `SettingsContent`'s own
  `AutoHeight watch={cur}`), `HistoryPopup` (a list built once per open) and
  `VoucherRedeemModal`, whose only variable content is a `Reveal` and a Reveal
  eases its own height. That last one is why the rule cannot be "does this body
  change height": not statically decidable, and it would have been wrong about
  the one modal that solves the problem another way. What IS decidable is whether
  the house pattern was applied, and if not, whether anybody said why. (Moved
  from `CLAUDE.md` on 2026-09-18.)
- **44px is a FLOOR, not a target (v17.8.0).** The tap-target pass applied
  Apple's figure to every small control and overshot: a 44px circle beside a
  40px date field made the date-nav row stop reading as chrome. Toolbar chrome
  (timeline zoom cluster, Find/Settings, the connection dot, Summary's More)
  sits at **36**; `mkBtn`'s **40** remains the app-wide standard; genuine 44s
  are reserved for decision surfaces where a mis-tap costs something — modal
  footers and the quick-status popup. Size by what a mistake costs, not by one
  number from a guideline.
- **A hit area can outgrow what it draws, but it takes what it covers (v18.3.0,
  A7).** The Split View divider draws a 2px rule in 10px of layout. On touch,
  an empty child (`.mgt-split-hit`) reaches 17px into each pane, so a finger
  has `H.touch` to aim at. Those strips stop reaching the panes, and stacked
  they held a timeline block and its Assign button (measured). So the pad is
  **touch only** (Patryk); a cursor hits 10px easily. And a bigger target must
  not jump to the press: the divider used to move TO the pointer, a 5px snap
  at most on 10px but 22px on 44. It now keeps the press's offset from the
  rule, so a press alone moves nothing and a drag moves it by the drag.
  **Plan tables on a phone are the same rule with neighbours (v18.14.0).** Each table
  has a finger-sized box under it (`lib/plan-hit.js`). The boxes go below every drawn
  table, so a tap on a table is that table, they stop halfway across each gap, so a
  tap in a gap is the nearer table, and only a coarse pointer reaches them.
- **A literal is invisible to a token audit (v17.8.0).** The contrast pass
  measured every `--token` and still missed four fills carrying white text —
  TableGrid's selected (2.31), blocked (3.13) and swap (~1.4, white on bright
  yellow) cells, and ManualModal's swap panel (2.62) — because they were
  `rgba(...)` literals, not tokens. The same sweep found **fifteen hard-coded
  copies of token VALUES** across ten files, several of them copies of a value
  from before that same pass retuned it. **Grep the value, not the name**, and
  remember an audit that enumerates tokens has a blind spot exactly the size of
  the literals.
- **A fill that carries TEXT is chosen for its contrast against its ink, per
  theme. Alpha is for decoration (v17.8.0).** An `rgba(hue, 0.8)` fill
  composites toward what is BEHIND it, so one token lands somewhere different
  in each theme. The app shipped eight versions of fills declared in `:root`
  only, under a comment asserting they were theme-invariant; in light mode
  "Save pending" was 1.83:1, the Follow button 1.82:1, the inactive View buttons
  1.94:1 and the outdoor table pill 2.15:1, while every one of them passed in
  dark. **Dark mode is the easy case; light is where a saturated fill washes
  out.** `tests/contrast.test.js` measures every fill/ink pair in both themes
  and fails on an unregistered text-bearing fill. Small bold labels and buttons
  take 4.5:1. `BLOCK_INK` pairs each block fill with its ink.
  **v18.14.0 raised the button bar (`NEED.button`) from 3 to 4.5, Patryk's
  decision of 2026-10-31.** It stood at 3 on the argument that a button is large
  and its position and shape carry the meaning. On the tablet, in a dim room, in
  front of someone who struggles with small text, a 36px pill is not large. Light's
  button fills are OPAQUE now, so what the test reads is what the screen shows: the
  "3:1" controls measured 3.0–3.3 live, and Completed in the popup 2.31. One grey
  (`--app-btn-grey`) and one blue (`--accent`), by alias. Dark moved nowhere, apart
  from the two WhatsApp fills, which have one value each. `--accent` in Dark stays
  a named exemption at 3.65:1, in `EXEMPT_FLOOR`'s per-theme form, because it is
  also text and rings there. A status BUTTON reads `STATUS_BTN_BG`: Completed takes
  the grey on a button, and its pale fill stays on blocks, badges and legends.
  **Two fills that each clear the bar can still fail together.** Follow used to say
  which state it was in by getting darker, so the idle grey moving to 4.96:1 would
  have left it beside Following at 5.74:1, and a test held the step between the two.
  The quiet button ended that pair (below): idle is pale now. The rule stands for
  the next one: a pair that signals a state by darkness alone needs the same pin.
  **`--text-faint` is held to 4.5:1 on the cards it sits on, in both themes (v18.14.0).**
  It is the ink of every Settings tab's help text and it read 2.7–3.0:1 in Light
  and 3.51 in Dark, because it is no fill's partner and the registry enumerates
  fills. It has its own test, which also holds it a step under `--text-muted`: two
  inks at one level are one ink. `--field-prompt` is the same problem one surface
  on: the word "Code" inside a field, 3.94:1 in Dark on the muted ink, so Dark gives
  it the least that reaches the bar and Light keeps `--text-muted`.
  **A field's edge is visible and subtle, #c3cad6 in Light (v18.14.0, Patryk).**
  `--border-input` is a white rim that drew a field at 1.02:1 on a Section, so on a
  near-white card a text box was a label with nothing under it. The scan raised that
  to WCAG 1.4.11's 3:1, and #7a8494 did clear it, as a near-black outline round every
  field beside a Confirm card and a Needs action row at 1.3:1. Patryk took the outline
  back: a field at rest is that same quiet edge, about 1.6:1 on a Section, and 3:1 is
  what Increase Contrast gives (`--text-muted`). This is his decision against the
  letter of 1.4.11, recorded so it is not raised again. `--field-edge` is the field's
  own token, because the stat cells and rows that are not fields took another edge,
  `--border-soft` since v18.18.0 (below, "A surface inside a sheet"), and
  `--border-input` is left only as Dark's field edge. `mkInp` reads it, so `DateField` and `SearchField` do; so do
  `LayoutSettings`' two small inputs, the WhatsApp composer and the header's date pill.
  A new field built without `mkInp` takes it by hand. Focus stays the 2px
  `--focus-ring`, a long way from the edge. Dark keeps its rim, because its fill is
  what shows a field there.
  **The amber pair is a RECORDED EXEMPTION, not a pass**, and the 2026-10-31 scan
  did not change that: it raised white on amber (H1) and on yellow (M2), and Patryk
  kept both exactly as they are. Do not re-raise them. Confirmed sits at
  2.9:1 and pending at 1.8:1 with white ink, because both alternatives were
  tried and are worse — darkening the fills destroys the matched-intensity pair
  v17.0.0 engineered, and dark ink (shipped for exactly one commit) reads as
  DISABLED next to the white-inked seated and cancelled blocks, so a status
  change looked like a state change. `tests/contrast.test.js` marks them
  `role: "exempt"`, prints the number every run, and still fails if either drops
  below a recorded floor — **an accepted contrast is not a licence to keep
  going.** What made it defensible is that the one piece of *information* on a
  block, the start time, moved onto its own opaque `--tl-hour-pill` chip —
  the same pill the hour ruler uses — so it is legible on every fill instead of
  being tinted by it.
  **v17.9.0 found that claim was not being measured.** The registry entry
  measures `--tl-hour-pill` over the PAGE (4.73 light) — that is the *ruler's*
  pill. The block chip is the same token over a saturated block and, until
  v17.9.0, at `opacity: 0.8`: 3.72–4.62:1 across all ten status×theme cases,
  below AA in every one, while the file reported the token as passing. So the
  exemption's whole justification rested on a composite nothing measured — the
  v17.8.0 lesson recurring one level down. **A token's number is not the
  screen's number wherever that token is reused over something else.** The chip
  is now full-strength (5.15–6.10:1) and quieted by `FW.medium` instead, and the
  test reads the opacity back out of `TimelineView.jsx` rather than assuming it.
  **Opacity conflates QUIET with FAINT; weight separates them** — and the chip
  was only ever "too loud" relative to a NAME sitting at 1.86–2.97:1, so dimming
  it was levelling down to the illegible element rather than fixing it.
  **Since v19.1.0 no ink is faded with a fixed `opacity`, and a test says so.** The
  review of 2026-12-22 found two more by eye, a notice's count (3.5–4.3:1 in Light) and
  the waitlist's "#1" (4.39), and a sweep of every style object found four: the notices'
  arrow (2.6), a draft card's × (2.8), a sent file's size line (3.4 in both themes) and
  the request banner's line. All six are drawn at full strength, the "#1" in the muted
  ink. A refused control's fade is the exception (WCAG 1.4.3 leaves it out).
- **A blue WORD is `--accent-text`, never `--accent` (v19.1.0).** The accent is a fill, a
  rim and a ring. As text it was asked about once, on a card in Light, and passed; on the
  fullest day of the month today's number read 3.37:1 over the accent's own wash, and in
  Dark every blue word 2.2–3.8:1, on a quiet button ("copy → all", "+ Add tier") worst.
  `--accent-text` is the least step that reaches 4.5:1 on that fullest day, #0053ae in
  Light and #8fc7ff in Dark, so it clears every paler ground too. Today still stands out
  among the black numbers beside it (looked at on the tablet). The same test holds the
  token on all five grounds and fails a style that writes a word in `--accent`.
- **Increase Contrast is a third and fourth theme state (v18.3.0, A10).** iOS's
  Increase Contrast turns on `(prefers-contrast: more)`. It is the query that
  reaches the restaurant's phones: `prefers-reduced-transparency` did not match
  on iOS 26.5 (measured), and `forced-colors` is Windows only. One `@media`
  block after the dark tokens flips two things. **The glass goes opaque**:
  `--tl-card-bg`, `--bg-sheet`, and in dark `--tl-popup-bg` (light's is already
  opaque, and so is `--bg-sheet-mobile` in both since v18.18.0). Each value is that token's composite over
  `--bg-app`, so a surface keeps its colour and only stops showing what is
  behind it — the page header ghosted faintly through the iPhone booking sheet
  in dark. A change to the token does not carry its composite along:
  `tests/contrast.test.js` holds `--bg-sheet`'s since v18.14.0 raised the sheet
  to the phone's 0.98 in both themes, because at 0.72 an amber block behind a
  dialog tinted the form. A sheet that near-opaque has no use for a white rim,
  so a hairline inside one takes `--border-soft`. **The hairlines take the muted ink**: `--border-soft`,
  `--border-sheet`, `--tl-card-border` and `--field-edge` become `var(--text-muted)`, which is
  what "more contrast" asks of an edge. **Text does not change**: every ink
  already passes, and the setting asks for solid surfaces and visible edges,
  not a second palette. The dark rule comes second inside the block, so at
  equal specificity it wins for `[data-theme="dark"]`. `tests/contrast.test.js`
  measures `light-more` and `dark-more` as two more themes, where every
  fill/ink pair must be no worse than at rest. It also fails if the block
  names a token its base theme lacks (a typo would silently do nothing), or if
  an overridden glass token is still translucent.
- **A literal duplicate of a token is a token that cannot be fixed (v17.8.0).**
  TimelineView's Follow button held a hard-coded copy of `--app-btn-grey`'s
  value and was the one secondary button the contrast pass could not reach; the
  booking-form footer held two more, one of them a copy of
  `--app-success-solid` from *before* that same pass retuned it. Grep the token's
  VALUE, not just its name, when retuning one.
  **It then happened again in the commit that wrote this rule** (v17.8.0 review
  fix): the Optimizer button, eight lines below the Follow button, held the same
  `rgba(120,130,150,.55)` and stayed at 1.94:1; ReminderEditor's inactive
  Once/Weekly/weekday buttons held `…,0.45` and were left at **1.70:1**, the
  worst text contrast in the app *after* a pass whose whole subject was contrast.
  Writing the lesson into a comment beside one copy is not the same as running
  the grep. **Fixing one copy of a literal does not fix the literal** — when you
  retune a token, the very next command is a repo-wide search for its old value.
- **Two names for one concept is how a thing hides from its own audit
  (v17.8.0).** The inactive View button is `--app-btn-grey`, not `--btn-nav`, so
  a coverage check written around the `--btn-*` prefix walked straight past the
  control staff look at on every screen. When writing a check that enumerates
  tokens by prefix, enumerate what is actually THERE and diff it.
  A **third** family then hid from the same check: the timeline's own
  `--tl-*-pill` / `--tl-*-badge` fills, one of which (`--tl-now-pill`) was below
  the bar in dark. The one that matters is `--tl-hour-pill` — the amber blocks
  are a *recorded exemption* on the grounds that the start time moved onto that
  pill, so the exemption's entire justification was resting on a fill nothing
  measured. It passed, at 4.73:1, **by luck**. When a check's verdict becomes an
  argument for accepting something else, everything that argument leans on has
  to be inside the check.

  **Corollary for pill-shaped controls (v17.8.0): `--r-pill` clamps to half the SHORTER side, so only a SQUARE box is a circle.** An icon button sized by `minHeight` + horizontal padding is ~30×40 and renders as a vertical egg — which is what the three Split-View tools were, one row above the perfectly round 34×34 🔍/⚙ pair. A single-glyph button gets explicit equal `width`/`height` and `padding: 0` (and `min-*` is not enough — a flex row will stretch it back).
- Reusable JSX atoms in `src/components/atoms.jsx`: `Overlay`, `Fld`, `Section`, `TBadge`, `Toggle`, `mkInp`, `mkBtn`.
- New UI composes from atoms, not redefining them. Add new atoms there if needed.
- **`mkBtn` already sets `boxShadow`, so `Object.assign`-ing another one REPLACES it** — a
  property, not a shadow list. `ViewSwitcher`'s split-pane marker silently stripped
  the button's `--shadow-btn` this way (v17.8.0 review fix); the fix is one
  comma-separated value, `"inset 0 -3px 0 …, var(--shadow-btn)"`. Same trap for
  any property `mkBtn`/`mkInp` already own.
- **The quiet button (v18.14.0, Patryk): one look for everything that does not
  commit.** Every secondary grey was a solid pill with white words and a shadow, so
  Re-check, Edit templates, Back and a day arrow spoke as loudly as Save. They are
  one recipe now, across the whole app: the field's pale fill (`BTN.quiet`,
  `--btn-quiet`, an alias of `--bg-input`), the field's edge (`--field-edge`),
  `--text-secondary` words, no shadow, at the same size. **The fill decides, in one
  place:** `quietLook(background)` is read by `mkBtn` and `mkSolidBtn`, so
  `cond ? blue : BTN.quiet` carries its ink, edge and shadow with the fill, and a
  button that names no fill is quiet. Two things follow. A fill goes INSIDE the call:
  `{ ...mkBtn(), background: x }` keeps the quiet ink, which is how Log in read grey
  on blue for one commit. And `boxShadow` in `extra` hands the shadow back.
  `--btn-clear`, `--btn-reset`, `--btn-nav`, `--btn-dismiss`, `--btn-default` and the
  two slates are gone, because they were five names for this one job. A quiet button
  flips with its theme, so it may sit on anything: `tests/contrast.test.js` measures
  its words on the seven surfaces it sits on, in both themes. The header's gear and
  search went last, and are `CHROME_BTN` in `App.jsx`: their own grey disc was the
  heaviest thing beside Follow, − and +, for the two least urgent controls there.
  **The split menu's two steps are both quiet (v18.16.0, Patryk):** step 2 was accent
  blue from v17.5.0 and the sweep only replaced greys. Two equal choices are not a
  primary action.
  **What he kept solid:** Following (dark) and Optimiser ON (green), beside their
  quiet idle states; Undo, solid blue; the grey title pills; Completed on a button;
  Send, the moment it can send. Going between the two is one change, in and out:
  `.mgt-hover-scale, .mgt-press` also ease `color` and `border-color`, so a flip
  never snaps its words or its edge under a fill that is still moving.
- **`mkInp` / `mkBtn` return *style objects*** (not JSX) — usage is `<input style={mkInp()}>` /
  `<button style={mkBtn({...})}>`. (Note: the sibling Scheduling app's equivalents return JSX;
  Bookings differs. Don't assume a `className`/prop passthrough — it isn't there.)
- Prefer the **`Toggle` atom** (`Toggle({ on, onClick, label })`) over `<input type="checkbox">` for
  booleans (native checkbox is fine only for multi-select grids / native forms).
  **`label` is required** and has no default — it is the switch's accessible
  name, the build fails without it, and the accessibility section below says
  what to put in it (and what a `.map` must put in it instead).

---

## UI / style rules

- Translucent / glass, iOS-inspired surfaces; rounded corners; the shared accent (`--accent`).
- **`--bg-app` is ONE flat tint per theme (v17.9.0), not a gradient.** It was six
  near-identical desaturated blues spanning a MEASURED 3.86 L\* in light and 4.00
  in dark — at the edge of visibility across a viewport, so the app paid six
  stops for something nobody could see. The shipped value is the mean of the six
  it replaced, which is why the change is invisible and the diff is a deletion.
  A 2-stop candidate at ~8 L\* was built and compared side by side in the real
  app (three live iframes, one parameter apart — the surfaces are translucent
  glass, so the backdrop tints every card and a swatch comparison answers a
  different question); Patryk chose flat. **If a gradient is ever wanted here
  again, ~8 L\* is the bar.** A backdrop either commits to being seen or commits
  to being a surface.
- **One app font (v16.0.0):** the stack lives in `src/index.css` as `--font-app` (body sets it; App.jsx/LoginScreen wrappers read the token). `input, textarea, select, button { font-family: inherit }` is load-bearing — form controls do NOT inherit font per the CSS spec (the Notes textarea used to render monospace). Never re-introduce an inline font-family literal; the only deliberate exception is the `Kbd` keycap atom (monospace).
- **A modal title is a flat label (v18.2.0).** `ModalTitle` wore
  `--shadow-btn` and the solid buttons' white rim — a button's dress, in a
  button's colour, above a form of buttons — so "New booking" read as something
  to press (the design critique). Both are gone from the atom, for all seven
  titles; the colour stays, because it is information (it matches the button
  that opened the modal).
- **A minus is U+2212, never a hyphen (v18.2.0).** The booking form's and the
  walk-in form's steppers and the timeline's zoom drew "−" as `-`, 7.7px wide
  against the "+" beside it at 10.7px in the app font at 17px — the pair looked
  mismatched (the design critique). U+2212 measures 10.7px, the same as "+".
  Settings and LayoutSettings already used it; `tests/a11y.test.js` now refuses
  a button whose whole content is a hyphen. **And a − or + is named for what it steps
  (phase 56, A-1)**: "Decrease Daily cutoff", "Increase Tier 2: stay for".
  Settings' two stepper components, the floor-plan editor's and the Customers
  tab's Regulars stepper announced the glyph alone — all 66 on the General
  tab, with two names between them. A stepper repeated per row carries the row
  (`who`); `tests/a11y.test.js` refuses a − or + button without an aria-label
  in any component.
- **Red means destructive, and only that (v18.2.0).** `--btn-dismiss` was the
  delete red, so "Dismiss" on the reshuffle suggestion and every banner row's ✕
  looked like Delete and Cancel beside them. It is now an ALIAS of
  `--app-btn-slate`, the dialog secondary ("Back") — one change,
  every dismiss in the app. Its other side was `BTN.cancel`, a red named for
  cancelling a BOOKING that kept being reached for as a dialog's "go back"; it
  had no users after phase 41 and phase 59 removed it. A dialog's go-back was
  `--app-btn-slate` (`confirmKitchen`'s "Back"). **Phase 36 did the same for `--btn-clear`**
  (the critique's X5): "Clear" empties a table selection — the booking form's,
  the walk-in form's, table assignment's, the preferred tables' — and was the
  delete red too. **Phase 78 did it for `--btn-reset`**, the booking and walk-in
  forms' duration "Reset", which puts the length back to the party's default.
  **v18.14.0 took the tokens away and kept the rule:** all of these are the quiet
  button now, so a thing that is not a deletion has no red to reach for.
- **A destructive button is ONE solid red, at rest and armed (v18.2.0 phase 62,
  Patryk).** Everything that deletes, removes, voids, unblocks or clears is
  `mkDangerBtn` (atoms): solid `--app-danger-solid` with the solid rim, on
  mkBtn's geometry; arming a two-tap confirm changes the LABEL ("Confirm —
  remove") and nothing else, not the colour and not the size under the finger.
  **For half a second after arming, a second tap does nothing (v18.14.0, Patryk):**
  the button stays put so the second tap can find it, which is exactly what let a
  double tap through both, on every armed button. `armSettled` (`lib/arm-guard.js`)
  is the one clock, and `tests/arm-guard.test.js` fails a two-tap button that does
  not ask it. **A confirm dialog's action takes the same half second from the
  moment the dialog is on top**, because it opens where the finger may still be
  (`CONFIRM_MODALS`). A row of a menu is the exception (v18.14.0, Patryk): Delete on the conversation
  menu is red words on the menu's surface, and the solid red is the confirm's.
  **A Delete or a Remove carries `TrashIcon` before its word**; Void voucher,
  Unblock and Clear this range do not, because they are not deletions of a
  thing. A confirm dialog's red button is `mkDangerConfirm`, the same red on
  `mkSolidBtn`'s geometry beside the dialog's 44px Back. Before, one job had
  three looks and four reds: phases 27, 28 and 41 had made a row's delete the
  danger TINT until armed (thirteen solid table ×s had been the loudest thing
  in Layout), the booking form, Customers, the Activity log, Vouchers and the
  floor plan kept the translucent `--btn-del`, the dialogs were split between
  `--app-danger-solid` and `BTN.del`, and the inbox had its own
  `--wa-btn-cancel` (removed). Patryk saw the options drawn by the real atoms in
  both themes and chose solid. **The editors' small icon-only × removers are the
  exception and stay quiet**: ONE look, atoms' `mkRemoveX` (phase 63) — Layout's
  table, group, combo and rule ×s, a duration tier's × and the reminder
  editor's remove-time ×, each NAMED for the item it removes ("Remove Tier 2",
  "Remove time 2"). An armed tier × becomes "Confirm — remove" in the red, in a
  slot reserving that width (`TIER_ARMED_W`). **Never a danger
  border on the tint**: tint + a border in the hue + text in a third shade is
  the banned shape below; phase 27 shipped it and phase 28 took it off. The
  sentence saying what the second tap does sits UNDER the button, never above
  it or in front of it (Customers had it in front, in the same wrapping row,
  until phase 62). **A row whose buttons sit beside its text gives the text a
  flex BASIS**, or on a phone the buttons take their width out of the text
  instead of wrapping under it, and the armed label is usually the widest
  state, so that is when it bites (measured on the waitlist: 67px of text
  beside "Confirm — remove"). **And its button group reserves the ARMED width**
  (phase 51): a basis alone wraps the line on the group's CURRENT width, so
  wherever the resting group fits beside the text and the armed one does not,
  the first tap moves the button a line down and the second misses it,
  measured on a 430px phone at 27px. Reserved (`minWidth` + `flex-end`), the
  row wraps alike in both states and arming grows the button leftwards into
  space that was already empty, so nothing moves. The reserve is the armed
  width measured and rounded up (`ACTIONS_W` 227, `RULE_ACTIONS_W` 202 since
  the trash mark joined the label); below it the window reopens, and every
  pixel above it comes out of the text. **Where the armed label is the SHORTER
  one, the button keeps its resting width** (Customers' `DELETE_W`, phase 62):
  right-aligned, it otherwise shrank from its left edge (209 → 154px) and a
  first tap there missed on the second. **Any control whose width changes does the same
  (v18.14.0, Patryk):** Follow keeps "Following"'s width (`FOLLOW_W`), a template's
  buttons reserve the armed one, and the duration Reset has a slot on the field's label
  line, because the stepper row cannot hold it: it wrapped "End:" and moved the form's
  columns.
- **Who asked decides which side the solid sits on (v18.14.0, Patryk).** A confirm that
  follows your own press of Delete, Cancel booking or Archive keeps `Back` on the left
  and the action on the right, because the right-hand button is what you came for. The
  "Unsaved changes" confirm follows no such press: you tapped Back, ✕ or outside the
  sheet, perhaps by mistake. So there the way back takes the right, in solid blue where
  the thumb goes for Save, and Discard the left in its solid red, and Enter and Escape
  both keep editing. Its title names the situation rather than proposing the loss, and
  its second sentence says what the loss costs. Measured before: Escape then Enter wiped
  a walk-in, and the quiet button (Correction 5) was the faintest thing beside the red.
  The "Couldn't save" banner follows the same rule: nobody asked to lose that change
  either, so Retry takes the right and Discard the left, in two taps ("Confirm —
  discard"), in a slot reserving the armed width (`PARKED_ARMED_W`). It keeps its slate,
  because a red there would read as cancelling the booking.
- **A surface that carries data is OPAQUE (v18.2.0, X2).** The Week / Month
  cells were `--bg-input` (half-transparent) over a translucent sheet, so the
  page behind the modal showed through and the timeline's orange blocks
  tinted some days amber — colour that reads as data and is not. They are
  `--bg-cal-cell` now, the solid colour a cell had over a plain page. Glass is
  for chrome; anything whose colour MEANS something sits on a solid fill. The
  busyness shading got the key it never had, drawn from the same `HEAT` scale.
- **A surface inside a sheet takes `--border-soft` as its edge, never the white rim
  (v18.18.0, commit 19, Patryk).** `--border-input` is a 40% white line, and
  v18.14.0 raised the desktop card to 98% white. From 600px up the Week rows, the
  Month grid, the Stats tiles and the key then measured 1.01:1 against the card,
  edge 1.00:1, so a Mac or the tablet showed none of them, while the phone's grey
  sheet (1.09:1) kept them: the same screen read differently by width alone. Six
  files drew the rim; all take `--border-soft` now, the edge every `Section` on
  that card already had. Measured edge against what is around it, before → after:
  More's cells 1.00 → 1.30 on the card and 1.10 → 1.19 on the phone; the Summary's
  shift totals and notes rows 1.04 → 1.25; Plan's popover rows 1.09 → 1.17;
  Customers' tiles and the floor plan inspector 1.03 → 1.26 (the standing-booking
  rows share their fill and Section; DEV had none to draw). Dark barely moves (12%
  white to 10%). `tests/contrast.test.js` fails a component that draws
  `--border-input`; the token stays because Dark's `--field-edge` is it.
- **The phone's sheet is solid (v18.18.0, commit 19, Patryk).** `--bg-sheet-mobile`
  was 0.98 with no blur, so the page ghosted through on an iPhone: the Summary's
  "Afternoon" and the header's view switcher behind More (1.04:1, and visible on a
  flat sheet). It is now the colour 0.98 drew over `--bg-app` (#f0f3f8, #1c1c1e),
  so the sheet's colour does not move, and Increase Contrast, which had those
  values already, no longer names it. `MOBILE_BAR` shares the token and is solid
  with it. The desktop card stays at 0.98 under its scrim and blur, where nothing
  legible comes through.
- **A Cancel is never red.** Layout's rename and add-table Cancel shared the
  remove button's red × (`X_BTN`); it is the stepper's neutral now (`CANCEL_X`).
- **A paused item fades its TEXT, never its controls (v18.2.0, S5).** A paused
  reminder drew its whole card at 55%, so Edit and Delete looked disabled while
  both worked; now the words fade and an outline "Paused" tag says the state.
  **Phase 55 (L-3) made it ONE look**: standing bookings, one tab over, faded
  the name alone (to 0.5) and appended "· paused" to the schedule — the
  sentence above once cited them as the precedent. Both lines now fade to
  `PAUSED_FADE` (0.55, atoms) and carry the same tag.
- **A selected SEGMENT is lifted, not filled (v18.2.0).** The header's
  Timeline/List/Plan were three solid pills with the active one solid accent —
  the same blue as "+ New" beside them, so "where I am" and "what I can do"
  read as one thing (the design critique). They are now one segmented control
  in Settings' TabBar treatment: a `--bg-tabbar` track, the chosen segment a
  `--bg-tab-active` pill with `--shadow-btn`, shared as STYLE through atoms'
  `SEG_TRACK` / `segStyle` (the two cannot share behaviour — the switcher
  carries the split-view gestures). **The rule: the solid accent in the header
  is reserved for the primary ACTION ("+ New"); a selection is shown by lift.**
  The chosen segment's ink is `--text-primary`, not `--accent`: registering the
  pair for the first time measured the accent at 4.02:1 light and 2.25:1 dark,
  under a small bold label's 4.5:1, and that had been Settings' tab bar since
  v16.2.0. The lift, the weight and the shadow say "chosen"; the colour does
  not have to. The track's hairline is an inset shadow so the control stands
  exactly `H.control` tall beside the header's buttons.
  **v18.2.0 phase 35: it is the ONE segmented look** — the Week / Month / Stats
  toggle was a third, the chosen mode in solid accent, and it and Settings'
  tabs now also carry `aria-pressed`, so which one is on is said and not
  only drawn (the design critique's X3 and S3). **Phase 71 (S9)** made Layout
  → Tables' zone its fourth user, Indoor · Outdoor per table: it was one grey
  chip that flipped on a tap and read as a label.
- **Every Settings tab is in view (v18.2.0, the design critique's S1).** The
  tab bar was one row that scrolled sideways with its scrollbar hidden, so on
  the tablet three of nine tabs, and on a phone five, were out of sight with
  nothing saying so. On a tablet the Settings card is 800px (`SETTINGS_CARD_W`,
  `Overlay`'s `maxWidth`) and the nine sit on one row. Where one row does not
  fit, the tabs become a BALANCED grid: the fewest rows whose equal cells hold
  the widest label (`tabColumns`), so 3 × 3 on a phone (Patryk's choice) and
  5 + 4 in a narrow window, never a lonely last tab stretched across the bar.
  Measured from the labels in the platform's font, not by breakpoint. A grid is
  rounded rectangles in a rounded rectangle, `R.inset` inside `R.card` with the
  4px padding between, so the corners are concentric; pills stay for one row.
- **Windows hang from a fixed top, with their title pinned (v19.1.0, Patryk).** A
  centred card that changes height moves its TOP: Settings' tab bar sat at 120, 205,
  120, 120, 186 and 280px for six tabs in a row, so after one click the next tab had
  moved from under the finger (v18.2.0, S2, which hung Settings, then More). Since
  v19.1.0 every window does it, through one prop: **`Overlay`'s `header` is the title
  and the controls that belong to it, pinned above the part that scrolls, and having
  one is what hangs the card** at 5dvh, where a centred card already sits at its 90dvh
  ceiling. Only the bottom edge follows the content. Measured, every window at one
  line: 51px at 1366×1024, 25px at 998×507, whatever its height.
  - **What is pinned is the title AND its controls**: Settings' tabs, More's Week /
    Month / Stats and the period, Find a booking's search box, Assign's Selected line.
    A plain form pins its title.
  - **A small question has no header and stays centred**, over what it asks about:
    Unsaved changes, Cancel booking?, the seat note. **So does Booking history**
    (Patryk): it was hung with the rest for one commit and read as stuck to the top
    of the screen, being short and only for reading. **And the block table window**
    (Patryk), short too. `tests/window-header.test.js` holds the list. The inbox and the photo viewer keep a layout of their own.
  - The phone's sheet is full-screen, so its top never moved; its header pins too.
  - A hairline under it, the footer's own, so what scrolls is seen to go under.
  - More's `AutoHeight` takes Settings' `watch`, because every mode switch and month
    step replaces the body.
- **Every Settings tab is drawn on the same cards (v18.2.0, S8).** Shortcuts
  was the one tab on the bare sheet, with blue uppercase headings of its own;
  its sections are `Section` cards now, titled in the Collapsible header's type
  (14px, semibold, primary ink). And **a cheat sheet lists a key only where
  the key works**, through the gate the key handler itself checks: the
  simulator's X only in the sandbox, the inbox's keys only with the WhatsApp
  module on.
- **On a phone, the create actions live in a bottom bar (v18.2.0).** Walk-in
  and "+ New" wrapped onto a second header row of their own, and the header and
  date row took ~455 of an 812px screen before the grid began. Below 600px they
  are `MOBILE_BAR` (App.jsx): fixed to the bottom, two equal thumb-width
  buttons, the OPAQUE `--bg-sheet-mobile` (solid since v18.18.0, 0.98 before it;
  `--bg-sheet`, at 0.72 until v18.14.0, let a timeline row show through) with a hairline and `--shadow-soft`, NO blur (the
  ≤4 budget), z 100 — over the page and the toasts, under every modal. A spacer
  of the same height ends `<main>` so the last row is never under it.
- **The Summary sits beside the date controls only on one line (v18.2.0).** The
  controls are centred on the 58px collapsed card beside them (`DATE_CTRL_DROP`,
  9px). That centring applies only while the Summary is MEASURED on their line
  (`useSharesLine`). Its basis is its own one-line width, so where it cannot
  fit beside them on one line it takes its own full-width line underneath: 12px
  under the header, 8px under the controls. The old 360px basis gave two wrong
  states: from 600 to ~680px the Summary wrapped while the controls still
  dropped, 1px into its card (Patryk's screenshot); from ~680 to ~1000px it
  stayed beside them as a half-empty two-line card with the controls 22px off
  centre.
  **The card's headline takes its content as its basis** (phase 24). It was
  200px over ~138px of text, so the slot (which measures content) and the
  card's own row (which broke on the basis) disagreed from about 784 to 846px,
  and the two-line card came back there.
  **Its opened body is a row of its own (v18.14.0, L5).** It used to open inside
  the slot, so the lid's row grew to the body's height and the space under the
  date controls stood empty, and the controls hopped up 9px to meet it. The body
  now portals into a slot under the date row, full width: the lid and the
  controls hold still, the empty area is gone, and Print and More stay reachable
  on the tablet. Patryk's default accepted with the plan, and the cost is honest:
  open, the Summary reads as two pieces, and the same content takes about 22px
  more height at 998 × 507 than the one tall card did.
- **The view switcher keeps its own place in the header (v18.2.0 phase 64).**
  Phase 23 measured the Summary card's left edge and glided Timeline / List /
  Plan sideways to stand over it whenever the Summary's width changed (the
  Today and waitlist pills, the date's own width). Patryk tried it in use and
  took it out: a control that slides sideways because something else changed
  width does not look good in practice. `useAlignLeft` is deleted; the lesson
  its measurement taught (a ResizeObserver reading in a hidden pane) stays in
  the measurement-traps skill.
- **What a decision is about never truncates (v18.2.0, W1).** The WhatsApp
  draft bar on a phone read "2 pax · 202…": its details were `flex: 1;
  min-width: 0` beside the confidence chip, Accept and Dismiss, so the
  controls kept their width and the date and time went into the ellipsis —
  staff were asked to accept what they could not see. The details now take
  their own content's width and do not shrink, and the controls, as ONE group,
  wrap to a second line instead. Rule: in a row of "the thing + what you can
  do to it", the thing keeps its width and the controls move.
- **A control kept to a row's right edge carries its own `marginLeft: auto`
  (v18.2.0 phase 53, V-4)** — never a `flex: 1` spacer in front of it. The
  spacer's basis is zero, so in a row that wraps it stays on the first line
  whenever that line has room for it, and the control starts the next line at
  the LEFT: the voucher suggestion put Attach at the left on a 375px phone and
  at the right on a 320px one. An auto margin travels with the control.
  `tests/voucher-picker.test.js` refuses the spacer in every component.
- **A control's meaning is on the control, not in its tooltip (v18.2.0, W3).**
  A `title` is an accessible name of last resort and a hover tooltip, and the
  restaurant's tablets never hover. The inbox's Re-check, Edit templates and
  Simulator were icon-only; each now carries its word beside the mark (the
  shape Archive already had), and the title stays as the longer description.
  Since the v18.16.0 follow-up the last two are rows of the WHATSAPP mark's
  menu, word and mark as a menu row draws them.
  A bare ✕ for Close and a bare ⋯ for More are the exceptions: everybody reads
  them, and Re-check keeps its word on the ⋯ menu's row (v18.14.0).
- **Every control carries a hover description (v18.18.0, Patryk).** A mouse
  resting on a button, field, switch, link or chip is told what it does, in the
  browser's own tooltip: the `title` attribute, or `description` on an atom that
  draws the control (`Toggle`, the steppers, `TimeChip`, `SearchField`,
  `DateField`, `CountryPicker`, whose pill reads differently at each of its
  three callers, and `TagChips`, whose `description` is a function of the tag's
  label because a chip means something else at each of its four). Mouse only, so the tablets and phones never see it, and the rule
  above still holds: the meaning is on the control, and the tooltip says more.
  `check:style` Rule 14 fails a control without one. How a description reads:
  - **What happens, starting with a verb, on one line, with no full stop**:
    "Save the booking and close the form".
  - **It says more than the visible words, never only those.** For a field, it
    says what goes in it ("Guest's phone number, with the country code").
  - **It names the item where several controls share a word**: "Move 9 up in
    Prefer", not "Move up".
  - **It never states the control's state.** `aria-pressed` and `aria-checked`
    say that, and a tooltip reading "On" is wrong half the time.
  - **A key comes last, from the shortcut table**: `"Open the WhatsApp inbox" +
    keyHint("inbox")` reads "Open the WhatsApp inbox (I)". Never type the key:
    Rule 14 fails "(I)" written by hand, because the table can move it.
  - **A stepper's description is what it steps**, and its buttons read
    "Decrease …" and "Increase …" of it ("Increase the seats at table 3, one at
    a time").
  - **On SVG** the attribute does nothing; the element takes a `<title>` child,
    first inside it.

  A `title` is also the accessible DESCRIPTION, and the NAME of a control that
  has no text and no `aria-label`: there Label in Name still applies, so the
  description starts with the word the control is known by.
- **A day is written ONE way: "Thu 24.09" (v18.2.0, C1).** Weekday, day and
  month, and the year only when it is not this year: "Fri 15.01.2027". It is
  `formatDay` in `lib/day.js`, and nothing else writes a date on screen. The
  critique found seven shapes and no rule: ISO "2026-09-24" in Customers,
  Vouchers, Find a booking, the draft card, the block modal, a waitlist's
  title and a reminder; "24.09" in the Activity log; "Sep 21 – 27, 2026" in the
  Week view; "24 Sept 2026" in a booking's history; and two home-made
  "Fri 18/09" and "24/09" in the voucher-carry wording. The date field is what
  staff read every shift, so its shape won. The weekday leads because staff
  think in service days. Two exceptions, each an option of `formatDay` and
  nothing else: **no weekday** where one would be noise or is already there
  (a voucher's dates, which say when it is valid; the Week view's range, whose
  ends are always Monday and Sunday; the Day sheet, which prints the long
  weekday beside it), and **the year always** on the printed Day sheet, which
  gets filed. **Stored text keeps ISO**: a history entry or an Activity log
  line is a record, so it is never re-written; `formatDaysIn` writes its dates
  the house way on the way to the screen, the Activity log's search matches
  what it shows, and the CSV export stays ISO because a spreadsheet sorts it.
  So does a file's NAME, so a folder sorts by day: `mgt-backup-…`, `mgt-activity-…`
  and, since phase 65, the printed Day sheet's `mgt-day-sheet-YYYY-MM-DD`.
  Two things stay as they are: the native date input (the browser draws it)
  and the day announcement, "Thursday 24 September", which a screen reader
  says aloud. **A column of dates is as wide as its widest date** (`showsYear`
  decides the year): 68px, or 104 when a date prints its year, in Find a
  booking and Customers, and 54 or 84 in the Activity log. So a year never
  pushes one row's times out of line. **The weekday and the day are joined by a
  NO-BREAK space** (U+00A0, phase 54, C-5), as money's amount and symbol are
  (below), and so are a size's number and word (`guestsLabel`, "4 guests"): a
  wrapping line never ends on "Thu" or on "4". **Since phase 77 every count on
  screen is joined the same way**, through `countLabel(n, one, many)`
  (booking-logic.js, which `guestsLabel` now calls): "2 bookings", "20 min late",
  "3 visits", "12 months". A count typed as `n + " word"` fails
  `tests/count-label.test.js`, except the listed records: a booking's stored
  history and a stored activity entry keep the plain space they were written
  with. Nothing stores it — records keep
  ISO — but anything that SEARCHES the text as shown must fold it to a plain
  space, or a typed "Thu 24.09" finds nothing (the Activity log's search does).
- **Money is written ONE way: "20 €" (v18.2.0, C3).** The amount, a NO-BREAK
  space (U+00A0, phase 45 — on a phone the redeem prompt broke "20" and "€ left
  on it." onto two lines), then
  the restaurant's currency symbol (`settings/general.currency`), through
  `money()` in `lib/vouchers.js`, which also rounds to the cent. The List
  card's deposit flag, its timeline block's title and the printed Day sheet
  read "€20" while Vouchers beside them read "80 € left", and seven more sites
  typed the right shape by hand without the rounding: a 20 € voucher with 12.30
  used left `7.699999999999999`, and the redeem prompt printed it. A field's
  label keeps the bare unit, "Deposit (€)".
- **A phone is written ONE way: "+34 612345678" (v18.2.0 phase 50, C-4).** The
  country's calling code, one space, the digits, through `formatPhone` in
  `lib/customers.js`, which finds the code in the country picker's own table
  (`dialOf`). Round 3 found two shapes, one of them wrong: the List card and the
  printed Day sheet printed the stored text as typed ("+34 612 345 678",
  "+44 33 6 12 34 56 78" and "+34655443322" on one screen), and everything else
  split after two digits whatever the code, so "+1 212 555 0123" read
  "+12 125550123", a country that is not the guest's. The digits are not
  grouped: groupings differ by country and the app has no table of them, and a
  made-up grouping is the same defect as a made-up split. A code the table does
  not know is shown whole. The stored string keeps what was typed; the phone
  field is how a number is typed, this is how one is read.
- **A table the layout does not have is DASHED, never a real pill (v18.2.0
  phase 69).** `TBadge`'s `missing` state: no zone fill, a 1px dashed border and
  the id in `--text-secondary`, named "Table 9, not in the layout". Dashes are
  this app's word for "not really there" (the Unplaced mark, a resetting
  table), and before this the List card gave such an id the outdoor teal of
  any table it did not know, while the Unplaced row and the strip called it
  missing. The card asks the SAME rule they read (App's `missingTables`, from
  `unplacedItems`).
- **A List card is a table row: every badge and button keeps its column
  (v18.2.0).** Each width that varied from card to card takes a fixed one, the
  way Settings → Vouchers' Copy column does (`CODE_COL`): the status badge's
  cell 98 (the widest badge), the next-step button 116 (the widest label), the
  flags a 104 basis (the widest chip). So the size ring, the status, the first
  flag, Assign, the next step and ⋯ land at one x on every card. Two rules came
  with it. An OPTIONAL control goes at the far end of a right-anchored group
  (No show left of Assign), so it moves nothing when it appears. A thicker
  border is paid for out of the padding, never out of the content's x.
  Measured before at 668px: the badge at x 175 · 185 · 194, Assign at 359 ·
  384. After: one value each, at 375, 668 and 1024px.
  **The name column is the one exception, sized to the DAY (phase 18).** It
  was fixed at 180px too, and under three short names that read as a gap
  "too big" before the status (Patryk's screenshot). It is now the widest of
  the day's names, capped at 180 (a longer name wraps inside it, never
  clipped), so the columns still line up within a day and move between days.
  Patryk chose that over a narrower fixed column and over no column. The order
  is **name → covers (the size ring) → status → flags**: the party size is read
  with the name. The flags sit INSIDE the covers + status box, not beside it:
  as a third item on the row, a card's flags could wrap alone to the next
  line on a phone and leave the name to take that line's slack, which moved
  that card's covers 14px (x 222 against 208, measured).
- Every modal uses the **`Overlay` atom** (owns blur + mobile-sheet / desktop-card branching).
- **Popovers/dialogs use the opaque sheet token**, not the translucent card token (a card token at ~0.45 opacity reads see-through for a dialog).
- ≤4 simultaneous `backdrop-filter: blur()` (see perf gotcha above). **The view cards spend none (v18.3.0):** Timeline's and Plan's card sit over the flat `--bg-app`, where a blur changes at most 1/255 (measured, both themes), so they are unblurred. The worst stack is then Split View + booking form + discard confirm, at 4: two modals, a scrim and a card each. It was 6. **A modal opened over another modal makes the one under it `covered` (v19.0.3)**: its scrim and card stop blurring, since the one above blurs everything under it. The booking form under Settings (its "+ N earlier") is the case, so Settings and whatever it opens over itself still keep to 4.
- **Keyboard focus is a designed state (v17.8.0).** One `:focus-visible` rule in
  `src/index.css` + a `--focus-ring` token per theme. Before this the app had NO
  focus rule at all and a focused button computed `outline: none` — in the one
  app here that is explicitly keyboard-driven. **`outline-offset: 2px` is what
  makes a single colour enough**: the ring lands on the page background instead
  of the control's own fill, so it never has to survive being drawn over a
  saturated accent pill. Don't add an inner hairline for that case — mkBtn's and
  mkInp's inline `boxShadow` beats a stylesheet `box-shadow` on most controls, so
  it would apply inconsistently or not at all (tried and removed). The offset
  needs 2px of room: a control flush inside an `overflow:hidden` scroller has its
  ring clipped, the same trap as the hover-lift and fixed by the same
  `padding-inline` gutters. **Nothing else in the app may wear a plain outline** —
  `ViewSwitcher`'s split-pane marker was `outline: 2px solid white` and became
  indistinguishable from focus the moment a real ring existed; it is an inset
  underline now. **A control whose pill is a WRAPPER takes the ring on the
  wrapper (v18.0.0 session 7).** `DateField` draws its pill on a `<div>` around a
  transparent native date input, so the weekday can sit inside the field. Left
  alone, the input would wear this ring as a rectangle INSIDE the pill; so
  `.mgt-datefield` hides the input's ring and draws the same one — same token, same
  2px offset — on the wrapper through `:has(input:focus-visible)`. Both halves or
  neither: hiding one ring without drawing the other leaves no focus signal at
  all, which is why the second selector is a stylesheet critical selector.
  Measured live: input `outline: none`, wrapper `solid 2px` offset `2px`.
  Both rules sit inside `@supports selector(:has(*))` (/code-review), so a
  browser without `:has()` keeps the input's own ring instead of losing both.

- **A status button carries its OWN mark, from ONE source (v17.10.0).** Every
  button that moves a booking to another status used to be prefixed with the
  same `ChevronRightIcon` — ">Confirmed", ">Seated", ">Completed" — which marks
  "there is more this way", not what the button does; four buttons in a row, one
  glyph, no information. Worse, the quick-status popup (the one reached on the
  timeline and the floor plan, i.e. **during service**) carried no marks at all,
  so the same five decisions looked different in three places. `StatusIcon`
  (`Icons.jsx`) is now the single source all three read — the List card, the edit
  form's Status row, the popup. v17.11.0 added the timeline block's rail and
  v17.15.7 the **floor-plan table**, which closes the last surface where a
  status was colour and nothing else. That one took four versions longer than
  the timeline's for no better reason than that a table is smaller than a
  block, and it was the worse of the two: a block at least carries the guest's
  name, a table carries a table id. **The plan's mark also had to learn a rule
  the flat surfaces never needed — on a rotated SVG glyph, only the CENTRE
  COLUMN is rotation-invariant.** `TableGlyph` counter-rotates its label group
  so children stay upright, but a child is drawn translated and NOT rotated, so
  a mark offset to a corner lands on a different edge of the shape at every
  table rotation. Anything counter-rotated to stay readable must also be
  centred; that is why the id pill has always sat there, and the mark now sits
  directly under it. **It is exported as a COMPONENT, not as the bare
  map**: a plain const export from that file breaks Fast Refresh
  (`react-refresh/only-export-components` is a lint ERROR and CI gates on zero),
  and a call site should ask for "the mark for this status" rather than hold a
  table it can index wrongly. Adding a status means adding a row there, nowhere
  else. Four of the six marks were already drawn — `CheckIcon`, `CloseIcon`,
  `WaitIcon` (the hourglass already means waiting, which is what
  awaiting-confirmation is) and `NoShowIcon`; only **seated** and **completed**
  needed new shapes. Sizing: `IC.control`, not `IC.inline` — these are marks ON
  a control, and `Assign` sat in the same List row at `IC.control` already.
- **A free floor-plan table can say how long it stays free (v18.2.0 phase 21,
  Settings → App → Table availability, per person, on by default).** "until
  19:30" sits in the status mark's place — the centre column under the id,
  which a free table leaves empty and rotation cannot move — at the
  freeing-soon pill's 10-unit size, in `--text-secondary` on the free fill
  (`--bg-card`). Nothing is drawn when the table is free to closing. When the
  window is shorter than a default-size walk-in's visit plus the turnaround —
  the walk-in form's "busy" — the label takes `--warn-text` and the rim goes
  DASHED in the same ink (`6 4`). Resetting was already a dashed rim, muted and
  `4 3`, so the two dashed states differ by colour AND by the label, never by
  colour alone. Both pairs are registered in `tests/contrast.test.js`. The
  label mounts with the scrub like the mark, with no transition, for the
  mark's reason.
- **A control's LABEL is not selectable text (v17.10.1).** One rule in
  `src/index.css` — `button, [role="button"] { user-select: none;
  -webkit-touch-callout: none }` — because a long-press is TWO gestures at once:
  ours, and the OS starting a text selection. The quick-status popup opens under
  the finger that is still pressed, so on Android the selection landed on its own
  buttons (Copy / Share / DeepL across "Cancelled"). Both properties are set
  although only Android showed it: `user-select` is what Chrome reads,
  `-webkit-touch-callout` is Safari's, and neither platform should differ here.
  **Scoped to controls, never to a container** — inputs, textareas and divs keep
  selection, and `ListView`'s card is a `<div>` whose phone number staff select
  and copy to ring a party (the reason v17.10.0 taught that card's click handler
  to stand down mid-selection). Two testing traps, both of which produced a
  falsely clean result first time: a hold past **800ms** is the drag-arm handoff
  and dismisses the popup *by design*, so probe at ~600ms and sample state
  *during* the press; and block coordinates move on reload, so derive them from
  `getBoundingClientRect()` rather than hard-coding. Guarded by a DECLARATION
  assertion in `tests/stylesheet.test.js`, **not** a `CRITICAL_SELECTORS` entry —
  that list matches selectors, and both `button` and `[role="button"]` already
  appear in other preludes, so either entry would have passed with the rule gone.

- **v18.0.0 session 8: `HistoryIcon`, and the size was MEASURED rather than
  chosen.** A clock face with a counter-clockwise arc and a corner arrowhead at
  the top-left — the "back through time" convention, where a plain clock face
  would say "time" rather than "what happened to this". Rasterised at both sizes
  it could ship at and magnified 10× beside `ClosedIcon` and `WaitIcon` (the
  `DepositIcon` lesson): at **14px** (`IC.control`) the hands merge into the
  arc's lower-left and the whole mark reads as a filled disc with a notch taken
  out of it; at **18px** (`IC.chrome`) all three shapes stay distinct. So it
  ships at `IC.chrome` in an icon-only button, and it is **not** a candidate for
  a timeline block flag or a List row tag, where this set's marks render at
  `IC.control`. The button it replaced was the words "History (4)"; the count
  moved into the accessible name and the tooltip rather than being lost.

- **v17.9.0: no control wears a typographic mark.** Dismiss, confirm, disclose,
  navigate, rename, print, download, assign, "preferred" and the status
  chevrons are all SVG from `Icons.jsx` — and so is every flag on a timeline
  block, which the first pass exempted and the second pass did not. The two
  text categories that remain (prose arrows inside sentences, keycap labels)
  are listed at `Icons.jsx` in the file-structure block — read that before
  adding a glyph to a button. Also note the traps it records: an HTML entity is
  invisible to a glyph grep, **copy that describes a glyph has to change when
  the glyph does**, and **check for a reuse before drawing** — three of the
  block's markers needed only two new icons, because one of them renders the
  same data the notification strip already had a mark for.
- **The seating preference is a flag, and the block drops it LAST with the
  deposit (v18.2.0 phase 22).** A booking's indoor/outdoor preference had no
  mark anywhere. Patryk drew it in words — a house with an arrow drawn inside
  for Indoor, a house with an arrow outside for Outdoor — and `Icons.jsx`
  records how that survived 14px (an arrow from the roof down the full height of
  the widest house; the short arrow and a bare chevron both closed up). The
  block shows the mark alone and the List card mark plus word, the card's rule
  for all its flags. The rail's drop order changed with it, his call: the
  overstaying mark survives longest, then the deposit and the preference, then
  repeat no-show, locked and the preferred-tables star. It used to drop every
  "informational" flag before any exception state. On a 1280px tablet a
  90-minute block has no room for ANY flag at 1× (126px against 114 of fixed
  parts), so what this buys is which flag appears FIRST as a block widens.
  Measured in a 1010px window: at 1.5× a block carrying both showed the
  deposit, at 2.5× both.

- **Chrome sits with what it acts on, not with other chrome (v17.9.0).**
  `ViewTools.jsx` is **gone**. v17.0.0 round 8 created it to give all three views
  ONE copy of Find-a-booking and Settings, and that goal still holds — but it
  grouped them by *appearance* (two 36px circles) into a toolbar that belonged to
  neither. They are now two buttons in App's header sharing one `CHROME_BTN`
  module const: **Settings leads the title block**, because the two lines beside
  it are the restaurant's configuration read back (name · tables · hours), and
  **Find-a-booking joins the action cluster** between "+ New" and the connection
  dot, because finding a booking is something you do, like adding one. The header
  is no less shared across views than the date-nav row was, so nothing regressed.
  `CHROME_BTN` lives in `App.jsx` rather than `atoms.jsx` for the `time-grid.js`
  reason — both call sites are in that one file, and exporting a style nothing
  else reads is distance, not sharing.

- **The waitlist is a PENDING thing, so it wears the pending amber (v17.10.0).**
  Its chrome — the ⏳ count badge in the date-nav row, both "Add to waitlist"
  buttons, and the Waitlist panel's title pill — used to share `--btn-orange`
  with No show / Reassign / Reshuffle / the swap family, i.e. the burnt orange
  that means *something has gone wrong or needs undoing*. A party waiting for a
  table has not gone wrong. The green "table free" signals stay green: those say
  an opportunity opened, which is the opposite of "still waiting".
  **The contrast cost is real and was chosen with the numbers on screen.** This
  fill under white ink is `tests/contrast.test.js`'s recorded amber exemption,
  and that exemption's stated justification — a block's meaning is carried by
  colour, position and width, and the one part that is information moved onto an
  opaque chip — **does not stretch to a button whose label is its only content**
  (1.82:1 light / 2.20:1 dark). All three candidates were built into the running
  app and compared side by side in both themes: an outline (amber border + amber
  text, the `Save pending` shape, no exemption needed), a solid fill with dark
  amber ink (3.76 / 3.12, clears the 3:1 button bar), and this. Patryk chose this,
  informed. The note now lives beside `EXEMPT_FLOOR` so the record says what it
  actually blesses; the floors still gate a regression.
- **v17.16.10: the status MARK is a recorded exemption too, under a different
  criterion.** v17.11.0 put `StatusIcon` on the timeline block's rail and
  v17.15.7 on the floor-plan table, both to stop status being carried by colour
  alone. The mark is `BLOCK_INK` on `BLOCK_BG` — the same pairs as above — but
  text is WCAG 1.4.3 and a mark is a **graphical object, 1.4.11, bar 3:1**, so
  the exemption above does not simply extend over it. Re-measured in v17.16.10
  and three of six are under: the numbers, and why no new `EXEMPT_FLOOR` entry
  was added, live beside the other two notes in `tests/contrast.test.js` rather
  than being restated here. **Patryk's decision was record-don't-change**, and
  the reason is a rule worth carrying: a halo or outline on the mark is a NEW
  treatment, and it would have to reach the timeline rail, `SBadge` and the plan
  table in one version or the app ends up with two status vocabularies that
  disagree. What keeps it defensible is narrower than the argument above and
  does not inherit from it — the mark was never the only carrier, since the fill
  remains and both `PlanView`'s `ariaLabel` and `STATUS_LABEL` name the status
  in words.
- **Accent = primary action or current selection. Nothing else (v17.8.0).** It is
  not for identity and not for decoration. `--tbl-out-rgb` used to be byte-identical
  to `--accent`, so nine outdoor table pills painted the accent on every screen at
  all times and nothing could outrank a table label; outdoor is teal now. Before
  reaching for accent, check the hue is actually free — the app's slots are green
  seated/success, amber confirmed/pending, burnt orange warn, red danger, purple
  indoor, teal outdoor, graphite `--tag-flag` for booking flags.
- **A control that is always there wears the orange only while pressing it
  would help (v18.18.0, Patryk).** Reshuffle used to appear on today with the
  Optimiser off, orange, the one moment it was needed. Since it shows on every
  day ahead it is quiet at rest (`BTN.quiet`, inside `mkBtn`, so the grey brings
  its own ink) and burnt orange when the day has something to gain: today with
  the Optimiser off, or while the "Tables could be reshuffled" check fires. A
  colour that is always on carries no news. The flip eases as one change through
  `.mgt-hover-scale`'s shared transition; `tests/quiet-buttons.test.js` pins it.

- **Notifications are ONE surface (v17.8.0).** Every in-flow banner
  (`BannerRows` + Late/Overlap/WaitAvail, `AppBanners`, the reminder banner) and
  every floating toast (`StatusToasts`) uses the same pane: a soft semantic
  tint, a **1px** border, `R.card`, and the colour carried by a leading 8px
  **dot** — the connection popover's device. Never a 2px ring around a
  saturated wash, and **never a card inside a card**: banner rows are
  transparent and hairline-separated (`--border-soft`), because a fill+border
  row inside a fill+border container is what made these read as bolted-on alert
  boxes. Connection-shaped toasts use the header dot's own `--status-*` tokens
  so the same event is the same colour everywhere. No ⚠/⏰/⟳ glyphs — a glyph
  plus a coloured dot plus coloured text is three signals for one message.
  **A toast stays on screen while the view under it scrolls (v19.0.0)**: its layer
  is sticky, with no height, so at rest it stands over the view's top as it always
  did. It was absolute and scrolled away, and the Undo pill with it.
  **All of them now live in ONE `NotificationStrip` pane** whose collapsed height
  is one row however many fire; adding a new in-flow notification means adding a
  section to App's `notifSections` in severity order, never a new pane.
  **v17.15.0 extends that to modals: an in-form error is a strip SECTION too.**
  `InlineAlert` (`atoms.jsx`) is the strip's section shape — tinted pane, the
  mark in the tone colour, the message in the same tone, no border — so a fault
  looks the same whether it fires on the main screen or inside a form. It is a
  one-line section with no separate title, on the strip's own precedent that a
  single live section drops the generic lid rather than adding a redundant
  sub-header. The three copies it replaced were all the BANNED fourth shape
  (pale fill + matching border + third-shade text). **Its tone is
  `--danger-text`, not the strip's `--status-offline`** — measured before
  copying, because `--status-offline` is `#ff3b30` in both themes while
  `--danger-bg` inverts: 3.03:1 in light against 4.31:1 in dark, below AA and a
  42% swing. `--danger-text` gives 7.09:1 / 8.05:1, and `AppBanners`' two danger
  sections were corrected to match. The pairing is a registered `FILLS` entry
  now. **v17.15.2 registered the warn, suggest and offline panes**, which is
  what that sentence asked for — and finding them is what turned up the offline
  section still on `--status-offline` at **3.13:1 light / 3.90:1 dark**, below
  AA in *both*, the third section to wear that token and the one v17.15.0
  missed. Neither the coverage guard (its prefixes miss `--danger-bg`) nor
  `check:style` (it sees literals, not token pairings) can see this class of
  fault, so the registry is the only thing that can. Add the next pane there
  when you add the pane.

- **A semantic pane picks a ROLE, not two tokens** (v17.15.2). `ALERT_TONES`
  (`atoms.jsx`) names `danger` · `warn` · `success` · `offline`, each a
  `{ tone, tint }` pair. The pairing is the thing that goes wrong: two tokens
  that must agree are one decision, and hand-pairing them put `--status-offline`
  on `--danger-bg` at three separate call sites, all below AA, all looking
  perfectly reasonable. Exactly the move `CHIP_TONES` made for `OutlineChip` one
  release earlier.

- **The banned shape has TWO shipped replacements, and which one you use is
  decided by whether the notice has rows.** `InlineAlert` (`atoms.jsx`) is one
  sentence; **`AlertPanel` + `AlertRow`** (`AlertPanel.jsx`, v17.15.2) is a
  titled list — tinted pane, no border, mark and title in the tone, transparent
  rows separated by hairlines and indented to `NOTIF_GUTTER` so row text starts
  under the TITLE rather than under the mark. Both are the notification strip's
  section shape, so a fault looks the same wherever it fires. `AlertPanel` is
  not in `atoms.jsx` because it imports the strip's geometry and the strip
  imports atoms.

  It is **not** `BannerRows`, which is bound to `useRevealRows`, an
  arrival/departure lifecycle for rows that come and go while you watch. These
  lists are static inside a `Reveal` that animates the whole panel.

- **The warn ink is hue 30 in BOTH themes** (v17.15.2). It was `#9a3412` in
  light — hue 15, one point of lightness from `--danger-text`'s hue 0 — against
  `#fdba74` in dark, hue 31 with ten points of lightness. Warn and danger were
  twice as separable in dark as in light, so **which role a colour meant
  depended on the theme**; reported as "No-shows is orange in dark and red in
  light". Light is now `#8a4b0a`, the dark ink's own hue. `--app-warn-solid`
  follows it: it was the same hex, it is theme-invariant, and App's "Kitchen may
  be busy" pairs that solid with a `--warn-text` heading in the same modal. One
  role, one hue, whatever treatment carries it.

- **A tag is a chip where it is chosen and a word where it is read (v18.5.0).**
  In the booking form and in an opened customer a tag is tapped on and off, so
  it is the app's interactive chip: `OutlineChip as="button"` at `size="small"`
  and `H.chip`, the activity log's filter chips exactly (`TagChips.jsx`). Pressed
  is the success tone AND a check mark: "this guest has an allergy" must not
  rest on the colour of a ring, and the mark is the difference a colour-blind
  reader gets. The chip grows by the mark when pressed; nothing is reserved for
  it, because an invisible gap in every unpressed chip sets its label off-centre.
  **The growth is eased, in and out** (Patryk's report, 2026-10-09: it was
  `{pressed ? <CheckIcon /> : null}`, 16px in one frame with every chip after
  it jumping too). The mark sits in a horizontal `Reveal` at `speed="move"`,
  the timeline block's start-time chip exactly, so the width it takes and its
  opacity ease together and the neighbours slide in step. The 4px between mark
  and name is inside the reveal and the chip's own gap is 0, or the chip jumps
  4px at each end of a 12px ease. A chip pressed when it MOUNTS shows its mark
  at once. **The ring and the ink ease over the same 240ms, and that half is
  `OutlineChip`'s, for every chip that is a button** (`CHIP_BUTTON_EASE`,
  `M.move`, the Toggle's rule for its track): the activity log's filter chips
  are this chip without the mark, and one control does not change colour two
  ways. The atom's inline transition restates the hover and press classes'
  list, which it replaces. `tests/motion.test.js` pins each of these, and reads
  that list out of `index.css`.
  On the List card a tag is a WORD in the flag row, in the settled facts' ink
  (`--text-secondary`), with no mark: the row is icon-led text and a tag has no
  counterpart on the timeline block, the reason `manual` has no mark either.
  On the seat note they are plain outline chips above the note (a sheet). On the
  printed sheet they lead the Notes cell in bold. The timeline block draws
  nothing for a tag (Patryk, 2026-10-08): its hover title and spoken label
  carry it.
- **Three label treatments (v17.8.0), and context decides which.** **SOLID**
  where a tag competes inside a busy row (the reminder's time chip).
  **OUTLINE** — no fill, a **2px**
  border in the semantic hue, text in the same family — where a chip stands
  alone as a count or a disclosure (Customers' visits/no-shows,
  `BookingFormModal`'s Regular/no-show buttons). **TEXT** where the colour
  carries itself unaided.
  **v17.15.5 moved the List card's flag row from SOLID to TEXT, and the rule is
  what moved it.** "Match whatever sits next to you" is not a preference for
  fills; it is a preference for ONE treatment per row, and it points wherever
  the row goes. That row was seven solid pills because each pill was next to six
  others; it is now icon-led text throughout — `LockIcon`, `StarIcon`,
  `NoShowIcon`, `DepositIcon` at `IC.control`, in `TimelineBlock`'s own rail
  order — so the same rule now makes text the right answer for all of them.
  What the change is really about is that a booking should not have two visual
  vocabularies: the block spent v17.9.0–v17.11.0 becoming an icon rail and the
  card was still printing words in coloured pills. **The ink is now what the
  fill used to be** — `--warn-text` for the two problems (repeat no-shows,
  running late), `--success-text` for money taken and for the still-running
  seated counter, `--text-secondary` for the settled facts. Those six pairings
  against the two card fills are measured in `tests/contrast.test.js`
  (6.73–9.69:1 across both themes): **a card is a text-bearing surface the
  moment a fill comes off a label on it**, and neither `check:style` nor the
  registry's coverage guard can see that pairing arrive on its own.
  **v18.0.0 session 8 is that rule's mirror image, and it is the easier one to
  ship**: an outline chip is a SHEET treatment — its ink and its derived border
  both flip — so putting one on a theme-INVARIANT fill breaks it in exactly one
  theme. Settings → Vouchers wrapped its disclosure control in `BTN.nav`, which
  is declared once and never overridden, and the row's two chips plus its
  chevron then measured **2.37:1 · 2.51:1 · 1.99:1** in LIGHT (the fill
  composites to `rgb(147,149,152)`) against 6.83 / 7.21 / 5.74 once it sits on
  `--bg-soft`. Dark was fine throughout, which is why it was reported as a
  light-mode bug and why nothing in the repo caught it: `--btn-nav`'s only
  registered ink is white, at exactly the 3:1 button bar, so the fill was
  audited for the one thing it was no longer carrying. **A `BTN.*` fill takes
  `--text-on-accent` and nothing else** — if a control's contents are chips,
  muted glyphs or any other sheet ink, the control belongs on a sheet surface.
  (`BTN.quiet`, v18.14.0, is the one exception: it IS a sheet surface, it flips,
  and its ink is `--text-secondary`.)
  **v17.15.0: an outline chip's border is DERIVED from its text**, not chosen
  beside it — `--chip-<role>-border` is `color-mix(in srgb, var(--<role>-text)
  50%, transparent)`. The border and the text are the same statement at two
  volumes, so they are one decision. Before this the border came from
  `--suggest-border` / `--warn-border` and the text from `--success-text` /
  `--warn-text`, two families never required to agree: in light that is a pale
  mint ring around dark forest text, in dark the two nearly converge, and the
  chip read as a different component per theme. The tokens are declared ONCE —
  each references an ink that already flips, so a dark override would re-create
  the hand-maintained pair. Build chips with `OutlineChip` (`atoms.jsx`);
  `as="button"` is the disclosure kind. **v17.15.2: build one with `OutlineChip`
  or it will drift, and nothing will tell you.** The booking form's
  "Kitchen busy" chip was this component written out by hand — pill radius,
  transparent fill, semantic bold text — and it carried BOTH faults the atom
  exists to prevent: its ink and its border came from unrelated families
  (`--text-required` against a hand-written `rgba(220,38,38,0.4)`), and that ink
  is theme-INVARIANT on a fill that inverts, measuring 4.11:1 in light and
  **2.86:1 in dark**. It survived v17.15.0 because **nothing scans for a chip
  that never imported the atom** — that sweep found the two that had.
  **And v17.15.2 then made the same mistake in its own formatting-dependent
  form.** Its first pass located the banned panes with a grep matching
  `--warn-bg` and `--warn-border` on ONE LINE, so `WalkinForm`'s kitchen panel,
  which spells them on two, carried both faults through the very commit that
  fixed its twin in the booking form. **Audit a SHAPE with a brace-balanced scan
  of the whole style object, never a line grep** — the script is in v17.15.2's
  `REFACTOR_LOG.md` entry.
  **v18.1.0: an outline BUTTON follows the same rule, and "Save pending" was
  the one that didn't.** Its ring was the pending block FILL at 55% while its
  text was `--status-pending-text` — two families again — and in light it
  measured **1.44:1** against the sheet (WCAG 1.4.11 wants 3:1 for a control's
  boundary), so it read as loose brown text; dark cleared 3.09. It now uses
  `--pending-outline`, the ink at **70%** (3.48 light · 5.62 dark). A chip's
  50% is fine for a label but only 2.31:1 here: a stroke that marks a
  CONTROL is held to 3:1, a chip's is decoration. Measured in
  `tests/contrast.test.js`, which also pins the ring's rgb to the ink's.
  The banned shape is the fourth one: pale semantic fill
  *plus* a matching border *plus* bold text in a third shade, which encodes one
  signal three times. The outline chip drops the fill and earns its extra border
  pixel; do not "restore" the fill.
- **v17.15.6: "match whatever sits next to you" has a SECOND half — SCALE.**
  v17.15.5 answered the treatment question for the List card's flag row and
  stopped there, which left `SBadge` — correctly still SOLID — sized for the row
  it used to be in. Measured on the card: name `T.title`/~24px, **badge ~27px**,
  `SizeRing` 18px, flags ~16px. The one element carrying a fill was also the
  tallest thing in the row, taller than the name it follows, so the row read as
  a status pill with some text around it rather than a booking with a status.
  The badge is `T.small` + `2px 8px` now (~20px, between the ring and the
  flags); the fill, the rim, the shadow and the `IC.control` mark all stay,
  because the status is not a flag — a flag says what is UNUSUAL about a
  booking, this says what the booking IS, and the fill is what the card and the
  timeline block share. The icon stays `IC.control` for the same
  match-your-neighbours reason in the other direction: the flags beside it are
  `IC.control`, so the marks stay one size and only the pill comes down.
  **Treatment and scale are two separate answers, and settling one does not
  settle the other.**
- The SOLID/TEXT pair in full: **solid** — the fill carries the colour, text is `--text-on-accent`,
  the rim is `RIM_SOLID` (the v17.7.0 status-label decision —
  `SBadge` is what still wears it, and since v17.15.5 it wears its
  `StatusIcon` too, so the card names a status in the same mark the block
  does; this sentence said `--border-glass` until v17.15.6, which is the
  token the badge's three hand-written COPIES carried — the doc had been
  describing the drift rather than the atom); or **plain text** —
  the colour carries itself, no fill, no border. The third shape — pale
  semantic fill + border in the matching hue + bold text in a third shade of
  it — is banned. It encodes one signal three times and is the stock badge
  every framework ships. **Which of the two you pick is decided by context,
  not taste: match whatever sits next to you.** ListView's flag row is the
  worked example of that rule MOVING (see above): its tags were solid while the
  row was solid, and went to text when the row did. `Table free · HH:MM`,
  `This device` and the reminder banner's time sit
  among plain text (and each already has a plain-text twin elsewhere — the
  waitlist string is printed verbatim by `WaitAvailBanner`), so they are text.
  Clickable chips are the documented exception: `BookingFormModal`'s
  Regular/no-show disclosures are buttons and a fill is their affordance.
  Watch the copy when you strip a chip — dropping the waitlist pill left the
  panel's footnote describing "a green chip" that no longer existed.

- **`--suggest-bg` is a CHIP fill, `--suggest-bg-soft` is the pane fill.** At
  banner size the 0.8-alpha chip green outshouted the amber "Running late" pane
  above it, inverting the hierarchy. A suggestion must never be louder than a
  warning.

- **Every modal is a real dialog (v17.9.1).** `Overlay` carries `role="dialog"` +
  `aria-modal="true"`, focuses its own container on open (`tabIndex -1`, not the
  first control — focusing an input pops the tablet keyboard, focusing the first
  button puts a destructive action one Enter away; that box wears no ring, since a ring
  says which control a key would work, and the first Tab puts it on one), restores focus to the opener
  on close, and traps Tab. **Escape is deliberately NOT handled there** —
  `useKeyboardShortcuts` owns the app-wide Escape z-order chain. The accessible
  NAME is resolved **from the DOM**, not a prop: `#mgt-modal-title` (rendered by
  `ModalTitle`, which is an `<h2>`), else the first heading in the subtree, else
  a generic label. A prop was written and thrown away — it would need to stay
  correct at twelve call sites, and **`aria-labelledby` pointing at an id that is
  not in the tree leaves the dialog NAMELESS, strictly worse than not trying.**

- **`prefers-reduced-motion` and the manual toggle are different intents
  (v17.9.1).** The OS query gets transforms and keyframes killed but keeps a
  120ms colour/opacity cross-fade — WCAG 2.3.3 is about vestibular triggers and
  asks for LESS motion, not none, and this app says a lot with motion. The
  per-device "Reduce animations" toggle keeps the TOTAL kill: its job is weak
  tablet hardware, where the cheapest frame is no frame.

- **A modal that REPLACES its body must reset its scroll port, in the click
  handler (v17.9.1).** `Overlay` exposes one via `useOverlayScroll()` (a context,
  because it owns four scroll ports and only it knows which is mounted). Settings
  calls it when switching tabs. Doing it in a **layout effect instead removes the
  jump but kills the height animation** — writing `scrollTop` forces a
  synchronous layout, and there it lands after `AutoHeight` has already set the
  new height, so the transition has nothing to animate from. Reset while the OLD
  content is still mounted.

### Theming / dark mode (mechanism shipped v14.2.0 — ported from Scheduling; see `MGT_Bookings_dark-mode_PORT_INSTRUCTIONS.md`)
- **Where the CSS lives (v17.15.1):** every rule and token below is in
  **`src/index.css`**, imported by `src/main.jsx`. It was an inline `<style>`
  in `index.html` until v17.15.1, when it moved so the service worker could
  cache it (navigations are network-first, `/assets/*` is cache-first). Only
  the no-flash boot script is still inline there, pinned in the CSP by hash.
- Light + dark via CSS custom properties: `:root` (light) + `[data-theme="dark"]` overrides in `src/index.css`; `<html data-theme="…">` set via `document.documentElement.dataset.theme`. A theme flip is **one DOM attribute change — zero React re-render** of the tree.
- **Hook:** `useThemeMode(explicitPref) → isDark` (`src/hooks/useThemeMode.js`) writes `data-theme` and follows the OS live when pref is `undefined` — the shared Scheduling contract, unchanged. A no-flash inline script in `index.html` paints the theme before React mounts (the hook alone runs too late).
- **v18.0.0 session 7: the Automatic dark mode switch, and a third stored value.**
  Settings → App shows **Automatic dark mode** (follow this device's light/dark setting,
  live) above **Dark mode**, and Dark mode is **locked while Automatic is on** —
  the `Toggle` atom's new `disabled` prop: native `disabled`, dimmed to 0.4 with
  the `not-allowed` cursor (the steppers' precedent), and the hover lift and
  press dip already skip `:disabled`. The row title fades to `--text-faint` and
  "Controlled by Automatic dark mode." reveals under it, so the dimmed switch says why.
  The stored value is `"auto"`, which every theme site already read as "follow
  the OS", so the no-flash script and its CSP pin did not move.
- **v17.9.0: a DEV-only `?theme=dark` / `?theme=light` override, and it is the
  FOURTH site in the theme-key contract** (`readThemePref`, the Settings toggle,
  the no-flash script, the override — same key, same `"dark"`/`"light"`
  convention at every one). It exists because v17.6.0 made the theme follow the
  signed-in ACCOUNT, which overrides both `localStorage` and OS emulation — so
  there was no way to LOOK at dark mode without writing to a real user's saved
  settings. **The non-write is the feature**, enforced at both write sites: the
  prefs-seeding effect skips its theme branch entirely (both halves — the `else`
  is the dangerous one, because `themePref` holds the FORCED value and would
  write "I chose light" up for a user who chose dark), and `onToggleDark` skips
  `saveUserPrefs`. It is inert in production twice over: Vite strips the
  `import.meta.env.DEV` branch, and the no-flash script (which has no
  `import.meta.env`) gates on hostname. The override had to be honoured in the
  no-flash script too — painting the stored theme and correcting it a frame
  later in React is exactly the flash that script exists to prevent.
- **Persistence is per-device `localStorage["mgt-theme"]`** (`"dark"|"light"|`absent), NOT Firebase (theme is per-device by design; the `settings/operatingHours` node added v14.4.0 is restaurant-wide config only). `readThemePref()` (module scope in `useShellPrefs.js`) feeds the hook; the Settings General-tab `Toggle` (`onToggleDark`) writes the key. The no-flash script reads the SAME key — **keep the value convention in sync across all three.**
- **No rgba/hex literals in JS — every colour references `var(--…)`.** Migrated token-by-token in waves. **v14.2.0:** core `S` set + app background (`--bg-app`). **v14.2.1:** `constants.js` colour sets — `STATUS_COLORS` + `TBL` as **RGB-channel triplets** composed `rgba(var(--…-rgb), a)`; `BLOCK_BG` + `BTN` direct tokens (theme-invariant saturated fills; only status-chip **text** flips). **v14.2.2:** `atoms.jsx` + the full **modal/form subsystem** (every `Overlay` modal, `Section`, inputs, steppers, `Toggle`, `Kbd`, the Settings `TabBar`, in-modal banners) — surfaces + their text flip together (coupling: the shared `Overlay` backs 7 modals, so a dark sheet needs dark-themed content). Then **v14.2.3** `TimelineView` · **v14.2.4** `ListView` · **v14.2.5** the main-screen banners in `App.jsx` (offline/reconnect/load/overlap/reshuffle) completed the migration — **every in-app surface is now themed** (timeline/list canvas included; the login screen followed in v14.4.0).
- **Token families** (`src/index.css`): surfaces `--bg-sheet`/`-sheet-mobile`/`-soft`/`-input`/`-stepper`/`-tabbar`/`-tab-active`/`-card`; borders `--border-sheet`/`-soft`/`-input`/`-kbd`/`-glass`; `--scrim`; semantic text `--text-primary`/`-secondary`/`-muted`/`-faint`/`-required`/`-on-accent` + `--accent-text` + `--warn-text`/`--danger-text`/`--success-text`; banner trios `--warn-*`/`--danger-*`/`--suggest-*` (bg+border+text move together); shadows `--shadow-sheet`/`-soft`/`-input`/`-btn`. **Dialog sheets use the near-opaque `--bg-sheet`** (dark = 0.85), per the opaque-popover rule. `ReminderEditor` has its **own** modal (not `Overlay`) — theme its scrim/card directly.
- The PDF/print path stays light regardless of in-app theme (currently no in-app PDF/export exists; keep it light if one is added).

### Hover affordance — COMPLETE (v14.3.0 → v14.3.2; see `MGT_Bookings_hover-scale_PORT_INSTRUCTIONS.md`)
- Shared `.mgt-hover-scale` utility in `src/index.css`: `scale(1.08)`, `120ms ease`, opaque theme-aware `--bg-hover-card` (`#ffffff` light / `rgb(50,50,53)` dark, both theme blocks), the `:hover:not(:disabled)` guard, reuses `--shadow-soft`.
- **A colour token may only sit on a surface that flips with it (v17.8.0 review fix).** The
  `--*-text` tokens INVERT between themes (`--success-text` `#166534`→`#86efac`,
  `--status-pending-text` `#854d0e`→`#fde047`). Painted on a **hard-coded** pale
  fill — which is theme-invariant by intent, like `BLOCK_BG` — that inverts the
  text out from under itself: the kitchen-suggestion chips in
  `BookingFormModal`/`WalkinForm` shipped light-green text on pale green at
  ~1.3:1 in dark mode. Those six sites are deliberately **back on hex literals**
  (`KTXT_OK`/`KTXT_TIGHT`), and that is the correct answer, not debt. **Triage a
  colour exactly like a shadow: ask whether the SURFACE UNDER it flips.** If it
  doesn't, the thing on top must not either.
- **The shadow scale is a 2×2, and v17.10.1 filled the missing cell.** Ask two
  questions: does the element read as RAISED, and does its own fill FLIP with
  the theme? Raised + flipping fill ⇒ `--shadow-btn`. Raised + fixed fill ⇒
  **`--shadow-btn-solid`**. Not raised ⇒ `--shadow-flat` either way (it has no
  inset, so the fill question does not arise). Recessed ⇒ **`--shadow-well`**.
  Floating ⇒ `--shadow-popover`; a card on `--bg-card`/`--bg-soft` ⇒
  `--shadow-card`; a text field ⇒ `--shadow-input`.
  **`--shadow-btn-solid` is the only `--shadow-*` whose INSET is identical in
  both themes**, and that is its entire content: the highlight sits on the
  element's own theme-invariant fill (`BLOCK_BG`, `--app-*-solid`, `BTN.*`), so
  tuning it per theme would be wrong; the DROP still deepens, because it lands
  on the page. It replaced **three spellings of one intent** across 14 sites
  (`0 2px 6px/0.12` ×11, `0 1px 4px/0.1` ×2, `0 1px 3px/0.15` ×1), none of
  which deepened for dark — modal footer buttons sat at 0.12 beside siblings at
  0.35. **`--shadow-btn-accent` / `--shadow-btn-success`** are the one deliberate
  exception to theme-splitting: a primary button glowing in its OWN hue is not
  elevation, so they are identical in both themes.
  **Count the DISTINCT VALUES before deciding a scale is missing** — and note
  that `--shadow-flat`'s own comment says "anything that should read as raised
  takes `--shadow-btn`", which is right for the elements it was written about
  (all on flipping fills) and was NOT the answer for these.

- **`--shadow-flat` is elevation over a fill that does NOT flip (v17.10.0).**
  Every other `--shadow-*` token leads with a white inset highlight — that is
  what makes a control look raised — and a highlight tuned for light and dimmed
  for dark is *wrong* on a fill that is identical in both themes (the v17.8.0
  white-inset-over-fixed-fill rule). So this one carries no inset. It is still
  theme-split, because the shadow falls on the PAGE and the page does flip.
  It absorbed the last of the ROADMAP's ~18 accumulated `0 1px Npx
  rgba(0,0,0,0.0x)` literals; the rest went to `--shadow-btn` (raised pills whose
  fill flips), `--shadow-card` (cards on `--bg-card` / `--bg-soft`) and
  `--shadow-popover` (floating surfaces — `StatusToasts`, matching the
  quick-status popup). **Triage each site by one question: does the ELEMENT's own
  fill flip with the theme?** A MIX counts as "no" — `BLOCK_BG[status]` spans
  three invariant fills and two that flip, so `SBadge`, the timeline's status
  swatch and (v17.16.5) the PLAN legend's take `--shadow-flat`. The plan one is
  worth its own clause: it was covered by this rule from the day the rule was
  written and simply never swept, because it did not exist yet when the sweep
  ran and arrived in v17.15.7 as a copy of the timeline chip with one line
  missing. **A rule stated in this file does not apply itself to a site added
  after it** — when you copy a component, diff it against its twin rather than
  against your memory of the twin. Genuine remaining exceptions are **rings and
  glows** (`0 0 0 3px …`: the connection dot, the focus and selection rings),
  which are not drop shadows at all.
  **And a literal can hide behind a `const`** — `StatusToasts`' `toastShadow`
  survived the first pass because the sweep grepped `boxShadow: "0 …`. Grep the
  VALUE's shape, not the property it ends up on; same lesson as an HTML entity
  being invisible to a glyph scan.
- **`--shadow-input` is for RECESSED fields, `--shadow-btn` for RAISED controls.**
  The input token leads with an inset white highlight, which is what makes a
  field look sunken. Settings had ~20 BUTTONS wearing `--shadow-input` (fixed
  v17.8.0), and that one mismatch is most of why that modal never quite looked
  like the rest of the app despite sharing its palette and radii. Text inputs
  and `<select>`s keep it.
- **One stepper: `mkStep(size)` in atoms.** Settings and LayoutSettings each held
  a private, byte-identical copy before v17.8.0.
- **v17.8.0: shadow literals are allowed ONLY over theme-invariant fills — and `npm run check:style` enforces it.** The script resolves the nearest governing `background` above a white-inset shadow and fails when it is a theme token; `/* @fixed-fill */` marks the one site whose fill is beyond a line-scanner's reach. The white-inset literals it was written for are **down to two** as of v17.10.1 (TimelineView's drag lift and the `Kbd` keycap, both marked `/* @shadow */`) — the figure of 22 recorded here was true in v17.8.0 and is not any more. **Plain dark drop-shadow literals are no longer unchecked either**: v17.8.0 called them "a consistency nit, not a bug class" and predicted a noisy rule, and both halves failed. They were three spellings of one intent, none deepening for dark — a black shadow cannot invert out from under itself, but it can be invisible on the wrong ground. `check:style` **Rule 6** now matches a drop-shadow-shaped VALUE anywhere on a line (not the `boxShadow` property — that is how a literal behind a `const` escaped v17.10.0's sweep) with a NON-ZERO blur (so rings and focus glows are excluded by construction). Anchoring is load-bearing: unanchored, the pattern slides and flags `0 0 0 2px rgba(…)` as a shadow. The `--shadow-*` tokens are not cosmetic — light carries `inset 0 1px 1px rgba(255,255,255,0.6)`, dark drops it to `0.05` — so a hard-coded white inset ships a light-mode highlight into dark, 3–8× too bright. That was 24 call sites. The exception is real: TimelineView's blocks sit on `BLOCK_BG` fills, which are deliberately theme-invariant, so a fixed white inset is correct there in both themes (same reasoning as their `borderRadius` exemption). Triage by asking whether the SURFACE UNDER the shadow flips with the theme.
- **THE HOVER LIFT IS FOR CONTROLS, NOT FOR CONTAINERS OF CONTROLS (v17.9.1).**
  `scale(1.08)` is a PROPORTION — 3px on a 40px button, but ~30px on an 820px
  List card, which slid that card's own Edit and Delete buttons out from under
  the cursor between aiming and clicking (measured: Edit −24px, Delete +31px) so
  clicks landed on the card instead. Any surface that HOLDS click targets gets
  **`.mgt-ac-row`** instead: a background tint, no transform. One class covers
  autocomplete rows, the List card, the Summary panel, the notification
  strip's lid and (v18.3.0) a collapsible `AlertPanel`'s header toggle, whose
  row holds the pane's action buttons beside it; both colours arrive as custom properties (`--row-bg`,
  `--row-bg-hover`) **because every one of those surfaces sets its resting fill
  INLINE and an inline `background` beats a stylesheet `background-color`** — a
  plain rule silently never applies. Symptom to recognise: "I have to move the
  pointer off and back on before the buttons work."
  **Routing the fill through `--row-bg` makes the class LOAD-BEARING, not
  decoration** — it now supplies the *background* of four surfaces, so dropping it
  conditionally drops their fill. `Summary` did exactly that (class withheld while
  open) and rendered fully transparent, measured `rgba(0, 0, 0, 0)`. A custom
  property is only a value; the rule that reads it is what paints. `.mgt-ac-row`
  is in `tests/stylesheet.test.js`'s CRITICAL_SELECTORS for that reason.
  **v17.10.0 walked into the inline-background trap this rule is written about,
  in the `Collapsible` header.** The header carried `background:"transparent"`
  inline; the hover rule matched, the element reported `:hover`, and the computed
  fill stayed `rgba(0,0,0,0)`. Reading the source shows nothing wrong — the class
  is there, the property is set, the rule exists. **Only reading the computed
  background while actually hovering catches it.** When you add `.mgt-ac-row` to
  an existing element, DELETE its inline `background`, don't just add `--row-bg`.
  Two more geometry notes from that header, since it is the first `.mgt-ac-row`
  surface that had to grow a padding box: a tint needs padding to read as a row
  rather than a hairline band, and the matching negative margin is what keeps the
  resting layout put — **verify that by measuring, not by arithmetic**. And
  `width:100%` plus negative horizontal margins is over-constrained (the browser
  silently drops one side), while dropping `width` entirely does NOT work on a
  `<button>` even with `display:flex`, because it keeps its shrink-to-fit
  intrinsic sizing — the header collapsed to its text, 213px instead of 337.
  `calc(100% + 20px)` + `border-box` is the spelling that holds.
- **A field inside a menu that clips takes the tint, not the lift (v19.0.3).** The
  search box at the top of CountryPicker's and TimeZonePicker's menu sits in an
  8px margin inside a menu that is `overflow: hidden`, and the lift grows a box
  that wide by 9–12px a side: its edge and its focus ring were cut by the menu's
  (Patryk saw it in the phone refusal's "Other code…"). Both boxes take
  `menuSearchBox()` (atoms): mkInp's look with its fill as `--row-bg`, so
  `.mgt-ac-row` tints it on hover and press, marked `@no-lift` with that reason.
  The ring's 4px fits the margin. The same answer `SearchField` gave its pill.
- **The third affordance: `.mgt-glyph`, for SVG (v17.9.1).** Floor-plan tables can
  take neither of the other two — `.mgt-hover-scale` sets a CSS `transform`, which
  **REPLACES an element's `transform` presentation attribute**, so `TableGlyph`'s
  own `translate(x,y) rotate(r)` vanishes and the table teleports to the plan
  origin; `.mgt-ac-row`'s `background-color` paints nothing on a shape. So: a
  **halo** (`--glyph-halo`, theme-split like `--shadow-*`) on hover, applied to the
  SHAPE so chairs and the id pill stay flat, plus `.mgt-press`'s dim on `:active`.
  It is applied INSIDE `TableGlyph`, gated on the table being interactive, which is
  what makes PlanView and the plan editor agree without either knowing about it.
  **v17.12.0 shipped that exact teleport for one commit, through a door nobody was
  watching: `role="button"`.** `src/index.css` holds three rules keyed on
  `[role="button"]`, and until v17.12.0 all three matched NOTHING — the seven-pass
  review recorded that as finding m2 and read it as housekeeping that would come
  good when blocks became buttons. It does come good for a `<div>`. Two of the
  three are the teleport for a `<g>`: `:active { transform: scale(0.96) }` deletes
  the table's position, and the shared `transition: transform` makes it FLY to the
  origin and back for as long as the button is held — measured, (554,243) →
  (313,176), computed transform `matrix(0.96,0,0,0.96,0,0)` — taking the click
  target out from under the pointer, so left-click stops working on the floor plan
  entirely. Both rules now carry `:not(.mgt-glyph)`, in the SELECTOR rather than as
  a class on the element: `.mgt-nopress` means "this control is inert and a press
  animation would be a lie", which a plan table is not. `user-select: none`, the
  third rule, deliberately still applies. Guarded by a DECLARATION assertion in
  `tests/stylesheet.test.js` — `[role="button"]` appears in several preludes, so a
  selector list cannot see the `:not()` half being simplified away.
  **The rule to carry: giving an SVG element an ARIA role subscribes it to every
  shared rule written for that role, and a shared rule in this app is usually a
  transform.** Check what the role already matches before adding it.
  **Why not `brightness()` for the hover, when the press uses exactly that:
  `brightness` multiplies channels, which is hue-safe only until one CLIPS, and a
  saturated fill clips almost at once.** Measured on the blocked-table orange: 1.35
  still orange, 1.6 plainly YELLOW — hovering a table made it look like a different
  status. Darkening cannot clip. **A filter that is safe in one direction is not
  automatically safe in the other**, and on any surface whose fill carries meaning,
  prefer an effect that adds something over one that modifies the colour.
- **Animate only the range that is VISIBLE (v17.9.1).** `AutoHeight` inside a
  scroll port eased its full height change — and Settings' General→Layout swap
  (2226px → 321px in a 611px port) spent 22 of 25 frames below the fold, because
  the modal card is `height: auto` under a `maxHeight` and cannot move until the
  box drops under the port. The card then did all 222px of its travel in three
  frames, which is what "it jumps" meant. The change now runs over the clamped
  range `min(prev,cap) → min(next,cap)` and retakes the true height afterwards;
  **every height at or above the port looks identical**, so both jumps are free.
  **When motion reads as a jump, measure what FRACTION of the animated range is on
  screen before touching the curve or the duration** — the easing may be perfect.
  **v17.10.0 applied it to the OBSERVER path too, which v17.9.1 had asserted was
  "already served correctly".** It was not: opening a Settings → Layout section
  spent 700ms of an 864ms animation below the fold with the port clipped, for
  165ms of visible travel. Both paths now share one pure `clampRange(live, next,
  cap)` (exported and tested — the arithmetic has been wrong twice), and `cap`
  gained the port's `scrollTop`, since the ceiling is where the box's bottom
  reaches the bottom of what is on screen **now** — v17.9.1 could read that as
  zero only because a tab swap resets the port's scroll first. **The General tab
  is why this hid for a version**: its content already overflows at rest, so the
  card is pinned at its max and the same wrong animation had nothing to spoil.
  "It only happens in one tab" was a clue about VISIBILITY, not about scope.
  A third branch falls out — when both ends are above the ceiling nothing can
  move, so the box takes the new height outright instead of clipping the port for
  385ms to ease to it.
  Three sub-traps are recorded at the component: the port is elastic so its ceiling
  must be probed rather than read, `transitionend` BUBBLES and `AutoHeight` nests
  (a child's transition was ending the parent's), and a ResizeObserver comparing
  content height against the box height breaks the moment those stop being equal.
- **v17.7.0: the hover rule no longer sets `border-radius`.** It used to hard-set `12px`, which squared off every pill the moment the pointer touched it. The declaration was **deleted**, not set to `inherit` — `inherit` resolves against the PARENT's radius, so a bare element inside a square parent would go square, which is the opposite of the intent. Each element now keeps its own resting radius on hover. Do not re-add a radius here. **Consequence: any `.mgt-hover-scale` element MUST set its own `borderRadius`** — the rule still applies an OPAQUE `--bg-hover-card`, so a radius-less element renders that background as a hard-edged rectangle on hover. `ConnectionStatus`'s dot button (transparent, no radius) was the FIRST case and got `borderRadius: R.pill`; **`CustomersSettings`' customer row was the second**, squaring off inside its own rounded card on hover until it got `R.card`. It has been called a one-off twice now. Treat a missing radius on a `.mgt-hover-scale` element as a bug by default, and grep the class when auditing.
- **v17.8.0: `.mgt-hover-scale` and `.mgt-press` share ONE `transition` declaration.** They are designed to compose (~30 elements carry both), they had equal specificity (0,1,0), and `transition` is a **shorthand** — so `.mgt-press`, declared later, REPLACED the hover rule's list instead of adding to it. Every element with both classes had no transform transition at all and snapped to `scale(1.08)` instead of easing: the reminder banner's Snooze/Done, the whole timeline zoom cluster, every banner ✕, the form's customer chips. Broken since v15.8.0 and invisible because the `filter` dim `.mgt-press` added still worked; v17.8.0's universal press-scale doubled it by adding a press dip that also snapped. **Two shorthand declarations of one property cannot merge — so don't have two.** One selector list, one declaration, covering every property either class animates; source order then cannot matter. Same trap applies to any future composable pair.
  **And to INLINE styles, the third copy of it** (v17.8.0 review fix): an inline `transition` beats both the class rule and `button {}`, so **any `.mgt-hover-scale` element with an inline `transition` must list `transform`** or its hover lift and its press dip both snap. Settings' TabBar named three properties and dropped the fourth — in the same commit that documented the class-level version. Grep `transition:` under `src/` when auditing.
- **v17.8.0: a stylesheet has no syntax errors, only rules that silently don't exist.** A stray `*/` after an already-closed comment left two lines of prose loose in the stylesheet; CSS error recovery folds that text into the NEXT rule's *selector*, so `.mgt-press:active` was dropped outright and the press dim died app-wide. The build says nothing, lint says nothing, and the source reads fine at a glance. **Verify a CSS change by walking the live CSSOM** — `[...document.styleSheets].flatMap(s=>[...s.cssRules]).filter(r=>/yourClass/.test(r.cssText))` — for the rule you think you wrote. Reading the file cannot catch this class of bug.
- **v15.1.0: the `:hover` rule is wrapped in `@media (hover: hover) and (pointer: fine)`.** iOS Safari makes `:hover` STICKY after a tap — unguarded, the last-tapped element stayed scaled 1.08, and full-width form inputs (Date/Time in the booking form) visibly overflowed their Section on phones. Touch devices get no hover lift at all; mouse/trackpad behaviour unchanged. The guard is part of the shared contract — **ported to MGT Scheduling in its v15.1.1** (2026-06-16); keep the two in sync.
- Opt-in per element via `className="mgt-hover-scale"`. Because `mkInp`/`mkBtn` return style objects, put the class **directly on the call-site element**, not via a prop.
- **In Bookings the lift is `transform: scale(1.08)` ONLY.** Every tagged surface uses `mkBtn`/`mkInp` (inline `background`+`boxShadow`+`borderRadius`), which beat the hover rule at higher specificity (Fix 2), so each keeps its own colour/shadow/radius and only scales. `--bg-hover-card`/`--shadow-soft` still apply to a bare (background-less) element — see the radius consequence above. Disabled controls stay flat via `:not(:disabled)`; for non-`disabled` "blocked" controls (TableGrid busy cells) the class is withheld instead (`className={blocked ? undefined : ...}`).
- **`Overlay` gained an optional pinned-`footer` slot (v14.4.1).** Pass `footer={…}` and the action buttons render fixed at the modal bottom while `children` scroll above (desktop = flex-column card with a `minHeight:0` scroll body; mobile = sticky bottom bar with safe-area padding). Omitting `footer` keeps the original single-scroll behaviour (back-compat for read-only popups like `HistoryPopup`). **All action modals pass `footer`** — the 5 component modals, the inline App.jsx confirm dialogs (delete/cancel/kitchen/reshuffle/reminder-del) + the Settings modal, and `ReminderEditor` (its own z-250 modal, restructured to the same scroll-body + pinned-footer shape). Blur budget unchanged (one card renders → scrim blur(8) + card blur(20) = 2). The Hover-scale Fix-4 inner-scroller is still NOT used — the footer region has its own padding, so hover-lifts don't clip there.
- **Fix-3 timeline (`TimelineView`):** pad the *scroller* (`padding:8`), NOT the inner grid — the grid is `pct()`-positioned against the inner width, so padding the inner div shifts every block. `labelCol` mirrors the scroller's `paddingTop:8` so rows stay aligned (verified: row-top delta 0).
- **Coverage:** v14.3.0 header chrome · v14.3.1 ListView cards+buttons, TimelineView controls+blocks, Settings tabs · v14.3.2 `Toggle` atom + every modal's buttons/steppers/cells/inputs + App.jsx confirm-dialog & banner buttons.

### Accessibility — the second half of the interface (v17.12.0)

Until v17.12.0 this app was **bimodal**, and the split fell exactly along *did
anyone ever see it fail*. Measured on one build in one moment: 6 of 6 rendered
font sizes on the type scale, 1 backdrop-blur of an allowed 4, 0 craft-detector
findings, a 12.5:1 focus ring, no horizontal scroll at 320px — and **0**
landmarks, **0** headings above `h2`, **0** live regions, **0** named form
fields, **0** bookings reachable by keyboard in any of the three views.

That is not carelessness and reading it that way produces the wrong fix. Every
rule in this file was earned by an **observed** failure. Accessibility defects
are the ones nobody sees: they cause no incident, so they generate no lesson, so
they never entered the loop that produced everything else here. The answer is to
ship the fixes and then **mechanise the standard**, which is what
`tests/a11y.test.js` does — it landed in v17.13.0, not v17.14.0 as this line
said, because Patryk moved the gate ahead of the modal stack.

**A live region must already exist in the DOM when its content changes.** A
region that arrives *holding* its first message announces nothing. This decides
where each one lives, and the two notification surfaces needed opposite answers:
`StatusToasts` takes `role="status"` on its own container because that container
has been always-mounted since v15.8.0 (for the unrelated reason that each `Toast`
outlives its out-animation), while `NotificationStrip` mounts only when it has
something to say — so the strip is a `role="region"` landmark and the
announcement is `notifAnnounce`, an always-mounted hidden region in `App`. Same
rule puts the booking form's `role="alert"` wrapper permanently in the tree with
only its child conditional.

**A refusal is drawn above everything (v18.4.5).** The toast that answers a
refused tap or key is `RefusalToast`: its own always-mounted `role="status"`
layer at the app's root, `position: fixed`, z-index 400, above the popups (300
and 301). It was a slot in `StatusToasts`, at z-index 60 inside the main view,
so a refusal raised from inside a modal was drawn under the modal. It takes no
taps and has no `backdrop-filter`. `tests/refusal-toast.test.js` reads every
z-index under `src/` and fails if one reaches it, so **a layer added above 400
has to decide what happens to the refusal**. It is the only toast up there: the
other toasts are about the page, and a modal is allowed to cover them. **Over a
phone's sheet it stands at the bottom, above the sheet's buttons** (v19.0.0,
Patryk): where the view's toasts float, it lay over the form's own fields. It
follows what is pinned there (an availability line, the keyboard, the inbox's
draft card; `lib/sheet-room.js`), and keeps its place while it fades.

**`role="button"` makes its children PRESENTATIONAL — never put it on a container
of controls.** The List card holds Assign, four status changers and Delete (since v18.2.0:
No show when due, Assign, the next status and ⋯); labelling it a button would have
hidden all six, trading one unreachable card for six unreachable controls. It is a `role="listitem"` in a `role="list"`, focusable
and operable. A timeline block is a **leaf**, so `role="button"` is right there
and its flags' meaning goes into the name. `role="grid"`/`row` is the pattern
built for rows-with-controls and was the first choice for List — it fails because
a grid's children must be rows and the "Completed & cancelled" `Collapsible` sits
between the cards.

**The timeline block was NOT a leaf, and the first pass shipped the rule it had
just written.** The block carries the manual-assign handle, so `role="button"` on
the block hid it. The fix is the general one: **the role goes on an inner wrapper
holding everything the button-press means, and the nested control is that
wrapper's SIBLING.** That is free here — the wrapper takes the `1 1 0%` the name
group took against the handle, and the name group keeps that basis inside it, so
the flex distribution is arithmetically unchanged. Ask "does this element contain
anything clickable" before the role, not after; the answer was four elements
further down the same JSX.

**And a role is not only a label — it SUBSCRIBES the element to every shared rule
written for that role.** `[role="button"]` matched nothing in this app until
v17.12.0, so three CSS rules were dormant; two of them are transform-based and
teleported every floor-plan table (see the `.mgt-glyph` note in the hover
section). Grep the role before adding it.

**Announce the SELECTION by moving real focus, not with
`aria-activedescendant`.** That attribute needs a container that holds DOM focus
and publishes its active descendant; this app's arrow keys are served by a
**global window listener** that works with nothing focused at all. `ListView`'s
↑/↓ now moves actual focus (once, synchronously — see the rAF note below), which
the platform announces with no relationship to keep in sync.

**One roving tab stop per list.** Ten cards × ~6 controls each would put ~70 stops
between the top of List and anything after it. The selected card holds the stop,
or the first card when nothing is selected, so the list is always enterable.

**A shared component is only shared if nothing is allowed outside it.**
`Overlay` has carried `role="dialog"`, `aria-modal`, a DOM-resolved name, a
focus trap and focus restore since v17.9.1 — and `ReminderEditor` had none of
them, because it was never on `Overlay` at all. Its stated reason was structural
and sounded convincing (it renders at z=250, Overlay's scrim is 200) and was
false: the discard confirm sits at z=260 on `Overlay`, by wrapping it in a
positioned div. **That is the general shape — a surface leaves the shared
component for a plausible reason that nobody re-checks, and takes every
invisible guarantee with it.** So the gate is on the STRUCTURE, not the roles:
`var(--scrim)` may appear in exactly one file. Asserting "every modal has a
dialog role" would have caught nothing here, because the file was not a modal
that forgot its role. A modal that must sit above another gets a positioned
wrapper with a higher z-index; the popups paint `--tl-popup-scrim`, since a
popup is not a dialog and must not claim to be one.

**Three of `tests/a11y.test.js`'s rules were learned by shipping their violation**
(moved here from `CLAUDE.md` on 2026-09-18): `role="button"` never goes on a
container of controls (a button's children are presentational); `inert` marks the
page BEHIND a dialog, never `<main>` (which holds the toast live region); and a
live region must already be in the DOM when its content changes. Adding a role
also SUBSCRIBES the element to every shared CSS rule written for that role — grep
`src/index.css` before adding one, especially to an SVG.

**SVG breaks the focus rule in two ways, and both are invisible in source.**
A browser paints **no `outline` on a `<g>`** (it does on the shape child), and
**`:focus-visible` never matches an SVG element in Chrome** — two consecutive
real Tab presses leave the group matching `:focus` only. Plain `:focus` is not
the fallback, because a real click focuses the group too and would leave a ring
behind every table tap. Hence `[data-kbd]` (set in `App.jsx` on Tab/arrow
keydown, cleared on `pointerdown`) plus a ring on `.mgt-glyph-shape`. **Measure
an SVG focus indicator live; do not reason about it.**

**Making something focusable makes the browser SCROLL IT INTO VIEW on
mousedown — so content must be focusable by keyboard, not by pointer.** This is
the one regression v17.12.0 shipped and had to fix. Measured: pressing a floor-plan
table scrolled the view **40px**, pressing a timeline block scrolled it **1000–2000px
sideways**, pressing a List card moved it **297px**. The element travels out from
under the finger between press and release, so the click lands somewhere else and
the popover/form never opens — which is exactly "the Plan does nothing when I tap
a table". `onMouseDown` → `preventDefault()` suppresses **only** the focus (and
native drag/selection); it does not cancel the `click`, and it does not touch
pointer events, so a `pointerdown`-armed pan, drag threshold or touch hold is
unaffected. Keyboard focus is untouched. **`ListView`'s card is deliberately NOT
given this**, because `preventDefault` on mousedown also kills text selection and
staff select the phone number off that card; its click opens a modal that covers
the scroll anyway. **A synthetic click cannot reproduce this** — the tool's
mousedown and mouseup are back-to-back, so the focus-scroll lands after the click;
it needs the ~100ms gap of a real finger.

**A control with no text content has NO NAME unless someone gives it one, and
nothing about looking at it says so** (v17.15.4). The `Toggle` atom drew a 48×26
pill out of two coloured divs and nothing else — no text, no role, no state — so
all twenty on-off controls in the app announced as "button", indistinguishable
from each other and from the buttons beside them. Settings is built almost
entirely out of it. It is a `role="switch"` with `aria-checked` and a **required
`label`** now.

Three things that generalise past this atom:

- **`role="switch"`, not `aria-pressed`.** A switch is a state that stays; a
  toggle button is an action you just took. Every one of these writes a setting.
- **The label names what the control DOES, never its state.** The state is
  `aria-checked`'s job, and a name that flips with the value ("Active" /
  "Inactive") makes one control read as two. `ReminderEditor`'s switch sits
  beside exactly that text and is named "Reminder active" regardless.
- **A control rendered from a `.map` must name the ITEM.** Three of the twenty
  are per-reminder, per-standing-rule and per-size-band, and a static label
  there is not one name but N identical ones — the same defect one level down.
  **In the source it is one string; only the running page shows it as three.**
  The size-band switch nearly shipped static and was caught by reading the
  computed names out of the live app, which is this section's standing method
  and the only thing that catches this shape.

**A control WITH text can be just as unnamed, and it hides better.** The
Opening-hours row was swept in the same pass for that reason: seven buttons
reading "Open" and seven reading "copy → all", with the weekday in a sibling
`<span>` that names nothing. An element with content is named BY that content —
and a `title` is a *description*, not a name, so the copy button's tooltip
("Copy this day's hours to all days") never said which day either. Both carry an
`aria-label` naming the weekday.

**But an `aria-label` must EXTEND the visible text, never replace it** (WCAG
2.5.3, Label in Name) — and the first fix here broke that in the act of fixing
the other thing, which is why the rule is written down. Voice control matches on
the accessible NAME, so "copy → all" was sayable while its name came from its
content, and stopped being sayable the moment the name became the sentence
"Copy Mon's hours to all days" — two of the same words, far apart, matching
nothing. It is `"copy → all (Mon)"`: **the visible label leads and the
disambiguator follows.** `Mon: Open` is the same rule satisfied by accident, and
the third case shows the trap has a second face — `ReminderEditor`'s switch is
labelled only by a sibling reading "Active" or "Inactive", so ANY name
containing one of those words contradicts the visible text in the other state.
Its name is "Reminder status", which contains neither and is sayable in both.
A paraphrase always reads as an improvement in review; ask instead whether
someone could say what they can see.

**Why this survived v17.12.0 and v17.13.0's gate**, which is the more useful
lesson than the fix: both passes went after the surfaces that hold *bookings* —
the card, the block, the floor-plan table, the form field. An atom that draws a
small pill is not where anyone looks for a missing name. `tests/a11y.test.js`
now sweeps every `<Toggle` call site for a `label`, using a brace-aware tag
walker rather than a line grep (two of the call sites are multi-line, which is
the v17.15.2 miss again).

**`inert` removes a subtree from the accessibility tree as well as the tab
order.** So a live region inside an inert region goes SILENT — which is why
`notifAnnounce` is a sibling *after* `</main>` rather than inside it.

**That rule was written and then broken in the same version, one level down.**
`inert` went on `<main>`, and `<main>` also contains `StatusToasts` — the app's
OTHER live region, the one carrying the connection dropping and a write failing.
Every toast was silent behind every modal, and the Undo pill inside that layer
stopped being clickable. `inert` now sits on the two CONTENT children (the
notification strip's wrapper and a wrapper around `SlideView`), never on `<main>`
itself. **The test is not "is this behind the dialog in the DOM" but "is this the
page behind the dialog"** — a floating status layer pinned above it is not.

Modals render inline as siblings of `<main>`, so the marks go on siblings rather
than one wrapper: a wrapper div would re-parent the `shellFixed` flex column.
`SlideView`'s wrapper is the exception that proves it — that one MUST carry
`flex:1; minHeight:0; display:flex; flexDirection:column`, because `SlideView`'s
`fill` resolves against its parent. `anyModal` is ONE derivation in `App` (it was
the same 17-term expression twice in `useKeyboardShortcuts`, and `inert` would
have made it three).

**`aria-describedby` must never dangle.** An id that is not in the tree is worse
than no description — the same trade `Overlay` refuses when it resolves its name
from the DOM. `Fld` emits it only alongside `aria-invalid`, and only when the
caller says the field is invalid, which in the booking form means the message is
rendered. Same reasoning bans `aria-modal` on the connection popover: it has no
focus trap, so it must not claim one.

**Anything gated on `requestAnimationFrame` needs a non-rAF path.** rAF does not
fire in a hidden or occluded tab. `ListView`'s focus-on-selection was written
inside the same rAF as its scroll and silently never ran, while the scroll — which
also has timers — worked. It is synchronous now, with one 120ms retry.

**v17.13.0: this section has a gate.** `tests/a11y.test.js` asserts the wirings
above are still present — landmarks and one `<h1>`, the three live regions and
where each has to live, `inert` never on `<main>`, `Fld`'s association on both
shapes, bookings reachable in all three views, the List card explicitly not a
button, pointer-focus suppression, and the connection popover claiming
`haspopup` but not `aria-modal`. It reads SOURCE, so it cannot claim the app is
accessible and must not be read that way; what it claims is that the decisions
here have not been quietly undone — which matters because **every one of them
is invisible when it is removed.** Live measurement is still the method for
anything new. Its own first run produced two false positives and both were
comments explaining the very absence being asserted, which is why it strips
them (`scripts/strip-comments.mjs`).

**A finding is a measurement with a date on it.** Two of the seven-pass review's
items needed no code at all: m1's clipped focus ring was fixed by v17.10.2 before
the fix was attempted, and m2 was closed by giving timeline blocks `role="button"`.
Re-run anything measured against an older release before acting on it.

**And m2 was not only closed by that — it was a warning.** "`[role="button"]`
matches nothing" is the same sentence as "no element in this app is currently
subscribed to those three rules", and the review's own note said so: *if C1 is
fixed by adding `role="button"` to blocks, this rule starts applying*. It read as
a benefit and it is one for a `<div>`. For the floor plan's `<g>` it shipped the
v17.9.1 teleport — see the `.mgt-glyph` note in the hover section. **A dormant
rule is a rule whose behaviour has never been observed**; treat "this selector
matches nothing yet" as a thing to go and read, not as a footnote.

**The skip link (v17.14.0).** v17.12.0's landmarks are the *programmatic*
bypass; this is the one a sighted keyboard user can take, and it needed a look
rather than only a wiring. It is a focus-revealed pill in the app's own chrome
vocabulary (`--r-pill`, `--accent`, `--text-on-accent`, `--shadow-btn-accent`)
pinned to the viewport corner, invisible until Tab reaches it — the only new
chrome in this version, and it costs nothing on screen until someone needs it.

Three of its rules are about a control that can be **present and useless**, and
none of them is visible in review:

- **Hide it by TRANSLATION.** `display:none` and `visibility:hidden` both make
  an element unfocusable, so the link could never be reached while looking
  perfectly correct in the source.
- **The target must be able to hold focus.** Following a fragment link moves
  focus to the target only if it can take it, so `<main>` carries
  `tabIndex={-1}` — `-1`, so it never joins the tab order. Without it the
  browser scrolls and the next Tab starts from the header again, which looks
  exactly like the link working.
- **It sits outside anything that goes `inert`.** A skip link inside an inert
  subtree is silently unfocusable, one element along from the live-region rule
  above.

`main:focus { outline: none }` because the ring belongs on the link you pressed,
not as a browser default drawn around a full-width region — which reads as the
whole page being selected. Both `.mgt-skip` selectors are in
`CRITICAL_SELECTORS`: losing either fails silently in opposite directions.

**A disabled control still has to say what it is (v17.14.0).** WCAG 1.4.3
exempts inactive components, and this app used that exemption to ship a
"Save booking" label at **1.30:1** — not dim, gone: an empty grey pill. The
exemption is about not forcing a *contrast bar* on a disabled control; it is not
a licence to delete the label. `--btn-disabled-ink` is per-theme, and the reason
is the general one: **`--btn-disabled` is `:root`-only and composites toward
whatever is behind it, so its effective colour flips with the theme even though
its declaration does not.** An ink that inverts the same way the composite does
(`--text-muted` was the obvious candidate) does not fix that — it swaps which
theme is broken: 4.59:1 light but 2.30:1 dark, against white's 1.30 / 6.42.
Measured live at 5.14:1 light and 4.60:1 dark, so it is no longer an exemption.

**The zoom lock is a decision, not an oversight.** App's runtime viewport sets
`maximum-scale=1, user-scalable=no` (the viewport effect in `App.jsx`). That
turns off pinch-zoom, which WCAG 1.4.4 counts against an app. Here it is a
deliberate POS choice, first recorded in `REFACTOR_LOG.md` under v17.3.2 and
re-confirmed by Patryk in S3 (2026-09-27) on these facts:
- It stops iOS zooming into a focused field whose text is under 16px. S3 counted
  29 of 30 text inputs at 16px or more (`mkInp` is `T.title`); the one the lock
  still protects is the header's Viewed date field (`T.lead`, 14px).
  v18.10.0's audit found two more drawn under 16px since (the inbox search at
  12px, the reply box at 14px). They keep their size for a mouse and take 16px
  under touch (`.mgt-touch-16` in `index.css`), so the lock is not their only
  defence. **A new text field under 16px takes that class.**
- It stops staff pinch-zooming the timeline's small text by accident.
- It removes the double-tap-zoom tap delay. That is why `touch-action:
  manipulation` is set only on the view switcher: undoing the lock means adding
  it to every control.
- Android honours the lock. Whether iOS 26 honours `user-scalable=no` has not
  been measured; that needs the hardware.
- MGT Scheduling carries the same lock (its `index.html`), so the two apps agree.

### External links (v18.0.0 phase 4) — the app's first, and its only one

The Integrations panel points at Vercel. Until then this app contained **no
external link at all**, and the skip link is the only internal one — so there
was no answer to "what does a link look like here" and the next one would have
invented a second.

**It is `color: var(--accent-text)` + `FW.semi` inside body copy, and nothing else** —
no underline, no icon, no chip. That is not a new treatment: it is the emphasis
treatment three surfaces already use for a name inside a sentence
(`HistoryPopup`'s author, `Settings`' count pill, `LayoutSettings`' add button),
so a link inherits a shape the app already reads as "this word matters" rather
than adding a fourth. (`--accent-text` since v19.1.0: `--accent` itself read 3.3:1 on a
card in Dark.)

**Always `target="_blank"` with `rel="noreferrer noopener"`.** This app is a
staff tool held open across a whole service on one tablet; a link that navigated
the tab away would drop the shift out of the app, and re-entry costs a full
reload and a Firebase re-sync.

**A link is not a button and must not be styled as one.** The distinction this
app needs is that a button acts on the restaurant's data and a link leaves the
app entirely, which is exactly the moment a shared appearance would be
misleading. `check:style` Rule 10 (an interactive control carries
`.mgt-hover-scale`) governs `<button>` and `[role="button"]`, so a plain anchor
is outside it by construction — deliberately, not by omission.

### Print (v16.3.0 · v18.4.0)
Two print-only sheets, both portalled beside `#root` and both **light in any
theme**: the day sheet (a list) and the timeline sheet (the grid). Neither uses
a `var(--…)`; every colour is a literal marked `@fixed-fill`.

- **The timeline prints in the screen's status colours** (Patryk's choice over
  ink-saving outlines): the LIGHT theme's `--block-*` fills with white ink, the
  status mark and the rail's flags on each block. So it needs
  `print-color-adjust: exact`, which is on the sheet's rule.
- **Geometry is percent of the chosen range**, so the grid fills the page it is
  given: a landscape A4 where the browser honours the named page, a portrait one
  where it does not.
- **Which sheet prints is `data-print` on `<html>`**, for one print. With no
  attribute the browser's own print is the day sheet.
- **In print, `html` and `body` are un-clipped.** The app's scrollport does not
  fragment across pages; without this nothing paginates.

### Room to type (v18.4.0)
When the visible area is short (`useShortViewport`, under 480px, which in practice
is a keyboard up on a phone or a landscape tablet) and somebody is typing, what is
not the thing being typed, or the thing being answered, folds away, and returns when
the keyboard goes.

- **It is a height, not "a keyboard is up".** An iPad in portrait has room above its
  keyboard and folds nothing.
- **Fold, never remove.** Every piece is a `Reveal` (or an eased width), so it plays
  out and back, and a folded piece is `inert`.
- **What was put away is named.** The folded WhatsApp header carries one button that
  says the most pressing thing behind it ("Change request"); pressing it closes the
  keyboard.
- **Nothing moves under a pressing finger.** A blur towards a control inside the
  folded surface (Send) does not unfold it.
- **A footer may fold too, where something else closes the dialog** (v18.6.0).
  Find a booking's Done row folds while its search box is being typed in
  (`Overlay`'s `footerYields`): the results had 83px of the tablet's 231 and get
  three whole rows. Only on a card, which a tap outside it closes; a phone's
  sheet has no scrim, so its footer stays.
- **A footed dialog** (`Overlay`, so every form) slims its Save row and scrolls the
  focused field to the top of its body with its label, which is also what gives a
  list opening under the field (names, phones, vouchers) room. The scroll runs only
  where the keyboard resized the layout, which is Android; iOS places the field itself.
  **An iPad's installed app is between the two** (v19.1.0): its page gets shorter and is
  still not short, so nothing folds, and the field goes to the top only when the keyboard
  took it out of sight.
- **The pinned title folds with it** (v19.1.0, Patryk): it is ~65px of the tablet's
  ~208, and the fields keep the room they had when it scrolled away. `headerKeep` is
  the part that stays, Find a booking's search box. It folds MOUNTED, never as a
  `Reveal`: the dialog is named by that title.
- **What opens under a row and is typed into brings itself into view** (`useIntoView`,
  v19.0.0): Settings' PIN boxes and Add someone, which on a phone opened under the fold.
  Nothing on the tablet, where the rule above places the field.
- **The WhatsApp inbox** folds its title bar, the list's toolbar, the conversation
  list (two panes), the conversation's chips and actions, the linked booking, the
  request banner and the draft. The thread and the reply box stay.

### The sticky hour ruler (v18.14.0)
Scrolled to tables 6–13 the ruler used to be 198px above the screen, so a late
booking could not be read against the clock. It now sticks to the nearest scrollport,
which is `main` with the lock on, a pane in a split, the body with it off: one
mechanism in all three. The now-pill rides it; the now-line stays with the rows.

- **A strip of its own above the rows**, not part of the grid, because the grid's
  horizontal scroller clips both axes. An inner is held at the grid's `scrollLeft`,
  so during a fast fling it can trail by a frame and settles at rest.
- **Opaque**, `--tl-ruler-bg`, because rows pass under it: the card's fill over the
  page, written out. A surface that carries data is opaque.
- **The scrollports carry no top padding**, a spacer child instead. Chrome measures
  sticky from inside that padding, which showed a sliver of rows above the ruler.
- **A dragged block paints above it** (z 30 against 20), and a drop never lands on a
  row hidden under it.
- **In an installed app it stands under the strip** (`.mgt-edge`, 12px) when the page
  itself is what scrolls (v19.0.0): at the very top, half of the hour labels were under
  it. `--edge-h` says how much the strip covers, 0 in a browser tab and inside `main`,
  which starts below the header; anything new that sticks to the page's top reads it.
- The notification strip still scrolls away, Patryk's v17.5.0 decision. A swipe that
  starts on the ruler does not pan the grid.

### The grid's two tints (v18.14.0)
The Timeline's rows were one ground, so a row's kind was only a word or a badge at the
far left. A tint is a decoration under the blocks: it never carries a status, and a
booking keeps its own colour on it (Patryk, 2026-11-01, against changing the blocks).

- **The Unplaced row is rose**, `--tl-unplaced-bg`, the red of its word and its dashed
  line, in both columns. It is `unplacedEdge`'s fill, so it stops on the dashed line and
  eases with the row. "Unplaced" reads 6.62:1 on it in Light and 7.21 in Dark.
- **The indoor rows are a shade of the indoor purple**, `--tl-indoor-bg`, 8% in Light and
  12% in Dark, on the grid row and its label, so the zone is one band. Written from
  `--tbl-ind-rgb`, so the two cannot drift. It is the row's resting ground: a drag's hint
  replaces it and hands it back. "Tint indoor tables" turns it off, per device, on by
  default. White on an indoor badge, whose fill lets the tint through, reads 5.92:1 in
  Light and 6.05 in Dark.

Both are screen only. The printed Timeline is drawn by `TimelineSheet` and has neither.

### Two-line blocks (v18.14.0)
A block used to lose its time on any day where one block could not fit the chip
beside the name, and the ring and flags then cut the name shorter still. At 1.5× a
90-minute block is 162px against the 180 that takes, so that was the normal service
night: 7 of 17 names cut, no times. Now such a day is two-line, and **a block always
shows its time.**

- **The day decides, not the block.** `chipsOn` stays all-or-nothing: one line only
  when every confirmed and pending block fits, or the grid reads mixed (v16.0.0).
- **Line 1 is the name alone. Line 2 is time, ring, status, flags**, with the Assign
  handle still the block's full height at the right. Line 2's start takes the name's
  place in `visibleRail`, so the ring and flags drop in the ladder's order as before.
- **The insets are the one-line block's** (Patryk): 6px at the left, the same at the
  name and the chip, and top and bottom even. They are even to the ink, measured:
  4.5px above the capitals and 4.5px under the chip, with the ring running a pixel
  past it. The chip is the one-line block's chip, untouched: a time is the same object
  wherever it appears. Line 2 is always 18 tall, so a block with no ring keeps the
  name where its neighbours have it.
- **Seated and completed blocks stay on one line** (Patryk, v16.0.0 stands).
- **What gives way to the name:** the fold, 14px on one line, 11 on two, 8 inside a
  3px border, because the fold cannot leave the padding box and the name's inset does
  not move. And `ClashBand`, which drops 3px onto the bottom border so it clears the
  time's digits; its dark casing is what keeps it a stripe there.
- **It eases both ways**, on a zoom or a status change: the chip, ring and rail close
  on horizontal `Reveal`s as line 2 opens, and the name rises because the group is
  centred. The fold's size and the band's drop take the same `M.reveal`.
- **Each mark on a block eases in and out on its own (v18.14.0, Patryk).** The flags,
  the clash mark, line 2's ring and the "~Nm" pill each hold a slot, a horizontal
  `Reveal`, in rail order (`RAIL_KEYS`), so one that arrives or leaves opens sideways
  and the name slides with it. The slots take the chip's speed, so on a zoom a flag and
  the chip are the same fraction of the way at every frame: measured 26% at 138ms.
  Three things take no room. The note corner stays mounted at nothing and grows from
  the block's own corner on `M.reveal`, with its pencil fading. The warning border is
  always a solid border of 0 or 3px, and the clash band fades on a leaving copy, both on
  `M.move`, because nobody pressed anything and the two are one change. Under the OS's
  reduced motion the widths snap and the colours and fades stay, like every other
  Reveal; "Reduce animations" takes all of it off. The print sheet draws none of this.
  A List card's flags do the same (`FlagSlot`), with their 8px inside the slot, because
  a flex gap stays beside a flag folded to nothing, and the box's negative margin hands
  the last one's back, so the card's measured columns do not move. The alert a card
  carries opens the same way, and the card's rim takes M.move like a block's, but only
  its COLOUR eases: the width and the padding that pays for it change in one step while
  the colour is the plain border's. A browser snaps a border to whole device pixels and
  runs padding smooth, so easing the two together shook the content by a pixel.
- **What arrives in a row with a gap brings the gap with it (v18.14.0, Patryk).** A
  `Reveal` is a flex item even while closed, so the row's `gap` would pop while the thing
  eases. `RowSlot` takes the gap back with a negative margin and carries its own inside
  the ease, so at rest it sits where a plain child did and closed it takes no room. Its
  content keeps its width and is clipped, so a label cannot wrap on the way, and the
  leaving copy is inert. The form's status buttons hold one fixed order on these slots,
  and each of them, Clear and "was:" ease on `M.reveal`. A sideways fold cannot ease the
  row's HEIGHT, so a row whose slot is the tallest thing in it reserves that height.
- **A row somebody removes folds, and what sits below slides (v18.14.0, Patryk).**
  `FoldRows` is the list for a surface with no FLIP: People, the quick-reply templates,
  reminders, tags, special days, standing bookings and the duration tiers. A newcomer
  opens on the same `ROW_FOLD`, where a List card arrives at full height, because FLIP
  slides the List's cards and nothing slides these. Pinned countries are chips, so with
  a `gap` the same list opens sideways on `RowSlot`. A list that empties hands over to its
  empty line, which opens as the last row folds.
- **An answer being re-checked leaves at once and keeps its room (v18.14.0, Patryk).**
  "Never show a stale answer" is about the answer. `TablesPreview` takes the form's
  tables to opacity 0 in the frame the check starts, holds their room so nothing beside
  them moves, and fades the next answer in where they stood on `M.move`. A sentence that
  depends on the answer ("was:") waits for it, as the availability line's band does.
  Where the answer would stand it says "Checking…", past the grace (v19.1.0), unless the
  availability line is saying it. **A check never opens a row of its own**: the one the
  forms had, "Checking table availability…", moved everything under it twice a check.
- **A window opens at the height it keeps (v19.1.0, Patryk).** Where what it shows waits on
  a slow answer, the page dims at once and the card stays undrawn (`Overlay`'s `waiting`)
  until the answers are in, then arrives whole. Past `--t-tap` the words say what is
  awaited, in the middle of the screen; a quick open shows none. The wait has a ceiling
  (`OPEN_WAIT_MAX`, 1s), and what is still missing then has its room kept ("Looking for
  other times…"). A new window whose height follows an answer does the same.
- **A typed 60-minute booking at 1×** (about 79px) has less room than the chip, which
  is cut at the handle rather than dropped. It is the one place a time is cut.

### The row warning (v18.14.0)
The row under a dragged block says what the release will do. A busy row used to look
exactly like an empty one, and a drop there moved two other parties.

- **Blue, amber, red.** Blue is free, `--bg-ac-hover` as it always was. Amber is
  `ALERT_TONES.warn`: the drop goes through and moves somebody. Red is
  `ALERT_TONES.danger`: it will be refused. The tint is on the row and the words are
  in a pill at the row's left end, in `sz.legend`, so Larger text carries them.
- **The pill is the role's tint over the ruler's opaque surface**, with the role's
  border as its edge. The row wears the same tint, so a tint alone would leave the
  words floating, and a tint over a block is unreadable. Measured in
  `tests/contrast.test.js`, because that surface is not the registry's `BASE`.
- **Above the dragged block**, z 31 to its 30, because a party that starts at the
  left of the view would otherwise cover its own warning. Sticky, so it stays in view
  at any zoom.
- **It never stops the drop.** Patryk chose straight through: the words are the
  warning and Undo is the safety. The tint eases on `M.tap` and the words fade on
  `--t-move`, both ways.
- **A row checks itself when the finger rests.** With the Optimiser on, "Moves …" is
  a guess, because the real answer is too heavy for a drag. Amber shows at once;
  after 200ms of a still finger the real plan runs once for that row, and a wrong
  guess turns red, or free, or names everyone that plan re-seats. Still, not merely on the
  row: within 8px, which a moving finger leaves, so nothing holds a frame during a drag.
  A check that agrees changes nothing on screen. One that does not fades the new
  words in on `--t-move`, because they replace the old ones under a stopped finger
  and that change is the news, and the tint eases as it does on any row.

### The cell marker (v18.16.0)
An empty quarter hour on the Timeline starts a booking at that time, with its table as
the preferred one. The grid shows the offer as one marker: the quarter lit in
`--bg-ac-hover`, the row warning's "free" blue, and a chip beside it.

- **The chip is the table's badge and the time on the hour pill** (`CellChip`): each
  drawn as it is drawn where it lives, the label column and the ruler, so the chip
  introduces no new mark. No drawn "table" icon, by the icon set's reuse rule. The chip
  carries the ruler's opaque surface as its own ground, because it floats over whatever
  is beside the cell and both fills are translucent; `tests/contrast.test.js` measures
  them on that ground.
- **Beside the cell, never on it**, so the lit quarter stays visible, and on the left
  of the cell where the right would run off what is on screen.
- **A mouse hovers and clicks; a finger taps twice.** A finger has no hover, so its
  first tap selects the cell and shows what the second will do. On the pass, with wet
  hands, a stray touch on the grid must not open a form (Patryk). The selected marker
  is a real button, cell and chip together, so the second tap has the row's height to
  land on. A press anywhere else or any scroll lets it go. A scroll lets a hovered
  marker go as well: the grid moves under a mouse that has not, and the chip must
  never name a cell a click would not book.
- **It follows the pointer without a transition and fades at its ends**: under a mouse
  it is direct feedback, like a hover tint, so a move from cell to cell is instant; it
  arrives on `mgt-appear` and leaves on `mgt-ghost-out`.
- **One marker, outside the grid's render**: it keeps its own state and is told where
  to be through a handle, so a pointer crossing cells never re-renders the rows.
- Offered only on the row itself: not over a booking, a waitlist ghost or a blocked
  span, not past the last start, not on a closed day, and not in the Unplaced row.
  "Tap an empty cell to book" in Settings → App turns it off, per device, on by default.

### The time drag (v18.16.0)
A block dragged sideways along its row takes another time and keeps its tables. The
table drag is the same gesture going the other way, and the two share everything a
hand can feel: the arm, the lift, the row warning, the Undo.

- **One direction per drag** (Patryk). The first 6px decide whether this is a table
  drag or a time drag, the larger travel wins, and it stays that until the release. A
  diagonal hand cannot change a party's table while it is moving their time. A tie
  goes to the table drag, the older gesture.
- **It moves by the quarter, and glides between quarters.** A table drag follows the
  finger pixel for pixel (transition `none`); a time drag has only 40 places to be,
  so the block steps and each step eases on `M.tap`. Less than half a quarter of
  travel is no move, so a block that is picked up and put down has not changed.
- **A pulse on every step** (`pulse`, "Vibrate on drag"), and one more when a new
  time lands. Under a finger the chip is easy to cover; the hand counts the quarters.
- **The block carries the cell marker's chip**: its table's badge and the time it
  would get, at the block's leading edge, which is the start the chip names. It is a
  sibling of the block, opaque on the ruler's surface, because the block itself is
  drawn at 0.85 while lifted and clips its content. It arrives on `mgt-appear` and
  leaves on `mgt-ghost-out`, and after the release it fades where it stood while the
  block lands under it or eases home.
- **The row says what the release will do**, in the row warning's three tones and its
  pill, once per quarter: free, "Moves Ana" (checked against the real plan when the
  finger rests), or red with the reason. Two things only a time drag says: the form's
  own sentence for a start outside the day's hours, and "Kitchen busy at 20:00" in
  amber, which warns and refuses nothing (Patryk).
- **The release**: the lift comes down on `TL_SETTLE`. A landed time moves the block's
  `left` while its offset eases to zero on the same curve and duration, so it stays
  where the finger left it; a refusal eases it home and says why in the refusal toast.
- **The Undo pill is compact** (Patryk): `Marcos Vidal · 19:00 → 19:30`, then
  ` · moved Ana Ruiz` when the write re-seated somebody. A table drop keeps its sentence.
- **What a move did besides the move is a clause on its pill, never a toast over it**
  (Patryk, 2026-11-10): ` · reply drafted` when the new time was put in a WhatsApp
  guest's reply box, ` · guest's WhatsApp window is closed` when it could not be. The
  booking form's edit says it the same way, on "Booking updated", added when the write
  lands (`noteUndo`). It was first a toast: the toast slot ranks above the pill, so it
  hid Undo for 3.5 of its 10 seconds. The toast is kept only for a landing that finds
  its pill gone.
- **Near the left or right edge the grid scrolls under the block**, the table drag's
  edge scroll on the other axis, with the ruler kept in step in the same frame. It
  stops at the grid's own end.
- Not for a seated party (its time is when it sat down), not from the Unplaced row
  (no table to keep), and not for a finished booking.

### Larger text (v18.14.0)
A switch in Settings → App for the person on the pass who struggles with small text.
It is this device's, like zoom: it answers one screen at one distance, so a phone must
not inherit it from the tablet, and no field joins the stored prefs.

- **Names, times and table numbers go up two steps** (11 → 14, 10 → 12, 11 → 14), and
  the rest of the Timeline one (the "Unplaced" word, BLOCKED, the legend). Icons stay:
  they are read by shape, and they are what the `FLAG_PX` budget is counted in.
- **Rows are 52px, a block 44.** That is Patryk's trade, a table fewer on screen for
  it: 4 at 507 where normal size shows 5, 5 at 570 where it shows 6.
- **One geometry, `sz`,** so a block cannot disagree with its row: both sets in one
  place, and every width in the large one measured, not scaled.
- **The ring grows with its digits** (22px). The negative margin that keeps the name's
  row its own height still holds, because 22 less the name's 17 is the same 5px.
- **The change eases both ways**, on the rows' `height`. The Settings sheet is over it,
  so what is seen is the page settling behind the blur. The type steps, because text
  cannot ease without reflowing every name for 385ms.
- **The legend under the grid names the day's flags too (v19.0.0, Patryk):** icon and
  words in the muted ink, after the pills and in their row, only the flags a booking of
  the day carries. Not pills: a pill there stands for a block's colour, and a flag has
  none. One that comes or goes on the day on screen opens sideways (`FoldRows`); a day
  change replaces the list. The note corner leads it (`NoteCornerIcon`: the corner is
  white on the block, so the legend draws it in ink).

### Fit height (v19.1.0)

A view can take the height the screen has. **While Fit height is on, the title bar and date row stay in place in every
view at every size** (Patryk), so changing the size never moves them. The Timeline fits with its ROWS, in full screen from
the start and in the normal view when asked, because the normal view opens at the 44px rows it always had (Patryk): from the device's Smallest row (32, settable 28 to 44) to 72, where they stop rather than draw huge blocks. **The normal
row, 44 (52 with Larger text), is where the legend goes**: it stays while the rows can keep that height beside it and
folds away when they cannot. **Under 41 (49) a row is short and its block has one line.** What no longer fits leaves in
this order (Patryk): the Assign handle, the flags, and the start time last. Nothing else on the block changes size, so a
name reads the same in a 32px row as in a 72px one.

**The Plan does it with its scale**: the floor is drawn as large as the height or the width allows, and stops where a
60cm table is 33px, the smallest a finger should aim at; past that the view scrolls (Patryk). What is written in a table
is drawn up to 1.3 times larger to make up for the scale, and "until 19:30" is then "to 19:30", the word at 8 units beside the
time's 10: the time is what is read, and at one size the two filled a small table from side to side. The status mark is then
`IC.inline`, or its feet stand across a 60cm table's edge. **A button beside the legend draws it at the width of its card
instead** (Patryk), as it was before Fit height, and the view scrolls: a toggle, dark while on as Follow is, kept apart for
full screen, and gone where nothing is fitted (a phone, Fit height off), since the floor is that wide there already. The List only pins its header, and its bookings scroll.

**A height set by hand wins** (Patryk): − and + step the rows by 4px between 28 and 96, and the lower edge of the table
column drags them. **The button between them swaps two answers**, Fit from any height and the normal height from Fit; so
does a double-click on the edge, and Settings' Timeline switch is the same thing. Kept on the device, apart for full screen.
In the full-screen bar the zoom's − and + stand right beside these, so each middle button carries the way it stretches: ↕ for
the rows, the same mark turned (↔, `WidthIcon`) for the hours. Not on a phone, whose bar it would make a line taller at 390px.

**What nobody asked for resizes the rows, what somebody opened does not**: a notice does, once it has finished folding,
on `M.shift`; the Summary does not. **The rows never move under a finger.**

### The full-screen card (v19.1.0, Patryk)

An expand button makes one card, or a split's two, the whole screen, and the same button, Escape or a tablet's Back puts it back (⇧F both
ways). What stays is one thin bar of `H.chrome` controls: day, Today on any other day (in Follow's place,
which only today has), the Timeline's own, a bell and a chat mark with their
counts, the view button, Walk-in, + New, the way out. **The view button** (Patryk) is one round button wearing the current
view's mark over a menu of the three, because the tablet's bar has 70px free and the header's three words need 220. It
stands after what is waiting, so an arriving notice never moves it, and in the same place in all three views; on a phone it
is beside the way out, on a first line that holds the day and those two alone, so the corner is the exit on every day. **A split keeps both views** (Patryk) and has one button, a 40px circle after its
tools in the header, never one per pane; the view button's menu then ticks both and holds those tools under a line. The bell and the chat mark are there only with something waiting, and the notices
open under the bar on the bell's tap, all of them whatever the fold limit in the normal view. **A save that did not land opens them by itself**, and
they fold again once it is settled: the booking has just gone back on screen to what it was, and one more on a count says nothing. No legend and no hint, whatever the height. It is another page rather than a move,
so it fades in on `M.dur.move` in both directions, as a day change does, and **nothing else moves**: the page holds
`mgt-still` for 600ms, from the press and again from the browser's own resize, so the rows are drawn at their new height. **An iPad's Safari keeps its own bars** and the card fills its page: Safari's
full screen draws a ✕ and the clock over the bar's first two buttons. **The button takes no line of its own where it
can be helped**: a card's last control, the header's on the compact layout, beside the connection dot on a phone. The List has no
toolbar, so there it ends the tag chips' row.

### The strip round an iPhone's camera (v19.1.0)

iOS gives it the colour of a THIN fixed box at the screen's top edge, and where it can read none it keeps the last one
until the app restarts. `.mgt-edge` is that box for the page. **A phone's window brings its own** (`.mgt-sheet-edge`, 12px
in the window's fill, over padding that is there anyway), because a box as tall as the screen gives no colour; at 6px it did
not work. **Nothing as wide as the screen and transparent waits at the top edge**: the refusal toast's layer did, and hid the
real one, so it rests 12px down (`EDGE_CLEAR`). So a new full-screen surface on a phone brings a strip, and its top padding is
never under 12px. The WhatsApp inbox has none, since its title bar starts 10px down. **Safari does the same behind its own bar at
the bottom**, so a phone's window has one there too (`.mgt-sheet-foot`), masked out: iOS reads the colour and nothing is drawn.

**Round its keyboard bar it is `<body>` that shows**, 79px of it between a form's buttons and the keys. So `<body>` takes
the fill of the phone surface on top (`data-ground`: the inbox, a window, the lock's cover), and a new one names its own.
An iPad's keyboard is as wide as the screen and shows none of it.

**On an iPad the strip is exact at a start and near after a change of theme**: iOS stops reading the box at the first tap, so
the app puts a new one in place, and iOS then shows the page through with an eighth of the old colour in it, the clock's ink
turned with it. An exact colour comes back with the next start. Until v19.1.0 the whole strip kept the old theme.

### The compact layout (v18.14.0)
Below 640px tall on anything that is not a phone (`isCompact`, `lib/compact-shell.js`)
the shell gives its height to the grid. The tablet on the pass is 998 × 507 with
Chrome's bars and 998 × 570 without; a laptop's browser window is about 650. It took
the first table row from 253px down to 162, which is 5 tables on opening instead of 2.

- **What goes, on every view:** the subtitle, the 16px under `main`, the date
  controls' 9px drop. The name steps down to `T.title`, the Summary's headline row
  is the date controls' 40px, and the gaps around them step down a notch.
- **What stays: 12px above the header (v18.14.2).** An installed app paints
  `.mgt-edge`, 12px tall, over the top of the page, so a smaller padding puts the
  top of the header's buttons under it. 8px did, on the tablet's installed app and
  not in its Chrome tab, which has no strip. At 998 × 507 the 4px cost no table row.
- **What moves, on a lone Timeline only** (`toolbarFolded`): Follow and zoom into the
  header, first among its controls, right before Timeline / List / Plan (v18.18.0; after
  the name until then, which put them on the opposite side from every larger screen).
  There the reset button is "2x" and not "2x · Whole day" (`terse`, v19.1.0): beside WhatsApp's
  button the words wrapped the header, and a zoom moved the Timeline 44px.
  They ride a horizontal `Reveal` held to its `end`, so they leave and return with the
  view and stay still while their left edge folds. Where the controls take a line of
  their own (today, at 998 × 507) Follow and zoom lead that line, and the switcher
  moves 285px off the left edge v18.4.0 gave it: Patryk chose that knowing it.
  Optimiser and Reshuffle go into the opened Summary, left of its own actions, the
  side they have in the toolbar. In a split each pane keeps its own toolbar.
- **The inbox gets the same treatment (correction 9, Patryk):** a conversation is
  there to be read. At 998 × 507 the title bar, the filter row and a header that
  wrapped left the message no height at all, with a draft open. So with two panes
  the panel takes the screen less 8px each way, Select, Needs action and search join
  the title row, and the number leaves the conversation's header, because the list
  beside it shows it.
- **Why Optimiser is the half that goes:** in the evening the whole toolbar is 433px
  and the header has 352 left. The Optimiser has switched itself off by then, so
  it is the half nobody reaches for mid-service.
- **It is a breakpoint, not a transition**, like `isMobile`. A screen does not change
  height in service, and on Android the keyboard can only flip it behind a modal.

### A control keeps its side (v18.18.0)
A button that sits at the right on a large screen stays at the right on the tablet and
the phone, as far as the room allows, and the same for the left. Patryk asked for it on
2026-11-20 for muscle memory: whoever learned No show at the right of the row on one
screen reaches to the right on the next. **It is a preference, not a rule**, so
`check:style` does not hold it, and a layout that cannot keep a side may give it up.

- **The pattern: the trailing controls are ONE group with `marginLeft: "auto"`.** On
  one line that is the layout `justify-content: space-between` gives. Once the row
  wraps it is not: `space-between` puts a lone item at the START of its line, and
  buttons placed one by one after a sentence each land wherever the wrap leaves them.
  A group wraps as one and keeps the right. If the group can wrap inside itself, give
  it `justifyContent: "flex-end"` too.
- **Its mirror, for a trailing item that cannot take the margin:** a `RowSlot` already
  spends its margin cancelling the row's gap, so the row packs to its end
  (`justifyContent: "flex-end"`) and the item before it takes the slack
  (`marginRight: "auto"`). Assign's and Walk-in's Clear, and the opened Summary's
  actions, are built this way.
- **Measured at 375 × 812:** on the banners (commit 17), Running late put No show at
  the left and its ✕ at the right, 164px apart, and Not on the grid put Assign at the
  left. In the forms and Settings (commit 18), an edit's Back and Save, Backup's
  download, the kitchen limit, Drag hold and Admin's Open the log all started a second
  line at the left; at 320 a new booking's Back and Save did too. After, each ends at
  its row's right edge. At 998 and 1440 nothing moved, because none of them wrapped.
- **Not a flip:** controls that sit at the left on every screen stay there when they
  wrap, which is their side: the two late-booking steppers in Settings → General.
- **In Settings, what a person acts with is at the right of its row (v19.0.0, Patryk).**
  Admin's people are one line: name and email, then the level menu, Capabilities and
  Remove as one group at the right (the menu took `mkInp`'s whole width before, so a
  person was three lines, 176px against 76 now). The group reserves its armed width
  (`PERSON_ARMED_W`), so the first tap of Remove moves nothing, on the phone either, where
  the group wraps under the name. PIN login's row does the same (`ROW_ARMED_W`), and where
  that is more than the row (a phone, with Release there too) Remove reserves its own armed
  width, so the group is wrapped before the tap and not by it. Invite, the menus named beside them, PIN login's and a
  module question's buttons, + Add tier, Issue voucher, WhatsApp's Refresh and a
  reminder's Edit and Delete follow it, and so do the PIN devices' state ("Unlocked by
  Ana", "Locked") and Lock all PIN devices under them. **Of two answers the one that acts is last**, as in
  the dialogs (Cancel, Save PIN).
- **Two places that give it up:** the phone's bottom bar, which holds Walk-in and
  + New where a thumb reaches them (v18.2.0, Patryk's choice), and the switcher's left
  edge on the compact header, which Follow and zoom take (The compact layout, above).

### Press feedback — universal, opt-OUT (v17.8.0)
Every `button` dips to `scale(0.96)` on `:active`; `.mgt-hover-scale` buttons dip
to `1.02` from their lifted `1.08` so the travel stays proportional. Both are in
`src/index.css` next to the hover rule.

- **The specificity is load-bearing.** `.mgt-hover-scale:hover` is (0,2,0), so a
  plain `button:active` (0,1,1) LOSES and the press is invisible on desktop —
  a mouse user is always hovering the button they press. The shipped selector is
  `button:active:not(:disabled):not(.mgt-nopress)` = (0,3,1). Don't "simplify" it.
- **`.mgt-nopress` is the opt-out**, for controls that are inert but NOT
  `disabled` (TableGrid's blocked cells) — animating a tap that does nothing is
  a lie about what happened. Same principle as withholding the hover lift there.
- **iOS needs the touch listener.** Safari only delivers `:active` when a touch
  listener exists somewhere on the document; the empty passive one in
  `index.html`'s boot script is the only reason this works on the tablets.
  Remove it and the whole effect silently becomes desktop-only.
- Inline transforms still win by design (TimelineView's drag `translateY`).
- **v17.10.1: the PLATFORM tap highlight is suppressed, and the app owns 100% of
  its press feedback.** Chrome's Android default `-webkit-tap-highlight-color` is
  `rgba(51,181,229,0.4)` — Holo blue — and it is painted as a **rectangle over
  the border box, ignoring `border-radius`**, so every pill in the app flashed a
  blue rectangle on touch. Killed on `:root` (the property inherits). It was also
  the only feedback the two non-`<button>` tap targets had, so both gained the
  app's own language, and **which one they get is the v17.9.1 rule again**:
  `.mgt-ac-row:active` gives a **tint** to containers of controls (List card,
  Summary, autocomplete rows, the strip's lid, the `AlertPanel` toggle) — a scale there would shrink the
  card under the button you were aiming at, because **`:active` matches
  ANCESTORS of the pressed element**; `.mgt-blk:active` gives the **dip** to the
  timeline block and waitlist ghost, which are leaf controls. Target `.mgt-blk`
  rather than widening the rule to `.mgt-hover-scale` — several containers of
  controls carry that class too.
- The older `.mgt-press` brightness dim stays and composes — `filter` and
  `transform` are orthogonal.
- **v18.4.0 (Patryk): a WIDE ROW takes the tint, and neither the lift nor the
  dip.** Both are proportions: at 96% a row 1,000px wide pulls its text 20px in
  from each end and back, which he reported as the "Completed & cancelled"
  title looking sharp on a tap, and at 108% a 690px search result grows 28px a
  side. So a `<button>` that is a row (it spans its container and you read
  across it) carries `mgt-ac-row mgt-nopress`, its resting fill in `--row-bg`
  and its tint in `--row-bg-hover`, with no inline `background`: every
  `Collapsible` header, the Summary's headline, the Find a booking results, the
  More popover's day rows, the Activity log's booking rows, the Admin tab's
  people, and the Plan popover's bookings. This widens `.mgt-nopress` from "an
  inert control" to "no transform on press", which is what its rules always
  did. Compact controls keep the lift and the dip. `tests/row-press.test.js`
  reads each of those tags.
- **A `Collapsible`'s count and subtitle ease with its body** (v18.4.0): one
  `Reveal` each on the body's clock, the count a horizontal one. They mounted
  and unmounted bare, so the count vanished on the tap and the header jumped by
  the subtitle's line while the body was still easing.

### Drag to reorder (v18.19.1)
Patryk, 2026-11-27: the lists in Settings → Layout whose ORDER the optimiser reads
(size, combo and swap rules, the tables of a zone, Prefer, Anchors, a join group's
chips) move by dragging. The mechanism is `useDragReorder` (src/hooks), the
arithmetic `lib/reorder.js`.

- **A grip, not the row.** ⋮⋮ (`GripIcon`) leads the row and drags the moment it is
  touched: `touch-action: none` is on the grip only, so the rest of the row scrolls
  the page and its steppers still tap. A hold on the whole row was the alternative
  and was turned down: a slow tap on a stepper would start a drag. A press that
  does not travel 4px is a tap, which only focuses the grip.
- **The grip takes no hover lift** (`@no-lift`): it moves with the finger, and a
  1.08 scale under a grab makes the row jump as the drag starts. Quiet: no fill,
  `--text-muted`, the chip's height.
- **In and out.** The lift is the row's resting ground (its two layers, `--bg-soft`
  over `--bg-sheet`, so the text keeps its contrast and nothing shows through) plus
  `--shadow-popover`, eased on `M.tap` both ways. The others slide to the slot the
  dragged row is over (a FLIP on `M.dur.move`), so the list always shows what a
  release would save. On release the row settles from under the finger into its
  slot, then the order is saved, once. Escape or a cancelled pointer eases it back
  and saves nothing; a lost capture does only when it cannot be taken back while
  the button is down (with the button up it IS the release, and saves). Under
  reduced motion nothing slides or settles.
- **In a column the LEADING edge decides**: a row passes the one above once its top
  edge crosses that row's middle, and the one below once its bottom edge does. A size
  rule is tall and is grabbed at its top, so by centres a drag up had to carry the
  pointer past the whole row above (measured: 190px and no swap).
- **The keyboard path**: the grip is a `<button>` named for what it moves ("Move size
  rule 2, party of 3 to 4"); ↑/↓ moves the row one place (←/→ too in a chip row) and
  focus follows the row.

### Undo in Settings (v18.19.1, every tab v18.20.0)
Patryk, 2026-11-27: every change made in Settings can be taken back, one step a
press, back to when Settings opened, in ONE history for the whole dialog
(`useSettingsUndo`, `lib/settings-undo.js`). v18.19.1 covered Layout; v18.20.0 every
tab, and the modals raised over Settings (special days, the reminder editor, the
capabilities grid). Kept out, by Patryk: Delete customer, Issue voucher, Backup, the
log, Remove person and the invitations, WhatsApp's Disconnect and Check usage.
- **The sentence is the control's visible name and what happened** ("Daily cutoff
  changed", "Vegan added for Raúl Méndez", "Voucher YFCN-ZPSX voided"), **with the
  tab first while you are on another** ("General · Daily cutoff changed"). An Undo
  does not switch tabs.
- **The pill is the app's Undo pill** (`ToastPill`, a neutral dot, the sentence, an
  accent Undo), **in the dialog's footer, CENTRED, with Close in the right column**
  (`SettingsUndoToast`; the footer is a `1fr auto 1fr` grid). It was first drawn
  where the refusal toast floats; measured on DEV, that covered a row of the tab body
  on the phone and the tablet, and a pill that stays put turns a tap on that row into
  an Undo. Then at the footer's left; Patryk asked for it centred. The grid centres it
  on the dialog while it fits and moves it left of Close when it does not (a phone's
  longest pill), so it never covers Close. Inside the footer rather than fixed over
  it, so it moves when the card eases its height, and Tab reaches it.
- **No timer.** It stays while there is a step to take back and names the NEXT one
  after each press; with none left it fades, keeping its text and its look as it
  goes: the neutral dot and the Undo button, which then does nothing. Only a
  refusal is amber with no button (v18.20.0 /code-review: the last Undo and Close
  faded it in the refusal's look, measured on DEV).
- **Taps on one control in a row are one step**, matched by the setting, the leaf
  the save changed and the control that made it, never by time. A step taken back to
  where it started is gone. Two switches writing one value (Automatic dark mode, then
  Dark mode) and a list's item taken off before another is put on (a guest's VIP,
  then Allergy) are two steps (v18.20.0 /code-review: they merged, measured).
- **Refuse and say why**: when the stored setting is no longer what this device wrote,
  the pill says "Changed on another device, can't undo" in the warning tone for 3.5s,
  the refusal toast's time, drops THAT setting's steps (each older one chains from
  it) and then names the next step of another, or fades with none left. An Undo the
  setting's own writer refuses says "Couldn't undo that change" the same way
  (v18.20.0 /code-review: it did nothing and said nothing).
- **On a phone the footer is always 46px**, the two-line pill's height, so a step
  arriving never grows the dialog (v18.20.0, Patryk; measured: Close 40, the pill 46).
- Ctrl+Z / ⌘Z does the same while Settings is open, never inside a text box.

### The lock screen (v19.0.0)
PIN login's lock (`LockCover`, `LockScreen`, `PinPad`). **A SCREEN, not a modal**: it
covers the whole app on `--bg-app`, opaque, so nothing of anybody's day shows through,
and it does not use `Overlay`, whose blurred scrim would blur nothing here and spend one
of the four blurs. Its card is the login screen's (`--bg-sheet`, `R.auth`, the sheet's
border and shadow) WITHOUT the login card's backdrop blur, for the same reason.
- **The cover is App's and synchronous; the screen is lazy inside it.** A lock shows the
  opaque cover in the frame it starts, so the chunk loading never lets the app show.
- **It fades in over an app that was on screen and is simply there at boot**
  (`mgt-scrim-in` / `-out`, `--t-move`): a fade-in over an app that was never shown would
  show it. Leaving, it takes no taps (PopupShell's rule) and the key guard is off.
- **A device that wakes with a lock due is covered while it reconnects** (the hold,
  `lib/lock-hold.js`): at once, with no fade, and blank but for "Reconnecting…". Then the
  lock screen; or, after five seconds with no network, the app as it was, because offline
  nothing locks by itself.
- **z 600, the one layer above the refusal toast (400)**: a refusal is about the app,
  and nothing of the app shows over the lock.
- **What is under it is closed, not only hidden**: opaque answers the eye alone, so
  everything the app draws is `inert` while the lock is up (`UnderLock`), and neither
  print sheet is in the page. A screen reader, Find in page and Cmd+P get nothing.
- **Keys and buttons are `H.pad` (64)**: twelve round keys in a 3-column grid, `T.display`
  digits in the quiet button's registered look, Back bottom-left, Delete bottom-right.
  The four dots are 14px rings in `--text-secondary`, filled as digits arrive, and they
  SHAKE after a wrong PIN (`mgt-shake`, sideways only, `--t-shift`; both reduced-motion
  rules remove it, and the status line still says why). They shake FILLED and empty when
  it ends, or when the next digit is typed.
- **The email form keeps clear of the keyboard**: the cover pads by what the keyboard covers
  (`useKeyboardInset`, both ends), so the card is centred in what can be seen and scrolls
  inside the cover where it is taller (an iPad in landscape: 428 in 402).
- **Every tap is at once** (`html { touch-action: manipulation }`, the whole app): the tablet
  held a tap back about 200ms for a possible second one, and lost quick digits. Scrolling and
  pinching are unchanged.
- **A digit and Delete count when their own finger lifts** (`liftPress`, Patryk), so two
  thumbs can type a PIN: a browser makes no click of two touches that overlap, and both
  digits were lost. A finger that moves more than 16px types nothing: it slid off its key,
  or it is scrolling.
- **The pad never greys for a check** (80 to 200ms: greying twelve keys and bringing them
  back was two flashes on every fourth digit). It greys for a PIN that cannot be typed, and
  through `filter: opacity(0.5)`, which `.mgt-hover-scale` eases and `opacity` is not in,
  so the end of a pause is not one frame. The name buttons and the pad's own three do too.
- **On the tablet in landscape (998 × 507) the pad sits beside the words** (width 600 or
  more and height under 640): stacked, the pad view is about 500px tall and runs out of
  screen. A phone stacks them in one column.
- **The card keeps one size on the tablet** (Patryk): the names are 660 wide like the pad,
  and at least its height (`PIN_PAD_HEIGHT`), their words and buttons in the middle of it.
  At 560 × 281 the card jumped to 660 × 374 in the frame a name was tapped, and back.
- **The names are buttons of the same height**, one column on a phone and a grid of
  150px-minimum cells on the tablet that fill the row (`auto-fit`); one that cannot unlock now is greyed and says why
  under the name ("Paused for 2 minutes", "Offline"), and one with no PIN opens the email
  sign-in instead.
- **What it says**: the restaurant's name at the top, then why it is locked
  (`lockReasonText`): the names' title, and on the pad a quiet line (`T.body`, muted)
  above the person's name, because a device with one person opens straight on its pad
  and must still say which lock it was. Then the **status line** (below), and the draft
  another person's unlock would discard as an `InlineAlert` (warn).
- **One status line, and nothing under it ever moves** (`PinStatus`, Patryk; the approval
  dialog has it too). What to do, "Checking…", a wrong PIN, a pause counting down and
  offline all take ONE place, under the title or the person's name, at least two lines tall
  whatever it says (`T.lead`, 1.4), so a sentence that arrives pushes nothing: the pad is
  being typed on and the names tapped. Before it, a wrong PIN moved the pad 23px on the lock
  screen and 47 in the approval on a phone, where a PIN typed at once lost its order. A
  refusal is `--danger-text` with the alert mark and no pane; offline `--app-offline-text`
  with the cloud; a pause is the danger tone too, and outranks an older refusal. What is
  said to somebody typing is written to fit two lines at 375px. The refusal is an
  always-mounted `role="alert"`; the line a `role="status"`, off while it counts, and the
  wrong try that started a pause is heard once instead.
- **A person's own place on the device (phase 6).** Under the unlock pad, three quiet
  buttons at `H.control`: **Forgot PIN**, **Change my PIN**, **Remove me**, the last two
  greyed while the PIN cannot be typed. On the tablet they sit under the words on ONE line,
  which is why the pad's card is 660 there: they measure 330.4px, and at 620 the column was
  330. On a phone they come under the pad. The names gain **Add me** beside Sign in with
  email (two columns on the tablet), both `H.touch`.
- **The pad's other modes say what they are for** in the quiet line above the name
  ("Change your PIN", "Choose a new PIN", "Set a PIN for next time") and what to type under
  it. After an email sign-in its bottom-left key reads **Not now**, which unlocks without a
  PIN: the person has signed in, so what is left to choose is a PIN or none (Escape still
  goes back to the names).
- **Remove me ends on a question**, as the card's title ("Remove Ana from this device?"):
  the solid red `mkDangerBtn` with the trash mark, **Confirm — remove me**, full width at
  `H.touch`, and **Keep me** under it in the quiet look. It takes the arm guard's wait like
  every two-tap button, since it replaces the pad under the finger that typed the PIN.
- **A neutral word about what just happened** ("Ana is no longer on this device.") is a
  muted `T.body` line at the card's foot, in its own always-mounted `role="status"`.

### The approval dialog (v19.0.0 phase 10)
"Approval needed" (`ApprovalModal`): a manager's PIN, typed over somebody's shoulder, for
one action the person signed in may not do. An ordinary `Overlay` modal, in a z 270 wrapper
above the discard confirm's 260 because any modal can be where the refusal came from; the
refusal toast (400) and the lock (600) stay above it.
- **It is built from the lock screen's parts and reads as its sibling**: the same pad, the
  same name buttons (`H.pad`), the same sentences for a pause and a wrong PIN, the same
  shake. Beside the words on the tablet in landscape (width 600 or more, height under 640),
  under them on a phone's sheet; the card is 660 wide there and 460 otherwise. Measured at
  998 × 507: the pad view 660 × 451 at top 28, inside `Overlay`'s 90dvh (456) with no
  scroller; the names 660 × 293.
- **The words, in order**: the title; what it is about, in semibold, when it is one booking
  ("Ana Ruiz · Sat 05.12 16:00"), because the approver agrees to that and not to a right in
  general; who can't do what, and on a pad what the PIN does ("Patryk can't delete bookings.
  Ana's PIN approves it this once."); then the lock screen's status line, in the primary ink
  at medium weight ("Type Ana's PIN", "Checking…", a wrong PIN, a pause counting down, "No
  connection. Approvals need one."; on the names, what to tap).
- **Cancel is the footer's one quiet button**, and the pad's bottom-left key is Back only
  where there are names to go back to; with one approver its cell is empty.
- **The answer is a pill in the success tone**, "Approved by Ana: delete bookings": over
  what the approval opened, in the refusal toast's layer (so above a phone's buttons), for
  its time and no longer than the approval holds (Patryk: briefly over the dialog); with
  nothing open, in the toast slot, where it says what the next tap may do. The save that
  spends it takes it away, so it never covers the Undo that save brings. An action that
  saves in the tap itself shows none: the Undo pill is the answer.
- **A refusal offline keeps its words and adds why**: "You don't have permission to delete
  bookings. Approvals need a connection."

### A window somebody sizes (v19.1.0, Patryk)

The WhatsApp inbox, on a tablet or a computer: any edge or corner resizes it, the empty
part of its title bar moves it, and the edges not held stay where they are.
- **Nothing is drawn for it.** The cursor says it, as a Mac's does, and the bar's hover
  description. A finger has no cursor, so its grips are wider: 16px outside the edge, 8
  inside, where a mouse has 6 and 4.
- It keeps 16px of the app at its sides, as its normal size does, and 8 above and below: a pull
  that starts within 13px of a tablet's side is Android's Back. It stops at 380 × 420. Under 720 it shows one pane at
  a time, and a phone's folds once the conversation is under 548.
- **It opens at the normal size until somebody changes it.** The size is this device's. A
  double press of the bar goes to the normal size and back to theirs, eased on `--t-shift`
  both ways.
- What is behind stays dimmed, and a press outside still closes it.

### Waiting — one sign (v19.1.0, Patryk)

**Every wait is a breathing dot, then the words that say what is awaited**: `BusyMark`
(`atoms.jsx`) on the `.mgt-dot-pulse` loop, in a toast, a line and a pressed button alike.
The app had three signs (the dot, a turning ring, a sweeping bar) and a dozen buttons
with none, and "Reloading bookings…" showed two of them at once.
- The dot takes the words' own colour. A toast's takes the toast's tone.
- In a button that has an icon the dot stands in the icon's room (`slot`), so the words
  do not move.
- **Where a mark already stands for the thing awaited, that mark breathes instead**: a
  photo's or a file's icon, a voice note's Play, the draft's, the Re-check arrow in its
  ⋯, the connection's dot.
- The words end in "…" and carry the state, since Reduce animations stops the breath.
- Nothing turns and nothing sweeps. `tests/busy-mark.test.js` fails a second endless
  animation, and a wait drawn without the dot.

### Motion — two curves, three durations (v17.8.0)

Tokens in `src/index.css`'s `:root` (theme-agnostic, so NOT duplicated into the
dark block, same as the radii); JS reads them through **`M`** in
`lib/constants.js`. **No new easing or duration literal.** The check is
`grep -rn --include='*.css' --include='*.js' --include='*.jsx' "ms ease\|ms linear\|cubic-bezier" src/`.
The `--include`s keep out the `CLAUDE.md` notes under `src/`, whose prose quotes
old values. At v18.3.0 it returns seven lines, and every one is expected:
- the two curve tokens themselves, `--ease-out` and `--ease-in` in `index.css`'s
  `:root`;
- `M.easeOut`, the WAAPI copy of `--ease-out` in `lib/constants.js`, and the
  comment above it;
- (until v19.1.0, two loops: the WhatsApp shimmer and the re-check spinner. The one
  loop left is `.mgt-dot-pulse`, written in seconds, so this check does not see it);
- the motion scale's own history comment in `index.css`, which names the five
  curves it replaced.

Anything else it returns is a new literal.

**The split is by DIRECTION, not by element.** `--ease-out` (cubic-out,
`0.33,1,0.68,1`) for everything that arrives, opens, moves, or answers a finger;
`--ease-in`, its exact mirror, only for things leaving — an exit accelerates away because the eye
has already moved on. Before this the app had five curves (`ease`, `ease-out`,
`ease-in-out`, `linear`, Material's `.4,0,.2,1`) picked per site over eight
versions, so a modal's scrim faded `linear` while the toast inside it used
Material's curve while the button on it used `ease`: three materials in one
glance.

Durations by **what is moving**: `--t-tap` 145ms (a control answering your
finger), `--t-move` 240ms (something arriving or leaving), `--t-shift` 385ms
(geometry — heights, widths, positions).

**`--t-reveal` 520ms (v17.15.0) is a DISCLOSURE**, and it is its own token
rather than a bigger `--t-shift` because the two ask different things of the
eye. A block repositioning is something you WATCH ARRIVE, and 385ms is already
generous. A disclosure is something you READ AS IT ARRIVES: the content is new,
several lines tall, and the motion is the only thing saying it came out of the
header you just pressed rather than being dumped on the page. Reported as "too
snappy", which is the complaint of being handed something before you are looking
at it. `Reveal` is the only consumer — the Summary, the finished fold, all ~15
Settings sections and the notification strip's LID; nothing geometric moved.

**Read "under your finger" as load-bearing.** The list above said "the
notification strip", and that component holds TWO `Reveal`s: the lid's body,
which you pressed, and the pane itself, which arrives because a booking went
late or because you changed the day. Nobody pressed the second, so it is not a
disclosure at all — it is `--t-move`'s own definition, "something arriving or
leaving" — and at 520ms it outlasted the 240ms view slide by more than double,
so a date change slid sideways and then went on rising: one event read as two.
`Reveal` therefore takes a **`speed`** naming an entry of the `M` scale, still
defaulting to `"reveal"`; the strip's pane is the one caller that opts out
(v17.15.0). A NAME rather than a number, because the CSS timing and the unmount
hold must come from the same entry — the two halves this version found wrong in
six places. **When a shared component serves two kinds of change, say which one
each call site is.**

**The curve was a quint (`0.22,1,0.36,1`) for one version and it was wrong for
travel.** A quint spends ~90% of the distance in the first third of the time —
right for a press dip, where the eye only registers arrival; wrong for anything
crossing a distance. The toggle knob proved it: the transition was applied and
correct, and the 21px slide still read as a teleport. **Diagnose "it jumps" by
sampling the intermediate positions before touching the duration** — the value
may be fine and the curve the fault. Corollary: `--t-tap` is for a control
*acknowledging* a tap. Anything that TRAVELS (a knob, a pane, a block) takes
`--t-move` or `--t-shift`, however small the control is. Two more sit outside the scale on purpose: `--t-status`,
which exists *because* TimelineView and PlanView must agree on it (a shared
number needs a shared name), and `--t-wipe`, which three overlay windows
depend on (the timeline block's, the List card's and the form's flash). Since
v18.3.0 all three are `exitHold("wipe")`, derived through `M.dur.wipe`, so the
token cannot be raised out from under them.

Three exceptions, all real, and the first two are the same idea. `.mgt-dot-pulse`
keeps `ease-in-out` — a loop has no arrival and no departure, so neither
direction curve applies; it is a breath, not a move. **`M.resize`
(`--t-shift linear`) is `AutoHeight`, and only `AutoHeight`** (v17.8.0): a box
conforming to content that already changed is not travelling either, so there is
no arrival to decelerate into and ease-out only front-loads — cubic-out covers
70% of a height change in the first third of the time, then crawls, which is
exactly what "jumpy" describes. **The tell for both: ask whether anything is
going anywhere.** If nothing is, a direction curve is describing a motion that
isn't happening. Third, **`useFlip` keeps literal numbers because WAAPI cannot
read a CSS var** (it resolves to nothing and the animation silently runs
linear), which is why `M.dur`/`M.easeOut` exist and are the only values here
that can drift.

**Never `transition: all`** — it animates layout properties too and you cannot
tell what moves by reading it. Name the properties.

**An exit has two halves, and nothing in the language connects them** (v17.15.0).
A `*-out` keyframe class has a duration; a JS timeout decides when to unmount.
When the timeout is shorter the exit is not broken in any way a reviewer can
see — it plays part way and the node blinks out at whatever opacity it reached.
It was wrong in six places at once, by five different hand-typed numbers, and
measured live: closing the booking form ran `mgt-scrim-out` (240ms) and
unmounted it at `currentTime` 167, so the scrim vanished at 70% of its own fade
while still plainly visible. **The hold is derived, never typed** — `EXIT_MS`
and `REVEAL_EXIT_MS` in `lib/constants.js` sit beside the tokens they follow,
every primitive takes them as its default, and `tests/motion.test.js` fails the
build if a hold stops outlasting its animation, if `M.dur` drifts from
src/index.css, or if a component passes a literal `outMs` again. Exactly ONE site
had it right beforehand and said so in a comment nobody had propagated — the
same shape as v17.14.0's five hand-written modal lists.

**`useFlip` measures relative to its CONTAINER, not the viewport** (v17.15.0).
It re-measures only when its deps change, so anything that moves the whole
container without changing them — the notification strip appearing — leaves its
baseline holding pre-shift coordinates, and the next unrelated edit animates
every element by that stale offset. Measured on the timeline: collapse the strip
(blocks move 105px, zero FLIP calls), add a booking, and all five blocks play
`translateY(-46px) → 0` with four of them still on the same table. Container-
relative is also what the hook MEANS: it animates a row change, which is
movement inside the container; a whole-container move is the page reflowing
around it, which the browser has already drawn.

**…and a sibling that eases the rows INSIDE the container moves the baseline
too** (v18.3.2, O4). The timeline's Unplaced row eases its height on
`--t-shift`, which carries every table row below it with no table changing.
The transition starts from where the row was, so at the commit that starts it
nothing has moved yet, and that commit's pass animates only the bookings whose
tables changed. While the row moves, `useFlip`'s `ref.rebase()` re-measures the
baseline every frame, so a second change landing mid-way slides only what it
moved (measured before: every block below jumped 43.9px in one frame). When the
row settles, one quiet pass takes the final tops. The row's edge, its dashed
line and grid lines, follows the box less its gap, so the line travels with the
rows and the semi-transparent grid lines are never drawn twice over theirs. The
label column clips while the row moves; the grid column never clips (clipped,
it hid a booking that had just lost its table on 1A and had not moved) and
paints over the table rows only while it grows. A drop reads the row's LIVE
bottom, because mid-way its target height is not where the rows are.

**A dropped block settles from where the finger LEFT it** (v18.3.0). A drop
re-parents the block into its new row, and `useFlip` animated it from the top it
recorded before the drag began: on the first frame after release the block was
back on its old row, then slid down again. `endDrag` now hands the hook the
release position (`ref.seed`, which lives one frame), so the flip runs from
there. A block that stays mounted (released on its own row, or a refused drop)
travels home on `TL_SETTLE`: `--t-shift` for transform and opacity, with its
z-order held until it lands. Not the shadow (the /review-animations pass): a
`box-shadow` repaints on every frame it animates, a 24px blur on the tablet
for 385ms, so the drag shadow drops on the release frame. It used the hover lift's `--t-tap`, but
after a drag the same property is travel. That hold counts from the COMMIT that
starts the transition, not from the pointerup, because the drop's synchronous
work runs in between. It is the same lesson as the status-wipe window: **time a
hold from when its animation starts, not from the event that caused it.**

**…and after a tap, the commit is not that moment either** (v18.3.0 phase 8).
React runs a click's passive effects synchronously, before the browser paints,
and a hold started in one of them waits behind every effect after it. Measured
on "No show": committed at +86ms, first painted at +130ms (App's waitlist
matcher runs its placement scans on every bookings change), so a hold timed
from the effect removed the leaving block 221ms into its 240ms fade, at opacity
0.42. A CSS animation starts on the first frame that renders it, so
`useEnterLeave` starts its holds in the next `requestAnimationFrame`
(`afterFrame`): measured after, 279–287ms from the animation's start, and
removed at opacity 0. In a hidden tab neither the frame nor the animation runs,
so that wait cuts nothing short. **The shared primitive had the same fault**
(the /review-animations pass): `usePresenceLifecycle`, under every `Presence`,
`Toast` and `ModalPresence`, started its hold in the effect that sets `leaving`,
one render before the `-out` class commits. A status picked in the quick-status
card blocks the page for ~136ms in between, so its 240ms exit ran 170ms and the
card vanished at opacity 0.55–0.66. It starts the hold with the same
`afterFrame` now (`lib/after-frame.js`), from an effect on `leaving`: 251–256ms,
to opacity 0.
**And the list rows** (v18.3.2, found when O3 put the List's cards on them):
`Reveal`'s unmount and `useRevealRows`' prune still timed from the effect, and
after a delete's confirm the first frame came 382ms late, so the prune took the
card at 61px of 108. They start on the same `afterFrame` now. With the first
frame forced 300ms late, the fold runs to 0px, where the old timing cut it at
71px.
**A frame-timed hold still needs the exit DRAWN by the commit it follows**
(v18.3.3). The tablet went on cutting a List card at 3px: the prune started
after the commit that dropped the booking, but the fold began two renders later
(`useRevealRows`' `setOpenIds`, then `Reveal`'s `setOpen(false)`), and a busy
main thread puts frames between renders. Measured headless at 4× CPU: the fold
began ~55ms after the prune's clock and the card went with ~35ms of it left.
`Reveal` now draws closed from the render that receives `show={false}`, and
`useRevealRows` drops a departed id from the open set in the render that loses
it. Both halves are needed (with `Reveal`'s alone, still cut at 0.08–0.28px);
with both, the card sits at 0 for 80–100ms before it goes. The rule is
`usePresenceLifecycle`'s: a hold starts from an effect on the state that draws
the exit, never beside the `setState` that will.
**An entrance needs its start DRAWN the same way** (v18.14.0). `Reveal` set
`mounted` from the effect that started its two frames, and after a slow click
those frames ran first, so the node was born open with nothing to ease from: a
refusal eased 2 times in 8 at 1× CPU and never at 4×. It mounts closed from the
render that receives `show={true}` now.

**The Plan view's zoom has edges that give, and its resets glide** (v18.3.0,
A8). A pinch past 0.5× or 5× RESISTS rather than stopping dead: apple-design
§9's rubber band, in log-zoom, so it overshoots by at most 25% at either end
and keeps following the fingers, then springs back to the limit on release
about the last midpoint. The wheel keeps the hard stop, because a wheel step has
no release to spring back from. The pan keeps a fifth of the view covered by the
room on each axis, so the room cannot be pushed off screen. The spring-back, the
double-tap reset and the reset when zoom & pan is switched off glide on
`--t-shift` (geometry), and nothing glides during a gesture: a transform eased
while a finger drives it lags the finger. The glide needed the zoom `<g>`'s
transform to move from the SVG attribute to CSS, since CSS cannot transition an
attribute; the two forms were measured identical (0.0px, Chromium and WebKit)
before the swap. **No momentum on the pan:** a floor plan is placed, not thrown.
The limits are `lib/plan-zoom.js`. **A glide is caught where it is**
(/review-animations): a pinch, a pan or a wheel step during a glide reads the
drawn transform back and starts from it. `view` holds the glide's target, and
dropping the transition alone put the plan there in one frame (measured: a
wheel step 120ms into a double-tap reset jumped the zoom from 1.70× to 1.15×;
after, it went from the ~1.69× on screen to 1.95×, one notch).

### Adding motion to something that has none

- **Fading in to an element's own opacity** is `.mgt-appear`, not
  `.mgt-fade-in`. It has no `to` (an omitted endpoint resolves to the element's
  computed value, so the timeline's waitlist ghost lands on its 0.55/0.4 without
  the rule knowing that number) and **no fill-mode** — `both` would pin the
  animated properties forever, which on a `.mgt-hover-scale` element means the
  lift never applies again. For the same reason it animates opacity only:
  nothing may own `transform`, because the hover and press rules do.
- **Its exit is `.mgt-ghost-out`, and the fill-mode flips — deliberately**
  (v17.15.3). Same mirror trick in reverse (no `from`, so it leaves from
  whatever opacity the element has), but it takes **`forwards`** where the
  entrance refuses fill. The rule underneath is about which nodes have a
  future: an ARRIVING node lives on, so pinning its properties kills the
  hover-lift; a LEAVING node does not, and without `forwards` it snaps back to
  full strength for the gap between the animation ending and the hold
  unmounting it (measured at ~20ms — `EXIT_MS` is `--t-move` + 20). So: no fill
  on an entrance, `forwards` on an exit.
- **Fix the exit at the same time as the entrance, always.** A one-way
  transition is the app's most common motion defect and the least visible one:
  it looks finished. Before adding an enter animation, decide what the exit is —
  and if the answer is "the node just unmounts", that is the bug, not the
  design. v17.15.0 left three surfaces one-way; v17.15.3 fixed the third (the
  timeline's waitlist ghost). The **two** that remain are the view switch / date
  change and the Settings tab body, and they are structural rather than
  outstanding: a cross-fade needs two copies of a stateful view mounted at once,
  which collides with App's singleton view state — the same collision that stops
  Split View putting one view in both panes. Reasons in `REFACTOR_LOG.md`
  (v17.15.0 and v17.15.3), not `ROADMAP.md`; they are decisions, not pending work.
  (v18.3.0 made the three popups two-way — see the next point — so the count of
  two holds again.) **The WhatsApp module's keyed swaps are one-way for the same
  reason as the Settings tab body**: a `key` change remounts the wrapper, so the
  old content is gone before the new one fades or slides in. There are four:
  the Inbox ⇄ Archived list (`InboxPanel.jsx`, `key={tab}`), the phone's
  list ⇄ conversation slide (`InboxPanel.jsx`, `key` on the active
  conversation), and the template chips that swap with the EN/ES switch
  (`ReplyComposer.jsx`, `key={outLang}`, once for each layout: the phone's
  scrolling row and the laptop's).
- **The popups exit through `PopupShell`** (v18.3.0). The quick-status card,
  the split menu and the Plan table popover built their scrim and card by hand,
  entered with the modal keyframes and unmounted on close. They share
  `PopupShell` (atoms) now, and every mount site wraps them in `ModalPresence`,
  so they leave the way `Overlay` does (`mgt-scrim-out` / `mgt-card-out`,
  `--ease-in`, held `EXIT_MS`). **A leaving popup is `pointer-events: none`**,
  scrim and card, and `aria-hidden`. **So is a leaving window since v19.1.0**
  (`Overlay`, tablet and computer): its scrim swallowed the next tap for the
  whole exit, 0 to 260ms. **A phone's sheet still takes them**: it covers the
  page as it slides, and "+ New" stands under Save, so a double tap would press
  what nobody can see. **On a tablet or a computer only the spot that closed it
  still does** (`spotOf`, a finger's 44px): there the second half of a double tap
  on Save or Close opened whatever lay under the button (measured on the tablet,
  somebody else's table picker), while a tap anywhere else still lands. The
  quick-status card closes after every status change
  during service. **A window's exit starts from what is drawn** (v19.1.0,
  `drawnNow` → `--from-o` / `--from-t`): the keyframes began at full view, so
  one closed while still arriving jumped there before it faded. Measured in v18.3.0: a click 80ms into the exit
  opens the block underneath; with the scrim forced back to `pointer-events:
  auto`, the same click is swallowed. The popups' buttons also refuse while
  `leaving`, and the ⋯ card's focus goes back to ⋯ as the exit starts.
  **A pick leaves at once; only a dismiss plays the exit** (the
  /review-animations pass). Picking a status, No show or Delete, a booking row
  or Walk-in here, or the split's second view HANDS OFF to a result that starts
  in the same moment: the block's wipe, a form or confirm, the split. The exit
  had nothing to say there and sat on top of the result. Measured, the
  quick-status card was still 88% or more opaque over the block while the wipe
  swept its first 39%, and the Plan popover (z 300) was 0.67 over the booking
  form after the form had reached 0.97. So a pick calls `skipExit()` (from
  `useModalPresence`) before it closes, and `ModalPresence` renders nothing on
  that close; the scrim and Escape still fade out. It follows this list's first
  rule rather than breaking it: the exit is decided, and for a hand-off the
  decision is that the result is the exit. A close that comes from OUTSIDE the
  popup, where `skipExit()` cannot be reached, passes `ModalPresence`'s `handoff`
  prop instead: the timeline's drag closes the card as it lifts the block, and
  the card's exit had faded over that block with its scrim (/code-review).
  **The quick-status card stays viewport-CENTRED, not anchored to the held
  block** (A3, decided in S3, 2026-09-27): it is a body portal, the split menu
  shares its shell, and a card anchored to the block would sit under the
  finger that is still holding it.
- **Timeline blocks leave and arrive with the ghost's pair** (v18.3.0, O1).
  "No show" took a block from full opacity to gone between two frames, and
  Undo put it back the same way; so did a cancel, a delete, a save, a walk-in
  and any of them from another device. A booking leaving the viewed day draws a
  LEAVING copy on `.mgt-ghost-out` (inert: no handlers, `aria-hidden`,
  `pointer-events: none`, no flip id); one joining it wears `.mgt-appear` until
  the entrance has run. The lifecycle is keyed **per booking id across the
  whole day, never per row**: a booking that changed tables is neither leaving
  nor arriving (`useFlip` carries it), and a per-row lifecycle would fade a copy
  out of the old row and one into the new row while FLIP slid it between them.
  Its `resetKey` is the viewed date plus the first load, so a date change and a
  cold start are replacements and nothing fades. The copy is drawn from a
  **snapshot** of the booking and the marks it wore, because after the change
  those are gone from every map the view reads, and the late border is usually
  WHY a block is leaving. It is `useEnterLeave`, not `useRevealRows`: that
  hook's diff runs after paint, too late to put an arrival's class on its first
  frame, and a snapshot needs the previous render's values, which a render-time
  diff already holds.
- **An element that must animate OUT needs its content held.** `Reveal` already
  caches its last truthy children for exactly this — pass `null` and it fades
  out what it was showing. Corollary that bit once: it only caches **truthy**
  children, so a parent must pass `null`, not a live-but-empty component (that
  is why App's strip mount site is `{notifSections.length ? <Strip…/> : null}`).
- **One `Reveal` cannot animate a SWAP.** Two disclosures sharing a Reveal
  (`show={!!panel}`, content chosen by which one is open) never change `show`
  when you switch between them, so the rows are replaced in a single frame and
  the height snaps. Give each its own Reveal: the switch is then what it really
  is, one closing while the other opens, and because both ride the same curve
  for the same duration the container height interpolates straight from A to B
  with no bulge. `BookingFormModal`'s Regular / No-shows chips, v17.8.0.
- **A list whose items animate out must remember ORDER, not content.**
  `useRevealRows` keeps departed ids alive but its `renderIds` is
  arrival-ordered. If the list is sorted by anything else, a departing item's
  remembered index **ties** with whatever shifted up into its place, and the tie
  falls through to arrival order — so it visibly jumps before it collapses. Sort
  departed items half a step above their replacement (`rank - 0.5`).
  **v18.3.2: that formula holds for ONE departure, not two.** It compares a
  departed item's OLD index with the live items' NEW ones, so [A, B, C, D, E]
  losing B and D in one commit leaves E at 2 and D (3 − 0.5) sorts after it. Anchor
  a departed item to its PREDECESSOR instead, the nearest item drawn before it
  last time that is still drawn: `placeLeaving` (`lib/leaving-order.js`), through
  `useLeavingOrder`, which the waitlist rows and the List's cards use. The strip's
  `rankOf` still ranks the old way; its sections rarely leave two at a time.
- **A list row leaving after an action folds on `--t-shift` (v18.3.2, O3)**, the
  WhatsApp list's fold, not `--t-move`, and every such list names it `ROW_FOLD`
  (`lib/constants.js`): a `Reveal` changes geometry, and a 280ms
  fold read as a snap there (Patryk). It ARRIVES at full height (`useRevealRows`'
  `instantIn`), the rows below making room, because a row growing open as well is
  a second motion on top of theirs. A leaving row is drawn from `Reveal`'s cached
  children, as it last looked, and is `inert` (Reveal's prop) until it is gone.
  A list's empty line is the other half of the same swap: its own `Reveal` on the
  rows' speed, opened once no row is OPEN, so it eases in beside the last fold;
  not rendered while the list has rows, so an arrival replaces it in one frame.
  The space between two rows goes INSIDE each row's `Reveal`, as a margin, never
  on the list as a flex `gap`: a gap stays beside a row folded to 0px, so the
  list would jump by it at the prune (the List's `CARD_GAP`, the waitlist row's
  8px). A FLIP on the same list stays quiet while a row folds and for the commit
  after it, or it replays the whole fold at the prune as one jump. The empty-day
  prompt is not a list's empty line: it belongs to the VIEW (Timeline and Plan
  draw it too), so above the List's cards it keeps v17.15.0's `--t-reveal`.
- **A REPLACEMENT is not a change, and a per-item lifecycle cannot tell them
  apart.** `useRevealRows` holds a departed id mounted so it can collapse and
  mounts a newcomer closed so it can ease open — right for an item arriving or
  resolving while you watch, wrong for a list swapped wholesale, where it shows
  the OLD list for the length of its collapse and passes through a combined
  state belonging to neither side. Measured on the notification strip across a
  date change: half a second of the previous day's notifications, and 70px of
  height travelled to finish 2px away. Pass a `resetKey` (v17.15.0) so the
  lifecycle re-seeds as it does on first mount, and animate the box ONCE from
  the old height to the new. **Retiming cannot fix a replacement animated as a
  change** — the wobble was the visible half, the stale content was the half
  that mattered.
  A change nobody watched is a replacement too: one that lands while the page is
  hidden, or inside App's reconnect catch-up (`catchingUp`), re-seeds like a
  `resetKey` change (`opts.quiet`), because on wake it would otherwise play every
  missed arrival and departure at once (v18.3.1, the timeline's blocks; v18.3.2,
  the List's cards and the waitlist's rows, and any `Reveal`, which goes straight
  to its end state while the page is hidden).
- **A gesture owns ONE axis.** If two things move at once on different axes,
  no duration or curve reconciles them — co-timing them perfectly is what makes
  the diagonal *clean*, not what removes it (v17.15.0 shipped that intermediate
  state and it was reported again). A date change drives both the view's
  entrance and the notification strip's height, so it fades rather than slides
  and keeps the vertical axis it cannot avoid: measured across 19→26 August it
  moves the grid −98, +100, +51 and −151px, and the two upward ones read as the
  grid heading for a top corner. The T/L/P switch keeps the horizontal slide,
  because the strip sits outside the view and a view switch moves nothing
  vertically. **Before choosing a duration, ask which axis the gesture owns.**
- **Keys animate like taps (v18.3.0, a kept decision).** T/L/P and ←/→ play the
  same slide and fade as a tap on the view switcher or the date arrows. The
  general rule "never animate a keyboard action" (keys are for speed, and motion
  slows them) is known here and declined. Keyboard use is rare in this app, whose
  main devices are the tablets and phones, and one code path is simpler than a
  `viaKey` flag carried into every entrance. Patryk's call in S3 (2026-09-27).
- **A one-shot is not `AutoHeight`.** That atom's observer chases its content
  every frame and clips the overflow, which is right for a Settings tab and
  wrong for any box whose contents animate by design — there, every in-place
  change gets clipped by a box following it. For a height change that happens
  on a known event, use one WAAPI shot: it runs only then, and with the default
  `fill: none` it leaves no inline height to get stuck.
- **Not everything that appears needs an animation** — but check the claim
  against what shipped. This bullet named the empty-day state as the example
  until v17.15.0 gave it a `Reveal` in the same version whose docs pass left the
  sentence standing. The reasoning was that `SlideView` is already animating the
  whole view on a date change; what it missed is that the prompt also appears
  and disappears *without* a navigation, when the last booking of a day is
  cancelled or the first is made, and there it was the only in-flow surface left
  changing the page height in one frame.
- **The inbox's search opens out of its own icon** (v18.17.0, Patryk). A
  magnifier until pressed (or `/`); the field is one pill, always mounted at the
  icon's 36px, whose `width` eases to 90% of the room the title row leaves it and
  back, so the opening grows the box the icon sat in and the focus is given in
  the press (iOS raises the keyboard only then). **Both ways on `M.reveal`,
  ease-out both ways**: 385ms with an ease-in close read as too fast, the close
  most of all, because an accelerating close does most of its travel at the end;
  Patryk chose a close that settles into the icon over the strict reverse. It
  closes when left empty, by its ✕ and by Escape, never while it holds text, so a
  filter in force is always on screen. On a phone, where the row leaves it 80px,
  Select and Needs action fold out of its way on the same `reveal` (`RowSlot`).
- **A column that a mode adds to every row eases in and out** (v18.17.0): the
  inbox's select checkbox is a `RowSlot` on the list's `ROW_FOLD`, where it
  appeared in one frame and every row's text jumped 28px. `RowSlot` takes a
  `speed` for this; as a row's FIRST item it works unchanged.
- **A leaving copy is drawn from its wrapper's cache, so the thing that leaves
  must be the wrapper's DIRECT child** (v18.19.0). `Reveal` and `Presence` keep
  their last truthy `children` and draw that once the caller passes nothing. Put
  a styling box between them and the content, and the cache keeps the box: the
  copy that leaves is empty. `BannerRows` had a padding wrapper there, so every
  row whose data left with its id (a reminder marked Done, a dismissed waiting
  party) folded as 0px in one frame while its neighbour jumped. So a styling
  box goes in only as `row ? <div …>{row}</div> : null`, and the cache keeps the
  box with the row in it. A line between rows keeps its WIDTH and changes only
  its colour: a border that comes and goes is a 1px step on the rows under it
  (the code review of v18.19.0 found two in `BannerRows`). The other
  half of the same rule: the wrapper must STAY MOUNTED. A badge rendered only
  while a count is above zero has no exit to play, so `CountBadge` is mounted
  with 0 and decides for itself.
- **Two different marks swap through `IconSwap`** (v18.19.0): both in one grid
  cell, always mounted, cross-fading on `M.tap` with a 0.6 scale. It is for a
  control that confirms itself (Copy → check), where nothing can turn one mark
  into the other; a disclosure keeps ONE mark that turns (`TurnChevron`). A
  number on a badge does not animate when it changes, only when it arrives and
  leaves: a changing number is data being read.

---
