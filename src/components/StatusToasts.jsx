// ── StatusToasts ─────────────────────────────────────────────────────────────
// v17.3.4: extracted VERBATIM from App.jsx (de-monolith extraction #2 — the
// v15.8.0 "Notification layout" floating layer). Renders the TRANSIENT status
// toasts (loading / resync / reconnect / sync-fix / wait-added / undo / drag /
// reshuffled / load) over the top-centre of mainView, so they never reflow the
// grid. All STATE stays in BookingApp (the Phase D3
// locked decision — this component is rendering only); App mounts it inside
// the position:relative wrapper around <SlideView>{mainView}</SlideView>.
//
// v15.8.0 rules preserved:
//  • The toasts share ONE slot — only the highest-priority active one shows
//    (array order below = priority), overlapping in a 1-cell grid (gridArea
//    1/1) so a swap crossfades in place.
//  • The container is ALWAYS mounted (each Toast self-manages its in/out
//    lifecycle, so the container must outlive a toast's out-animation) —
//    empty + pointerEvents:none when idle, so it never blocks toolbar/grid
//    taps. z<modal (1000) / <quick-status popup (300).
//  • v17.1.2: width:fit-content — the Undo pill (and every toast) hugs its
//    text instead of stretching the column; long text still wraps at the
//    container's maxWidth. v18.14.0 (H5): that column is 480px, from 360, so a
//    move's sentence fits beside its Undo on the tablet (its row went from 72
//    to 32px, over the ruler and first rows it covers on a short screen), and
//    the button no longer wraps under the text at any width.
//
// Props (all scalars/strings/small objects — no derivations in here):
//  bookingsReady   — usePersistence: false until the first bookings snapshot
//  reloading       — v19.1.0: "Reload" was pressed on "Couldn't load bookings" and
//                    the server has not answered yet
//  loadStalled     — v17.5.1: the first read has exceeded the 15s watchdog, so
//                    the "⟳ Loading bookings…" toast becomes a NAMED failure
//                    with a Reload button. The two are mutually exclusive.
//  readError       — v17.5.1 {path,code,message,at} | null — the last listener
//                    cancellation reported by lib/dbError.js, so the toast can
//                    print the real Firebase code instead of spinning
//  hasConnected    — v17.5.1: has a handshake EVER completed? Separates
//                    "connected but no data" from "never reached the database"
//  resyncing       — the v15.2.0 freshness-gate banner flag
//  reconnect       — "Connected again. 2 changes sent.", or ""
//  syncFix         — v15.6.1 "Resolved a table conflict after syncing."
//  waitAddedShown  — v16.0.0 "Added to the waitlist."
//  undoInfo        — {snapshots, primaryId, kind:"cancel"|"delete"|"edit", noShow} | null
//                    (v17.4.0 general undo); drives the Undo pill + its label.
//                    v18.14.0 (H5): the kinds "move"|"assign"|"reshuffle" bring
//                    `label`, the action's own sentence, in place of the toast a
//                    move used to flash
//  onUndo          — App's undoLastAction()
//  undoNote        — extra clause appended to the undo label (v17.4.0). The
//                    undo pill outranks the `reshuffled` toast in the one-slot
//                    priority below, so without this the "Tables re-optimised."
//                    confirmation would be swallowed on every edit/delete —
//                    the only cue that the optimizer moved OTHER bookings.
//                    App passes it when a reshuffle actually happened.
//  dragMsg         — v17.0.0 {text, good} | null (timeline drag&drop feedback)
//  refusal         — v19.3.0: a refusal stands over this slot (`refusalOver`). It has
//                    its own layer, RefusalToast, above every modal, since v18.4.5:
//                    in here it was drawn under the dialog it was raised from. But
//                    that layer lets taps through, so with the Undo pill left under
//                    it, a tap on the message took the last move back, unseen
//  reshuffled      — the post-save flag
//  reshuffledMsg   — "Tables re-optimised." / "Booking saved." / "No tables needed moving." (computed in
//                    App — it reads optimizerActiveFor(viewDate, autoOptimizer))
//  loadShown       — the 6s "Connected to the server" banner flag (NOT a loaded
//                    signal — see the loadBannerShown gotcha in CLAUDE.md)
//  loadMsg         — "Connected to the server — N bookings loaded."
//  anchorRef       — v19.0.0: the layer itself, whose box the refusal toast
//                    borrows (RefusalToast)
//  stickAt         — v19.0.0: how far below the top of what scrolls the layer
//                    stops when its place has scrolled away
//  approval        — v19.0.0 phase 10: "Approved by Ben: delete bookings" while a
//                    manager's approval holds and nothing is open for it, "" or
//                    null otherwise (with a surface open, RefusalToast says it)

