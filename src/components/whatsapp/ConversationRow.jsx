// src/components/whatsapp/ConversationRow.jsx
// One row in the conversation list: unread dot, customer display name (resolved
// from bookings by phone, else the number), an intent/draft/accepted tag, the
// relative time, and the last-message snippet. Archived rows render dimmed.
// v18.10.0: a reply typed and not sent replaces the snippet with "Draft: …"
// (this device's, for `draftOwner`, lib/wa-reply-drafts.js), as a messenger
// shows it.

import { useRef, useEffect } from "react";
import { conversationName, formatRelativeTime, isParsing, describeConversation, linkedStatus } from "../../lib/whatsapp";
import { R, T, FW, IC, ROW_FOLD, SP } from "../../lib/constants";
import { OutlineChip, RowSlot, BusyMark } from "../atoms";
import { WarnIcon, PencilIcon, DraftIcon, ArchiveIcon, MuteIcon } from "./WaIcons";
import { StatusIcon } from "../Icons";
import { useReplyDraft } from "../../hooks/useReplyDraft";

// v18.16.0: the ink of the linked booking's status mark. The mark's SHAPE is
// `StatusIcon`'s, the one status → mark source, so the status never rests on
// colour alone; the ink sorts the row at a glance: green for a booking that
// stands, amber for one still to confirm, red for a cancelled one, the row's
// quiet ink for one that is over. Each is registered on the row's three fills
// in tests/contrast.test.js.
const STATUS_INK = {
  pending: "var(--warn-text)",
  confirmed: "var(--success-text)",
  seated: "var(--success-text)",
  completed: "var(--text-secondary)",
  cancelled: "var(--danger-text)",
};

