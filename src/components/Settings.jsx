// src/components/Settings.jsx
// The Settings modal shell — tab dispatcher (`SettingsContent`), tab bar
// (`TabBar`), General tab body (`GeneralTabContent`), and the cog/gear icon
// (`CogIcon`) used as the Settings trigger in TimelineView's legend row.
//
// Tabs: General · Reminders · Shortcuts. The Settings modal itself (the
// Overlay, the close button, the title bar) lives in App.jsx — this file
// only renders the body inside that modal.
//
// The Reminders and Shortcuts tab bodies are imported from sibling files so
// each feature has its own home: Reminders.jsx for the list/edit/toggle UI,
// Shortcuts.jsx for the keyboard cheatsheet.
//
// Phase B3 (v15-refactor): extracted from App.jsx and converted RC() → JSX.
// Phase B5: visible version label bumped 14.1 → 14.1.1 (file-split refactor
// complete; no behavioural change).
// Phase C1: visible version label bumped 14.1.1 → 14.1.2 (helper
// consolidation + Follow button label fix).
// Phase C2: visible version label bumped 14.1.2 → 14.1.3 (useWinW hook
// extracted; dead-import cleanup in App.jsx).
// Phase C3b.1 (v14.1.6): version label is no longer hardcoded here — it now
// arrives as the `appVersion` prop, sourced from __APP_SIGNATURE__.version
// in App.jsx (single source of truth). Future bumps require only the
// __APP_SIGNATURE__ edit in App.jsx; this file no longer needs touching
// for version changes.

import { useState, useEffect, useLayoutEffect, useRef, useCallback, useId } from "react";
import { createPortal } from "react-dom";
import { RemindersTabContent } from "./Reminders";
import { ShortcutsContent } from "./Shortcuts";
import { LayoutTabContent } from "./LayoutSettings";
import { CustomersTabContent } from "./CustomersSettings";
import { VouchersTabContent } from "./VouchersSettings";
import { FoldRows } from "./FoldRows";
import { Toggle, Section, Collapsible, AutoHeight, Reveal, OutlineChip, InlineAlert, ALERT_TONES, mkBtn, mkInp, mkStep, useOverlayScroll, SEG_TRACK, segStyle, mkDangerBtn, mkRemoveX, PAUSED_FADE, textWidth, CountBadge, BusyMark } from "./atoms";
import { connectionLines } from "../lib/wa-coexist";
import { useIntegrationStatus } from "../hooks/useIntegrationStatus";
import { useWaUsage } from "../hooks/useWaUsage";
import { FREE_TIER_MONTHLY, costLabel, monthName } from "../lib/wa-usage";
import { BTN, R, M, T, FW, H, IC, SP, APP_NAME } from "../lib/constants";
// v18.2.0: how TabBar lays its tabs out.
import { tabColumns } from "../lib/tab-rows";
import { CountryPicker } from "./CountryPicker";
import { TimeZonePicker } from "./TimeZonePicker";
import { countryByIso, flagOf, dialLabel, MAX_PINNED } from "../lib/phone-countries";
// v18.0.0 phase 2 /code-review: the seed itself, not a hand-typed copy of it.
import { DEFAULT_GENERAL_SETTINGS } from "../hooks/useGeneralSettings";

// v16.3.0: weekday labels for the Standing-bookings rule rows (UTC getUTCDay
// order) — since v18.0.0 session 7's /code-review, lib/day.js's WEEKDAY_SHORT,
// which this line used to copy byte for byte.
import { WEEKDAY_SHORT as RULE_WD, todayStr, clockTime } from "../lib/day";
import { guestsLabel, countLabel } from "../lib/booking-logic";

// v18.2.0 phase 51: a standing-booking row's switch + Delete RESERVE their
// armed width, as the waitlist panel's Book + Remove do (its ACTIONS_W says
// why): the switch (48) + 8 + "Confirm — delete" with its trash mark (145.5;
// 125.5 before phase 62 gave it the mark) = 201.5, measured at T.body on the
// Mac, rounded up. Re-measure if the label, the mark, T.body or the button's
// padding changes.
const RULE_ACTIONS_W = 202;

// v18.2.0 phase 63: a duration tier's remove slot reserves its ARMED width —
// "Confirm — remove" with its trash mark at T.body and 10px padding, 152.1
// measured on the Mac (San Francisco), rounded up — so the row wraps alike at
// rest and armed. Re-measure if the label, the mark, T.body or the padding
// change.
const TIER_ARMED_W = 153;

// ── SETTINGS_TABS — the ONE tab list (v16.0.0 follow-up) ────────────────────
// v17.1.0: the list (and CogIcon) moved to SettingsChrome.jsx so App/ViewTools
// can import them WITHOUT pulling this whole (now lazy-loaded) module into the
// startup chunk. Re-exported here for back-compat; still exactly ONE list.
import { SETTINGS_TABS, visibleTabs } from "./SettingsChrome";
import { AdminTabContent } from "./AdminSettings";
import { hourLabel } from "../lib/time-grid";
import { canVibrate } from "../lib/haptics";
import { DRAG_HOLDS } from "../lib/drag-hold";
import { splitExceptions, rangeLabel, specialHoursLabel } from "../lib/special-days";
import { waAutoReplyOn, AUTO_ACK_TEXT } from "../lib/whatsapp";
import { markArmed, armSettled } from "../lib/arm-guard";
import { keyHint } from "../lib/shortcuts";
import { FIT_ROW_MIN } from "../lib/row-fit";
import { newCrashesWord } from "../lib/crash-report";
import { setDescriber } from "../lib/settings-undo";
import { describeStep } from "../lib/settings-undo-labels";
import { CloseIcon, DownloadIcon, TrashIcon } from "./Icons";
export { SETTINGS_TABS, CogIcon } from "./SettingsChrome";

// v19.1.0: the Undo pill's sentences come with this chunk (lib/settings-undo.js).
setDescriber(describeStep);

// ── Tab bar — pill-shaped tabs with active tab lifted in white ──────────────
// Reusable enough for future modals to import; lives here for now because
// only the Settings modal uses it. If a second consumer appears later, this
// could move to atoms.jsx painlessly.
//
// v18.2.0 (the design critique, S1): EVERY tab in view. The bar used to be a
// one-row horizontal scroller with its scrollbar hidden, and nine tabs need
// ~700px, so on the 1280px tablet's 530px bar App, Shortcuts and Admin sat out
// of sight, on a phone five of the nine did, nothing said there were more, and
// choosing one with ←/→ left it scrolled away (scrollLeft stayed 0). Now the
// card is 800px on a tablet (SETTINGS_CARD_W), which takes the nine on one row,
// and where one row does not fit — a phone, a narrow window, a wider system
// font — the tabs become a balanced grid (`tabColumns`, lib/tab-rows.js): 3 × 3
// on a phone, Patryk's choice.
//
// The question is MEASURED, from the labels' own widths in the platform's font
// (canvas text metrics, the ListView name column's method), not a breakpoint,
// and not by watching the row wrap — a grid cannot say whether a row would fit.
//
// A grid is a rounded rectangle of rounded-rectangle tabs: R.card around
// R.inset with the bar's 4px padding between, so the corners stay concentric
// (10 + 4 = 14). Pills stacked in rows inside one pill read as a stadium with
// the corner tabs poking at its curve.
const TAB_GAP = 4;
const TAB_ROW_PAD = 12;     // a tab's side padding in the natural row
const TAB_CELL_PAD = 6;     // the same in a grid cell, where the cell sets the width
// The labels' widths come from `textWidth` (atoms.jsx): this bar's own
// measure until v18.2.0 phase 75 made it the app's one.
// v18.15.0: `alerts` is a count per tab id (the Admin tab's new crashes), drawn
// on the tab's corner as `CountBadge`. Absolutely placed, so the measured label
// widths above still decide the bar's shape.
export function TabBar({ tabs, current, onSelect, alerts }) {
  const barRef = useRef(null);
  const [cols, setCols] = useState(0);   // 0 = one natural row
  // The labels as one string, so the effect re-measures when the SET of tabs
  // changes (a module or a capability toggled) and not on every render.
  const labelKey = tabs.map(function (t) { return t.label; }).join("\n");
  // Layout effect, so the first paint already has the right shape; the
  // observer answers a resize.
  useLayoutEffect(function () {
    const bar = barRef.current;
    if (!bar) return undefined;
    const labels = labelKey.split("\n");
    function measure() {
      const b = bar.firstElementChild;
      if (!b) return;
      const cs = getComputedStyle(b);
      const semi = labels.map(function (l) { return textWidth(l, FW.semi, cs.fontSize, cs.fontFamily); });
      const bold = labels.map(function (l) { return textWidth(l, FW.bold, cs.fontSize, cs.fontFamily); });
      const next = tabColumns(semi, bold, bar.clientWidth - 2 * TAB_GAP, TAB_GAP, 2 * TAB_ROW_PAD, 2 * TAB_CELL_PAD);
      setCols(function (prev) { return prev === next ? prev : next; });
    }
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(bar);
    return function () { ro.disconnect(); };
  }, [labelKey]);
  const grid = cols > 0;
  return (
    <div ref={barRef} style={Object.assign({
      gap: TAB_GAP, padding: TAB_GAP,
      borderRadius: grid ? R.card : R.pill,
      background: "var(--bg-tabbar)",
      border: "1px solid var(--border-soft)"
    }, grid
      ? { display: "grid", gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))" }
      // `wrap` on the one-row branch is a safety net, not a layout: should
      // the canvas and the page ever disagree by a pixel, a tab wraps into
      // view instead of overflowing the bar.
      : { display: "flex", flexWrap: "wrap" })}>
      {tabs.map((t) => {
        const active = t.id === current;
        return (
          <button
            key={t.id}
            className="mgt-hover-scale"
            title={"Show the " + t.label + " settings" + keyHint("settingsTabs")}
            onClick={() => onSelect(t.id)}
            // v18.2.0 (the design critique, S3): which tab is showing, said —
            // not only lifted. `aria-pressed`, as the view switcher's buttons.
            aria-pressed={active}
            // v18.2.0: the segment's look is `segStyle` (atoms.jsx), shared
            // with the main view switcher — the SAME values this button carried
            // inline, moved rather than changed. What stays here is what is
            // TabBar's own: it stretches, it never wraps its label, and it
            // takes the grid's shape with the bar.
            style={{
              ...segStyle(active),
              whiteSpace: "nowrap",
              padding: "8px " + (grid ? TAB_CELL_PAD : TAB_ROW_PAD) + "px",
              borderRadius: grid ? R.inset : R.pill,
              position: "relative",
              ...(grid ? null : { flex: "1 0 0%" })
            }}
          >
            {t.label}
            {/* v18.19.0: mounted on every tab with 0 for none, never mounted
                on the alert, so the count leaves as it arrived (CountBadge). */}
            <CountBadge n={alerts && alerts[t.id] ? alerts[t.id].n : 0} plus={!!(alerts && alerts[t.id] && alerts[t.id].plus)} float background="var(--app-danger-solid)" srText={alerts && alerts[t.id] ? alerts[t.id].srText : undefined} />
          </button>
        );
      })}
    </div>
  );
}

// ── General tab — dark-mode · per-weekday hours · shifts · optimizer · version ──
// The version string arrives as a prop from App.jsx (sourced from
// __APP_SIGNATURE__.version). v15.0.0: opening hours are PER-WEEKDAY — they arrive
// as `weekHours` (keys 0–6) with onSaveDayHours(weekdayKey, patch) / onSaveAllDays
// writers, edited via the DayHoursRow list below. `weekRange` ({minOpen,maxClose})
// bounds the single global shift split + optimizer cutoff steppers.

// Whole-hour stepper — still used for the Afternoon/Evening split + the optimizer
// cutoff (both single global hours). Fully controlled by props (the Firebase echo
// re-renders it); disabled at the bounds so an invalid value can't be set.
// v17.8.0: one stepper definition for the app — see mkStep in atoms.jsx.
const HOUR_STEP_BTN = mkStep(H.chrome);
// `fmt` (v15.0.0): optional value→label formatter. Defaults to the modulo-24
// clock label; the optimizer cutoff passes its own so it can show "24:00" (the
// full-day endpoint) distinctly from "00:00".
//
// v18.2.0 phase 56 (round 3's A-1): its buttons are named for what they step —
// "Decrease Daily cutoff" — where they announced "−" and "+". `label` is the
// visible heading above them and already required; `who` prefixes the row's
// identity where the stepper repeats (the duration tiers: "Tier 2: stay for"),
// LayoutSettings' `bandName(b, i) + ": …"` shape.
//
// `description` (v18.18.0, Part 2): both buttons' hover tooltip, "Decrease …" and
// "Increase …" of it — what is stepped and by how much, said more fully than the
// heading. MiniStepper below takes it the same way.
function HourStepper({ label, who, value, onDec, onInc, disableDec, disableInc, fmt, description }) {
  const display = fmt ? fmt(value) : hourLabel(value);
  const name = (who ? who + ": " : "") + label;
  return (
    <div>
      <div style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)", marginBottom: 6 }}>{label}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <button
          onClick={onDec} disabled={disableDec}
          className={disableDec ? undefined : "mgt-hover-scale"}
          aria-label={"Decrease " + name}
          title={description ? "Decrease " + description : undefined}
          style={{ ...HOUR_STEP_BTN, opacity: disableDec ? 0.4 : 1, cursor: disableDec ? "not-allowed" : "pointer" }}
        >
          −
        </button>
        <span style={{ minWidth: 58, textAlign: "center", fontSize: T.lead, fontWeight: FW.bold, color: "var(--text-primary)" }}>
          {display}
        </span>
        <button
          onClick={onInc} disabled={disableInc}
          className={disableInc ? undefined : "mgt-hover-scale"}
          aria-label={"Increase " + name}
          title={description ? "Increase " + description : undefined}
          style={{ ...HOUR_STEP_BTN, opacity: disableInc ? 0.4 : 1, cursor: disableInc ? "not-allowed" : "pointer" }}
        >
          +
        </button>
      </div>
    </div>
  );
}

