// src/components/ManualModal.jsx
// Modal for manually assigning tables to a booking. Used in two places:
//
//   1. Editing an existing booking — `onSave` persists to Firebase via
//      `manualAssign` in BookingApp, including any swap-busy reassignments.
//
//   2. The booking form's Assign, for a new booking and (v18.4.9) for an edit
//      — `onSave` only updates the form's draft state (manualTables +
//      swapAffected); the booking itself is saved when the user submits.
//
// Swap-busy mode lets the host take tables from existing non-seated
// bookings — those bookings will then be rescued via the auto optimizer in
// `manualAssign`. Seated bookings are never swappable (host is responsible
// for not dispossessing seated guests).
//
// Keyboard shortcuts (scoped to this modal — handler unbinds on close):
//   S     → toggle Swap busy (clears selection if turning on)
//   C     → clear selected tables
//   Enter → primary action (Assign / Swap & Assign) when selection is valid
// S/C are suppressed when focus is on an input/textarea/select. Modifier
// keys (Ctrl/Meta/Alt) always pass through so OS shortcuts keep working.
//
// Phase B2 (v15-refactor): extracted from App.jsx and converted RC() → JSX.
// Behaviour, output markup, and all inline styles are byte-identical to the
// original.
//
// Phase C1 (v15-refactor): the local `getCapOf` is now imported as
// `comboCapBest` from booking-logic.js. Same algorithm, single canonical
// source. The duplicate in WalkinForm has been replaced with the same import.

import { useState, useEffect, useRef } from "react";
import { S, BTN, R, M, T, FW, H, ALL_TABLES } from "../lib/constants";
import { isTyping } from "../lib/keyboard";
import {
  toMins, toTime, overlaps, canAssign, getBlockSlots, getBusy, comboCapBest, bookEnd, padEnd, guestsLabel, togglePick
} from "../lib/booking-logic";
import { Overlay, ModalTitle, Toggle, mkBtn, mkSolidBtn, AutoHeight, Reveal, RowSlot } from "./atoms";
import { AlertPanel, AlertRow } from "./AlertPanel";
import { SwapIcon } from "./Icons";
import { TableGrid } from "./TableGrid";
import { sameDraft } from "../lib/drafts";
import { keyHint } from "../lib/shortcuts";
import { useWideCard } from "../hooks/useWideCard";
import { WIDE_CARD_W } from "../lib/compact-shell";