import { keyHint } from "../lib/shortcuts";
import { mkBtn, Toast, ToastPill } from "./atoms";
import { BTN, T, H } from "../lib/constants";

// ── v17.8.0: ONE toast surface ───────────────────────────────────────────────
// These nine toasts used to be nine hand-written style objects, each a
// saturated tint behind a 2px ring in its own semantic colour. Two problems.
// They shouted — a 2px ring plus a full-surface wash is the loudest treatment
// in the app, spent on messages that are mostly ambient ("Connected to the server").
// And they were nine independent definitions of the same object, so the
// vocabulary drifted: font weight alternated 600/700 with no rule behind it.
//
// Now every toast is the SAME pane — the one the connection popover already
// uses (`--bg-ac-menu`, a 1px border, `--shadow-sheet`'s weight) — and the
// semantic colour is carried by a leading dot. That is not just quieter, it is
// the same signal in the same shape as the header's connection dot, which is
// where a user has already learned to read this app's status colours.
//
// `tone` is deliberately drawn from the STATUS dot tokens for anything
// connection-shaped, so "Reconnected" and the header dot are literally the
// same green.
// v18.4.5: the pane itself is the `ToastPill` atom, so the refusal toast, which
// left this layer for one above the modals (RefusalToast), draws the same pill
// from the same definition.
function toast(tone, body, opts) {
  // `busy` is a behaviour flag, not a style — destructured OUT so it can never
  // reach the style object (React would warn about an unknown CSS property and
  // the DOM would carry a junk attribute). Everything else in `opts` IS style.
  const { busy, ...styleOverrides } = opts || {};
  return <ToastPill tone={tone} busy={busy} style={styleOverrides}>{body}</ToastPill>;
}

