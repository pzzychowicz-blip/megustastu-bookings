// src/components/BookingFormModal.jsx
//
// Phase E1 (v14.1.12): The booking form modal extracted from BookingApp.
// First component-shape extraction since Phase B5. Mirrors the controlled-
// component pattern established by WalkinForm: form draft + lifecycle live
// in the parent, this component renders the view and fires callbacks.
//
// Props:
//   form, setForm, editId, error           form draft (controlled)
//   bookings, liveBookings, tableBlocks    data for availability + edit lookups
//   autoOptimizer, isMobile                runtime context
//   onSave                                 kitchen-load wrapper around doSave
//   onClose                                close form modal
//   onClearSwap                            clear swapAffected state
//   onBookAgain(sourceBooking)             open new-booking form pre-filled
//   onOpenPrefPicker                       show PrefPickerModal
//   onOpenManualAssign(targetIdOrNew)      show ManualModal; "__new__" or editId
//   onOpenHistory                          show HistoryPopup
//   onOpenCustomer(query, key)             Settings → Customers over the form, on
//                                          this guest's card, opened (v19.0.3)
//   onRequestCancel(bookingId)             show confirm-cancel overlay
//   onRequestDelete(bookingId)             show the SAME confirm-delete overlay
//                                          the List's Delete uses (v17.10.0)
//
// The component reads no React hooks — it's a pure render function whose
// outputs depend only on its props. Derivations (formAvail, tablesBtn,
// kitchenSection, etc.) compute fresh each render, matching pre-E1 semantics.
//
// What stays in BookingApp:
//   • form / editId / error / swapAffected / etc. state
//   • doSave / save / openNew / openEdit / bookAgain / manualAssign /
//     doCancelBooking handlers
//   • formRef mirror effect + auto-clear-error effect
//   • delModal / manualModal / prefPickerModal / historyPopup mounts
//     (manualModal and prefPickerModal are triggered FROM this component
//     via callback props, but RENDERED by BookingApp — same vertical
//     ordering as today, no z-index changes)
//   • manualBooking IIFE (feeds the stayed-in-parent ManualModal)

import { useRef, useState, useMemo, useEffect } from "react";
import { KITCHEN_TABLE_LIMIT, STATUS_BTN_BG, BLOCK_INK, S, BTN, R, M, hoursFor, INDOOR, OUTDOOR, T, FW, H, IC, SP, exitHold } from "../lib/constants";
import {
  getDur, toMins, toTime,
  trialFits, findTimes, formatSugg, earliestOffer,
  getKitchenLoad, findKitchenFriendlyTimes, startingPhrase,
  optimizerActiveFor, seatingClosed,
  // v18.0.0 session 10: the predicate `applyOpt` itself branches on, so the
  // preview asks "will the optimiser choose these tables?" with the optimiser's
  // own helper rather than a second spelling of it.
  isLocked,
  // v18.0.0 session 8 (item 3): what the form previews must agree with.
  // v18.3.2: `tablesKept` is the save's own question (status OR hand-placed).
  tablesPinned, tablesKept,
  // v18.0.0 session 9: …and the other half of agreeing with it — `doSaveEdit`
  // keeps the tables it has when they are still free for the new window, so the
  // preview has to ask the SAME question with the SAME helper.
  tablesFreeFor,
  // v18.0.0 session 8 (C7): the Time field's max is the last START, not close.
  lastStartMins,
  // v18.2.0 (C2): "4 guests", never "4 pax".
  guestsLabel,
  // v18.2.0 phase 77: any other count and its word, joined the same way.
  countLabel,
  // v18.14.0 (H4): the refusal that carries the pinned codes.
  NO_CODE_REFUSAL,
  // v18.19.0: who may be booked again — the one answer every door asks.
  bookAgainOffered
} from "../lib/booking-logic";
import { codeColumns, pinnedCodes } from "../lib/phone-countries";
// v18.3.3: and what the save will say about the tables it keeps — v18.3.4 moved
// it beside the save, where it reads the save's own window (`editWindow`).
import { keptRefusal, pickedRefusal } from "../lib/booking-save";
// v18.0.0 session 8 (C7): one weekday list — this file had two copies of it.
import { WEEKDAY_LONG, formatDay } from "../lib/day";
import { stepPress } from "../lib/keyboard";
import { normalizePhone, formatPhone, hasRealPhone, customerIndex, searchCustomers, searchGuestsByName, matchCustomerFor, identityKey, findPhoneOverlaps, regularChipLabel, DEFAULT_REGULAR_MIN } from "../lib/customers";
import { ALERT_TONES, BusyMark, Overlay, ModalTitle, Fld, DateField, InlineAlert, OutlineChip, Section, RowSlot, TurnChevron, Toggle, mkInp, mkArea, mkSel, mkBtn, mkSolidBtn, AutoHeight, Reveal, Presence } from "./atoms";
import { AvailLine } from "./AvailLine";
import { TimeChip } from "./TimeChip";
import { AlertPanel, AlertRow } from "./AlertPanel";
import { NOTIF_GUTTER, NOTIF_PAD_X } from "./NotificationStrip";
import { ChevronRightIcon, AssignIcon, StarIcon, WaitIcon, StatusIcon, NoShowIcon, DoubleCheckIcon, ClashIcon, ClosedIcon, AlertIcon, HistoryIcon, TrashIcon, BookAgainIcon } from "./Icons";
import { useDeferredCompute } from "../hooks/useDeferredCompute";
import { TablesPreview } from "./TablesPreview";
import { DurationReset } from "./DurationReset";
import { useLineBand } from "../hooks/useLineBand";
import { useAcRow, AC_ROW } from "../hooks/useAcRow";
import { AcMenu } from "./AcMenu";
import { VoucherPicker } from "./VoucherPicker";
import { PhoneField } from "./PhoneField";
import { ActionMenu } from "./ActionMenu";
// v18.18.0: the phone refusal's "Other code…".
import { CountryPicker } from "./CountryPicker";
// v18.0.0 session 8 (item 2b): a recognised guest's own open vouchers, plus the
// two predicates the "carried from" note is derived with.
import { guestOpenVouchers, normalizeCode, isUnsettled } from "../lib/vouchers";
import { matchesIdentity, guestTagBase } from "../lib/customers";
import { enteredPhone } from "../lib/booking-fields";
import { cleanTagIds, editTagIds, toggleTagEdit } from "../lib/tags";
import { keyHint } from "../lib/shortcuts";
import { TagChips } from "./TagChips";

// v16.3.0: weekday names for the "Repeat weekly" hint (UTC getUTCDay order).
// v18.0.0 session 8: WEEKDAY_NAMES is gone — the list lives in lib/day.js, and
// this file held BOTH a named copy and an inline one twelve lines apart.

// v17.12.0: the id the error message renders under and the invalid field points
// at. A module const, not an export — a plain const export from a component
// file trips `react-refresh/only-export-components`, which is a lint ERROR and
// a hard CI gate. Only one modal is ever mounted at a time, so a fixed id
// cannot collide; useId() would be the answer if that stopped being true.
const FORM_ERROR_ID = "mgt-form-error";
// v19.1.0 (commit 19): the longest the window waits for its first answers, in ms.
const OPEN_WAIT_MAX = 1000;
// A footer is what makes an Overlay a footed card, so the waiting one has an empty one.
const NO_FOOTER_YET = <span />;
// v18.18.0: the phone refusal's "Other code…" pill, a row as wide as the codes above
// it and as tall as they are, its words at the left and the ▾ at the right.
const OTHER_CODE = { width: "100%", height: H.control, padding: "0 12px", justifyContent: "space-between" };
// v18.14.0 (correction 29, Patryk): every status the form's row can offer, in the
// order `statusTargets` offers them, so each keeps its place and eases out and in.
const STATUS_ROW = ["confirmed", "seated", "completed", "cancelled", "pending"];

// v18.2.0: the − / + press handlers are `stepPress` in lib/keyboard.js, shared
// with the walk-in form's steppers, which had the same pointer-only defect.