// v17.0.0: blur-commit text field for the Restaurant section (settings/general).
// Local draft while typing; commits on blur or Enter so every keystroke isn't a
// revGuard CAS write. The draft re-syncs when the committed value changes (a
// remote save from another device). mkInp returns a STYLE OBJECT (Bookings
// convention — no prop passthrough).
// `description` (v18.18.0, Part 2) is the box's hover description: what goes in it.
function GsTextField({ label, value, onCommit, width, onDirty, dirtyId, description }) {
  const fid = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);
  // v17.8.0 unsaved-changes guard: this field commits on BLUR, so closing
  // Settings while the caret is still in it dropped the edit silently. Report
  // up (see SettingsContent's aggregator) whenever the draft has diverged.
  const dirty = draft !== value;
  useEffect(() => { if (onDirty && dirtyId) onDirty(dirtyId, dirty); }, [dirty, onDirty, dirtyId]);
  useEffect(() => () => { if (onDirty && dirtyId) onDirty(dirtyId, false); }, [onDirty, dirtyId]);
  return (
    <div>
      <label htmlFor={fid} style={{ display: "block", fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)", marginBottom: 6 }}>{label}</label>
      <input /* @no-lift pre-existing, not reviewed for v18.0.0 */
        id={fid}
        value={draft}
        title={description}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== value) onCommit(draft); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
        style={{ ...mkInp(), width: width || 180, boxSizing: "border-box" }} />
    </div>
  );
}

// ── v18.15.0: where the restaurant is ────────────────────────────────────────
// Every "now" and "today" is read in this zone (lib/day.js), so a device in
// another zone shows and writes the restaurant's clock. It commits on the pick,
// like the pinned countries (nothing to guard), and the picker's list is drawn
// against this POSITIONED wrapper. The sentence under it says what moves and
// what does not, because the answer is not obvious: bookings are wall-clock
// times at the restaurant and keep them.
function TimeZoneSetting({ gs, onSave }) {
  return (
    <div role="group" aria-labelledby="gs-tz-label">
      <div id="gs-tz-label" style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)", marginBottom: SP.snug }}>Time zone</div>
      <div style={{ position: "relative", width: 320 /* @canvas wide enough for a zone and its offset in the list */, maxWidth: "100%" }}>
        <TimeZonePicker value={gs.timeZone} onPick={(tz) => { if (tz !== gs.timeZone) onSave({ timeZone: tz }); }} />
      </div>
      <div style={{ fontSize: T.body, color: "var(--text-muted)", paddingTop: SP.snug }}>
        Where the restaurant is. &ldquo;Now&rdquo;, today and the times in the log follow it on every device; bookings keep their times.
      </div>
    </div>
  );
}

// ── v18.1.0: the phone field's restaurant setting ────────────────────────────
// It commits on the pick, like the steppers — there is no draft to guard, so it
// does not register with the unsaved-changes aggregator. The picker needs a
// POSITIONED wrapper: CountryPicker's list is drawn against it (see there).
// v18.2.0 phase 19: "Default country" beside it is gone. Patryk: the phone
// field's picker shows no country until one is chosen, so there is nothing
// left for a default to seed. `phoneCountry` / `phonePrefix` stay in the node
// (an older version still reads them while a new one rolls out) and nothing
// here writes them any more.
function PinnedCountriesSetting({ gs, onSave }) {
  const list = gs.pinnedCountries || [];
  const full = list.length >= MAX_PINNED;
  return (
    <div role="group" aria-labelledby="gs-pinned-label">
      <div id="gs-pinned-label" style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)", marginBottom: SP.snug }}>Pinned countries</div>
      <div style={{ display: "flex", gap: SP.snug, flexWrap: "wrap", alignItems: "center" }}>
        <FoldRows items={list.filter(countryByIso)} idOf={(iso) => iso} gap={SP.snug}>{(iso) => {
          const c = countryByIso(iso);
          return (
            <OutlineChip as="button" size="small" className="mgt-hover-scale"
              aria-label={"Unpin " + c.name}
              title={"Take " + c.name + " off the pinned countries"}
              onClick={() => onSave({ pinnedCountries: list.filter((x) => x !== iso) })}
              style={{ minHeight: H.chip }}>
              <span aria-hidden="true">{flagOf(c.iso)}</span>{c.name + " " + dialLabel(c)}
              <CloseIcon size={IC.inline} />
            </OutlineChip>
          );
        }}</FoldRows>
        {/* The list of countries to ADD leaves out the ones already pinned —
            offering Spain twice would let the second tap do nothing. */}
        <div style={{ position: "relative", width: 280 /* @canvas wide enough for a country name in the list */ }}>
          <CountryPicker label={full ? "Up to " + MAX_PINNED + " countries" : "+ Add country"} description="Pin a country's code to the top of every phone field's list" disabled={full} exclude={list}
            onPick={(iso) => { if (list.indexOf(iso) < 0) onSave({ pinnedCountries: list.concat(iso) }); }}
            style={{ height: H.chip, padding: "0 12px", fontSize: T.body }} />
        </div>
      </div>
      <Reveal show={list.length === 0}>
        <div style={{ fontSize: T.body, color: "var(--text-muted)", paddingTop: SP.snug }}>Nothing pinned — the code list starts at A.</div>
      </Reveal>
    </div>
  );
}

// v15.0.0: compact stepper for the per-weekday hours editor (no label row, so 7
// rows stay scannable). Same disabled / hover-scale contract as HourStepper.
const MINI_STEP_BTN = mkStep(H.compact);
// v18.2.0 phase 56 (round 3's A-1): `label` names what it steps, and has no
// default — LayoutSettings' Stepper's rule. Its nine call sites render 21
// steppers (the opening and closing hours once per weekday), and all 42
// buttons announced "−" and "+" and nothing else. A stepper rendered per ROW
// carries the row's identity ("Mon opening time").
function MiniStepper({ value, onDec, onInc, disableDec, disableInc, fmt, label, description }) {
  // v16.3.0: fmt is now optional (defaults to the HH:00 time format used by the
  // Opening-hours editor); the Standing-bookings horizon passes a plain number.
  const fmtFn = fmt || hourLabel;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <button onClick={onDec} disabled={disableDec} className={disableDec ? undefined : "mgt-hover-scale"}
        aria-label={"Decrease " + label}
        title={description ? "Decrease " + description : undefined}
        style={{ ...MINI_STEP_BTN, opacity: disableDec ? 0.4 : 1, cursor: disableDec ? "not-allowed" : "pointer" }}>−</button>
      <span style={{ minWidth: 46, textAlign: "center", fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)" }}>{fmtFn(value)}</span>
      <button onClick={onInc} disabled={disableInc} className={disableInc ? undefined : "mgt-hover-scale"}
        aria-label={"Increase " + label}
        title={description ? "Increase " + description : undefined}
        style={{ ...MINI_STEP_BTN, opacity: disableInc ? 0.4 : 1, cursor: disableInc ? "not-allowed" : "pointer" }}>+</button>
    </div>
  );
}

// One weekday row in the Opening-hours editor: label · Open/Closed pill · (when
// open) compact open–close steppers · "copy → all" action (always shown, so a
// closed day can also be copied across the week). Fully controlled — each change
// calls onChange(patch); the Firebase echo re-renders. Bounds mirror sanitizeDay
// (open 6–22, close (open+1)–25).
// ── Special days (v18.10.0) ─────────────────────────────────────────────────
// Under the weekday rows of Opening hours: the dates whose hours differ from
// their weekday's (lib/special-days.js). Each row opens the editor
// (SpecialDayModal, mounted by App above this overlay); a special day that has
// passed stays listed, faded and not editable, for 30 days after its last date,
// and the next save of the hours drops it.
function SpecialDaysList({ exceptions, onOpen }) {
  const today = todayStr();
  const { upcoming, past } = splitExceptions(exceptions || {}, today);
  const line = (ex) => rangeLabel(ex, today) + " · " + specialHoursLabel(ex) + (ex.note ? " · " + ex.note : "");
  return (
    <div style={{ marginTop: SP.base, paddingTop: SP.base, borderTop: "1px solid var(--border-soft)" }}>
      <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Special days</div>
      <div style={{ fontSize: T.body, color: "var(--text-faint)", marginTop: 2, marginBottom: SP.snug }}>
        Dates that are closed, or open with other hours. Bookings already made stay.
      </div>
      <FoldRows items={upcoming} idOf={(ex) => ex.id}>{(ex) => (
        <div style={{ display: "flex", alignItems: "center", gap: SP.snug, flexWrap: "wrap", padding: "6px 0" }}>
          <span style={{ fontSize: T.body, color: "var(--text-primary)", flex: "1 1 200px" }}>{line(ex)}</span>
          {/* v18.18.0 (Patryk): keeps the right where the row wraps (DESIGN.md, "A control keeps its side"). */}
          <button type="button" className="mgt-hover-scale" onClick={() => onOpen(ex.id)}
            aria-label={"Change " + rangeLabel(ex, today)}
            title={"Change the hours or note for " + rangeLabel(ex, today)}
            style={mkBtn({ fontSize: T.body, minHeight: H.compact, padding: "4px 12px", background: BTN.quiet, marginLeft: "auto" })}>Change</button>
        </div>
      )}</FoldRows>
      <Reveal show={upcoming.length === 0}>
        <div style={{ fontSize: T.body, color: "var(--text-muted)", padding: "6px 0" }}>None planned.</div>
      </Reveal>
      {past.length ? (
        <div style={{ opacity: PAUSED_FADE, marginTop: SP.snug }}>
          <div style={{ fontSize: T.small, fontWeight: FW.semi, color: "var(--text-muted)" }}>Past</div>
          {past.map((ex) => (
            <div key={ex.id} style={{ fontSize: T.body, color: "var(--text-muted)", padding: "4px 0" }}>{line(ex)}</div>
          ))}
        </div>
      ) : null}
      <div style={{ display: "flex", justifyContent: "flex-end", marginTop: SP.snug }}>
        <button type="button" className="mgt-hover-scale" onClick={() => onOpen(null)}
          title="Set different hours, or a closed day, for one date or a few"
          style={mkBtn({ fontSize: T.body, minHeight: H.chrome, padding: "6px 14px", background: BTN.quiet })}>Add a special day</button>
      </div>
    </div>
  );
}

function DayHoursRow({ label, day, onChange, onCopyAll }) {
  const closed = day && day.closed === true;
  const o = day && Number.isFinite(day.open) ? day.open : 13;
  const c = day && Number.isFinite(day.close) ? day.close : 22;
  const pill = {
    border: "1px solid var(--border-soft)", borderRadius: R.pill, padding: "4px 10px",
    fontSize: T.body, fontWeight: FW.bold, cursor: "pointer", flexShrink: 0,
    boxShadow: "var(--shadow-btn)"
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 0", borderTop: "1px solid var(--border-soft)" }}>
      <span style={{ width: 40, fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)", flexShrink: 0 }}>{label}</span>
      {/* v17.15.4: the same fault as the Toggle atom's, one control over, and
          it is why the sweep did not stop at `<Toggle`. This pill HAS text, so
          it reads as named — but its text is its whole accessible name, and
          the weekday is a sibling <span>. Seven rows, seven buttons announcing
          "Open", with nothing saying which day. It stays a plain button rather
          than becoming a switch: "Open" and "Closed" are two states of a day,
          not on and off of one thing, and the row's steppers appear or vanish
          with it. */}
      <button onClick={() => onChange({ closed: !closed })} className="mgt-hover-scale"
        aria-label={label + ": " + (closed ? "Closed" : "Open")}
        title={"Open or close the restaurant every " + label}
        style={{ ...pill, background: closed ? "var(--bg-stepper)" : "var(--suggest-bg)", color: closed ? "var(--text-muted)" : "var(--success-text)" }}>
        {closed ? "Closed" : "Open"}
      </button>
      {closed ? (
        <span style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)" }}>No service this day</span>
      ) : (
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <MiniStepper label={label + " opening time"} description={label + "'s opening time, an hour at a time"} value={o} disableDec={o <= 6} disableInc={o >= c - 1}
            onDec={() => onChange({ open: o - 1 })} onInc={() => onChange({ open: o + 1 })} />
          <span style={{ color: "var(--text-faint)", fontWeight: FW.medium }}>–</span>
          <MiniStepper label={label + " closing time"} description={label + "'s closing time, an hour at a time"} value={c} disableDec={c <= o + 1} disableInc={c >= 25}
            onDec={() => onChange({ close: c - 1 })} onInc={() => onChange({ close: c + 1 })} />
        </div>
      )}
      {/* Its `title` was a DESCRIPTION, not a name — an element with text
          content is named by that text, so this was the third identical
          announcement in the row: seven "copy → all" buttons, and the tooltip
          said "this day" without ever saying which.
          /code-review: the first fix wrote the name as a sentence ("Copy Mon's
          hours to all days") and thereby BROKE what it was fixing, in the other
          direction. WCAG 2.5.3 (Label in Name) needs the visible text inside
          the accessible name, because voice control matches on the name: the
          old name WAS "copy → all", so "click copy all" worked, and a sentence
          that merely contains those two words far apart does not. The visible
          label leads and the weekday disambiguates. The `title` is gone with
          it — beside an aria-label it is announced as a description, so the
          button read as two near-identical sentences. The `title` STAYS, and
          now earns its keep: it is a sighted mouse user's only explanation of
          what "copy → all" does, and against a short identifying name it is a
          description rather than an echo, which is the pair those two
          properties exist to be. */}
      <button onClick={onCopyAll} className="mgt-hover-scale" title={"Copy " + label + "'s hours to every day"}
        aria-label={"copy → all (" + label + ")"}
        style={{ ...pill, marginLeft: "auto", background: "var(--bg-stepper)", color: "var(--accent-text)", fontWeight: FW.semi }}>
        copy → all
      </button>
    </div>
  );
}

