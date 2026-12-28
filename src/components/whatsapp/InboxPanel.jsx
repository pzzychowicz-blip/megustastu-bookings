// src/components/whatsapp/InboxPanel.jsx
// Full-screen WhatsApp inbox overlay: a list pane + a conversation pane (two-pane
// ≥900px, stacked below). Owns the active-conversation selection, the Inbox /
// Archived tab, the Templates sub-modal, Esc handling, body-scroll lock, and
// mark-read-on-open.
//
// 17.15.0-wa-sandbox: it is an `Overlay` in `panel` mode. For its whole life it
// was "a deliberately wide custom panel (not the atoms Overlay)", and the cost
// of that exception was invisible from the screen: no role, no accessible name,
// no focus trap, no focus restore — on the module's MAIN surface. v17.9.1 had
// to extract `useDialog` out of Overlay just to reach it, and v17.15.0 made
// "every modal uses Overlay" literally true in prod with a test enforcing that
// exactly one file paints the modal scrim.
//
// The port was mostly deletion: the scrim div, the card div, the `*-in`/`*-out`
// class picking, the `mob` branch and the `useDialog` call are all Overlay's
// now. What stays is what is actually this panel's own — the two-pane body, the
// header, and the size, which is what `panel` carries. `--wa-panel-scrim` is
// gone; the scrim is the app's one scrim.
//
// Blur budget: Overlay's scrim blur(8) + the panel's blur(16) = 2 (≤4 holds;
// the Templates sub-modal adds 2 more only while open).

import { useState, useEffect, useRef, useId } from "react";
import { useWinW } from "../../hooks/useWinW";
import { useWinH } from "../../hooks/useWinH";
import { useShortViewport } from "../../hooks/useShortViewport";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";
import { isCompact } from "../../lib/compact-shell";
import { INBOX_TWO_PANE_BREAKPOINT, INBOX_COMPACT_HEIGHT, sortConversations, conversationSearchNames, intentBannerVisible } from "../../lib/whatsapp";
import { ConversationList } from "./ConversationList";
import { ConversationView } from "./ConversationView";
import { TemplatesEditor } from "./TemplatesEditor";
import { ConversationMenu } from "./ConversationMenu";
import { SelectIcon, FlaskIcon, ArchiveIcon, RestoreIcon } from "./WaIcons";
import { CloseIcon, EditIcon, TrashIcon, SearchIcon } from "../Icons";
import { mkBtn, mkInp, mkSolidBtn, mkDangerBtn, ModalPresence, Overlay, Presence, Reveal, RowSlot, InlineAlert, CountBadge, TurnChevron, MODAL_TITLE_ATTR } from "../atoms";
import { disconnectSentence } from "../../lib/wa-coexist";
import { BTN, R, T, FW, M, IC, H, SP } from "../../lib/constants";
import { keyHint } from "../../lib/shortcuts";
// v18.2.0 /code-review: "3 selected", "Delete 3 conversations?" keep their count and word together.
import { countLabel } from "../../lib/booking-logic";
import { markArmed, armSettled } from "../../lib/arm-guard";
import { raisesKeyboard } from "../../lib/keyboard";
import { lockPageScroll } from "../../lib/scroll-lock";
import { fitBox, panelFit, readPanel } from "../../lib/panel-box";
import { isPhoneScreen } from "../../lib/row-fit";

// A conversation is "actionable" when it needs a staff response. For a
// cancel/modify request that's the intent banner being VISIBLE (i.e. not yet
// "marked as handled" — intentBannerVisible respects intentHandledAt), so a
// handled request drops out of the filter. Otherwise: an unread thread, or a
// pending new-booking draft awaiting accept/dismiss.
// The panel's own size and surface, the only two things Overlay's `panel` mode
// takes. A module const rather than an inline object: Overlay is memo-free, but
// a fresh object per render is a fresh prop per render, and this one never
// changes.
// The conversation list's width in two panes.
const LIST_W = 320;
const PANE_FILL = { flex: 1, minWidth: 0, display: "flex", height: "100%" };
const PANE_LIST = { flexShrink: 0, display: "flex", height: "100%" };
const INBOX_PANEL = { maxWidth: 1200, height: "min(900px, 90dvh)", background: "var(--wa-panel-bg)", blur: 16 };
// v18.14.0 (correction 9): see `shortScreen`. 8px of the app stays visible above and below,
// so it still reads as a panel over the day.
const INBOX_PANEL_SHORT_SCREEN = { ...INBOX_PANEL, height: "calc(100dvh - " + 2 * SP.base + "px)" };

function isActionable(c) {
  // v18.9.0: "Not a customer" needs nothing from staff, a draft left from
  // before the mute included.
  if (c.muted) return false;
  const intent = c.draftData && c.draftData.intent;
  if (intent === "cancel" || intent === "modify") return intentBannerVisible(c);
  return !!(c.unread || c.draftStatus === "parsed");
}

// Whether a conversation belongs to a tab ("inbox" or "archived"). One rule for
// the leaves-the-tab effect and the Needs action count (/code-review: it was
// written out in both).
function inTab(c, which) {
  return which === "archived" ? !!c.archived : !c.archived;
}

// Top conversation (phoneKey) of a tab, in the same order ConversationList
// renders (shared sort) — used to auto-select on open, on tab switch, and when
// the layout widens to two-pane. Returns null for an empty tab.
function topKeyOfTab(convs, whichTab) {
  const sorted = sortConversations(convs, whichTab === "archived");
  return sorted.length ? sorted[0].phoneKey : null;
}

// ── Last-opened conversation (per device) ───────────────────────────────────
// Reopening the inbox lands you back on the thread you were reading. Kept in
// localStorage rather than App state so it also survives a reload — it is a UI
// position, i.e. a property of this screen, so it stays per-device (the
// settings/users prefs node is for choices, not cursor positions).
const LAST_CONV_KEY = "mgt-wa-last-conv";
function readLastConv() {
  try { return localStorage.getItem(LAST_CONV_KEY) || null; } catch { return null; }
}
function writeLastConv(key) {
  try { key ? localStorage.setItem(LAST_CONV_KEY, key) : localStorage.removeItem(LAST_CONV_KEY); } catch { /* ignore */ }
}

// ── The window's size and place (per device, v19.1.0, Patryk) ───────────────
// What somebody made of the inbox by dragging its edges and its title bar. This screen's,
// like the thread above: a laptop and the tablet each keep their own.
const BOX_KEY = "mgt-wa-inbox-box";
function readBox() {
  try { return readPanel(localStorage.getItem(BOX_KEY)); } catch { return null; }
}
function writeBox(box) {
  try { localStorage.setItem(BOX_KEY, JSON.stringify(box)); } catch { /* ignore */ }
}

// resolveInitialKey — which conversation the inbox opens on, in priority order:
//   1. initialActiveKey — returning from the booking form / cancel confirm.
//      Handled by the caller (it also switches to the Archived tab if needed).
//   2. the remembered thread, if it still exists and is still in the Inbox.
//   3. the top of the Inbox tab.
// (2) deliberately falls through to (3) when the remembered thread is archived
// rather than flipping to the Archived tab: with auto-archive-on-complete on,
// the last thread you read is very often the one that just archived itself, and
// opening the inbox into the Archived tab would be a daily surprise.
function resolveInitialKey(convs) {
  const last = readLastConv();
  if (last) {
    const c = convs.find((x) => x.phoneKey === last);
    if (c && !c.archived) return last;
  }
  return topKeyOfTab(convs, "inbox");
}

