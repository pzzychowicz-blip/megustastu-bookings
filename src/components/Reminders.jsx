// src/components/Reminders.jsx
// The "Reminders" tab body in Settings — header row (count + "+ New
// reminder" button) and the list of reminder cards. Per-reminder edit /
// delete / toggle handlers are wired by SettingsContent which threads them
// through from BookingApp.
//
// `ReminderListItem` renders one card: text, times-and-recurrence summary,
// active toggle, Edit / Delete buttons. Fades to 55% opacity when inactive.
//
// The recurrence summary's weekday names are `WEEKDAY_SHORT` from lib/day.js —
// /code-review, v18.0.0 session 7: this file held a byte-identical copy.
// Note: ReminderEditor uses a different `DAY_LABELS` array (longer-form,
// Mon-first ordering) — they're kept separate by design, since one drives a
// summary string and the other drives a clickable day picker.
//
// Phase B3 (v15-refactor): extracted from App.jsx and converted RC() → JSX.
// Behaviour, output markup, and all inline styles are byte-identical to the
// original. `var DAY_SHORT_LABELS` (previously a top-level App.jsx constant)
// was co-located here as a module-level `const` (lib/day.js's WEEKDAY_SHORT
// since v18.0.0 session 7's /code-review).

import { BTN, R, T, FW, IC } from "../lib/constants";
import { Toggle, Reveal, mkBtn, mkDangerBtn, OutlineChip, PAUSED_FADE } from "./atoms";
import { FoldRows } from "./FoldRows";
import { TrashIcon } from "./Icons";
import { WEEKDAY_SHORT, formatDay } from "../lib/day";
import { countLabel } from "../lib/booking-logic";
import { keyHint } from "../lib/shortcuts";

// ── One reminder card ────────────────────────────────────────────────────────
// v18.2.0 phase 55: PAUSED_FADE moved to atoms (standing bookings share it).
// Phase 28 had typed it between `export` and this function, which exported
// the number and quietly un-exported the card.
export function ReminderListItem({ reminder, onEdit, onDelete, onToggle }) {
  const r = reminder;
  const rec = r.recurrence || {};
  let recText = "";
  if (rec.type === "once") {
    recText = "Once on " + formatDay(rec.date);
  } else if (rec.type === "weekly") {
    const ds = (rec.days || []).slice().sort((a, b) => a - b).map((i) => WEEKDAY_SHORT[i]);
    recText = "Weekly: " + ds.join(", ");
  }
  const timesText = (r.times || []).join(", ");
  // v17.15.4 wrote this expression inline on the `Toggle` below; v17.15.6 hoists
  // it, because the row has THREE controls rendered once per reminder and they
  // must not disagree about what the reminder is called. Its two guards are the
  // v17.15.4 ones and both are load-bearing:
  //   · `String(r.text || "(no text)")` — `{r.text}` renders NOTHING for an
  //     absent text, while a bare concat renders the word "undefined". DEV holds
  //     exactly one such legacy row (validateReminderDraft has required text
  //     since it shipped, so nothing can create another — the point is that the
  //     row is already in the data).
  //   · `.replace(/\s+/g," ")` — the text comes from a textarea and can contain
  //     newlines; collapsing them keeps the name one predictable line.
  // NOT truncated: two long reminders can share any prefix you would cut at, and
  // this is the only thing distinguishing their three controls from each other.
  const rname = String(r.text || "(no text)").replace(/\s+/g, " ").trim();

  return (
    <div style={{
      background: "var(--bg-soft)",
      border: "1px solid var(--border-soft)",
      borderRadius: R.card,
      padding: "12px 14px",
      marginBottom: 8,
      boxShadow: "var(--shadow-card)"
    }}>
      {/* v18.2.0 (the design critique, S5): a paused reminder fades its TEXT
          and says "Paused". The whole card was at 55%, Edit and Delete with
          it, so two buttons that work looked disabled (both measured
          `disabled` false). Standing bookings in General take the same look
          since phase 55 (they faded the name only and appended "· paused"). */}
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10, marginBottom: 6 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: T.lead, fontWeight: FW.bold, color: "var(--text-primary)", marginBottom: 2, wordBreak: "break-word" }}>
            <span style={{ opacity: r.active ? 1 : PAUSED_FADE }}>{r.text}</span>
            {r.active ? null : <OutlineChip tone="neutral" style={{ marginLeft: 8, verticalAlign: "middle" }}>Paused</OutlineChip>}
          </div>
          <div style={{ fontSize: T.body, color: "var(--text-muted)", opacity: r.active ? 1 : PAUSED_FADE }}>
            {timesText + "  ·  " + recText}
          </div>
        </div>
        {/* v17.15.4: the reminder's own text is what tells one row's switch from
            the next. v17.15.6 moved the expression to `rname` above — see there
            for the two guards — because Edit and Delete beside it needed the
            same name and a second copy is a second answer. */}
        <Toggle label={"Reminder: " + rname} description={"Pause or resume the reminder \u201c" + rname + "\u201d"} on={r.active} onClick={() => onToggle(r.id)} />
      </div>
      {/* v17.15.6: one Edit and one Delete PER REMINDER. v17.15.4 named the
          switch above and stopped at the switch, so a list of five reminders
          still offered five buttons called "Edit" and five called "Delete" —
          and Delete is the one control in this row where picking the wrong
          target cannot be undone.
          These HAVE visible text, so they take the 2.5.3 shape: the visible word
          LEADS and the reminder only disambiguates after it. */}
      {/* v19.0.0 (Patryk): at the right, under the switch. */}
      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
        <button
          onClick={() => onEdit(r)}
          aria-label={"Edit (" + rname + ")"}
          title={"Change the reminder \u201c" + rname + "\u201d: its text, times and days"}
          className="mgt-hover-scale"
          style={mkBtn({ fontSize: T.body, minHeight: 32, padding: "4px 12px", background: BTN.edit })}
        >
          Edit
        </button>
        {/* v18.2.0 phase 62: the app's one destructive look (mkDangerBtn),
            solid red with the trash mark — Patryk's call over the quiet tint
            phase 28 gave it. It opens the in-app confirmation, as before. */}
        <button
          onClick={() => onDelete(r.id)}
          aria-label={"Delete (" + rname + ")"}
          title={"Delete the reminder \u201c" + rname + "\u201d (asks first)"}
          className="mgt-hover-scale"
          style={mkDangerBtn({ fontSize: T.body, minHeight: 32, padding: "4px 12px" })}
        >
          <TrashIcon size={IC.control} />Delete
        </button>
      </div>
    </div>
  );
}

