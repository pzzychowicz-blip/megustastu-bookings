// src/components/CustomersSettings.jsx
//
// v16.0.0 — Settings → Customers tab body. Customer management over the
// phone-derived customer index (src/lib/customers.js — customers ARE the
// bookings, no separate collection): search by name or phone, per-customer
// booking history, and GDPR-style "delete customer & all data". v17.0.0: the
// delete ANONYMIZES instead of removing — every booking carrying that phone
// stays for statistics as name "Data removed" (phone/notes/history wiped,
// noShow kept, `anonymized` flag set); waitlist entries are still deleted.
// The parent owns the actual write — see onDeleteCustomer.
//
// Deletion is armed-confirm (two taps) with an explicit "permanent, no
// backups" warning — Firebase free plan has no rollback of the wiped fields.
//
// Props (threaded App → SettingsContent → here, the LayoutSettings pattern):
//   bookings              — full bookings list
//   waitlist              — waitlist entries (to show/delete alongside)
//   onDeleteCustomer(key) — normalized-phone key; parent deletes bookings +
//                           waitlist entries and reports the outcome
//   tagList, onSaveTagList, tagError, onClearTagError, canEditTags, onDirty
//                         — v18.5.0, handed straight to TagListEditor

import { useState, useEffect, useMemo } from "react";
import { S, BTN, R, T, FW, IC, H } from "../lib/constants";
import { customerIndex, searchCustomers, normalizePhone, formatPhone, identityKey, isNoShow } from "../lib/customers";
import { Section, OutlineChip, Reveal, RowSlot, TurnChevron, mkInp, mkBtn, mkDangerBtn, SBadge } from "./atoms";
import { formatDay, showsYear } from "../lib/day";
import { guestsLabel, countLabel } from "../lib/booking-logic";
import { WaitIcon, TrashIcon } from "./Icons";
import { TagListEditor } from "./TagListEditor";
import { TagChips } from "./TagChips";
import { tagLabels } from "../lib/tags";
import { guestTagChoices, customersWithTag } from "../lib/tag-filter";
import { markArmed, armSettled } from "../lib/arm-guard";

// v18.2.0 phase 62: the id of the armed delete's warning, tied to its button
// by aria-describedby only while it is on screen. One row is armed at a time.
const DELETE_WARN_ID = "customer-delete-warning";
// Its RESTING width, which the button keeps once armed: "Confirm — delete" is
// the SHORTER label, so without it the right-aligned button shrank from its left
// edge and a first tap there missed on the second (209 → 154px, measured). The
// resting label with its trash mark at T.body, measured on the Mac (San
// Francisco), rounded up. Re-measure if the label, the mark or T.body change.
const DELETE_W = 210;

// v18.2.0 (the design critique, C2): a visit row's size column holds the widest
// "N guests" a party can be — the form stops at 25, and "25 guests" measures
// 56px in this font (DEV) — so the status badge after it lines up whatever the
// size. It was 40, which "2 pax" fitted.
const GUESTS_COL = 58;

