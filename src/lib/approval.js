// src/lib/approval.js
//
// v19.0.0 phase 10 — a manager's approval on a PIN device: somebody who may do
// it types their PIN, and the person signed in does that ONE action. This file
// holds what can be approved and by whom (pure), the approval in force (module
// state, one at a time), and when it ends.
//
// ── What it is, and what it is not ───────────────────────────────────────────
// The person stays signed in. The database hears their own writes as theirs, as
// always; what the approval lifts is the APP's refusal (`refused(cap)`, App),
// which is all that stands in the way of every approvable right but one. Delete
// booking is that one: the rules ask it of `auth.uid`, so its write goes over
// the approver's own connection (`approvalVia`, carried to the write as
// `report.via`; `pin-vault.js`'s `updateAs`). Either way the approver's line in
// the log is written over that connection too, under their sign-in.
//
// ── Why module state ─────────────────────────────────────────────────────────
// The same reason as `activitySink.js`: what SPENDS an approval is the write
// path, in three hooks, and what asks it is App's gate. In React state it would
// be read one render late by the retry, which runs in the handler that gave it.
//
// ── One action ───────────────────────────────────────────────────────────────
// An approval ends at the first of:
//   - the person's first non-silent write (`spendApproval`, called where it is
//     dispatched). Marked at once and dropped in a microtask, because one action
//     can ask its right more than once in one handler (completing the party at a
//     table and seating the next one asks `bookingStatus` twice).
//   - the surface it opened closing (`noteSurfaces`): approving "take bookings"
//     opens the form, and closing the form gives the approval back.
//   - a lock or a change of person (the device's own lock, watched here), and
//     five minutes.
// So it can never be carried to a second action. One that opened nothing and
// wrote nothing (the action was refused for another reason) stays until one of
// these, with its name on screen.
//   Two approvals for ONE action add up: completing a booking that has a voucher
// can need two rights, asked one after the other, and the second must not give
// back the first, or the two would ask for each other for ever. Nor may it forget
// what the first one OPENED: a table pick approved inside an approved edit ended
// both as the picker closed, and Save asked for the edit's right again.

import { can, capLabel } from "./roles";
import { ARM_GUARD_MS } from "./arm-guard";
import { unlockOption, shortName } from "./lock-screen";
import { pinState, subscribePin } from "./pin-store";

// ── What can be approved (pure) ──────────────────────────────────────────────
// The service and money rights whose refusal a person meets in the middle of a
// service, and Delete booking (Patryk). Not the configuration rights, whose
// screens somebody without them never sees, nor Delete customer data, Export the
// data and Administer the app; and not See WhatsApp costs, which refuses nothing
// on the device (its figures are the server's, asked with the person's token).
export const APPROVABLE = Object.freeze([
  "bookingCreate", "bookingEdit", "bookingStatus", "bookingAssign",
  "tableBlock", "waitlistManage",
  "voucherRedeem", "voucherIssue", "voucherVoid",
  "bookingDelete",
]);
export function approvable(cap) { return APPROVABLE.indexOf(cap) >= 0; }

export const APPROVAL_MS = 5 * 60 * 1000;

// The people on this device who hold EVERY right in `need`, other than
// `selfUid`, by name. `people` is the vault's map, `roles` is `/roles` as read.
// A refusal only happens with roles enforced, so they are asked enforced;
// somebody People does not list has the staff set, as everywhere.
export function approverUids(people, roles, need, selfUid) {
  const name = function (uid) { return shortName(people[uid]).toLowerCase(); };
  return Object.keys(people || {}).filter(function (uid) {
    if (uid === selfUid) return false;
    const row = (roles || []).find(function (r) { return !!r && r.uid === uid; }) || null;
    return need.every(function (cap) { return can(row, cap, true); });
  }).sort(function (a, b) {
    const x = name(a), y = name(b);
    return x < y ? -1 : x > y ? 1 : a < b ? -1 : a > b ? 1 : 0;
  });
}

// What a refusal of `cap` can still become. `o`: {cap, also, must, can, pinOn,
// online, people, roles, uid, now}.
//   `also`: other rights the SAME action will ask the person for (Book from the
// waitlist takes a booking too). Asked of the approver where the person lacks
// them, so one PIN covers the action.
//   `must`: other rights the approver needs whatever the person holds, because
// the approver's connection makes those writes as well (a standing booking's
// week: its delete and its skip mark go over one connection, in that order).
// → null (say the refusal and nothing more) · {offline: true} · {need, lacks}:
// `need` what the approver must hold, `lacks` what the person does not, which is
// what the screen and the log name. Offline is said only where an approval was
// possible at all: a PIN could be checked without the network, but the delete and
// the approver's log line go over their own connection.
export function askOf(o) {
  if (!o.pinOn || !approvable(o.cap)) return null;
  const need = [o.cap];
  (o.also || []).forEach(function (c) { if (need.indexOf(c) < 0 && !o.can(c)) need.push(c); });
  (o.must || []).forEach(function (c) { if (need.indexOf(c) < 0) need.push(c); });
  const uids = approverUids(o.people, o.roles, need, o.uid);
  if (!uids.length) return null;
  if (o.online === false) return { offline: true };
  const usable = uids.some(function (u) { return unlockOption(o.people[u], { now: o.now, online: true, sessionUid: null }).ok; });
  if (!usable) return null;
  return { need: need, lacks: need.filter(function (c) { return !o.can(c); }) };
}