// ── Reminders tab body ───────────────────────────────────────────────────────
// Empty state: dashed-border placeholder with prompt text. List state: stack
// of ReminderListItem cards.
export function RemindersTabContent({ reminders, onAdd, onEdit, onDelete, onToggle }) {
  const list = reminders || [];
  // v18.14.0 (correction 32, Patryk): a reminder folds away, and the last one hands
  // over to the empty state, which opens as it goes.
  const listEls = (
    <>
    <FoldRows items={list} idOf={(r) => r.id}>{(r) => (
      <ReminderListItem reminder={r} onEdit={onEdit} onDelete={onDelete} onToggle={onToggle} />
    )}</FoldRows>
    <Reveal show={list.length === 0}><div style={{
      textAlign: "center",
      padding: "24px 14px",
      color: "var(--text-muted)",
      fontSize: T.body,
      background: "var(--bg-soft)",
      borderRadius: R.card,
      border: "1px dashed var(--border-soft)"
    }}>
      No reminders yet. Click &ldquo;+ New reminder&rdquo; to add one.
    </div></Reveal>
    </>
  );

  return (
    <div>
      {/* v18.18.0 (Patryk): New reminder keeps the right if the row wraps
          (DESIGN.md, "A control keeps its side"). */}
      <div style={{ display: "flex", alignItems: "center", marginBottom: 12, gap: 8, flexWrap: "wrap" }}>
        <div style={{ fontSize: T.body, color: "var(--text-muted)" }}>
          {countLabel(list.length, "reminder", "reminders")}
        </div>
        <button
          onClick={onAdd}
          title={"Make a new reminder" + keyHint("newReminder")}
          className="mgt-hover-scale"
          style={mkBtn({ minHeight: 36, padding: "6px 14px", background: "var(--accent)", marginLeft: "auto" })}
        >
          + New reminder
        </button>
      </div>
      {listEls}
    </div>
  );
}