// ── AppTabContent (v17.11.0) — how the app behaves for YOU ───────────────────
// Settings → General had grown to 47 controls against 12 in Layout, 25 in
// Reminders, 10 in Customers and 6 in Shortcuts: it had become the tab for
// everything that was not obviously somewhere else — dark mode, hours,
// optimiser, shifts, duration tiers, late thresholds, turnaround, motion,
// gestures, nav lock, split view, zoom steppers, party-size defaults.
//
// The split is by AUDIENCE and not by count, which is why it falls here. The
// eight controls below are read by whoever is holding the device, usually once,
// to make the app comfortable on their screen; everything left in General is the
// RESTAURANT'S operating rules — when it opens, how long a booking runs, when
// the optimiser stops — set by whoever runs the place and shared with everyone.
// Two different people, two different occasions, and until now one scroll.
//
// The JSX below is the ex-General block VERBATIM, including the intro line,
// which belongs with it: "Settings follow your account on every device, except
// where noted" is a statement about exactly these controls (the two marked
// "This device only" are the exceptions it names). Left behind in General it
// would have been a rule with nothing to govern.
export function AppTabContent({ isDark, onToggleDark, autoTheme = false, onToggleAutoTheme = () => {}, appWidth = 1600, onSetAppWidth = () => {}, appWidthFit = true, onToggleAppWidthFit = () => {}, fitHeight = null, onSetFitHeight = () => {}, reduceMotion = false, onToggleReduceMotion = () => {}, swEnabled = true, onToggleSw = () => {}, planGestures = true, onTogglePlanGestures = () => {}, planAvail = true, onTogglePlanAvail = () => {}, navLocked = false, onToggleNavLock = () => {}, splitEnabled = false, onToggleSplitEnabled = () => {}, tlSettings = null, onSetTlSetting = () => {}, largeText = false, onToggleLargeText = () => {}, indoorTint = true, onToggleIndoorTint = () => {}, cellBook = true, onToggleCellBook = () => {}, vibrateOnDrag = true, onToggleVibrate = () => {}, dragHold = "normal", onSetDragHold = () => {} }) {
  const tl = tlSettings && typeof tlSettings === "object"
    ? tlSettings : { followZoom: 4, defaultZoom: 1, followLead: 30, maxZoom: 5 };
  return (
    <div>
      {/* v14.2.0: Dark-mode toggle. Per-device (localStorage) — flips
          <html data-theme> via useThemeMode in useShellPrefs. `Toggle` is the
          atom: signature { on, onClick } (NOT checked/onChange).
          v17.11.0: this comment was left behind in General when the row moved
          here, describing a control that was no longer under it. */}
      {/* v17.8.0: "Follows your account on every device." used to appear
          verbatim on FIVE consecutive rows. Five copies of the rule buried the
          only fact a reader actually needs — which settings are the exception.
          The rule is stated once, here, and the two exceptions say "This device
          only" in those same words so they are recognisable rather than
          paraphrased twice. */}
      <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", textAlign: "center", marginBottom: 10 }}>
        Settings follow your account on every device, except where noted.
      </div>
      <Section style={{ marginBottom: 18 }}>
        {/* v18.0.0 session 7: Automatic dark mode — follow this device's light/dark
            setting — as its own switch ABOVE Dark mode, with Dark mode LOCKED
            while it is on (Patryk's choice over "a tap takes over" and over one
            three-way control). An account that never chose reads as Automatic,
            which is exactly what it got before this switch existed. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Automatic dark mode</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Follows this device&rsquo;s light/dark setting.
            </div>
          </div>
          <Toggle label="Automatic dark mode" description="Follow this device's light and dark setting" on={autoTheme} onClick={onToggleAutoTheme} />
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: autoTheme ? "var(--text-faint)" : "var(--text-primary)", transition: "color " + M.move }}>Dark mode</div>
            <Reveal show={autoTheme}>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                Controlled by Automatic dark mode.
              </div>
            </Reveal>
          </div>
          <Toggle label="Dark mode" description={"Switch between the dark and the light look" + keyHint("darkMode")} on={isDark} onClick={onToggleDark} disabled={autoTheme} />
        </div>
        {/* v18.14.0 (H2): per device. v19.3.0 (#10): out of the Timeline's group, since it
            is the app's text now, and beside the theme, how the screen looks. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Larger text</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              This device only. Bigger text on the Timeline, in the List and in the windows, with taller Timeline rows. Settings keeps its size.
            </div>
          </div>
          <Toggle label="Larger text" description="Show bigger text on the Timeline, in the List and in the windows" on={largeText} onClick={onToggleLargeText} />
        </div>
        {/* v18.18.0 (Patryk): Fit width (Fit to screen until v19.1.0), ON by default on every device, a
            width already set included (useShellPrefs keeps it for when the switch
            goes off). The App width stepper below it folds away while it is on. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Fit width</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              This device only. The app uses the whole width of the screen.
            </div>
          </div>
          <Toggle label="Fit width" description="Let the app use the whole width of this screen" on={appWidthFit} onClick={onToggleAppWidthFit} />
        </div>
        {/* v17.0.0 correction: per-device max app width. The 1.08 hover lift
            overflowed the viewport when the fixed 1600 exceeded the screen —
            now tunable per device (localStorage, same contract as the theme). */}
        <Reveal show={!appWidthFit}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
            <div style={{ textAlign: "left" }}>
              <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>App width</div>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                This device only. Lower it if the app overflows your screen.
              </div>
            </div>
            <MiniStepper label="app width" description="the app's width on this device, 50 px at a time" value={appWidth} fmt={(v) => v + " px"}
              disableDec={appWidth <= 900} disableInc={appWidth >= 2400}
              onDec={() => onSetAppWidth(appWidth - 50)} onInc={() => onSetAppWidth(appWidth + 50)} />
          </div>
        </Reveal>
        {/* v19.1.0 (Patryk): Fit height, beside the width and like it this device's.
            Null on a phone, which has none. */}
        {fitHeight ? (
          <>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Fit height</div>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                  This device only. The title bar and the date row stay in place, and a view can be sized to the height of the screen.
                </div>
              </div>
              <Toggle label="Fit height" description="Let the view fill the height of this screen" on={fitHeight.on} onClick={() => onSetFitHeight("on", !fitHeight.on)} />
            </div>
            <Reveal show={fitHeight.on}>
              <div style={{ paddingLeft: SP.gutter }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
                  <div style={{ textAlign: "left" }}>
                    <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Timeline</div>
                    <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                      Rows grow or shrink so every table is on screen. Off, they keep their own height. The same as Fit on the Timeline.
                    </div>
                  </div>
                  <Toggle label="Fit height for the Timeline" description="Size the Timeline's rows so every table is on screen" on={fitHeight.timeline} onClick={() => onSetFitHeight("timeline", !fitHeight.timeline)} />
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
                  <div style={{ textAlign: "left" }}>
                    <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Smallest row</div>
                    <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                      When the tables do not fit at this height, the Timeline scrolls. In full screen too.
                    </div>
                  </div>
                  <MiniStepper label="smallest row" description="the smallest row the Timeline may shrink to" value={fitHeight.minRow} fmt={(v) => v + " px"}
                    disableDec={fitHeight.minRow <= FIT_ROW_MIN.min} disableInc={fitHeight.minRow >= FIT_ROW_MIN.max}
                    onDec={() => onSetFitHeight("minRow", fitHeight.minRow - FIT_ROW_MIN.step)} onInc={() => onSetFitHeight("minRow", fitHeight.minRow + FIT_ROW_MIN.step)} />
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
                  <div style={{ textAlign: "left" }}>
                    <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Plan</div>
                    <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                      The floor shrinks so the whole room is on screen. Off, it fills the width. The same as the button on the Plan.
                    </div>
                  </div>
                  <Toggle label="Fit height for the Plan" description="Draw the Plan so the whole room is on screen" on={fitHeight.plan} onClick={() => onSetFitHeight("plan", !fitHeight.plan)} />
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
                  <div style={{ textAlign: "left" }}>
                    <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>List</div>
                    <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                      The bookings scroll under the title bar and the date row.
                    </div>
                  </div>
                  <Toggle label="Fit height for the List" description="Scroll the List's bookings under the title bar and the date row" on={fitHeight.list} onClick={() => onSetFitHeight("list", !fitHeight.list)} />
                </div>
              </div>
            </Reveal>
          </>
        ) : null}
        {/* v17.1.0: per-device animation kill-switch for weak tablets — applies
            the same instant-transitions rule as the OS reduced-motion setting
            (index.html; useFlip honors it in JS). localStorage, theme pattern. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Reduce animations</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Turns off transitions and wipes. Helps on slower tablets.
            </div>
          </div>
          <Toggle label="Reduce animations" description="Turn off transitions and wipes on this device" on={reduceMotion} onClick={onToggleReduceMotion} />
        </div>
        {/* v17.10.1: per-device offline shell. Default ON. It is a DEVICE
            setting, not an account one — see lib/serviceWorker.js for why
            syncing it would remove the last-resort recovery. The hint names
            the escape hatch because the one time you need it, this screen may
            be exactly what you cannot reach. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Work offline</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Lets the app open without a connection. Bookings still need the network —
              this only stores the app itself. If the app ever won't load, open it with
              <code style={{ fontSize: T.body }}> ?sw=off </code> on the end of the address to switch this off.
            </div>
          </div>
          <Toggle label="Work offline" description="Let the app open on this device without a connection" on={swEnabled} onClick={onToggleSw} />
        </div>
        {/* v17.1.2: per-device Plan-view gesture switch (localStorage, theme
            pattern) — gates wheel/pinch zoom, drag pan and double-tap reset. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Plan zoom &amp; pan</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Scroll/pinch to zoom, drag to pan and double-tap to reset in the Plan view.
            </div>
          </div>
          <Toggle label="Plan zoom and pan" description="Let the Plan view zoom and pan with scroll, pinch and drag" on={planGestures} onClick={onTogglePlanGestures} />
        </div>
        {/* v18.2.0 phase 21: the Plan view's table availability — per person
            like the row above (Patryk's choice), ON by default, so only "0" is
            ever stored (PREF_SPEC.planAvail). */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Table availability</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              In the Plan view, a free table shows how long it stays free. One too short for a walk-in gets a dashed amber outline.
            </div>
          </div>
          <Toggle label="Table availability" description="Show on the Plan how long each free table stays free" on={planAvail} onClick={onTogglePlanAvail} />
        </div>
        {/* v17.5.0: per-device navigation lock (localStorage, theme pattern —
            but default OFF, so only the "1" is stored). Turns the app shell
            into a fixed-height flex column whose content region scrolls. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Lock navigation</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Keeps the title bar and the date row in place while the timeline, list or plan scrolls underneath. Best on a tablet or desktop; on a phone those rows wrap and can take most of the screen.
            </div>
          </div>
          <Toggle label="Lock navigation" description="Keep the title bar and the date row in place while the view scrolls" on={navLocked} onClick={onToggleNavLock} />
        </div>
        {/* v17.5.0: Split View master switch. While OFF the long-press / RMB
            gesture on a view button does nothing at all — same shape as "Plan
            zoom & pan" gating PlanView's gestures. Tablet/desktop only. */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Split view</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Right-click or press and hold a view button (Timeline, List, Plan) to show two views at once. Tablet and desktop only. Which two views you pick is remembered per device.
            </div>
          </div>
          <Toggle label="Split view" description="Allow two views side by side, opened from a view button" on={splitEnabled} onClick={onToggleSplitEnabled} />
        </div>
        {/* v17.2.0: per-device Timeline zoom/follow settings (localStorage,
            theme pattern — useShellPrefs' tlSettings/onSetTlSetting). Zoom values step
            0.5; the Follow/default zooms are capped by Max zoom (useShellPrefs clamps
            them down when Max zoom is lowered). */}
        <div style={{ marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left", marginBottom: 10 }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Timeline</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              This device only. Row tint, booking from a cell, vibration, drag hold, zoom and Follow behaviour of the timeline.
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {/* v18.14.0 (correction 2): per device, like the zoom beside it (useShellPrefs). */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)" }}>Tint indoor tables</div>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                  A pale purple behind the indoor rows, so inside and outside read apart.
                </div>
              </div>
              <Toggle label="Tint indoor tables" description="Tint the indoor tables' rows on the timeline" on={indoorTint} onClick={onToggleIndoorTint} />
            </div>
            {/* v18.16.0: per device, like its neighbours (useShellPrefs). */}
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)" }}>Tap an empty cell to book</div>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                  An empty quarter hour starts a booking at that time, with its table as the preferred one. On a touch screen the first tap shows the cell and the second opens the form.
                </div>
              </div>
              <Toggle label="Tap an empty cell to book" description="Start a booking from an empty quarter hour on the timeline" on={cellBook} onClick={onToggleCellBook} />
            </div>
            {/* v18.14.0 (L7): per device, and hidden where the browser has no
                vibration at all (lib/haptics.js). */}
            {canVibrate() ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <div style={{ textAlign: "left" }}>
                  <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)" }}>Vibrate on drag</div>
                  <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                    A short buzz when a block lifts and when it lands.
                  </div>
                </div>
                <Toggle label="Vibrate on drag" description="Vibrate when a block lifts to be moved on the timeline" on={vibrateOnDrag} onClick={onToggleVibrate} />
              </div>
            ) : null}
            {/* v18.17.0 (H): per device, like its neighbours (lib/drag-hold.js).
                A choice of three named values, so the app's one segmented
                look (SEG_TRACK / segStyle) with `aria-pressed`, as the zone
                segment and the Print chooser. */}
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div style={{ textAlign: "left", flex: "1 1 200px" }}>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)" }}>Drag hold</div>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                  How long a finger holds a block on the Timeline before it lifts to be moved. The status card still opens first.
                </div>
              </div>
              {/* v18.18.0 (Patryk): keeps the right where the row wraps (DESIGN.md, "A control keeps its side"): at 375 it wrapped to the left. */}
              <div role="group" aria-label="Drag hold" style={{ ...SEG_TRACK, flexShrink: 0, marginLeft: "auto" }}>
                {DRAG_HOLDS.map(function (h) {
                  const on = dragHold === h.id;
                  return (
                    <button key={h.id} className="mgt-hover-scale"
                      title={"Lift a timeline block after holding it for " + (h.ms / 1000) + " s"} aria-pressed={on}
                      onClick={function () { if (!on) onSetDragHold(h.id); }}
                      style={{ ...segStyle(on), padding: "2px 12px", minHeight: H.chip }}>{h.label}</button>
                  );
                })}
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)", textAlign: "left" }}>Zoom when opening the app</div>
              <MiniStepper label="zoom when opening the app" description="the timeline's zoom when the app opens, 0.5× at a time" value={tl.defaultZoom} fmt={(v) => v + "×"}
                disableDec={tl.defaultZoom <= 1} disableInc={tl.defaultZoom >= tl.maxZoom}
                onDec={() => onSetTlSetting("defaultZoom", tl.defaultZoom - 0.5)}
                onInc={() => onSetTlSetting("defaultZoom", tl.defaultZoom + 0.5)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)", textAlign: "left" }}>Zoom when Follow turns on</div>
              <MiniStepper label="zoom when Follow turns on" description="the zoom Follow switches the timeline to, 0.5× at a time" value={tl.followZoom} fmt={(v) => v + "×"}
                disableDec={tl.followZoom <= 1} disableInc={tl.followZoom >= tl.maxZoom}
                onDec={() => onSetTlSetting("followZoom", tl.followZoom - 0.5)}
                onInc={() => onSetTlSetting("followZoom", tl.followZoom + 0.5)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)", textAlign: "left" }}>Time shown behind the now-line</div>
              <MiniStepper label="time shown behind the now-line" description="how much of the past Follow keeps on screen behind the now-line, 15 minutes at a time" value={tl.followLead} fmt={(v) => countLabel(v, "min")}
                disableDec={tl.followLead <= 0} disableInc={tl.followLead >= 120}
                onDec={() => onSetTlSetting("followLead", tl.followLead - 15)}
                onInc={() => onSetTlSetting("followLead", tl.followLead + 15)} />
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-secondary)", textAlign: "left" }}>Maximum zoom (+ button)</div>
              <MiniStepper label="maximum zoom" description="the timeline's largest zoom, 0.5× at a time" value={tl.maxZoom} fmt={(v) => v + "×"}
                disableDec={tl.maxZoom <= 2} disableInc={tl.maxZoom >= 10}
                onDec={() => onSetTlSetting("maxZoom", tl.maxZoom - 0.5)}
                onInc={() => onSetTlSetting("maxZoom", tl.maxZoom + 0.5)} />
            </div>
          </div>
        </div>
      </Section>
    </div>
  );
}

