/**
 * MGT Bookings
 *
 * The version lives in `__APP_SIGNATURE__` below and NOWHERE else. This line
 * used to carry a number of its own and read "Version 14.1" for three majors:
 * a second copy of a fact, kept in step by nothing, which is the defect this
 * file's own Gotchas table names again and again. Read it from the signature.
 *
 * Copyright © 2026 Patryk Zychowicz. All rights reserved.
 *
 * This source code is proprietary, published for reference only.
 * Unauthorized copying, distribution, modification, or use
 * is strictly prohibited. See the LICENSE file in the repo root.
 *
 * Author:  Patryk Zychowicz
 * Contact: pz.zychowicz@gmail.com
 */
import { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, useSyncExternalStore, lazy, Suspense } from "react";
import { flushSync } from "react-dom";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "./firebase";

// ── Phase A extraction (v15-refactor) ────────────────────────────────────────
// Pure data and pure logic moved into ./lib/* modules. Symbols below are now
// imported rather than defined inline. Behaviour and signatures are unchanged.
//
// Phase C2 (v15-refactor): import lists pruned to only what App.jsx actually
// references in its body. Symbols only used inside ./components/* and
// ./lib/* modules are no longer imported here — they're imported directly
// by their own consumers. Eliminates 31 leftover dead imports from B1–B5.
import {
  OPEN, CLOSE, BLOCK_BG, S, BTN, R, EMPTY_FORM, hoursFor, weekRange, extendActiveGrid, INDOOR, OUTDOOR, ALL_TABLES, TIMELINE_TABLES, M, T, FW, H, IC, SP, APP_NAME, VIEW_ORDER, SCROLL_CLEAR_RULER } from "./lib/constants";

import {
  getDur, toMins, sanitizeBlock,
  histEntry,
  statusOrder,
  getKitchenLoad,
  optimizerActiveFor, reshuffleOffer, syncLiveDurations, bookingsAfterAction,
  findClashes, clashRowId,
  nowTime, newBookingTime,
  lateState, freeingSoon,
  undoSnapshots,
  // v18.0.0 session 7: the length Book Again carries over.
  // v18.3.4: the rules only the edit's save asks (`tablesKept`, the seated and
  // hand-kept refusals, `replacePinnedClashes`, `seatedShiftFor`,
  // `tablesFreeFor`, `offZone`) are imported by `applyEdit` in
  // lib/booking-save.js now. Each one below still has a caller here.
  // v18.5.0 (#17): the status tap's own (`seatNoteFor`, `unseatRestore`,
  // `seatRefusal`, `applySeatedShift`, `seatedElapsed`) left with `planStatus`
  // for lib/status-change.js.
  // v18.0.0 session 8 (C3): the seat that follows a clearing reads the same
  // completion. (v18.6.0: who is still seated there is `formSeatClash`, booking-save.js.)
  completedSeatedPatch,
  // (v18.11.0: `enteredPhone` and `phoneForSave`, the phone rules, are asked by
  // lib/booking-save.js alone now: the save and `waitlistEntry`.)
  // v18.0.0 session 8 (C8): what the save toast is allowed to claim.
  // (v18.3.4: its zone note, `offZoneNote`, is the saves' own, in booking-save.js.)
  savedToast,
  // v18.17.0 (I): whether a write moved anybody else, the claim the toast makes.
  movedOthers,
  // v18.2.0 (C2): the one word for a party's size.
  guestsLabel,
  // v18.2.0 phase 77: any other count and its word, joined the same way.
  countLabel
} from "./lib/booking-logic";

import { useModalStack, modalMap, topModal, MODAL_Z } from "./hooks/useModalStack";
import { useDismissals } from "./hooks/useDismissals";
import { dirtyDates, reconcile } from "./lib/reconcile";
import { dueOccurrences, weekComesBack, withOccurrences } from "./lib/recurring";
import { planDelete, planUndo, planCustomerDelete, withUndoDelta, landedSentence, deleteWords, cancelWords } from "./lib/delete-undo";
import { CONFIRM_MODALS, markArmed, armSettled } from "./lib/arm-guard";
import { afterIdle } from "./lib/after-frame";
import { keyHint } from "./lib/shortcuts";
import { planSettle, settleEffects, carryTransform, moneyOn, moneyAfter, putBackText } from "./lib/voucher-settle";
import { useSchemaGate } from "./hooks/useSchemaGate";
import UpdateRequired from "./components/UpdateRequired";
import { filterByTags, onlyFinishedMatch } from "./lib/tag-filter";
import { undismissedClashes, clashByBooking, clashSpansByTable } from "./lib/clash-view";
// v18.3.4: what the edit form opens with, from the one table of a booking's fields.
import { draftFromBooking } from "./lib/booking-fields";
// v18.3.4: the booking form's two saves as pure plans, the memo every save
// transform shares.
import { applyEdit, buildBooking, memoByPrev, againDraft, goneRefusal, movedRefusal, DELETED_NOW, pickedRefusal, draftForSave, draftRefusal, formSeatClash, kitchenAsk, waitlistEntry, WAITING_GONE, ERASED_REFUSAL } from "./lib/booking-save";
import { normalizePhone, guestTagMap, customerTagTap, GUEST_TAGS_UPDATED } from "./lib/customers";
// v19.3.0 (#2): two devices, one booking. The open edit form follows what another device
// changed and Save asks where both changed one thing; the rules are lib/draft-merge.js.
import { startFollow, settleForSave, setBeside, answerClash } from "./lib/draft-merge";
import { BOOKING_MERGE } from "./lib/booking-merge";
import { changedLine, clashAsk, sameAsk, keptSentence } from "./lib/merge-copy";
import { useFollowRow } from "./hooks/useFollowRow";
import { useDayTurn } from "./hooks/useDayTurn";
import { withWarning } from "./lib/write-path";
// v19.3.0 (#1): what this device still has to send, and what is said about it.
import { toldSentences, statusRefusal, deleteRefusal, waitingText, reconnectText, othersText, logoutText, olderText, SAVED_HERE, NOT_KEPT } from "./lib/outbox";
import { unsentState } from "./lib/outbox-store";
import { logOutLosing, startsAfresh, logOut } from "./lib/leave";
import { NOT_LOADED_FORM } from "./lib/dbError";
import { BothChangedModal } from "./components/BothChangedModal";
import { joinPhone } from "./lib/phone-countries";
import { sameDraft } from "./lib/drafts";
import { draftPrefill } from "./lib/draft-check";
import { READY, DISPATCHED, mayDispatch } from "./lib/submitGuard";
import { hourLabel, spanZoom } from "./lib/time-grid";
// v17.8.0: the waitlist placement pass — pure, extracted from this file so it
// can be unit-tested (tests/waitlist-match.test.js).
import { placeWaitlist } from "./lib/waitlist-match";
// v18.4.5: "Download backup" is this hook (the flow and the file's contents are
// lib/backup.js, tests/backup.test.js); the CSV shares its file-saving half.
import { useBackup } from "./hooks/useBackup";
import { useSettingsPanel } from "./hooks/useSettingsPanel";


// ── Phase B1 (v15-refactor): UI atoms extracted to ./components/atoms.jsx ──
// First component file in the codebase using JSX syntax. App.jsx now also
// uses JSX (Phase C3b) so the original B1 note about RC()-vs-JSX
// compatibility no longer applies — both files share a single style.
import { DateField, Overlay, ModalTitle, mkBtn, mkSolidBtn, mkDangerConfirm, Reveal, RowSlot, ModalPresence, SlideView, CountBadge, BusyMark } from "./components/atoms";
// v17.3.4: the two notification-layout render units (state stays in BookingApp).
import { StatusToasts } from "./components/StatusToasts";
import { LargerText } from "./components/LargerText";
import { RefusalToast } from "./components/RefusalToast";
import { SettingsUndoToast } from "./components/SettingsUndoToast";
import { toastBox } from "./lib/toast-box";
import { restart, readingMs, coversUndo, refusalOver } from "./lib/message-time";
import { pageW } from "./lib/page-size";
import { sheetUp } from "./lib/sheet-room";
import { planDrop, dropPreview, dropCheck, planRetime, retimePreview, retimeCheck } from "./lib/drop-plan";
import { nextFreeAfter } from "./lib/cell-offer";
// v18.16.0: a moved booking's new time is drafted for a WhatsApp guest
// (`saveMove`, `doSaveEdit`). The hook already brings this module into the entry.
import { movedSlot, movedReplyWords } from "./lib/whatsapp";
import { planAssign, planReassign, planReshuffle, planUnlock, lockedOn, swapSlot, liveSwap } from "./lib/manual-assign";
import { planStatus, planCancel, completeCleared, seatClashSnap } from "./lib/status-change";
import { appBannerSections } from "./components/AppBanners";
import { FullBar } from "./components/FullBar"; // v19.1.0
import { FullCardButton } from "./components/FullCardButton";
import { NotificationStrip } from "./components/NotificationStrip";


// ── Phase B2 (v15-refactor): secondary modals ─────────────────────────────
// ManualModal (assign/swap UI) and BlockModal (table-level block editor)
// extracted to ./components/. JSX. TableGrid is consumed by both modals
// internally; no longer imported by App.jsx directly (v14.1.13 cleanup).
import { ManualModal } from "./components/ManualModal";
import { BlockModal }  from "./components/BlockModal";

// ── Phase B3 (v15-refactor): Settings modal tree ──────────────────────────
// SettingsContent (modal body), TabBar, GeneralTabContent and CogIcon
// extracted to ./components/Settings.jsx. The Reminders tab body and the
// Shortcuts cheatsheet live in ./components/Reminders.jsx and Shortcuts.jsx
// respectively (each imported transitively by Settings.jsx — App.jsx only
// needs SettingsContent). ReminderEditor (modal at z-index 250)
// gets its own file because it's a top-level modal, mirroring how
// ManualModal and BlockModal were treated in B2.
// v17.1.0 (Tier 3 code-splitting): the Settings modal tree (5 tab bodies +
// the floor-plan editor) is the largest UI subtree that is NOT needed at
// startup — it now loads as a lazy chunk on first open. SETTINGS_TABS (the
// keyboard-nav tab cycle) is imported by useKeyboardShortcuts.js (v17.3.3) —
// App.jsx itself keeps no static dependency on the Settings chrome.

// v17.1.0 /code-review fix #1 — resilient lazy loader. A rejected chunk fetch
// almost always means the deployment changed under an open tab (Vercel serves
// only the CURRENT build's hashed assets, so after a deploy the old URLs 404 —
// and tablets here stay open for days). Without this, the first tap on ⚙/M//"/"
// after a deploy would hit an unhandled rejection with no error boundary and
// blank the whole app mid-service. On failure: reload ONCE to pick up the new
// build (sessionStorage flag prevents a reload loop if the network is really
// down) and render a readable fallback meanwhile. A successful load clears the
// flag so a LATER genuine failure can reload again.
//
// v18.14.0 (correction 34, Patryk): `preload` fetches a chunk before anybody asks for
// it. Once it is here the thenable below answers inside the call, so React.lazy renders
// without suspending and a first open is a whole one. A bare thenable, because a real
// promise answers a microtask late and lazy suspends on that. It leans on how lazy reads
// a thenable, which tests/settings-preload.test.js runs; if that ever changes, the cost
// is the one frame of fallback we had. A failed preload says nothing: the open then takes
// the ordinary path, with its reload and its readable error.
//
// v18.14.0 (/code-review): the flag is cleared by a surface somebody ASKED for, on either
// path, and never by a preload, which is nobody asking. It ran at every boot, so a chunk
// that can never load reloaded the app at each press and its error never showed: three
// presses, three reloads, measured with one screen's chunk refused.
function lazyChunk(load,name){
  let ready=null;
  function arrived(m){
    try{sessionStorage.removeItem("mgt-chunk-reload");}catch{/* ignore */}
    return m;
  }
  const chunk=lazy(function(){
    if(ready){arrived(ready);return {then:function(ok){ok(ready);}};}
    return load().then(arrived).catch(function(err){
      console.error("[chunk] failed to load "+name,err);
      try{
        if(!sessionStorage.getItem("mgt-chunk-reload")){
          sessionStorage.setItem("mgt-chunk-reload","1");
          window.location.reload();
        }
      }catch{/* ignore */}
      return {default:function ChunkLoadError(){
        return <div style={{padding:16,fontSize: T.body,fontWeight: FW.semi,color:"var(--danger-text)"}}>Couldn’t load this screen — the app may have been updated. Please reload.</div>;
      }};
    });
  });
  chunk.preload=function(){load().then(function(m){ready=m;}).catch(function(){/* ignore */});};
  return chunk;
}
const SettingsContent = lazyChunk(function(){return import("./components/Settings").then(function(m){return {default:m.SettingsContent};});},"Settings");
// v19.0.0 phase 4: the lock screen, lazy and PRELOADED on a PIN device (App's
// effect), so a lock never waits on the network for it. Until it lands the
// cover is up and blank, which is the point of drawing the cover in App.
const LockScreen = lazyChunk(function(){return import("./components/LockScreen");},"Lock screen");
// v19.0.0 phase 10: a manager's approval, lazy and preloaded with it.
const ApprovalModal = lazyChunk(function(){return import("./components/ApprovalModal");},"Approval");
// v18.0.0 phase 3: LAZY, and measured. A static import here put the whole
// Admin panel in the STARTUP bundle — 98.74 → 104.13 kB gz — because App
// imports it while `Settings.jsx` only imports it lazily, so the one static
// reference wins and the v17.1.0 lazy-Settings split is defeated for a screen
// almost nobody opens. It resolves to the SAME chunk `Settings.jsx` pulls, so
// by the time the Admin tab can be reached it is already fetched and the
// Suspense fallback never paints.
const RolesModal = lazyChunk(function(){return import("./components/AdminSettings").then(function(m){return {default:m.RolesModal};});},"Capabilities");
// v18.0.0 session 8: the activity log, lazy for the same reason as the panel
// above — it is reachable only from the Admin tab, and a static import here
// would pull it into the startup bundle for a screen almost nobody opens.
// Mapped to `{default: …}` rather than handed the module namespace: `lazyChunk`
// wants a default export and a bare namespace throws "Cannot convert object to
// primitive value" from inside <Lazy>, naming neither the component nor the
// cause (the v18.0.0 phase 5b trap).
const ActivityLogModal = lazyChunk(function(){return import("./components/ActivityLogModal").then(function(m){return {default:m.ActivityLogModal};});},"Activity log");
import { ReminderEditor }          from "./components/ReminderEditor";

// ── Phase B4 (v15-refactor): Timeline + List views ────────────────────────
// TimelineView (the Gantt-style scrollable grid) and ListView (the sorted
// card list) extracted to ./components/. JSX style. App.jsx renders them
// as JSX elements (Phase C3b). CogIcon (originally imported by App.jsx in
// B3) moved to TimelineView's imports because TimelineView is its only
// consumer.
import { TimelineView } from "./components/TimelineView";
import { TimelineZoomControls } from "./components/TimelineZoomControls";
import { ListView }     from "./components/ListView";
import { Summary }      from "./components/Summary";
// v17.9.0: CogIcon comes straight from Icons.jsx now, not via SettingsChrome's
// re-export. The re-export exists to keep the LAZY-Settings boundary intact for
// importers that predate the move; App has no reason to go the long way round,
// and Icons.jsx has no imports of its own to drag into the startup chunk.
import { BellIcon, BellRingIcon, ChevronLeftIcon, ChevronRightIcon, ClashIcon, CogIcon, LateIcon, NoShowIcon, OffHoursIcon, OverlapIcon, SearchIcon, TrashIcon, UnplacedIcon, VoucherIcon, WaitIcon } from "./components/Icons";
// v17.5.0: Split View — the T/L/P buttons + their long-press/RMB gesture and
// split toolbar (ViewSwitcher), the two-pane container (SplitLayout) and the
// three-step setup popup (SplitMenu).
import { ViewSwitcher }  from "./components/ViewSwitcher";
// v18.2.0: the Settings card's tablet width, from the eager chunk (Settings is lazy).
import { SETTINGS_CARD_W } from "./components/SettingsChrome";
import { SplitLayout }   from "./components/SplitLayout";
import { SplitMenu }     from "./components/SplitMenu";
const WeekView = lazyChunk(function(){return import("./components/WeekView").then(function(m){return {default:m.WeekView};});},"WeekView"); // v17.1.0: lazy (opened on demand)
import { LateBanner }   from "./components/LateBanner";
import { OverlapBanner } from "./components/OverlapBanner";
import { ClashBanner } from "./components/ClashBanner";
import { UnplacedBanner } from "./components/UnplacedBanner";
import { OffHoursBanner } from "./components/OffHoursBanner";
import { offHoursOf } from "./lib/off-hours";
import { unplacedOf } from "./lib/unplaced";
import { ConnectionStatus } from "./components/ConnectionStatus";

// ── Phase B5 (v15-refactor): Final modal & screen extraction ──────────────
// LoginScreen (the unauthenticated entry screen), WalkinForm (the walk-in
// flow), PrefPickerModal (the preferred-tables soft-hint picker), and
// HistoryPopup (the per-booking audit trail) extracted to ./components/.
// JSX style. App.jsx renders them as JSX elements (Phase C3b). The original
// B5 deferral of BookingForm was resolved in Phase E1 (v14.1.12) — see
// BookingFormModal import below.
import { LoginScreen }     from "./components/LoginScreen";
// v19.0.0 phase 4: PIN login's lock. The cover is synchronous (App draws it the
// frame a lock starts); the lock screen inside it is a lazy chunk, below.
import { LockCover }       from "./components/LockCover";
import { UnderLock }       from "./components/UnderLock";
import { usePinLock }      from "./hooks/usePinLock";
import { useLockTriggers } from "./hooks/useLockTriggers";
import { usePinRoster }    from "./hooks/usePinRoster";
import { draftNoteOf }     from "./lib/lock-screen";
// v19.0.0 phase 8: who is on, and the way to lock, beside the connection dot.
import { lockNow, pinState } from "./lib/pin-store";
// v19.0.0 phase 9: a lock by hand goes in the sign-in log, under the person.
import { logSession }      from "./lib/session-log";
// v19.0.0 phase 10: a manager's approval of one refused action on a PIN device.
import { askOf, grantApproval, endApproval, approvalCovers, approvalVia, approvalText, needText, approvalState, subscribeApproval, noteSurfaces, justSpent } from "./lib/approval";
import { WalkinForm }      from "./components/WalkinForm";
import { PrefPickerModal } from "./components/PrefPickerModal";
import { HistoryPopup }    from "./components/HistoryPopup";

// ── Phase E1 (v14.1.12): Booking form modal extracted ─────────────────────
// `<BookingFormModal>` owns the form modal's render tree and all derivations
// that exist only to feed it (formAvail, tablesBtn, kitchenSection, etc.).
// First component-shape extraction since Phase B5 — the deferred-from-B5
// piece. Controlled-component pattern matching WalkinForm: form draft +
// lifecycle handlers stay in BookingApp; the component fires callbacks.
// 14 props total. The "18+ prop API" warning from the B5 deferral note
// turned out conservative — callback-shaped triggers (onOpenPrefPicker
// vs setShowPrefPicker, etc.) compressed the surface meaningfully.
import { BookingFormModal } from "./components/BookingFormModal";


// ── Phase C2 (v15-refactor): custom hooks extracted to ./hooks/ ───────────
// `useWinW` (viewport-width hook used to compute isMobile) moved out of
// App.jsx. One hook per file in src/hooks/, mirroring the components/
// pattern. No barrel index — explicit imports keep dependencies visible.
import { useWinW } from "./hooks/useWinW";
import { useWinH } from "./hooks/useWinH";
import { useUndoPill } from "./hooks/useUndoPill";
import { useOutbox } from "./hooks/useOutbox";
import { isCompact } from "./lib/compact-shell";
// v18.2.0: whether the Summary shares the date controls' flex line — see
// DATE_CTRL_DROP and the hook's own header.
import { useSharesLine } from "./hooks/useSharesLine";

// ── v14.2.0: Dark-mode theming hook ───────────────────────────────────────
// `useThemeMode(explicitPref)` -> isDark, writing <html data-theme>. Ported
// from MGT Scheduling (same cross-app contract). Preference source is
// per-device localStorage (Bookings has no Firebase settings node) — read via
// readThemePref() in useShellPrefs and written by the Settings toggle. The no-flash
// script in index.html paints the theme before React mounts.
// See MGT_Bookings_dark-mode_PORT_INSTRUCTIONS.md.
import { useThemeMode } from "./hooks/useThemeMode";

// ── Phase D1 (v14.1.8): Firebase persistence subsystem extracted ──────────
// `usePersistence` owns bookings, tableBlocks, all write-guards, the four
// Firebase listeners, and the auto-extend effect. Returns the values and
// savers BookingApp consumes. Args: {autoOptimizer, nowMins} — both now
// sourced from D3 hooks below; hook signature unchanged.
import { usePersistence } from "./hooks/usePersistence";
import { usePresence } from "./hooks/usePresence";

// ── v14.4.0 / v15.0.0: Operating-hours subsystem (Settings → General) ───────────
// `useOperatingHours(viewDate)` owns the editable PER-WEEKDAY schedule, persisted
// to Firebase (settings/operatingHours — the app's FIRST settings node, shared
// across devices) and applies the ACTIVE view-day's hours to constants.js's live
// OPEN/CLOSE/GRID_CLOSE bindings so the timeline grid + form time limits track the
// viewed day. Returns {weekHours, saveDayHours, saveAllDays}.
import { useOperatingHours } from "./hooks/useOperatingHours";
import { useDayShifts } from "./hooks/useDayShifts";
import { useOptimizerSettings } from "./hooks/useOptimizerSettings";

// ── v16.1.0: Booking-defaults subsystem (Settings → General) ───────────────
// `useBookingDefaults` owns the 5th settings node (settings/bookingDefaults):
// size→duration tiers (feeds getDur via the DUR_TIERS live binding) + the
// running-late thresholds (feed the lateMap derivation below).
import { useBookingDefaults } from "./hooks/useBookingDefaults";
// v17.0.0: `useGeneralSettings` owns the 6th settings node (settings/general):
// restaurant name, currency symbol, phone prefix, Regular threshold, late-
// banner collapse threshold, waitlist match window, undo-toast duration —
// the ex-hard-coded literals from the multi-tenancy configurability pass.
import { useGeneralSettings } from "./hooks/useGeneralSettings";
// v17.6.0: per-user preferences (settings/users/{uid}/prefs) — the first
// settings node that is NOT restaurant-wide. See useUserPrefs.js for what
// syncs, what stays per-device, and why the localStorage mirror stays.
import { useUserPrefs } from "./hooks/useUserPrefs";
// v18.13.2: the shell's preferences and Split View. `readTlSettings` seeds the zoom,
// `readThemePref` is what SignedOutTheme mounts with.
import { useFullCard } from "./hooks/useFullCard"; // v19.1.0
import { useShellPrefs, readTlSettings, readThemePref } from "./hooks/useShellPrefs";
import { LargeText } from "./lib/large-text"; // v19.3.0 (#10)
import { useLayout } from "./hooks/useLayout";
import { useSettingsUndo } from "./hooks/useSettingsUndo";

// ── Phase D2 (v14.1.9): Reminder subsystem extracted ──────────────────────
// `useReminders` owns reminders + reminderFires state, editor + delete-confirm
// state, write-guards, both Firebase listeners, the prune and 30s-tick effects,
// all action handlers, and the banner derivation + JSX. Args:
// {nowMins, setWriteWarning} — nowMins for banner re-evaluation, setWriteWarning
// (from usePersistence) so reminder save-refusals share the same banner.
import { useReminders } from "./hooks/useReminders";

// ── Phase D3 (v14.1.10): Time tick + optimizer thermostat extracted ───────
// `useNowMins` owns the 15s wall-clock tick that drives seated-duration math,
// banner re-evaluation, and downstream hook dep arrays. No args; returns just
// { nowMins }. Setter stays internal — nothing outside the tick effect writes.
import { useNowMins } from "./hooks/useNowMins";
//
// `useAutoOptimizer` owns the optimizer feature flag plus its daily reset:
// auto-off at 15:00 for today's shift, auto-on at new-day-start (before
// 15:00). Args: { nowMins } drives both effects' dep arrays. Returns
// { autoOptimizer, setAutoOptimizer } — both used externally (kbRef + the
// TimelineView legend toggle). Daily-reset refs stay internal.
import { useAutoOptimizer } from "./hooks/useAutoOptimizer";

// ── Phase D4 (v14.1.11): Walk-in subsystem extracted ──────────────────────
// `useWalkin` owns walk-in state (showWalkin / walkinForm / walkinError), the
// today-scoped numbering helper, and the three handlers (openWalkin /
// doSaveWalkin / saveWalkin). Args: {bookings, saveBookings, setViewDate,
// getUser, confirmKitchen, setConfirmKitchen}. confirmKitchen is shared
// state owned by BookingApp because doSave (booking-form save) also raises
// the same modal — identical pattern to D2's setWriteWarning sharing. The
// walk-in modal mount JSX and the shared confirm-kitchen modal stay in
// BookingApp.
import { useWalkin } from "./hooks/useWalkin";

// ── v16.0.0: Waitlist ───────────────────────────────────────────────────────
// useWaitlist owns the Firebase `waitlist` node (6th collection, reminders-
// pattern write-guard); WaitlistPanel is the Overlay listing the viewed day's
// entries. Active matching (does a table currently fit each entry?) is a
// BookingApp effect → `waitAvail` state, derived via trialFits, not persisted.
import { useWaitlist } from "./hooks/useWaitlist";
// v18.0.0: gift vouchers — the 8th persisted collection, `/vouchers/{CODE}`
// keyed by the code itself so uniqueness is a property of the storage. Its
// write path is the /bookings per-child CAS, not the whole-node revGuard one;
// see the hook's header for why the data forces that. `useVoucherDefaults`
// owns the 9th settings node (settings/voucherDefaults): the default validity
// period, edited in the Vouchers tab because a voucher setting belongs where
// vouchers are.
import { useVouchers } from "./hooks/useVouchers";
import { useRoles } from "./hooks/useRoles";
import { personName } from "./lib/roles";
import { useVoucherDefaults } from "./hooks/useVoucherDefaults";
// v18.5.0: the tag list (settings/tags), the 10th settings node — the guest and
// occasion tags a booking can carry. Its decisions are lib/tags.js.
import { useTagSettings } from "./hooks/useTagSettings";
// v18.11.0: Book from the waitlist keeps the occasion tags the list still has.
import { knownTagIds, sanitizeTagList, cleanTagIds } from "./lib/tags";
// v18.0.0 session 8: the activity log. `useActivityLog` installs the module-level
// sink every writer emits into.
import { useActivityLog, redactGuest } from "./hooks/useActivityLog";
// v18.15.0: the admin's crash trail (the count on the gear → Admin → the log).
import { useCrashTrail } from "./hooks/useCrashTrail";
// v18.0.0 session 8 (item 7): `attachRefusal` — Book Again pre-attaches the
// source visit's voucher, and only when the same rule the picker applies allows
// it, so the form never opens holding an attachment Save would refuse.
import { normalizeCode, voucherState, isUnsettled, remainingOf, money, formatCode, voucherDue, voucherReturnDue } from "./lib/vouchers";
import { hideWarning } from "./lib/modules";
import { VoucherRedeemModal } from "./components/VoucherRedeemModal";
import { SeatNoteModal } from "./components/SeatNoteModal";
import { printRange } from "./lib/print-timeline";
import { SeatClashModal } from "./components/SeatClashModal";
import { VoucherCarryModal } from "./components/VoucherCarryModal";
import { UnsettledBanner } from "./components/UnsettledBanner";
import { useRecurring } from "./hooks/useRecurring";
// v17.3.3: the global keyboard shortcuts + the neutral-space List-deselect
// listener (the whole kbRef machinery) live in useKeyboardShortcuts.js now.
import { useKeyboardShortcuts } from "./hooks/useKeyboardShortcuts";
import { WaitlistPanel } from "./components/WaitlistPanel";
import { WaitAvailBanner } from "./components/WaitAvailBanner";
// v18.4.0: the print chooser, lazy like the two above. Its chunk also holds
// TimelineSheet, which the chooser hands back with the job (see `doPrint`): the
// sheet has to mount synchronously inside the Print click, so it cannot be a
// lazy component of its own, and it is loaded by the time Print can be pressed.
const PrintModal = lazyChunk(function(){return import("./components/PrintModal").then(function(m){return {default:m.PrintModal};});},"Print");
// v18.10.0: the special-day editor — opened from Settings (itself lazy) and the
// Summary, rarely, so it stays out of the startup chunk (3.2 kB gz measured).
const SpecialDayModal = lazyChunk(function(){return import("./components/SpecialDayModal").then(function(m){return {default:m.SpecialDayModal};});},"Special day");
const SearchPanel = lazyChunk(function(){return import("./components/SearchPanel").then(function(m){return {default:m.SearchPanel};});},"SearchPanel"); // v17.1.0: lazy (opened on demand)
import { PlanView } from "./components/PlanView"; // v17.0.0: the floor-plan view
import { DaySheet } from "./components/DaySheet";
import { useWindowAtTop } from "./hooks/useWindowAtTop";
import { useReshuffleSuggest } from "./hooks/useReshuffleSuggest";
import { todayStr, nowMinutes, stepDate, formatDay } from "./lib/day";
// v18.15.0: the header's "whose clock is this" note.
import { zoneNote, offsetLabel } from "./lib/time-zones";
import { onPrintEnd, printOrReport, PRINT_IGNORED_TEXT } from "./lib/print-end";
import { retentionLabel, bookingToken } from "./lib/activity";
import { noteCrashView, newCrashesText } from "./lib/crash-report";

// ── WhatsApp Inbox (parallel sandbox, NOT yet a shipped feature) ──────────────
// `useWhatsApp` owns the DEV-Firebase WA data layer (conversations/messages/
// templates) + every inbox handler + the draft→form seam. InboxPanel is the
// inbox overlay. WaSimulator + the wa-sim modules are the SANDBOX-ONLY local
// stand-in for the (deferred) Meta webhook + LLM — every simulator surface is
// gated behind WA_SANDBOX (dev server, or a deployed sandbox build with
// VITE_FB_TARGET=dev) so it can never appear in a real production build.
import { useWhatsApp } from "./hooks/useWhatsApp";
import { useWaSettings } from "./hooks/useWaSettings";
// v18.8.0 phase 9: the inbox and the photo viewer are LAZY, like Settings. As
// static imports every restaurant downloaded the whole inbox at startup, the
// module switched off included, and phase 8's draft check took the startup
// bundle past Vite's 500 kB warning (502.53 kB). The hook above stays eager:
// it is the data layer (the listeners, the unread count, Accept's seam), and
// only the screens wait until they are opened. Mapped to `{default: …}` for the
// `lazyChunk` reason the WaSimulator comment below gives.
const InboxPanel = lazyChunk(function(){return import("./components/whatsapp/InboxPanel").then(function(m){return {default:m.InboxPanel};});},"WhatsApp inbox");
const PhotoViewer = lazyChunk(function(){return import("./components/whatsapp/PhotoViewer").then(function(m){return {default:m.PhotoViewer};});},"Photo viewer");
// v18.0.0 phase 5b — the simulator does not reach production through a STATIC
// import. Measured on the phase-5a build: `WA_SANDBOX` folds to `false` and
// Rollup did strip the WaSimulator COMPONENT (none of its UI strings survive),
// but `lib/wa-sim.js`, `lib/wa-sim-scenarios.js` and `lib/wa-backend.js` shipped
// anyway — `fetch("/api/wa-sim-inbound")`, the `[waSim]` logging and the fixture
// phone numbers were all in `dist/`. So the effect's old comment ("the whole
// effect is dead-code-eliminated in a real prod build") was half true, in the
// half nobody had checked. A dynamic import inside the dead branch is not an
// optimisation here: it is what makes the claim structurally true, because an
// `import()` Rollup can prove unreachable emits no chunk at all.
// `{default: m.WaSimulator}` like the four lazyChunk call sites above it, and NOT
// the bare module: `WaSimulator` is a NAMED export, React.lazy wants a default,
// and handing it a module namespace object throws "Cannot convert object to
// primitive value" from inside <Lazy> — a crash with no mention of the export
// shape anywhere in it. Caught by opening the simulator, not by build or lint.
const WaSimulator = lazyChunk(function(){return import("./components/whatsapp/WaSimulator").then(function(m){return {default:m.WaSimulator};});},"WaSimulator");
import { WA_SANDBOX, SANDBOX_DEPLOY } from "./lib/waSandbox";


// ── App fingerprint (do not remove) ──────────────────────────────────────────
// Module-level identity record. Survives bundling/minification — the strings
// below remain readable in any deployed bundle. Referenced by the boot banner
// (window assignment + console.log) so the bundler cannot tree-shake it.
// Forensic evidence of origin if this code appears in an unauthorized deployment.
const __APP_SIGNATURE__={
  app:APP_NAME,
  // v18.4.3: ONE literal, and the deployed sandbox suffixes it at build time
  // (`18.4.4-sandbox`). The suffix is the boot banner's only way to say which
  // deployment you are looking at; SANDBOX_DEPLOY folds to false in production,
  // so the restaurant's bundle holds the bare number.
  version:"19.3.3"+(SANDBOX_DEPLOY?"-sandbox":""),
  author:"Patryk Zychowicz",
  contact:"pz.zychowicz@gmail.com",
  copyright:"© 2026 Patryk Zychowicz. All rights reserved.",
  license:"Proprietary — All rights reserved. See LICENSE.",
};
if(typeof window!=="undefined"){window.__MGT_BUILD__=__APP_SIGNATURE__;}

// SUMMARY_KEY ("s") and WEEK_KEY ("m") live in lib/shortcuts.js with their rows
// (v18.4.4; in hooks/useKeyboardShortcuts.js from v17.3.3 until then) — rebind
// there (+ the Shortcuts tab's rows).

// v18.3.4: `memoByPrev`, the prev-identity memo every save transform shares,
// moved to lib/booking-save.js with the edit's save.

// v17.1.0 /code-review fix #3 — stable empty results for the memoized
// derivations' early-exit paths (non-today / feature-off). A fresh {}/[] per
// compute is a NEW identity every minute tick, which busts the views'
// React.memo for zero visual change; these shared consts keep it stable.
const EMPTY_OBJ=Object.freeze({});
const EMPTY_ARR=Object.freeze([]);
// v17.14.0: the ✕-dismissal Sets emptied on a day change. "clash" is absent on
// purpose — it prunes against its own live pairs, which covers the date change
// too (see useDismissals.js).
const DAY_DISMISS_KEYS=Object.freeze(["late","overlap","wait"]);

// ── The two chrome icon buttons (v17.9.0) ────────────────────────────────────
// Find-a-booking and Settings. v17.0.0 round 8 put them in ONE pair in the
// date-nav row so all three views shared them; v17.9.0 (Patryk) splits them by
// what they act on rather than by what they look like. Settings leads the title
// block — it configures the restaurant those two lines describe (its name, its
// tables, its opening hours). Search joins the action cluster on the right,
// between "+ New" and the connection dot — finding a booking is something you
// DO, like adding one.
//
// The style stays 36×36 per v17.8.0's "44 is a floor, not a target": both are still
// secondary chrome, now sitting beside 40px primary pills, and equal width/height is
// what keeps --r-pill a true circle rather than an egg.
//
// v18.14.0 (correction 8, Patryk): and they are quiet buttons. They were the last grey
// discs on the screen, a darker fill and a shadow beside Follow, − and +, which had
// gone quiet, so the two least urgent controls in the header were its heaviest.
//
// A module const in App.jsx rather than an atom or a surviving ViewTools.jsx:
// both call sites are in this file, and exporting a style that nothing else
// reads is distance, not sharing (the lib/time-grid.js lesson).
// ── v18.2.0: the phone's bottom bar ──────────────────────────────────────────
// Walk-in and "+ New" on a phone, thumb-reachable, instead of wrapping onto a
// second header row. Rendered INSIDE <header>, so the header's `inert` (while a
// modal is open) reaches it too; `position: fixed` takes it out of the header's
// layout, not out of its subtree. z 100: over the page and the toast layer
// (60), under every modal (200). No backdrop blur — the ≤4 simultaneous blur
// budget (CLAUDE.md) — so the MOBILE sheet token (0.98 in both themes: opaque
// enough that a timeline row scrolling beneath does not show through, measured
// when `--bg-sheet` was still 0.72), with a hairline and the soft
// shadow to separate it from what scrolls beneath. The safe-area inset keeps
// both buttons clear of an iPhone's home indicator, and (v18.3.0, N7) the side
// insets keep them clear of the notch in landscape; in portrait those are 0.
const MOBILE_BAR={
  position:"fixed",left:0,right:0,bottom:0,zIndex:100,visibility:"visible",
  display:"flex",gap:8,padding:"8px max(12px, var(--side-r)) 8px max(12px, var(--side-l))",
  paddingBottom:"calc(8px + env(safe-area-inset-bottom, 0px))",
  background:"var(--bg-sheet-mobile)",borderTop:"1px solid var(--border-soft)",boxShadow:"var(--shadow-soft)"
};
// The same height, as empty space at the end of <main>: H.touch (mkSolidBtn's
// minHeight) + the bar's 8px padding top and bottom + its 1px top hairline +
// the safe area. Measured: the bar stands 61px on a phone with no inset.
const MOBILE_BAR_SPACER={flexShrink:0,height:"calc("+(H.touch+16+1)+"px + env(safe-area-inset-bottom, 0px))"};
// v19.1.0: the header while a card fills the screen. Hidden and out of the layout, yet
// mounted: the phone's bottom bar lives in it and stays (MOBILE_BAR is visible).
const HEADER_AWAY={position:"absolute",visibility:"hidden",height:0,overflow:"hidden"};
const CHROME_BTN=mkBtn({
  background:BTN.quiet, width:H.chrome, height:H.chrome, minHeight:H.chrome, padding:0,
  display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0
});
// v18.15.0: the gear, positioned, so the crash trail's count can sit on its corner.
const GEAR_BTN=Object.assign({},CHROME_BTN,{position:"relative"});

// ── How far the date controls sit below the top of their row (v17.9.1) ────────
// v18.14.0 (L5): the card no longer grows when the Summary opens (its body has a row
// of its own), so the drop below is simply constant: "open" is gone from this rule
// and the 9px shift with it. What follows is how it got here.
//
// The date-nav row's height is set by the Summary card beside the controls: 58px
// collapsed, ~210 open. The controls are 40. So "centred while collapsed" is
// exactly (58 - 40) / 2 = 9px below the top, and "aligned to the header" when
// open is 0 — both measured live, not derived from the card's padding.
//
// It is a translateY rather than the `alignItems` flip v17.9.0 shipped, because
// `align-items` is not an animatable property and the flip resolves against the
// row's height IN THE FRAME IT HAPPENS. On collapse that height is still 210, so
// `center` put the controls at (210-40)/2 = +85 — an 85px jump DOWN — and they
// then rode back up to +9 as the summary's Reveal eased the row shut. That is
// the reported "they jump to the bottom and come back". Opening had the same
// defect at 9px, small enough to read as a snap rather than a bug.
//
// A constant works because it is measured against the COLLAPSED row, which does
// not move; the open row's height is irrelevant to it. Transform is also
// compositor-only, so this eases without reflowing a row whose sibling is the
// timeline. Reduce-motion needs nothing: index.html's data-motion="reduce" block
// zeroes transition-duration with !important, which beats an inline transition.
//
// v18.2.0: every sentence above assumes the Summary is BESIDE the controls, and
// it is not always. The row wraps, and the Summary took a 360px basis, so from
// 600 to ~680px it wrapped onto its own line while the controls still dropped
// 9px — into the gap and 1px INTO the Summary card (Patryk's screenshot, 668px).
// Two changes: the drop applies only while `useSharesLine` MEASURES the Summary
// on the controls' line, and the Summary's basis is its own one-line width, so
// it sits beside the controls only when its collapsed card is one line — the
// 58px this constant is centred against — and drops below them otherwise.
const DATE_CTRL_DROP=9;

// v18.18.0 (Patryk): in the pinned layout the Summary's opened body stops at the
// bottom of the screen and scrolls inside. Its slot is a column that may shrink
// to whatever the date row leaves, and the Summary's own scroller (`fit`) is the
// flex item in it that shrinks with it. `<main>` grows from a zero basis, so it
// gives way first: while a tall panel is open the view below has no height, and
// it comes back as the panel closes. Before this the slot never shrank, and on
// the tablet a day with notes put Print and More 63px below the screen.
const SUMMARY_SLOT_FIT={flexShrink:1,minHeight:0,display:"flex",flexDirection:"column"};

// ── Console boot banner ──────────────────────────────────────────────────────
// Logs ownership/version when the app loads. Visible to anyone opening DevTools.
console.log(
  "%c"+__APP_SIGNATURE__.app+" — v"+__APP_SIGNATURE__.version,
  "color:#60a5fa;font-size:18px;font-weight:500;font-family:Menlo,Monaco,Consolas,monospace;padding:2px 0;"
);
console.log(
  "%c"+__APP_SIGNATURE__.copyright,
  "color:#9ca3af;font-size:13px;font-family:Menlo,Monaco,Consolas,monospace;"
);
console.log(
  "%cUnauthorized use, copying, redistribution, or modification is prohibited.",
  "color:#9ca3af;font-size:12px;font-family:Menlo,Monaco,Consolas,monospace;"
);

// ── Version history ─────────────────────────────────────────────────────────
// Full detail for each entry below lives in REFACTOR_LOG_ARCHIVE.md at repo root.
// Pre-D1 entries are one-line summaries; D1 onward are detailed in-place
// because they describe live architectural decisions still relevant to the
// current file's structure.
// v14.1:   Connection-status banner; IP protection layer (header, LICENSE,
//          fingerprint, console banner, visible credit in Settings).
// v14.1.1: File-split refactor complete (Phases B1–B5).
// v14.1.2: Phase C1 helper consolidation — getCapOf/pct/statusOrder/liveDur/
//          nowTime promoted to lib/booking-logic.js; Follow button label fix.
// v14.1.3: Phase C2 — useWinW hook extracted; 31 dead imports cleaned up.
// v14.1.4: Phase C3a — 380 `var` → const/let; 38 useState patterns collapsed.
// v14.1.5: Phase C3b — RC(...) call sites converted to JSX via AST codemod.
// v14.1.6: Phase C3b.1 — dead `const RC=React.createElement;` removed; default
//          React import dropped (automatic JSX runtime per @vitejs/plugin-react v6).
// v14.1.7: Phase C3-tail — comment drift cleanup; prettier pass explicitly
//          declined to preserve the file's compact style.
// v14.1.8: Phase D1 — Firebase persistence subsystem extracted from
// BookingApp into ./hooks/usePersistence.js. Owns `bookings`,
// `tableBlocks`, the four write-guard refs (bookingsLoaded, blocksLoaded,
// firstLoadCount, hasConnectedRef), the connection-status state pair,
// `saveBookings`/`saveBlocks`, all four Firebase real-time listeners,
// and the auto-extend effect (kept inside the hook so the write-guard
// contract never crosses module boundaries). Hook signature:
// `usePersistence({autoOptimizer, nowMins})` — those two values lived
// in BookingApp until D3 (v14.1.10), when useNowMins/useAutoOptimizer
// extracted them; the hook signature is unchanged. `setWriteWarning`
// is exposed because saveReminders also surfaces through the same
// banner; that seam closed when D2 landed. Pure extraction — zero
// behavioural change. Net −103 lines from App.jsx.
// Note: `remindersLoaded` and `reminderFiresLoaded` write-guard refs
// remain in BookingApp; they belong to D2.
// v14.1.9: Phase D2 — Reminder subsystem extracted from BookingApp into
// ./hooks/useReminders.jsx. Owns the four reminder state slots
// (reminders, reminderFires, reminderEditor, confirmReminderDel) plus
// the anonymous reminderTick; both reminder write-guard refs
// (remindersLoaded, reminderFiresLoaded); both Firebase listeners
// (reminders / reminderFires paths); the prune-old-fires effect; the
// 30s tick that keeps banners snooze-accurate; both guarded write
// helpers (saveReminders / saveReminderFires); all 8 action handlers;
// and the banner derivation + JSX (reminderBanners). Handlers
// markReminderDone and snoozeReminderFire stay internal to the hook —
// only the banner JSX calls them, and the JSX moves with them. Hook
// signature: `useReminders({nowMins, today, setWriteWarning})`. `nowMins` was
// still owned by BookingApp until D3 (v14.1.10); the hook signature is
// unchanged. `setWriteWarning` comes from usePersistence so reminder
// save-refusals surface through the same banner as booking save-refusals.
// What stays in BookingApp: the confirm-delete Overlay and the
// ReminderEditor modal mount (both use App-scope styling). Imports
// dropped from App.jsx: ref/onValue/set from firebase/database (no
// remaining consumers post-D2), db from ./firebase (auth still
// consumed), and reminderAppliesTo, getActiveReminderBanners,
// pruneOldReminderFires from ./lib/reminders. `validateReminderDraft`
// import stays — App.jsx's keyboard handler reads it at the
// Enter-saves-reminder path. Pure extraction — zero behavioural change.
// Net −112 lines from App.jsx (1502 → 1390); new hook +220 lines. The
// misleading `settingsTab` reference in the old reminder-block comment
// is now correctly attributed elsewhere.
// v14.1.10: Phase D3 — Time tick and optimizer thermostat extracted
// from BookingApp into two sibling hooks: ./hooks/useNowMins.js and
// ./hooks/useAutoOptimizer.js. useNowMins owns the 15s clock tick;
// no args; returns just { nowMins } (setter stays internal).
// useAutoOptimizer owns the autoOptimizer feature flag plus its
// daily-reset effects (auto-off at 15:00, auto-on at new-day-start),
// guarded by per-day refs so each transition fires once per ISO date.
// Hook signature: `useAutoOptimizer({ nowMins })`. Returns
// { autoOptimizer, setAutoOptimizer } — both used externally (kbRef +
// TimelineView prop). Both hooks are pure-logic (no JSX) → both use
// `.js` per the D2-onward filename rule. Hook signatures of
// usePersistence and useReminders are UNCHANGED — only the source of
// nowMins/autoOptimizer in BookingApp's body shifts from inline-useState
// to destructure-from-hook. Per the Option-A scope decision, the
// optimizer banner stack (state, derivations, handlers, JSX, confirm
// modal) intentionally stays in BookingApp. Pure extraction — zero
// behavioural change.
// v14.1.11: Phase D4 — Walk-in subsystem extracted from BookingApp
// into ./hooks/useWalkin.js. Owns the three walk-in state slots
// (showWalkin, walkinForm, walkinError), the today-scoped "Walk-in N"
// numbering helper (getNextWalkinNum), and the three handlers
// (openWalkin / doSaveWalkin / saveWalkin). Hook signature:
// `useWalkin({bookings, saveBookings, setViewDate, getUser,
// confirmKitchen, setConfirmKitchen})`. Six args is the largest input
// surface in Phase D so far — walk-in is genuinely more entangled
// than the time tick or reminder list, but each dependency is real.
// `setWalkinError` stays internal (only doSaveWalkin writes it; only
// openWalkin clears it). What stays in BookingApp: the walk-in modal
// mount JSX (it threads ~10 props of which 4 are cross-subsystem —
// moving the JSX would just shift prop-routing), the shared
// confirm-kitchen modal (legitimately cross-subsystem — both
// doSave and saveWalkin raise it), and the Walk-in trigger button.
// confirmKitchen state stays in BookingApp because doSave (booking-
// form save) also raises it — same shared-state pattern as D2's
// setWriteWarning. getUser passes in as a function reference so its
// late-binding contract (reads auth.currentUser at call time) is
// preserved. Pure logic, no JSX → `.js` extension.
// Pure extraction — zero behavioural change.
// v14.1.12: Phase E1 — Booking form modal extracted from BookingApp
// into ./components/BookingFormModal.jsx. First component-shape
// extraction since Phase B5; the deferred-from-B5 piece finally
// landed. Mirrors the controlled-component pattern established by
// WalkinForm: form draft state and lifecycle handlers stay in
// BookingApp, the component is a pure render function that fires
// callbacks. 14 props — 8 reads (form, editId, error, bookings,
// liveBookings, tableBlocks, autoOptimizer, isMobile), 1 mutator
// (setForm), 5 callbacks (onSave, onClose, onClearSwap, onBookAgain,
// onRequestCancel), 3 sub-modal triggers (onOpenPrefPicker,
// onOpenManualAssign, onOpenHistory). What moved: the 53-line
// formModal JSX, formAvail/tablesBtn/kitchenSection IIFEs (~150
// lines), quickStatusBtns/historyBtn/bookAgainBtn/returnOfBanner/
// errorEl/resetDurBtn JSX builders (~50 lines), inp/formCols/auto/
// dur/endTime/kitchenLoad/kitchenStarts/kitchenGuests/kitchenBusy/
// kitchenSugg/renderKitchenTimes derivations (~30 lines). What
// stayed: form state (form/editId/error/swapAffected/etc.), the 7
// form handlers (doSave/save/openNew/openEdit/bookAgain/manualAssign/
// doCancelBooking), the two form effects (formRef mirror,
// auto-clear-error), delModal JSX, manualModal mount (cross-view —
// also opened from timeline/list), prefPickerModal mount (small,
// triggered from form via callback but rendered alongside the form
// in z-stack), historyPopup mount (one-liner), and manualBooking
// IIFE (feeds the stayed-in-parent ManualModal). Pure extraction —
// zero behavioural change. Net −323 lines from App.jsx body.
// v14.1.13: Spot-audit + cleanup — pure cosmetic, zero behavioural change.
// 12 dead imports removed (toTime, sanitize, trialFits, findTimes,
// formatSugg, findKitchenFriendlyTimes, Fld, Section, TBadge, AvailBanner,
// mkInp, TableGrid) — all were consumers of the form-modal code that moved
// in E1; AST audit confirmed zero references in post-E1 App.jsx. Stale
// build:"v14.1.9-deployment" field dropped from __APP_SIGNATURE__ (version
// is already the source of truth). v14.1 through v14.1.7 entries above
// compressed to one-line summaries (full detail preserved in
// REFACTOR_LOG_ARCHIVE.md). Net −80 lines.


// ── Booking App ───────────────────────────────────────────────────────────────
// v18.5.1: the List's tag filter with nothing chosen, one array for every mount.
const NO_LIST_TAGS=[];
export function BookingApp({uid, locked, pinOn, pinHeld, pinOnline, onDraft}){
  // ── Phase D1 (v14.1.8): persistence state lives in ./hooks/usePersistence ──
  // `bookings`, `tableBlocks`, write-guards (bookingsLoaded/blocksLoaded/
  // firstLoadCount/hasConnectedRef), connection-status state, saveBookings/
  // saveBlocks, the four Firebase listeners, and the auto-extend effect all
  // moved into the hook. The hook is called below, after useNowMins and
  // useAutoOptimizer (those provide its inputs).
  // ── Phase D2 (v14.1.9): reminder state lives in ./hooks/useReminders ──
  // remindersLoaded / reminderFiresLoaded write-guards moved into the hook
  // along with all reminder state, effects, savers, handlers, and the banner
  // JSX. The hook is called below, after usePersistence (which provides
  // setWriteWarning).
  // ── Phase D3 (v14.1.10): time tick + optimizer thermostat live in
  // ./hooks/useNowMins and ./hooks/useAutoOptimizer. nowMins (15s tick) and
  // autoOptimizer (with its daily reset effects + per-day refs) all moved
  // into those two hooks. The hooks are called first below — useNowMins
  // has no deps; useAutoOptimizer takes nowMins; usePersistence and
  // useReminders consume both with unchanged signatures. The optimizer
  // banner/derivation/handler stack (reshuffled, dismissedIneff,
  // confirmReshuffle, inefficient, overlapWarnings, flash, forceReshuffle,
  // reassignBooking, and the three banner JSX blocks) intentionally stays
  // in BookingApp — those reach into form/view/persistence concerns that
  // aren't yet extracted, and flash() has 8 call sites.
  // ── Phase D4 (v14.1.11): walk-in subsystem lives in ./hooks/useWalkin.
  // The three walk-in state slots (showWalkin/walkinForm/walkinError), the
  // today-scoped Walk-in-N numbering helper, and the three handlers all
  // moved into the hook. Called below after usePersistence (provides
  // bookings/saveBookings) and after confirmKitchen state is declared
  // (passed in as shared state, mirroring D2's setWriteWarning pattern).
  // getUser flows in as a function reference; hoisting keeps the call
  // legal even though getUser is textually declared further down. The
  // walk-in modal mount JSX and the shared confirm-kitchen modal stay
  // in BookingApp.
  // ── Phase E1 (v14.1.12): the booking form modal lives in
  // ./components/BookingFormModal.jsx. First component-shape extraction
  // since Phase B5. Controlled-component pattern: form state and the
  // 7 form handlers (doSave/save/openNew/openEdit/bookAgain/manualAssign/
  // doCancelBooking) stay in BookingApp; the modal is a pure render
  // function that takes 14 props (8 reads + setForm + 5 callbacks +
  // 3 sub-modal triggers). What moved: formModal JSX itself, all
  // form-internal derivations (formAvail, tablesBtn, kitchenLoad/
  // kitchenSection, quickStatusBtns, historyBtn, bookAgainBtn,
  // returnOfBanner, availBanner, errorEl, resetDurBtn, endTime, inp/
  // formCols/auto/dur). What stayed: form state, form handlers, form
  // effects, delModal/manualModal/prefPickerModal/historyPopup mounts,
  // manualBooking IIFE (feeds the stayed-in-parent ManualModal). Sub-
  // modal triggers (PrefPicker, ManualAssign, History) fire via
  // callback from inside the form component back into BookingApp,
  // which then mounts the relevant sub-modal — same z-stack ordering
  // as pre-E1, no behavioural change.
  // Ensure optimal viewport scaling on all devices
  // v18.3.0 (N1): `interactive-widget=resizes-content` makes Android Chrome's
  // keyboard shrink the LAYOUT viewport (its default since Chrome 108 shrinks
  // only the visual one), so fixed boxes and dvh follow it and a modal's Save
  // stays above the keyboard. iOS ignores the key; there Overlay reads the gap
  // from `useKeyboardInset`, which is 0 on Android for this very reason.
  // index.html's viewport (the login screen, no fixed chrome) is left alone.
  useEffect(function(){
    let meta=document.querySelector('meta[name="viewport"]');
    if(!meta){meta=document.createElement("meta");meta.name="viewport";document.head.appendChild(meta);}
    meta.content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover,interactive-widget=resizes-content";
    document.documentElement.style.cssText="height:100%;overflow:hidden;";
    document.body.style.cssText="height:100%;overflow:auto;margin:0;-webkit-overflow-scrolling:touch;overscroll-behavior:none;";
    return function(){document.documentElement.style.cssText="";document.body.style.cssText="";};
  },[]);
  // v18.4.2: and the window itself stays at the top. Nothing above lets it
  // scroll, but iOS scrolls it to show a focused field and can leave it there
  // when the keyboard closes (hooks/useWindowAtTop.js).
  useWindowAtTop();

  const [view, setView] = useState("timeline");
  // v15.8.0: main-view slide. `slide.k` keys the SlideView wrapper (a bump remounts
  // it → replays the slide); `slide.dir` picks direction. Set by view-toggle + date
  // nav. The two directional classes are the VIEW toggle's: mgt-view-in-left =
  // enters from left (→ "left to right"), mgt-view-in-right = enters from right
  // (→ "right to left"). Date nav has passed mgt-view-fade since v17.15.0 — see
  // `goToDate` below for why it gave up the horizontal axis (/code-review: this
  // comment still named date nav as a source of the directional classes).
  const [slide, setSlide] = useState({ k: 0, dir: "mgt-view-in-left" });
  function bumpSlide(dir){ setSlide(function(s){ return { k: s.k + 1, dir: dir }; }); }
  // v17.15.0: a DATE change does not slide sideways — it fades, and the only
  // thing that moves is the notification strip's own reveal pushing the grid
  // down or up. A date change is the one navigation that also changes the
  // strip, so it is the one that cannot afford a horizontal component: the two
  // compose into a diagonal, and on the steps where the strip LEAVES the grid
  // rises ~150px while sliding sideways, which reads as it heading for a top
  // corner. See the keyframe's note in index.html for why retiming was not the
  // answer. Every date path goes through here — the ‹ › buttons, the date
  // input, Today, the D and arrow keys, the search jump and the week popover —
  // so this is the whole of it. `bumpSlide` keeps its directional classes for
  // the T/L/P switch, which never moves the strip.
  function goToDate(next){ if(next!==viewDate){ bumpSlide("mgt-view-fade"); } setViewDate(next); }
  // v14.4.0: List-view keyboard focus — the booking the A/E/D/S/C/Delete
  // shortcuts act on. ↑/↓ move it; click a card to set it. Null = nothing focused.
  const [selectedListId, setSelectedListId] = useState(null);
  // v18.5.1: the tags the List is narrowed to (ids; any of them). App's, not
  // the List's, because the List remounts on a day change and the choice is kept
  // from day to day (Patryk, 2026-10-09). Not stored: a reload clears it, so a
  // forgotten filter cannot outlive the session.
  const [listTagFilter, setListTagFilter] = useState(NO_LIST_TAGS);
  // v15.1.0: List-view "Completed & cancelled" disclosure. Lives HERE (not in
  // ListView) so listDaySorted can exclude the hidden cards while collapsed —
  // keeps ↑/↓ focus and the per-card shortcuts in lockstep with what's visible.
  const [showFinished, setShowFinished] = useState(false);
  // v18.6.0: the minimum schema gate (lib/schema.js, hooks/useSchemaGate.js).
  // True when the database is ahead of this build: every whitelisting write is
  // refused, and the card below is all this device can use until it reloads.
  const { blocked: schemaBlocked } = useSchemaGate();
  // v17.2.0: initial zoom = the per-device "Default zoom" setting (was 1).
  // v17.11.0: …raised to whatever the viewed day's HOURS SPAN needs, until the
  // user touches the zoom controls. See the effect further down; `zoomTouched`
  // is the "until".
  const [timelineZoom, setTimelineZoom] = useState(() => readTlSettings().defaultZoom);
  const zoomTouchedRef = useRef(false);
  // Every USER-driven zoom goes through this: the +/- buttons, the reset, the
  // Follow button, the keyboard shortcuts. It is the only thing that
  // distinguishes "the app picked this" from "the user picked this", and after
  // the first user pick the app stops choosing — a view that re-zoomed itself
  // on every date change would fight whoever was reading it.
  function setTimelineZoomManual(z){
    zoomTouchedRef.current = true;
    setTimelineZoom(z);
  }
  const timelineScrollRef=useRef(0);
  // v18.2.0: the date TimelineView last auto-placed its scroll for (see there).
  const timelineScrollDateRef=useRef(null);
  // v19.3.3: where the List was left, for its return (useKeepPlace), and in `req` the last
  // focus request it scrolled to.
  const listPlaceRef=useRef({});
  const [followNow, setFollowNow] = useState(false);
  // ── v17.14.0: the modal stack ───────────────────────────────────────────────
  // ONE ordered stack (src/hooks/useModalStack.js) replacing eighteen
  // independent visibility booleans. The names below are DERIVATIONS off it, so
  // every mount site, payload read and setter call in this file is unchanged —
  // what moved is who knows the SET of open surfaces and their ORDER.
  //
  // That was previously spread across eighteen `useState` calls, a hand-written
  // descending Escape chain, a second hand-written chain for Enter, a
  // hand-written `topLayer` expression and a seventeen-term `anyModal`. Nothing
  // held them in step, and `showWaitlist` was missing from four of the five —
  // the waitlist Overlay could not be closed with Esc, did not suppress the
  // single-letter shortcuts, and did not mark the page behind it `inert`.
  //
  // Adding a modal is now: one id in MODAL_Z, one derived name here, one entry
  // in the Escape table in useKeyboardShortcuts. Leaving any of them out is
  // visible; leaving out an Esc branch used to be invisible.
  const { stack: modalStack, setModal } = useModalStack();
  const modalOpen = useMemo(function(){return modalMap(modalStack);},[modalStack]);
  // /code-review: ONE memo holding all eighteen setters, derived from MODAL_Z —
  // not a factory called from eighteen separate `useMemo`s, which was 36 hook
  // slots per render to produce eighteen stable closures. Building them from the
  // z-order list also makes "every modal id has a setter" structural instead of
  // eighteen hand-written lines a test has to police.
  const setModalFns = useMemo(function(){
    const m={};
    MODAL_Z.forEach(function(id){ m[id]=function(v){ setModal(id,v); }; });
    return m;
  },[setModal]);
  const blockTarget = modalOpen.block || null;
  const setBlockTarget = setModalFns.block;
  // v18.10.0: the special-day editor — {id, draft} (SpecialDayModal).
  const specialDay = modalOpen.specialday || null;
  const setSpecialDay = setModalFns.specialday;
  const [viewDate, setViewDate] = useState(function(){return todayStr();});
  const showForm = !!modalOpen.form;
  const setShowForm = setModalFns.form;
  const [form, setForm] = useState(EMPTY_FORM);
  const [editId, setEditId] = useState(null);
  const [error, setError] = useState("");
  // v17.12.0: WHICH field the current error is about, or null for a form-level
  // one (capacity, displacement, "could not assign a table"). It exists so the
  // offending control can carry `aria-invalid` and point at the message with
  // `aria-describedby` — the error copy in this app is already specific
  // ("Customer name is required."), it simply was not attached to anything.
  //
  // A sibling state rather than a reshaped `error`: `error` is read as a string
  // at a dozen sites and passed to two components, and the field is additive
  // information. Set ONLY inside doSave's validation, cleared at its entry — so
  // a form-level error later in the same pass correctly leaves it null. Every
  // reader also gates on `error` being truthy, which makes a stale value
  // unreachable rather than merely unlikely.
  const [errorField, setErrorField] = useState(null);
  const confirmDel = modalOpen.del || null;
  const setConfirmDel = setModalFns.del;
  const confirmReshuffle = !!modalOpen.reshuffle;
  const setConfirmReshuffle = setModalFns.reshuffle;
  const confirmCancel = modalOpen.cancel || null;
  const setConfirmCancel = setModalFns.cancel;
  const [reshuffled, setReshuffled] = useState(false);
  // v18.0.0 session 9: the toast's WORDS, captured when the toast is raised.
  // They used to be derived live from `reshuffled` — which is also the 3s
  // visibility timer — so clearing it at +3000ms rewrote the text of a toast
  // that was still on screen for its exit. See `flash`.
  const [reshuffledMsg, setReshuffledMsg] = useState("");
  const reshuffledTimer = useRef(null);
  // The undo pill's note, handed from `flash` to `armUndo` and consumed once.
  // It cannot be read live from `reshuffled` for the same reason the toast's
  // words cannot: the pill outlives that flag by `undoSecs` (10s default).
  const flashNoteRef = useRef("");
  // v15.6.1: transient banner shown when the post-sync reconciliation resolves
  // a same-table overlap that arrived via an offline multi-device merge.
  const [syncFix, setSyncFix] = useState(false);
  const syncFixTimer = useRef(null);
  // v17.0.0 correction: drag&drop feedback toast — {text, good} or null.
  const [dragMsg, setDragMsg] = useState(null);
  const dragMsgTimer = useRef(null);
  // v18.0.0 phase 3: the capability refusal. Its own slot rather than a reuse of
  // `dragMsg`, which means one specific thing ("drag&drop feedback") and would
  // have stopped meaning it.
  const [permMsg, setPermMsg] = useState(null);
  const permMsgTimer = useRef(null);
  const toastAnchorRef = useRef(null);
  const manualTarget = modalOpen.manual || null;
  const setManualTarget = setModalFns.manual;
  const [dismissedIneff, setDismissedIneff] = useState(null);
  const formRef=useRef(EMPTY_FORM);
  // v19.0.0 phase 10: the app's actions as they are NOW, for an approval to carry
  // on with (`later`): `viewActionsRef`'s object, which the views' wrappers read,
  // copied after every commit. A ref of its own, up here: handlers far above that
  // one's declaration read it, and reading one declared below them made the React
  // Compiler give up on all of BookingApp, while moving that one up reported the
  // strip's own closures over it (both measured).
  const actionsRef=useRef({});
  // ── v17.5.0: unsaved-changes guard ──────────────────────────────────────────
  // `formBaseline` holds the draft the form was OPENED with; `openForm` is the
  // ONE way to seed a fresh draft, so the baseline can never drift out of step
  // with the four open paths (openNew / openEdit / bookAgain /
  // bookFromWaitlist). Every OTHER setForm call is a user edit and must NOT
  // touch the baseline — that is the whole signal.
  // STATE, not a ref (cf. formRef above, which exists precisely so handlers can
  // read a FRESH draft): this one is read during render to derive formDirty, so
  // a ref would be the wrong tool — a ref write wouldn't repaint.
  const [formBaseline, setFormBaseline] = useState(EMPTY_FORM);
  // v17.16.0: the commit-once guard resets HERE, and nowhere else. This is
  // already the one door every open path goes through (it sets the
  // unsaved-changes baseline), so the guard cannot be left armed by a path
  // that forgot it — see src/lib/submitGuard.js, sequencing rule 3.
  const saveGuardRef = useRef(READY);
  // v19.3.0 (#2): the stored row as the edit form last showed it, and what another device
  // has changed on it since (`startFollow`, lib/draft-merge.js). null for a new booking.
  const [formFollow, setFormFollow] = useState(null);
  function openForm(next,row){saveGuardRef.current=READY;setFormBaseline(next);setForm(next);setFormFollow(startFollow(row));}
  // Which surface the discard confirm is asking about: "form" | "walkin" |
  // "manual" | "reminder" | "block" | "settings" | null. One shared modal, six
  // callers as of v17.8.0.
  const confirmDiscard = modalOpen.discard || null;
  const setConfirmDiscard = setModalFns.discard;
  // v19.3.0 (#1, Patryk): Log out with changes not sent yet. Payload: {n}, how many.
  const confirmLogout = modalOpen.logout || null;
  const setConfirmLogout = setModalFns.logout;
  // v19.0.0 phase 10: "Approval needed" (ApprovalModal), a refusal a manager on
  // this PIN device can approve. Payload: `refused`'s `how` with the ask.
  const approveAsk = modalOpen.approve || null;
  const setApproveAsk = setModalFns.approve;
  // …and the approval in force, as the screen says it: null, or {text, opened}.
  const approval = useSyncExternalStore(subscribeApproval,approvalState,approvalState);
  // ManualModal owns its table-pick state internally, so it reports dirtiness
  // up rather than App reaching in (see its onDirty prop). v17.8.0: BlockModal
  // and Settings do the same — their drafts are component-local too.
  const [manualDirty, setManualDirty] = useState(false);
  const [blockDirty, setBlockDirty] = useState(false);
  // v18.10.0: the special-day editor (SpecialDayModal) reports its draft too.
  const [specialDirty, setSpecialDirty] = useState(false);
  // v17.0.0: status override for the pending flow — set by save("pending"/
  // "confirmed") ("Save pending" / "Save&confirm" buttons) and read by doSave.
  // A ref (not an arg) because the kitchen-confirm modal + its Enter shortcut
  // call doSave() with no args after the modal round-trip.
  const statusOverrideRef=useRef(null);
  // v18.14.0 (H4): which of the form's two doors asked for the phone last ("save"
  // or "waitlist"), and the door a tapped country code is to resume.
  const phoneDoorRef=useRef(null);
  const resumeDoorRef=useRef(null);
  // v18.4.9: the swap the picker handed the form, and the slot it was picked
  // for. `swapAffected` is what the saves read: null once the draft has left
  // that slot (`liveSwap`, lib/manual-assign.js).
  const [swapPicked, setSwapAffected] = useState(null);
  const [swapPickedFor, setSwapPickedFor] = useState(null);
  const swapAffected = liveSwap(swapPicked, swapPickedFor, form);
  const confirmKitchen = modalOpen.kitchen || null;
  const setConfirmKitchen = setModalFns.kitchen;
  // v19.3.0 (#2): "Changed on another device too", asked by a save. Payload: `clashAsk`'s.
  const bothChanged = modalOpen.bothchanged || null;
  const setBothChanged = setModalFns.bothchanged;
  // …and answered: the effect below the stale-error one goes on with the save.
  const resumeSaveRef=useRef(false);
  // v18.0.0: the redeem prompt, raised BY a completion exactly as the kitchen
  // confirm is raised by a save. Payload: {id, status, from:"status"|"form"}.
  const voucherAsk = modalOpen.voucher || null;
  const setVoucherAsk = setModalFns.voucher;
  // v18.0.0 phase 6: the inverse prompt — a completed booking being walked back
  // to Confirmed/Seated while its voucher carries a redemption for this visit.
  const voucherBack = modalOpen.voucherback || null;
  const setVoucherBack = setModalFns.voucherback;
  // v18.0.0 session 7: the seat note — a SNAPSHOT from seatNoteFor, not an id.
  const seatNote = modalOpen.seatnote || null;
  const setSeatNote = setModalFns.seatnote;
  // v18.4.0: the print chooser. Payload: the range it opens with (printRange).
  const printAsk = modalOpen.print || null;
  const setPrintAsk = setModalFns.print;
  // The ONE print in flight, {kind, from, to, Sheet}: it mounts the chooser's
  // TimelineSheet for a timeline print and is cleared when the print ends.
  const [printJob, setPrintJob] = useState(null);
  // The end of the print ends the job whichever way the print dialog closed:
  // the sheet unmounts and <html> loses `data-print`, so the browser's own
  // Cmd+P is the day sheet again. `onPrintEnd` and not a bare `afterprint`:
  // iOS fires that before its print sheet opens (lib/print-end.js).
  useEffect(function(){
    function done(){document.documentElement.removeAttribute("data-print");setPrintJob(null);}
    const off=onPrintEnd(done);
    return function(){off();done();};
  },[]);
  // v18.0.0 session 8 (C3): the seat-clash question, also a SNAPSHOT — taken
  // when the seat was refused, so the card cannot change under the reader.
  const seatClash = modalOpen.seatclash || null;
  const setSeatClash = setModalFns.seatclash;
  // v18.0.0 session 8 (item 7): the carry offer, a snapshot for the same reason.
  const voucherCarry = modalOpen.vouchercarry || null;
  const setVoucherCarry = setModalFns.vouchercarry;
  // v18.0.0 phase 3: the capability grid, opened from the Admin tab. Its
  // payload is the uid whose row is selected — a non-empty string, so the
  // stack's falsy-closes semantics are safe here.
  const rolesFor = modalOpen.roles || null;
  const setRolesFor = setModalFns.roles;
  // v18.0.0 session 8: the activity log. Its payload is just `true` — there is
  // nothing to carry — and the stack's falsy-closes rule makes `null` the close.
  const activityOpen = modalOpen.activity || null;
  const setActivityOpen = setModalFns.activity;
  // Set only while re-entering the completion the modal interrupted, so the
  // gate below asks its question once rather than forever. Cleared in a
  // `finally`, which is what stops a throw in the re-entered action from
  // leaving every future completion un-askable.
  const redeemAskedRef = useRef(false);
  // v19.3.1: the money that hangs on the booking write being made (`moneyOn`), for its report.
  const moneyRef = useRef(null);
  // v18.0.0 session 8 (C3): the seat-clash question's own "already asked" ref.
  // Deliberately NOT shared with the one above, which covers two prompts that
  // cannot both be pending: this one CAN be pending alongside a redeem prompt,
  // because clearing the party at the table is a completion and a completion is
  // exactly what raises that prompt.
  const seatAskedRef = useRef(false);
  const showHistory = !!modalOpen.history;
  const setShowHistory = setModalFns.history;
  const showPrefPicker = !!modalOpen.prefpicker;
  const setShowPrefPicker = setModalFns.prefpicker;
  // v14 preview 3: Settings / keyboard-shortcuts modal. Toggled by the cog
  // icon in TimelineView's legend row and by the `?` keyboard shortcut.
  const showSettings = !!modalOpen.settings;
  const setShowSettings = setModalFns.settings;
  const showSearch = !!modalOpen.search; // v16.3.0: global booking search panel
  const setShowSearch = setModalFns.search;
  const pendingSelectRef = useRef(null); // v16.3.0: booking id to focus in the List after a search-jump changes the day
  // v17.3.1: scroll-into-view REQUEST counter for the List's focused card. A
  // plain click on a card must NOT scroll the page, so ListView scrolls on this
  // counter changing (bumped only at the PROGRAMMATIC selection sites — the
  // search-jump and the ↑/↓ keyboard nav), never on `selectedListId` alone.
  const [listFocusReq, setListFocusReq] = useState(0);
  function bumpListFocus(){ setListFocusReq(function(n){return n+1;}); }
  // v14.6.0: Summary panel expand/collapse (toggled by click or the g shortcut).
  const [summaryOpen, setSummaryOpen] = useState(false);
  // v14.7.0: Week View popover (opened from the Summary panel's Week button).
  const showWeek = !!modalOpen.week;
  const setShowWeek = setModalFns.week;
  // ── WhatsApp Inbox (sandbox) UI state ──────────────────────────────────────
  // 17.15.0-wa-sandbox: the four VISIBILITY flags are entries in the modal stack
  // like every other surface, so they inherit the Escape order, `inert` and the
  // single-letter-shortcut suppression instead of being OR'd into `anyModal` by
  // hand — the arrangement v17.14.0 retired precisely because the hand-written
  // list is the one nobody keeps in step. The names survive as one-line
  // derivations, so nothing below this changes.
  //
  // What stays plain state is what is NOT a surface: the inbox's own filter and
  // the return key. They must survive the inbox CLOSING (Open booking / Apply
  // changes take you to the form and back), which is the opposite of a modal's
  // lifetime.
  const showInbox = !!modalOpen.inbox;
  const setShowInbox = setModalFns.inbox;
  const confirmArchive = modalOpen.waarchive || null;       // phoneKey pending archive-confirm
  const setConfirmArchive = setModalFns.waarchive;
  const confirmDeleteConv = modalOpen.wadelete || null;     // phoneKey pending delete-confirm
  const setConfirmDeleteConv = setModalFns.wadelete;
  const waPhoto = modalOpen.waphoto || null;                // v18.8.0: {phoneKey, msg} in the photo viewer
  const setWaPhoto = setModalFns.waphoto;
  const showSim = !!modalOpen.sim;                          // sandbox-only simulator panel
  const setShowSim = setModalFns.sim;
  const [returnToInboxKey, setReturnToInboxKey] = useState(null);   // reopen the inbox here when an overlay closes
  // Inbox filter state lives here (not in InboxPanel) so it survives the inbox
  // round-trip — Open booking / Apply changes close the inbox to show the form,
  // and returning restores the same Needs-action / search state. Reset only on
  // an explicit inbox close (the X / Esc / scrim → closeInbox).
  const [waQuery, setWaQuery] = useState("");
  const [waNeedsAction, setWaNeedsAction] = useState(false);
  // The inbox's real close: the surface plus the state that outlives it. Named
  // because Escape must take the same door as the ✕ and the scrim — a raw
  // `setShowInbox(false)` from the keyboard would leave the filter and the
  // return key set, and the next open would come up filtered for no visible
  // reason. This is `requestClose*`'s shape without a dirty guard; there is no
  // draft here to lose.
  const closeInbox = useCallback(function(){
    setShowInbox(false); setReturnToInboxKey(null); setWaQuery(""); setWaNeedsAction(false);
  },[setShowInbox]);
  useEffect(function(){formRef.current=form;},[form]);
  // /code-review (v17.12.0): `form.name` belongs in this list and never was.
  // The dep list is what clears a stale error, and the name field was missing
  // from it — so after "Customer name is required." the banner stayed up while
  // the user typed a perfectly good name. Survivable while it was only a
  // banner; not once v17.12.0 turned it into an ASSERTION about the control,
  // because the field then keeps `aria-invalid="true"` and an
  // `aria-describedby` pointing at that message for the whole time it is being
  // corrected, which is the one field where "required" is the only thing that
  // can be wrong.
  // v18.2.0 phase 19: form.phone joins the list — Save can now refuse a number
  // without a country code, and picking one has to clear that message.
  // v18.3.3: and every other field a save error can be about. The list held
  // seven, so an error whose remedy was outside it stayed on screen after the
  // remedy: "A seated booking can't be moved to another date — change the
  // status first." outlived the status change (measured on DEV), and "Could not
  // assign a table — try manual assignment." would outlive a manual assignment
  // (by reading). Status, the hand-picked tables, Clear and the preferred tables
  // join it; no save error is about the voucher, whose picker refuses for
  // itself. Nothing else writes these during a save (doSave applies its phone
  // rewrite to a copy for the reason above), so a save never clears its own error.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a field change clears it; watching `error` would clear each error the moment it is set
  useEffect(function(){if(error){setError("");setErrorField(null);}},[form.name,form.phone,form.time,form.size,form.date,form.preference,form.customDur,form.status,form.manualTables,form._clearManual,form.preferredTables]);
  // ── Time tick hook ──────────────────────────────────────────────────────────
  // Real-time clock for seated duration. 15s tick. Drives liveBookings, the
  // overlapWarnings derivation, applySeatedShift inside doSave, updateStatus's
  // current-time read, and the dep arrays of usePersistence + useReminders.
  // Phase D3 (v14.1.10). See ./hooks/useNowMins.js.
  // v17.16.2: TODAY, one reading of the clock with `nowMins` (v19.2.1), for everything that has to put it
  // and a booking on one axis (liveBarDur / occupancyEnd / applySeatedShift /
  // lateMins all take it now). A plain string, so passing it into a React.memo'd
  // view compares by value and cannot churn the memo.
  const { nowMins, today } = useNowMins();
  // v19.3.0 (#3): when the day turns, a view that was on it goes along.
  useDayTurn({viewDate,today,nowMins,busy:modalStack.length>0,goToDate});
  // ── Optimizer thermostat hook ───────────────────────────────────────────────
  // Auto-off at 15:00 for today's shift; auto-on at new-day-start (before 15:00).
  // Daily-reset refs (autoFlippedRef / autoOnRef) keyed by today's ISO date so
  // each transition fires exactly once per day. Setter exposed because the
  // keyboard 'o' shortcut (via kbRef) and TimelineView's legend toggle (via
  // direct prop) both write to it. Phase D3 (v14.1.10). See
  // ./hooks/useAutoOptimizer.js.
  // v15.0.0: editable optimizer settings (Firebase settings/optimizer, shared) —
  // the daily cutoff hour + the master auto-switch. Mounted BEFORE useAutoOptimizer
  // so its values feed the thermostat. See ./hooks/useOptimizerSettings.js.
  const { optimizerSettings, saveOptimizerSettings } = useOptimizerSettings();
  // v16.1.0: booking defaults — duration tiers + running-late thresholds.
  const { bookingDefaults, saveBookingDefaults } = useBookingDefaults();
  // v17.6.0: the separation between bookings, as a SCALAR for the memoized
  // views. They could read the TURN_BUFFER live binding directly, but
  // React.memo cannot see a live binding — a settings change would not repaint
  // them (the hoursSig/layoutSig problem). A number prop sidesteps it entirely.
  const turnBuffer=bookingDefaults.turnaroundEnabled===true?(Number(bookingDefaults.turnaroundMin)||0):0;
  // v17.0.0: settings/general (6th settings node) — see the import note.
  const { generalSettings, saveGeneralSettings } = useGeneralSettings();
  // v17.6.0: per-user preferences (8th settings node, keyed by uid). The five
  // synced settings each keep their localStorage initializer below — this only
  // OVERRIDES them once the account's node has loaded, and seeds the node from
  // the device when the user has never saved one.
  const { userPrefs, prefsLoaded, saveUserPrefs } = useUserPrefs(uid);
  const { autoOptimizer, setAutoOptimizer } = useAutoOptimizer({ nowMins, cutoffMins: optimizerSettings.cutoff*60, autoSwitch: optimizerSettings.autoSwitch });
  // ── Persistence hook ────────────────────────────────────────────────────────
  // Owns bookings/tableBlocks state, Firebase listeners, savers, and the
  // auto-extend effect. Auto-extend needs autoOptimizer + nowMins which are
  // declared above; the hook receives them so its dep array is correct.
  // Phase D1 (v14.1.8). See ./hooks/usePersistence.js.
  const {
    bookings, tableBlocks,
    saveBookings, saveBlocks,
    isOnline, writeWarning, setWriteWarning,
    parkedWrites, retryParked, discardParked,
    loadBannerShown, reconnectShown, resyncing, bookingsReady,
    loadStalled, readError, hasConnected, reconnectNow, reconnectState, retryLoad, loadRetry,
    firstLoadCount, blocksLoaded, readDatabaseRoot,
  } = usePersistence({ autoOptimizer, today, nowMins });

  // v18.14.0 (correction 34, Patryk): the one lazy surface whose frame is drawn before
  // its chunk. Settings' Overlay and Close are App's, so a first open was a bare footer
  // that jumped 283px when the chunk landed. It loads once the day has.
  useEffect(function(){
    if(!bookingsReady) return undefined;
    return afterIdle(function(){SettingsContent.preload();});
  },[bookingsReady]);

  // v18.0.0 phase 5: `useRoles` moved UP to here, from below `useVouchers`. It
  // needs only `setWriteWarning` (the line above), and `hasModule` has to be in
  // scope BEFORE any module-gated hook is called — `useWaSettings` and
  // `useWhatsApp` are both gated on it and both used to sit ~150 lines above the
  // old position. A `const` read above its declaration is a TDZ ReferenceError
  // that blanks the whole app with only "An error occurred in <BookingApp>" in
  // the console, and neither lint nor `npm run build` catches it — this file's
  // Gotchas row, hit twice in v17.11.0 alone. Declaring the gate early is the
  // structural answer; moving each gated hook below it is the local one.
  // ── v18.0.0 phase 3: roles, capabilities and the enforcement flag ───────────
  // `can` is the ONE gate the rest of the app asks — never `role === "admin"`,
  // which is a copy of the role map nothing can see and which cannot honour an
  // extra. It also filters SETTINGS_TABS and, through the same function, the
  // ←/→ tab cycle.
  const {
    can, isAdmin, enforceRoles, setEnforceRoles, rows: roleRows,
    activityRetentionDays, setActivityRetention,
    waRetentionDays, setWaRetention,
    // v19.0.0 phase 5: when PIN devices lock (useLockTriggers below, and
    // Settings → Admin → PIN login).
    pinLock, setPinLock, lockAllPinDevices,
    // v18.0.0 phase 4 — the module registry. `hasModule` is the gate every
    // module-owned surface asks, and it is checked BEFORE `can`: a module that
    // is off is hidden from everybody including an admin.
    modules, hasModule, setModuleEnabled,
    adminSettings, restoreAdmin, adminLoaded, roles,
    // v19.0.0 phase 6: whether the roles have been read, for usePinRoster below.
    rolesReady,
    setRole, setCapability, removeUser, inviteUser, withdrawInvite, applyInvite,
  } = useRoles({
    uid: uid,
    userEmail: (auth.currentUser && auth.currentUser.email) || "",
    setWriteWarning,
  });
  // ONE derivation, passed down as a SCALAR — the `vouchersOn` reasoning below,
  // and for the same memo reason. Every WhatsApp surface asks THIS, never
  // WA_SANDBOX: the sandbox flag is a build-time constant that says "this build
  // may simulate", and the module switch is restaurant data that says "this
  // restaurant uses WhatsApp". Only the SIMULATOR still asks WA_SANDBOX.
  const whatsappOn = hasModule("whatsapp");
  // v18.15.0: the admin's crash trail. How many crashes this person has not
  // seen, on the gear, the Admin tab, "Open the log" and the log's Crashes chip.
  // Only for whoever has the Admin tab, and only once their prefs have loaded,
  // so the count never flashes every crash before `crashSeenAt` arrives.
  // Pressing the Crashes chip stores the newest crash's OWN time (server
  // time), never this device's clock (`crashTrail`, lib/crash-report.js).
  const crashes = useCrashTrail(can("settingsAdmin") && prefsLoaded, userPrefs.crashSeenAt);
  function markCrashesSeen(){
    if(crashes.latest>(userPrefs.crashSeenAt||0)) saveUserPrefs({crashSeenAt:crashes.latest});
  }
  const crashWord=newCrashesText(crashes.count,crashes.more);
  // v18.0.0 phase 5: settings/whatsapp — the module's own restaurant-wide
  // settings (currently just auto-archive-on-complete). Gated on the MODULE now
  // rather than on WA_SANDBOX, so an admin switching WhatsApp on is what
  // attaches the listener, in production as in DEV.
  const { waSettings, saveWaSettings } = useWaSettings({ enabled: whatsappOn });
  // v17.3.0: real-time device presence (connection-dot popover). Ephemeral node,
  // exempt from the CAS rule — see ./hooks/usePresence.js.
  const { devices: presenceDevices, myKey: presenceKey, offset: presenceOffset } = usePresence();
  // ── v14.4.0 / v15.0.0: Operating hours (Firebase settings/operatingHours, shared) ──
  // Now PER-WEEKDAY. The hook applies the ACTIVE view-day's hours to constants.js's
  // live OPEN/CLOSE/GRID_CLOSE on each render (keyed to viewDate); `weekHours` drives
  // the re-render that repaints the timeline + form time limits. saveDayHours /
  // saveAllDays are wired to the Settings General-tab 7-day editor below.
  // v18.10.0: and the special days (`hourExceptions`), which `hoursFor` reads.
  // `hoursSig` is both halves as ONE object, the memoised views' repaint key.
  const { weekHours, exceptions: hourExceptions, hoursSig, saveDayHours, saveAllDays, saveException, removeException, restoreHours } = useOperatingHours(viewDate);
  // v18.2.0: then stretch the viewed day's grid to its latest booking's end
  // (constants.js `extendActiveGrid` — display only, never shorter). Same
  // render-time module mutation as the line above, and it must come AFTER it,
  // which resets the bindings to the day's hours. The scheduled end
  // (time + duration); a seated party's live overstay is written back into
  // `duration` by syncLiveDurations, so this follows it.
  const viewLatestEnd=useMemo(function(){
    let end=-Infinity;
    bookings.forEach(function(b){
      if(!b||b.date!==viewDate||b.status==="cancelled") return;
      const e=toMins(b.time)+(Number(b.duration)||0);
      if(Number.isFinite(e)&&e>end) end=e;
    });
    return end;
  },[bookings,viewDate]);
  extendActiveGrid(viewLatestEnd);
  // v18.4.0: the print chooser opens on the range this grid draws. Declared
  // below `viewLatestEnd`, which it reads.
  function openPrint(){setPrintAsk(printRange(hoursFor(viewDate),viewLatestEnd));}
  // v18.10.0: open the special-day editor. `id` edits that special day; else
  // `date` opens the one covering it, or a new one-date special day there,
  // starting Closed with the date's present hours behind the Open switch.
  // Both doors (Settings' list, the Summary's "Hours for this day") need
  // `hoursEdit`, asked here once.
  function openSpecialDay(date,id){
    if(refused("hoursEdit")) return;
    let key=id||null;
    if(!key&&date){const hit=Object.keys(hourExceptions).find(function(k){const x=hourExceptions[k];return x.from<=date&&x.to>=date;});if(hit) key=hit;}
    if(key&&hourExceptions[key]){setSpecialDay({id:key,draft:Object.assign({},hourExceptions[key])});return;}
    const d=date&&date>=todayStr()?date:todayStr();
    const h=hoursFor(d);
    setSpecialDay({id:null,draft:{from:d,to:d,closed:true,open:h.open,close:h.close,note:""}});
  }
  // ── v14.6.0: Day shifts (Firebase settings/dayShifts, shared) ────────────
  // The Afternoon/Evening split hour for the Summary panel — the app's 2nd
  // Firebase settings node. saveDayShifts is wired to the Settings General tab.
  const { dayShifts, saveDayShifts } = useDayShifts();
  // ── v15.0.0: Restaurant layout (Firebase settings/layout, shared) ──────────
  // Owns the editable table layout (id/capacity/zone) + kitchen limit; pushes it
  // into constants.js's live ALL_TABLES/INDOOR/OUTDOOR/TOTAL_SEATS/ZONE_OF/
  // TABLE_GROUPS bindings on each snapshot. saveLayout is wired to the Settings
  // Layout tab. See ./hooks/useLayout.js.
  const { layout, saveLayout } = useLayout();
  // ── WhatsApp Inbox hook (sandbox) ─────────────────────────────────────────
  // Owns conversations/messages/templates (DEV Firebase) + every inbox handler.
  // Form/view handoff setters flow in (controlled pattern, like useWalkin). The
  // draft→form seam: handleAcceptDraft pre-fills the form + flags draftSourceRef;
  // doSave takes the source at the dispatch and calls wa.completeDraftAccept(newId, source)
  // when the booking lands (v18.4.8), to flip the conversation.
  // v18.3.5: the hook gets App's two DOORS (`openNewWith`, `openEdit`), never
  // `openForm` or `setForm` — all three of its form-opening handlers (accept
  // draft / open linked / apply modify) are openers, so they ask the capability
  // the same action asks everywhere else, clear a pending waitlist entry and
  // seed formBaseline, as every other open does.
  // v18.11.0: declared here, above useWhatsApp, which reads `tagList` (Accept
  // opens the form with the occasions a message named); a `const` read above its
  // declaration is the TDZ blank screen (src/CLAUDE.md).
  const { tagList, saveTagList, tagError, clearTagError } = useTagSettings();
  // v19.3.0 (#2, Patryk): while the edit form is open, a field nobody touched here follows
  // the other device at once, and the line over the buttons says so (`formChanged`). Not
  // the row of a booking deleted or erased meanwhile: Save refuses those by name, and an
  // erased guest's values are not what the form should be showing next (`formGone`).
  const mergeCtx={prefix:generalSettings.phonePrefix,currency:generalSettings.currency,tagList:tagList,me:getUser(),roles:roles};
  const formRow=showForm&&editId&&formFollow?bookings.find(function(b){return b.id===editId;})||null:null;
  const formErased=!!formRow&&formRow.anonymized&&!formFollow.seen.anonymized;
  const formGone=formErased?ERASED_REFUSAL:showForm&&editId&&formFollow&&bookingsReady&&!formRow?DELETED_NOW:"";
  useFollowRow({spec:BOOKING_MERGE,follow:formFollow,setFollow:setFormFollow,row:formErased?null:formRow,draft:form,setDraft:setForm,baseline:formBaseline,setBaseline:setFormBaseline,ctx:mergeCtx});
  const formChanged=formRow&&!formGone?changedLine(BOOKING_MERGE,formFollow,form,mergeCtx):null;
  const wa = useWhatsApp({
    enabled: whatsappOn,
    // v18.16.0: whose reply drafts a moved booking's new time is written into.
    uid: uid,
    bookings, setWriteWarning, waSettings, tagList,
    // v18.4.9: the hook drops an accepted draft's source when the form closes.
    formOpen: showForm,
    openNew: openNewWith, openEdit, later, setViewDate, setConfirmCancel,
    setShowInbox, setConfirmArchive, setConfirmDeleteConv, setReturnToInboxKey,
  });
  // Return-to-inbox: when an overlay opened from the WA module (the booking form
  // or the cancel-confirm) closes by ANY path, reopen the inbox at that
  // conversation. returnToInboxKey is cleared only on explicit inbox close.
  useEffect(function(){
    // The module check is the same one the button and the `I` key carry: this is
    // a third door into the inbox and gating two of three is gating none.
    if(whatsappOn&&returnToInboxKey&&!showForm&&!confirmCancel&&!showInbox){setShowInbox(true);}
    // v18.3.2: `setShowInbox` is listed because the lint cannot see that it is
    // stable (one of `setModalFns`, memoised on a `useCallback` with no deps);
    // it never changes, so this re-runs nothing new. `closeInbox` lists it too.
  },[whatsappOn,returnToInboxKey,showForm,confirmCancel,showInbox,setShowInbox]);
  // Sandbox-only console helpers: window.__waSim.*. The ctx is read through a ref
  // so the helpers always see live savers/conversations without rebinding. The
  // whole effect is dead-code-eliminated in a real prod build (WA_SANDBOX false).
  // v18.8.0: the simulator writes messages through `simAppendMessage`, the
  // hook's server-shaped writer, under the `appendMessage` name wa-sim.js
  // calls: it writes to conversations nobody has open, which the guarded
  // saver now refuses (its guard is per key, and only an open thread is read).
  const waSimCtxRef=useRef(null);
  waSimCtxRef.current={
    conversations:wa.conversations, messagesMap:wa.messagesMap, upsertConversation:wa.upsertConversation,
    appendMessage:wa.simAppendMessage, saveBookings:saveBookings, clearAllWaData:wa.clearAllWaData,
    // v18.9.0: the coexistence events (simulateCoexist) read and write these too.
    patchConversation:wa.patchConversation, patchMessage:wa.patchMessage, contacts:wa.contacts, waLink:wa.waLink, simSetContacts:wa.simSetContacts,
    // v18.12.0: the auto-reply's switch, which the client-mode simulator asks too.
    waSettings:waSettings,
  };
  useEffect(function(){
    if(!WA_SANDBOX) return;
    let cancelled=false;
    const ctx=function(){return waSimCtxRef.current;};
    const todayIso=function(){return todayStr();}; // v18.15.0: the restaurant's day, was UTC's
    Promise.all([import("./lib/wa-sim"),import("./lib/wa-sim-scenarios")]).then(function(mods){
    if(cancelled) return;
    const simulateInbound=mods[0].simulateInbound;
    const SCENARIOS_BY_ID=mods[1].SCENARIOS_BY_ID;
    const seedSampleBookings=mods[1].seedSampleBookings;
    const clearWaSimBookings=mods[1].clearWaSimBookings;
    const simulateBurst=mods[1].simulateBurst;
    window.__waSim={
      scenario:function(id){const s=SCENARIOS_BY_ID[id];if(s) return s.run(ctx());console.warn("[waSim] unknown scenario:",id,"— try __waSim.list()");},
      custom:function(p){return simulateInbound(p,ctx());},
      newBooking:function(phone,opts){return simulateInbound(Object.assign({phone:phone,language:"es",text:"(sim) reserva",parse:{intent:"new_booking",size:2,date:todayIso(),time:"20:00",confidence:"high"}},opts||{}),ctx());},
      cancel:function(phone,acceptedBookingId){return simulateInbound({phone:phone,language:"en",text:"(sim) need to cancel",parse:{intent:"cancel",confidence:"high"},acceptedBookingId:acceptedBookingId},ctx());},
      modify:function(phone,acceptedBookingId){return simulateInbound({phone:phone,language:"es",text:"(sim) cambiar reserva",parse:{intent:"modify",confidence:"high"},acceptedBookingId:acceptedBookingId},ctx());},
      question:function(phone){return simulateInbound({phone:phone,language:"es",text:"(sim) ¿una pregunta?",parse:{intent:"question"}},ctx());},
      largeGroup:function(phone){return simulateInbound({phone:phone,language:"es",text:"(sim) somos 12",parse:{intent:"new_booking",size:12,date:todayIso(),time:"20:30",confidence:"high"}},ctx());},
      burst:function(){return simulateBurst(ctx());},
      seedBookings:function(){return seedSampleBookings(ctx());},
      clearBookings:function(){return clearWaSimBookings(ctx());},
      clearConversations:function(){return ctx().clearAllWaData();},
      list:function(){return Object.keys(SCENARIOS_BY_ID);},
    };
    console.log("%c[waSim] console helpers ready","background:#a855f7;color:#fff;padding:2px 6px;border-radius:3px;font-weight:bold;","— __waSim.list(), __waSim.seedBookings(), __waSim.scenario(id)");
    }).catch(function(err){console.error("[waSim] failed to load the simulator modules",err);});
    return function(){cancelled=true;try{delete window.__waSim;}catch{/* ignore */}};
  },[]);
  // ── Reminders hook ──────────────────────────────────────────────────────────
  // Owns all reminder state, savers, listeners, handlers, and the
  // reminderBanners JSX. nowMins drives banner re-evaluation; setWriteWarning
  // (from usePersistence above) lets reminder save-refusals share the same
  // banner as booking save-refusals. Phase D2 (v14.1.9).
  // See ./hooks/useReminders.jsx.
  // v17.14.0: the editor and its delete-confirm are two entries in App's modal
  // stack, so App owns them and passes them in — the `confirmKitchen` /
  // `useWalkin` arrangement. Everything about REMINDERS still lives in the hook.
  const reminderEditor = modalOpen.reminder || null;
  const setReminderEditor = setModalFns.reminder;
  const confirmReminderDel = modalOpen.reminderdel || null;
  const setConfirmReminderDel = setModalFns.reminderdel;
  const {
    reminders,
    saveReminders,
    reminderDirty,
    saveReminderFromEditor,
    doDeleteReminder: deleteReminderNow,
    openNewReminder, openEditReminder,
    deleteReminder, toggleReminderActive,
    reminderBanners, reminderCount,
    reminderChanged, reminderGone, reminderAsk,
  } = useReminders({ nowMins, today, setWriteWarning, reminderEditor, setReminderEditor, setConfirmReminderDel, setBothChanged });
  // ── v16.0.0: Waitlist state ─────────────────────────────────────────────────
  const { waitlist, waitlistLoaded, saveWaitlist, addToWaitlist, removeFromWaitlist, holdEntry: holdWaitlistEntry, releaseEntry: releaseWaitlistEntry } = useWaitlist({ setWriteWarning });
  // ── v18.0.0: Gift vouchers ──────────────────────────────────────────────────
  // The email is read during render, the way ConnectionStatus reads it — it is
  // stamped onto `issuedBy`/`by` at write time, and `BookingApp` is keyed on
  // uid, so an account switch remounts the subtree rather than needing this to
  // be reactive.
  const { vouchers, vouchersByCode, vouchersLoaded, saveVouchers, issueVoucher, redeemVoucher, putBackVoucher, voidVoucher } = useVouchers({
    setWriteWarning,
    userEmail: (auth.currentUser && auth.currentUser.email) || "",
    // v18.2.0 phase 81: the activity log's redemptions carry it ("20 €").
    currency: generalSettings.currency,
  });
  const { voucherDefaults, saveVoucherDefaults } = useVoucherDefaults();
  // ── v18.0.0 phase 4: what a module is about to hide ─────────────────────────
  // The Admin tab asks this on the way OFF, and only this file can answer it:
  // `lib/modules.js` knows what modules EXIST, not what they hold, and keeping
  // it that way is what stops the registry growing a dependency on every
  // feature it switches.
  //
  // Returns a sentence, or null for "nothing to say" — and null is the ordinary
  // case, which matters: a confirm on every switch is a confirm nobody reads.
  // Vouchers is the only module with an answer today because an OPEN voucher is
  // money the restaurant owes, and hiding it is the one consequence of this
  // switch that is not reversible by simply turning it back on — the guest
  // walks in with a voucher nobody can see. WhatsApp has no such stake:
  // switching it off hides conversations, and a conversation nobody reads costs
  // nothing that was not already lost.
  const moduleWarning = useCallback(function (id) {
    if (id !== "vouchers") return null;
    const now = Date.now();
    const open = vouchers.filter(function (v) { return voucherState(v, now) === "open"; });
    if (!open.length) return null;
    const total = open.reduce(function (sum, v) { return sum + remainingOf(v); }, 0);
    return hideWarning(open.length, money(total, generalSettings.currency), "voucher");
  }, [vouchers, generalSettings.currency]);
  // ONE derivation, passed down as a SCALAR. Every view that reads it is
  // `React.memo`'d and a memo cannot see a live binding or a fresh function —
  // the reason `hoursSig`, `layoutSig` and `turnBuffer` are all scalars too.
  const vouchersOn = hasModule("vouchers");
  // ── v16.3.0: Recurring / standing bookings ──────────────────────────────────
  const { recurring, recurringLoaded, saveRecurring, addRule, updateRule, removeRule, removeRules, setRulesActive, addSkipDate, setEnabled: setRecurringEnabled, setHorizon: setRecurringHorizon } = useRecurring({ setWriteWarning });
  // ── v19.3.0 (#1): what this device still has to send ───────────────────────
  // Below every saver it is handed. What App itself does with an entry goes through
  // `actionsRef`, so a booking sent minutes after this render is followed by the app as
  // it is then.
  const outbox=useOutbox({uid:uid,connected:isOnline&&hasConnected,act:{
    ready:function(){return firstLoadCount.current!==null&&blocksLoaded.current&&vouchersLoaded.current&&waitlistLoaded.current&&recurringLoaded.current&&adminLoaded.current&&(!whatsappOn||wa.conversationsLoaded.current);},
    saveBookings,saveVouchers,saveWaitlist,saveBlocks,
    skipDay:function(s){addSkipDate(s.ruleId,s.date,true);},
    hold:function(a){if(a.waitlist) holdWaitlistEntry(a.waitlist);},
    drop:function(a){if(a.waitlist) releaseWaitlistEntry(a.waitlist);if(a.money) actionsRef.current.settleMoney(a.money,false,null);},
    follow:function(a,moved){actionsRef.current.followBooking(a,moved);},
    say:function(told){
      const said=toldSentences(told,actionsRef.current.mergeCtx);
      if(said.length) setWriteWarning(function(was){return withWarning(was,said);});
    },
  }});
  // …and waiting for the net, not for a person.
  const unsentN=outbox.unsent.n-outbox.unsent.stuck;
  // ── v18.0.0 session 8: the activity log ────────────────────────────────────
  // Installing the sink is the whole of the write side here — every writer in
  // the app already emits into it, and until this runs `emitActivity` is a
  // no-op.
  useActivityLog();
  // v17.14.0: joins the stack, which is how it gains Esc, the shortcut
  // suppression and `inert` — all three of which it had silently never had.
  const showWaitlist = !!modalOpen.waitlist;
  const setShowWaitlist = setModalFns.waitlist;
  // v17.14.0: the walk-in form's VISIBILITY is a stack entry; its draft, its
  // baseline and its dirty flag stay in useWalkin, which takes these two.
  const showWalkin = !!modalOpen.walkin;
  const setShowWalkin = setModalFns.walkin;
  // waitAvail: {entryId: {tables, time}} for entries a table CURRENTLY fits
  // (recomputed by an effect below — deliberately state, not a render-time
  // derivation, so the trialFits scans run only when the inputs change, not
  // on every 15s clock re-render).
  const [waitAvail, setWaitAvail] = useState({});
  // Mirror of the last-computed waitAvail (/code-review anti-flap): lets the
  // matching effect carry an entry's previous availability forward when the
  // scan budget cut its pass short, instead of blinking the banner row.
  const waitAvailRef = useRef({});
  const [waitAddedShown, setWaitAddedShown] = useState(false);
  const waitAddedTimer = useRef(null);
  // ── v17.14.0: the four ✕-dismissal Sets, one mechanism ──────────────────────
  // `late` · `overlap` · `wait` · `clash` — see src/hooks/useDismissals.js for
  // the two lifecycles (three are emptied on a day change; `clash` prunes
  // against its live pairs instead, which is not the drift it looks like).
  // Untouched Sets keep their identity, so `[dismissed.late]` is still a stable
  // memo dep when an overlap row is dismissed.
  const { sets: dismissed, dismiss: dismissRow, prune: pruneDismissed, reset: resetDismissed } = useDismissals();
  const waitNotifyDismissed = dismissed.wait; // v16.3.0: session-only ✕-dismissed waitlist-free rows
  // v17.4.0: the general undo (cancel and no-show only until then). What `undoInfo`
  // holds is `armUndo`'s to say; how long it is offered is the hook's.
  const refusalUp = refusalOver(permMsg);
  const undoCovered = coversUndo({
    refusal: refusalUp, reconnected: reconnectShown||outbox.sent>0, syncFix, waitAdded: waitAddedShown, dragMsg, reshuffled,
  });
  const { undoInfo, showUndo, noteUndo, dropUndo, withdrawUndo } = useUndoPill(undoCovered);
  const pendingWaitlistRef = useRef(null); // entry id being converted via Book
  // Derived: bookings with seated-today durations synced to live time.
  // Used by form/walk-in availability checks so they match what bookingsAfterAction
  // will see on save.
  // v16.3.0 perf: useMemo — this used to be a fresh array EVERY BookingApp render
  // (incl. every form keystroke, since the form draft lives here), which made any
  // downstream memo of the availability scans useless (their `liveBookings` input
  // changed ref each render). Keyed on [bookings, nowMins]: recomputes on a data
  // change or the 15s tick, stays referentially stable across keystrokes/toggles.
  const liveBookings=useMemo(function(){
    return syncLiveDurations(bookings,today,nowMins);
  },[bookings,today,nowMins]);
  const winW=useWinW();
  const isMobile=winW<600;
  // v18.14.0 (H7): the compact layout, lib/compact-shell.js.
  const compact=isCompact(useWinH(),isMobile);
  const splitMenuFor = modalOpen.splitmenu || null; // which view's SplitMenu is open; {view, byKey} from V
  const setSplitMenuFor = setModalFns.splitmenu;
  // v18.13.2: the shell's preferences and Split View, out of this body. Below
  // `setSplitMenuFor` for `confirmSplit`, above `activeView` for `split`: a hook's
  // arguments are read at the call, and its outputs are not hoisted.
  // v19.1.0: the full-screen card. Above useShellPrefs, which pins the shell for it.
  const {full,setFullCard,notesOpen,setNotesOpen,shellRef}=useFullCard({busy:modalStack.length>0,warning:writeWarning,parked:parkedWrites.length+outbox.olderLabels.length});
  const [barSlot,setBarSlot]=useState(null);
  const {
    themePref,isDark,onToggleDark,onToggleAutoTheme,
    appWidth,onSetAppWidth,
    appWidthFit,onToggleAppWidthFit,
    reduceMotion,onToggleReduceMotion,
    planGestures,onTogglePlanGestures,
    planAvail,onTogglePlanAvail,
    navLocked,onToggleNavLock,
    splitEnabled,onToggleSplitEnabled,
    swEnabled,onToggleSw,
    fitHeight,onSetFitHeight,canFit,
    rows,onSetRowSize,planFits,onSetPlanWide,
    tlSettings,onSetTlSetting,
    largeText,onToggleLargeText,
    indoorTint,onToggleIndoorTint,
    cellBook,onToggleCellBook,
    vibrateOnDrag,onToggleVibrate,
    dragHold,onSetDragHold,
    shellPrefOf,setShellPref,
    split,focusedPane,setFocusedPane,applySplit,fitTimeline,
    confirmSplit,swapSides,toggleSplitDir,exitSplit,setSplitRatio,
    splitSideBySideOk,canTurnSplit,shellFixed,
  }=useShellPrefs({
    bookingsReady,flashRefusal,full,isMobile,prefsLoaded,saveUserPrefs,
    setSplitMenuFor,setTimelineZoom,setView,userPrefs,view,winW,
  });
  // Which view the keyboard acts on: the focused pane's in a split, else `view`.
  // Declared HERE, not next to `pickView` further down, because
  // useKeyboardShortcuts' ctx object is built mid-render and a `const` used
  // before its declaration is a TDZ ReferenceError, not a hoist.
  // Full screen keeps a split as it is (v19.1.0, Patryk).
  const activeView=split?split[focusedPane]:view;
  // v18.13.0 (#28): which view a crash happened in, kept where it outlives this tree.
  // In the render and not an effect: a view that throws as it opens never commits, so
  // an effect files its crash under the view before it (measured on DEV). The children
  // render after this line, and the write is the same string however often it runs.
  noteCrashView(activeView);
  // v17.12.0: `data-kbd` — a two-line stand-in for `:focus-visible`, and ONLY
  // for the floor plan's tables.
  //
  // Those became focusable this version, and two measured facts about SVG made
  // the app's one focus rule unusable there: a browser paints no `outline` on a
  // `<g>`, and `:focus-visible` never matches an SVG element in Chrome at all
  // (two consecutive REAL Tab presses left the focused group matching `:focus`
  // and not `:focus-visible`). Plain `:focus` is not the answer either — a mouse
  // click focuses the group too, so every table tap during service would leave a
  // white ring behind it.
  //
  // So the modality is tracked here and read by ONE rule in index.html. It lives
  // in App rather than in the boot script because that script is pinned by a
  // CSP hash, and adding two lines there would silently break the whole script
  // in production if the hash were not regenerated (tests/csp.test.js exists
  // because that has already happened once).
  //
  // Capture phase, so it records the modality before anything can stop
  // propagation. Deliberately narrow: only the keys that MOVE focus set the
  // flag — typing a letter into a form field is not a request for focus rings.
  useEffect(function(){
    const root=document.documentElement;
    function onKey(e){
      const k=e.key||"";
      if(k==="Tab"||k.indexOf("Arrow")===0) root.dataset.kbd="1";
    }
    function onPointer(){ delete root.dataset.kbd; }
    window.addEventListener("keydown",onKey,true);
    window.addEventListener("pointerdown",onPointer,true);
    return function(){
      window.removeEventListener("keydown",onKey,true);
      window.removeEventListener("pointerdown",onPointer,true);
      delete root.dataset.kbd;
    };
  },[]);
  // v14 deployment fix: history entries must attribute to the logged-in user
  // (their email), not the generic "staff" stub used in standalone preview.
  // "staff" remains as a fallback for the rare case where auth.currentUser
  // is unavailable at the moment of the write.
  function getUser(){return (auth.currentUser&&auth.currentUser.email)||"staff";}

  // v19.0.1 phase 1: "Tables could be reshuffled" is `useReshuffleSuggest`, after
  // the paint: `checkInefficent` against what the optimiser works around, then,
  // only when it fires, Reshuffle's own pass must free a table. Before, a memo
  // here asked the check alone, which saw only unlocked parties, and the notice
  // could offer a Reshuffle that moved nobody. Today and later days only: a past
  // day's service is over (`optimizerActiveFor` is true for every day but
  // today-OFF, so it could show on one). Comparing `today` is fine; handing it
  // to a call made in render is not (src/CLAUDE.md, hook order).
  const suggestEnabled=!!(bookingDefaults.reshuffleSuggestEnabled&&optimizerActiveFor(viewDate,autoOptimizer)&&viewDate>=today);
  const suggestOn=useReshuffleSuggest({bookings:bookings,viewDate:viewDate,tableBlocks:tableBlocks,layout:layout,turnBuffer:turnBuffer,enabled:suggestEnabled});

  // v18.5.0: every guest's tags, {customer key: tag ids} (lib/customers.js). ONE
  // pass here, handed to each view that shows a tag, and a stable object for
  // their React.memo. Read through `guestTagsOf` / `bookingTags`, never by key.
  // v18.5.1: declared ABOVE `listDaySorted`, which reads it as the memo runs (a
  // `const` read above its declaration blanks the app: src/CLAUDE.md's TDZ row).
  const guestTags=useMemo(function(){return guestTagMap(bookings);},[bookings]);
  // v14.4.0: the day's bookings in the SAME order ListView renders them
  // (status group, then time). Drives ↑/↓ keyboard navigation of selectedListId
  // and resolves which booking the List shortcuts act on. Kept identical to
  // ListView's internal sort so the focus ring and the keyboard target match.
  // v15.1.0: completed/cancelled cards are excluded while the "Completed &
  // cancelled" disclosure is collapsed — hidden cards must not be keyboard targets.
  // v18.5.1: and the cards the List's tag filter hides (`filterByTags`, the
  // call ListView makes), for the same reason.
  const listDaySorted=useMemo(function(){return filterByTags(bookings
    .filter(function(b){return b.date===viewDate&&(showFinished||(b.status!=="completed"&&b.status!=="cancelled"));})
    .sort(function(a,b){const sa=statusOrder(a.status),sb=statusOrder(b.status);if(sa!==sb) return sa-sb;return a.time.localeCompare(b.time);}),guestTags,tagList,listTagFilter);},[bookings,viewDate,showFinished,guestTags,tagList,listTagFilter]);
  // Clear the List focus when the day changes — the focused booking won't be
  // on the new day. (A status change that drops a booking from view just leaves
  // selectedListId pointing at a missing id → shortcuts no-op until it's re-set.)
  // v15.1.0: also re-collapse the finished disclosure on day change.
  // v16.3.0: also clear the Running-late ✕-dismissed set (declared below) — the
  // dismissals are per-day glances, not permanent mutes. (Referencing the setter
  // here is safe: the effect body runs post-render, after the const initialises.)
  // v16.3.0: a search-jump to another day parks the target booking id in
  // pendingSelectRef; consume it here (after the day changes) instead of clearing
  // the focus, and open the finished fold if the target is completed/cancelled so
  // its card is visible. Otherwise the day change clears the (now off-day) focus.
  useEffect(function(){
    const pend=pendingSelectRef.current;
    if(pend){
      pendingSelectRef.current=null;
      setSelectedListId(pend);
      const b=bookings.find(function(x){return x.id===pend;});
      setShowFinished(!!(b&&(b.status==="completed"||b.status==="cancelled")));
      bumpListFocus(); // v17.3.1: scroll the jumped-to card into view
    }else{
      // v18.6.0: collapsed, unless the tag filter (kept from day to day)
      // leaves only finished bookings on this day: then the fold is all there
      // is to show (`onlyFinishedMatch`, lib/tag-filter.js).
      setSelectedListId(null);setShowFinished(onlyFinishedMatch(bookings.filter(function(x){return x.date===viewDate;}),guestTags,tagList,listTagFilter));
    }
    resetDismissed(DAY_DISMISS_KEYS);   // NOT "clash" — it prunes itself, see useDismissals.js
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a day change, not a data change: watching `bookings` would drop the List's selection on every save
  },[viewDate,resetDismissed]);
  // v15.1.0: ListView's disclosure header toggles this. When COLLAPSING while a
  // finished card holds the keyboard focus, drop the focus — the card is about
  // to disappear and the shortcuts must not act on an invisible booking.
  // v18.5.1 (/code-review): the same rule for the List's tag filter. A chip
  // pressed from the keyboard is no mousedown, so the outside-click clear does
  // not run, and the selected card would leave the screen still selected.
  function changeListTags(next){
    if(selectedListId){
      const sel=bookings.find(function(b){return b.id===selectedListId;});
      if(sel&&!filterByTags([sel],guestTags,tagList,next).length) setSelectedListId(null);
    }
    // v18.6.0: a filter whose only matches are completed or cancelled opens
    // the fold, or the List shows no card (Patryk, 2026-10-09). It never closes
    // it: with an active match, or the filter cleared, the fold stays as set.
    if(onlyFinishedMatch(bookings.filter(function(b){return b.date===viewDate;}),guestTags,tagList,next)) setShowFinished(true);
    setListTagFilter(next);
  }
  function toggleShowFinished(next){
    if(!next&&selectedListId){
      const sel=bookings.find(function(b){return b.id===selectedListId;});
      if(sel&&(sel.status==="completed"||sel.status==="cancelled")) setSelectedListId(null);
    }
    setShowFinished(next);
  }
  // v18.6.0: the third way to reach a day whose only tagged bookings are
  // finished is to FINISH the last one while its tag is the filter (measured on
  // DEV: 0 cards and a closed fold reading "1 booking"). The fold opens then
  // too (Patryk, 2026-10-10), whoever finished it: a tap here, the close-time
  // auto-complete, another device. Keyed on the answer, so it runs when the
  // answer BECOMES true and a fold closed by hand afterwards stays closed.
  // Adjusted during render against the previous answer (React's own pattern
  // for state that follows a derived value), not in an effect: an effect here
  // is a `set-state-in-effect` warning and one more render with the List empty.
  const tagOnlyFinished=useMemo(function(){
    return onlyFinishedMatch(bookings.filter(function(b){return b.date===viewDate;}),guestTags,tagList,listTagFilter);
  },[bookings,viewDate,guestTags,tagList,listTagFilter]);
  const [wasTagOnlyFinished,setWasTagOnlyFinished]=useState(false);
  if(tagOnlyFinished!==wasTagOnlyFinished){
    setWasTagOnlyFinished(tagOnlyFinished);
    if(tagOnlyFinished) setShowFinished(true);
  }

  // Overlap warnings: seated bookings whose live end is within 15 min of next booking on same table
  // v17.1.0 perf: useMemo (was a per-render IIFE) — a fresh object every render
  // would defeat the React.memo on the views it feeds.
  const overlapWarnings=useMemo(function(){
    if(viewDate!==today) return EMPTY_OBJ;
    const warnings={};
    const active=bookings.filter(function(b){return b.date===today&&b.status!=="cancelled"&&b.status!=="completed"&&(b.tables||[]).length>0;});
    const seated=active.filter(function(b){return b.status==="seated";});
    seated.forEach(function(sb){
      const liveEnd=nowMins;
      const sbTables=sb.tables||[];
      let nextOnTable=null;let nextStart=Infinity;
      active.forEach(function(ob){
        if(ob.id===sb.id||ob.status==="seated") return;
        const oTables=ob.tables||[];
        const shared=sbTables.some(function(t){return oTables.includes(t);});
        if(!shared) return;
        const os=toMins(ob.time);
        if(os>=toMins(sb.time)&&os<nextStart){nextStart=os;nextOnTable=ob;}
      });
      if(nextOnTable){
        const gap=nextStart-liveEnd;
        if(gap<=15) warnings[sb.id]={next:nextOnTable.name,nextTime:nextOnTable.time,gap:gap,overdue:gap<=0,nextId:nextOnTable.id};
      }
    });
    return warnings;
  },[bookings,today,nowMins,viewDate]);

  // v16.1.0 — Running-late map: {id: "warn"|"noshow"} for TODAY'S confirmed
  // bookings past their start time (lateState, booking-logic.js). "warn" =
  // amber highlight (lateWarnMin+); "noshow" additionally offers the one-tap
  // "No show" (lateNoShowMin+). Thresholds + master switch live in
  // settings/bookingDefaults. v17.1.0 perf: useMemo (stable ref for the views'
  // React.memo — cheapness was never the point, identity is).
  const lateMap=useMemo(function(){
    if(viewDate!==today) return EMPTY_OBJ;
    const map={};
    bookings.forEach(function(b){
      const st=lateState(b,today,nowMins,bookingDefaults);
      if(st) map[b.id]=st;
    });
    return map;
  },[bookings,today,nowMins,viewDate,bookingDefaults]);
  // v16.3.0: per-row ✕ dismiss on the Running-late banner. Session-only (never
  // persisted); lives HERE (not in LateBanner) because the whole banner's outer
  // Reveal must collapse once the last row is dismissed. lateMap itself stays
  // UNFILTERED — the list/timeline amber highlights keep showing for a dismissed
  // row; only the banner (lateBannerMap) hides it. Reset on day change (below).
  const lateDismissed=dismissed.late;
  const lateBannerMap=useMemo(function(){
    if(lateDismissed.size===0) return lateMap;
    const map={};
    Object.keys(lateMap).forEach(function(id){if(!lateDismissed.has(id)) map[id]=lateMap[id];});
    return map;
  },[lateMap,lateDismissed]);
  function dismissLateRow(id){dismissRow("late",id);}
  // v17.0.0 round 7 — same ✕-dismiss mechanism for the Overlap banner (the
  // Running-late pattern applied app-wide). Session-only; keyed by seated id.
  const overlapDismissed=dismissed.overlap;
  function dismissOverlapRow(id){dismissRow("overlap",id);}
  // v17.11.0 — the same ✕-dismiss mechanism for the double-booking rows. Keyed
  // by the PAIR's row id (clashRowId), not a booking id: the row is about two
  // bookings, and dismissing "Pau vs Rita" must not also silence "Rita vs a
  // third party" if the day is bad enough to have both.
  const clashDismissed=dismissed.clash;
  function dismissClashRow(id){dismissRow("clash",id);}
  // v16.3.0 — Table-turn prediction: today's seated bookings whose scheduled end
  // is within the next freeSoonWindow min (freeingSoon, booking-logic.js). Gated
  // on the settings/bookingDefaults master switch (freeSoonEnabled). Two shapes:
  //   freeingList — [{id,name,tables,inMin}] soonest-first, for the Summary line.
  //   freeingMap  — {bookingId: inMin}, for the timeline countdown pills.
  // Today-only + recomputed per render (nowMins ticks every 15s) — the lateMap
  // pattern; trivially cheap.
  const freeingList=useMemo(function(){
    if(viewDate!==today||!bookingDefaults.freeSoonEnabled) return EMPTY_ARR;
    return freeingSoon(bookings,today,nowMins,bookingDefaults.freeSoonWindow||15);
  },[bookings,today,nowMins,viewDate,bookingDefaults]);
  const freeingMap=useMemo(function(){
    if(freeingList.length===0) return EMPTY_OBJ;
    const map={};
    freeingList.forEach(function(f){map[f.id]=f.inMin;});
    return map;
  },[freeingList]);

  // v19.3.0: a refusal is over once the next press is answered. It can stand for ten
  // seconds now, over the slot where that answer comes: a party had been moved, and the
  // screen went on saying "Can't re-seat the parties there…" for four seconds.
  // Above the first of its callers: below them the compiler's lint took `refused` for a
  // function called during render.
  function clearRefusal(){
    clearTimeout(dragMsgTimer.current);setDragMsg(null);
    clearTimeout(permMsgTimer.current);setPermMsg(function(m){return m&&m.show?Object.assign({},m,{show:false}):m;});
  }
  // v18.0.0 session 8 (C8): `kind` is what the ACTION did, for the toast to
  // read. `"saved"` means this action suppressed the optimiser, so it must not
  // claim a reshuffle; every other caller passes nothing and is unchanged.
  //
  // v18.0.0 session 9: the message is COMPUTED HERE and stored, rather than
  // derived at render time from `reshuffled`. One state cannot be both the
  // visibility timer and the text selector: `savedToast` returns "Booking
  // saved." only for the exact kind `"saved"` and falls through to "Tables
  // re-optimised." for everything else — `false` included — so the +3000ms
  // clear FLIPPED THE WORDING while the node was still painting its exit.
  // Measured on a future-date seat with a timestamped MutationObserver:
  // "Booking saved." at t=21209, "Tables re-optimised." at t=24190, gone at
  // t=24453 — 263ms of the wrong message, every time, on every date where
  // `optimizerActiveFor` is true.
  //
  // Capturing it here also makes it more truthful, not merely stable: the toast
  // describes what the ACTION did, so it must be fixed at the moment of the
  // action rather than recomputed against a `viewDate` the user may since have
  // navigated away from. Same shape as v17.16.9's carried label.
  // v18.3.1: `note`, a sentence appended to the toast (a party seated outside
  // the zone it asked for, `offZoneNote`).
  function flash(kind,note){
    clearRefusal();
    const k=kind||true;
    const active=optimizerActiveFor(viewDate,autoOptimizer);
    // v19.3.0 (#1, Patryk): with no connection nothing is saved yet but here.
    const here=!isOnline&&k!=="unmoved"?(unsentState(uid).n?SAVED_HERE:NOT_KEPT):"";
    setReshuffledMsg((here||savedToast(k,active))+(note?" "+note:""));
    // Offered to the next `armUndo`, which runs synchronously after every
    // `flash` that arms one. Cleared with the flag so a flash that arms NO undo
    // cannot leave the note lying about for a later pill to pick up — the same
    // 3s bound the old live derivation had, now without the truncation.
    flashNoteRef.current=here?"not sent yet":(k===true&&active)?"tables re-optimised":"";
    setReshuffled(k);
    restart(reshuffledTimer,function(){setReshuffled(false);flashNoteRef.current="";},3000);
  }
  function flashSyncFix(){setSyncFix(true);restart(syncFixTimer,function(){setSyncFix(false);},4000);}
  function flashWaitAdded(){clearRefusal();setWaitAddedShown(true);restart(waitAddedTimer,function(){setWaitAddedShown(false);},3000);}

  // v15.6.1 — Post-sync conflict reconciliation.
  // v17.14.0: the DECISION moved to `src/lib/reconcile.js` — which dates are
  // dirty (`dirtyDates`) and what to do about each (`reconcile`) — leaving here
  // only what is genuinely React: the gates, the dispatch and the toast. The
  // rule is v17.8.0's, the one that produced `placeWaitlist` and
  // `presenceState`: logic that decides something the restaurant acts on does
  // not live in a useEffect. This one decides which booking gets MOVED TO
  // ANOTHER TABLE after two devices' offline edits merge, and until now only
  // its `dayBookingsSig` compare was reachable by a test — the rest was found
  // to be spinning forever, in v17.10.2, by reading the console.
  //
  // Silent write (auto-effect, no red refusal banner); gated on !resyncing so it
  // waits out the post-sleep stale window and re-runs once fresh data arrives.
  useEffect(function(){
    if(resyncing||firstLoadCount.current===null) return;
    const today=todayStr();
    const dirty=dirtyDates(bookings,today);
    if(!dirty.length) return;
    let changed=false;
    const ok=saveBookings(function(prev){
      const r=reconcile(prev,dirty,tableBlocks,autoOptimizer);
      changed=r.changed;
      return r.next;   // === prev when nothing moved, so React bails out
    },true);
    if(ok&&changed) flashSyncFix();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- firstLoadCount is a ref; saveBookings is new each render, and watching it would reconcile on every render
  },[bookings,tableBlocks,autoOptimizer,resyncing]);

  // ── v16.0.0: Waitlist active matching ───────────────────────────────────────
  // For each waiting entry (date ≥ today, open day) find the FIRST time from
  // "now" (today) / opening (future dates) where the party fits, via the same
  // trialFits the booking form uses — so "Table free" here means a booking
  // would really save. prefTime is tried first; otherwise a 15-min first-fit
  // scan (stops at the first success, so an un-full day exits immediately).
  // Runs as an effect keyed on the data + a 15-min clock bucket — NOT raw
  // nowMins — so the scans don't re-run on every 15s tick. v16.3.0: the result
  // (waitAvail) drives the in-flow WaitAvailBanner directly; the old
  // transition-diff green toast was removed (superseded by the persistent banner).
  const nowQuarter=Math.floor(nowMins/15);
  useEffect(function(){
    // v17.8.0 tech-debt: the ~90 lines of placement logic that used to sit here
    // are `placeWaitlist` in lib/waitlist-match.js — VERBATIM, nothing about the
    // algorithm changed. It decides which table the app offers each waiting
    // party, which makes it the most consequential logic in this version, and
    // inside a useEffect no test could reach it. What is left here is the part
    // that is genuinely React: the 15-min clock bucket this keys on (never the
    // raw nowMins tick, or the scans re-run every 15s), the ref mirror that
    // feeds the anti-flap carry-forward, and the setState.
    const next=placeWaitlist({
      bookings:liveBookings,
      waitlist:waitlist,
      blocks:tableBlocks,
      autoOptimizer:autoOptimizer,
      nowMins:nowMins,
      todayStr:today,
      matchWin:generalSettings.waitMatchWin,
      prev:waitAvailRef.current
    });
    waitAvailRef.current=next;
    setWaitAvail(next);
    // v16.3.0: the transition-to-available cue is the in-flow WaitAvailBanner
    // (persistent + actionable), not a 6-second toast — so the prev-set diff
    // that fired the old toast is gone. waitAvail alone drives the banner.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on `bookings` and the 15-minute `nowQuarter`, not on `liveBookings` / `nowMins`, which move every 15s tick; a run reads both as they are then
  },[bookings,tableBlocks,waitlist,autoOptimizer,nowQuarter,generalSettings.waitMatchWin]);

  // ── v16.3.0: Recurring-booking generator ────────────────────────────────────
  // For each ACTIVE rule, materialise its occurrences across the rolling horizon
  // [today … today + horizonWeeks·7] as normal /bookings children, stamped with
  // recurringId + recurringDate. IDEMPOTENT + cross-device-safe:
  //   • existence is checked by (recurringId, recurringDate) — immutable stamps —
  //     so a moved/cancelled occurrence is never re-created;
  //   • the occurrence id is DETERMINISTIC ("r"+ruleId+"_"+date, path-safe), so
  //     two devices generating concurrently converge — the second create is
  //     rejected by the per-$id updatedAt CAS (baseUpdatedAt 0 vs stored) and
  //     reconciles via the echo. v18.3.4: the record, id included, is
  //     `occurrenceBooking` (lib/booking-save.js); v18.4.4: adding and placing
  //     them is `withOccurrences` (lib/recurring.js);
  //   • skipDates (a deleted occurrence's date) are skipped;
  //   • closed days / out-of-hours times are skipped.
  // Self-stabilising (created rows populate `existing` next pass → no-op) and
  // silent (auto-effect). Gated on !resyncing + loaded, like the reconciliation
  // effect. Keyed on nowQuarter too so a day-rollover extends the horizon without
  // needing a booking edit (the empty-toCreate early-out keeps it cheap).
  useEffect(function(){
    if(resyncing||firstLoadCount.current===null) return;
    if(!recurring.enabled||!recurring.rules.length) return;
    // v18.3.3: which occurrences are due is `dueOccurrences` (lib/recurring.js),
    // pure and tested; it adds the rule's start (a rule booked the weeks before
    // its first booking) and tests the last start rather than the close.
    const toCreate=dueOccurrences(recurring.rules,bookings,todayStr(),recurring.horizonWeeks*7);
    if(!toCreate.length) return;
    // v18.4.4: what the write does to the list is `withOccurrences`
    // (lib/recurring.js): each due occurrence not already in `prev` is added,
    // then placed — one optimiser pass where it owns the day, one by one where
    // it does not (v18.3.5).
    saveBookings(function(prev){return withOccurrences(prev,toCreate,tableBlocks,autoOptimizer);},true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- firstLoadCount is a ref; saveBookings is new each render and reads only refs, and watching it would run the generator on every render
  },[bookings,recurring,tableBlocks,autoOptimizer,resyncing,nowQuarter]);

  // Book a waitlist entry: pre-fill a fresh new-booking form from it (the
  // returnOf pattern) and remember the entry id — doSave's new-booking path
  // holds it, and removes it once the booking has landed (v18.4.8).
  // v18.5.1: and `bookingCreate`, as every door to the new-booking form asks
  // (`doSaveNew` has the measurement).
  function bookFromWaitlist(w){
    const again=function(){const A=actionsRef.current;const e=(A.waitlist||[]).find(function(x){return x&&x.id===w.id;});if(e) A.bookFromWaitlist(e);};
    const gone=waitingGone(w.id);
    if(refused("waitlistManage",{also:["bookingCreate"],again:again,gone:gone}))return;
    if(refused("bookingCreate",{again:again,gone:gone}))return;
    const avail=waitAvail[w.id];
    openForm(Object.assign({},EMPTY_FORM,{
      name:w.name||"",
      phone:w.phone||"",
      date:w.date,
      time:(avail&&avail.time)||w.prefTime||"",
      size:w.size||2,
      notes:w.notes||"",
      // v18.2.0 phase 68: the party's zone comes back with it.
      preference:w.preference==="indoor"||w.preference==="outdoor"?w.preference:"auto",
      // v18.11.0: and its occasion tags, those the list still has.
      tags:knownTagIds(tagList,"occasion",w.tags)
    }));
    setEditId(null);setError("");setSwapAffected(null);
    pendingWaitlistRef.current=w.id;
    setShowWaitlist(false);
    setShowForm(true);
  }
  // The waitlist panel's Remove, by the entry's id.
  function removeWaiting(id){if(refused("waitlistManage",{again:later("removeWaiting",id),gone:waitingGone(id)}))return;removeFromWaitlist(id);}
  // Whether a party has left the waitlist by the time a manager's PIN is typed (`approved`).
  function waitingGone(id){return function(){return (actionsRef.current.waitlist||[]).some(function(x){return x&&x.id===id;})?"":WAITING_GONE;};}
  // v18.8.0 phase 8: "Add to waitlist" on a WhatsApp draft that does not fit.
  // The party is the draft's (`draftPrefill`, the fields Accept opens the form
  // with), and the phone goes through `phoneForSave` as the form's button does.
  // Returns the sentence the card shows when the phone is refused, else null;
  // a missing capability is said by the refusal toast. The inbox stays open:
  // the card's button turns into "On the waitlist" once the entry is stored.
  function addDraftToWaitlist(conv){
    // v19.0.0 phase 10: approved, the press is over, so a refused phone is said
    // where every other refusal is.
    if(refused("waitlistManage",{again:function(){const no=actionsRef.current.addDraftToWaitlist(conv);if(no) flashRefusal(no);},gone:function(){return wa.draftGone(conv);}}))return null;
    const w=waitlistEntry(draftPrefill(conv,bookings,wa.contacts,tagList),{checkPhone:true,pinned:generalSettings.pinnedCountries,prefix:generalSettings.phonePrefix});
    if(w.refusal)return w.refusal;
    if(!waitlistLoaded.current)return NOT_LOADED_FORM;
    addToWaitlist(w.entry);
    return null;
  }
  // "Add to waitlist" from the booking form's no-tables banner: capture the
  // draft's fields as a waiting entry, close the form, flash the toast.
  function addFormToWaitlist(){
    // v18.14.0 (/code-review): one open of the form is one party, by either way out
    // (lib/submitGuard.js). The form stays drawn for its exit, so two taps 120ms
    // apart put the same party on the waitlist twice, measured from an empty one.
    if(!mayDispatch(saveGuardRef.current)) return;
    if(refused("waitlistManage",{again:later("addFormToWaitlist")}))return;
    phoneDoorRef.current="waitlist";
    // v18.2.0 phase 80 (round 2's loose end): the waitlist takes the phone the
    // way Save does (phase 19 · 20 · 66). A code typed without its plus, or a
    // UK mobile typed the home way, becomes the code — the button is pressed
    // without the number box ever blurring — and a number that still names no
    // country is refused on the phone field, since the entry becomes a booking
    // and the same guest with and without "+34" is two customers. The button is
    // offered on a NEW booking only, so Save's untouched-number exemption has
    // nothing to exempt here. v18.3.2: both halves are `phoneForSave`, the one
    // copy Save asks too (ROADMAP #13). v18.11.0: the entry is `waitlistEntry`
    // (lib/booking-save.js), with the other two doors; it carries the draft's
    // `preference` (v18.2.0 phase 68, L-1), the zone the party was refused for,
    // so the match offers only that zone and the row says it.
    const w=waitlistEntry(formRef.current,{checkPhone:true,pinned:generalSettings.pinnedCountries,prefix:generalSettings.phonePrefix,date:viewDate});
    if(w.refusal){setErrorField("phone");setError(w.refusal);return;}
    // v19.3.0 (#1, Patryk): refused before the first read, the form stays with what was typed.
    if(!waitlistLoaded.current){setErrorField(null);setError(NOT_LOADED_FORM);return;}
    addToWaitlist(w.entry);
    saveGuardRef.current=DISPATCHED;
    setShowForm(false);
    flashWaitAdded();
  }
  // Same from the walk-in form (today, current draft time).
  function addWalkinToWaitlist(){
    if(refused("waitlistManage",{again:later("addWalkinToWaitlist")}))return;
    // v18.11.0: `waitlistEntry`, with no phone check (the form has no phone
    // field) and no zone, which this door never passed.
    // v18.14.0 (/code-review): `onceWalkin`, the same second tap as the form's.
    if(!waitlistLoaded.current){setWalkinError(NOT_LOADED_FORM);return;}
    onceWalkin(function(){
      addToWaitlist(waitlistEntry(Object.assign({},walkinForm,{date:todayStr(),preference:undefined}),{prefix:generalSettings.phonePrefix}).entry);
      setShowWalkin(false);
      flashWaitAdded();
    });
  }

  // v16.0.0: delete a customer = delete EVERY booking carrying their phone
  // (customers are DERIVED from bookings — no separate collection) + their
  // waitlist entries. Permanent (no backups on the Firebase free plan); the
  // Customers tab arms an explicit confirm before calling this. Known edge:
  // if the customer's bookings are the ENTIRE database, the empty-array
  // write-guard refuses the delete — safety wins (document, don't bypass).
  // v16.3.0: download a JSON backup of the database to the device. The Firebase
  // free plan has NO automatic backups, so this is one-tap insurance; restore
  // stays manual (`database.rules.README.md` § Backups and restore). v18.4.5
  // (ROADMAP #17): the flow is `runBackup` in lib/backup.js and the state is
  // this hook's; App passes what is App's and renders the status in Settings.
  const {backupStatus,doBackup,endBackupOpen}=useBackup({readDatabaseRoot:readDatabaseRoot,refused:refused,setWriteWarning:setWriteWarning,appVersion:__APP_SIGNATURE__.version});
  // v18.13.1: the Settings panel and the activity log's window, out of this body.
  // Below `useBackup` for `endBackupOpen`, above `anyDirty` for `settingsDirty`:
  // a hook's arguments are read at the call, and its outputs are not hoisted.
  const {
    settingsDirty,setSettingsDirty,settingsTab,setSettingsTab,customerSeek,customerSeekKey,
    activityFromDay,activityToDay,setActivityFrom,setActivityTo,activityBadDay,activityBackwards,
    activityRows,activityLoading,activityLoadingMore,activityHasMore,activityLoadOlder,
    openCustomerByName,openCustomerCard,activityClearing,activityClearMsg,doClearActivity,
    doDownloadActivity,doDownloadCrashes,closeSettings,requestCloseSettings,
  }=useSettingsPanel({
    activityOpen,activityRetentionDays,endBackupOpen,isAdmin,refused,
    setActivityOpen,setConfirmDiscard,setShowSettings,setWriteWarning,
  });
  // v18.19.1 (Patryk): every save Settings → Layout makes is a step its Undo
  // pill can take back, until Settings closes. v18.20.0 (Patryk): every tab,
  // in one history (lib/settings-undo.js). Below `useSettingsPanel` for
  // `settingsTab`, and below every writer hook it is handed: a hook's arguments
  // are read at the call. `nodes` maps each node family to how it is read and
  // written back (hooks/useSettingsUndo.js says what an adapter is).
  const settingsUndo = useSettingsUndo({
    open: showSettings, onTop: topModal(modalStack) === "settings", tab: settingsTab,
    nodes: {
      "settings/layout": { value: function(){return layout;}, restore: function(k,b){return !!saveLayout(b);} },
      // v18.20.0: Settings → General. Each writer returns what it stored, and
      // an Undo hands the whole node back to it (a partial merge of a whole
      // sanitized node is that node).
      "settings/operatingHours": { value: function(){return hoursSig;}, restore: function(k,b){return !!restoreHours(b);} },
      "settings/dayShifts": { value: function(){return dayShifts;}, restore: function(k,b){return !!saveDayShifts(b);} },
      "settings/optimizer": { value: function(){return optimizerSettings;}, restore: function(k,b){return !!saveOptimizerSettings(b);} },
      "settings/bookingDefaults": { value: function(){return bookingDefaults;}, restore: function(k,b){return !!saveBookingDefaults(b);} },
      "settings/general": { value: function(){return generalSettings;}, restore: function(k,b){return !!saveGeneralSettings(b);} },
      "recurring": { value: function(){return recurring;}, restore: function(k,b){return !!saveRecurring(b);} },
      // Settings → Customers. `saveTagList` answers a boolean (its test pins
      // that), so the list it stored is its own sanitizer's reading of the
      // list it was given.
      "settings/tags": {
        value: function(){return tagList;},
        after: function(k,ret,b,args){return ret?sanitizeTagList(args[0]):null;},
        restore: function(k,b){return saveTagList(b);},
      },
      // Settings → Vouchers. A voucher is read by its stored status, the one
      // thing Void / un-void changes; Undo voids or un-voids it back.
      "voucher": {
        value: function(k){const v=vouchersByCode[k];return v?v.status:null;},
        after: function(k,ret,b,args){return ret?(args[1]===false?"open":"void"):null;},
        restore: function(k,b){return !!voidVoucher(k,b==="void");},
      },
      "settings/voucherDefaults": { value: function(){return voucherDefaults;}, restore: function(k,b){return !!saveVoucherDefaults(b);} },
      "settings/whatsapp": { value: function(){return waSettings;}, restore: function(k,b){return !!saveWaSettings(b);} },
      // Settings → App: one node per pref, "app:<name>" (useShellPrefs' shellPrefOf
      // names them). Each setter returns the value it set, false included, so a
      // null alone is a refusal (Dark mode while Automatic is on).
      // Settings → Admin. A person's row is compared on what the panel edits,
      // never its stamps (the per-child CAS moves `updatedAt` on every echo).
      "settings/admin": { value: function(){return adminSettings;}, restore: function(k,b){return !!restoreAdmin(b);} },
      // v19.0.0 phase 7: the name too, since People's Name box writes here.
      "role": {
        value: function(k){const r=roles.find(function(x){return x.uid===k;});return r?{role:r.role,extras:r.extras,denies:r.denies,name:r.name}:null;},
        after: function(k,ret){return ret&&ret.ok&&ret.row?{role:ret.row.role,extras:ret.row.extras,denies:ret.row.denies,name:ret.row.name}:null;},
        context: function(k,args){const r=roles.find(function(x){return x.uid===k;});return {name:r?(r.name||r.email):"",cap:typeof args[1]==="string"?args[1]:null,on:args[2]===true};},
        // setRole, so wouldRemoveOwnAdmin still refuses an Undo that would take
        // your own admin access away.
        restore: function(k,b){return !!b&&setRole(k,b).ok===true;},
      },
      "app": { value: function(k){return shellPrefOf(k);}, after: function(k,ret){return ret==null?null:ret;}, restore: function(k,b){return setShellPref(k,b);} },
      // Settings → Reminders: the whole list, on one rev pair.
      "reminders": { value: function(){return reminders;}, restore: function(k,b){return !!saveReminders(b);} },
      // A guest's tags live on their bookings (`guestTagMap`), keyed by
      // identity. A tap is one "+id" / "-id"; Undo is the opposite tap, through
      // the same save (Patryk). `ctx` names the guest and the tags for the pill.
      "guestTags": {
        value: function(k){return guestTags[k]||[];},
        after: function(k,ret,b,args){
          if(!ret) return null;
          const e=String(args[1]||""), id=e.slice(1);
          return cleanTagIds(e[0]==="+"?b.concat([id]):b.filter(function(x){return x!==id;}));
        },
        context: function(k,args){
          const labels={};
          (tagList.guest||[]).forEach(function(t){labels[t.id]=t.label;});
          return { name: args[2]||"", labels: labels };
        },
        restore: function(k,b,a){
          const taps=a.filter(function(id){return b.indexOf(id)<0;}).map(function(id){return "-"+id;})
            .concat(b.filter(function(id){return a.indexOf(id)<0;}).map(function(id){return "+"+id;}));
          let ok=taps.length>0;
          taps.forEach(function(t){ if(!saveCustomerTag(k,t)) ok=false; });
          return ok;
        },
      },
    },
    // Each Settings save, `[node, save]`, handed back wrapped as
    // `settingsUndo.save.<name>`. A `refused(...)` gate stays INSIDE its save,
    // so a refused save writes nothing and records nothing.
    savers: {
      dayHours:["settings/operatingHours",function(i,p){if(refused("hoursEdit"))return null;return saveDayHours(i,p);}],
      allDays:["settings/operatingHours",function(d){if(refused("hoursEdit"))return null;return saveAllDays(d);}],
      shifts:["settings/dayShifts",function(p){if(refused("hoursEdit"))return null;return saveDayShifts(p);}],
      optimizer:["settings/optimizer",saveOptimizerSettings],
      bookingDefaults:["settings/bookingDefaults",saveBookingDefaults],
      general:["settings/general",saveGeneralSettings],
      recurringEnabled:["recurring",function(on){if(refused("recurringManage"))return null;return setRecurringEnabled(on);}],
      recurringHorizon:["recurring",function(w){if(refused("recurringManage"))return null;return setRecurringHorizon(w);}],
      updateRule:["recurring",function(id,f){if(refused("recurringManage"))return null;return updateRule(id,f);}],
      removeRule:["recurring",function(id){if(refused("recurringManage"))return null;return removeRule(id);}],
      layout:["settings/layout",saveLayout],
      tagList:["settings/tags",function(l){return refused("settingsWrite")?false:saveTagList(l);}],
      customerTag:[function(key){return key?"guestTags:"+key:null;},saveCustomerTag],
      voidVoucher:[function(code){const c=normalizeCode(code);return c?"voucher:"+c:null;},function(c,on){return refused("voucherVoid",{detail:"voucher "+formatCode(c),again:function(){actionsRef.current.settingsSave.voidVoucher(c,on);}})?false:voidVoucher(c,on);}],
      voucherDefaults:["settings/voucherDefaults",saveVoucherDefaults],
      waSettings:["settings/whatsapp",saveWaSettings],
      // Settings → Admin (Remove person, Invite, Withdraw and Apply invite stay
      // outside, Patryk). Capabilities are ticked in RolesModal, over Settings.
      enforceRoles:["settings/admin",setEnforceRoles], module:["settings/admin",setModuleEnabled],
      activityRetention:["settings/admin",setActivityRetention], waRetention:["settings/admin",setWaRetention],
      pinLock:["settings/admin",setPinLock],
      role:[function(u){return u?"role:"+u:null;},setRole], capability:[function(u){return u?"role:"+u:null;},setCapability],
      // Settings → App
      dark:["app:theme",onToggleDark], autoTheme:["app:theme",onToggleAutoTheme],
      appWidth:["app:appWidth",onSetAppWidth], appWidthFit:["app:appWidth",onToggleAppWidthFit],
      reduceMotion:["app:reduceMotion",onToggleReduceMotion], sw:["app:swEnabled",onToggleSw],
      planGestures:["app:planGestures",onTogglePlanGestures], planAvail:["app:planAvail",onTogglePlanAvail],
      navLock:["app:navLocked",onToggleNavLock], splitEnabled:["app:splitEnabled",onToggleSplitEnabled],
      fitHeight:["app:fitHeight",onSetFitHeight],
      tlSetting:["app:timeline",onSetTlSetting], largeText:["app:largeText",onToggleLargeText],
      indoorTint:["app:indoorTint",onToggleIndoorTint], cellBook:["app:cellBook",onToggleCellBook],
      vibrate:["app:vibrateOnDrag",onToggleVibrate], dragHold:["app:dragHold",onSetDragHold],
      // The editor's Save and the delete confirm are reached by Enter too (the
      // keyboard ctx below), so both doors take these, never the raw saves.
      reminderSave:["reminders",saveReminderFromEditor],
      reminderDelete:["reminders",deleteReminderNow],
      reminderToggle:["reminders",toggleReminderActive],
      specialDay:["settings/operatingHours",function(i,x){if(refused("hoursEdit"))return false;return saveException(i,x);}],
      removeSpecialDay:["settings/operatingHours",function(i){if(refused("hoursEdit"))return false;return removeException(i);}],
    },
  });
  // The reminder delete confirm's action, by both its doors (the button and
  // Enter), is the tracked one; `deleteReminderNow` is the raw write.
  const doDeleteReminder=settingsUndo.save.reminderDelete;
  // v17.0.0: "Delete customer" now ANONYMIZES instead of deleting — the
  // bookings remain for statistics (covers, day/range stats, phone-less
  // no-show tile) as name "Data removed" with phone/notes/history wiped and
  // the noShow flag KEPT (Patryk-confirmed scope). The `anonymized` flag
  // excludes them from every name-search/autocomplete path (customers.js).
  // Waitlist entries are still fully deleted (personal data, not statistics).
  // Side benefit: the old whole-DB edge (filter → empty array refused by the
  // write-guard) is gone — a map never changes the booking count.
  // v17.10.0: takes an IDENTITY ({phone, guestId}), not a phone string — the
  // Customers tab now lists joined phone-less guests too, and "delete this
  // customer" has to reach their bookings as well. The membership test is
  // customers.js's own `matchesIdentity`, never a second copy of the union rule.
  // `guestId` is cleared alongside the personal fields: it is the only thing
  // still binding the anonymized bookings into a customer, so leaving it would
  // leave the deleted guest sitting in the list under "Data removed".
  // v18.5.0: WHAT is wiped is `anonymizeBooking` (lib/customers.js), which also
  // clears the tags, guest and occasion both (Patryk, 2026-10-08), and
  // tests/guest-tags.test.js holds every row of BOOKING_FIELDS to "wiped" or
  // "kept, because", so a field added later is decided for erasure too.
  // v18.5.0: one tap on a tag in Settings → Customers. A guest's tags are on
  // their bookings, so this is a booking write, behind the capability the form's
  // Save asks for. `edit` is the tap ("+g-vip" / "-g-vip"); `customerTagTap`
  // (lib/customers.js) applies it to the tags as they are in `prev`, so a replay
  // cannot write a stale set. Returns whether it was dispatched.
  function saveCustomerTag(key,edit){if(refused("bookingEdit")) return false;
    return saveBookings(customerTagTap(key,edit,histEntry(GUEST_TAGS_UPDATED,getUser())));
  }
  function deleteCustomer(ident){if(refused("customerDelete")) return;
    const o=(ident&&typeof ident==="object")?ident:{phone:ident};
    const key=normalizePhone(o.phone);
    if(!key&&!o.guestId&&!(o.guestIds&&o.guestIds.length)) return;
    // v18.5.1: their standing bookings go too (`rulesOfCustomer`,
    // lib/recurring.js). A rule holds the name, the phone and the notes, and the
    // generator writes them onto each new week, so a rule left behind brought the
    // customer back.
    // v18.6.0: PAUSED first, removed once the anonymise has landed
    // (`planCustomerDelete`, lib/delete-undo.js, says why: a held anonymise used
    // to leave the rule gone and the customer as they were). Paused before the
    // bookings write and stopping on a refusal, as `delBooking` orders its
    // skipDate: anonymised first, the generator could write one more week in
    // between. `saveRecurring` says why it refused.
    const plan=planCustomerDelete(recurring.rules,bookings,o);
    if(plan.pause.length&&!setRulesActive(plan.pause,false)) return;
    saveBookings(plan.transform,false,{
      // v19.3.0 (#1): not kept on the device. What it erases after the landing dies with
      // the page, and half an erasure is worse than one that has to be asked for again.
      keep:false,
      // Everything below erases with no undo, so none of it runs until the
      // customer's bookings ARE anonymised on the server. Every function here
      // reads refs, so a replay minutes later acts on the lists as they are then.
      onLanded:function(){
        if(plan.remove.length) removeRules(plan.remove);
        if(key) saveWaitlist(function(prev){return prev.filter(function(w){return normalizePhone(w.phone)!==key;});},true);
        // v18.3.1: and their WhatsApp conversation and messages, stored under the
        // same normalised phone. Unconditional, module on or off (useWhatsApp's
        // eraseConversation says why); a phone-less guest has none.
        if(key) wa.eraseConversation(key);
        // v18.0.0 session 8: and the activity log's own copy of the name. Almost all
        // of the log erases itself — its text holds {b:<id>} tokens resolved against
        // the live bookings, so the anonymisation above rewrites what it displays —
        // but an entry for a DELETED booking has no row left to resolve against and
        // carries `subject.name`. That is the one field to reach.
        //
        // The key list is derived EXACTLY as matchesIdentity derives it, so the keys
        // erased can never be narrower than the bookings anonymised: a customer can
        // have absorbed several guest groups, and erasing under one key would leave
        // the others behind with nothing on screen to say so.
        redactGuest([key].concat(Array.isArray(o.guestIds)?o.guestIds:(o.guestId?[o.guestId]:[])));
      },
      // The write will never land (refused before the first read, or discarded
      // from the parked banner): the customer stays, so their standing bookings
      // run again. Only the ones this delete paused.
      onDiscarded:function(){if(plan.pause.length) setRulesActive(plan.pause,true);}
    });
  }

  // v17.16.11 (/code-review): the seed is the viewed date only when that is a
  // CANONICAL "YYYY-MM-DD", else today. `viewDate` is not always app-controlled
  // — SearchPanel's onPick puts a booking's stored date into it verbatim, and
  // that path is deliberately preserved so a malformed booking stays reachable
  // for repair — and this version's rules pin refuses a malformed `date` on a
  // CREATE, where the grandfather clause cannot apply. Without this the form
  // showed a BLANK date field (an <input type=date> cannot render "31/08/2026")
  // while the draft held the string, `doSave`'s `!f.date` guard passed it
  // because it is truthy, and the save was rejected by the server and parked.
  // It also flows on: `addFormToWaitlist` takes `f.date || viewDate`.
  //
  // `stepDate(d,0) === d` is the canonical test rather than a fourth date
  // predicate: a zero-day step returns a well-formed date or today, so it is
  // an IDENTITY exactly for the dates `<input type=date>` can render. A merely
  // steppable one like "2026-8-3" normalises to a DIFFERENT day, so comparing
  // rather than assigning is what stops the form inventing a date nobody chose.
  // v18.3.5: both doors take what a caller wants the form to open WITH (`draft`
  // for a new booking, through `openNewWith`; `changes` on top of the booking's
  // own draft for an edit)
  // and answer whether they opened. The WhatsApp inbox's Accept and its two edit
  // doors come through here now: they called `openForm`/`setEditId` themselves,
  // so they asked no capability and left `pendingWaitlistRef` set.
  // `openNew` itself takes nothing: it is an `onClick`, and a parameter there
  // would be handed the click event as the draft.
  // v18.14.0 (M5): the time is in the draft `openForm` is given, so it is the
  // baseline too, and a form nobody touched is not dirty.
  // v18.16.0 (/code-review): what a new booking starts with, spelled once. The
  // Timeline's cell (`newAtCell`) wrote the seed-date rule and this literal out a
  // second time, six lines below, with two fields changed; a default added to one
  // and missed in the other would give a booking begun from a cell a different
  // start from one begun with + New, and nothing would fail. `over` is what a
  // door knows better.
  function newDraft(over){const seedDate=stepDate(viewDate,0)===viewDate?viewDate:todayStr();return Object.assign({},EMPTY_FORM,{date:seedDate,phone:"",time:newBookingTime(seedDate,today,nowMins),size:generalSettings.defaultBookingSize},over);}
  // v19.0.0 phase 10: `how` is `refused`'s, for a caller that does more once the form
  // is open and so carries ITSELF on when approved (the WhatsApp inbox's Accept).
  function openNewWith(draft,how){if(refused("bookingCreate",Object.assign({again:later("openNewWith",draft)},how)))return false;pendingWaitlistRef.current=null;openForm(draft||newDraft());setEditId(null);setError("");setSwapAffected(null);setShowForm(true);return true;}
  function openNew(){openNewWith(null);}
  // v18.16.0: the Timeline's empty cell (and, with a block focused, `N`). The time
  // is the cell's and the table goes in as the PREFERRED one, the form's star, not
  // as a hand pick (Patryk): the optimiser still seats the party, on that table
  // when it fits, and the form's Tables row shows where before Save. Through
  // `openNewWith`, the gated door, so `bookingCreate` is asked before the form opens.
  function newAtCell(tableId,time){return openNewWith(newDraft({time:time,preferredTables:[tableId]}));}
  // v18.16.0: `N` with a Timeline block focused: a new booking on that block's
  // table, right after that booking (`nextFreeAfter`, lib/cell-offer.js), through
  // the cell's door. When the day has no such time left it is the plain N.
  function openNewAfter(id,tableId){
    const at=nextFreeAfter(bookings.find(function(b){return b.id===id;}),tableId,{date:viewDate,blocks:tableBlocks,nowMins:nowMins,today:today});
    if(at) newAtCell(at.tableId,at.time); else openNew();
  }
  // v18.3.4: the draft is the field table's (`draftFromBooking`), so a field the
  // form edits cannot be left out of what it opens with — the silent wipe
  // ROADMAP #13 named, where Save writes the gap.
  // v19.3.0 (#2): and it is the booking as it is STORED now, whatever version of it the
  // caller was drawing, because that row is what the form's changes are told apart by.
  function openEdit(b,changes,how){if(refused("bookingEdit",Object.assign({again:laterOn(b.id,function(A,now){A.openEdit(now,changes);})},askAbout(b.id),how)))return false;pendingWaitlistRef.current=null;const row=bookings.find(function(x){return x.id===b.id;})||b;openForm(changes?Object.assign(draftFromBooking(row),changes):draftFromBooking(row),row);setEditId(b.id);setError("");setSwapAffected(null);setShowHistory(false);setShowForm(true);return true;}
  // v18.5.1 (#17): WHAT the form opens with is `againDraft` (lib/booking-save.js),
  // which holds the reasoning: the planned time and length, the voucher that
  // follows a completed visit, the guest it joins. App keeps the door.
  function bookAgain(sourceBooking){
    if(!sourceBooking) return;
    if(refused("bookingCreate",{again:laterOn(sourceBooking.id,function(A,now){A.bookAgain(now);}),gone:function(){return actionsRef.current.bookings.some(function(b){return b.id===sourceBooking.id;})?"":DELETED_NOW;}})) return;   // v18.5.1: `doSaveNew` has the measurement
    pendingWaitlistRef.current=null;
    openForm(againDraft(sourceBooking,{vouchersOn:vouchersOn,vouchersByCode:vouchersByCode,bookings:bookings}));
    setEditId(null);
    setError("");
    setSwapAffected(null);
    setShowHistory(false);
    setShowForm(true);
  }

  // ── Walk-in hook ────────────────────────────────────────────────────────────
  // Walk-in state (showWalkin / walkinForm / walkinError), today-scoped
  // numbering helper (getNextWalkinNum), and the three save handlers
  // (openWalkin / doSaveWalkin / saveWalkin). confirmKitchen is shared state
  // owned by BookingApp because doSave (booking-form save) also raises the
  // same modal — passed in as args so the hook can branch on it and raise
  // it. getUser is a function reference (late-bound to auth.currentUser at
  // call time); hoisting keeps the textual order valid. Phase D4 (v14.1.11).
  // See ./hooks/useWalkin.js.
  const {
    walkinForm, setWalkinForm,
    walkinError, setWalkinError, walkinDirty,
    getNextWalkinNum,
    openWalkin: openWalkinRaw, saveWalkin: saveWalkinRaw, doSaveWalkin: doSaveWalkinRaw, onceWalkin,
  } = useWalkin({
    bookings, saveBookings,
    setViewDate, getUser,
    confirmKitchen, setConfirmKitchen,
    showWalkin, setShowWalkin,   // v17.14.0: an entry in App's modal stack
    ready: bookingsReady,        // v19.3.0 (#1): nothing can be saved before it
    defaultWalkinSize: generalSettings.defaultWalkinSize,
  });
  // v18.0.0 phase 3: ONE gated wrapper, because `openWalkin` is reached from
  // four places — the header button, the floor plan's per-table action, the
  // keyboard ctx and `viewActionsRef` — and a guard per call site is the
  // hand-copied-list shape this repo keeps paying for.
  function openWalkin(t){if(refused("bookingCreate",{again:later("openWalkin",t)}))return;openWalkinRaw(t);}
  // v19.0.0 phase 10: Seat asks too, as `doSaveNew` does. The door may have been
  // opened by an approval that has since ended, at a lock or after its five
  // minutes, with the form still up. Both, because the kitchen confirm re-enters
  // the second directly.
  function saveWalkin(){if(refused("bookingCreate",{again:later("saveWalkin")}))return;saveWalkinRaw();}
  function doSaveWalkin(){if(refused("bookingCreate",{again:later("doSaveWalkin")}))return;doSaveWalkinRaw();}

  // ── v17.5.0: unsaved-changes guard — dirtiness + the guarded close paths ────
  // Origin: nothing in the app warned before losing a draft. On the tablets a
  // mis-tap on the modal scrim discarded a half-typed booking silently, and a
  // stray ⌘R did the same. Three surfaces hold real drafts; each diffs its live
  // state against the snapshot taken when it opened (see lib/drafts.js).
  //
  // Each `requestClose*` is the GUARDED door: clean → close immediately (an
  // untouched form must never nag, or staff learn to tap through the confirm);
  // dirty → raise the shared discard modal instead. The RAW setters stay in
  // place for the deliberate closes (a successful save, add-to-waitlist, the
  // cancel-booking confirm) — those already represent a decision.
  const formDirty=showForm&&!sameDraft(form,formBaseline);
  function requestCloseForm(){if(formDirty) setConfirmDiscard("form");else setShowForm(false);}
  function requestCloseWalkin(){if(walkinDirty) setConfirmDiscard("walkin");else setShowWalkin(false);}
  function requestCloseManual(){if(manualDirty) setConfirmDiscard("manual");else setManualTarget(null);}
  // v17.8.0: the remaining three drafting surfaces (ROADMAP "Ideas").
  function requestCloseReminderEditor(){if(reminderDirty) setConfirmDiscard("reminder");else setReminderEditor(null);}
  function requestCloseBlock(){if(blockDirty) setConfirmDiscard("block");else setBlockTarget(null);}
  function requestCloseSpecialDay(){if(specialDirty) setConfirmDiscard("specialday");else setSpecialDay(null);}
  // Commit the discard: shut the surface the modal was asked about.
  function doDiscard(){
    const which=confirmDiscard;
    setConfirmDiscard(null);
    if(which==="form") setShowForm(false);
    else if(which==="walkin") setShowWalkin(false);
    else if(which==="manual") setManualTarget(null);
    else if(which==="reminder") setReminderEditor(null);
    else if(which==="block") setBlockTarget(null);
    else if(which==="specialday") setSpecialDay(null);
    else if(which==="settings") closeSettings();
  }

  // v19.3.0 (#1, Patryk): Log out takes what is still on this device with it, because it
  // names guests, so it asks first when something is.
  function askLogout(){
    const u=unsentState(uid);
    if(u.n+u.loose){setConfirmLogout({n:u.n+u.loose});return;}
    logOut();
  }
  function doLogout(){setConfirmLogout(null);logOutLosing(uid);}

  // Tab/window close + reload. Registered ONLY while something is dirty, so the
  // browser never nags on a clean page. Custom text is not possible — every
  // modern browser shows its own generic wording and ignores the string.
  const anyDirty=formDirty||walkinDirty||manualDirty||reminderDirty||blockDirty||settingsDirty||specialDirty;
  useEffect(function(){
    if(!anyDirty) return undefined;
    function onBeforeUnload(e){e.preventDefault();e.returnValue="";}
    window.addEventListener("beforeunload",onBeforeUnload);
    return function(){window.removeEventListener("beforeunload",onBeforeUnload);};
  },[anyDirty]);
  // v19.0.0 phase 4: what is unsaved, told to App for the lock screen, which
  // warns before somebody ELSE unlocks over it: their unlock remounts this
  // component as them (`key={uid}`), which discards it; the same person gets it
  // back. The same seven surfaces as `anyDirty`. Primitives in the deps, so a
  // keystroke that changes nothing the warning says reports nothing.
  const draftNote=draftNoteOf({form:formDirty,formTime:form.time,editing:!!editId,walkin:walkinDirty,manual:manualDirty,reminder:reminderDirty,block:blockDirty,special:specialDirty,settings:settingsDirty});
  const draftWhat=draftNote?draftNote.what:"";
  const draftCount=draftNote?draftNote.n:0;
  useEffect(function(){
    if(!onDraft) return undefined;
    onDraft(draftCount?{what:draftWhat,n:draftCount}:null);
    return function(){onDraft(null);};
  },[onDraft,draftWhat,draftCount]);
  // v19.0.0 phase 5: a PIN device's automatic locks (after a time without use,
  // and at opening, the shift change, closing and the end of the day), asked
  // only while it is unlocked: `locked` is App's cover, which is up too while a
  // waking device reconnects (`pinHeld`, lib/lock-hold.js). That is not a lock,
  // and this is what ends it. When is lib/session-lock.js's `dueLock`; the hook
  // only asks it.
  useLockTriggers({on:!!pinOn&&(!locked||!!pinHeld),online:pinOnline,policy:pinLock,split:dayShifts.split,shiftsOn:dayShifts.enabled});
  // v19.0.0 phase 6: a PIN device's people kept in step with People. Somebody
  // People listed and lists no more (an admin removed them) is taken off the
  // device, locked or not, so they cannot unlock it (lib/pin-roster.js).
  usePinRoster({on:!!pinOn,ready:rolesReady,roles:roles,uid:uid,say:setWriteWarning});

  // ── v17.3.5: doSave split (de-monolith #3) ────────────────────────────────────────
  // The 199-line doSave was split for maintainability (the tech-debt plan's
  // final "Later" item): doSave() keeps the shared preamble (status-override
  // clone + all synchronous validations + the manual-table availability guard)
  // and dispatches to ONE of the two path helpers below — bodies moved
  // VERBATIM, still inside BookingApp so every closure read (bookings,
  // liveBookings, editId, swapAffected, tableBlocks, autoOptimizer, nowMins,
  // saveBookings…) is unchanged. Early setError(...)+return exits inside a
  // helper end the save exactly as before (doSave has nothing after the
  // dispatch); helper throws are caught by doSave's try/catch. The v15.7.0
  // capture-intent-then-replay contract and the prev-identity memo are
  // untouched.
  // v18.3.4: the two helpers keep only the effects. Their decisions are
  // `applyEdit` and `buildBooking` (lib/booking-save.js), which read the size,
  // the phone and the hand-picked tables from the draft themselves, so the
  // preamble's `v` is gone.

  // v17.10.0: the guest-identity back-stamp is `stampGuestSeed` in
  // lib/customers.js — pure, tested, and called inside each save's `next`
  // (`applyEdit`, `buildBooking`) so the source booking and the new one ride
  // ONE saveBookings call.
  // v18.3.4: the edit's decisions are `applyEdit` (lib/booking-save.js), a
  // plan: the refusal Save shows, or the write, and what the toast, the undo
  // and the seat note are given. This is the half with effects, in the order
  // they have always run.
  // v18.0.0 session 10 (/code-review): `bookings` and `liveBookings` arrive as
  // PARAMETERS, shadowing the two closure reads of the same names. Every
  // caller passes `withClearedSeats(...)` of them, which is identity-equal to
  // the closure value on every save except one: the seat resumed from
  // "Complete them & seat", where the completion has been dispatched but this
  // render has not happened yet. See `withClearedSeats` for what that cost.
  // v18.14.0 (H3): the two plans are named so `planRefused` asks the very one
  // the save runs.
  function planEdit(f,bookings,liveBookings){
    return applyEdit({list:bookings,live:liveBookings,id:editId,draft:f,blocks:tableBlocks,swap:swapAffected,autoOptimizer:autoOptimizer,today:today,nowMins:nowMins,phonePrefix:generalSettings.phonePrefix,getUser:getUser,tagList:tagList});
  }
  function planNew(f){
    return buildBooking({list:bookings,draft:f,blocks:tableBlocks,swap:swapAffected,autoOptimizer:autoOptimizer,phonePrefix:generalSettings.phonePrefix,getUser:getUser});
  }
  function doSaveEdit(f,bookings,liveBookings){
    // v19.0.0 phase 10: the save asks too, as `doSaveNew`'s does. The door
    // (`openEdit`) may have been opened by an approval that has since ended, at
    // a lock or after its five minutes, with the form still up.
    if(refused("bookingEdit",Object.assign({again:later("doSave")},askAbout(editId)))) return;
    const plan=planEdit(f,bookings,liveBookings);
    // A refusal leaves the form open with its message (only the date's names
    // its field) and the guard READY, so Save still works.
    if(plan.refusal){if(plan.refusal.field) setErrorField(plan.refusal.field);setError(plan.refusal.message);return;}
    // v15.7.0: dispatch the function form. ok===true → saved now; ok===false →
    // held by the stale gate but shown optimistically + queued for auto-retry on
    // fresh data (the resyncing banner informs the user). Either way the form's
    // job is done, so close it. Flash only on a real save (never claim "saved"
    // for a not-yet-persisted write — matches quick-action honesty).
    // v18.4.6: and if a replay finds the booking deleted on another device,
    // the banner says so (`plan.replayRefusal`); the form is closed by then.
    // v18.16.0: an edit that changes WHEN a WhatsApp guest should come drafts the
    // new time in their chat, when the write has landed and not before (a held
    // or refused save must not leave "we've moved your booking" in a reply box).
    // It is said on this edit's own Undo pill (`noteUndo`), as a time drag says
    // it on its pill. First built as a toast, which covered the pill for 3.5 of
    // its 10 seconds (measured on DEV, 2026-11-10; Patryk chose the pill). The
    // toast is what is left for a landing that finds the pill gone: a held save
    // arms none, and a slow one can outlast it.
    // v19.3.0 (#2): both are read off the booking as the write that LANDED found it and
    // left it (`plan.landed`). A save that was held or refused goes out again on newer
    // data, where a time another device set may have stood, and the fields this save gave
    // up to another device are named in the strip: the form is long closed.
    const id=editId;
    let pill=null;
    const ok=saveBookings(plan.next,false,withMoney({subject:id,after:{moved:true},replayRefusal:plan.replayRefusal,onLanded:function(){
      const end=plan.landed();
      const kept=keptSentence(BOOKING_MERGE,[end.after.name,end.after.time].filter(Boolean).join(", "),end.kept,end.by,mergeCtx);
      if(kept) setWriteWarning(function(was){return withWarning(was,[kept]);});
      const said=draftMoved(id,movedSlot(end.before,end.after));
      if(said&&!noteUndo(pill,said.pill)) flashDragMsg(said.toast,said.good);
    },onDiscarded:function(){withdrawUndo(pill);}},function(){return plan.landed().after.status;}));
    // WhatsApp sandbox: if this edit came from a modify request's "Apply
    // changes", auto-mark that request handled — but only on a real save.
    wa.completeModifyApply(editId, ok);
    if(plan.flash&&ok) flash(plan.flash.kind,plan.flash.note);
    // v17.4.0: form edits are undoable — the pre-edit `orig` is the snapshot
    // (undo swaps it back in wholesale, incl. tables/status/duration).
    if(ok&&plan.changed) pill=armUndo(undoDelta(bookings,plan.fin),editId,"edit",false);
    // v17.16.0: armed only HERE — after the write is dispatched, on the
    // line that closes the form. Every early return above leaves the form
    // open with an error and the guard READY, so Save still works.
    saveGuardRef.current=DISPATCHED;
    setShowForm(false);setViewDate(f.date);
    // v18.0.0 session 7: the seat note, at the form's door — here, after the
    // dispatch and the close, and never earlier: every early return above
    // leaves the form open with an error, and none of those is a seat.
    if(plan.seatNote) setSeatNote(plan.seatNote);
  }
  // v18.3.4: the new booking's decisions are `buildBooking`
  // (lib/booking-save.js), as the edit's are `applyEdit`; this is the half
  // with effects, in the order they have always run.
  // v18.3.5 (/code-review): what shows the form's "Repeat weekly" toggle, asked
  // again by the save. Hiding the toggle did not stop a rule: a draft with it
  // already on (the capability removed, or standing bookings switched off, on
  // another device while the form was open) still stamped the booking and
  // wrote a rule the rules file refuses. Such a save books the one visit.
  function standingOn(){return recurring.enabled!==false&&can("recurringManage");}
  // v18.4.6: the report every change to ONE booking hands `saveBookings`: if
  // the write is held or refused and its replay finds the booking deleted on
  // another device, the "Couldn't save" banner names it (`goneRefusal`).
  // Without it the replay wrote nothing and said nothing. Not for a delete,
  // which that leaves done, or an undo, which brings its own (`planUndo`).
  function goneReport(id,move){return {subject:id,replayRefusal:(move?movedRefusal:goneRefusal)(id,bookings,move)};}
  // v19.3.1: …and of its status, which another device may have changed since the tap: theirs
  // stays, and the strip names it (`statusRefusal`, lib/outbox.js).
  function statusReport(id,status,more){return withMoney(Object.assign({subject:id,replayRefusal:statusRefusal(id,bookings,status,mergeCtx)},more),function(){return status;});}
  // …and of its delete, which is asked about before it is ever sent, since the server takes
  // any: a booking another device has changed since stays, and the strip says so.
  function deleteReport(id,more){return withMoney(Object.assign({subject:id,replayRefusal:deleteRefusal(id,bookings)},more),function(){return null;});}
  // What the landing of a booking sets off. `after` is what its save kept beside it: a new
  // booking's (`doSaveNew`), or `moved` for a change of when the guest should come, and
  // then `row` is the booking {before, after} the write; `cancelled` and `money` hang on a
  // change that an earlier page's entry can lose, so they read it off `row`. Each step does nothing the second
  // time, because the server can have taken a booking whose answer never arrived.
  function followBooking(after,row){
    if(after.rule&&!recurring.rules.some(function(r){return r.id===after.rule.id;})) addRule(after.rule);
    if(after.waitlist){removeFromWaitlist(after.waitlist);releaseWaitlistEntry(after.waitlist);}
    if(after.id){
      // If this save came from accepting a draft, flip the source
      // conversation to "accepted" + link the new booking id (no-op
      // otherwise: the source is only set by handleAcceptDraft).
      wa.completeDraftAccept(after.id,after.chat);
      // …and if this NEW booking's phone matches a WhatsApp conversation
      // that isn't linked yet (booking typed manually, not via Accept &
      // open), link it so the conversation shows the LinkedBookingCard.
      wa.linkBookingByPhone(after.id,after.phone);
    }
    // A guest's request to cancel, in the chat, once the booking IS cancelled (v19.3.1).
    if(after.cancelled&&(!row||row.after.status==="cancelled")) wa.autoHandleCancelIntent(after.cancelled);
    if(after.money) settleMoney(after.money,true,row?row.after.status:null);
    const said=after.moved&&row?draftMoved(row.after.id,movedSlot(row.before,row.after)):null;
    if(said) flashDragMsg(said.toast,said.good);
  }
  function doSaveNew(f0){
    // v18.5.1: THE GUARANTEE that a new booking needs `bookingCreate`. It was
    // asked only by `openNewWith`, one of three doors to this form. Measured on
    // DEV with the capability denied: "+ New" was refused, and Book again
    // opened the form and its Save wrote a booking. The doors ask too
    // (`bookAgain`, `bookFromWaitlist`), so the refusal comes before the form is
    // filled in; this is for the door added later (`requestDelete` and
    // `delBooking` are the same pair).
    if(refused("bookingCreate",{again:later("doSave")})) return;
    const f=f0.repeatWeekly&&!standingOn()?Object.assign({},f0,{repeatWeekly:false}):f0;
    const plan=planNew(f);
    if(plan.refusal){setError(plan.refusal.message);return;}
    // v15.7.0: dispatch the function form (see the edit path). Held → optimistic
    // show + auto-retry; flash only on a real save.
    // v18.4.6: the standing rule is written when the booking LANDS (the
    // write's `onLanded`), not beside it. It was written first, straight to
    // the server, while the booking could still be held by the freshness
    // gate: a booking then discarded from the banner, or lost with the tab,
    // left a rule that went on booking every later week (measured on DEV:
    // the rule and the next two weeks, and no first visit). Nothing needs the
    // rule sooner: the generator starts the weeks AFTER `startDate` (v18.3.3),
    // and the first visit is this booking, already stamped with the rule's id.
    // v18.4.8: so is the waitlist party this booking came from (Book from the
    // panel). It was removed here, at the dispatch, and a booking that was
    // then discarded from the banner had lost its party too (reproduced on
    // DEV). It is HELD from now (hidden on this device, still stored), removed
    // when the booking lands, and shown again if the write is dropped.
    const wlId=pendingWaitlistRef.current;
    pendingWaitlistRef.current=null;
    if(wlId) holdWaitlistEntry(wlId);
    // And the two WhatsApp patches: both name this booking in a conversation,
    // so they wait for it too. The draft's conversation is taken HERE (the
    // ref is read and cleared at the dispatch); a dropped write leaves the
    // conversation as it was, its draft still to accept.
    const waSource=wa.takeDraftSource();
    // v19.3.0 (#1): all of it as DATA, kept on the device beside the booking, so that a
    // page opened after this one has gone does it when the booking lands there.
    const after={id:plan.id,rule:plan.rule||null,waitlist:wlId||null,chat:waSource||null,phone:f.phone||""};
    const ok=saveBookings(plan.next,false,{
      // v18.4.9: the booking a parked write is named after (`describeWrite`).
      subject:plan.id,
      after:after,
      onLanded:function(){followBooking(after);},
      onDiscarded:function(){if(wlId) releaseWaitlistEntry(wlId);}
    });
    if(plan.flash&&ok) flash(plan.flash.kind,plan.flash.note);
    // v17.16.0: armed only HERE — after the write is dispatched, on the
    // line that closes the form. Every early return above leaves the form
    // open with an error and the guard READY, so Save still works.
    saveGuardRef.current=DISPATCHED;
    setShowForm(false);setViewDate(f.date);
  }
  function doSave(){
    // v17.16.0: has this open of the form already dispatched a save? The form is
    // still mounted and clickable for EXIT_MS while it fades out, so a second tap
    // lands on a live Save button — see src/lib/submitGuard.js. Checked before
    // validation: a refused save must not depend on the draft being valid.
    if(!mayDispatch(saveGuardRef.current)) return;
    // v19.3.0 (#1, Patryk): before the bookings have loaded nothing can be saved, and the
    // form used to close on it. It stays open, with what was typed.
    if(!bookingsReady){setErrorField(null);setError(NOT_LOADED_FORM);return;}
    phoneDoorRef.current="save";
    // v18.6.0 (#17): the draft this save works on is `draftForSave`
    // (lib/booking-save.js): the pending/confirm status override on a clone,
    // and the phone rule's rewrite. It goes into `f`, never into the form
    // state: a `setForm` here would change `form.phone`, and the stale-error
    // effect would then clear any error this same save sets.
    const origB=editId?bookings.find(function(x){return x.id===editId;}):null;
    const forSave=draftForSave(formRef.current,statusOverrideRef.current,origB,generalSettings.pinnedCountries,generalSettings.phonePrefix);
    // v19.3.0 (#2): notes both devices only added to go out as one text, in `f` too.
    const f=settleForSave(BOOKING_MERGE,formFollow,forSave.draft,mergeCtx).draft;
    // v17.12.0: cleared here, set only by a field's own refusal below, so the
    // form-level errors further down leave it null without having to say so.
    setErrorField(null);
    try{
      // The field checks, in the form's order (name, phone, date, time), are
      // `draftRefusal`; each one's reason is written there.
      // v19.0.1: `origB` exempts an unchanged date and time from the hour rules.
      const fieldNo=draftRefusal(f,forSave.phoneRefusal,origB);
      if(fieldNo){setErrorField(fieldNo.field);setError(fieldNo.message);return;}
      // v16.0.0 follow-up: completed bookings excluded from the busy set — a
      // completed visit is over, its table is free (mirrors ManualModal +
      // WalkinForm; the optimizer already ignores completed via isActive).
      // v18.0.0 session 10 (/code-review): the two views this save reasons
      // over, with a just-cleared party already completed in them. Identity-
      // equal to the state on every save that did not come through the
      // seat-clash prompt — see `withClearedSeats`.
      const saveBks=withClearedSeats(bookings);
      const saveLive=withClearedSeats(liveBookings);
      // v18.4.10: the check is `pickedRefusal` (lib/booking-save.js), which
      // the form's availability line asks too, so the two cannot disagree.
      const pickedNo=pickedRefusal(saveLive,f,editId,tableBlocks,swapAffected,nowMins,today);
      if(pickedNo){setError(pickedNo);return;}
      // v19.3.0 (#2, Patryk): a field this person and another device both changed. Asked
      // before the money and the seat, which are asked of the status and the tables this
      // answer may change. A booking that has gone is refused below, not asked about.
      const ask=bothAsk();
      if(ask){setBothChanged(ask);return;}
      // v18.0.0: the second hook point. AFTER validation and immediately before
      // the dispatch, so a form that is about to be refused for a missing name
      // never asks a money question first. Both entries to `doSave` pass
      // through here — the button's `save()` and the kitchen confirm's direct
      // re-entry — which is why the gate is here and not in `save()`.
      if(editId&&!redeemAskedRef.current&&voucherToAsk(editId,f.status)){
        setVoucherAsk({id:editId,status:f.status,from:"form"});
        return;
      }
      // The walk-back question, at the same point and behind the same ref. The
      // form is the ONLY way a booking leaves `completed` for Confirmed/Seated/
      // Pending — `updateStatus` covers the popup and the List buttons, and gets
      // the same gate below.
      if(editId&&!redeemAskedRef.current&&voucherToRestore(editId,f.status)){
        setVoucherBack({id:editId,status:f.status,from:"form"});
        return;
      }
      // v18.0.0 session 8 (C3): the form's door to the same question, at the
      // same point as the voucher gates — after validation, immediately before
      // the dispatch, so a save about to be refused for a missing name never
      // asks about somebody else's table first.
      if(!seatAskedRef.current){
        const parties=formSeatClash(f,editId,saveBks);
        if(parties.length){setSeatClash({id:editId,status:"seated",from:"form",others:seatClashSnap(parties)});return;}
      }
      if(editId) doSaveEdit(f,saveBks,saveLive);
      else doSaveNew(f);
    }catch(err){setError("Error: "+err.message);}
  }
  // v18.14.0 (H3): would this save's own plan refuse it? `save()` asks before it
  // raises the kitchen question. The path was Save → "Kitchen may be busy" →
  // Confirm → only then "Not enough capacity… would displace 2 existing
  // bookings", a question answered for a save that could not go through
  // (measured: 8 guests at 21:00). It asks the plan and not the form's line
  // because the line is a preview, which can be re-checking as Save is pressed
  // and can differ from the save, and the save is the final check. A throw
  // answers yes: `doSave` runs the same plan inside the try that reports it.
  function planRefused(){
    const origB=editId?bookings.find(function(x){return x.id===editId;}):null;
    const f=draftForSave(formRef.current,statusOverrideRef.current,origB,generalSettings.pinnedCountries,generalSettings.phonePrefix).draft;
    try{
      return !!(editId?planEdit(f,withClearedSeats(bookings),withClearedSeats(liveBookings)):planNew(f)).refusal;
    }catch{return true;}
  }
  // v18.14.0 (H4): a pinned code tapped in Save's phone refusal. The number takes
  // the code the way the picker writes it, and the resume effect further down
  // (above `viewActionsRef`) resumes whichever door was refused. That is `doSave` and
  // not `save` for a save: the refusal comes after the kitchen question, so it is
  // answered.
  // Only a tap that writes the code may arm the door. The chips stay drawn while the
  // form leaves, so a double tap lands here again with the code already there, which
  // changes nothing, so the effect never runs. An armed door then waited for the next
  // change of the phone, which is the next form opening: measured on DEV, a booking
  // opened and closed itself, and + New opened already refused.
  function pickPhoneCode(iso){
    const phone=joinPhone(iso,formRef.current.phone);
    if(phone===formRef.current.phone) return;
    resumeDoorRef.current=phoneDoorRef.current;
    setForm(function(f){return Object.assign({},f,{phone:phone});});
  }
  function save(statusOverride){
    // v17.16.0: the guard is checked HERE as well as in doSave, because this is
    // the button's handler and it can return before doSave is ever reached. On a
    // double-tap the first tap's booking is already in `bookings`, so the kitchen
    // load below is one higher — enough to cross the kitchen limit and raise
    // "Kitchen busy" for a booking that has already been written, over a form
    // that has already closed. doSave would then refuse the duplicate correctly,
    // but the stray dialog would have been produced by the very tap this fix
    // exists to make inert. The kitchen round-trip is unaffected: its Confirm
    // button re-enters doSave() directly, with the guard still READY.
    if(!mayDispatch(saveGuardRef.current)) return;
    // v17.0.0: record the override FIRST — the kitchen-confirm path re-enters
    // doSave() without args, so the intent must survive the modal round-trip.
    statusOverrideRef.current=statusOverride||null;
    const f=formRef.current;
    if(!f.time) return doSave();
    // v18.4.10: a save its picked tables will refuse goes straight to doSave,
    // which refuses it in its own order. The kitchen question used to come
    // first, answered for a save that could not go through.
    if(pickedRefusal(withClearedSeats(liveBookings),f,editId,tableBlocks,swapAffected,nowMins,today)){setConfirmKitchen(null);return doSave();}
    // v19.3.0 (#2): so does one with a question of its own (`clashAsk`): its answer can
    // change the time and the size the kitchen is asked about, and comes back here.
    if(bothAsk()){setConfirmKitchen(null);return doSave();}
    // v18.6.0 (#17): whether to ask is `kitchenAsk` (lib/booking-save.js).
    const kitchenOrig=editId?bookings.find(function(b){return b.id===editId;}):null;
    if(kitchenAsk(f,kitchenOrig,bookings,editId)&&!confirmKitchen&&!planRefused()){
      setConfirmKitchen("form");return;
    }
    setConfirmKitchen(null);doSave();
  }
  // v19.3.0 (#2): what Save has to ask first, of the draft it would work on, or null.
  // Nothing about a booking that has gone, which is refused by name instead.
  function bothAsk(){
    if(!editId||formGone) return null;
    const f=draftForSave(formRef.current,statusOverrideRef.current,formRow,generalSettings.pinnedCountries,generalSettings.phonePrefix).draft;
    return clashAsk(BOOKING_MERGE,statusOverrideRef.current?setBeside(formFollow,"status"):formFollow,f,mergeCtx);
  }
  // "Keep theirs" or "Save mine". The answer goes into the form and the save goes on from
  // the effect further down, never from here (`resumeSaveRef`): it is a change of fields
  // like a tapped country code's (`pickPhoneCode`). Asked again first: what was changed
  // once more while the window stood is a question nobody has read yet.
  // The reminder editor raises the same window. Its save takes the answer with it, through
  // the tracked saver, so Settings' Undo has the step.
  function answerBoth(side){
    if(!armSettled()||!bothChanged) return;
    const ofReminder=bothChanged.of==="reminder";
    const now=ofReminder?reminderAsk():bothAsk();
    if(now&&!sameAsk(now,bothChanged)){markArmed();setBothChanged(now);return;}
    const keys=bothChanged.keys;
    if(ofReminder){setBothChanged(null);settingsUndo.save.reminderSave({keys:keys,side:side});return;}
    const next=answerClash(BOOKING_MERGE,formFollow,formRef.current,formBaseline,keys,side);
    // "Save & confirm" set the status beside the form. The answer puts it there, or drops it.
    const pressed=statusOverrideRef.current;
    if(pressed&&keys.indexOf("status")>=0){statusOverrideRef.current=null;if(side==="mine") next.draft=Object.assign({},next.draft,{status:pressed});}
    if(side==="theirs"&&keys.indexOf("tables")>=0) setSwapAffected(null);
    setBothChanged(null);
    setForm(next.draft);setFormBaseline(next.baseline);setFormFollow(next.follow);
    resumeSaveRef.current=true;
  }

  // v18.18.0 commit 15: the ONE door to the Reshuffle confirm. Reshuffle moves
  // every unlocked party of the day, so it asks what a drag, Assign and Unlock
  // ask, at the press and before the confirm opens. Every way in calls this:
  // the button on the Timeline and in the Summary (`VA.onReshuffle`), the
  // "Tables could be reshuffled" notice, and R. It never had a check at all.
  function openReshuffle(){if(refused("bookingAssign",{again:later("openReshuffle")}))return;setConfirmReshuffle(true);}
  // v18.14.0 (H5): undoable, through `saveMove`. Nothing moved means no pill, so
  // the toast still answers the press.
  // v18.17.0 (D): WHAT it writes is `planReshuffle` (lib/manual-assign.js), which
  // reads the day as it stands now: a seated party running over keeps its table.
  // (B): `unlock` is the confirm's second button, "Reshuffle and unlock N": the
  // day's locked, unseated bookings are handed back first. Only the literal true,
  // so Enter on the confirm (`K.forceReshuffle()`) is the plain one.
  // v19.0.0 phase 10: asked again for the reason Seat is: an approval opened the
  // confirm and may have ended under it.
  function forceReshuffle(unlock){if(refused("bookingAssign",{again:later("forceReshuffle",unlock===true)}))return;
    const plan=planReshuffle({viewDate:viewDate,tableBlocks:tableBlocks,today:today,nowMins:nowMins,unlock:unlock===true,bookings:bookings,user:getUser()});
    // /code-review: "Reshuffle and unlock" is refused when taking the locks off
    // would leave a party without a table. The plain Reshuffle never is.
    if(plan.refuse){flashRefusal(plan.refuse);return;}
    saveMove(plan.transform,null,"reshuffle",plan.done,function(){flash("unmoved");});}
  // v18.5.1 (#17): the Overlap banner's Reassign. WHICH tables, and the four
  // refusals, are `planReassign` (lib/manual-assign.js).
  // v18.17.0 (K): a refusal is the refusal toast. It went to `setError`, the
  // booking form's error line, and Reassign is pressed on the Overlap banner with
  // no form open, so "No alternative tables available" showed nowhere and the
  // button read as broken (measured on DEV, 18.16.0).
  // (/code-review, Patryk 2026-11-14): it asks `bookingAssign`, as the drop,
  // Assign and Unlock do. It never had: an account that could not drag or
  // unlock a booking could move it from the Overlap banner, and since (C) a
  // locked one too.
  function reassignBooking(id){if(refused("bookingAssign",Object.assign({again:later("reassignBooking",id)},askAbout(id))))return;
    const plan=planReassign({id:id,bookings:bookings,liveBookings:liveBookings,tableBlocks:tableBlocks,getUser:getUser});
    if(plan.refuse){flashRefusal(plan.refuse);return;}
    const ok=saveBookings(plan.transform,false,goneReport(id,plan.transform));
    if(ok) flash();
  }
  // ── Timeline drag & drop ───────────────────────────────────────────────────
  // The move / swap / displace rules are in lib/drop-plan.js since v18.4.5.
  // ── v18.0.0 phase 3: the capability gate, at the ACTION ─────────────────────
  // Returns TRUE when the action must not proceed, and says so on screen. It
  // guards the action rather than each control, so the button, the keyboard
  // shortcut, the quick-status popup and a drag are covered by one line — which
  // is the four-surfaces lesson this file already records for `seated`.
  //
  // EVERY capability in `GATED_CAPS` is worth guarding, and that list is now
  // all eighteen. It used to be the complement of the staff floor — `staff` was
  // a floor and extras only ADDED, so every account held the staff set by
  // construction and a gate on `bookingStatus` could never fire. **Denies
  // removed the floor**, so it can; the gate is twenty lines below.
  //
  // It REFUSES rather than doing nothing. A control that silently no-ops reads
  // as broken, which is the v17.16.12 lesson about `seated` after close.
  // /code-review (session 7): the refusal toast on its own — `refused` is one
  // caller, and ⇧D under Automatic dark mode (onToggleDark) is the other.
  // v18.4.5: the toast is drawn in RefusalToast's fixed layer above every modal,
  // so the message carries the box it is drawn in — StatusToasts' layer, read
  // here, when the refusal is raised (lib/toast-box.js). The timer turns `show`
  // off and KEEPS the text and the box, so the pill fades out where it was.
  // v19.0.0: over a phone's sheet it is at the bottom of the screen instead (`low`).
  function flashRefusal(text){flashPerm({text:text});}
  function flashPerm(msg){
    clearRefusal();
    const el=toastAnchorRef.current;
    setPermMsg(Object.assign({show:true,low:sheetUp()},msg,toastBox(el?el.getBoundingClientRect():null,pageW(window))));
    restart(permMsgTimer,function(){setPermMsg(function(m){return m?Object.assign({},m,{show:false}):m;});},readingMs(msg.text));
  }
  // v19.0.0 phase 10: on a PIN device a refusal can become a question, when
  // somebody else on it holds the right: the approval dialog opens, they type
  // their PIN, and `again` runs (lib/approval.js says what it covers and when it
  // ends). `how`, all optional: {again, also, must} as `askOf` reads them
  // (without `again` a refusal is only said), and what it is about, for the
  // dialog (`about`) and the approver's log entry (`detail`, `booking`). `gone`: asked
  // when the PIN has been typed, "" or why there is nothing left to do (`approved`,
  // which asks it of `booking` by itself). `own`: rights the PERSON needs as well as
  // `cap` (the approver's are `must`), with `why`, said before the refusal when one of
  // those is all they lack.
  // → false · true (refused and said) · "asked" (nothing to say: the dialog is
  // open and nothing has been refused yet, or this is the second tap of the press
  // an approval has just let through).
  function refused(cap,how){
    const h=how||{};
    const lacks=[cap].concat(h.own||[]).filter(function(c){return !can(c);});
    if(!lacks.length) return false;
    if([cap].concat(h.must||[]).every(function(c){return approvalCovers(c);})) return false;
    if(justSpent(cap)) return "asked";
    const ask=h.again?askOf({cap:cap,also:h.also,must:h.must,can:can,pinOn:pinOn,online:pinOnline,people:pinState().vault.people,roles:roles,uid:uid,now:Date.now()}):null;
    if(ask&&ask.need){setApproveAsk(Object.assign({},h,{cap:cap},ask));return "asked";}
    flashRefusal((lacks.indexOf(cap)<0&&h.why?h.why+" ":"")+"You don't have permission to "+needText(lacks)+"."+(ask?" Approvals need a connection.":""));
    return true;
  }
  // What an approval is about, when it is one booking: the guest, the day and the
  // time on the dialog. The log entry carries no guest's name (Patryk): a
  // {b:<id>} token, which the log shows as the booking's name, and the day and
  // time, so a deleted booking's line still says which it was.
  function askAbout(id){
    const b=bookings.find(function(x){return x.id===id;});
    if(!b) return {};
    const at=b.scheduledTime||b.time||"";
    return {booking:id,detail:bookingToken(id)+" · "+b.date+" "+at,about:b.name+" · "+formatDay(b.date)+" "+at};
  }
  // An action to run LATER, as the app is then (`actionsRef`): it closes over
  // fresh state and never over the tap's. `laterOn` is for one that takes a
  // booking: the row as it is then, and nothing when it has gone.
  function later(name,...args){return function(){return actionsRef.current[name](...args);};}
  function laterOn(id,act){return function(){const A=actionsRef.current;const now=A.bookings.find(function(b){return b.id===id;});if(now) act(A,now);};}
  // The dialog's answer, a right PIN typed by `by` ({name, log, via}): the approval is
  // in force and the refused action carries on. The pill is raised BEFORE it, so
  // anything the action itself says replaces it (a table that is blocked); it
  // shows only while the approval holds under something open (RefusalToast).
  // v19.0.0 /code-review: the PIN takes seconds, and what it was asked about can have
  // gone by the end of them. Then there is no action left to approve: nothing is
  // granted or logged, and that is said. (The table picker's Save threw, and any other
  // left an approval in force that nothing had used.)
  function approved(by){
    const ask=approveAsk;
    if(!ask) return;
    const gone=(ask.booking&&!bookings.some(function(b){return b.id===ask.booking;})?DELETED_NOW:"")||(ask.gone?ask.gone():"");
    if(gone){setApproveAsk(null);flashRefusal(gone);return;}
    by.log();
    grantApproval(ask,by,modalStack.map(function(e){return e.id;}).filter(function(id){return id!=="approve";}));
    setApproveAsk(null);
    flashPerm({text:approvalText(by.name,ask.lacks),good:true});
    ask.again();
  }
  function flashDragMsg(text,good){clearRefusal();setDragMsg({text:text,good:!!good});restart(dragMsgTimer,function(){setDragMsg(null);},readingMs(text));}
  // v18.14.0 (H5): a drop, the picker's Save and Reshuffle can each move several
  // parties, and none of them could be taken back. Arming the Undo is the one
  // thing they share, so it lives here.
  //   It is armed when the write LANDS, not when it is dispatched: a refused
  // write must not offer an Undo, and a held one replays on a fresh `prev`
  // (`withUndoDelta`, which is why the delta is not taken here).
  //   The pill carries the action's sentence, so nothing is flashed at the
  // dispatch: a toast that became the pill a tenth of a second later is a flicker.
  // `quiet` is the feedback for a write that moved nobody.
  //   A landing later than the pill would have lasted offers nothing. It would
  // restore snapshots taken before whatever has happened since, and it would
  // appear long after anyone was looking.
  // v18.14.2: a `plan` with a `lead` has its sentence finished here, from what the
  // write moved (`landedSentence`), where a whole-day re-seat can be seen.
  // v18.16.0: a time drag whose guest came through WhatsApp drafts the new time
  // in their chat, here, where the write is known to have landed, and the pill
  // says so (" · reply drafted", or that the guest's window is closed). A landing
  // too late for the pill still drafts, and says it in the toast slot instead.
  function draftMoved(id,slot){return slot?movedReplyWords(wa.draftMovedReply(id,slot)):null;}
  // v18.17.0 (/code-review): a plan may bring its own question for a REPLAY
  // (`planUnlock`: the booking was seated, or the day filled, on another device
  // while the write was held). Asked after "the booking has gone", whose report
  // it takes the place of in `saveMove`.
  function planReplay(id,plan){
    if(!plan||!plan.replayRefusal) return {};
    const gone=id==null?null:goneRefusal(id,bookings);
    return {replayRefusal:function(prev){return (gone&&gone(prev))||plan.replayRefusal(prev);}};
  }
  function saveMove(transform,id,kind,sentence,quiet,plan){
    clearRefusal();   // at the press: one raised before the write lands answers a later one
    const move=withUndoDelta(transform,undoDelta);
    const ok=saveBookings(move.transform,false,Object.assign(id==null?{}:goneReport(id,transform),plan&&plan.retime?{after:{moved:true}}:null,{onLanded:function(){
      const delta=move.delta();
      if(!delta.length){if(quiet)quiet();return;}
      const own=delta.find(function(s){return s.id===id;})||{};
      const said=plan&&plan.retime?draftMoved(id,movedSlot(own.before,own.after)):null;
      if(move.age()<=(generalSettings.undoSecs||10)*1000) armUndo(delta,id,kind,false,landedSentence(plan,sentence,delta,id)+(said?" · "+said.pill:""));
      else if(said) flashDragMsg(said.toast,said.good);
    }},planReplay(id,plan)));
    // v19.3.0 (#1): the pill waits for the landing, so with no connection a move said nothing.
    if(ok&&!isOnline&&move.delta().length) flash("saved");
    return ok;
  }
  // v18.4.5 (#17): WHAT a drop does is `planDrop` (lib/drop-plan.js), which
  // returns its conclusion. App keeps the gate and the two side effects.
  function dropCtx(id,targetId){return {id:id,targetId:targetId,liveBookings:liveBookings,bookings:bookings,viewDate:viewDate,nowMins:nowMins,today:today,tableBlocks:tableBlocks,autoOptimizer:autoOptimizer,user:getUser()};}
  function dropOnTable(id,targetId){if(refused("bookingAssign",Object.assign({again:later("dropOnTable",id,targetId)},askAbout(id))))return;
    const plan=planDrop(dropCtx(id,targetId));
    if(!plan) return;
    if(plan.refuse){flashDragMsg(plan.refuse);return;}
    saveMove(plan.transform,id,"move",plan.done,function(){flashDragMsg(plan.done,true);},plan);
  }
  // v18.14.0 (H5): what the row under a dragged block says. TimelineView asks once
  // per row, through a `VA` wrapper, so this reads the list as it stands then.
  function previewDrop(id,targetId){
    if(!can("bookingAssign")&&!approvalCovers("bookingAssign")) return null;
    return dropPreview(dropCtx(id,targetId));
  }
  // v18.14.0 (correction 17, Patryk): the real plan, for a row the finger has settled on.
  function checkDrop(id,targetId){
    if(!can("bookingAssign")&&!approvalCovers("bookingAssign")) return null;
    return dropCheck(dropCtx(id,targetId));
  }
  // v18.16.0: the same block dragged SIDEWAYS, to a new time. `planRetime` is the
  // drop's plan with a time in it (lib/drop-plan.js): the booking keeps its tables,
  // and anyone in the way at the new time is moved as a drop moves them, or the
  // drag is refused. It asks `bookingEdit`, not `bookingAssign`: a new time is an
  // edit of the booking, which is what the form asks for the same change. Through
  // `saveMove`, so its Undo is armed on landing and restores the time and every
  // party the write moved; nothing here is new undo code (`time` and
  // `scheduledTime` are both `undo: true` rows).
  function retimeBooking(id,time){if(refused("bookingEdit",Object.assign({again:later("retimeBooking",id,time)},askAbout(id))))return;
    const plan=planRetime(Object.assign(dropCtx(id,null),{time:time}));
    if(!plan) return;
    if(plan.refuse){flashDragMsg(plan.refuse);return;}
    saveMove(plan.transform,id,"move",plan.done,function(){flashDragMsg(plan.done,true);},plan);
  }
  // v18.17.0 (A): the lock a drag, an Assign or a walk-in leaves can be taken
  // off, from the status card. WHAT it writes is `planUnlock`
  // (lib/manual-assign.js); this keeps the gate and the write. It is a move, so it
  // asks `bookingAssign` and goes through `saveMove`: undoable, and the pill says
  // who else the optimiser moved once the booking was its to place again.
  function unlockBooking(id){if(refused("bookingAssign",Object.assign({again:later("unlockBooking",id)},askAbout(id))))return;
    const plan=planUnlock({id:id,bookings:bookings,tableBlocks:tableBlocks,autoOptimizer:autoOptimizer,user:getUser()});
    if(plan.refuse){flashDragMsg(plan.refuse);return;}
    saveMove(plan.transform,id,"move",plan.done,function(){flashDragMsg(plan.done,true);},plan);
  }
  function previewRetime(id,time){
    if(!can("bookingEdit")&&!approvalCovers("bookingEdit")) return null;
    return retimePreview(Object.assign(dropCtx(id,null),{time:time}));
  }
  function checkRetime(id,time){
    if(!can("bookingEdit")&&!approvalCovers("bookingEdit")) return null;
    return retimeCheck(Object.assign(dropCtx(id,null),{time:time}));
  }
  // The confirm dialog's ONE door. `delBooking` below is the guarantee; this is
  // so a staff member is refused at the point of intent rather than after
  // reading a "this cannot be undone" dialog and tapping Delete.
  function requestDelete(id){if(deleteRefused(id,"requestDelete")) return;setConfirmDel(id);}
  // v19.0.0 phase 10: both doors ask the same. An approver also holds standing
  // bookings for a standing booking's week (Patryk): the day is marked skipped on
  // its rule in the same breath, or the generator would put the booking back, and
  // both writes go over the approver's connection.
  // And so does the person, for a week the generator would make again without
  // that mark (Patryk, 2026-11-29): the database refuses their mark, so the
  // booking came back. `own` is what the person needs beside the right asked.
  function deleteRefused(id,door){
    const b=bookings.find(function(x){return x.id===id;});
    return refused("bookingDelete",Object.assign({again:later(door,id),must:b&&b.recurringId&&b.recurringDate?["recurringManage"]:[],own:weekReturns(b)?["recurringManage"]:[],why:"This is one week of a standing booking."},askAbout(id)));
  }
  function weekReturns(b){return weekComesBack(recurring.rules,b,bookings,today);}
  // v18.5.1 (#17): the money question, the rule and date to park and the write
  // are `planDelete` (lib/delete-undo.js). App keeps the gate and the effects.
  function delBooking(id){if(deleteRefused(id,"delBooking")) return false;
    const plan=planDelete({id:id,bookings:bookings,viewDate:viewDate,tableBlocks:tableBlocks,autoOptimizer:autoOptimizer,redeemAsked:redeemAskedRef.current,vouchersOn:vouchersOn,vouchersByCode:vouchersByCode});
    if(plan.voucherBack){
      setConfirmDel(null);
      setVoucherBack(plan.voucherBack);
      return false;
    }
    // The skipDate goes BEFORE the delete and is not gated on its `ok`
    // (`planDelete` has why). Refused, the delete stops, with a non-silent
    // warning so the tap isn't a mystery no-op.
    // v19.0.0 phase 10: an approved delete goes over the approver's connection,
    // because the rules ask the right of the account that writes
    // (lib/approval.js), and its skip date with it, first, as here.
    // A mark nobody here may write is left out: the week it is for does not come
    // back (or `deleteRefused` had stopped), and the write would only be refused.
    const marks=can("recurringManage");
    const via=can("bookingDelete")&&(marks||!weekReturns(bookings.find(function(x){return x.id===id;})))?null:approvalVia("bookingDelete");
    if(plan.skip&&(via||marks)){
      const okSkip=addSkipDate(plan.skip.ruleId,plan.skip.date,true,via||undefined);
      if(!okSkip){setWriteWarning("Still syncing standing bookings — try deleting again in a moment.");setConfirmDel(null);return false;}
    }
    const postDel=plan.transform(bookings);
    // v18.17.0 (I): "Tables re-optimised." only when the pass moved somebody else.
    let pill=null;
    function done(moved,delta){flash(moved?null:"saved");pill=armUndo(delta,id,"delete",false);}
    // Phase 10: an approved delete has no copy on this connection, so its Undo
    // waits for the landing, as a move's does: armed at the dispatch, a tap in
    // between would put a booking back that the delete then removes. The delta is
    // the one its transform made (`withUndoDelta`), and a landing later than the
    // pill would have lasted offers nothing.
    const move=via?withUndoDelta(plan.transform,undoDelta):null;
    const ok=move?saveBookings(move.transform,false,deleteReport(id,{via:via,onLanded:function(){
      if(move.age()<=(generalSettings.undoSecs||10)*1000) done(movedOthers(move.delta().map(function(s){return s.before;}),move.post(),[id]),move.delta());
    }})):saveBookings(plan.transform,false,deleteReport(id,{skip:marks&&plan.skip?plan.skip:null,onDiscarded:function(){withdrawUndo(pill);}}));setConfirmDel(null);
    // v17.10.0: Delete is now reachable from INSIDE the edit form, so the form
    // has to go with the booking — otherwise you are left editing a record that
    // no longer exists. Deliberately the raw setter, not requestCloseForm: the
    // unsaved-changes guard exists to stop you losing edits by accident, and
    // confirming a delete is not an accident. It also covers the pre-existing
    // edge where the LIST's Delete removes the booking the form happens to be
    // open on. Gated on the id so deleting a different booking leaves the form
    // alone. formDirty is `showForm && …`, so this disarms beforeunload too.
    if(editId===id) setShowForm(false);
    // v17.4.0: deletes are undoable too (general undo). The recurring skipDate
    // added above deliberately STAYS on undo — the restored occurrence keeps
    // its deterministic id, so the generator never duplicates it, and the
    // skipDate just stops a REGENERATION it no longer needs to do.
    if(ok&&!via) done(movedOthers(bookings,postDel,[id]),undoDelta(bookings,postDel));
    // v18.0.0 session 8 (C6): returned so `settleVoucherBack` can keep
    // `settleVoucher`'s ordering — the booking write first, the money only if
    // it landed.
    return ok;}

  // ── v17.12.0: is ANY modal open? ───────────────────────────────────────────
  // One derivation, in the component that owns all seventeen pieces of state.
  // It existed before as a 17-term expression written out TWICE inside
  // useKeyboardShortcuts, and `inert` would have made a third copy — three
  // hand-maintained lists that a new modal has to be added to, with nothing to
  // catch the omission except the bug it causes.
  //
  // Deliberately coerced to a real boolean: half these states hold an object or
  // an id, and `inert` is a boolean DOM attribute — React renders `inert={0}`
  // and `inert={null}` differently from `inert={false}`.
  //
  // v17.12.0 brought this derivation forward from the modal-stack work rather
  // than adding an eighteenth term to an expression written out twice.
  // **v17.14.0 finishes it**: the seventeen-term expression is
  // `modalStack.length > 0`, and every reader was already pointed here.
  //
  // The term it had been missing all along is `showWaitlist`, which is exactly
  // the point — a hand-written list of every open surface is a list that will
  // be one short, and nothing about being one short is visible.
  //
  // `topModalId` is the other half: the visually topmost open surface, from the
  // declared z-order rather than from a hand-ordered chain. It replaces the
  // `topLayer` expression that used to gate the form's letter shortcuts (a
  // ten-term list that omitted the discard confirm, so A/P/B/H fired behind it).
  //
  // MUST stay above the useKeyboardShortcuts call below: the ctx object is
  // built mid-render, and a `const` read before its declaration is a TDZ
  // ReferenceError that blanks the whole app with a generic message. That has
  // happened twice in this codebase (v17.5.0's `activeView`, v17.11.0's
  // `isViewToday`), and neither lint nor `npm run build` catches it.
  // v18.6.0: the "refresh this device" card (the schema gate) is not in the
  // stack, because nothing closes it; it makes the page behind inert and
  // silences the single-letter shortcuts like any modal.
  // v19.0.0 phase 4: the lock screen likewise (`locked`, App's cover). It is
  // App's, over this whole component, and makes the page inert and the
  // shortcuts silent like any modal; the keys themselves never get here while
  // it is up (lib/lock-keys.js).
  const anyModal=modalStack.length>0||schemaBlocked||!!locked;
  const topModalId=topModal(modalStack);
  // v18.14.0 (correction 20): a confirm counts as armed from the moment it is on top.
  useEffect(function(){if(CONFIRM_MODALS.includes(topModalId))markArmed();},[topModalId]);
  // v19.0.0 phase 10: an approval ends with the surface it opened
  // (lib/approval.js). A LAYOUT effect, so one that is over never paints. Not
  // while the approval dialog itself is up: nothing under it has closed by that.
  useLayoutEffect(function(){
    const ids=modalStack.map(function(e){return e.id;});
    if(ids.indexOf("approve")<0) noteSurfaces(ids);
  },[modalStack]);
  useEffect(function(){return endApproval;},[]);

  // v17.3.3: the global keyboard shortcuts (precedence rules, every key) and
  // the v17.3.1 neutral-space List-deselect mousedown listener were extracted
  // VERBATIM into hooks/useKeyboardShortcuts.js. This object is the hook's
  // latest-values context, refreshed every render (the original kbRef pattern —
  // the hook mounts its window listeners once and reads this through a ref).
  // Adding a shortcut = add the state/handler HERE and use it in the hook.
  useKeyboardShortcuts({
    anyModal:anyModal,
    // v17.14.0: the modal stack. `modalOpen` is {id: payload} for what is open;
    // `topModalId` is the visually topmost, from the declared z-order. Escape
    // acts on `topModalId` and Enter walks MODAL_ENTER_ORDER — both used to be
    // hand-written chains here, kept in step with the mount sites by nothing.
    modalOpen:modalOpen,
    topModalId:topModalId,
    // v17.5.0: in a split, every view-sensitive shortcut (S/C status, ↑/↓ list
    // nav, the neutral-space and Esc list-deselect, the zoom keys) must act on
    // the FOCUSED pane, not on the stale single-view `view`. Passing activeView
    // here means the whole hook is split-aware without touching each branch.
    view:activeView,setView:setView,goView:pickView,
    full:full,toggleFull:toggleFull,
    // v19.3.2: G, J, H, ⇧P, U, V, ⇧V and K.
    notesOpen:notesOpen,setNotesOpen:setNotesOpen,
    openSpecialDay:openSpecialDay,openPrint:openPrint,
    // Only while it can be READ: another message stands in its place, or the app is
    // catching up with the server, which the slot also says before it (StatusToasts).
    undoShown:!!undoInfo&&!undoCovered&&!resyncing&&loadRetry!=="asking",undoLastAction:undoLastAction,
    split:split,canSplit:splitEnabled&&!isMobile,swapSides:swapSides,exitSplit:exitSplit,
    setBlockTarget:setBlockTarget,
    viewDate:viewDate,
    timelineZoom:timelineZoom,setTimelineZoom:setTimelineZoomManual,tlFollowZoom:tlSettings.followZoom,tlMaxZoom:tlSettings.maxZoom,
    followNow:followNow,setFollowNow:setFollowNow,
    autoOptimizer:autoOptimizer,setAutoOptimizer:setAutoOptimizer,
    editId:editId,form:form,setForm:setForm,setSwapAffected:setSwapAffected,
    setShowHistory:setShowHistory,
    setShowSettings:setShowSettings,
    setShowSearch:setShowSearch, // v16.3.0: "/" opens global search
    // v14 p7: settingsTab for ←/→ tab-cycle shortcut inside Settings modal.
    settingsTab:settingsTab,setSettingsTab:setSettingsTab,
    // v18.0.0 phase 3: the ←/→ cycle runs over visibleTabs(can), not the raw
    // list — a cycle over the unfiltered one would step onto the Admin tab the
    // render side refuses to show. `setRolesFor` is escapeAction's target for
    // the capability grid.
    can:can,hasModule:hasModule,setRolesFor:setRolesFor,setActivityOpen:setActivityOpen,requestDelete:requestDelete,
    // v14 p7: reminder editor state for Esc/Enter handling.
    reminderEditor:reminderEditor,
    saveReminderFromEditor:settingsUndo.save.reminderSave,
    // v14 p7 fix: reminder-delete confirm state.
    confirmReminderDel:confirmReminderDel,setConfirmReminderDel:setConfirmReminderDel,
    doDeleteReminder:doDeleteReminder,
    setManualTarget:setManualTarget,
    showPrefPicker:showPrefPicker,setShowPrefPicker:setShowPrefPicker,
    confirmDel:confirmDel,setConfirmDel:setConfirmDel,
    setConfirmReshuffle:setConfirmReshuffle,openReshuffle:openReshuffle,
    setConfirmCancel:setConfirmCancel,
    confirmKitchen:confirmKitchen,setConfirmKitchen:setConfirmKitchen,
    setBothChanged:setBothChanged,
    setVoucherAsk:setVoucherAsk,
    setVoucherBack:setVoucherBack,
    setSeatNote:setSeatNote,
    setSeatClash:setSeatClash,
    setVoucherCarry:setVoucherCarry,
    bookings:bookings,
    // v14.4.0: List-view selection + the handlers its A/E/S/C/Delete shortcuts call.
    listDay:listDaySorted,selectedListId:selectedListId,setSelectedListId:setSelectedListId,
    // v17.16.12: the S shortcut is the fourth surface that offers `seated`, so
    // it needs the same two values the other three read seatingClosed with.
    today:today,nowMins:nowMins,
    bumpListFocus:bumpListFocus, // v17.3.1: ↑/↓ scrolls the focused card into view
    openEdit:openEdit,updateStatus:updateStatus,
    // v14.4.0: N → new reminder while the Settings Reminders tab is open.
    openNewReminder:openNewReminder,
    openNew:openNew,openNewAfter:openNewAfter,openWalkin:openWalkin,
    // v14.6.0: Summary panel toggle (the g shortcut).
    setSummaryOpen:setSummaryOpen,
    setShowWeek:setShowWeek,
    setPrintAsk:setPrintAsk,
    // WhatsApp sandbox: the I shortcut's opener, and the four setters
    // `escapeAction` names.
    setShowInbox:setShowInbox,closeInbox:closeInbox,
    setConfirmArchive:setConfirmArchive,setConfirmDeleteConv:setConfirmDeleteConv,setWaPhoto:setWaPhoto,
    setShowSim:setShowSim,
    // v17.14.0 (/code-review): the waitlist panel's Escape close. It is here and
    // not merely in `escapeAction` because the OLD chain had no waitlist branch,
    // so this setter had never been needed in the ctx — adding the `case` without
    // adding the key made Esc on that panel throw `K.setShowWaitlist is not a
    // function`, i.e. shipped the exact defect the stack was written to remove.
    // A `case` in escapeAction is only half a wiring; the other half is here.
    setShowWaitlist:setShowWaitlist,
    save:save,doSave:doSave,saveWalkin:saveWalkin,doSaveWalkin:doSaveWalkin,
    forceReshuffle:forceReshuffle,delBooking:delBooking,bookAgain:bookAgain,
    // v15.8.0 cont.4: keyboard nav routes through the same slide path as the buttons.
    goToDate:goToDate,bumpSlide:bumpSlide,
    // v16.2.0: Shift+D theme toggle.
    onToggleDark:onToggleDark,
    // v17.1.0: Shift +/− app-width nudge (global, like Shift+D).
    onSetAppWidth:onSetAppWidth,appWidth:appWidth,
    // v17.5.0: the unsaved-changes guard. Esc must route the three drafting
    // surfaces through requestClose* (it calls the setters directly, so it
    // would otherwise be a silent back door past the guard), and the discard
    // confirm needs its own Esc (dismiss) / Enter (discard) branches.
    // v17.5.0 correction: Esc closes the split-setup popup (it has no Cancel).
    setSplitMenuFor:setSplitMenuFor,
    setConfirmDiscard:setConfirmDiscard,setConfirmLogout:setConfirmLogout,
    setApproveAsk:setApproveAsk, // v19.0.0 phase 10: Escape is the approval dialog's Cancel
    requestCloseForm:requestCloseForm,requestCloseWalkin:requestCloseWalkin,requestCloseManual:requestCloseManual,
    // v17.8.0: the three surfaces added to the guard — same reason as above.
    requestCloseReminderEditor:requestCloseReminderEditor,requestCloseBlock:requestCloseBlock,requestCloseSettings:requestCloseSettings,
    // v18.10.0: the special-day editor, the seventh drafting surface.
    requestCloseSpecialDay:requestCloseSpecialDay
  });

  // v18.5.0 (#17): the two money questions a status change can raise are
  // `voucherDue` / `voucherHeld` / `voucherReturnDue` (lib/vouchers.js), which
  // hold the reasoning. These are their old names, closed over this render's
  // state, for the form's save and the two settle functions. (v18.5.1: the
  // delete asks `voucherHeld` inside `planDelete`, lib/delete-undo.js.)
  function voucherSrc(){return {bookings:bookings,vouchersByCode:vouchersByCode,vouchersOn:vouchersOn,now:Date.now()};}
  function voucherToAsk(id,status){return voucherDue(voucherSrc(),id,status);}
  function voucherToRestore(id,status){return voucherReturnDue(voucherSrc(),id,status);}
  // Re-enter the action the modal interrupted, with the question marked asked.
  // ONE ref covers both prompts, deliberately: a status change is either INTO
  // `completed` or OUT of it, so the two can never both be pending, and a second
  // ref would be a second thing to keep in step.
  function withRedeemAsked(fn,money){
    redeemAskedRef.current=true;moneyRef.current=money||null;
    try{ return fn(); } finally { redeemAskedRef.current=false;moneyRef.current=null; }
  }
  // v19.3.1: a booking write can go out late and be refused, so its voucher's money hears how
  // it ended. `after` carries it past a page that closes first (`followBooking`).
  function withMoney(report,statusOf){
    const money=moneyRef.current;
    if(!money) return report;
    return Object.assign({},report,{after:Object.assign({},report.after,{money:money}),
      onLanded:function(){if(report.onLanded) report.onLanded();settleMoney(money,true,statusOf());},
      onDiscarded:function(){if(report.onDiscarded) report.onDiscarded();settleMoney(money,false,null);}});
  }
  // In a microtask: what an earlier page left is sent in one go, the booking before its voucher.
  function settleMoney(money,landed,status){
    const end=moneyAfter(money,landed,status);
    if(!end) return;
    queueMicrotask(function(){
      const back=putBackVoucher(money.code,money.id);
      if(back&&end.say) setWriteWarning(function(was){return withWarning(was,[putBackText(back,money.code,generalSettings.currency)]);});
    });
  }
  // ── v18.0.0 session 8 (C3): the seat-clash prompt ───────────────────────────
  // Same three moves as the voucher prompts: a snapshot goes into the modal
  // (`seatClashSnap`, lib/status-change.js), a ref marks the question asked,
  // and the interrupted action is re-entered by the answer rather than
  // duplicated inside it.
  function withSeatAsked(fn){
    seatAskedRef.current=true;
    try{ return fn(); } finally { seatAskedRef.current=false; clearedSeatsRef.current=null; }
  }
  // ── v18.0.0 session 10 (/code-review): the parties just cleared ──────────
  // `seatAfterClearing` dispatches the completion and re-enters the seat in
  // the SAME handler, so React has not re-rendered: `saveBookings` computes
  // from its own mirror and the WRITE is therefore correct, while every
  // SYNCHRONOUS read below it — `bookings`, `liveBookings` — is still this
  // render's snapshot, in which the cleared party is still seated on the
  // table being taken.
  //
  // Measured live in DEV with a control: seating a 21:00 booking from the
  // form after "Complete them & seat" stored 21:00, while an identical save
  // on a free table one minute later stored 10:23 — `applySeatedShift`
  // declines when a live booking shares the table, so the party's arrival
  // time was simply not recorded on the one path that exists for "the table
  // has just been freed". The same stale list feeds the manual-table guard
  // and the pinned locked-clash refusal, which would refuse the seat by
  // naming a party the user has just completed.
  //
  // So the completion is applied to the READS as well, from one place. It is
  // the same `completedSeatedPatch` the write uses, so the two cannot
  // disagree, and it is identity-preserving when there is nothing to apply —
  // which is every save that did not come through that prompt.
  const clearedSeatsRef=useRef(null);
  function withClearedSeats(list){
    const c=clearedSeatsRef.current;
    if(!c||!c.ids.length) return list;
    return list.map(function(b){
      if(c.ids.indexOf(b.id)<0||b.status!=="seated") return b;
      return Object.assign({},b,completedSeatedPatch(b,c.today,c.nowM));
    });
  }
  // `doSave` returns nothing, so "did the save land" is read off `saveGuardRef`
  // — the v18.0.0 /code-review finding, and the same reading `settleVoucher`
  // makes two functions up.
  function resumeSeat(ask){
    return withSeatAsked(function(){
      if(ask.from!=="form") return updateStatus(ask.id,ask.status);
      doSave();
      return !mayDispatch(saveGuardRef.current);
    });
  }
  function seatAnyway(){
    const ask=seatClash;
    if(!ask) return;
    setSeatClash(null);
    resumeSeat(ask);
  }
  function seatAfterClearing(){
    const ask=seatClash;
    if(!ask) return;
    setSeatClash(null);                        // dismissed before the permission test, per settleVoucher
    clearAndSeat(ask);
  }
  function clearAndSeat(ask){
    if(refused("bookingStatus",Object.assign({again:later("clearAndSeat",ask)},askAbout(ask.id)))) return;
    const ids=(ask.others||[]).map(function(o){return o.id;});
    const user=getUser();
    const nowM=nowMins;
    // One write for the parties leaving (`completeCleared`, lib/status-change.js),
    // then the seat. Both are function-form, and `saveBookings` computes from the
    // `bookingsRef` mirror it updates as it dispatches, so the second sees the
    // first — they compose without waiting for a render.
    saveBookings(completeCleared({ids:ids,today:today,nowM:nowM,user:user}));
    // v18.0.0 session 10 (/code-review): and the same completion, applied to
    // the SYNCHRONOUS reads the seat is about to make. The write above is
    // correct without this — `saveBookings` computes from its own mirror —
    // but `doSave` reads this render's state, and React has not re-rendered
    // inside this handler. See `withClearedSeats` for what was measured.
    clearedSeatsRef.current={ids:ids,today:today,nowM:nowM};
    resumeSeat(ask);
  }
  // v18.5.0 (#17): WHAT a status tap does is `planStatus` (lib/status-change.js),
  // which returns its conclusion in the order this function always asked: the
  // cancel confirm, the two money questions, the seat refusal, the seat clash,
  // then the write. App keeps the gate, the refs and the side effects. This is
  // the one funnel for the popup, the List buttons and the S/C shortcuts.
  function updateStatus(id,status){if(refused("bookingStatus",Object.assign({again:later("updateStatus",id,status)},askAbout(id))))return;
    const plan=planStatus({id:id,status:status,bookings:bookings,viewDate:viewDate,today:today,nowMins:nowMins,now:Date.now(),tableBlocks:tableBlocks,autoOptimizer:autoOptimizer,getUser:getUser,tagList:tagList,redeemAsked:redeemAskedRef.current,seatAsked:seatAskedRef.current,vouchersOn:vouchersOn,vouchersByCode:vouchersByCode});
    if(plan.confirmCancel){setConfirmCancel(id);return;}
    if(plan.voucherAsk){setVoucherAsk(plan.voucherAsk);return false;}
    if(plan.voucherBack){setVoucherBack(plan.voucherBack);return false;}
    if(plan.refuse){flashRefusal(plan.refuse);return false;}
    if(plan.seatClash){setSeatClash(plan.seatClash);return false;}
    const ok=saveBookings(plan.transform,false,statusReport(id,status));
    if(ok&&plan.flashes) flash(plan.flashKind);
    // Not gated on `ok`: a write held by the stale gate still shows the seat.
    if(plan.seatNote) setSeatNote(plan.seatNote);
    // v18.0.0: returned so the redeem path can gate the voucher write on the
    // BOOKING write having actually dispatched — see `settleVoucher`.
    return ok;
  }
  // v18.0.0: the modal's two answers, and the ORDER is the design.
  //
  // The booking is completed FIRST and the voucher is redeemed only if that
  // write actually dispatched. Both fail states were considered and they are
  // not symmetric:
  //
  //   * booking first — if the voucher write is then refused, the result is a
  //     completed booking carrying a `voucherCode` with no ledger entry. That
  //     is the UNSETTLED state, which this app already defines, already
  //     detects and already surfaces in the notification strip, because the
  //     close-time auto-complete produces it too. Somebody is told.
  //   * voucher first — if the booking write is then refused, the result is a
  //     ledger entry against a booking that is not completed. Nothing in the
  //     app looks for that, so nobody is told.
  //
  // So the order is chosen by which failure lands in a state the app can
  // report, not by which is tidier.
  // v18.6.0 (#17): WHAT the answer decides is lib/voucher-settle.js
  // (`planSettle`, `settleEffects`; the carry is `carryOffer` and
  // `carryTransform`). The order above stays here, with the gates and the writes.
  function settleVoucher(amount){
    const ask=voucherAsk;
    if(!ask) return;
    // /code-review v18.0.0 phase 6: the dialog is dismissed BEFORE the
    // permission test, not after. `refused()` returning first left an account
    // without `voucherRedeem` looking at a prompt whose BOTH buttons only
    // flashed a toast — the gates that raise it (`voucherToAsk` /
    // `voucherToRestore`) carry no permission check, so it opens for anyone.
    // Escape was the only exit and it abandoned the status change silently.
    setVoucherAsk(null);
    settleAsked(ask,amount);
  }
  // The strip's Settle, on a booking completed with its voucher not recorded.
  function openSettle(id){if(refused("voucherRedeem",Object.assign({again:later("openSettle",id)},askAbout(id))))return;setVoucherAsk({id:id,status:"completed",from:"settle"});}
  // v19.0.0 phase 10: each answer's second half takes the question as it was
  // put, because an approval runs it again with the prompt long closed.
  function settleAsked(ask,amount){
    if(refused("voucherRedeem",Object.assign({again:later("settleAsked",ask,amount)},askAbout(ask.id)))) return;
    const plan=planSettle({ask:ask,bookings:bookings});
    if(plan.refuse){flashRefusal(plan.refuse);return;}
    const ok=plan.route==="settle"?true:withRedeemAsked(function(){
      if(plan.route!=="form") return updateStatus(ask.id,ask.status);
      // /code-review v18.0.0: this was `(doSave(),true)`, and `doSave` returns
      // NOTHING — so the form path redeemed the voucher whether or not the
      // booking saved, which is precisely the voucher-first failure the comment
      // above says the ordering exists to prevent. `doSave` re-runs validation
      // on re-entry, and validation is not frozen while the modal is open: the
      // 15s tick grows a seated booking's live duration, so a manual-table save
      // that was valid when the prompt appeared can fail when it is answered.
      //
      // The app already has the answer and it needed reading rather than
      // building: `saveGuardRef` is set to DISPATCHED on the exact two lines
      // that dispatch a save, so the guard IS "did this save land". Reading it
      // leaves `doSave` — the most dangerous function in the app — untouched.
      // An already-DISPATCHED guard also reads true, which is correct: that is
      // the double-tap case, where the booking DID complete, and
      // `redeemVoucher` is idempotent by booking id.
      doSave();
      return !mayDispatch(saveGuardRef.current);
    },amount?moneyOn("charge",ask.id,bookings):null);
    // A refused completion has nothing to redeem and nothing to carry from.
    if(!ok) return;
    const after=settleEffects({ask:ask,amount:amount,bookings:bookings,vouchersByCode:vouchersByCode});
    if(after.redeem) redeemVoucher(after.code,ask.id,amount);
    if(after.carry) setVoucherCarry(after.carry);
  }
  function doVoucherCarry(){
    const c=voucherCarry;
    if(!c) return;
    setVoucherCarry(null);
    carryAsked(c);
  }
  function carryAsked(c){
    if(refused("bookingEdit",Object.assign({again:later("carryAsked",c)},askAbout(c.to)))) return;
    const ok=saveBookings(carryTransform(c,getUser(),histEntry),false,goneReport(c.to));
    if(ok) flash("saved");
  }
  // settleVoucherBack(restore) — the mirror of settleVoucher: the booking write
  // goes first and the money moves only once it has LANDED with the booking no
  // longer completed (v19.3.1, `moneyAfter`). It moved at the dispatch, and a write
  // refused later left a completed visit with its voucher given back.
  function settleVoucherBack(restore){
    const ask=voucherBack;
    if(!ask) return;
    setVoucherBack(null);                      // see settleVoucher on the order
    settleBackAsked(ask,restore);
  }
  function settleBackAsked(ask,restore){
    if(refused("voucherRedeem",Object.assign({again:later("settleBackAsked",ask,restore)},askAbout(ask.id)))) return;
    // v18.0.0 session 8 (C6): the code is read BEFORE the write (`moneyOn`): the
    // DELETE funnel removes the booking, and a lookup afterwards finds nothing.
    withRedeemAsked(function(){
      // FOUR funnels now. `doCancelBooking` is its own door because
      // `updateStatus` hands "cancelled" straight to the confirm and never
      // reaches its own gate; `delBooking` is its own for the same shape — the
      // delete confirm is a door the status gates never see. Each returns the
      // save's `ok` for this caller.
      if(ask.from==="delete") return delBooking(ask.id);
      if(ask.from==="cancel") return doCancelBooking(ask.id,ask.noShow);
      if(ask.from!=="form") return updateStatus(ask.id,ask.status);
      doSave();
    },restore?moneyOn("restore",ask.id,bookings):null);
  }
  // v18.5.0 (#17): the cancel's money question and its write are `planCancel`
  // (lib/status-change.js). This is THE CANCEL FUNNEL: `updateStatus` hands
  // "cancelled" to the confirm and never reaches its own gates.
  function doCancelBooking(id,noShow){
    const plan=planCancel({id:id,noShow:noShow,bookings:bookings,viewDate:viewDate,tableBlocks:tableBlocks,autoOptimizer:autoOptimizer,getUser:getUser,redeemAsked:redeemAskedRef.current,vouchersOn:vouchersOn,vouchersByCode:vouchersByCode});
    // The cancel confirm is dismissed first so only ONE dialog is on screen;
    // `voucherback` outranks `cancel` in MODAL_Z either way, but two stacked
    // confirms about the same tap is not a thing to show anybody.
    if(plan.voucherBack){
      setConfirmCancel(null);
      setVoucherBack(plan.voucherBack);
      return false;
    }
    // v17.4.0: the transform is memoised by `prev`, so the delta computed for
    // undo and the dispatched write share ONE optimizer pass.
    const post=plan.transform(bookings);
    const after={cancelled:id};
    let pill=null;
    const ok=saveBookings(plan.transform,false,statusReport(id,"cancelled",{after:after,onLanded:function(){followBooking(after);},onDiscarded:function(){withdrawUndo(pill);}}));
    setConfirmCancel(null);
    if(ok){
      flash(movedOthers(bookings,post,[id])?null:"saved");   // v18.17.0 (I), as the delete
      pill=armUndo(undoDelta(bookings,post),id,"cancel",!!noShow);
    }
    // Returned for `settleVoucherBack`, which must not move money for a write
    // that was held — the ordering `settleVoucher` established. No other caller
    // reads it, so this is additive.
    return ok;
  }
  // v17.4.0 — GENERAL undo. `armUndo` puts up one pill, a newer action's in place of
  // an older one's, holding what the action changed ({snapshots, primaryId, kind});
  // `undoLastAction` takes it back. Gated on the save `ok`.
  //
  // SCOPE: undo restores the bookings the action changed (`undoDelta`), and only
  // those. That includes any party its bookingsAfterAction pass moved,
  // so the floor goes back as it stood; `planUndo` has the reasoning. The undo
  // pill's `undoNote` says "tables re-optimised" when a reshuffle happened.
  // v17.4.0 /code-review: compare like with like. bookingsAfterAction runs
  // syncLiveDurations, which rewrites `duration`/`customDur` for a SEATED
  // overstayer on today — both are in UNDO_FIELDS, so an overstayer the action
  // never touched would otherwise read as "changed", be swept into the delta,
  // and have its stale (shorter) duration written back on undo. Syncing the
  // PREV side removes that false positive and keeps the delta bounded to what
  // the action actually moved.
  function undoDelta(prev,post){
    return undoSnapshots(syncLiveDurations(prev,today,nowMins),post);
  }
  function armUndo(snapshots,primaryId,kind,noShow,label){
    if(!snapshots||!snapshots.length) return;
    if(!label) clearRefusal();   // armed at its press; a move's (`saveMove`) at its landing
    // v18.0.0 session 9: the note belongs to THIS pill, so it is taken once and
    // cleared. Measured before the fix, on a future-date delete: the pill read
    // "Booking deleted · tables re-optimised · Undo" for ~4s and then
    // "Booking deleted · Undo" for the remaining ~8s, because the note was read
    // live from `reshuffled` — a 3s timer — while the pill runs for `undoSecs`.
    // The edit path is why this is consume-once rather than a shared value: its
    // `flash` is conditional and its `armUndo` is not, so an edit that arms an
    // undo WITHOUT flashing must show no note rather than the previous one's.
    const note=flashNoteRef.current;
    flashNoteRef.current="";
    // v18.14.0 (H5): `label` is a whole sentence (`saveMove`), which leaves a note
    // nothing to add.
    return showUndo({snapshots:snapshots,primaryId:primaryId,kind:kind,noShow:!!noShow,note:label?"":note,label:label||""},(generalSettings.undoSecs||10)*1000);
  }
  // v18.5.1 (#17): WHAT is restored is `planUndo` (lib/delete-undo.js),
  // and never through bookingsAfterAction (src/CLAUDE.md's one exception).
  // v19.3.0 (#21): it can refuse, because something it would put back has been changed
  // since. It is asked of the day on screen before anything is written, and answers again
  // for the list the write found, which can be a frame newer.
  function undoLastAction(){
    const plan=planUndo({info:undoInfo,getUser:getUser,today:today,nowMins:nowMins,clock:function(){const at=new Date();return {today:todayStr(at),nowMins:nowMinutes(at)};}});
    if(!plan) return;
    plan.transform(bookings);
    const ok=!plan.refusal()&&saveBookings(plan.transform,false,plan.report);
    const no=plan.refusal();
    if(no){dropUndo();flashDragMsg(no);return;}
    if(ok){
      dropUndo();
      setViewDate(plan.party().date);
      // v18.16.0: the reply a move drafted in its guest's WhatsApp chat goes
      // with the move, unless somebody has since made it their own. The hook is
      // told what the booking was put back to, because this Undo may be of a
      // note or a table drop made after the move, which leaves the draft alone.
      wa.undoMovedReply(undoInfo.primaryId,plan.party());
    }
  }
  // v18.4.7 (#17): WHAT the picker's Save writes is `planAssign`
  // (lib/manual-assign.js); this keeps the write, the close and the flash.
  function manualAssign(bookingId,tables,locked,affected){
    const plan=planAssign({bookingId:bookingId,tables:tables,locked:locked,affected:affected,bookings:bookings,viewDate:viewDate,tableBlocks:tableBlocks,autoOptimizer:autoOptimizer,user:getUser()});
    saveMove(plan.transform,bookingId,"assign",plan.done,plan.reshuffles?flash:null,plan);
    setManualTarget(null);
  }
  // The picker's Save. v18.4.9: from the booking form the pick goes into the
  // DRAFT, for an edit as for a new booking, and Save writes it. The edit form's
  // picker wrote the stored booking at once while showing the draft's day.
  // v19.0.0 phase 10: named, so an approval can run it again.
  function assignFromPicker(tables,locked,affected){
    if(!manualBooking) return;   // its booking has gone, and it is on its way out
    const toDraft=manualTarget==="__new__"||(showForm&&manualTarget===editId);
    if(manualTarget!=="__new__"&&refused("bookingAssign",Object.assign({again:later("assignFromPicker",tables,locked,affected)},askAbout(manualTarget)))) return;
    if(toDraft){setForm(function(f){return Object.assign({},f,{manualTables:tables,_clearManual:false});});setSwapAffected(affected||null);setSwapPickedFor(swapSlot(form));setManualTarget(null);}
    else manualAssign(manualBooking.id,tables,locked,affected);
  }

  // Settings → Vouchers' Issue. v19.0.0 phase 10: `asked`, when a manager is
  // being asked; `again` is the form's own press, so the number it says on
  // success is said after an approval too.
  function issueFromSettings(fields,again){
    const no=refused("voucherIssue",{again:again});
    if(no) return {ok:false,asked:no==="asked",error:"You don't have permission to issue vouchers."};
    return issueVoucher(fields);
  }

  // v19.0.0 phase 10: `again` is the dialog's own press (BlockModal), so what it
  // says about a block that did not go out still works after an approval.
  function addBlock(block,again){if(refused("tableBlock",{again:again,detail:"table "+block.tableId+" · "+block.date}))return;
    // v17.15.3: through sanitizeBlock, so the id is minted at the SAME one site
    // the read path uses. A locally-added block therefore has a stable identity
    // before the Firebase echo lands, rather than acquiring one on the way back.
    const next=tableBlocks.concat([sanitizeBlock(block)]);
    // v18.13.0 (#25): a block that did not go out stops here. The bookings write below
    // places the day around `next`, a list the server does not hold, and closing the
    // dialog would lose the block with nothing said. The dialog reads the false.
    if(!saveBlocks(next)) return false;
    // v18.17.0 (I): memoised, so the toast's question and the write share one pass.
    const place=memoByPrev(function(b){return bookingsAfterAction(b,block.date,next,null,false,autoOptimizer);});
    const ok=saveBookings(place);
    if(ok) flash(movedOthers(bookings,place(bookings),[])?null:"saved");
    setBlockTarget(null);
  }
  function removeBlock(block,again){if(refused("tableBlock",{again:again,detail:"table "+block.tableId+" · "+block.date}))return;
    // v17.15.3: matches on IDENTITY. This used to filter on the field set
    // (tableId+date+allDay+from+to), which two duplicate blocks share exactly —
    // so unblocking either one dropped BOTH. See sanitizeBlock in booking-logic.
    const next=tableBlocks.filter(function(bl){return bl.id!==block.id;});
    if(!saveBlocks(next)) return false;
    const place=memoByPrev(function(b){return bookingsAfterAction(b,block.date,next,null,false,autoOptimizer);});
    const ok=saveBookings(place);
    if(ok) flash(movedOthers(bookings,place(bookings),[])?null:"saved");   // v18.17.0 (I)
    if(next.filter(function(bl){return bl.tableId===block.tableId&&bl.date===block.date;}).length===0) setBlockTarget(null);
  }

  const manualBooking=(function(){
    if(!manualTarget) return null;
    if(manualTarget==="__new__"){return {id:"__new__",name:form.name||"New booking",size:Number(form.size)||2,time:form.time||"13:00",duration:form.customDur||getDur(Number(form.size)||2),tables:Array.isArray(form.manualTables)?form.manualTables:[],date:form.date,status:"confirmed",_locked:true};}
    let found=bookings.find(function(b){return b.id===manualTarget;})||null;
    if(found&&manualTarget===editId){found=Object.assign({},found,{size:Number(form.size)||2,time:form.time||found.time,duration:form.customDur||getDur(Number(form.size)||2),date:form.date||found.date,preference:form.preference||found.preference},Array.isArray(form.manualTables)&&form.manualTables.length>0?{tables:form.manualTables}:null);}
    return found;
  })();
  // v19.0.0 /code-review: a booking deleted on another device can go under the picker,
  // which then draws nothing, but its entry in the modal stack kept the page inert
  // under that nothing, and a tablet has no Escape to press. So the entry goes too. So
  // does a question to a manager about it, before anybody types a PIN.
  const pickGone=!!manualTarget&&!manualBooking;
  const askGone=!!approveAsk&&!!approveAsk.booking&&!bookings.some(function(b){return b.id===approveAsk.booking;});
  useEffect(function(){
    if(!pickGone&&!askGone) return;
    if(pickGone) setManualTarget(null);
    if(askGone) setApproveAsk(null);
    flashRefusal(DELETED_NOW);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- flashRefusal is new each render and reads refs and setters only
  },[pickGone,askGone,setManualTarget,setApproveAsk]);

  // v15.8.0: every modal is wrapped in <ModalPresence> so Overlay animates its
  // close (not just its open) — see atoms.jsx. The inner `cond?<X/>:null` guard
  // stays so ModalPresence renders cached children while leaving.
  const prefPickerModal=<ModalPresence show={showPrefPicker}>{showPrefPicker?<PrefPickerModal
    selected={form.preferredTables||[]}
    partySize={form.size}
    onChange={function(next){setForm(function(f){return Object.assign({},f,{preferredTables:next});});}}
    onClose={function(){setShowPrefPicker(false);}} />:null}</ModalPresence>;

  const historyPopup=<ModalPresence show={!!(showHistory&&editId)}>{(showHistory&&editId)?(function(){const cur=bookings.find(function(b){return b.id===editId;});return cur?<HistoryPopup booking={cur} roles={roles} onClose={function(){setShowHistory(false);}} />:null;})():null}</ModalPresence>;


  // reminderBanners is returned by useReminders (Phase D2) and rendered
  // alongside the other top banners further down. Derivation + JSX live
  // in ./hooks/useReminders.jsx.

  // ── Notification banners (v15.8.0) ──────────────────────────────────────────
  // Two families so the grid stops "jumping" when a banner appears/disappears:
  //  • TRANSIENT status toasts → the floating StatusToasts component (v17.3.4,
  //    extracted verbatim; mounted in the relative wrapper around mainView).
  //  • PERSISTENT/actionable banners stay in flow: the three simple ones
  //    (offline / write-error / inefficiency) render via AppBanners (v17.3.4),
  //    the row banners (Overlap / Late / WaitAvail / reminders) were already
  //    components. All STATE stays here (the Phase D3 locked decision — only
  //    rendering moved). See CLAUDE.md "Notification layout".
  // v18.17.0 (B): how many of the viewed day's bookings a plain Reshuffle will
  // leave where they are, for the confirm. Asked only while it is open.
  const reshuffleLocked=confirmReshuffle?lockedOn(bookings,viewDate):0;
  // v18.18.0 commit 16: `suggestOn` (declared with `useReshuffleSuggest`, above)
  // is the "Tables could be reshuffled" answer both the notice and the Reshuffle
  // button's orange read.
  const ineffShow=!reshuffled&&suggestOn&&dismissedIneff!==viewDate;
  // Where the button shows and whether it is orange: `reshuffleOffer`
  // (lib/booking-logic.js; never manual-assign.js, see its note). Dismissing
  // the notice does not grey it (Patryk).
  // `todayStr()`, not `today`: handing `today` to any call during render made
  // the React Compiler give up on BookingApp (21 errors, measured; src/CLAUDE.md).
  const reshuffleBtn=reshuffleOffer({viewDate:viewDate,today:todayStr(),autoOptimizer:autoOptimizer,suggest:suggestOn});
  // Overlap warnings banner — shows when one or more seated guests are overstaying
  // into the start time of a booking on the same table (one-tap Reassign per row).
  // v17.0.0 round 7: converted to the Running-late (LateBanner) pattern —
  // OverlapBanner.jsx (collapsible count header + per-row ✕ dismiss) — gated on
  // the Settings master switch. The map is dismiss-filtered HERE (lateBannerMap
  // pattern) so the outer Reveal collapses when the last row is dismissed.
  const overlapBannerMap=useMemo(function(){
    if(!bookingDefaults.overlapWarnEnabled) return EMPTY_OBJ;
    if(overlapDismissed.size===0) return overlapWarnings;
    const map={};
    Object.keys(overlapWarnings).forEach(function(id){if(!overlapDismissed.has(id)) map[id]=overlapWarnings[id];});
    return map;
  },[bookingDefaults,overlapWarnings,overlapDismissed]);
  const hasOverlap=Object.keys(overlapBannerMap).length>0;

  // v16.1.0 — Running-late banner (sibling of the overlap banner): amber rows
  // for today's late confirmed bookings. At the "noshow" stage each row gains
  // a one-tap "No show" → doCancelBooking(id, true) (the existing no-show
  // path: cancels + sets the noShow flag + history/notes). Flash is handled
  // inside doCancelBooking (gated on the save boolean).
  // v16.1.1: row rendering + the per-row ease-in/out lifecycle moved to the
  // LateBanner component (rendered in the banner stack below); `hasLate` drives
  // the outer Reveal for the whole-banner open/close.
  // v16.3.0: reads the ✕-dismiss-filtered lateBannerMap, so dismissing the last
  // row collapses the whole banner (list/timeline still read the raw lateMap).
  const hasLate=Object.keys(lateBannerMap).length>0;

  // ── v16.0.0: viewed day's waitlist (badge button + panel) ───────────────────
  // First-come-first-served order; dayWaitAvail turns the badge orange when a
  // table currently fits at least one waiting party.
  const dayWaiting=useMemo(function(){return waitlist.filter(function(w){return w&&w.status==="waiting"&&w.date===viewDate;}).slice().sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0);});},[waitlist,viewDate]);
  const dayWaitAvail=dayWaiting.some(function(w){return !!waitAvail[w.id];});
  // v16.3.0 — WaitAvailBanner rows: TODAY'S waiting parties for whom a table
  // currently fits (waitAvail) AND not ✕-dismissed this session. Today-only —
  // a future-date fit isn't operationally urgent (it stays in the panel + badge).
  const waitBannerEntries=useMemo(function(){
    const todayStr2=todayStr();
    return (viewDate===todayStr2?dayWaiting:waitlist.filter(function(w){return w&&w.status==="waiting"&&w.date===todayStr2;}).slice().sort(function(a,b){return (a.createdAt||0)-(b.createdAt||0);}))
      .filter(function(w){return !!waitAvail[w.id]&&!waitNotifyDismissed.has(w.id);});
  },[dayWaiting,waitlist,viewDate,waitAvail,waitNotifyDismissed]);
  function dismissWaitRow(id){dismissRow("wait",id);}
  const hasWaitBanner=waitBannerEntries.length>0;

  // ── v17.11.0: double-bookings on the viewed day ────────────────────────────
  // `findConflicts` has existed since v15.6.1 and was wired to exactly one
  // consumer: the silent reconciliation effect, which relocates the newest
  // NON-LOCKED booking and then gives up on the rest. So the clashes it cannot
  // fix — the all-locked ones, which is every walk-in and every drag-drop —
  // were detected, deliberately left alone, and never shown to anyone.
  //
  // Scoped to the VIEWED date rather than today, unlike late/overlap/waitlist.
  // This is the one section whose rows correspond 1:1 to markers drawn on the
  // view you are looking at, and whose action (assign tables) operates on that
  // day. A clash section about today, sitting under a date navigator showing
  // next Tuesday, next to blocks that carry no marker, would be three different
  // days in one glance.
  const clashPairs=useMemo(function(){return findClashes(bookings,viewDate);},[bookings,viewDate]);
  // v18.6.0 (#17): what the screen draws from the pairs is `lib/clash-view.js`
  // (the strip's undismissed pairs here; per booking and per table below).
  // App keeps the memos and the EMPTY identities the memoised views compare.
  const clashBannerPairs=useMemo(function(){
    return clashPairs.length?undismissedClashes(clashPairs,clashDismissed):EMPTY_ARR;
  },[clashPairs,clashDismissed]);
  // /code-review fix: a dismissed clash must RE-ARM once it stops being true.
  // The other two dismissal Sets get away with never pruning because their
  // conditions are monotonic within a day — a late booking stays late, an
  // overstay stays an overstay. A double-booking is the opposite: it is the one
  // notification whose whole point is that you go and FIX it, so it clears, and
  // it can then recur on the same pair (drag a booking back onto the table —
  // every drag-drop sets `_locked`, so the reconciler will not undo it).
  //
  // Without this the strip row — the only surface carrying the Assign action —
  // never came back for that pair, for the rest of the session, while the block
  // markers said the clash was live. Dropping ids that are no longer clashing is
  // what makes "dismiss" mean "I have seen THIS one" instead of "never mention
  // these two again".
  //
  // Keyed on the live pair ids and set only when the set actually shrinks, so it
  // cannot re-enter (the v17.10.2 lesson about effects that write derived state).
  useEffect(function(){
    if(clashDismissed.size===0) return;
    pruneDismissed("clash",new Set(clashPairs.map(clashRowId)));
  },[clashPairs,clashDismissed,pruneDismissed]);
  const hasClash=clashBannerPairs.length>0;
  // The timeline's view of the same pairs: per booking, who it clashes with and
  // where. Built from `clashPairs` and NOT from the dismiss-filtered list —
  // dismissing a strip row quiets the row, it does not make the double-booking
  // stop being true, and the block marker is the permanent record of it.
  const clashMap=useMemo(function(){
    return clashPairs.length?clashByBooking(clashPairs,bookings):EMPTY_OBJ;
  },[clashPairs,bookings]);

  // The same pairs seen per ROW: which minutes of which table are claimed
  // twice. `findClashes` reports the shared window, so the band is drawn from
  // the data rather than re-derived from two blocks' geometry.
  //
  // A pair whose `tables` is empty (the join-cluster case — see findClashes)
  // contributes no band, because there is no single row it belongs on. The
  // marker and the strip row still carry it; only the geometry has nowhere to
  // go, which is the honest outcome rather than a band drawn on a guess.
  // One band per distinct SPAN, not per pair (v17.14.0, `mergeSpans`).
  const clashSpans=useMemo(function(){
    return clashPairs.length?clashSpansByTable(clashPairs):EMPTY_OBJ;
  },[clashPairs]);

  // ── v17.11.0: the opening zoom follows the hours span ──────────────────────
  // A block's width is a fraction of the grid and the grid spans the day, so
  // widening the day narrows every block. Measured in the review: at the real
  // 13:00–22:00 the average block is 192px and 8 of 13 carry a start-time chip;
  // at 06:00–01:00 it is 96px, 10 of 13 names truncate and NO block shows a
  // time. Settings permits open 6 through close 25, so that is reachable by an
  // ordinary choice, and the view degrades to colour-and-position exactly when a
  // long day means more bookings to tell apart. `spanZoom` (time-grid.js, with
  // the arithmetic tested) returns the zoom that restores the reference density.
  //
  // An EFFECT, not the initial state, for two reasons. The hours arrive from the
  // server after mount, so a lazy initializer would compute against the seed
  // and never correct itself; and hours are PER WEEKDAY, so a Saturday that
  // closes at 01:00 needs a different answer from the Tuesday beside it.
  //
  // It stops the moment the user touches the controls (`zoomTouchedRef`). The
  // app choosing a sensible starting zoom is help; the app re-choosing it under
  // someone who has already zoomed is a fight, and they would lose it on every
  // date change.
  //
  // `defaultZoom` is a FLOOR, never a ceiling: a device set to open at 3× still
  // opens at 3× on a short day, and at max(3, span) on a long one. The setting
  // says how close in you like to start; this says how much the day owes you.
  // v17.14.0 (/code-review follow-up): ONE value, four names. `hoursFor(viewDate)`
  // was evaluated four times per App render — here, inside the notifSections
  // memo, again for the three views, and again in the header line — each one
  // re-deriving the same weekday lookup. `dayClosed` is declared here rather
  // than beside its first reader for the reason the comment down at the view
  // elements already gives: a `const` used above its declaration in a render
  // body is a TDZ ReferenceError that blanks the whole app, and this file has
  // hit that twice.
  const viewHours=hoursFor(viewDate);
  const dayClosed=viewHours.closed;
  // v17.14.0 (/code-review follow-up): ONE answer to "is this day empty",
  // shared by all three views the way `dayClosed` and `emptyWalkin` already are.
  // It used to be each view's own `day.length === 0`, and List's `day` includes
  // cancelled bookings while Timeline's and Plan's exclude them — so a day whose
  // bookings had all been cancelled showed the prompt in two views and a nearly
  // blank card list in the third. A cancelled booking is not a booked table.
  //
  // v18.2.0: and "empty" needs the first snapshot. Before it lands `bookings`
  // is `[]` whatever the database holds, so this answered TRUE on every cold
  // start — "Nothing booked for this day yet." with New booking / Walk-in
  // buttons, drawn beside the "Loading bookings…" pill that contradicted it,
  // for as long as the first read took (seconds on the restaurant's wifi).
  // A host who believed it could seat a walk-in on a taken table.
  // `bookingsReady` is the RENDER signal (state); `firstLoadCount` is a ref and
  // would not repaint when it flips. A load that never finishes leaves this
  // false, and the strip's "Couldn't load bookings" is the answer for that.
  const isEmptyDay=useMemo(function(){
    if(!bookingsReady) return false;
    return !bookings.some(function(b){return b&&b.date===viewDate&&b.status!=="cancelled";});
  },[bookings,viewDate,bookingsReady]);
  const viewGridMins=(viewHours.gridClose-viewHours.open)*60;
  useEffect(function(){
    if(zoomTouchedRef.current) return;
    const want=Math.max(tlSettings.defaultZoom,spanZoom(viewGridMins,tlSettings.maxZoom));
    // Return the SAME value when it already matches, so this cannot re-enter —
    // the v17.10.2 lesson about effects that write derived state.
    setTimelineZoom(function(cur){return cur===want?cur:want;});
  },[viewGridMins,tlSettings.defaultZoom,tlSettings.maxZoom]);

  // v17.11.0: "is the day on screen today?" — read by the strip's date
  // qualifier below AND by the three views' empty-day prompt further down, so it
  // is declared once, ABOVE the first of them. (A `const` read above its own
  // declaration in a render body is a TDZ ReferenceError that blanks the app
  // while build and lint both pass — CLAUDE.md's gotcha, and this is the second
  // time in this one version that moving a line has been the fix.)
  const isViewToday=viewDate===todayStr();

  // ── v17.11.0: naming the day, for the two sections that cross dates ────────
  // The strip sits DIRECTLY under the date navigator, so a bare time in it reads
  // as belonging to the day on screen. Measured in the review: viewing
  // 15.09.2026 it advertised "Sofía Herrera · 2 pax — table free · 20:00", which
  // is today's waitlist and today's 20:00.
  //
  // Date-scoping the strip was the other option and is the wrong one: it would
  // hide a live problem behind an unrelated navigation. Someone browsing next
  // Tuesday to take a booking still needs to know a reminder just fired. So the
  // sections keep their scope and say what it is.
  //
  // EXACTLY TWO sections can be on screen while showing another day's business,
  // and the first draft of this applied the suffix to four. `lateMap` and
  // `overlapWarnings` both `return EMPTY_OBJ` when `viewDate !== today`, so
  // their sections cannot render off-today at all and a qualifier there is dead
  // code that tells the next reader they can. The two that genuinely cross are
  // `waitBannerEntries`, which explicitly falls back to TODAY's waitlist when
  // you navigate away, and the reminder banners, whose hook says outright they
  // are "operational, not tied to the day being viewed".
  //
  // On the TITLE rather than on each row: one place per section, it covers rows
  // carrying no time at all, and it survives collapse — where the lid shows the
  // top section's own title.
  //
  // `Double-booked` takes no suffix because it IS scoped to the viewed date (see
  // clashPairs), which is the day its markers are drawn on. AppBanners takes
  // none either: offline / write-failed / load-failed are not about a day, and
  // `Closed this day` and the inefficiency notice are already about the viewed
  // one.
  const notifToday=isViewToday?"":" · today";

  // ── v17.8.0: the ONE notification strip ────────────────────────────────────
  // Six banners could stack at once and, on a busy evening — exactly when
  // several fire together — they pushed the timeline off the bottom of the
  // tablet. NotificationStrip collapses all of them into a single pane with a
  // one-row collapsed height, so the vertical cost stops scaling with how bad
  // the evening is.
  //
  // ORDER IS SEVERITY, and it lives here rather than in the strip because it
  // is a judgement about THIS app's operations, next to the flags that produce
  // it: a failed write can lose a booking; offline is degraded but safe;
  // a double-booking means two parties are ALREADY on one table and one of them
  // will be turned away; overlap is the softer version of the same sentence —
  // a seated party predicted to run into the next booking; late is a guest
  // problem;
  // reminders are scheduled prompts; the waitlist is an opportunity, not a
  // problem, so it sits last and stays green. The strip shows the first entry
  // as its collapsed summary, which makes "worst thing first" load-bearing.
  // v18.0.0: bookings on the VIEWED day that completed carrying a voucher no
  // ledger entry was ever written for. Scoped to the viewed date rather than to
  // today, unlike late/waitlist/overlap: the whole point of the state is that
  // staff settle it NEXT service, which means seeing it on a day that is no
  // longer today. ClashBanner is scoped the same way.
  // v18.0.0 phase 4: gated HERE rather than at the strip section, because this
  // one memo feeds both the section and `notifAnnounce` — gating the render
  // site alone would leave a screen reader told about a voucher the module has
  // hidden. It also skips the scan entirely when the module is off.
  const unsettledBookings=useMemo(function(){
    if(!vouchersOn) return EMPTY_ARR;
    return bookings.filter(function(b){return b.date===viewDate&&isUnsettled(b,vouchersByCode);});
  },[bookings,viewDate,vouchersByCode,vouchersOn]);
  // v18.2.0: the viewed day's bookings that are not properly on the timeline
  // grid — no tables, a table the layout does not have, or an optimiser
  // conflict (lib/unplaced.js, the ONE rule the timeline's Unplaced row reads
  // too). Feeds the strip's "Not on the grid" section, `notifAnnounce` through
  // it, and the Summary's "N of M on the grid". `layout` is in the deps
  // because the grid's rows are the `TIMELINE_TABLES` LIVE BINDING, which a
  // memo cannot see (the hoursSig/layoutSig rule) — renaming a table in
  // Settings must re-derive this.
  const unplacedItems=useMemo(function(){
    const gridIds=new Set(TIMELINE_TABLES.map(function(t){return t.id;}));
    return unplacedOf(bookings.filter(function(b){return b&&b.date===viewDate;}),gridIds);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `layout` stands in for the TIMELINE_TABLES live binding
  },[bookings,viewDate,layout]);
  // v19.0.1 phase 5: the viewed day's confirmed and pending bookings whose time
  // the day's hours refuse (lib/off-hours.js, through the form's `timeRefusal`),
  // for the strip's "Outside the hours". `hoursSig` stands in for the hours'
  // live bindings `hoursFor` reads, so a special day saved over the viewed date
  // re-derives it.
  const offHoursItems=useMemo(function(){
    return offHoursOf(bookings,viewDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `hoursSig` stands in for the hours' live bindings
  },[bookings,viewDate,hoursSig]);
  // v18.2.0 phase 69: a booking's tables the layout does not have, by id — for
  // the List card's pills, from the SAME list the strip and the Summary read,
  // so a pill cannot call a table real that the Unplaced row calls missing.
  const missingTables=useMemo(function(){
    const out={};
    unplacedItems.forEach(function(u){if(u.reason==="missing") out[u.b.id]=u.missing;});
    return out;
  },[unplacedItems]);
  const notifSections=[].concat(
    appBannerSections({
      isOnline:isOnline,
      writeWarning:writeWarning,
      onDismissWarning:function(){setWriteWarning(null);},
      // v17.16.9 (CT-2A-07): a write whose automatic retries ran out is PARKED
      // rather than dropped, and the "Couldn't save" section grows the two
      // controls that resolve it. It stays in that section rather than becoming
      // its own: the strip's collapsed tally is one icon+count per SECTION, so a
      // second section would have to wear a second mark, and "a write that could
      // not be saved" is not a different category from "couldn't save".
      parkedWrites:parkedWrites,
      // v19.3.0 (#1): what is waiting to be sent, and what an older version of the app kept.
      // Both answers go for the two kinds of held change at once, being one card.
      waiting:!isOnline||(unsentN&&(outbox.slow||!hasConnected))?waitingText(unsentN,isOnline?0:outbox.unsent.loose):"",
      waitingCount:unsentN,
      waitingOthers:othersText(outbox.unsent.others.map(function(o){return {n:o.n,name:personName(o.by,roles)};})),
      older:outbox.olderLabels.length?olderText(outbox.olderLabels):"",
      onRetryParked:function(){retryParked();outbox.sendOlder();},
      onDiscardParked:function(){discardParked();outbox.dropOlder();},
      ineffShow:ineffShow,
      onDismissIneff:function(){setDismissedIneff(viewDate);},
      // v18.18.0 commit 15: through the ref, not `openReshuffle` itself. Bare or
      // wrapped in a closure here, in a call made during render, it made the React
      // Compiler give up on all of BookingApp (21 preserve-manual-memoization
      // errors, measured); read off `viewActionsRef` at the tap, it did not.
      onReshuffle:function(){viewActionsRef.current.openReshuffle();},
      // v17.8.0 strip audit: two notices that were living elsewhere. The load
      // failure was a floating toast (persistent + unrecoverable, so the wrong
      // layer); the closed-day notice was drawn twice, inside TimelineView and
      // PlanView, and not at all in List.
      loadFailed:!bookingsReady&&loadStalled,
      readError:readError,
      hasConnected:hasConnected,
      loadRetry:loadRetry,
      onRetryLoad:retryLoad,
      dayClosed:dayClosed,
      // v18.10.0: a special day's note, or null on a weekday's closing.
      closedSpecial:viewHours.special?viewHours.note:null
    }),
    hasClash?[{id:"clash",tone:"var(--danger-text)",tint:"var(--danger-bg)",icon:ClashIcon,
      title:clashBannerPairs.length===1?"Double-booked":"Double-bookings",count:clashBannerPairs.length,
      node:<ClashBanner pairs={clashBannerPairs} bookings={bookings} onAssign={setManualTarget} onDismiss={dismissClashRow} swapKey={viewDate} />}]:[],
    // v18.2.0: right after the double-bookings — both are faults of ASSIGNMENT,
    // and a booking drawn nowhere is as wrong as two drawn in one place.
    unplacedItems.length?[{id:"unplaced",tone:"var(--danger-text)",tint:"var(--danger-bg)",icon:UnplacedIcon,
      title:"Not on the grid",count:unplacedItems.length,
      node:<UnplacedBanner items={unplacedItems} onAssign={setManualTarget} swapKey={viewDate} />}]:[],
    // v19.0.1 phase 5 (Patryk): right after Not on the grid, and in its tone —
    // a booking outside the day's hours is another booking the grid does not
    // show where it should. Its own section and mark (the strip's rule). Open
    // reads `openEdit` off `actionsRef` at the tap: `VA` is declared below this
    // (a TDZ), and the same closure over `viewActionsRef` cost a compiler
    // finding on its assignment ("This value cannot be modified", measured).
    offHoursItems.length?[{id:"offhours",tone:"var(--danger-text)",tint:"var(--danger-bg)",icon:OffHoursIcon,
      title:"Outside the hours",count:offHoursItems.length,
      node:<OffHoursBanner items={offHoursItems} onOpen={function(b){actionsRef.current.openEdit(b);}} swapKey={viewDate} />}]:[],
    hasOverlap?[{id:"overlap",tone:"var(--warn-text)",tint:"var(--app-overlap-bg)",icon:OverlapIcon,
      title:"Overlap warnings",count:Object.keys(overlapBannerMap).length,
      node:<OverlapBanner warnings={overlapBannerMap} bookings={bookings} onReassign={reassignBooking} onDismiss={dismissOverlapRow} />}]:[],
    hasLate?[{id:"late",tone:"var(--warn-text)",tint:"var(--app-overlap-bg)",icon:LateIcon,
      title:"Running late",count:Object.keys(lateBannerMap).length,
      node:<LateBanner lateMap={lateBannerMap} bookings={bookings} nowMins={nowMins} today={today} onNoShow={function(id){doCancelBooking(id,true);}} onDismiss={dismissLateRow} />}]:[],
    reminderCount?[{id:"reminders",tone:"var(--warn-text)",tint:"var(--app-overlap-bg)",icon:BellRingIcon,
      title:(reminderCount===1?"Reminder":"Reminders")+notifToday,count:reminderCount,node:reminderBanners}]:[],
    hasWaitBanner?[{id:"wait",tone:"var(--success-text)",tint:"var(--suggest-bg-soft)",icon:WaitIcon,
      title:"Waitlist — table free"+notifToday,count:waitBannerEntries.length,
      node:<WaitAvailBanner entries={waitBannerEntries} availability={waitAvail} onBook={bookFromWaitlist} onDismiss={dismissWaitRow} />}]:[],
    unsettledBookings.length?[{id:"unsettled",tone:"var(--warn-text)",tint:"var(--app-overlap-bg)",icon:VoucherIcon,
      title:"Voucher not recorded",count:unsettledBookings.length,
      // v18.2.0 phase 48 (round 3's V-3): Settle opens the redeem prompt
      // itself. It opened the whole edit form, whose voucher line promised a
      // question "when this booking is completed" about a booking already
      // completed; what settled it was Save, and nothing said so. `from:
      // "settle"` tells settleVoucher there is no status to write.
      node:<UnsettledBanner bookings={unsettledBookings} vouchersByCode={vouchersByCode} currency={generalSettings.currency} onOpen={openSettle} swapKey={viewDate} />}]:[]
  );
  // v17.12.0: what a screen reader is TOLD when the strip changes.
  //
  // Three things forced this shape, and each of them rules out the obvious
  // alternative:
  //
  //  1. It cannot live inside NotificationStrip. A live region has to already
  //     BE in the DOM when its content changes, or the insertion goes
  //     unannounced — and the strip is mounted only while `notifSections`
  //     is non-empty, i.e. it arrives WITH its first message every time. This
  //     region is always mounted, so the strip appearing is a content change
  //     inside a region that was already there. (StatusToasts gets this for
  //     free: its container has been always-mounted since v15.8.0.)
  //
  //  2. It cannot be the lid. Every mark in the strip is `aria-hidden` — which
  //     is correct, they are decorative — so the collapsed tally reads as bare
  //     numbers: "Notifications 2 1". And with several sections the lid's title
  //     is the generic word, so going from one section to two would announce
  //     "Notifications", which is less than it knew before.
  //
  //  3. The pane must not itself be live, or dismissing one row re-reads all of
  //     them. Persistent content is a region; the CHANGE is the message.
  //
  // The string is derived from the same titles and counts the strip renders, so
  // the two cannot drift, and it only changes when the notification set does —
  // which is exactly when an announcement is wanted.
  // ── v17.14.0: the day announcer ─────────────────────────────────────────────
  // Changing the viewed date was announced by nothing. The strip and the toasts
  // have spoken since v17.12.0; the VIEW itself still did not, so ←/→ moved a
  // screen-reader user through the week in silence — and the date input is a
  // control whose own value change says only the date, not what is on it.
  //
  // A SUMMARY, deliberately not a live region over the grid: thirteen bookings
  // re-read on every status change would be unusable, and this needs to say the
  // one thing navigation actually changed.
  //
  // On the DATE only. Not on view switches (T/L/P already announce on
  // activation, so it would repeat what the button just said) and not on status
  // changes, which arrive from other devices too — on a busy evening that region
  // would never stop talking.
  //
  // Computed in an effect keyed on `viewDate` ALONE, reading a ref mirror of the
  // bookings. That is what makes "date change only" literal rather than
  // approximate: a `useMemo` over `bookings` would recompute on every write, and
  // a write that changes the COUNT — cancelling a booking, taking a walk-in —
  // would re-announce the whole day summary at a moment nobody navigated.
  //
  // **It says nothing on the first pass, and that is the fix for two things at
  // once** (/code-review). `bookings` starts as `[]` and the hours start at
  // their seed, so a mount-time announcement said "Nothing booked" on a day with
  // twelve, and "open" on a day the loaded schedule closes — then never
  // corrected, because `viewDate` had not changed. And it was wrong in principle
  // anyway: nothing had CHANGED, which is the only thing this region is for.
  // `announcedDateRef` is SEEDED with the mount date, so the date the app opens
  // on is recorded without being spoken for; the first real navigation is the
  // first utterance, by which time the snapshot has landed.
  //
  // Seeded with the date rather than with `null` and a first-run flag, because
  // that flag is wrong under StrictMode: React re-invokes the effect on the
  // simulated remount while REFS SURVIVE, so the flag was already consumed and
  // the second run announced. Measured in DEV — the region held
  // "Friday 21 August. Nothing booked." at mount with the flag version.
  // Comparing the ref to `viewDate` is idempotent under any number of re-runs,
  // which is the property actually wanted: announce when the DATE changed, not
  // when the effect ran.
  const [dayAnnounce,setDayAnnounce]=useState("");
  const bookingsForAnnounceRef=useRef(bookings);
  const announcedDateRef=useRef(viewDate);
  // The mirror is refreshed in a DEP-LESS effect, not during render — the
  // convention `useKeyboardShortcuts` adopted in v17.3.3 for its own ctx ref,
  // for the reason recorded there (a render can be discarded or replayed, so a
  // ref written mid-render can hold a value from a commit that never happened).
  // Declared ABOVE the announce effect so it has already run when that fires.
  useEffect(function(){bookingsForAnnounceRef.current=bookings;});
  useEffect(function(){
    if(announcedDateRef.current===viewDate) return;   // mounting is not navigating
    announcedDateRef.current=viewDate;
    const d=new Date(viewDate+"T00:00:00Z");
    // en-GB + UTC, matching the app's date convention throughout — a local
    // getDay against a UTC date string shifts a day in UTC+ zones (the v14.7.0
    // Week-view lesson, recorded at `weekdayOf`).
    const label=Number.isFinite(d.getTime())
      ? d.toLocaleDateString("en-GB",{weekday:"long",day:"numeric",month:"long",timeZone:"UTC"})
      : viewDate;
    // `hoursFor(viewDate)`, not the `dayClosed` const above, and not by accident
    // (/code-review — commit 9/n of this version collapsed four such calls into
    // one). Two reasons it is right HERE: the value must be for the date being
    // announced, read at effect time; and `dayClosed` in the dep array would
    // re-announce the whole day every time someone saves Opening hours.
    if(hoursFor(viewDate).closed){setDayAnnounce(label+". Closed.");return;}
    const n=bookingsForAnnounceRef.current.reduce(function(acc,b){
      return acc+((b&&b.date===viewDate&&b.status!=="cancelled")?1:0);
    },0);
    setDayAnnounce(label+". "+(n===0?"Nothing booked":countLabel(n,"booking","bookings"))+".");
  },[viewDate]);
  const notifAnnounce=notifSections.length===0?"":
    (notifSections.length===1?"Notification: ":notifSections.length+" notifications: ")+
    notifSections.map(function(s){return s.title+(s.count>1?", "+s.count:"");}).join("; ")+".";
  // ── v17.8.0: waitlist ghost blocks for the Timeline ─────────────────────────
  // waitAvail already knows, per waiting party, the exact tables + time that
  // would fit them — but that only ever surfaced as a banner row and the ⏳
  // badge, so staff could not see WHERE the party would go and had to guess
  // whether taking them was a good idea. This projects each match onto the
  // viewed day's timeline as a dimmed, pending-coloured block.
  //
  // Scoped to the VIEWED date (waitAvail spans every date ≥ today, the timeline
  // draws one day) and memoised — TimelineView is React.memo'd, so an inline
  // array literal here would defeat the memo on every BookingApp render.
  const waitGhosts=useMemo(function(){
    const out=[];
    waitlist.forEach(function(w){
      if(!w||w.status!=="waiting"||w.date!==viewDate) return;
      const a=waitAvail[w.id];
      if(!a||!a.tables||!a.tables.length||!a.time) return;
      const size=Number(w.size)||2;
      out.push({id:w.id,name:w.name||"Waiting",size:size,time:a.time,dur:getDur(size),tables:a.tables,resh:!!a.resh});
    });
    return out;
  },[waitlist,viewDate,waitAvail]);
  // v18.3.2 (O3): the window in which a sleeping device's missed changes arrive
  // all at once (the reconnect toast, or the resync after a gap). A change then
  // is a catch-up nobody watched, so the timeline does not fade it and the List
  // and the waitlist do not fold it (useEnterLeave's and useRevealRows' quiet).
  // ONE definition for the three: it was written inline at the timeline's mount.
  const catchingUp=reconnectShown||resyncing;
  const waitlistModal=<ModalPresence show={showWaitlist}>{showWaitlist?<WaitlistPanel
    entries={dayWaiting}
    catchingUp={catchingUp}
    availability={waitAvail}
    date={viewDate}
    onBook={bookFromWaitlist}
    tagList={tagList}
    onRemove={removeWaiting}
    onClose={function(){setShowWaitlist(false);}} />:null}</ModalPresence>;

  // ── v17.1.0 perf: stable view-callback identities (the kbRef pattern) ──────
  // The three main views (+ Summary / DaySheet) are React.memo'd, so any inline
  // closure prop would mint a new identity every BookingApp render and defeat
  // the memo — while a custom comparator that IGNORES function props would
  // freeze stale closures (the trap CLAUDE.md forbids). Instead: the real
  // per-render handlers live on a ref (refreshed every render, so they always
  // close over fresh state), and the props are ONE-TIME wrapper functions that
  // read the ref at event time — stable identity, always-fresh behavior.
  // v18.14.0 (H4): `pickPhoneCode`'s resume. It is an effect, and it must stay below
  // the stale-error effect. The code changes `form.phone`, and that effect then
  // clears the error: resumed in the tap's own handler, a save refused for something
  // else ("no table") set its message first and lost it a frame later, so the press
  // would have done nothing at all (the trap `doSave` records at its draft). Here the
  // form is committed, `formRef` included, and the clear has run. It sits this far
  // down because the React Compiler refuses an effect that closes over a function
  // whose own closure is declared below it (`doSave` reaches `armUndo`).
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only the code's own change resumes; the door is read from its ref, and both doors read the form from formRef
  useEffect(function(){const door=resumeDoorRef.current;if(!door)return;resumeDoorRef.current=null;if(door==="waitlist") addFormToWaitlist();else doSave();},[form.phone]);
  // v19.3.0 (#2): and `answerBoth`'s, here for the same two reasons. Through `save`, which
  // asks about the kitchen with the answer in the form.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- only an answer resumes, and every answer makes a new formFollow
  useEffect(function(){if(!resumeSaveRef.current)return;resumeSaveRef.current=false;save(statusOverrideRef.current);},[formFollow]);
  const viewActionsRef=useRef({});
  viewActionsRef.current={full,setFullCard,onSetRowSize,onSetPlanWide,openNew,newAtCell,openEdit,bookAgain,updateStatus,doCancelBooking,unlockBooking,dropOnTable,previewDrop,checkDrop,retimeBooking,previewRetime,checkRetime,openWalkin,toggleShowFinished,changeListTags,setManualTarget,setBlockTarget,setConfirmDel,requestDelete,openReshuffle,setSummaryOpen,setShowWeek,setSelectedListId,waitlist,bookFromWaitlist,setTimelineZoomManual,openPrint,openSpecialDay,viewDate,
    // v19.0.0 phase 10: the rest of what an approval can carry on with (`later`),
    // the rows `laterOn` reads, and the dialog's answer.
    bookings,openNewWith,doSave,saveWalkin,doSaveWalkin,forceReshuffle,delBooking,reassignBooking,assignFromPicker,addBlock,removeBlock,addDraftToWaitlist,addFormToWaitlist,addWalkinToWaitlist,removeWaiting,clearAndSeat,openSettle,settleAsked,carryAsked,settleBackAsked,settingsSave:settingsUndo.save,
    settleMoney,followBooking,mergeCtx,   // v19.3.0 (#1): useOutbox's
    waAccept:wa.handleAcceptDraft,waOpenLinked:wa.handleOpenLinkedBooking,waApplyModify:wa.handleApplyModify,approved};
  useLayoutEffect(function(){actionsRef.current=viewActionsRef.current;});
  const [VA]=useState(function(){
    const R=viewActionsRef;
    return {
      onEdit:function(b){R.current.openEdit(b);},
      onStatus:function(id,s){R.current.updateStatus(id,s);},
      onNoShow:function(id){R.current.doCancelBooking(id,true);},
      onUnlock:function(id){R.current.unlockBooking(id);},
      // v18.19.0: Book again from the quick-status card (all three views) and the List card's slot.
      onBookAgain:function(b){R.current.bookAgain(b);},
      onDropOnTable:function(id,targetId){return R.current.dropOnTable(id,targetId);},
      onDropPreview:function(id,targetId){return R.current.previewDrop(id,targetId);},
      onDropCheck:function(id,targetId){return R.current.checkDrop(id,targetId);},
      onRetime:function(id,time){return R.current.retimeBooking(id,time);},
      onRetimePreview:function(id,time){return R.current.previewRetime(id,time);},
      onRetimeCheck:function(id,time){return R.current.checkRetime(id,time);},
      onWalkin:function(tableId){R.current.openWalkin(tableId);},
      onManual:function(id){R.current.setManualTarget(id);},
      onBlock:function(id){R.current.setBlockTarget(id);},
      onDelete:function(id){R.current.requestDelete(id);},
      onReshuffle:function(){R.current.openReshuffle();},
      onNew:function(){R.current.openNew();},
      onNewAt:function(tableId,time){R.current.newAtCell(tableId,time);},
      onToggleFinished:function(next){R.current.toggleShowFinished(next);},
      onTagFilter:function(next){R.current.changeListTags(next);},
      onSelect:function(id){R.current.setSelectedListId(id);},
      onSummaryToggle:function(){R.current.setSummaryOpen(function(o){return !o;});},
      onOpenWeek:function(){R.current.setShowWeek(true);},
      // v17.8.0: tapping a waitlist ghost on the Timeline. The ghost only
      // carries the entry id, so resolve it here against the live waitlist and
      // hand the whole entry to the existing bookFromWaitlist (which prefills
      // the booking form from it + its waitAvail time).
      onBookWait:function(id){const A=R.current;const w=(A.waitlist||[]).find(function(x){return x&&x.id===id;});if(w) A.bookFromWaitlist(w);},
      // /code-review fix: the zoom setter has to come through VA like every
      // other function prop on the memoized views. It replaced `setTimelineZoom`
      // — a React state setter, which is stable across renders forever — with a
      // plain function declared in BookingApp's body, i.e. a NEW identity every
      // render, which busts TimelineView's React.memo unconditionally. The
      // booking-form draft lives in BookingApp, so that re-ran the timeline's
      // whole block layout on every keystroke: the exact failure CLAUDE.md
      // records for `liveBookings`.
      onSetZoom:function(z){R.current.setTimelineZoomManual(z);},
      onFull:function(fromKey){R.current.setFullCard(true,fromKey);},
      onRowSize:function(v){R.current.onSetRowSize(v);},
      onPlanWide:function(v){R.current.onSetPlanWide(v);},
      // v18.4.0: Print opens the chooser (day sheet, timeline, both).
      // Through the ref, like every wrapper here: this object is built once,
      // and the range it opens with is the VIEWED day's.
      onPrint:function(){R.current.openPrint();},
      // v18.10.0: the Summary's "Hours for this day", for the viewed date.
      onSpecialHours:function(){R.current.openSpecialDay(R.current.viewDate);}
    };
  });

  // v17.0.0: the Plan (floor) view — reads settings/layout.floorPlan via the
  // `layout` state; quick-status + edit + walk-in ride the existing handlers.
  // v17.11.0: the empty-day prompt's three inputs, computed ONCE so the three
  // views cannot disagree about when a day is empty or what you may do with it.
  // The walk-in rule is List's, generalised: a walk-in is a party standing at
  // the door now, so offering it on any day but today opens a form for the wrong
  // date.
  //
  // Declared ABOVE the three view elements, not next to the first one that
  // reads them: `planView` is built first, and a `const` used above its
  // declaration in a render body is a TDZ ReferenceError that blanks the whole
  // app — which neither `npm run build` nor lint sees. Hit here exactly as
  // CLAUDE.md's gotcha describes, and caught by loading the page.
  const emptyWalkin=isViewToday?VA.onWalkin:null;

  // v19.1.0: each card's full-screen button, or the header's where the header has the
  // cards' controls; none while a card is full, whose bar has the way back. A split has
  // ONE, with its tools in the header (ViewSwitcher), because it fills with both views.
  const headFull=compact&&!split&&!full;
  // A phone's stands beside the connection dot, in the one row that always has the room: on
  // a card it took a line of its own, and on the date row it did whenever somebody waited.
  const titleFull=isMobile&&!full;
  const onFull=full||headFull||titleFull||split?null:VA.onFull;
  const planView=<PlanView
    onFull={onFull}
    bookings={bookings}
    date={viewDate}
    layout={layout}
    fitRoom={planFits}
    canFit={canFit}
    onWide={VA.onPlanWide}
    blocks={tableBlocks}
    nowMins={nowMins}
    late={lateMap}
    freeing={freeingMap}
    onEdit={VA.onEdit}
    onStatus={VA.onStatus}
    onNoShow={VA.onNoShow}
    onUnlock={VA.onUnlock}
    onBookAgain={VA.onBookAgain}
    onWalkin={VA.onWalkin}
    gesturesEnabled={planGestures}
    isMobile={isMobile}
    turnBuffer={turnBuffer}
    showAvail={planAvail}
    walkinSize={generalSettings.defaultWalkinSize}
    onNew={VA.onNew}
    emptyWalkin={emptyWalkin}
    isEmpty={isEmptyDay}
    dayClosed={dayClosed}
    hoursSig={hoursSig} />;
  // v17.1.0 perf note: hoursSig / layoutSig are identity-only props — the views
  // read OPEN/GRID_CLOSE/QUARTER_HOURS/TIMELINE_TABLES/TOTAL_SEATS as LIVE
  // module bindings, which React.memo cannot see. Passing the weekHours/layout
  // state objects makes an hours or layout edit bust the memo so the views
  // repaint with the new bindings.
  // v17.5.0: all three views are now built unconditionally and indexed, because
  // Split View renders TWO of them. Constructing an element is just
  // createElement — nothing renders until it's mounted — and `planView` above
  // has always been built this way, so this costs nothing.
  // v18.14.0 (H7): on a short screen the Timeline's toolbar row costs a table, so
  // Follow and zoom go in the header and Optimiser in the opened Summary. Not in
  // a split: each pane keeps its own controls, and the header could not say
  // which pane it was zooming anyway.
  const toolbarFolded=compact&&!split&&view==="timeline";
  const timelineEl=<TimelineView
    bookings={bookings}
    catchingUp={catchingUp}
    date={viewDate}
    today={today}
    onEdit={VA.onEdit}
    onManual={VA.onManual}
    onStatus={VA.onStatus}
    onDropOnTable={VA.onDropOnTable}
    onDropPreview={VA.onDropPreview}
    onDropCheck={VA.onDropCheck}
    onRetime={VA.onRetime}
    onRetimePreview={VA.onRetimePreview}
    onRetimeCheck={VA.onRetimeCheck}
    blocks={tableBlocks}
    onBlock={VA.onBlock}
    nowMins={nowMins}
    warnings={overlapWarnings}
    clashes={clashMap}
    clashSpans={clashSpans}
    late={lateMap}
    freeing={freeingMap}
    tagList={tagList}
    guestTags={guestTags}
    onNoShow={VA.onNoShow}
    onUnlock={VA.onUnlock}
    onBookAgain={VA.onBookAgain}
    zoom={timelineZoom}
    setZoom={VA.onSetZoom}
    followZoom={tlSettings.followZoom}
    followLeadMins={tlSettings.followLead}
    maxZoom={tlSettings.maxZoom}
    scrollPosRef={timelineScrollRef}
    scrollDateRef={timelineScrollDateRef}
    followNow={followNow}
    setFollowNow={setFollowNow}
    autoOptimizer={autoOptimizer}
    setAutoOptimizer={setAutoOptimizer}
    onReshuffle={VA.onReshuffle}
    reshuffleOn={!!reshuffleBtn}
    reshuffleLit={!!reshuffleBtn&&reshuffleBtn.lit}
    toolbarFolded={toolbarFolded||full}
    full={full}
    barSlot={full?barSlot:null}
    onFull={onFull}
    fitRows={rows.fit}
    canFit={canFit}
    minRow={fitHeight?fitHeight.minRow:undefined}
    rowSize={rows.hand}
    onRowSize={VA.onRowSize}
    showRowBtns={full||!isMobile} zoomMark={full&&!isMobile}
    largeText={largeText}
    indoorTint={indoorTint}
    turnBuffer={turnBuffer}
    cellBook={cellBook}
    onNewAt={VA.onNewAt}
    waitGhosts={waitGhosts}
    onBookWait={VA.onBookWait}
    hoursSig={hoursSig}
    layoutSig={layout}
    onNew={VA.onNew}
    emptyWalkin={emptyWalkin}
    isEmpty={isEmptyDay}
    dayClosed={dayClosed}
    bookingsReady={bookingsReady}
    currency={generalSettings.currency} />;
  // v17.15.5: `clashes` is the SAME memo TimelineView takes. The List card drew
  // nothing at all for a double-booking, which is the one fault where this app
  // asserted something FALSE rather than merely omitting it — the argument that
  // put ClashBanner and the block's marker in v17.11.0, applied to the third
  // surface. It is built from `clashPairs` and not the dismiss-filtered list:
  // dismissing a strip row quiets the row, it does not make the double-booking
  // stop being true.
  const listEl=<LargerText><ListView
    missingTables={missingTables}
    tagList={tagList}
    guestTags={guestTags}
    vouchersByCode={vouchersByCode}
    vouchersOn={vouchersOn}
    bookings={bookings}
    catchingUp={catchingUp}
    date={viewDate}
    today={today}
    onEdit={VA.onEdit}
    onStatus={VA.onStatus}
    onDelete={VA.onDelete}
    onManual={VA.onManual}
    nowMins={nowMins}
    warnings={overlapWarnings}
    late={lateMap}
    clashes={clashMap}
    onNoShow={VA.onNoShow}
    onUnlock={VA.onUnlock}
    onBookAgain={VA.onBookAgain}
    selectedId={selectedListId}
    focusReq={listFocusReq}
    placeRef={listPlaceRef}
    onSelect={VA.onSelect}
    showFinished={showFinished}
    onToggleFinished={VA.onToggleFinished}
    tagFilter={listTagFilter}
    onTagFilter={VA.onTagFilter}
    onFull={onFull}
    onNew={VA.onNew}
    emptyWalkin={emptyWalkin}
    isEmpty={isEmptyDay}
    dayClosed={dayClosed}
    currency={generalSettings.currency} /></LargerText>;
  // The strip in full screen waits behind the bar's bell. FullBar adds up what it holds:
  // a `reduce` over the sections HERE makes the React Compiler give up on this component.
  const stripShown=notifSections.length>0&&(!full||notesOpen);
  // v19.3.0 (#9, Patryk): a booking not on the grid is told by the Timeline's own Unplaced
  // rows, so on a short screen a strip with only that to say starts as its one line.
  const timelineUp=split?split.a==="timeline"||split.b==="timeline":view==="timeline";
  const stripTold=compact&&!full&&timelineUp&&notifSections.length===1&&notifSections[0].id==="unplaced";
  // The last one has gone: the next waits behind the bell again, like any other.
  if(notesOpen&&!notifSections.length) setNotesOpen(false);
  const viewEl={timeline:timelineEl,list:listEl,plan:planView};
  const mainView=viewEl[activeView];

  // ── v17.5.0: Split View handlers ────────────────────────────────────────────
  // A plain tap on a view button REPLACES the focused pane; if that view is
  // already in the other pane the two swap instead, so the same view can never
  // occupy both (which would collide on the singleton timelineZoom /
  // selectedListId / showFinished state). Outside a split it's the original
  // behaviour, slide direction included.
  function toggleFull(){setFullCard(!full,true);}
  function pickView(v){
    if(split){
      const other=focusedPane==="a"?"b":"a";
      // Tapping the view that is already in the OTHER pane swaps the two.
      // v17.14.0 (/code-review follow-up): the swap now INVERTS THE RATIO, like
      // `swapSides` in useShellPrefs, so each view keeps its own size across the swap
      // instead of inheriting the size of the pane it moved into. That was the
      // only difference between these two lines and `swapSides`' — one of them
      // was simply missing it.
      if(split[other]===v){applySplit(fitTimeline(Object.assign({},split,{a:split.b,b:split.a,ratio:1-split.ratio})));setFocusedPane(other);return;}
      if(split[focusedPane]===v) return;
      // v17.11.0: tapping "Timeline" while a side-by-side pane is too narrow for
      // one would drop it into exactly the layout the menu refuses to build. The
      // split TURNS to stacked instead of refusing the tap: the user asked for
      // the timeline, and the orientation is the part that does not fit.
      applySplit(fitTimeline(Object.assign({},split,{[focusedPane]:v})));
      return;
    }
    if(v!==view) bumpSlide(VIEW_ORDER.indexOf(v)>VIEW_ORDER.indexOf(view)?"mgt-view-in-right":"mgt-view-in-left");
    setView(v);
  }

  // v18.14.0 (L5): where the Summary's opened body draws, the row under the date
  // row. State, not a ref: the Summary is memoised and has to hear when it exists.
  const [summaryBodySlot,setSummaryBodySlot]=useState(null);
  // v19.1.0: Settings' tab bar is drawn in its window's pinned header, which is
  // App's, while the bar is the lazy SettingsContent's: the same portal.
  const [settingsTabsSlot,setSettingsTabsSlot]=useState(null);
  // Above `summaryPanel`, which reads the answer (v19.3.2).
  const dateRowRef=useRef(null);
  const dateNavRef=useRef(null);
  const summarySlotRef=useRef(null);
  const summaryLine=useSharesLine(dateRowRef,dateNavRef,summarySlotRef);
  const summaryPanel=<Summary
    bookings={bookings}
    date={viewDate}
    splitHour={dayShifts.split}
    shiftsEnabled={dayShifts.enabled}
    isToday={viewDate===todayStr()}
    open={summaryOpen}
    bodySlot={summaryBodySlot}
    freeing={freeingList}
    hoursSig={hoursSig}
    layoutSig={layout}
    unplacedCount={unplacedItems.length}
    currency={generalSettings.currency}
    guestTags={guestTags}
    tagList={tagList}
    onEdit={VA.onEdit}
    fit={shellFixed}
    beside={summaryLine.same===true}
    isMobile={isMobile}
    onToggle={VA.onSummaryToggle}
    onOpenWeek={VA.onOpenWeek}
    onPrint={VA.onPrint}
    onSpecialHours={can("hoursEdit")?VA.onSpecialHours:null}
    compact={compact}
    showOptimiser={toolbarFolded&&!!reshuffleBtn}
    reshuffleLit={!!reshuffleBtn&&reshuffleBtn.lit}
    autoOptimizer={autoOptimizer}
    setAutoOptimizer={setAutoOptimizer}
    onReshuffle={VA.onReshuffle} />;
  // v17.9.1: the vertical position of the two date-nav control groups — see
  // DATE_CTRL_DROP. Applied to BOTH groups so the arrows/date field and the
  // Today/waitlist pills stay on one line as they move.
  //
  // v18.2.0: gated on the Summary being MEASURED on the controls' line. This
  // was `!isMobile`, on the belief that at >=600 the Summary "shrinks rather
  // than wrapping" — false: in a wrapping row an item breaks onto a new line
  // on its flex BASIS before any shrinking is considered, so it wrapped from
  // 600 to ~680px and the offset pushed the controls 1px into the Summary card
  // (Patryk's screenshot). On its own line there is nothing to centre against,
  // exactly as the phone case always said. `same` is null until measured, and
  // the transition switches on only once `settled`, so the first paint never
  // slides 9px in from a guess — see the hook's header.
  // v18.4.0 (Patryk): when the header's controls do not fit beside the title
  // they take the next line, and there the view switcher keeps the left edge
  // while the actions and the connection dot go to the right one. MEASURED,
  // like the Summary above: whether the block wraps depends on the restaurant's
  // name and on which buttons this restaurant has, so no breakpoint states it.
  // Nothing here changes the block's flex BASIS, which is what decides the
  // wrap, so the measurement cannot latch itself (a 100% basis would).
  const headerRef=useRef(null);
  const headTitleRef=useRef(null);
  const headCtrlRef=useRef(null);
  const headCtrlOwnLine=useSharesLine(headerRef,headTitleRef,headCtrlRef).same===false;
  // v18.2.0 phase 64 (Patryk): the view switcher no longer glides to stand
  // over the Summary card's left edge. Phase 23's `useAlignLeft` did that, and
  // in use the sideways movement did not look good; the switcher keeps its own
  // place in the header.
  const dateCtrlShift=(compact||summaryLine.same!==true)?"none":"translateY("+DATE_CTRL_DROP+"px)";
  const dateCtrlMotion=summaryLine.settled?"transform "+M.shift:"none";
  // v16.3.0: print-only day sheet (portalled to body; hidden on screen). Mounted
  // permanently — cheap (display:none) — so window.print() always has fresh content.
  // v18.15.0: "Canary time" beside the date while THIS device's clock reads
  // differently from the restaurant's (offsets compared, so Lisbon shows
  // nothing). Every time on screen is the restaurant's (lib/day.js), and this
  // is what tells somebody on a phone abroad that the now-line is not wrong.
  const clockNote=zoneNote(generalSettings.timeZone);
  // v19.0.0 (/security-review): nothing is there to print while a PIN device is
  // locked. Both sheets stand beside #root, which is all the print stylesheet
  // hides, so Cmd+P on the lock screen printed the day's guests and their numbers.
  const daySheet=locked?null:<DaySheet bookings={bookings} date={viewDate} splitHour={dayShifts.split} waitlist={waitlist} blocks={tableBlocks} restaurantName={generalSettings.restaurantName} currency={generalSettings.currency} vouchersOn={vouchersOn} tagList={tagList} guestTags={guestTags} />;
  // v18.4.0: the printed timeline, mounted for the one print that asked for it.
  const TimelineSheet=printJob&&printJob.kind!=="sheet"?printJob.Sheet:null;
  const timelineSheet=TimelineSheet&&!locked?<TimelineSheet bookings={bookings} date={viewDate} blocks={tableBlocks} from={printJob.from} to={printJob.to} splitHour={dayShifts.split} restaurantName={generalSettings.restaurantName} currency={generalSettings.currency} />:null;
  // `flushSync` so the sheet is in the DOM before `window.print()` reads it,
  // and the print call stays inside the click (iOS wants a user gesture).
  // `data-print` tells the print stylesheet which sheet to show; the end of
  // the print (`onPrintEnd`, the effect above) takes both back.
  function doPrint(job){
    flushSync(function(){setPrintJob(job);});
    document.documentElement.setAttribute("data-print",job.kind);
    setPrintAsk(null);
    // v18.4.6: an iPhone's Home Screen app ignores the print call. Say so and
    // take the job down, which no `afterprint` will do for a print that never
    // began (lib/print-end.js).
    printOrReport(function(){
      document.documentElement.removeAttribute("data-print");setPrintJob(null);
      flashRefusal(PRINT_IGNORED_TEXT);
    });
  }
  const printModal=<ModalPresence show={!!printAsk}>{printAsk?<Suspense fallback={null}><PrintModal range={printAsk} onPrint={doPrint} onClose={function(){setPrintAsk(null);}} /></Suspense>:null}</ModalPresence>;

  const delBooked=confirmDel?bookings.find(function(b){return b.id===confirmDel;}):null;
  const cancelBooked=confirmCancel?bookings.find(function(b){return b.id===confirmCancel;}):null;
  const delModal=<ModalPresence show={!!confirmDel}>{confirmDel?<Overlay /* @static-height one sentence, worked out when it opens, and two buttons */ onClose={function(){setConfirmDel(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8}}><button
        className="mgt-hover-scale"
        style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
        title={"Keep the booking"+keyHint("close")}
        onClick={function(){setConfirmDel(null);}}>Back</button><button
        onClick={function(){if(armSettled())delBooking(confirmDel);}}
        title={"Delete the booking"+keyHint("confirm")}
        className="mgt-hover-scale"
        style={mkDangerConfirm()}><TrashIcon size={IC.control} />Delete</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Delete booking?</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>{deleteWords(delBooked,generalSettings.undoSecs||10,autoOptimizer)}</div></Overlay>:null}</ModalPresence>;

  // v17.5.0: the ONE discard confirm, shared by the booking form, the walk-in
  // form and ManualModal (requestClose* raise it; doDiscard commits).
  // Wrapped in a relative z-260 div rather than relying on DOM order: it must
  // paint above the three z-200 Overlays it guards, and `position:fixed` still
  // anchors to the viewport inside a plain relative/z-index ancestor (only
  // transform/filter/perspective would break that). Order-proof by construction.
  //
  // v18.14.0 (correction 18, Patryk): nobody here asked to lose anything. They
  // tapped Back, ✕ or outside the sheet, perhaps by accident, and this appeared.
  // So the way back takes the right and the solid blue, where the thumb goes for
  // Save, and Discard stands on the left in its red. Every other confirm is the
  // opposite on purpose: it follows your own press of Delete, so its right-hand
  // button is what you asked for. Enter keeps editing (lib/modal-keys.js). The
  // title names the situation rather than proposing the loss, and the second
  // sentence says what the loss costs, which no version of this dialog used to.
  const DISCARD_BODY={
    form:"The booking you're editing hasn't been saved yet.",
    walkin:"This walk-in hasn't been saved yet.",
    manual:"Your table selection hasn't been applied yet.",
    reminder:"This reminder hasn't been saved yet.",
    block:"This table block hasn't been applied yet.",
    settings:"A setting you were editing hasn't been saved yet."
  };
  const discardModal=<div style={{position:"relative",zIndex:260}}><ModalPresence show={!!confirmDiscard}>{confirmDiscard?<Overlay /* @static-height one sentence out of DISCARD_BODY, fixed for the life of one open */ onClose={function(){setConfirmDiscard(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8}}><button
        onClick={function(){if(armSettled())doDiscard();}}
        title="Throw the changes away and close"
        className="mgt-hover-scale"
        style={mkDangerConfirm()}>Discard</button><button
        className="mgt-hover-scale"
        style={mkSolidBtn(S.accent)}
        title={"Go back to the changes, still unsaved"+keyHint("close")}
        onClick={function(){setConfirmDiscard(null);}}>Keep editing</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Unsaved changes</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>{(DISCARD_BODY[confirmDiscard]||"Your changes haven't been saved yet.")+" Discarding can't be undone."}</div></Overlay>:null}</ModalPresence></div>;

  // v19.3.0 (#1, Patryk): Stay is the safe answer and stands where the discard's does.
  const logoutModal=<ModalPresence show={!!confirmLogout}>{confirmLogout?<Overlay /* @static-height one sentence, fixed for the life of one open */ onClose={function(){setConfirmLogout(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8}}><button
        onClick={function(){if(armSettled())doLogout();}}
        title="Sign out, and lose the changes that were not sent"
        className="mgt-hover-scale"
        style={mkDangerConfirm()}>Log out</button><button
        className="mgt-hover-scale"
        style={mkSolidBtn(S.accent)}
        title={"Stay signed in until they have been sent"+keyHint("close")}
        onClick={function(){setConfirmLogout(null);}}>Stay</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Not sent yet</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>{logoutText(confirmLogout.n)}</div></Overlay>:null}</ModalPresence>;

  // v19.3.0 (#2): over the form that raised it.
  const bothModal=<div style={{position:"relative",zIndex:260}}><ModalPresence show={!!bothChanged}>{bothChanged?<BothChangedModal
    ask={bothChanged}
    onBack={function(){setBothChanged(null);}}
    onTheirs={function(){answerBoth("theirs");}}
    onMine={function(){answerBoth("mine");}} />:null}</ModalPresence></div>;

  const manualModal=<ModalPresence show={!!manualBooking}>{manualBooking?<ManualModal
    booking={manualBooking}
    bookings={manualTarget==="__new__"?bookings.filter(function(b){return b.date===form.date;}):bookings}
    blocks={tableBlocks}
    onSave={assignFromPicker}
    onDirty={setManualDirty}
    onClose={requestCloseManual} />:null}</ModalPresence>;

  const walkinModal=<ModalPresence show={showWalkin}>{showWalkin?<WalkinForm
    today={today}
    draft={walkinForm}
    setDraft={setWalkinForm}
    error={walkinError}
    liveBookings={liveBookings}
    bookings={bookings}
    tableBlocks={tableBlocks}
    autoOptimizer={autoOptimizer}
    walkinNum={getNextWalkinNum()}
    isMobile={isMobile}
    nowMins={nowMins}
    onSave={saveWalkin}
    onClose={requestCloseWalkin}
    onAddToWaitlist={addWalkinToWaitlist} />:null}</ModalPresence>;

  // v18.2.0 phase 79 (round 2's loose end): the connection dot, built ONCE and
  // placed by width. On a phone it ends the TITLE row, opposite the cog: with
  // WhatsApp on, the controls row was 21px too full at 375px and the dot
  // wrapped onto a third row by itself (header 126px; 84 now). Patryk's pick
  // over showing WhatsApp as its mark alone. On a tablet it ends the controls.
  // v19.0.0 phase 8: on a PIN device, Log out in the dot's popover becomes Lock,
  // and the popover says who is signed in by name. It locks with the person's name
  // as the reason ("Locked by Ana" on the lock screen), and keeps whose session it
  // is (`lockNow`): offline, only they can unlock. Phase 9: and the sign-in log
  // says they locked it. (A chip beside the dot, "Ana · Lock", went before the
  // release: Patryk, one Lock is enough and the header has no room to spare.)
  const whoName=pinOn?personName((auth.currentUser&&auth.currentUser.email)||"",roles):"";
  function lockApp(){lockNow({reason:"manual",by:whoName});logSession("lock",{reason:{reason:"manual"}});}
  // v19.0.0 phase 11: Settings → Admin → PIN login → Lock all PIN devices, from a
  // PIN device or from any other, so not `whoName`, which only a PIN device has.
  function lockAllPin(answered){return lockAllPinDevices(personName((auth.currentUser&&auth.currentUser.email)||"",roles),answered);}
  // v19.0.0 phase 10: above every other modal (the discard confirm's 260), because
  // any of them can be where the refusal came from. Its answer goes through the
  // ref: the PIN check ends renders after it began.
  const approvalModal=<div style={{position:"relative",zIndex:270}}><ModalPresence show={!!approveAsk}>{approveAsk?<Suspense fallback={null}><ApprovalModal
    ask={approveAsk}
    me={whoName}
    uid={uid}
    roles={roles}
    online={pinOnline}
    onApproved={function(by){actionsRef.current.approved(by);}}
    onClose={function(){setApproveAsk(null);}} /></Suspense>:null}</ModalPresence></div>;
  const connStatus=<ConnectionStatus connected={isOnline} hasConnected={hasConnected} userEmail={auth.currentUser&&auth.currentUser.email} userName={whoName} devices={presenceDevices} myKey={presenceKey} offset={presenceOffset} onReconnect={reconnectNow} reconnecting={reconnectState} onLogout={askLogout} onLock={pinOn?lockApp:null} />;

  // v17.1.0: Suspense INSIDE the ModalPresence (fallback null) so the open/close
  // animation contract is untouched — on first open the lazy chunk pops in a
  // frame or two later; every later open is instant (module cached).
  const weekModal=<ModalPresence show={showWeek}>{showWeek?<Suspense fallback={null}><WeekView
    bookings={bookings}
    viewDate={viewDate}
    isMobile={isMobile}
    onPick={function(d){setViewDate(d);setShowWeek(false);}}
    onClose={function(){setShowWeek(false);}} /></Suspense>:null}</ModalPresence>;

  return (
    <LargeText.Provider value={largeText}><div
      ref={shellRef}
      style={Object.assign({background:"var(--bg-app)",
        // v18.3.0 (N7): a phone's side paddings clear the notch in landscape;
        // the side insets are 0 in portrait, so portrait is unchanged. v19.1.0: asked by
        // the compact layout, which is what a phone on its side gets (874px is no `isMobile`).
        // v18.14.2: no shell's top padding may be under .mgt-edge's 12px. An
        // installed app paints that strip OVER whatever sits in it, and compact's
        // 8px left the top 4px of the header's buttons under it.
        padding:isMobile?"12px max(12px, var(--side-r)) calc(12px + env(safe-area-inset-bottom)) max(12px, var(--side-l))":compact?"12px max(16px, var(--side-r)) 0 max(16px, var(--side-l))":"16px",fontFamily:"var(--font-app)",color:S.text,boxSizing:"border-box"},
        /* v17.5.0: shellFixed → a 100dvh flex column whose inner region scrolls,
           so the header + date rows stay put. Off = the original growing block.
           v17.5.0 correction: NO overflow:hidden here. It clipped the List
           cards' .mgt-hover-scale lift (scale 1.08 = 4% of card width per side,
           ~32px on a full-width card) at the shell edge — visible mid-screen,
           whereas normally that lift just bleeds to the window edge. It was
           only ever belt-and-braces: html+body are already overflow:hidden in
           this mode (see the body effect above), so nothing can scroll here. */
        shellFixed?{height:"100dvh",display:"flex",flexDirection:"column"}:{minHeight:"100dvh"})}><div style={Object.assign({maxWidth:appWidthFit?"none":appWidth,margin:"0 auto"},shellFixed?{flex:1,minHeight:0,width:"100%",display:"flex",flexDirection:"column"}:null)}>{/* v17.0.0 correction: adjustable per-device width (Settings→General; was fixed 1000, then 1600). v18.18.0: none while Fit width is on, the default on every device. */}
          {/* v17.14.0: the skip link. v17.12.0 added the landmarks, which are the
              programmatic bypass and cost nothing visually; this is the one for
              sighted keyboard users, in an app that is explicitly keyboard-driven
              — the header is a cog, a title block, three view buttons, two
              primary actions, a search and a connection dot before you reach a
              booking, and on every date change you land back at the top of it.

              FIRST in the DOM, because a bypass that is not the first thing you
              reach is not a bypass. It is hidden by being translated off the top
              rather than by `display:none`, which would make it unfocusable and
              so unreachable — the whole rule is in index.html (`.mgt-skip`), and
              it is in CRITICAL_SELECTORS because losing it fails silently in
              both directions: the link either never appears or never hides.

              `<main>` carries `tabIndex={-1}`: following a fragment link moves
              focus to the target only if the target can hold it, and without
              that the browser scrolls but the next Tab starts from the header
              again — which looks like the link working and is exactly the bug
              this is meant to remove. It is NOT in the tab order (-1, not 0).

              It is deliberately outside <header>, so `inert` while a modal is
              open does not reach it — a skip link inside an inert subtree is
              silently unfocusable, the same trap as a live region in one. */}
          <a className="mgt-skip" href="#mgt-main" title="Jump past the header to the bookings">Skip to bookings</a><header className="mgt-top-row"
          /* v17.12.0: `inert` while a modal is open — see the <main> note below. */
          inert={anyModal}
          ref={headerRef}
          style={full?HEADER_AWAY:{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:compact?8:12,flexWrap:"wrap",gap:8,flexShrink:0}}>{/* v17.9.0 (Patryk): the cog leads the title block. The two lines
              beside it ARE the restaurant's configuration read back — its name,
              its table counts, its opening hours — and the control that edits
              all three now sits against them instead of across the row in a
              toolbar. minWidth:0 so the title, not the cog, absorbs a squeeze.
              On a phone the block is the whole first row and ends with the
              connection dot (phase 79). */}<div ref={headTitleRef} style={{display:"flex",alignItems:"center",gap:10,minWidth:0,flex:isMobile?"1 1 100%":undefined}}><button
              onClick={function(){setShowSettings(true);}}
              title={(crashWord?crashWord+" · ":"")+"Open Settings and the keyboard shortcuts"+keyHint("help")}
              aria-label={"Settings & keyboard shortcuts"+(crashWord?", "+crashWord:"")}
              className="mgt-hover-scale"
              style={GEAR_BTN}><CogIcon size={IC.chrome} /><CountBadge n={crashes.count} plus={crashes.more} float background="var(--app-danger-solid)" /></button><div style={{minWidth:0}}><h1 style={{fontSize:isMobile||compact?T.title:T.display,fontWeight: FW.bold,margin:0,whiteSpace:compact?"nowrap":undefined}}>{generalSettings.restaurantName}</h1>{compact?null:<div style={{fontSize: T.body,color:S.text,fontWeight: FW.medium}}>{/* v18.2.0: separators. The double spaces between the three facts were
                collapsed by HTML to one, so it read "4 indoor 9 outdoor 13:00 -
                22:00" — one run of numbers (the design critique). A middle dot
                between facts, an en dash in the range. */}{INDOOR.length+" indoor · "+OUTDOOR.length+" outdoor · "+(dayClosed?"Closed":hourLabel(OPEN)+"–"+hourLabel(CLOSE))+(viewHours.special?" · "+(viewHours.note||"special day"):"")}</div>}</div>{isMobile?<div style={{marginLeft:"auto",flexShrink:0,display:"flex",alignItems:"center",gap:SP.snug}}>{titleFull?<FullCardButton onPress={function(k){setFullCard(true,k);}} />:null}{connStatus}</div>:null}</div><div ref={headCtrlRef} style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",justifyContent:"flex-end",flexGrow:1,minWidth:0}}>{/* v18.14.0 (H7): Follow and zoom on a short screen, easing out with the
              Timeline when the view changes. v18.18.0 (Patryk): first in this group,
              before Timeline/List/Plan, as on a big screen they sit on the right. He
              chose it knowing that where the group takes a line of its own (today,
              998 x 507) it leads that line and the switcher moves off its left edge.
              `end`: the switcher holds still and the group's LEFT edge folds, so the
              buttons stay put and the edge wipes them (atoms.jsx, Reveal). The
              `flexShrink: 0` box keeps the fold from squeezing them first: without
              it "· Whole day" (a Reveal, minimum width 0) gave up its 68px and "−"
              slid 69px right, measured at 998 x 507. `terse` (v19.1.0) leaves those
              words out here: with WhatsApp's button in the row they wrapped it, and a
              zoom moved the Timeline 44px. */}<Reveal horizontal end speed="move" show={toolbarFolded}>{toolbarFolded?<div style={{flexShrink:0}}><TimelineZoomControls terse zoom={timelineZoom} setZoom={VA.onSetZoom} maxZoom={tlSettings.maxZoom} followZoom={tlSettings.followZoom} followNow={followNow} setFollowNow={setFollowNow} isToday={viewDate===todayStr()} /></div>:null}</Reveal>{headFull?<FullCardButton onPress={function(k){setFullCard(true,k);}} />:null}<ViewSwitcher
              view={view}
              split={split}
              focusedPane={focusedPane}
              splitEnabled={splitEnabled}
              isMobile={isMobile}
              onPickView={pickView}
              onOpenSplitMenu={setSplitMenuFor}
              onSwapSides={swapSides}
              onToggleDir={toggleSplitDir}
              canTurn={canTurnSplit}
              onFull={function(k){setFullCard(true,k);}}
              onExitSplit={exitSplit} />{/* v18.4.0: the actions are ONE group, so on a line of their own
              they sit right as a group and, where even that line is too short,
              wrap under the switcher together and stay right (wrapped one by
              one, each button would start its own line at the left). */}<div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center",justifyContent:"flex-end",marginLeft:headCtrlOwnLine?"auto":undefined}}>{/* v18.2.0: on a phone the two CREATE actions leave the header for the
              bottom bar below (MOBILE_BAR). They wrapped "+ New" onto a second
              header row on its own, and the header + date row took ~455 of an
              812px screen before the grid began. The design critique; Patryk
              chose the bar. Tablet and desktop are unchanged. */}{isMobile?null:<><button
              onClick={openWalkin}
              className="mgt-hover-scale"
              title={"Seat a party that came in without a booking"+keyHint("walkin")}
              style={mkSolidBtn("var(--app-walkin)",{padding:"8px 14px",fontSize: T.body,minHeight:H.control})}>Walk-in</button><button
              onClick={openNew}
              className="mgt-hover-scale"
              title={"Make a new booking"+keyHint("newBooking")}
              style={mkSolidBtn("var(--app-new)",{padding:"8px 14px",fontSize: T.body,minHeight:H.control})}>+ New</button></>}{/* v18.0.0 phase 5: the WA entry point is gated on the MODULE, not on
              WA_SANDBOX. Same guarantee — the module ships off, so a build on PROD
              Firebase reads `settings/admin.modules`, finds WhatsApp disabled and
              shows no WA UI —
              but now an admin can turn it on, which is the point of the release. */}
            {whatsappOn?<button
              onClick={function(){setShowInbox(true);}}
              className="mgt-hover-scale"
              title={"Open the WhatsApp inbox"+keyHint("inbox")}
              style={mkSolidBtn("var(--wa-green)",{position:"relative",padding:"8px 14px",fontSize: T.body,minHeight:H.control})}>WhatsApp<CountBadge n={wa.unreadCount} float background="var(--wa-unread-dot)" /></button>:null}{/* v17.9.0 (Patryk): Find-a-booking moved here from the date-nav
              toolbar, between "+ New" and the dot. Searching is an ACTION, and
              this is the row of them — it reads as the counterpart to adding a
              booking rather than as view chrome. */}<button
              onClick={function(){setShowSearch(true);}}
              title={"Find a booking on any date, by name, phone or tag"+keyHint("find")}
              aria-label="Find a booking"
              className="mgt-hover-scale"
              style={CHROME_BTN}><SearchIcon size={IC.chrome} /></button>{/* v17.8.0: the Log-out button used to sit here, left of the dot.
              It now lives INSIDE this popover, on the status row — see
              ConnectionStatus. That also drops one item from a header that
              wrapped to a third row on a phone. */}{isMobile?null:connStatus}</div></div>{isMobile?<div
            role="group" aria-label="Add a booking"
            /* v18.3.1: the timeline drag's edge scroll stops its lower band
               at this bar's top (lib/edge-scroll.js, scrollBounds). */
            data-fixed-bottom=""
            style={MOBILE_BAR}><button
              onClick={openWalkin}
              className="mgt-hover-scale"
              title="Seat a party that came in without a booking"
              style={mkSolidBtn("var(--app-walkin)",{flex:1,fontSize: T.body})}>Walk-in</button><button
              onClick={openNew}
              className="mgt-hover-scale"
              title="Make a new booking"
              style={mkSolidBtn("var(--app-new)",{flex:1,fontSize: T.body})}>+ New</button></div>:null}</header><div
          /* v17.9.0 (Patryk): the date controls are 40px and the collapsed
             Summary card beside them is 58, so `flex-start` left them sitting
             flush against the top of the row with 18px of dead space beneath —
             measured, not eyeballed. Centring fixes that.

             v17.9.1: the row is pinned to flex-start and the controls carry the
             offset themselves as a transform (DATE_CTRL_DROP), because flipping
             `alignItems` re-resolved the position against whatever height the
             row happened to have in that one frame.

             v18.14.0 (L5): nothing flips any more. The opened Summary used to
             grow this row, so the controls went back to the top on opening;
             its body now lives in the slot under this row, the row's height
             never moves, and the drop holds. See DATE_CTRL_DROP for the numbers. */
          inert={anyModal}
          ref={dateRowRef}
          style={{display:full?"none":"flex",alignItems:"flex-start",gap:8,marginBottom:compact?8:12,flexWrap:"wrap",flexShrink:0}}><nav aria-label="Date" ref={dateNavRef} style={{display:"flex",gap:4,alignItems:"center",transform:dateCtrlShift,transition:dateCtrlMotion}}><button
              onClick={function(){goToDate(stepDate(viewDate,-1));}}
              className="mgt-hover-scale"
              style={mkBtn({minHeight:40,minWidth:40,padding:"6px 10px",fontSize: T.title,background:BTN.quiet})}
              aria-label="Previous day"
              title={"Go to the day before"+keyHint("prevDay")}
              ><ChevronLeftIcon size={IC.chrome} /></button><button
              onClick={function(){goToDate(stepDate(viewDate,1));}}
              className="mgt-hover-scale"
              style={mkBtn({minHeight:40,minWidth:40,padding:"6px 10px",fontSize: T.title,background:BTN.quiet})}
              aria-label="Next day"
              title={"Go to the day after"+keyHint("nextDay")}
              ><ChevronRightIcon size={IC.chrome} /></button><DateField
              /* v18.0.0 session 7: the weekday inside the pill ("Fri
                 11/09/2026"). The pill's look moved onto DateField's wrapper
                 unchanged; the input's own name rides in inputProps. */
              inputProps={{"aria-label":"Viewed date"}}
              description="Pick the day to show"
              value={viewDate}
              onChange={function(e){goToDate(e.target.value);}}
              style={{fontSize: T.lead,padding:"8px 10px",borderRadius:R.pill,border:"1px solid var(--app-date-border)",background:"var(--app-date-bg)",color:S.text,fontWeight: FW.semi,minWidth:130,minHeight:40,boxSizing:"border-box",boxShadow:"var(--shadow-input)"}} /></nav><div style={{display:"flex",gap:6,alignItems:"center",transform:dateCtrlShift,transition:dateCtrlMotion}}>{clockNote?<span
              title={"Every time here is the restaurant's: "+generalSettings.timeZone+", "+offsetLabel(generalSettings.timeZone)+". This device's clock reads differently."}
              /* The row is top-aligned, so the label takes a control's height
                 to sit on the date pill's centre line. */
              style={{display:"inline-flex",alignItems:"center",minHeight:H.control,fontSize: T.small,fontWeight: FW.semi,color:"var(--text-secondary)",whiteSpace:"nowrap"}}>{clockNote}</span>:null}{/* v19.3.2 (Patryk): each pill in a RowSlot. In a `Presence` they slid in at
              their full width, so the Summary beside them jumped 72px in one frame. A
              slot opens on the Summary's own clock and the two move as one. Null while
              closed, so what leaves is the last thing it said ("1", never "0"). */}<RowSlot show={!isViewToday} gap={6} speed="shift">{isViewToday?null:<button
              onClick={function(){goToDate(todayStr());}}
              className="mgt-hover-scale"
              title={"Go back to today"+keyHint("today")}
              style={mkBtn({minHeight:40,padding:"6px 14px",background:BTN.today})}>Today</button>}</RowSlot>{/* v16.0.0: waitlist badge — lives in the Today slot (to Today's right when
              Today is visible); the flex:1 Summary sibling absorbs the width change.
              Orange = a table currently fits someone waiting; slate = just waiting. */}
            <RowSlot show={dayWaiting.length>0} gap={6} speed="shift">{dayWaiting.length>0?<button
              onClick={function(){setShowWaitlist(true);}}
              aria-label={"Waitlist — "+countLabel(dayWaiting.length,"waiting")+(dayWaitAvail?", a table is free now":"")}
              title={"Open the day's waitlist"+(dayWaitAvail?": a table is free for someone waiting":"")+keyHint("waitlist")}
              className="mgt-hover-scale"
              /* v17.10.0: the waitlist wears the PENDING amber, not the burnt
                 orange it shared with No show / Reassign / Reshuffle / the swap
                 family — a party on the waitlist is a pending thing, and that
                 amber is the app's colour for pending things. See the contrast
                 note at tests/contrast.test.js's EXEMPT_FLOOR: this fill under
                 white text is a recorded exemption, extended to this chrome by
                 Patryk after seeing all three candidate treatments side by side
                 in both themes. */
              style={mkBtn({minHeight:40,padding:"6px 14px",background:dayWaitAvail?BLOCK_BG.pending:BTN.quiet,display:"inline-flex",alignItems:"center",gap:6})}><WaitIcon size={IC.control} />{dayWaiting.length}</button>:null}</RowSlot></div>{/* v18.2.0: the basis is "auto" — the Summary's own ONE-LINE width — where it
              was 360 (and "100%" on a phone). A wrapping row breaks on the basis,
              so at 360 the Summary stayed beside the controls from ~680px up even
              when its numbers needed ~600, and its collapsed card went to two
              lines half empty, with the controls' 9px drop no longer centring
              anything (measured at 720px: 22px off). Now it sits beside them only
              when it fits on one line and takes its own full-width line
              otherwise (Patryk's choice). A phone needs no case of its own: the
              one-line width never fits beside the controls there, and alone on
              its line the card shrinks (minWidth 0) and wraps inside, as before.
              v18.14.0 (L5): the opened body draws in its own row below, so it is
              not in that width at all and the card here never changes height. */}<div ref={summarySlotRef} style={{flexGrow:1,flexShrink:1,flexBasis:"auto",minWidth:0}}>{summaryPanel}</div>{/* v17.9.0: the 🔍/⚙ pair that lived here since v17.0.0 round 8 is
              gone — both buttons moved up into the header row above, each to the
              thing it acts on (see CHROME_BTN). The pair was created to give all
              three views ONE copy of these controls, and that still holds: the
              header is no less shared than the date-nav row was. */}</div><div ref={setSummaryBodySlot} className="mgt-larger" data-summary-body="" inert={anyModal} style={full?{display:"none"}:shellFixed?SUMMARY_SLOT_FIT:{flexShrink:0}} />{full?<FullBar
              date={viewDate} onDate={goToDate} isToday={isViewToday} onToday={function(){goToDate(todayStr());}} slotRef={setBarSlot} isMobile={isMobile} inert={anyModal}
              sections={notifSections} notesOpen={notesOpen} onNotes={function(){setNotesOpen(!notesOpen);}}
              unread={whatsappOn?wa.unreadCount:0} onInbox={function(){setShowInbox(true);}}
              view={activeView} onView={pickView} split={split}
              onSwapSides={swapSides} onToggleDir={toggleSplitDir} canTurn={canTurnSplit} onExitSplit={exitSplit}
              onWalkin={openWalkin} onNew={openNew} onExit={function(k){setFullCard(false,k);}} />:null}{/* v17.5.0: in the fixed shell everything from here down lives in ONE
            scroll region, so the two rows above stay pinned. The banners scroll
            away with the content — they're the pinning scope Patryk chose, and
            several open at once (a 3+ row late banner) would eat the viewport.
            When shellFixed is off this div is a plain, style-less wrapper and
            the page scrolls exactly as it always did. */}
            <main id="mgt-main" tabIndex={-1} style={shellFixed?Object.assign({flex:1,minHeight:0,display:"flex",flexDirection:"column",
              /* v19.0.0: what scrolls in here starts below the header, so an
                 installed app's strip is not over it (index.css, .mgt-edge). */
              "--edge-h":"0px"},
              /* With a split the panes own the scrolling, so this region must
                 NOT scroll — a flex:1 child of an overflowY:auto parent resolves
                 to CONTENT height, which would collapse a top/bottom split. The
                 banners therefore pin here (they scroll away in nav-lock-only
                 mode); they're collapsible and dismissible, so that's affordable. */
              /* v17.5.0 correction — the hover-lift gutter. A scroll container
                 clips at its PADDING box, and CSS can't pair overflow-y:auto
                 with overflow-x:visible (the spec forces the other axis to
                 clip), so the only way to keep the List cards' 1.08 lift intact
                 is to make the scrollport wider than its content. Negative
                 margin + equal padding does exactly that, and in PERCENT it is
                 self-scaling: the lift needs 4% of the card width per side, the
                 card is the content box, so 4% padding is precisely enough at
                 any width. The negative margin puts the content back where it
                 was, so card width and position are unchanged from before. */
              split?{overflow:"hidden"}:{overflowY:"auto",overflowX:"hidden",WebkitOverflowScrolling:"touch",marginInline:"-4%",paddingInline:"4%",paddingBottom:compact?6:12,scrollPaddingTop:SCROLL_CLEAR_RULER}):undefined}>{/* v18.14.0 (H6): the top gap is a child, not padding: Chrome
                  measures `position: sticky` from inside a scroller's padding, so
                  with padding here the stuck ruler left a sliver of rows above it. */}{shellFixed&&!split?<div style={{paddingTop:compact?6:12,flexShrink:0}} />:null}{/* v17.12.0 (review fix): `inert` sits on the two CONTENT
                  children rather than on <main> itself. It was on <main>, and
                  <main> also contains StatusToasts — the app's live region for
                  transient status. `inert` removes a subtree from the
                  ACCESSIBILITY TREE as well as the tab order, so every toast
                  went silent for as long as any modal was open, and the Undo
                  pill inside it stopped being clickable. Both are wrong for
                  the same reason: a floating status layer pinned ABOVE the
                  dialog is not "the page behind the dialog", which is the only
                  thing `inert` is meant to describe. This is the same finding
                  as notifAnnounce living outside <main>, one level down. */}<div inert={anyModal}><Reveal speed="move" show={stripShown}>{/* null, not an empty strip: Reveal caches its last truthy
                  children, so the pane fades out fully drawn instead of blanking a
                  frame and then collapsing an empty box. */}{stripShown?<LargerText><NotificationStrip sections={notifSections} collapseMax={full?Infinity:generalSettings.lateCollapseMax} lidIcon={BellIcon} swapKey={viewDate} told={stripTold} place={viewDate+(timelineUp?" timeline":"")} /></LargerText>:null}</Reveal></div><div style={shellFixed?{position:"relative",flex:1,minHeight:split?0:"auto",display:"flex",flexDirection:"column"}:{position:"relative"}}><LargerText><StatusToasts
                anchorRef={toastAnchorRef}
                /* v19.0.0: 6 and the pill's own 6 clear .mgt-edge's 12px, the
                   installed app's strip over the top of a scrolled page. */
                stickAt={split?0:SP.snug}
                refusal={refusalUp}
                bookingsReady={bookingsReady}
                loadStalled={loadStalled}
                reloading={loadRetry==="asking"}
                resyncing={resyncing}
                reconnect={reconnectShown||outbox.sent?reconnectText(outbox.unsent.late,outbox.sent):""}
                syncFix={syncFix}
                waitAddedShown={waitAddedShown}
                undoInfo={undoInfo}
                onUndo={undoLastAction}
                undoNote={undoInfo&&undoInfo.note?undoInfo.note:""}
                dragMsg={dragMsg}
                /* v19.0.0 phase 10: with nothing open and its action still to
                   come. Under something open, RefusalToast says it. */
                approval={approval&&!approval.opened&&!modalStack.length?approval.text:""}
                reshuffled={reshuffled}
                reshuffledMsg={reshuffledMsg}
                loadShown={loadBannerShown}
                loadMsg={"Connected to the server — "+countLabel(firstLoadCount.current||0,"booking","bookings")+" loaded."} /></LargerText><div
                /* v17.12.0 (review fix): the view — the actual "page behind the
                   dialog" — is what goes inert, not <main>. See the note on the
                   strip wrapper above for why the toast layer above this div
                   must stay live.
                   In the shellFixed layout this wrapper is load-bearing rather
                   than decorative: SlideView takes `fill` and resolves its own
                   flex:1/minHeight:0 against its PARENT, so an intervening plain
                   block would collapse the chain and the panes would size to
                   content. It therefore carries the same three properties.
                   v18.19.0 (iPhone check): only a SPLIT needs the chain to
                   clamp. A single view scrolls in <main>, and clamped it
                   OVERFLOWED this box, so the phone bar's spacer below it
                   landed part-way down the view and the last 49px of every
                   view stayed under the bar, the List's "Completed &
                   cancelled" fold with them. Without a split, this box and the
                   toast anchor above it keep `minHeight: auto` (they grow to
                   their content and still fill a short day), and SlideView
                   takes no `fill`. */
                inert={anyModal}
                style={shellFixed?{flex:1,minHeight:split?0:"auto",display:"flex",flexDirection:"column"}:undefined}><SlideView key={slide.k} dir={slide.dir} fill={shellFixed&&!!split}>{split?<SplitLayout
                dir={split.dir}
                ratio={split.ratio}
                onRatio={setSplitRatio}
                focused={focusedPane}
                onFocus={setFocusedPane}
                paneA={viewEl[split.a]}
                paneB={viewEl[split.b]} />:mainView}</SlideView></div>{/* v18.2.0: room for the phone's bottom bar, so it never covers
                the last card or row. Inside <main>, because in the fixed
                shell <main> is the scroll container; a plain block at the end
                of the page otherwise. */}{isMobile?<div aria-hidden="true" style={MOBILE_BAR_SPACER} />:null}</div></main>{/* v17.12.0: the notification announcer sits OUTSIDE <main>, and that
        is not tidiness. `inert` removes a subtree from the accessibility tree as
        well as from the tab order, so a live region inside an inert region goes
        SILENT — and the things this announces (a failed write, the connection
        dropping, a double-booking appearing) are exactly the ones a modal must
        not suppress. Always mounted; see notifAnnounce. */}<LargerText><RefusalToast msg={permMsg} approved={!!approval&&modalStack.length>0} /></LargerText><div className="mgt-sr-only" role="status" aria-live="polite">{notifAnnounce}</div>{/* v17.14.0: the DAY announcer, a second region rather than a share of the
        one above. They answer different questions and can change in the same
        commit — a date change that also brings a clash into view would have one
        overwrite the other inside a single region, and whichever won would be
        arbitrary. Same placement rules: always mounted, outside <main>. */}<div className="mgt-sr-only" role="status" aria-live="polite">{dayAnnounce}</div><ModalPresence show={!!splitMenuFor}>{/* v18.3.0 (M3): it animates out (PopupShell) */}{splitMenuFor?<SplitMenu
              view={splitMenuFor.view||splitMenuFor} byKey={!!splitMenuFor.byKey}
              onConfirm={confirmSplit}
              sideBySideOk={splitSideBySideOk}
              onClose={function(){setSplitMenuFor(null);}} />:null}</ModalPresence><ModalPresence show={showForm}>{showForm?<BookingFormModal
              form={form}
              setForm={setForm}
              tagList={tagList}
              phonePrefix={generalSettings.phonePrefix}
              editId={editId}
              error={error}
              errorField={errorField}
              bookings={bookings}
              liveBookings={liveBookings}
              tableBlocks={tableBlocks}
              autoOptimizer={autoOptimizer}
              isMobile={isMobile}
              currency={generalSettings.currency}
              vouchers={vouchers}
              vouchersByCode={vouchersByCode}
              vouchersOn={vouchersOn}
              regularMin={generalSettings.regularMin}
              pinnedCountries={generalSettings.pinnedCountries}
              onPickCode={pickPhoneCode}
              today={today}
              nowMins={nowMins}
              swap={swapAffected}
              onSave={function(){save();}}
              onSavePending={function(){save("pending");}}
              onSaveConfirm={function(){save("confirmed");}}
              onClose={requestCloseForm}
              onClearSwap={function(){setSwapAffected(null);}}
              onBookAgain={bookAgain}
              onOpenPrefPicker={function(){setShowPrefPicker(true);}}
              onOpenManualAssign={function(target){setManualTarget(target);}}
              onOpenHistory={function(){setShowHistory(true);}}
              onOpenCustomer={function(query,key){openCustomerCard(query,key);}}
              changed={formChanged}
              gone={formGone}
              covered={showSettings}
              onRequestCancel={function(id){setConfirmCancel(id);}}
              onRequestDelete={function(id){requestDelete(id);}}
              onAddToWaitlist={addFormToWaitlist}
              standingEnabled={standingOn()} />:null}</ModalPresence>{delModal}{manualModal}{walkinModal}{bothModal}{discardModal}{logoutModal}{approvalModal}{schemaBlocked?<div style={{position:"relative",zIndex:350}}><UpdateRequired onRefresh={function(){window.location.reload();}} /></div>:null}{weekModal}{printModal}{prefPickerModal}{waitlistModal}{daySheet}{timelineSheet}<ModalPresence show={showSearch}>{showSearch?<Suspense fallback={null}><SearchPanel bookings={bookings} todayStr={todayStr()} isMobile={isMobile} guestTags={guestTags} tagList={tagList} onPick={function(b){setShowSearch(false);setView("list");if(!filterByTags([b],guestTags,tagList,listTagFilter).length) setListTagFilter(NO_LIST_TAGS);if(b.date===viewDate){setSelectedListId(b.id);const fin=b.status==="completed"||b.status==="cancelled";setShowFinished(fin);bumpListFocus();}else{pendingSelectRef.current=b.id;goToDate(b.date);}}} onClose={function(){setShowSearch(false);}} onBookAgain={function(b){setShowSearch(false);bookAgain(b);}} /></Suspense>:null}</ModalPresence><ModalPresence show={!!blockTarget}>{blockTarget?<BlockModal
          tableId={blockTarget}
          date={viewDate}
          blocks={tableBlocks}
          /* v19.0.0 phase 10: through the ref, because an approval runs the
             dialog's press again later, and `saveBlocks` is handed the WHOLE
             list: an older render's would drop a block made since. */
          onSave={function(block,again){return actionsRef.current.addBlock(block,again);}}
          onRemove={function(block,again){return actionsRef.current.removeBlock(block,again);}}
          onDirty={setBlockDirty}
          onClose={requestCloseBlock} />:null}</ModalPresence><ModalPresence show={!!confirmCancel}>{confirmCancel?<Overlay /* @static-height one sentence, worked out when it opens, and three buttons */ onClose={function(){setConfirmCancel(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              title={"Keep the booking as it is"+keyHint("close")}
              onClick={function(){setConfirmCancel(null);}}>Back</button><button
              onClick={function(){if(!armSettled())return;doCancelBooking(confirmCancel,true);setShowForm(false);}}
              title="Cancel the booking as a no-show, which counts against the guest's number"
              className="mgt-hover-scale"
              style={mkSolidBtn(BTN.orange,{display:"inline-flex",alignItems:"center",gap:6})}><NoShowIcon size={IC.control} />No show</button><button
              onClick={function(){if(!armSettled())return;doCancelBooking(confirmCancel,false);setShowForm(false);}}
              title="Cancel the booking, freeing its tables"
              className="mgt-hover-scale"
              style={mkSolidBtn(BLOCK_BG.cancelled)}>Cancel booking</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Cancel booking?</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>{cancelWords(cancelBooked,autoOptimizer)}</div></Overlay>:null}</ModalPresence><ModalPresence show={!!confirmKitchen}>{confirmKitchen?<Overlay /* @static-height one sentence, computed when it opens and not after */ onClose={function(){setConfirmKitchen(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              title={"Go back without saving, to change the time"+keyHint("close")}
              onClick={function(){setConfirmKitchen(null);}}>Back</button><button
              onClick={function(){const isW=confirmKitchen==="walkin";setConfirmKitchen(null);if(isW) doSaveWalkin();else doSave();}}
              title={"Save anyway, with the kitchen this busy"+keyHint("confirm")}
              className="mgt-hover-scale"
              style={mkSolidBtn("var(--app-warn-solid)")}>Confirm</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:"var(--warn-text)"}}>Kitchen may be busy</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:12}}>{"There are already "+(confirmKitchen==="walkin"?(function(){const wf=walkinForm;const t=wf.time||nowTime();const d=wf.customDur||getDur(Number(wf.size)||2);const l=getKitchenLoad(bookings,todayStr(),t,d,null);return countLabel(l.starts,"booking","bookings")+" with "+guestsLabel(l.guests);})():(function(){const f=formRef.current;const d=f.customDur||getDur(Number(f.size)||2);const l=getKitchenLoad(bookings,f.date,f.time,d,editId);return countLabel(l.starts,"booking","bookings")+" with "+guestsLabel(l.guests);})())+" starting at this time. Go back to pick another time, or confirm to proceed anyway."}</div></Overlay>:null}</ModalPresence><ModalPresence show={!!voucherAsk}>{voucherAsk&&vouchersByCode[normalizeCode((bookings.find(function(x){return x.id===voucherAsk.id;})||{}).voucherCode)]?<VoucherRedeemModal
              voucher={vouchersByCode[normalizeCode((bookings.find(function(x){return x.id===voucherAsk.id;})||{}).voucherCode)]}
              booking={bookings.find(function(x){return x.id===voucherAsk.id;})}
              currency={generalSettings.currency}
              settle={voucherAsk.from==="settle"}
              onRedeem={function(amount){settleVoucher(amount);}}
              onSkip={function(){if(voucherAsk.from==="settle")setVoucherAsk(null);else settleVoucher(0);}}
              onClose={function(){setVoucherAsk(null);}} />:null}</ModalPresence><ModalPresence show={!!voucherBack}>{voucherBack&&vouchersByCode[normalizeCode((bookings.find(function(x){return x.id===voucherBack.id;})||{}).voucherCode)]?<Overlay /* @static-height two fixed sentences and two buttons */ onClose={function(){setVoucherBack(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              title="Leave the amount spent from the voucher"
              onClick={function(){settleVoucherBack(false);}}>Keep redeemed</button><button
              onClick={function(){settleVoucherBack(true);}}
              title="Put the amount this visit used back on the voucher"
              className="mgt-hover-scale"
              style={mkSolidBtn(S.accent)}>Restore to voucher</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Restore the voucher?</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:12}}>{(function(){
              const b=bookings.find(function(x){return x.id===voucherBack.id;})||{};
              const v=vouchersByCode[normalizeCode(b.voucherCode)];
              const amt=v&&v.redemptions&&v.redemptions[voucherBack.id]?v.redemptions[voucherBack.id].amount:0;
              const why=voucherBack.from==="delete"?"You are deleting this booking":"You are moving it back out of Completed";
              return "This visit redeemed "+money(amt,generalSettings.currency)+" of voucher "+formatCode(v?v.code:"")+". "+why+" — restore that amount to the voucher, or keep it redeemed?";
            })()}</div><div style={{fontSize: T.small,color:S.sub}}>{voucherBack.from==="delete"?"Restoring puts the balance back. Keeping it redeemed leaves the amount spent against a booking that will no longer exist. The booking is deleted either way.":"Restoring puts the balance back and removes this visit from the voucher’s history. Keeping it redeemed leaves the record as it is."}</div></Overlay>:null}</ModalPresence><ModalPresence show={!!seatNote}>{seatNote?<SeatNoteModal note={seatNote} onClose={function(){setSeatNote(null);}} />:null}</ModalPresence><ModalPresence show={!!seatClash}>{seatClash?<SeatClashModal clash={seatClash} onComplete={seatAfterClearing} onAnyway={seatAnyway} onBack={function(){setSeatClash(null);}} />:null}</ModalPresence><ModalPresence show={!!voucherCarry}>{voucherCarry?<VoucherCarryModal carry={voucherCarry} currency={generalSettings.currency} onMove={doVoucherCarry} onNotNow={function(){setVoucherCarry(null);}} />:null}</ModalPresence><ModalPresence show={confirmReshuffle}>{confirmReshuffle?<Overlay /* @static-height its sentences and buttons are set when it opens and it is up for one decision */ onClose={function(){setConfirmReshuffle(false);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              title={"Leave every booking where it is"+keyHint("close")}
              onClick={function(){setConfirmReshuffle(false);}}>Back</button>{/* v18.17.0 (B): offered only when the day has locks to take off. */}{reshuffleLocked>0?<button
              onClick={function(){if(!armSettled())return;setConfirmReshuffle(false);forceReshuffle(true);}}
              title="Take the locks off the day's locked bookings, then re-seat every unlocked booking"
              className="mgt-hover-scale"
              style={mkSolidBtn(BTN.orange)}>{"Reshuffle and unlock "+reshuffleLocked}</button>:null}<button
              onClick={function(){if(!armSettled())return;setConfirmReshuffle(false);forceReshuffle();}}
              title={"Re-seat the day's unlocked bookings; locked and seated ones stay"+keyHint("confirm")}
              className="mgt-hover-scale"
              style={mkSolidBtn(BTN.orange)}>Reshuffle</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:"var(--warn-text)"}}>{/* v18.18.0 commit 16: away from today it names the day, and the seated
              sentence is today's alone, the one day that can have seated parties. */}{"Reshuffle all bookings"+(viewDate===today?"":" on "+formatDay(viewDate))+"?"}</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:reshuffleLocked>0?8:18}}>{"Confirmed bookings may be moved to different tables to improve efficiency."+(viewDate===today?" Seated bookings will not be moved.":"")}</div>{reshuffleLocked>0?<div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>{countLabel(reshuffleLocked,"booking is locked","bookings are locked")+" to tables. Reshuffle does not move a locked booking, unless you unlock it here."}</div>:null}</Overlay>:null}</ModalPresence><ModalPresence show={showSettings}>{// v14 preview 3: Settings modal. Opened by the cog icon in TimelineView's
        // legend row or by pressing `?` anywhere no modal is open.
        // v14 preview 7: now tabbed (General / Reminders / Shortcuts). Tab state
        // resets to 'general' on close so reopens feel fresh.
        showSettings?<Overlay plainText /* @static-height the tab body eases inside SettingsContent's own AutoHeight watch={cur} */ onClose={requestCloseSettings} maxWidth={SETTINGS_CARD_W} header={<><ModalTitle background="var(--app-btn-grey-strong)">Settings</ModalTitle><div ref={setSettingsTabsSlot} style={{marginTop:12}} /></>} footer={/* v18.19.1 (Patryk): three columns, so the Undo pill is centred on the
              dialog while it fits and Close keeps the right column; the pill never
              covers it.
              v18.20.0 (Patryk): on a phone the row is always the height of a
              TWO-LINE pill, so a step arriving never grows the dialog by 6px
              (measured at 375 wide: Close 40, the pill 46). Wider, the pill is one
              line and fits the 40 Close already sets. */<div style={{display:"grid",gridTemplateColumns:"1fr auto 1fr",alignItems:"center",columnGap:8,minHeight:isMobile?46:undefined /* @canvas */}}><div style={{gridColumn:2,minWidth:0}}><SettingsUndoToast pill={settingsUndo.pill} onUndo={settingsUndo.undo} /></div><button
              className="mgt-hover-scale"
              style={{...mkBtn({minHeight:40,padding:"8px 18px",background:BTN.quiet}),gridColumn:3,justifySelf:"end"}}
              title={"Close Settings, asking first if a box holds an unsaved change"+keyHint("close")}
              onClick={requestCloseSettings}>Close</button></div>}><Suspense fallback={null}><SettingsContent
            tabsSlot={settingsTabsSlot}
            appVersion={__APP_SIGNATURE__.version}
            onDirty={setSettingsDirty}
            isDark={isDark}
            onToggleDark={settingsUndo.save.dark}
            autoTheme={themePref===undefined}
            onToggleAutoTheme={settingsUndo.save.autoTheme}
            appWidth={appWidth}
            onSetAppWidth={settingsUndo.save.appWidth}
            appWidthFit={appWidthFit}
            onToggleAppWidthFit={settingsUndo.save.appWidthFit}
            reduceMotion={reduceMotion}
            onToggleReduceMotion={settingsUndo.save.reduceMotion}
            swEnabled={swEnabled}
            onToggleSw={settingsUndo.save.sw}
            navLocked={navLocked}
            onToggleNavLock={settingsUndo.save.navLock}
            splitEnabled={splitEnabled}
            onToggleSplitEnabled={settingsUndo.save.splitEnabled}
            planGestures={planGestures}
            planAvail={planAvail}
            onTogglePlanAvail={settingsUndo.save.planAvail}
            onTogglePlanGestures={settingsUndo.save.planGestures}
            fitHeight={fitHeight}
            onSetFitHeight={settingsUndo.save.fitHeight}
            tlSettings={tlSettings}
            onSetTlSetting={settingsUndo.save.tlSetting}
            largeText={largeText}
            onToggleLargeText={settingsUndo.save.largeText}
            indoorTint={indoorTint}
            onToggleIndoorTint={settingsUndo.save.indoorTint}
            cellBook={cellBook}
            onToggleCellBook={settingsUndo.save.cellBook}
            vibrateOnDrag={vibrateOnDrag}
            onToggleVibrate={settingsUndo.save.vibrate}
            dragHold={dragHold}
            onSetDragHold={settingsUndo.save.dragHold}
            weekHours={weekHours}
            onSaveDayHours={settingsUndo.save.dayHours}
            onSaveAllDays={settingsUndo.save.allDays}
            exceptions={hourExceptions}
            onOpenSpecialDay={function(id){openSpecialDay(null,id||null);}}
            weekRange={weekRange()}
            splitHour={dayShifts.split}
            shiftsEnabled={dayShifts.enabled}
            onSaveShifts={settingsUndo.save.shifts}
            optimizerCutoff={optimizerSettings.cutoff}
            optimizerAutoSwitch={optimizerSettings.autoSwitch}
            onSaveOptimizer={settingsUndo.save.optimizer}
            bookingDefaults={bookingDefaults}
            onSaveBookingDefaults={settingsUndo.save.bookingDefaults}
            generalSettings={generalSettings}
            onSaveGeneralSettings={settingsUndo.save.general}
            onBackup={doBackup}
            backupStatus={backupStatus}
            recurring={recurring}
            onSetRecurringEnabled={settingsUndo.save.recurringEnabled}
            onSetRecurringHorizon={settingsUndo.save.recurringHorizon}
            onUpdateRule={settingsUndo.save.updateRule}
            onRemoveRule={settingsUndo.save.removeRule}
            layout={layout}
            onSaveLayout={settingsUndo.save.layout}
            bookings={bookings}
            waitlist={waitlist}
            onDeleteCustomer={deleteCustomer}
            guestTags={guestTags}
            onSetCustomerTag={settingsUndo.save.customerTag}
            vouchers={vouchers}
            voucherDefaults={voucherDefaults}
            onIssueVoucher={issueFromSettings}
            onVoidVoucher={settingsUndo.save.voidVoucher}
            onSaveVoucherDefaults={settingsUndo.save.voucherDefaults}
            tagList={tagList}
            onSaveTagList={settingsUndo.save.tagList}
            tagError={tagError}
            onClearTagError={clearTagError}
            tab={settingsTab}
            setTab={setSettingsTab}
            can={can}
            isAdmin={isAdmin}
            myUid={uid}
            roleRows={roleRows}
            roles={roles}
            enforceRoles={enforceRoles}
            onSetEnforceRoles={settingsUndo.save.enforceRoles}
            modules={modules}
            hasModule={hasModule}
            onSetModule={settingsUndo.save.module}
            moduleWarning={moduleWarning}
            onSetRole={settingsUndo.save.role}
            onRemoveUser={removeUser}
            onInvite={inviteUser}
            onWithdrawInvite={withdrawInvite}
            onApplyInvite={applyInvite}
            onOpenCapabilities={setRolesFor}
            onOpenActivity={function(){setActivityOpen(true);}}
            newCrashes={crashes.count}
            moreCrashes={crashes.more}
            customerSeek={customerSeek}
            customerSeekKey={customerSeekKey}
            activityRetentionDays={activityRetentionDays}
            onSetActivityRetention={settingsUndo.save.activityRetention}
            waRetentionDays={waRetentionDays}
            onSetWaRetention={settingsUndo.save.waRetention}
            pinLock={pinLock}
            onSetPinLock={settingsUndo.save.pinLock}
            presence={presenceDevices}
            presenceKey={presenceKey}
            online={isOnline}
            onLockAllPin={lockAllPin}
            reminders={reminders}
            onAddReminder={openNewReminder}
            onEditReminder={openEditReminder}
            onDeleteReminder={deleteReminder}
            onToggleReminder={settingsUndo.save.reminderToggle}
            waSettings={waSettings}
            onSaveWaSettings={settingsUndo.save.waSettings}
            waLink={wa.waLink} /></Suspense></Overlay>:null}</ModalPresence><ModalPresence show={!!confirmReminderDel}>{// v14 p7 fix: in-app reminder-delete confirmation (replaces broken
        // window.confirm which is blocked in sandboxed preview environments).
        // Renders on top of Settings in DOM order so it visually covers the list.
        confirmReminderDel?<Overlay /* @static-height one fixed sentence and two buttons */ onClose={function(){setConfirmReminderDel(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              title={"Keep the reminder"+keyHint("close")}
              onClick={function(){setConfirmReminderDel(null);}}>Back</button><button
              onClick={function(){if(armSettled())doDeleteReminder(confirmReminderDel);}}
              title={"Delete the reminder for good"+keyHint("confirm")}
              className="mgt-hover-scale"
              style={mkDangerConfirm()}><TrashIcon size={IC.control} />Delete</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Delete reminder?</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>This reminder will be permanently removed.</div></Overlay>:null}</ModalPresence><ModalPresence show={!!reminderEditor}>{// v14 p7: Reminder editor modal — sits on top of Settings (z=250 vs 200).
        reminderEditor?<ReminderEditor
          draft={reminderEditor.draft}
          setDraft={function(d){setReminderEditor(function(prev){return prev?Object.assign({},prev,{draft:d,refused:""}):null;});}}
          onSave={settingsUndo.save.reminderSave}
          onCancel={requestCloseReminderEditor}
          changed={reminderChanged}
          gone={reminderGone}
          refused={reminderEditor.refused}
          isNew={reminderEditor.id==="new"} />:null}</ModalPresence><ModalPresence show={!!specialDay}>{/* v18.10.0: the special-day editor. Opened from Settings too, so it
          stacks above it the way the reminder editor does (z=250 vs 200). */
        specialDay?<div style={{position:"relative",zIndex:250}}><Suspense fallback={null}><SpecialDayModal
          initial={specialDay}
          exceptions={hourExceptions}
          bookings={bookings}
          today={todayStr()}
          onSave={function(id,d){return settingsUndo.save.specialDay(id,d)||false;}}
          onRemove={function(id){return settingsUndo.save.removeSpecialDay(id)||false;}}
          onDirty={setSpecialDirty}
          onClose={function(done){if(done)setSpecialDay(null);else requestCloseSpecialDay();}} /></Suspense></div>:null}</ModalPresence>{/* v18.0.0 phase 5 review: `whatsappOn &&`, not `showInbox`
          alone. Gating only the ENTRY POINTS left an inbox that was already open
          when an admin switched the module off still mounted — reachable,
          because `?` opens Settings above the `anyModal` guard, so Admin is one
          keystroke away with the inbox up. Its listeners are detached by then,
          so it would render the last-loaded conversations, with live Send and
          Delete controls, for a module the restaurant has turned off. */}<ModalPresence show={whatsappOn&&showInbox}>{whatsappOn&&showInbox?<Suspense fallback={null}><InboxPanel
          conversations={wa.conversations}
          contacts={wa.contacts}
          waLink={wa.waLink}
          tagList={tagList}
          draftOwner={uid}
          messages={wa.messagesMap}
          watchMessages={wa.watchMessages}
          templates={wa.templates}
          bookings={bookings}
          onTop={topModalId==="inbox"}
          initialActiveKey={returnToInboxKey}
          regularMin={generalSettings.regularMin}
          query={waQuery} setQuery={setWaQuery} needsAction={waNeedsAction} setNeedsAction={setWaNeedsAction}
          onClose={closeInbox}
          onSend={wa.handleSendReply}
          onSendMedia={wa.sendMedia}
          onAccept={wa.handleAcceptDraft}
          onDismiss={wa.handleDismissDraft}
          onSaveTemplates={wa.saveTemplates}
          onMarkRead={wa.handleMarkRead}
          onArchive={wa.handleArchive}
          onUnarchive={wa.handleUnarchive}
          onMute={wa.handleMute}
          onDelete={wa.handleDeleteConversation}
          onBulkArchive={wa.bulkArchive}
          onBulkUnarchive={wa.bulkUnarchive}
          onBulkDelete={wa.bulkDeleteConversations}
          onCancelLinkedBooking={wa.handleCancelLinkedBooking}
          onOpenLinkedBooking={wa.handleOpenLinkedBooking}
          onDismissAcceptedBadge={wa.handleDismissAcceptedBadge}
          onMarkIntentHandled={wa.handleMarkIntentHandled}
          onResend={wa.handleResend}
          onApplyModify={wa.handleApplyModify}
          onRecheck={wa.recheckConversation}
          onOpenPhoto={function(phoneKey,msg){setWaPhoto({phoneKey:phoneKey,msg:msg});}}
          liveBookings={liveBookings} tableBlocks={tableBlocks} autoOptimizer={autoOptimizer}
          waitlist={waitlist} onAddToWaitlist={addDraftToWaitlist}
          onOpenSim={WA_SANDBOX?function(){setShowSim(true);}:null} /></Suspense>:null}</ModalPresence>{confirmArchive?(function(){
          const conv=wa.conversations.find(function(c){return c.phoneKey===confirmArchive;});
          const bk=conv&&conv.acceptedBookingId?bookings.find(function(b){return b.id===conv.acceptedBookingId;}):null;
          return <Overlay /* @static-height one sentence, chosen from the linked booking when it opens and not after */ onClose={function(){setConfirmArchive(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              title={"Keep the conversation where it is"+keyHint("close")}
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              onClick={function(){setConfirmArchive(null);}}>Back</button><button
              onClick={function(){if(!armSettled())return;wa.doArchive(confirmArchive);setConfirmArchive(null);}}
              title={"Archive the conversation"+(bk?", leaving its booking as it is":"")}
              className="mgt-hover-scale"
              style={mkSolidBtn(BTN.orange,{minHeight:H.touch})}>Archive anyway</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Archive conversation?</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>{bk?("This conversation is linked to a booking on "+formatDay(bk.date)+" at "+bk.time+". Archiving won't cancel the booking."):"Archive this conversation?"}</div></Overlay>;
        })():null}{confirmDeleteConv?<Overlay /* @static-height one fixed sentence and two buttons */ onClose={function(){setConfirmDeleteConv(null);}} footer={<div style={{display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><button
              className="mgt-hover-scale"
              title={"Keep the conversation"+keyHint("close")}
              style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
              onClick={function(){setConfirmDeleteConv(null);}}>Back</button><button
              onClick={function(){if(armSettled())wa.doDeleteConversation(confirmDeleteConv);}}
              title="Delete the conversation and its messages for good"
              className="mgt-hover-scale"
              style={mkDangerConfirm()}><TrashIcon size={IC.control} />Delete</button></div>}><h2 style={{fontSize: T.title,fontWeight: FW.bold,margin:0,marginBottom:8,color:S.text}}>Delete conversation?</h2><div style={{fontSize: T.lead,color:S.text,marginBottom:18}}>This permanently removes the conversation and its messages. This cannot be undone.</div></Overlay>:null}{WA_SANDBOX?(showSim?<Suspense fallback={null}><WaSimulator
          ctx={{waSettings:waSettings,conversations:wa.conversations,messagesMap:wa.messagesMap,watchMessages:wa.watchMessages,upsertConversation:wa.upsertConversation,patchConversation:wa.patchConversation,appendMessage:wa.simAppendMessage,saveBookings:saveBookings,clearAllWaData:wa.clearAllWaData,simFailNextSend:wa.simFailNextSend,patchMessage:wa.patchMessage,contacts:wa.contacts,waLink:wa.waLink,simSetContacts:wa.simSetContacts}}
          onClose={function(){setShowSim(false);}} /></Suspense>:null):null}{/* v18.8.0: the photo viewer, after the simulator so it paints above it (MODAL_Z ranks it so) */}<ModalPresence show={!!waPhoto}>{waPhoto?<Suspense fallback={null}><PhotoViewer photo={waPhoto} onClose={function(){setWaPhoto(null);}} /></Suspense>:null}</ModalPresence><ModalPresence show={!!rolesFor}>{// v18.0.0 phase 3: the capability grid — opened from the Admin tab, so it
        // must sit above the Settings overlay. Same idiom as ReminderEditor:
        // `position` + `z-index` makes a stacking context and the subtree
        // stacks there whatever its fixed children declare, so `Overlay` is
        // reused untouched rather than a second hand-written scrim being
        // invented (tests/a11y.test.js allows --scrim in exactly one file).
        rolesFor?<div style={{position:"relative",zIndex:255}}><Suspense fallback={null}><RolesModal
          rows={roleRows}
          selectedUid={rolesFor}
          myUid={uid}
          onSelect={setRolesFor}
          onToggleCap={settingsUndo.save.capability}
          onClose={function(){setRolesFor(null);}} /></Suspense></div>:null}</ModalPresence><ModalPresence show={!!activityOpen}>{// v18.0.0 session 8: the activity log — opened from the Admin tab, so it
        // sits above the Settings overlay on the same idiom as the capability
        // grid beside it: a positioned wrapper makes the stacking context and
        // `Overlay` is reused untouched.
        activityOpen?<div style={{position:"relative",zIndex:255}}><Suspense fallback={null}><ActivityLogModal
          fromDay={activityFromDay}
          toDay={activityToDay}
          onSetFromDay={setActivityFrom}
          onSetToDay={setActivityTo}
          badDay={activityBadDay}
          backwards={activityBackwards}
          rows={activityRows}
          loading={activityLoading}
          loadingMore={activityLoadingMore}
          hasMore={activityHasMore}
          onLoadOlder={activityLoadOlder}
          canClear={isAdmin}
          clearBusy={activityClearing}
          clearMsg={activityClearMsg}
          onClearRange={doClearActivity}
          onDownload={doDownloadActivity}
          canDownloadCrashes={can("dataExport")}
          onDownloadCrashes={doDownloadCrashes}
          newCrashes={crashes.count}
          moreCrashes={crashes.more}
          onCrashesSeen={markCrashesSeen}
          onOpenCustomer={openCustomerByName}
          retentionText={retentionLabel(activityRetentionDays)}
          bookings={bookings}
          roles={roles}
          onOpenBooking={function(id){const b=bookings.find(function(x){return x.id===id;});if(!b) return;setActivityOpen(null);closeSettings();openEdit(b);}}
          onClose={function(){setActivityOpen(null);}} /></Suspense></div>:null}</ModalPresence>{historyPopup}</div></div></LargeText.Provider>
  );
}


// ── v18.3.1: the theme while nobody is signed in ─────────────────────────────
// `useThemeMode` lived only in BookingApp, so the login screen (and the auth
// check before it) followed nothing live: it kept the theme the no-flash script
// chose until a reload, and its status-bar metas kept index.html's per-scheme
// values, so a device saved as "light" on a dark OS showed a dark status bar
// over a light login screen. This mounts the same hook with the same device
// preference (`readThemePref`, the localStorage key the account's choice is
// mirrored into) for exactly as long as the signed-out branch renders. A
// COMPONENT, not a hook call in App: App stays mounted under BookingApp, and a
// second live instance there would follow the OS over the account's explicit
// choice. Mounting and unmounting with the branch means the two never overlap.
function SignedOutTheme(){
  useThemeMode(readThemePref());
  return null;
}

// ── Auth Wrapper ──────────────────────────────────────────────────────────────
// The words while Firebase reads the sign-in at boot, on the app's ground.
const BOOT_STYLE={background:"var(--bg-app)",minHeight:"100dvh",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"var(--font-app)",color:S.text,fontSize: T.lead};
// The same words inside the lock's cover, which is already the full screen.
const COVER_WAIT={margin:"auto",fontSize: T.lead};

export default function App(){
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(true);
  useEffect(function(){
    const unsub=onAuthStateChanged(auth,function(u){
      if(startsAfresh(u)){setChecking(true);return;}
      setUser(u);setChecking(false);
    });
    return unsub;
  },[]);
  // v19.0.0 phase 4: PIN login. On a PIN device the app is covered until a
  // person unlocks it (`coverOf`, lib/lock-screen.js), and the cover is App's,
  // so it outlives the remount a person switch causes. Every other device
  // takes the branches it always took: Loading, the login screen, the app.
  const pin=usePinLock(user,checking);
  const [draft,setDraft]=useState(null);
  // The cover fades in only over an app that was on screen. A cover that is up
  // from the first frame (a PIN device opening) is simply there: fading it in
  // would show the app under it for a quarter of a second. So is the hold's, on a
  // device that was asleep.
  const [bootCover,setBootCover]=useState(pin.covered);
  if(bootCover&&!pin.covered) setBootCover(false);
  useEffect(function(){if(pin.pinOn){LockScreen.preload();ApprovalModal.preload();}},[pin.pinOn]);
  // A draft belongs to a mounted BookingApp; with none mounted there is none.
  const draftNow=user?draft:null;

  let app;
  // v17.6.0: `key={user.uid}` remounts BookingApp on an account switch, so a
  // previous user's per-device state can't survive into the next session; the
  // uid also feeds useUserPrefs' per-account node.
  if(user) app=<BookingApp uid={user.uid} key={user.uid} locked={pin.covered} pinOn={pin.pinOn} pinHeld={pin.held} pinOnline={pin.online} onDraft={setDraft} />;
  else if(pin.pinOn) app=null;
  else if(checking) app=<div style={BOOT_STYLE}><BusyMark />Loading…</div>;
  else app=<LoginScreen />;
  return (
    <>
      {user?null:<SignedOutTheme />}
      {/* v19.0.0 (/security-review): everything the app draws is closed under the
          lock, not only covered (UnderLock.jsx). The cover stays outside it. */}
      <UnderLock locked={pin.covered}>{app}</UnderLock>
      <ModalPresence show={pin.covered}>{pin.covered?(
        <LockCover fadeIn={!bootCover&&!pin.held}>{pin.screen?(
          <Suspense fallback={null}><LockScreen state={pin.state} user={user} online={pin.online} draft={draftNow} /></Suspense>
        ):<div style={COVER_WAIT}><BusyMark />{pin.held?"Reconnecting…":"Loading…"}</div>}</LockCover>
      ):null}</ModalPresence>
    </>
  );
}
