# DESIGN.md

The visual system of **MGT Bookings**: the token scales, the surface and colour rules, hover, press and
motion, and the accessibility contract.

**Read this when you are about to change how something LOOKS or BEHAVES on screen**: adding a control, a
badge, a banner, a modal, an icon, an animation, a colour, or anything a screen reader has to describe.
`CLAUDE.md` keeps the architecture, the data rules and the gotchas, and points here.

Each entry keeps the rule and a short reason. How a rule was found, with its measurements, is in
`REFACTOR_LOG.md` under the version named. Trimmed to that on 2026-12-23 (full text:
`git show 222a4490:DESIGN.md`). `tests/doc-size.test.js` fails this file above 138,000 characters: cut the
story, never the rule.

**Much of this is enforced, and the checks are the contract**: `npm run check:style`
(`scripts/check-style-invariants.mjs`, a CI gate), `tests/contrast.test.js` for the fill and ink pairs,
`tests/stylesheet.test.js`, `tests/a11y.test.js` and `tests/motion.test.js`. **If you find yourself writing a
rule here that a test could hold instead, write the test.** What no test holds is a judgement, or something
only a live measurement shows. Nearly every rule is what is left of a shipped defect, so when one looks fussy,
read its reason before simplifying it.

---

## Style tokens

- Colours, type, weights, corner radii, spacing, control heights, icon sizes and motion all come from
  `src/lib/constants.js` (`S`, `BTN`, `BLOCK_BG`, `BLOCK_INK`, `STATUS_BTN_BG`, `STATUS_COLORS`, `TBL`, `R`,
  `T`, `FW`, `SP`, `H`, `IC`, `M`).
- **`R` is the pill-radius scale** (v17.7.0): `pill`/`auth`/`sheet`/`card`/`inset` → the `--r-*` tokens in
  `src/index.css`'s `:root`, not repeated in the dark block because a radius has no theme. Assign **by role,
  never by the old number**: the same 12 meant "control" in one file and "card" in another. `--r-pill` is
  `999px` because CSS clamps an oversized radius to half the box, so one token is a true pill at every height.
  **No new `borderRadius: <number>` literal**: `check:style` fails one unless its line carries
  `/* @canvas */`, and the genuine exceptions (timeline blocks, calendar cells, the Toggle track) are marked
  at their sites, where the reader is.
- **A box holding WRAPPING or SCROLLING text has a radius no larger than its horizontal padding** (v17.7.1). A
  rounded box is narrowest at its top and bottom edges, so a bigger radius clips the first and last visible
  line, and centring stops helping the moment the content overflows (so test it with long content). Pills are
  for SINGLE-LINE controls. Multi-line takes `R.inset`, 10px inside `mkInp`'s 12px padding: `mkArea`, the chat
  bubble, the reply box.
- **A `<select>` draws its own chevron** (v19.0.0, Patryk). `mkSel` and Layout's `SEL_INP` take the browser's
  arrow away (`appearance: none`) and draw ChevronDownIcon as `--select-chevron`, in `--text-muted`, because
  Chrome on the Mac keeps its own arrow at the pill's edge whatever the padding. **Every droplist's chevron
  ends 17px from the pill's edge** (inset 14 plus the icon's own margin), the two pickers that draw the icon
  included (`SEL_CHEVRON_INSET`); the 28px `SEL_INP` uses 8, which ends it at 11. The text starts at `mkInp`'s
  12, like any field's.
- **`T` is the type scale, `FW` the weight scale** (v17.8.0): six role-named steps, CSS variables since v19.3.0,
  (`micro`/`small`/`body`/`lead`/`title`/`display`) and four named weights. Assign by role. **No new
  `fontSize:`/`fontWeight:` literal** (`check:style`, unless the line carries `/* @canvas */`). **The two are
  one change**: with everything semibold, weight cannot carry emphasis, so sizes multiply into steps too small
  to see (11 → 12) and the screen reads flat. `FW.regular` on descriptive text is what lets the scale have six
  steps. When merging sizes, **collapse DOWNWARD**: a size that shrinks cannot overflow its box.
- **`SP` is the spacing scale, `H` the control-height scale, and these two are LINTED, not tokenised**
  (v17.9.0). `R` and `T` are SEMANTIC, so only a role name could say what `borderRadius: 12` meant; `gap: 8`
  is eight pixels and stays a readable literal. `check:style` parses every `padding`/`gap`/`margin`, and every
  `height`/`minHeight` in the 24–56px control range, and fails on anything off the scale. `SP` and `H` are
  exported for computed cases and shared style objects. **Count the DISTINCT VALUES, not the distinct strings,
  before deciding a scale is missing**, and snap DOWNWARD. `/* @canvas */` exempts genuine layout dimensions
  (the Toggle track, table-picker cells, the hour strip, WeekView's cell, alignment indents, safe-area
  `calc()`).
- **`H.pad` (64) is one step above the linted range** (v19.0.0): the lock screen's PIN keys and name buttons,
  a phone's own pad size, because they are pressed in fours, standing, often with wet hands.
- **`mkInp` pins `height: H.touch`, so every single-line form control is exactly 44** (v18.0.0). Browsers give
  each input type its own intrinsic height (42 to 46px), so a row lined up only by accident of which types sat
  in it. `mkArea` returns `height` to `auto`, since a textarea is sized by its `rows`. The steppers stay at
  `H.control` (40) beside a 44 field: raising them was offered and declined.
- **`--rim-solid` / `--rim-solid-strong` are the hairline white edge on a theme-INVARIANT solid fill**
  (v17.13.0): a `BLOCK_BG` block, an `--app-*-solid` button, a `BTN.*` pill. `RIM_SOLID` is the whole
  `1px solid var(--rim-solid)` declaration. **Not `--border-glass`**, which is the same edge on a surface that
  FLIPS. Both rims are declared in `:root` only: a token is theme-invariant when you decline to redeclare it.
- **No colour literal** (v17.13.0, `check:style` Rule 7): no `rgb()`/`rgba()` with a numeric first argument
  and no hex anywhere in `src/`, unless the line carries `/* @fixed-fill */` or `/* @shadow */`.
  `rgba(var(--tbl-out-rgb),0.8)` is a token reference and passes; comments and devtools `%c` styling are
  excluded. **The marker is shared with Rule 2 deliberately**, so marking a colour also blesses a white inset
  on that line: read the whole line first.
- **`@fixed-fill` is a QUESTION, not a label** (v17.13.0). Before marking a line, answer it literally: *what
  is the fill directly under this colour, and is that fill the same in both themes?* Behind a ternary, read
  BOTH branches; for a token, check whether the dark block redeclares it. If the answer is "it flips", the fix
  is a token that flips with it, not a marker.
- **No numeric icon size, no hand-written duration or curve** (v17.13.0, Rules 8 and 9): no `size={n}` or
  `{ size = n }` on an icon, but never flag `size: <number>` in an object, which here is a PARTY size.
  `M.easeOut` is the one escape hatch (WAAPI cannot read a CSS var) and carries `/* @motion */`. Adopt a new
  rule at full compliance: one adopted against a backlog gets muted.
- **The weight ratchet** (v17.13.0, `tests/style-check.test.js`): `FW.regular + FW.medium` stays at or above
  30% of all `FW.` references. The criterion behind it: **a run coloured as secondary must not also be
  weighted as primary.** It is a ratchet and not a per-line rule because a quiet section heading (muted, bold,
  letterspaced) is a legitimate device.
- **`IC` is the icon-size scale** (v17.9.1): `inline` 12, a mark inside a text run or dense row · `control`
  14, the standard mark ON a control · `chrome` 18, header and nav furniture where the icon IS the button.
  Assign by role. The timeline's note dog-ear stays a hard-coded 8px SVG: a decorative marker drawn in place,
  not a member of the set.
- **A new `check:style` rule gets fixtures in `tests/style-check.test.js`, one violating and one legitimate**
  (v17.9.0). A checker with a blind spot still prints OK, and only running it against known-bad input shows
  that; reading it does not. `check-style-invariants.mjs` takes an optional directory for this.
- **An exemption marker lives INSIDE the style object** (v17.8.0, Rule 0). After a `>` or `/>` it is in JSX
  children position, where React prints it on the screen.
- **Two exemption markers go in the OPENING TAG instead, and both take a REASON that is checked**, because
  what they exempt is the tag: `<button /* @no-lift <reason> */ …>` (Rule 10, the hover lift) and
  `<Overlay /* @static-height <reason> */ …>` (Rule 12, a modal body not wrapped in `<AutoHeight>`, which
  resizes the card in one frame when its contents change). Whether a body changes height is not statically
  decidable; whether the house pattern was applied, and if not whether anybody said why, is.
- **44px is a FLOOR, not a target** (v17.8.0). Toolbar chrome (the zoom cluster, Find, Settings, the
  connection dot, Summary's More) sits at **36**, `mkBtn`'s **40** is the app-wide standard, and 44 is for
  decision surfaces where a mis-tap costs something: modal footers, the quick-status popup. Size by what a
  mistake costs, not by one number from a guideline.
- **A hit area can outgrow what it draws, but it takes what it covers** (v18.3.0). The Split View divider
  draws a 2px rule in 10px of layout; on touch `.mgt-split-hit` reaches 17px into each pane, so a finger has
  `H.touch`. Those strips stop reaching the panes, so the pad is **touch only** (Patryk). A bigger target must
  not jump to the press either: the divider keeps the press's offset from the rule, so a press alone moves
  nothing. **Plan tables on a phone are the same rule with neighbours** (v18.14.0, `lib/plan-hit.js`): the
  finger-sized boxes go below every drawn table and stop halfway across each gap, for a coarse pointer only,
  so a tap on a table is that table and a tap in a gap is the nearer one.
- **A literal duplicate of a token is a token that cannot be fixed** (v17.8.0): it is not retuned with the
  token, and no token audit sees it. When you retune a token, the very next command is a repo-wide search for
  its old VALUE, not its name. Fixing one copy of a literal does not fix the literal.
- **A fill that carries TEXT is chosen for its contrast against its ink, per theme. Alpha is for decoration**
  (v17.8.0). An `rgba(hue, 0.8)` fill composites toward what is BEHIND it, so one token lands somewhere
  different in each theme, and **light is where a saturated fill washes out**. `tests/contrast.test.js`
  measures every fill/ink pair in both themes and fails on an unregistered text-bearing fill. Small bold
  labels and buttons take 4.5:1. `BLOCK_INK` pairs each block fill with its ink.
  - **Buttons are held to 4.5:1, not 3** (`NEED.button`, v18.14.0, Patryk 2026-10-31): a 36px pill on the
    tablet, in a dim room, is not large text. Light's button fills are OPAQUE, so what the test reads is what
    the screen shows. One grey (`--app-btn-grey`) and one blue (`--accent`), by alias. `--accent` in Dark is a
    named exemption at 3.65:1 (`EXEMPT_FLOOR`'s per-theme form), because it is also the ring and the rim
    there.
  - **A status BUTTON reads `STATUS_BTN_BG`**: Completed takes the grey on a button, and its pale fill stays
    on blocks, badges and legends.
  - **Two fills that each clear the bar can still fail together.** A pair that signals a state by darkness
    alone needs a test that pins the step between the two.
  - **`--text-faint` is held to 4.5:1 on the cards it sits on, in both themes** (v18.14.0). It is the ink of
    every Settings tab's help text, and no fill's partner, so it has its own test, which also keeps it a step
    under `--text-muted`: two inks at one level are one ink. `--field-prompt` is the same problem inside a
    field (the word "Code"): Dark gives it the least that reaches the bar, Light keeps `--text-muted`.
  - **A field's edge is visible and subtle, #c3cad6 in Light** (v18.14.0, Patryk): about 1.6:1 on a Section.
    3:1 drew a near-black outline round every field, so 3:1 is what Increase Contrast gives (`--text-muted`):
    his decision against the letter of WCAG 1.4.11, recorded so it is not raised again. `--field-edge` is the
    field's own token, read by `mkInp`; **a new field built without `mkInp` takes it by hand**, as
    `DateField`, `SearchField` and the WhatsApp composer do. Focus stays the 2px `--focus-ring`. Dark keeps
    its white rim (`--border-input`, left only as that), because its fill is what shows a field there.
  - **The amber pair is a RECORDED EXEMPTION, not a pass, and Patryk kept white on amber and on yellow exactly
    as they are (2026-10-31). Do not re-raise them.** Darker fills break the matched-intensity pair, and dark
    ink reads as DISABLED beside the white-inked blocks. `tests/contrast.test.js` marks them `role: "exempt"`
    and still fails if either drops below its floor. The one piece of *information* on a block, the start
    time, sits on its own opaque `--tl-hour-pill` chip.
  - **A token's number is not the screen's number wherever that token is reused over something else**
    (v17.9.0). That chip is measured over the saturated blocks as well as over the page: it is drawn at full
    strength and quieted by `FW.medium`. **Opacity conflates QUIET with FAINT; weight separates them.**
  - **No ink is faded with a fixed `opacity`** (v19.1.0, tested): a muted ink says "quiet" and is still
    readable. A refused control's fade is the exception (WCAG 1.4.3 leaves it out).
- **A blue WORD is `--accent-text`, never `--accent`** (v19.1.0). The accent is a fill, a rim and a ring; as
  text it fails in Dark, and in Light over its own wash. `--accent-text` is the least step that reaches 4.5:1
  on the fullest day of the month, so it clears every paler ground. The test holds it on all five grounds and
  fails a style that writes a word in `--accent`.
- **Increase Contrast is a third and fourth theme state** (v18.3.0). `(prefers-contrast: more)` is the query
  iOS sends; `prefers-reduced-transparency` did not match on iOS 26.5. One `@media` block after the dark
  tokens flips two things.
  - **The glass goes opaque**: `--tl-card-bg`, `--bg-sheet`, and in dark `--tl-popup-bg`. Each value is that
    token's composite over `--bg-app`, so a surface keeps its colour and only stops showing what is behind it.
    A change to the token does not carry its composite along; `tests/contrast.test.js` holds `--bg-sheet`'s.
  - **The hairlines take the muted ink**: `--border-soft`, `--border-sheet`, `--tl-card-border` and
    `--field-edge` become `var(--text-muted)`.
  - **Text does not change**: every ink already passes, and the setting asks for solid surfaces and visible
    edges, not a second palette.
  - The dark rule comes second inside the block, so at equal specificity it wins. The test measures
    `light-more` and `dark-more` as two more themes, where no pair may be worse than at rest, and fails if the
    block names a token its base theme lacks or leaves an overridden glass token translucent.
- **Two names for one concept is how a thing hides from its own audit** (v17.8.0). A check that enumerates
  tokens by prefix must be diffed against what is actually THERE. And when a check's verdict becomes the
  argument for accepting something else, everything that argument leans on has to be inside the check.
- **`--r-pill` clamps to half the SHORTER side, so only a SQUARE box is a circle** (v17.8.0). A single-glyph
  button gets explicit equal `width`/`height` and `padding: 0`; `min-*` is not enough, because a flex row
  stretches it back.
- Reusable JSX atoms live in `src/components/atoms.jsx` (`Overlay`, `Fld`, `Section`, `TBadge`, `Toggle`,
  `mkInp`, `mkBtn`, …). New UI composes from them; add new atoms there and never redefine one.
- **`mkBtn` already sets `boxShadow`, so `Object.assign`-ing another one REPLACES it**: it is one property,
  not a list. Write one comma-separated value, `"inset 0 -3px 0 …, var(--shadow-btn)"`. The same trap holds
  for every property `mkBtn`/`mkInp` own.
- **The quiet button: one look for everything that does not commit** (v18.14.0, Patryk). The field's pale fill
  (`BTN.quiet`, `--btn-quiet`, an alias of `--bg-input`), the field's edge (`--field-edge`),
  `--text-secondary` words, no shadow, at the same size, so Back or a day arrow does not speak as loudly as
  Save.
  - **The fill decides, in one place**: `quietLook(background)` is read by `mkBtn` and `mkSolidBtn`, so
    `cond ? blue : BTN.quiet` carries its ink, edge and shadow with the fill, and a button that names no fill
    is quiet. So a fill goes INSIDE the call (`{ ...mkBtn(), background: x }` keeps the quiet ink), and
    `boxShadow` in `extra` hands the shadow back.
  - A quiet button flips with its theme, so it may sit on anything; `tests/contrast.test.js` measures its
    words on the seven surfaces it sits on. The header's gear and search are quiet too (`CHROME_BTN`,
    `App.jsx`), and so are both steps of the split menu (v18.16.0): two equal choices are not a primary
    action.
  - **What Patryk kept solid**: Following (dark) and Optimiser ON (green) beside their quiet idle states, Undo
    in solid blue, the grey title pills, Completed on a button, and Send the moment it can send. Going between
    the two is one change, in and out: `.mgt-hover-scale, .mgt-press` also ease `color` and `border-color`, so
    a flip never snaps its words or edge under a moving fill.
- **`mkInp` / `mkBtn` return *style objects*, not JSX**: `<input style={mkInp()}>`,
  `<button style={mkBtn({...})}>`. The sibling Scheduling app's equivalents return JSX, so do not assume a
  `className` or prop passthrough.
- Prefer the **`Toggle` atom** (`Toggle({ on, onClick, label })`) over `<input type="checkbox">` for booleans;
  a native checkbox is fine only in multi-select grids and native forms. **`label` is required**: it is the
  switch's accessible name (see Accessibility for what to put in it, and what a `.map` must put in it
  instead).