export function GeneralTabContent({ can = function () { return true; }, appVersion, weekHours, onSaveDayHours = () => {}, onSaveAllDays = () => {}, exceptions = {}, onOpenSpecialDay = null, weekRange, splitHour, shiftsEnabled, onSaveShifts = () => {}, optimizerCutoff, optimizerAutoSwitch, onSaveOptimizer = () => {}, bookingDefaults, onSaveBookingDefaults = () => {}, generalSettings, onSaveGeneralSettings = () => {}, onBackup, backupStatus = null, recurring, onSetRecurringEnabled = () => {}, onSetRecurringHorizon = () => {}, onUpdateRule = () => {}, onRemoveRule = () => {}, onDirty = null }) {
  // v15.0.0: the shift split + optimizer cutoff are single GLOBAL values, so their
  // stepper bounds use the STABLE week range (min-open … max-close across open days),
  // never a single day's hours.
  // v18.0.0 phase 3: this tab holds controls belonging to FOUR capabilities —
  // the opening hours, standing bookings, the backup, and everything else,
  // which is `settingsWrite`. `visibleTabs` opens the door for any of them and
  // each section decides for itself, so a person holding only `hoursEdit` gets
  // a General tab containing exactly the hours. `can` defaults to permissive:
  // this component is also rendered by callers with no roles context, and an
  // empty tab is the worse failure.
  const sw = can("settingsWrite");
  const wr = weekRange && typeof weekRange === "object" ? weekRange : { minOpen: 13, maxClose: 22 };
  const wrMin = wr.minOpen, wrMax = wr.maxClose;
  const wh = weekHours && typeof weekHours === "object" ? weekHours : {};
  const sp = typeof splitHour === "number" ? splitHour : 17;
  const se = shiftsEnabled !== false;
  const oc = typeof optimizerCutoff === "number" ? optimizerCutoff : 15;
  const oas = optimizerAutoSwitch !== false;
  const hhLabel = hourLabel;
  // v15.0.0 (cutoff range): the optimizer cutoff is a single GLOBAL switch-off
  // hour, independent of opening hours — selectable across the whole day
  // (00:00–24:00). Its own formatter shows 24 as "24:00" (the full-day endpoint),
  // distinct from "00:00". Endpoints are meaningful: 0 = off all day, 24 = on all day.
  //
  // v17.9.0: this deliberately does NOT use hourLabel(), which wraps 24 to
  // "00:00" and would collapse the two endpoints into one label — "on all day"
  // and "off all day" reading identically. It looks like a fourth copy of the
  // shared formatter and is a different function; leave it alone.
  const cutoffLabel = (n) => String(n).padStart(2, "0") + ":00";
  // v16.1.0: booking-defaults (duration tiers + running-late thresholds).
  // Defensive fallback mirrors the hook's DEFAULT_BOOKING_DEFAULTS seed.
  const bd = bookingDefaults && typeof bookingDefaults === "object"
    ? bookingDefaults
    : { tiers: [{ max: 1, dur: 90 }, { max: 4, dur: 90 }], restDur: 120, lateEnabled: true, lateWarnMin: 15, lateNoShowMin: 20, freeSoonEnabled: true, turnaroundEnabled: false, turnaroundMin: 15 };
  const tiers = Array.isArray(bd.tiers) ? bd.tiers : [];
  // v17.0.0: general settings (settings/general). Defensive fallback IS the
  // hook's seed — v18.0.0 phase 2's /code-review replaced a hand-typed copy of
  // it. That copy had ten fields, phase 2 updated one of them to read from the
  // tenant profile and left nine literals behind, and its own comment said it
  // "mirrors" the seed while nothing enforced the mirroring. Reached only when
  // `generalSettings` is not an object, so a drift here would never surface in
  // normal use or in any test — only in the degraded state it exists for.
  const gs = generalSettings && typeof generalSettings === "object"
    ? generalSettings
    : DEFAULT_GENERAL_SETTINGS;
  // v17.2.0: per-device Timeline zoom/follow settings (App's tlSettings).
  const minsLabel = (n) => countLabel(n, "min");
  // v18.2.0: named for what it says, "≤ 4". It was `guestsLabel`, and phase 38
  // (C2) imported the real one into this file, which it then shadowed.
  const upToLabel = (n) => "≤ " + n;
  // Tier-list edits: the hook's sanitizer re-sorts/dedupes/clamps, so these
  // just describe intent. Stepper bounds keep each `max` strictly between its
  // neighbours (1…19 at the edges), matching the sanitizer's invariants.
  // v16.1.1: armed two-tap confirm on the tier × — a mis-tap mid-service
  // shouldn't silently drop a duration tier. First tap arms the row ("Remove?");
  // a second tap within ARM_MS removes it. Auto-disarms on timeout, on any other
  // tier edit, or when a different row arms. (No booking data is at stake — tiers
  // only affect NEW bookings — so a light confirm, not a modal/undo.)
  const [armedTier, setArmedTier] = useState(null);
  const [armedRule, setArmedRule] = useState(null); // v16.3.0: armed delete for a standing-booking rule id
  const armTimer = useRef(null);
  const disarmTier = () => { if (armTimer.current) { clearTimeout(armTimer.current); armTimer.current = null; } setArmedTier(null); };
  useEffect(() => () => { if (armTimer.current) clearTimeout(armTimer.current); }, []);
  // armedTier is an INDEX, so if the tier count changes out from under us (a
  // concurrent remote bookingDefaults save on another device) the armed row would
  // shift — disarm on any count change so a second tap can't hit the wrong tier.
   
  useEffect(() => { disarmTier(); }, [tiers.length]);
  const saveTiers = (next) => onSaveBookingDefaults({ tiers: next });
  const updateTier = (i, patch) => { disarmTier(); saveTiers(tiers.map((t, j) => (j === i ? { ...t, ...patch } : t))); };
  const removeTier = (i) => saveTiers(tiers.filter((_, j) => j !== i));
  const armTierRemove = (i) => {
    if (armedTier === i) { if (!armSettled()) return; disarmTier(); removeTier(i); return; }
    markArmed();
    setArmedTier(i);
    if (armTimer.current) clearTimeout(armTimer.current);
    armTimer.current = setTimeout(() => { armTimer.current = null; setArmedTier(null); }, 3000);
  };
  const addTier = () => {
    disarmTier();
    const last = tiers[tiers.length - 1];
    const max = last ? last.max + 1 : 1;
    saveTiers(tiers.concat([{ max: max, dur: last ? last.dur : bd.restDur }]));
  };
  const canAddTier = tiers.length < 6 && (tiers.length === 0 || tiers[tiers.length - 1].max < 19);
  const restFrom = (tiers.length ? tiers[tiers.length - 1].max : 0) + 1;
  const durSummary = tiers.map((t) => t.dur).concat([bd.restDur]).join(" / ") + "\u00a0min";
  const cutoffNote =
    oc >= 24 ? "Optimiser keeps reshuffling all day, then resets at the start of the next day."
    : oc <= 0 ? "Optimiser stays off all day; resume it manually (timeline control or the “o” key)."
    : "Optimiser stops reshuffling today's bookings at " + cutoffLabel(oc) + "; resumes at the start of the next day.";
  // Compact collapsed summary for the Opening-hours disclosure: a shared window if
  // every open day matches, else "Varies", plus a count of closed days.
  const dayCfgs = [0, 1, 2, 3, 4, 5, 6].map((d) => wh[d]);
  const openCfgs = dayCfgs.filter((d) => d && d.closed !== true);
  const closedCount = 7 - openCfgs.length;
  let hoursSummary;
  if (openCfgs.length === 0) {
    hoursSummary = "All closed";
  } else {
    const o0 = Number.isFinite(openCfgs[0].open) ? openCfgs[0].open : 13;
    const c0 = Number.isFinite(openCfgs[0].close) ? openCfgs[0].close : 22;
    const uniform = openCfgs.every((d) => (Number.isFinite(d.open) ? d.open : 13) === o0 && (Number.isFinite(d.close) ? d.close : 22) === c0);
    hoursSummary = (uniform ? hhLabel(o0) + "–" + hhLabel(c0) : "Varies") + (closedCount > 0 ? " · " + closedCount + " closed" : "");
  }
  // v18.10.0: and how many special days are still to come.
  const specialAhead = splitExceptions(exceptions, todayStr()).upcoming.length;
  if (specialAhead) hoursSummary += " · " + countLabel(specialAhead, "special day", "special days");
  return (
    <div>
      {/* v17.11.0: the mirror of the line that moved to the App tab. Every
          control below this point is restaurant-wide, which is what made the
          split worth doing — so the rule is stated ONCE here and the twelve
          per-section copies of "Shared across all devices." are gone. That is
          v17.8.0's own lesson applied to the other half of the same split: it
          removed five copies of "Follows your account on every device" for
          burying the only fact a reader needs, and left twelve copies of the
          converse because they were, at the time, the exception. After the
          split they are the rule, and a rule repeated on every row is
          wallpaper. */}
      <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", textAlign: "center", marginBottom: 10 }}>
        These are the restaurant&rsquo;s settings — shared by everyone, on every device.
      </div>
      {/* v17.0.0: Restaurant identity — name / currency / phone prefix.
          Firebase-shared (settings/general, the 6th settings node). Text
          fields commit on BLUR (or Enter) so every keystroke isn't a CAS
          write; the hook's sanitizer trims/caps and restores a default on
          an emptied field. */}
      {sw ? (
      <Collapsible
        title="Restaurant"
        subtitle="Name, time zone, currency and the phone field's countries."
        summary={gs.restaurantName}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 4 }}>
          <GsTextField label="Restaurant name" value={gs.restaurantName} width={260} description="The restaurant's name, shown at the top of the app and on the sign-in screen" onDirty={onDirty} dirtyId="gs-name"
            onCommit={(v) => onSaveGeneralSettings({ restaurantName: v })} />
          <TimeZoneSetting gs={gs} onSave={onSaveGeneralSettings} />
          <GsTextField label="Currency symbol" value={gs.currency} width={80} description="The symbol written after every amount, such as €" onDirty={onDirty} dirtyId="gs-currency"
            onCommit={(v) => onSaveGeneralSettings({ currency: v })} />
          <PinnedCountriesSetting gs={gs} onSave={onSaveGeneralSettings} />
          <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)" }}>
            The name shows in the header and on the printed day sheet; the currency on deposits; the pinned countries sit at the top of the phone field&rsquo;s code list.
          </div>
        </div>
      </Collapsible>
      ) : null}
      {/* v14.4.0 / v15.0.0: Per-weekday opening-hours editor — Firebase-shared
          (settings/operatingHours). Each day sets its own booking window + timeline
          range, or is marked Closed. "copy → all" pushes one day's config to all 7.
          Displayed Mon→Sun; stored by JS weekday index (0=Sun). */}
      {can("hoursEdit") ? (<>
      <Collapsible
        title="Opening hours"
        subtitle="Per day of the week. Sets the booking window and the timeline range."
        summary={hoursSummary}
      >
        {[[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]].map(function (entry) {
          const idx = entry[0], lbl = entry[1];
          return (
            <DayHoursRow key={idx} label={lbl} day={wh[idx]}
              onChange={(patch) => onSaveDayHours(idx, patch)}
              onCopyAll={() => onSaveAllDays(wh[idx])} />
          );
        })}
        {onOpenSpecialDay ? <SpecialDaysList exceptions={exceptions} onOpen={onOpenSpecialDay} /> : null}
      </Collapsible>
      {/* v14.6.0: Shifts — on/off toggle + the Afternoon/Evening split hour for
          the day Summary. Firebase-shared (settings/dayShifts). */}
      <Section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Shifts</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Split the day Summary into Afternoon / Evening.
            </div>
          </div>
          <Toggle label="Shifts" description="Split the day Summary into afternoon and evening" on={se} onClick={() => onSaveShifts({ enabled: !se })} />
        </div>
        <Reveal show={se}>{se ? (
          <div style={{ marginTop: 14 }}>
            <HourStepper
              label="Afternoon / Evening split" value={sp}
              description="the hour the afternoon ends and the evening starts, an hour at a time"
              disableDec={sp <= wrMin + 1} disableInc={sp >= wrMax - 1}
              onDec={() => onSaveShifts({ split: sp - 1 })} onInc={() => onSaveShifts({ split: sp + 1 })}
            />
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 10 }}>
              Afternoon {hhLabel(wrMin)}–{hhLabel(sp)} · Evening {hhLabel(sp)}–{hhLabel(wrMax)}
            </div>
          </div>
        ) : null}</Reveal>
      </Section>
      </>) : null}
      {/* v15.0.0: Auto-optimizer — the master auto-switch + the editable daily
          cutoff hour. Firebase-shared (settings/optimizer). When the switch is
          off the optimizer is fully manual (no cutoff auto-off, no overnight
          auto-on); it then only changes via the timeline toggle or the "o" key. */}
      {sw ? (<>
      <Section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Auto-optimiser</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Automatically stops reshuffling at a daily cutoff and resumes overnight.
            </div>
          </div>
          <Toggle label="Auto-optimiser" description="Stop reshuffling at a daily cutoff, and start again overnight" on={oas} onClick={() => onSaveOptimizer({ autoSwitch: !oas })} />
        </div>
        <AutoHeight>{oas ? (
          <div style={{ marginTop: 14 }}>
            <HourStepper
              label="Daily cutoff" value={oc} fmt={cutoffLabel}
              description="the hour the Optimiser stops reshuffling the day, an hour at a time"
              disableDec={oc <= 0} disableInc={oc >= 24}
              onDec={() => onSaveOptimizer({ cutoff: oc - 1 })} onInc={() => onSaveOptimizer({ cutoff: oc + 1 })}
            />
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 10 }}>
              {cutoffNote}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 12 }}>
            Manual only — the optimiser changes only when you toggle it (timeline control or the “o” key).
          </div>
        )}</AutoHeight>
      </Section>
      {/* v16.1.0: Default booking durations — three party-size tiers with
          EDITABLE band boundaries. Firebase-shared (settings/bookingDefaults).
          Only NEW bookings pick up a change; existing ones keep their stored
          duration. The hook's sanitizer enforces t1Max < t2Max; the steppers
          disable at the same bounds so an invalid value can't be set. */}
      <Collapsible
        title="Booking durations"
        subtitle="Default length of new bookings by party size."
        summary={durSummary}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          {/* Editable tier list + the catch-all row. Fixed-width first column
              so every row's "stay for" stepper aligns vertically. */}
          {/* v18.14.0 (correction 32, Patryk): a tier has no id, so its place is its
              id: the row that opens or folds is the last one, and each tier's values
              move up a row at once. The list's gap sits inside each row, so it folds
              too, and the margin hands the last one back to the column's own. */}
          <div style={{ marginBottom: -14 }}>
          <FoldRows items={tiers} idOf={(t, i) => String(i)}>{(t, i) => {
            const minMax = i > 0 ? tiers[i - 1].max + 1 : 1;
            const maxMax = i < tiers.length - 1 ? tiers[i + 1].max - 1 : 19;
            return (
              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-end", paddingBottom: 14 }}>
                <div style={{ width: 150 }}>
                  <HourStepper label="Parties up to" who={"Tier " + (i + 1)} value={t.max} fmt={upToLabel}
                    description={"the largest party in tier " + (i + 1) + ", one guest at a time"}
                    disableDec={t.max <= minMax} disableInc={t.max >= maxMax}
                    onDec={() => updateTier(i, { max: t.max - 1 })} onInc={() => updateTier(i, { max: t.max + 1 })} />
                </div>
                <HourStepper label="stay for" who={"Tier " + (i + 1)} description={"how long a party in tier " + (i + 1) + " is booked for, 15 minutes at a time"} value={t.dur} fmt={minsLabel}
                  disableDec={t.dur <= 15} disableInc={t.dur >= 360}
                  onDec={() => updateTier(i, { dur: t.dur - 15 })} onInc={() => updateTier(i, { dur: t.dur + 15 })} />
                {/* v18.2.0 phase 63: the editors' quiet × (`mkRemoveX`),
                    named for its tier — it was a stepper circle with a red
                    glyph, named only by a `title` that read "Remove this tier"
                    on every tier. Armed it is the app's destructive look,
                    "Confirm — remove" with the trash mark, where it read
                    "Remove?" in the tint WITH a danger border: the banned
                    three-encodings shape. The slot reserves the armed width
                    (TIER_ARMED_W) and holds the × at its left, so arming grows
                    the button rightwards from under the finger and wraps the
                    row exactly as it wrapped at rest. */}
                <div style={{ minWidth: TIER_ARMED_W, display: "flex", marginBottom: 2 }}>
                  {armedTier === i ? (
                    <button
                      onClick={() => armTierRemove(i)}
                      className="mgt-hover-scale mgt-press"
                      aria-label={"Confirm — remove Tier " + (i + 1)}
                      title={"Remove tier " + (i + 1) + ", its parties taking the next length"}
                      style={mkDangerBtn({ fontSize: T.body, minHeight: H.compact, padding: "4px 10px" })}><TrashIcon size={IC.control} />Confirm — remove</button>
                  ) : (
                    <button
                      onClick={() => armTierRemove(i)}
                      className="mgt-hover-scale"
                      aria-label={"Remove Tier " + (i + 1)}
                      title={"Remove tier " + (i + 1) + " (asks for a second tap)"}
                      style={mkRemoveX(H.compact)}><CloseIcon size={IC.control} /></button>
                  )}
                </div>
              </div>
            );
          }}</FoldRows>
          </div>
          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-end" }}>
            <div style={{ width: 150, height: H.chrome, display: "flex", alignItems: "center", fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)" }}>
              {tiers.length ? "Larger parties (" + restFrom + "+)" : "All parties"}
            </div>
            <HourStepper label="stay for" who={tiers.length ? "Larger parties" : "All parties"} description={(tiers.length ? "how long a larger party" : "how long every party") + " is booked for, 15 minutes at a time"} value={bd.restDur} fmt={minsLabel}
              disableDec={bd.restDur <= 15} disableInc={bd.restDur >= 360}
              onDec={() => onSaveBookingDefaults({ restDur: bd.restDur - 15 })} onInc={() => onSaveBookingDefaults({ restDur: bd.restDur + 15 })} />
          </div>
          {/* v19.0.0 (Patryk): at the right, where Layout's "+ Add …" buttons are. */}
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              onClick={addTier}
              disabled={!canAddTier}
              title="Add a booking length for another party size"
              className={canAddTier ? "mgt-hover-scale" : undefined}
              style={{
                background: "var(--bg-stepper)", border: "1px solid var(--border-soft)", borderRadius: R.pill,
                padding: "8px 14px", fontSize: T.body, fontWeight: FW.semi, color: "var(--accent-text)",
                cursor: canAddTier ? "pointer" : "not-allowed", opacity: canAddTier ? 1 : 0.4,
                boxShadow: "var(--shadow-btn)"
              }}>+ Add tier</button>
          </div>
          <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)" }}>
            {tiers.map((t, i) => ((i > 0 ? tiers[i - 1].max + 1 : 1) === t.max ? guestsLabel(t.max) : (i > 0 ? tiers[i - 1].max + 1 : 1) + "–" + t.max + "\u00a0guests") + " → " + countLabel(t.dur, "min")).concat([restFrom + "+\u00a0guests → " + countLabel(bd.restDur, "min")]).join(" · ") + ". Applies to new bookings only."}
          </div>
        </div>
      </Collapsible>
      {/* v17.6.0: Separation between bookings — turnaround time held after each
          party so the next one isn't seated back-to-back. Firebase-shared
          (settings/bookingDefaults, same node as the durations). Default OFF;
          affects only where NEW bookings can be placed, never existing ones. */}
      <Section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Separation between bookings</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Keeps a table free for a while after each booking, so parties are not booked back to back.
            </div>
          </div>
          <Toggle label="Separation between bookings" description="Keep a table free for a while after each booking" on={bd.turnaroundEnabled === true} onClick={() => onSaveBookingDefaults({ turnaroundEnabled: bd.turnaroundEnabled !== true })} />
        </div>
        <AutoHeight>{bd.turnaroundEnabled === true ? (
          <div style={{ marginTop: 14 }}>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
              <HourStepper label="Separation" description="the time a table stays free after each booking, 5 minutes at a time" value={bd.turnaroundMin} fmt={minsLabel}
                disableDec={bd.turnaroundMin <= 5} disableInc={bd.turnaroundMin >= 60}
                onDec={() => onSaveBookingDefaults({ turnaroundMin: bd.turnaroundMin - 5 })}
                onInc={() => onSaveBookingDefaults({ turnaroundMin: bd.turnaroundMin + 5 })} />
            </div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 10, textAlign: "left" }}>
              Applies to new and moved bookings only — bookings already in the diary are left exactly as they are.
            </div>
          </div>
        ) : (
          <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 12 }}>
            Off — a table can be booked again the moment the previous booking ends.
          </div>
        )}</AutoHeight>
      </Section>
      {/* v16.1.0: Running late — amber highlight for a confirmed booking past
          its time, then a one-tap "No show" offer. Firebase-shared
          (settings/bookingDefaults, same node as the durations). */}
      <Section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Running late</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Highlight confirmed bookings past their time and offer a one-tap no-show.
            </div>
          </div>
          <Toggle label="Running late" description="Highlight late bookings and offer a one-tap no-show" on={bd.lateEnabled} onClick={() => onSaveBookingDefaults({ lateEnabled: !bd.lateEnabled })} />
        </div>
        <AutoHeight>{bd.lateEnabled ? (
          <div style={{ marginTop: 14, display: "flex", gap: 18, flexWrap: "wrap" }}>
            <HourStepper label="Highlight after" description="how late a booking is before it is highlighted, 5 minutes at a time" value={bd.lateWarnMin} fmt={minsLabel}
              disableDec={bd.lateWarnMin <= 5} disableInc={bd.lateWarnMin >= bd.lateNoShowMin - 5}
              onDec={() => onSaveBookingDefaults({ lateWarnMin: bd.lateWarnMin - 5 })} onInc={() => onSaveBookingDefaults({ lateWarnMin: bd.lateWarnMin + 5 })} />
            <HourStepper label="Offer no-show after" description="how late a booking is before No show is offered, 5 minutes at a time" value={bd.lateNoShowMin} fmt={minsLabel}
              disableDec={bd.lateNoShowMin <= bd.lateWarnMin + 5} disableInc={bd.lateNoShowMin >= 120}
              onDec={() => onSaveBookingDefaults({ lateNoShowMin: bd.lateNoShowMin - 5 })} onInc={() => onSaveBookingDefaults({ lateNoShowMin: bd.lateNoShowMin + 5 })} />
          </div>
        ) : (
          <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 12 }}>
            Off — late bookings are not highlighted.
          </div>
        )}</AutoHeight>
      </Section>
      {/* v17.0.0 round 7: Alert banners — master switches for the other in-flow
          banners, matching the Running-late toggle above (Patryk: every banner
          adjustable the same way). Firebase-shared (settings/bookingDefaults). */}
      <Section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Overlap warnings</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Warn when an overstaying seated party runs into the next booking on its table, with a one-tap reassign.
            </div>
          </div>
          <Toggle label="Overlap warnings" description="Warn when an overstaying party runs into the next booking on its table" on={bd.overlapWarnEnabled !== false} onClick={() => onSaveBookingDefaults({ overlapWarnEnabled: bd.overlapWarnEnabled === false })} />
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 14, paddingTop: 14, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Reshuffle suggestions</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Suggest a table reshuffle when the day's layout could seat parties more efficiently.
            </div>
          </div>
          <Toggle label="Reshuffle suggestions" description="Suggest a reshuffle when the day could seat its parties better" on={bd.reshuffleSuggestEnabled !== false} onClick={() => onSaveBookingDefaults({ reshuffleSuggestEnabled: bd.reshuffleSuggestEnabled === false })} />
        </div>
      </Section>
      {/* v16.3.0: Table turns — predict which seated tables free up in the next
          ~15 min (Summary "freeing soon" line + timeline countdown pills).
          Firebase-shared (settings/bookingDefaults). */}
      <Section style={{ marginBottom: 18 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Table turns</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Show which seated tables are about to free up (a "freeing soon" line and a timeline countdown).
            </div>
          </div>
          <Toggle label="Table turns" description="Show which seated tables are about to free up" on={bd.freeSoonEnabled !== false} onClick={() => onSaveBookingDefaults({ freeSoonEnabled: bd.freeSoonEnabled === false })} />
        </div>
        {/* v16.3.0 correction: prediction window — how far ahead "freeing soon"
            looks. Revealed only while the feature is on. 5–60 min, 5-min steps. */}
        <AutoHeight>{bd.freeSoonEnabled !== false ? (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 12 }}>
            <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)" }}>Predict up to</span>
            <MiniStepper label="how far ahead to predict" description="how far ahead the app looks for tables freeing up, 5 minutes at a time" value={(bd.freeSoonWindow || 15)} fmt={(n) => countLabel(n, "min")}
              disableDec={(bd.freeSoonWindow || 15) <= 5} disableInc={(bd.freeSoonWindow || 15) >= 60}
              onDec={() => onSaveBookingDefaults({ freeSoonWindow: (bd.freeSoonWindow || 15) - 5 })}
              onInc={() => onSaveBookingDefaults({ freeSoonWindow: (bd.freeSoonWindow || 15) + 5 })} />
            <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)" }}>ahead</span>
          </div>
        ) : null}</AutoHeight>
      </Section>
      </>) : null}
      {/* v16.3.0: Standing bookings — the recurring-rule manager. Rules are
          CREATED from the booking form ("Repeat weekly"); here staff pause /
          delete them and set the generation horizon. */}
      {recurring && can("recurringManage") ? (
        <Section style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
            <div style={{ textAlign: "left", flex: "1 1 200px" }}>
              <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Standing bookings</div>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                Weekly repeat bookings, auto-created for the next few weeks. Create one with "Repeat weekly" on the booking form.
              </div>
            </div>
            <Toggle label="Standing bookings" description="Make weekly repeat bookings for the next few weeks" on={recurring.enabled !== false} onClick={() => onSetRecurringEnabled(recurring.enabled === false)} />
          </div>
          <AutoHeight>{recurring.enabled !== false ? (
            <div style={{ marginTop: 12 }}>
              <Reveal show={(recurring.rules || []).length === 0}>
                <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)" }}>No standing bookings yet.</div>
              </Reveal>
              <FoldRows items={recurring.rules || []} idOf={(r) => r.id}>{function (r) {
                const armed = armedRule === r.id;
                // v18.2.0 phase 42: the rule's identity, written once — the
                // switch and the Delete both name it, so they cannot disagree.
                const ruleWho = (r.name || "(no name)") + ", every " + (RULE_WD[r.weekday] || "?") + " at " + r.time;
                // Phase 51 (round 3's L-2): the text takes a 200px basis — a
                // typical "Name · 4 guests" line — and the controls wrap under
                // it as ONE right-anchored group of reserved width. With
                // `flex: 1` (a zero basis) nothing ever wrapped, so on a 375px
                // phone the armed "Confirm — delete" took the name down to 97px
                // and two lines. A basis alone would have moved Delete a line
                // down on the first tap there (the line held 162px of text
                // beside the resting 61px Delete, not beside the armed 126); the
                // reserve makes both states wrap alike: under the text on every
                // phone (a 440px one is 38px short of sharing the line), beside
                // it in the 600px-and-up card.
                return (
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 10px", marginBottom: 6, borderRadius: R.inset, background: "var(--bg-input)", border: "1px solid var(--border-soft)" }}>
                    {/* Phase 55 (round 3's L-3): a paused rule looks like a
                        paused reminder one tab over — BOTH lines at PAUSED_FADE
                        and an outline "Paused" tag. It faded the name alone (to
                        0.5) and appended " · paused" to the schedule. */}
                    <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                      <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)" }}>
                        <span style={{ opacity: r.active !== false ? 1 : PAUSED_FADE }}>{(r.name || "(no name)") + " · " + guestsLabel(r.size)}</span>
                        {r.active !== false ? null : <OutlineChip tone="neutral" style={{ marginLeft: 8, verticalAlign: "middle" }}>Paused</OutlineChip>}
                      </div>
                      <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-muted)", opacity: r.active !== false ? 1 : PAUSED_FADE }}>{"Every " + (RULE_WD[r.weekday] || "?") + " at " + r.time}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, flexShrink: 0, marginLeft: "auto", minWidth: RULE_ACTIONS_W }}>
                      {/* v17.15.4: the ONE Toggle in the app that repeats. A
                          static label would give every rule in the list the same
                          name, which is the defect this version fixes reappearing
                          one level down — so it carries the rule's own identity,
                          the two lines to its left. Not " · paused": that is the
                          state, and aria-checked already says it. */}
                      <Toggle
                        label={"Standing booking: " + ruleWho}
                        description={"Pause or resume the standing booking for " + ruleWho}
                        on={r.active !== false} onClick={() => onUpdateRule(r.id, { active: r.active === false })} />
                      {/* v18.2.0 (S6): the rows' shared look — since phase 62
                          the app's one destructive look, solid red with the
                          trash mark (Patryk) — and the armed label says what
                          the second tap does, as People's Remove does.
                          Phase 42: and it names its rule, as Templates' Delete
                          names its template — two rules were two buttons both
                          called "Delete" (measured on DEV). */}
                      <button
                        aria-label={(armed ? "Confirm — delete (" : "Delete (") + ruleWho + ")"}
                        title={armed ? "Delete the standing booking for " + ruleWho + "; its bookings already made stay" : "Delete the standing booking for " + ruleWho + " (asks for a second tap)"}
                        onClick={() => {
                          if (armed) { if (!armSettled()) return; onRemoveRule(r.id); setArmedRule(null); }
                          else { markArmed(); setArmedRule(r.id); }
                        }}
                        className="mgt-hover-scale mgt-press"
                        style={mkDangerBtn({ fontSize: T.body, minHeight: 32, padding: "4px 10px" })}><TrashIcon size={IC.control} />{armed ? "Confirm — delete" : "Delete"}</button>
                    </div>
                  </div>
                );
              }}</FoldRows>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10 }}>
                <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)" }}>Generate ahead</span>
                <MiniStepper label="weeks generated ahead" description="how many weeks of standing bookings are made ahead, a week at a time" value={(recurring.horizonWeeks || 4)} fmt={(n) => String(n)}
                  disableDec={(recurring.horizonWeeks || 4) <= 1} disableInc={(recurring.horizonWeeks || 4) >= 12}
                  onDec={() => onSetRecurringHorizon((recurring.horizonWeeks || 4) - 1)} onInc={() => onSetRecurringHorizon((recurring.horizonWeeks || 4) + 1)} />
                <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)" }}>{"week" + ((recurring.horizonWeeks || 4) !== 1 ? "s" : "")}</span>
              </div>
              <div style={{ fontSize: T.small, color: "var(--text-faint)", marginTop: 8 }}>Deleting a rule leaves already-created future bookings in place — cancel those individually if needed.</div>
            </div>
          ) : (
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-muted)", marginTop: 12 }}>Off — no new standing bookings are generated.</div>
          )}</AutoHeight>
        </Section>
      ) : null}
      {/* v17.0.0: Preferences — the remaining ex-hard-coded knobs from the
          configurability pass. Firebase-shared (settings/general). */}
      {sw ? (
      <Collapsible
        title="Preferences"
        subtitle="Regulars threshold, banner collapse, waitlist match window, undo timing."
        summary={"Regular at " + gs.regularMin + "+"}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 4 }}>
          <HourStepper label="“Regular” from (completed visits)" description="how many completed visits make a guest a Regular, one at a time" value={gs.regularMin} fmt={(n) => String(n)}
            disableDec={gs.regularMin <= 1} disableInc={gs.regularMin >= 50}
            onDec={() => onSaveGeneralSettings({ regularMin: gs.regularMin - 1 })}
            onInc={() => onSaveGeneralSettings({ regularMin: gs.regularMin + 1 })} />
          {/* v17.1.0: one threshold for ALL three rows banners (late / overlap / waitlist). */}
          <HourStepper label="Collapse banners above" description="how many rows a notification shows before it folds, one at a time" value={gs.lateCollapseMax} fmt={(n) => countLabel(n, "row", "rows")}
            disableDec={gs.lateCollapseMax <= 1} disableInc={gs.lateCollapseMax >= 20}
            onDec={() => onSaveGeneralSettings({ lateCollapseMax: gs.lateCollapseMax - 1 })}
            onInc={() => onSaveGeneralSettings({ lateCollapseMax: gs.lateCollapseMax + 1 })} />
          <HourStepper label="Waitlist match window (± wanted time)" description="how far from their wanted time a waiting party is offered a table, 15 minutes at a time" value={gs.waitMatchWin} fmt={(n) => "±" + countLabel(n, "min")}
            disableDec={gs.waitMatchWin <= 15} disableInc={gs.waitMatchWin >= 240}
            onDec={() => onSaveGeneralSettings({ waitMatchWin: gs.waitMatchWin - 15 })}
            onInc={() => onSaveGeneralSettings({ waitMatchWin: gs.waitMatchWin + 15 })} />
          <HourStepper label="Undo toast stays for" description="how long Undo stays on screen, 5 seconds at a time" value={gs.undoSecs} fmt={(n) => n + " s"}
            disableDec={gs.undoSecs <= 5} disableInc={gs.undoSecs >= 60}
            onDec={() => onSaveGeneralSettings({ undoSecs: gs.undoSecs - 5 })}
            onInc={() => onSaveGeneralSettings({ undoSecs: gs.undoSecs + 5 })} />
          {/* v17.2.0: starting party sizes of the new-booking / walk-in forms
              (were hard-coded 2). Only the form's INITIAL value — steppers in
              the forms still adjust per booking. */}
          <HourStepper label="New booking starts at" description="the party size a new booking starts with, one guest at a time" value={gs.defaultBookingSize} fmt={guestsLabel}
            disableDec={gs.defaultBookingSize <= 1} disableInc={gs.defaultBookingSize >= 20}
            onDec={() => onSaveGeneralSettings({ defaultBookingSize: gs.defaultBookingSize - 1 })}
            onInc={() => onSaveGeneralSettings({ defaultBookingSize: gs.defaultBookingSize + 1 })} />
          <HourStepper label="Walk-in starts at" description="the party size a walk-in starts with, one guest at a time" value={gs.defaultWalkinSize} fmt={guestsLabel}
            disableDec={gs.defaultWalkinSize <= 1} disableInc={gs.defaultWalkinSize >= 20}
            onDec={() => onSaveGeneralSettings({ defaultWalkinSize: gs.defaultWalkinSize - 1 })}
            onInc={() => onSaveGeneralSettings({ defaultWalkinSize: gs.defaultWalkinSize + 1 })} />
        </div>
      </Collapsible>
      ) : null}
      {/* v16.3.0 correction: Backup lives at the BOTTOM of the General tab —
          download a JSON snapshot of every collection + all settings to this
          device (the Firebase free plan has no auto-backups). */}
      {onBackup && can("dataExport") ? (
        <Section style={{ marginBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div style={{ textAlign: "left", flex: "1 1 200px" }}>
              <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Backup</div>
              <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
                Download a JSON copy of all bookings, waitlist, reminders and settings to this device. There are no automatic backups — save one periodically. Restoring is manual (keep the file safe).
              </div>
            </div>
            <button
              onClick={onBackup}
              title="Download a copy of the bookings, waitlist, reminders and settings to this device"
              className="mgt-hover-scale mgt-press"
              aria-busy={backupStatus && backupStatus.kind === "busy" ? true : undefined}
              /* v18.18.0 (Patryk): keeps the right where the row wraps (DESIGN.md, "A control keeps its side"): at 375 it wrapped to the left. */
              style={mkBtn({ fontSize: T.body, minHeight: 40, padding: "8px 16px", background: BTN.quiet, display: "inline-flex", alignItems: "center", gap: 6, marginLeft: "auto" })}><DownloadIcon size={IC.control} />Download backup</button>
          </div>
          {/* v18.3.1: the outcome, here rather than in the red banner behind
              this overlay (App's backupStatus). The region is ALWAYS mounted:
              a live region added together with its message announces nothing
              (src/CLAUDE.md). Empty, it takes no space. */}
          <div role="status" style={{ fontSize: T.body, fontWeight: FW.medium, textAlign: "left", marginTop: backupStatus ? SP.base : 0, color: backupStatus && backupStatus.kind === "error" ? "var(--danger-text)" : "var(--text-muted)" }}>
            {backupStatus && backupStatus.kind === "busy" ? <BusyMark /> : null}{backupStatus ? backupStatus.text : null}
          </div>
        </Section>
      ) : null}
      <div style={{ padding: "10px 12px 12px", textAlign: "center" }}>
        <div style={{ fontSize: T.body, fontWeight: FW.semi, color: "var(--text-muted)", letterSpacing: "0.02em" }}>
          version {appVersion}
        </div>
        <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", letterSpacing: "0.02em", marginTop: 8 }}>
          {"© 2026 Patryk Zychowicz — " + APP_NAME}
        </div>
      </div>
    </div>
  );
}

