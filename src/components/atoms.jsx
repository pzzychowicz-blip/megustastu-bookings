// src/components/atoms.jsx
// Tiny UI primitives used across the app: modal Overlay, form Fld, Section
// container, status / table / small badges, Toggle switch and Kbd keycap. Plus
// the style-builder helpers mkInp / mkBtn.
//
// Phase B1 (v15-refactor): extracted from App.jsx and converted RC() → JSX.
// First file in the codebase using JSX syntax — proves the build pipeline
// handles JSX cleanly. Subsequent component extractions (B2–B5) follow this
// same modern style: JSX, destructured props, const/spread.
//
// Behaviour, output markup, and all inline styles are byte-identical to the
// original `RC()` versions in v14.1. No visual or behavioural changes.

import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BTN, BLOCK_BG, BLOCK_INK, TBL, S, R, M, T, FW, H, IC, SP, RIM_SOLID, EXIT_MS, exitHold } from "../lib/constants";
import { PanelFrame } from "./PanelFrame";
import { LargerText } from "./LargerText";
import { useLargeText } from "../lib/large-text";
import { isIn, guestsLabel } from "../lib/booking-logic";
import { weekdayShort } from "../lib/day";
import { useKeyboardInset } from "../hooks/useKeyboardInset";
import { useShortViewport } from "../hooks/useShortViewport";
import { caretLine } from "../lib/caret-line";
import { afterFrame, pageHidden } from "../lib/after-frame";
import { openerFor } from "../lib/focus-return";
import { raisesKeyboard, nextMenuIndex } from "../lib/keyboard";
import { lockPageScroll } from "../lib/scroll-lock";
import { pageW } from "../lib/page-size";
import { addSheet } from "../lib/sheet-room";
import { scrollPort } from "../lib/edge-scroll";
import { OWN_VIEW_ATTR } from "../lib/into-view";
import { reduceMotionOn } from "../lib/reduce-motion";
import { AlertIcon, ChevronDownIcon, ChevronRightIcon, CloseIcon, StatusIcon } from "./Icons";

// ── Style-builder helpers ─────────────────────────────────────────────────────
// Return inline-style objects. Used wherever an `<input>` or `<button>` needs
// the standard MGT look. mkBtn accepts an `extra` object that overrides any
// of the base properties.
// ── Why this pins a HEIGHT (v18.0.0) ────────────────────────────────────────
// Without one, a control takes the UA's INTRINSIC height for its type, and
// those are not the same number. Measured in Chromium under this exact style:
// text / tel / number / email / search come out 42, a bare date input and a
// <select> 44, and `input[type="time"]` 45.84. So whether a row lined up
// depended on which input TYPES happened to sit in it — which is not something
// a caller can see, and not something any test in this repo could have.
//
// It showed as the booking form's Date and Time sharing a top edge and sitting
// 1.84px apart at the BOTTOM, and as the walk-in form's Time clearing its
// guests stepper by 5.84px. The report read "misaligned by 11px", and that
// number is exact but is the delta between DateField's INNER transparent input
// and the time input, which is its own pill: 11 is the wrapper's own 10 of
// padding plus its 1px border. The two pills were 0.00 apart at the top, so
// fixing the 11 would have meant changing nothing anybody can see.
//
// `H.touch` is what the two neighbours already measured, and it is DESIGN.md's
// touch FLOOR — which the 42px text inputs sat under. Pinning also takes the
// browser out of it: native date and time controls are exactly where UA
// intrinsic heights diverge, and this app runs on Android Chrome, iPads and
// iPhones. Nothing is clipped at 44 — the time input, the tallest of them,
// reports scrollHeight 42 against clientHeight 42.
//
// iOS Safari ignores the pin (and the width) on a time input until its UA
// chrome is off: `input[type="time"]` in index.css (v18.3.0, N3) does that,
// for every caller at once.
//
// `mkArea` puts it back to auto: a textarea is sized by its rows.
//
// ── The one coupling this buys, written down because nothing checks it ──────
// A pin is a CAP as well as a floor, which `mkBtn`'s `minHeight: H.control` is
// deliberately not. At 44 the content box is exactly 44 - 20 - 2 = 22px, and
// the tallest thing any caller puts in it — DateField's bare inner date input —
// measures exactly 22 at `T.title`. Zero slack, and it was measured rather than
// reasoned: 21.5 under Roboto, Segoe UI, Arial and Noto Sans, 22 under the app
// stack, and **23.5 at 18px**. So `H.touch` here is pinned to `T.title` staying
// at 17, the same hand-synced pair as `M.dur` against `--t-*`. Raise the type
// scale and this height follows, or the date text starts eating its own
// padding. It does NOT get clipped — the pill is `overflow: visible` and has
// 10px to give — which is exactly why it would ship unnoticed.
// The one caller that overrides the size (`InboxPanel`, `T.body`) goes DOWN,
// which only adds slack.
export function mkInp() {
  return {
    width: "100%",
    boxSizing: "border-box",
    height: H.touch,
    background: "var(--bg-input)",
    border: "1px solid var(--field-edge)",
    borderRadius: R.pill,
    padding: "10px 12px",
    fontSize: T.title,
    color: S.text,
    fontWeight: FW.medium,
    boxShadow: "var(--shadow-input)"
  };
}

// v19.0.3 (Patryk): the search box at the top of a picker's menu (CountryPicker,
// TimeZonePicker). A field, so mkInp's look, but its fill arrives as `--row-bg`
// for `.mgt-ac-row`, which tints it on hover and press instead of the hover
// lift. The menu is `overflow: hidden` round an 8px margin, and the lift grew
// the box 9-12px a side, so its edge and its focus ring were cut by the menu's
// (the overflow:hidden-around-a-lift trap, src/CLAUDE.md). The tint stays
// inside the box, and the 4px the ring needs fits in the margin.
export function menuSearchBox() {
  const base = mkInp();
  return Object.assign({}, base, { background: undefined, "--row-bg": base.background });
}

// Multi-line variant of mkInp (v17.7.0). All three textareas in the app — the
// booking form's Notes, the walk-in Notes, the reminder Text — were
// `{...mkInp(), resize:"vertical"}` copy-pasted; this is that shape, once.
//
// ── Why this does NOT inherit mkInp's pill (v17.7.1 fix) ─────────────────────
// A rounded box is NARROWEST at its top edge, which is exactly where a textarea
// starts its text — so a radius wider than the horizontal padding eats the
// first characters ("Allergies…" rendering as ".gies…").
//
// v17.7.0 shipped `alignContent:"center"` as the answer: centring pushes short
// content down to the box's widest point. That is a real improvement, but it is
// only half the fix, and the half it misses is the common one. alignContent has
// nothing to distribute once the content is TALLER than the box — and every
// caller is rows={2} with the text areas people actually write paragraphs in
// (allergies, special requests, a reminder note). The moment a third line is
// typed the field scrolls, the text returns to the top edge, and on --r-pill
// (999px, clamped by CSS to half the ~60px box = 30px) the corner reaches ~30px
// inward against 12px of padding — so the topmost VISIBLE line is sliced at
// every scroll position. The v17.7.0 note reasoned that a full field is
// "unaffected" by the centring; correct, but that is precisely when the
// clipping comes back.
//
// So the radius, not the alignment, has to be the guarantee: R.inset (10px)
// sits inside mkInp's 12px horizontal padding, so no line can be clipped at any
// height, scroll position, or resize the user drags it to. `alignContent` stays
// for the balance it gives short content — it is now a nicety, not a load-
// bearing fix, and a browser without it simply renders top-aligned.
export function mkArea() {
  // `height: "auto"` undoes mkInp's pinned control height — see its header. A
  // textarea is sized by its `rows`, and 44 would crop every one of them to a
  // single line while still LOOKING like a deliberate compact field.
  return { ...mkInp(), height: "auto", borderRadius: R.inset, resize: "vertical", alignContent: "center" };
}

// v19.3.3 (Patryk): a booking's Notes, in the booking form and the walk-in: as tall as
// what is written in it, so a long note is read whole and never scrolled inside its box.
// The browser does it (`field-sizing`), in the layout itself, so the form opens at its
// height and grows with the typing. It stops reading `rows`, so the two empty lines are
// the `minHeight`: two lines, the padding and the border. No corner to drag, which could
// only hide text again. A browser without it keeps `mkArea`, corner included.
const FITS_TEXT = typeof CSS !== "undefined" && !!CSS.supports && CSS.supports("field-sizing", "content");
export function mkNotesArea() {
  return FITS_TEXT ? { ...mkArea(), fieldSizing: "content", minHeight: "calc(2lh + 22px)", resize: "none" } : mkArea();
}

// v17.8.0 — the dropdown mkInp. v19.0.0 (Patryk): it draws its OWN chevron. The
// browser's arrow was padded left of the pill's curve with `paddingRight`, which
// only some engines read: in Chrome on the Mac it stayed 5px from the edge at any
// padding (measured), on the border of a wide pill and in the curve of a narrow
// one. So `appearance: none` takes it away and `--select-chevron` draws the app's
// ChevronDownIcon (a select has no children and no ::after to put an icon in; the
// image is in index.css, with its ink). One size and one inset, SEL_CHEVRON_INSET,
// which the two pickers that draw the real icon use as their right padding.
export const SEL_CHEVRON_INSET = 14;
export function mkSel() {
  return {
    ...mkInp(),
    appearance: "none",
    background: "var(--select-chevron) no-repeat right " + SEL_CHEVRON_INSET + "px center / " + IC.inline + "px, var(--bg-input)",
    paddingRight: SEL_CHEVRON_INSET + IC.inline + SP.base,
    cursor: "pointer",
  };
}

// v17.8.0 — the +/- stepper button. Settings.jsx (MINI_STEP_BTN) and
// LayoutSettings.jsx (STEP_BTN) held byte-identical private copies of this, and
// Settings held a THIRD at a larger size (HOUR_STEP_BTN). One definition, one
// size argument.
//
// `--shadow-btn`, not `--shadow-input`: this is a RAISED control. The two
// tokens exist precisely to separate a recessed field from a raised button
// (--shadow-input leads with an INSET highlight), and every stepper, segmented
// button and action button in Settings was wearing the field one — which is why
// Settings never quite looked like the rest of the app despite using the same
// palette. Inputs there keep --shadow-input, correctly.
export function mkStep(size) {
  const d = size || H.compact;
  return {
    background: "var(--bg-stepper)", border: "1px solid var(--border-soft)",
    borderRadius: R.pill, width: d, height: d,
    fontSize: d >= 36 ? T.display : T.title, fontWeight: FW.semi,
    color: "var(--text-primary)",
    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
    boxShadow: "var(--shadow-btn)"
  };
}

// ── The quiet button (v18.14.0, Patryk) ──────────────────────────────────────
// `BTN.quiet` is every secondary grey in the app. A solid grey held the same weight
// as the action beside it: Re-check and Edit templates drew the eye in an inbox whose
// point is the conversation. So a button that is not the point of the screen wears
// the field's pale fill, its edge and secondary ink, with no shadow, at the same size.
// The fill decides, here and nowhere else, so `cond ? S.accent : BTN.quiet` carries
// its ink, edge and shadow with it. Increase Contrast's strong edge comes with the
// token. A solid button stays one by naming its fill: Following, Optimiser ON, the
// Completed status and the grey title pills. `extra` still wins, after this.
function quietLook(background) {
  return background === BTN.quiet
    ? { border: "1px solid var(--field-edge)", color: "var(--text-secondary)", boxShadow: "none" }
    : null;
}

export function mkBtn(extra) {
  const background = (extra && extra.background) || BTN.quiet;
  return {
    border: "1px solid var(--border-glass)",
    background,
    borderRadius: R.pill,
    padding: "8px 14px",
    cursor: "pointer",
    fontSize: T.body,
    color: "var(--text-on-accent)",
    fontWeight: FW.semi,
    // The app-wide standard, and the reason H.control exists as a named step:
    // v17.8.0 deliberately left mkBtn at 40 while lifting decision surfaces to
    // 44, because 44 is a floor for controls where a mis-tap costs something,
    // not a target for every button.
    minHeight: H.control,
    boxShadow: "var(--shadow-btn)",
    letterSpacing: "0.01em",
    ...quietLook(background),
    ...(extra || {})
  };
}

// ── mkSolidBtn — the SOLID decision button (v17.15.0) ────────────────────────
// `mkBtn`'s counterpart for a button that commits or destroys something: Save
// booking, Seat, Block, Delete, Discard, Cancel booking, No show, Confirm. It
// differs from `mkBtn` in four ways, and each one is a decision rather than
// drift — `RIM_SOLID` instead of the glass rim (the fill underneath is a
// saturated theme-invariant solid, so a translucent white rim reads as a smear
// on it), `--shadow-btn-solid` to match, `T.lead` and `H.touch` because 44 is
// the floor for a control where a mis-tap costs something (v17.8.0's sizing
// rule), and `background` REQUIRED with no default, for `ModalTitle`'s reason:
// a default would be a silent thirteenth answer to "what colour is this
// action".
//
// It existed as twelve hand-written copies before this. They agreed, which is
// exactly the condition that produces the next disagreement — and one had
// already appeared: the "No show" in the Cancel-booking overlay was
// `--app-warn-solid` (#9a3412) while the same button in ListView, LateBanner
// and QuickStatusPopup is `--btn-orange` (rgba(210,91,28,.8)). Two oranges for
// one action, told apart only by which surface you happened to be looking at.
//
// A disabled button passes its own fill, ink and shadow through `extra`; those
// are three coupled values (see index.html on --btn-disabled-ink) and belong at
// the call site that knows the condition, not in a boolean here.
export function mkSolidBtn(background, extra) {
  return {
    background,
    border: RIM_SOLID,
    borderRadius: R.pill,
    padding: "10px 18px",
    cursor: "pointer",
    fontSize: T.lead,
    fontWeight: FW.semi,
    color: "var(--text-on-accent)",
    minHeight: H.touch,
    boxShadow: "var(--shadow-btn-solid)",
    ...quietLook(background),
    ...(extra || {})
  };
}

// ── A DESTRUCTIVE button: one solid red, at rest and armed (v18.2.0) ─────────
// Every button that deletes, removes, voids, unblocks or clears something is
// this: solid `--app-danger-solid` with the solid rim, on mkBtn's geometry.
// Arming a two-tap confirm changes the LABEL ("Confirm — remove") and nothing
// else — not the colour, not the size under the finger. A Delete or Remove
// also carries `TrashIcon` before its word (the call site draws it, since Void
// voucher, Unblock and Clear this range are not deletions of a thing).
//
// Phase 62, Patryk's call, after seeing the app's own buttons side by side in
// both themes: the same job had four reds and three looks (a tint that turned
// solid when armed on six surfaces, a translucent `--btn-del` on others, the
// inbox's own `--wa-btn-cancel`), and he chose SOLID at rest over the quiet
// tint phases 27, 28 and 41 had built. The small icon-only × removers inside
// the editors are the one exception, and they stay quiet (phase 63).
// `inline-flex` so the icon and the word sit on one centred line.
export function mkDangerBtn(extra) {
  return mkBtn(Object.assign({
    background: "var(--app-danger-solid)", color: "var(--text-on-accent)", border: RIM_SOLID, boxShadow: "var(--shadow-btn-solid)",
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6
  }, extra));
}

// The same red on a confirm DIALOG's button ("Delete booking?" · Delete,
// "Unsaved changes" · Discard): mkSolidBtn's geometry, T.lead at
// H.touch, because it stands beside the dialog's 44px Back. Before phase 62
// those buttons were three reds: `--app-danger-solid`, the translucent
// `BTN.del` (reminders, conversations) and the inbox's `--wa-btn-cancel`.
export function mkDangerConfirm(extra) {
  return mkSolidBtn("var(--app-danger-solid)", Object.assign({
    display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 6
  }, extra));
}

// ── An editor's small × remover: the ONE quiet exception (v18.2.0 phase 63) ──
// The icon-only × that takes one item out of a list being edited — a table, a
// join group, a combo, a priority rule (Layout), a duration tier (Settings →
// General), a reminder's extra time (the reminder editor). Patryk kept these
// quiet when every other destructive button became solid (phase 62): thirteen
// solid ×s down Layout → Tables was the loudest thing in the tab. The danger
// TINT with the glass rim, never a danger border (the banned triple). This was
// Layout's `X_BTN`; the tier × was a stepper circle with a red glyph and the
// reminder editor's a solid `BTN.del` square, so three ×s for one job. Each
// call site names its × for the item it removes: an icon has no name of its own.
export function mkRemoveX(size) {
  const d = size || H.chip;
  return {
    background: ALERT_TONES.danger.tint, border: "1px solid var(--border-glass)",
    borderRadius: R.pill, width: d, height: d, fontSize: T.title, fontWeight: FW.bold,
    color: ALERT_TONES.danger.tone, lineHeight: 1,
    display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
    cursor: "pointer", boxShadow: "var(--shadow-btn)"
  };
}

// ── Segmented control: the track and a segment (v18.2.0) ─────────────────────
// Settings' TabBar has drawn this since v16.2.0 — a pill track, the chosen tab
// LIFTED as a white pill with accent text — and the main view switcher became
// its second user in v18.2.0. It was three solid pills there (the active one
// solid blue), sitting beside "+ New" in the same blue, so the eye could not
// tell "where I am" from "what I can do". Shared as STYLE rather than a
// component because the two cannot share behaviour: the view buttons carry the
// split-view hold and right-click, TabBar a scroller. A second hand-typed copy
// of the shape is the defect `src/CLAUDE.md` records for OutlineChip.
//
// The track's hairline is an INSET shadow, not a border: a border adds 2px to
// the height, and the header's switcher has to stand exactly H.control tall
// beside the buttons next to it (a H.chrome segment + 2px of track padding).
//
// The pairs are registered in tests/contrast.test.js: --text-primary on
// --bg-tab-active (the lifted segment), --text-muted on --bg-tabbar (the rest).
// The lifted segment's ink was --accent until v18.2.0 — TabBar's since v16.2.0,
// never registered — and registering it measured 4.02:1 light and 2.25:1 dark
// against the 4.5:1 a small bold label takes. Primary text, Patryk's call: the
// LIFT, the weight and the shadow say "chosen", the colour does not have to.
export const SEG_TRACK = {
  display: "inline-flex", gap: 2, padding: 2, borderRadius: R.pill,
  background: "var(--bg-tabbar)", boxShadow: "inset 0 0 0 1px var(--border-soft)"
};
// v18.19.0 (tablet check): the label of a segment whose neighbours must not move.
// The chosen segment is BOLD (segStyle), which is wider, so picking another view
// resized two buttons: the header's switcher is anchored on its right, and its
// left edge and labels moved by up to 0.38px on each change (measured on the
// tablet, 600 → 700 at T.body). A hidden bold copy in the same grid cell holds
// the bold width at every weight. It is `aria-hidden` and `visibility: hidden`,
// so the name is still the visible text, once.
export function SegLabel({ children }) {
  return (
    <span style={{ display: "inline-grid" }}>
      <span style={{ gridArea: "1 / 1" }}>{children}</span>
      <span aria-hidden="true" style={{ gridArea: "1 / 1", fontWeight: FW.bold, visibility: "hidden" }}>{children}</span>
    </span>
  );
}
export function segStyle(active) {
  return {
    borderRadius: R.pill, border: "none", cursor: "pointer",
    background: active ? "var(--bg-tab-active)" : "transparent",
    color: active ? "var(--text-primary)" : "var(--text-muted)",
    fontWeight: active ? FW.bold : FW.semi,
    fontSize: T.body,
    boxShadow: active ? "var(--shadow-btn)" : "none",
    // `transform` MUST be listed: these carry .mgt-hover-scale, and an inline
    // `transition` REPLACES the class's, so a list without it snaps the lift
    // (the collision TabBar's own comment recorded when it lost it).
    transition: "transform " + M.tap + ", background-color " + M.tap + ", color " + M.tap + ", box-shadow " + M.tap + ", filter " + M.tap
  };
}

