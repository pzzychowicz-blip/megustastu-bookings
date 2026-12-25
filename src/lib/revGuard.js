// src/lib/revGuard.js
//
// v16.0.0 (stale-overwrite protection, layer 2) — shared revision-CAS writer for
// every WHOLE-NODE Firebase collection (tableBlocks, waitlist, reminders,
// reminderFires, and the four settings/* nodes). The per-booking node has its own
// finer-grained CAS (`baseUpdatedAt`, usePersistence.js); everything that is
// written as one blob gets THIS.
//
// Pattern (the proven v15.3.0 `bookingsRev` compare-and-swap, generalised):
// each protected node <path> has a sibling integer <path>Rev. Every write is an
// atomic multi-path update({ <path>: value, <path>Rev: base+1 }) and the Security
// Rule (database.rules.json) rejects it unless the rev is EXACTLY stored+1 — so a
// device holding a stale snapshot (its rev ref is behind the server's) can never
// overwrite fresher data, no matter what its wall clock says. This is what closes
// the 2026-07-05 incident class (a sleeping laptop's wake writing its old
// snapshot over a night of tablet work) for the whole-node collections.
//
// Recovery is FREE: the RTDB SDK rolls back a server-rejected write locally and
// re-fires the node's + the rev's onValue listeners with the true server values —
// so the consumer hook's existing snapshot handler restores its state, and
// attachRev re-anchors the rev ref. onReject is for logging / the red
// writeWarning banner only.
//
// The rev ref is advanced OPTIMISTICALLY on write (v15.3.0 technique): the next
// write in the same tick chains base+2, so back-to-back writes and StrictMode's
// dev double-invoke are both accepted instead of self-rejecting; a rejection is
// re-anchored by the rollback echo.
//
// Deploy note: writes carry the rev bump immediately, but the CAS only ENFORCES
// once the matching Security Rules are applied (manual console step — see
// database.rules.README.md; app first, rules second). Until then the rev rides
// along harmlessly. First-ever write creates the rev node at 1 (rule allows).

import { ref, onValue, get, update } from "firebase/database";
import { db } from "./../firebase";
import { dbError, describeWriteError } from "./dbError";
import { writesBlocked } from "./schema";
import { trackLoose } from "./outbox-store";

const heard = {};              // path → the number `attachRev` last heard
const drawn = {};              // path → how often the node itself has changed here, while listened to

// Subscribe `revRef.current` to <path>Rev. Plain assignment (not max): a
// server rejection's rollback echo must be able to LOWER an optimistically
// advanced ref back to the true server value. Returns the unsubscribe fn.
export function attachRev(path, revRef){
  const offRev = onValue(ref(db, path + "Rev"), function(snap){
    const v = snap.val();
    revRef.current = heard[path] = typeof v === "number" ? v : 0;
  },dbError(path+"Rev"));
  // After the number, which a writer that acts on the node's first read needs (useSchemaGate).
  const offValue = onValue(ref(db, path), function(){ drawn[path] = (drawn[path] || 0) + 1; }, dbError(path));
  return function(){ offRev(); offValue(); delete drawn[path]; };
}