// ── WhatsApp tab body (WA sandbox) ──────────────────────────────────────────
// The module's own settings. Uses Collapsible for its titled section, matching
// every other settings section — NOT Section, which takes only {style, children}
// and silently swallows a `title` prop.
// Backed by settings/whatsapp (useWaSettings) — restaurant-wide, not per-device.
//
// v18.9.0: an admin also sees the Business app connection (`waLink`, which only
// the server writes) and the door to the /wa-connect page.
//
// v18.10.0: each section gates itself, since the tab opens for `settingsWrite`
// OR `waCostView` (SETTINGS_TABS): the Inbox toggle writes `settings/whatsapp`
// and asks the first, the cost counter asks the second. `can` is optional, as
// `visibleTabs`' is, and reads as "allowed" when absent.
function WhatsAppTabContent({ waSettings, onSaveWaSettings, isAdmin, waLink, can }) {
  const allowed = function (cap) { return typeof can === "function" ? can(cap) : true; };
  const s = waSettings || {};
  // Default-ON tri-state read, resolved ONCE: the toggle's state and the value
  // it writes are then obviously each other's inverse.
  const autoArchive = s.autoArchiveOnComplete !== false;
  // v18.12.0: the auto-reply's switch, read through the server's own question.
  const autoReply = waAutoReplyOn(s);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {allowed("settingsWrite") ? <Collapsible
        title="Inbox"
        subtitle="How conversations leave the inbox. Shared across all devices."
        summary={autoArchive ? "Auto-archive on" : "Auto-archive off"}
        defaultOpen
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 4 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Archive when the booking is completed</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              A conversation whose linked booking reaches <strong>Completed</strong> moves itself to Archived — the visit is over, so it drops out of the inbox. Restoring one by hand sticks; it won&rsquo;t re-archive itself. Only bookings completed from now on are affected.
            </div>
          </div>
          {/* v17.15.4's rule, reaching the module at the 17.16.12 sync: a control
              with no text content has NO name. The label is the visible heading
              verbatim — a paraphrase would replace a name a voice-control user
              can say with one that matches nothing on screen. The STATE is
              aria-checked's job and must never be in the name. */}
          <Toggle
            label="Archive when the booking is completed"
            description="Archive a WhatsApp conversation once its booking is completed"
            on={autoArchive}
            onClick={function () { onSaveWaSettings({ autoArchiveOnComplete: !autoArchive }); }} />
        </div>
      </Collapsible> : null}
      {/* v18.12.0: the auto-reply's switch. Off, a new customer's first
          message gets no reply, and that number never gets one, even if the
          switch goes back on (api/_lib/inbound-core.js). */}
      {allowed("settingsWrite") ? <Collapsible
        title="Auto-reply"
        subtitle="What a new customer gets on their first message. Shared across all devices."
        summary={autoReply ? "On" : "Off"}
        defaultOpen
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, paddingTop: 4 }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Reply to a new customer&rsquo;s first message</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              {/* The words are AUTO_ACK_TEXT's (lib/whatsapp.js), never a typed copy. */}
              Sends &ldquo;{AUTO_ACK_TEXT.en}&rdquo; once, in the customer&rsquo;s language. Someone who writes for the first time while this is off gets no reply, and won&rsquo;t get one later.
            </div>
          </div>
          <Toggle
            label="Reply to a new customer’s first message"
            description="Send one automatic reply to someone writing for the first time"
            on={autoReply}
            onClick={function () { onSaveWaSettings({ autoReply: !autoReply }); }} />
        </div>
      </Collapsible> : null}
      {allowed("waCostView") ? <WaCostSection /> : null}
      {isAdmin ? <BusinessAppSection waLink={waLink} /> : null}
    </div>
  );
}