// ── Modal overlay (mobile = full-screen sheet, desktop = centered card) ──────
// Optional `footer` (v14.4.1): when provided, the action buttons render PINNED
// to the modal bottom while `children` scroll above them — so Save/Cancel stay
// reachable on tall forms without scrolling to the end. When omitted, behaviour
// is byte-identical to before (one scroll region), keeping back-compat for
// read-only popups (e.g. HistoryPopup) that have no action row.
// Blur budget unchanged: exactly one card renders (ternary), so a footer modal
// is still scrim blur(8px) + card blur(20px) = 2 instances (≤4 rule holds).
// ── Overlay's scroll port, exposed to its children (v17.9.1) ─────────────────
// A modal that REPLACES its whole body — Settings switching tabs — has to put the
// scroll back to the top in the same commit, or the browser does it later and
// worse. Measured: with the body scrolled 400px in a 2226px-tall tab, switching
// to a 321px tab left `scrollTop` pinned at 400 for ~270ms while the height
// animated, and then, the moment `scrollHeight` fell below `scrollTop +
// clientHeight`, the browser FORCE-CLAMPED it 400 → 281 → 34 → 0. That late,
// involuntary clamp is the "jump", and it is why it reads as arriving after the
// content rather than with it.
//
// It is a context rather than a prop because the tab lives in `SettingsContent`,
// which Overlay receives as opaque `children` — App could not pass it down
// without lifting that state. And it lives on Overlay rather than in the caller
// because Overlay has FOUR scroll ports (mobile/desktop × footer/no-footer) and
// is the only thing that knows which one is mounted. Same shape as
// PresenceContext above.
const OverlayScrollContext = createContext(null);
export function useOverlayScroll() { return useContext(OverlayScrollContext); }

// ── useDialog (v17.9.1 prod; extracted here in 17.9.1-wa-sandbox) ────────────
// This was pulled out of Overlay so the WA inbox — then a bespoke panel with
// its own scrim, and so the one modal surface in the app with no role, no name
// and no focus trap — could take the identical contract without a second copy
// of a focus trap.
//
// 17.15.0-wa-sandbox: that caller is GONE. The inbox is an Overlay now (`panel`
// mode below), so this has exactly one caller again, which is the shape it had
// before the extraction. It stays extracted rather than being folded back in
// for one reason and it is not inertia: the reason it was ever separable is
// that a dialog's semantics are not Overlay's layout, and the next surface that
// needs the one without the other should find it already named. If none
// appears, folding it back is a safe five-minute change.
//
// Measured in the live DOM before this: no role, no aria-modal, no accessible
// name, and focus left sitting on <body> when a modal opened. A screen-reader
// or keyboard user got no announcement that anything had happened and no way
// into the dialog except tabbing through the entire page behind it.
//
// The accessible NAME is resolved from the DOM rather than from a prop: from the
// <ModalTitle>, or the first heading of a modal that draws its own title. A prop
// would have to be kept correct at every call site forever. A modal with neither
// is announced as "Dialog", which v19.0.0 found in six (the inbox's three
// confirms, WeekView, both of BlockModal's); tests/a11y.test.js counts the
// headings against the Overlays, file by file. Pointing
// `aria-labelledby` at an id that is not in the tree leaves the dialog
// NAMELESS — strictly worse than not trying — so this checks. Falling back to
// the first heading means the untitled modals get a real name too.
export function useDialog(ref) {
const restoreRef = useRef(null);
const uid = useId();
useEffect(() => {
  const el = ref.current;
  // v18.3.1: the opener, not merely whatever holds focus now. For a lazy
  // modal (Settings), an auto-focusing one (Find a booking) or a confirm
  // raised from a menu that unmounted (the List card's ⋯), activeElement is
  // <body> or inside this dialog by the time this runs, so `openerFor` falls
  // back to the element blurred just before (lib/focus-return.js). Measured
  // with StrictMode off: all three returned focus to <body>.
  restoreRef.current = openerFor(el);
  if (el) {
    // Scoped to THIS dialog's subtree, then given an id unique to this
    // instance — two modals can be mounted at once (a sub-modal opened from
    // the booking form), and a shared id makes both point at the first one in
    // document order. See MODAL_TITLE_ATTR.
    const titled = el.querySelector("[" + MODAL_TITLE_ATTR + "]") || el.querySelector("h1,h2,h3");
    if (titled) {
      if (!titled.id) titled.id = "mgt-modal-title-" + uid;
      el.setAttribute("aria-labelledby", titled.id);
    } else {
      el.setAttribute("aria-label", "Dialog");
    }
    // Focus the dialog itself, not its first control: focusing a text input
    // pops the keyboard on a tablet before the user has decided to type, and
    // focusing the first BUTTON puts a destructive action one Enter away.
    // tabIndex -1 makes the container focusable without adding a tab stop.
    el.focus({ preventScroll: true });
  }
  return () => {
    const prev = restoreRef.current;
    // Focus that has already gone elsewhere stays there (v19.1.0): the page takes taps
    // while this one fades, so another window may have opened and taken it.
    const at = document.activeElement;
    if (at && at !== document.body && !(el && el.contains(at))) return;
    // Return focus to whatever opened the modal, so the keyboard lands back
    // where the user left it instead of at the top of the document.
    if (prev && typeof prev.focus === "function" && document.contains(prev)) {
      prev.focus({ preventScroll: true });
    }
  };
// eslint-disable-next-line react-hooks/exhaustive-deps -- once per open: the opener is taken and focus handed in once; ref and uid are fixed for the dialog's life
}, []);

// Focus trap. Esc is NOT handled here on purpose — useKeyboardShortcuts owns
// the app-wide Escape z-order chain, and a second handler would race it.
function onKeyDown(e) {
  if (e.key !== "Tab") return;
  const el = ref.current;
  if (!el) return;
  const items = [...el.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((n) => n.offsetParent !== null || n === document.activeElement);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) {
    e.preventDefault(); last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault(); first.focus();
  }
}

// NB: no `ref` in the returned props, and do not add one. Overlay's desktop
// no-footer card is BOTH the dialog and the scroll port, and one node cannot
// take two refs — that branch assigns both through a callback ref instead.
// Returning a `ref` from here would read as the obvious convenience and
// silently break it.
  return { role: "dialog", "aria-modal": "true", tabIndex: -1, onKeyDown };
}

// Where the top edge of a card with a `header` sits: 5dvh, the top of a centred card
// at its 90dvh ceiling, less the scrim's 12px padding, never negative.
const TOP_ANCHOR = "max(0px, calc(5dvh - 12px))";

// A field as a window brings it into view: with its label (the `Fld` wrapper round it), at
// the top of the part that scrolls, so a list that opens under it has the rest of it. On a
// phone's sheet that part starts BEHIND the strip over the top edge (`sheetEdge`) once the
// title has folded, so the label goes under the strip, not under the edge: at 8px its
// letters lost their tops (Patryk's iPhone, in Chrome, whose keyboard shortens the page).
// A note taller than the room there is (`mkNotesArea`) goes as much further as its cursor's
// line needs, or the line somebody tapped is under the buttons.
function fieldBox(el) { return el.closest("[" + FLD_ATTR + "]") || el; }
function fieldToTop(sc, el) {
  const strip = sc.parentElement.querySelector(".mgt-sheet-edge");
  const top = Math.max(sc.getBoundingClientRect().top + SP.base, strip ? strip.getBoundingClientRect().bottom + SP.tight : 0);
  const d = fieldBox(el).getBoundingClientRect().top - top;
  const line = caretLine(el);
  const by = line ? Math.max(d, line.bottom - sc.getBoundingClientRect().bottom + SP.base) : d;
  if (Math.abs(by) > 1) sc.scrollTo({ top: sc.scrollTop + by, behavior: reduceMotionOn() ? "auto" : "smooth" });
}

// v19.1.0 (the review, A6): what the exit starts from. The keyframes began at a window in
// full view, so one closed while it was still arriving jumped there first (0.80 to 1,
// and Find closed before it was drawn appeared whole). So the entrance class stays for the
// one render that reads what is drawn, and the exit class comes with it, before a paint.
function drawnNow(el) {
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { "--from-o": cs.opacity, "--from-t": cs.transform };
}

// Where the press that closed the window was, as a box a finger covers. Null for one a
// key closed: a press older than this is not what closed it.
const SPOT_MS = 1000;
function spotOf(press) {
  if (!press || performance.now() - press.t > SPOT_MS) return null;
  return { left: press.x - H.touch / 2, top: press.y - H.touch / 2, width: H.touch, height: H.touch };
}

// `panel` (17.15.0-wa-sandbox) — a dialog that brings its OWN body.
//
// Every branch below gives you a padded, scrolling card at maxWidth 580 on
// --bg-sheet, which is right for the twelve modals that are a column of fields
// and a footer. The WhatsApp inbox is not one: it is 1200px wide, a fixed
// min(900px, 90dvh) tall, and its body is a flex column holding two
// independently-scrolling panes, so a padded scroll port around it is exactly
// wrong. That is why it was bespoke for its whole life — and being bespoke is
// what left it, alone among the app's modals, with no role, no accessible name,
// no focus trap and no focus restore until v17.9.1 had to extract `useDialog`
// to reach it.
//
// So this is ONE prop and one concept, not a styling API. `panel` takes
// `{ maxWidth, height, background, blur, frame }`; Overlay keeps the scrim, the card
// and sheet classes, the mobile full-screen branch, and the whole dialog
// contract, and simply does not wrap the children in a scroll port. Omitted —
// which is every caller in prod — nothing here runs and the four branches are
// byte-for-byte what they were.
//
// `frame` (v19.1.0, Patryk) makes a window of it, sized and moved by its edges and its
// title bar (PanelFrame.jsx). It is a behaviour the card has or has not, no style.
//
// It deliberately does NOT accept arbitrary style. A caller that needs more
// than a size and a surface is describing a different component, and the next
// person should have to say so out loud rather than reach for a fifth key.
//
// `maxWidth` (v18.2.0) — the desktop card's cap, 580 when omitted. Settings is
// the one caller: its nine tabs need ~720px on one row, and at 580 the last
// three sat out of sight (the design critique, S1). A number, not a style, for
// the same reason as `panel`; the phone sheet is full-width either way.
//
// `header` (v19.1.0, Patryk) — the window's title and the controls that belong to
// it, PINNED above the part that scrolls, as `footer` is under it. **Having one is
// also what hangs the desktop card from a fixed top** (TOP_ANCHOR) instead of
// centring it, so the two cannot disagree: a WINDOW has a header and only its
// bottom edge follows the content; a small question (the discard confirm, "Cancel
// booking?") has none and stays centred over what it asks about.
//   Hanging was `anchor="top"`, Settings' and More's alone (v18.2.0): a centred
// card that changes height moves its TOP, and Settings' tab bar sat at 120 · 205 ·
// 120 · 120 · 186 · 280px for six tabs in a row (the design critique, S2). The top
// is 5dvh, where a centred card already sits at its 90dvh ceiling. The phone sheet
// is full-screen: its top never moved, and its header pins like the card's.
//   While `tight` (typing on a short screen) the header FOLDS, so the fields keep
// the room they had when the title scrolled away. `headerKeep` is the part that
// stays: Find a booking's search box, which is what is being typed into. The fold
// keeps its content MOUNTED (`inert`), never a Reveal: useDialog names the dialog
// once, by the title element's id, and a title mounted again would not have it.
// v19.0.3 /code-review: `covered` — another Overlay stands over this one (the
// booking form under Settings, opened by its "+ N earlier"). Its scrim and card
// stop blurring: the Overlay above blurs everything under it anyway, and a
// third surface opened over Settings (the discard confirm, a special day, the
// activity log) would otherwise make six blurs against the tablet's four
// (root CLAUDE.md, tests/blur-budget.test.js).
//
// `waiting` (v19.1.0, commit 19) — the words to say while a window works out what it will
// show, e.g. "Checking the tables…". The page dims at once and the card waits, laid out but
// not drawn, so it opens at the size it keeps; null (or a prop never passed) draws it. It is
// for a FOOTED window's OPENING: once drawn, a window never goes back to waiting.
// v19.3.0 (#10, Patryk): every window is drawn at Larger text's sizes while it is on. `plainText`
// is one that keeps its own (Settings); the panel, the inbox, does too.
export function Overlay({ onClose, children, header, headerKeep, footer, panel, maxWidth, footerYields, covered = false, waiting = null, plainText = false }) {
  const blurIf = function (px) { return covered ? "none" : "blur(" + px + "px)"; };
  const mob = typeof window !== "undefined" && pageW(window) < 600;
  const scrollRef = useRef(null);
  const scrollApi = useRef({ scrollToTop: function () { if (scrollRef.current) scrollRef.current.scrollTop = 0; } });
  // v15.8.0: symmetric open/close animation. `leaving` comes from the wrapping
  // <ModalPresence> (default false when there's no provider → enter-only). Mobile
  // = slide-up/down sheet; desktop = scrim fade + card fade/scale. See index.html.
  const { leaving } = useModalPresence();
  const [drawn, setDrawn] = useState(!waiting);
  if (!waiting && !drawn && !leaving) setDrawn(true);
  // Not drawn yet: no entrance class, and none of the exit's either when it is closed
  // meanwhile, because the exit starts from a card in full view. Opacity, not
  // `visibility`: the dialog takes the focus as it mounts.
  // An answer that lands while it leaves draws nothing either.
  const unseen = !drawn && (!!waiting || leaving);
  const scrimRef = useRef(null);
  const dialogRef = useRef(null);
  const [from, setFrom] = useState(null);
  const press = useRef(null);
  useLayoutEffect(function () {
    if (leaving) setFrom({ scrim: drawnNow(scrimRef.current), card: drawnNow(dialogRef.current), spot: spotOf(press.current) });
  }, [leaving]);
  const out = leaving && !!from;
  const scrimFrom = out ? from.scrim : null;
  const cardFrom = out ? from.card : null;
  const sheetCls = unseen ? undefined : out ? "mgt-sheet-out" : "mgt-sheet-in";
  const scrimCls = out ? "mgt-scrim-out" : "mgt-scrim-in";
  const cardCls = unseen ? undefined : out ? "mgt-card-out" : "mgt-card-in";
  const unseenCard = unseen ? { opacity: 0, pointerEvents: "none" } : null;
  // v19.1.0 (the review, A1): a leaving card lets taps through to the page, as PopupShell
  // does: its scrim took every tap for the 240ms of the exit. A phone's sheet still takes
  // them. It covers the page while it slides, so a second tap on Save would press
  // "+ New", which stands under that very spot and cannot be seen.
  const tapsPass = leaving && !mob ? "none" : undefined;
  // And on any screen the spot that closed it takes them until it has gone (/code-review):
  // a double tap on Save or Close went on to what lay under the button, on the tablet the
  // table picker of whoever was booked there.
  const notePress = function (e) { press.current = { x: e.clientX, y: e.clientY, t: e.timeStamp }; };
  const spot = tapsPass && out && from.spot ? <div aria-hidden="true" style={{ position: "absolute", ...from.spot, pointerEvents: "auto" }} /> : null;
  // v18.3.0 (N1): how much of the screen the on-screen keyboard covers (0 when
  // there is none). A fixed box follows the LAYOUT viewport, which the iOS
  // keyboard does not shrink, so Save sat behind it. Every box below stays
  // full-screen and takes the inset as PADDING (or, where its content is
  // absolutely placed, insets that content), so its own background still
  // paints under the keyboard and under the see-through bar iOS 26 draws above
  // it. Moving the boxes' edges instead let the page behind a modal show
  // through that bar (Patryk's pick, measured in the Simulator).
  const kb = useKeyboardInset();
  // v18.4.0 (Patryk: "the keyboard squeezes the booking form"). Measured on the
  // restaurant tablet: the keyboard leaves a footed card 208px, 78 of them its
  // Save row, so 130px of fields; the Name field sat cut by 12px under that
  // row and the voucher list showed one row. `tight` is "a text field of this
  // dialog has the focus AND the visible area is short" (`useShortViewport`,
  // which is what reacts on Android, where `kb.bottom` is 0 by design). While
  // tight, a footed dialog does two things:
  //   - its footer row loses its vertical padding (78 → 57px on a card);
  //   - the focused field is put at the top of the scrolling body, its LABEL
  //     included (the `Fld` wrapper), so what is being typed into is named and
  //     a list that opens under it (names, phones, vouchers) has the rest of
  //     the body to open into.
  // `field` is the focused element, not a boolean, so moving from one field
  // to the next places the next one. A blur towards a control INSIDE the
  // dialog keeps it: the footer must not grow back under the finger that
  // presses Save.
  const short = useShortViewport();
  const [field, setField] = useState(null);
  const tight = short && !!field;
  const typingProps = {
    onFocus: function (e) {
      if (raisesKeyboard(e.target)) setField(e.target);
    },
    onBlur: function (e) {
      if (!(e.relatedTarget && e.currentTarget.contains(e.relatedTarget))) setField(null);
    },
  };
  // The placing waits for the footer's own ease, then scrolls. It runs only
  // where the keyboard RESIZED the layout (`kb.bottom` 0, Android). On iOS the
  // keyboard covers the page instead and the system brings the field into
  // view by scrolling the window or panning the visual viewport (v18.3.5's
  // two ways); a second scroll from here would be measured against a body
  // whose top may be off the screen, and that was not tried on a device.
  useEffect(function () {
    if (!tight || kb.bottom || !field) return undefined;
    return afterFrame(function () {
      const sc = scrollRef.current;
      if (sc && sc.contains(field)) fieldToTop(sc, field);
    }, exitHold("shift"));
  }, [tight, kb.bottom, field]);
  // v19.1.0 (/code-review): an iPad's keyboard shrinks the page as Android's does, and what
  // is left (502px on its side, 941 upright) is not a short screen. So nothing above moved,
  // and a field low in the form (Deposit) stood under the keyboard until the first key.
  // It goes to the same place, and only if the keyboard took it out of sight.
  const pageH = useRef(kb.height);
  useEffect(function () {
    const shorter = kb.height < pageH.current;
    pageH.current = kb.height;
    const sc = scrollRef.current, el = document.activeElement;
    if (!shorter || tight || kb.bottom || !sc || !sc.contains(el) || !raisesKeyboard(el)) return;
    if (el.closest("[" + OWN_VIEW_ATTR + "]")) return;
    const box = fieldBox(el).getBoundingClientRect(), port = sc.getBoundingClientRect();
    if (box.top < port.top || box.bottom > port.bottom) fieldToTop(sc, el);
  }, [kb.height, kb.bottom, tight]);

  // v18.4.2: a count and a class (lib/scroll-lock.js), not a saved inline
  // value, which went stale whenever two sheets were open at once.
  useEffect(() => {
    if (!mob) return undefined;
    return lockPageScroll(document);
  }, [mob]);

  // v19.0.0: a phone's sheet says where the part of it that scrolls ends, so a
  // refusal drawn over it stands above its buttons (lib/sheet-room.js). Out as the
  // exit starts. The panel (the inbox) is not one part that scrolls: its open
  // thread says it (ConversationView).
  const footed = !!footer;
  const sheet = mob && !panel && !leaving;
  useLayoutEffect(() => (sheet && scrollRef.current ? addSheet(scrollRef.current) : undefined), [sheet, footed]);

  // ── v17.9.1 (audit P1): dialog semantics ───────────────────────────────────
  // The behaviour lives in useDialog (above), so the WA inbox panel — which is
  // not an Overlay — can take the identical contract.
  const dialogProps = useDialog(dialogRef);

  // The pinned header (`header`, above). `side` and the top insets are the phone's
  // safe areas; the fold's clip box reaches the card's edges, padding included, so
  // no hover lift in the header is cut by it.
  function headEl(side, safeTop) {
    if (!header) return null;
    const pad = mob ? SP.wide : SP.gutter;
    return (
      <div style={{ flexShrink: 0, paddingTop: safeTop, boxSizing: "border-box", borderBottom: "1px solid", borderBottomColor: tight && !headerKeep ? "transparent" : "var(--border-soft)", transition: "border-color " + M.shift }}>
        <div inert={tight} style={{ display: "grid", gridTemplateRows: tight ? "0fr" : "1fr", transition: "grid-template-rows " + M.shift }}>
          <div style={{ overflow: "hidden" }}>
            <div style={{ ...side, paddingTop: safeTop ? "max(0px, calc(" + pad + "px - " + safeTop + "))" : pad, paddingBottom: SP.wide }}>{header}</div>
          </div>
        </div>
        {headerKeep ? <div style={{ ...side, paddingTop: tight ? SP.wide : 0, paddingBottom: SP.wide, transition: "padding " + M.shift }}>{headerKeep}</div> : null}
      </div>
    );
  }

  // v19.1.0: a phone's window has a strip of its own at the screen's top edge, in its
  // own colour (index.css, .mgt-sheet-edge): iOS colours the strip round the camera
  // from a thin fixed box there, and never from one as tall as the screen.
  // And one at its bottom, for the bar of a browser on a phone. Not while `tight`: the
  // footer has less than its 12px under it then, and it takes the taps it covers.
  const sheetEdge = (background) => (
    <>
      <div className="mgt-sheet-edge" data-ground="window" aria-hidden="true" style={{ background }} />
      {tight ? null : <div className="mgt-sheet-edge mgt-sheet-foot" aria-hidden="true" style={{ background }} />}
    </>
  );

  // One provider around every branch, so a child can reset the scroll port that
  // actually mounted without knowing which of the four it is.
  const wrap = (el) => (
    <OverlayScrollContext.Provider value={scrollApi.current}>{plainText ? el : <LargerText>{el}</LargerText>}</OverlayScrollContext.Provider>
  );

  // ── panel mode ─────────────────────────────────────────────────────────────
  // One branch for both widths: below 600px it is the full-screen sheet every
  // other modal becomes, above it a centred card at the caller's size. The
  // children are handed a flex column and nothing else — no padding, no scroll
  // port, and no OverlayScrollContext, because there is no single scroll port
  // to reset and a provider promising one would be a lie a child could call.
  if (panel) {
    const pw = panel.maxWidth || 1200;
    const root = document.documentElement;
    // The sides keep clear of an iPhone's island (v19.1.0): the panel is as wide as the
    // page there. The keyboard inset: the phone's full-screen card pads its own content, the
    // desktop scrim pads so the card centres in what is visible and may take all of it.
    const scrimPad = mob ? 0 : SP.gutter;
    return (
      <div
        ref={scrimRef}
        className={scrimCls}
        style={{ ...scrimFrom, pointerEvents: tapsPass, position: "fixed", inset: 0, background: "var(--scrim)", backdropFilter: blurIf(8), WebkitBackdropFilter: blurIf(8), display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: scrimPad, paddingLeft: mob ? 0 : "max(16px, var(--side-l))", paddingRight: mob ? 0 : "max(16px, var(--side-r))", paddingBottom: scrimPad + (mob ? 0 : kb.bottom), boxSizing: "border-box" }}
        onPointerDownCapture={notePress}
        onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
      >
        <PanelFrame
          frame={panel.frame}
          view={{ w: root.clientWidth, h: root.clientHeight - kb.bottom }}
          mob={mob}
          width={pw}
          height={mob ? "100dvh" : (kb.bottom ? "100%" : (panel.height || "min(900px, 90dvh)"))}
          cardRef={dialogRef}
          cardProps={mob ? { ...dialogProps, "data-ground": "inbox" } : dialogProps}
          cardClass={mob ? sheetCls : cardCls}
          cardStyle={{
            ...cardFrom,
            background: panel.background || "var(--bg-sheet)",
            backdropFilter: blurIf(panel.blur || 16),
            WebkitBackdropFilter: blurIf(panel.blur || 16),
            border: "1px solid var(--border-sheet)",
            paddingBottom: mob ? kb.bottom : 0,
            // v18.4.0: and by what iOS moved above the visible area, so the
            // panel's own top row is on screen while its pinned reply box is
            // typed into (`coveredTopOf`, useKeyboardInset.js). Padding, like
            // the bottom: the box's edges stay where they are.
            paddingTop: mob ? kb.top : 0,
            display: "flex",
            flexDirection: "column",
            boxShadow: "var(--shadow-sheet)",
            overflow: "hidden",
            boxSizing: "border-box",
          }}
        >
          {children}
        </PanelFrame>
        {spot}
      </div>
    );
  }

  if (mob) {
    // Footer pinned to the viewport bottom; body scrolls between top and footer.
    // (minHeight:0 lets the flex body actually scroll instead of growing the column.)
    // With the keyboard up, the sheet's padding lifts the footer onto it, and
    // the footer drops the home-indicator inset, which the keyboard now covers.
    // v18.3.0 (N7): the side paddings clear the notch in landscape (the side
    // insets are 0 in portrait, so portrait is unchanged).
    if (footer) {
      return wrap(
        <>
        {/* A sheet has no scrim, so one stands in for it until it has slid over it. */}
        <Presence show={unseen && !leaving} inClass="mgt-scrim-in" outClass="mgt-scrim-out" style={{ position: "fixed", inset: 0, zIndex: 200, background: "var(--scrim)" }}><WaitPill show={unseen}>{waiting}</WaitPill></Presence>
        <div ref={dialogRef} {...dialogProps} {...typingProps} className={sheetCls} style={{ ...cardFrom, ...unseenCard, position: "fixed", top: 0, left: 0, right: 0, bottom: 0, paddingBottom: kb.bottom, zIndex: 200, background: "var(--bg-sheet-mobile)", display: "flex", flexDirection: "column" }}>
          {sheetEdge("var(--bg-sheet-mobile)")}
          {headEl({ paddingLeft: "max(18px, var(--side-l))", paddingRight: "max(18px, var(--side-r))" }, "env(safe-area-inset-top)")}
          <div ref={scrollRef} style={{ flex: "1 1 auto", minHeight: 0, overflowY: "scroll", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch", padding: "16px 18px", paddingTop: header ? SP.roomy : "max(16px, env(safe-area-inset-top))", paddingLeft: "max(18px, var(--side-l))", paddingRight: "max(18px, var(--side-r))", boxSizing: "border-box" }}>
            {children}
          </div>
          <div style={{ flexShrink: 0, padding: "12px 18px", paddingTop: tight ? SP.snug : SP.wide, paddingLeft: "max(18px, var(--side-l))", paddingRight: "max(18px, var(--side-r))", paddingBottom: kb.bottom ? SP.wide : (tight ? SP.snug : "max(12px, env(safe-area-inset-bottom))"), transition: "padding " + M.shift, borderTop: "1px solid var(--border-sheet)", background: "var(--bg-sheet-mobile)", boxSizing: "border-box" }}>
            {footer}
          </div>
        </div>
        </>
      );
    }
    // No footer: the scroller is absolutely placed, which padding cannot move,
    // so the keyboard insets the scroller itself and the sheet paints the same
    // background under it (covered edge to edge, so nothing changes at rest).
    return wrap(
      <div ref={dialogRef} {...dialogProps} className={sheetCls} style={{ ...cardFrom, position: "fixed", top: 0, left: 0, right: 0, bottom: 0, zIndex: 200, background: "var(--bg-sheet-mobile)" }}>
        {sheetEdge("var(--bg-sheet-mobile)")}
        <div ref={scrollRef} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: kb.bottom, background: "var(--bg-sheet-mobile)", overflowY: "scroll", overscrollBehavior: "contain", WebkitOverflowScrolling: "touch" }}>
          <div style={{ minHeight: "100%", padding: "16px 18px", paddingTop: "max(16px, env(safe-area-inset-top))", paddingLeft: "max(18px, var(--side-l))", paddingRight: "max(18px, var(--side-r))", paddingBottom: "max(80px, calc(40px + env(safe-area-inset-bottom)))",   /* @canvas */ boxSizing: "border-box" }}>
            {children}
          </div>
        </div>
      </div>
    );
  }

  // Desktop centered card. With a footer, the card is a flex column: body
  // scrolls (minHeight:0), footer stays pinned. Without, the whole card scrolls
  // (exactly as before). `top`: hung from TOP_ANCHOR instead — see `header`.
  // With the keyboard up (an iPad), the scrim pads by it so the card centres in
  // what is visible, and the card may fill that instead of 90dvh; a hung card
  // keeps its anchor, so its top does not move when the keyboard rises.
  // v18.6.0: `footerYields` folds the footer row away while `tight` (Find a
  // booking: on the tablet with the keyboard up the card is 208px, and its Done
  // row took 57 of them from a results list that had 83). Only for a card,
  // which a tap outside it closes; a phone's sheet has no scrim, so its footer
  // is the one way out and stays. A `Reveal`, so it folds out and back in.
  const cardFoot = footer ? (
    <div style={{ flexShrink: 0, padding: tight ? "6px 24px" : "16px 24px", transition: "padding " + M.shift, borderTop: "1px solid var(--border-soft)", boxSizing: "border-box" }}>
      {footer}
    </div>
  ) : null;
  const top = !!header;
  const cardMaxH = kb.bottom ? (top ? "calc(100% - " + TOP_ANCHOR + ")" : "100%") : "90dvh";
  return wrap(
    <div
      ref={scrimRef}
      className={scrimCls}
      style={{ ...scrimFrom, pointerEvents: tapsPass, position: "fixed", inset: 0, background: "var(--scrim)", backdropFilter: blurIf(8), WebkitBackdropFilter: blurIf(8), display: "flex", alignItems: top ? "flex-start" : "center", justifyContent: "center", zIndex: 200, padding: SP.wide, paddingLeft: "max(12px, var(--side-l))", paddingRight: "max(12px, var(--side-r))", paddingBottom: SP.wide + kb.bottom }}
      onPointerDownCapture={notePress}
      onClick={(e) => { if (e.target === e.currentTarget && !unseen) onClose(); }}
    >
      <Presence show={unseen} style={{ position: "absolute", inset: 0, pointerEvents: "none" }}><WaitPill show={unseen}>{waiting}</WaitPill></Presence>
      {footer ? (
        <div ref={dialogRef} {...dialogProps} {...typingProps} className={cardCls} style={{ ...cardFrom, ...unseenCard, background: "var(--bg-sheet)", backdropFilter: blurIf(20), WebkitBackdropFilter: blurIf(20), borderRadius: R.sheet, border: "1px solid var(--border-sheet)", width: "100%", maxWidth: maxWidth || 580, maxHeight: cardMaxH, marginTop: top ? TOP_ANCHOR : 0, display: "flex", flexDirection: "column", overflow: "hidden", boxSizing: "border-box", boxShadow: "var(--shadow-sheet)" }}>
          {headEl({ paddingLeft: SP.section, paddingRight: SP.section }, 0)}
          <div ref={scrollRef} style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "24px", paddingTop: header ? SP.gutter : SP.section, boxSizing: "border-box" }}>
            {children}
          </div>
          {footerYields ? <Reveal show={!tight} speed="shift" style={{ flexShrink: 0 }}>{cardFoot}</Reveal> : cardFoot}
        </div>
      ) : (
        <div ref={(n) => { scrollRef.current = n; dialogRef.current = n; }} {...dialogProps} className={cardCls} style={{ ...cardFrom, background: "var(--bg-sheet)", backdropFilter: blurIf(20), WebkitBackdropFilter: blurIf(20), borderRadius: R.sheet, border: "1px solid var(--border-sheet)", padding: "24px", width: "100%", maxWidth: maxWidth || 580, maxHeight: cardMaxH, marginTop: top ? TOP_ANCHOR : 0, overflowY: "auto", overscrollBehavior: "contain", boxSizing: "border-box", boxShadow: "var(--shadow-sheet)" }}>
          {children}
        </div>
      )}
      {spot}
    </div>
  );
}

