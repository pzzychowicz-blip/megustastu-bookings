// src/components/ActionMenu.jsx
// v19.0.3: moved here from components/whatsapp/ConversationMenu.jsx, unchanged
// but for two props, so the booking form can use the same ⋯ (Patryk: History and
// Delete in one menu, "as the one which exists in the WhatsApp inbox"). The form
// is in the startup bundle and the inbox is a lazy chunk, and a static import of
// anything under whatsapp/ from outside it puts the inbox back in the startup
// bundle (tests/inbox-lazy.test.js), so the menu lives here and the inbox's file
// is a wrapper. `busyIcon` is the turning mark the ⋯ swaps to while `busy` (the
// inbox passes its Re-check arrow; this file imports nothing from whatsapp/), and
// `above` opens the menu upward, for a ⋯ with nothing under it but a footer's edge
// (the booking form's): it hangs from the button's top on the popover pair that
// opens up (`mgt-pop-up-*`), from the corner beside it, as CountryPicker's does.
//
// Its history, as written in the inbox:
// v18.14.0 (correction 6, Patryk): the ⋯ at the far right of a conversation's
// header, and the menu under it. Re-check and Not a customer stood beside Archive,
// and on an archived thread Delete did too, four buttons competing for one glance.
// One action stays out (Archive, or Restore) and the rest are one tap further:
// `[Archive] [⋯]`, the order he chose.
// v18.16.0 (Patryk): Archive and Restore are rows here as well, so the header is
// the ⋯ alone. Restore then sits in one menu with Delete, which is why a hairline
// stands above the first red row: two groups, the one that keeps and the one
// that destroys. It is a `role="separator"`, which the arrow keys never land on,
// because they walk the `menuitem`s.
//
// It grows from the button that opened it and nothing dims, because nothing here
// is a decision about the whole screen, which is why it is neither `PopupShell`
// nor the List card's centred card. A tap anywhere else closes it, and that tap
// still does what it does. It is drawn in the tree rather than in a portal: the
// inbox is an `Overlay`, whose focus trap and `aria-modal` hold what is inside it.
//
// ── Keyboard ─────────────────────────────────────────────────────────────────
// A real ARIA menu. Enter or Space on the ⋯ opens it with focus on the first row
// (a tap does not move focus in: see `toggle`), ↑ ↓ Home End move, Tab leaves and
// closes, because the rows are `tabIndex={-1}`, and Escape closes it and hands
// focus back. It is one listener in the capture phase on `window`, for two reasons:
// a tap on iOS leaves focus on nothing, so no element of this component would see
// the key, and `useKeyboardShortcuts` would otherwise close the whole inbox on
// Escape. InboxPanel's own keys are on `window` in the capture phase as well, and
// nothing here can run before them, so they stand down while a menu is in the DOM.
//
// v18.16.0 (follow-up, Patryk): the inbox's WHATSAPP mark opens one too, holding
// Inbox, Archived, Simulator and Edit templates, so the title bar has room for the
// search. One menu, two triggers: the mark passes its own `trigger` (the button's
// content, which is then its name), a `label` for the menu, and `align="left"`,
// because it stands at the left edge and grows rightwards from its corner. Its
// Inbox and Archived rows are a choice of one, so they are `menuitemradio`s
// (`checked`): the slot the icon fills shows a tick on the open one and nothing on
// the other. `badge` is a row's count, `rule` a hairline above a row that is not
// red. A ⋯ that passes none of these is the menu it was.

import { Fragment, useEffect, useRef, useState } from "react";
import { BTN, FW, H, IC, M, R, S, SP, T } from "../lib/constants";
import { nextMenuIndex } from "../lib/keyboard";
import { mkBtn, Presence } from "./atoms";
import { MoreIcon, CheckIcon } from "./Icons";

const ROW = {
  display: "flex", alignItems: "center", gap: SP.mid, width: "100%", minHeight: H.touch,
  padding: "0 12px", border: "none", borderRadius: R.inset, fontSize: T.lead, fontWeight: FW.semi,
  fontFamily: "inherit", textAlign: "left", whiteSpace: "nowrap",
};

