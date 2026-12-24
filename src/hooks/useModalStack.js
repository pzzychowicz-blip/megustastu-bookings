// src/hooks/useModalStack.js — v17.14.0
//
// ONE ordered stack of open modal surfaces, replacing eighteen independent
// visibility booleans in App.jsx.
//
// ── Why this exists ─────────────────────────────────────────────────────────
// Two of the recurring bug classes CLAUDE.md documents were properties of the
// booleans, not of any one modal:
//
//   "the Esc chain bypasses every `onClose`" — the chain in
//   useKeyboardShortcuts called the state setters DIRECTLY, so any behaviour
//   attached by wrapping a mount-site `onClose` (a confirm, a cleanup) was
//   silently skipped unless you also edited the chain.
//
//   "adding a new drafting surface = three wirings, not one" — a baseline, a
//   requestClose*, AND an Esc branch, each in a different place.
//
// Both were paid per modal, and both were the same defect: the *set* of open
// surfaces and their *order* were spread across eighteen `useState` calls, a
// hand-written descending chain, a second hand-written chain for Enter, a
// hand-written `topLayer` expression, and a seventeen-term `anyModal`. Nothing
// held them in step, so the app shipped with `showWaitlist` missing from four
// of the five (found while writing this: the waitlist Overlay could not be
// closed with Esc, did not suppress single-letter shortcuts, and did not mark
// the page behind it `inert`).
//
// ── The order is DECLARED, not the push order ───────────────────────────────
// `MODAL_Z` is the app's z-order, ascending. It is exactly the old Esc chain
// read bottom-up, so Escape behaves identically — but it is now data, and a
// modal added without a place in it is a visible omission rather than a
// silently unreachable surface.
//
// Push order breaks ties. Nothing today opens two modals at the same rank.
import { useState, useCallback } from "react";

// Ascending z-order. Escape acts on the LAST open entry of this list.
export const MODAL_Z=[
  "form",        // the booking form — the bottom of every stack it takes part in
  "week",        // the More popover
  "print",       // v18.4.0: the print chooser, the Summary's other button
  "waitlist",    // the waitlist panel
  // ── WA sandbox (17.15.0-wa-sandbox) ────────────────────────────────────────
  // The module's four surfaces, ranked rather than OR'd by hand into `anyModal`
  // — which is exactly what `showWaitlist` above was doing when it turned out to
  // be missing from four of the five lists. The inbox is a BASE surface: things
  // open over it, and it closes itself when the booking form takes over (see
  // `returnToInboxKey` in App), so it never stacks with the form. The simulator
  // and the two confirms are raised FROM the inbox, so they rank above it; the
  // confirms outrank the simulator because a decision must be reachable over a
  // tool. These ranks are unconditional while the WA UI is `WA_SANDBOX`-gated:
  // a rank that never opens costs one map entry, and tests/modal-stack.test.js
  // requires every `setModalFor` id in App to have one whether or not the build
  // renders it.
  "inbox",       // the WhatsApp inbox panel
  "walkin",
  "manual",      // manual table assign — opens over the form
  "block",
  "search",
  "prefpicker",
  "sim",         // WA sandbox: the message simulator, opened from the inbox header
  "del",
  "waarchive",   // WA sandbox: archive-conversation confirm
  "wadelete",    // WA sandbox: delete-conversation confirm
  // v18.8.0: the photo viewer, opened from a thumbnail in the inbox's thread.
  // Above the inbox and the simulator it can be opened beside; below the
  // app's confirms, none of which it can raise.
  "waphoto",
  "cancel",
  "reshuffle",
  "kitchen",     // the kitchen-load confirm, raised BY a save
  "voucher",     // the redeem prompt, raised BY a completion — same shape
  // v18.0.0 phase 6: the INVERSE prompt, raised by a completed booking being
  // walked back. Same rank as its twin because only one of the two can ever be
  // open — a status change is either into `completed` or out of it.
  "voucherback",
  // v18.0.0 session 8 (item 7): the carry offer, raised AFTER a redeem prompt
  // has been answered and its write dispatched — so it ranks above both, and
  // the two money questions are never on screen together.
  "vouchercarry",
  // v18.0.0 session 8 (C3): the seat-clash confirm — "table 3 still has López
  // seated". Raised BEFORE the seat lands, so it ranks below the seat note,
  // which is raised AFTER one does. The two can never be open together: this
  // one closes when it is answered and the note opens on the far side of it.
  "seatclash",
  // v18.0.0 session 7: the seat note, raised BY a seat. It opens only after a
  // voucher walk-back prompt has been answered — never beside one — and above
  // the booking form, which a form-path seat has just closed.
  "seatnote",
  "history",
  "settings",
  // v18.0.0 phase 3: the capability grid opens from INSIDE the Settings
  // overlay, so it must rank above it — and its `escapeAction` case ships in
  // the same commit, which tests/modal-stack.test.js enforces.
  "roles",
  // v18.0.0 session 8: the activity log, beside `roles` for the same reason —
  // it is opened from the Admin tab and so must sit above the Settings overlay
  // it was opened from. The two never stack with each other.
  "activity",
  // v18.10.0: the special-day editor. Opened from Settings' Opening hours and
  // from the Summary, so it ranks above Settings; it never stacks with the
  // capability grid or the activity log.
  "specialday",
  "reminderdel", // renders above Settings in DOM order…
  "reminder",    // …and the editor is checked before it (v14 p7 order, kept)
  // v19.3.0 (#2): "Changed on another device too", z=260 like the one below, and raised
  // like it by the form under it: the booking's, or the reminder editor's over Settings.
  "bothchanged",
  "logout",      // v19.3.0 (#1): Log out with changes not sent yet; nothing else opens beside it
  "discard",     // z=260 — raised by the surface below it, so it must be near the top
  // v19.0.0 phase 10: a manager's approval (ApprovalModal), z=270. It can be asked
  // from any surface a refusal comes from, the Settings and Voucher ones included.
  "approve",
  "splitmenu",   // z=300 — above even the discard confirm
];
const RANK={};
MODAL_Z.forEach(function(id,i){RANK[id]=i;});