// The words of an Overlay's `waiting`, in the middle of the screen. It arrives on
// `.mgt-wait-in` (its grace is there) and leaves from the opacity it had reached, which is
// what the keyframe pair every other surface leaves on cannot do: it starts from 1, so a
// window ready within the grace would have flashed words nobody had seen.
function WaitPill({ show, children }) {
  const ref = useRef(null);
  const [said, setSaid] = useState(children); // it fades out with the words it had
  if (children && children !== said) setSaid(children);
  useLayoutEffect(function () {
    const el = ref.current;
    if (show || !el) return;
    const from = reduceMotionOn() ? "0" : getComputedStyle(el).opacity;
    el.animate([{ opacity: from }, { opacity: 0 }], { duration: M.dur.move, easing: M.easeOut, fill: "forwards" });   /* @motion */
  }, [show]);
  return (
    <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div ref={ref} className="mgt-wait-in"><ToastPill busy>{said}</ToastPill></div>
    </div>
  );
}

// ── ModalTitle — the pill at the top of a modal (v17.9.1) ────────────────────
// Seven hand-written copies before this: BookingFormModal, WalkinForm,
// WaitlistPanel, SearchPanel, PrefPickerModal, ManualModal, and the Settings
// title in App.jsx. Identical in every respect except the fill — and except the
// SHADOW, where four had drifted onto `var(--shadow-btn)` and three still
// carried a hand-written `0 1px 4px rgba(0,0,0,0.1), inset 0 1px 1px
// rgba(255,255,255,0.15)`. Those three are exactly the v17.8.0 white-inset trap:
// a literal light-mode highlight shipped into dark, 3–8× too bright. They pass
// `check:style` because the fills under them (`--app-new`, `--accent`,
// `--app-btn-grey-strong`) are theme-invariant solids, so this was a
// consistency defect rather than a live bug — but it was three copies of a value
// nobody could retune, which is the condition that produces the live bug next
// time. One definition, one token.
//
// ── The colour rule (ROADMAP: "Modal title pills have no colour rule") ───────
// The convention, written down here because it had never been stated anywhere:
//
//   • A surface where you CREATE or ACT wears that action's own colour —
//     `--app-new` (new booking), `--app-walkin` (walk-in), `--accent` (assign
//     tables), `--btn-tables` (preferred tables). It is the same colour as the
//     button that opened it, so the modal reads as that button expanded.
//   • A surface where you CONFIGURE or READ wears a neutral —
//     `--app-btn-grey-strong` (Settings).
//
// The extraction commit deliberately changed no pill's colour; `Waitlist` and
// `Find a booking` were the two the rule left arguable (you book from the
// waitlist; you jump to a booking from search), and Patryk then decided both on
// their own merits: Waitlist wears the colour of the button that opens it, and
// Find a booking joined Settings on the neutral, because searching is a read.
// This atom exists so that judgement has one place to land instead of seven.
//
// v17.10.0: Waitlist's pill is now `BLOCK_BG.pending`, because the badge that
// opens it moved to the pending amber — the rule did the work, the pill just
// followed. Note what that means for anyone retuning this: the pill's colour is
// NOT an independent choice, so change the opener first.
//
// `background` is required and has no default on purpose: a default would be a
// silent seventh answer to the question above.
// v17.9.1 (audit P1): this renders an <h2>, not a <div>. Before it, the app
// contained ZERO headings — measured in the live DOM — so a screen-reader user
// had no document structure to navigate at all, and every modal announced itself
// as an unlabelled group. Because all seven titles come through here, one element
// change fixes all seven. `MODAL_TITLE_ATTR` is the anchor Overlay points its
// `aria-labelledby` at — an attribute rather than a shared id, because more than
// one modal CAN be mounted at once (see below); Overlay stamps a per-instance id
// on whatever it finds, so the two sides still cannot drift apart through a prop.
//
// It stays visually identical: the pill is the h2's own box, `margin: 0` kills
// the UA heading margin, and the size comes from T.title as before — a heading
// element is a semantic claim, not a typographic one.
// v17.9.1 review fix: this is a DATA ATTRIBUTE, not a fixed `id`. The original
// pinned a constant id on every title, on the stated grounds that "only one
// modal is ever mounted at a time" — which is false, and CLAUDE.md says so in
// as many words: sub-modals stay in the parent's render tree, so opening
// "Assign tables" from the booking form mounts TWO Overlays as siblings.
// Measured: two elements sharing `id="mgt-modal-title"`, and because
// `aria-labelledby` resolves through `getElementById` — document-wide, first
// match wins — BOTH dialogs announced "New booking", including the one actually
// in front and holding focus. Overlay assigns a unique id per instance instead.
export const MODAL_TITLE_ATTR = "data-mgt-modal-title";
// v18.4.0: marks a `Fld`'s wrapper, the box Overlay scrolls to the top of its
// body for a focused field, so the field's label comes with it.
export const FLD_ATTR = "data-mgt-fld";

// v18.2.0: FLAT. The pill carried `--shadow-btn` and the solid buttons' white
// rim (RIM_SOLID), i.e. exactly what a button wears, in a button's blue, above
// a form full of buttons — so "New booking" read as something to press (the
// design critique). A heading is not a control: the shadow and the rim are
// gone, and the colour stays, because it is information (it matches the
// button that opened the modal — see above). Patryk's call, for every modal
// at once, since all seven titles come through here.
export function ModalTitle({ background, marginBottom = 0, children }) {
  return (
    <div style={{ textAlign: "center", marginBottom }}>
      <h2 {...{ [MODAL_TITLE_ATTR]: "" }} style={{
        fontSize: T.title, fontWeight: FW.bold, color: "var(--text-on-accent)",
        display: "inline-block", padding: "8px 16px", borderRadius: R.pill,
        background, margin: 0
      }}>{children}</h2>
    </div>
  );
}

// ── CountBadge — a number on a control (v18.15.0) ───────────────────────────
// The WhatsApp button's unread count, moved here unchanged when the crash trail
// needed the same shape: one atom rather than a second inline copy. `float`
// pins it to the control's top-right corner, and the control must then be
// positioned (`position: relative`); without it, the count sits inline after
// the label. `background` is required, as ModalTitle's is: the fill says what
// the number counts (WhatsApp's unread red, a crash's danger), and each pair is
// registered in tests/contrast.test.js against `--text-on-accent`.
// `srText` follows the number for a screen reader only ("new crashes"), so a
// chip is named "Crashes 2 new crashes" rather than "Crashes2". Nothing at all
// for zero, or for anything that is not a positive number, once the last count
// has left. So a caller keeps it MOUNTED and passes 0, never a conditional
// mount, which would cut the exit (v18.19.0).
// `plus` adds a "+" (a count that stopped at its listener's limit: "50+").
// The 18px pill and its 5px side padding are the WhatsApp badge's own, kept to
// the pixel, hence the @canvas mark. Inline in App the same literal passed
// check:style unseen: the rule reads only the FIRST `padding:` on a line, and
// that line's first was the button's own, on the scale.
// `id` (v18.18.0) is for a control whose `aria-label` silences its contents, the
// inbox's Needs action: it points `aria-describedby` here, and only while the
// count shows, since at zero there is no element to point at.
export function CountBadge({ n, background, float = false, srText, plus = false, id }) {
  // v18.19.0 (the motion sweep): the count ARRIVES and LEAVES, where it used to
  // appear and vanish in a frame. A 0 to 1 is a signal (the connection dot eases
  // its colour for the same reason); the number changing while it shows stays
  // instant, since that is data being read. The pill is the child of the
  // presence wrapper and is null at zero, so the wrapper's own cache keeps the
  // LAST count on screen while it leaves (a wrapper between them would cache
  // itself and fold empty, BannerRows' v18.19.0 lesson).
  //   float   — a Presence on `mgt-badge-in/out` (scale from 0.6 and a fade, on
  //             --t-move), the corner position moved onto it, so the badge
  //             takes no room and nothing around it moves.
  //   inline  — a horizontal Reveal on `move`, as a span (it sits in a
  //             <button>), so the label beside it eases over as the pill's
  //             width comes and goes rather than jumping at the end of a fade.
  //             The gap is the pill's own margin, inside the fold. A leaving
  //             copy is inert, so a screen reader does not read the old count.
  const on = typeof n === "number" && n > 0;
  const pill = on ? (
    <span id={id} style={Object.assign({
      minWidth: 18, height: 18, padding: "0 5px",   /* @canvas */ borderRadius: R.pill,
      background, color: "var(--text-on-accent)", fontSize: T.small, fontWeight: FW.bold,
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      boxShadow: "var(--shadow-flat)", boxSizing: "border-box", flexShrink: 0,
    }, float ? null : { marginLeft: SP.snug })}>
      {n}{plus ? "+" : ""}{srText ? <span className="mgt-sr-only">{" " + srText}</span> : null}
    </span>
  ) : null;
  if (float) {
    return (
      <Presence show={on} tag="span" inClass="mgt-badge-in" outClass="mgt-badge-out"
        style={{ position: "absolute", top: "var(--badge-top, -6px)", right: -6, display: "inline-flex" }}>
        {pill}
      </Presence>
    );
  }
  return <Reveal horizontal tag="span" speed="move" show={on} inert={!on}>{pill}</Reveal>;
}