// Atomic { node, nodeRev: base+1 } write. `value` may be an empty array/object —
// RTDB stores that as a node DELETE, which skips the node's own .validate.
//
// v17.16.1 corrects what this comment used to claim next: "but the rev child's
// rule still enforces +1, so the CAS holds even for wipes." That is true of
// THIS function, which always sends both keys — and false of the RULES, which
// is where it read as a guarantee. A client that simply calls `remove()` on the
// node and omits the rev is not constrained by the rev's rule at all: verified
// against the emulator, `tableBlocks` is gone and `tableBlocksRev` is left at
// its old value (CT-2A-06, tests/rules/database-rules.test.js).
//
// It CANNOT be fixed by adding a rule, which is the part worth knowing: RTDB
// write permission cascades from the root's `.write: auth != null` and cannot
// be revoked lower down — measured, a child `.write: false` does not deny the
// delete. Closing it means moving `.write` off the root and granting it per
// path, which is a restructure with its own hazards (see ROADMAP). Until then:
// the app's write path is safe because it goes through here, and the rules are
// not what makes it so.
// `onDone` (v18.0.0 session 8) fires ONLY when the server accepted the write —
// the activity log's hook point, and the reason it is a callback rather than
// something a caller chains onto the return value.
//
// **The returned promise cannot be used to detect success, and the comment here
// used to invite exactly that.** It said "returns the update() promise (already
// .catch-handled via onReject)", which is true and leads straight into a trap: a
// `.catch()` whose handler returns normally produces a FULFILLED promise, so
// `writeWithRev(...).then(log)` runs on a REJECTED write too. Measured on plain
// promises rather than reasoned about — the `.then` ran with `value: undefined`
// after the catch handler had already reported the failure. Logging every
// refused write as though it landed is the precise inverse of what the log is
// for, so the success path is handed out explicitly instead.
//
// `onDone` is wrapped: it runs INSIDE the promise chain, so a throw in it would
// otherwise be caught by the `.catch` below and reported as a failed write —
// turning a broken log entry into a false write-error banner over a write that
// succeeded. The same "a log entry is worth less than the write" rule
// `lib/activitySink.js` is built on, enforced one layer out as well because
// this is where the two paths meet.
//
// `via` (v19.0.0 phase 10): the same write over an approver's own connection,
// `via(node, patch)` with "" for the root (`pin-vault.js`'s `updateAs`), for a
// write the rules ask the right of the account that makes it. The free recovery
// in the header does NOT hold for it: this connection never made the write, so
// nothing rolls back here when it is refused. Its caller's `onReject` reads the
// node again (`useRecurring`), and the rev is read again here, because the
// optimistic one would refuse this device's next write.
//
// `opts` (v19.3.0, #1), both optional:
//   loose: false  this write is not one a person would lose with the page: it is on the
//                 device (lib/outbox-store.js), or the app makes it by itself. Every other
//                 is counted until it settles, for the browser's warning on leaving
//   onBlocked     the schema gate stopped it, so neither callback will run
//
// **One write of a node at a time (v19.3.0).** The number proves what a write was based on
// only while nothing sent before it can be refused. Two went out together, another device's
// write had landed first, and the first was refused for its number while the second's
// matched: the whole list went over the other device's (measured, a waitlist changed twice
// offline). So a write waits for the one before it, and goes down with it.
//
// **And at most ONE waits: the newest.** Each value is the whole node, made on the one
// before it, so the last says all of them. Sent in turn, each went back over the screen as
// it left (the SDK tells the listeners at the send), the next tap was counted from that old
// value, and its number was one the server had passed: six quick taps on a stepper from 10,
// on a slow line, ended at 13 with one refused.
//
// When the one on its way is refused, the number the waiting one had taken goes back to
// the last one heard. The listener does not do it where the other device's write had the
// same number as ours: to the SDK nothing changed, and the next change was refused as well.
//
// And a refusal that draws nothing back is none: what is stored is what was sent, another
// device's same change or our own whose answer was lost. It said "please redo the change",
// and a switch tapped again was off again. The waiting one, made on it, goes with the next
// number (it stayed on the screen alone: 12 on a stepper, 11 stored).
let outDb = null;
let out = {};                  // path → {rev, sent, next}: the write on its way, and the one waiting
function onItsWay(path) {
  if (outDb !== db) { outDb = db; out = {}; }
  return out[path];
}
function afterTheLast(path, value, rev, revRef, send) {
  const before = onItsWay(path);
  if (before && before.next) { before.next.value = value; return before.next.sent; }
  const job = { value: value, rev: rev, next: null };
  const go = function () {
    if (before) job.rev = before.rev + 1;
    out[path] = job;
    let sent;
    // A key or a value Firebase has no place for throws here, before anything is sent.
    try { sent = send(job.value, job.rev); }
    catch (err) { delete out[path]; revRef.current = heard[path] || 0; throw err; }
    const mine = drawn[path];     // the SDK has told the listeners of it by now
    return sent.catch(function (err) {
      if (mine === undefined || mine !== drawn[path]) throw err;
      job.rev = heard[path] || 0;
    });
  };
  if (before) before.next = job;
  job.sent = before ? before.sent.then(go) : go();
  job.sent.then(function () { if (out[path] === job && !job.next) delete out[path]; },
    function () {
      if (out[path] === job) delete out[path];
      if (job.next) revRef.current = heard[path] || 0;
    });
  return job.sent;
}

// Returns the promise for the write. Its FULFILMENT says nothing about success.
export function writeWithRev(path, value, revRef, onReject, onDone, via, opts){
  // v18.6.0: the schema gate (lib/schema.js). A build the database is ahead of
  // writes nothing here; App is showing the "refresh this device" card. Neither
  // callback runs: the write was not refused by the server, and it did not land.
  if(writesBlocked(path)){
    if(opts&&opts.onBlocked) opts.onBlocked();
    return Promise.resolve();
  }
  const before = via ? null : onItsWay(path);
  const nextRev = before ? before.rev + 1 : (revRef.current || 0) + 1;
  revRef.current = nextRev; // optimistic — see header
  const patch = function(v, rev){ return { [path]: v, [path + "Rev"]: rev }; };
  const sent = via ? via("", patch(value, nextRev))
    : afterTheLast(path, value, nextRev, revRef, function(v, rev){ return update(ref(db), patch(v, rev)); });
  if(!opts||opts.loose!==false) trackLoose(sent);
  return sent.then(function(){
    if(!onDone) return;
    try{ onDone(); }
    catch(e){ console.warn("[activity] "+path+" log entry threw — the write itself landed.",e); }
  }).catch(function(err){
    // v17.16.13: `err` was in hand here and the message threw it away, naming
    // "stale revision" for what is equally often a failed .validate or an
    // undeployed rule. The rollback claim stays — that one IS measured: the SDK
    // rolls a rejected write back locally and re-fires the node's listeners.
    console.warn(describeWriteError(path, err) + (via ? "" : " Local state restored from the server echo."));
    // What `attachRev`'s listener last heard: `get` on a listened path answers
    // from the SDK's cache (`repoGetValue`), and holds no write of ours here.
    if(via) get(ref(db, path + "Rev")).then(function(snap){
      const v = snap.val();
      revRef.current = typeof v === "number" ? v : 0;
    }).catch(function(){ /* offline: the listener speaks on reconnect */ });
    if(onReject) onReject(err);
  });
}