const EMPTY_STACK=[];

// ── Pure core (exported for tests) ──────────────────────────────────────────

// The one writer. `v` is the modal's payload: falsy closes, an updater function
// is applied to the current payload, anything else opens or replaces.
//
// **FALSY closes, which makes `0` and `""` unusable as payloads** (/code-review).
// That is the semantics the eighteen booleans already had — every mount site
// read `!!confirmDel` — so it is preserved rather than chosen, and no modal
// today carries a falsy-but-meaningful payload: ids are non-empty strings and
// the plain booleans are `true`. It is stated here and pinned in
// tests/modal-stack.test.js because the failure mode is silent: a future modal
// keyed on a numeric id would call `setModalFns.x(0)` and simply never appear,
// with nothing to grep for. A payload that can be falsy must be wrapped
// (`{id: 0}`), not passed bare.
//
// Re-opening an ALREADY-OPEN modal replaces its payload IN PLACE rather than
// moving it to the top — `setManualTarget(other)` while the picker is open is
// a payload change, not a new layer.
export function applyModal(stack,id,v){
  const at=stack.findIndex(function(e){return e.id===id;});
  const cur=at<0?null:stack[at].payload;
  const next=typeof v==="function"?v(cur):v;
  if(!next) return at<0?stack:stack.slice(0,at).concat(stack.slice(at+1));
  if(at<0) return stack.concat([{id:id,payload:next}]);
  if(cur===next) return stack;               // identical → no re-render
  const out=stack.slice();
  out[at]={id:id,payload:next};
  return out;
}

// The id of the visually topmost open modal, or null. Highest declared rank
// wins; push order breaks a tie. An id with no place in MODAL_Z ranks below
// everything, which is the conservative direction — it can still be closed,
// it just never claims the top.
export function topModal(stack){
  let best=null,bestRank=-1;
  for(let i=0;i<stack.length;i++){
    const r=RANK[stack[i].id];
    const rank=r===undefined?-0.5:r;
    if(rank>=bestRank){bestRank=rank;best=stack[i].id;}
  }
  return best;
}

// {id: payload} for the open entries — what the derived names read.
export function modalMap(stack){
  const m={};
  for(let i=0;i<stack.length;i++) m[stack[i].id]=stack[i].payload;
  return m;
}

// ── The hook ────────────────────────────────────────────────────────────────
export function useModalStack(){
  const [stack,setStack]=useState(EMPTY_STACK);
  const setModal=useCallback(function(id,v){
    setStack(function(prev){return applyModal(prev,id,v);});
  },[]);
  return {stack:stack,setModal:setModal};
}