// v18.0.0 session 11: `seekQuery` seeds the search box. The activity log can
// send you here for a guest whose booking has been deleted, which is exactly
// the case where the log holds the only remaining name.
//
// It is a plain `useState` INITIALISER and not an effect, because the mount site
// passes `key={seekQuery}` — so a new seek REMOUNTS this subtree and the
// initialiser runs again. That is App's own `key={user.uid}` idiom, and it costs
// nothing here: the state a remount discards is the expanded row and the armed
// delete, both of which SHOULD be discarded when you jump to a different person.
// The alternative, an effect that writes `query` when the prop changes, is a
// synchronous setState in an effect — the lint rule this codebase keeps clean.
// v18.5.0: `guestTags` is App's guest-tag map (`guestTagMap`), keyed like the
// index here, so `guestTags[c.key]` is the customer's tag ids. A CLOSED row
// shows them as words under the phone; opened, the words fold away and it shows
// every guest tag of the list as a chip, pressed when the customer has it. A tap is one write
// (`onSetCustomerTag(key, "+id" | "-id", name)`, App's `saveCustomerTag`; the name is for Settings' Undo pill), and the
// chips are disabled for an account that may not edit bookings
// (`canEditGuestTags`): a guest's tags live on their bookings.
export function CustomersTabContent({ bookings, waitlist, onDeleteCustomer, regularMinDefault = 2, seekQuery = "", seekKey = null, tagList, onSaveTagList, tagError, onClearTagError, canEditTags = false, onDirty, guestTags = null, onSetCustomerTag, canEditGuestTags = false, whatsappOn = false }) {
  const [query, setQuery] = useState(seekQuery || "");
  // v19.0.3: `seekKey` arrives from the booking form's "+ N earlier" (Patryk:
  // "open revealed customer's window"), so that card starts expanded. The tab is
  // keyed on query and key, so a new jump remounts it and the seed is read again.
  const [openKey, setOpenKey] = useState(seekKey || null);   // expanded customer
  const [armedKey, setArmedKey] = useState(null); // delete armed for this key
  const [filter, setFilter] = useState("all");    // v16.3.0: all | regulars | noshows · v18.5.1: "tag:<id>"
  // v16.3.0 follow-up (Patryk): "Regular" threshold — minimum completed visits
  // for the Regulars filter, adjustable via a stepper (session-only view
  // preference, like `filter` itself). Default 2.
  // v17.0.0: the initial threshold comes from settings/general (regularMin);
  // the in-tab stepper still adjusts it per-session, and a remote settings
  // change re-syncs it (clobbering a session tweak is acceptable — the setting
  // IS the intended value).
  const [regularMin, setRegularMin] = useState(regularMinDefault);
  useEffect(function () { setRegularMin(regularMinDefault); }, [regularMinDefault]);

  const idx = useMemo(() => customerIndex(bookings), [bookings]); // v17.1.0 perf: walks every booking
  const all = Object.keys(idx).map(function (k) { return idx[k]; });
  // v16.3.0: insight totals (pure derivation over the whole index).
  const totalCustomers = all.length;
  const totalVisits = all.reduce(function (a, c) { return a + c.visits; }, 0);
  const noShowCustomers = all.filter(function (c) { return c.noShowCount > 0; }).length;
  // v16.4.0: no-shows with no identity aren't in the index at all — count them
  // (count only, never aggregated into an identity: two same-name phone-less
  // people are different people) so they're not fully invisible.
  // v17.10.0: the test is `!identityKey(b)`, not "no phone". A JOINED phone-less
  // guest now HAS an identity and a row of their own above, so counting them
  // here as well would double-count them and leave the tile claiming they are
  // untraceable when they are two lines up.
  const phonelessNoShowCount = (bookings || []).filter(function (b) { return b && !identityKey(b) && isNoShow(b); }).length;
  // v18.5.1: the guest tags somebody has join the quick filters, one chip each
  // (lib/tag-filter.js). A tag whose last customer lost it, or that left the
  // list, while it was chosen falls back to All rather than to an empty list.
  const tagChoices = guestTagChoices(all, guestTags, tagList);
  const tagId = filter.indexOf("tag:") === 0 ? filter.slice(4) : null;
  const tagOn = tagId && tagChoices.some(function (t) { return t.id === tagId; }) ? tagId : null;
  const byVisits = function (a, b) { return b.visits - a.visits || (b.latestDate || "").localeCompare(a.latestDate || ""); };
  // v16.3.0: quick filters (applied only when NOT searching — a query overrides).
  const base = tagOn
    ? customersWithTag(all, guestTags, tagList, tagOn).sort(byVisits)
    : filter === "regulars"
    ? all.filter(function (c) { return c.visits >= regularMin; }).sort(function (a, b) { return b.visits - a.visits || (b.latestDate || "").localeCompare(a.latestDate || ""); })
    : filter === "noshows"
      ? all.filter(function (c) { return c.noShowCount > 0; }).sort(function (a, b) { return b.noShowCount - a.noShowCount || (b.latestDate || "").localeCompare(a.latestDate || ""); })
      : all.sort(function (a, b) {
          if (b.visits !== a.visits) return b.visits - a.visits;
          return (b.latestDate || "").localeCompare(a.latestDate || "");
        });
  const shown = query.trim()
    ? searchCustomers(idx, query, 50)
    : base.slice(0, 50);

  function waitCountOf(key) {
    return (waitlist || []).filter(function (w) { return w && normalizePhone(w.phone) === key; }).length;
  }

  // v17.8.0: OUTLINE chips — no fill, a 2px border, the colour carried by the
  // border and the text. These are standalone counts sitting on their own in a
  // quiet row, not status tags competing inside a dense line (which is what
  // ListView's solid tags are), so the pale-fill-plus-border-plus-bold-text
  // stack was three encodings of one signal on something that needs one. The
  // extra pixel of border is what keeps them legible once the fill is gone.
  //
  // v17.15.0: the shared `OutlineChip`, which is the same component this local
  // helper and BookingFormModal's `chipBase` had each written out. A TONE is
  // one decision now — the border is the ink at half strength — instead of a
  // border token and a text token from two unrelated families that disagreed
  // in light mode and nearly converged in dark.

  const guestChoices = (tagList && tagList.guest) || [];
  const rows = shown.map(function (c) {
    // v17.10.0: `c.key` — the identity, which is the phone for a phone customer
    // and the guestId for a joined phone-less one. Keying any of this on
    // `c.phone` would collapse every guest row onto the same "" key: one shared
    // React key, one shared open/armed state, one delete hitting all of them.
    const open = openKey === c.key;
    const armed = armedKey === c.key;
    const wlCount = c.phone ? waitCountOf(c.phone) : 0;
    const tagIds = (guestTags && guestTags[c.key]) || [];
    const tagNames = tagLabels(tagList, "guest", tagIds);
    // v18.2.0 (C1): the visits' date column fits the widest date among them —
    // 65px for "Wed 24.09" in this weight, 101 with a year (measured on DEV) —
    // so the times line up when a guest's visits span years, as a regular's do.
    // The row WRAPS since: on a 375px phone the year's column pushed the status
    // badge 6px past the row's edge (it had fit, just, at the old 84px).
    const dateCol = open && c.bookings.some(function (b) { return showsYear(b.date); }) ? 104 : 68;
    const historyRows = open ? c.bookings.map(function (b) {
      return (
        <div key={b.id} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "6px 8px", borderRadius: R.inset, background: "var(--bg-soft)", border: "1px solid var(--border-soft)", marginBottom: 4 }}><span style={{ fontSize: T.body, fontWeight: FW.semi, color: S.text, minWidth: dateCol }}>{formatDay(b.date)}</span><span style={{ fontSize: T.body, color: S.text, minWidth: 44 }}>{b.scheduledTime || b.time}</span><span style={{ fontSize: T.body, color: S.text, minWidth: GUESTS_COL }}>{guestsLabel(b.size)}</span>{/* v17.15.6: `SBadge`, not a copy of it — see the atom. */}<SBadge status={b.status} />{b.noShow || (b.history || []).some(function (h) { return h && h.action === "no show"; }) ? <OutlineChip tone="warn">no-show</OutlineChip> : null}</div>
      );
    }) : null;
    return (
      // No overflow:hidden on this card — it clips the header row's
      // .mgt-hover-scale lift (the v15.8.0 "clip only while animating" gotcha
      // applies to ANY container of a hover-lift, not just height animators).
      // No child paints edge-to-edge, so the rounded corners don't need
      // clipping; Reveal does its own clipping while the history animates.
      <div key={c.key} style={{ borderRadius: R.card, border: "1px solid var(--border-soft)", background: "var(--bg-soft)", marginBottom: 8 }}>
        {/* v18.0.0 session 9: this header was a bare `div` — `role: null`,
            `aria-label: null`, `tabIndex: -1` — carrying the click that opens a
            customer's detail and, with it, the only route to "Delete customer &
            all data". The whole list, an irreversible erasure included, was
            mouse-only and announced as nothing.

            It takes `VoucherRow`'s shape one file over, and for that file's own
            reason: the identity text stays OUT of the control and only the REST
            becomes a real <button>. Wrapping the whole row would subscribe it to
            `src/index.css`'s `user-select: none` control rule and make the PHONE
            NUMBER unselectable — and staff select it to ring the party. That is
            precisely the defect session 8 fixed for voucher numbers, and
            re-introducing it here while fixing the keyboard is not a trade worth
            making.

            The chips inside the button are presentational, which is correct:
            their meaning is carried in the NAME, and that name says WHICH
            customer — v17.15.6's dynamic-label rule, since thirty identical
            "expand" buttons is one name repeated rather than thirty names. The
            delete control is NOT inside it; that lives in the `Reveal` below, a
            sibling, so this stays a leaf rather than the container-of-controls
            defect `tests/a11y.test.js` exists for. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "10px 12px", borderRadius: R.card }}><div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: T.lead, fontWeight: FW.bold, color: S.text, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name || "(no name)"}</div><div style={{ fontSize: T.body, color: S.muted, userSelect: "text", cursor: "text" }}>{(c.phone ? formatPhone(c.phone) : "No phone \u00b7 linked guest") + "  \u00b7  last " + (c.latestDate ? formatDay(c.latestDate) : "\u2014")}</div>{/* v18.5.0 (Patryk, 2026-10-09): the words are the CLOSED row's, and fold away as
            it opens, the way a Settings section's summary does (Collapsible). Opened,
            the chips below say the same thing, and with the words still above them
            the first tag tapped (or the last removed) mounted a line over the chips
            and moved them 11px under the finger that tapped (measured on DEV: 735.5 to
            746.5 and back). On the body's own clock, so the two move as one. The
            child is conditional so a row losing its last tag folds the words it had:
            `Reveal` keeps the last child it was given. */}<Reveal show={!open && tagNames.length > 0}>{tagNames.length ? <div style={{ fontSize: T.body, fontWeight: FW.semi, color: S.sub }}>{tagNames.join(", ")}</div> : null}</Reveal></div><button
          type="button"
          aria-expanded={open}
          aria-label={(c.name || "(no name)") + ", " + (c.phone ? formatPhone(c.phone) : "no phone") + ", " + countLabel(c.visits, "visit", "visits") + (c.noShowCount > 0 ? ", " + countLabel(c.noShowCount, "no-show", "no-shows") : "") + (wlCount > 0 ? ", " + countLabel(wlCount, "waitlist entry", "waitlist entries") : "")}
          // Making an element focusable makes the browser scroll it into view on
          // MOUSEDOWN, so it moves out from under the finger between press and
          // release and the click is lost. preventDefault suppresses only focus.
          onMouseDown={function (e) { e.preventDefault(); }}
          title={"Show or hide " + (c.name || "this customer") + "'s bookings and tags"}
          className="mgt-hover-scale"
          onClick={function () { setOpenKey(open ? null : c.key); setArmedKey(null); }}
          // borderRadius is REQUIRED on any .mgt-hover-scale element: since
          // v17.7.0 the hover rule no longer supplies one but still paints an
          // opaque --bg-hover-card, so a radius-less element would render that
          // fill as a hard-edged rectangle inside its own rounded card.
          style={mkBtn({ display: "flex", gap: 4, flexShrink: 0, alignItems: "center", padding: "6px 8px", minHeight: H.compact, background: "var(--bg-card)", border: "1px solid var(--border-soft)", borderRadius: R.card })}>{c.visits > 0 ? <OutlineChip tone="success">{countLabel(c.visits, "visit", "visits")}</OutlineChip> : null}{c.noShowCount > 0 ? <OutlineChip tone="warn">{countLabel(c.noShowCount, "no-show", "no-shows") + " (" + Math.round((c.noShowCount / c.bookings.length) * 100) + "%)"}</OutlineChip> : null}{wlCount > 0 ? <OutlineChip tone="neutral"><WaitIcon size={IC.inline} />{wlCount}</OutlineChip> : null}<span style={{ display: "flex", color: S.muted }}><TurnChevron open={open} /></span></button></div>
        <Reveal show={open}>
          <div style={{ padding: "0 12px 12px" }}>
            {/* v18.5.0: this guest's tags, first: with a regular's thirty bookings
                under them they would be a screen away. Not a `Fld`: the label
                names a group of buttons, and the group says whose. */}
            {guestChoices.length ? (
              <div role="group" aria-label={"Guest tags for " + (c.name || "this customer")} style={{ margin: "4px 0 10px" }}>
                <div style={{ fontSize: T.body, fontWeight: FW.medium, color: S.muted, marginBottom: 6 }}>Guest tags</div>
                <TagChips
                  tags={guestChoices}
                  on={tagIds}
                  disabled={!canEditGuestTags || !onSetCustomerTag}
                  description={function (label) { return "Add " + label + " to " + (c.name || "this customer") + "'s tags on all their bookings, or take it off"; }}
                  onToggle={function (id) { onSetCustomerTag(c.key, (tagIds.indexOf(id) >= 0 ? "-" : "+") + id, c.name); }} />
              </div>
            ) : null}
            <div style={{ fontSize: T.body, fontWeight: FW.medium, color: S.muted, margin: "4px 0 6px" }}>{countLabel(c.bookings.length, "booking", "bookings") + (wlCount ? " · " + countLabel(wlCount, "waitlist entry", "waitlist entries") : "")}</div>
            {historyRows}
            {/* v18.2.0 phase 62: the app's one destructive look, and the armed
                sentence UNDER the button. It was in FRONT of it in a wrapping
                right-aligned row, so arming added text on the button's line
                and could push the button along or down under the second tap —
                the armed-confirm trap `src/CLAUDE.md` records. Only one row is
                armed at a time, so one id serves. */}
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
              <button
                className="mgt-hover-scale mgt-press"
                aria-describedby={armed ? DELETE_WARN_ID : undefined}
                title={armed ? "Erase " + (c.name || "this customer") + "'s personal data from every booking, for good" : "Erase " + (c.name || "this customer") + "'s personal data from every booking (asks for a second tap)"}
                style={mkDangerBtn({ fontSize: T.body, minHeight: 36, minWidth: DELETE_W })}
                onClick={function () {
                  if (armed) { if (!armSettled()) return; onDeleteCustomer({ phone: c.phone, guestIds: c.guestIds }); setArmedKey(null); setOpenKey(null); }
                  else { markArmed(); setArmedKey(c.key); }
                }}><TrashIcon size={IC.control} />{armed ? "Confirm — delete" : "Delete customer & all data"}</button>
            </div>
            {/* v18.9.0: with WhatsApp on, the delete also erases MGT's copy of
                the restaurant phone's contact for this number, and it cannot
                reach the phone itself: the phone is the master of names, so
                staff are told to delete the contact there too (Patryk,
                2026-10-15). Inside the same described element, so it is read
                with the warning it qualifies. */}
            {/* v18.14.0 (correction 28, Patryk): it eases, with its gap inside the fold.
                The id only while armed: `Reveal` keeps a leaving copy for its exit,
                and another row can arm inside that time. */}
            <Reveal show={armed}>
              <div id={armed ? DELETE_WARN_ID : undefined} style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--danger-text)", paddingTop: 8 }}>Permanently removes this customer's personal data (name, phone, notes, tags, history) — no backups. Their bookings remain anonymised as “Data removed” for statistics. Tap again to confirm.{whatsappOn && c.phone ? <span style={{ display: "block", marginTop: 6 }}>Also delete them from the restaurant phone's contacts: MGT can't reach the phone.</span> : null}</div>
            </Reveal>
          </div>
        </Reveal>
      </div>
    );
  });

  // v16.3.0: All / Regulars / No-shows segmented filter (disabled visual while a
  // search query overrides it).
  const searching = !!query.trim();
  const filterChip = function (key, label) {
    // "All" is also what a chosen tag that is gone has fallen back to.
    const active = !searching && (filter === key || (key === "all" && tagId && !tagOn));
    return (
      <button
        key={key}
        onClick={function () { setFilter(key); setOpenKey(null); setArmedKey(null); }}
        title={key === "all" ? "Show every customer" : key === "regulars" ? "Show only regulars" : key === "noshows" ? "Show only customers with a no-show" : "Show only customers tagged " + label}
        className="mgt-hover-scale"
        style={mkBtn({ fontSize: T.body, minHeight: 32, padding: "4px 12px", background: active ? "var(--accent)" : BTN.quiet, opacity: searching ? 0.5 : 1 })}>{label}</button>
    );
  };

  return (
    <div>
      {/* v18.5.0 (Patryk): the tag list, above the customers it describes.
          Collapsed by default, so the tab still opens on its list. */}
      {tagList ? (
        <TagListEditor tagList={tagList} onSave={onSaveTagList} tagError={tagError} onClearError={onClearTagError} canEdit={canEditTags} onDirty={onDirty} />
      ) : null}
      <Section>
        {/* v16.3.0: insight totals */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <div style={{ flex: "1 1 90px", padding: "8px 12px", background: "var(--bg-input)", border: "1px solid var(--border-soft)", borderRadius: R.inset }}>
            <div style={{ fontSize: T.title, fontWeight: FW.bold, color: "var(--text-primary)" }}>{totalCustomers}</div>
            <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-muted)" }}>customers</div>
          </div>
          <div style={{ flex: "1 1 90px", padding: "8px 12px", background: "var(--bg-input)", border: "1px solid var(--border-soft)", borderRadius: R.inset }}>
            <div style={{ fontSize: T.title, fontWeight: FW.bold, color: "var(--success-text)" }}>{totalVisits}</div>
            <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-muted)" }}>completed visits</div>
          </div>
          <div style={{ flex: "1 1 90px", padding: "8px 12px", background: "var(--bg-input)", border: "1px solid var(--border-soft)", borderRadius: R.inset }}>
            <div style={{ fontSize: T.title, fontWeight: FW.bold, color: "var(--warn-text)" }}>{noShowCustomers}</div>
            <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-muted)" }}>with a no-show</div>
          </div>
          {phonelessNoShowCount > 0 ? (
            <div style={{ flex: "1 1 90px", padding: "8px 12px", background: "var(--bg-input)", border: "1px solid var(--border-soft)", borderRadius: R.inset }}>
              <div style={{ fontSize: T.title, fontWeight: FW.bold, color: "var(--warn-text)" }}>{phonelessNoShowCount}</div>
              <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-muted)" }}>no-shows with no phone</div>
            </div>
          ) : null}
        </div>
        <input
          aria-label="Search customers by name or phone number"
          title="Find a customer by name or phone number"
          value={query}
          onChange={function (e) { setQuery(e.target.value); setOpenKey(null); setArmedKey(null); }}
          placeholder="Search by name or phone…"
          className="mgt-hover-scale"
          style={mkInp()} />
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8, alignItems: "center" }}>
          {filterChip("all", "All")}
          {filterChip("regulars", "Regulars")}
          {filterChip("noshows", "No-shows")}
          {tagChoices.map(function (t) { return filterChip("tag:" + t.id, t.label); })}
          {/* v16.3.0 follow-up: Regulars visit-threshold stepper — visible while
              the Regulars filter is active (and not overridden by a search).
              v18.2.0 phase 56 (A-1): its buttons are named, as Settings'
              steppers are — they announced "−" and "+". */}
          <RowSlot show={filter === "regulars" && !searching} gap={6}>{filter === "regulars" && !searching ? (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 4 }}>
              <button
                onClick={function () { setRegularMin(function (m) { return Math.max(1, m - 1); }); }}
                aria-label="Decrease visits for a regular"
                title="Decrease the visits that make a regular in this list, one at a time"
                disabled={regularMin <= 1}
                className={regularMin <= 1 ? undefined : "mgt-hover-scale"}
                style={mkBtn({ fontSize: T.lead, minHeight: 28, padding: "2px 10px", background: BTN.quiet, opacity: regularMin <= 1 ? 0.4 : 1, cursor: regularMin <= 1 ? "not-allowed" : "pointer" })}>−</button>
              <span style={{ fontSize: T.body, fontWeight: FW.bold, color: S.text, minWidth: 62, textAlign: "center" }}>{regularMin + "+ visit" + (regularMin !== 1 ? "s" : "")}</span>
              <button
                onClick={function () { setRegularMin(function (m) { return Math.min(50, m + 1); }); }}
                aria-label="Increase visits for a regular"
                title="Increase the visits that make a regular in this list, one at a time"
                disabled={regularMin >= 50}
                className={regularMin >= 50 ? undefined : "mgt-hover-scale"}
                style={mkBtn({ fontSize: T.lead, minHeight: 28, padding: "2px 10px", background: BTN.quiet, opacity: regularMin >= 50 ? 0.4 : 1, cursor: regularMin >= 50 ? "not-allowed" : "pointer" })}>+</button>
            </span>
          ) : null}</RowSlot>
        </div>
        <div style={{ fontSize: T.small, color: S.muted, marginTop: 8 }}>Customers are recognised by phone number, or — for guests who never gave one — by having been linked to each other from the name suggestions on a booking. Deleting a customer permanently removes their personal data (and waitlist entries); the bookings themselves stay anonymised as “Data removed” for statistics.</div>
      </Section>
      {rows.length ? rows : <div style={{ textAlign: "center", padding: "18px 0", color: S.muted, fontSize: T.body }}>{query.trim() ? "No customers match." : "No customers yet — they appear here once a booking has a phone number, or once you link a guest from the name suggestions."}</div>}
    </div>
  );
}