// The title bar carries the window: a finger's drag is the bar's, never a scroll, and a
// mouse's selects no words on the way.
const BAR_HELD = { touchAction: "none", userSelect: "none", WebkitUserSelect: "none" };

// v18.16.0 (follow-up, Patryk): the WHATSAPP mark is a button, and its menu holds
// what stood beside it: the Inbox / Archived tabs, the sandbox's Simulator and
// Edit templates (`ConversationMenu`, the conversation's ⋯ menu, opening from the
// left). The mark stays the green pill, now at the height of the bar's controls,
// and says which list is open and how many chats are unread, which the tabs said.
// `textTransform`, not capitals typed: the words are its accessible name, and a
// screen reader spells "WHATSAPP" out letter by letter.
const MARK_BTN = { fontSize: T.small, fontWeight: FW.bold, letterSpacing: "0.02em", textTransform: "uppercase", padding: "8px 12px", minHeight: H.chrome, display: "inline-flex", alignItems: "center", gap: 0, whiteSpace: "nowrap", flexShrink: 0, lineHeight: 1 };
const MARK_COUNT = { marginLeft: 6, fontSize: T.micro, fontWeight: FW.bold, padding: "0 6px", borderRadius: R.pill, background: "var(--wa-unread-dot)", color: "var(--text-on-accent)", lineHeight: 1.4, textTransform: "none", letterSpacing: 0 };