// Rights as a sentence names them: "delete bookings", "manage the waitlist and
// take bookings".
export function needText(caps) {
  return caps.map(capLabel).join(" and ");
}
export function approvalText(name, lacks) {
  return "Approved by " + name + ": " + needText(lacks);
}

// ── Which surfaces it opened (pure) ──────────────────────────────────────────
// `track` is {base, opened}: the modals open when it was approved (the approval
// dialog left out), and whether one outside them has opened since. `ids` is what
// is open now. → {track, over}. Over when what it opened has closed, or when one
// of those it was asked from closed with nothing opened (the picker shut without
// saving).
export function trackSurface(track, ids) {
  const outside = ids.some(function (id) { return track.base.indexOf(id) < 0; });
  if (outside) return { track: track.opened ? track : { base: track.base, opened: true }, over: false };
  if (track.opened) return { track: track, over: true };
  return { track: track, over: track.base.some(function (id) { return ids.indexOf(id) < 0; }) };
}

// ── The approval in force ────────────────────────────────────────────────────

let live = null;    // {grants: {cap: {until, via}}, name, lacks, spent, track}
let lately = null;  // {caps, at}: what was spent last, for `justSpent`
let shown = null;   // what the screen reads: {text, opened}, one object until it changes
let timer = null;
let unwatch = null; // stops watching the device's lock
const listeners = new Set();

function publish() {
  const next = live ? { text: approvalText(live.name, live.lacks), opened: live.track.opened } : null;
  if (next === shown || (next && shown && next.text === shown.text && next.opened === shown.opened)) return;
  shown = next;
  listeners.forEach(function (fn) { fn(); });
}

// `ask`: `askOf`'s {need, lacks}. `by`: {name, via}, the approver as the screen
// names them and the write over their connection. `base`: the ids of the modals
// open now, the approval dialog left out.
export function grantApproval(ask, by, base) {
  const until = Date.now() + APPROVAL_MS;
  const ids = base || [];
  const prior = live && !live.spent ? live : null;
  const grants = prior ? Object.assign({}, prior.grants) : {};
  // Added to one in force, the action began where the FIRST was asked, so its base
  // stays (less what has closed since), and what is open past it is what it opened.
  const from = prior ? prior.track.base.filter(function (id) { return ids.indexOf(id) >= 0; }) : ids.slice();
  ask.need.forEach(function (cap) { grants[cap] = { until: until, via: by.via || null }; });
  live = {
    grants: grants, name: by.name, lacks: ask.lacks.slice(), spent: false,
    track: { base: from, opened: ids.some(function (id) { return from.indexOf(id) < 0; }) },
  };
  if (timer) clearTimeout(timer);
  timer = setTimeout(endApproval, APPROVAL_MS);
  if (unwatch) unwatch();
  const who = pinState().lock.uid;
  unwatch = subscribePin(function () {
    const l = pinState().lock;
    if (l.locked || l.uid !== who) endApproval();
  });
  publish();
}

export function endApproval() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (unwatch) unwatch();
  unwatch = null;
  if (!live) return;
  live = null;
  publish();
}

function grantOf(cap) {
  const g = live ? live.grants[cap] : null;
  return g && Date.now() < g.until ? g : null;
}

// Does it lift the refusal of `cap` right now? The time is asked as well as the
// timer, which a sleeping tablet runs late.
export function approvalCovers(cap) {
  return !!grantOf(cap);
}

// The write over the approver's connection while `cap` is covered, else null: for
// a right the rules check.
export function approvalVia(cap) {
  const g = grantOf(cap);
  return g ? g.via : null;
}

// In force with its action still to come, so worth saying on screen.
export function approvalLive() {
  return !!live && !live.spent && live.lacks.every(approvalCovers);
}

// The person's write has been dispatched: this was the action. Cheap with no
// approval in force, which is nearly always, so every non-silent write calls it.
export function spendApproval() {
  if (!live || live.spent) return;
  const was = live;
  was.spent = true;
  lately = { caps: Object.keys(was.grants), at: performance.now() };
  queueMicrotask(function () { if (live === was) endApproval(); });
}

// Was an approval of `cap` spent within a double tap of now? The tap that spends
// one usually closes what it was pressed on, and an `Overlay` takes taps until its
// exit is over, so the second tap of a double tap would put the question back on
// screen for what has just been done. It is the same press: App neither asks nor
// says anything. The arm guard's half second, on its clock, which no change of the
// device's time can move.
export function justSpent(cap) {
  return !!lately && lately.caps.indexOf(cap) >= 0 && performance.now() - lately.at < ARM_GUARD_MS;
}

// The modals open now, after every change of them (App).
export function noteSurfaces(ids) {
  if (!live) return;
  const r = trackSurface(live.track, ids);
  if (r.over) { endApproval(); return; }
  if (r.track !== live.track) { live.track = r.track; publish(); }
}

// For `useSyncExternalStore`: null, or {text, opened}.
export function approvalState() { return shown; }
export function subscribeApproval(fn) {
  listeners.add(fn);
  return function () { listeners.delete(fn); };
}