// ── InlineAlert — a notification-strip section, inside a modal (v17.15.0) ────
// The message a form shows when it refuses to save: "Text is required.", "No
// free table for that time", the walk-in capacity error. There were three
// copies, in ReminderEditor, BookingFormModal and WalkinForm, differing only in
// padding (8px 12px vs 10px 14px) and margin (12 vs 14) — and all three wore the
// one label shape DESIGN.md bans outright: a pale semantic fill PLUS a border in
// the matching hue PLUS bold text in a third shade of it, which encodes one
// signal three times and is the stock badge every framework ships.
//
// So it takes the shape the app already uses to report a fault: a notification
// strip section. Tinted pane, the section's mark in the tone colour, the message
// in the same tone. A fault now looks the same whether it fires on the main
// screen or inside a modal, which is the point — `AppBanners`' "Couldn't save"
// and a form's "Text is required" are the same kind of statement.
//
// It is a one-line section, with no separate title, on the strip's OWN
// precedent: with exactly one section live the strip drops the generic lid and
// takes that section's title rather than rendering a redundant sub-header. Here
// the message IS the section.
//
// ── Why the tone is --danger-text and not --status-offline ───────────────────
// The strip's danger sections use `tone: --status-offline`, and copying that
// verbatim was the obvious move. Measured first, per the rule that a colour
// token may only sit on a surface that flips with it — and --status-offline is
// #ff3b30 in BOTH themes while --danger-bg inverts:
//
//   --status-offline on --danger-bg   light 3.03:1   dark 4.31:1
//   --danger-text    on --danger-bg   light 7.09:1   dark 8.05:1
//
// 3.03:1 is below AA for body text, and a 42% swing between themes is exactly
// the light/dark inconsistency this version was asked to remove. --danger-text
// is the token that flips with the fill it sits on, so it is the one that can
// be trusted on it. `AppBanners` was corrected to match in the same commit —
// its two danger sections had been shipping the 3.03:1.
// ── v17.15.2: the four roles, named once ─────────────────────────────────────
// A semantic pane needs a tone AND a tint, and the pairing is the thing that
// goes wrong: `--status-offline` on `--danger-bg` looked entirely reasonable at
// three separate call sites and was below AA at all three, because one token
// flips with the theme and the other does not. Nothing in the repo can see a
// bad PAIRING — `check:style` reads literals, and the contrast registry's
// coverage guard matches token PREFIXES that these names miss.
//
// So a pane picks a ROLE and gets both halves, the move `CHIP_TONES` made for
// `OutlineChip` one release earlier and for the identical reason: two values
// that must agree are one decision, not two. Every pairing here is registered
// in `tests/contrast.test.js` and measured in both themes.
//
// `offline` is a role rather than a shade of warn because its fill is its own
// (`--app-offline-bg`, more saturated than the overlap wash) and the message
// is not a warning about the restaurant — it is a statement about this device.
export const ALERT_TONES = {
  danger:  { tone: "var(--danger-text)",      tint: "var(--danger-bg)" },
  warn:    { tone: "var(--warn-text)",        tint: "var(--warn-bg)" },
  success: { tone: "var(--success-text)",     tint: "var(--suggest-bg)" },
  offline: { tone: "var(--app-offline-text)", tint: "var(--app-offline-bg)" }
};

// Kept as its own export: `InlineAlert`'s default parameters read it, and a
// default is the one place a rename would fail silently rather than loudly.
export const ALERT_DANGER = ALERT_TONES.danger;

export function InlineAlert({ tone = ALERT_DANGER.tone, tint = ALERT_DANGER.tint, icon: Icon = AlertIcon, id, style, below, children }) {
  return (
    <div id={id} style={{
      // `alignItems: center` and the mark-to-text gap both mirror the strip's
      // own section header. The gap there is a module const of 9 that this file
      // cannot import without a cycle (NotificationStrip imports from atoms), so
      // it takes the nearest step on the shared scale — SP snaps DOWNWARD, and a
      // pixel between a modal alert and a strip section is not something anyone
      // can see, whereas an off-scale literal here is something check:style can.
      display: "flex", alignItems: "center", gap: SP.base,
      // v18.14.0 (correction 3): `below` is a full-width line under the mark and
      // the sentence, not under the sentence alone, so what it holds can run from
      // edge to edge of the pane.
      flexWrap: below ? "wrap" : undefined,
      padding: "10px 14px", borderRadius: R.card,
      background: tint,
      ...(style || {})
    }}>
      {/* `icon={null}` renders the message alone. The explicit guard is also
          what makes the reference visible to eslint here: this config does not
          count a JSX element reference as a use, so a component read ONLY as
          `<Icon />` reports as unused (`SectionMark` in NotificationStrip
          passes only because its own `if (!Icon)` happens to read it). */}
      {Icon ? (
        <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", color: tone, flexShrink: 0 }}>
          <Icon size={IC.control} />
        </span>
      ) : null}
      <span style={{ fontSize: T.body, fontWeight: FW.bold, color: tone, flex: 1, minWidth: 0 }}>{children}</span>
      {below ? <div style={{ flex: "1 1 100%", minWidth: 0 }}>{below}</div> : null}
    </div>
  );
}

// ── Form field (label + child control) ───────────────────────────────────────
// v17.10.2: the label is ASSOCIATED with its control. Before this, Fld rendered
// a real <label> and then rendered the control as its SIBLING — which names
// nothing: implicit association requires the control INSIDE the label, and
// there was no htmlFor/id pair. Measured live, every one of the app's ~20 form
// fields was unnamed to a screen reader while looking perfectly labelled.
//
// TWO shapes, because half of these fields are not a single control:
//
//   • children as a FUNCTION — called with a generated id, which the call site
//     puts on its control. The label then carries `htmlFor`, so the control has
//     a real accessible name. Use this shape whenever there IS one control.
//
//   • children as ELEMENTS — a stepper pair, a chip row, a list of times. There
//     is no single control to point at, so the wrapper becomes a `role="group"`
//     named by the label instead. `htmlFor` is deliberately NOT rendered on this
//     path: a `for` aimed at an id that is not in the tree is a DANGLING
//     reference, which is strictly worse than not trying — the same reasoning
//     Overlay uses when it resolves its own `aria-labelledby` from the DOM
//     rather than taking it as a prop.
//
// The `*` is `aria-hidden` — a screen reader announcing "star" is noise. The
// CONTROL says it instead, via `aria-required`, and the ATOM applies that
// (/code-review): the first version left it to the call site, which is a
// convention with nothing enforcing it — one of twenty call sites actually did
// it, and the next `<Fld req>` would have got a visible `*` that is hidden from
// assistive technology and no programmatic signal at all, i.e. a field that
// reads as OPTIONAL. On the function path the atom already hands the call site
// an id, so it hands it the required flag the same way.
export function Fld({ label, req, invalid, describedBy, style, children }) {
  const id = useId();
  const single = typeof children === "function";
  // v17.12.0: the second callback argument grew from "the required attrs" into
  // "the state attrs" — same channel, so a call site that already spreads it
  // gets validity for free and one that doesn't is unaffected.
  //
  // `aria-describedby` is emitted ONLY alongside `aria-invalid`, and both only
  // when the caller says the field is invalid — which in practice means an
  // error message is on screen. That ordering is deliberate: a describedby
  // pointing at an id that is not in the tree is a dangling reference, the
  // exact failure Overlay refuses when it resolves its own name from the DOM
  // rather than taking a prop. Better no description than a broken one.
  //
  // /code-review: the state attrs are built for BOTH shapes. They used to be
  // built only when `single`, so passing `invalid` to a composite field — a
  // stepper pair, a chip row — was silently ignored: no error, no lint warning,
  // no test, and a field that reports VALID to assistive technology while a red
  // banner sits above it. Nothing does that today, which is exactly why it had
  // to be fixed now rather than found later. On the group path they land on the
  // wrapper, which is the element carrying the role and the name; both
  // attributes are global, so a `group` may hold them. `aria-required` stays
  // single-only on purpose — it belongs on a control, not on a wrapper, and the
  // composite path already signals required with the `*` in its label.
  const stateAttrs = (function () {
    const a = {};
    if (req && single) a["aria-required"] = "true";
    if (invalid) {
      a["aria-invalid"] = "true";
      if (describedBy) a["aria-describedby"] = describedBy;
    }
    return Object.keys(a).length ? a : null;
  })();
  const attrs = single ? stateAttrs : null;
  return (
    <div
      {...{ [FLD_ATTR]: "" }}
      role={single ? undefined : "group"}
      aria-labelledby={single ? undefined : id + "-l"}
      {...(single ? null : stateAttrs)}
      style={{ display: "flex", flexDirection: "column", gap: 4, ...(style || {}) }}>
      <label
        id={id + "-l"}
        htmlFor={single ? id : undefined}
        style={{ fontSize: T.body, color: "var(--text-secondary)", fontWeight: FW.medium, letterSpacing: "0.01em" }}>
        {label}
        {req ? <span aria-hidden="true" style={{ color: "var(--text-required)" }}>*</span> : null}
      </label>
      {single ? children(id, attrs) : children}
    </div>
  );
}

// ── Card-like content section ─────────────────────────────────────────────────
export function Section({ style, children }) {
  return (
    <div style={{
      background: "var(--bg-soft)",
      border: "1px solid var(--border-soft)",
      borderRadius: R.card,
      padding: "14px",
      marginBottom: 14,
      boxShadow: "var(--shadow-soft)",
      ...(style || {})
    }}>
      {children}
    </div>
  );
}

