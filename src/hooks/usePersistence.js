// src/hooks/usePersistence.js
//
// Phase D1 (v14.1.8): Firebase persistence subsystem extracted from
// BookingApp into a self-contained hook. Owns the master `bookings` and
// `tableBlocks` state, the four write-guard refs, all four Firebase
// real-time listeners, the connection-status state pair, and the two
// guarded write helpers (saveBookings / saveBlocks). Also owns the
// auto-extend effect — kept here intentionally so the write-guard
// contract (lastExtend ref + saveBookings + bookingsLoaded ref) never
// crosses module boundaries. The auto-extend effect closes over
// `autoOptimizer` and `nowMins` which are still owned by BookingApp
// for now (they move into D3's useNowMins / useAutoOptimizer); they
// arrive as named arguments so this hook stays a single-input boundary.
//
// Returns a single object so consumers can pull only what they need
// via destructuring. `setWriteWarning` is exposed (rather than fully
// internal) because saveReminders in BookingApp also reports through
// the same banner — when D2 lands, useReminders will receive it as a
// prop and the seam disappears.

import { useState, useRef, useEffect, useCallback } from "react";
// v17.16.7: `set` is gone from this import. It had exactly one caller left —
// the legacy array→keyed migration below — and that became an `update()` when
// the rules stopped granting a whole-node write on /bookings (CT-2A-04), so
// THIS FILE's only write verb is now `update`. Not the app's: `usePresence.js`
// still uses `set`, `push`, `remove` and `onDisconnect` on `presence/{key}`,
// which is why that node needed a grant of its own when the root one went. An
// audit of what writes Firebase starts from the four call sites named in
// `database.rules.README.md`, never from this import.
import { ref, onValue, get, update, goOnline, goOffline } from "firebase/database";
import { db } from "../firebase";
import { sanitizeAll, sanitizeBlocks, toMins, bookingsAfterAction, histEntry, pastCloseMins, seatedElapsed } from "../lib/booking-logic";
import { attachRev, writeWithRev } from "../lib/revGuard";
import { writesBlocked } from "../lib/schema";
import { dbError, onDbError, describeWriteError, NOT_LOADED_TEXT, removesEveryText } from "../lib/dbError";
// v18.0.0 session 8: the activity log. The bookings diff and tableBlocks both
// log; the legacy array→keyed MIGRATION deliberately does not — it is a one-time
// shape conversion, not a person changing anything.
import { bookingWriteEntries, settingsWriteEntry } from "../lib/activity";
import { emitActivity } from "../lib/activitySink";
// v19.0.0 phase 10: a manager's approval is spent by the first write it lets through.
import { spendApproval } from "../lib/approval";
// v17.16.2: the pure write-path core. Everything that decides WHETHER and in
// what shape a booking reaches the server now lives in one testable module;
// this hook keeps the refs, listeners, effects and setState. See its header.
import {
  buildPatch, patchSignature, isDuplicatePatch, writeGate, removesRow,
  isStaleGap, replayOutcome, tellDiscarded, describeWrite, withWarning, STALE_GAP_MS, MAX_RETRIES, RETRY_MS,
} from "../lib/write-path";
import { restart } from "../lib/message-time";
import { hoursRead } from "../lib/constants";
import { useAskAgain } from "./useAskAgain";
// v19.3.0 (#1): what is not on the server yet is on the device (lib/outbox.js).
import { rowsBetween, applyKept } from "../lib/outbox";
import { keepUnsent, forgetUnsent, releaseUnsent, parkUnsent, touchesUnsent, trackLoose, holdLoose } from "../lib/outbox-store";

// v17.10.1: how long `.info/connected` may stay false, with the page in the
// FOREGROUND, before we reset the SDK's reconnect backoff ourselves.
//
// The RTDB SDK backs off exponentially (×1.3) to RECONNECT_MAX_DELAY_DEFAULT,
// which is **five minutes** for a web client (the 30s figure in the SDK is
// RECONNECT_MAX_DELAY_FOR_ADMINS). Worse, `onRealtimeDisconnect_` jumps the
// delay straight to that maximum whenever the window is hidden at the moment
// the socket dies — which for a tablet in service is most of the time.
//
// It has exactly two reset paths: the browser `online` event, and `onVisible_`,
// which fires ONLY on a hidden→visible edge and ONLY when the delay is already
// exactly at the maximum. A page that stays visible has no reset path at all.
// So: backgrounded during a blip → delay pinned at 5 min → you come back while
// an attempt is in flight, so onVisible_ skips scheduleConnect_ → that attempt
// fails → the next retry is Math.random()*300000 ms, and `visible_` is already
// true so nothing will ever reset it. That is the reported "stuck reconnecting",
// and it is why minimising the app and restoring it reliably cures it: that
// recreates the one edge the SDK listens for.
//
// 20s is well past the SDK's own early retries (1–3s) and short enough that
// staff never see it. The heartbeat below is 10s, so the first kick lands at
// 20–30s.
//
// /code-review: the spacing then WIDENS, ×2 per kick to a 2-minute ceiling,
// instead of staying flat. A flat 20s poll would replace the SDK's bounded
// backoff with an UNBOUNDED one — on a multi-hour outage with the tab left
// visible that is ~120 connection attempts per device per hour, forever, which
// is the exact load exponential backoff exists to prevent. Widening keeps the
// part that matters (a short outage recovers in ~20s, which is the reported
// bug) while bounding the long tail; even the ceiling is less than half the
// SDK's own 5-minute maximum, so a stuck client still recovers faster than it
// would unaided. Reset on every successful connect.
const RECONNECT_KICK_MS = 20000;
const RECONNECT_KICK_MAX_MS = 120000;

// v17.5.1: how long the first bookings snapshot may take before the app stops
// showing "loading" and reports that the read is not completing. Generous —
// a slow restaurant connection on a cold cache should never trip it; a
// transport that can never work always will.
const LOAD_TIMEOUT_MS = 15000;


// v19.3.1: what a delete reads before it goes (`askServer`), and how long until it asks
// again where that read failed. **Never a path anything listens to.**
const UNWATCHED = "unwatched";
const ASK_AGAIN_MS = 3000;

// v18.4.6: the reports whose `onLanded` has run (see `saveBookings`). At
// module scope: a `useRef(new WeakSet())` builds one on every render and
// keeps the first (/code-review), and a report is its caller's own object, so
// nothing here is per-mount.
const LANDED=new WeakSet();
// v18.4.8: and those told they never will (`onDiscarded`, lib/write-path.js).
const DISCARDED=new WeakSet();
// v19.3.0: which change was made first, by the function each is. A replay keeps it.
const MADE={n:0,of:new WeakMap()};
// …and is something in the queue that cannot go yet, a write already sent having no answer?
function mustWait(unanswered,queue){return unanswered.current>0&&queue.current.length>0;}
function inOrder(queue){return queue.slice().sort(function(a,b){return MADE.of.get(a.fn)-MADE.of.get(b.fn);});}