// ── Messages and cost (v18.10.0) ────────────────────────────────────────────
// The WhatsApp cost counter: this month's and last month's messages as META
// counted them (Pricing Analytics, through /api/wa-usage), so it matches the
// invoice even for what the phone sent. Nothing is stored; the figures are
// asked for when the section OPENS and on Refresh (useWaUsage), never on
// mount, because each ask is a Graph call and a closed section shows nothing.
// Who sees it is `waCostView` (manager and admin, grantable to staff), which
// the endpoint checks again.
//
// Figures stay on screen through a failed Refresh, with the failure under
// them, so a blip does not blank what was already known.
function usageLine(m, currency) {
  return [
    countLabel(m.delivered, "message", "messages") + " delivered",
    countLabel(m.free, "of " + FREE_TIER_MONTHLY.toLocaleString("en-GB") + " free"),
    countLabel(m.billed, "billed"),
    costLabel(m.cost, currency),
  ].join(" · ");
}

function WaCostSection() {
  const usage = useWaUsage();
  const [open, setOpen] = useState(false);
  const d = usage.data;
  const loading = usage.status === "loading";
  function toggle(next) {
    setOpen(next);
    if (next && !loading) usage.load();
  }
  const figures = !!(d && d.configured && d.this && d.last && d.months);
  const summary = figures
    ? (d.this.billed > 0 ? costLabel(d.this.cost, d.currency) + " this month" : countLabel(d.this.free, "of " + FREE_TIER_MONTHLY.toLocaleString("en-GB") + " free"))
    : null;
  const text = { fontSize: T.body, color: "var(--text-primary)", textAlign: "left" };
  const faint = { fontSize: T.micro, color: "var(--text-muted)", textAlign: "left" };
  const updated = figures && Number.isFinite(d.at)
    ? clockTime(d.at) // v18.15.0: the restaurant's clock
    : null;
  return (
    <Collapsible
      title="Messages and cost"
      subtitle="What Meta counts and charges for this WhatsApp account, asked from Meta each time this opens."
      summary={summary}
      open={open}
      onToggle={toggle}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: SP.tight, paddingTop: SP.tight }}>
        {/* v18.14.0 (correction 35, Patryk): the answer alone, so Refresh under it glides. */}
        <AutoHeight><div style={{ display: "flex", flexDirection: "column", gap: SP.tight }}>
        {figures ? (
          <>
            <div style={text}>
              <strong>{monthName(d.months.thisStart)} so far:</strong> {usageLine(d.this, d.currency)}
            </div>
            <div style={text}>
              <strong>{monthName(d.months.lastStart)}:</strong> {usageLine(d.last, d.currency)}
            </div>
            {d.this.entryPoint > 0 || d.last.entryPoint > 0 ? (
              <div style={faint}>
                Also free and not counted toward the {FREE_TIER_MONTHLY.toLocaleString("en-GB")}: {countLabel(d.this.entryPoint, "message", "messages")} this month and {countLabel(d.last.entryPoint, "message", "messages")} last month, sent inside a free entry point&rsquo;s window.
              </div>
            ) : null}
            <div style={faint}>
              Meta&rsquo;s own figures for messages it delivered. They are approximate, can lag by a few hours and may differ slightly from the invoice. The first {FREE_TIER_MONTHLY.toLocaleString("en-GB")} replies each month are free.
            </div>
          </>
        ) : null}
        {d && d.mock ? (
          <div style={text}>Sending is in mock mode on this deployment, so there is nothing at Meta to count.</div>
        ) : null}
        {d && !d.mock && d.configured === false ? (
          <div style={text}>No WhatsApp Business account to ask about yet. Connect the Business app, or set META_WABA_ID in this deployment&rsquo;s environment variables and redeploy.</div>
        ) : null}
        {loading && !d ? <div style={text}><BusyMark />Asking Meta…</div> : null}
        {usage.status === "error" ? (
          <InlineAlert tone={ALERT_TONES.warn.tone} tint={ALERT_TONES.warn.tint}>
            Couldn&rsquo;t get the figures: {usage.error}.
          </InlineAlert>
        ) : null}
        </div></AutoHeight>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: SP.base, paddingTop: SP.tight }}>
          {updated ? <span style={faint}>Updated at {updated}</span> : null}
          <button type="button" className="mgt-hover-scale mgt-press" disabled={loading} aria-busy={loading}
            onClick={function () { usage.load(); }}
            title="Ask Meta again for this month's WhatsApp figures"
            /* v19.0.0 (Patryk): at the right, after the time it last asked. */
            style={mkBtn({ minHeight: H.control, marginLeft: "auto" })}>
            {loading ? <><BusyMark />Asking…</> : "Refresh"}
          </button>
        </div>
      </div>
    </Collapsible>
  );
}