// ── Collapsible disclosure section (card header + expandable body) ────────────
// v15.0.0: a Section whose title row is a tap-to-toggle disclosure. Used to keep
// long Settings lists (opening hours, tables) compact — collapsed by default
// (`defaultOpen`), with an optional one-line `summary` shown on the right while
// collapsed so the section stays scannable without expanding. The `subtitle` only
// shows when open, keeping the collapsed header a single line. Uncontrolled (owns
// its open state) — settings disclosures don't need the state lifted to a parent.
//
// v15.1.0: optional CONTROLLED mode — pass a boolean `open` + `onToggle` and the
// parent owns the state (the internal useState is ignored). Needed by ListView's
// "Completed & cancelled" disclosure, whose open state must live in BookingApp so
// the List keyboard model (↑/↓ over listDaySorted) can exclude hidden cards.
// Omitting `open` keeps the original uncontrolled behaviour (all Settings call
// sites unchanged).
//
// No `.mgt-hover-scale` on the header: it's a full-width row and the Settings
// modal card is overflow:hidden, so a 1.08 scale would clip at the card edge.
// The rotating chevron + pointer cursor carry the affordance instead.
export function Collapsible({ title, subtitle, summary, defaultOpen = false, open: openProp, onToggle, children, style }) {
  const [openState, setOpen] = useState(defaultOpen === true);
  const controlled = typeof openProp === "boolean";
  const open = controlled ? openProp : openState;
  return (
    <Section style={{ marginBottom: 18, ...(style || {}) }}>
      {/* v17.10.0: the header answers the pointer. It is a full-width row that
          holds a click target, which is exactly what `.mgt-ac-row` is for — the
          v17.9.1 rule that the 1.08 hover LIFT is for controls and a tint is for
          containers of controls (a lift here would also clip against the
          Settings card's overflow, which is what the note above already said).
          Every collapsible header gets it, List's "Completed & cancelled" fold
          and all ~15 Settings sections alike, so there is one kind of header.

          `--row-bg-hover` is `--bg-veil`, NOT the class default `--bg-ac-hover`:
          the header sits on Section's own `--bg-soft` fill, and an accent wash
          would recolour that rather than lighten it (the v17.9.1
          NotificationStrip finding — a class with a default is only
          half-configured until you check what the default means on your
          surface).

          The padding is what makes a tint read as a row rather than a hairline
          band; the matching negative margin is what keeps the RESTING layout
          identical, verified by measuring rather than by arithmetic — the gap
          between consecutive headers is 64.5px before and after.

          The width needs `calc(100% + 20px)` and it is worth knowing why, since
          the obvious two spellings both fail. `width:100%` with negative
          horizontal margins is OVER-CONSTRAINED, so the browser silently drops
          one side. Dropping `width` altogether looks safe — `display:flex` makes
          a block-level flex container, which normally fills its parent — but a
          <button> keeps its shrink-to-fit intrinsic sizing, so the header
          collapsed to its text and the chevron left the right edge (measured:
          213px instead of 337px). Explicit width + `border-box` means the CONTENT
          box is exactly the container width and the 10px bleed lands inside
          Section's 14px padding.

          And note there is NO inline `background` here any more. The header used
          to carry `background:"transparent"`, and an inline background beats a
          stylesheet `background-color` outright — so the hover rule matched, the
          element reported `:hover`, and the computed fill stayed
          `rgba(0,0,0,0)`. That is the exact trap this class's own comment in
          index.html warns about, walked into anyway; only measuring the computed
          style caught it. The resting fill comes through `--row-bg`, which is
          why the class takes it as a custom property in the first place. */}
      <button /* @no-lift .mgt-ac-row carries its own hover treatment via --row-bg */
        type="button"
        aria-expanded={open}
        title={typeof title === "string" ? "Show or hide the " + title + " section" : undefined}
        /* v18.4.0 (Patryk): `mgt-nopress`. The header is a button element, so the
           universal press dip shrank a row hundreds of px wide to 96% and its
           title slid inward and back on every tap ("the text looks sharp").
           The dip is for compact controls; a full-width row answers with the
           tint, as the notification strip's lid and AlertPanel's header do. */
        className="mgt-ac-row mgt-nopress"
        onClick={() => { if (controlled) { if (onToggle) onToggle(!open); } else { setOpen((o) => !o); } }}
        style={{
          "--row-bg": "transparent", "--row-bg-hover": "var(--bg-veil)",
          width: "calc(100% + 20px)", boxSizing: "border-box",
          display: "flex", alignItems: "center", justifyContent: "space-between",
          gap: 12, border: "none",
          padding: "6px 10px", margin: "-6px -10px", borderRadius: R.inset,
          cursor: "pointer", textAlign: "left", color: "inherit"
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>{title}</div>
          {/* v18.4.0: the subtitle and the count ease in and out with the body
              (one `Reveal` each, on the body's own clock). They mounted and
              unmounted with no transition, so the count vanished and the
              header jumped by the subtitle's line while the body was easing. */}
          {subtitle ? (
            <Reveal show={open}><div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", paddingTop: 2 }}>{subtitle}</div></Reveal>
          ) : null}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {summary ? (
            <Reveal horizontal show={!open}><span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)", whiteSpace: "nowrap" }}>{summary}</span></Reveal>
          ) : null}
          <span style={{
            fontSize: T.title, fontWeight: FW.bold, color: "var(--text-muted)", lineHeight: 1,
            display: "inline-block", transform: open ? "rotate(90deg)" : "rotate(0deg)",
            transition: "transform " + M.tap
          }}><ChevronRightIcon size={IC.control} /></span>
        </div>
      </button>
      {/* v15.8.0: body eases open/closed via Reveal (the Summary effect) — used
          by the ListView "Completed & cancelled" fold and every Settings section. */}
      <Reveal show={open}><div style={{ marginTop: 12 }}>{children}</div></Reveal>
    </Section>
  );
}

// ── Reveal — graceful height animation for show/hide content (v15.8.0) ────────
// Wraps in-flow content (banners, the Summary body) so it eases open/closed
// instead of snapping — the fix for the grid "jumping" when a notification
// appears/disappears. Pass `show` (boolean) + children; on show→false the
// content stays mounted, collapses (grid-template-rows 1fr→0fr + fade), then
// unmounts after the transition. The last truthy `children` is cached so the
// exit collapse still animates even when the source expression becomes null
// (e.g. the final reminder clears → reminderBanners → null).
//
// The `grid-template-rows: 0fr↔1fr` technique animates to natural height with
// NO magic max-height number (the reminders stack can be several rows tall).
// Needs iOS Safari 16+ — the app already relies on dvh/backdrop-filter, so
// that floor is safe. `overflow:hidden` on the inner track lets the row truly
// collapse to zero (incl. each child's own marginBottom).
// v16.1.1: optional `horizontal` — ease the occupied WIDTH (grid-template-columns
// 0fr↔1fr, inline-grid) instead of height. Used by the timeline start-time chip so
// the sibling booking-name span slides in lockstep with the chip instead of
// snapping when the chip appears/disappears. Default `false` = the original
// vertical behaviour, byte-for-byte for every existing caller.
// v17.15.0: both timeouts are DERIVED from the duration token, not typed. They
// were 320 and 300 against a 385ms transition, which happened to work; against
// the 520ms `--t-reveal` the unmount would have fired 220ms early and cut the
// collapse off halfway — the exit silently stops working, which is precisely
// the one-way-transition defect this version exists to remove. So the numbers
// follow the token, and the token is the only thing to change.
//
// The hold trails the transition slightly so the last frame is painted before
// the node goes, and it is also when it is safe to drop `overflow:hidden` and
// let a child's hover lift out of the box — the same moment, hence one number.
// `exitHold` lives in lib/constants.js beside the tokens it follows, so
// `useRevealRows` — which must outlast this same collapse — reads the same
// arithmetic instead of keeping its own copy (it kept 350, tuned for the old
// 385ms).
//
// ── `speed` (v17.15.0) ───────────────────────────────────────────────────────
// Which entry of the `M` scale this Reveal runs on. It exists because the
// --t-reveal token's own definition is "a DISCLOSURE opening or closing UNDER
// YOUR FINGER", and its list of examples ends with "the notification strip" —
// which contains TWO of these, only one of them under anybody's finger. The
// lid's body opening because you pressed the lid is the disclosure the token
// was written for. The PANE arriving because a booking has gone late, or
// because you pressed Next day, is not a disclosure at all; nobody pressed it.
// It is --t-move's own definition, "something arriving or leaving".
//
// Applied to both, the 520ms made the pane outlast the view's 240ms slide by
// more than double, so a date change slid horizontally for 240ms and then went
// on rising for another 280ms — one event, read as two.
//
// The duration and the hold MUST come from the same entry, which is why this
// takes a NAME and not a number: they are the two halves that were wrong in six
// places at the start of this version, and a caller able to pass one without the
// other is the same defect with a nicer spelling.
// `presentational` (17.15.0-wa-sandbox) — mark BOTH wrapper divs
// `role="presentation"` so they vanish from the accessibility tree.
//
// A `role="list"` must OWN its `role="listitem"` children, and this component
// puts two generic divs between them. Measured in the WA conversation list
// before this: 17 listitems, ZERO of them a direct child of the list, each
// three levels down — so the list announced its items as loose content and the
// count and position a list exists to give were both lost. Prod's ListView
// never hit it because it maps its cards straight into the list element; the
// moment a per-row Reveal sits in between, the relationship needs saying.
//
// Presentation is the right tool rather than `aria-owns`: these divs carry no
// focus and no ARIA of their own, which is exactly the condition under which
// the role is honoured, and it needs no ids to keep in step.
//
// `fade` (v19.2.0, Patryk) — horizontal only: what leaves fades out FIRST and its room
// closes after it, and what arrives gets its room while that closes and then fades in, so
// a pill is never cut through its letters, and a row where one replaces another keeps its
// length. In all --t-tap + --t-move + --t-tap, inside the default speed's hold, which is
// what it needs (tests/row-slots.test.js holds the sum). The room that opens starts half
// a tap ahead, because an opening waits two frames: behind, the row was shorter for a
// moment, and on a phone the pill of the next line hopped up into it and back.
//
// `inert` (v18.3.2, O3) — marks the outer wrapper `inert`, for a row that is
// LEAVING: it stays drawn for the length of its collapse, from the children
// cached here, and a card on its way out must not take a tap, a focus or a
// screen reader's attention. One attribute does all three, where the WA list's
// departing row needed `pointer-events`, a `tabIndex` and a click guard, and
// was still announced. A real boolean, for App's `anyModal` reason.
export function Reveal({ show, children, style, horizontal = false, end = false, speed = "reveal", presentational = false, inert = false, tag = "div", fade = false }) {
  // v18.19.0: `tag="span"` for a Reveal inside phrasing content (a <button>
  // holds no <div>): CountBadge's inline count. Both boxes take it; a
  // horizontal Reveal sets both boxes' `display`, so there the element changes
  // nothing else (a vertical one's inner box would be inline as a span).
  const Tag = tag;
  const last = useRef(null);
  if (children) last.current = children;
  const [mounted, setMounted] = useState(show === true);
  const [open, setOpen] = useState(show === true);
  // v15.8.0 cont.4: `revealed` lets the inner track go overflow:visible once OPEN and
  // settled, so a `.mgt-hover-scale` child (e.g. the List "Completed & cancelled"
  // finished cards) isn't clipped at rest. It stays hidden during the open/close
  // ease so the collapse still clips cleanly. (Timeout-driven — more robust across
  // browsers than transitionend on grid-template-rows.)
  const [revealed, setRevealed] = useState(show === true);
  // v18.3.2 (O3): both holds start on the FRAME their transition starts on
  // (`afterFrame`), not in this effect. Measured on DEV: after the List's last
  // card was deleted through its confirm, the first frame came ~380ms late, the
  // fold began there, and the row's prune, timed from an effect, cut it at 61px
  // of 108 (useRevealRows). A hold timed from an effect can only end a fold
  // early, so this unmount takes the frame too. And a change that lands while
  // the page is HIDDEN snaps to its end state: no frame runs there, so the hold
  // would wait and the transition play on wake, a change nobody watched
  // (v18.3.1's rule).
  useEffect(function () {
    if (show) {
      if (pageHidden()) { setOpen(true); setRevealed(true); return undefined; }
      // Double rAF: ensure the 0fr→1fr change lands in a separate frame from
      // the mount so the transition actually fires (a single frame can batch).
      // `revealed` waits from the frame that draws the open, a frame after r2.
      let r2 = 0;
      let stopHold = null;
      const r1 = requestAnimationFrame(function () {
        r2 = requestAnimationFrame(function () {
          setOpen(true);
          stopHold = afterFrame(function () { setRevealed(true); }, exitHold(speed));
        });
      });
      return function () { cancelAnimationFrame(r1); cancelAnimationFrame(r2); if (stopHold) stopHold(); };
    }
    // Nothing to fold, and no hold to run. A timeline block keeps closed slots for
    // its flags, so a day's load would otherwise start a timer per slot per block.
    if (!mounted) return undefined;
    setOpen(false);
    setRevealed(false);   // clip immediately so the collapse hides cleanly
    if (pageHidden()) { setMounted(false); return undefined; }
    return afterFrame(function () { setMounted(false); }, exitHold(speed));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `speed` is fixed per call site; re-running on it would restart a live transition
  }, [show]);
  // v18.14.0: mounted from the render that receives `show={true}`, the twin of
  // `isOpen` below. The effect used to do this, and its render runs in a later
  // task, so after a slow click the browser's overdue frames came first: both
  // rAFs fired, `mounted` and `open` landed in one commit, and the node was born
  // open with nothing to ease from. Measured at 998 × 507: the form's refusal
  // eased 2 times in 8 at 1× CPU and never at 4× or 6×, and the Summary's body
  // and the header's Follow group did the same. With the closed node in this
  // commit the rAFs can only run after it, and the frame between them computes
  // the style the ease starts from. The hidden page's snap comes along, because
  // a closed commit first could arm a transition that plays on wake.
  if (show && !mounted) {
    setMounted(true);
    if (pageHidden()) { setOpen(true); setRevealed(true); }
  }
  if (!mounted) return null;
  // A Reveal is a DISCLOSURE by default, so it takes M.reveal rather than the
  // M.shift a bare geometry change would get — see the --t-reveal note in
  // index.html for why those are different questions, and `speed` above for the
  // one caller for which they are not. The opacity rides along on the same
  // timing so the two land together.
  const ease = M[speed];
  // v18.3.3: closed from the render that receives `show={false}`, not from the
  // one after the effect's `setOpen(false)`. The fold has to start no later
  // than the frame the holds time from, and those holds (this one, and the
  // prune of a `useRevealRows` row around it) start after THIS commit. Read
  // from state, the fold began a render later, which a busy main thread
  // pushes frames later: measured headless at 4× CPU, a List card's fold began
  // ~55ms after its prune's clock and was cut with ~35ms of it left, and the
  // tablet cut one at 3px (v18.3.2). `isOpen` and `isRevealed` are what the
  // wrappers draw; the state still drives a re-open.
  const isOpen = show && open;
  const isRevealed = show && revealed;
  // v18.18.0: `end` holds a horizontal Reveal's content to its END edge, for one
  // whose START edge is the one that moves: a group right before the controls it
  // sits beside, which a right-anchored row holds still (the header's Follow and
  // zoom). It takes TWO alignments, because the fraction is applied twice. In a
  // flex row the outer box is a flex item, so its width resolves to a definite
  // f x W mid-fold, and the grid then sizes its `fr` track against THAT width,
  // f x f x W, at the box's start. Measured at 998 x 507, 117ms into the fold:
  // the box 28px wide, its track 4px. The inner track's `flex-end` puts the
  // content at the track's end, and the outer's `end` puts the track at the
  // box's end. With both, the zoom group's "+" held at x 415 in every frame,
  // folding and unfolding. With only the first it dipped 46px left and came
  // back (the gap peaks at W/4, f = 1/2); with neither it slid 132px right,
  // toward the switcher.
  // Neither stops content that CAN shrink from shrinking: the inner track is a
  // flex row, so as it narrows a child gives up whatever it can before the clip
  // hides anything. The zoom group's "· Whole day" is a Reveal of minimum width
  // 0, and gave up 68px, which moved "−" 69px with "+" still. So the header puts
  // the group in a `flexShrink: 0` box. Read every edge: the end you pin cannot
  // move, so it cannot show a squeeze.
  const track = horizontal
    ? { display: "inline-grid", gridTemplateColumns: isOpen ? "1fr" : "0fr", justifyContent: end ? "end" : undefined, transition: !fade ? "grid-template-columns " + ease + ", opacity " + ease
        : isOpen ? "grid-template-columns " + M.move + " calc(var(--t-tap) / 2), opacity " + M.tap + " var(--t-shift)"
        : "opacity " + M.tap + ", grid-template-columns " + M.move + " var(--t-tap)" }
    : { display: "grid", gridTemplateRows: isOpen ? "1fr" : "0fr", transition: "grid-template-rows " + ease + ", opacity " + ease };
  // v16.1.1: the horizontal inner track is a flex box (align-items:center) so the
  // revealed child is vertically centred without an inherited-font line-box strut
  // dropping it below its flex-row siblings (the timeline chip-vs-name misalign).
  const innerStyle = horizontal
    ? { overflow: isRevealed ? "visible" : "hidden", minWidth: 0, minHeight: 0, display: "flex", alignItems: "center", justifyContent: end ? "flex-end" : undefined }
    // NO `minHeight: 0` here, nor on any box that folds by `gridTemplateRows`
    // (v19.1.0, /code-review). While a grid item has one, iOS does not measure its
    // row again when the WIDTH changes, so an open Reveal kept the height its content
    // had before the phone was turned, the split dragged or the inbox sized: the
    // strip's "Book" was half cut off. Measured on iOS 27.3, iPhone and iPad; Chrome
    // has no such fault. A hidden box may fold to nothing without it.
    //
    // `minWidth: 0` IS load-bearing: the inner track is a GRID ITEM, whose default
    // `min-width: auto` resolves to its content's MIN-CONTENT width. Wrap
    // anything containing `white-space: nowrap` text (the WA conversation rows)
    // and the item refuses to shrink below the full unwrapped text, blowing out
    // of its track and killing the ellipsis. The horizontal branch above always
    // had it; the vertical branch only ever wrapped self-limiting content, so
    // the gap went unnoticed until v17.6.0-wa-sandbox put the conversation list
    // in a Reveal.
    //
    // RESTORED at the 17.15.0 sync, having been silently reverted by it: the
    // conflict in this file was resolved by taking prod's copy wholesale, and
    // `git checkout --theirs` discards the ENTIRE ours-side of a conflicted
    // file, including hunks that never conflicted. Prod's Reveal has never
    // needed this line, so nothing upstream would ever reintroduce it. Guarded
    // now by tests/wa-sandbox-integrity.test.js.
    : { overflow: isRevealed ? "visible" : "hidden", minWidth: 0 };
  return (
    <Tag role={presentational ? "presentation" : undefined} inert={inert === true} style={{ ...track, opacity: isOpen ? 1 : 0, ...(style || {}) }}>
      <Tag role={presentational ? "presentation" : undefined} style={innerStyle}>{children || last.current}</Tag>
    </Tag>
  );
}

// ── IconSwap — a control confirming itself in place (v18.19.0) ──────────────
// Two buttons say "done" by changing their mark: Copy becomes a check on a
// voucher's number, and Add to waitlist becomes On the waitlist on the WhatsApp
// draft card. The mark used to be swapped in a frame. Both now sit in ONE grid
// cell, always mounted, and cross-fade on `M.tap`: the old one fades and shrinks
// to 0.6 as the new one grows from it. Transform and opacity only, so under
// reduced motion it is the house's short fade. The marks are decoration (each
// control is named by its text or its aria-label), hence `aria-hidden`.
// TurnChevron's rule still stands for a disclosure: ONE mark that turns, never
// two swapped. This is for two different marks, which nothing can turn between.
export function IconSwap({ on, offIcon, onIcon }) {
  const cell = { gridArea: "1 / 1", display: "inline-flex", transition: "opacity " + M.tap + ", transform " + M.tap };
  return (
    <span aria-hidden="true" style={{ display: "inline-grid", placeItems: "center" }}>
      <span style={{ ...cell, opacity: on ? 0 : 1, transform: on ? "scale(.6)" : "none" }}>{offIcon}</span>
      <span style={{ ...cell, opacity: on ? 1 : 0, transform: on ? "none" : "scale(.6)" }}>{onIcon}</span>
    </span>
  );
}

// ── TurnChevron — a disclosure's mark (v18.14.0, correction 30) ──────────────
// One drawing that turns with its panel, on the notification strip's speed, where a
// ternary of two icons swapped in a frame. It points right and turns down; with
// `flip` it points down and turns up.
export function TurnChevron({ open, size = IC.control, flip = false }) {
  const Mark = flip ? ChevronDownIcon : ChevronRightIcon;
  return (
    <span aria-hidden="true" style={{ display: "inline-flex", transform: "rotate(" + (open ? (flip ? 180 : 90) : 0) + "deg)", transition: "transform " + M.move }}>
      <Mark size={size} />
    </span>
  );
}

// ── RowSlot — a horizontal Reveal in a row with a `gap` (v18.14.0, correction 29) ──
// A Reveal is a flex item even while it is closed, so the row's `gap` would arrive
// and go with it, at once. A slot takes that gap back with a negative margin and
// carries its own inside the ease, so at rest it sits exactly where a plain child
// did and closed it takes no room. `gap` is the row's. Its content keeps its width
// through the ease and is clipped, so a label never wraps on the way. Pass null
// while closed: Reveal keeps the last copy for the exit, and that copy is inert,
// because it has been answered and is only on its way out.
// `speed` is Reveal's, a name from `M` (v18.17.0: the inbox's select checkboxes
// open on the list's ROW_FOLD, the row's geometry rather than a disclosure). As
// the FIRST item of a row it works the same: the slot's own gap then sits in
// front of the row's padding while it opens, and the row's gap follows it.
// `fade` (v19.2.0) is Reveal's.
export function RowSlot({ show, gap, children, speed = "reveal", fade = false }) {
  return (
    <Reveal horizontal show={show} inert={!show} speed={speed} fade={fade} style={{ marginLeft: -gap }}>
      {children ? <span style={{ display: "inline-flex", alignItems: "center", flexShrink: 0, whiteSpace: "nowrap", paddingLeft: gap }}>{children}</span> : null}
    </Reveal>
  );
}

// ── AutoHeight — eases its height when its content changes (v15.8.0) ──────────
// For content-REPLACE cases (Settings tab swap, the ManualModal selection box,
// form sections) where there's no clean show/hide to drive a Reveal. A
// ResizeObserver measures the inner content and the wrapper transitions `height`
// to match. Because the Overlay card is auto-height, easing this inner height
// makes the whole modal card ease too — no card-height/scroll juggling needed.
// `overflow` is `visible` AT REST and `hidden` ONLY while the height transition runs
// (v15.8.0 cont.4 — supersedes cont.3's "always hidden"): clipping at rest cut off any
// `.mgt-hover-scale` lift inside (ReminderEditor edit sections, Settings bodies, the
// form/Manual/Walkin/Pref/Week bodies). Mirrors the SlideView pattern — the growth is
// still clipped + revealed by the eased height (no first-frame pop), but a settled
// AutoHeight no longer clips its children.
//
// v17.8.0: the easing is LINEAR, always — the `linear` opt-in prop is gone. It
// had been set on two call sites (the Week↔Month body and the reminder editor)
// and Patryk named the first of those as the one that felt right, which is the
// whole diagnosis: this component is never an object arriving, it is a box
// conforming to content that has already changed. There is no arrival to
// decelerate into, and ease-out's front-loading turned every modal resize into
// a lurch-then-crawl. See M.resize for the reasoning in full.

// ── clampRange (v17.10.0) ────────────────────────────────────────────────────
// The whole decision, as arithmetic.
//
// Both paths into an AutoHeight animation ask the same four questions, and both
// have now been got wrong once: v17.9.1 shipped the `watch` swap clamped and the
// observer unclamped, on the stated belief that the observer was already
// correct. Pulling the arithmetic out of the two effects is what lets it be
// pinned by a test (tests/auto-height.test.js) instead of by reading it.
//
//   from    where the box starts easing — its live height, pulled down to the
//           ceiling when it is already above it (that jump only removes scroll
//           range, which is why it is invisible)
//   to      where it eases to, likewise clamped
//   pending the TRUE height to retake once the visible part has run, or null
//           when nothing was clamped away
//   moves   is there anything to animate at all? false means the change is
//           entirely above the ceiling, i.e. off screen, and the box should
//           simply take the new height rather than clip the port to ease to it
//
// `cap == null` (no scroll port, or no height transition to drive the restore)
// disables all of it and gives back the plain measure this always was.
export function clampRange(live, next, cap) {
  const from = cap == null ? live : Math.min(live, cap);
  const to = cap == null ? next : Math.min(next, cap);
  return { from: from, to: to, pending: to === next ? null : next, moves: to !== from };
}

// ── The visible cap (v17.9.1) ────────────────────────────────────────────────
// Every height at or above the enclosing scroll port's own height LOOKS THE
// SAME: the port paints the same pixels either way and only the scroll range
// differs. So the visible half of a height change is the range [0, cap], and
// any part of an animation outside it is spent on something nobody can see.
// Returns null when the box has no scroll port to be clamped against.
function visibleCap(box) {
  const p = scrollPort(box);
  if (!p) return null;
  // v17.10.0: read the scroll offset BEFORE the probe. The cap is really "the
  // box height at which the box's bottom edge reaches the bottom of what is on
  // screen RIGHT NOW", and the port being scrolled by `st` pushes that down by
  // exactly `st`. v17.9.1 could assume zero because its only caller was a tab
  // swap, which resets the port's scroll in the click handler before the layout
  // effect runs; the observer path has no such guarantee, and without the term a
  // section collapsed after scrolling down would clamp BELOW the visible window
  // — shrinking the scroll range under the reader and yanking the page up.
  const st = p.scrollTop;
  // The port is ELASTIC — `flex: 1` inside a card that is `height: auto` under a
  // `maxHeight` — so its height RIGHT NOW understates what it could show: in a
  // short tab the card has shrunk to fit and the port with it, and reading it
  // there returns a cap equal to the current content, which clamps a GROW to
  // zero visible travel. So probe the real ceiling: ask for an absurd height and
  // read back what the port actually became. Transitions are suppressed across
  // the probe and the original height re-established before they are restored,
  // so nothing can start a transition from the probe value.
  //
  // Whatever ELSE lives in the port — siblings, its own padding — eats part of
  // the ceiling, and that is measured inside the probe too, not before it. This
  // runs from a layout effect, where the new content is already in the DOM and
  // the box is still `overflow: visible` at its old height: taller content
  // spills and lands in `scrollHeight`, so subtracting the box's height outside
  // the probe reports the CONTENT, not the siblings, and the cap comes out
  // negative on exactly the swap it exists for. At the probe height nothing
  // spills, so the remainder is the siblings and only the siblings.
  const PROBE = 100000;
  const t = box.style.transition, h0 = box.style.height;
  box.style.transition = "none";
  box.style.height = PROBE + "px";
  const max = p.clientHeight;
  const others = p.scrollHeight - PROBE;
  box.style.height = h0;
  void p.clientHeight;
  box.style.transition = t;
  const cap = max - others + st;
  return cap > 0 ? cap : null;
}

// Write a height with the transition suppressed, flushing a style recalc so the
// browser adopts it as the NEXT transition's start value. A React re-render
// cannot do this on its own: two style writes inside one task collapse into a
// single before/after pair, so the intermediate value never exists to start from.
function setHeightNow(box, px) {
  if (!box) return;
  const t = box.style.transition;
  box.style.transition = "none";
  box.style.height = px + "px";
  void box.offsetHeight;
  box.style.transition = t;
}

// Does `height` ACTUALLY transition on this element right now? (v17.9.1 review fix)
//
// The clamped-range animation above is only correct if something later restores
// the true height, and the only signal for that is `transitionend`. Under
// `prefers-reduced-motion` there is no such event to wait for: that rule
// rewrites `transition-property` to a list without `height` (`!important`), so
// the box never transitions, the event never fires, and the box would be
// stranded at the cap with `overflow: hidden` — measured: Settings' General tab
// pinned at 499px with 2226px of content and the port unable to scroll, i.e.
// most of that screen permanently unreachable. Two changes in one patch that
// were each fine alone. So: ask, and take the plain path when the answer is no.
//
// Note this is asked of the COMPUTED style, not of our own inline value — an
// `!important` rule elsewhere is exactly the case being detected.
function heightAnimates(box) {
  const cs = getComputedStyle(box);
  const props = cs.transitionProperty.split(",").map(function (s) { return s.trim(); });
  let i = props.indexOf("height");
  if (i < 0) i = props.indexOf("all");
  if (i < 0) return false;
  const durs = cs.transitionDuration.split(",").map(function (s) { return parseFloat(s) || 0; });
  if (!durs.length) return false;
  // A shorter duration list repeats over the property list (CSS value cycling).
  return durs[i % durs.length] > 0.02;
}

// How long a probed ceiling may be reused (/code-review fix). It mirrors
// `armSettle`'s window on purpose: one animation's length, so a cap can only
// ever be shared by fires belonging to the same content change.
const CAP_TTL = M.dur.shift + 120;

export function AutoHeight({ children, watch, style }) {
  const outer = useRef(null);
  const inner = useRef(null);
  const hRef = useRef(null);                    // last height COMMITTED to the box
  const cRef = useRef(null);                    // last CONTENT height seen
  const pendingRef = useRef(null);              // a real height to retake, invisibly
  const [h, setH] = useState(null);             // null = auto until first measure
  const [animating, setAnimating] = useState(false);
  const measureRef = useRef(null);
  const timerRef = useRef(null);
  const animRef = useRef(false);                // `animating`, readable mid-measure
  const capRef = useRef(null);                  // the visible ceiling for THIS run
  const capAtRef = useRef(0);                   // when it was last probed
  const toRef = useRef(null);                   // the height the box is easing TO

  // Settle: leave the clipped state and retake the true height. Reached by
  // `transitionend` normally, and by a timer when that event does not come —
  // which is not hypothetical (v17.9.1 review fix). `transitionend` does not
  // fire for a transition that never started, and it does not fire for one that
  // is CANCELLED — a second tab switch mid-animation cancels the first. Both
  // would leave `animating` true forever, which means `overflow: hidden` and,
  // with a pending height outstanding, a permanently clipped body. Idempotent,
  // so the two paths racing is harmless.
  function settle() {
    clearTimeout(timerRef.current);
    setAnimating(false);
    animRef.current = false;
    capRef.current = null;
    capAtRef.current = 0;                       // the next change re-probes
    const p = pendingRef.current;
    if (p == null) return;
    pendingRef.current = null;
    setHeightNow(outer.current, p);
    hRef.current = p;
    toRef.current = p;
    setH(p);
  }
  function armSettle() {
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(settle, M.dur.shift + 120);
  }
  useEffect(function () { return function () { clearTimeout(timerRef.current); }; }, []);
  useLayoutEffect(function () {
    const el = inner.current;
    if (!el || typeof ResizeObserver === "undefined") return undefined;
    function measure() {
      const box = outer.current;
      if (!box) return;
      const next = el.offsetHeight;
      const prev = cRef.current;
      // v17.9.1: compare against the last CONTENT height, not the last height
      // committed to the box — those stopped being the same thing once a `watch`
      // swap could commit a CLAMPED height. The observer fires a frame after the
      // swap, saw box 543 vs content 2226, called that a change and overwrote
      // the clamped target with the true one, undoing the whole animation.
      if (prev === next) return;
      cRef.current = next;
      // The first (null→number) measure adopts the height; it must not clip or
      // animate the rest state.
      if (prev == null) { hRef.current = next; toRef.current = next; setH(next); return; }

      // ── v17.10.0: the clamped range, on the OBSERVER path too ──────────────
      //
      // v17.9.1 added this to the `watch` swap and asserted that "callers that
      // only grow/shrink their own content are already served correctly by the
      // observer". That was wrong, and Settings → Layout is where it shows.
      // Opening `Combos` there, sampled per rAF (port 477px, card 552px under a
      // 739px max):
      //     0–166ms    card 552 → 739     the entire visible change
      //     166–866ms  card 739, box 535 → 2602, port CLIPPED
      // 165ms of travel inside an 864ms animation, and 700ms of it locking the
      // scroll port to animate pixels below the fold. That is the same defect
      // v17.9.1 diagnosed one level up, in the same component, for the same
      // reason — the range being animated is not the range anyone can see.
      //
      // The observer path is harder than the swap in one way: it fires EVERY
      // FRAME while the content is itself animating (a `Collapsible` opening is
      // a `Reveal` easing a grid track for 385ms), so a run has to survive being
      // re-measured ~23 times. It does, because the clamped target stops moving
      // as soon as the content passes the ceiling: the first fire starts the
      // transition, the rest only update the true height to restore afterwards.
      //
      // The 864ms also explains why the General tab "looks fine" and Layout does
      // not. General's content already overflows its port at rest, so the card
      // is pinned at its max and the whole height change is invisible — the
      // animation was equally wrong there, it just had nothing to spoil. Under
      // the clamp that case now takes the instant branch below and stops
      // clipping the port for 843ms after every toggle.
      // /code-review fix: the ceiling is probed at most ONCE per animation, not
      // once per frame. `visibleCap` writes `height: 100000px` and reads
      // `clientHeight` + `scrollHeight` back, i.e. two forced synchronous
      // layouts, and the no-movement branch below returns WITHOUT marking a run
      // — so `running` stayed false and every one of the ~23 observer fires
      // during a 385ms `Reveal` re-probed. That is ~46 forced layouts of a
      // 2700px modal subtree per Settings toggle, newly added by the commit
      // whose whole subject was making that toggle smoother. Settings → General
      // takes that branch on every fire, so it was the worst case.
      //
      // A timestamp rather than a flag, because the instant branch has no
      // natural end to reset on. The window is the animation's own length, so
      // the cap can only be reused by fires belonging to the same change; a
      // scroll or resize mid-animation makes it stale by at most one frame's
      // worth of clamp, which is invisible. `settle` zeroes it so the next real
      // change always measures fresh.
      const running = animRef.current;
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      if (!running && now - capAtRef.current > CAP_TTL) {
        capRef.current = heightAnimates(box) ? visibleCap(box) : null;
        capAtRef.current = now;
      }
      const cap = capRef.current;
      const live = running ? null : box.getBoundingClientRect().height;
      const r = clampRange(live == null ? next : live, next, cap);
      const to = r.to;
      pendingRef.current = r.pending;

      if (running) {
        // Mid-flight. `pendingRef` above already carries the new true height, so
        // the only thing left is whether the VISIBLE target moved — it does not
        // while the content is still growing past the ceiling, and re-setting
        // the same value would leave the transition alone anyway. Re-arm the
        // fallback timer, since this run may now outlast its original window.
        if (to !== toRef.current) { toRef.current = to; hRef.current = to; setH(to); armSettle(); }
        return;
      }

      const from = r.from;
      if (!r.moves) {
        // Nothing on screen would move. Take the true height outright rather
        // than clipping the port for a third of a second to animate a change
        // that is entirely below the fold.
        pendingRef.current = null;
        setHeightNow(box, next);
        hRef.current = next;
        toRef.current = next;
        setH(next);
        return;
      }
      if (from !== live) setHeightNow(box, from);
      hRef.current = from;
      toRef.current = to;
      animRef.current = true;
      setAnimating(true);
      armSettle();
      setH(to);
    }
    measureRef.current = measure;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return function () { ro.disconnect(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- attached once; armSettle reads only refs and setters, and listing it would rebuild the observer on every render
  }, []);
  // v17.9.1: `watch` — an identity to re-measure on, SYNCHRONOUSLY, before paint.
  //
  // ResizeObserver is one frame late by design: it fires after layout, so on a
  // whole-content SWAP (Settings' tab body, keyed on the tab id) the sequence was
  //   1. React commits the new tab's DOM
  //   2. the wrapper still has the OLD pinned height and, because `animating` is
  //      still false, `overflow: visible` — so the new content PAINTS IN FULL,
  //      overflowing the box
  //   3. only then does RO fire, clip to the old height, and transition
  // which reads as "the content appears, then the panel snaps and re-grows". The
  // Summary panel has no such artifact because `Reveal` animates a grid track
  // from 0 in the same commit — there is never an unclipped intermediate paint.
  //
  // A layout effect keyed on `watch` runs BEFORE the browser paints, so the clip
  // and the new height are committed in the same frame as the new content. The
  // height still transitions from the old value because that is what the element
  // was last painted at. Opt-in: callers that only grow/shrink their own content
  // are already served correctly by the observer.
  //
  // v17.9.1 — and it must animate only the range that is VISIBLE.
  //
  // The above fixed the first frame and the panel still read as "content
  // changes, long pause, window jumps". Sampled per rAF, Settings' General
  // (2226px) → Layout (321px) inside a 611px port:
  //     frame  0–21   card 774 (its 90dvh max), box 2226 → 572
  //     frame  22–24  card 774 → 720 → 638 → 556
  // The box eased perfectly the whole time. But the card is `height: auto`
  // clamped by `maxHeight`, so it cannot move until the box drops under the
  // port — 22 frames of nothing, then the entire 222px of visible travel
  // crammed into three. That IS the jump, and no curve or duration fixes it,
  // because 85% of the budget was being spent below the fold.
  //
  // So on a `watch` swap the animation is run over the CLAMPED range: jump
  // (invisibly) to `min(prev, cap)`, ease to `min(next, cap)`, then retake the
  // true height. Both jumps are unobservable by the definition of `cap` above —
  // they only restore scroll range. The card now eases across the full duration.
  //
  // A caller whose content never overflows its port is untouched: `prev` and
  // `next` are both ≤ cap, so `from`/`to` are `prev`/`next` and this is the
  // plain measure it always was (the Week/Month/Stats body, which is the
  // reference for how this is supposed to feel, takes that path).
  useLayoutEffect(function () {
    if (watch === undefined) return;
    const box = outer.current, el = inner.current;
    if (!box || !el || !measureRef.current) return;
    // The LIVE height, not hRef — an interrupted transition leaves the box
    // somewhere between the two, and that is where the next one starts.
    const live = hRef.current == null ? null : box.getBoundingClientRect().height;
    // Clamping is only safe while something restores the true height afterwards,
    // and that restore is driven by the transition. With no transition on
    // `height` (prefers-reduced-motion rewrites `transition-property`), take the
    // plain path — which is also the right behaviour there: instant.
    const cap = live == null || !heightAnimates(box) ? null : visibleCap(box);
    const next = el.offsetHeight;
    const r = clampRange(live, next, cap);
    const from = r.from, to = r.to;
    if (cap == null || !r.moves) {
      pendingRef.current = null;
      measureRef.current();
      return;
    }
    if (from !== live) setHeightNow(box, from);
    cRef.current = next;                        // the observer must not re-fire
    hRef.current = from;
    pendingRef.current = r.pending;
    // v17.10.0: the run bookkeeping the observer path reads. A late resize
    // inside the new tab (a font landing, an image sizing) must join THIS run
    // rather than start a second one on top of it.
    capRef.current = cap;
    capAtRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
    toRef.current = to;
    animRef.current = true;
    setAnimating(true);
    armSettle();
    setH(to);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the swap; armSettle reads only refs and setters, and listing it would probe the ceiling (two forced layouts) on every render
  }, [watch]);
  return (
    <div
      ref={outer}
      onTransitionEnd={function (e) {
        // `transitionend` BUBBLES, and AutoHeight nests — Settings' General tab
        // holds five of these inside the tab-body one, and every child's height
        // transition was ending the parent's. Harmless while the handler only
        // un-clipped early; not harmless once it also retakes the real height,
        // which snapped the whole grow animation to its end value in 3 frames.
        if (e.target !== e.currentTarget || e.propertyName !== "height") return;
        // The visible part has run; `settle` takes the real height back so the
        // port can scroll again. The box already fills it, so no pixels change.
        settle();
      }}
      style={{ height: h == null ? "auto" : h, overflow: animating ? "hidden" : "visible", transition: "height " + M.resize, ...(style || {}) }}
    >
      <div ref={inner}>{children}</div>
    </div>
  );
}

// ── SlideView — slide-in wrapper that only clips while animating (v15.8.0) ─────
// Wraps the main view (timeline/list). The parent keys it (`key={slideKey}`) so a
// nav/view change remounts it and replays the entrance. `dir` is the ENTRANCE
// CLASS, not a direction: the T/L/P switch passes mgt-view-in-left / -right and
// travels 28px sideways, and since v17.15.0 a DATE change passes mgt-view-fade
// and travels nowhere, because a date change also moves the notification strip
// and two axes at once is a diagonal (see the keyframe's note in index.html).
// `overflow:hidden` ONLY while the entrance runs (so the 28px translateX
// doesn't cause a transient scrollbar), then `visible` so card hover-lifts aren't
// clipped at rest (the v15.8.0-cont.3 regression fix).
// `fill` (v17.5.0): in the fixed-shell layout (Settings → "Lock navigation",
// and Split View) this wrapper sits inside a flex COLUMN and must pass a
// definite height through to its child instead of collapsing to content
// height. Off by default, so the normal document-flow layout is unchanged.
export function SlideView({ dir, fill = false, children }) {
  const [animating, setAnimating] = useState(true);
  return (
    <div
      className={animating ? dir : undefined}
      onAnimationEnd={function () { setAnimating(false); }}
      // v18.14.0 (H6): `clip`, not `hidden`. A `hidden` box is a scroll container,
      // so for the length of a date fade the Timeline's sticky ruler stuck to this
      // and dropped back into the page. `clip` clips the same and scrolls nothing.
      style={fill
        ? { overflow: animating ? "clip" : "visible", flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }
        : { overflow: animating ? "clip" : "visible" }}
    >
      {children}
    </div>
  );
}

// ── useFlip — animate list reorder (FLIP) (v15.8.0) ───────────────────────────
// Returns a ref for the list container; on `deps` change it measures each
// `[data-flip-id]` child's top, and for any that moved, plays a Web-Animations
// translateY(from→0) — so a re-sorted card eases to its new spot instead of
// jumping. WAAPI leaves no inline styles, so it never fights `.mgt-hover-scale`.
//
// v17.15.0: offsets are measured relative to the CONTAINER, not the viewport.
// The two agree only while nothing above the container ever changes height, and
// something does: the notification strip. It appears and collapses on its own
// schedule, moves the whole grid vertically, and does NOT change `assignSig` —
// so this effect does not run, and `prevTops` keeps viewport coordinates from
// before the shift. The next UNRELATED edit then compares new tops against that
// stale baseline and animates every block by the strip's height, including the
// ones that did not move.
//
// Measured live on the timeline before the fix: collapse the strip (blocks move
// 391px → 286px, zero WAAPI calls, baseline now stale), then add a booking —
// and all FIVE blocks played `translateY(-46px) → 0` over 385ms, four of them
// having stayed on exactly the same table. Together with the blocks' own
// `left`/`width` CSS transition, which a real reshuffle does fire, that reads
// as the whole grid sliding in diagonally from a corner.
//
// Container-relative is not a workaround, it is what this hook actually means:
// it exists to animate a card or a block moving to a different ROW, which is a
// movement WITHIN the container. A whole-container move is the page scrolling
// or reflowing around it, which is not this hook's business and which the
// browser has already drawn correctly.
// `isQuiet` (v17.6.0-wa-sandbox) — an optional PREDICATE that re-measures
// WITHOUT animating when it returns true. It is NOT superseded by v17.15.0's
// container-relative measurement above, and the two answer different faults:
// that one cancels a shift OF the container, which every child shares; this one
// covers a shift WITHIN it, where a sibling's own CSS height transition eases
// the rows below it upward between two passes. Nothing above the container
// moved, so container-relative offsets change exactly as much as viewport ones
// do — and the stored tops still describe a position the rows left long ago.
// The next pass measures that whole stale delta and replays a move the user has
// already watched. A caller that knows a given change was carried by something
// other than FLIP returns true for that pass, which resyncs the tops and
// animates nothing. The WA conversation list does, while a row collapses.
//
// A predicate rather than a boolean so it is evaluated HERE, inside the layout
// effect — the moment the question is actually asked. That also lets a caller
// answer it from refs without reading them during render.
//
// v18.3.0 (M1): `ref.seed(id, top)` — a ONE-SHOT starting point for one id's
// next pass, used for a timeline DROP. The recorded top of a dragged block is
// its row from before the drag began; the finger left it somewhere else, so a
// flip from the record rewound the block to its old row on the first frame
// after release and slid it down again (measured: released at top 416, drawn
// at 328 on the next frame, then 385ms back to 416). The drop seeds the
// release position instead, container-relative like every top here, so the
// block settles from under the finger.
// A seed lives ONE FRAME. React flushes a discrete event's commit, and with it
// this layout effect, inside the event, before any animation frame, so the
// drop's own pass reads it. A refused drop changes no assignment and runs no
// pass, and its seed must not survive to poison a later, unrelated reshuffle,
// so an unconsumed seed is dropped at the next frame. Under reduced motion a
// seed is consumed like any top, and nothing animates.
// Attached in an effect, never during render: writing to a ref in render is
// what the React-Compiler refs rule forbids.
//
// v18.3.2 (O4): `ref.rebase()` — re-measure every top as the baseline, now,
// without animating: `isQuiet`'s re-sync, on the caller's clock instead of on
// a pass. For items that something else is moving while a pass may land: the
// timeline's Unplaced row eases the table rows below it, and a second table
// change inside those 385ms was measured from where the rows had STARTED, so
// every block below jumped the distance the row had covered (43.9px in one
// frame on DEV). Re-based every frame while the row moves, a pass slides only
// what its own change moved. It measures as the pass does: container-relative,
// as drawn (a running flip's transform included).
export function useFlip(deps, isQuiet) {
  const ref = useRef(null);
  const prevTops = useRef(new Map());
  const seeds = useRef(new Map());
  useEffect(function () {
    ref.seed = function (id, top) {
      seeds.current.set(id, top);
      requestAnimationFrame(function () { seeds.current.delete(id); });
    };
    ref.rebase = function () {
      const container = ref.current;
      if (!container) return;
      const originTop = container.getBoundingClientRect().top;
      const next = new Map();
      container.querySelectorAll("[data-flip-id]").forEach(function (el) {
        next.set(el.getAttribute("data-flip-id"), el.getBoundingClientRect().top - originTop);
      });
      prevTops.current = next;
    };
  }, []);
  useLayoutEffect(function () {
    const container = ref.current;
    if (!container) return;
    const originTop = container.getBoundingClientRect().top;
    const quiet = typeof isQuiet === "function" && isQuiet() === true;
    // v17.1.0: WAAPI animations aren't touched by the CSS reduced-motion
    // kill-switch — honor both the OS setting and the per-device "Reduce
    // animations" toggle (data-motion, index.html) here in JS. Computed ONCE
    // per flip pass (/code-review fix #4 — it was inside the per-element loop).
    // v17.15.0: the expression moved to `reduceMotionOn` above, because the
    // notification strip's swap needs the same answer and two copies of this
    // is how one of them silently stops asking.
    const reduceMotion = reduceMotionOn();
    const next = new Map();
    container.querySelectorAll("[data-flip-id]").forEach(function (el) {
      const id = el.getAttribute("data-flip-id");
      // Relative to the container — see the note above. A shift applied to the
      // container itself cancels out of every child's offset.
      const top = el.getBoundingClientRect().top - originTop;
      next.set(id, top);
      const prev = seeds.current.has(id) ? seeds.current.get(id) : prevTops.current.get(id);
      if (!quiet && !reduceMotion && prev != null && prev !== top && typeof el.animate === "function") {
        const flight = el.animate(
          [{ transform: "translateY(" + (prev - top) + "px)" }, { transform: "translateY(0)" }],
          // WAAPI cannot read a CSS var — see the note on M.dur/M.easeOut.
          { duration: M.dur.shift, easing: M.easeOut }
        );
        // v19.2.0: on the node while it travels, so the stylesheet can make a see-through
        // card opaque for the trip (index.css, `[data-flying]`). A second move starts
        // while the first runs, so only the last one takes it off.
        el.setAttribute("data-flying", "");
        flight.onfinish = function () {
          const moving = el.getAnimations().some(function (a) { return a !== flight && a.id === "mgt-flip"; });
          if (!moving) el.removeAttribute("data-flying");
        };
        flight.id = "mgt-flip";
      }
    });
    prevTops.current = next;
    seeds.current.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller's trigger: a pass runs when its deps change and asks that render's isQuiet; each caller's predicate is new every render, and watching it would measure and animate on every render
  }, deps);
  return ref;
}

// ── Presence — generic enter/exit animation primitive (v15.8.0) ───────────────
// The shared "delayed-unmount so the exit can animate" pattern (also used by
// Reveal). On `show`→false the node stays mounted, swaps to `outClass`, and
// unmounts after `outMs`; the last truthy children are cached so the
// out-animation still has content if the source expression goes null. Drives
// the status toasts (float in/out) and the slide-in/out buttons.
//   Presence({ show, inClass, outClass, outMs, children, style, tag })
// `usePresenceLifecycle` is the bare state machine, reused by ModalPresence
// (which provides a context instead of rendering a wrapper element).
// v17.15.0: `EXIT_MS` (lib/constants.js) is how long a leaving node stays
// mounted so its `*-out` keyframe can finish. It is the default for all three
// primitives here — see the note at its definition for what each of the four
// hand-typed numbers it replaces was getting wrong.
// v18.3.0 (/review-animations): the hold now starts on the first FRAME that
// shows the exit (`afterFrame`, lib/after-frame.js), from an effect on
// `leaving`, which runs after the commit that swaps in the `-out` class. It
// started in the effect that SETS `leaving`, one render earlier, and after a tap
// that also changes a booking the page is busy between the two: measured, a
// status picked in the quick-status card ran its 240ms exit for 170ms and the
// card vanished at opacity 0.55–0.66, and the Plan popover the same at 0.55.
// The value was right since v17.15.0; the moment it was counted from was not.
// `skip` (ModalPresence's hand-off, below): this close unmounts at once, with
// no leaving phase at all.
// v19.1.0 (/code-review): a hold asks `wanted` before it unmounts. Its cleanup takes one
// more render to run, and a window opened again mid-exit costs more than what is left of
// the hold: overdue by then, it fired first and unmounted the new one. The modal stack
// still held it, so the page stayed inert under nothing (Escape then N, or a second tap
// on the inbox's close; the tablet has no Escape, only a reload).
function usePresenceLifecycle(show, outMs, skip) {
  const [render, setRender] = useState(show === true);
  const [leaving, setLeaving] = useState(false);
  const wanted = useRef(show);
  useEffect(function () {
    wanted.current = show;
    if (show) { setRender(true); setLeaving(false); return; }
    if (!render) return;                    // never shown → nothing to animate out
    if (skip) setRender(false);
    else setLeaving(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `render` and `skip` read as closure snapshots of the close
  }, [show]);
  useEffect(function () {
    if (!leaving) return undefined;
    return afterFrame(function () {
      if (wanted.current) return;
      setRender(false); setLeaving(false);
    }, outMs);
  }, [leaving, outMs]);
  return [render, leaving];
}

export function Presence({ show, inClass, outClass, outMs = EXIT_MS, children, style, tag = "div" }) {
  const last = useRef(null);
  if (children) last.current = children;
  const [render, leaving] = usePresenceLifecycle(show, outMs);
  if (!render) return null;
  const Tag = tag;
  return <Tag className={leaving ? outClass : inClass} style={style}>{children || last.current}</Tag>;
}

// Thin alias: a floating status toast = Presence with the toast keyframes.
// `style` lets the one-at-a-time slot pass `gridArea` so leaving + entering
// toasts overlap in the same grid cell (crossfade in place, never stack).
export function Toast({ show, children, style }) {
  return (
    <Presence show={show} inClass="mgt-toast-in" outClass="mgt-toast-out" style={style}>
      {children}
    </Presence>
  );
}

// ── ToastPill — the one toast surface (v17.8.0; an atom since v18.4.5) ────────
// The pane every toast is drawn on: `--bg-ac-menu`, a 1px border, and the
// semantic colour carried by a leading dot (`tone`). It lived in StatusToasts
// as a local helper until the refusal toast moved to a layer of its own
// (RefusalToast), which made it two callers of one surface. `busy` pulses the
// dot; `style` overrides the pane (a max width, the Undo pill's padding).
//
// v17.10.0: `--shadow-popover`, the token for a FLOATING surface — the same one
// QuickStatusPopup uses, which is what a toast is. It carries no white inset (a
// floating card is not a raised control) and it IS theme-split, so the depth
// deepens over a dark page the way the hand-written 0.18 never did.
//
// Worth noting how this one was found: the sweep that tokenised the other 17
// drop-shadow literals grepped for `boxShadow: "0 …`, and this literal sits
// behind a const, so the property-name pattern walked straight past it. Same
// shape as the v17.9.0 lesson about an HTML entity being invisible to a glyph
// scan — grep for the VALUE's shape, not for the property it ends up on.
const toastShadow="var(--shadow-popover)";
export function ToastPill({ tone, busy, style, children }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", gap: 8, textAlign: "left",
      background: "var(--bg-ac-menu)",
      border: "1px solid var(--border-card)",
      borderRadius: R.card,
      padding: "8px 14px",
      fontSize: T.body, fontWeight: FW.semi, color: "var(--text-primary)",
      boxShadow: toastShadow,
      ...style
    }}>
      <BusyMark tone={tone} gap={0} on={!!busy} />
      <span style={{ minWidth: 0 }}>{children}</span>
    </div>
  );
}

// ── BusyMark — the one sign that something is being waited for (v19.1.0) ─────
// A dot that breathes, before the words that say what is awaited ("Loading bookings…",
// "Saving…"): a toast, a line and a pressed button alike (Patryk). The WORDS carry the
// state, since Reduce animations stops the breath and leaves the dot. The loop is
// `.mgt-dot-pulse`; nothing in the app turns or sweeps.
//   tone — the dot's colour; the words' own unless a toast has one.
//   gap  — its space before the words; 0 in a row that has a `gap`.
//   slot — the size of the icon it stands in for, in a button that has one: the dot is
//          centred in that room, so the words do not move.
//   on   — false holds the dot still, for one that stays mounted.
const DOT = 8;
export function BusyMark({ tone = "currentColor", gap = SP.snug, slot, on = true }) {
  const dot = (
    <span
      aria-hidden="true"
      className="mgt-dot-pulse"
      style={{ display: "inline-block", width: DOT, height: DOT, borderRadius: R.pill, background: tone, flexShrink: 0, verticalAlign: "middle", marginRight: slot ? 0 : gap, animationPlayState: on ? "running" : "paused" }} />
  );
  return slot ? <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: slot, height: slot, flexShrink: 0 }}>{dot}</span> : dot;
}