export function usePersistence({ autoOptimizer, today, nowMins }){
  const [bookings, setBookings] = useState([]);
  const [tableBlocks, setTableBlocks] = useState([]);
  // v17.16.10 (CT-2A-09): ref mirrors, so a save can compute from the live
  // snapshot WITHOUT performing its Firebase write inside a setState updater.
  // The shape is useWaitlist.js's, verbatim: compute from the ref, assign the
  // ref, setState, then write — all as plain statements.
  //
  // INVARIANT, and the only thing that can break this: every `setBookings` /
  // `setTableBlocks` in this file assigns its mirror on the line above it.
  // There are four `setBookings` and three `setTableBlocks`. A new set site
  // that forgets one hands the NEXT save a stale `prev`, which the diff would
  // then read as "these fields changed back" — so it would write, not merely
  // skip.
  const bookingsRef=useRef([]);
  const blocksRef=useRef([]);
  // v17.3.0: has the FIRST bookings snapshot arrived from Firebase? Drives the
  // "⟳ Loading bookings…" floating toast in App — before this flips true the
  // screen shows an empty [] state that looks ready but isn't (a real gap on a
  // poor connection). Distinct from `bookingsLoaded` (a ref, no re-render) and
  // from `loadBannerShown` (the 6s post-load green banner).
  const [bookingsReady, setBookingsReady] = useState(false);
  // v17.5.1: the first bookings read has taken longer than LOAD_TIMEOUT_MS —
  // the loading toast turns into an actionable failure message.
  const [loadStalled, setLoadStalled] = useState(false);
  // v17.5.1: the last listener cancellation reported by lib/dbError.js, so the
  // UI can name the real Firebase error code (permission_denied etc).
  const [readError, setReadError] = useState(null);
  // v17.5.1: has a Firebase handshake EVER completed this session? Distinct from
  // isOnline, which starts optimistically true (see the .info/connected effect).
  const [hasConnected, setHasConnected] = useState(false);
  // ── Firebase write-guard system ─────────────────────────────────────────────
  // These refs track whether we've received AT LEAST ONE onValue callback from
  // Firebase for each path. Until that's happened, React state is [] / {}
  // regardless of what's in Firebase — writing that empty state would wipe
  // real data. Save helpers REFUSE to write until their respective
  // dataLoaded ref is true. This is the critical safety net added after the
  // v13 first-deploy incident where empty in-memory state was persisted to
  // Firebase before the read listener had fired.
  const bookingsLoaded=useRef(false);
  const blocksLoaded=useRef(false);
  // The strip's one red line. Every hook that saves is handed this setter, and a sentence
  // is added to what is there (v19.3.0): "please redo the change" for a party was gone the
  // moment a voucher's came. `null` is the strip's Dismiss.
  const [writeWarning, setWarningText] = useState(null);
  const setWriteWarning=useCallback(function(next){
    setWarningText(function(was){
      return typeof next==="function"?next(was):next?withWarning(was,[next]):null;
    });
  },[]);
  const [loadBannerShown, setLoadBannerShown] = useState(false);
  const firstLoadCount=useRef(null); // number of bookings on first successful load
  // v14.1: Connection-status state. isOnline drives the amber offline banner;
  // reconnectShown is a brief 4-second blue flash after offline→online.
  // hasConnectedRef gates BOTH banners so we never show "offline" before
  // the very first successful Firebase connection (avoids a false flash on boot).
  const [isOnline, setIsOnline] = useState(true);
  const [reconnectShown, setReconnectShown] = useState(false);
  const reconnectShownTimer=useRef(null);
  const hasConnectedRef=useRef(false);
  // v19.1.0 (Patryk): what the two buttons that ask the server again are waiting
  // for. `retryLoad` and `reconnectNow`, below, start them.
  const askLoad=useAskAgain({answered:bookingsReady,refused:!!readError&&readError.path==="bookings"});
  const askConnect=useAskAgain({answered:isOnline&&hasConnected});
  const [loadAttempt, setLoadAttempt] = useState(0);
  // ── v15.2.0: Freshness / resync gate ────────────────────────────────────────
  // A THIRD write-guard dimension after "loaded" and "non-empty": STALENESS.
  // A tab that was asleep/frozen holds an old snapshot; on wake the clock tick
  // fires the auto-extend / auto-complete effects, which would write that stale
  // snapshot over fresher server data. (The incident: a laptop left asleep from
  // ~18:00 overwrote a night of tablet bookings when it woke at ~01:30.) We
  // detect the freeze via a heartbeat whose gap is checked AT WRITE TIME — which
  // is race-free regardless of whether the clock interval or the heartbeat fires
  // first on wake — refuse writes while stale, and force a fresh server re-read.
  const staleRef=useRef(false);
  const lastBeatRef=useRef(Date.now()); // bumped each heartbeat; a large gap == the event loop was frozen (sleep)
  const isConnectedRef=useRef(false);
  // v17.10.1: when did `.info/connected` last go false, and when did we last
  // kick the SDK out of its backoff? Both drive the reconnect watchdog in the
  // heartbeat effect (see RECONNECT_KICK_MS).
  const offlineSinceRef=useRef(null);
  const lastKickRef=useRef(0);
  // Current spacing between kicks, doubling per kick to RECONNECT_KICK_MAX_MS.
  const kickSpacingRef=useRef(RECONNECT_KICK_MS);
  // Has this outage already been logged? One line per outage, not one per kick.
  const kickLoggedRef=useRef(false);
  const resyncInFlightRef=useRef(false);
  const [resyncing, setResyncing] = useState(false);
  // ── v15.5.0: per-booking-node write model ───────────────────────────────────
  // `bookings` is stored as a keyed object /bookings/{id} (one child per booking),
  // not a single array. A write diffs the previous vs next array and pushes a
  // multi-path update of ONLY the changed children — so two devices editing
  // DIFFERENT bookings (even offline) write disjoint paths and Firebase merges
  // them with no conflict, which the old whole-array CAS could not do. This
  // replaces the v15.3.0 global `bookingsRev` compare-and-swap.
  //
  // Conflict protection is now per-booking: each child carries an `updatedAt`
  // stamp and a per-$id Security Rule rejects a write whose stamp is not strictly
  // greater than the server's (an out-of-order / stale same-booking write). The
  // stamp is monotonic-per-device AND always above the booking's last-seen server
  // value, so it survives clock skew between devices and StrictMode's double-write.
  const lastStampRef=useRef(0); // highest updatedAt this device has issued (monotonic)
  // v16.0.0 (stale-overwrite protection): per-booking COMPARE-AND-SWAP. Every
  // written child also carries `baseUpdatedAt` — the updatedAt of the version
  // this device BASED its write on (from local `prev`, i.e. the last server echo
  // it saw). The Security Rule requires base === the stored updatedAt, so a
  // device holding a stale snapshot (sleep, zombie socket, offline-queue flush)
  // is rejected server-side no matter what its wall clock says — the hole the
  // 2026-07-05 incident exposed: the old ">" rule let any live-clock device
  // overwrite content it never saw. `lastPatchSigRef` dedupes StrictMode's dev
  // double-dispatch (same patch twice = the 2nd base is already consumed → it
  // would self-reject + resync-churn on every dev write; an identical patch
  // within the window IS the same write, so skipping it is prod-safe).
  const lastPatchSigRef=useRef({sig:"",at:0});
  // v16.0.0: revision CAS for the whole-node tableBlocks (see lib/revGuard.js).
  const blocksRevRef=useRef(0);
  // True while the local snapshot is still the LEGACY single-array shape (migration
  // to keyed children not yet echoed). Per-child writes are held until it clears, so
  // a string-keyed child is never mixed into the integer-indexed array.
  const arrayShapeRef=useRef(false);
  const migratedRef=useRef(false); // guards the one-time array→keyed migration write
  // v19.3.0 (#1): false once this hook has gone (another person signed in). What its queue
  // still holds is on the device, and is let go of for the next page to send.
  const aliveRef=useRef(false);
  // v15.4.0: auto-retry queue. A user write blocked by the stale gate, or rejected
  // by the server rule, is parked here as its original updater function and replayed
  // on freshly-resynced data after resync() completes (capped at MAX_RETRIES). Only
  // FUNCTION-form, non-silent writes queue — they're pure transforms of `prev`, so
  // re-running them on fresh data is safe. Value-form / silent writes (the auto
  // effects) never queue; replaying a precomputed stale array would re-write stale data.
  const pendingRetriesRef=useRef([]);
  // v19.3.0: a queued write waits until every write this page has sent has its answer
  // (`unansweredRef` counts them), and the queue goes in the order the changes were made
  // (`MADE`). Each change to a party stands on the one before, so another device's change
  // to that party has the server refuse them all, one answer at a time. A replay made
  // between two of those answers stood on what was still on its way, a row nobody else
  // had. It was refused for that, and so were the next, until all of them were parked: a
  // note and a seat made offline, a deposit added elsewhere, "Couldn't save 2" (measured in
  // a browser on the emulator).
  const unansweredRef=useRef(0);
  // v17.16.9 (CT-2A-07): where a write goes once its automatic retries are spent.
  //
  // It used to go nowhere — `drainPending`'s give-up branch set a banner naming
  // no booking and dropped the item. The user's change was gone, and the only
  // thing said about it was "Couldn't save a change after several attempts".
  //
  // **The register's account of WHY that is bad does not survive running it,
  // and the correction is worth keeping.** CT-2A-07 says the optimistic
  // `setBookings` is never reverted, so "screen and server disagree until the
  // next echo silently reverts it". They do not: `drainPending` is called from
  // exactly two places — `resync().then` and the live `bookings` onValue — and
  // BOTH set local state to server truth and call `clearStale()` immediately
  // before it, in the same React commit. So by the time the give-up branch
  // runs, the change has already been reverted. Verified live (v17.16.9): with
  // the retries forced to fail, the card was back to "Confirmed" the moment the
  // banner appeared, with no further echo. The defect is therefore not a
  // divergence but a SILENT DISCARD — the change visibly snaps back and nothing
  // says which one it was. That makes naming it the whole repair rather than
  // half of one.
  //
  // A parked write is KEPT, NAMED and actionable. `parkedRef` holds the updater
  // functions (which is where functions belong — `setState` would treat one as
  // an updater); `parkedWrites` is the render-side mirror the banner reads, and
  // holds labels only. The two are written together, never separately.
  const parkedRef=useRef([]);
  const [parkedWrites,setParkedWrites]=useState([]);
  useEffect(function(){
    aliveRef.current=true;
    return function(){
      aliveRef.current=false;
      pendingRetriesRef.current.concat(parkedRef.current).forEach(function(it){releaseUnsent(it.kept);it.free();});
    };
  },[]);
  // In the queue. `safe`: it is on the device. One that is not goes with the page, so it
  // counts for the browser's question and for Log out's until `free` (v19.3.0).
  function enqueue(item,safe){
    item.free=safe?function(){}:holdLoose();
    putInQueue(item);
  }
  function putInQueue(item){
    pendingRetriesRef.current.push(item);
    if(item.removes) askServer();
  }
  // v19.3.1: the question a delete asks before it goes. The rules can compare nothing on a
  // removal, so the server takes any, and a party seated on another device was deleted at
  // its table. So a delete waits in the queue until the server has answered a read, and is
  // then asked for again on the list as it is (`replayRefusal`). On a new connection the SDK
  // sends its listens first and its reads last, and the server answers in that order, so
  // with this answer whatever another device has changed is here (`question`,
  // tests/memory-cases.js, on Firebase's emulator too; 50 times of 50 on DEV's own server).
  // The read is of a path that holds nothing and that nobody watches: a watched one is
  // answered from this device's own memory. It counts among the unanswered, so what is
  // tapped meanwhile waits behind it.
  // What is left is the moment the delete itself is on its way, as for any write but that
  // the server cannot refuse this one: a change made in that tenth of a second goes with it.
  function askServer(){
    unansweredRef.current++;
    function again(){ setTimeout(function(){if(aliveRef.current) ask();},ASK_AGAIN_MS); }
    function ask(){
      get(ref(db,UNWATCHED)).then(function(){
        // Woken from a sleep, and a new connection is on its way (`gapTrip`): the queue would
        // go before that one's listens are answered.
        if(aliveRef.current&&!isConnectedRef.current){again();return;}
        unansweredRef.current--;
        if(!aliveRef.current||unansweredRef.current||!pendingRetriesRef.current.length) return;
        staleRef.current=true;   // no tap goes ahead of the queue; `resync` lifts it
        resync();
      },function(err){
        console.warn("[SAFE] what a delete asks the server first was not answered; asking again.",err);
        again();
      });
    }
    ask();
  }
  // The server's list with what waits in the queue on top, for the screen, while the queue
  // cannot go: without it a deleted party came back at every change until it had gone.
  function withQueued(list){
    if(!mustWait(unansweredRef,pendingRetriesRef)) return list;
    return inOrder(pendingRetriesRef.current).reduce(function(now,item){
      return replayOutcome(item,now).action==="retry"?item.fn(now):now;
    },list);
  }
  // Bails out of the render when the labels are unchanged — the same
  // return-the-same-reference contract `bookingsAfterAction` and `useDismissals`
  // keep, and the reason `drainPending` can call this unconditionally.
  function syncParked(){
    const next=parkedRef.current.map(function(p){return p.label;});
    setParkedWrites(function(prev){
      if(prev.length===next.length&&prev.every(function(v,i){return v===next[i];})) return prev;
      return next;
    });
  }
  // Hand the parked writes back to the automatic queue for a fresh round of
  // attempts, on freshly-resynced data. `tries` resets to 0 because this is a
  // new decision by a person, not a continuation of the run that gave up — and
  // because a retry that could only ever make one attempt would be a button that
  // usually does nothing. If the fresh round also fails they park again, so this
  // cannot loop without somebody pressing it.
  function retryParked(){
    if(!parkedRef.current.length) return;
    const items=parkedRef.current;
    parkedRef.current=[];
    syncParked();
    items.forEach(function(it){ it.tries=0; putInQueue(it); });
    markStale(); // resync → clearStale → drainPending replays them on fresh data
  }
  // Accept the loss: stop offering to retry these, and clear the banner.
  //
  // The first version also called `markStale()` here, to pull server truth back
  // over the optimistically-shown change — which is what the finding describes
  // and what the screen does not do. Since local state IS already server truth
  // at park time (see above), that resync reverted nothing and cost a round
  // trip plus a "⟳ Syncing the latest data…" toast for a button whose whole
  // meaning is "stop". Dropping the items is the entire operation.
  // v18.4.8: each dropped write's caller is told (`report.onDiscarded`), so
  // what it did on the promise of the write can be undone.
  function discardParked(){
    if(!parkedRef.current.length) return;
    const items=parkedRef.current;
    parkedRef.current=[];
    syncParked();
    items.forEach(function(it){tellDiscarded(it.report,LANDED,DISCARDED);forgetUnsent(it.kept,false);it.free();});
  }
  function clearStale(){
    lastBeatRef.current=Date.now();
    resyncInFlightRef.current=false;
    // v19.3.0: still shut, so that what is changed meanwhile is held too and goes in after.
    if(mustWait(unansweredRef,pendingRetriesRef)) return;
    staleRef.current=false;
    setResyncing(false);
  }
  // v15.6.0: replay any held/blocked user writes (function-form, non-silent) on top of
  // the freshest local data, then persist them. Empties the queue, so whichever of
  // resync() or the live onValue fires first re-applies the change — the other sees an
  // empty queue (no double-apply). This is what keeps an OPTIMISTICALLY-SHOWN held
  // change from being wiped by a fresh server snapshot before it has been re-applied +
  // persisted. MUST run only AFTER clearStale() — otherwise saveBookings re-holds on
  // the still-set stale gate. Each replay carries its try count; past the cap we
  // surface a single red error instead of looping forever (v15.4.0 contract).
  function drainPending(){
    if(!pendingRetriesRef.current.length||mustWait(unansweredRef,pendingRetriesRef)) return;   // the last answer calls again
    const queue=inOrder(pendingRetriesRef.current);
    pendingRetriesRef.current=[];
    // v18.4.6: a replay its caller refuses (`replayOutcome`) is dropped and
    // SAID, in the red banner, which stays until dismissed. The mirror is
    // read per item: each replay above it has already moved it.
    const refusals=[];
    queue.forEach(function(item){
      const d=replayOutcome(item,bookingsRef.current);
      // The label rides along: a retry is the SAME user change, so it keeps the
      // name computed for the first attempt. That is also what closes the race
      // below — a retry is dispatched from a promise callback, where React
      // defers the render that would compute a fresh one.
      if(d.action==="retry"){saveBookings(item.fn,false,item.report,d.tries,item.label,item.kept);item.free();}
      else if(d.action==="refuse"){refusals.push(d.message);tellDiscarded(item.report,LANDED,DISCARDED);forgetUnsent(item.kept,false);item.free();}
      // v17.16.9: PARK, don't drop. See parkedRef above for what dropping cost.
      // No `setWriteWarning` here any more: the parked banner carries the message,
      // and a dismissible red banner beside an undismissable one saying the same
      // thing is two notices for one fault. The red banner keeps its other three
      // callers (not loaded, empty-array refusal, blocks rejected) unchanged.
      else{parkedRef.current=parkedRef.current.concat([item]);parkUnsent(item.kept);}
    });
    if(refusals.length) setWriteWarning(function(was){return withWarning(was,refusals);});
    syncParked();
  }
  // Force-pull the server's current bookings + tableBlocks, replace local state,
  // then lift the gate. Runs ONLY when connected: an offline get() can resolve
  // from the stale local cache, which must never be allowed to clear the gate.
  // v19.3.0 (measured, tests/use-persistence.test.js): an ONLINE one does too, for
  // a path that is watched, and these are. So the gate can lift on what this device
  // remembers, and what stands behind it is the server's compare-and-swap: the
  // replay is refused, and tried again on the listener's fresh data.
  function resync(){
    if(resyncInFlightRef.current||!isConnectedRef.current) return;
    resyncInFlightRef.current=true;
    Promise.all([get(ref(db,"bookings")),get(ref(db,"tableBlocks")),get(ref(db,"tableBlocksRev"))]).then(function(snaps){
      const bVal=snaps[0].val();
      arrayShapeRef.current=Array.isArray(bVal); // v15.5.0: keep the migration/shape gate fresh
      const bArr=bVal?sanitizeAll(bVal):[];
      const shown=withQueued(bArr);
      bookingsRef.current=shown;
      setBookings(shown);
      setBookingsReady(true); // v17.3.0: a resync pull also proves data is present
      if(firstLoadCount.current===null) firstLoadCount.current=bArr.length;
      const tVal=snaps[1].val();
      // v17.15.3: the SECOND block read site, and it has to mint ids too — a
      // resync that skipped it would hand the app id-less blocks after every
      // sleep/wake, i.e. exactly when the tablet has been closed all afternoon.
      const tArr=sanitizeBlocks(tVal);
      blocksRef.current=tArr;
      setTableBlocks(tArr);
      // v16.0.0: re-anchor the blocks revision-CAS ref to the true server value —
      // the rev onValue may have been dead through the stale window.
      const rVal=snaps[2].val();
      blocksRevRef.current=typeof rVal==="number"?rVal:0;
      clearStale();
      // v15.4.0/v15.6.0: replay any held/blocked writes, now on fresh data (flicker-
      // free — batched with the setBookings above into one commit).
      drainPending();
    }).catch(function(){
      // Still offline / read failed — stay stale (writes stay blocked, the safe
      // direction); the reconnect handler retries resync() when the socket returns.
      resyncInFlightRef.current=false;
    });
  }
  // v18.1.1: the WHOLE database in one read, for "Download backup"
  // (`lib/backup.js` decides what the file keeps). Gated like resync(), and the
  // measurement is what the gate is for: offline on DEV, get() of a LISTENED
  // path resolved at once from the local cache (`bookings`, 593 rows), while
  // get() of the ROOT — which nothing listens to — stayed pending past 4s,
  // waiting for the socket. Ungated, the button would hang in silence and then
  // download minutes later; gated, it refuses at once and says why. REJECTS
  // rather than resolving null, so no caller can mistake "offline" for "the
  // database is empty". Read-only: no write guard applies, no state is touched.
  function readDatabaseRoot(){
    if(!isConnectedRef.current) return Promise.reject(new Error("offline"));
    return get(ref(db)).then(function(snap){return snap.val();});
  }
  // Flag the local snapshot as possibly-stale and kick a resync (if connected;
  // otherwise the .info/connected reconnect handler runs it). Idempotent + cheap.
  function markStale(){
    staleRef.current=true;
    setResyncing(true);
    resync();
  }
  // v16.0.0 (wake-race fix): a heartbeat-GAP trip means the event loop was frozen
  // (OS sleep) — and `isConnectedRef` still holds its PRE-SLEEP value (true),
  // because the .info/connected listener couldn't fire while frozen. Trusting it
  // let resync()'s get() run before the SDK noticed the dead socket, potentially
  // resolve from the LOCAL CACHE, "succeed" with stale data, and clear the gate —
  // after which the auto-effects wrote the stale snapshot freely (the 2026-07-05
  // incident's client-side trigger). So a gap trip now RESETS the ref: resync()
  // waits for a FRESH `.info/connected: true` from the SDK (which re-fires after
  // a real sleep — the socket provably died) before reading. If the socket somehow
  // survived, any live onValue snapshot clears the stale gate, and the heartbeat makes
  // a new connection (wakeConnection, v19.3.0). Used ONLY for gap trips — a server
  // write-rejection keeps its live connection and calls markStale directly.
  function gapTrip(){
    isConnectedRef.current=false;
    markStale();
  }
  // Firebase save helpers — write-on-action only (prevents multi-device data corruption).
  // GUARDED: will refuse to write until Firebase has sent us the initial snapshot.
  // GUARDED: will refuse to overwrite non-empty Firebase with an empty in-memory array
  //   unless firstLoadCount was also 0 (i.e. DB is genuinely new/empty).
  // If `isSilent` is true, refusals only log to console — no user-facing warning.
  // If `isSilent` is false/omitted (default = user action), refusals also surface a red banner.
  // This keeps harmless mount-time effect calls quiet (auto-extend passes isSilent=true)
  // while still alerting on real user-blocked saves.
  // Returns TRUE if the write was dispatched (or will be, optimistically), FALSE if
  // it was blocked by the stale gate. Callers gate their success UI (the "saved"
  // flash / closing the form) on the result so a refused write is never shown as
  // saved. `tryN` (internal) tracks auto-retry attempts; callers omit it.
  //
  // v18.4.6: `report` is what the boolean cannot say, since it is returned at
  // the dispatch and a held or rejected write is settled later, by the queue.
  // Optional, and it rides with the queued item through every retry, the park
  // and the banner's Retry:
  //   onLanded()          once, when the server has the write. A side effect
  //                       that must not outlive a write that never lands goes
  //                       here ("Repeat weekly" wrote its rule first, and a
  //                       discarded booking left the rule booking every week)
  //   replayRefusal(prev) asked before each REPLAY, on the fresh list: a
  //                       sentence drops the write and shows it, null replays
  //   subject             v18.4.9: the id of the booking the action was ABOUT,
  //                       which the parked banner names (`describeWrite`)
  //   onDiscarded()       v18.4.8: once, when the write will NEVER land: it was
  //                       refused outright, held or rejected without a place
  //                       in the queue (value form, silent), refused on a
  //                       replay, or discarded from the parked banner. Not
  //                       when the tab goes away with a write still queued
  //   via(node, patch)    v19.0.0 phase 10: the write itself, over an approver's
  //                       own connection, where the rules ask the right of the
  //                       account that writes (Delete booking). Every attempt
  //                       of this write uses it, a replay included. This
  //                       connection then has no local copy of it to roll back:
  //                       a landing is heard as anybody's write is, and a
  //                       refusal is put right by the resync below, as always
  //
  // v19.3.0 (#1): a person's change is put on the device before it is sent, and taken off
  // when the server has it or never will (lib/outbox.js). `kept` is where, and it rides
  // with the queued item as the report does. Three keys of the report are for it:
  //   after, skip         plain data, kept beside the rows for a page that opens after
  //                       this one has gone (`useOutbox`): what `onLanded` would do, and
  //                       the standing booking's day to mark before a delete
  //   keep: false         not kept, as a write with `via` never is
  function saveBookings(next,isSilent,report,tryN,carriedLabel,kept){
    tryN=tryN||0;
    if(!tryN&&typeof next==="function") MADE.of.set(next,++MADE.n);
    const again=!!(report&&report.kept);       // what a page that has gone left behind
    if(!kept&&again) kept=report.kept;
    // On the device, as the rows this attempt changes. A write the app makes by itself is
    // made again by any device, so it is kept only where it stands on something unsent.
    function keep(prev,computed,label){
      if(report&&(report.via||report.keep===false)) return false;
      const rows=rowsBetween(prev,computed);
      if(!rows.length) return true;
      if(isSilent&&!touchesUnsent("bookings",rows.map(function(r){return r.id;}))) return true;
      const id=keepUnsent({node:"bookings",rows:rows,label:label,subject:report&&report.subject!=null?report.subject:null,silent:isSilent===true,after:(report&&report.after)||null,skip:(report&&report.skip)||null},kept);
      kept=id||kept;
      return !!id||isSilent===true;
    }
    // Once per report, whichever attempt lands. In its own try: this runs
    // inside the write's `.then`, where a throw would reach the `.catch`
    // below it and queue a write that landed for a retry.
    function landed(){
      if(report&&typeof report.onLanded==="function"&&!LANDED.has(report)){
        LANDED.add(report);
        try{report.onLanded();}catch(e){console.warn("[SAFE] a bookings write landed, and what followed it threw.",e);}
      }
      forgetUnsent(kept,true);
    }
    // v18.4.8: this attempt is the write's last, and it did not land.
    function dropped(){tellDiscarded(report,LANDED,DISCARDED);forgetUnsent(kept,false);}
    // v18.13.0 (#25): every gate below is decided by `writeGate` (lib/write-path.js),
    // which holds their order; this hook carries the verdict out. The first half is
    // asked before `next` runs, the rest once there is a `computed`.
    const early=writeGate({schemaBlocked:writesBlocked("bookings"),gap:isStaleGap(lastBeatRef.current,Date.now()),stale:staleRef.current,asking:mustWait(unansweredRef,pendingRetriesRef)});
    // v18.6.0: the schema gate (lib/schema.js), before every other gate. A
    // build the database is ahead of would write this booking without the
    // fields it does not know. Not parked: a replay from this build would
    // drop them just the same. App shows the "refresh this device" card.
    // v19.3.0: one already on the device stays there, for the build that can send it.
    if(early.verdict==="refuse"){tellDiscarded(report,LANDED,DISCARDED);releaseUnsent(kept);return false;}
    // v15.2.0/v15.4.0: staleness gate FIRST — hold the SERVER write when the local
    // snapshot may be stale, so a frozen tab's stale data never lands on the server.
    // This is NOT a red error: a user write is PARKED for auto-replay on freshly-
    // resynced data (resync() drains the queue), and (v15.6.0) shown optimistically.
    if(early.gate==="gap") gapTrip();
    if(early.verdict==="hold"){
      console.warn("[SAFE] bookings write held — local data may be stale; queued for resync + retry, shown optimistically.");
      if(typeof next==="function"&&!isSilent){
        // v17.16.9: the item carries a LABEL, so that if the automatic retries are
        // exhausted the parked-write banner can say which change it is holding.
        // It is filled in below rather than here: this branch never runs the
        // updater, so `prev`/`computed` — the only things that know what changed —
        // exist only inside the setBookings call.
        //
        // **That fill is not synchronous, and on the RETRY path it loses a race.**
        // A retry is dispatched from inside `resync().then`, so React defers the
        // render that would fill the label; the next `get()` can resolve from the
        // local cache one microtask later, drain again, and park the item while
        // `label` is still null. Measured, not reasoned about: the console read
        // `parking: null tries 1` BETWEEN the two fills, and the banner said "A
        // change" for a booking it could name.
        //
        // `carriedLabel` is what closes it — a retry inherits the name computed
        // for the first attempt, which is the right name anyway (it is the same
        // change, and the FIRST `prev` is the version the card still shows). So
        // only the first attempt computes one, and that one is dispatched from a
        // discrete event handler, which React flushes before yielding to the
        // microtask that could drain. The failure mode if that ever stopped
        // holding is the banner saying "A change" — degraded, not wrong.
        // v17.16.10 (CT-2A-09): `prev` and `computed` are in hand HERE now, so
        // the label is computed before the item is pushed rather than mutated
        // into it from inside an updater. The race the note above describes —
        // a drain seeing `label` still null — is structurally unreachable once
        // the fill is synchronous. `carriedLabel` STAYS: it is still the right
        // name for a retry (the first `prev` is the version the card shows),
        // and removing a working defence is not this commit's job.
        const prevHeld=bookingsRef.current;
        const computedHeld=next(prevHeld);
        const label=carriedLabel||describeWrite(prevHeld,computedHeld,report&&report.subject);
        const safe=keep(prevHeld,computedHeld,label);
        enqueue({fn:next,tries:tryN,label:label,report:report,kept:kept,removes:removesRow(prevHeld,computedHeld)},safe);
        // v15.6.0: optimistic show. Apply the user's change to LOCAL state NOW so it's
        // visible immediately — previously a held write stayed invisible until resync
        // finished (1–2s+), which read as "my tap did nothing / didn't save". We still
        // do NOT write the stale snapshot to the server: the real persist happens when
        // resync() replays this queued function on FRESH data (and reconciles it into
        // the fresh-data state set, flicker-free). Value-form (doSave) + silent (auto-
        // effect) writes don't reach this branch, so they keep their existing behaviour.
        bookingsRef.current=computedHeld;
        setBookings(computedHeld);
        // v19.0.0 phase 10: queued IS the approved action (`spendApproval`, only
        // for a person's first attempt: a replay would spend somebody's next one).
        if(!tryN&&!again) spendApproval();
      }
      else dropped();
      // v19.3.1: behind a delete that waits for its answer. Nothing is out of date, so this
      // counts as gone out, as any tap made with no connection does.
      if(early.gate==="asking") return typeof next==="function"&&!isSilent;
      markStale();
      return false;
    }
    let dispatched=true;
    function persist(prev,computed,gate){
      // Back in the queue, for the resync that `markStale` starts. A page that has gone
      // on to somebody else leaves it to the next one (`claimUnsent`).
      function queueAgain(label,safe){
        if(aliveRef.current) enqueue({fn:next,tries:tryN,label:label,report:report,kept:kept,removes:removesRow(prev,computed)},safe);
        else releaseUnsent(kept);
      }
      // v15.5.0: still on the legacy single-array shape (migration not yet echoed) —
      // hold the write so a string-keyed child is never mixed into the integer array.
      // Treated like the stale gate: queue the user write + kick a resync; once the
      // keyed shape lands (arrayShapeRef clears) the queued retry succeeds.
      if(gate.gate==="array-shape"){
        console.warn("[SAFE] bookings write held — legacy array shape, migration to per-booking nodes pending.");
        const held=carriedLabel||describeWrite(prev,computed,report&&report.subject);
        if(typeof next==="function"&&!isSilent)queueAgain(held,keep(prev,computed,held));
        else dropped();
        markStale();
        dispatched=false;return;
      }
      // v19.3.1: a delete, before the server has been asked (`askServer`).
      if(gate.gate==="removes"){
        const asked=carriedLabel||describeWrite(prev,computed,report&&report.subject);
        queueAgain(asked,keep(prev,computed,asked));
        return;
      }
      // v15.5.0: per-node multi-path write. Only changed/added children are set and
      // removed ones nulled, so concurrent edits to OTHER bookings (other paths) merge
      // server-side instead of racing on a single array node. A rejection (a stale
      // per-booking stamp on one of the children fails the rule → the whole atomic
      // update is refused) → resync + replay the function on fresh data (v15.4.0).
      // v17.16.2: the diff and the stamping are lib/write-path.js now. The
      // monotonic counter is THREADED through rather than hidden in the closure —
      // the ref stays here, the arithmetic became testable.
      const built=buildPatch(prev,computed,lastStampRef.current,Date.now());
      const patch=built.patch;
      lastStampRef.current=built.lastStamp;
      // v18.4.6: nothing to write IS landed, and on a replay it is the case
      // that matters: the first attempt reached the server and only its
      // answer was lost, so the fresh list already holds the change.
      if(!Object.keys(patch).length){landed();return;} // nothing actually changed — skip the write
      // v16.0.0: StrictMode dedupe — the dev double-invoked updater calls persist()
      // twice with the same prev/computed. The two patches differ ONLY in their
      // fresh `updatedAt` stamps (contentKey excludes those, and both carry the
      // same content + the same consumed `baseUpdatedAt`), so an identical
      // signature within the window is the SAME write: dispatching it again would
      // be server-rejected by the CAS (base already consumed) → resync churn on
      // every dev write. Skipping a byte-identical re-dispatch is prod-safe.
      const sig=patchSignature(patch);
      const nowMs=Date.now();
      if(isDuplicatePatch(sig,lastPatchSigRef.current,nowMs)) return;
      lastPatchSigRef.current={sig:sig,at:nowMs};
      // v18.0.0 session 8: the activity log, on the SUCCESS path only. `.then`
      // BEFORE `.catch` is what makes that true — a `.catch`-handled promise
      // FULFILS, so the reverse order would log every refused or parked write
      // as though it had landed, turning the log into a record of what people
      // tried to do. A retry that eventually lands logs once, when it lands.
      const label=carriedLabel||describeWrite(prev,computed,report&&report.subject);
      const safe=keep(prev,computed,label);
      const sent=report&&report.via?report.via("bookings",patch):update(ref(db,"bookings"),patch);
      if(!safe) trackLoose(sent);
      // One over an approver's connection is not in what this one reads, so nothing waits for it.
      let open=!(report&&report.via);
      if(open) unansweredRef.current++;
      function answered(){ if(open){open=false;unansweredRef.current--;} }
      sent.then(function(){
        answered();
        emitActivity(bookingWriteEntries(prev,computed,{auto:isSilent===true}));
        landed();
        if(pendingRetriesRef.current.length&&!unansweredRef.current) markStale();   // refused before it, and waiting for this
      }).catch(function(err){
        answered();
        // v17.16.13: the error is TAKEN now. This catch used to discard it and
        // hard-code "stale per-booking revision", which is one of at least four
        // things PERMISSION_DENIED can mean here — see describeWriteError.
        console.warn(describeWriteError("bookings",err)+" Resyncing + retry.");
        // v18.4.6: a REFUSED patch is not "the same write" to skip. The
        // signature stayed armed, so a replay that built an identical patch
        // inside the window (any refusal that is not a stale stamp: the fresh
        // list gives the same base) returned at the dedupe above. Measured on
        // DEV with the write forced to reject: one rejection, no retry, no
        // parked banner, and the booking drawn from local state with nothing
        // on the server. Cleared only if it is still this patch's.
        if(lastPatchSigRef.current.sig===sig) lastPatchSigRef.current={sig:"",at:0};
        if(typeof next==="function"&&!isSilent) queueAgain(label,safe);
        else dropped();
        markStale();
      });
    }
    // v17.16.10 (CT-2A-09): this was a `setBookings(prev => { persist(...); return
    // computed; })` — the updater-side write CLAUDE.md's own gotcha row forbids,
    // and the one this file had always done. `prev` still comes from the live
    // in-memory snapshot (other devices' echoes included); it comes from the
    // mirror instead of from React.
    //
    // Two things this fixes beyond the rule. React invokes an updater during
    // RENDER, not at the call — it only appeared synchronous here because React
    // eagerly evaluates the first update on an idle fiber, an internal
    // optimisation that also runs the updater a second time when the render
    // arrives. `dispatched` is read on the line below, so the whole
    // return-a-boolean contract every caller gates its "Booking saved." on was
    // resting on that. And the double invocation is the dev double-dispatch
    // `lastPatchSigRef` exists to absorb.
    const prev=bookingsRef.current;
    const computed=(typeof next==="function")?next(prev):next;
    // v18.13.0 (#25): the second half of the gates, asked BEFORE the mirror moves. A
    // refusal is final, so it must change nothing here: asked inside `persist`, it ran
    // after the assignment below, and a refused wipe left this device's screen and its
    // mirror empty, with the server untouched and the banner saying it was refused.
    // A HOLD still shows, because a held write is going to land.
    const gate=writeGate({loaded:bookingsLoaded.current,computed:computed,firstLoadCount:firstLoadCount.current,arrayShape:arrayShapeRef.current,
      removes:!tryN&&!isSilent&&typeof next==="function"&&removesRow(prev,computed)});
    if(gate.gate==="not-loaded"){
      console.warn("[SAFE] Refused to write bookings — initial read has not completed yet.");
      if(!isSilent) setWriteWarning(NOT_LOADED_TEXT);
      dropped();
      return false;
    }
    if(gate.gate==="empty"){
      console.warn("[SAFE] Refused to write empty bookings array — Firebase had "+firstLoadCount.current+" entries on load. This is a safety check against accidental wipe.");
      if(!isSilent) setWriteWarning(removesEveryText("booking"));
      dropped();
      return false;
    }
    bookingsRef.current=computed;
    setBookings(computed);
    // v19.0.0 phase 10: a manager's approval covers ONE action, and this is it.
    // Never an auto-effect's write, nor a replay's.
    if(!isSilent&&!tryN&&!again) spendApproval();
    persist(prev,computed,gate);
    return dispatched;
  }
  // Returns TRUE if dispatched, FALSE if it did not go out (so callers can gate their
  // success UI). tableBlocks are not on the bookings auto-retry queue (rare,
  // low-stakes); on a held or refused write the caller re-does the action.
  //
  // v18.13.0 (#25): which it can only do if it is told. Both callers threw the
  // boolean away, so a held block closed its dialog and was gone with no word, and a
  // block refused before the first read answered TRUE. `addBlock` / `removeBlock`
  // stop on the answer now and BlockModal says so: not the red banner, which sits
  // collapsed under the dialog's blur (measured), where the sentence cannot be read.
  //
  // v19.3.0 (#1): a person's change is kept on the device until the server has it, and one
  // the server refused, because another device had changed the list, is made again on the
  // list as it is now (`again`): blocks are only added and removed, so both changes stand.
  // Said, as before, if that goes on failing.
  function saveBlocks(next,isSilent,again){
    // v15.2.0/v15.4.0: same staleness gate as saveBookings — held, not errored.
    const early=writeGate({gap:isStaleGap(lastBeatRef.current,Date.now()),stale:staleRef.current});
    if(early.gate==="gap") gapTrip();
    if(early.verdict==="hold"){
      console.warn("[SAFE] tableBlocks write held — local data may be stale; resyncing first.");
      if(again) releaseUnsent(again.kept);
      markStale();
      return false;
    }
    function persist(computed){
      // v16.0.0: revision-CAS write (lib/revGuard.js) — a stale device's rev is
      // behind the server's, so its overwrite is rejected server-side; the SDK's
      // rollback echo then restores local state via the onValue listeners.
      const rows=rowsBetween(prev,computed),tries=(again&&again.tries)||0;
      const kept=isSilent||!rows.length?null:keepUnsent({node:"tableBlocks",rows:rows,label:"Table blocks"},again&&again.kept);
      if(again&&!rows.length){forgetUnsent(again.kept,true);return;}   // it had arrived
      writeWithRev("tableBlocks",computed,blocksRevRef,function(){
        if(kept&&tries<MAX_RETRIES){
          setTimeout(function(){
            if(aliveRef.current) saveBlocks(function(now){return applyKept(now,{node:"tableBlocks",rows:rows}).list;},isSilent,{kept:kept,tries:tries+1});
            else releaseUnsent(kept);
          },RETRY_MS*(tries+1));
          return;
        }
        forgetUnsent(kept,false);
        if(!isSilent) setWriteWarning("Couldn't save — this device's data was out of date and has been refreshed. Please redo the change.");
      },function(){
        forgetUnsent(kept,true);
        // `prev` is declared BELOW this function but read only when `persist`
        // is CALLED, which happens after that line has run — so the closure is
        // over an initialised binding, not a TDZ one.
        const entry=settingsWriteEntry("tableBlocks",prev,computed,{auto:isSilent===true});
        if(entry) emitActivity([entry]);
      },null,{loose:!isSilent&&!kept,onBlocked:function(){releaseUnsent(kept);}});
    }
    // v17.16.10 (CT-2A-09): same conversion as saveBookings, and it also
    // collapses the two branches — the value form and the function form differ
    // only in how `computed` is obtained.
    //
    // v18.0.0 session 8: `prev` captured ABOVE the mirror assignment, the same
    // one-line ordering every activity hook point depends on.
    const prev=blocksRef.current;
    const computed=(typeof next==="function")?next(prev):next;
    // Asked before the mirror moves, as `saveBookings` does: a refusal changes nothing.
    if(writeGate({loaded:blocksLoaded.current}).verdict==="refuse"){
      console.warn("[SAFE] Refused to write tableBlocks — initial read has not completed yet.");
      if(again) releaseUnsent(again.kept);
      return false;
    }
    blocksRef.current=computed;
    setTableBlocks(computed);
    if(!isSilent&&!again) spendApproval();
    persist(computed);
    return true;
  }
  // Firebase real-time listeners — read only, never write back.
  //
  // v18.3.2: they attach ONCE, as does the heartbeat further down, so they call
  // the FIRST render's drainPending / resync / gapTrip / kickIfStuck. That is
  // correct only because every function they reach reads nothing but refs,
  // state setters and imports, so any render's copy does what the latest would.
  // tests/stale-closures.test.js derives that and fails if one of them starts
  // reading a prop or a state value.
  // The `bookingsLoaded.current=true` line MUST run on every callback, including
  // when val is null (truly empty DB), otherwise saves would stay blocked forever
  // on a brand-new database.
  useEffect(function(){
    const unsub=onValue(ref(db,"bookings"),function(snap){
      const val=snap.val();
      // v15.5.0: Firebase returns an ARRAY only when the node has sequential
      // integer keys — exactly what the pre-v15.5.0 whole-array writes produced.
      // A keyed /bookings/{id} object (the new shape) comes back as a plain object.
      // This flag gates per-child writes until migration has converted the node.
      const isArrayShape=Array.isArray(val);
      arrayShapeRef.current=isArrayShape;
      const arr=val?sanitizeAll(val):[];
      const shown=withQueued(arr);
      bookingsRef.current=shown;
      setBookings(shown);
      if(firstLoadCount.current===null){
        firstLoadCount.current=arr.length;
        setLoadBannerShown(true);
      }
      bookingsLoaded.current=true;
      setBookingsReady(true); // v17.3.0: first snapshot landed — drop the loading toast
      clearStale(); // v15.2.0: a live server snapshot proves the local data is current
      // v15.5.0: one-time lazy migration legacy-array → per-booking child nodes.
      // Write the keyed children once; the echo comes back as an object so
      // isArrayShape flips false and this never re-fires. Gated on connected (an
      // offline write would queue unverifiably) and migratedRef (a single
      // attempt per session).
      if(isArrayShape&&arr.length>0&&!migratedRef.current&&isConnectedRef.current){
        migratedRef.current=true;
        const keyed={};
        const now=Date.now();
        // v17.16.1: `baseUpdatedAt:0` is REQUIRED here now. The rules' create
        // branch (database.rules.json, CT-2A-01) stopped accepting any numeric
        // `updatedAt` and now demands `baseUpdatedAt === 0` — which is what a
        // genuine create looks like and what `stampForWrite` writes when it has
        // no `old`. Without it every child of this migration write is refused.
        // It is NOT a guarantee the write lands: `arr` is `sanitizeAll(val)`, so
        // these rows are type-correct but otherwise whatever the legacy node
        // held, and the patch below is atomic — one row the rules dislike
        // rejects the whole migration.
        //
        // v17.16.11 (/code-review) WIDENED what "a row the rules dislike"
        // means, and the sentence above no longer bounds it on its own. The
        // rules now pin the FORMAT of `date` and `status`, and `sanitize`
        // normalises neither — it writes `b.date || ""` and
        // `b.status || "confirmed"` VERBATIM. So a legacy array node holding
        // one `date: "31/08/2026"` row now produces a row that is type-correct
        // and still refused. The grandfather clause that makes such a row
        // saveable everywhere else (`newData.val() === data.val()`) cannot
        // help HERE: every row of this patch carries `baseUpdatedAt: 0`, i.e.
        // it is a CREATE, and a create has no `data` to match against.
        //
        // Still unreachable in practice — this branch is `Array.isArray`-gated
        // and both PROD and DEV have been keyed since v15.5.0 — so nothing
        // observable changes, and the standing decision not to normalise in
        // `sanitize` (v17.16.5: normalising a record that renders is a
        // different decision) stands. Recorded because the paragraph above
        // reads as a bound and has stopped being one.
        //
        // On any such rejection the `.catch` below resets
        // `migratedRef`, so the rejected write's rollback echo re-fires this
        // listener and it re-attempts on every snapshot. That is a write-reject
        // loop, the same class as the v17.10.2 reconciliation loop (CLAUDE.md
        // Gotchas). Unreachable on PROD (the node has been keyed since v15.5.0,
        // and this branch is gated on `Array.isArray`), so nothing observable
        // changes — but a recovery path left knowingly broken is how a service
        // is lost years later, by someone who reads the code and believes it
        // works.
        //
        // v17.16.7: this was `set(ref(db,"bookings"), keyed)` — a WHOLE-NODE
        // write, which is precisely the capability CT-2A-04 is about, so it
        // could not be excepted from the fix: a grant wide enough to permit it
        // is a grant wide enough to permit the finding. `/bookings` now carries
        // no `.write` and `/bookings/$bid` does, so the migration became a
        // multi-path `update()` of CHILDREN instead — the legacy integer keys
        // nulled, the keyed rows written, in one atomic patch with exactly the
        // semantics `set` had. Afterwards the app makes no whole-node
        // `bookings` write anywhere, so the rules and the client agree rather
        // than the rules merely tolerating the client.
        //
        // Leaving it denied was the alternative and it is not benign: the hold
        // at the top of `persist` (`arrayShapeRef`) blocks EVERY booking write
        // until the keyed shape echoes, so a legacy array node would leave the
        // app permanently read-only for bookings rather than merely
        // unmigrated.
        const nulls={};
        // The old keys, taken from the SNAPSHOT rather than from `arr` — RTDB
        // returns an array only for sequential integer keys, so these are
        // 0..n-1, and `arr` carries the bookings' own ids, which are what the
        // new keys are. Reading the indices off the snapshot keeps the two
        // sides of the patch independent: a row `sanitizeAll` dropped still has
        // its slot cleared instead of being silently carried over as a hole.
        Object.keys(val).forEach(function(k){ nulls[k]=null; });
        arr.forEach(function(b){ keyed[b.id]=Object.assign({},b,{updatedAt:Math.max(now,Number(b.updatedAt)||0)+1,baseUpdatedAt:0}); });
        // Object.assign order matters: a keyed row whose id happens to equal an
        // old integer index must WIN over that index's null, or the migration
        // would delete the very booking it is writing.
        // v17.16.13: this one logged NOTHING at all, so a refused migration was
        // invisible — and a legacy array node that cannot migrate leaves
        // `arrayShapeRef` holding every booking write forever (see v15.5.0).
        // v18.6.0: and not from a build the database is ahead of (lib/schema.js).
        if(writesBlocked("the bookings migration")) return;
        update(ref(db,"bookings"),Object.assign(nulls,keyed)).catch(function(err){
          console.warn(describeWriteError("bookings (legacy-array migration)",err)+" The array shape stays; booking writes remain held.");
          migratedRef.current=false;
        });
      }
      // v15.6.0: re-apply + persist any held user changes on top of this fresh snapshot
      // (after clearStale, so they don't re-hold). Without this, a live snapshot that
      // arrives during stale-recovery would wipe an optimistically-shown held change
      // before resync() got a chance to replay it. Batched with setBookings(arr) above
      // into one commit, so the change never visibly flickers. No-op when nothing is
      // queued (the normal case).
      drainPending();
    },dbError("bookings"));
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- attached once, and again only for retryLoad: drainPending reads only refs and setters (the note above)
  },[loadAttempt]);
  useEffect(function(){
    const unsub=onValue(ref(db,"tableBlocks"),function(snap){
      const val=snap.val();
      // v17.15.3: sanitizeBlocks mints a `id` on any block that has none, so
      // removeBlock can match on identity instead of on the field set (which two
      // duplicate blocks share — see booking-logic). It also owns the array-vs-
      // object-vs-null shrug this line used to spell out, shared with resync().
      const bl=sanitizeBlocks(val);
      blocksRef.current=bl;
      setTableBlocks(bl);
      blocksLoaded.current=true;
      clearStale(); // v15.2.0: a live server snapshot proves the local data is current
    },dbError("tableBlocks"));
    return unsub;
  },[loadAttempt]);
  // v16.0.0: keep the tableBlocks revision-CAS ref anchored to the server value
  // (also re-anchors after a rejected write's rollback echo).
  useEffect(function(){ return attachRev("tableBlocks",blocksRevRef); },[]);
  // v15.5.0: the v15.3.0 `bookingsRev` listener was removed — the global revision
  // counter is replaced by per-booking `updatedAt` stamps (see the write-model note
  // above). The legacy `bookingsRev` node, if present, is now ignored (harmless).
  // Auto-hide the first-load banner after 6 seconds
  useEffect(function(){
    if(!loadBannerShown) return;
    const t=setTimeout(function(){setLoadBannerShown(false);},6000);
    return function(){clearTimeout(t);};
  },[loadBannerShown]);
  // v14.1: Subscribe to Firebase's special .info/connected ref. Drives the
  // offline banner and the reconnected flash. The hasConnectedRef gate makes
  // sure the offline banner never shows before the first successful handshake.
  //
  // v17.5.1 — "never connected" is no longer reported as ONLINE. `isOnline`
  // starts true and the offline branch below only fires once hasConnectedRef is
  // set, so a client that has NEVER completed a handshake kept a green dot and
  // no offline banner: the connection indicator actively asserted a healthy
  // connection on a device that had never once connected. That is precisely the
  // false signal that sent the Android-tablet investigation after an auth bug
  // for a release cycle. `hasConnected` now mirrors hasConnectedRef into state
  // so the UI can show a distinct "Connecting…" until the first handshake.
  useEffect(function(){
    const unsub=onValue(ref(db,".info/connected"),function(snap){
      const connected=snap.val()===true;
      isConnectedRef.current=connected; // v15.2.0: gates resync()'s server read
      // v17.10.1: the watchdog's clock. Stamped on the way DOWN only — a second
      // false snapshot must not push the deadline out, or a connection that
      // flaps between "no" and "no" would never qualify as stuck.
      if(connected){
        offlineSinceRef.current=null;
        kickSpacingRef.current=RECONNECT_KICK_MS; // next outage starts fast again
        kickLoggedRef.current=false;
      }
      else if(offlineSinceRef.current===null) offlineSinceRef.current=Date.now();
      if(connected){
        // v15.2.0: if we went stale while offline (a resume/heartbeat fired
        // markStale but resync couldn't read), run it now the socket is back.
        if(staleRef.current) resync();
        if(!hasConnectedRef.current){
          // First successful connection on boot — silent.
          hasConnectedRef.current=true;
          setHasConnected(true);
          setIsOnline(true);
          return;
        }
        // Reconnect after a real outage.
        setIsOnline(true);
        // v19.1.0: not before the first bookings have arrived. `retryLoad` drops the
        // connection on purpose, and "changes synced" then named nothing.
        if(!bookingsLoaded.current) return;
        setReconnectShown(true);
        restart(reconnectShownTimer,function(){setReconnectShown(false);},4000);
      } else {
        if(hasConnectedRef.current) setIsOnline(false);
      }
    },dbError(".info/connected"));
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- attached once (the note above the listeners); a re-attach would replay "connected" as a reconnect
  },[]);
  // ── v17.5.1: first-load watchdog ────────────────────────────────────────────
  // If the first bookings snapshot has not arrived after LOAD_TIMEOUT_MS, stop
  // pretending we are still loading and say so. Before this, a read that could
  // never succeed (CSP-blocked transport, denied rule, dead socket) showed the
  // "⟳ Loading bookings…" toast forever with no path to a diagnosis — the app
  // was structurally incapable of reporting its own failure.
  useEffect(function(){
    if(bookingsReady) return;
    const t=setTimeout(function(){ setLoadStalled(true); },LOAD_TIMEOUT_MS);
    return function(){ clearTimeout(t); };
  },[bookingsReady]);
  // Any listener failure anywhere (see lib/dbError.js) is recorded so the UI can
  // name the actual Firebase error code instead of showing a spinner.
  //
  // Two guards, both deliberate. (1) DEDUPE on path+code: a persistently failing
  // listener re-fires its cancel callback on every reconnect attempt, and each
  // raw setReadError would be a NEW object — i.e. a fresh BookingApp render per
  // failure, on the device that is already struggling. (2) Never let a failure
  // on some OTHER node overwrite a `bookings` failure: the stall toast prints
  // this path, and pointing the next investigation at the wrong node is exactly
  // how the v17.4.0→v17.5.0 misdiagnosis happened.
  useEffect(function(){
    return onDbError(function(info){
      setReadError(function(prev){
        if(prev&&prev.path===info.path&&prev.code===info.code) return prev;
        if(prev&&prev.path==="bookings"&&info.path!=="bookings") return prev;
        return info;
      });
    });
  },[]);
  // v17.10.1: reset the SDK's reconnect backoff. `goOnline` is the public
  // spelling of PersistentConnection.resume(), which sets reconnectDelay_ back
  // to RECONNECT_MIN_DELAY and schedules an immediate attempt — precisely what
  // minimising and restoring the app does, without needing a person to do it.
  // Safe when there is nothing wrong: with a connection already in flight it
  // only resets the delay (the SDK's own `!this.realtime_` guard), and that is
  // still the useful half, because the NEXT failure then retries in 1s instead
  // of up to five minutes.
  function forceReconnect(){
    lastKickRef.current=Date.now();
    // A person tapping "Reconnect now" is a fresh signal, so the automatic
    // ladder restarts from the bottom rather than inheriting a widened spacing.
    kickSpacingRef.current=RECONNECT_KICK_MS;
    try{ goOnline(db); }catch{ /* a deleted app instance — nothing to resume */ }
  }
  // v19.1.0 (Patryk): the same two asks, made by a PERSON, who has to see that
  // the press was taken (`useAskAgain`: "asking", then "failed" after 10s).
  //
  // Both drop the connection first. `goOnline` alone does nothing while the SDK
  // holds a socket, and a socket that is open and answers nothing is the very
  // state "Connected, but no data has arrived." describes. Unsent writes survive
  // it: the SDK keeps its outstanding puts and sends them on the new connection.
  function restartConnection(){
    try{ goOffline(db); }catch{ /* a deleted app instance */ }
    forceReconnect();
  }
  // `loadAttempt` attaches the bookings and blocks listeners again, because a
  // listener the server CANCELLED is gone and no reconnect brings it back. Only these
  // two, so LoadFailedRow offers no in-place ask once a read has been REFUSED: that
  // cancels every listener of the app, and only a restart attaches the others.
  function retryLoad(){
    askLoad.start(function(){
      setReadError(null);
      setLoadAttempt(function(n){return n+1;});
      restartConnection();
    });
  }
  function reconnectNow(){ askConnect.start(restartConnection); }
  // v19.3.0: a connection that OUTLIVED the sleep says nothing, so the fresh "connected"
  // gapTrip waits for never came. What was changed here stood as "Not sent yet" under a
  // green dot until another device happened to write (measured in the browser). A whole
  // beat after the wake with no word from the SDK, the connection is dropped and made
  // again, which is that word. A real sleep has cut it by then, and this does nothing.
  function wakeConnection(){
    if(isConnectedRef.current||!hasConnectedRef.current||offlineSinceRef.current!==null) return;
    if(document.visibilityState!=="visible") return;
    restartConnection();
  }
  // Called from the 10s heartbeat. Four conditions, and each excludes a case
  // where kicking would be wrong or pointless:
  //   • not connected                — nothing to fix otherwise;
  //   • the page is VISIBLE          — a hidden page gets the SDK's own
  //     hidden→visible reset for free the moment it comes back, and waking a
  //     backgrounded tablet's radio to retry is exactly what we don't want;
  //   • we have connected BEFORE     — this is a *re*connect watchdog. A device
  //     that has never completed a handshake has a different problem (CSP,
  //     rules, transport) and the v17.5.1 load watchdog owns reporting it;
  //     retrying faster there would only make that diagnosis harder to read.
  //   • past the deadline            — measured from the later of "went
  //     offline" and "last kicked", so the spacing is the same either way.
  function kickIfStuck(){
    if(isConnectedRef.current) return;
    if(!hasConnectedRef.current) return;
    // /code-review: the `typeof document` guard this used to carry was dead —
    // this hook already calls document.addEventListener unguarded a few lines
    // below, and the app is browser-only. It implied a portability contract
    // that does not exist.
    if(document.visibilityState!=="visible") return;
    const since=offlineSinceRef.current;
    if(since===null) return;
    if(Date.now()-Math.max(since,lastKickRef.current)<kickSpacingRef.current) return;
    // /code-review: ONE line per outage, not one per kick. Every other warning
    // in this file is tied to a discrete write that happened or was refused, so
    // it is one line per event; a timer-driven warning at this cadence would
    // leave ~1,000 identical lines after an overnight outage and crowd out the
    // [SAFE] refusals and listener-cancel errors that an investigation actually
    // reads the console for (the v17.5.1 diagnosis surface).
    if(!kickLoggedRef.current){
      kickLoggedRef.current=true;
      console.warn("[conn] still offline after "+Math.round((Date.now()-since)/1000)
        +"s — resetting the Firebase reconnect backoff (retrying, widening to "
        +(RECONNECT_KICK_MAX_MS/1000)+"s).");
    }
    forceReconnect();
    kickSpacingRef.current=Math.min(RECONNECT_KICK_MAX_MS,kickSpacingRef.current*2);
  }
  // v15.2.0: heartbeat + resume detection driving the freshness gate.
  // The heartbeat bumps lastBeatRef every 10s; a gap >STALE_GAP_MS means the
  // event loop was frozen (OS sleep / lid close) → the local snapshot is stale.
  // The resume listeners (focus/pageshow/visibility) catch the wake a beat
  // sooner; both are gap-gated so a quick tab-switch with a live socket (data
  // still fresh) doesn't needlessly resync. Network-only blips keep the loop
  // alive (gap small) so offline editing + the offline queue are untouched.
  useEffect(function(){
    const t=setInterval(function(){
      const gap=Date.now()-lastBeatRef.current;
      lastBeatRef.current=Date.now();
      if(gap>STALE_GAP_MS) gapTrip(); else wakeConnection();
      kickIfStuck();
    },10000);
    function onResume(){ if(isStaleGap(lastBeatRef.current,Date.now())) gapTrip(); }
    function onVis(){ if(document.visibilityState==="visible") onResume(); }
    window.addEventListener("focus",onResume);
    window.addEventListener("pageshow",onResume);
    document.addEventListener("visibilitychange",onVis);
    return function(){
      clearInterval(t);
      window.removeEventListener("focus",onResume);
      window.removeEventListener("pageshow",onResume);
      document.removeEventListener("visibilitychange",onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- started once (the note above the listeners); restarting it on each render would starve the 10s beat
  },[]);
  // Auto-extend seated bookings that exceed their stored duration.
  // IMPORTANT: computes the update in a pure pass first and only calls saveBookings
  // if something actually needs to change. This prevents a spurious write attempt
  // on first mount (when onValue may not have returned yet, the write-guard would
  // fire even though no real change is being made).
  const lastExtend=useRef("");
  useEffect(function(){
    if(!bookingsLoaded.current||!hoursRead()) return; // no work to do until the bookings and the hours have been read
    let needsUpdate=false;
    const updated=bookings.map(function(b){
      if(b.status!=="seated") return b;
      // v15.1.0: a seated booking past its date's close belongs to the
      // auto-complete effect below — skip it here so the same 15s tick
      // doesn't extend it and then immediately complete it (one write, not two).
      if(pastCloseMins(b.date,today,nowMins)!==null) return b;
      const elapsed=seatedElapsed(b,today,nowMins);
      if(elapsed>b.duration){needsUpdate=true;return Object.assign({},b,{duration:elapsed,customDur:elapsed});}
      return b;
    });
    if(!needsUpdate) return;
    // v17.16.2: this gate must cover exactly the set the pass above touches.
    // It filtered on `b.date===today` while the pass now keys on the booking's
    // own close, so under a 24/25 close a yesterday-only extension produced an
    // EMPTY key that never changed — and the second tick onward was suppressed.
    // The repo's own v17.10.2 lesson: a gate narrower than its pass.
    const seated=bookings.filter(function(b){return b.status==="seated"&&pastCloseMins(b.date,today,nowMins)===null;});
    const key=seated.map(function(b){return b.id+":"+nowMins;}).join(",");
    if(key===lastExtend.current) return;
    lastExtend.current=key;
    saveBookings(bookingsAfterAction(updated,today,tableBlocks,null,false,autoOptimizer),true); // silent — non-interactive auto-extend
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saveBookings is a new function each render; watching it would re-run this pass on every render
  },[today,nowMins,tableBlocks,autoOptimizer,bookings]);

  // v15.1.0: Auto-complete after closing time — any booking still `seated`
  // once its own date's closing moment has passed flips to `completed`
  // automatically. Mirrors the manual updateStatus("completed") path in
  // App.jsx: the duration is frozen at the close moment (auto-extend grew it
  // live while seated, so close is the natural cap) and the audit trail
  // records the flip as "auto" so HistoryPopup shows it wasn't a staff tap.
  // Same contract as the auto-extend effect above: pure pass first, write
  // only when something actually flips, route through bookingsAfterAction,
  // isSilent=true. No loop: the post-write snapshot echo re-runs this effect
  // but the flipped bookings are no longer seated. Past-midnight closes
  // (close = 24/25) are handled by pastCloseMins: yesterday's seated party
  // completes only when that day's 00:00/01:00 close actually passes — never
  // at the midnight date rollover itself.
  useEffect(function(){
    if(!bookingsLoaded.current||!hoursRead()) return; // no work to do until the bookings and the hours have been read
    let needsUpdate=false;
    const updated=bookings.map(function(b){
      if(b.status!=="seated") return b;
      const closeMins=pastCloseMins(b.date,today,nowMins);
      if(closeMins===null) return b;
      needsUpdate=true;
      const dur=Math.max(15,closeMins-toMins(b.time));
      return Object.assign({},b,{
        status:"completed",duration:dur,customDur:dur,
        history:(b.history||[]).concat([histEntry("status → completed (auto, after closing)","auto")])
      });
    });
    if(!needsUpdate) return;
    saveBookings(bookingsAfterAction(updated,today,tableBlocks,null,false,autoOptimizer),true); // silent — non-interactive auto-complete
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saveBookings is a new function each render; watching it would re-run this pass on every render
  },[today,nowMins,tableBlocks,autoOptimizer,bookings]);

  return {
    bookings, tableBlocks,
    saveBookings, saveBlocks,
    isOnline, writeWarning, setWriteWarning,
    parkedWrites, retryParked, discardParked,
    loadBannerShown, reconnectShown, resyncing, bookingsReady,
    // v17.5.1 diagnosis surface — see the load-watchdog effect above.
    loadStalled, readError, hasConnected,
    // v17.10.1: the manual half of the reconnect watchdog — the connection
    // popover's "Reconnect now". Same lever the watchdog pulls, on demand.
    reconnectNow, reconnectState: askConnect.state,
    // v19.1.0: "Reload" on "Couldn't load bookings", in place.
    retryLoad, loadRetry: askLoad.state,
    // v18.1.1: one read of the whole database, for "Download backup".
    readDatabaseRoot,
    blocksLoaded,
    // firstLoadCount is exposed as a ref because the load-banner JSX in
    // BookingApp reads .current to show the booking count from the first
    // successful Firebase load. It must remain a ref (not state) so
    // saveBookings can read it synchronously inside the empty-array
    // safety guard without triggering re-renders.
    firstLoadCount,
  };
}