// The hairline above the first red row. Its margin is the menu's own padding, so
// the two groups stand as far from the rule as the rows do from the menu's edge.
const RULE = { height: 1, margin: SP.snug + "px 0", background: "var(--border-soft)" };

// A row's count, after its words: the pill the inbox's tabs carried. Its fill is the
// row's own (`badgeFill`), each registered in tests/contrast.test.js with
// --text-on-accent: the unread red, or the grey of a count that asks nothing.
const BADGE = { marginLeft: "auto", paddingLeft: SP.mid };
function RowBadge({ n, fill }) {
  return (
    <span style={BADGE}>
      <span style={{ display: "inline-block", fontSize: T.micro, fontWeight: FW.bold, padding: "0 6px", borderRadius: R.pill, background: fill || "var(--app-btn-grey)", color: "var(--text-on-accent)", lineHeight: 1.4 }}>{n}</span>
    </span>
  );
}

// `items`: { id, label, icon, onPick, title, danger, inactive, turning, checked,
// badge, badgeFill, rule, ariaLabel }. `ariaLabel` (v19.0.3) is for a row whose
// badge needs words to be heard: the booking form's History says "History, 3
// entries", its visible words leading. `inactive` is a row that is showing a state
// ("Checking…"), `aria-disabled` rather than `disabled` because Chrome blurs a
// focused control that becomes disabled. `checked` (a boolean) makes the row one of
// a choice (`menuitemradio`), its icon slot the tick; with `many` more than one may be on
// (`menuitemcheckbox`, a split's two views). `refused` (v19.1.0) is a row that cannot be
// done now and says why when it is picked: dimmed, and its `onPick` still runs. `busy` says the work one of
// them started is still running: the ⋯ shows it, so the answer can be waited for
// with the menu shut. `trigger`, `triggerStyle`, `label` and `align` are the
// header's mark's (above); without them this is the ⋯. `trigger` may be a function
// of `open` (v18.18.0), so the content can show the menu's state: the mark's
// chevron turns as the menu opens and back as it closes. A trigger that is only an icon
// names nothing, so it brings its `name`; `description` is a hover that says more than
// the label (v19.1.0, the full-screen bar's view button).
export function ActionMenu({ items, busy = false, busyIcon: BusyIcon = null, trigger = null, triggerStyle = null, label = "More actions", name, description = label, align = "right", above = false }) {
  // /code-review: the ⋯ gives way only to a mark that replaces it. `busy` with no
  // `busyIcon` faded the ⋯ out over nothing and left an empty button titled
  // "Checking…"; now it stays the ⋯.
  const swapped = busy && !!BusyIcon;
  const [open, setOpen] = useState(false);
  const [byKey, setByKey] = useState(false);
  const rootRef = useRef(null);
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  function close(refocus) {
    setOpen(false);
    if (refocus && btnRef.current) btnRef.current.focus({ preventScroll: true });
  }
  function toggle(e) {
    // `detail` is 0 for a click a key made. Focus moves in only then, since a script
    // focus after a tap draws the ring (src/CLAUDE.md, the focus-return row).
    setByKey(e.detail === 0);
    setOpen(!open);
  }
  // Focus goes back in this handler, BEFORE the action: an action that raises a
  // confirm makes the page `inert`, and a focus() after that does nothing.
  function pick(it) {
    if (it.inactive) return;
    close(true);
    it.onPick();
  }

  useEffect(function () {
    if (!open) return undefined;
    // Capture, so a control that stops propagation cannot leave the menu hanging.
    function onDown(e) { if (rootRef.current && !rootRef.current.contains(e.target)) close(false); }
    function onKey(e) {
      if (e.key === "Tab") { close(false); return; }
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(true); return; }
      const rows = menuRef.current ? Array.from(menuRef.current.querySelectorAll('[role^="menuitem"]')) : [];
      const next = nextMenuIndex(rows.indexOf(document.activeElement), e.key, rows.length);
      if (next === null) return;
      e.preventDefault();
      e.stopPropagation();
      rows[next].focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey, true);
    return function () {
      document.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  return (
    <div ref={rootRef} style={{ position: "relative", display: "inline-flex", flexShrink: 0 }}>
      <button
        ref={btnRef}
        type="button"
        onClick={toggle}
        // A trigger with content is named by it (the visible words lead the name);
        // the ⋯ has none, so it carries the label.
        aria-label={trigger ? name : label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={swapped ? "Checking…" : description}
        className="mgt-hover-scale mgt-press"
        style={trigger ? triggerStyle : mkBtn({ background: BTN.quiet, width: H.chrome, height: H.chrome, minHeight: H.chrome, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 })}
      >
        {trigger ? (typeof trigger === "function" ? trigger(open) : trigger) : (
          /* Stacked in one grid cell, so the two marks cross-fade in place. The arrow
             stays mounted and paused, which costs nothing at opacity 0, and a fade
             reverses from where it is if the answer comes back quickly. */
          <span aria-hidden="true" style={{ display: "grid" }}>
            <span style={{ gridArea: "1 / 1", display: "flex", opacity: swapped ? 0 : 1, transition: "opacity " + M.move }}><MoreIcon size={IC.chrome} /></span>
            {BusyIcon ? <span style={{ gridArea: "1 / 1", display: "flex", opacity: swapped ? 1 : 0, transition: "opacity " + M.move }}><span className="mgt-dot-pulse" style={{ display: "flex", animationPlayState: swapped ? "running" : "paused" }}><BusyIcon size={IC.chrome} /></span></span> : null}
          </span>
        )}
      </button>
      {/* v18.3.0 (M9)'s pair for a popover anchored to its trigger, from the corner
          under the ⋯. Presence keeps the last rows on screen for the exit, and
          `pointerEvents` keeps a second tap from landing on one of them. */}
      <Presence
        show={open}
        inClass={above ? "mgt-pop-up-in" : "mgt-pop-in"}
        outClass={above ? "mgt-pop-up-out" : "mgt-pop-out"}
        style={{
          position: "absolute", ...(above ? { bottom: "calc(100% + " + SP.snug + "px)" } : { top: "calc(100% + " + SP.snug + "px)" }), ...(align === "left" ? { left: 0 } : { right: 0 }), zIndex: 30,
          transformOrigin: (above ? "bottom " : "top ") + (align === "left" ? "left" : "right"), minWidth: 216, padding: SP.snug,
          background: "var(--menu-bg)", border: "1px solid var(--border-soft)", borderRadius: R.sheet,
          boxShadow: "var(--shadow-popover)", pointerEvents: open ? "auto" : "none",
        }}
      >
        {open ? (
          <div ref={menuRef} role="menu" aria-label={label}>
            {items.map(function (it, i) {
              const Icon = it.icon;
              const radio = typeof it.checked === "boolean";
              const rule = i > 0 && (it.rule || (it.danger && !items[i - 1].danger));
              return (
                <Fragment key={it.id}>
                {rule ? <div role="separator" style={RULE} /> : null}
                <button /* @no-lift a row as wide as the menu: .mgt-ac-row tints it through --row-bg */
                  type="button"
                  role={radio ? (it.many ? "menuitemcheckbox" : "menuitemradio") : "menuitem"}
                  aria-checked={radio ? it.checked : undefined}
                  tabIndex={-1}
                  autoFocus={byKey && i === 0}
                  aria-disabled={it.inactive || it.refused ? "true" : undefined}
                  aria-label={it.ariaLabel}
                  title={it.title}
                  onClick={function () { pick(it); }}
                  className="mgt-ac-row mgt-nopress"
                  style={{ ...ROW, cursor: it.inactive ? "default" : "pointer", color: it.danger ? "var(--danger-text)" : it.inactive ? S.muted : S.text, opacity: it.refused ? 0.45 : 1 }}
                >
                  {radio
                    ? <span aria-hidden="true" style={{ display: "flex", width: IC.control, height: IC.control }}>{it.checked ? <CheckIcon size={IC.control} /> : null}</span>
                    : <span aria-hidden="true" className={it.waiting ? "mgt-dot-pulse" : undefined} style={{ display: "flex" }}><Icon size={IC.control} /></span>}
                  {it.label}
                  {it.badge ? <RowBadge n={it.badge} fill={it.badgeFill} /> : null}
                </button>
                </Fragment>
              );
            })}
          </div>
        ) : null}
      </Presence>
    </div>
  );
}