// ── ModalPresence — exit animation for Overlay-based modals (v15.8.0) ──────────
// Wraps a modal mount (`<ModalPresence show={cond}>{cond?<Modal/>:null}</…>`).
// Keeps the modal mounted for `outMs` after close and exposes `{leaving}` via
// PresenceContext — `Overlay` (and ReminderEditor) read it to swap their scrim/
// card/sheet to the *-out keyframe before unmounting. No wrapper element is
// rendered, so the modal's own fixed/overlay positioning is untouched.
// v18.3.0 (/review-animations): `skipExit()` — call it in the handler that
// closes, BEFORE the close, and this one close unmounts at once instead of
// playing the exit. It is for a HAND-OFF: a popup closed by picking something
// whose result appears in the same moment (a status change and its wipe, a
// booking row and the form it opens, a split and its layout). The exit had
// nothing to say there and sat over the result: measured, the quick-status card
// was still 88%+ opaque over the block while the wipe swept its first 39%, and
// the Plan popover was 0.67 over the booking form after the form had reached
// 0.97. A dismiss (the scrim, Escape) still plays the exit. Both setStates land
// in the same event, so the render that closes already knows; a skip whose
// close never comes is cleared by the next render (ModalPresence).
export const PresenceContext = createContext({ leaving: false, skipExit: function () {} });
// v17.10.2: was `usePresence`, which collided with the Firebase device-presence
// hook in src/hooks/usePresence.js — two exported, importable functions of that
// name sharing nothing but a good word. Importing the wrong one gave a confusing
// RUNTIME failure, not a build error. This is the narrower, purely-local concern,
// so it takes the specific name, and it now pairs with its own provider.
export function useModalPresence() { return useContext(PresenceContext); }