export function InboxPanel({
  conversations, messages, templates, bookings, initialActiveKey,
  // v18.9.0: the phone's synced contacts (`waContacts`) and the Business-app
  // link (`waLink`), both from useWhatsApp.
  contacts, waLink,
  // v18.11.0: the tag list (useTagSettings), for the draft card's occasions.
  tagList,
  // v19.0.0 phase 10: is the inbox the topmost surface (App's `topModalId`)? Its
  // keys stand down while anything is over it: a confirm, the photo viewer, the
  // approval dialog, whose PIN is typed on the same keyboard.
  onTop,
  // v18.10.0: the signed-in account, whose reply drafts this device keeps
  // (lib/wa-reply-drafts.js): each row marks its own and the reply box edits
  // them. Handed down, never subscribed here: a subscription in this panel
  // re-rendered the list and the open thread on every keystroke.
  draftOwner,
  // v18.8.0: `watchMessages(phoneKey)` from useWhatsApp — the open thread's
  // listener. `messages` holds only the watched conversations.
  watchMessages,
  onClose, onSend, onSendMedia, onAccept, onDismiss, onSaveTemplates, onMarkRead,
  onArchive, onUnarchive, onDelete, onCancelLinkedBooking, onOpenLinkedBooking,
  onDismissAcceptedBadge, onMarkIntentHandled, onResend, onApplyModify, onRecheck, onOpenPhoto,
  onBulkArchive, onBulkUnarchive, onBulkDelete,
  // v18.9.0: "Not a customer".
  onMute,
  query, setQuery, needsAction, setNeedsAction,
  // v18.8.0 phase 8: the draft check's inputs, and the waitlist it can add to.
  liveBookings, tableBlocks, autoOptimizer, waitlist, onAddToWaitlist,
  // settings/general — the "Regular" threshold, so the conversation header's chip
  // reads identically to the booking form's (see regularChipLabel in customers.js).
  regularMin,
  // Sandbox-only: opens the simulator ON TOP of this panel (the WaSimulator
  // Overlay mounts after InboxPanel in App's tree, so it stacks above at the
  // same z-index). null in any non-sandbox build → no button renders.
  onOpenSim = null,
}) {
  const winW = useWinW();
  const winH = useWinH();
  // v19.1.0 (Patryk): the inbox can be sized and moved like a computer's window (Overlay's
  // `panel.frame`), so what fits is asked of the WINDOW once somebody has made one, and of
  // the screen until then. `live` is the answer while an edge is held: a word or two, so a
  // drag draws this panel again only where the answer changes.
  const [box, setBox] = useState(readBox);
  const [live, setLive] = useState(null);
  const wideScreen = winW >= INBOX_TWO_PANE_BREAKPOINT;
  // On a tablet or a computer. A phone on its side is wide enough to pass for one, so it is
  // the screen that is asked, as Fit height asks it.
  const sizable = winW >= 600 && !isPhoneScreen(window.screen);
  // What it may stand in is what Overlay places it in: the page less the keyboard, heard
  // as the keyboard comes. `winH` is a window's `resize`, which an iPad does not send.
  const page = useKeyboardInset();
  const own = box && box.on && sizable ? fitBox(box, { w: winW, h: page.height - page.bottom }) : null;
  const fits = (live !== null ? live : own ? panelFit(own.w, own.h, wideScreen) : wideScreen ? "two" : "").split(" ");
  function keepBox(next) {
    setBox(next);
    setLive(null);
    writeBox(next);
  }
  const twoPane = fits.includes("two");
  // v18.18.0: the Needs action badge, which the button's description points at.
  const actionCountId = useId();
  // Short screens (tablet): collapse the draft card to a one-line bar + the
  // composer template chips behind a button so the message thread stays readable.
  const compact = winH < INBOX_COMPACT_HEIGHT || fits.includes("compact");
  // v18.14.0 (correction 9, Patryk): a conversation on the tablet. With a draft open,
  // the title bar, the filter row and a header that wrapped took everything: at
  // 998 × 507 the thread's box was its own padding, so the message had no height at
  // all, and Send ended 13px past the panel. So on the compact layout's screens the
  // panel takes the screen, the filter row joins the title row, and the number leaves
  // the conversation's header. Two panes only, because that is what makes the third
  // safe: the list beside it shows the same number. (Since the v18.16.0 follow-up the
  // filter row is in the title row on every screen, so this decides the other two.)
  //
  // Read once, when the panel opens. Android's keyboard moves `innerHeight`
  // (`interactive-widget=resizes-content`), so on a taller tablet a live `winH` would
  // turn this on while a field has focus and resize the panel under it, and turn it
  // off again. Until the follow-up it also remounted the search box in its other
  // parent, which dropped the focus and with it the keyboard.
  const [openedAt] = useState(winH);
  const shortScreen = twoPane && isCompact(openedAt, false);
  // v18.4.0 (Patryk: "the keyboard squeezes WhatsApp"): while somebody types a
  // reply and the visible area is short, everything that is not the thread or
  // the reply box folds away, and comes back when the keyboard goes. Measured
  // on the restaurant tablet: the keyboard left the panel 260px, and its own
  // title bar, the search row, the conversation's header and the reply box
  // came to 242 of them, so no message could be read while answering one.
  // `typing` is "the focus is in a text field of the OPEN CONVERSATION" (the
  // search box above the list must not fold the list it searches), kept true
  // while the focus moves to a button inside the conversation, so Send does
  // not unfold the pane under the finger that presses it.
  const short = useShortViewport();
  // It holds the conversation's KEY, not `true` (`/code-review`): React fires
  // no blur when a focused field is unmounted, so a conversation archived from
  // another device mid-reply left a bare boolean set, and the next one opened
  // folded with nothing focused. A key that is not the open conversation's is
  // nobody typing.
  const [typing, setTyping] = useState(null);
  function onViewFocus(e) {
    if (raisesKeyboard(e.target)) setTyping(activeKey);
  }
  function onViewBlur(e) {
    if (!(e.relatedTarget && e.currentTarget.contains(e.relatedTarget))) setTyping(null);
  }
  // The folded header's "show" button. On a tablet the blur puts the keyboard
  // away, the screen is tall again and everything is back. In a short window
  // with a real keyboard nothing gets taller, and Overlay's focus trap hands
  // the focus straight back to the reply box (measured: the pane stayed
  // folded), so the button also sets `shown`, which holds the fold open until
  // the screen is tall again or somebody presses a text field again.
  const [shown, setShown] = useState(false);
  if (shown && !short) setShown(false);
  function unfold() {
    setShown(true);
    const a = document.activeElement;
    if (a && typeof a.blur === "function") a.blur();
  }
  function onViewPointerDown(e) {
    if (shown && raisesKeyboard(e.target)) setShown(false);
  }

  // Search + "Needs action" filter (client-only). The filtered set feeds BOTH the
  // rendered list and the ↑/↓ keyboard nav so they stay in lockstep. State is
  // OWNED BY BookingApp (passed as props) so it survives the inbox round-trip
  // when "Open booking"/"Apply changes" closes the inbox to show the form —
  // returning restores the same filter state (it only resets on explicit close).
  const q = query.trim().toLowerCase();
  function matchesFilters(c) {
    if (needsAction && !isActionable(c)) return false;
    if (!q) return true;
    // v18.9.0: every name the conversation has (the phone's contact, its
    // booking, its WhatsApp profile), so a thread the contact now names is still
    // found by the name on its booking.
    return conversationSearchNames(c, bookings, contacts).some((n) => n.toLowerCase().includes(q))
      || String(c.phone || c.phoneKey || "").toLowerCase().includes(q)
      || String(c.lastMessageSnippet || "").toLowerCase().includes(q);
  }
  const filteredConvs = conversations.filter(matchesFilters);
  const filtersActive = !!q || needsAction;

  // If initialActiveKey is provided (returning from an overlay), open on it —
  // switching to the Archived tab if that conversation is archived.
  const initialKey = initialActiveKey || null;
  const initialConv = initialKey ? conversations.find((c) => c.phoneKey === initialKey) : null;
  const initialTab = initialConv && initialConv.archived ? "archived" : "inbox";
  const [tab, setTab] = useState(initialTab);
  const [activeKey, setActiveKey] = useState(() => {
    if (initialKey && initialConv) return initialKey;
    // No incoming key → in two-pane, restore the last thread you were reading
    // (falling back to the top of the Inbox), so the panel never opens on an
    // empty right pane. Stacked mode still starts on the LIST: on a phone the
    // conversation is full-screen, and auto-opening one would hide the inbox
    // behind it every single time.
    return twoPane ? resolveInitialKey(conversations) : null;
  });
  const [showTpl, setShowTpl] = useState(false);
  const searchRef = useRef(null); // "/" focuses the search box
  // v18.17.0: the search field opens out of its magnifier (the title row's note
  // at `filterControls`). Open while pressed open OR while it holds text, so a
  // live search (App's `query`, which outlives the panel) is never behind a
  // closed field.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchShown = searchOpen || !!query;
  // Focus in the same call as the open: on iOS only a focus inside the press
  // raises the keyboard. The field is mounted whenever the title row draws the
  // list's controls, so it is there to take it. Where it is NOT (a phone with a
  // conversation open, `showFilters` false) there is nothing to open: "/" from
  // a keyboard there used to leave the list an open, empty, unfocused field that
  // only a focus and a blur would close (/code-review).
  function openSearch() {
    if (!searchRef.current) return;
    setSearchOpen(true);
    searchRef.current.focus({ preventScroll: true });
  }
  // The ✕ and Escape: empty it and fold it back into the icon.
  function closeSearch() {
    setQuery("");
    setSearchOpen(false);
    if (searchRef.current && document.activeElement === searchRef.current) searchRef.current.blur();
  }

  // ── Multi-select (bulk archive / restore / delete) ──────────────────────────
  // selectMode flips the list rows into checkbox mode (row click toggles the
  // checkbox instead of opening the conversation). `selected` holds phoneKeys.
  // Works in both tabs; the bulk action bar's actions depend on the active tab.
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  function clearSelection() { setSelected(new Set()); }
  function exitSelectMode() { setSelectMode(false); setSelected(new Set()); setConfirmBulkDelete(false); }
  function toggleSelect(key) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key); else next.add(key);
      return next;
    });
  }
  // The conversations currently visible in this tab (after search/needs-action),
  // in render order — drives "Select all" and the selected-count display.
  const visibleInTab = sortConversations(filteredConvs, tab === "archived");
  const allVisibleSelected = visibleInTab.length > 0 && visibleInTab.every((c) => selected.has(c.phoneKey));
  function selectAllVisible() { setSelected(new Set(visibleInTab.map((c) => c.phoneKey))); }
  // Restrict the acted-on set to what's actually in the current tab (a stale key
  // from the other tab can't leak in — selection clears on tab switch anyway).
  function selectedKeysInTab() { return visibleInTab.filter((c) => selected.has(c.phoneKey)).map((c) => c.phoneKey); }

  function switchTab(next) {
    if (next === tab) return;
    setTab(next);
    setSelected(new Set()); // selection is per-tab; drop it on switch
    // Two-pane: land on the top of the new tab. Stacked: show that tab's list.
    setActiveKey(twoPane ? topKeyOfTab(conversations, next) : null);
  }

  function runBulk(action) {
    const keys = selectedKeysInTab();
    if (!keys.length) return;
    if (action === "archive" && onBulkArchive) onBulkArchive(keys);
    else if (action === "unarchive" && onBulkUnarchive) onBulkUnarchive(keys);
    else if (action === "delete" && onBulkDelete) onBulkDelete(keys);
    exitSelectMode();
  }

  // When the layout widens to two-pane with nothing selected (e.g. the inbox was
  // opened narrow, then the window crossed the breakpoint), auto-select the top
  // conversation of the current tab — matching open-wide / tab-switch behaviour.
  // Ref-gated to the narrow→wide transition so it never re-fires when the
  // selection is dropped for other reasons (the archive / tab-leave effect below).
  const prevTwoPane = useRef(twoPane);
  useEffect(() => {
    const was = prevTwoPane.current;
    prevTwoPane.current = twoPane;
    if (twoPane && !was && !activeKey) {
      const top = tab === "inbox" ? resolveInitialKey(conversations) : topKeyOfTab(conversations, tab);
      if (top) setActiveKey(top);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires on the narrow→wide change only; activeKey, tab and conversations are read then, not watched
  }, [twoPane]);

  // Keyboard: Esc (close templates → back to list on mobile → close inbox), plus
  // in-panel navigation — ←/→ switch tabs, ↑/↓ walk the conversation list.
  //
  // ── CAPTURE phase, and it is load-bearing (17.15.0-wa-sandbox) ─────────────
  // This panel now has TWO Escape handlers over it: this one, and the app-wide
  // chain in `useKeyboardShortcuts`, which since the modal stack landed has an
  // `inbox` entry that calls `closeInbox`. Both listen on `window`, and the
  // global one is registered first (BookingApp mounts before this panel), so on
  // a bubble listener it would win EVERY press — closing the whole inbox when
  // the user meant to dismiss the Templates editor, cancel the bulk-delete
  // confirm, leave select mode, or go back to the list on a phone. Four
  // sub-states, none of which the stack can see, because none of them is a
  // modal-stack entry.
  //
  // Capture reverses that: a capture listener on `window` runs before any
  // bubble listener on it, so this handler gets first refusal. Where it HANDLES
  // the key it stops propagation and the global never sees it; where it does
  // not — the plain close — it deliberately falls through, and the global's
  // `closeInbox` does the closing. That keeps ONE owner for the full close,
  // which matters because `closeInbox` also clears the filter and the
  // return-to-inbox key that must not outlive the panel.
  //
  // Safe for the other keys in here: the global returns early on `anyModal`,
  // which is true whenever this panel is open, so its letter and arrow branches
  // are unreachable from under the inbox either way.
  useEffect(() => {
    function onKey(e) {
      if (!onTop) return;
      // v18.14.0: an open ⋯ menu has the keyboard (ConversationMenu). Its listener
      // is on `window` in the capture phase too, and this one is re-added on every
      // render, so neither can count on running first. The DOM says whether it is
      // open, which needs no prop through ConversationView to stay true.
      if (document.querySelector('[role="menu"]')) return;
      if (e.key === "Escape") {
        // Each of these CONSUMES the key — see the note above.
        const consume = () => { e.preventDefault(); e.stopPropagation(); };
        if (showTpl) { consume(); setShowTpl(false); return; }
        if (confirmBulkDelete) { consume(); setConfirmBulkDelete(false); return; }
        // v18.17.0: Escape in the search field closes the search first.
        if (searchRef.current && e.target === searchRef.current && searchShown) { consume(); closeSearch(); return; }
        if (selectMode) { consume(); exitSelectMode(); return; }
        if (!twoPane && activeKey) { consume(); setActiveKey(null); return; }
        // Falls through on purpose: the global chain closes the inbox, so the
        // filter state goes with it.
        return;
      }
      // Never hijack typing (the reply textarea) or fire under the Templates modal.
      if (showTpl) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      // ←/→ : switch Inbox ⇄ Archived (both layouts).
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        switchTab(tab === "inbox" ? "archived" : "inbox");
        return;
      }
      // ↑/↓ : move the selection through the current tab's list. Two-pane only —
      // in stacked mode selecting opens the conversation full-screen, which isn't
      // "list navigation".
      if ((e.key === "ArrowUp" || e.key === "ArrowDown") && twoPane) {
        const list = sortConversations(filteredConvs, tab === "archived");
        if (!list.length) return;
        e.preventDefault();
        const idx = list.findIndex((c) => c.phoneKey === activeKey);
        const next = idx < 0 ? 0
          : e.key === "ArrowDown" ? Math.min(idx + 1, list.length - 1)
          : Math.max(idx - 1, 0);
        setActiveKey(list[next].phoneKey);
        return;
      }
      // Ignore when a modifier is held so browser combos pass through.
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      // SHIFT belongs here too, but ONLY for the single-letter shortcuts.
      //
      // Why it belongs: none of the letters below is a shift-combo, but the APP
      // has some — Shift+D is the theme toggle, deliberately checked ABOVE the
      // global handler's `anyModal` early return so it keeps working over any
      // modal, this panel included. These are two separate window listeners, so
      // `preventDefault` here does not stop the other one: Shift+D toggled the
      // theme AND dismissed the open draft.
      //
      // Why ONLY letters, which the first version of this fix got wrong: on a
      // SPANISH keyboard — which is what the restaurant uses — "/" is Shift+7,
      // and on a German one likewise. A blanket `e.shiftKey` bail therefore
      // killed the "/" search shortcut for exactly the people this app is for,
      // while testing perfectly on a US layout. A shifted NON-letter is just
      // how that character is typed; a shifted letter is a combo aimed
      // elsewhere.
      if (e.shiftKey && /^[a-z]$/.test(k)) return;
      // The active conversation's PENDING new_booking draft enables A=Accept / D=Dismiss.
      const ac = activeKey ? conversations.find((c) => c.phoneKey === activeKey) : null;
      const draftPending = !!(ac && ac.draftStatus === "parsed" && ac.draftData && (ac.draftData.intent || "new_booking") === "new_booking");
      if (k === "s") { e.preventDefault(); if (selectMode) exitSelectMode(); else setSelectMode(true); return; }
      if (k === "t") { e.preventDefault(); setShowTpl(true); return; }
      if (k === "a") {
        e.preventDefault();
        if (draftPending && onAccept) onAccept(ac);  // draft visible → Accept takes precedence
        else setNeedsAction((v) => !v);              // otherwise toggle the Needs-action filter
        return;
      }
      if (k === "d") {
        if (draftPending && onDismiss) { e.preventDefault(); onDismiss(ac.phoneKey); }
        return;
      }
      // / → open and focus the search box.
      // v18.17.0: it opens the field first, which is a magnifier until then.
      if (e.key === "/") { e.preventDefault(); openSearch(); return; }
      // H → Archive (Inbox tab): bulk-archive the selection in select mode,
      // else archive the active conversation. v18.17.0 (Patryk): H, for "hide",
      // where it was Backspace, a key that does other work everywhere else.
      if (k === "h" && tab === "inbox") {
        e.preventDefault();
        if (selectMode) { const keys = selectedKeysInTab(); if (keys.length && onBulkArchive) { onBulkArchive(keys); exitSelectMode(); } }
        else if (ac && onArchive) onArchive(ac.phoneKey);
        return;
      }
      // R → Restore (Archived tab): bulk-restore the selection in select mode,
      // else restore the active conversation.
      if (k === "r" && tab === "archived") {
        e.preventDefault();
        if (selectMode) { const keys = selectedKeysInTab(); if (keys.length && onBulkUnarchive) { onBulkUnarchive(keys); exitSelectMode(); } }
        else if (ac && onUnarchive) onUnarchive(ac.phoneKey);
        return;
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // v18.3.2 (the stale-closure triage): NO dependency array, so the listener
    // is re-added on every render and always reads this render's values. The
    // list it had named sixteen of them and left out the selection:
    // `selectedKeysInTab` reads `selected`, and ticking a checkbox re-renders
    // this panel only. The handlers App passes are fresh closures on every App
    // render, which re-ran this effect often enough to hide it, but not after a
    // tick. Measured on DEV: two conversations ticked, Backspace 0.2s or 16s
    // later archived NOTHING (R, the bulk restore, reads the same selection);
    // with two App renders forced between the ticks and the key, it archived
    // both. Re-adding a listener is cheap, and the capture phase above, which is
    // what orders this ahead of the global handler, does not depend on when it
    // was added.
  });
  // Body-scroll lock while the inbox is open. v18.4.2: counted
  // (lib/scroll-lock.js), like Overlay's; a saved inline value went stale
  // when the shell changed its own under the open panel.
  useEffect(() => lockPageScroll(document), []);
  // Mark the active conversation read when selected, and only then. A message
  // that lands in the thread already open stays unread (Patryk's call,
  // v18.3.2): a tablet left on an open thread cannot tell whether anyone saw
  // it, so the badge keeps counting it until somebody taps the thread.
  useEffect(() => {
    if (!activeKey) return;
    const c = conversations.find((x) => x.phoneKey === activeKey);
    if (c && c.unread) onMarkRead(activeKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- marks a thread read when it is selected, not when a message lands in it while open (measured, v18.3.2)
  }, [activeKey]);
  // Remember the open thread for the next time the inbox opens. Only a real
  // selection is stored — clearing to the list (mobile back, archive) leaves the
  // previous memory in place rather than wiping it.
  useEffect(() => {
    if (activeKey) writeLastConv(activeKey);
  }, [activeKey]);
  // v18.8.0: the open conversation, and only it, is listened to. Selecting a
  // thread attaches `messages/<key>`; another selection, Back to the list or
  // closing the inbox detaches it (the effect's cleanup). `watchMessages` is
  // stable while the module is on (a `useCallback` in the hook).
  useEffect(() => {
    if (!activeKey || !watchMessages) return undefined;
    return watchMessages(activeKey);
  }, [activeKey, watchMessages]);
  // Drop the selection if the active conversation leaves the current tab.
  // v18.3.2: `activeKey` is listed too. Every door that selects picks from the
  // current tab, so a new selection passes and nothing runs differently; the
  // list now names everything the check reads.
  // v18.16.0 (follow-up, Patryk): except the way OUT of Archived. An open chat
  // that comes back to the Inbox is followed there, still open: a moved booking's
  // reply drafted into it (measured on DEV: after Open booking and a save, the
  // inbox came back on Archived with nothing selected and the draft one tab
  // away), a reply sent from it, a Restore. Into Archived it is still dropped,
  // since the Inbox is where work waits.
  useEffect(() => {
    if (!activeKey) return;
    const c = conversations.find((x) => x.phoneKey === activeKey);
    if (!c) { setActiveKey(null); return; }
    if (tab === "archived" && !c.archived) { setTab("inbox"); setSelected(new Set()); return; }
    if (!inTab(c, tab)) setActiveKey(null);
  }, [conversations, tab, activeKey]);

  const activeConv = activeKey ? conversations.find((c) => c.phoneKey === activeKey) : null;
  // `undefined` while the thread's first snapshot is on its way (see
  // ConversationView's `loaded`), `[]` once it is known to be empty.
  const activeMessages = activeConv ? messages[activeConv.phoneKey] : undefined;
  const kbFold = !!activeConv && typing === activeConv.phoneKey && short && !shown;
  const unreadCount = conversations.filter((c) => c.unread && !c.archived && !c.muted).length;
  const linkDown = !!(waLink && waLink.status === "disconnected");
  const archivedCount = conversations.filter((c) => c.archived).length;

  // Whether the pane on screen slides in: only for a switch made in one pane, never for
  // the window growing or shrinking past two.
  const [pane, setPane] = useState({ two: twoPane, open: !!activeKey, slide: !twoPane });
  if (pane.two !== twoPane || pane.open !== !!activeKey) setPane({ two: twoPane, open: !!activeKey, slide: !twoPane && !pane.two });
  const slide = pane.slide && !twoPane;

  const listEl = (
    // v18.4.0: in two panes the list folds to nothing while typing (`kbFold`).
    // Its WIDTH eases and its content keeps its own 320px, so the rows are
    // clipped as it closes and never re-wrapped; `inert` keeps the focus out
    // of rows nobody can see.
    <div inert={twoPane && kbFold} style={{ width: twoPane ? (kbFold ? 0 : LIST_W) : "100%", flexShrink: 0, borderRight: twoPane && !kbFold ? "1px solid var(--wa-divider)" : "none", background: "var(--wa-list-bg)", height: "100%", overflow: "hidden", display: twoPane || !activeKey ? "flex" : "none", flexDirection: "column", transition: twoPane ? "width " + M.shift : undefined }}>
      {/* keyed by tab → Inbox⇄Archived switch crossfades the list */}
      <div key={tab} className="mgt-fade-in" style={{ flex: 1, minHeight: 0, minWidth: twoPane ? LIST_W : 0, display: "flex", flexDirection: "column" }}>
        <ConversationList conversations={filteredConvs} draftOwner={draftOwner} activeKey={activeKey} onSelect={setActiveKey} bookings={bookings} contacts={contacts} archivedView={tab === "archived"} emptyLabel={filtersActive ? "No matches." : undefined} selectMode={selectMode} selected={selected} onToggleSelect={toggleSelect} />
      </div>
    </div>
  );
  const viewEl = activeConv ? (
    <div onFocus={onViewFocus} onBlur={onViewBlur} onPointerDown={onViewPointerDown} style={{ flex: 1, minWidth: 0, display: twoPane || activeKey ? "flex" : "none", flexDirection: "column", height: "100%" }}>
      <ConversationView
        conv={activeConv} messages={activeMessages} onBack={() => setActiveKey(null)}
        onSend={(t, say) => onSend(activeConv.phoneKey, t, say)} onSendMedia={onSendMedia ? (blob, meta, say) => onSendMedia(activeConv.phoneKey, blob, meta, say) : null} onAccept={(over) => onAccept(activeConv, over)} onDismiss={() => onDismiss(activeConv.phoneKey)}
        templates={templates} bookings={bookings} contacts={contacts} draftOwner={draftOwner} tagList={tagList}
        contactsSynced={!!(waLink && waLink.contacts && waLink.contacts.firstAt)}
        showBack={!twoPane} phone={winW < 600 || fits.includes("narrow")} compact={compact} hideNumber={shortScreen || fits.includes("low")}
        kbFold={kbFold} onUnfold={unfold}
        onArchive={onArchive} onUnarchive={onUnarchive} onDelete={onDelete} onMute={onMute}
        onCancelLinkedBooking={onCancelLinkedBooking} onOpenLinkedBooking={onOpenLinkedBooking}
        onDismissAcceptedBadge={onDismissAcceptedBadge} onMarkIntentHandled={onMarkIntentHandled}
        onResend={onResend ? (msgId, say) => onResend(activeConv.phoneKey, msgId, say) : undefined}
        onOpenPhoto={onOpenPhoto ? (msg) => onOpenPhoto(activeConv.phoneKey, msg) : undefined}
        onApplyModify={onApplyModify}
        onRecheck={onRecheck}
        regularMin={regularMin}
        liveBookings={liveBookings} tableBlocks={tableBlocks} autoOptimizer={autoOptimizer} waitlist={waitlist}
        onAddToWaitlist={onAddToWaitlist ? () => onAddToWaitlist(activeConv) : null}
      />
    </div>
  ) : (twoPane ? (
    <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", fontSize: T.lead, padding: 24, textAlign: "center" }}>
      {tab === "archived"
        ? (archivedCount ? "Select a conversation from the list." : "No archived conversations.")
        : (conversations.filter((c) => !c.archived).length ? "Select a conversation from the list." : "No conversations yet.")}
    </div>
  ) : null);

  // The mark's menu (above MARK_BTN). Inbox and Archived are a choice of one, the
  // tick on the open list, each with the count its tab carried: the unread red on
  // Inbox, the grey on Archived. ←/→, X and T still do what these rows do.
  const markItems = [
    { id: "inbox", label: "Inbox", checked: tab === "inbox", badge: unreadCount, badgeFill: "var(--wa-unread-dot)", title: "Show the Inbox conversations" + keyHint("inboxTabs"), onPick: () => switchTab("inbox") },
    { id: "archived", label: "Archived", checked: tab === "archived", badge: archivedCount, title: "Show the archived conversations" + keyHint("inboxTabs"), onPick: () => switchTab("archived") },
    ...(onOpenSim ? [{ id: "sim", label: "Simulator", icon: FlaskIcon, rule: true, title: "Open the WhatsApp simulator" + keyHint("simulator"), onPick: onOpenSim }] : []),
    { id: "templates", label: "Edit templates", icon: EditIcon, rule: !onOpenSim, title: "Edit the quick-reply templates" + keyHint("inboxTemplates"), onPick: () => setShowTpl(true) },
  ];
  const markEl = (
    <ConversationMenu
      items={markItems}
      label="WhatsApp menu"
      align="left"
      triggerStyle={mkSolidBtn("var(--wa-green)", MARK_BTN)}
      // A function of the menu's `open` (v18.18.0), so the chevron can turn with it.
      trigger={(open) => (
        <>
          WhatsApp
          {/* Which list is open, opening sideways like the count beside it: swapped
              in one frame, the label grew 109 → 180px and the search box beside it
              jumped 71px (measured on DEV). `pre`, so the leading space is kept;
              Reveal unmounts it once closed, so the name is "WhatsApp" again. */}
          {/* Below two panes the words leave a phone's search box 26px (measured at
              375px: the mark 109 → 180px), so there it is the archive mark, and the
              words stay in the name (Patryk, v18.16.0 follow-up). */}
          <Reveal horizontal show={tab === "archived"}>
            {tab === "archived" ? (twoPane
              ? <span style={{ whiteSpace: "pre" }}> · Archived</span>
              : <span style={{ display: "inline-flex", alignItems: "center", marginLeft: SP.tight }}><span aria-hidden="true" style={{ display: "flex" }}><ArchiveIcon size={IC.inline} /></span><span className="mgt-sr-only"> · Archived</span></span>
            ) : null}
          </Reveal>
          {/* v18.14.0 (correction 27)'s rule, carried from the tab: the count opens
              sideways, so the controls beside the mark slide rather than jump. */}
          <Reveal horizontal show={unreadCount > 0}>
            {unreadCount > 0 ? <span style={MARK_COUNT}>{unreadCount}<span className="mgt-sr-only"> unread</span></span> : null}
          </Reveal>
          {/* v18.18.0 (Patryk): it turns up as the menu opens and back as it
              closes, the Summary's chevron, where it stood still. */}
          <span aria-hidden="true" style={{ display: "flex", marginLeft: SP.tight }}><TurnChevron open={open} flip size={IC.inline} /></span>
        </>
      )}
    />
  );

  // The select toggle, Needs action and the search box: the title row's middle,
  // between the mark and ✕ (v18.16.0 follow-up, Patryk: one row at every width, to
  // give the list and the thread the height a second row took; it was the short
  // screen's arrangement alone, `shortScreen`, since v18.14.0). They belong to the
  // LIST, so on a phone, where an open conversation replaces the list, they go with
  // it and the row is the mark and ✕ (v18.2.0, W5). Order (Patryk, 2026-07-16):
  // Select, then Needs action, then the search box.
  const showFilters = twoPane || !activeKey;
  // Select and Needs action stand beside the search unless a phone needs their room for it.
  const beside = twoPane || !searchShown;
  // v18.18.0 (Patryk): how many of the open list's conversations need a response,
  // on the button as the WhatsApp button's badge. It stays while the filter is on.
  const actionCount = conversations.filter((c) => inTab(c, tab) && isActionable(c)).length;
  const filterControls = (
    <>
      {/* v17.15.6's aria-pressed rule, reaching the module at the 17.16.12
          sync: on these three controls selection is carried by an accent
          fill and NOTHING else, so without the attribute a screen-reader
          user cannot tell which of them are on. `aria-pressed`, not
          `role="switch"` — a switch is a state that STAYS (the Toggle
          atom), these are modes and filters you enter and leave.
          The NAME must not flip with the state, or one control reads as
          two. This one has no text at all, so its flipping `title` WAS its
          name; the static aria-label outranks `title` and demotes the
          flipping text to a description, which is where it belongs. */}
      {/* v18.17.0 (Patryk): on a phone the row leaves the search 80px, so while
          the field is open Select and Needs action fold sideways out of its way,
          on the field's own `reveal`, and come back as it closes. Two panes
          have the room and keep them. RowSlot: the row's gap goes with each. */}
      <RowSlot show={beside} gap={SP.base} speed="reveal">{beside ? (
      <button
        onClick={() => { if (selectMode) exitSelectMode(); else setSelectMode(true); }}
        title={selectMode ? "Exit selection" : "Select conversations"}
        aria-pressed={selectMode}
        aria-label="Select conversations"
        className="mgt-hover-scale mgt-press"
        style={{ flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", background: selectMode ? "var(--wa-green)" : "transparent", color: selectMode ? "var(--text-on-accent)" : "var(--text-muted)", border: "1px solid " + (selectMode ? "var(--wa-green)" : "var(--border-soft)"), borderRadius: R.pill, padding: "8px", minHeight: 36, minWidth: 36, cursor: "pointer", transition: "background-color " + M.tap + ", color " + M.tap + ", transform " + M.tap + ", filter " + M.tap }}
      ><SelectIcon size={IC.chrome} /></button>) : null}</RowSlot>
      {/* v18.17.0 (Patryk): an icon on every screen, where two panes had the
          words beside it. The icon is the list's own: the dot a conversation
          that needs answering carries on its row (ConversationRow), so the
          filter and what it finds wear one mark. Named by the words it no longer
          shows; `aria-pressed` carries the state, the name stays still (the
          note above). While it is ON it does not fold for a phone's search
          (/code-review): it is the only thing on screen saying the list is
          narrowed, and the search's own rule is that a filter in force stays
          in view.
          v18.18.0 (Patryk): the count takes the red, on the WhatsApp button's
          badge at the corner, and the dot is the button's ink (grey, white on
          the pressed green), where v18.17.0 turned the dot itself red. The badge
          is gone at 0. The name silences the contents, so the count reaches a
          screen reader as the description ("3 need a response", "1 needs a
          response", the crash trail's agreement), only while it shows. */}
      <RowSlot show={beside || needsAction} gap={SP.base} speed="reveal">{beside || needsAction ? (
      <button
        onClick={() => setNeedsAction((v) => !v)}
        aria-pressed={needsAction}
        aria-label="Needs action"
        aria-describedby={actionCount ? actionCountId : undefined}
        // No "(A)" here (/code-review): A accepts an open draft first and is
        // this filter only when none is waiting, which a tooltip cannot say.
        title="Show only conversations that need a response"
        className="mgt-hover-scale mgt-press"
        style={{ position: "relative", flexShrink: 0, background: needsAction ? "var(--wa-green)" : "transparent", color: needsAction ? "var(--text-on-accent)" : "var(--text-muted)", border: "1px solid " + (needsAction ? "var(--wa-green)" : "var(--border-soft)"), borderRadius: R.pill, padding: "8px", minHeight: 36, minWidth: 36, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", transition: "background-color " + M.tap + ", color " + M.tap + ", border-color " + M.tap + ", transform " + M.tap + ", filter " + M.tap }}
      >{/* A real 8px dot, not a text ● (the device NotificationStrip uses for a
           section with no icon), the row's size and shape, in the button's ink. */}
        <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: "currentColor", flexShrink: 0 }} />
        <CountBadge n={actionCount} float background="var(--wa-unread-dot)" srText={actionCount === 1 ? "needs a response" : "need a response"} id={actionCountId} /></button>) : null}</RowSlot>
      {/* v18.17.0 (Patryk): search is a magnifier until it is wanted. Pressed
          (or "/"), the field opens out of the icon to the right, to 90% of the
          room the row leaves it, and closes back into it along the same path,
          both on `M.reveal` (520ms, ease-out both ways: Patryk found 385ms too
          fast, the close most of all, and chose a close that settles into the
          icon over one that speeds up into it). ONE pill does both: the field is always mounted at the icon's
          size, so the opening grows the very box the icon sat in rather than
          swapping one element for another, and the focus can be given in the
          press itself (iOS raises the keyboard only for a focus inside the
          gesture). It closes when it is left EMPTY, by its ✕, and by Escape;
          with text it stays open, so a filter in force is always on screen.
          `query` is App's and outlives the panel, so a field reopened on a
          live search starts open. */}
      <div style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center" }}>
        <div style={{ position: "relative", flexShrink: 0, width: searchShown ? "90%" : 36, minWidth: 36, transition: "width " + M.reveal }}>
          {/* 17.15.0-wa-sandbox: a placeholder is not a name. It is not
              exposed as one consistently, and it is gone the moment there is
              a value — so the control a screen reader meets while you are
              typing in it has no name at all. There is no visible label to
              associate here by design (the field is the width of the pane and
              its purpose is obvious to the eye), which is exactly the case
              `aria-label` exists for. */}
          <input /* @no-lift a full-width text input — index.css records exactly this case: the booking form's Date/Time inputs overflowed their Section when they lifted, and 28 of the app's 29 inputs are unlifted for it */
            ref={searchRef}
            aria-label="Search conversations"
            title="Find a conversation by name, number or last message"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onBlur={() => { if (!query) setSearchOpen(false); }}
            // Closed, the field is the icon's backdrop and not a stop of its
            // own: the magnifier button over it is the control. Nor is it in
            // the accessibility tree (/code-review): it carried the button's
            // name, so a screen reader met two "Search conversations" in a
            // row, the first one doing nothing. `tabIndex` -1 keeps it out of
            // the tab order, which is what lets it be hidden; `openSearch`
            // focuses it in the press and the same render un-hides it.
            tabIndex={searchShown ? undefined : -1}
            aria-hidden={searchShown ? undefined : true}
            // v18.2.0 (W5): a phone cut the long one to "Search name, number
            // or". The field is named either way (aria-label above).
            placeholder={twoPane && !shortScreen ? "Search name, number or message…" : "Search…"}
            // v18.10.0: 16px under a finger (.mgt-touch-16, index.css), and a
            // Search key on the phone's keyboard.
            className="mgt-touch-16"
            enterKeyHint="search"
            // The text starts after the magnifier, which stays where it was
            // pressed. Closed, the fill and edge are the round buttons' beside
            // it (transparent on --border-soft), and ease to the field's.
            style={Object.assign({}, mkInp(), { height: H.chrome, fontSize: T.body, padding: "8px 12px", paddingLeft: 32, paddingRight: query ? 30 : 12, background: searchShown ? "var(--bg-input)" : "transparent", border: "1px solid " + (searchShown ? "var(--field-edge)" : "var(--border-soft)"), boxShadow: searchShown ? "var(--shadow-input)" : "none", transition: "background-color " + M.tap + ", border-color " + M.tap + ", box-shadow " + M.tap })}
          />
          {searchShown ? (
            <span aria-hidden="true" style={{ position: "absolute", left: 0, top: 0, width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-muted)", pointerEvents: "none" }}><SearchIcon size={IC.chrome} /></span>
          ) : (
            // No `aria-expanded` (/code-review): this button is gone the
            // moment it opens the field, so it could only ever say "collapsed".
            <button
              onClick={openSearch}
              aria-label="Search conversations"
              title={"Search the conversations" + keyHint("inboxSearch")}
              className="mgt-hover-scale mgt-press"
              style={{ position: "absolute", left: 0, top: 0, width: 36, height: 36, padding: 0, background: "transparent", border: "none", borderRadius: R.pill, color: "var(--text-muted)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "transform " + M.tap + ", filter " + M.tap }}
            ><SearchIcon size={IC.chrome} /></button>
          )}
          <Presence show={!!query} inClass="mgt-appear" outClass="mgt-ghost-out">{query ? <button /* @no-lift transparent, radius-less and absolutely positioned INSIDE the input: the class supplies an opaque --bg-hover-card and no radius (v17.7.0), which is the hard-edged rectangle ConnectionStatus's dot hit — and its scale would be out-specified by this element's own inline translateY(-50%) anyway */ onClick={closeSearch} title="Clear search" className="mgt-press" style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", cursor: "pointer", display: "flex", alignItems: "center", color: "var(--text-muted)", padding: "2px 6px", lineHeight: 1 }}><CloseIcon size={IC.inline} /></button> : null}</Presence>
        </div>
      </div>
    </>
  );

  // The window itself. A press of the bar, twice, goes between the size somebody made and
  // the normal one; with none made there is nowhere to go.
  const frame = !sizable ? null : {
    box: box && box.on ? box : null,
    onBox: (b) => keepBox({ ...b, on: true }),
    onSwap: box ? () => keepBox({ ...box, on: !box.on }) : null,
    onLive: (b) => setLive(panelFit(b.w, b.h, wideScreen)),
  };
  const barTitle = !sizable ? undefined
    : "Drag to move the window, or its edges to size it" + (box ? " · double-click for " + (box.on ? "the normal size" : "your own size") : "");

  return (
    <Overlay /* @static-height panel mode — the card's height is INBOX_PANEL's and its body is a flex column that scrolls inside it, so there is no content-driven height for AutoHeight to ease */ onClose={onClose} panel={{ ...(shortScreen ? INBOX_PANEL_SHORT_SCREEN : INBOX_PANEL), frame }}>
        {/* v18.4.0: the panel's title bar and the list's toolbar fold while
            somebody types a reply on a short screen (`kbFold`, above). */}
        {/* The dialog's NAME, always mounted (`/code-review`). It was the
            wordmark below, and the fold unmounts that: `useDialog` had given
            it an id and pointed `aria-labelledby` there, so the dialog's name
            read "" while folded (measured in Chromium's accessibility tree)
            and stayed "" afterwards, since the remounted heading has no id.
            The wordmark is the same word drawn, so it is hidden from the tree
            rather than announced twice. */}
        <h2 className="mgt-sr-only" {...{ [MODAL_TITLE_ATTR]: "" }}>WhatsApp</h2>
        <Reveal show={!kbFold} inert={kbFold} style={{ flexShrink: 0 }}>
        <div data-panel-bar="" title={barTitle} style={{ ...(sizable ? BAR_HELD : null), padding: "10px 14px", borderBottom: "1px solid var(--wa-divider)", background: "var(--wa-header-bg)", display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          {markEl}
          {showFilters ? <div style={{ display: "flex", alignItems: "center", gap: SP.base, flex: 1, minWidth: 0 }}>{filterControls}</div> : null}
          <button onClick={onClose} title={"Close the inbox" + keyHint("close")} className="mgt-hover-scale mgt-press" style={Object.assign({}, mkBtn({ fontSize: T.title, background: BTN.quiet }), { width: 36, height: 36, minHeight: 36, minWidth: 36, padding: 0, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, lineHeight: 1, marginLeft: "auto" })}><CloseIcon size={IC.chrome} /></button>
        </div>
        {/* v18.9.0: the WhatsApp Business app's connection is broken (Meta's
            account_update, recorded on waLink by the server): every device's
            inbox says so, and why, until it is connected again. Inside the
            title bar's fold, so it makes room while a reply is typed; the
            `role="alert"` is always mounted, outside the Reveal, so the
            disconnection is announced when it happens. `speed="move"`: it
            arrives from a webhook, under nobody's finger, and `--t-reveal`
            is for a disclosure opened by a press (DESIGN.md). */}
        <div role="alert">
          <Reveal show={linkDown} speed="move">
            <div style={{ padding: "8px 14px 0" }}>
              <InlineAlert>{disconnectSentence(waLink && waLink.disconnect)}</InlineAlert>
            </div>
          </Reveal>
        </div>
        </Reveal>
        {/* Bulk action bar — only in select mode. Actions depend on the tab:
            Inbox → Archive; Archived → Restore + Delete (delete behind one
            confirm). Select all / Cancel are always present. Eased open/closed
            with the Reveal atom — same animation as the Summary panel. */}
        <Reveal show={selectMode && !kbFold}>
          <div style={{ padding: "8px 14px", borderBottom: "1px solid var(--wa-divider)", background: "var(--bg-soft)", display: "flex", alignItems: "center", gap: 8, flexShrink: 0, flexWrap: "wrap" }}>
            <button
              onClick={() => { if (allVisibleSelected) clearSelection(); else selectAllVisible(); }}
              className="mgt-hover-scale mgt-press"
              title={allVisibleSelected ? "Clear selection" : "Select all"}
              style={{ flexShrink: 0, background: "transparent", color: "var(--text-primary)", border: "1px solid var(--border-soft)", borderRadius: R.pill, padding: "6px 12px", fontSize: T.body, fontWeight: FW.semi, cursor: "pointer", whiteSpace: "nowrap" }}
            >{allVisibleSelected ? "Clear" : "Select all"}</button>
            <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)" }}>{countLabel(selected.size, "selected")}</span>
            <div style={{ marginLeft: "auto", display: "flex", gap: 6, flexShrink: 0 }}>
              {tab === "archived" ? (
                <>
                  <button onClick={() => runBulk("unarchive")} disabled={selected.size === 0} title={"Move the selected conversations back to the Inbox" + keyHint("inboxRestore")} className="mgt-hover-scale mgt-press" style={mkSolidBtn(selected.size ? "var(--wa-btn-handled)" : BTN.quiet, { padding: "6px 12px", minHeight: H.compact, cursor: selected.size ? "pointer" : "not-allowed", fontSize: T.body, whiteSpace: "nowrap", opacity: selected.size ? 1 : 0.6, display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4 })}><RestoreIcon size={IC.inline} />Restore</button>
                  <button onClick={() => { if (selected.size) { markArmed(); setConfirmBulkDelete(true); } }} disabled={selected.size === 0} title="Delete the selected conversations and their messages (asks first)" className="mgt-hover-scale mgt-press" style={selected.size ? mkDangerBtn({ gap: 4, padding: "6px 12px", minHeight: H.compact, fontSize: T.body, whiteSpace: "nowrap" }) : mkSolidBtn(BTN.quiet, { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4, padding: "6px 12px", minHeight: H.compact, cursor: "not-allowed", fontSize: T.body, whiteSpace: "nowrap", opacity: 0.6 })} ><TrashIcon size={IC.inline} />Delete</button>
                </>
              ) : (
                <button onClick={() => runBulk("archive")} disabled={selected.size === 0} title={"Archive the selected conversations" + keyHint("inboxArchive")} className="mgt-hover-scale mgt-press" style={mkSolidBtn(selected.size ? "var(--wa-green-dark)" : BTN.quiet, { display: "inline-flex", alignItems: "center", justifyContent: "center", gap: 4, padding: "6px 12px", minHeight: H.compact, cursor: selected.size ? "pointer" : "not-allowed", fontSize: T.body, whiteSpace: "nowrap", opacity: selected.size ? 1 : 0.6 })} ><ArchiveIcon size={IC.inline} />Archive</button>
              )}
              <button onClick={exitSelectMode} title={"Leave select mode" + keyHint("close")} className="mgt-hover-scale mgt-press" style={{ background: "transparent", color: "var(--text-muted)", border: "1px solid var(--border-soft)", borderRadius: R.pill, padding: "6px 12px", fontSize: T.body, fontWeight: FW.semi, cursor: "pointer", whiteSpace: "nowrap" }}>Cancel</button>
            </div>
          </div>
        </Reveal>
        <div style={{ flex: 1, display: "flex", flexDirection: "row", minHeight: 0, overflow: "hidden" }}>
          {/* One pane: slide between list and conversation on switch; mounting replays the
              keyframe. Two panes: both. v19.1.0: the conversation keeps its place in the
              tree either way, because the window's edge now crosses between the two under
              somebody's hand, and a remount drops the file waiting in the reply box. */}
          {twoPane || !activeKey ? <div key="list" className={slide ? "mgt-view-in-left" : undefined} style={twoPane ? PANE_LIST : PANE_FILL}>{listEl}</div> : null}
          {twoPane || activeKey ? <div key="view" className={slide ? "mgt-view-in-right" : undefined} style={PANE_FILL}>{viewEl}</div> : null}
        </div>
        <ModalPresence show={showTpl}>{showTpl ? <TemplatesEditor templates={templates} onClose={() => setShowTpl(false)} onSave={(next) => { onSaveTemplates(next); setShowTpl(false); }} /> : null}</ModalPresence>
        <ModalPresence show={confirmBulkDelete}>{confirmBulkDelete ? (
          <Overlay /* @static-height one sentence naming a count fixed when it opens, and two buttons */
            onClose={() => setConfirmBulkDelete(false)}
            footer={<div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
              <button onClick={() => setConfirmBulkDelete(false)} title={"Keep " + (selected.size === 1 ? "the conversation" : "the conversations") + keyHint("close")} className="mgt-hover-scale mgt-press" style={mkBtn({ background: BTN.quiet })}>Back</button>
              <button onClick={() => { if (!armSettled()) return; setConfirmBulkDelete(false); runBulk("delete"); }} title={"Delete " + countLabel(selected.size, "conversation", "conversations") + " and " + (selected.size === 1 ? "its messages" : "their messages") + ", for good"} className="mgt-hover-scale mgt-press" style={mkDangerBtn()}><TrashIcon size={IC.control} />Delete {selected.size}</button>
            </div>}
          >
            <h2 style={{ fontSize: T.title, fontWeight: FW.bold, color: "var(--text-primary)", margin: 0, marginBottom: 8 }}>{"Delete " + countLabel(selected.size, "conversation", "conversations") + "?"}</h2>
            <div style={{ fontSize: T.body, color: "var(--text-muted)" }}>This permanently removes the selected conversations and their messages. This can't be undone.</div>
          </Overlay>
        ) : null}</ModalPresence>
    </Overlay>
  );
}