export function ConversationRow({ conv, active, onClick, bookings, contacts, flipId, selectMode, checked, roving = false, departing = false, draftOwner }) {
  // v18.2.0 (the design critique, W4): an unknown sender is named by the
  // FORMATTED number — this row showed the raw key ("+447811223344") while the
  // open conversation added "+44 7811223344" beside the same raw key. And a
  // match whose booking has no name (a walk-in) falls through to the number
  // rather than rendering an empty title, describeConversation's own rule.
  // v18.9.0: the name is `conversationName`'s — the phone's contact first.
  const { title: displayName, phoneLine } = conversationName(conv, bookings, contacts);
  const hasDraft = conv.draftStatus === "parsed" && conv.draftData;
  // v18.16.0: the linked booking's status NOW (`linkedStatus`), where this was
  // "a draft was once accepted", which stays true after the booking is cancelled.
  const linked = linkedStatus(conv, bookings);
  const intent = (conv.draftData && conv.draftData.intent) || null;
  // Not on the OPEN conversation: its box is right there, and the row would
  // change with every key. One line, so a draft's line breaks read as spaces.
  // Read here, per row, so a keystroke re-renders this row and not the list.
  const draft = useReplyDraft(draftOwner, conv.phoneKey);
  const draftLine = draft && !(active && !selectMode) ? draft.replace(/\s+/g, " ").trim() : "";

  // Parsing/typing tag (sandbox inbound path) takes visual priority — the
  // message is mid-parse, so the intent/draft tag isn't known yet.
  let tagEl = null;
  // The ink is --text-secondary, not --accent: at 10px bold, accent-on-row
  // measures 4.02:1 light / 3.62 dark, under the 4.5 a small label needs.
  // Nothing is lost — the DOT is what says "in progress", and the
  // accent was decorating a state the animation already announces.
  if (isParsing(conv)) tagEl = <OutlineChip title="Reading the message…" tone="neutral" style={{ marginLeft: 6 }}><BusyMark gap={SP.tight} />parsing…</OutlineChip>;
  else if (intent === "cancel") tagEl = <span title="Cancellation request" style={{ fontSize: T.body, marginLeft: 6, color: "var(--danger-text)", fontWeight: FW.semi, display: "inline-flex", alignItems: "center" }}><WarnIcon size={IC.inline} /></span>;
  else if (intent === "modify") tagEl = <span title="Modification request" style={{ fontSize: T.body, marginLeft: 6, color: "var(--warn-text)", fontWeight: FW.semi, display: "inline-flex", alignItems: "center" }}><PencilIcon size={IC.inline} /></span>;
  else if (hasDraft) tagEl = <span title="Draft booking parsed" style={{ marginLeft: 6, color: "var(--text-secondary)", display: "inline-flex", alignItems: "center" }}><DraftIcon size={IC.inline} /></span>;
  else if (linked && STATUS_INK[linked]) tagEl = <span title={"Booking " + linked} style={{ marginLeft: 6, color: STATUS_INK[linked], display: "inline-flex", alignItems: "center" }}><StatusIcon status={linked} size={IC.inline} /></span>;

  const archivedDimming = conv.archived ? 0.65 : 1;
  // In select mode the "active" highlight gives way to the checked highlight so
  // the row reads as selected, not opened.
  const selHi = selectMode && checked;
  const bg = selHi ? "var(--wa-row-active-bg)" : (active && !selectMode ? "var(--wa-row-active-bg)" : "var(--wa-row-bg)");
  const bgHover = bg === "var(--wa-row-active-bg)" ? "var(--wa-row-active-bg)" : "var(--wa-row-bg-hover)";
  const border = selHi ? "2px solid var(--wa-row-active-border)" : (active && !selectMode ? "2px solid var(--wa-row-active-border)" : "1px solid var(--wa-bubble-in-border)");
  const rowRef = useRef(null);
  // InboxPanel's ↑/↓ keyboard nav can move the selection to an off-screen row —
  // bring it into view. `block:"nearest"` is a no-op when the row is already
  // visible, so mouse clicks and the initial mount never cause surprise scroll.
  useEffect(() => {
    if (active && rowRef.current) rowRef.current.scrollIntoView({ block: "nearest" });
  }, [active]);

  return (
    <div
      ref={rowRef}
      data-flip-id={flipId}
      onClick={onClick}
      /* 17.15.0-wa-sandbox — reachable and announced, on prod's ListView
         pattern (v17.12.0).

         `role="listitem"`, NOT `role="button"`: in select mode this row holds a
         checkbox, and a button's children are PRESENTATIONAL in ARIA, so the
         checked state — the only thing select mode is about — would stop being
         announced at exactly the moment it matters. The same trade prod refused
         on the booking card.

         ONE roving tab stop, anchored on `activeKey`, which is what the panel's
         own ↑/↓ already moves. That is the whole reconciliation: the arrows are
         not a second keyboard model competing with this one, they ARE the model
         — they move the selection, and the tab stop follows the selection.

         A DEPARTING row is never the tab stop and is never focusable. It is
         mounted only so its Reveal can finish collapsing, it already carries
         `pointerEvents: none` for the same reason, and a tab stop on a row on
         its way out is a stop that vanishes under the keyboard.

         Enter and Space match the row's own click. The `target ===
         currentTarget` guard keeps a key pressed on the nested checkbox from
         also firing the row — the keyboard twin of the pointer-events guard. */
      role="listitem"
      tabIndex={departing ? -1 : (roving ? 0 : -1)}
      aria-label={describeConversation(conv, { bookings, contacts }) + (draftLine ? ", unsent draft" : "")}
      aria-current={active && !selectMode ? "true" : undefined}
      title={(selectMode ? "Select or unselect the conversation with " : "Open the conversation with ") + displayName}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        if (onClick) onClick();
      }}
      /* The v17.12.0 scroll trap: the browser focuses an element on mousedown
         and scrolling it into view is PART of focusing, so the row moves out
         from under the finger between press and release. `preventDefault` is
         not available here — it would kill selection of the phone number the
         row prints — so the row focuses ITSELF with preventScroll, which makes
         the browser's own focusing steps a no-op with nothing left to scroll. */
      onMouseDown={(e) => {
        if (departing || e.target.closest("button")) return;
        e.currentTarget.focus({ preventScroll: true });
      }}
      // v17.9.1: .mgt-ac-row, the app's one tint-on-hover class for a CONTAINER
      // of controls (the hover LIFT is for the controls themselves). This row
      // hand-rolled the same effect with useState + onMouseEnter/onMouseLeave,
      // which re-rendered every row the pointer crossed. Both colours go in as
      // custom properties because the resting fill is set INLINE here and an
      // inline background beats a stylesheet rule — which is why the class reads
      // --row-bg / --row-bg-hover instead of declaring a background of its own.
      className="mgt-ac-row"
      style={{ "--row-bg": bg, "--row-bg-hover": bgHover, cursor: "pointer", padding: "12px 14px", borderRadius: R.card, border, marginBottom: 6, boxShadow: (selHi || (active && !selectMode)) ? "var(--wa-row-active-glow)" : "var(--row-lift, var(--shadow-soft))", opacity: archivedDimming, display: "flex", alignItems: "center", gap: 10 }}
    >
      {/* v18.17.0 (Patryk): the checkbox eases in and out with select mode,
          where it appeared and went in one frame and the row's text jumped
          28px. A RowSlot, so closed it takes no room and the row's 10px gap
          comes and goes inside the ease; on the list's own ROW_FOLD. */}
      <RowSlot show={!!selectMode} gap={10} speed={ROW_FOLD}>{selectMode ? (
        <input /* @no-lift readOnly + pointerEvents:none — the ROW is the control, and this is painted state */
          type="checkbox"
          title={"Select or unselect the conversation with " + displayName}
          checked={!!checked}
          readOnly
          /* Not a tab stop. This checkbox is decorative in the strict sense —
             `readOnly`, `pointerEvents: none`, and the ROW is what toggles it —
             but a bare <input type="checkbox"> is natively focusable, so in
             select mode it put a stop on EVERY row: measured 18 tab stops in a
             list whose whole design is one. It stays in the accessibility tree
             (that is why the row is a listitem and not a button) and it still
             reports its checked state; it simply is not tabbed to. */
          tabIndex={-1}
          aria-label="Select conversation"
          style={{ flexShrink: 0, width: 18, height: 18, accentColor: "var(--accent)", pointerEvents: "none", cursor: "pointer" }}
        />
      ) : null}</RowSlot>
      <div style={{ flex: 1, minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
          {conv.unread
            ? <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--wa-unread-dot)", flexShrink: 0, boxShadow: "var(--wa-unread-ring)" }} />
            : <span style={{ width: 8, height: 8, borderRadius: "50%", background: "transparent", border: "1px solid var(--wa-bubble-in-border)", flexShrink: 0, boxSizing: "border-box" }} />}
          <span style={{ fontSize: T.lead, fontWeight: conv.unread ? FW.bold : FW.semi, color: "var(--text-primary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{displayName}</span>
          {tagEl}
          {/* v18.9.0: a muted ("Not a customer") thread wears the struck bell
              in the archive mark's place: it is archived too, and the mute is
              the thing worth knowing before opening it. */}
          {conv.muted
            ? <span title="Not a customer" style={{ marginLeft: 4, color: "var(--text-muted)", display: "inline-flex", alignItems: "center" }}><MuteIcon size={IC.inline} /></span>
            : conv.archived ? <span title="Archived" style={{ marginLeft: 4, color: "var(--text-muted)", display: "inline-flex", alignItems: "center" }}><ArchiveIcon size={IC.inline} /></span> : null}
        </div>
        <span style={{ fontSize: T.small, color: "var(--text-muted)", flexShrink: 0, fontWeight: FW.regular }}>{formatRelativeTime(conv.lastMessageAt)}</span>
      </div>
      {phoneLine ? <div style={{ fontSize: T.small, color: "var(--text-muted)", marginBottom: 2, marginLeft: 14 }}>{phoneLine}</div> : null}
      <div style={{ fontSize: T.body, color: conv.unread ? "var(--text-primary)" : "var(--text-muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginLeft: 14, fontWeight: conv.unread ? FW.medium : FW.regular }}>{draftLine
        /* "Draft:" in --success-text, not --accent: accent on this row
           measures under 4.5:1 at this size (see the parsing tag above), and
           green is the messenger's own word for it. Registered on the row's
           fills in tests/contrast.test.js. */
        ? <><span style={{ color: "var(--success-text)", fontWeight: FW.semi }}>Draft:</span> {draftLine}</>
        : (conv.lastMessageSnippet || "")}</div>
      </div>
    </div>
  );
}