// v19.0.0 (/security-review): true while a PIN device's lock covers the app
// (`UnderLock.jsx`, App's). App closes everything it draws with one `inert`; what
// is portalled to <body> stands outside that element, so it asks this and closes
// itself. `PopupShell` below is the one that does.
export const UnderLockContext = createContext(false);

// `handoff` (/code-review): the same hand-off for a close that comes from
// OUTSIDE the popup, where `skipExit()` cannot be reached. TimelineView's drag
// closes the quick-status card the moment it lifts the block, and the card's
// exit faded over that block with its scrim (measured: 250ms, ≥0.88 opaque for
// the first 120). The parent sets it with the close and clears it on reopening.
export function ModalPresence({ show, children, outMs = EXIT_MS, handoff = false }) {
  const last = useRef(null);
  if (children) last.current = children;
  // A skip only counts for the close it was asked for: while the surface is
  // still open (reopened, or a close that never came) it is cleared here.
  const [instant, setInstant] = useState(false);
  if (show && instant) setInstant(false);
  const skip = instant || handoff;
  const [render, leaving] = usePresenceLifecycle(show, outMs, skip);
  // v19.1.0: opened again before it had gone is a new opening, so it is a new instance.
  // The old one would hand on what it held: the table picker's picks for the last
  // booking, to the next.
  const [shown, setShown] = useState(show);
  const [turn, setTurn] = useState(0);
  if (shown !== show) { setShown(show); if (show && render) setTurn(turn + 1); }
  if (!render || (!show && skip)) return null;
  return (
    <PresenceContext.Provider key={turn} value={{ leaving: leaving && !show, skipExit: function () { setInstant(true); } }}>
      {children || last.current}
    </PresenceContext.Provider>
  );
}

// ── PopupShell — the one popup shell (v18.3.0, M3) ───────────────────────────
// The quick-status card, the split menu and the Plan table popover: a centred
// card on the `--tl-popup-scrim` at z=300, which is a POPUP and not a dialog
// (`Overlay` is the dialog). The three built it by hand, entered with the
// modal keyframes, and unmounted on close with no exit. Here it reads the
// wrapping `ModalPresence`'s `leaving`, like `Overlay`, and swaps to the exit
// keyframes (--ease-in); every mount site wraps its popup in `ModalPresence`.
// The exit is for a DISMISS (the scrim, Escape). A PICK hands off to its result
// (a wipe, a form, a split) and calls `skipExit()` first, so the popup is gone
// on the frame the result starts (/review-animations; see PresenceContext).
//
// A body portal, and that is load-bearing: the popups mount inside SlideView,
// whose transform (while a view slide runs or settles) turns a position:fixed
// scrim into a box relative to that ancestor, so on a wide timeline it centred
// on the scroller, not the screen. A body portal always centres on the viewport.
//
// A LEAVING popup is `pointer-events: none`, scrim and card. Measured (S1): a
// modal's leaving scrim swallows the next tap — a click 100ms after Escape
// landed on the booking form's fading scrim and did nothing. The quick-status
// card closes on the status path, tens of times a service, so a swallowed tap
// there would eat the tap after every status change. While it fades, a tap
// falls through to what is underneath, and it is `aria-hidden`.
//
// `data-popup` says one is open: `useFullCard` leaves the full-screen card where it is
// when the browser takes its own Escape or Back with a popup up (v19.1.0).
//
// The no-select trio is on the scrim for the reason QuickStatusPopup gave in
// v17.16.12: a hold opens this, the finger is still down, and the scrim is most
// of the screen. A scrim is never a copy target.
// v19.3.2: the keys inside a popup: the arrows, and Tab round and round, through its
// buttons. It hangs at the end of <body>, so a Tab past its last button left the page.
const POPUP_NEXT = { ArrowRight: "ArrowDown", ArrowLeft: "ArrowUp" };
function popupKey(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const key = e.key === "Tab" ? (e.shiftKey ? "ArrowUp" : "ArrowDown") : POPUP_NEXT[e.key] || e.key;
  const stops = Array.from(e.currentTarget.querySelectorAll("button:not([disabled])"));
  const to = nextMenuIndex(stops.indexOf(document.activeElement), key, stops.length);
  if (to === null) return;
  e.preventDefault();
  stops[to].focus();
}

export function PopupShell({ onScrimClick, cardRef, cardStyle, children }) {
  const { leaving } = useModalPresence();
  const underLock = useContext(UnderLockContext);
  const off = leaving ? "none" : undefined;
  return createPortal(
    <div
      onClick={onScrimClick}
      className={(leaving ? "mgt-scrim-out" : "mgt-scrim-in") + " mgt-larger"}
      data-popup={leaving ? undefined : ""}
      aria-hidden={leaving ? true : undefined}
      inert={underLock}
      style={{
        position: "fixed", inset: 0, zIndex: 300,
        display: "flex", alignItems: "center", justifyContent: "center",
        background: "var(--tl-popup-scrim)",
        WebkitUserSelect: "none", userSelect: "none", WebkitTouchCallout: "none",
        pointerEvents: off
      }}
    >
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={popupKey}
        className={leaving ? "mgt-card-out" : "mgt-card-in"}
        style={Object.assign({}, cardStyle, { pointerEvents: off })}
      >
        {children}
      </div>
    </div>,
    document.body
  );
}

// ── Party-size ring (v17.15.5) ───────────────────────────────────────────────
// The circled party size. It was `SIZE_RING`, a module const in
// `TimelineView.jsx` shared by `TimelineBlock` and `WaitGhost`; v17.15.5 gives
// it a third consumer — the List card, which printed "4 pax" — so it moves
// here rather than being imported across components. The rule the old site
// recorded holds and is why it is shared at all: the ghost is a DIMMED copy of
// the block, so anything the block specifies twice can drift out from under it.
//
// ── The rim is a PROP, and that is the whole subtlety ────────────────────────
// `--rim-solid-strong` is theme-invariant white at 0.55, and that number is a
// recorded MEASUREMENT, not a taste: white at `--blk-rule`'s 0.3 over the block
// fills is 1.43:1 confirmed and **1.21:1 pending** — not subtle, absent, so the
// ring did not render at all on the yellow blocks. 0.55 takes it to 1.82 /
// 1.38 / 2.78 seated / 2.97 cancelled. It still does not reach WCAG 1.4.11's
// 3:1 on the two amber fills and cannot — pure white over the pending yellow
// tops out at 1.98:1 — which is the amber exemption in `constants.js` hit one
// element further down, with the same two bad ways out: a dark ring clears 3:1
// and reads as DISABLED beside the white-inked name it encircles (tried and
// reverted at block level one commit after it shipped), and an opaque fill
// turns a count into a second status chip competing with the time.
//
// **That reasoning is about a SATURATED BLOCK FILL and does not travel.** On
// the List card's `--bg-card-strong` — alpha over the sheet, i.e. near white in
// light mode — a 0.55 white rim is close to invisible. So the block and the
// ghost pass nothing and keep their recorded value byte-for-byte, and the card
// passes `--chip-neutral-border`, which already exists as
// `color-mix(--text-secondary 50%)` and is DESIGN.md's own rule for an outline:
// the border is the ink at half strength, one decision rather than two.
// Copying the block's rim across would have been the "a quieter version of X
// dims X, it does not re-specify X" trap run in reverse.
//
// The DIGIT is `color: inherit`, so it takes `--text-on-accent` on a block and
// the card's own ink on a card without either caller stating it.
// The DEFAULT rim stays inside this declaration rather than becoming a
// parameter default, and that is deliberate: `tests/contrast.test.js`'s
// `ringAlpha()` finds `const SIZE_RING` and reads the white rule out of the
// declaration, so that it measures what SHIPS instead of a number retyped into
// a test. Moving the value onto the signature would have left the guard
// anchored on a declaration with no border in it — which it caught, by
// throwing rather than passing.
const SIZE_RING = {
  flexShrink: 0, boxSizing: "border-box",
  width: 18, height: 18, borderRadius: R.pill,
  border: "1px solid var(--rim-solid-strong)", background: "transparent",
  display: "flex", alignItems: "center", justifyContent: "center",
  fontSize: T.micro, fontWeight: FW.semi, lineHeight: 1,
  fontVariantNumeric: "tabular-nums", position: "relative"
};
// v19.3.0 (#10): the ring grows with its digits, to the size it has on a block at Larger text
// (`ringStyle`, lib/timeline-look.js), which says it again there for the block's own sum.
export const RING_W = 18, RING_W_LARGE = 22;
const RING_LARGE = { width: RING_W_LARGE, height: RING_W_LARGE };
export function SizeRing({ n, rim, style }) {
  const large = useLargeText();
  return (
    <span
      title={guestsLabel(n)}
      style={{
        ...SIZE_RING,
        ...(large ? RING_LARGE : null),
        ...(rim ? { border: "1px solid " + rim } : null),
        ...(style || {})
      }}
    >{n}</span>
  );
}

// ── Status badge (colour-coded by booking status) ────────────────────────────
// v17.15.5: it carries its MARK as well as its word.
//
// The fill was never the difference between this badge and a timeline block:
// both have read `BLOCK_BG` / `BLOCK_INK` since v17.8.0. The difference was
// that a block says a booking's status with `StatusIcon` and nothing else,
// while the card said it with a word and nothing else — so the two views named
// one attribute two ways, which is the whole defect v17.15.5 exists to close.
//
// **It keeps the WORD, and that is the decision.** Matching the block exactly
// would mean dropping to a bare glyph, and v17.11.0 put `StatusIcon` on the
// block *because* colour alone is not a status — a WCAG 1.4.1 failure three of
// that review's seven passes found independently. Running that argument
// backwards on the one surface which already had the text would be trading a
// real gain for a cosmetic one. So the block gained the card's meaning in
// v17.11.0, and here the card gains the block's mark: they meet, rather than
// one copying the other.
//
// The icon is `aria-hidden` (as every icon in Icons.jsx is) and the word is
// the badge's own text, so the accessible name is unchanged — "Seated", not
// "Seated Seated". `IC.control`, matching the block's rail and the status
// buttons in ListView's action row, which have carried these same marks since
// v17.10.0.
//
// ── v17.15.6: it is SCALED to its row, not just treated like it ─────────────
// v17.15.5 moved the List card's flag row from SOLID to TEXT under DESIGN.md's
// "match whatever sits next to you", and closed only half the loop: it settled
// what TREATMENT the neighbours wear and left this badge sized for the row it
// used to be in. Measured on the card, the header row ran name `T.title`/~24px,
// **this badge ~27px**, `SizeRing` 18px, the flags ~16px — so the one element
// with a fill was also the tallest thing in the row, taller even than the 17px
// name it follows.
//
// `T.body`→`T.small` and `4px 10px`→`2px 8px` puts the box at ~20: between the
// ring and the flags, where a status belongs among the facts about a booking.
//
// **What deliberately did NOT change, and why each one is load-bearing:**
//   · the FILL, `RIM_SOLID` and `--shadow-flat` — the status is not a flag. A
//     flag says what is UNUSUAL about a booking; this says what the booking IS,
//     and the fill is the shared vocabulary with `TimelineBlock`, whose own
//     `STATUS_LABEL` reads from the same place. Dropping it to TEXT would make
//     the card and the block name one attribute two ways again, which is the
//     defect v17.15.5 existed to close.
//   · `IC.control` — the flags beside it are `IC.control` too, so the MARKS
//     stay one size across the row and only the pill comes down. Taking the
//     icon to `IC.inline` would have shrunk the wrong half.
//
// ── SBADGE_W — the widest status badge (v18.2.0) ───────────────────────────
// "Completed" measures 97.8px in the app's font; "Seated" is 76. A column that
// holds any status reserves this, so whatever follows it lines up card to card.
// It was ListView's STATUS_COL; phase 75 moved it here, beside the badge it
// measures, for Find a booking's status column (phase 76). Re-measure if the
// badge's font, padding or icon changes.
export const SBADGE_W = 98;
export const SBADGE_W_LARGE = 108; // at Larger text (107.3, v19.3.0)

// ── textWidth — a string's width in a font, measured on a canvas ─────────────
// A canvas measures without layout, so a column can be sized in the render that
// draws it: nothing is painted at one width and corrected after. v18.2.0 phase
// 75: ONE copy, where Settings' tab bar and the List's name column each had
// their own, and Find a booking was about to be the third. `size` is a CSS
// length ("14px"), `family` a computed font-family. Cached per font and string;
// +1px, because a canvas and a laid-out run can disagree by a fraction, and a
// column 0.4px too narrow wraps its widest entry. 0 with no `document` (a test
// importing the file) or no 2D context: each caller picks its own fallback.
const textWidths = new Map();
let textCtx = null;
export function textWidth(label, weight, size, family) {
  const key = weight + "|" + size + "|" + family + "|" + label;
  const hit = textWidths.get(key);
  if (hit !== undefined) return hit;
  if (!textCtx) {
    if (typeof document === "undefined") return 0;
    textCtx = document.createElement("canvas").getContext("2d");
    if (!textCtx) return 0;
  }
  textCtx.font = weight + " " + size + " " + family;
  const w = Math.ceil(textCtx.measureText(label).width) + 1;
  textWidths.set(key, w);
  return w;
}

// The rule, for the next label that feels loud: TREATMENT and SCALE are two
// separate answers to "match your neighbours", and settling the first does not
// settle the second.
export function SBadge({ status }) {
  return (
    <span style={{
      fontSize: T.small, padding: "2px 8px", borderRadius: R.pill,
      background: BLOCK_BG[status] || BLOCK_BG.confirmed,
      color: BLOCK_INK[status] || BLOCK_INK.confirmed, border: RIM_SOLID,
      fontWeight: FW.semi, textTransform: "capitalize",
      display: "inline-flex", alignItems: "center", gap: SP.snug,
      boxShadow: "var(--shadow-flat)"
    }}>
      <StatusIcon status={status} size={IC.control} />{status}
    </span>
  );
}