export function BookingFormModal({
  form, setForm, editId, error, errorField,
  bookings, liveBookings, tableBlocks,
  autoOptimizer, isMobile,
  onSave, onSavePending, onSaveConfirm, onClose, onClearSwap, onBookAgain,
  onOpenPrefPicker, onOpenManualAssign, onOpenHistory, onOpenCustomer, onRequestCancel, onRequestDelete,
  onAddToWaitlist, standingEnabled,
  currency = "€", regularMin = DEFAULT_REGULAR_MIN, // v17.0.0: settings/general
  covered = false,  // v19.0.3 /code-review: Settings is open over the form (Overlay `covered`)
  onPickCode,       // v18.14.0 (H4): a pinned code tapped in Save's phone refusal
  pinnedCountries,  // v18.1.0: settings/general — the codes pinned to the top of the phone field's list (v18.2.0: no default country any more)
  vouchers, vouchersByCode,       // v18.0.0: the list (for suggestions) + the index
  vouchersOn = true,              // v18.0.0 phase 4: settings/admin.modules.vouchers
  today = "", nowMins = 0,        // v17.16.12: for seatingClosed on the DRAFT's date
  swap = null,                    // v18.4.10: the live swap (`swapAffected`), for `pickedRefusal`
  tagList = null,                 // v18.5.0: settings/tags — the chips this form offers
  phonePrefix = "",               // v18.5.0: settings/general — a bare prefix is no number (`enteredPhone`), as the save reads it
}){
  // ── Build form ─────────────────────────────────────────────────────────────
  // Pre-E1, these all lived inline in BookingApp's body. Moved here because
  // they exist only to feed the form modal JSX below.
  const inp=mkInp;
  // v15.8.0 cont.4: status-button click flashes the clicked status colour across the
  // Status section (mirrors the List card wipe). `k` re-keys the overlay so the
  // mgt-wipe-ltr keyframe replays on every click (even re-picking the same status).
  const [statusFlash,setStatusFlash]=useState(null);
  const flashTimer=useRef(null);
  function flashStatus(s){
    setStatusFlash({color:STATUS_BTN_BG[s],k:Date.now()});
    if(flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current=setTimeout(function(){setStatusFlash(null);},exitHold("wipe")); // outlives the --t-wipe sweep (exitHold)
  }
  // ── v16.0.0: customer layer — phone autocomplete + recognition chips ────────
  // Customers are DERIVED from the bookings list (src/lib/customers.js) — no
  // separate collection. The dropdown opens while the phone field is focused
  // and the typed digits match known customers; selecting fills name+phone and
  // (new bookings only) pre-fills size/preference from the latest booking, the
  // same fields Book Again pre-fills.
  const [phoneFocus,setPhoneFocus]=useState(false);
  // v18.0.0: the tap-vs-scroll disambiguation moved to `hooks/useAcRow.js` when
  // the voucher field became the THIRD dropdown on this form. Behaviour is
  // unchanged — the hook holds the v17.3.0 code and its comment verbatim.
  const acRowHandlers=useAcRow();
  // v16.3.0 perf: memoised — rebuilt only when the bookings list changes, not on
  // every keystroke (the form draft lives in the parent, so EVERY field edit
  // re-renders this component).
  const custIdx=useMemo(function(){return customerIndex(bookings);},[bookings]);
  // ── v18.5.0: tags ──────────────────────────────────────────────────────────
  // Occasion tags are this booking's: `form.tags` is the set. Guest tags are the
  // GUEST's, and the form holds what was tapped (`form.guestTagEdits`), never
  // the set (lib/tags.js says what a set loses). What is lit is those taps
  // applied to `guestTagBase`: the tags of whoever this draft names RIGHT NOW,
  // so typing a known guest's number lights their tags and keeps the taps. The
  // identity is spelled as the save spells it (`enteredPhone`, the stored guest
  // id behind the draft's), and Save writes this same value (`saveGuestTags`).
  const tagPhone=enteredPhone(form.phone,phonePrefix);
  const tagGuestId=useMemo(function(){
    if(form.guestId) return form.guestId;
    const cur=editId?bookings.find(function(b){return b.id===editId;}):null;
    return (cur&&cur.guestId)||null;
  },[bookings,editId,form.guestId]);
  const guestTagsBase=useMemo(function(){
    return guestTagBase(bookings,editId,{phone:tagPhone,guestId:tagGuestId,guestSeed:form.guestSeed});
  },[bookings,editId,tagPhone,tagGuestId,form.guestSeed]);
  const guestTagsOn=editTagIds(guestTagsBase,form.guestTagEdits);
  const guestTagChoices=(tagList&&tagList.guest)||[];
  const occasionChoices=(tagList&&tagList.occasion)||[];
  const phoneMatches=phoneFocus&&hasRealPhone(form.phone)
    ?searchCustomers(custIdx,form.phone,20).filter(function(c){
      // hide an exact already-applied selection so the dropdown closes itself
      return !(normalizePhone(form.phone)===c.phone&&form.name===c.name);
    })
    :[];
  function pickCustomer(c){
    const latest=c.bookings[0];
    setForm(function(f){
      const next={name:c.name,phone:c.rawPhone};
      if(!editId){ // Book-Again-style prefill only for NEW bookings
        next.size=latest.size||f.size;
        next.preference=latest.preference||f.preference;
        next.preferredTables=Array.isArray(latest.preferredTables)?latest.preferredTables:f.preferredTables;
      }
      return Object.assign({},f,next);
    });
    setPhoneFocus(false);
  }
  // v16.4.0: NAME-field autocomplete — searches guests by name across BOTH tiers
  // (phone customers + phone-less bookings, per-booking, NEVER merged — see
  // searchGuestsByName). Mirrors the phone dropdown; only shown for NEW bookings
  // (an edit already has its customer). A phone-less pick fills only the name.
  // v17.10.0: the `!editId` gate is GONE. It made the name dropdown a
  // new-bookings-only feature, and an edit form arrives PRE-FILLED — which is
  // exactly the case the reopen fix below is about. A pick while editing fills
  // the name (and the phone, for a phone row) and nothing else: `size` /
  // `preference` / `preferredTables` belong to the booking you are editing, and
  // the `!editId&&latest` guard inside pickGuest already draws that line.
  const [nameFocus,setNameFocus]=useState(false);
  const nameMatches=(nameFocus&&String(form.name||"").trim().length>=2)
    ?searchGuestsByName(bookings,custIdx,form.name,20).filter(function(r){
      // Don't offer the booking you are editing as somebody to link yourself to.
      // Only when it is the row's ONLY booking — a GROUP row that happens to be
      // led by this booking still represents other visits and is a real target.
      if(editId&&r.isPhoneless&&r.count===1&&r.latest&&r.latest.id===editId) return false;
      // Hide an exact already-applied PHONE-customer selection (name+phone both
      // match = this row is what's in the form) so a refocused dropdown isn't
      // noise. Phone-LESS rows are deliberately NOT self-hidden (/code-review):
      // an exact-typed name would hide ALL of them and forfeit their Book-Again
      // prefill — and with two same-name phone-less guests you couldn't switch
      // rows. Picking still closes the dropdown via setNameFocus(false).
      return !(!r.isPhoneless&&r.name===form.name&&normalizePhone(form.phone)===r.phone);
    })
    :[];
  function pickGuest(r){
    const latest=r.latest;
    setForm(function(f){
      const next={name:r.name};
      if(!r.isPhoneless) next.phone=r.rawPhone;
      // v17.10.0: picking a PHONE-LESS guest is the join. This click is the only
      // place a `guestId` is ever minted, because it is the only moment someone
      // who can see both bookings asserts they are the same person — see the
      // never-merge discussion in customers.js → searchGuestsByName.
      //
      // A row that already carries a guestId is an existing group, so the draft
      // just adopts it and there is nothing to write back. An UNJOINED row mints
      // `"g"+<that booking's id>` and records the booking in `guestSeed`, which
      // doSave consumes to stamp the source in the SAME write as the new
      // booking. Deriving the id from data both devices already hold is what
      // makes two clients joining concurrently converge instead of forking the
      // guest in two (the recurring-occurrence-id reasoning).
      //
      // BOTH keys are assigned on EVERY pick, never only on the phone-less
      // branch (/code-review). A pick REPLACES who this booking is for, so the
      // previous pick's keys cannot be allowed to survive it: tap a phone-less
      // guest by mistake, then tap the phone customer you meant, and a
      // conditional assignment leaves the stranger's `guestId` on the draft —
      // the new booking is saved under the phone customer AND joined to the
      // stranger, whose booking `guestSeed` then stamps to match. Two unrelated
      // customers fused, permanently: nothing in the UI can remove a guestId
      // (doSaveEdit's `f.guestId||b.guestId||null` can only ever add one).
      next.guestId=(r.isPhoneless&&latest)?(r.guestId||("g"+latest.id)):null;
      next.guestSeed=(r.isPhoneless&&latest&&!r.guestId)?latest.id:null;
      if(!editId&&latest){ // Book-Again-style prefill (new bookings only)
        next.size=latest.size||f.size;
        next.preference=latest.preference||f.preference;
        next.preferredTables=Array.isArray(latest.preferredTables)?latest.preferredTables:f.preferredTables;
      }
      return Object.assign({},f,next);
    });
    setNameFocus(false);
  }
  // Recognition chips: teal "Regular · X past visits" (the WA module's visual
  // language) + no-show chips — neutral at 1, amber warning at 2+.
  // v16.0.0 follow-up: the chips are CLICKABLE (buttons, ▸/▾ suffix) and reveal
  // the matching past-bookings list — the WA ConversationView Regular-chip
  // disclosure, ported: Regular → regularBookings, no-show → noShowBookings.
  // `chipHist` is keyed by the normalized phone at click time, so editing the
  // phone (a different customer) closes the panel by itself — no effect needed.
  // v17.10.0: resolved on phone OR guestId, so a JOINED phone-less guest earns
  // the same Regular / no-show chips a phone customer does — which is the whole
  // point of the guest identity. matchCustomerFor unions the two keys; see
  // customers.js.
  const custMatch=(hasRealPhone(form.phone)||form.guestId)
    ?matchCustomerFor({phone:form.phone,guestId:form.guestId},bookings,editId)
    :null;
  const [chipHist,setChipHist]=useState(null); // {key,which:"regular"|"noshow"} | null
  // The disclosure panel is keyed by the identity it was opened for, so changing
  // the phone (or picking a different guest) closes it by itself — no effect
  // needed. v17.10.0: that key is now the resolved identity, not the phone
  // alone, or the panel would never self-close for a phone-less guest.
  const phoneKeyNow=identityKey({phone:form.phone,guestId:form.guestId})||"";
  const histWhich=chipHist&&chipHist.key===phoneKeyNow?chipHist.which:null;
  function toggleChipHist(which){
    setChipHist(histWhich===which?null:{key:phoneKeyNow,which:which});
  }
  // v17.8.0: OUTLINE chips, matching the Customers tab — no fill, a 2px border
  // in the semantic hue, the text in the same family. They are standalone
  // disclosures above a form field rather than tags packed into a status row,
  // so the border alone carries the colour and the fill was a third copy of it.
  // v17.9.0: `gap` is new — the disclosure marker is now an SVG sibling rather
  // than a " ▾" tacked onto the label string, so the space has to be real.
  // v17.15.0: the shared `OutlineChip`, `as="button"` for the disclosure kind.
  // `chipBase` was the second hand-written copy of it (CustomersSettings had the
  // other), and the two disagreed on their colour SOURCE: border from the
  // --suggest/--warn families, text from --success-text/--warn-text. A tone is
  // one decision now. `size="small"` keeps this chip's wider inset and T.small —
  // it sits in a form beside inputs, not in a dense settings row.
  //
  // The label itself stays `regularChipLabel` (lib/customers.js), the
  // sandbox's own /code-review extraction: prod re-inlined the same ternary
  // here, and the threshold it compares against is a settings value, so an
  // inline copy is a second place for `regularMin` to be read wrongly.
  const chipMark=function(which){return <TurnChevron open={histWhich===which} size={IC.inline} />;};
  const regularChip=custMatch&&custMatch.regularCount>=1?<OutlineChip
    key="reg" tone="success" as="button" size="small" type="button" className="mgt-hover-scale mgt-press"
    title="Show or hide this guest's past visits"
    onClick={function(){toggleChipHist("regular");}}><span>{regularChipLabel(custMatch.regularCount,regularMin)}</span>{chipMark("regular")}</OutlineChip>:null;
  const noShowChip=custMatch&&custMatch.noShowCount>=1?(custMatch.noShowCount>=2?<OutlineChip
    key="ns" tone="warn" as="button" size="small" type="button" className="mgt-hover-scale mgt-press"
    title="Show or hide this guest's past no-shows"
    onClick={function(){toggleChipHist("noshow");}}><span>{"No-show ×"+custMatch.noShowCount}</span>{chipMark("noshow")}</OutlineChip>:<OutlineChip
    key="ns" tone="neutral" as="button" size="small" type="button" className="mgt-hover-scale mgt-press"
    title="Show or hide this guest's past no-shows"
    onClick={function(){toggleChipHist("noshow");}}><span>1 no-show</span>{chipMark("noshow")}</OutlineChip>):null;
  // v19.0.3 (Patryk): "+ N earlier" opens the guest's card in Settings →
  // Customers, which opens OVER the form and leaves it as it was. The card is
  // found by the index's own key (`c.key`): the phone key, or for a phone-less
  // guest the group the index files them under, which may be the phone that
  // group later took (`guestPhoneAlias`), hence the search by `guestIds`. The
  // query is what makes the Customers search list them: the key's digits for a
  // phone customer, else the name. Null when the index has no such customer.
  // The words keep the panel's own ink (the title's tone on its tint, both
  // registered), with a chevron, so the line reads as the way on.
  // Patryk: its hover lift is a button's shape, a pill with a button's inset,
  // not a box drawn tight round the words. The inset is taken back with a
  // negative margin, so at rest the words stay in line with the rows above
  // and the row keeps its height.
  const custCard=(function(){
    if(!custMatch) return null;
    let key=identityKey({phone:form.phone,guestId:form.guestId});
    if(!key||!custIdx[key]){
      key=null;
      if(form.guestId) key=Object.keys(custIdx).find(function(k){return custIdx[k].guestIds.indexOf(form.guestId)>=0;})||null;
    }
    if(!key) return null;
    const c=custIdx[key];
    const query=c.phone?c.phone.replace(/[^\d]/g,""):String(c.name||"").trim();
    return query?{key:key,query:query}:null;
  })();
  // Disclosure panel — the WA pastListBody, on app tokens (suggest family for
  // Regular, warn family for no-shows). Top 5 rows like WA; a muted "+N earlier"
  // tail when there are more. Reveal (below) eases it open/closed; its cached-
  // children fallback animates the collapse when the panel goes null.
  // v17.15.2: both panels are `AlertPanel` — the notification strip's section
  // shape. They were the banned label treatment (a pale semantic fill PLUS a
  // border in the matching hue PLUS bold text in a third shade), and the fill
  // and border were carrying the ROLE while the title carried it a third time.
  //
  // `histTk` collapses to a role name, which is the point of ALERT_TONES: the
  // two hand-paired token triples were the place a mismatch could hide, and one
  // of them — warn — was measurably a different HUE per theme until this
  // version's second commit. The rows keep --text-primary; only the title is
  // tinted, exactly as a strip section heads its own body.
  //
  // The marks come from the status vocabulary rather than being chosen for
  // these panels: past bookings ARE completed visits (DoubleCheckIcon, the
  // completed mark) and no-shows are no-shows (NoShowIcon, which the chip that
  // discloses this panel already wears).
  function histPanel(which){
    const histList=custMatch?(which==="regular"?custMatch.regularBookings:custMatch.noShowBookings):null;
    if(!histList||!histList.length) return null;
    const noshow=which==="noshow";
    return <AlertPanel
      role={noshow?"warn":"success"}
      icon={noshow?NoShowIcon:DoubleCheckIcon}
      title={noshow?"No-shows":"Past bookings"}
      count={histList.length}
      style={{marginTop:8}}>
      {/* v18.2.0 phase 49 (W-3): "Past bookings" are completed visits only, so the status said nothing there; a legacy no-show can carry any status, so that list keeps it. */}{histList.slice(0,5).map(function(b,i){return <AlertRow key={b.id} first={i===0}>{(formatDay(b.date)||"?")+" · "+(b.scheduledTime||b.time)+" · "+guestsLabel(b.size)+(noshow?" · "+b.status:"")}</AlertRow>;})}
      {histList.length>5?<AlertRow style={{color:S.muted}}>{custCard&&onOpenCustomer?<button
        type="button"
        className="mgt-hover-scale"
        title="Open this guest's card in Settings → Customers"
        onClick={function(){onOpenCustomer(custCard.query,custCard.key);}}
        style={{display:"inline-flex",alignItems:"center",gap:SP.tight,padding:SP.hair+"px "+SP.base+"px",margin:(-SP.hair)+"px "+(-SP.base)+"px",borderRadius:R.pill,border:"none",background:"transparent",font:"inherit",fontWeight:FW.semi,color:ALERT_TONES[noshow?"warn":"success"].tone,cursor:"pointer"}}>{"+ "+countLabel(histList.length-5,"earlier")}<ChevronRightIcon size={IC.inline} /></button>:"+ "+countLabel(histList.length-5,"earlier")}</AlertRow>:null}
    </AlertPanel>;
  }
  // v17.8.0: ONE Reveal PER PANEL, not one Reveal shared by both. Switching
  // Regular → No-shows never changed `show`, so the swap happened inside an
  // already-open box: the rows were replaced in a single frame and the box's
  // height snapped to the new list — the one transition in this area that was
  // missing, and the more visible of the two because the panels differ in
  // height. Two Reveals make the switch what it actually is (one disclosure
  // closing while the other opens) and both ends ride the atom the rest of the
  // app already uses. They animate on the same curve over the same duration, so
  // the container height interpolates straight from one panel's to the other's
  // with no bulge in between.
  const regPanel=histWhich==="regular"?histPanel("regular"):null;
  const nsPanel=histWhich==="noshow"?histPanel("noshow"):null;
  // v17.4.0 — SAME-PHONE double-booking warning. Same customer (matched on the
  // normalized phone, the customers.js identity primitive), same DATE, and the
  // two time windows OVERLAP → an amber advisory row under the chips. Advisory
  // only: it never blocks Save — a real party legitimately books twice (two
  // tables at once, a party splitting), and staff decide. Cancelled/completed
  // are excluded (a completed earlier visit isn't a double-booking), as is the
  // booking being edited. Cheap: one filter over `bookings` keyed on the four
  // fields that can change it.
  const dupPhone=useMemo(function(){
    return findPhoneOverlaps(bookings,{phone:form.phone,date:form.date,time:form.time,
      size:form.size,dur:form.customDur,excludeId:editId});
  },[bookings,form.phone,form.date,form.time,form.size,form.customDur,editId]);
  // v17.15.2: an AlertPanel. The sentence is the section TITLE (it states the
  // fault) and the clashing bookings are its rows — the division every strip
  // section makes. ClashIcon rather than a generic warning mark: this IS the
  // double-booking the strip's own Double-booked section reports, seen from
  // inside the form that is about to create one.
  const dupWarn=dupPhone.length?<AlertPanel role="warn" icon={ClashIcon} style={{marginTop:8}}
    title={"This phone already has "+(dupPhone.length>1?dupPhone.length+" overlapping bookings":"an overlapping booking")+" on "+formatDay(form.date)+":"}>
    {dupPhone.slice(0,3).map(function(b,i){return <AlertRow key={b.id} first={i===0}>{(b.time||"?")+"–"+toTime(toMins(b.time)+(b.duration||90))+" · "+guestsLabel(b.size)+((b.tables||[]).length?" · "+b.tables.join("+"):"")}</AlertRow>;})}
    {dupPhone.length>3?<AlertRow>{"+ "+countLabel(dupPhone.length-3,"more")}</AlertRow>:null}
  </AlertPanel>:null;
  // The container stays mounted while ANY of the three can render, so the
  // dupWarn Reveal below can animate its collapse instead of being torn out
  // with its parent (it is often the only content, for a first-time guest).
  const custChips=(regularChip||noShowChip||dupPhone.length)?<div style={{paddingTop:8}}>
    <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{regularChip}{noShowChip}</div>
    <Reveal show={!!regPanel}>{regPanel}</Reveal>
    <Reveal show={!!nsPanel}>{nsPanel}</Reveal>
    <Reveal show={!!dupWarn}>{dupWarn}</Reveal>
  </div>:null;
  // Dropdown rows use onMouseDown/onTouchStart (fire BEFORE the input's blur)
  // so the tap lands before phoneFocus flips false. Opaque sheet token per the
  // popover rule (a translucent card reads see-through over form content).
  const phoneDropdown=phoneMatches.length?<AcMenu>{phoneMatches.map(function(c){return (
    <div
      key={c.phone}
      className="mgt-ac-row"
      {...acRowHandlers(function(){pickCustomer(c);})}
      style={AC_ROW}><div style={{flex:1,minWidth:0}}><div style={{fontSize: T.body,fontWeight: FW.semi,color:S.text,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{c.name||"(no name)"}</div><div style={{fontSize: T.small,color:S.muted}}>{formatPhone(c.phone)}</div></div><div style={{display:"flex",gap:4,flexShrink:0}}>{/* v17.15.0: these were the banned shape in full — pale semantic fill PLUS a
              border in the matching hue PLUS bold text in a third shade. They are
              the same counts as the Customers tab's chips, so they are now the
              same chip. */}{c.visits>0?<OutlineChip tone="success">{countLabel(c.visits,"visit","visits")}</OutlineChip>:null}{c.noShowCount>0?<OutlineChip tone="warn">{countLabel(c.noShowCount,"no-show","no-shows")}</OutlineChip>:null}</div></div>
  );})}</AcMenu>:null;
  // v16.4.0: name-search dropdown — same opaque-sheet chrome as phoneDropdown.
  // Each row shows the phone (or "no phone") + last date so two same-name
  // phone-less guests are visually distinguishable (they are separate rows).
  const nameDropdown=nameMatches.length?<AcMenu>{nameMatches.map(function(r){return (
    <div
      key={r.key}
      className="mgt-ac-row"
      {...acRowHandlers(function(){pickGuest(r);})}
      style={AC_ROW}><div style={{flex:1,minWidth:0}}><div style={{fontSize: T.body,fontWeight: FW.semi,color:S.text,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{r.name||"(no name)"}</div><div style={{fontSize: T.small,color:S.muted}}>{(r.isPhoneless?"no phone":formatPhone(r.phone))+(r.latestDate?"  ·  last "+formatDay(r.latestDate):"")+(r.count>1?"  ·  "+countLabel(r.count,"booking","bookings"):"")}</div></div>{r.isPhoneless?<span style={{fontSize: T.micro,fontWeight: FW.bold,color:"var(--text-secondary)",background:"var(--bg-input)",border:"1px solid var(--border-soft)",borderRadius:R.pill,padding:"2px 6px",flexShrink:0}}>no phone</span>:null}</div>
  );})}</AcMenu>:null;

  const formCols=isMobile?"1fr":"1fr 1fr";
  const auto=getDur(Number(form.size));
  const dur=form.customDur||auto;
  // v15.0.0: per-weekday hours for THIS booking's date (which may differ from the
  // viewed day) — drives the time min/max + a closed-day notice.
  const fh=hoursFor(form.date);
  // /code-review: hours SIGNATURE for the scan deps — hoursFor reads the live
  // WEEK_HOURS binding, so a Settings hours change on another device changes fh
  // WITHOUT any form.* dep changing; keying the deferred scans on this string
  // re-checks availability instead of leaving a stale banner until the next
  // input nudge.
  const hoursSig=fh.closed?"closed":fh.open+"-"+fh.close;

  // ── Real-time availability check (trial optimization) ──
  // Pre-E1's showForm guard is dropped — this component is only mounted when
  // the parent has showForm=true.
  // v16.3.0 perf: the trial optimisation (trialFits) and especially the full-day
  // suggestion scan (findTimes = trialFits per quarter-slot) are the heaviest
  // computations in the app — on a day with an unplaceable booking (optimise's
  // retry pass ~70ms per trial) they froze form-open for seconds. Perf phase 2:
  // useDeferredCompute runs them POST-PAINT (the modal opens instantly, the
  // banner eases in when the result lands ~a frame later; ⏳ cue past ~150ms) and
  // only when the actual scan inputs change — never on name/notes keystrokes or
  // the 15s tick. liveBookings is referentially stable across keystrokes since
  // App's v16.3.0 useMemo. `value` is null while (re-)checking, so no stale answer
  // is ever shown (Patryk-chosen); the line keeps its band meanwhile (`heldAvail`).
  const notBefore=earliestOffer(form.date,today,nowMins);
  const availScan=useDeferredCompute(function(){
    if(!form.time) return null;
    if(fh.closed) return null; // closed day → no availability to compute
    const sm=toMins(form.time);
    if(sm<fh.open*60||sm>fh.close*60) return null;
    const size=Number(form.size)||2;
    const d=form.customDur||getDur(size);
    const mt=Array.isArray(form.manualTables)&&form.manualTables.length>0?form.manualTables:null;
    // v18.4.10: a pick is checked, with the save's own function. It answered
    // "ok" for any pick, and Save refused one that had become busy.
    if(mt){
      const pickedNo=pickedRefusal(liveBookings,form,editId,tableBlocks,swap,nowMins,today);
      return pickedNo?{ok:false,tables:null,sugg:null,refusal:pickedNo}:{ok:true,tables:mt,sugg:null};
    }
    // v18.0.0 session 8 (item 3): a draft saved as seated — or as finished —
    // carries the tables it already has, so scanning for free ones answers a
    // question nobody asked. On a full evening it answered "No tables
    // available" over a save that was going to succeed, which is the same
    // disagreement between the preview and Save as the "(auto) · was: 3" line.
    // v18.3.2: and so does a booking somebody placed by hand whose draft moves
    // only its window — `tablesKept` is the save's own predicate.
    if(editId){
      const cur=bookings.find(function(b){return b.id===editId;});
      // v18.3.3: and when Save will refuse the tables it keeps, the line says
      // so in Save's own words (`keptRefusal`), rather than promising them.
      if(cur&&(cur.tables||[]).length&&tablesKept(cur,form,false,!!form._clearManual)){
        const refusal=keptRefusal(bookings,cur,form,tableBlocks);
        return refusal?{ok:false,tables:null,sugg:null,refusal:refusal}:{ok:true,tables:cur.tables,sugg:null};
      }
    }
    const noResh=!optimizerActiveFor(form.date,autoOptimizer);
    const tables=trialFits(liveBookings,form.date,form.time,size,form.preference||"auto",d,tableBlocks,editId,form.preferredTables,noResh);
    if(tables) return {ok:true,tables:tables,sugg:null};
    return {ok:false,tables:null,sugg:null,asks:{size:size,d:d,sm:sm,noResh:noResh}};
  },[form.time,form.date,form.size,form.customDur,form.preference,form.manualTables,form.preferredTables,form.status,form._clearManual,bookings,liveBookings,tableBlocks,editId,autoOptimizer,hoursSig,swap,nowMins,today]);
  // v19.1.0 (commit 19): "no table" is one trial, the other times are one per quarter
  // hour (up to 0.6s), so they are looked for apart, after the answer they go with. The
  // times are asked for by the verdict's own `asks`, a new object per verdict, so a
  // change of any input takes them away with it.
  const asks=(availScan.value&&availScan.value.asks)||null;
  const timesScan=useDeferredCompute(function(){
    if(!asks) return null;
    return formatSugg(findTimes(form.date,asks.size,form.preference,liveBookings,asks.d,asks.sm,tableBlocks,editId,asks.noResh,notBefore),asks.sm);
  },[asks]);
  const timesPending=!!asks&&timesScan.pending;
  const verdict=availScan.value,otherTimes=timesScan.value;
  const formAvail=useMemo(function(){
    return asks&&!timesPending?{ok:false,tables:null,sugg:otherTimes}:verdict;
  },[verdict,asks,timesPending,otherTimes]);
  // v18.14.0 (correction 10, Patryk): the line keeps its band while a refused answer is
  // re-checked (`useLineBand`).
  const answeredNo=formAvail&&!formAvail.ok?formAvail:null;
  // v18.19.0: the sentence is held with the answer it describes (`useLineBand`'s `words`).
  const lineSaid=answeredNo?(answeredNo.refusal||"No table for "+(Number(form.size)||2)+" at "+form.time):"";
  const {answer:lineAvail,shown:lineShown,checking:lineChecking,words:lineWords,looking:lineLooking}=useLineBand(timesPending?null:answeredNo,availScan.pending||timesPending,lineSaid,timesPending?answeredNo:null);

  // ── v18.0.0 session 8 (items 2b, 7): this guest's other vouchers ───────────
  // Read once per mount, like the picker's own and the Vouchers tab's: expiry is
  // a day-scale concept, and a `Date.now()` in a render body is both impure and
  // — once it reaches a dep array — fatal to the memo it sits in.
  const [voucherNow]=useState(function(){return Date.now();});
  // The identity is the DRAFT's, not a stored booking's, so typing a known
  // phone into a brand-new booking is enough to be recognised — which is the
  // moment the suggestion is worth making. `matchesIdentity` is the app's one
  // identity rule; a second one growing here is the defect this repo keeps
  // recording, so `lib/vouchers` takes the guest's BOOKINGS and imports nothing.
  const voucherSuggestions=useMemo(function(){
    if(!vouchersOn||form.voucherCode) return [];
    const ident={phone:form.phone,guestId:form.guestId};
    if(!hasRealPhone(form.phone)&&!form.guestId) return [];
    const mine=bookings.filter(function(b){return matchesIdentity(b,ident);});
    if(!mine.length) return [];
    return guestOpenVouchers(mine,vouchersByCode,bookings,voucherNow,editId);
  },[vouchersOn,form.voucherCode,form.phone,form.guestId,bookings,vouchersByCode,voucherNow,editId]);
  // Why a code is already in the field when nobody typed it. Derived from
  // `returnOf` rather than carried as a draft field: a note about the draft is
  // not part of it, and a new field would join the unsaved-changes baseline.
  const voucherCarriedFrom=(function(){
    if(!form.voucherCode||!form.returnOf) return null;
    const src=bookings.find(function(b){return b.id===form.returnOf;});
    if(!src||normalizeCode(src.voucherCode)!==normalizeCode(form.voucherCode)) return null;
    // v18.2.0 (C1): the house date — this was a sixth shape of its own, "24/09".
    return "Carried from the "+formatDay(src.date)+" visit"+(isUnsettled(src,vouchersByCode)?" — that visit was never recorded against it.":".");
  })();

  // v18.0.0 session 8 (item 3): a seated party cannot be moved to another day —
  // its tables are pinned to the room it is sitting in, and those tables belong
  // to THIS date's schedule. Keyed on the DRAFT status, so choosing >Confirmed
  // in the Status row unlocks it in the same open of the form. `doSaveEdit`
  // refuses it as well: this is the affordance, that is the guarantee.
  const dateLocked=!!editId&&form.status==="seated";
  // v18.0.0 session 9 (A4): and the words that say so. The mechanism shipped in
  // session 8 and the explanation did not — `grep "to change the date" src/`
  // returned nothing. The only sentence the app had ("A seated booking can't be
  // moved to another date — change the status first.") fires on SAVE, which
  // `readOnly` makes unreachable through the UI, so the control simply refused
  // input with no hint, no `title` and no error: CLAUDE.md's "a hidden control
  // can be present and useless in ways nothing shows you", one door along.
  //
  // It is a described-by hint rather than an `aria-label`, because the field is
  // already named "Date" and a label would REPLACE that name (Label in Name).
  // `Fld`'s own `describedBy` could not carry it: that one is deliberately
  // emitted only alongside `aria-invalid`, so a permanent hint has to be wired
  // here — and MERGED with the error id rather than overwriting it, since a
  // locked date can also be the field a save error names.
  const DATE_LOCK_ID="mgt-date-locked-hint";
  const tablesBtn=(function(){
    const mt=Array.isArray(form.manualTables)&&form.manualTables.length>0?form.manualTables:null;
    const previewTbls=mt?null:(formAvail&&formAvail.ok?formAvail.tables:null);
    const prefs=form.preferredTables||[];
    const hasPref=prefs.length>0;
    const prefBtn=<button
      className="mgt-hover-scale"
      style={mkBtn({background:hasPref?"var(--btn-tables)":BTN.quiet,fontSize: T.body,padding:"6px 10px",display:"inline-flex",alignItems:"center",gap:6})}
      title={"Choose the tables this party would like, given when they are free"+keyHint("formPreferred")}
      onClick={function(){onOpenPrefPicker();}}><StarIcon size={IC.inline} />{hasPref?prefs.join("+"):"Preferred"}</button>;
    if(editId){
      const cur=bookings.find(function(b){return b.id===editId;});
      // Two table lists are the same arrangement when they hold the same ids:
      // the optimiser builds a combo in its own order, so a compare has to sort.
      // This was written out twice for the preferred-tables compare already.
      function tblKey(t){return (Array.isArray(t)?t.slice().sort():[]).join(",");}
      const prefTblChanged=tblKey(cur&&cur.preferredTables)!==tblKey(form.preferredTables);
      const cleared=!!form._clearManual;
      const curTbl=cur&&cur.tables&&cur.tables.length>0?cur.tables:null;
      // v18.0.0 session 10 (/code-review): this asks `_manual||_locked` while
      // `optOwns` below asks `isLocked` — the predicate `applyOpt` itself
      // branches on — and the two are NOT the same question. On a booking
      // that was `_manual:true, _locked:false` the optimiser would move it
      // while this said its tables were settled, and the rescue is partial:
      // `optMoves` feeds `hardChanged`, which defeats the branch below, but
      // only once `previewTbls` has arrived and differs. Until then this
      // wins.
      //
      // It does not bite because that shape is UNREACHABLE, and the reason
      // is narrow enough to be worth naming: `manualAssign`'s `locked`
      // argument writes `_locked: locked===true`, and ManualModal's two
      // `onSave` call sites both pass the literal `true` — they have since
      // the initial commit (`git log -S`). So `_manual` implies `_locked`
      // throughout, and the two predicates coincide.
      //
      // `tests/booking-logic.test.js` pins that, because it is the thing an
      // "assign without locking" affordance would quietly remove. If one is
      // ever added, the split to make is by QUESTION: this name also drives
      // `showClearManual`, where `_manual` is exactly right, and only the
      // `showTbl` branch wants "will the optimiser leave it alone".
      const isManual=cur&&(cur._manual||cur._locked)&&curTbl;
      // v18.0.0 session 8 (item 3): a draft saved as seated or finished carries
      // its tables through, so the preview shows THOSE — not the optimiser's
      // proposal for a booking it is never going to be asked about.
      // v18.0.0 session 10: both moved up from below `changed`, which now has to
      // know whether the optimiser owns this booking before it can say so.
      // v18.3.2: `tablesKept` — also a hand-placed booking whose draft moves
      // only its window, which the save now carries through (booking-logic's
      // `keepsHandTables`). It read "(auto) · was: 3" over a save that keeps 3.
      const pinnedTbl=cur&&tablesKept(cur,form,!!mt,cleared)?curTbl:null;
      // v18.0.0 session 9: a STATUS that walks the booking out of a pinned state
      // — revived from cancelled/completed, or un-seated — re-places it at Save
      // just as a time or size change does, and the preview did not know.
      //
      // Measured: revive a cancelled booking whose table has since been taken,
      // change nothing else, and the form read "Tables | 6" with no "was:" line
      // — polled every 700ms for 8.4s, it never moved — while Save wrote table
      // 2. The user was told 6 and got 2. The cause was that `changed` below
      // listed time, size, date, preference, duration and preferred tables, and
      // not status, so `showTbl` fell back to the booking's CURRENT tables and
      // `previewTbls` was never reached. `doSaveEdit`'s own predicate
      // (`recheck = needsR||planChanged||revived||!!unseat`) always included it.
      // The preview's compare was NARROWER than the pass it gates — v17.10.2's
      // shape, one component over.
      //
      // `tablesPinned` is the discriminator rather than a second spelling of
      // "revived": pinned-to-unpinned is exactly `revived || unseat`, and where
      // the draft is still pinned (cancelled → seated) `pinnedTbl` below already
      // wins and the save does not re-place either, so the two agree by
      // construction. Two predicates that merely agree today are two predicates.
      const unpinning=!!cur&&tablesPinned(cur.status,false,false)&&!tablesKept(cur,form,!!mt,cleared);
      // …and re-placing is not a foregone conclusion when it does: the save
      // keeps the tables it has if they are STILL FREE for the window
      // (`keepsWindowTables`). Asking the same question with the same helper is
      // what stops this fix creating the opposite disagreement — a preview
      // promising a move the save will not make.
      const winStart=form.time?toMins(form.time):0;
      const winDur=form.customDur||(cur?(cur.duration||90):90);
      const unpinMoves=unpinning&&!!curTbl
        &&!tablesFreeFor(bookings,form.date,editId,curTbl,winStart,winStart+winDur,tableBlocks);
      // ── v18.0.0 session 10: the optimiser's own pass ─────────────────────
      // `unpinMoves` asks whether the SAVE will re-choose the tables — and on
      // an optimising day the save does not get to decide. `buildNext` hands the
      // day to `bookingsAfterAction`, which runs `applyOpt` over the whole date
      // regardless of `forceReassign`, so `keepsWindowTables` (the half the line
      // above was taught to agree with) has teeth ONLY on the optimiser-OFF
      // path — today, after the cutoff. On every other date the greedy re-run
      // overrides both of them, and `optimizerActiveFor` is true for all of it.
      // v18.17.0 (I): the pass is `applyOptKeep` now, which holds a placed party
      // whose tables still suit it. It still answers for those dates, and the
      // preview still asks `trialFits`, which runs that same pass.
      //
      // Measured session 9, replayed as a test: a cancelled 19:00 booking on 5A,
      // revived with nothing else touched. `tablesFreeFor` says 5A is still free
      // so the form promised 5A, and `applyOpt` writes 1A — a revived booking
      // re-enters the day's greedy, and the greedy does not know where it used
      // to sit. Both halves were right about their own question.
      //
      // The predictor for the real one is not a new one and costs nothing:
      // `availScan` ALREADY runs `trialFits` → `applyOpt` on exactly these deps,
      // post-paint, and `previewTbls` IS that pass's answer for this booking.
      // The ROADMAP entry read the v16.3.0 perf rule as forbidding the fix — the
      // pass was already running; what was missing was reading it.
      //
      // Two properties keep it quiet, and both are load-bearing. It is asked
      // only where the optimiser will actually choose — `isLocked`, against the
      // flags the save will write, is the predicate `applyOpt` itself branches
      // on — and only where the answer DIFFERS from the tables on screen. So an
      // ordinary edit of a booking the optimiser is content with reads exactly
      // as it does today, and "(auto) · was:" appears when, and only when, Save
      // is going to move it.
      const optOwns=!!cur&&!mt&&!pinnedTbl
        &&!isLocked({_locked:cleared?false:cur._locked,status:form.status})
        &&optimizerActiveFor(form.date,autoOptimizer);
      const optMoves=optOwns&&!!previewTbls&&!!curTbl&&tblKey(previewTbls)!==tblKey(curTbl);
      const changed=cur&&(form.time!==cur.time||Number(form.size)!==cur.size||form.date!==cur.date||form.preference!==cur.preference||(form.customDur&&form.customDur!==cur.duration)||prefTblChanged||unpinMoves||optMoves);
      const hardChanged=cur&&(form.time!==cur.time||Number(form.size)!==cur.size||form.date!==cur.date||form.preference!==cur.preference||prefTblChanged||unpinMoves||optMoves);
      const showTbl=mt||pinnedTbl||(isManual&&!hardChanged&&!cleared?curTbl:((changed||cleared)?null:curTbl));
      const showClearManual=isManual&&!mt&&!cleared;
      const leftEls=[
        <span key="lbl" style={{fontSize: T.body,color:"var(--text-secondary)",fontWeight: FW.medium}}>Tables</span>];
      // v18.0.0 session 10: "was:" only when the tables really are about to
      // change. With the optimiser's answer now driving this row, an edit it is
      // content with would otherwise read "5A (auto) · was: 5A" — a move
      // announced over a booking that is staying exactly where it is. The
      // pre-existing shape had the same wart on any changed edit the optimiser
      // answered with the same tables; one test, one fix.
      const wasLine=(changed||cleared)&&!mt&&!pinnedTbl&&curTbl&&!(previewTbls&&tblKey(previewTbls)===tblKey(curTbl));
      leftEls.push(<TablesPreview key="tables" tables={showTbl||previewTbls} auto={!showTbl} was={wasLine?"was: "+curTbl.join(", "):null} pending={availScan.pending} cue={!lineShown} />);
      leftEls.push(<RowSlot key="clrmt" show={!!mt} gap={8}>{mt?<button
        className="mgt-hover-scale mgt-press"
        style={mkBtn({fontSize: T.body,background:BTN.quiet})}
        title={"Clear the tables chosen by hand, so the app chooses them"+keyHint("formClear")}
        onClick={function(){setForm(function(f){return Object.assign({},f,{manualTables:[]});});onClearSwap();}}>Clear</button>:null}</RowSlot>);
      leftEls.push(<RowSlot key="clrman" show={!!showClearManual} gap={8}>{showClearManual?<button
        className="mgt-hover-scale mgt-press"
        style={mkBtn({fontSize: T.body,background:BTN.quiet})}
        title={"Clear the tables this booking was given by hand, so the app chooses them on save"+keyHint("formClear")}
        onClick={function(){setForm(function(f){return Object.assign({},f,{manualTables:[],_clearManual:true});});onClearSwap();}}>Clear</button>:null}</RowSlot>);
      return (
        <Section><div
            style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><div
              style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",flex:1,minWidth:0}}>{leftEls}</div><div style={{display:"flex",gap:6,flexShrink:0}}><button
                className="mgt-hover-scale"
                style={mkBtn({background:BTN.tables,display:"inline-flex",alignItems:"center",gap:6})}
                title={"Choose the tables for this booking by hand"+keyHint("formAssign")}
                onClick={function(){onOpenManualAssign(editId);}}><AssignIcon size={IC.control} />Assign</button>{prefBtn}</div></div></Section>
      );
    }
    const leftEls=[<span key="lbl" style={{fontSize: T.body,color:"var(--text-secondary)",fontWeight: FW.medium}}>Tables</span>];
    leftEls.push(<TablesPreview key="tables" tables={mt||previewTbls} auto={!mt} was={null} pending={availScan.pending} cue={!lineShown} />);
    leftEls.push(<RowSlot key="clrmt" show={!!mt} gap={8}>{mt?<button
      className="mgt-hover-scale mgt-press"
      style={mkBtn({fontSize: T.body,background:BTN.quiet})}
      title={"Clear the tables chosen by hand, so the app chooses them"+keyHint("formClear")}
        onClick={function(){setForm(function(f){return Object.assign({},f,{manualTables:[]});});onClearSwap();}}>Clear</button>:null}</RowSlot>);
    return (
      <Section><div
          style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap"}}><div
            style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",flex:1,minWidth:0}}>{leftEls}</div><div style={{display:"flex",gap:6,flexShrink:0}}><button
              className="mgt-hover-scale"
              style={mkBtn({background:BTN.tables,display:"inline-flex",alignItems:"center",gap:6})}
              title={"Choose the tables for this booking by hand"+keyHint("formAssign")}
              onClick={function(){onOpenManualAssign("__new__");}}><AssignIcon size={IC.control} />Assign</button>{prefBtn}</div></div></Section>
    );
  })();

  // v16.0.0: when nothing fits, offer the waitlist (new bookings only — an
  // edited booking already exists; waitlisting it would double-track the party).
  // v18.3.1: no "(indoor preference)" suffix. A preference is a wish now, so
  // the other zone is tried too, and a refusal means no zone had room.
  // v18.3.3: a refusal of kept tables (`keptRefusal`) is Save's own sentence,
  // in the warning colour, with no times offered: its way out is the sentence's
  // own ("Assign different tables").
  // v18.4.10: a refused PICK (`pickedRefusal`) is shown the same way, for a new
  // booking too, and offers no waitlist: its way out is Clear or Assign.
  // v18.14.0 (H3): this is the footer's availability line now (`AvailLine`, whose
  // header says why), and the body's banner is gone.
  const availLine=lineAvail?<AvailLine
    text={lineWords}
    warn={!!lineAvail.refusal}
    sugg={lineAvail.sugg}
    checking={lineChecking}
    leaving={!lineShown}
    looking={lineLooking}
    onTapTime={function(t){setForm(function(f){return Object.assign({},f,{time:t});});}}
    onAddToWaitlist={!editId&&onAddToWaitlist&&!lineAvail.refusal?onAddToWaitlist:null} />:null;
  // v15.0.0: closed-day notice — the chosen date falls on a weekday marked Closed
  // (Settings → General → Opening hours). doSave blocks the write; this explains why.
  // v17.15.2: an AlertPanel, and it takes ClosedIcon — the same mark the strip's
  // own "Closed this day" section wears for the same fact about the same day.
  // The centred text went with the border: a strip section is left-aligned
  // under its mark, and this is one sentence with no rows, which is exactly the
  // one-line shape the strip already has a precedent for.
  const closedBanner=fh.closed?<AlertPanel role="warn" icon={ClosedIcon} style={{marginBottom:12}}
    title={"Closed on "+WEEKDAY_LONG[new Date(form.date).getUTCDay()]+"s — bookings can't be saved for this date. Open that day in Settings, or pick another date."} />:null;

  // Pre-E1's showForm guard is dropped — component is only mounted when showForm=true.
  const kitchenLoad=form.time?getKitchenLoad(bookings,form.date,form.time,form.customDur||getDur(Number(form.size)||2),editId):null;
  const kitchenStarts=kitchenLoad?kitchenLoad.starts+1:1;
  const kitchenBusy=kitchenLoad&&kitchenStarts>=KITCHEN_TABLE_LIMIT;
  // v16.3.0 perf: deferred like formAvail — a per-quarter-slot day scan that must
  // not run at mount-paint time nor on unrelated keystrokes (name/notes/phone).
  // getKitchenLoad/kitchenBusy above stay synchronous (cheap, O(day)) so the
  // "Starting at this time: N bookings · N guests" line renders instantly; only
  // the suggested-times chips arrive post-paint.
  const kitchenScan=useDeferredCompute(function(){
    return kitchenBusy?findKitchenFriendlyTimes(bookings,form.date,Number(form.size)||2,form.preference||"auto",form.customDur||getDur(Number(form.size)||2),form.time,editId,tableBlocks,notBefore):null;
  },[kitchenBusy,bookings,form.date,form.size,form.preference,form.customDur,form.time,editId,tableBlocks,hoursSig,notBefore]);
  const kitchenSugg=kitchenScan.value;
  // v19.1.0 (commit 19, Patryk): the window opens complete. Its height follows from the
  // two scans (a "Checking table availability…" row opened with it and folded, 49px;
  // "No table for 2 at 20:00" then grew it 56), so until their first answers land only
  // the page's dimming shows, with Overlay's `waiting` words once that takes a moment,
  // and the body is mounted ONCE, with the answers in it: every Reveal in it is born in
  // its place. Set during render, so the answer and the window are one commit. The timer
  // is for a scan that never answers (a throw): the form opens without it.
  // After that a check says so in the Tables row (`TablesPreview`), which takes no room.
  const [opened,setOpened]=useState(false);
  // On a phone the line wraps, so its height is the times' too, and the window waits for them.
  if(!opened&&!availScan.pending&&!(kitchenBusy&&kitchenScan.pending)&&!(isMobile&&timesPending)) setOpened(true);
  useEffect(function(){
    const t=setTimeout(function(){setOpened(true);},OPEN_WAIT_MAX);
    return function(){clearTimeout(t);};
  },[]);
  // v17.8.0 review fix: these two colours are hex literals ON PURPOSE, and must
  // stay that way. The chip FILLS below are hard-coded pale green / pale yellow
  // — deliberately theme-invariant, like the timeline's BLOCK_BG. The token
  // sweep swapped the text to --success-text / --status-pending-text, which
  // INVERT between themes (#166534 -> #86efac, #854d0e -> #fde047), so in dark
  // mode pale-green chips carried light-green text at about 1.3:1. Triage rule:
  // a token may only be used where the SURFACE UNDER it flips too. It doesn't
  // here, so neither may the text.
  const KTXT_OK="#166534", KTXT_TIGHT="#854d0e";   /* @fixed-fill */
  function renderKitchenTimes(arr){
    if(!arr||!arr.length) return null;
    return arr.map(function(r){return (
      <span
        key={r.timeStr}
        className="mgt-hover-scale"
        onClick={function(){setForm(function(f){return Object.assign({},f,{time:r.timeStr});});}}
        style={{cursor:"pointer",padding:"2px 8px",borderRadius:R.pill,fontWeight: FW.semi,fontSize: T.body,background:r.hasTables?"rgba(220,252,231,0.8)":"rgba(254,249,195,0.8)", /* @fixed-fill */ color:r.hasTables?KTXT_OK:KTXT_TIGHT,border:"1px solid "+(r.hasTables?"rgba(134,239,172,0.5)":"rgba(253,230,138,0.5)"),boxShadow:"var(--shadow-flat)"}}>{r.timeStr}</span>
    );});
  }
  // v15.8.0 cont.4: the kitchen suggestion sub-panel (the part that appears when the
  // kitchen is busy) eases in/out via Reveal — the same effect as the Summary panel.
  const kitchenSugBlock=(kitchenSugg&&(kitchenSugg.before.length||kitchenSugg.after.length))?<div style={{marginTop:8}}><div style={{fontSize: T.small,color:S.muted,marginBottom:6}}><span
          style={{background:"rgba(220,252,231,0.8)", /* @fixed-fill */ color:KTXT_OK,padding:"2px 6px",borderRadius:R.pill,fontSize: T.micro,fontWeight: FW.semi}}>green</span>= tables available  <span
          style={{background:"rgba(254,249,195,0.8)", /* @fixed-fill */ color:KTXT_TIGHT,padding:"2px 6px",borderRadius:R.pill,fontSize: T.micro,fontWeight: FW.semi}}>yellow</span>= kitchen ok, tables tight</div>{kitchenSugg.before.length?<div style={{marginBottom:4}}><span style={{fontWeight: FW.bold,fontSize: T.body}}>Before: </span><span style={{display:"inline-flex",gap:4,flexWrap:"wrap"}}>{renderKitchenTimes(kitchenSugg.before)}</span></div>:null}{kitchenSugg.after.length?<div><span style={{fontWeight: FW.bold,fontSize: T.body}}>After: </span><span style={{display:"inline-flex",gap:4,flexWrap:"wrap"}}>{renderKitchenTimes(kitchenSugg.after)}</span></div>:null}</div>:
    (kitchenBusy?<div style={{marginTop:6,fontSize: T.body,color:kitchenScan.pending?S.muted:"var(--danger-text)"}}>{kitchenScan.pending?<><BusyMark />Looking for quieter times…</>:"No kitchen-friendly alternatives found nearby."}</div>:null);
  // v17.15.2. Two things happened here, and only the FIRST is the pane sweep.
  //
  // (1) The BUSY state was the banned semantic triple and is now an AlertPanel.
  //     The CALM state deliberately is not: --bg-soft with a neutral border is
  //     an information panel, not a notice, and the whole point of the strip
  //     shape is that it means "something needs your attention".
  //
  // (2) The "Kitchen busy" chip was an OutlineChip written by hand — 2px-ish
  //     border, pill radius, transparent fill, bold semantic text — with its
  //     ink from --text-required and its border from a hand-written
  //     rgba(220,38,38,0.4). That is the border-and-ink-from-unrelated-families
  //     defect v17.15.0 removed from the two real chips, surviving here because
  //     nothing scans for a chip that never imported the atom. It was also a
  //     THEME-INVARIANT ink (#dc2626) on a fill that inverts, the same fault as
  //     the offline section: measured 4.11:1 in light and 2.86:1 in dark,
  //     below AA in both and worst in dark. `tone="danger"` gives 7.08 / 7.27
  //     with the border derived from the ink.
  //
  // (3) /code-review: ONE element type across both states, not a ternary between
  //     an AlertPanel and a div. React reconciles by type, so the ternary threw
  //     the whole subtree away on every busy<->calm flip — taking the
  //     suggestions `Reveal` with it, so the chips vanished in a frame instead
  //     of collapsing. That was a REGRESSION: before this version the wrapper
  //     was a single div whose styles changed, and the Reveal simply stayed.
  //     `AlertPanel` takes tone/tint overrides precisely so a caller can render
  //     a non-default fill, so the calm state is the same component wearing the
  //     neutral pane — which additionally lets the tint cross-fade.
  const kitchenSection=kitchenLoad?<AlertPanel
    role="warn"
    icon={kitchenBusy?AlertIcon:null}
    title={kitchenBusy?"Kitchen may be busy":null}
    tint={kitchenBusy?undefined:"var(--bg-soft)"}
    style={{marginBottom:14,transition:"background-color "+M.move,...(kitchenBusy?null:{border:"1px solid var(--border-soft)",paddingTop:10})}}>
    {/* Indented under the title only when there IS one; the calm state has no
        mark to line up under, so it takes the pane's own padding. */}
    <div style={{padding:kitchenBusy?"4px "+NOTIF_PAD_X+"px 4px "+NOTIF_GUTTER+"px":"0 "+NOTIF_PAD_X+"px",fontSize: T.body,color:kitchenBusy?"var(--text-primary)":S.muted}}><div
      style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}><span><span style={{fontWeight: FW.bold}}>Starting at this time: </span>{startingPhrase(kitchenLoad)}</span>{kitchenBusy?<OutlineChip tone="danger" size="small">Kitchen busy</OutlineChip>:null}</div><Reveal show={!!kitchenSugBlock}>{kitchenSugBlock}</Reveal></div>
  </AlertPanel>:null;

  // v17.6.0: which statuses the edit form offers.
  //
  //   • pending   → only ">Confirmed" (the v17.0.0 gating rule: a pending
  //                 booking's ONLY forward status is confirmed; Cancel/Delete
  //                 stay reachable elsewhere for the decline flow).
  //   • otherwise → confirmed / seated / completed / cancelled, as before, PLUS
  //                 ">Pending" — but only while the party has NOT sat down.
  //                 Walking a confirmed (or a revived cancelled) booking back to
  //                 "awaiting confirmation" is a real thing; offering it on a
  //                 seated or completed visit would contradict a physical fact
  //                 that already happened.
  //
  // The trailing filter drops the booking's CURRENT status, so no row ever
  // offers a no-op button.
  const statusTargets=(function(){
    if(form.status==="pending") return ["confirmed"];
    const base=["confirmed","seated","completed","cancelled"];
    const sat=form.status==="seated"||form.status==="completed";
    // v17.16.12: keyed on the DRAFT's date, not the viewed one — this form can
    // move a booking to another day, and the question is whether the day it
    // will END UP on has already closed. Offering "seated" there is offering
    // something the close-time auto-complete undoes on the next tick.
    const noSeat=seatingClosed(form.date,today,nowMins);
    return (sat?base:base.concat(["pending"]))
      .filter(function(s){return s!==form.status;})
      .filter(function(s){return s!=="seated"||!noSeat;});
  })();
  const quickStatusBtns=editId?<Section style={{position:"relative"}}>{statusFlash?(
        <div key={statusFlash.k} className="mgt-wipe-ltr" style={{position:"absolute",inset:0,borderRadius:R.card,pointerEvents:"none",zIndex:0,background:statusFlash.color,opacity:0.5}} />
      ):null}<div style={{position:"relative",zIndex:1,display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}><span style={{fontSize: T.body,color:"var(--text-secondary)",fontWeight: FW.medium,marginRight:4}}>Status:</span>{STATUS_ROW.map(function(s){const offered=statusTargets.indexOf(s)>=0;return (
        // v17.10.0: the per-status mark, from the ONE source in Icons.jsx that
        // this row, the List card and the quick-status popup all read.
        <RowSlot key={s} show={offered} gap={6}>{offered?<button
          className="mgt-hover-scale"
          style={mkBtn({background:STATUS_BTN_BG[s],color:BLOCK_INK[s]||"var(--text-on-accent)",textTransform:"capitalize",minHeight:H.control,display:"inline-flex",alignItems:"center",gap:6})}
          title={s==="cancelled"?"Cancel this booking (asks again first)":"Change this booking's status to "+s+", saved with the booking"}
          onClick={function(){flashStatus(s);if(s==="cancelled"){onRequestCancel(editId);return;}setForm(function(f){return Object.assign({},f,{status:s});});}}><StatusIcon status={s} size={IC.control} />{s}</button>:null}</RowSlot>
      );})}</div></Section>:null;

  // v19.0.3 (Patryk): History and Delete live in one ⋯, "as the one which
  // exists in the WhatsApp inbox" (ActionMenu, the inbox's own menu, shared).
  // Book again stays a button beside it. The menu opens UPWARD from the footer's
  // left (`above`, `align="left"`): nothing is under the footer but the card's
  // edge. History is a row only when the booking has history, its count a grey
  // badge and, in the spoken name, words ("History, 1 entry"), as the icon
  // button's name carried it since v18.0.0. Delete is the red row under a
  // hairline, raising the SAME confirm as the List's Delete (App's confirmDel),
  // and ActionMenu hands focus back to the ⋯ before it runs, so the confirm's
  // `inert` does not strand it. Edit mode only: a new booking has neither.
  const moreMenu=(function(){
    if(!editId) return null;
    const cur=bookings.find(function(b){return b.id===editId;});
    const n=cur&&cur.history?cur.history.length:0;
    const items=[];
    if(n){
      const entries=n+" "+(n===1?"entry":"entries");
      items.push({id:"history",label:"History",icon:HistoryIcon,badge:n,
        ariaLabel:"History, "+entries,
        title:"Show who changed this booking and when, "+entries+keyHint("history"),
        onPick:function(){onOpenHistory();}});
    }
    items.push({id:"delete",label:"Delete booking",icon:TrashIcon,danger:true,
      title:"Delete this booking (asks again first)",
      onPick:function(){onRequestDelete(editId);}});
    return <ActionMenu items={items} above align="left" label="More actions for this booking" />;
  })();
  // v14: Book Again button — visible only in Edit Booking modal when status is
  // seated or completed. One tap closes the edit modal and opens a new-booking
  // form pre-filled with this customer's details (name, phone, size, preference,
  // preferred tables, original time). Staff must still pick a date.
  const bookAgainBtn=(function(){
    if(!editId) return null;
    const cur=bookings.find(function(b){return b.id===editId;});
    if(!cur) return null;
    if(!bookAgainOffered(cur)) return null;
    // v18.19.0: the mark every Book again button carries (BookAgainIcon), on
    // the footer's own geometry; inline-flex like Delete beside it.
    return (
      <button
        onClick={function(){onBookAgain(cur);}}
        title={"Start a new booking for this guest, their details filled in"+keyHint("bookAgain")}
        className="mgt-hover-scale"
        style={mkBtn({fontSize: T.body,background:"var(--app-success-solid)",padding:"8px 16px",minHeight:36,display:"inline-flex",alignItems:"center",gap:6})}><BookAgainIcon size={IC.control} />Book again</button>
    );
  })();
  // v14: "return guest" banner at top of form when this is a Book Again creation.
  // v14 p1: reads src.scheduledTime so the displayed time matches the confirmed
  // plan, not the seated-shifted time.
  const returnOfBanner=(function(){
    if(editId||!form.returnOf) return null;
    const src=bookings.find(function(b){return b.id===form.returnOf;});
    if(!src) return null;
    const srcTime=src.scheduledTime||src.time;
    return (
      <div
        /* v17.8.0 correction (Patryk): was a filled card banner — pale green
           fill + matching border + bold green text, i.e. the exact three-copies-
           of-one-signal shape CLAUDE.md bans, and the generic "AI wrote this"
           alert box. It is now the OUTLINE PILL used by the Regular / N-past-
           visits chips it sits directly above, so the two read as one family:
           no fill, a 2px border in the semantic hue, text in the same family.
           Copy trimmed — the old sentence restated "re-booking" after a title
           that already says Book again — but "set a date" STAYS. Book Again
           deliberately clears the date to force a deliberate choice, and the
           Save button is disabled until one is set with nothing on screen
           explaining why. That clause is the explanation, not decoration. */
        /* Centred under the title pill it belongs to. `inline-flex` alone
           left-aligns, because the banner is a sibling of the title's centred
           wrapper rather than inside it — so it needs `width:fit-content` plus
           auto side margins to shrink-wrap AND centre. */
        style={{display:"flex",width:"fit-content",margin:"0 auto 10px",alignItems:"center",border:"2px solid var(--suggest-border)",borderRadius:R.pill,padding:"2px 10px",fontSize: T.small,fontWeight: FW.bold,color:"var(--success-text)"}}>{"Return guest · "+src.name+" · "+formatDay(src.date)+" "+srcTime+" — set a date"}</div>
    );
  })();

  // v17.12.0: the message is announced, and the field that caused it points at
  // it. Two separate wirings, and they need opposite mount strategies.
  //
  // The `role="alert"` wrapper is ALWAYS rendered, even with no error. An alert
  // is announced when its CONTENT changes, and a region that arrives already
  // holding its first message is the live-region pitfall this version keeps
  // running into (see notifAnnounce in App). An empty div is a block box with
  // no content, padding or margin, so it costs nothing visually — verified
  // against the footer layout, which is a fragment.
  //
  // Assertive rather than polite because this fires in response to pressing
  // Save: the user is waiting on exactly this answer.
  // v17.15.0: the shared InlineAlert. `id` stays on the element itself, because
  // that is what `aria-describedby` names — `Fld` emits the reference only when
  // the caller says the field is invalid, and a describedby aimed at an id not
  // in the tree is the dangling reference the atom exists to avoid.
  // v17.15.0: eased, in BOTH directions. The alert appears and disappears while
  // the modal is open and being read — pressing Save raises it, typing into the
  // field clears it — so it is exactly the case the in-and-out rule is about,
  // and it was snapping the footer (and the card above it) by its own height.
  // `Reveal` caches its last truthy child, which is what makes the exit animate
  // once `error` is already null. The `role="alert"` div stays OUTSIDE it and
  // permanently mounted: a live region announces a change to its CONTENT, so a
  // region that arrives holding its message says nothing.
  // v18.14.0 (H4): Save refuses a number with no country, and fixing that was
  // Code, Spain, Save again, with the guest on the line. The pinned codes sit in
  // the refusal: a tap writes the code and carries on with what was refused
  // (`onPickCode`, App's `pickPhoneCode`). Nothing is assumed until the tap, so
  // v18.1.0's no-default-country decision stands. No pins means the sentence alone.
  // v18.14.0 (correction 3): the codes run edge to edge under the sentence, in
  // equal cells, a grid because a phone's six are 3 + 3 (`codeColumns`). A phone's
  // 2px less padding a side is what keeps the sentence on one line at 375.
  // v18.18.0 (Patryk): and a last button, "Other code…", for a code no pinned one
  // gives. It opens the whole list, every country included (someone who missed
  // Spain's button still finds Spain by typing), and a pick there is a button's tap:
  // `onPickCode`. A row of its own, as wide as the codes: its words need ~137px and a
  // code's cell is 79 on the tablet with the six pinned by default (measured). The
  // list opens UPWARD, because under the refusal there is only the Save row. With no
  // pins it stands alone under the sentence.
  const noCode=error===NO_CODE_REFUSAL;
  const codes=noCode?pinnedCodes(pinnedCountries):[];
  const codeGrid=codes.length?<div style={{display:"grid",gridTemplateColumns:"repeat("+codeColumns(codes.length,isMobile)+",1fr)",gap:SP.snug}}>{codes.map(function(c){return <TimeChip key={c.iso} time={c.iso} label={c.label} description={"Put "+c.label+" in front of the number and try again"} onPick={onPickCode} style={{minHeight:H.control,padding:"0 8px"}} />;})}</div>:null;
  const errorEl=<div role="alert"><Reveal show={!!error}>{error?
    <InlineAlert id={FORM_ERROR_ID} style={{marginBottom:14,rowGap:SP.snug,...(noCode&&isMobile?{padding:"10px 12px"}:null)}} below={noCode?<div style={{display:"flex",flexDirection:"column",gap:SP.snug}}>{codeGrid}<div style={{position:"relative"}}><CountryPicker label="Other code…" description="Choose another country's code for the number, and try again" above onPick={onPickCode} style={OTHER_CODE} /></div></div>:null}>{error}</InlineAlert>
  :null}</Reveal></div>;
  // Gated on `error` as well as the field name, so the id handed to
  // aria-describedby can only ever name an element that is on screen.
  function invalidField(name){return !!error&&errorField===name;}

  const resetDurBtn=<DurationReset show={!!form.customDur} onReset={function(){setForm(function(f){return Object.assign({},f,{customDur:null});});}} />;
  const endTime=form.time?toTime(toMins(form.time)+dur):"--";

  // v14.4.1: action row pinned to the modal bottom via Overlay's `footer` slot.
  // errorEl rides above the buttons so a save/availability error stays visible
  // without scrolling. marginTop dropped — the footer region's borderTop+padding
  // provides the separation now.
  // v17.0.0: pending flow. New bookings get a left-aligned "Save pending"
  // (saves the booking with status=pending — still awaiting confirmation).
  // Editing a booking whose PERSISTED status is pending gets "Save&confirm"
  // to the right of Save booking; it slides out to the RIGHT (Presence,
  // mgt-slide-*-r) the moment the draft status leaves "pending" (the >Confirmed
  // status button), per spec.
  const origPendingBooking=editId?bookings.find(function(b){return b.id===editId&&b.status==="pending";}):null;
  const footerEl=(
    <>
      {errorEl}
      {/* v18.14.0 (H3): the live region stays mounted for the reason `errorEl`'s
          does: a region that arrives holding its message says nothing. A named
          refusal yields to Save's, which is the same sentence: two panes saying
          one thing read as a fault. */}
      <div role="status"><Reveal show={lineShown&&!(lineAvail.refusal&&lineAvail.refusal===error)}>{availLine}</Reveal></div>
      <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}><div style={{display:"flex",gap:6,flexWrap:"wrap"}}>{moreMenu}{bookAgainBtn}{(function(){
        if(editId) return null;
        const canSave=!!form.date;
        return (
          <button
            disabled={!canSave}
            onClick={onSavePending}
            title="Save the booking as pending, still to be confirmed with the guest"
            className="mgt-hover-scale"
            /* v17.8.0: demoted from a solid amber pill to the OUTLINE treatment
               (CLAUDE.md's second label shape — no fill, 2px border in the
               semantic hue, text in the same family). It used to be one of three
               equally loud saturated pills in this footer, so the row had no
               primary at all at the highest-stakes moment in the app. It is an
               ALTERNATIVE save, not the main one, and it should look like it.
               The amber pair here is a legitimate use of --status-pending-*:
               both the text token and the sheet under it flip with the theme,
               unlike the banned case where a flipping token sits on a fixed fill.
               v18.1.0: the ring is --pending-outline (the ink at 70%) — the
               fill-derived one measured 1.44:1 on the light sheet (index.css). */
            style={{background:"transparent",border:"2px solid "+(canSave?"var(--pending-outline)":"var(--border-soft)"),borderRadius:R.pill,padding:"8px 16px",cursor:canSave?"pointer":"not-allowed",fontSize: T.lead,fontWeight: FW.semi,color:canSave?"var(--status-pending-text)":"var(--text-faint)",minHeight:44}}>Save pending</button>
        );
      })()}</div>{/* v18.18.0 (Patryk): Back and Save keep the right where the row wraps
          (an edit at 375, with Delete): `space-between` started them on the
          second line at the left. DESIGN.md, "A control keeps its side". */}<div style={{display:"flex",gap:8,marginLeft:"auto"}}><button
        className="mgt-hover-scale"
        /* v17.8.0: was BTN.cancel — the RED one. In this app "cancel" means
           cancel the BOOKING, which is why that token is red; this button closes
           the FORM. CLAUDE.md named this exact trap and the fix (until v18.2.0
           removed the token), and it
           was sitting two buttons away from a red-adjacent amber and a blue
           primary, so the footer read as three warnings. The quiet button is the
           neutral dialog secondary. */
        style={mkBtn({minHeight:44,padding:"10px 18px",background:BTN.quiet})}
        title={"Close the form, asking first if anything changed"+keyHint("close")}
        onClick={function(){onClose();}}>Back</button>{(function(){
        // v14 p1 (Issue 3): Save is disabled when date is empty. Prevents the
        // dd.mm.yyyy placeholder state from being submitted (esp. via Book Again
        // where we intentionally clear the date to force staff to pick one).
        const canSave=!!form.date;
        return (
          <button
            disabled={!canSave}
            onClick={onSave}
            title={"Save the booking and close the form"+keyHint("confirm")}
            className="mgt-hover-scale"
            style={mkSolidBtn(canSave?S.accent:"var(--btn-disabled)",{cursor:canSave?"pointer":"not-allowed",color:canSave?"var(--text-on-accent)":"var(--btn-disabled-ink)",boxShadow:canSave?"var(--shadow-btn-accent)":"none"})}>Save booking</button>
        );
      })()}{origPendingBooking?(
        <Presence show={form.status==="pending"} inClass="mgt-slide-in-r" outClass="mgt-slide-out-r" tag="span">
          <button
            disabled={!form.date}
            onClick={onSaveConfirm}
            title="Save the booking and mark it confirmed"
            className="mgt-hover-scale"
            style={mkSolidBtn(form.date?"var(--app-success-solid)":"var(--btn-disabled)",{cursor:form.date?"pointer":"not-allowed",color:form.date?"var(--text-on-accent)":"var(--btn-disabled-ink)",boxShadow:form.date?"var(--shadow-btn-success)":"none"})}>Save&confirm</button>
        </Presence>
      ):null}</div></div>
    </>
  );

  // ── The form modal itself ──
  return (
    <Overlay onClose={function(){onClose();}} footer={opened?footerEl:NO_FOOTER_YET} waiting={opened?null:"Checking the tables…"} covered={covered} header={<ModalTitle background={form.returnOf?"var(--app-success-solid)":"var(--app-new)"}>{editId?"Edit booking":(form.returnOf?"Book again":"New booking")}</ModalTitle>}>{opened?<AutoHeight>{returnOfBanner}{/* v17.15.2: Reveal-wrapped. It appears and disappears as you change the DATE — the most-used control on this form — and it was the one banner in the modal doing that by hard cut while its three siblings below (regular / no-show / duplicate-phone) had eased since v17.8.0. */}<Reveal show={!!closedBanner}>{closedBanner}</Reveal><Section><div style={{display:"grid",gridTemplateColumns:formCols,gap:12}}><Fld label="Customer name" req={true} invalid={invalidField("name")} describedBy={FORM_ERROR_ID}>{function(fid,reqAttrs){return <div style={{position:"relative"}}><input
            id={fid}
            {...reqAttrs}
            value={form.name}
            /* v17.10.0: the dropdown reopens on TYPING and on CLICK, not only on
               focus. Picking a row calls preventDefault on mousedown so the input
               keeps DOM focus, and the pick handler then clears this flag — so the
               field ends up focused with the list closed and NO further `focus`
               event can ever fire. Typing more did nothing; you had to tab away
               and come back. That is the whole of "the suggestions only work the
               first time you type something in". */
            onChange={function(e){setNameFocus(true);setForm(function(f){return Object.assign({},f,{name:e.target.value});});}}
            onFocus={function(){setNameFocus(true);}}
            onClick={function(){setNameFocus(true);}}
            onBlur={function(){setNameFocus(false);}}
            placeholder="Full name"
            title="The guest's name; typing suggests guests who have booked before"
            className="mgt-hover-scale"
            style={inp()} />{nameDropdown}</div>;}}</Fld><Fld label="Phone number" invalid={invalidField("phone")} describedBy={FORM_ERROR_ID}>{function(fid,attrs){return <PhoneField
            /* v18.1.0: the country code is its own control (PhoneField,
               CountryPicker). `form.phone` is still ONE string, so every
               consumer below — the suggestion list, the chips, the duplicate
               warning — reads exactly what it read before. The old "+" typed
               on focus is gone: the code lives in the picker now. The label
               names the NUMBER box, which is where the typing happens.
               v18.2.0 phase 19: no default country — the picker starts empty,
               and Save refuses a number without a code ("phone" is its
               errorField, so the state attrs land on the number box). */
            value={form.phone}
            /* /code-review: only TYPING opens the suggestion list. A country
               pick left it open with focus on the picker, where no blur of the
               number box can ever arrive to close it. v18.2.0 phase 20: typing
               is the change with NO source — a code detected on blur ("detect")
               happens as the box closes the list, and must not reopen it. */
            onChange={function(v,src){if(!src) setPhoneFocus(true);setForm(function(f){return Object.assign({},f,{phone:v});});}}
            pinned={pinnedCountries}
            inputProps={Object.assign({id:fid},attrs,{
              /* Same reopen fix as the name field above. */
              onFocus:function(){setPhoneFocus(true);},
              onClick:function(){setPhoneFocus(true);},
              onBlur:function(){setPhoneFocus(false);}})}
          >{phoneDropdown}</PhoneField>;}}</Fld></div><Reveal show={!!custChips}>{custChips}</Reveal></Section><Section><div style={{display:"grid",gridTemplateColumns:formCols,gap:12}}><Fld label="Date" invalid={invalidField("date")} describedBy={FORM_ERROR_ID}>{function(fid,attrs){return <><DateField
            /* v18.0.0 session 7: the weekday inside the pill. Fld's id and
               state attrs name the INPUT, so they ride in inputProps. */
            inputProps={dateLocked
              ?Object.assign({id:fid},attrs,{readOnly:true,"aria-readonly":true,"aria-describedby":[attrs&&attrs["aria-describedby"],DATE_LOCK_ID].filter(Boolean).join(" ")})
              :Object.assign({id:fid},attrs)}
            value={form.date}
            onChange={function(e){setForm(function(f){return Object.assign({},f,{date:e.target.value});});}}
            description="The day of the booking"
            style={inp()} /><Reveal show={dateLocked}>{dateLocked?<div id={DATE_LOCK_ID} style={{fontSize: T.small,color:S.muted,paddingTop:4}}>Change the status to change the date</div>:null}</Reveal></>;}}</Fld><Fld label="Time" invalid={invalidField("time")} describedBy={FORM_ERROR_ID}>{function(fid,attrs){return <input
            id={fid}
            {...attrs}
            type="time"
            value={form.time}
            onChange={function(e){setForm(function(f){return Object.assign({},f,{time:e.target.value});});}}
            min={String(fh.open).padStart(2, "0") + ":00"}
            /* v18.0.0 session 8 (C7): the last start, not the close. `lastStartMins`
               caps at midnight, so the ">= 24" branch this replaced is inside it. */
            max={toTime(lastStartMins(fh.close))}
            title="The time the party arrives, up to the day's last start"
            className="mgt-hover-scale"
            style={inp()} />;}}</Fld><Fld label="Seating preference">{function(fid){return <select
            id={fid}
            value={form.preference}
            onChange={function(e){setForm(function(f){return Object.assign({},f,{preference:e.target.value});});}}
            title="Where the party would like to sit; Auto lets the app choose"
            className="mgt-hover-scale"
            style={mkSel()}><option value="auto">Auto (recommended)</option>{INDOOR.length>0?<option value="indoor">Indoor</option>:null}{OUTDOOR.length>0?<option value="outdoor">Outdoor</option>:null}</select>;}}</Fld><Fld label="Number of guests"><div style={{display:"flex",alignItems:"center",gap:6}}><button
              className="mgt-hover-scale"
              style={{background:"var(--bg-stepper)",border:"1px solid var(--border-soft)",borderRadius:R.pill,width:H.control,height:H.control,fontSize: T.display,cursor:"pointer",color:S.text,fontWeight: FW.semi,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxShadow:"var(--shadow-input)"}}
              aria-label="Decrease number of guests"
              title="Decrease the number of guests, one at a time"
              {...stepPress(function(){const v=Math.max(1,(Number(form.size)||2)-1);setForm(function(f){return Object.assign({},f,{size:v});});})}>−</button><span
              style={{minWidth:56,textAlign:"center",fontSize: T.lead,fontWeight: FW.bold,color:S.text}}>{String(Number(form.size)||2)}</span><button
              className="mgt-hover-scale"
              style={{background:"var(--bg-stepper)",border:"1px solid var(--border-soft)",borderRadius:R.pill,width:H.control,height:H.control,fontSize: T.display,cursor:"pointer",color:S.text,fontWeight: FW.semi,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxShadow:"var(--shadow-input)"}}
              aria-label="Increase number of guests"
              title="Increase the number of guests, one at a time"
              {...stepPress(function(){const v=Math.min(25,(Number(form.size)||2)+1);setForm(function(f){return Object.assign({},f,{size:v});});})}>+</button></div></Fld><Fld label="Duration"><div style={{position:"relative",display:"flex",alignItems:"center",gap:6}}><button
              className="mgt-hover-scale"
              style={{background:"var(--bg-stepper)",border:"1px solid var(--border-soft)",borderRadius:R.pill,width:H.control,height:H.control,fontSize: T.display,cursor:"pointer",color:S.text,fontWeight: FW.semi,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxShadow:"var(--shadow-input)"}}
              aria-label="Decrease duration"
              title="Decrease how long the party stays, 15 minutes at a time"
              {...stepPress(function(){const v=Math.max(15,Math.min(480,dur-15));setForm(function(f){return Object.assign({},f,{customDur:v===auto?null:v});});})}>−</button><span
              style={{minWidth:56,textAlign:"center",fontSize: T.lead,fontWeight: FW.bold,color:S.text}}>{countLabel(dur,"min")}</span><button
              className="mgt-hover-scale"
              style={{background:"var(--bg-stepper)",border:"1px solid var(--border-soft)",borderRadius:R.pill,width:H.control,height:H.control,fontSize: T.display,cursor:"pointer",color:S.text,fontWeight: FW.semi,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,boxShadow:"var(--shadow-input)"}}
              aria-label="Increase duration"
              title="Increase how long the party stays, 15 minutes at a time"
              {...stepPress(function(){const v=Math.max(15,Math.min(480,dur+15));setForm(function(f){return Object.assign({},f,{customDur:v===auto?null:v});});})}>+</button><span style={{fontSize: T.body,color:S.text,marginLeft:4}}>{"End: "+endTime}</span>{resetDurBtn}</div></Fld></div></Section><Reveal show={!!kitchenLoad}>{kitchenSection}</Reveal>{tablesBtn}{quickStatusBtns}<Section style={{display:"flex",flexDirection:"column",gap:12}}><Fld label="Notes">{function(fid){return <textarea
          id={fid}
          value={form.notes}
          onChange={function(e){setForm(function(f){return Object.assign({},f,{notes:e.target.value});});}}
          rows={2}
          placeholder="Allergies, special requests..."
          title="Anything staff should know: allergies, requests; shown when the party is seated"
          className="mgt-hover-scale"
          style={mkArea()} />;}}</Fld>{/* v18.5.0: the tags, under the notes they take over from. A kind with
          no tags in the list (Settings → Customers → Tags) is not drawn. */}{guestTagChoices.length?<Fld label="Guest tags"><TagChips
          tags={guestTagChoices}
          on={guestTagsOn}
          description={function(label){return "Add "+label+" to this guest's tags on all their bookings, or take it off";}}
          onToggle={function(id){setForm(function(f){return Object.assign({},f,{guestTagEdits:toggleTagEdit(f.guestTagEdits,guestTagsBase,id)});});}} /></Fld>:null}{occasionChoices.length?<Fld label="Occasion"><TagChips
          tags={occasionChoices}
          on={form.tags}
          description={function(label){return "Mark this visit as "+label+", or take it off";}}
          onToggle={function(id){setForm(function(f){const cur=cleanTagIds(f.tags);return Object.assign({},f,{tags:cur.indexOf(id)>=0?cur.filter(function(x){return x!==id;}):cleanTagIds(cur.concat([id]))});});}} /></Fld>:null}{/* v16.3.0: deposit / prepayment amount (€). Empty = none.
          v18.3.1: `inputMode="numeric"`, the digit pad (Patryk, on the iPhone).
          Not "decimal": on a Spanish-locale phone that pad types a comma, which
          sanitize's Number() reads as 0, and deposits are whole euros. */}<Fld label={"Deposit (" + (currency || "€") + ")"}>{function(fid){return <input
          id={fid}
          type="number"
          inputMode="numeric"
          min={0}
          step={5}
          value={form.deposit}
          onChange={function(e){setForm(function(f){return Object.assign({},f,{deposit:e.target.value});});}}
          placeholder="0"
          title="Money the guest paid ahead, in whole amounts; it shows on the booking"
          className="mgt-hover-scale"
          style={inp()} />;}}</Fld>{/* v18.0.0: the gift voucher attached to this booking. ATTACHED, not
        redeemed — the ledger entry is written when the booking is completed.
        It sits INSIDE this Section, beside Notes and Deposit, and is a `Fld`
        like both of them: the first version gave it its own Section and its own
        hand-written heading, so one label treatment existed twice on one form.
        Rendered only once vouchers are actually in use, so an app that has
        never issued one is unchanged, and v18.0.0 phase 4 adds the module
        gate FIRST: off hides the field even on a booking that already carries a
        code, which is the whole meaning of the switch. The code itself stays in
        the draft and is saved back untouched — hidden is not deleted. */}{vouchersOn&&((vouchers&&vouchers.length)||form.voucherCode)?(
        <VoucherPicker
          code={form.voucherCode||""}
          onChange={function(c){setForm(function(f){return Object.assign({},f,{voucherCode:c});});}}
          vouchers={vouchers}
          vouchersByCode={vouchersByCode}
          bookings={bookings}
          bookingId={editId}
          carriedFrom={voucherCarriedFrom}
          suggestions={voucherSuggestions}
          currency={currency} />
      ):null}</Section>{/* v16.3.0 correction: "Repeat weekly" only shows when standing bookings are ON in Settings (new bookings only). v18.3.5: and only for an account that may manage them (`recurringManage`, in App's `standingEnabled`) — without it the booking saved stamped with a rule the rules file then refused. */}{!editId&&standingEnabled?(
        <Section>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12}}>
            <div style={{textAlign:"left"}}>
              <div style={{fontSize: T.lead,fontWeight: FW.semi,color:"var(--text-primary)"}}>Repeat weekly</div>
              <div style={{fontSize: T.body,fontWeight: FW.regular,color:"var(--text-faint)",marginTop:2}}>
                {"Create a standing booking every "+(WEEKDAY_LONG[new Date(form.date).getUTCDay()]||"week")+(form.time?" at "+form.time:"")+". Manage it in Settings → General → Standing bookings."}
              </div>
            </div>
            <Toggle label="Repeat weekly" description="Make this a standing booking, the same day and time every week" on={!!form.repeatWeekly} onClick={function(){setForm(function(f){return Object.assign({},f,{repeatWeekly:!f.repeatWeekly});});}} />
          </div>
        </Section>
      ):null}</AutoHeight>:null}</Overlay>
  );
}