export function StatusToasts({refusal,bookingsReady,loadStalled,reloading,resyncing,reconnect,syncFix,waitAddedShown,undoInfo,onUndo,undoNote,dragMsg,reshuffled,reshuffledMsg,loadShown,loadMsg,approval,anchorRef,stickAt}){
  // v17.8.0: the "Couldn't load bookings" node USED to live here. It moved to
  // NotificationStrip (see appBannerSections) in the strip audit: it is the one
  // message this layer carried that neither passes on its own nor can be acted
  // on without a reload, and a one-slot transient layer is the wrong home for
  // a permanent failure. bookingsReady / loadStalled / readError / hasConnected
  // readError / hasConnected went WITH it — they only ever fed that node's
  // message, so keeping them here would be dead props. bookingsReady and
  // loadStalled stay: the "Loading bookings…" toast below still gates on them.
  // v15.8.0: the status toasts share ONE slot — only the highest-priority
  // active one is shown (order below), so they never stack vertically. When the
  // top one changes, the old floats out as the new floats in; they overlap in
  // the same grid cell (gridArea 1/1) so the swap is a crossfade in place.
  const statusToasts=[
    // First and with nothing to draw: the message is in its own layer, over this one.
    {key:"refusal",on:refusal,node:null},
    // Connection-shaped toasts borrow the header dot's OWN tokens, so
    // "connecting" and "connected" are literally the same amber and green the
    // user already reads in the connection dot.
    {key:"loading",on:!bookingsReady&&!loadStalled,
      node:toast("var(--status-connecting)","Loading bookings…",{busy:true})},
    // v19.1.0: the banner's Reload at work. The button turns too, but this layer is
    // the live region, and the strip can be folded or behind a full-screen card.
    {key:"reloading",on:reloading,
      node:toast("var(--status-connecting)","Reloading bookings…",{busy:true})},
    {key:"resync",on:resyncing,
      node:toast("var(--status-connecting)","Syncing the latest data — this device may have been asleep. Your changes are saved and will finish syncing in a moment.",{busy:true,maxWidth:340})},
    // v19.3.0 (#1, Patryk): it said "changes synced" before any had been. Now what is
    // going, then what has gone.
    {key:"reconnect",on:!!reconnect,
      node:toast("var(--status-online)",reconnect)},
    {key:"syncfix",on:syncFix,
      node:toast("var(--app-saved-text)","Resolved a table conflict after syncing.")},
    {key:"waitadded",on:waitAddedShown,
      node:toast("var(--success-text)","Added to the waitlist.")},
    // v18.14.0 (/code-review): what answers THIS press goes above the pill, which is
    // left from the press before it. Every drop arms one, so moving two parties in
    // a row is the ordinary case, and the second one's refusal went unsaid under the
    // first one's pill: measured, the block glided home with the slot unchanged.
    // The pill comes back when these end, and its seconds wait for them (v19.3.0,
    // useUndoPill): one more message ranked above it is one more in `coversUndo`.
    {key:"dragmsg",on:!!dragMsg,
      node:toast(dragMsg&&dragMsg.good?"var(--success-text)":"var(--warn-text)",dragMsg?dragMsg.text:"")},
    {key:"unmoved",on:reshuffled==="unmoved",
      node:toast("var(--app-saved-text)",reshuffledMsg)},
    // The undo pill is the one toast the user ACTS on, so it keeps its trailing
    // button — and a neutral dot, because "booking cancelled" states a fact
    // rather than raising an alarm. pointerEvents:auto because the layer is inert.
    {key:"undo",on:!!undoInfo,node:toast("var(--text-muted)",
      <span style={{display:"flex",alignItems:"center",gap:10}}>
        <span style={{minWidth:0}}>{(!undoInfo?"":undoInfo.label?undoInfo.label:undoInfo.noShow?"Marked no-show":undoInfo.kind==="delete"?"Booking deleted":undoInfo.kind==="edit"?"Booking updated":"Booking cancelled")+(undoInfo&&undoNote?" · "+undoNote:"")}</span>
        <button
          onClick={function(e){e.stopPropagation();onUndo();}}
          title={"Take back the change this message names" + keyHint("undo")}
          className="mgt-hover-scale mgt-press"
          style={mkBtn({fontSize: T.body,minHeight:H.compact,padding:"4px 12px",background:"var(--accent)",flexShrink:0})}>Undo</button>
      </span>,{pointerEvents:"auto",padding:"6px 10px 6px 14px"})},
    {key:"reshuffled",on:!!reshuffled&&reshuffled!=="unmoved",
      node:toast("var(--app-saved-text)",reshuffledMsg)},
    // Last but the ambient one: it says what the next tap may do, and everything
    // above it says what the last one did.
    {key:"approval",on:!!approval,
      node:toast("var(--success-text)",approval)},
    {key:"load",on:loadShown,
      node:toast("var(--status-online)",loadMsg)},
  ];
  const topToastKey=(statusToasts.find(function(t){return t.on;})||{}).key;
  // v18.19.0 (tablet check): a toast that has gone OFF hands `Toast` nothing, so
  // `Presence` plays the exit on the copy it last drew. Built from props that
  // are null by then, the Undo pill faded out as a bare "Undo" (measured on the
  // tablet, 0.62 opacity, the sentence gone) and a drag message as an empty pane.
  // A toast that is still on but outranked keeps its live node.
  // Floating layer — over the TOP-CENTRE of mainView so the toast lands in the
  // empty gap of the timeline toolbar (between the Optimizer/Reshuffle group on
  // the left and the Follow/zoom group on the right) — more at-a-glance, and it
  // tracks mainView's position. First in the wrapper around mainView at App's
  // render site; works in all views.
  //
  // v19.0.0: STICKY with no height, where it was absolute (Patryk: fix it). The
  // wrapper scrolls, in <main> or with the page, and the layer went with it: an
  // Undo pill armed low on the List was off the screen before it could be read,
  // and ten seconds later it was gone. No height, so it still takes no room and
  // moves nothing; its padding is the inner box's, which would be height here.
  // At rest it is where it was. Not in a split, where nothing under <main>
  // scrolls and `stickAt` is 0.
  return <div
    ref={anchorRef}
    /* v17.12.0: THE live region for transient status. `role="status"` is polite
       (it waits for a pause rather than interrupting) and atomic, so what is
       read is the toast currently in the slot — which is precisely this layer's
       model: one slot, highest priority wins.
       It works here for a reason worth stating, because it is the pitfall that
       kills most live regions: a live region must already BE in the DOM when
       its content changes, or the insertion is not announced. This container
       has been always-mounted since v15.8.0 — for an unrelated reason (each
       Toast self-manages its out-animation, so the container has to outlive
       it) — and that is exactly the property the announcement needs. The
       notification strip has the opposite shape, which is why its live region
       lives in App rather than inside the strip. */
    role="status"
    aria-live="polite"
    style={{position:"sticky",top:stickAt,height:0,flexShrink:0,zIndex:60,display:"flex",justifyContent:"center",alignItems:"flex-start",pointerEvents:"none"}}><div
    style={{width:"100%",maxWidth:504,boxSizing:"border-box",padding:"6px 12px 0",display:"grid",justifyItems:"center",textAlign:"center"}}>{statusToasts.map(function(t){return <Toast key={t.key} show={t.key===topToastKey} style={{gridArea:"1 / 1",width:"fit-content",justifySelf:"center"}}>{t.on?t.node:null}</Toast>;})}</div></div>;
}