// ── Table badge (id, indoor/outdoor coloured) ────────────────────────────────
// v18.2.0 phase 69: `missing` — the layout has no such table (`unplacedReason`
// says "missing"), so the pill must not look like a real one. It had the
// outdoor teal of any unknown id. Dashed, no fill, in the flags' secondary ink:
// dashes are this app's word for "not really there" (the Unplaced mark, a
// resetting table), and the name says it for anyone not seeing the border.
export function TBadge({ id, missing = false }) {
  if (missing) {
    return (
      <span role="img" aria-label={"Table " + id + ", not in the layout"} title={"Table " + id + " is not in the layout"} style={{
        fontSize: T.body, padding: "4px 10px", borderRadius: R.pill,
        background: "transparent", color: "var(--text-secondary)",
        border: "1px dashed var(--text-secondary)",
        fontWeight: FW.semi, display: "inline-block"
      }}>
        {id}
      </span>
    );
  }
  const indoor = isIn(id);
  const t = indoor ? TBL.ind : TBL.out;
  return (
    <span style={{
      fontSize: T.body, padding: "4px 10px", borderRadius: R.pill,
      background: t.bg, color: t.text,
      border: "1px solid " + t.border,
      fontWeight: FW.semi, display: "inline-block",
      boxShadow: "var(--shadow-btn)"
    }}>
      {id}
    </span>
  );
}

// ── PAUSED_FADE — a paused thing's TEXT (v18.2.0 phases 28 and 55) ───────────
// A paused reminder and a paused standing booking fade their words to this and
// carry an outline "Paused" tag (OutlineChip, neutral) beside the name — never
// the whole card, whose switch and buttons still work. ONE value, because the
// two lists sit one tab apart in Settings and were two different looks (the
// design critique's L-3).
export const PAUSED_FADE = 0.55;

// ── OutlineChip — the standalone count / disclosure chip (v17.15.0) ─────────
// DESIGN.md's OUTLINE treatment: no fill, a 2px border in the semantic hue,
// text in the same family. Customers' "3 visits" / "1 no-show", the booking
// form's Regular and No-show disclosures, the phone-autocomplete rows.
//
// It was the same component written twice — `chip()` in CustomersSettings and
// `chipBase` in BookingFormModal — one a <span>, the other a <button>, agreeing
// on 2px, the pill radius, the transparent fill and the bold text, and taking
// their colours from two unrelated token families: the BORDER from
// --suggest-border / --warn-border, the TEXT from --success-text / --warn-text.
// In light that renders a pale mint ring around dark forest text; in dark the
// two nearly converge. The chip looked like a different component depending on
// the theme, which is what was reported.
//
// So a tone here is ONE decision, not two: the border is the ink at half
// strength, derived with color-mix (see index.html). Pass `as="button"` for the
// clickable kind — a chip that is a disclosure is still the same chip, and
// DESIGN.md's note that clickable chips are "the documented exception" was
// about them keeping a FILL, which v17.8.0 already removed.
//
// ListView's flag row (`manual`, `locked`, `★`, `no-show ×N`, `N min late`,
// `€N deposit`) is deliberately NOT this either — and note it is no longer the
// SOLID row this comment used to cite. v17.15.5 took the fills off and made it
// icon-led plain TEXT, matching TimelineBlock's rail. It is not an outline chip
// because an outline chip is a chip that stands ALONE as a count or a
// disclosure; these are seven facts sharing one dense row, and seven rings in a
// line is the noise the fills were removed to escape. DESIGN.md's rule decides
// both cases the same way: match whatever sits next to you.
export const CHIP_TONES = {
  success: { border: "var(--chip-success-border)", text: "var(--success-text)" },
  warn:    { border: "var(--chip-warn-border)",    text: "var(--warn-text)" },
  danger:  { border: "var(--chip-danger-border)",  text: "var(--danger-text)" },
  neutral: { border: "var(--chip-neutral-border)", text: "var(--text-secondary)" }
};

// v18.5.0 (Patryk, 2026-10-09): a chip that is a BUTTON eases its tone.
// A pressed chip is the same chip in another tone (the activity log's filters,
// a tag), and the ring and the ink changed between two frames: the only
// transition a chip had was the hover lift's, which names neither. Reported on
// the tag chips, whose check mark snapped with them (TagChips.jsx); the log's
// filters are the same control, so the ease is here and not in one caller.
//
// `M.move` for the two colours, the Toggle's rule for its track: a state that
// stays lands on the slower clock, and with a tag's mark (a `Reveal` at
// `speed="move"`) as one event. The first four are .mgt-hover-scale / .mgt-press's
// own list RESTATED, because an inline `transition` replaces the class's and a
// list without them snaps the lift and the press dim (`segStyle`'s note above).
// `tests/motion.test.js` reads that list out of index.css and fails if the
// class animates a property this string does not name.
//
// Nothing changes for a button chip whose tone is fixed (the form's Regular and
// No-show disclosures, Settings' pinned countries, the WhatsApp module's four):
// the same four properties ease as before and the other two never change.
const CHIP_BUTTON_EASE = "transform " + M.tap + ", background-color " + M.tap + ", box-shadow " + M.tap + ", filter " + M.tap
  + ", border-color " + M.move + ", color " + M.move;

export function OutlineChip({ tone = "neutral", as = "span", size = "micro", style, children, ...rest }) {
  const c = CHIP_TONES[tone] || CHIP_TONES.neutral;
  const Tag = as;
  return (
    <Tag {...rest} style={{
      display: "inline-flex", alignItems: "center", gap: SP.tight,
      borderRadius: R.pill,
      padding: size === "micro" ? "2px 6px" : "2px 10px",
      fontSize: size === "micro" ? T.micro : T.small,
      fontWeight: FW.bold,
      background: "transparent",
      border: "2px solid " + c.border,
      color: c.text,
      flexShrink: 0,
      // A disabled chip is not offered as pressable: the hover lift and the
      // press dim already skip `:disabled`, and the cursor is inline, so it is
      // decided here. It keeps its full ink, because a disabled tag chip still
      // says what the guest has (Settings → Customers, for an account that may
      // not edit bookings).
      ...(as === "button" ? { cursor: rest.disabled ? "default" : "pointer", transition: CHIP_BUTTON_EASE } : null),
      // v18.14.0 (L1): a small chip that is a target is `H.chip` tall, not 21px. The
      // tag chips, the log's filters and the pinned countries each said so by hand;
      // the Regular and No-show disclosures, the last four, did not.
      ...(as === "button" && size === "small" ? { minHeight: H.chip } : null),
      ...(style || {})
    }}>{children}</Tag>
  );
}

// ── Generic small chip / inline tag ──────────────────────────────────────────
export function SmallTag({ label, style }) {
  return (
    <span style={{
      fontSize: T.small, padding: "2px 8px", borderRadius: R.pill,
      // v17.9.0: inline-FLEX, so a label can carry an icon beside its text
      // (ListView's preferred-tables tag). A text-only label renders the same.
      fontWeight: FW.semi, display: "inline-flex", alignItems: "center", gap: 4,
      ...(style || {})
    }}>
      {label}
    </span>
  );
}

// ── iOS-style toggle switch ───────────────────────────────────────────────────
// v17.15.4: it is a SWITCH, and it has a NAME. Until now it was a bare
// <button> whose entire content was two coloured divs, so every on/off control
// in the app announced as "button" — no name, no state, no way to tell one from
// the next. Twenty call sites, all of Settings among them.
//
// It survived v17.12.0 ("reachable and announced") and v17.13.0's gate for the
// reason DESIGN.md's accessibility section gives about the whole class: this
// defect is invisible unless you go looking with the right tool. Both passes
// swept the surfaces that hold BOOKINGS — the card, the block, the table, the
// form field — and an atom that draws a 48×26 pill is not where you look for a
// missing name. `tests/a11y.test.js` now asserts both halves.
//
// `role="switch"` + `aria-checked` rather than `aria-pressed`: a switch is a
// state that stays, a toggle button is an action you took. Every one of these
// writes a setting. It stays a <button> element, so all of `src/index.css`'s
// `button` rules (user-select, the press dip, the transform transition) still
// apply unchanged — and there is no `[role="switch"]` rule in the stylesheet
// for it to newly subscribe to. That was checked BEFORE the role went on, per
// the rule v17.12.0 learned by teleporting the floor-plan tables.
//
// `label` is REQUIRED and names what the switch CONTROLS, never its state —
// the state is `aria-checked`'s job, and a name that flips with the value
// ("Active" / "Inactive") makes one control read as two. It has no default: a
// default here would be a silent twenty-first answer to a question every call
// site has to answer for itself, which is `ModalTitle`'s `background` lesson.
//
// `description` (v18.18.0, Part 2) is its hover tooltip, the switch's `title`:
// what turning it on does, a verb first ("Show the Summary panel open when the
// app starts"). No default, for `label`'s reason; check:style Rule 14 fails a
// call site without one. It never states the switch's state — `aria-checked`
// says that, and a tooltip that read "On" would be wrong half the time.
export function Toggle({ on, onClick, label, description, disabled = false }) {
  return (
    <button
      onClick={onClick}
      // v18.0.0 session 7: a switch that is CONTROLLED by another one (Dark mode
      // under Automatic dark mode). The native attribute, not aria-disabled: it takes the
      // switch out of the tab order and out of the hover lift and press dip,
      // which already read `:not(:disabled)`. Dimmed like the steppers' disabled
      // arrows; the row beside it says why.
      disabled={disabled}
      role="switch"
      aria-checked={!!on}
      aria-label={label}
      title={description}
      className="mgt-hover-scale"
      style={{
        width: 48, height: 26,   /* @canvas */ borderRadius: R.pill,
        border: "1px solid var(--border-glass)",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.4 : 1,
        background: on ? "var(--toggle-on)" : "var(--toggle-off)",
        position: "relative", flexShrink: 0,
        boxShadow: "var(--shadow-well)",
        // v17.8.0 correction: M.move, not M.tap — and `transform` is in the list
        // because an INLINE transition beats .mgt-hover-scale's stylesheet one,
        // so omitting it left this button's hover lift with nothing to ease
        // (the same shorthand-collision class as the v17.8.0 hover/press fix).
        transition: "background-color " + M.move + ", transform " + M.tap + ", filter " + M.tap + ", opacity " + M.move
      }}
    >
      <div style={{
        position: "absolute",
        top: 3,
        left: on ? 24 : 3,
        width: 20, height: 20, borderRadius: R.pill,
        background: "var(--text-on-accent)",
        // v17.10.0: --shadow-flat, not --shadow-btn. The knob is white in BOTH
        // themes (--text-on-accent is declared once), so a white inset
        // highlight tuned for light and dimmed for dark would be wrong on it.
        boxShadow: "var(--shadow-flat)",
        // The knob crosses 21px. That is TRAVEL, not a control acknowledging a
        // tap, so it takes M.move — under M.tap it arrived before the eye could
        // follow it and the switch read as teleporting rather than sliding.
        transition: "left " + M.move
      }} />
    </button>
  );
}

// ── Keyboard keycap (for shortcuts cheatsheet) ───────────────────────────────
export function Kbd({ k }) {
  return (
    <span style={{
      display: "inline-block",
      padding: "2px 8px",
      borderRadius: 6,   /* @canvas */
      background: "var(--bg-kbd)",
      border: "1px solid var(--border-kbd)",
      fontFamily: "-apple-system, 'SF Mono', Menlo, monospace",
      fontSize: T.body,
      fontWeight: FW.semi,
      color: "var(--text-primary)",
      // v17.10.1: NOT --shadow-well. A drop PLUS a bottom inset is the physical
      // keycap look — the shading of a key you press, not a groove — and it is
      // the only one of its kind. Same category as this atom's monospace font:
      // a deliberate depiction, exempt from the scale rather than missing from it.
      boxShadow: "0 1px 2px rgba(0,0,0,0.06), inset 0 -1px 0 rgba(0,0,0,0.08)",   /* @shadow */
      minWidth: 22,
      textAlign: "center",
      boxSizing: "border-box",
      lineHeight: "16px"
    }}>
      {k}
    </span>
  );
}

// ── DateField (v18.0.0 session 7) ────────────────────────────────────────────
// A native <input type="date"> with its WEEKDAY inside the same pill: "Fri
// 11/09/2026". Patryk's call for the header's viewed date and the booking form's
// Date field — the two places staff read "which day is this" — and inside the
// field rather than beside it, so it reads as one date and adds no element to a
// crowded header row. The More popover already names its days.
//
// The pill is the WRAPPER; the input inside it is transparent and borderless.
// Three consequences, each load-bearing:
//   • `style` is the LOOK and lands on the wrapper — the header's date chrome or
//     mkInp, unchanged. `inputProps` carries the input's own attributes (its id,
//     its aria-label, Fld's state attrs), because those name the CONTROL.
//   • The keyboard ring moves to the pill. `.mgt-datefield` in index.css hides
//     the input's own ring and draws the global one on the wrapper through
//     `:has(input:focus-visible)` — pill-shaped and offset, like every other
//     control, rather than a rectangle inside the pill.
//   • The weekday has a FIXED slot. "Wed" is the widest name, measured at 2.06em
//     bold in the app's font against 1.15em for "Fri", so a width that followed
//     the text would nudge everything right of the header's pill by up to 13px
//     on every step through the week.
//
// A tap on the weekday or the padding opens the picker (`showPicker`, focus
// where a browser has none); a tap on the input keeps its native behaviour.
// `weekdayShort` is "" for exactly what the input refuses to display, so a blank
// date — Book Again opens with one — shows no weekday either.
//
// `description` (v18.18.0, Part 2) is the hover tooltip, on the pill AND the
// input: the pill's weekday and padding are the control too, and a tooltip is
// read from the element under the mouse. What the date is for, a verb first.
export function DateField({ value, onChange, style, inputProps, description }) {
  const inputRef = useRef(null);
  const wd = weekdayShort(value);
  // v18.0.0 session 8: read-only is read off `inputProps` rather than taken as
  // a prop of its own, so a caller marks the INPUT read-only once and the pill
  // around it follows. Without this the wrapper still opened the picker on a
  // click — a read-only field that silently shows a calendar is the "hidden
  // control that is present and useless" shape, one door along.
  const ro = !!(inputProps && inputProps.readOnly);
  function openPicker(e) {
    const el = inputRef.current;
    if (!el || e.target === el) return;
    try { el.showPicker(); } catch { el.focus(); }
  }
  return (
    <div
      className="mgt-hover-scale mgt-datefield"
      title={description}
      onClick={ro ? undefined : openPicker}
      style={Object.assign({ display: "flex", alignItems: "center", gap: SP.snug, cursor: ro ? "default" : "pointer" }, style)}
    >
      {wd ? <span style={{ minWidth: "2.2em", fontWeight: FW.bold, flexShrink: 0 }}>{wd}</span> : null}
      <input
        ref={inputRef}
        /* @no-lift the pill around it lifts as one control */
        type="date"
        value={value}
        onChange={onChange}
        title={description}
        {...inputProps}
        style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", color: "inherit", font: "inherit", padding: SP.none, margin: SP.none, boxShadow: "none" }}
      />
    </div>
  );
}

// ── SearchField (v18.0.0 session 11) ─────────────────────────────────────────
// A search pill that owns its clear button, instead of borrowing the
// platform's.
//
// ── The bug it exists to fix ────────────────────────────────────────────────
// An `<input type="search">` paints `::-webkit-search-cancel-button` at its
// right edge. Give that input `.mgt-hover-scale` and the hover lift scales the
// whole field about its CENTRE — so the ✕ moves outward as the cursor arrives.
// Measured live in the Activity log on a 530px field: the box grows from
// [53, 583] to [31.8, 604.2] on hover, and clicking cleared the field only
// 21px to the RIGHT of where the glyph is drawn at rest. The painted button and
// the live hit box do not overlap AT ALL — the gap is wider than the button —
// so it is never clickable where you can see it. You aim at the ✕, the field
// grows as you cross into it, and the click lands on the text instead.
//
// That is `index.css`'s own rule arriving by a new route:
//
//   THE HOVER LIFT IS FOR CONTROLS. THE TINT IS FOR CONTAINERS OF CONTROLS.
//
// It was written for the List card sliding its own Edit and Delete buttons out
// from under the cursor (measured there: −24px and +31px). A 530px input
// holding a clear button is the same fault at a smaller size — which is the
// point of writing the rule as a PROPORTION rather than as a pixel count.
//
// So the pill takes the tint (`.mgt-ac-row`) and the ✕ takes the lift. Three
// things follow from that split and each is load-bearing:
//
//   • The resting fill arrives as `--row-bg`, never as `background`. An inline
//     `background` beats a stylesheet `background-color` outright, so a pill
//     keeping mkInp's own fill would show no tint at all — silently.
//   • The ✕ is `CloseIcon`, not the OS glyph. `Icons.jsx`'s whole argument: a
//     platform mark is a different shape on the iPads, the Android tablet and
//     the Chrome tab, follows no `currentColor`, and — in Firefox — is not
//     drawn at all, which is a clear button that does not exist.
//   • It has a NAME. The native one announces as nothing; this is a real
//     <button> with an `aria-label`.
//
// `H.chip` is the documented size for a tiny inline control, and the vertical
// padding drops to `SP.snug` to absorb it — 6 + 28 + 6 + 2 = 42px, the height
// mkInp already produces, so a SearchField and a DateField still line up on one
// row. Sizing by what a mistake COSTS (the v17.9.0 rule) puts this well under
// the 44px floor: a mis-tap here costs retyping a word.
//
// `description` (v18.18.0, Part 2) is the field's hover tooltip: what the search
// looks through, a verb first ("Search guests by name, phone or tag"). The ✕
// carries its own.
export function SearchField({ value, onChange, onClear, placeholder, ariaLabel, description, style }) {
  const base = mkInp();
  const has = String(value == null ? "" : value).length > 0;
  // The ✕ unmounts the moment it does its job, so whatever had focus goes with
  // it (/code-review). Measured with a REAL mouse click — a programmatic
  // `.click()` reports the opposite, because it never focuses the button, which
  // is this repo's synthetic-press trap arriving for the third time: the button
  // takes focus on mousedown, `onClear` empties the value, `has` goes false,
  // the element is removed and `document.activeElement` becomes `<body>`. A
  // keyboard user clearing a search lost their place in the dialog entirely.
  //
  // The platform control this replaced left focus in the field, so this is a
  // regression the replacement had to pay back rather than a nicety.
  //
  // `.focus()` runs BEFORE React re-renders — a discrete event handler flushes
  // at its end — so the input is focused while the button still exists, and the
  // unmount that follows has nothing to take away.
  // A plain ref, not a forwarding callback. The first version took an optional
  // `inputRef` prop and merged it — which NO caller used, and which cost two
  // React-compiler warnings ("This value cannot be modified", "Cannot modify
  // local variables after render completes") for writing through a prop inside
  // a ref callback. `DateField` above owns its input's ref the same way; a
  // caller that ever needs the element can have the prop back then, with a
  // reason to justify the shape.
  const ownRef = useRef(null);
  return (
    <div
      className="mgt-ac-row mgt-searchfield"
      style={Object.assign({}, base, {
        background: undefined,
        "--row-bg": base.background,
        display: "flex", alignItems: "center", gap: SP.tight,
        padding: SP.snug + "px " + SP.base + "px " + SP.snug + "px " + SP.wide + "px",
      }, style)}
    >
      <input
        ref={ownRef}
        /* @no-lift the pill holds the clear button — lifting it moves that button; see this atom's header */
        type="search"
        value={value}
        onChange={onChange}
        aria-label={ariaLabel}
        title={description}
        placeholder={placeholder}
        style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", color: "inherit", font: "inherit", padding: SP.none, margin: SP.none, boxShadow: "none" }}
      />
      <Presence show={has} inClass="mgt-appear" outClass="mgt-ghost-out" style={{ display: "flex", flexShrink: 0 }}>{has ? (
        <button
          type="button"
          className="mgt-hover-scale"
          onClick={function () {
            onClear();
            if (ownRef.current) ownRef.current.focus();
          }}
          aria-label="Clear search"
          title="Empty the search box"
          style={{
            flexShrink: 0, display: "grid", placeItems: "center",
            width: H.chip, height: H.chip, padding: SP.none,
            border: "none", background: "transparent", color: S.muted,
            /* borderRadius is REQUIRED on a .mgt-hover-scale element — see index.css. */
            borderRadius: R.pill, boxShadow: "none", cursor: "pointer",
          }}
        ><CloseIcon size={IC.control} /></button>
      ) : null}</Presence>
    </div>
  );
}