---

## UI / style rules

- Translucent / glass, iOS-inspired surfaces; rounded corners; the shared accent (`--accent`).
- **`--bg-app` is ONE flat tint per theme, not a gradient** (v17.9.0, Patryk). A backdrop either commits to
  being seen or commits to being a surface: if a gradient is ever wanted here again, ~8 L\* from end to end is
  the bar.
- **One app font** (v16.0.0): the stack is `--font-app` in `src/index.css`.
  `input, textarea, select, button { font-family: inherit }` is load-bearing, because form controls do NOT
  inherit font per the CSS spec. Never re-introduce an inline font-family literal; the one exception is the
  `Kbd` keycap atom (monospace).
- **A modal title is a flat label** (v18.2.0). `ModalTitle` has no shadow and no rim, which are a button's
  dress and made "New booking" read as something to press. The colour stays, because it matches the button
  that opened the modal.
- **A minus is U+2212, never a hyphen** (v18.2.0), which is narrower than the "+" beside it. **And a − or + is
  named for what it steps**: "Decrease Daily cutoff", "Increase Tier 2: stay for", with the row in the name
  where a stepper repeats per row (`who`). `tests/a11y.test.js` refuses a button whose whole content is a
  hyphen, and a − or + without an `aria-label`.
- **Red means destructive, and only that** (v18.2.0). A Dismiss, a Clear, a Reset, a Cancel and a dialog's
  go-back are the quiet button (Layout's rename and add-table Cancel is `CANCEL_X`), so a thing that is not a
  deletion has no red to reach for.
- **A destructive button is ONE solid red, at rest and armed** (v18.2.0, Patryk). Everything that deletes,
  removes, voids, unblocks or clears is `mkDangerBtn` (atoms): solid `--app-danger-solid` with the solid rim,
  on `mkBtn`'s geometry. Arming a two-tap confirm changes the LABEL ("Confirm — remove") and nothing else, not
  the colour and not the size under the finger.
  - **For half a second after arming, a second tap does nothing** (v18.14.0, Patryk), or a double tap goes
    through both. `armSettled` (`lib/arm-guard.js`) is the one clock, and `tests/arm-guard.test.js` fails a
    two-tap button that does not ask it. **A confirm dialog's action takes the same half second once the
    dialog is on top** (`CONFIRM_MODALS`), because it opens where the finger may still be.
  - **A row of a menu is the exception** (v18.14.0, Patryk): Delete on a menu is red words on the menu's
    surface, and the solid red is the confirm's.
  - **A Delete or a Remove carries `TrashIcon` before its word.** Void voucher, Unblock and Clear this range
    do not: they delete no thing. A confirm dialog's red button is `mkDangerConfirm`, the same red on
    `mkSolidBtn`'s geometry.
  - **The editors' small icon-only × removers are the exception and stay quiet**: ONE look, `mkRemoveX`, each
    NAMED for the item it removes ("Remove Tier 2"). An armed tier × becomes "Confirm — remove" in the red, in
    a slot reserving that width (`TIER_ARMED_W`).
  - **Never a danger border on the danger tint**: that is the banned shape below.
  - **The sentence saying what the second tap does sits UNDER the button**, never above it or in front of it,
    so nothing moves the control.
  - **A row whose buttons sit beside its text gives the text a flex BASIS**, or on a phone the buttons take
    their width out of the text instead of wrapping under it. **Its button group reserves the ARMED width**
    (`minWidth` + `flex-end`), or the first tap wraps the button a line down and the second misses it. The
    reserve is the armed width measured and rounded up (`ACTIONS_W` 227, `RULE_ACTIONS_W` 202): every pixel
    above it comes out of the text. **Where the armed label is the SHORTER one, the button keeps its resting
    width** (`DELETE_W`).
  - **Any control whose width changes does the same** (v18.14.0, Patryk): Follow keeps "Following"'s width
    (`FOLLOW_W`), a template's buttons reserve the armed one, and the duration Reset ends a row as wide as the form.
- **Who asked decides which side the solid sits on** (v18.14.0, Patryk). A confirm that follows your own press
  of Delete, Cancel booking or Archive keeps `Back` on the left and the action on the right, because the
  right-hand button is what you came for. "Unsaved changes" follows a Back, ✕ or outside tap, perhaps by
  mistake, so there the way back takes the right, in solid blue where the thumb goes for Save, Discard the
  left in its solid red, and Enter and Escape both keep editing. Log out's question (v19.3.0) is built the same, with Stay on the right, because it is asked only when unsent changes would be lost. Its title names the situation, and its second
  sentence what the loss costs. The "Couldn't save" banner follows the same rule: Retry on the right, Discard
  on the left in two taps (`PARKED_ARMED_W`), in slate, because a red there would read as cancelling the
  booking.
- **A surface that carries data is OPAQUE** (v18.2.0). Glass is for chrome: whatever is behind a translucent
  cell tints it, colour that reads as data and is not. The Week / Month cells are `--bg-cal-cell`, and the
  busyness shading's key is drawn from the same `HEAT` scale.
- **A surface inside a sheet takes `--border-soft` as its edge, never the white rim** (v18.18.0, Patryk). The
  desktop card is 98% white, so a white rim on it is invisible, and the same screen read differently by width
  alone. `tests/contrast.test.js` fails a component that draws `--border-input`.
- **The phone's sheet is solid** (v18.18.0, Patryk). It has no blur, so at 0.98 the page ghosted through.
  `--bg-sheet-mobile` is the colour 0.98 drew over `--bg-app`, and `MOBILE_BAR` shares the token. The desktop
  card stays at 0.98 under its scrim and blur, where nothing legible comes through.
- **A paused item fades its TEXT, never its controls** (v18.2.0), or Edit and Delete look disabled while both
  work. ONE look for reminders and standing bookings: both lines at `PAUSED_FADE` (0.55, atoms) and an outline
  "Paused" tag that says the state.
- **A selected SEGMENT is lifted, not filled** (v18.2.0). **The solid accent in the header is reserved for the
  primary ACTION ("+ New"); a selection is shown by lift**, or "where I am" and "what I can do" read as one
  thing. A `--bg-tabbar` track, the chosen segment a `--bg-tab-active` pill with `--shadow-btn`, shared as
  STYLE through atoms' `SEG_TRACK` / `segStyle`. The chosen ink is `--text-primary`, because the accent does
  not reach 4.5:1 there. The track's hairline is an inset shadow, so the control stands exactly `H.control`
  tall. **It is the ONE segmented look**: the view switcher, Settings' tabs, Week / Month / Stats, and
  Layout's Indoor · Outdoor. Each carries `aria-pressed`, so which one is on is said and not only drawn.
- **Every Settings tab is in view** (v18.2.0), never a row that scrolls sideways with nothing saying so. On a
  tablet the card is 800px (`SETTINGS_CARD_W`) and the nine sit on one row. Where one row does not fit, the
  tabs become a BALANCED grid: the fewest rows whose equal cells hold the widest label (`tabColumns`, measured
  in the platform's font, not by breakpoint), so 3 × 3 on a phone (Patryk) and never a lonely last tab. A grid
  is `R.inset` cells inside `R.card` with the 4px padding between, so the corners are concentric; pills stay
  for one row.
- **Windows hang from a fixed top, with their title pinned** (v19.1.0, Patryk). A centred card that changes
  height moves its TOP, and with it the tab or button under the finger. One prop does it: **`Overlay`'s
  `header` is the title and the controls that belong to it, pinned above the part that scrolls, and having one
  is what hangs the card** at 5dvh, where a centred card already sits at its 90dvh ceiling. Only the bottom
  edge follows the content.
  - **What is pinned is the title AND its controls**: Settings' tabs, More's Week / Month / Stats and the
    period, Find a booking's search box, Assign's Selected line. A plain form pins its title.
  - **A small question has no header and stays centred**, over what it asks about: Unsaved changes, Cancel
    booking?, the seat note. **So do Booking history and the block table window** (Patryk): short, and hung
    they read as stuck to the top of the screen. `tests/window-header.test.js` holds the list. The inbox and
    the photo viewer keep a layout of their own.
  - The phone's sheet is full-screen, so its top never moved; its header pins too. A hairline under the
    header, the footer's own, shows that what scrolls goes under it.
  - More's `AutoHeight` takes Settings' `watch`, because every mode switch and month step replaces the body.
- **Every Settings tab is drawn on the same cards** (v18.2.0): `Section` cards, titled in the Collapsible
  header's type (14px, semibold, primary ink). And **a cheat sheet lists a key only where the key works**,
  through the gate the key handler itself checks: the simulator's X only in the sandbox, the inbox's keys only
  with the WhatsApp module on.
- **On a phone, the create actions live in a bottom bar** (v18.2.0). Below 600px Walk-in and "+ New" are
  `MOBILE_BAR` (App.jsx): fixed to the bottom, two equal thumb-width buttons, the opaque `--bg-sheet-mobile`
  with a hairline and `--shadow-soft`, NO blur (the ≤4 budget), z 100, over the page and the toasts and under
  every modal. A spacer of the same height ends `<main>`, so the last row is never under it.
- **The Summary sits beside the date controls only on one line** (v18.2.0). Its basis, and its headline's, is
  its own one-line width, so where it does not fit it takes a full-width line underneath: 12px under the
  header, 8px under the controls. The controls' centring on the card (`DATE_CTRL_DROP`, 9px) applies only
  while the Summary is MEASURED on their line (`useSharesLine`). **Its opened body is a row of its own**
  (v18.14.0): it portals into a slot under the date row, full width, so the lid and the controls hold still
  and Print and More stay reachable on the tablet.
- **The view switcher keeps its own place in the header** (v18.2.0, Patryk). A control that moves because
  something else changed width does not look good in use.
- **What a decision is about never truncates** (v18.2.0). In a row of "the thing + what you can do to it", the
  thing keeps its width and the controls, as ONE group, wrap to a second line.
- **A control kept to a row's right edge carries its own `marginLeft: auto`** (v18.2.0), never a `flex: 1`
  spacer in front of it: when the row wraps, the spacer stays on the first line and the control starts the
  next one at the LEFT. `tests/voucher-picker.test.js` refuses the spacer in every component.
- **A control's meaning is on the control, not in its tooltip** (v18.2.0). The restaurant's tablets never
  hover, so an icon that is not self-evident carries its word beside it, as Archive and Re-check do. A bare ✕
  for Close and a bare ⋯ for More are the exceptions: everybody reads them.
- **Every control carries a hover description** (v18.18.0, Patryk): what pressing it does, in the browser's
  own tooltip. That is the `title` attribute, or `description` on an atom that draws the control (`Toggle`,
  the steppers, `TimeChip`, `SearchField`, `DateField`, `CountryPicker`, and `TagChips`, where it is a
  function of the tag's label). Mouse only, so the rule above still holds. `check:style` Rule 14 fails a
  control without one:
  - **What happens, starting with a verb, on one line, with no full stop**: "Save the booking and close the
    form".
  - **It says more than the visible words, never only those.** For a field, it says what goes in it ("Guest's
    phone number, with the country code").
  - **It names the item where several controls share a word**: "Move 9 up in Prefer", not "Move up".
  - **It never states the control's state.** `aria-pressed` and `aria-checked` say that, and a tooltip reading
    "On" is wrong half the time.
  - **A key comes last, from the shortcut table**: `"Open the WhatsApp inbox" + keyHint("inbox")`. Never type
    the key: Rule 14 fails "(I)" written by hand, because the table can move it.
  - **A stepper's description is what it steps**, and its buttons read "Decrease …" and "Increase …" of it.
  - **On SVG** the attribute does nothing; the element takes a `<title>` child, first inside it.
  - A `title` is also the accessible DESCRIPTION, and the NAME of a control that has no text and no
    `aria-label`: there Label in Name still applies, so it starts with the word the control is known by.
- **A day is written ONE way: "Thu 24.09"** (v18.2.0): weekday, day and month, and the year only when it is
  not this year ("Fri 15.01.2027"). It is `formatDay` in `lib/day.js`, and nothing else writes a date on
  screen. The weekday leads because staff think in service days.
  - Two exceptions, each an option of `formatDay`: **no weekday** where one would be noise or is already there
    (a voucher's dates, the Week view's range, the Day sheet), and **the year always** on the printed Day
    sheet, which gets filed. The native date input and the spoken day announcement ("Thursday 24 September")
    stay as they are.
  - **Stored text keeps ISO**: a history entry or an Activity log line is a record, never re-written;
    `formatDaysIn` writes its dates the house way on the way to the screen. The CSV export and a file's NAME
    stay ISO too, so they sort by day.
  - **A column of dates is as wide as its widest date** (`showsYear`), so a year never pushes one row's times
    out of line.
- **A number and its word are joined by a NO-BREAK space** (U+00A0, v18.2.0), as are a weekday and its day: a
  wrapping line never ends on "Thu" or on "4". Every count on screen goes through `countLabel(n, one, many)`
  (booking-logic.js; `guestsLabel` calls it), and `tests/count-label.test.js` fails one typed as
  `n + " word"`. Stored records keep the plain space they were written with, and anything that SEARCHES the
  text as shown folds it to a plain space, or a typed "Thu 24.09" finds nothing.
- **Money is written ONE way: "20 €"** (v18.2.0): the amount, a NO-BREAK space, the restaurant's currency
  symbol (`settings/general.currency`), through `money()` in `lib/vouchers.js`, which also rounds to the cent.
  A field's label keeps the bare unit, "Deposit (€)".
- **A phone is written ONE way: "+34 612345678"** (v18.2.0): the calling code, one space, the digits, through
  `formatPhone` in `lib/customers.js`, which finds the code in the country picker's own table (`dialOf`). The
  digits are not grouped, because groupings differ by country and the app has no table of them. A code the
  table does not know is shown whole. The stored string keeps what was typed.
- **A table the layout does not have is DASHED, never a real pill** (v18.2.0). `TBadge`'s `missing` state: no
  zone fill, a 1px dashed border, the id in `--text-secondary`, named "Table 9, not in the layout". Dashes are
  this app's word for "not really there". Every surface asks the SAME rule, App's `missingTables`.
- **A List card is a table row: every badge and button keeps its column** (v18.2.0). Each width that varies
  from card to card takes a fixed one: the status cell 98, the next-step button 117, the flags a 104 basis. An
  OPTIONAL control goes at the far end of a right-anchored group (No show left of Assign), so it moves nothing
  when it appears. A thicker border is paid for out of the padding, never out of the content's x. **The name
  column is sized to the DAY** (Patryk): the widest of the day's names, capped at 180, where a longer one
  wraps inside it. The order is **name → covers (the size ring) → status → flags**, and the flags sit INSIDE
  the covers + status box, so they cannot wrap alone and move that card's covers.
- Every modal uses the **`Overlay` atom** (blur, and the mobile-sheet / desktop-card branching).
- **Popovers and dialogs use the opaque sheet token**, not the translucent card token, which reads
  see-through.
- **≤4 simultaneous `backdrop-filter: blur()`** (`tests/blur-budget.test.js`). The view cards spend none
  (v18.3.0): over the flat `--bg-app` a blur changes nothing visible. The worst stack is Split View + booking
  form + discard confirm, at 4. **A modal opened over another modal makes the one under it `covered`**
  (v19.0.3): its scrim and card stop blurring, since the one above blurs everything under it.
- **Keyboard focus is a designed state** (v17.8.0): one `:focus-visible` rule in `src/index.css` and a
  `--focus-ring` token per theme. **`outline-offset: 2px` is what makes a single colour enough**, because the
  ring lands on the page and not on the control's own fill. No inner hairline: inline `boxShadow` beats it on
  most controls. The offset needs 2px of room, so a control flush inside an `overflow: hidden` scroller has
  its ring clipped, and takes the hover-lift's `padding-inline` gutters. **Nothing else in the app may wear a
  plain outline**, or it reads as focus.
  - **A control whose pill is a WRAPPER takes the ring on the wrapper** (v18.0.0). `.mgt-datefield` hides the
    native input's ring and draws the same one on the wrapper through `:has(input:focus-visible)`. Both halves
    or neither: hiding one without drawing the other leaves no focus signal at all. Both sit inside
    `@supports selector(:has(*))`, so a browser without `:has()` keeps the input's own ring.
- **A status button carries its OWN mark, from ONE source** (v17.10.0). `StatusIcon` (`Icons.jsx`) is read by
  the List card, the edit form's Status row, the quick-status popup, the timeline block's rail and the
  floor-plan table, so no surface says a status by colour alone. Adding a status means adding a row there,
  nowhere else. It is exported as a COMPONENT, not as the bare map, which would break Fast Refresh. The mark
  on a button is `IC.control`.
  - **On a rotated SVG glyph only the CENTRE COLUMN is rotation-invariant** (v17.15.7). `TableGlyph`
    counter-rotates its label group, so a mark offset to a corner lands on a different edge at every table
    rotation. Anything counter-rotated to stay readable must also be centred.
- **A free floor-plan table can say how long it stays free** (v18.2.0; Settings → App → Table availability,
  per person, on by default). "until 19:30" sits in the status mark's place, under the id, in
  `--text-secondary`; nothing is drawn when the table is free to closing. When the window is shorter than a
  default-size walk-in's visit plus the turnaround, the label takes `--warn-text` and the rim goes DASHED in
  the same ink (`6 4`); resetting is dashed too, muted and `4 3`, so the label tells the two apart as well as
  the colour.
- **A control's LABEL is not selectable text** (v17.10.1). One rule in `src/index.css`,
  `button, [role="button"] { user-select: none; -webkit-touch-callout: none }`, because a long-press is TWO
  gestures at once: ours, and the OS starting a text selection on the buttons under the finger. **Scoped to
  controls, never to a container**: staff select the phone number off a List card. A DECLARATION assertion in
  `tests/stylesheet.test.js` guards it.
- **A new icon is judged rasterised, at the size it ships at, magnified, beside the marks it could be taken
  for** (v18.0.0). It decides the size rather than confirming it: `HistoryIcon`'s hands merge into its arc at
  14px, so it is not a candidate for a block flag or a List tag, where marks render at `IC.control`.
- **No control wears a typographic mark** (v17.9.0): dismiss, confirm, disclose, navigate, rename, print,
  assign, every flag on a timeline block and the status marks are all SVG from `Icons.jsx`. Text keeps only
  prose arrows inside sentences and keycap labels. **Check for a reuse before drawing**, and **copy that
  describes a glyph has to change when the glyph does**. An HTML entity is invisible to a glyph grep.
- **The seating preference is a flag, and the block drops it LAST with the deposit** (v18.2.0, Patryk). A
  house with an arrow inside is Indoor, one with an arrow outside is Outdoor; the block shows the mark alone,
  the List card mark plus word, as with all its flags. As a block narrows, the overstaying mark survives
  longest, then the deposit and the preference, then repeat no-show, locked and the preferred-tables star.
- **Chrome sits with what it acts on, not with other chrome** (v17.9.0). Settings leads the title block,
  because the lines beside it are the restaurant's configuration read back, and Find-a-booking joins the
  action cluster between "+ New" and the connection dot.
- **The waitlist is a PENDING thing, so it wears the pending amber** (v17.10.0, Patryk): "Add to waitlist",
  the panel's title, and the count badge while a table is free for somebody waiting (quiet otherwise). Not the
  burnt orange, which means *something has gone wrong or needs undoing*. The "table free" signals stay green:
  an opportunity opened. **The contrast cost was chosen with the numbers on screen**, over an outline and a
  dark ink; the note beside `EXEMPT_FLOOR` says what it blesses.
- **The status MARK is a recorded exemption too, under its own criterion** (v17.16.10): a mark is a graphical
  object (WCAG 1.4.11, bar 3:1), and three of the six are under it. Patryk's decision was record, don't
  change: a halo or outline would be a NEW treatment that has to reach the timeline rail, `SBadge` and the
  plan table in one version. What keeps it defensible is that the mark is never the only carrier: the fill
  remains, and the accessible name says the status in words.
- **Accent = primary action or current selection. Nothing else** (v17.8.0): not identity, not decoration.
  Before reaching for a hue, check it is free: green seated/success, amber confirmed/pending, burnt orange
  warn, red danger, purple indoor, teal outdoor, graphite `--tag-flag` for booking flags.
- **A control that is always there wears the orange only while pressing it would help** (v18.18.0, Patryk).
  Reshuffle is quiet at rest and burnt orange when the day has something to gain: today with the Optimiser
  off, or while the "Tables could be reshuffled" check fires. A colour that is always on carries no news.
  `tests/quiet-buttons.test.js` pins it.
- **Notifications are ONE surface** (v17.8.0). Every in-flow banner and every floating toast is the same pane:
  a soft semantic tint, a **1px** border, `R.card`, and the colour carried by ONE leading mark. Never a 2px
  ring around a saturated wash, and **never a card inside a card**: banner rows are transparent and
  hairline-separated (`--border-soft`). Connection-shaped toasts use the header dot's own `--status-*` tokens.
  - **All in-flow notices live in ONE `NotificationStrip` pane** whose collapsed height is one row however
    many fire. A new one is a section in App's `notifSections`, in severity order, never a new pane.
  - **An in-form error is a strip SECTION too** (v17.15.0): `InlineAlert` (atoms), a tinted pane, the mark and
    the message in the tone colour, no border, no separate title.
  - **A toast stays on screen while the view under it scrolls** (v19.0.0): its layer is sticky, with no
    height, so the Undo pill never scrolls away.
  - **The Undo pill's seconds are seconds on the screen** (v19.3.0, Patryk): they wait while a message that
    leaves by itself has its place (`coversUndo`, `lib/message-time.js`), but not while the device catches up
    with the server, which can take minutes: what Undo would put back is old by then. Covered, it is gone,
    and takes no tap.
  - **A sentence nobody expected stays as long as it takes to read** (v19.3.0, Patryk): a refusal, an approval
    and a drop's answer have 3.5s up to seven words, half a second for each word after that and ten seconds at
    most (`readingMs`, `lib/message-time.js`). A confirmation ("Booking saved.") keeps its fixed 3s. **Every
    message counts from the last time it was said**, so the one before never takes it away. **And a refusal is
    over once the next press is answered** (`clearRefusal`), or it stands over what worked after it.
  - **Register every new pane's ink and tint in `tests/contrast.test.js` when you add the pane.** Neither the
    coverage guard nor `check:style` can see that pairing.
- **A semantic pane picks a ROLE, not two tokens** (v17.15.2). `ALERT_TONES` (atoms) names `danger` · `warn` ·
  `success` · `offline`, each a `{ tone, tint }` pair. Two tokens that must agree are one decision;
  hand-paired, they drift below AA while looking reasonable. **`--status-offline` is never the ink on
  `--danger-bg` or `--app-offline-bg`**: it is one red in both themes while the pane under it inverts, and three
  notices shipped below AA with it. The connection dot keeps it. `CHIP_TONES` is the same move for `OutlineChip`.
- **The banned shape has TWO replacements, and whether the notice has rows decides which** (v17.15.2).
  `InlineAlert` is one sentence. **`AlertPanel` + `AlertRow`** is a titled list: tinted pane, no border, mark
  and title in the tone, transparent rows separated by hairlines and indented to `NOTIF_GUTTER`, so row text
  starts under the TITLE. Neither is `BannerRows`, whose rows arrive and leave while you watch.
- **The warn ink is hue 30 in BOTH themes** (v17.15.2), and `--app-warn-solid` follows it. One role, one hue,
  whatever treatment carries it and whichever theme.
- **A tag is a chip where it is chosen and a word where it is read** (v18.5.0).
  - In the booking form and in an opened customer it is `OutlineChip as="button"` at `size="small"` and
    `H.chip` (`TagChips.jsx`). Pressed is the success tone AND a check mark: "this guest has an allergy" must
    not rest on a colour. No room is reserved for the mark, which would set every unpressed label off-centre.
  - **The mark's arrival is eased, in and out** (Patryk): a horizontal `Reveal` at `speed="move"`, with the
    4px gap INSIDE it, or the chip jumps 4px at each end. The ring and the ink ease over the same 240ms for
    every chip that is a button (`CHIP_BUTTON_EASE`), an inline transition that restates the hover and press
    classes' list, because it replaces them. `tests/motion.test.js` pins each.
  - On the List card a tag is a WORD in the flag row, in `--text-secondary`, with no mark. On the seat note
    they are outline chips above the note. On the printed sheet they lead the Notes cell in bold. The timeline
    block draws nothing for a tag (Patryk): its hover title and spoken label carry it.
- **Three label treatments, and context decides which: match whatever sits next to you** (v17.8.0).
  - **SOLID** where a tag competes inside a busy row: the fill carries the colour, the text is
    `--text-on-accent`, the rim is `RIM_SOLID`. `SBadge` wears it, with its `StatusIcon`.
  - **OUTLINE** where a chip stands alone as a count or a disclosure: no fill, a **2px** border in the
    semantic hue, text in the same family.
  - **TEXT** where the colour carries itself: no fill, no border. The List card's flag row is icon-led text
    throughout (v17.15.5), in `TimelineBlock`'s own rail order, so a booking has one visual vocabulary. Its
    ink is what the fill used to be: `--warn-text` for problems, `--success-text` for money taken and the
    running seated counter, `--text-secondary` for settled facts.
  - **The fourth shape is banned: a pale semantic fill *plus* a border in the matching hue *plus* bold text in
    a third shade.** It encodes one signal three times and is the stock badge every framework ships. The
    outline chip drops the fill and earns its extra border pixel; do not "restore" the fill.
  - **One treatment per row, wherever the row goes.** **Treatment and SCALE are two separate answers**
    (v17.15.6): `SBadge` is `T.small` with `2px 8px`, because the one filled element must not also be the
    tallest thing in the row.
  - **A card is a text-bearing surface the moment a fill comes off a label on it**: measure that pairing in
    `tests/contrast.test.js`, because no guard sees it arrive.
  - **An outline chip is a SHEET treatment**: its ink and its border both flip, so on a theme-INVARIANT fill
    it breaks in exactly one theme. **A `BTN.*` fill takes `--text-on-accent` and nothing else** (`BTN.quiet`
    is the one exception: it is a sheet surface); a control whose contents are chips or muted glyphs belongs
    on a sheet surface.
  - **An outline chip's border is DERIVED from its text** (v17.15.0): `--chip-<role>-border` is
    `color-mix(in srgb, var(--<role>-text) 50%, transparent)`, declared ONCE, because each references an ink
    that already flips. **Build one with `OutlineChip` or it will drift, and nothing will tell you**: nothing
    scans for a chip that never imported the atom.
  - **No button is an outline** (v19.2.0, Patryk). An alternative to the main save is the quiet button with its
    words in the status's ink ("Save pending"): the one outlined button in the app stood out more than Save.
  - **Audit a SHAPE with a brace-balanced scan of the whole style object, never a line grep** (v17.15.2): the
    two halves of the banned shape are often on two lines.
  - Clickable chips are the documented exception to a bare label: they are buttons, and their border is the
    affordance. When you strip a chip, check the copy that described it.
- **`--suggest-bg` is a CHIP fill, `--suggest-bg-soft` is the pane fill.** At banner size the chip green
  outshouts the amber above it, and a suggestion must never be louder than a warning.
- **Every modal is a real dialog** (v17.9.1). `Overlay` carries `role="dialog"` + `aria-modal="true"`, traps
  Tab, restores focus to the opener, and on open focuses its own container (`tabIndex -1`, no ring): focusing
  an input pops the tablet keyboard, and focusing the first button puts a destructive action one Enter away.
  **Escape is deliberately NOT handled there** (`useKeyboardShortcuts` owns the app-wide chain). The
  accessible NAME is resolved **from the DOM**, not a prop: `#mgt-modal-title` (`ModalTitle`, an `<h2>`), else
  the first heading, else a generic label, because **`aria-labelledby` pointing at an id that is not in the
  tree leaves the dialog NAMELESS.**
- **`prefers-reduced-motion` and the manual toggle are different intents** (v17.9.1). The OS query kills
  transforms and keyframes but keeps a 120ms colour/opacity cross-fade: WCAG 2.3.3 asks for LESS motion, not
  none. The per-device "Reduce animations" toggle keeps the TOTAL kill, because its job is weak tablet
  hardware, where the cheapest frame is no frame.
- **A modal that REPLACES its body resets its scroll port in the click handler** (v17.9.1), through
  `useOverlayScroll()`, while the OLD content is still mounted. In a layout effect it kills the height
  animation: writing `scrollTop` forces a layout after `AutoHeight` has set the new height, and the transition
  has nothing to start from.

### Theming / dark mode (v14.2.0)

- **Where the CSS lives** (v17.15.1): every rule and token below is in **`src/index.css`**, imported by
  `src/main.jsx`, so the service worker can cache it. Only the no-flash boot script is still inline in
  `index.html`, pinned in the CSP by hash.
- Light + dark via CSS custom properties: `:root` (light) + `[data-theme="dark"]` overrides, with
  `<html data-theme="…">` set through `document.documentElement.dataset.theme`. A theme flip is **one DOM
  attribute change, with zero React re-render** of the tree.
- **Hook:** `useThemeMode(explicitPref) → isDark` (`src/hooks/useThemeMode.js`) writes `data-theme` and
  follows the OS live when the pref is `undefined`, the contract shared with Scheduling. The inline script
  paints the theme before React mounts, because the hook alone runs too late.
- **The theme follows the signed-in ACCOUNT** (v17.6.0, `settings/users/{uid}/prefs`), and
  `localStorage["mgt-theme"]` is the copy read before React mounts: drop the copy and every load flashes the
  wrong theme. **Four sites share that key and its `"dark"` / `"light"` convention and must stay in step**:
  `readThemePref()` (`useShellPrefs.js`), the Settings toggle, the no-flash script and the DEV override below.
- **Automatic dark mode** (v18.0.0) follows this device's light/dark setting, live, and **Dark mode is locked
  while it is on**: the `Toggle`'s native `disabled`, with "Controlled by Automatic dark mode." under the
  faded title, so the dimmed switch says why. The stored value is `"auto"`, which every theme site already
  reads as "follow the OS".
- **`?theme=dark` / `?theme=light` is a DEV-only override** (v17.9.0), for looking at a theme without writing
  to a real user's saved settings. **The non-write is the feature**: the prefs-seeding effect skips BOTH
  halves of its theme branch, because `themePref` holds the FORCED value and would be written up as a choice,
  and `onToggleDark` skips `saveUserPrefs`. It is inert in production: Vite strips the `import.meta.env.DEV`
  branch, and the no-flash script gates on hostname.
- **No rgba/hex literals in JS: every colour references `var(--…)`.** `STATUS_COLORS` + `TBL` are RGB-channel
  triplets composed as `rgba(var(--…-rgb), a)`; `BLOCK_BG` + `BTN` are direct tokens (theme-invariant
  saturated fills, where only a status chip's TEXT flips). A surface and the text on it flip together.
- **Token families** (`src/index.css`): surfaces `--bg-*`, borders `--border-*`, `--scrim`, shadows
  `--shadow-*`, semantic text `--text-*` + `--accent-text` + `--warn-text`/`--danger-text`/`--success-text`,
  and the banner trios `--warn-*`/`--danger-*`/`--suggest-*`, whose bg, border and text move together.

### Hover affordance (v14.3.0)

- **`.mgt-hover-scale` is opt-in per element** (`src/index.css`): `scale(1.08)` over `--t-tap`, behind
  `:hover:not(:disabled)`. `mkInp` / `mkBtn` return style objects, so the class goes **directly on the
  call-site element**, not through a prop. Their inline background, shadow and radius beat the hover rule, so
  those controls only scale; a bare element also gets the opaque `--bg-hover-card` and `--shadow-soft`. A
  control that is blocked without being `disabled` (TableGrid's busy cells) has the class withheld.
- **Any `.mgt-hover-scale` element sets its own `borderRadius`** (v17.7.0). The rule sets none: a radius there
  squared off every pill on hover, and `inherit` takes the PARENT's. So a radius-less element shows the hover
  fill as a hard-edged rectangle. Treat a missing one as a bug.
- **The `:hover` rule is wrapped in `@media (hover: hover) and (pointer: fine)`** (v15.1.0). iOS Safari makes
  `:hover` STICKY after a tap. Shared with MGT Scheduling: keep the two in sync.
- **A colour token may only sit on a surface that flips with it** (v17.8.0). The `--*-text` tokens INVERT
  between themes, so on a hard-coded pale fill they invert the text out from under itself. The
  kitchen-suggestion chips are therefore on hex literals (`KTXT_OK` / `KTXT_TIGHT`), and that is the correct
  answer, not debt. **Triage a colour exactly like a shadow: ask whether the SURFACE UNDER it flips.** If it
  doesn't, the thing on top must not either.
- **Two questions choose a shadow** (v17.10.1): does the element read as RAISED, and does its own fill FLIP
  with the theme? Raised + flipping fill ⇒ `--shadow-btn`. Raised + fixed fill ⇒ **`--shadow-btn-solid`**. Not
  raised ⇒ `--shadow-flat` either way (it has no inset, so the fill question does not arise). Recessed ⇒
  **`--shadow-well`**. Floating ⇒ `--shadow-popover`; a card on `--bg-card` / `--bg-soft` ⇒ `--shadow-card`; a
  text field ⇒ `--shadow-input`.
  - **A set of fills that MIXES both kinds counts as fixed**: `BLOCK_BG[status]` does, so `SBadge`, the
    timeline's status swatch and the Plan legend's take `--shadow-flat`.
  - `--shadow-btn-solid` keeps the same INSET in both themes, because that highlight sits on the element's own
    invariant fill, while its DROP deepens in Dark, because it lands on the page. `--shadow-btn-accent` /
    `--shadow-btn-success` do not deepen: a primary button glowing in its OWN hue is not elevation.
  - **A white inset is allowed only over a theme-invariant fill** (`check:style` Rule 2): light's highlight is
    3–8× too bright in Dark. `/* @fixed-fill */` marks a fill the line scanner cannot see.
  - **No bare drop-shadow literal** (Rule 6), whatever property or `const` it sits behind: a black shadow that
    does not deepen can be invisible in Dark. `/* @shadow */` marks the two genuine one-offs, the timeline's
    drag lift and the `Kbd` keycap. Rings and glows (`0 0 0 3px …`) are not drop shadows and are not on this
    scale.
  - **Sweep for the VALUE's shape, not the property it ends up on.**
  - **A rule stated in this file does not apply itself to a site added after it.** When you copy a component,
    diff it against its twin, not against your memory of the twin.
- **`--shadow-input` is for RECESSED fields, `--shadow-btn` for RAISED controls** (v17.8.0): the input token's
  inset highlight is what makes a field look sunken. Text inputs and `<select>`s keep it; a button never wears
  it.
- **One stepper: `mkStep(size)` in atoms** (v17.8.0).
- **THE HOVER LIFT IS FOR CONTROLS, NOT FOR CONTAINERS OF CONTROLS** (v17.9.1). `scale(1.08)` is a PROPORTION:
  3px on a 40px button, ~30px on an 820px List card, which slid that card's own buttons out from under the
  cursor. A surface that HOLDS click targets, or a row as wide as its card, pane or menu, gets
  **`.mgt-ac-row`** instead: a background tint, no transform.
  - Both colours arrive as custom properties (`--row-bg`, `--row-bg-hover`), **because an inline `background`
    beats a stylesheet `background-color`**. When you add `.mgt-ac-row` to an element, DELETE its inline
    `background`: the source shows nothing wrong.
  - **The class is then LOAD-BEARING**: it paints the surface's resting fill, so dropping it conditionally
    leaves the surface transparent. It is in `CRITICAL_SELECTORS` for that reason.
  - A tint needs padding to read as a row rather than a hairline band, and a matching negative margin keeps
    the resting layout put: measure that, don't compute it. On a `<button>`, `calc(100% + 20px)` +
    `border-box` is the width that holds; `width: 100%` with negative margins is over-constrained, and no
    `width` at all shrinks to the text.
- **A field inside a menu that clips takes the tint, not the lift** (v19.0.3): the lift grows it past the
  menu's `overflow: hidden`, which cuts its edge and its focus ring. The search boxes in CountryPicker's and
  TimeZonePicker's menus take `menuSearchBox()` (atoms), marked `@no-lift` with that reason.
- **The third affordance: `.mgt-glyph`, for SVG** (v17.9.1). A floor-plan table can take neither of the
  others. `.mgt-hover-scale` sets a CSS `transform`, which **REPLACES an element's `transform` presentation
  attribute**, so the table teleports to the plan's origin, and `.mgt-ac-row`'s `background-color` paints
  nothing on a shape. It gets a **halo** (`--glyph-halo`, theme-split) on hover, on the SHAPE, so chairs and
  the id pill stay flat, plus `.mgt-press`'s dim. It is applied INSIDE `TableGlyph`, gated on the table being
  interactive, so PlanView and the plan editor agree.
  - **An SVG element given an ARIA role takes every shared rule for that role, and here that is usually a
    transform** (v17.12.0; `src/CLAUDE.md`). Both press rules carry `:not(.mgt-glyph)`, in the SELECTOR:
    `.mgt-nopress` would say "this control is inert", which a plan table is not. `user-select: none` still
    applies. `tests/stylesheet.test.js` holds the declaration.
  - **Never brighten a fill that carries meaning.** `brightness()` clips a saturated fill and changes its hue:
    the blocked-table orange went yellow, a different status. Darkening cannot clip, so the press may. Prefer
    an effect that adds something over one that modifies the colour.
- **Animate only the range that is VISIBLE** (v17.9.1). Inside a scroll port, **every height at or above the
  port looks identical**, so easing the full change spends its frames below the fold and the card then jumps.
  `AutoHeight` eases the clamped range `min(prev,cap) → min(next,cap)` and retakes the true height afterwards;
  when both ends are above the ceiling it takes the new height outright. Both its paths, the content swap and
  the ResizeObserver, share the pure `clampRange(live, next, cap)`, and `cap` includes the port's `scrollTop`.
  **When motion reads as a jump, measure what FRACTION of the animated range is on screen before touching the
  curve or the duration.** Three sub-traps are recorded at the component.
- **Two shorthand declarations of one property cannot merge, so don't have two** (v17.8.0). `.mgt-hover-scale`
  and `.mgt-press` share ONE `transition` declaration covering every property either animates: as two, the
  later one REPLACED the list and every element with both classes snapped. **An INLINE `transition` is the
  third copy of it**: it beats the class rule and `button {}`, so any `.mgt-hover-scale` element with one must
  list `transform`, or its lift and its press dip both snap. Grep `transition:` under `src/` when auditing.
- **A CSS rule that does not parse is dropped in silence** (v17.8.0). After a change, look for the rule in the
  live CSSOM (`document.styleSheets`), not in the file.
- **`Overlay` has a pinned `footer` slot** (v14.4.1): the action buttons render fixed at the modal's bottom
  while `children` scroll above, and on a phone they are a sticky bar with safe-area padding. **Every action
  modal passes `footer`**; a read-only popup (`HistoryPopup`) omits it. The footer has its own padding, so a
  hover lift does not clip there.
- **In the timeline, pad the SCROLLER, never the inner grid** (v14.3.1): the grid is `pct()`-positioned
  against the inner width, so padding the inner div shifts every block. The hour ruler above it has the same
  side padding and the same inner width, so one `scrollLeft` means one minute in both.

### Accessibility — the second half of the interface (v17.12.0)

Accessibility defects are the ones nobody sees: they cause no incident, so they generate no lesson, and they
never entered the loop that earned every other rule in this file. So the standard is **mechanised**:
`tests/a11y.test.js` asserts that the wirings below are still there. Three of its rules were learned by
shipping their violation: the live region, `role="button"` on a container, and `inert` on `<main>`. It reads
SOURCE, so it cannot claim the app is accessible; it claims these decisions have not been quietly undone,
which matters because **every one of them is invisible when it is removed.** Anything new is measured live,
and **a finding is a measurement with a date on it**: re-run one taken against an older release before acting
on it.

- **A live region must already exist in the DOM when its content changes.** A region that arrives *holding*
  its first message announces nothing. So `StatusToasts`' always-mounted container is `role="status"`;
  `NotificationStrip`, which mounts only when it has something to say, is a `role="region"` landmark, and the
  announcing is done by `notifAnnounce`, an always-mounted hidden region in `App`; and the booking form's
  `role="alert"` wrapper is permanently in the tree, with only its child conditional.
- **A refusal is drawn above everything** (v18.4.5). The toast that answers a refused tap or key is
  `RefusalToast`: its own always-mounted `role="status"` layer at the app's root, `position: fixed`, z-index
  400, above the popups (300 and 301), because inside the main view it was drawn under the modal it answered.
  It takes no taps and has no `backdrop-filter`. `tests/refusal-toast.test.js` fails if any z-index under
  `src/` reaches it, so **a layer added above 400 has to decide what happens to the refusal**. **Over a
  phone's sheet it stands at the bottom, above the sheet's buttons** (v19.0.0, Patryk), not over the form's
  own fields; it follows what is pinned there (`lib/sheet-room.js`) and keeps its place while it fades.
- **`role="button"` makes its children PRESENTATIONAL: never put it on a container of controls.** The List
  card holds its own buttons, which the role would hide, so it is a `role="listitem"` in a `role="list"`,
  focusable and operable. (`role="grid"` was the first choice and fails: a grid's children must be rows, and a
  `Collapsible` sits between the cards.) A timeline block is a button whose flags' meaning goes into its name,
  but it also holds the manual-assign handle, so **the role goes on an inner wrapper holding everything the
  press means, and the nested control is that wrapper's SIBLING**. Ask "does this element contain anything
  clickable" before the role, not after.
- **A role also SUBSCRIBES the element to every shared CSS rule written for it.** Grep `src/index.css` before
  adding one, especially to an SVG (`.mgt-glyph`, above).
- **Announce the SELECTION by moving real focus, not with `aria-activedescendant`.** That attribute needs a
  container that holds DOM focus, and this app's arrow keys are served by a **global window listener** that
  works with nothing focused. `ListView`'s ↑/↓ moves actual focus, which the platform announces by itself.
- **One roving tab stop per list**, or ten cards put ~70 stops between the top of List and anything after it.
  The selected card holds the stop, or the first card when nothing is selected, so the list is always
  enterable.
- **A shared component is only shared if nothing is allowed outside it.** A surface leaves it for a plausible
  reason that nobody re-checks and takes every invisible guarantee with it, as `ReminderEditor` did to
  `Overlay`'s dialog role, name, focus trap and focus restore. So the gate is on the STRUCTURE, not the roles:
  `var(--scrim)` may appear in exactly one file. A modal that must sit above another gets a positioned wrapper
  with a higher z-index; the popups paint `--tl-popup-scrim`, because a popup is not a dialog and must not
  claim to be one.
- **SVG breaks the focus rule in two ways, both invisible in source.** A browser paints **no `outline` on a
  `<g>`** (it does on the shape child), and **`:focus-visible` never matches an SVG element in Chrome**. Plain
  `:focus` is not the fallback, because a click focuses the group too and would leave a ring behind every
  table tap. Hence `[data-kbd]` (set in `App.jsx` on a Tab or arrow keydown, cleared on `pointerdown`) plus a
  ring on `.mgt-glyph-shape`. **Measure an SVG focus indicator live; do not reason about it.**
- **Making something focusable makes the browser SCROLL IT INTO VIEW on mousedown, so content must be
  focusable by keyboard, not by pointer.** Otherwise the element travels out from under the finger between
  press and release and the click lands somewhere else. `onMouseDown` → `preventDefault()` suppresses **only**
  the focus (and native drag/selection): the `click`, the pointer events and keyboard focus are untouched.
  **`ListView`'s card is deliberately NOT given this**, because it also kills text selection and staff select
  the phone number off that card; the card focuses itself with `preventScroll` instead. **A synthetic click
  cannot reproduce this**: it needs the ~100ms gap of a real finger.
- **A control with no text content has NO NAME unless someone gives it one, and nothing about looking at it
  says so** (v17.15.4). The `Toggle` is a `role="switch"` with `aria-checked` and a **required `label`**; the
  test sweeps every call site for it.
  - **`role="switch"`, not `aria-pressed`**: a switch is a state that stays, a toggle button is an action you
    just took.
  - **The label names what the control is for, never its state.** The state is `aria-checked`'s job, and a
    name that flips with the value makes one control read as two.
  - **A control rendered from a `.map` names the ITEM.** A static label there is N identical names. **In the
    source it is one string; only the running page shows it as three**, so read the computed names out of the
    live app.
- **A control WITH text can be just as unnamed, and it hides better**: seven buttons reading "Open", with the
  weekday in a sibling `<span>` that names nothing. A `title` is a *description*, not a name.
- **An `aria-label` must EXTEND the visible text, never replace it** (WCAG 2.5.3, Label in Name), because
  voice control matches on the accessible NAME. **The visible label leads and the disambiguator follows**:
  `"copy → all (Mon)"`, never "Copy Mon's hours to all days". Where the visible text flips with the state, the
  name contains neither word ("Reminder status" beside "Active" or "Inactive"). A paraphrase always reads as
  an improvement in review; ask whether someone could say what they can see.
- **`inert` removes a subtree from the accessibility tree as well as the tab order, so a live region inside it
  goes SILENT.** `notifAnnounce` is therefore a sibling *after* `</main>`, and `inert` marks the page BEHIND
  the dialog (the header, the date row, the strip's wrapper, the view's wrapper), **never `<main>` itself**,
  which also holds `StatusToasts` and its Undo pill. The marks go on those siblings, not on one wrapper, which
  would re-parent the `shellFixed` flex column. **The test is not "is this behind the dialog in the DOM" but
  "is this the page behind the dialog"**: a floating status layer is not. `SlideView`'s wrapper MUST carry
  `flex:1; minHeight:0; display:flex; flexDirection:column`, because its `fill` resolves against its parent.
  `anyModal` is ONE derivation in `App`.
- **`aria-describedby` must never dangle**: an id that is not in the tree is worse than no description. `Fld`
  emits it only alongside `aria-invalid`, when the message is rendered. The same reasoning bans `aria-modal`
  on the connection popover: it has no focus trap, so it must not claim one.
- **Anything gated on `requestAnimationFrame` needs a non-rAF path**: rAF does not fire in a hidden or
  occluded tab. `ListView`'s focus-on-selection is synchronous, with one 120ms retry.
- **The skip link** (v17.14.0) is the bypass a sighted keyboard user can take: a focus-revealed pill in the
  app's own chrome, pinned to the viewport corner, invisible until Tab reaches it. Such a control can be
  **present and useless**, and none of these is visible in review:
  - **Hide it by TRANSLATION.** `display:none` and `visibility:hidden` both make an element unfocusable, so
    the link could never be reached while looking correct in the source.
  - **The target must be able to hold focus**: `<main>` carries `tabIndex={-1}`, so it never joins the tab
    order. Without it the browser only scrolls, and the next Tab starts from the header again.
  - **It sits outside anything that goes `inert`.**
  - `main:focus { outline: none }`, because the ring belongs on the link you pressed, not around a full-width
    region. Both `.mgt-skip` selectors are in `CRITICAL_SELECTORS`: losing either fails silently.
- **A disabled control still has to say what it is** (v17.14.0). WCAG 1.4.3 exempts inactive components from a
  *contrast bar*; it is not a licence to delete the label, and "Save booking" had shipped at **1.30:1**.
  `--btn-disabled-ink` is per-theme, because **`--btn-disabled` is `:root`-only and composites toward whatever
  is behind it, so its effective colour flips with the theme even though its declaration does not**. An ink
  that inverts the same way (`--text-muted`) only swaps which theme is broken.

**The zoom lock is a decision, not an oversight** (v17.3.2, re-confirmed by Patryk on 2026-09-27). App's
runtime viewport sets `maximum-scale=1, user-scalable=no` (the viewport effect in `App.jsx`), which turns off
pinch-zoom, and WCAG 1.4.4 counts that against an app. Here it is a deliberate POS choice:
- It stops iOS zooming into a focused field whose text is under 16px. **A new text field under 16px takes
  `.mgt-touch-16`** (`index.css`), which draws it at 16px under touch, so the lock is not its only defence.
- It stops staff pinch-zooming the timeline's small text by accident.
- It removes the double-tap-zoom delay from a tap, as `touch-action: manipulation` on `html` also does
  (v19.0.0): the tablet held a tap back about 200ms for a possible second one, and lost quick PIN digits.
- Android honours the lock. Whether iOS 26 honours `user-scalable=no` has not been measured; that needs the
  hardware.
- MGT Scheduling carries the same lock, so the two apps agree.

### External links (v18.0.0)

- **A link that leaves the app is `color: var(--accent-text)` + `FW.semi` inside body copy, and nothing
  else**: no underline, no icon, no chip. It is the emphasis the app already uses for a name inside a
  sentence, so it reads as "this word matters". The Integrations panel's link to Vercel is the only one.
- **Always `target="_blank"` with `rel="noreferrer noopener"`.** This app is held open across a whole service
  on one tablet: a link that navigated the tab away would drop the shift out of it.
- **It is not a button and must not be styled as one**: a button acts on the restaurant's data, and a link
  leaves the app. `check:style` Rule 10 leaves a plain anchor alone on purpose. An anchor that does a button's
  job on this origin (Save photo, Connect the Business app) IS drawn as a button and carries `.mgt-press`, so
  a long press does not select its label (v18.10.0).

### Print (v16.3.0 · v18.4.0)

Two print-only sheets, both portalled beside `#root` and both **light in any theme**: the day sheet (a list)
and the timeline sheet (the grid). Neither uses a `var(--…)`; every colour is a literal marked `@fixed-fill`.

- **The timeline prints in the screen's status colours** (Patryk, over ink-saving outlines): the LIGHT theme's
  `--block-*` fills with white ink, the status mark and the rail's flags on each block. So its rule needs
  `print-color-adjust: exact`.
- **Geometry is percent of the chosen range**, so the grid fills the page it is given: a landscape A4 where
  the browser honours the named page, a portrait one where it does not.
- **Which sheet prints is `data-print` on `<html>`**, for one print. With no attribute the browser's own print
  is the day sheet.
- **In print, `html` and `body` are un-clipped**, because the app's scrollport does not fragment across pages.

### Room to type (v18.4.0)

When the visible area is short (`useShortViewport`, under 480px, which in practice is a keyboard up on a phone
or a landscape tablet) and somebody is typing, what is not the thing being typed, or the thing being answered,
folds away, and returns when the keyboard goes.

- **It is a height, not "a keyboard is up"**: an iPad in portrait has room above its keyboard and folds
  nothing.
- **Fold, never remove.** Every piece is a `Reveal` (or an eased width), so it plays out and back, and a
  folded piece is `inert`.
- **What was put away is named.** The folded WhatsApp header carries one button that says the most pressing
  thing behind it ("Change request"); pressing it closes the keyboard.
- **Nothing moves under a pressing finger.** A blur towards a control inside the folded surface (Send) does
  not unfold it.
- **A footer may fold too, where something else closes the dialog** (v18.6.0): Find a booking's Done row does
  while its search box is being typed in (`Overlay`'s `footerYields`). Only on a card, which a tap outside it
  closes; a phone's sheet has no scrim, so its footer stays.
- **A footed dialog** (`Overlay`, so every form) slims its Save row and scrolls the focused field, with its
  label, to the top of its body, which also gives a list opening under the field its room. The scroll runs
  only where the keyboard resized the layout, which is Android; iOS places the field itself. **An iPad's
  installed app is between the two** (v19.1.0): its page gets shorter and is still not short, so nothing
  folds, and the field moves only when the keyboard took it out of sight.
- **The pinned title folds with it** (v19.1.0, Patryk). `headerKeep` is the part that stays, Find a booking's
  search box. It folds MOUNTED, never as a `Reveal`, because the dialog is named by that title.
- **What opens under a row and is typed into brings itself into view** (`useIntoView`, v19.0.0): Settings' PIN
  boxes and Add someone.
- **The WhatsApp inbox** keeps only the thread and the reply box. It folds its title bar, the list's toolbar,
  the conversation list (two panes), the conversation's chips and actions, the linked booking, the request
  banner and the draft.

### The sticky hour ruler (v18.14.0)

The ruler sticks to the nearest scrollport, which is `main` with the lock on, a pane in a split, the body with
it off: one mechanism in all three, so a late booking at the last tables can be read against the clock. The
now-pill rides it; the now-line stays with the rows.

- **A strip of its own above the rows**, not part of the grid, because the grid's horizontal scroller clips
  both axes. An inner is held at the grid's `scrollLeft`, so in a fast fling it can trail by a frame.
- **Opaque**, `--tl-ruler-bg`, because rows pass under it. A surface that carries data is opaque.
- **The scrollports carry no top padding**, a spacer child instead: Chrome measures sticky from inside that
  padding, which showed a sliver of rows above the ruler.
- **A dragged block paints above it** (z 30 against 20), and a drop never lands on a row hidden under it.
- **In an installed app it stands under the strip** (`.mgt-edge`, 12px) when the page itself is what scrolls
  (v19.0.0). `--edge-h` says how much the strip covers, 0 in a browser tab and inside `main`; anything new
  that sticks to the page's top reads it.
- The notification strip still scrolls away (Patryk, v17.5.0). A swipe on the ruler does not pan the grid.
- **An hour's label stands on its line** (v19.3.0, Patryk), as in the Plan and in print. The day's first
  starts at the ruler's edge, and the now-pill stops at both (`hourLabelSpot`).

### The grid's two tints (v18.14.0)

A tint is a decoration under the blocks: it never carries a status, and a booking keeps its own colour on it
(Patryk, against changing the blocks). Both are screen only; `TimelineSheet` has neither.

- **The Unplaced row is rose**, `--tl-unplaced-bg`, the red of its word and its dashed line, in both columns.
  It is `unplacedEdge`'s fill, so it stops on the dashed line and eases with the row.
- **The indoor rows are a shade of the indoor purple**, `--tl-indoor-bg`, 8% in Light and 12% in Dark, on the
  grid row and its label, so the zone is one band. It is written from `--tbl-ind-rgb`, so the two cannot
  drift. It is the row's resting ground: a drag's hint replaces it and hands it back. "Tint indoor tables"
  turns it off, per device, on by default.

### Two-line blocks (v18.14.0)

**A block always shows its time.** A day on which one block cannot fit the chip beside the name is drawn in
two lines, instead of losing its times and cutting its names.

- **The day decides, not the block.** `chipsOn` stays all-or-nothing: one line only when every confirmed and
  pending block fits, or the grid reads mixed (v16.0.0).
- **Line 1 is the name alone. Line 2 is time, ring, status, flags**, with the Assign handle still the block's
  full height at the right. Line 2's start takes the name's place in `visibleRail`, so the ring and flags drop
  in the ladder's order as before.
- **The insets and the chip are the one-line block's** (Patryk): 6px at the left, and top and bottom even to
  the INK, because a time is the same object wherever it appears. Line 2 is always 18 tall, so a block with no
  ring keeps the name where its neighbours have it.
- **Seated and completed blocks stay on one line** (Patryk, v16.0.0 stands).
- **What gives way to the name:** the fold, 14px on one line, 11 on two, 8 inside a 3px border; and
  `ClashBand`, which drops 3px onto the bottom border so it clears the time's digits.
- **It eases both ways**, on a zoom or a status change: the chip, ring and rail close on horizontal `Reveal`s
  as line 2 opens, and the fold's size and the band's drop take the same `M.reveal`.
- **Each mark on a block eases in and out on its own** (Patryk). The flags, the clash mark, line 2's ring and
  the "~Nm" pill each hold a slot, a horizontal `Reveal`, in rail order (`RAIL_KEYS`), so one that arrives or
  leaves opens sideways and the name slides with it.
  - **Three things take no room.** The note corner stays mounted at nothing and grows from the block's own
    corner on `M.reveal`. The warning border is always a solid border of 0 or 3px, and the clash band fades on
    a leaving copy, both on `M.move`, because nobody pressed anything.
  - Under the OS's reduced motion the widths snap and the colours and fades stay, like every other Reveal. The
    print sheet draws none of this.
  - **A List card's flags do the same** (`FlagSlot`), with their 8px INSIDE the slot, because a flex gap stays
    beside a flag folded to nothing; the box's negative margin hands the last one's back. **The card's rim
    eases only its COLOUR**: its width, and the padding that pays for it, change in one step while the colour
    is the plain border's, because a browser snaps a border to whole device pixels, and easing it shook the
    content.
- **What arrives in a row with a gap brings the gap with it** (Patryk). A `Reveal` is a flex item even while
  closed, so the row's `gap` would pop while the thing eases. `RowSlot` takes the gap back with a negative
  margin and carries its own inside the ease; its content keeps its width and is clipped, so a label cannot
  wrap on the way, and the leaving copy is inert. The form's status buttons hold one fixed order on these
  slots. A sideways fold cannot ease the row's HEIGHT, so a row whose slot is the tallest thing in it reserves
  that height.
- **A row somebody removes folds, and what sits below slides** (Patryk). `FoldRows` is the list for a surface
  with no FLIP (People, quick-reply templates, reminders, tags, special days, standing bookings, duration
  tiers), so a newcomer opens on the same `ROW_FOLD`, where a List card arrives at full height. With a `gap`,
  for chips, the same list opens sideways on `RowSlot`. A list that empties hands over to its empty line,
  which opens as the last row folds.
- **An answer being re-checked leaves at once and keeps its room** (Patryk). "Never show a stale answer" is
  about the answer: `TablesPreview` takes the form's tables to opacity 0 in the frame the check starts, holds
  their room, and fades the next answer in where they stood on `M.move`. A sentence that depends on the answer
  ("was:") waits for it. Past the grace the place says "Checking…" (v19.1.0), unless the availability line is
  saying it. **A check never opens a row of its own**, which moves everything under it twice.
- **A window opens at the height it keeps** (v19.1.0, Patryk). Where what it shows waits on a slow answer, the
  page dims at once and the card stays undrawn (`Overlay`'s `waiting`) until the answers are in, then arrives
  whole. Past `--t-tap` the words say what is awaited, in the middle of the screen. The wait has a ceiling
  (`OPEN_WAIT_MAX`, 1s), and what is still missing then has its room kept ("Looking for other times…"). A new
  window whose height follows an answer does the same.
- **A typed 60-minute booking at 1×** has less room than the chip, which is cut at the handle rather than
  dropped. It is the one place a time is cut.

### The row warning (v18.14.0)

The row under a dragged block says what the release will do, because a drop on a busy row moves other parties.

- **Blue, amber, red.** Blue is free, `--bg-ac-hover`. Amber is `ALERT_TONES.warn`: the drop goes through and
  moves somebody. Red is `ALERT_TONES.danger`: it will be refused. The tint is on the row and the words are in
  a pill at the row's left end, in `sz.legend`, so Larger text carries them.
- **The pill is the role's tint over the ruler's opaque surface**, with the role's border as its edge: the row
  wears the same tint, so a tint alone would leave the words floating, and a tint over a block is unreadable.
- **Above the dragged block**, z 31 to its 30, or a party that starts at the left of the view covers its own
  warning. Sticky, so it stays in view at any zoom.
- **It never stops the drop** (Patryk): the words are the warning and Undo is the safety. The tint eases on
  `M.tap` and the words fade on `--t-move`, both ways.
- **A row checks itself when the finger rests.** With the Optimiser on, "Moves …" is a guess, because the real
  answer is too heavy for a drag. Amber shows at once; after 200ms of a still finger (within 8px) the real
  plan runs once for that row, and a wrong guess turns red, or free, or names everyone that plan re-seats. A
  check that agrees changes nothing on screen; one that does not fades the new words in on `--t-move`.

### The cell marker (v18.16.0)

An empty quarter hour on the Timeline starts a booking at that time, with its table as the preferred one. The
grid shows the offer as one marker: the quarter lit in `--bg-ac-hover`, the row warning's "free" blue, and a
chip beside it.

- **The chip is the table's badge and the time on the hour pill** (`CellChip`), each drawn as it is where it
  lives, so it introduces no new mark. It carries the ruler's opaque surface as its own ground, because both
  fills are translucent.
- **Beside the cell, never on it**, so the lit quarter stays visible, and on the left of the cell where the
  right would run off the screen.
- **A mouse hovers and clicks; a finger taps twice** (Patryk). The first tap selects the cell and shows what
  the second will do, because a stray touch with wet hands must not open a form. The selected marker is a real
  button, cell and chip together, so the second tap has the row's height to land on. A press anywhere else or
  any scroll lets it go. A scroll lets a hovered marker go too: the chip must never name a cell a click would
  not book.
- **It follows the pointer without a transition and fades at its ends** (`mgt-appear`, `mgt-ghost-out`): under
  a mouse it is direct feedback, like a hover tint, so a move from cell to cell is instant.
- **One marker, outside the grid's render**: it keeps its own state and is told where to be through a handle,
  so a pointer crossing cells never re-renders the rows.
- Offered only on the row itself: not over a booking, a waitlist ghost or a blocked span, not past the last
  start, not on a closed day, and not in the Unplaced row. "Tap an empty cell to book" in Settings → App turns
  it off, per device, on by default.

### The time drag (v18.16.0)

A block dragged sideways along its row takes another time and keeps its tables. It shares with the table drag
everything a hand can feel: the arm, the lift, the row warning, the Undo.

- **One direction per drag** (Patryk). The first 6px decide whether this is a table drag or a time drag, the
  larger travel wins, and it stays that until the release, so a diagonal hand cannot change a party's table
  while it is moving their time. A tie goes to the table drag, the older gesture.
- **It moves by the quarter, and glides between quarters** on `M.tap`, where a table drag follows the finger
  pixel for pixel (transition `none`). Less than half a quarter of travel is no move, so a block that is
  picked up and put down has not changed.
- **A pulse on every step** (`pulse`, "Vibrate on drag"), and one more when a new time lands: the hand counts
  the quarters while a finger covers the chip.
- **The block carries the cell marker's chip**: its table's badge and the time it would get, at the block's
  leading edge, which is the start the chip names. It is a sibling of the block, opaque on the ruler's
  surface, because the lifted block is drawn at 0.85 and clips its content. It arrives on `mgt-appear` and
  leaves on `mgt-ghost-out`.
- **The row says what the release will do**, in the row warning's three tones and its pill, once per quarter.
  Two things only a time drag says: the form's own sentence for a start outside the day's hours, and "Kitchen
  busy at 20:00" in amber, which warns and refuses nothing (Patryk).
- **The release**: the lift comes down on `TL_SETTLE`. A landed time moves the block's `left` while its offset
  eases to zero on the same curve and duration, so it stays where the finger left it; a refusal eases it home
  and says why in the refusal toast.
- **The Undo pill is compact** (Patryk): `Marcos Vidal · 19:00 → 19:30`, then ` · moved Ana Ruiz` when the
  write re-seated somebody. A table drop keeps its sentence.
- **What a move did besides the move is a clause on its pill, never a toast over it** (Patryk):
  ` · reply drafted` when the new time was put in a WhatsApp guest's reply box,
  ` · guest's WhatsApp window is closed` when it could not be, and the same on the form's "Booking updated"
  (`noteUndo`). The toast slot ranks above the pill, so a toast hides Undo for as long as it stands; it is
  kept only for a landing that finds its pill gone.
- **Near the left or right edge the grid scrolls under the block**, with the ruler kept in step in the same
  frame, and stops at the grid's own end.
- Not for a seated party (its time is when it sat down), not from the Unplaced row (no table to keep), and not
  for a finished booking.

### Larger text (v18.14.0, the whole app since v19.3.0)

A switch in Settings → App, beside the theme, for the person on the pass who struggles with small text. It is
this device's, like zoom: it answers one screen at one distance, so a phone must not inherit it from the
tablet, and no field joins the stored prefs. On the Timeline:

- **Names, times and table numbers go up two steps** (11 → 14, 10 → 12, 11 → 14), and the rest of the Timeline
  one (the "Unplaced" word, BLOCKED, the legend). Icons stay: they are read by shape, and they are what the
  `FLAG_PX` budget is counted in.
- **Rows are 52px, a block 44** (Patryk), a table fewer on screen for it.
- **One geometry, `sz`,** so a block cannot disagree with its row: both sets in one place, and every width in
  the large one measured, not scaled.
- **The ring grows with its digits** (22px), and the negative margin that keeps the name's row its own height
  still holds.
- **The change eases both ways**, on the rows' `height`. The type steps, because text cannot ease without
  reflowing every name.
- **The legend under the grid names the day's flags too** (v19.0.0, Patryk): icon and words in the muted ink,
  after the pills and in their row, only the flags a booking of the day carries. Not pills, because a pill
  there stands for a block's colour. One that comes or goes on the day on screen opens sideways (`FoldRows`);
  a day change replaces the list. The note corner leads it (`NoteCornerIcon`, in ink).

Everywhere else (v19.3.0; Patryk chose the size and the reach from pictures):

- **The four small steps go up two**, 10 · 11 · 12 · 14 to 12 · 13 · 14 · 16 (`T_PX_LARGE`). `title` and
  `display` stay, so a List card's name and what is typed in a field are the size they were.
- **It reaches the List, every window and popup, the notices, the messages, the opened Summary and an empty
  day.** Settings, the inbox and the lock screen keep their size, and so do the header, which wraps at one step
  more, the Plan's drawing and print. A surface asks for it (`LargerText`); an `Overlay` asks by itself.
- **A width that was measured has a second number** (`useLargeText`), or large words wrap in a column made for
  small ones.
- **Walk-in and Assign still show all 13 tables on the tablet.** A table's button is 72px wide, or "selected"
  leaves its pill, and the taller words take their room from the space round them.
- **Nothing is cut, down to 320px**: what has no room wraps. A name in Find and on the Plan's card does so at
  the normal size too.

### Fit height (v19.1.0)

A view can take the height the screen has. **While Fit height is on, the title bar and date row stay in place
in every view at every size** (Patryk), so changing the size never moves them.

- **The Timeline fits with its ROWS**, in full screen from the start and in the normal view when asked,
  because the normal view opens at the 44px rows it always had (Patryk). They run from the device's Smallest
  row (32, settable 28 to 44) to 72, where they stop rather than draw huge blocks. **The normal row, 44 (52
  with Larger text), is where the legend goes**: it stays while the rows can keep that height beside it and
  folds away when they cannot. **Under 41 (49) a row is short and its block has one line.** What no longer
  fits leaves in this order (Patryk): the Assign handle, the flags, and the start time last. Nothing else on
  the block changes size, so a name reads the same in a 32px row as in a 72px one.
- **The Plan does it with its scale**: the floor is drawn as large as the height or the width allows, and
  stops where a 60cm table is 33px, the smallest a finger should aim at; past that the view scrolls (Patryk).
  What is written in a table is drawn up to 1.3 times larger to make up for the scale. "until 19:30" is then
  "to 19:30", the word at 8 units beside the time's 10, and the status mark is `IC.inline`, or its feet stand
  across a 60cm table's edge.
- **A button beside the Plan's legend draws it at the width of its card instead** (Patryk), and the view
  scrolls. It is a toggle, dark while on as Follow is, kept apart for full screen, and gone where nothing is
  fitted (a phone, Fit height off), since the floor is that wide there already.
- The List only pins its header, and its bookings scroll.
- **A height set by hand wins** (Patryk): − and + step the rows by 4px between 28 and 96, and the lower edge
  of the table column drags them. **The button between them swaps two answers**, Fit from any height and the
  normal height from Fit; so does a double-click on the edge, and Settings' Timeline switch is the same thing.
  Kept on the device, apart for full screen. In the full-screen bar the zoom's − and + stand right beside
  these, so each middle button carries the way it stretches: ↕ for the rows, ↔ (`WidthIcon`) for the hours.
  Not on a phone, whose bar it would make a line taller.
- **What nobody asked for resizes the rows, what somebody opened does not**: a notice does, once it has
  finished folding, on `M.shift`; the Summary does not. **The rows never move under a finger.**

### The full-screen card (v19.1.0, Patryk)

An expand button makes one card, or a split's two, the whole screen, and the same button, Escape or a tablet's
Back puts it back (⇧F both ways).

- **What stays is one thin bar** of `H.chrome` controls: day, Today on any other day (in Follow's place, which
  only today has), the Timeline's own, a bell and a chat mark with their counts, the view button, Walk-in, +
  New, the way out. **The legend and the hint follow the normal view's rule** (v19.2.0, Patryk; v19.1.0 dropped
  them at every height): under the grid while the rows can keep their normal height beside them, folded where
  they cannot, which on Fit is the restaurant tablet.
- **The view button** (Patryk) is one round button wearing the current view's mark over a menu of the three,
  because the tablet's bar has no room for three words. It stands after what is waiting, so an arriving notice
  never moves it, and in the same place in all three views. On a phone it is beside the way out, on a first
  line that holds the day and those two alone, so the corner is always the exit.
- **A split keeps both views** (Patryk) and has one button, a 40px circle after its tools in the header, never
  one per pane; the view button's menu then ticks both and holds those tools under a line.
- The bell and the chat mark are there only with something waiting, and the notices open under the bar on the
  bell's tap, all of them whatever the fold limit in the normal view. **A save that did not land opens them by
  itself**, and they fold again once it is settled: one more on a count says nothing.
- It is another page rather than a move, so it fades in on `M.dur.move` in both directions, as a day change
  does, and **nothing else moves**: the page holds `mgt-still` for 600ms, from the press and again from the
  browser's own resize, so the rows are drawn at their new height.
- **An iPad's Safari keeps its own bars** and the card fills its page: Safari's full screen draws a ✕ and the
  clock over the bar's first two buttons.
- **The button takes no line of its own where it can be helped**: a card's last control, the header's on the
  compact layout, beside the connection dot on a phone. The List has no toolbar, so there it ends the tag
  chips' row.

### The strip round an iPhone's camera (v19.1.0)

- iOS gives the strip the colour of a THIN fixed box at the screen's top edge, and where it can read none it
  keeps the last one until the app restarts. `.mgt-edge` is that box for the page. **A phone's window brings
  its own** (`.mgt-sheet-edge`, 12px in the window's fill, over padding that is there anyway), because a box
  as tall as the screen gives no colour, and at 6px it did not work.
- **Nothing as wide as the screen and transparent waits at the top edge**, because it hides the real box: the
  refusal toast's layer rests 12px down (`EDGE_CLEAR`). So a new full-screen surface on a phone brings a
  strip, and its top padding is never under 12px. The WhatsApp inbox has none, since its title bar starts 10px
  down.
- **Safari does the same behind its own bar at the bottom**, so a phone's window has one there too
  (`.mgt-sheet-foot`), masked out: iOS reads the colour and nothing is drawn.
- **Round its keyboard bar it is `<body>` that shows**, between a form's buttons and the keys. So `<body>`
  takes the fill of the phone surface on top (`data-ground`: the inbox, a window, the lock's cover), and a new
  one names its own. An iPad's keyboard is as wide as the screen and shows none of it.
- **On an iPad the strip is exact at a start and near after a change of theme**: iOS stops reading the box at
  the first tap, so the app puts a new one in place, and an eighth of the old colour stays in it until the
  next start.

### The compact layout (v18.14.0)

Below 640px tall on anything that is not a phone (`isCompact`, `lib/compact-shell.js`) the shell gives its
height to the grid. The tablet on the pass is 998 × 507 with Chrome's bars and 998 × 570 without.

- **What goes, on every view:** the subtitle, the 16px under `main`, the date controls' 9px drop. The name
  steps down to `T.title`, the Summary's headline row is the date controls' 40px, and the gaps around them
  step down a notch.
- **What stays: 12px above the header** (v18.14.2). An installed app paints `.mgt-edge`, 12px tall, over the
  top of the page, so a smaller padding puts the top of the header's buttons under it.
- **What moves, on a lone Timeline only** (`toolbarFolded`): Follow and zoom go into the header, first among
  its controls, right before Timeline / List / Plan (v18.18.0). There the reset button is "2x" and not "2x ·
  Whole day" (`terse`, v19.1.0), because the words wrapped the header. They ride a horizontal `Reveal` held to
  its `end`, so they leave and return with the view and stay still while their left edge folds. Where the
  controls take a line of their own they lead it, and the switcher moves off its left edge (Patryk, knowing
  it).
- **Optimiser and Reshuffle go into the opened Summary**, left of its own actions, the side they have in the
  toolbar: the header has no room for both halves. In a split each pane keeps its own toolbar.
- **The inbox gets the same treatment** (Patryk), because a conversation is there to be read. With two panes
  the panel takes the screen less 8px each way, Select, Needs action and search join the title row, and the
  number leaves the conversation's header, because the list beside it shows it.
- **Assign and Walk-in open 950px wide** (v19.3.0, Patryk; `useWideCard`), so all 13 tables show at once, in
  their usual order: what stood over the tables stands beside something there. 580px everywhere else.
- **News the Timeline already shows starts as one line** (v19.3.0, Patryk): a strip with only Not on the grid
  in it, since the Unplaced rows are under it. Anything else to say opens it (`told`, NotificationStrip).
- **It is a breakpoint, not a transition**, like `isMobile`. A screen does not change height in service.

### A control keeps its side (v18.18.0)

A button that sits at the right on a large screen stays at the right on the tablet and the phone, as far as
the room allows, and the same for the left (Patryk): whoever learned No show at the right of the row on one
screen reaches to the right on the next. **It is a preference, not a rule**, so `check:style` does not hold
it, and a layout that cannot keep a side may give it up.

- **The pattern: the trailing controls are ONE group with `marginLeft: "auto"`.** On one line that is the
  layout `justify-content: space-between` gives, but once the row wraps, `space-between` puts a lone item at
  the START of its line. If the group can wrap inside itself, give it `justifyContent: "flex-end"` too.
- **Its mirror, for a trailing item that cannot take the margin:** a `RowSlot` already spends its margin
  cancelling the row's gap, so the row packs to its end (`justifyContent: "flex-end"`) and the item before it
  takes the slack (`marginRight: "auto"`). Assign's and Walk-in's Clear, and the opened Summary's actions, are
  built this way.
- **Not a flip:** controls that sit at the left on every screen stay there when they wrap, which is their
  side: the two late-booking steppers in Settings → General.
- **In Settings, what a person acts with is at the right of its row** (v19.0.0, Patryk): the level menu,
  Capabilities and Remove on Admin's people, PIN login's and a module question's buttons, Invite, + Add tier,
  Issue voucher, WhatsApp's Refresh, a reminder's Edit and Delete, and the PIN devices' state with Lock all
  PIN devices under them. The group reserves its armed width (`PERSON_ARMED_W`, `ROW_ARMED_W`), so the first
  tap of Remove moves nothing; where that is more than the row, Remove reserves its own, so the group is
  wrapped before the tap and not by it. **Of two answers the one that acts is last**, as in the dialogs
  (Cancel, Save PIN).
- **Two places that give it up:** the phone's bottom bar, which holds Walk-in and + New where a thumb reaches
  them (Patryk), and the switcher's left edge on the compact header, which Follow and zoom take.

### Press feedback — universal, opt-OUT (v17.8.0)

Every `button` dips to `scale(0.96)` on `:active`; `.mgt-hover-scale` buttons dip to `1.02` from their lifted
`1.08`, so the travel stays proportional.

- **The specificity is load-bearing.** `.mgt-hover-scale:hover` is (0,2,0), so a plain `button:active` LOSES
  and the press is invisible to a mouse, which is always hovering the button it presses. The shipped selector
  is `button:active:not(:disabled):not(.mgt-nopress)`. Don't "simplify" it.
- **`.mgt-nopress` means no transform on press**: for a control that is inert but NOT `disabled` (TableGrid's
  blocked cells), because animating a tap that does nothing is a lie about what happened, and for a wide row,
  below.
- **iOS needs the touch listener.** Safari only delivers `:active` when a touch listener exists somewhere on
  the document: the empty passive one in `index.html`'s boot script. Remove it and the whole effect silently
  becomes desktop-only.
- Inline transforms still win by design (a Timeline block's drag, `translateY`). The older `.mgt-press` brightness
  dim stays and composes, because `filter` and `transform` are orthogonal.
- **The PLATFORM tap highlight is suppressed, and the app owns 100% of its press feedback** (v17.10.1),
  because Android paints its blue as a rectangle that ignores `border-radius`. So a tap target that is not a
  `<button>` needs the app's own language. `.mgt-ac-row:active` gives a **tint** to containers of controls,
  because **`:active` matches ANCESTORS of the pressed element** and a scale would shrink the card under the
  button being aimed at. `.mgt-blk:active` gives the **dip** to the timeline block and the waitlist ghost,
  which are leaf controls: target that class, not `.mgt-hover-scale`, which several containers carry too.
- **A WIDE ROW takes the tint, and neither the lift nor the dip** (v18.4.0, Patryk). Both are proportions: at
  96% a row 1,000px wide pulls its text 20px in from each end and back. So a `<button>` that is a row (it
  spans its container and you read across it) carries `mgt-ac-row mgt-nopress`, its resting fill in `--row-bg`
  and its tint in `--row-bg-hover`, with no inline `background`. Compact controls keep the lift and the dip.
  `tests/row-press.test.js` reads each of those tags.
- **A `Collapsible`'s count and subtitle ease with its body** (v18.4.0): one `Reveal` each on the body's
  clock, the count a horizontal one.

### Drag to reorder (v18.19.1)

Patryk's. The lists in Settings → Layout whose ORDER the optimiser reads (size, combo and swap rules, the
tables of a zone, Prefer, Anchors, a join group's chips) move by dragging. The mechanism is `useDragReorder`
(src/hooks), the arithmetic `lib/reorder.js`.

- **A grip, not the row.** ⋮⋮ (`GripIcon`) leads the row and drags the moment it is touched:
  `touch-action: none` is on the grip only, so the rest of the row scrolls the page and its steppers still
  tap. A press that does not travel 4px is a tap, which only focuses the grip.
- **The grip takes no hover lift** (`@no-lift`): it moves with the finger, and a 1.08 scale under a grab makes
  the row jump as the drag starts. Quiet: no fill, `--text-muted`, the chip's height.
- **In and out.** The lift is the row's resting ground (`--bg-soft` over `--bg-sheet`, so nothing shows
  through) plus `--shadow-popover`, eased on `M.tap` both ways. The others slide to the slot the dragged row
  is over (a FLIP on `M.dur.move`), so the list always shows what a release would save. On release the row
  settles from under the finger into its slot, then the order is saved, once. Escape or a cancelled pointer
  eases it back and saves nothing; a lost capture does only when it cannot be taken back while the button is
  down (with the button up it IS the release, and saves). Under reduced motion nothing slides or settles.
- **In a column the LEADING edge decides**: a row passes the one above once its top edge crosses that row's
  middle, and the one below once its bottom edge does. By centres, a tall row grabbed at its top had to be
  carried past the whole row above.
- **The keyboard path**: the grip is a `<button>` named for what it moves ("Move size rule 2, party of 3 to
  4"); ↑/↓ moves the row one place (←/→ too in a chip row) and focus follows the row.

### Undo in Settings (v18.19.1, every tab v18.20.0, Patryk)

Every change made in Settings can be taken back, one step a press, back to when Settings opened, in ONE
history for the whole dialog (`useSettingsUndo`, `lib/settings-undo.js`), the modals raised over it included
(special days, the reminder editor, the capabilities grid). Kept out, by Patryk: Delete customer, Issue
voucher, Backup, the log, Remove person and the invitations, WhatsApp's Disconnect and Check usage.

- **The sentence is the control's visible name and what happened** ("Daily cutoff changed", "Voucher YFCN-ZPSX
  voided"), **with the tab first while you are on another** ("General · Daily cutoff changed"). An Undo does
  not switch tabs.
- **The pill is the app's Undo pill** (`ToastPill`, a neutral dot, the sentence, an accent Undo), **in the
  dialog's footer, CENTRED, with Close in the right column** (`SettingsUndoToast`): a `1fr auto 1fr` grid,
  which moves the pill left of Close when it does not fit centred. Never floating over the tab body, where a
  pill that stays put turns a tap on the row under it into an Undo. Inside the footer it moves when the card
  eases its height, and Tab reaches it.
- **No timer.** It stays while there is a step to take back and names the NEXT one after each press; with none
  left it fades, keeping its text and its look as it goes. Only a refusal is amber with no button.
- **Taps on one control in a row are one step**, matched by the setting, the leaf the save changed and the
  control that made it, never by time. A step taken back to where it started is gone. Two switches writing one
  value (Automatic dark mode, then Dark mode) are two steps.
- **Refuse and say why**: when the stored setting is no longer what this device wrote, the pill says "Changed
  on another device, can't undo" in the warning tone for 3.5s, drops THAT setting's steps (each older one
  chains from it) and then names the next step of another, or fades with none left. An Undo the setting's own
  writer refuses says "Couldn't undo that change" the same way.
- **On a phone the footer is always 46px**, the two-line pill's height, so a step arriving never grows the
  dialog (Patryk).
- Ctrl+Z / ⌘Z does the same while Settings is open, never inside a text box.

### Two devices, one form (v19.3.0, Patryk)

What another device changes while a form is open (the booking form, the reminder editor) shows at once in every
field nobody has touched here, and a line over the buttons says who, when and what (`ChangedLine`: History's mark, the lead in bold). A record
deleted there is said in the same place, as a refusal. **Save stops only where both changed one field**
(`BothChangedModal`): Mine beside Theirs, and ONE answer for all of it. Keep theirs and Save mine are both
solid, because neither is the safe one; Back, Escape and the scrim go to the form, and Enter does nothing. Two
notes that were only added to are both kept, theirs first, and nothing is asked. **An Undo asks nothing**: it takes
back what its action changed, or, where that has been changed since, nothing at all, and says "Changed on another
device, can't undo" in the pill's place ("Changed again since then" where it may have been this device).

### The lock screen (v19.0.0)

PIN login's lock (`LockCover`, `LockScreen`, `PinPad`). **A SCREEN, not a modal**: it covers the whole app on
`--bg-app`, opaque, so nothing of anybody's day shows through, and it does not use `Overlay`, whose blur would
spend one of the four on nothing. Its card is the login screen's (`--bg-sheet`, `R.auth`, the sheet's border
and shadow) WITHOUT the login card's backdrop blur.

- **The cover is App's and synchronous; the screen is lazy inside it**, so the chunk loading never lets the
  app show.
- **It fades in over an app that was on screen and is simply there at boot** (`mgt-scrim-in` / `-out`,
  `--t-move`): a fade-in over an app that was never shown would show it. Leaving, it takes no taps
  (PopupShell's rule) and the key guard is off.
- **A device that wakes with a lock due is covered while it reconnects** (the hold, `lib/lock-hold.js`): at
  once, with no fade, and blank but for "Reconnecting…". Then the lock screen; or, after five seconds with no
  network, the app as it was, because offline nothing locks by itself.
- **z 600, the one layer above the refusal toast (400)**: nothing of the app shows over the lock.
- **What is under it is closed, not only hidden**: everything the app draws is `inert` while the lock is up
  (`UnderLock`), and neither print sheet is in the page. A screen reader, Find in page and Cmd+P get nothing.
- **Keys and buttons are `H.pad` (64)**: twelve round keys in a 3-column grid, `T.display` digits in the quiet
  button's look, Back bottom-left, Delete bottom-right. The four dots are 14px rings in `--text-secondary`,
  filled as digits arrive, and they SHAKE after a wrong PIN (`mgt-shake`, sideways only, `--t-shift`; both
  reduced-motion rules remove it). They shake FILLED and empty when it ends, or when the next digit is typed.
- **The email form keeps clear of the keyboard**: the cover pads by what the keyboard covers
  (`useKeyboardInset`, both ends), so the card is centred in what can be seen and scrolls inside the cover
  where it is taller.
- **A digit and Delete count when their own finger lifts** (`liftPress`, Patryk), so two thumbs can type a
  PIN: a browser makes no click of two touches that overlap. A finger that moves more than 16px types nothing:
  it slid off its key, or it is scrolling.
- **The pad never greys for a check**, which would flash it on every fourth digit. It greys for a PIN that
  cannot be typed, through `filter: opacity(0.5)`, which `.mgt-hover-scale` eases where `opacity` would snap;
  so do the name buttons and the pad's own three.
- **On the tablet in landscape (998 × 507) the pad sits beside the words** (width 600 or more and height under
  640): stacked, the pad view is about 500px tall and runs out of screen. A phone stacks them in one column.
- **The card keeps one size on the tablet** (Patryk): the names are 660 wide like the pad, and at least its
  height (`PIN_PAD_HEIGHT`), their words and buttons in the middle of it, so it does not jump when a name is
  tapped.
- **The names are buttons of the same height**, one column on a phone and a grid of 150px-minimum cells on the
  tablet (`auto-fit`). One that cannot unlock now is greyed and says why under the name ("Paused for 2
  minutes", "Offline"), and one with no PIN opens the email sign-in instead.
- **What it says**: the restaurant's name at the top, then why it is locked (`lockReasonText`): the names'
  title, and on the pad a quiet line (`T.body`, muted) above the person's name, because a device with one
  person opens straight on its pad. Then the status line, and the draft another person's unlock would discard
  as an `InlineAlert` (warn).
- **One status line, and nothing under it ever moves** (`PinStatus`, Patryk; the approval dialog has it too).
  What to do, "Checking…", a wrong PIN, a pause counting down and offline all take ONE place, under the title
  or the person's name, at least two lines tall whatever it says (`T.lead`, 1.4), because a pad that moves
  loses digits; what is said to somebody typing fits two lines at 375px. A refusal is `--danger-text` with the
  alert mark and no pane; offline `--app-offline-text` with the cloud; a pause is the danger tone too, and
  outranks an older refusal. The refusal is an always-mounted `role="alert"`; the line a `role="status"`, off
  while it counts, and the wrong try that started a pause is heard once instead.
- **A person's own place on the device.** Under the unlock pad, three quiet buttons at `H.control`: **Forgot
  PIN**, **Change my PIN**, **Remove me**, the last two greyed while the PIN cannot be typed. On the tablet
  they sit under the words on ONE line, which is why the card is 660 there; on a phone they come under the
  pad. The names gain **Add me** beside Sign in with email, both `H.touch`.
- **The pad's other modes say what they are for** in the quiet line above the name ("Change your PIN", "Choose
  a new PIN", "Set a PIN for next time") and what to type under it. After an email sign-in its bottom-left key
  reads **Not now**, which unlocks without a PIN, because the person has signed in (Escape still goes back to
  the names).
- **Remove me ends on a question**, as the card's title ("Remove Ana from this device?"): the solid red
  `mkDangerBtn` with the trash mark, **Confirm — remove me**, full width at `H.touch`, and **Keep me** under
  it in the quiet look. It takes the arm guard's wait, since it replaces the pad under the finger that typed
  the PIN.
- **A neutral word about what just happened** ("Ana is no longer on this device.") is a muted `T.body` line at
  the card's foot, in its own always-mounted `role="status"`.

### The approval dialog (v19.0.0)

"Approval needed" (`ApprovalModal`): a manager's PIN, typed over somebody's shoulder, for one action the
person signed in may not do. An ordinary `Overlay` modal, in a z 270 wrapper above the discard confirm's 260
because any modal can be where the refusal came from.

- **It is built from the lock screen's parts and reads as its sibling**: the same pad, name buttons (`H.pad`),
  sentences and shake. Beside the words on the tablet in landscape (width 600 or more, height under 640),
  under them on a phone's sheet; the card is 660 wide there and 460 otherwise. At 998 × 507 the pad view is
  660 × 451 at top 28, inside `Overlay`'s 90dvh (456) with no scroller, so nothing taller fits; the names are
  660 × 293.
- **The words, in order**: the title; what it is about, in semibold, when it is one booking ("Ana Ruiz · Sat
  05.12 16:00"), because the approver agrees to that and not to a right in general; who can't do what, and on
  a pad what the PIN does ("Patryk can't delete bookings. Ana's PIN approves it this once."); then the lock
  screen's status line, in the primary ink at medium weight.
- **Cancel is the footer's one quiet button**, and the pad's bottom-left key is Back only where there are
  names to go back to; with one approver its cell is empty.
- **The answer is a pill in the success tone**, "Approved by Ana: delete bookings" (Patryk): over what the
  approval opened, in the refusal toast's layer, for its time and no longer than the approval holds; with
  nothing open, in the toast slot, where it says what the next tap may do. The save that spends it takes it
  away, so it never covers the Undo that save brings, and an action that saves in the tap itself shows none.
- **A refusal offline keeps its words and adds why**: "You don't have permission to delete bookings. Approvals
  need a connection."

### A window somebody sizes (v19.1.0, Patryk)

The WhatsApp inbox, on a tablet or a computer: any edge or corner resizes it, the empty part of its title bar
moves it, and the edges not held stay where they are.

- **Nothing is drawn for it.** The cursor says it, as a Mac's does, and the bar's hover description. A finger
  has no cursor, so its grips are wider: 16px outside the edge, 8 inside, where a mouse has 6 and 4.
- It keeps 16px of the app at its sides and 8 above and below: a pull that starts within 13px of a tablet's
  side is Android's Back. It stops at 380 × 420. Under 720 it shows one pane at a time, and a phone's folds
  once the conversation is under 548.
- **It opens at the normal size until somebody changes it.** The size is this device's. A double press of the
  bar goes to the normal size and back to theirs, eased on `--t-shift` both ways.
- What is behind stays dimmed, and a press outside still closes it.

### Waiting — one sign (v19.1.0, Patryk)

**Every wait is a breathing dot, then the words that say what is awaited**: `BusyMark` (`atoms.jsx`) on the
`.mgt-dot-pulse` loop, in a toast, a line and a pressed button alike.

- The dot takes the words' own colour. A toast's takes the toast's tone.
- In a button that has an icon the dot stands in the icon's room (`slot`), so the words do not move.
- **Where a mark already stands for the thing awaited, that mark breathes instead**: a photo's or a file's
  icon, a voice note's Play, the draft's, the Re-check arrow in its ⋯, the connection's dot.
- The words end in "…" and carry the state, since Reduce animations stops the breath.
- Nothing turns and nothing sweeps. `tests/busy-mark.test.js` fails a second endless animation, and a wait
  drawn without the dot.

### Motion — two curves, three durations (v17.8.0)

Tokens in `src/index.css`'s `:root` (theme-agnostic, so NOT duplicated into the dark block); JS reads them
through **`M`** in `lib/constants.js`. **No new easing or duration literal.** The check is
`grep -rn --include='*.css' --include='*.js' --include='*.jsx' "ms ease\|ms linear\|cubic-bezier" src/`, and
it returns six expected lines: the three curve tokens and the scale's own history comment in `index.css`, and
`M.easeOut` (the WAAPI copy of `--ease-out`) with the comment above it in `lib/constants.js`.

- **The split is by DIRECTION, not by element.** `--ease-out` (cubic-out, `0.33,1,0.68,1`) for everything that
  arrives, opens, moves, or answers a finger; `--ease-in`, its exact mirror, only for things leaving: an exit
  accelerates away because the eye has already moved on.
- **Durations by what is moving**: `--t-tap` 145ms (a control answering your finger), `--t-move` 240ms
  (something arriving or leaving), `--t-shift` 385ms (geometry: heights, widths, positions). `--t-tap` is for
  a control *acknowledging* a tap. **Anything that TRAVELS (a knob, a pane, a block) takes `--t-move` or
  `--t-shift`, however small the control is.**
- **`--t-reveal` 520ms is a DISCLOSURE opened by a press** (v17.15.0): something you READ AS IT ARRIVES, where
  the motion says it came out of the header you just pressed. `Reveal` takes a **`speed`** naming an entry of
  the `M` scale, defaulting to `"reveal"`: a NAME rather than a number, because the CSS timing and the unmount
  hold must come from the same entry. One that opens without a press (the notification strip's pane) is
  something arriving and takes `"move"`, or one event reads as two. **When a shared component serves two kinds
  of change, say which one each call site is.**
- **Diagnose "it jumps" by sampling the intermediate positions before touching the duration**: the curve may
  be the fault. A quint (`0.22,1,0.36,1`) spends ~90% of the distance in the first third of the time, right
  for a press dip and wrong for anything crossing a distance.
- Three durations sit outside the scale on purpose, all of them a status's colour: `--t-status` (a floor-plan
  table's fill), and `--t-flow` and `--t-wash` (A status change, below).
- **Three exceptions to the two curves.** `.mgt-dot-pulse` keeps `ease-in-out`: a loop has no arrival and no
  departure. **`M.resize` (`--t-shift linear`) is `AutoHeight`, and only `AutoHeight`** (v17.8.0): a box
  conforming to content that already changed is not travelling either, so ease-out only front-loads it into a
  jump. **The tell for both: ask whether anything is going anywhere.** Third, **`useFlip` keeps literal
  numbers because WAAPI cannot read a CSS var** (the animation silently runs linear), which is why `M.dur` /
  `M.easeOut` exist.
- **A fourth: the status colour's front takes `--ease-through`** (v19.2.0, `M.flow`). It comes in at one edge
  and goes out at the other, so on screen it never arrives.
- **Never `transition: all`**: it animates layout properties too. Name the properties.
- **An exit has two halves, and nothing in the language connects them** (v17.15.0): a `*-out` keyframe class
  has a duration, and a JS timeout decides when to unmount. When the timeout is shorter the node blinks out
  part way, and no reviewer can see it. **The hold is derived, never typed**: `EXIT_MS` and `REVEAL_EXIT_MS`
  in `lib/constants.js` sit beside the tokens they follow, and every primitive takes them as its default.
  `tests/motion.test.js` fails if a hold stops outlasting its animation, if `M.dur` drifts from
  `src/index.css`, or if a component passes a literal `outMs`.
- **Time a hold from when its animation STARTS, not from the event that caused it** (v18.3.0). React runs a
  click's passive effects before the browser paints, so a hold started in one can expire while the exit is
  still plainly visible. `useEnterLeave`, `usePresenceLifecycle` (under every `Presence`, `Toast` and
  `ModalPresence`), `Reveal`'s unmount and `useRevealRows`' prune all start it in the next
  `requestAnimationFrame` (`afterFrame`, `lib/after-frame.js`).
  - **The exit must already be DRAWN by the commit the hold follows** (v18.3.3): a hold starts from an effect
    on the state that draws the exit, never beside the `setState` that will, because a busy main thread puts
    frames between renders. `Reveal` draws closed from the render that receives `show={false}`, and
    `useRevealRows` drops a departed id from the open set in the render that loses it; both halves are needed.
  - **An entrance needs its start DRAWN the same way** (v18.14.0): `Reveal` mounts closed from the render that
    receives `show={true}`, or after a slow click the node is born open with nothing to ease from.
- **`useFlip` measures relative to its CONTAINER, not the viewport** (v17.15.0). It re-measures only when its
  deps change, so with viewport coordinates a move of the whole container (the notification strip appearing)
  left a stale baseline, and the next unrelated edit animated every element by that offset.
  - **A sibling that eases the rows INSIDE the container moves the baseline too** (v18.3.2): the timeline's
    Unplaced row, on `--t-shift`. While it moves, `ref.rebase()` re-measures the baseline every frame, so a
    second change landing mid-way slides only what it moved, and one quiet pass takes the final tops. The
    label column clips while the row moves; the grid column never clips (clipped, it hid a booking that had
    just lost its table) and paints over the table rows only while it grows. A drop reads the row's LIVE
    bottom.
- **A dropped block settles from where the finger LEFT it** (v18.3.0): `endDrag` hands the hook the release
  position (`ref.seed`, which lives one frame), or the flip starts from the row the drag began on. A block
  that stays mounted (released on its own row, or a refused drop) travels home on `TL_SETTLE`, with its
  z-order held until it lands. Not the shadow: a `box-shadow` repaints on every frame it animates, so the drag
  shadow drops on the release frame.
- **The Plan view's zoom has edges that give, and its resets glide** (v18.3.0; the limits are
  `lib/plan-zoom.js`). A pinch past 0.5× or 5× RESISTS: it overshoots by at most 25%, keeps following the
  fingers, and springs back on release about the last midpoint. The wheel keeps the hard stop, because a wheel
  step has no release. The pan keeps a fifth of the view covered by the room on each axis, with **no
  momentum**: a floor plan is placed, not thrown. The spring-back and the resets glide on `--t-shift`, and
  nothing glides during a gesture, where it would lag the finger. **A glide is caught where it is**: a pinch,
  a pan or a wheel step during one reads the drawn transform back and starts from it. The zoom `<g>`'s
  transform is CSS, because CSS cannot transition an SVG attribute.

### A status change (v19.2.0, Patryk)

- **The new status's colour flows in from the left with a soft front**, behind the text of a List card and of
  the booking form's Status section, covers it, then dissolves (`StatusWash`): `--t-wash` 900ms in all, the
  front across in `--t-flow` 560ms, at half strength. Never a colour that covers a box in one frame, and never
  a hard edge. In both themes the same.
- **On a Timeline block the same front crosses in the same time, and the colour stays** (`StatusFlow`), because
  a block is its status. One rule for every change of status.
- **Colour first, then move.** The colour answers the tap; what follows from it (a block's new length, its
  start, another table) waits `STATUS_BEAT`, about a third of the wash, and travels on `--t-shift` as ever.
  Until then everything is drawn as it was but the colour and the status mark (`useStatusBeat`).
- **A List card marked Completed or Cancelled shows it first, then folds.** Its place, time and buttons wait
  the same beat.
- **A List card on its way to a new place is opaque** (`data-flying`, set by `useFlip`), and the one whose
  status changed travels over the cards it passes (`data-lead`): see-through, the two texts were one smudge.
- **A second tap on a List card's status button within half a second does nothing** (`statusTap`), because the
  next status takes the button's place under the finger.
- **The form's Status section says the status it has** (`StatusNow`), over the buttons that change it: the
  button that was tapped folds away, and after the colour nothing was left to say which status was chosen.
- **A button that leaves a row fades first, then its room closes; one that comes gets its room while that closes,
  then fades in** (`RowSlot`'s `fade`), so no word is cut through and the row keeps its length.
- **What folds inside a block closes on `--t-shift`, with its width**, never on a `Reveal`'s own 520ms.
- **A party that has just sat down keeps its name and its Assign button** (Patryk): the block is drawn at the
  minutes it has been there, so both stand in the outline of the booked time. The button is at the booked end,
  where it was before the tap, and stays there to the bill: the block grows under it and its icon turns white
  where the green has reached it. The name makes room for the button, as on every block; only where fewer than
  three letters would fit beside it as the party sits down does the button wait. Both take the List card's ink, because they stand on the
  card. The name goes inside once it fits there, or once there is more room inside than out; it fades in after
  the block has drawn back, and out at once. The whole outline is the block's to tap.
- **A block narrower than a finger takes 44px of taps** (Patryk; `tapPads`), the height of its row, and looks the
  same: a party that left after ten minutes is 18px at 1.5×. Never over a neighbour. A block with no room for the
  Assign button beside its status mark (65px) has none, so a finger always has the block to open.
- The seated outline fades in as the block draws back and out from the tap, never under a block that is still
  whole. **It is part of the block** (Patryk), so it goes wherever the block goes: a drag, a drop, a swap, a
  hover's lift.
- A change during a wash starts a second one over the first, which goes on fading.
- **One see-through fill at a time**: a block's fills are 85% opaque, so the crossing is one band holding both
  colours over a clear block, never one fill over another.
- With less motion asked for by the system the colour comes and goes in place, a block's fill takes the short
  colour fade, and nothing waits; Reduce animations stops it.

### Adding motion to something that has none

- **Fading in to an element's own opacity** is `.mgt-appear`, not `.mgt-fade-in`. It has no `to`, so it lands
  on the element's computed value (the waitlist ghost's 0.55/0.4), and **no fill-mode**: `both` would pin the
  animated properties forever, and a `.mgt-hover-scale` element would never lift again. For the same reason it
  animates opacity only: the hover and press rules own `transform`.
- **Its exit is `.mgt-ghost-out`, and the fill-mode flips, deliberately** (v17.15.3): no `from`, and
  **`forwards`**, without which the node snaps back to full strength in the gap before the hold unmounts it.
  An ARRIVING node lives on and a LEAVING one does not, so: no fill on an entrance, `forwards` on an exit.
- **Fix the exit at the same time as the entrance, always.** A one-way transition is the app's most common
  motion defect and the least visible one: it looks finished. If the answer to "what is the exit" is "the node
  just unmounts", that is the bug, not the design. The ones that remain are structural, and are decisions, not
  pending work:
  - the view switch / date change and the Settings tab body: a cross-fade needs two copies of a stateful view
    mounted at once, which collides with App's singleton view state;
  - the WhatsApp module's keyed swaps (the Inbox ⇄ Archived list, the phone's list ⇄ conversation slide, the
    template chips on the EN/ES switch): a `key` change remounts the wrapper, so the old content is gone
    before the new one fades in.
- **The popups exit through `PopupShell`** (v18.3.0): the quick-status card, the split menu and the Plan table
  popover, each in a `ModalPresence`, so they leave the way `Overlay` does (`mgt-scrim-out` / `mgt-card-out`,
  `--ease-in`, held `EXIT_MS`).
  - **A leaving popup is `pointer-events: none`**, scrim and card, and `aria-hidden`; its buttons also refuse
    while `leaving`, and the ⋯ card's focus goes back to ⋯ as the exit starts. **So is a leaving window**
    (`Overlay`, v19.1.0), or its scrim swallows the next tap, with two exceptions for the second half of a
    double tap: **a phone's sheet still takes them**, because "+ New" stands under Save, and **on a tablet or
    a computer the spot that closed it still does** (`spotOf`, a finger's 44px).
  - **A window's exit starts from what is drawn** (v19.1.0, `drawnNow` → `--from-o` / `--from-t`), or one
    closed while still arriving jumps to full view before it fades.
  - **A pick leaves at once; only a dismiss plays the exit.** Picking a status, a booking row or the split's
    second view HANDS OFF to a result that starts in the same moment, and the exit would sit on top of it. So
    a pick calls `skipExit()` (from `useModalPresence`) before it closes; the scrim and Escape still fade out.
    A close that comes from OUTSIDE the popup passes `ModalPresence`'s `handoff` prop instead, as the
    timeline's drag does when it lifts the block.
  - **The quick-status card stays viewport-CENTRED, not anchored to the held block** (decided 2026-09-27):
    anchored, it would sit under the finger that is still holding the block.
- **Timeline blocks leave and arrive with the ghost's pair** (v18.3.0). A booking leaving the viewed day draws
  a LEAVING copy on `.mgt-ghost-out` (inert: no handlers, `aria-hidden`, `pointer-events: none`, no flip id);
  one joining it wears `.mgt-appear` until the entrance has run.
  - The lifecycle is keyed **per booking id across the whole day, never per row**: a booking that changed
    tables is neither leaving nor arriving, and `useFlip` carries it.
  - Its `resetKey` is the viewed date plus the first load, so a date change and a cold start are replacements
    and nothing fades.
  - The copy is drawn from a **snapshot** of the booking and the marks it wore, because after the change those
    are gone from every map the view reads.
  - It is `useEnterLeave`, not `useRevealRows`, whose diff runs after paint, too late to put an arrival's
    class on its first frame.
- **An element that must animate OUT needs its content held.** `Reveal` caches its last **truthy** children
  for exactly this, so a parent passes `null`, not a live-but-empty component:
  `{notifSections.length ? <Strip…/> : null}`.
- **One `Reveal` cannot animate a SWAP.** Two disclosures sharing one (`show={!!panel}`, content chosen by
  which is open) never change `show` when you switch, so the rows are replaced in a single frame and the
  height snaps. Give each its own: one closes while the other opens, and on the same curve and duration the
  container's height goes straight from A to B.
- **A list whose items animate out must remember ORDER, not content.** `useRevealRows`' `renderIds` is
  arrival-ordered, so a departing item's remembered index ties with whatever shifted up into its place, and it
  jumps before it collapses. Anchor it to its PREDECESSOR, the nearest item drawn before it last time that is
  still drawn: `placeLeaving` (`lib/leaving-order.js`), through `useLeavingOrder` (v18.3.2). Sorting it half a
  step above its replacement (`rank - 0.5`) holds for ONE departure, not two, because it compares an OLD index
  with NEW ones; only the strip's `rankOf` still does that, since its sections rarely leave two at a time.
- **A list row leaving after an action folds on `--t-shift`** (v18.3.2, Patryk), because a `Reveal` changes
  geometry; every such list names it `ROW_FOLD` (`lib/constants.js`). It ARRIVES at full height
  (`useRevealRows`' `instantIn`), the rows below making room: growing open as well would be a second motion on
  top of theirs. A leaving row is drawn from `Reveal`'s cached children, as it last looked, and is `inert`
  until it is gone.
  - A list's empty line has its own `Reveal` on the rows' speed, opened once no row is OPEN, and is not
    rendered while the list has rows, so an arrival replaces it in one frame. The empty-day prompt is not one:
    it belongs to the VIEW, so it keeps `--t-reveal`.
  - **The space between two rows goes INSIDE each row's `Reveal`, as a margin, never on the list as a flex
    `gap`**: a gap stays beside a row folded to 0px, so the list would jump by it at the prune.
  - A FLIP on the same list stays quiet while a row folds and for the commit after it, or it replays the whole
    fold at the prune as one jump.
- **A REPLACEMENT is not a change, and a per-item lifecycle cannot tell them apart.** A list swapped
  wholesale, as on a date change, would show the OLD items for the length of their collapse. Pass a `resetKey`
  (v17.15.0), so the lifecycle re-seeds as it does on first mount, and animate the box ONCE from the old
  height to the new. **Retiming cannot fix a replacement animated as a change.** A change nobody watched is a
  replacement too: one that lands while the page is hidden, or inside App's reconnect catch-up (`catchingUp`),
  re-seeds the same way (`opts.quiet`, v18.3.1), or on wake it plays every missed arrival and departure at
  once.
- **A gesture owns ONE axis** (v17.15.0). Two things moving at once on different axes read as a diagonal, and
  no duration or curve reconciles them. A date change also changes the notification strip's height, so it
  fades rather than slides; the T/L/P switch moves nothing vertically, so it keeps the horizontal slide.
  **Before choosing a duration, ask which axis the gesture owns.**
- **Keys animate like taps** (v18.3.0, Patryk). T/L/P and ←/→ play the same slide and fade as a tap on the
  view switcher or the date arrows. The general rule "never animate a keyboard action" is known here and
  declined: keys are rare on this app's devices.
- **A one-shot is not `AutoHeight`.** That atom's observer chases its content every frame and clips the
  overflow, which is wrong for a box whose contents animate by design. For a height change on a known event,
  use one WAAPI shot, with the default `fill: none`, which leaves no inline height to get stuck.
- **Not everything that appears needs an animation, but check every way it appears first.** The empty-day
  prompt arrives with a date change, which the view already animates, and also when the last booking of a day
  is cancelled, which nothing does. So it has a `Reveal`.
- **The inbox's search opens out of its own icon** (v18.17.0, Patryk). The field is one pill, always mounted
  at the icon's 36px, whose `width` eases to 90% of the room the title row leaves it and back, so the focus is
  given in the press (iOS raises the keyboard only then). **Both ways on `M.reveal`, ease-out both ways**
  (Patryk, over the strict reverse). It closes when left empty, by its ✕ and by Escape, never while it holds
  text, so a filter in force is always on screen. On a phone Select and Needs action fold out of its way on
  the same `reveal` (`RowSlot`).
- **A column that a mode adds to every row eases in and out** (v18.17.0): the inbox's select checkbox is a
  `RowSlot` on the list's `ROW_FOLD`, through its `speed`. As a row's FIRST item it works unchanged.
- **A leaving copy is drawn from its wrapper's cache, so the thing that leaves must be the wrapper's DIRECT
  child** (v18.19.0). Put a styling box between `Reveal` or `Presence` and the content, and the cache keeps
  the box: the copy that leaves is empty. So a styling box goes in only as `row ? <div …>{row}</div> : null`.
  A line between rows keeps its WIDTH and changes only its colour, because a border that comes and goes is a
  1px step on the rows under it. And the wrapper must STAY MOUNTED: a badge rendered only while a count is
  above zero has no exit to play, so `CountBadge` is mounted with 0 and decides for itself.
- **Two different marks swap through `IconSwap`** (v18.19.0): both in one grid cell, always mounted,
  cross-fading on `M.tap` with a 0.6 scale. It is for a control that confirms itself (Copy → check); a
  disclosure keeps ONE mark that turns (`TurnChevron`). A number on a badge does not animate when it changes,
  only when it arrives and leaves: a changing number is data being read.