// ── Business app connection (v18.9.0) ───────────────────────────────────────
// Whether MGT is linked to the WhatsApp Business app on the restaurant phone,
// read from `waLink` (written by api/wa-onboard.js and by Meta's webhooks),
// and the door to /wa-connect, the page that links it. Admins only, as the
// endpoint is (assertWaAdmin asks the same isAdminEntry).
//
// The sentences are `connectionLines` (lib/wa-coexist.js). The one thing this
// adds is wa-config's `phoneNumberIdMatches`: META_PHONE_NUMBER_ID names the
// number replies are SENT from, and after a connection it must be set to the
// connected number's id by hand, in Vercel. `false` is the only answer that
// warns; `null` (nothing to compare, or the dev server, which has no functions)
// says nothing.
//
// The link opens a new tab: the page is a separate document with its own CSP,
// and the app stays where it was.
//
// It opens ITSELF when something needs an admin (`attention`: not connected,
// or the mismatch). Not through `defaultOpen`, which Collapsible reads once:
// wa-config's answer arrives after the first render (useIntegrationStatus
// starts at null), so a connected number with the wrong env id opened closed,
// with its warning hidden inside (/find-animation-opportunities, v18.9.0).
// The rising edge opens it, during render (TagListEditor's `seenLabel`
// shape); nothing closes it, so a section the admin opened stays open.
function BusinessAppSection({ waLink }) {
  const { status } = useIntegrationStatus();
  const { state, lines } = connectionLines(waLink, todayStr());
  const mismatch = !!(status && status.phoneNumberIdMatches === false);
  const attention = state !== "connected" || mismatch;
  const [open, setOpen] = useState(attention);
  const [sawAttention, setSawAttention] = useState(attention);
  if (attention !== sawAttention) { setSawAttention(attention); if (attention) setOpen(true); }
  const summary = state === "connected" ? "Connected" : state === "disconnected" ? "Disconnected" : "Not connected";
  const text = { fontSize: T.body, color: "var(--text-primary)", textAlign: "left" };
  return (
    <Collapsible
      title="Business app connection"
      subtitle="MGT and the WhatsApp Business app on the restaurant phone, on one number. Admins only."
      summary={summary}
      open={open}
      onToggle={setOpen}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: SP.tight, paddingTop: SP.tight }}>
        {state === "disconnected" ? <InlineAlert>{lines[0]}</InlineAlert> : null}
        {lines.slice(state === "disconnected" ? 1 : 0).map(function (line) {
          return <div key={line} style={text}>{line}</div>;
        })}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: SP.base, paddingTop: SP.tight }}>
          <a className="mgt-hover-scale mgt-press" href="/wa-connect" target="_blank" rel="noopener"
            title="Connect the restaurant's WhatsApp Business app, in a new tab"
            style={mkBtn({ minHeight: H.control, boxSizing: "border-box", textDecoration: "none", display: "inline-flex", alignItems: "center", justifyContent: "center" })}>
            {state === "none" ? "Connect the Business app" : "Connect again"}
          </a>
          <span style={{ fontSize: T.micro, color: "var(--text-muted)", textAlign: "left", flex: "1 1 200px" }}>
            Opens in a new tab. Have the restaurant phone at hand: Meta asks for it on the way.
          </span>
        </div>
        {/* UNDER the link, never above it: wa-config answers after the section
            has drawn, and above, the warning pushed the link down by its own
            height as it arrived (DESIGN.md's rule for the armed confirm's
            sentence, for the same reason: nothing moves the control). It
            arrives without a press, so `speed="move"`. */}
        <Reveal show={mismatch} speed="move">
          <div style={{ paddingTop: SP.tight }}>
            <InlineAlert tone={ALERT_TONES.warn.tone} tint={ALERT_TONES.warn.tint}>
              META_PHONE_NUMBER_ID in this deployment is not the connected number&rsquo;s id. Replies from MGT go out from the number that variable names: set it to {waLink && waLink.phoneNumberId ? waLink.phoneNumberId : "the connected id"} in Vercel and redeploy.
            </InlineAlert>
          </div>
        </Reveal>
      </div>
    </Collapsible>
  );
}