export function ManualModal({ booking, bookings, onSave, onClose, onDirty, titleText, blocks = [] }) {
  const wide = useWideCard();
  // v18.2.0: seeded with the tables the layout HAS. A booking reaching this
  // picker from the strip's "Not on the grid" row can hold a table id that no
  // longer exists, and seeding it verbatim pre-selected a phantom the grid below
  // cannot draw or deselect: "Selected: 1 · Capacity: 0". `ALL_TABLES` is a live
  // binding, read here at mount, which is the call time it needs.
  const [selected, setSelected] = useState(function () {
    const known = new Set(ALL_TABLES.map(function (t) { return t.id; }));
    return booking && booking.tables ? booking.tables.filter(function (t) { return known.has(t); }) : [];
  });
  const [swapBusy, setSwapBusy] = useState(false);
  // v18.6.1: why the last tap was refused by a pick rule. An accepted tap clears
  // it, and it is tied to the selection it was refused on, so a change by any
  // other route (Clear, the swap switch) hides it too. Both are needed: a note
  // raised on "10" came back the next time the selection was 10 again (DEV).
  const [pickNote, setPickNote] = useState(null);

  // v17.5.0 (unsaved-changes guard): the table picks live HERE, not in App, so
  // dirtiness is REPORTED upward rather than App reaching in. The baseline is
  // the selection this modal mounted with; going through `sameDraft` (rather
  // than an ad-hoc array compare) keeps ONE dirtiness rule across all three
  // guarded surfaces — in particular pick ORDER is irrelevant, so deselecting
  // and reselecting the same tables is not an edit.
  const baselineSel = useRef(selected);
  useEffect(function () {
    if (onDirty) onDirty(!sameDraft({ tables: selected }, { tables: baselineSel.current }));
  }, [selected, onDirty]);
  // Separate unmount-only cleanup: a closed modal must never leave the parent's
  // flag — and therefore the beforeunload listener — armed. Kept out of the
  // effect above so a plain selection change doesn't churn false→true.
  useEffect(function () {
    return function () { if (onDirty) onDirty(false); };
  }, [onDirty]);
  // Lint cleanup (2026-07-24): the null guard used to sit HERE — above the
  // keyboard useEffect below — so a mounted instance whose `booking` turned
  // null would change the hook count (the v16.4.0 ListView crash class). The
  // guard moved below the effect; `bk` null-proofs the derivations in between.
  const bk = booking || {};

  // ── Derived context (recomputed every render — same as original) ──────────
  const needed = bk.size || 2;
  const s = toMins(bk.time || "13:00");
  // v17.6.0: the query window's end carries the turnaround buffer, and each
  // other booking's slot end does too (bookEnd) — so the picker greys out a
  // table whose previous party leaves within the separation time. Off by
  // default (TURN_BUFFER 0), in which case both are the plain end as before.
  const e = padEnd(s + (bk.duration || 90));
  // v16.0.0 follow-up: completed bookings are excluded — a completed visit is
  // over (its guests left; its duration is frozen at the completion moment), so
  // it must neither read as busy NOR be swappable. This is what lets a seated
  // booking move onto a table whose earlier party has been marked Completed
  // (previously the two PAST windows overlapped and the grid showed it busy).
  // Matches the optimizer, which already ignores completed via isActive.
  const otherBookings = bookings.filter((b) =>
    b && b.id !== bk.id && b.date === bk.date && b.status !== "cancelled" && b.status !== "completed" && (b.tables || []).length > 0
  );
  const otherSlots = otherBookings.map((b) => ({
    tables: b.tables || [],
    s: toMins(b.time),
    e: bookEnd(b),
    status: b.status,
    id: b.id,
    name: b.name
  })).concat(
    getBlockSlots(blocks, bk.date).map((sl) => ({ ...sl, status: "blocked", id: "__block__", name: "Blocked" }))
  );
  const busy = getBusy(otherSlots, s, e);
  const seatedBusy = new Set();
  otherSlots.forEach((sl) => {
    if (!overlaps(s, e, sl.s, sl.e)) return;
    if (sl.status === "seated") sl.tables.forEach((id) => seatedBusy.add(id));
  });

  // Compute the capacity of a chosen subset using "best-subset greedy"
  // matching — see booking-logic.js#comboCapBest for the algorithm.
  // Local alias keeps existing call sites readable.
  const getCapOf = comboCapBest;

  // Toggle a table on/off: togglePick (booking-logic.js) is the plan. It
  // auto-prunes the selection so the host doesn't accumulate redundant tables
  // once `needed` is met, and refuses a set the layout's pick rules forbid,
  // with the rule as a sentence (the default: 10+13 without 11 and 12, the two
  // ends of the dining room), whether the tap adds a table or takes one out.
  function toggle(id) {
    if (!selected.includes(id) && busy.has(id) && !(swapBusy && !seatedBusy.has(id))) return;
    const plan = togglePick(selected, id, needed);
    if (plan.refuse) { setPickNote({ text: plan.refuse, at: selected.join("|") }); return; }
    setPickNote(null);
    setSelected(plan.tables);
  }

  // Bookings that will lose tables to this swap (informational — actual
  // reassignment runs in manualAssign after the user confirms).
  const affectedBookings = [];
  if (swapBusy && selected.length > 0) {
    otherSlots.forEach((sl) => {
      if (!overlaps(s, e, sl.s, sl.e) || sl.status === "seated") return;
      const taken = sl.tables.filter((id) => selected.includes(id));
      if (taken.length > 0) affectedBookings.push({ name: sl.name, id: sl.id, tables: taken });
    });
  }

  const cap = getCapOf(selected);
  // For conflict-checking, in swap mode we ignore non-seated bookings
  // (because they'll be reassigned away) — only seated bookings still
  // genuinely block us.
  const slotsForConflict = otherSlots.filter((sl) => !swapBusy || sl.status === "seated");
  const conflict = selected.length >= 2 && !canAssign(selected, slotsForConflict, s, e);
  const ok = selected.length > 0 && cap >= needed && !conflict;
  const pickSaid = pickNote && pickNote.at === selected.join("|") ? pickNote.text : null;
  const summaryColor = pickSaid ? "var(--warn-text)" : conflict ? "var(--danger-text)" : ok ? "var(--success-text)" : "var(--warn-text)";
  const summaryText = pickSaid ? pickSaid : selected.length === 0
    ? "Select tables below."
    : conflict
      ? "Conflict: cannot use these tables together."
      : "Capacity: " + cap + (cap >= needed ? " (fits " + guestsLabel(needed) + ")" : " — need " + guestsLabel(needed));
  const isSwapping = affectedBookings.length > 0;
  const assignLabel = isSwapping ? "Swap & Assign" : "Assign";
  // v16.4.0 (Patryk): active swap-busy panel was pale peach + warn-text — low
  // contrast (esp. dark). Now an orange fill with WHITE text so it reads cleanly
  // in both themes. Follow-up: the original rgb(249,115,22) read too saturated —
  // desaturated ~30% (HSL S 95%→66%) to rgb(215,121,56), softer but still clearly
  // in the swap-cell / "Swap & Assign" orange family.
  // v17.8.0: was a hard-coded orange at 2.62:1 under white text, invisible to
  // the token audit. --app-warn-solid is the app's solid warn fill and is what
  // TableGrid's swap cells use, so the panel and the cells it describes finally
  // agree; the rim goes neutral per the solid-label convention.
  const swapBg = swapBusy ? "var(--app-warn-solid)" : S.bg;
  // v17.13.0 /code-review: the idle rim was a hard-coded white at 0.5, and the
  // colour rule's first pass MARKED it @fixed-fill — which asserts the surface
  // under it is theme-invariant. It is not: `S.bg` is "transparent", so the idle
  // panel shows the modal sheet, which flips. Measured, that rim is 1.00-1.04:1
  // against the light sheet (invisible) and 4.69:1 against the dark one. The
  // marker would have certified it forever. Both branches now take a token that
  // flips with the surface, which is what the busy branch already did.
  const swapBrd = "1px solid " + (swapBusy ? "var(--border-glass)" : "var(--border-soft)");
  const swapTitleClr = swapBusy ? "var(--text-on-accent)" : S.text;
  const swapSubClr = swapBusy ? "var(--text-on-accent)" : S.text;

  // Internal keyboard shortcuts. The listener is re-added on every render, so
  // Enter always saves the current picks. v18.3.2: it already was — the list
  // named `affectedBookings`, a new array on every render — so the list is gone
  // and the effect says what it does (InboxPanel's and WeekView's shape).
  useEffect(() => {
    function handler(ev) {
      // v17.4.0 /code-review: bail when there is no booking. The null guard sits
      // BELOW this effect (moving it above would change the hook count — the
      // v16.4.0 ListView crash class), so without this a mounted-but-null
      // instance would render nothing yet still swallow S and C app-wide via the
      // unconditional preventDefault below.
      if (!booking) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const k = ev.key;
      if (k === "Enter") {
        if (isTyping(ev.target) && ev.target.tagName === "TEXTAREA") return;
        if (ok) { ev.preventDefault(); onSave(selected, true, isSwapping ? affectedBookings : null); }
        return;
      }
      if (isTyping(ev.target)) return;
      if (k === "s" || k === "S") {
        ev.preventDefault();
        const next = !swapBusy;
        if (next) setSelected([]);
        setSwapBusy(next);
        return;
      }
      if (k === "c" || k === "C") {
        ev.preventDefault();
        setSelected([]);
        return;
      }
    }
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  if (!booking) return null; // moved below all hooks — see the note above


  // v14.4.1: assign/cancel row pinned via Overlay's `footer` slot (marginTop
  // dropped — the footer region's borderTop+padding separates it now).
  const footerEl=(
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      <button
        className="mgt-hover-scale"
        style={mkBtn({ minHeight: 44, padding: "10px 18px", background: BTN.quiet })}
        onClick={onClose}
        title={"Close the table picker, asking first if a table was picked" + keyHint("close")}
      >
        Back
      </button>
      <button
        disabled={!ok}
        onClick={() => { if (ok) onSave(selected, true, isSwapping ? affectedBookings : null); }}
        title={(isSwapping ? "Give the party these tables, moving the parties on them elsewhere" : "Give the party these tables, and keep them there") + keyHint("confirm")}
        className="mgt-hover-scale"
        style={mkSolidBtn(ok ? (isSwapping ? BTN.orange : S.accent) : "var(--btn-disabled)", {
          cursor: ok ? "pointer" : "not-allowed",
          // v17.14.0: muted ink while disabled — white on --btn-disabled measures
          // 1.30:1 in light, which is not dim but GONE. See index.html.
          color: ok ? "var(--text-on-accent)" : "var(--btn-disabled-ink)",
          boxShadow: ok ? "var(--shadow-btn-solid)" : "none"
        })}
      >
        {assignLabel}
      </button>
    </div>
  );

  // v19.3.0 (#5, Patryk): on a short screen the window is wide and shows every table at
  // once, so Swap busy stands beside Selected and not over the tables.
  const swapRow = (
    <div style={{
      marginBottom: wide ? 0 : 14, display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "10px 14px", borderRadius: R.card,
      background: swapBg, border: swapBrd,
      boxShadow: "var(--shadow-flat)",
      transition: "background-color " + M.tap + ", border-color " + M.tap
    }}>
      <div>
        <div style={{ fontSize: T.body, fontWeight: FW.bold, color: swapTitleClr }}>Swap busy</div>
        <div style={{ fontSize: T.small, color: swapSubClr, marginTop: 2 }}>
          Reassign confirmed bookings to other tables (not seated)
        </div>
      </div>
      <Toggle
        label="Swap busy"
        description={"Let a table that is taken be chosen, moving its party elsewhere" + keyHint("manualSwap")}
        on={swapBusy}
        onClick={() => {
          const next = !swapBusy;
          if (next) setSelected([]);
          setSwapBusy(next);
        }}
      />
    </div>
  );

  // v19.1.0 (Patryk): pinned with the title, so what is picked and whether it
  // seats the party stay in view while the tables scroll. Its own AutoHeight: on a
  // phone Clear wraps under the summary and the row grows.
  const headerEl = (
    <AutoHeight>
      <ModalTitle background="var(--accent)">{titleText || "Manual table assignment"}</ModalTitle>
      <div style={{ marginTop: 12, ...(wide ? { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14 } : null) }}>
      <div style={{
        padding: "12px 14px", borderRadius: R.card,
        background: "var(--bg-card)",
        border: "1px solid " + (conflict ? "var(--danger-border)" : ok ? "var(--suggest-border)" : "var(--border-soft)"),
        // v18.18.0 (Patryk): Clear keeps the right where a long selection wraps
        // it under the summary (DESIGN.md, "A control keeps its side"). It is a
        // RowSlot, whose own margin cancels the gap, so the summary takes the
        // slack (`marginRight: "auto"`) and the row packs to its end.
        display: "flex", alignItems: "center", justifyContent: "flex-end",
        gap: 8, flexWrap: "wrap",
        boxShadow: "var(--shadow-card)"
      }}>
        {/* v18.14.0 (correction 35, Patryk): as tall as Clear, because a horizontal
            fold cannot ease the row's height, which stepped 6px at both ends of it. */}
        <div style={{ minHeight: H.control, display: "flex", flexDirection: "column", justifyContent: "center", marginRight: "auto" }}>
          <div style={{ fontSize: T.lead, fontWeight: FW.bold, color: S.text }}>
            {"Selected: " + (selected.length ? selected.join(" + ") : "none")}
          </div>
          {/* v18.6.1: a status line. It is always mounted, so a refusal that
              replaces the capacity here is announced as well as shown. */}
          <div role="status" style={{ fontSize: T.body, color: summaryColor, fontWeight: FW.medium, marginTop: 2 }}>
            {summaryText}
          </div>
        </div>
        <RowSlot show={selected.length > 0} gap={8}>
          {selected.length > 0 ? (
            <button
              className="mgt-hover-scale mgt-press"
              style={mkBtn({ fontSize: T.body, padding: "6px 12px", background: BTN.quiet })}
              onClick={() => setSelected([])}
              title={"Clear the tables picked, to pick again" + keyHint("manualClear")}
            >
              Clear
            </button>
          ) : null}
        </RowSlot>
      </div>
      {wide ? swapRow : null}
      </div>
    </AutoHeight>
  );

  return (
    <Overlay onClose={onClose} footer={footerEl} header={headerEl} maxWidth={wide ? WIDE_CARD_W : undefined}>
      {/* v15.8.0: body eases its height (AutoHeight) so the Selected/Capacity box,
          Clear button and swap-warning grow/shrink smoothly instead of jumping. */}
      <AutoHeight>
      <div style={{ fontSize: T.body, color: S.text, marginBottom: 6, textAlign: "center" }}>
        {booking.name + " · " + guestsLabel(booking.size) + " · " + booking.time + "–" + toTime(e)}
      </div>
      {wide ? null : swapRow}
      {/* v17.15.2 (follow-up): the ninth banned triple — a titled list, so an
          AlertPanel. `SwapIcon` because the panel IS the swap it is warning
          about, the same icon the strip's reshuffle section wears. */}
      <Reveal show={isSwapping}>{isSwapping ? (
        <AlertPanel role="warn" icon={SwapIcon} title="Will reassign:" style={{ marginTop: 8, marginBottom: 8 }}>
          {affectedBookings.map((ab, i) => (
            <AlertRow key={ab.id} first={i === 0}>
              {ab.name + " — losing table " + ab.tables.join(", ")}
            </AlertRow>
          ))}
        </AlertPanel>
      ) : null}</Reveal>
      <TableGrid
        selected={selected}
        toggle={toggle}
        busy={busy}
        seatedBusy={seatedBusy}
        swapBusy={swapBusy}
        wide={wide}
      />
      </AutoHeight>
    </Overlay>
  );
}