// ── Settings modal body — tab bar + active tab content ──────────────────────
// Tab state lives in BookingApp (so it persists across modal close/reopen if
// desired — currently it's reset on close by the parent). Reminder list
// state and handlers are also threaded from BookingApp.
export function SettingsContent({
  tab, setTab,
  // v19.1.0: where the tab bar is drawn, the window's pinned header (App's node).
  tabsSlot,
  // v18.0.0 phase 3 — the Admin tab. `can` is what filters the tab list, and
  // it is the SAME function useKeyboardShortcuts filters the ←/→ cycle with.
  can, isAdmin, myUid, roleRows, roles, enforceRoles, onSetEnforceRoles,
  // v18.0.0 phase 4 — the module registry. `moduleWarning(id)` is App's, not
  // the registry's: only App can count what a module holds.
  modules, hasModule, onSetModule, moduleWarning,
  onSetRole, onRemoveUser, onInvite, onWithdrawInvite, onApplyInvite,
  onOpenCapabilities,
  // v18.0.0 session 8: the activity log opens from the Admin tab, above this
  // overlay — App owns the modal, this only carries the door handle down.
  onOpenActivity,
  // v18.15.0: the crash trail's count, on the Admin tab and its "Open the log".
  newCrashes, moreCrashes,
  customerSeek,
  // v19.0.3: the customer whose card opens on arrival (the form's "+ N earlier").
  customerSeekKey,
  activityRetentionDays,
  onSetActivityRetention,
  waRetentionDays,
  onSetWaRetention,
  // v19.0.0 phase 5: when PIN devices lock (settings/admin.pinLock).
  pinLock,
  onSetPinLock,
  // Phase 11: the PIN devices connected now, and Lock all PIN devices.
  presence,
  presenceKey,
  online,
  onLockAllPin,
  appVersion,
  isDark,
  onToggleDark,
  autoTheme,
  onToggleAutoTheme,
  appWidth,
  onSetAppWidth,
  appWidthFit,
  onToggleAppWidthFit,
  fitHeight,
  onSetFitHeight,
  reduceMotion,
  swEnabled,
  onToggleSw,
  onToggleReduceMotion,
  planGestures,
  planAvail,
  onTogglePlanAvail,
  navLocked,
  splitEnabled,
  onToggleSplitEnabled,
  onToggleNavLock,
  onTogglePlanGestures,
  tlSettings,
  onSetTlSetting,
  largeText,
  onToggleLargeText,
  indoorTint,
  onToggleIndoorTint,
  cellBook,
  onToggleCellBook,
  vibrateOnDrag,
  onToggleVibrate,
  dragHold,
  onSetDragHold,
  weekHours,
  onSaveDayHours,
  onSaveAllDays,
  exceptions,
  onOpenSpecialDay,
  weekRange,
  splitHour,
  shiftsEnabled,
  onSaveShifts,
  optimizerCutoff,
  optimizerAutoSwitch,
  onSaveOptimizer,
  bookingDefaults,
  onSaveBookingDefaults,
  generalSettings,
  onSaveGeneralSettings,
  onBackup,
  backupStatus,
  recurring,
  onSetRecurringEnabled,
  onSetRecurringHorizon,
  onUpdateRule,
  onRemoveRule,
  layout,
  onSaveLayout,
  bookings,
  waitlist,
  onDeleteCustomer,
  vouchers,
  voucherDefaults,
  onIssueVoucher,
  onVoidVoucher,
  onSaveVoucherDefaults,
  // v18.5.0: the tag list (settings/tags — useTagSettings)
  tagList,
  onSaveTagList,
  tagError,
  onClearTagError,
  // v18.5.0: App's guest-tag map and the tap that changes one customer's tags
  guestTags,
  onSetCustomerTag,
  reminders,
  onAddReminder,
  onEditReminder,
  onDeleteReminder,
  onToggleReminder,
  onDirty,
  // WA sandbox (settings/whatsapp — useWaSettings)
  waSettings,
  onSaveWaSettings,
  // v18.9.0: the Business app connection (useWhatsApp's `waLink` listener)
  waLink
}) {
  // v17.8.0 unsaved-changes guard. Settings holds drafts that commit on BLUR
  // (GsTextField) or on an explicit Add/Rename (LayoutTabContent), so closing
  // the modal mid-edit silently dropped them. Each holder reports its own
  // dirtiness by id; this aggregates them into the ONE boolean App needs.
  //
  // A Set of ids rather than a counter: an unmounting field always clears its
  // own entry, so a tab switch (which unmounts the whole body) cannot leave a
  // phantom count behind and strand `beforeunload` armed.
  // Initialised inline rather than lazily: reading `.current` during render to
  // lazy-init trips react-hooks/refs, and Settings renders rarely enough that
  // the discarded Set per render is free.
  const dirtyIdsRef = useRef(new Set());
  const reportDirty = useCallback(function (id, on) {
    const set = dirtyIdsRef.current;
    const had = set.size > 0;
    if (on) set.add(id); else set.delete(id);
    const has = set.size > 0;
    if (has !== had && onDirty) onDirty(has);
  }, [onDirty]);
  // Closing Settings entirely must never leave the flag set. The Set is copied
  // into a local first — the standard react-hooks/exhaustive-deps fix for
  // touching a ref from a cleanup, and safe here because useRef hands back the
  // same object for the component's whole life.
  useEffect(function () {
    const set = dirtyIdsRef.current;
    return function () { set.clear(); if (onDirty) onDirty(false); };
  }, [onDirty]);

  // v19.0.0 phase 3: the admin's password opens PIN login's device half once per
  // visit. Kept here, above the tab bodies, which unmount on a tab switch, so
  // switching tabs does not ask again and closing Settings forgets it.
  const [pinUnlocked, setPinUnlocked] = useState(false);

  // v17.9.1: the modal's scroll port is reset in `selectTab` below, BEFORE the
  // tab state changes. See that handler for why the ordering is load-bearing.
  const overlayScroll = useOverlayScroll();

  // v17.9.1: reset the scroll port BEFORE swapping the tab, and do it here in the
  // handler rather than in a layout effect. Both halves matter.
  //
  // WHY reset at all: with the body scrolled 400px in a 2226px tab, switching to
  // a 321px tab left `scrollTop` pinned at 400 for ~270ms while the height
  // animated, and then — the instant `scrollHeight` fell below `scrollTop +
  // clientHeight` — the browser FORCE-CLAMPED it 400 -> 281 -> 34 -> 0. That
  // involuntary late clamp is the reported "jump". It is the SCROLL moving, not
  // the height, which is why fixing the height animation alone did not resolve it.
  //
  // WHY in the handler and not a layout effect: writing `scrollTop` forces a
  // synchronous layout. In a layout effect that write lands AFTER AutoHeight has
  // already set the new height (child effects run first), so the forced recalc
  // settles the new height before the browser has painted the old one — and the
  // height transition then has nothing to animate FROM. Measured: it snapped
  // 2226 -> 321 in a single frame. Resetting here happens while the OLD, tall
  // content is still mounted, where scrollTop 0 is valid and cheap, and React's
  // re-render then follows with nothing forcing a flush mid-transition.
  function selectTab(t) {
    if (overlayScroll) overlayScroll.scrollToTop();
    setTab(t);
  }

  // ── v18.0.0 phase 3: a tab that DISAPPEARS must not strand the reader ──────
  // The Admin tab is capability-gated, so the active tab can stop existing
  // while it is open — an admin demoted from another device, or enforcement
  // switched on. Two halves, and both are needed: `cur` is derived so the body
  // never renders empty for even one frame, and the effect corrects the STATE
  // so the ←/→ cycle (which reads `settingsTab` in App) does not keep pointing
  // at a tab that is gone.
  const tabs = visibleTabs(can, hasModule);
  // The fallback is the first VISIBLE tab, not a hard-coded "general" — v18.0.0
  // gated `general` itself on `settingsWrite`, so a literal there would have
  // reset a staff account onto a tab that is not in its own tab bar. The list
  // is never empty: `shortcuts` and `app` carry no capability at all.
  const fallback = tabs.length ? tabs[0].id : "shortcuts";
  const cur = tabs.some(function (t) { return t.id === tab; }) ? tab : fallback;
  useEffect(function () { if (cur !== tab) setTab(cur); }, [cur, tab, setTab]);

  let content;
  if (cur === "admin") {
    content = <AdminTabContent
      can={can} isAdmin={isAdmin} myUid={myUid} rows={roleRows}
      enforceRoles={enforceRoles} onSetEnforceRoles={onSetEnforceRoles}
      modules={modules} onSetModule={onSetModule} moduleWarning={moduleWarning}
      onSetRole={onSetRole} onRemoveUser={onRemoveUser} onInvite={onInvite}
      onWithdrawInvite={onWithdrawInvite} onApplyInvite={onApplyInvite}
      onOpenCapabilities={onOpenCapabilities} onOpenActivity={onOpenActivity} newCrashes={newCrashes} moreCrashes={moreCrashes} retentionDays={activityRetentionDays} onSetRetention={onSetActivityRetention}
      waRetentionDays={waRetentionDays} onSetWaRetention={onSetWaRetention}
      pinLock={pinLock} onSetPinLock={onSetPinLock}
      roles={roles} presence={presence} presenceKey={presenceKey} online={online} onLockAllPin={onLockAllPin}
      pinUnlocked={pinUnlocked} onPinUnlock={function () { setPinUnlocked(true); }} onDirty={reportDirty} />;
  } else if (cur === "app") {
    content = <AppTabContent isDark={isDark} onToggleDark={onToggleDark} autoTheme={autoTheme} onToggleAutoTheme={onToggleAutoTheme} appWidth={appWidth} onSetAppWidth={onSetAppWidth} appWidthFit={appWidthFit} onToggleAppWidthFit={onToggleAppWidthFit} fitHeight={fitHeight} onSetFitHeight={onSetFitHeight} reduceMotion={reduceMotion} onToggleReduceMotion={onToggleReduceMotion} swEnabled={swEnabled} onToggleSw={onToggleSw} planGestures={planGestures} onTogglePlanGestures={onTogglePlanGestures} planAvail={planAvail} onTogglePlanAvail={onTogglePlanAvail} navLocked={navLocked} onToggleNavLock={onToggleNavLock} splitEnabled={splitEnabled} onToggleSplitEnabled={onToggleSplitEnabled} tlSettings={tlSettings} onSetTlSetting={onSetTlSetting} largeText={largeText} onToggleLargeText={onToggleLargeText} indoorTint={indoorTint} onToggleIndoorTint={onToggleIndoorTint} cellBook={cellBook} onToggleCellBook={onToggleCellBook} vibrateOnDrag={vibrateOnDrag} onToggleVibrate={onToggleVibrate} dragHold={dragHold} onSetDragHold={onSetDragHold} />;
  } else if (cur === "general") {
    content = <GeneralTabContent can={can} appVersion={appVersion} weekHours={weekHours} onSaveDayHours={onSaveDayHours} onSaveAllDays={onSaveAllDays} exceptions={exceptions} onOpenSpecialDay={onOpenSpecialDay} weekRange={weekRange} splitHour={splitHour} shiftsEnabled={shiftsEnabled} onSaveShifts={onSaveShifts} optimizerCutoff={optimizerCutoff} optimizerAutoSwitch={optimizerAutoSwitch} onSaveOptimizer={onSaveOptimizer} bookingDefaults={bookingDefaults} onSaveBookingDefaults={onSaveBookingDefaults} generalSettings={generalSettings} onSaveGeneralSettings={onSaveGeneralSettings} onBackup={onBackup} backupStatus={backupStatus} recurring={recurring} onSetRecurringEnabled={onSetRecurringEnabled} onSetRecurringHorizon={onSetRecurringHorizon} onUpdateRule={onUpdateRule} onRemoveRule={onRemoveRule} onDirty={reportDirty} />;
  } else if (cur === "layout") {
    content = <LayoutTabContent layout={layout} onSaveLayout={onSaveLayout} bookings={bookings} onDirty={reportDirty} />;
  } else if (cur === "customers") {
    // v16.0.0: customer management (phone-derived index; delete-all-data).
    // v18.5.0: the tag list is edited here too, behind `settingsWrite` (the
    // tab itself is open to every account; the list's rule is not).
    content = <CustomersTabContent key={(customerSeek || "") + "|" + (customerSeekKey || "")} seekQuery={customerSeek || ""} seekKey={customerSeekKey || null} bookings={bookings} waitlist={waitlist} onDeleteCustomer={onDeleteCustomer} regularMinDefault={generalSettings ? generalSettings.regularMin : 2}
      tagList={tagList} onSaveTagList={onSaveTagList} tagError={tagError} onClearTagError={onClearTagError} canEditTags={can("settingsWrite")} onDirty={reportDirty}
      guestTags={guestTags} onSetCustomerTag={onSetCustomerTag} canEditGuestTags={can("bookingEdit")}
      whatsappOn={typeof hasModule === "function" && hasModule("whatsapp")} />;
  } else if (cur === "vouchers") {
    // v18.0.0: gift vouchers — the records AND their configuration, because a
    // voucher setting is edited where vouchers are.
    content = <VouchersTabContent vouchers={vouchers} bookings={bookings} roles={roles} currency={generalSettings ? generalSettings.currency : "€"} voucherDefaults={voucherDefaults} onIssue={onIssueVoucher} onVoid={onVoidVoucher} onSaveDefaults={onSaveVoucherDefaults} />;
  } else if (cur === "whatsapp") {
    // v18.0.0 phase 5: `cur`, not `tab`. The sandbox tested the RAW requested
    // tab, which was safe there only because SETTINGS_TABS spliced this id out
    // of existence in a non-sandbox build. Under the module gate the id is real
    // and merely hidden, so `tab` would render the WhatsApp settings for a
    // restaurant whose module is off. `cur` is the id validated against
    // `visibleTabs`; it is the gate, and every other branch here uses it.
    content = <WhatsAppTabContent waSettings={waSettings} onSaveWaSettings={onSaveWaSettings} isAdmin={isAdmin} waLink={waLink} can={can} />;
  } else if (cur === "reminders") {
    content = (
      <RemindersTabContent
        reminders={reminders}
        onAdd={onAddReminder}
        onEdit={onEditReminder}
        onDelete={onDeleteReminder}
        onToggle={onToggleReminder}
      />
    );
  } else {
    // v18.2.0 (S8): the sheet lists a key only where it works — the inbox keys
    // follow the WhatsApp module, as `useKeyboardShortcuts` does.
    content = <ShortcutsContent whatsappOn={typeof hasModule === "function" && hasModule("whatsapp")} />;
  }
  const tabBar = (
    <TabBar
      tabs={tabs}
      current={cur}
      onSelect={selectTab}
      alerts={newCrashes > 0 ? { admin: { n: newCrashes, plus: !!moreCrashes, srText: newCrashesWord(newCrashes, !!moreCrashes) } } : null}
    />
  );
  return (
    <div>
      {tabsSlot ? createPortal(tabBar, tabsSlot) : null}
      {/* v15.8.0: tab body eases its height (AutoHeight) + crossfades on switch
          (key+mgt-fade-in) — the modal card follows the eased height. */}
      {/* v17.9.1: `watch={tab}` — a tab switch replaces the whole body, and the
          ResizeObserver that normally drives AutoHeight fires one frame too late
          for that, so the new tab painted at full height and the panel then
          snapped shut and re-grew. See AutoHeight. */}
      <AutoHeight watch={cur}>
        <div key={cur} className="mgt-fade-in">{content}</div>
      </AutoHeight>
    </div>
  );
}

// CogIcon moved to SettingsChrome.jsx (v17.1.0 — see the re-export above).
