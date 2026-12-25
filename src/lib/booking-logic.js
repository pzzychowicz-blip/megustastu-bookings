// src/lib/booking-logic.js
// Pure booking-management logic — table assignment, optimization, kitchen-load
// checks, seated-shift, displacement protection. No React, no DOM, no Firebase.
// Fully testable in isolation.
//
// Phase A extraction (v15-refactor): moved verbatim from App v.14.1 dev.jsx
// lines 90–176 (helpers + finders + trial fits) and 195–400 (kitchen, optimise,
// applyOpt, optimizer-OFF helpers). No semantic changes.
//
// Phase C1 additions: helper consolidation. Five new exports moved here from
// component files / App.jsx — `nowTime`, `statusOrder`, `pct`, `liveBarDur`,
// `comboCapBest`. Each preserves its original semantics exactly. See the
// "Phase C1 helpers" section near the bottom of the file.
//
// Internal helpers (prefixed `_`) are not exported; everything else is.

import {
  ALL_TABLES,
  VALID_COMBOS,
  CLUSTERS,
  OPEN,
  GRID_CLOSE,
  KITCHEN_TABLE_LIMIT,
  hoursFor,
  ZONE_OF,
  PRIORITIES,
  PICK_RULES,
  TURN_BUFFER
} from "./constants.js"; // WA sandbox: explicit ".js" — Node ESM chain, see customers.js
import { todayStr, nowOn, nowMinutes } from "./day.js"; // WA sandbox: same ESM chain — see above
// v18.3.2: the phone rule's two halves, for `phoneForSave`. `phone-countries.js`
// imports nothing, so this edge cannot close a cycle; ".js" for the ESM chain.
import { withTypedCode, phoneHasCode } from "./phone-countries.js";
// v18.3.4: a booking's fields are one table, `BOOKING_FIELDS` (booking-fields.js).
// What it derives, and the helpers it needed, are re-exported from here so that no
// import site moved. That file imports only leaves (the voucher normaliser
// `sanitize` shares with every redemption lookup went with it), so this edge
// cannot close a cycle; keep it that way. ".js" for the Node ESM chain — this
// file is reachable from the serverless functions (api/* → whatsapp.js →
// customers.js → here), and Node does not add the extension the way Vite does.
import { UNDO_FIELDS, sanitize, diffBooking, getDur, genId, isReadableTime, enteredPhone, isNoShow } from "./booking-fields.js";
// v18.5.0: the one money shape ("20 €"), for the day's deposits line.
// `vouchers.js` imports only `day.js`, so this edge cannot close a cycle.
import { money } from "./vouchers.js";
export { sanitize, diffBooking, getDur, genId, isReadableTime, enteredPhone };

// ── Primitive helpers ─────────────────────────────────────────────────────────
// v16.1.0: running-late state for a booking. Returns null | "warn" | "noshow".
// Only a CONFIRMED booking on TODAY whose start time is ≥ warn/no-show minutes
// in the past qualifies (seated/completed/cancelled never flag). cfg =
// {lateEnabled, lateWarnMin, lateNoShowMin} from settings/bookingDefaults.
// NOTE (v16.1.1): no midnight-wraparound handling — `lateBy` assumes `nowMins`
// and the booking's start are on the same day. Safe today because bookings never
// START past midnight (the extend-window caps starts ≤ 23:30); if that ever
// changes, a booking near midnight compared against a post-rollover `nowMins`
// would compute a large negative `lateBy` (harmlessly → null here, but any future
// consumer of the raw minutes must account for it).
export function lateState(b,today,nowMins,cfg){
  if(!cfg||!cfg.lateEnabled) return null;
  // v17.0.0: PENDING flags late too (Patryk-confirmed "same as confirmed") —
  // an unconfirmed request past its time needs staff attention just the same.
  if(!b||(b.status!=="confirmed"&&b.status!=="pending")||b.date!==today) return null;
  var lateBy=lateMins(b,nowMins,today);
  if(lateBy>=cfg.lateNoShowMin) return "noshow";
  if(lateBy>=cfg.lateWarnMin) return "warn";
  return null;
}
// v16.1.1: minutes a booking is past its start time. Single source for the
// "N min late" arithmetic (was duplicated in the App banner + the ListView tag).
export function lateMins(b,nowMins,today){return nowOn(b.date,today,nowMins)-toMins(b.time);}
// v16.3.0: table-turn prediction. Which of TODAY'S SEATED bookings are about to
// free their table? Returns [{id, name, tables, inMin}] for seated bookings whose
// scheduled end (start + duration) is 0 < end−now ≤ windowMin (default 15),
// sorted soonest-first. OVERSTAYERS (end already passed) are excluded — the
// overlap-warning machinery covers them, and "free in ~N" would be a lie for an
// open-ended overstay. cfg-gated by the caller (freeSoonEnabled). Same
// v17.16.2 (CT-2B-02): the old note here claimed a no-midnight-wraparound
// assumption "same as lateState", and it was false in a way worth keeping.
// An end up to ~01:30 does stay same-side of the BOOKING's own midnight — and
// that says nothing about `nowMins`, which after midnight is measured from the
// NEXT day's. So a party seated 23:30-00:30 was never offered as freeing soon.
// `nowOn` puts both on the booking's ruler. The date filter is gone rather than
// replaced because this function is SELF-BOUNDING (0 < inMin <= win), so a stale
// seated booking falls out on its own — which is exactly why lateState, which is
// unbounded backwards, keeps its filter.
export function freeingSoon(bookings,today,nowMins,windowMin){
  var win=windowMin||15;
  var out=[];
  (bookings||[]).forEach(function(b){
    if(!b||b.status!=="seated") return;
    var end=toMins(b.time)+(b.duration||90);
    var inMin=end-nowOn(b.date,today,nowMins);
    if(inMin>0&&inMin<=win) out.push({id:b.id,name:b.name,tables:(b.tables||[]).slice(),inMin:inMin});
  });
  out.sort(function(a,b){return a.inMin-b.inMin;});
  return out;
}
// v17.12.0 (/code-review): what a booking SOUNDS like — the one source for every
// spoken label in the app.
//
// It shipped as three hand-written copies: ListView's card, TimelineView's block
// and PlanView's table, the first two byte-identical down to the
// `size === 1 ? " guest" : " guests"` branch and the `"no table assigned"`
// fallback. Adding a status, changing the pluralisation, or deciding a
// three-table booking should not read "5A and 5B and 6" meant three edits, and
// the app's own `STATUS_LABEL` note ("reuses the List card's vocabulary so the
// two cannot drift") is the standing argument against that.
//
// PlanView is the reason for the option rather than a second function: its
// subject is a TABLE, so it prefixes "Table 3, " and must not then repeat the
// table at the end — but the rest of the sentence is this one exactly. That is a
// parameter, not a different sentence; contrast `hourLabel`/`cutoffLabel` in
// `time-grid.js`, which looked like copies and were genuinely two functions.
//
// Callers append their own state clauses (a block adds double-booked /
// overstaying / running late) — those are properties of how a booking is being
// DRAWN, not of the booking.
// v18.2.0 (the design critique, C2): a party's size, as the screen says it —
// "1 guest", "4 guests". The ONE word for it. Twenty-one lines in fourteen
// files said "4 pax" (Find a booking, the waitlist, the draft card, the table
// pickers, the Day sheet…) beside the booking form's "Number of guests", the
// Settings tiers' "1–2 guests" and every spoken label's "2 guests", and the
// plural was typed out by hand ten more times. "Covers" stays the word for a day's TOTAL (the Summary,
// the Day sheet's head), which is what a restaurant means by it.
// Phase 54 (round 3's C-5): the number and the word are joined by a NO-BREAK
// space (U+00A0), formatDay's and money()'s reason — a line never ends on "4".
export function guestsLabel(n){
  return countLabel(n,"guest","guests");
}
// v18.2.0 phase 77 (round 3's loose end): any COUNT and its word, joined by the
// same no-break space, so no line ends on the number — "2 bookings", "20 min
// late", "3 visits" were typed at their own sites with a plain space. `many` is
// the plural; a unit that does not inflect ("min") passes only `one`. Screen
// text only: a history or activity entry is a stored record, and keeps the plain
// space it was written with.
export function countLabel(n,one,many){
  return n+"\u00a0"+(many===undefined||Number(n)===1?one:many);
}
export function describeBooking(b, opts){
  const o=opts||{};
  const out=[b.name, b.time, guestsLabel(b.size)];
  // `tables: false` drops the clause entirely rather than saying "no table
  // assigned" — on the floor plan the table is already the subject.
  if(o.tables!==false){
    const t=b.tables&&b.tables.length?b.tables:null;
    out.push(t?(t.length>1?"tables ":"table ")+joinList(t):"no table assigned");
  }
  out.push(b.status);
  return out.join(", ");
}
// v17.14.0: the extraction commit joined with `" and "`, which is right for two
// and wrong for three — "5A and 5B and 6". A mega-combo of three or four tables
// is an ordinary Settings → Layout configuration, so this is reachable, not
// theoretical. No serial comma, matching the app's copy elsewhere.
//
// The NOUN follows the count too. "table 5A, 5B and 6" is the same sentence
// still half-broken, and this function exists so there is exactly one place
// that decides what a booking sounds like.
function joinList(a){
  if(a.length<=1) return a.join("");
  if(a.length===2) return a[0]+" and "+a[1];
  return a.slice(0,-1).join(", ")+" and "+a[a.length-1];
}
// v17.6.0: how long a COMPLETED party actually stayed, in minutes — or null when
// that is not knowable. List renders the tag only when this is non-null.
//
// Why a stored field and not just `duration`: only a real seated→completed
// transition truncates `duration` to the actual span (v16.2.0). A booking taken
// straight confirmed→completed keeps its SCHEDULED duration, so printing that
// number would assert a stay that never happened. `stayedMin` is written by both
// completion paths in exactly that branch, so its presence IS the marker.
//
// The history fallback backfills bookings completed BEFORE v17.6.0, which have
// no stamp: if the trail records a seated transition then `duration` was already
// truncated and is the real span. Deliberately a loose /seated/i match — the two
// completion paths word their entries differently ("status → seated" from
// updateStatus, "edited: …status confirmed→seated" from the form), which is
// precisely why the live path uses a field instead of parsing this.
export function stayedMins(b){
  if(!b||b.status!=="completed") return null;
  var st=Number(b.stayedMin);
  if(Number.isFinite(st)&&st>0) return st;
  var hist=Array.isArray(b.history)?b.history:[];
  var seated=hist.some(function(h){return h&&typeof h.action==="string"&&/seated/i.test(h.action);});
  if(!seated) return null;
  var d=Number(b.duration);
  return Number.isFinite(d)&&d>0?d:null;
}
export function toMins(t){var p=t.split(":");return Number(p[0])*60+Number(p[1]);}
export function toTime(m){return String(Math.floor(m/60)%24).padStart(2,"0")+":"+String(m%60).padStart(2,"0");}
// v17.16.2: MOVED here from usePersistence.js, where it had been module-private
// since v15.1.0 — the one function in the repo that ever put "now" and a booking
// on a common axis, locked inside the one file no test could reach. It lives
// here because it needs the `hoursFor` LIVE BINDING, which day.js must not take
// (day.js imports nothing so constants.js may import it; see that file's header).
//
// Has `dateStr`'s closing moment already passed? A booking's closing moment is
// its OWN date's per-weekday close (may be 24/25, i.e. past midnight) in minutes
// since that date's midnight; `nowOn` puts now on the same ruler. Returns the
// close-in-minutes when it has passed, else null — including for a future date,
// whose projected `now` is negative and so can never reach a close of 6..25.
//
// This is now also the LIVENESS guard for the two functions that grow a seated
// booking (`liveBarDur`, `syncLiveDurations`). It replaced a `b.date === today`
// filter in both, and replacing it with nothing would have been a runaway: a
// booking left `seated` from three weeks ago has a real elapsed time of 30240
// minutes, which the old filter hid and a bare axis fix would have written to
// the database as its duration.
// v17.16.2: minutes a SEATED party has been at the table, on the booking's own
// axis, capped at that day's close.
//
// The cap is the bound that makes dropping the old `b.date === today` filter
// safe, and it is a CAP rather than a skip for a reason found by a test: skipping
// made the figure jump back to the stored duration the moment close passed, and
// made an existing test time-dependent (it fails after 22:00 and passes before).
// Capping matches auto-complete's own formula exactly, so the live number and
// the frozen one agree at the boundary instead of stepping. A booking left
// seated three weeks ago reads its own day's full service, once, and then stops
// — not 30240 minutes and rising.
// v17.16.2 (/code-review): is this seated booking still LIVE — i.e. may its
// duration grow? Today's, always (auto-complete owns it after close, and the cap
// below keeps the figure honest in the gap). Another day's, only while that day
// is still open, which is what a 24/25 close means and what the midnight fix
// exists for.
//
// Dropping `b.date === today` without this let `syncLiveDurations` rewrite
// HISTORICAL records: a booking left seated three weeks ago has a capped elapsed
// of 540 against a stored 90, so the next unrelated save emitted a patch child
// for it. The cap bounds the VALUE; it never authorised the WRITE. It also grew
// the atomic multi-path update, where one malformed historical booking can
// reject an otherwise valid save.
export function seatedIsLive(b,today,nowM){
  return b.date===today||pastCloseMins(b.date,today,nowM)===null;
}
export function seatedElapsed(b,today,nowM){
  var closeMins=hoursFor(b.date).close*60;
  return Math.min(nowOn(b.date,today,nowM),closeMins)-toMins(b.time);
}
export function pastCloseMins(dateStr,todayS,nowMins){
  var nm=nowOn(dateStr,todayS,nowMins);
  var closeMins=hoursFor(dateStr).close*60;
  return nm>=closeMins?closeMins:null;
}
// v17.16.12: can this booking still be SEATED, or would the app undo it?
// The close-time auto-complete (usePersistence) maps over EVERY booking, not
// just today's, so on a day whose close has passed a manual "seated" is flipped
// straight back to "completed" on the next 15s tick — measured on the iPhone at
// 0.1s frames: the block went green and was grey again 200ms later, with a
// "Tables re-optimised." banner on the way past. Every surface that OFFERS
// seated therefore asks this first (the quick-status popup, the List card's
// status buttons, the edit form's Status row, the S shortcut).
//
// It is deliberately `pastCloseMins(...) !== null` and not its own idea of what
// "past" means: the whole point is to be EXACTLY the auto-complete's condition.
// Two conditions that merely agree today are two conditions, and the one that
// drifts is the one nobody is looking at. Completed and cancelled stay offered
// on a past day — correcting yesterday's record is real, and seated is the only
// one the app takes back.
export function seatingClosed(dateStr,todayS,nowMins){
  return pastCloseMins(dateStr,todayS,nowMins)!==null;
}
// v18.3.3: why a walk-in cannot be seated now, or null. A walk-in is created
// SEATED on today, so it is the fifth door to the question above, and the one
// that did not ask it: after closing the walk-in was written, and the close-time
// auto-complete flipped it to completed on the next 15s tick with a 15-minute
// duration (`max(15, close − start)`), so a party sitting down read as a visit
// that had already ended. The closed-day sentence moved here from useWalkin so
// the two refusals are one function, asked by both of its doors.
export function walkinRefusal(dateStr,todayS,nowMins){
  if(hoursFor(dateStr).closed) return "Closed today — walk-ins can't be added. Open today in Settings → Opening hours if this is wrong.";
  if(seatingClosed(dateStr,todayS,nowMins)) return "It's past closing — walk-ins can't be seated now.";
  return null;
}
// v18.2.0 phase 67: where a day's bookings START — the earliest start of the
// day's bookings that are not cancelled (completed count: they happened), or
// Infinity for an empty day. The Timeline opens a non-today day scrolled to it
// and the Plan's scrubber opens on it, so the two cannot disagree about where
// a day begins.
export function firstStartOf(bookings,date){
  return (bookings||[]).reduce(function(m,b){return b&&b.date===date&&b.status!=="cancelled"?Math.min(m,toMins(b.time)):m;},Infinity);
}
// v18.2.0: the ONE status a List card offers as a button — the next step in a
// visit. Everything else moved behind the card's ⋯ (the quick-status card):
// six equal-weight buttons on every card fitted four bookings to a tablet
// screen and gave "Delete" the same weight as "Seated". Pending → Confirmed
// (its only forward status); Confirmed → Seated, or → Completed once the day's
// close has passed (`seatingClosed`: the close-time auto-complete would take a
// manual seat straight back); Seated → Completed; a finished visit has no next
// step. Same gates as every other status surface, so it cannot offer what the
// popup, the form or the S key would refuse.
export function nextStatusOf(b,todayS,nowMins){
  if(!b) return null;
  if(b.status==="pending") return "confirmed";
  if(b.status==="confirmed") return seatingClosed(b.date,todayS,nowMins)?"completed":"seated";
  if(b.status==="seated") return "completed";
  return null;
}
// v18.19.0: may this booking be booked again? A party that has sat down or
// finished — the visit happened, so its guest, size and plan are worth copying
// into a new booking (`againDraft`). The ONE answer for every door to Book
// again: the form's button and its B, the quick-status card, the List card's
// slot and B on a selection, B on a focused Timeline block and Find a booking.
// Before v18.19.0 the form and its shortcut each wrote the condition out.
export function bookAgainOffered(b){
  return !!b&&(b.status==="seated"||b.status==="completed");
}
export function overlaps(s1,e1,s2,e2){return s1<e2&&e1>s2;}
// ── Turnaround buffer (v17.6.0) ───────────────────────────────────────────────
// The separation between bookings (Settings → General; off by default, so
// TURN_BUFFER is 0 and everything below is a no-op). The rule is: pad every
// END — both a stored slot's `e` and the candidate query window's `e` — and
// NEVER a start.
//
// Why both ends and no starts: padding only the stored slots would stop a new
// booking starting right after an existing one, but would still let it END
// exactly when the next one starts. Padding both ends closes that direction
// too, and because only ends move, the gap between any pair is exactly
// TURN_BUFFER — never twice it.
//
// Scope is PLACEMENT ONLY: findFreeSlot/trialFits/optimise/findTimes and the
// UI busy-sets route through these. verifyClean/findConflicts deliberately do
// NOT, so switching the setting on can never flag or reshuffle a day that is
// already booked back-to-back. checkInefficent does since v19.0.1 (it asks what
// the optimiser sees), which can only take a suggestion away, never add one.
// getBlockSlots is untouched.
export function padEnd(e){return e+TURN_BUFFER;}
// Buffered occupancy end of a booking — the drop-in for `toMins(b.time)+(b.duration||90)`
// at every slot-building site.
export function bookEnd(b){return toMins(b.time)+((b&&b.duration)||90)+TURN_BUFFER;}

// ── Booking sanitisation / diffing ────────────────────────────────────────────
// v18.3.4: `sanitize`, `diffBooking` and the field set undo compares are derived
// from one table, `BOOKING_FIELDS` in booking-fields.js, and re-exported at the
// top of this file; `isReadableTime`, `genId`, `enteredPhone` and `getDur` moved
// with them. Each field's history (why a read normalises it the way it does) is
// on its row there.
export function histEntry(action,user){return {at:new Date().toISOString(),by:user||"staff",action:action};}
// The lines of one history that another has not got. Here with what an Undo writes on a
// booking it brings back, because the activity log asks both (v19.3.0) and importing
// `delete-undo.js` there took 41 kB out of the startup file into a second one.
export function linesBeside(list,other){
  return (list||[]).filter(function(h){return !(other||[]).some(function(o){return o&&h&&o.at===h.at&&o.by===h.by&&o.action===h.action;});});
}
export const BROUGHT_BACK="deletion undone";
// ── v18.0.0 session 8 (C8): what the save toast is allowed to claim ─────────
// "Tables re-optimised." was chosen from `optimizerActiveFor(viewDate, …)` —
// the state of the TOGGLE on the day you happen to be looking at — rather than
// from what the action did. A seat passes `autoOptimizerState: false` into
// `bookingsAfterAction` precisely so that nobody else moves when a party sits
// down, so on any day with the optimiser on, seating a booking announced a
// reshuffle that had been explicitly suppressed.
//
// An action that suppressed the optimiser says `"saved"`; everything else keeps
// the old derivation. A toast is presentation, but the sentence it prints is a
// factual claim about what the app just did, and that part is testable.
// v18.14.0 (correction 14): `"unmoved"`, a Reshuffle that found nothing to move.
// It said "Booking saved." with the Optimiser off and "Tables re-optimised." with
// it on, and neither had happened.
// v18.17.0 (I): whether a write moved anybody besides the parties it acted on,
// which is what "Tables re-optimised." claims. With a fresh pass on every save
// that was nearly always so; a save that keeps the day (`applyOptKeep`) usually
// moves nobody else, so each caller asks this and passes `"saved"` when not.
export function movedOthers(before,after,exceptIds){
  var was={};
  (before||[]).forEach(function(b){if(b) was[b.id]=_tableKey(b.tables);});
  return (after||[]).some(function(b){return !!b&&(exceptIds||[]).indexOf(b.id)<0&&Object.prototype.hasOwnProperty.call(was,b.id)&&was[b.id]!==_tableKey(b.tables);});
}
export function savedToast(kind,optimiserActive){
  if(kind==="saved") return "Booking saved.";
  if(kind==="unmoved") return "No tables needed moving.";
  return optimiserActive?"Tables re-optimised.":"Booking saved.";
}
// ── v18.0.0 session 8 (R6): does this save change what the KITCHEN sees? ────
// "Kitchen may be busy" counts the STARTS in a slot — how many parties the pass
// has to cook for at once. `save()` raised it on any save whose slot was busy,
// including one that changed nothing the kitchen could possibly care about.
// Measured live 2026-09-11: editing only the NOTES of a booking in a busy slot
// raised the confirm, so the person correcting a typo was asked to approve a
// kitchen load their edit did not add to — and the dialog they must dismiss is
// the same one that means something real on the save after it.
//
// What the kitchen sees is a start: when, for how many, for how long. A new
// booking is a new start; so is a booking coming back from cancelled or
// completed, which is a start the count had stopped including. A seat, a phone,
// a note, a deposit, a voucher and a table move are not.
export function kitchenRelevant(orig,f,size){
  if(!orig) return true;
  if(f.date!==orig.date||f.time!==orig.time) return true;
  if(size!==orig.size) return true;
  var formDur=f.customDur||getDur(size);
  var origDur=orig.originalDuration||orig.duration||90;
  if(formDur!==origDur) return true;
  var wasOff=orig.status==="cancelled"||orig.status==="completed";
  var backOn=f.status!=="cancelled"&&f.status!=="completed";
  return wasOff&&backOn;
}
// ── v18.3.2: the phone rule, for every door that stores a TYPED number ──────
// ROADMAP #13's small half (v18.2.0's /code-review). `doSave` and
// `addFormToWaitlist` each ran `withTypedCode` and then refused a number with no
// code in the same words: two copies of one rule. A code typed without its plus
// becomes the code (a save by Enter never blurs the number box, so the field's
// own detection may not have run); a number that still names no country is
// refused, because the same guest with and without "+34" is two customers
// (`normalizePhone`). `untouched` is an edit that leaves the stored number as it
// was, which is neither rewritten nor refused (v18.2.0 phase 19's exemption).
// "No phone at all" is `enteredPhone`'s answer, so it is never refused.
export const NO_CODE_REFUSAL="Choose the country code for this phone number.";
export function phoneForSave(phone,pinned,prefix,untouched){
  const out=untouched?phone:withTypedCode(phone,pinned);
  const ph=enteredPhone(out,prefix);
  return {phone:out,refusal:(!untouched&&ph&&!phoneHasCode(ph))?NO_CODE_REFUSAL:null};
}
// v17.16.13: the keyed-object arm walks ENTRIES, not values, so each row can be
// told the key it was stored under. `.map(sanitize)` was also passing the array
// INDEX as sanitize's second argument all along — harmless while sanitize took
// one parameter, and a live hazard the moment it took two, so both arms name
// their argument explicitly rather than relying on arity. The legacy ARRAY arm
// deliberately passes no key: an integer index is a position, not an identity
// (the v17.16.4 lesson — a stale index resolves to a DIFFERENT row), and that
// node is converted by the v15.5.0 migration on first load anyway.
export function sanitizeAll(arr){
  if(!arr) return [];
  if(!Array.isArray(arr)) return Object.entries(arr).map(function(e){return sanitize(e[1],e[0]);}).filter(Boolean);
  return arr.map(function(b){return sanitize(b);}).filter(Boolean);
}

// ── Table-block identity (v17.15.3) ───────────────────────────────────────────
// A block gets a real `id` the way a booking does (`sanitize` above reads
// `b.id||genId()`), because until v17.15.3 it had none and `removeBlock` matched
// on the field set instead — tableId+date+allDay+from+to. Nothing dedupes
// blocks, so blocking one table for one range TWICE produced two entries
// agreeing on every one of those fields, and unblocking either DROPPED BOTH.
// v17.15.2 worked around the visible half (a duplicate-occurrence ordinal, so at
// least each row on screen targeted the right block) and recorded the data half
// as still broken; this is that half.
//
// Minted at READ time, and deliberately NOT written back by a migration pass.
// `saveBlocks` writes the WHOLE array, so the first add or remove after this
// ships persists every id in it — the node self-heals, which is why there is no
// connected gate and no migratedRef here. The only cost is that a node never
// written since the upgrade re-mints on each snapshot, and `tableBlocks`
// snapshots only fire when blocks change, i.e. on the very write that ends it.
//
// A MINT, NOT A WHITELIST — do not "finish" this by copying `sanitize`'s shape
// above. `reason` is read by DaySheet and written by nothing, and `allDay` is
// likewise read-only legacy; a whitelist would silently drop `reason` from any
// block in PROD that carries one. Unknown fields pass through untouched.
//
// Returns the SAME object when an id is already present, so a settled node keeps
// its per-block references across snapshots.
export function sanitizeBlock(bl,legacyId){
  if(!bl||typeof bl!=="object") return null;
  // /code-review: the mint goes in the SOURCE, not the target. As
  // `Object.assign({id:genId()},bl)` it was silently discarded whenever `bl`
  // carried a falsy-but-PRESENT id — "" / 0 / null / an explicit undefined all
  // overwrote it, so the branch that exists to mint an id handed back the
  // unusable one it had just rejected. Unreachable from any current writer
  // (addBlock routes through here, and RTDB cannot store null), but the failure
  // it would produce is this version's own bug back again: two blocks sharing a
  // falsy id make removeBlock's `bl.id !== block.id` drop BOTH, and BlockModal
  // and DaySheet key their rows on it.
  return bl.id?bl:Object.assign({},bl,{id:legacyId||genId()});
}
// v17.16.4 (CT-2B-06): the DETERMINISTIC seed `sanitizeBlocks` hands the mint
// for a block read out of a legacy, id-less node.
//
// The defect a random mint produced: `genId()` answers "what read was this",
// not "which block is this", so two reads of the SAME unchanged node disagreed
// about every id in it. `removeBlock` filters on `bl.id!==block.id`, and
// `BlockModal` holds the block object it was handed when it opened — so a
// resync landing between opening the list and tapping Unblock left the modal
// naming an id that no longer existed anywhere, and the removal silently did
// nothing. Fails safe (a no-op, never the wrong block) and self-limiting (the
// first successful `saveBlocks` persists ids and the node stops being legacy)
// — which is why it is a P3 and not a fix to the identity itself.
//
// Deriving from CONTENT rather than from array position is the load-bearing
// choice, and it is about what happens when the node is NOT frozen. An index
// seed is stable only while nothing is inserted or removed; if a stale index
// ever did resolve, it would resolve to a DIFFERENT block, turning a harmless
// no-op into unblocking the wrong table. A content key cannot: it either finds
// the same block or finds none.
//
// The `n` ordinal is what keeps two IDENTICAL blocks distinguishable, which is
// the whole point of v17.15.3's ids and is pinned in the tests. It is the
// v17.15.2 ordinal in a much narrower role — there it WAS the identity of every
// block, here it only seeds the mint for a block that has no stored identity —
// and the case it used to get wrong is now benign: when two blocks agree on
// every field, "the wrong one" and "the right one" are the same block.
//
// The separator is an ASCII control character for `undoKey`'s reason — `reason`
// is free staff-entered text — written as the escape and never the raw byte,
// which is invisible in every editor, grep and diff.
//
// /code-review: the invariant `removeBlock` actually depends on is that every id
// in ONE `sanitizeBlocks` result is distinct, and a content hash alone does not
// give it. `hash36` is 32-bit, so two blocks with DIFFERENT content can share a
// hash — constructed, not argued: two `reason` strings on the same table and
// window both hash to `dqduwy`, and since the ordinal counts identical CONTENT
// keys each got ordinal 1, i.e. one id for two different blocks. That is
// precisely the v17.15.3 defect this file exists to prevent, reintroduced by its
// own fix. The first draft also claimed the `bl_` shape "can never collide with
// a real minted id" on the grounds that `genId()` contains no "_" — true of
// `genId()` ids and FALSE of a previously-minted `bl_…_n` that has since been
// persisted by `saveBlocks`. Both paths close the same way: the ordinal is now
// "first one not already taken", against a set seeded with the ids the node
// already stores. Identical siblings still get _1, _2 — the common case is
// unchanged — and determinism is untouched, since the scan is left-to-right
// over a stable array.
const BLOCK_KEY_FIELDS=["tableId","date","allDay","from","to","reason"];
function blockContentKey(bl){
  return BLOCK_KEY_FIELDS.map(function(k){return String(bl[k]===undefined?"":bl[k]);}).join("\u001f");
}
function hash36(s){
  var h=2166136261;
  for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}
  return (h>>>0).toString(36);
}
// RTDB hands back an array only for sequential integer keys, an object otherwise
// (and null for an absent node) — both read sites passed through the same
// three-way shrug, so it lives here once.
export function sanitizeBlocks(val){
  if(!val) return [];
  var arr=Array.isArray(val)?val:Object.values(val);
  // v17.16.4: `.map(sanitizeBlock)` is deliberately no longer point-free — the
  // seed needs the whole array, and passing map's (value,index,array) straight
  // through would have made `index` the legacyId.
  //
  // `used` is seeded with the ids the node ALREADY stores, then every minted id
  // is added to it, so the result cannot contain a duplicate by either route —
  // a 32-bit hash collision between two different blocks, or a mint landing on
  // a real stored id. See the note above `blockContentKey` for why that is the
  // invariant rather than the hash. `Object.create(null)` because a stored id is
  // data and "__proto__" must be an ordinary key here.
  var used=Object.create(null);
  arr.forEach(function(bl){if(bl&&typeof bl==="object"&&bl.id) used[bl.id]=true;});
  return arr.map(function(bl){
    if(!bl||typeof bl!=="object"||bl.id) return sanitizeBlock(bl);
    var base="bl_"+hash36(blockContentKey(bl));
    var n=1;
    while(used[base+"_"+n]) n++;
    used[base+"_"+n]=true;
    return sanitizeBlock(bl,base+"_"+n);
  }).filter(Boolean);
}

// ── Table classification ──────────────────────────────────────────────────────
// v15.0.0: indoor classification is data-driven via the layout config's zones
// (ZONE_OF), not the legacy id.startsWith("i") convention — so a re-zoned or
// arbitrarily-named table is classified correctly. Falls back to the "i" prefix
// only if the id is somehow absent from the map (defensive).
export function isIn(id){return ZONE_OF[id]?ZONE_OF[id]==="indoor":String(id).startsWith("i");}
export function isAllIn(ids){return ids.every(isIn);}
export function isAllOut(ids){return ids.every(function(id){return !isIn(id);});}
// v15.0.0 Phase 5 / v15.9.0: a "mixed-large" combo spans both zones. When the
// priorities config names required tables (PRIORITIES.mixedRequire — MGT's seed:
// 1+2+9), a cross-zone set is allowed only when it includes ALL of them;
// otherwise any cross-zone set that is a DECLARED combo (in VALID_COMBOS) is allowed.
export function isMixedLarge(ids){
  if(!ids.some(isIn)||!ids.some(function(id){return !isIn(id);})) return false;
  var req=PRIORITIES.mixedRequire;
  if(req.length) return req.every(function(id){return ids.includes(id);});
  var k=ids.slice().sort().join("|");
  return VALID_COMBOS.some(function(c){return c.ids.slice().sort().join("|")===k;});
}
// v18.6.1: the pick rule a hand-picked set of tables breaks, or null. A rule
// (settings/layout.pickRules, live as PICK_RULES) names two tables that may be
// in one set only with every table of its `need`. A set that holds a whole
// DECLARED combo containing both is let through: the layout says those tables
// go together (1+2+9+10+13 seats 12 while 10+13 alone need 11 and 12), and the
// optimiser may place a party on exactly that set. It was four ids in the two
// pickers until v18.6.1, with no such exception, so they refused that set.
// `rules` and `combos` are arguments for the tests; the pickers pass neither.
export function pickBlockedBy(ids,rules,combos){
  var set=ids||[];
  var has=function(id){return set.indexOf(id)>=0;};
  var list=rules||PICK_RULES;
  var declared=combos||VALID_COMBOS;
  for(var i=0;i<list.length;i++){
    var r=list[i];
    if(!has(r.pair[0])||!has(r.pair[1])||r.need.every(has)) continue;
    var covered=declared.some(function(c){
      return c.ids.indexOf(r.pair[0])>=0&&c.ids.indexOf(r.pair[1])>=0&&c.ids.every(has);
    });
    if(!covered) return r;
  }
  return null;
}
// v18.6.1 (follow-up): what the two pickers ASK, and the sentence they show.
// pickRefusal(next) is for a table being added: the rule the new set breaks, as
// a sentence, or null. unpickRefusal(current, id) is for one being taken out,
// which the four ids never asked: 10+11+12+13 less 11 is 10+12+13, a set the
// rule forbids, and it saved. A set that ALREADY breaks a rule (stored that way,
// or made so by a layout edit) may be taken apart in any order, or the picker
// would hold the host in it.
export function pickRuleText(r){
  if(!r.need.length) return "Tables "+r.pair[0]+" and "+r.pair[1]+" cannot be picked together.";
  var need=r.need.length>1?r.need.slice(0,-1).join(", ")+" and "+r.need[r.need.length-1]:r.need[0];
  return "Tables "+r.pair[0]+" and "+r.pair[1]+" go together only with "+need+".";
}
export function pickRefusal(next,rules,combos){
  var r=pickBlockedBy(next,rules,combos);
  return r?pickRuleText(r):null;
}
export function unpickRefusal(current,id,rules,combos){
  var cur=current||[];
  if(pickBlockedBy(cur,rules,combos)) return null;
  return pickRefusal(cur.filter(function(x){return x!==id;}),rules,combos);
}
// v18.6.1 (the /code-review): one tap on a table in a hand picker, as a plan:
// {tables} (the selection after it) or {refuse} (a pick rule's sentence, the
// selection unchanged). The table picker and the walk-in form each held a copy,
// and both asked the rule of the set BEFORE the auto-prune: a party of 2 on
// table 10 tapping 13, which swaps 10 for 13, was refused for "10 and 13".
// The prune (once the selection seats `needed`, the oldest picks go until it
// no longer does, then the new table is added) comes first; the rule is asked
// of what would actually be selected. Whether a table may be tapped at all
// (busy, seated, swap mode) stays with each picker: it is asked before this.
export function togglePick(sel,id,needed,rules,combos){
  var cur=sel||[];
  if(cur.indexOf(id)>=0){
    var out=unpickRefusal(cur,id,rules,combos);
    return out?{refuse:out}:{tables:cur.filter(function(x){return x!==id;})};
  }
  var next=cur.concat([id]);
  if(cur.length>0&&comboCapBest(cur)>=needed){
    var trimmed=cur.slice();
    while(trimmed.length>0&&comboCapBest(trimmed)>=needed) trimmed=trimmed.slice(1);
    next=trimmed.concat([id]);
  }
  var no=pickRefusal(next,rules,combos);
  return no?{refuse:no}:{tables:next};
}
export function comboOk(ids,pref){var mixed=!isAllIn(ids)&&!isAllOut(ids);if(mixed&&pref!=="auto") return false;if(mixed&&!isMixedLarge(ids)) return false;if(pref==="indoor") return isAllIn(ids);if(pref==="outdoor") return isAllOut(ids);return true;}
export function comboCap(ids){var k=ids.slice().sort().join("|");var c=VALID_COMBOS.find(function(x){return x.ids.slice().sort().join("|")===k;});return c?c.cap:ids.reduce(function(a,id){var t=ALL_TABLES.find(function(x){return x.id===id;});return a+(t?t.capacity:0);},0);}
export function isLocked(b){return b&&(b._locked===true||b.status==="seated");}
export function isActive(b){return b.status!=="cancelled"&&b.status!=="completed";}
// v18.17.0 (A): who the Unlock action is offered for. A lock somebody put on a
// booking that has not sat down: a drag, an Assign. Never a seated party (a
// walk-in is seated from its first write), whose table is a fact, and never a
// finished booking, whose tables are a record. `_locked === true`, not
// `isLocked`: a seated booking is "locked" by its status, with no flag to clear.
export function unlockOffered(b){
  return !!b&&b._locked===true&&(b.status==="confirmed"||b.status==="pending");
}

// ── Slot/busy/assignment checks ───────────────────────────────────────────────
// v17.16.6 (/code-review) — the malformed-block predicate, EXPORTED because it
// has two consumers and the first version guarded only one.
//
// `getBlockSlots` was given the guard and `TimelineView`'s `BlockBar` was not:
// it filters `dayBlocks` by date alone and then calls `toMins(bl.from)` itself,
// so an unreadable block still threw — during RENDER, where the error boundary
// unmounts the whole tree. The placement path was safe and the day was still
// unusable, which is the failure the fix was written to remove, relocated to a
// worse place. Two consumers of one rule, kept in step by nothing: the shape
// this repo has now hit with the settings-tab list, the modal-visibility lists
// and the four dismissal Sets.
//
// **Only the consumers that COMPUTE with `from`/`to` filter on this.** `DaySheet`
// and `BlockModal` merely print the two strings, so a malformed block renders as
// nonsense text and cannot crash — and `BlockModal` is where somebody goes to
// REMOVE it, so hiding it there would take away the only repair. "An unreadable
// block is not a block" is a statement about scheduling, not about visibility.
//
// `!bl` is included so the predicate is usable at both sites: `TimelineView`'s
// own filter dereferences `bl.date` too, and a null element there threw exactly
// as `getBlockSlots` did.
export function isReadableBlock(bl){
  if(!bl) return false;
  return bl.allDay?true:(isReadableTime(bl.from)&&isReadableTime(bl.to));
}
export function getBlockSlots(blocks,date){
  // v15.0.0: an all-day block spans the BLOCK'S date's hours, not the active
  // view-day's — hoursFor(date) keeps it correct when date ≠ viewDate.
  var h=hoursFor(date);
  // v17.16.6 — the `getBlockSlots` sibling of CT-2A-03. v17.16.5 made `sanitize`
  // guarantee that a booking's `time` is something `toMins` can read; a table
  // BLOCK's `from`/`to` reach the same `toMins` two lines below and had no such
  // guard, so a stored `from: 2000` throws `t.split is not a function` in the
  // placement path exactly as a booking used to. Reachability is identical to
  // the booking case — `tableBlocks` carries no per-field `.validate`, so any
  // non-app writer can put one there — and v17.16.0's error boundary contains
  // that crash without making the day usable.
  //
  // **The guard is HERE and not in `sanitizeBlock`, which is the whole decision.**
  // That function is a MINT, not a whitelist (its header says so, and says not
  // to "finish" it by copying `sanitize`'s shape): it exists to give a block an
  // identity, and `reason` survives only because nothing there drops unknown
  // fields. Defaulting an unreadable `from` there would hand the block a time
  // window nobody entered and then persist it on the next `saveBlocks`, which is
  // stored data silently rewritten. An unreadable block is not a block, so the
  // consumer skips it.
  //
  // The cost, stated rather than hidden: the table is silently UNDER-blocked —
  // it will be offered to the optimiser and to walk-ins for minutes somebody
  // meant to protect. That is strictly better than the day being unusable, and
  // it is the direction that leaves the stored record alone for whoever comes to
  // repair it. An `allDay` block never reads `from`/`to` and is unaffected.
  return blocks.filter(function(bl){
    return isReadableBlock(bl)&&bl.date===date;
  }).map(function(bl){
    var s=bl.allDay?h.open*60:toMins(bl.from);
    var e=bl.allDay?h.gridClose*60:toMins(bl.to);
    return {tables:[bl.tableId],s:s,e:e};
  });
}
export function getBusy(slots,s,e){var busy=new Set();slots.forEach(function(sl){if(!overlaps(s,e,sl.s,sl.e)) return;sl.tables.forEach(function(id){busy.add(id);});});return busy;}
// v15.1.1: occupancy end-minute of booking `b` for availability checks, given
// the real current minute `nowM`. A still-`seated` guest physically holds the
// table THROUGH now even once their live end has reached the present minute
// (overstay): syncLiveDurations sets a seated overstayer's end to exactly `now`,
// and getBusy's half-open overlap (s1<e2) then reads the slot as FREE for a
// walk-in starting at that same minute. For an overstaying seated booking
// (e<=nowM) we extend the end to nowM+1 so a query at `now` reads busy.
// Deliberately keyed on `nowM`, NOT the query window: a FUTURE query (a walk-in
// time set past now) must still see the table free — the guest is expected to
// have left by then. Non-overstaying seated bookings (e>nowM) and any non-seated
// booking are returned unchanged (a no-show `confirmed` past its time stays free).
// v17.6.0: the scheduled end is buffered (bookEnd) — this feeds availability
// checks, which is exactly the placement scope. The overstay branch returns
// nowM+1+buffer for the same reason: the party is still at the table, so the
// turnaround has not started yet.
// v17.16.2 (CT-2B-02): `nowM` arrives on TODAY's axis and every value it is
// compared with here is on `b.date`'s, so after midnight the overstay branch
// could not fire — a party seated 23:30 still at the table at 00:30 had
// `e`(1470) > `nowM`(30), the slot read FREE, and canAssign offered their table
// to a walk-in. `nowOn` is the whole fix; the returned minute stays on b.date's
// axis, which is what the callers' `s`/`e` are built from.
export function occupancyEnd(b,nowM,today){
  var e=bookEnd(b);
  var nm=nowOn(b.date,today,nowM);
  if(b.status==="seated"&&e<=nm) return padEnd(nm+1);
  return e;
}
export function canAssign(ids,slots,s,e){
  var busy=getBusy(slots,s,e);
  if(ids.some(function(id){return busy.has(id);})) return false;
  if(ids.length<2) return true;
  var mc={};ids.forEach(function(id){var cl=CLUSTERS[id];if(!cl||cl.length<2) return;var k=cl.slice().sort().join("|");if(!mc[k]) mc[k]=0;mc[k]++;});
  for(var i=0;i<slots.length;i++){var sl=slots[i];if(!overlaps(s,e,sl.s,sl.e)||sl.tables.length<2) continue;var tc={};sl.tables.forEach(function(id){var cl=CLUSTERS[id];if(!cl||cl.length<2) return;var k=cl.slice().sort().join("|");if(!tc[k]) tc[k]=0;tc[k]++;});var ks=Object.keys(mc);for(var j=0;j<ks.length;j++){if(mc[ks[j]]>=2&&tc[ks[j]]&&tc[ks[j]]>=2) return false;}}
  return true;
}

// ── Combo prioritisation (internal) ───────────────────────────────────────────
// v15.9.0: _indoorPri + _comboPri are DATA-DRIVEN via PRIORITIES (settings/layout
// .priorities) — MGT's hand-tuned literals became DEFAULT_LAYOUT's seed values
// (byte-identical output, proven by the v15.9.0 regression script). With an empty
// config both return 0 (no preference) — the optimizer then ranks combos purely by
// _comboLoc (zone grouping, layout-agnostic) + capacity/length. _comboLoc stays on.
// _indoorPri: ranked anchor tables inside cross-zone combos; the earliest-ranked
// anchor present wins, boost = anchors.length - index (MGT seed: 13→2, 10→1).
function _indoorPri(c){var an=PRIORITIES.anchors;for(var i=0;i<an.length;i++){if(c.ids.indexOf(an[i])>=0) return an.length-i;}return 0;}
function _comboLoc(c){if(isAllOut(c.ids)) return 0;if(isAllIn(c.ids)) return 1;return 2;}
// _comboPri: first comboRule matching (key, size band) wins — avoid → +100 (last
// resort), else -weight (more negative sorts earlier). No match → 0.
function _comboPri(c,size){var k=c.ids.slice().sort().join("|");var rules=PRIORITIES.comboRules;for(var i=0;i<rules.length;i++){var r=rules[i];if(r.key===k&&size>=r.min&&size<=r.max) return r.avoid?100:-r.weight;}return 0;}

// v17.0.0 correction rounds 4–5: the drag&drop candidate ranking. Every combo
// containing `tableId` that seats `size`, ranked for a MANUAL drop — NOT the
// optimizer's global order (round 4 used that and produced a bloated combo).
// The user pointed at a table, so:
//   1. FEWEST tables first — "don't assign more tables than necessary" (the
//      reported bug: an 8-top on 7 took a 5-table combo);
//   2. then the coded PREFERENCE rules (PRIORITIES.comboRules — editable in
//      Settings → Layout → Table priorities), so within one footprint the
//      preferred attach wins (e.g. 1+2+9+13/10 over +11/+12). The rule match
//      is BAND-AGNOSTIC here (key only, size ignored) — a drop honors the
//      preference regardless of the rule's optimizer size-band, per Patryk;
//   3. then least capacity (fewest wasted seats), then id for determinism.
// The zone/location tiebreak is deliberately dropped: the human already chose
// the location by dropping. Availability filtering (blocked/seated members)
// stays the caller's job. Respecting Settings edits falls out for free — the
// weights/avoid flags come live from PRIORITIES.
function _comboPriKey(c){
  // v17.0.0 review fix: pick the STRONGEST-preference matching rule (lowest
  // value — most negative sorts earliest), not the first in array order, so
  // two rules sharing a key can't make drag ranking depend on rule ordering.
  var k=c.ids.slice().sort().join("|");var rules=PRIORITIES.comboRules;var best=0,found=false;
  for(var i=0;i<rules.length;i++){if(rules[i].key===k){var v=rules[i].avoid?100:-rules[i].weight;if(!found||v<best){best=v;found=true;}}}
  return found?best:0;
}
// /code-review #2: does ANY declared combo containing tableId seat `size`,
// ignoring the drag-only filters below? Lets a refusal tell "this party can
// never sit here" apart from "the drag rules won't join that many tables —
// Manual assign will".
export function comboExistsFor(tableId,size){
  return VALID_COMBOS.some(function(c){return c.ids.includes(tableId)&&c.cap>=size;});
}
export function rankCombosContaining(tableId,size){
  // v17.0.0 round 9 (Patryk): two hard EXCLUSIONS for a manual drop — the
  // recurring "more tables than necessary" bug (a 4-top dropped on standalone
  // i1 took a whole cross-room mega, because every combo containing i1 IS one
  // and fewest-tables can't help).
  //   1. avoid-flagged combos are excluded, not just sorted last (sorted-last
  //      is meaningless when the avoided combo is the only candidate).
  //      _comboPriKey===100 ⟺ every rule matching the key is avoid (a
  //      coexisting preference rule wins the min and un-hides it — deliberate).
  //   2. DRAG_MAX_WASTE: a drop may conscript at most 4 unused seats
  //      (cap − size ≤ 4, Patryk-picked). 4-on-i1 → refuses (best mega wastes
  //      7); 8-on-7 → still 1A+1B+7+i4 (wastes 3, the round-5 contract).
  // Bigger joins stay reachable via Manual assign — the explicit override.
  var DRAG_MAX_WASTE=4;
  return VALID_COMBOS.filter(function(c){return c.ids.includes(tableId)&&c.cap>=size&&c.cap-size<=DRAG_MAX_WASTE&&_comboPriKey(c)!==100;})
    .sort(function(a,b){
      if(a.ids.length!==b.ids.length) return a.ids.length-b.ids.length;
      var pa=_comboPriKey(a),pb=_comboPriKey(b);if(pa!==pb) return pa-pb;
      if(a.cap!==b.cap) return a.cap-b.cap;
      return a.ids.join("|")<b.ids.join("|")?-1:1;
    });
}
// v18.18.0 (Patryk): the fewest tables INSIDE `set` that seat `size` — one table
// that does, else a declared combo all of whose tables are in the set — for a
// drag's swap (lib/drop-plan.js, `swapOf`). A swap traded the two parties' whole
// sets, so a party of 1 dropped on row 1 next to a party of 4 on 1+2 took both
// tables, and nothing ever gave one back: the dragged party is locked, and the
// swap runs no optimiser pass.
//   Ties: the most tables in `prefer` (the row the party was dropped on), then the
// fewest seats, then the drop's own combo preference (`_comboPriKey`), then the
// layout's table order, so two devices trim alike. A set where nothing smaller
// seats the party comes back as it is, which is what the swap wrote before.
export function fewestWithin(set,size,prefer){
  const ids=(set||[]).slice(),want=prefer||[];
  if(ids.length<2) return ids;
  const order=function(id){const i=ALL_TABLES.findIndex(function(t){return t.id===id;});return i<0?ALL_TABLES.length:i;};
  const fits=ALL_TABLES.filter(function(t){return ids.includes(t.id)&&t.capacity>=size;}).map(function(t){return {ids:[t.id],cap:t.capacity,pri:0};})
    .concat(VALID_COMBOS.filter(function(c){return c.cap>=size&&c.ids.every(function(id){return ids.includes(id);});}).map(function(c){return {ids:c.ids.slice(),cap:c.cap,pri:_comboPriKey(c)};}));
  if(!fits.length) return ids;
  const inPrefer=function(f){return f.ids.filter(function(id){return want.includes(id);}).length;};
  const first=function(f){return Math.min.apply(null,f.ids.map(order));};
  fits.sort(function(a,b){
    if(a.ids.length!==b.ids.length) return a.ids.length-b.ids.length;
    if(inPrefer(a)!==inPrefer(b)) return inPrefer(b)-inPrefer(a);
    if(a.cap!==b.cap) return a.cap-b.cap;
    if(a.pri!==b.pri) return a.pri-b.pri;
    return first(a)-first(b);
  });
  return fits[0].ids.length<ids.length?fits[0].ids:ids;
}

// ── Best-table finders ────────────────────────────────────────────────────────
export function findBest(size,pref,s,e,slots){
  var sg=ALL_TABLES.filter(function(t){return t.capacity>=size&&comboOk([t.id],pref)&&canAssign([t.id],slots,s,e);});
  var co=VALID_COMBOS.filter(function(c){return c.cap>=size&&comboOk(c.ids,pref)&&canAssign(c.ids,slots,s,e);}).sort(function(a,b){var pa=_comboPri(a,size),pb=_comboPri(b,size);if(pa!==pb) return pa-pb;var la=_comboLoc(a),lb=_comboLoc(b);if(la!==lb) return la-lb;if(la===2){var ia=_indoorPri(a),ib=_indoorPri(b);if(ia!==ib) return ib-ia;}return a.cap-b.cap||a.ids.length-b.ids.length;});
  // v15.9.0: data-driven single-table selection. The first PRIORITIES band whose
  // min≤size≤max supplies the rules (MGT seed: hold 7 back from ≤2 with a per-size
  // zone order; prefer 7 for 3–4 with combos before singles). A size with NO band
  // takes the generic path: smallest-capacity single that fits (least wasted
  // seats), else the best combo. Byte-identical to the pre-v15.9.0 literals for
  // both the MGT seed and an empty config (regression-proven).
  var band=PRIORITIES.bands.find(function(b){return size>=b.min&&size<=b.max;});
  if(!band){
    if(sg.length) return [sg.slice().sort(function(a,b){return a.capacity-b.capacity;})[0].id];
    if(co.length) return co[0].ids;
    return null;
  }
  // 1. Ranked prefer list — each entry needs capacity, zone-pref fit and a free slot.
  for(var i=0;i<band.prefer.length;i++){
    var pid=band.prefer[i];
    var pt=ALL_TABLES.find(function(t){return t.id===pid;});
    if(pt&&pt.capacity>=size&&comboOk([pid],pref)&&canAssign([pid],slots,s,e)) return [pid];
  }
  // 2. Singles: non-avoided by zoneOrder → first non-avoided (ALL_TABLES order) →
  //    any single (avoided = last resort). Order vs combos flips on combosFirst.
  function bandSingle(){
    var ok=sg.filter(function(t){return band.avoid.indexOf(t.id)<0;});
    for(var z=0;z<band.zoneOrder.length;z++){
      var indoorZone=band.zoneOrder[z]==="indoor";
      var zs=ok.filter(function(t){return isIn(t.id)===indoorZone;});
      if(zs.length) return [zs[0].id];
    }
    if(ok.length) return [ok[0].id];
    if(sg.length) return [sg[0].id];
    return null;
  }
  if(band.combosFirst){
    if(co.length) return co[0].ids;
    var st=bandSingle();if(st) return st;
    return null;
  }
  var st2=bandSingle();if(st2) return st2;
  if(co.length) return co[0].ids;
  return null;
}
// v18.18.0 (Patryk, the Table priorities plan's Part B): can a size rule's switch,
// "Then try joined tables before other single tables" (`combosFirst`), change what
// `findBest` above picks? Only if a table OUTSIDE the rule's Prefer list seats the
// rule's smallest party. A preferred table that fails step 1 failed the very tests
// a single must pass there (it seats the party, its zone is allowed, it is free), so
// it is never among the other singles; and a table too small for the smallest party
// is too small for every party the rule covers. With no other single in play, both
// orders reach the same joined tables, or none. An Avoid table counts: it is a single
// the switch orders against joined tables (with the switch off it comes BEFORE them,
// measured). True does not promise a difference (no joined tables may be free); false
// is a promise, held over generated layouts and days by tests/booking-logic.test.js.
// `tables` is the layout's `{id, capacity}` list: Settings passes the stored one.
export function joinFirstMatters(band,tables){
  const prefer=(band&&Array.isArray(band.prefer))?band.prefer:[];
  const min=band&&Number.isFinite(band.min)?band.min:1;
  return (tables||[]).some(function(t){return prefer.indexOf(t.id)<0&&(Number(t.capacity)||0)>=min;});
}
export function findBestAny(size,s,e,slots){
  var r=findBest(size,"outdoor",s,e,slots)||findBest(size,"indoor",s,e,slots);
  if(r) return r;
  var busy=getBusy(slots,s,e);
  var mx=VALID_COMBOS.filter(function(c){return c.cap>=size&&c.ids.every(function(id){return !busy.has(id);})&&isMixedLarge(c.ids)&&canAssign(c.ids,slots,s,e);}).sort(function(a,b){return _indoorPri(b)-_indoorPri(a)||a.cap-b.cap||a.ids.length-b.ids.length;});
  return mx.length?mx[0].ids:null;
}

// ── Trial-fit + alternative-time finders ──────────────────────────────────────
export function trialFits(bookings,date,time,size,pref,dur,blocks,editId,prefTables,noReshuffle){
  // When optimizer is OFF for today: slot-only check, no reshuffle simulation
  if(noReshuffle){
    return findFreeSlot(bookings,date,time,size,pref,dur,blocks,editId,prefTables);
  }
  var trialId=editId||"__trial__";
  var trial={id:trialId,name:"",phone:"",date:date,time:time,size:size,duration:dur,preference:pref||"auto",notes:"",status:"confirmed",tables:[],customDur:null,_manual:false,_locked:false,_conflict:false,preferredTables:Array.isArray(prefTables)?prefTables:[],history:[]};
  // v18.17.0 (I): an edit that changes nothing its tables were chosen FOR keeps
  // them in the save (`applyEdit`'s `needsR`: size, time, date, zone, preferred
  // tables), and the pass then holds them while they still suit it. So the trial
  // starts on them too, or the preview would name tables the save never moves
  // to. A locked or seated booking is not the Optimiser's to place.
  var orig=editId?bookings.find(function(b){return b.id===editId;}):null;
  if(orig&&!isLocked(orig)&&(orig.tables||[]).length&&orig.date===date&&orig.time===time&&(orig.size||2)===size&&(orig.preference||"auto")===(pref||"auto")&&_tableKey(orig.preferredTables)===_tableKey(prefTables)) trial.tables=orig.tables.slice();
  var base=editId?bookings.map(function(b){return b.id===editId?trial:b;}):bookings.concat([trial]);
  // v18.17.0 (I): the pass a save runs, so the preview shows the save's tables.
  var result=applyOptKeep(base,date,blocks);
  var assigned=result.find(function(b){return b.id===trialId;});
  if(!assigned||!assigned.tables||!assigned.tables.length) return null;
  // v18.0.0 session 8 (C5): the displacement check runs for an EDIT too. It was
  // gated on `!editId`, so the form's availability preview answered a different
  // question from the one Save asks — `doSaveEdit` has always refused a save
  // that would kick an existing booking, while this said the tables were
  // available and even drew them. A preview that disagrees with the save is
  // worse than no preview.
  //
  // The edited booking cannot be its own casualty: `displaced` excludes
  // `trialId`, so its presence in `prevAssigned` is harmless.
  var prevAssigned=bookings.filter(function(b){return b.date===date&&isActive(b)&&b.tables&&b.tables.length>0;});
  var displaced=result.filter(function(b){return b.id!==trialId&&b.date===date&&isActive(b)&&(!b.tables||!b.tables.length||b._conflict);});
  var kicked=displaced.filter(function(d){return prevAssigned.some(function(p){return p.id===d.id;});});
  if(kicked.length>0) return null;
  return assigned.tables;
}
// v16.3.0 perf rewrite — same output, a fraction of the work. The old shape ran
// the FULL trial optimisation (trialFits → applyOpt → optimise, incl. its retry
// passes) for EVERY quarter-slot of the day — with 07:00–01:00 hours that's ~70
// slots, and on a day where one booking is unplaceable each optimise takes ~70ms
// (the retry pass), so one findTimes call cost ~5 SECONDS (the "New booking
// freezes" bug). Two changes, both output-preserving for the only consumers
// (formatSugg keeps just the 10 nearest valid slots each side of `around`):
//   1. CHEAP-FIRST: per slot, try the no-reshuffle findFreeSlot before the full
//      optimizer trial. A plain free table means the slot is bookable WITHOUT
//      touching anyone — trivially valid, no simulation needed. Only slots that
//      fail the cheap check pay for the full trial (which exists to find
//      reshuffle-rescuable slots).
//   2. OUTWARD EARLY-STOP: scan from `around` outwards and stop after 10 valid
//      slots per side — exactly what formatSugg would keep. Result is returned
//      ascending, so formatSugg's slice sees the identical list.
// ── v18.0.0 session 8 (C7): the last minute a booking may START ─────────────
// `findTimes` has encoded this as `close*60 - 15` since v14 and never offered a
// later slot; `doSave` did not know it, and its range test was `sm > close*60`
// — so a start exactly AT closing passed. A 22:00 booking on a day that closes
// at 22:00 is a party arriving as the door is locked, and worse than useless:
// the close-time auto-complete in `usePersistence` flips it to completed on the
// next 15s tick, so it reads as a visit that already happened.
//
// The cap at midnight is the app's own rule that no booking may START after it
// (constants.js allows a close of 24 or 25 as an EXTEND window only), so a
// restaurant closing at 01:00 still takes its last booking at 23:45.
export function lastStartMins(close){
  return Math.min(Number(close)||0,24)*60-15;
}
// v18.14.0 (M5): the time a new booking opens at. A literal 13:00 meant nearly
// every evening booking began by changing the time, through Android's native
// picker. Today, while the restaurant is open, it is the next quarter hour, the
// slot the rest of the app works in, and never past the day's last start. Any other
// day, and outside the hours, it is that day's opening time.
export function newBookingTime(date,today,nowMins){
  const h=hoursFor(date);
  const open=h.open*60;
  if(h.closed||date!==today||nowMins<open||nowMins>=h.close*60) return toTime(open);
  return toTime(Math.min(Math.floor(nowMins/15)*15+15,lastStartMins(h.close)));
}
// v18.14.0 (correction 15, Patryk): the earliest start worth offering on `date`.
// Neither time search ever looked at the clock, so at 20:20 a walk-in was offered
// 18:45. Today it is this quarter hour, or the next; any other day has no floor, a
// past day included, because entering a booking after the fact is not service.
// On the quarter-hour grid, so a search's walk stays on it. It moves four times an
// hour, so a scan that depends on it does not re-run on the 15-second tick.
export function earliestOffer(date,today,nowMins){
  return date===today?Math.ceil(nowMins/15)*15:0;
}
export function findTimes(date,size,pref,existing,dur,around,blocks,editId,noReshuffle,notBefore){
  var h=hoursFor(date); // v15.0.0: per-weekday hours for THIS date
  if(h.closed) return []; // closed day → no valid times
  var aroundM=around||0;
  // v16.3.0 perf phase 2: hard time budget. On an extreme day (many mutually
  // conflicting bookings) a single full trial can cost 100ms+ — 20 of them would
  // freeze the UI for seconds even off the mount path. When the budget runs out
  // we stop scanning and return what we found (partial suggestions on
  // pathological days beat a frozen app; normal days never hit this).
  var BUDGET_MS=600;
  var t0=Date.now();
  function slotValid(m){
    if(m>=24*60) return false; // v14.5.0: never suggest a post-midnight start (24h-hours is extend-window only)
    if(m+dur>h.close*60) return false;
    if(m===aroundM) return false;
    // Cheap-first: a slot with a plainly free table is valid without simulation.
    if(!noReshuffle&&findFreeSlot(existing,date,toTime(m),size,pref,dur,blocks,editId,null)) return true;
    if(Date.now()-t0>BUDGET_MS) return false; // budget spent — skip the expensive trial
    return !!trialFits(existing,date,toTime(m),size,pref,dur,blocks,editId,null,noReshuffle);
  }
  // The floor is the walk's own start, not a filter on its results: a time typed
  // before now still finds the ten after it, and those are the ones ahead of now.
  var first=Math.max(h.open*60,notBefore||0),last=lastStartMins(h.close);
  var CAP=10; // formatSugg keeps 10 per side — scanning further is wasted work
  // Stay on the quarter-hour grid even when `around` isn't grid-aligned (the old
  // fixed-grid scan only ever produced grid slots): step outwards from the
  // nearest grid positions strictly below/above aroundM.
  var off=((aroundM-first)%15+15)%15;
  var startEarlier=off===0?aroundM-15:aroundM-off;
  var startLater=off===0?aroundM+15:aroundM+(15-off);
  // Bounds clamp (/code-review): an out-of-hours `around` (e.g. pre-opening)
  // must not let the outward scan step outside the service grid — the old
  // fixed-grid scan structurally never produced such slots. `first`/`last` are
  // grid-aligned (open/close are whole hours), so clamping stays on-grid.
  // (The upper side of the earlier-loop is additionally covered by the
  // m+dur>close check in slotValid, but the clamp keeps both symmetric.)
  if(startLater<first) startLater=first;
  if(startEarlier>last) startEarlier=last;
  var earlier=[];
  for(var m=startEarlier;m>=first&&earlier.length<CAP;m-=15){ if(Date.now()-t0>BUDGET_MS) break; if(slotValid(m)) earlier.push(m); }
  var later=[];
  for(var m2=startLater;m2<=last&&later.length<CAP;m2+=15){ if(Date.now()-t0>BUDGET_MS) break; if(slotValid(m2)) later.push(m2); }
  return earlier.reverse().concat(later);
}
export function formatSugg(sugg,around){
  if(!sugg||!sugg.length) return {earlier:[],later:[]};
  var before=sugg.filter(function(s){return s<around;}).slice(-10).map(toTime);
  var after=sugg.filter(function(s){return s>around;}).slice(0,10).map(toTime);
  return {earlier:before,later:after};
}
// v18.14.0 (H3): the times the booking form's availability line offers, in
// clock order: half each side of the time asked for, and where one side runs
// short the other makes up the number. `sugg` is `formatSugg`'s, each side
// ascending, so the nearest are the END of `earlier` and the START of `later`.
export function lineTimes(sugg,count){
  const earlier=sugg?sugg.earlier:[];
  const later=sugg?sugg.later:[];
  const fromLater=Math.min(later.length,Math.max(Math.ceil(count/2),count-earlier.length));
  const fromEarlier=Math.min(earlier.length,count-fromLater);
  return earlier.slice(earlier.length-fromEarlier).concat(later.slice(0,fromLater));
}

// ── Kitchen-load helpers ──────────────────────────────────────────────────────
export function getKitchenLoad(bookings,date,time,dur,excludeId){
  if(!time) return {tables:0,guests:0,starts:0};
  var s=toMins(time);
  var active=bookings.filter(function(b){return b&&b.date===date&&b.status!=="cancelled"&&b.status!=="completed"&&b.id!==excludeId;});
  var starting=active.filter(function(b){var bs=toMins(b.time);return Math.abs(bs-s)<15;});
  var tblCount=0;var guests=0;
  starting.forEach(function(b){guests+=b.size||2;tblCount+=(b.tables||[]).length||1;});
  return {tables:tblCount,guests:guests,starts:starting.length};
}
// v18.2.0: what the forms' "Starting at this time:" line SAYS — the OTHER
// bookings starting then, from `getKitchenLoad`. Both forms printed
// starts + 1 and guests + this party's size, the same inclusive figure their
// kitchen-busy threshold uses, so on an empty 13:00 slot the line read "1
// booking · 2 guests" about a booking that did not exist yet (the design
// critique). The THRESHOLD still counts the draft — "with this one there would
// be N" is the right question for the kitchen — only the sentence changed.
export function startingPhrase(load){
  var n=(load&&load.starts)||0;
  if(!n) return "none yet";
  var g=(load&&load.guests)||0;
  return countLabel(n,"booking","bookings")+" · "+guestsLabel(g);
}
export function findKitchenFriendlyTimes(bookings,date,size,pref,dur,around,excludeId,blocks,notBefore){
  var h=hoursFor(date); // v15.0.0: per-weekday hours for THIS date
  if(h.closed) return {before:[],after:[]}; // closed day → no times to suggest
  var times=Array.from({length:(h.close-h.open)*4},function(_,i){return h.open*60+i*15;});
  var aroundM=toMins(around);
  var results=[];
  // v16.0.0 follow-up: completed excluded — a completed visit's table is free
  // (its duration is frozen at the completion moment; app-wide rule).
  var exSl=bookings.filter(function(b){return b.date===date&&b.status!=="cancelled"&&b.status!=="completed";}).map(function(b){return {tables:b.tables||[],s:toMins(b.time),e:bookEnd(b)};});
  if(blocks) exSl=exSl.concat(getBlockSlots(blocks,date));
  times.forEach(function(m){
    if(m===aroundM) return;
    if(m<(notBefore||0)) return; // v18.14.0 (correction 15): `earliestOffer`
    if(m>=24*60) return; // v14.5.0: never suggest a post-midnight start (24h-hours is extend-window only)
    if(m+dur>h.close*60) return;
    var load=getKitchenLoad(bookings,date,toTime(m),dur,excludeId);
    if(load.starts+1>=KITCHEN_TABLE_LIMIT) return;
    var hasTables=!!findBest(size,pref,m,padEnd(m+dur),exSl)||(pref==="auto"?!!findBestAny(size,m,padEnd(m+dur),exSl):false);
    results.push({time:m,timeStr:toTime(m),hasTables:hasTables});
  });
  var before=results.filter(function(r){return r.time<aroundM;}).slice(-5);
  var after=results.filter(function(r){return r.time>aroundM;}).slice(0,5);
  return {before:before,after:after};
}
export function findAllOptions(size,pref,s,e,slots){
  var results=[];
  var sg=ALL_TABLES.filter(function(t){return t.capacity>=size&&comboOk([t.id],pref)&&canAssign([t.id],slots,s,e);});
  sg.forEach(function(t){results.push([t.id]);});
  var co=VALID_COMBOS.filter(function(c){return c.cap>=size&&comboOk(c.ids,pref)&&canAssign(c.ids,slots,s,e);});
  co.forEach(function(c){results.push(c.ids);});
  if(pref==="auto"){
    var mx=VALID_COMBOS.filter(function(c){return c.cap>=size&&isMixedLarge(c.ids)&&canAssign(c.ids,slots,s,e);});
    mx.forEach(function(c){var k=c.ids.slice().sort().join("|");if(!results.some(function(r){return r.slice().sort().join("|")===k;})) results.push(c.ids);});
  }
  return results;
}

// ── Optimizer (greedy + retry passes) ─────────────────────────────────────────
// v18.17.0 (E): ONE "place this booking" and ONE greedy walk, read by all four
// passes below. They were written out four times and had drifted: the first pass
// and the swap pass tried a booking's `preferredTables` first, and the zone
// retry did not, so a zone fix for one party took every other party off
// preferred tables that were still free (measured: the smallest generated case
// is two bookings, tests/booking-logic.test.js).
//
// `_placeOne`: the booking's preferred tables if they seat it, are free and are
// a set its zone allows (`comboOk`); else the best set in its zone; else its
// preferred tables after all; else the best set anywhere. v18.17.0 (J),
// Patryk: when the preferred tables are outside the zone the guest asked for,
// the ZONE wins, and the preferred tables come before any other table outside
// it. That is `findFreeSlot`'s order, the Optimiser-off path, so the two paths
// agree. This pass used to seat them on the preferred tables first and leave
// the zone retry to move them off, re-placing other parties on the way.
//
// **The rescue pass at the end stays `plain`, on purpose.** It runs only when a
// party has no table, and a trial that seats one more party is worth more than a
// preferred table. Measured over 6,000 generated days with preferred tables:
// honouring them there too left 383 parties unplaced where the old code left
// 379; plain there, it is 379 again, with 592 fewer parties off their preferred
// tables than the old code. A booking with no preferred tables is placed exactly
// as before by every pass (0 differences in 6,000 days, REFACTOR_LOG v18.17.0).
function _placePlain(b,slots){
  var s=toMins(b.time),e=bookEnd(b),size=b.size||2;
  return findBest(size,b.preference||"auto",s,e,slots)||findBestAny(size,s,e,slots);
}
function _placeOne(b,slots){
  var pt=b.preferredTables;
  var s=toMins(b.time),e=bookEnd(b),size=b.size||2,pref=b.preference||"auto";
  var fits=!!(pt&&pt.length>0&&comboCap(pt)>=size&&canAssign(pt,slots,s,e));
  if(fits&&comboOk(pt,pref)) return pt;
  var inZone=findBest(size,pref,s,e,slots);
  if(inZone) return inZone;
  if(fits&&comboOk(pt,"auto")) return pt;
  return findBestAny(size,s,e,slots);
}
// `_greedyOver`: walk `order`, each booking taking its tables out of `slots`
// (which grows as it goes). A locked booking keeps the tables it has. `skipId`
// is the one booking a trial has already seated by force; `plain` is the rescue
// pass's walk.
function _greedyOver(order,slots,assigned,skipId,plain){
  order.forEach(function(b){
    if(!b||!b.time||b.id===skipId) return;
    var tables=isLocked(b)?b.tables:(plain?_placePlain(b,slots):_placeOne(b,slots));
    assigned[b.id]=tables||null;
    if(tables) slots.push({tables:tables,s:toMins(b.time),e:bookEnd(b)});
  });
  return assigned;
}
function _runGreedy(day,baseSlots){
  return _greedyOver(day,baseSlots.slice(),{},null);
}
// The slots nothing may take: the base ones plus every locked booking's tables.
function _lockedSlots(day,baseSlots){
  var out=baseSlots.slice();
  day.forEach(function(b){if(isLocked(b)&&b.tables) out.push({tables:b.tables,s:toMins(b.time),e:bookEnd(b)});});
  return out;
}
function _unplacedCount(day,assigned){
  return day.filter(function(b){return !isLocked(b)&&!assigned[b.id];}).length;
}
// A trial: `forced` takes `tables` first, then everyone else is placed again in
// `day`'s order.
function _trialWith(day,baseSlots,forced,tables,plain){
  var slots=baseSlots.slice();
  slots.push({tables:tables,s:toMins(forced.time),e:bookEnd(forced)});
  var assigned={};assigned[forced.id]=tables;
  return _greedyOver(day,slots,assigned,forced.id,plain);
}
function _inZone(b,tables){return b.preference==="indoor"?isAllIn(tables):isAllOut(tables);}
export function optimise(bookings,date,blocks){
  var completed=bookings.filter(function(b){return b&&b.date===date&&b.status==="completed"&&(b.tables||[]).length>0;});
  var baseSlots=completed.map(function(b){return {tables:b.tables,s:toMins(b.time),e:bookEnd(b)};});
  if(blocks) baseSlots=baseSlots.concat(getBlockSlots(blocks,date));
  // v17.16.5 (CT-2A-05): `id` is the FIFTH key, and it is what makes this a
  // total order. The four above it — locked first, larger party first, a stated
  // preference before "auto", earlier start first — leave real ties, and
  // `Array.prototype.sort` is stable, so a tie fell through to ARRAY POSITION:
  // the order the list happened to arrive in decided who got which table.
  //
  // Measured over 200 shuffled days (see REFACTOR_LOG): on a varied day the
  // assignment differs in 13/200, and on the shape a service actually has —
  // parties of 2 and 4, on the hour and half hour, nearly all "auto", which is
  // exactly where these four keys tie — in 138/200. Which table you get was a
  // coin flip on two days in three. Whether you get one was not: the number of
  // UNPLACED bookings differed in 0/200 in both scenarios, so this buys
  // determinism and costs nothing in placement quality.
  //
  // You cannot regress from "undefined", which is what array position is here —
  // but the replacement is meaningful rather than merely stable: `genId()` is a
  // base36 timestamp, so ordering by id orders by CREATION, and the party who
  // booked first is served first among equals. It is also the only key here
  // guaranteed unique, so the sort has no remaining tie to fall through.
  //
  // The later passes need no key of their own. The swap pass's `others.sort` is
  // just as partial, but it sorts a list DERIVED from `day`, and
  // `Array.prototype.sort` is stable — the same property that made the defect
  // is what propagates the fix, so one total order at the top settles all of
  // them. Verified: after this, both scenarios above are 0/200.
  var day=bookings.filter(function(b){return b&&b.date===date&&isActive(b);}).sort(function(a,b){var la=isLocked(a)?0:1,lb=isLocked(b)?0:1;if(la!==lb) return la-lb;if(b.size!==a.size) return b.size-a.size;var pa=a.preference!=="auto"?0:1,pb=b.preference!=="auto"?0:1;if(pa!==pb) return pa-pb;var ta=toMins(a.time),tb=toMins(b.time);if(ta!==tb) return ta-tb;return String(a.id)<String(b.id)?-1:(String(a.id)>String(b.id)?1:0);});
  // First pass
  var assigned=_runGreedy(day,baseSlots);
  // Swap pass — v15.9.0: data-driven via PRIORITIES.swapRules (was the MGT-only
  // hard-coded table-7 swap). For each rule {table, fromSize, toSize}: if a party
  // of `fromSize` holds exactly [table] and an overlapping party of `toSize`
  // exists without it, trial giving the table to the `toSize` party and let
  // greedy re-assign everyone else; accept only if the unassigned count doesn't
  // grow. Empty rules → pass skipped (the pre-v15.9.0 generic behaviour).
  // v18.17.0 (E): this pass places the others in ITS OWN order (size, then
  // time), as it always has, with the locked slots taken first.
  PRIORITIES.swapRules.forEach(function(rule){
    var holders=day.filter(function(b){return !isLocked(b)&&assigned[b.id]&&assigned[b.id].length===1&&assigned[b.id][0]===rule.table&&b.size===rule.fromSize;});
    holders.forEach(function(fb){
      var fs=toMins(fb.time),fe=bookEnd(fb);
      var three=day.find(function(b){return !isLocked(b)&&b.size===rule.toSize&&b.id!==fb.id&&overlaps(fs,fe,toMins(b.time),bookEnd(b))&&(!assigned[b.id]||assigned[b.id][0]!==rule.table);});
      if(!three) return;
      var trialSlots=_lockedSlots(day,baseSlots);
      var ts=toMins(three.time),te=bookEnd(three);
      if(!canAssign([rule.table],trialSlots,ts,te)) return;
      trialSlots.push({tables:[rule.table],s:ts,e:te});
      var trialAssigned={};trialAssigned[three.id]=[rule.table];
      var others=day.filter(function(b){return b.id!==three.id&&!isLocked(b);}).sort(function(a,b){return b.size-a.size||toMins(a.time)-toMins(b.time);});
      _greedyOver(others,trialSlots,trialAssigned,null);
      day.forEach(function(b){if(isLocked(b)) trialAssigned[b.id]=b.tables;});
      if(_unplacedCount(day,trialAssigned)<=_unplacedCount(day,assigned)) assigned=trialAssigned;
    });
  });
  // Preference retry: if any non-auto booking got wrong area, force-fix it
  var prefMismatch=day.filter(function(b){return !isLocked(b)&&assigned[b.id]&&b.preference!=="auto"&&(b.preference==="indoor"||b.preference==="outdoor")&&!_inZone(b,assigned[b.id]);});
  if(prefMismatch.length){
    var lockedSlots=_lockedSlots(day,baseSlots);
    prefMismatch.forEach(function(pb){
      var prefTables=findBest(pb.size||2,pb.preference,toMins(pb.time),bookEnd(pb),lockedSlots);
      if(!prefTables) return;
      var trialAssigned=_trialWith(day,baseSlots,pb,prefTables);
      if(_unplacedCount(day,trialAssigned)<=_unplacedCount(day,assigned)) assigned=trialAssigned;
    });
  }
  // Retry: try reshuffling any assigned booking that overlaps with unassigned ones
  var unassigned=day.filter(function(b){return !isLocked(b)&&!assigned[b.id];});
  if(!unassigned.length) return assigned;
  var unTimes=unassigned.map(function(b){return {s:toMins(b.time),e:bookEnd(b)};});
  var comboBookings=day.filter(function(b){if(isLocked(b)||!assigned[b.id]) return false;var bs=toMins(b.time),be=bookEnd(b);return unTimes.some(function(u){return overlaps(bs,be,u.s,u.e);});}).sort(function(a,b){return b.size-a.size;}).slice(0,8);
  if(!comboBookings.length) return assigned;
  var bestAssigned=assigned;
  var bestUnassignedCount=unassigned.length;
  var retryLocked=_lockedSlots(day,baseSlots);
  comboBookings.forEach(function(cb){
    var options=findAllOptions(cb.size||2,cb.preference||"auto",toMins(cb.time),bookEnd(cb),retryLocked);
    var currentKey=assigned[cb.id].slice().sort().join("|");
    options.forEach(function(opt){
      if(opt.slice().sort().join("|")===currentKey) return;
      // Reserve the forced booking's tables first, then place everyone else,
      // plain: this is the rescue (see `_placeOne`).
      var trialAssigned=_trialWith(day,baseSlots,cb,opt,true);
      var trialUnassigned=_unplacedCount(day,trialAssigned);
      // A trial may not move a party out of the zone it asked for and had.
      var prefBroken=day.some(function(b){
        if(b.preference==="auto"||isLocked(b)) return false;
        var orig=assigned[b.id],trial=trialAssigned[b.id];
        if(!orig||!trial) return false;
        return _inZone(b,orig)&&!_inZone(b,trial);
      });
      if(trialUnassigned<bestUnassignedCount&&!prefBroken){bestUnassignedCount=trialUnassigned;bestAssigned=trialAssigned;}
    });
  });
  return bestAssigned;
}
export function applyOpt(bookings,date,blocks){
  var map=optimise(bookings,date,blocks);
  return bookings.map(function(b){if(b.date!==date||b.status==="cancelled") return Object.assign({},b);if(b.status==="completed") return Object.assign({},b,{_conflict:false});var tables=isLocked(b)?b.tables:(map[b.id]||[]);return Object.assign({},b,{tables:tables,_conflict:!tables||!tables.length});});
}

// ── applyOptKeep: the Optimiser that keeps what it placed (v18.17.0, I) ───────
// `applyOpt` places every unlocked booking again from nothing, so on a day the
// Optimiser owns any save could move any party: on generated service days, 36%
// of saves moved somebody else, up to 19 parties at once. Patryk chose "keep
// unless it costs a seat" (2026-11-12) over a tie-break (32%) and a soft
// preference (30%), measured in REFACTOR_LOG v18.17.0.
//
// A placed, unlocked booking is HELD on its tables for the pass while they are
// still right for it (`_keepsTables`), and the pass places only the rest: a new
// booking, one an edit blanked (`applyEdit` empties the tables of a booking
// whose size, time, date, zone or preferred tables changed), one a drop
// displaced, one whose tables stopped being right. If that leaves anybody
// without a table, today's pass is run too and the one that leaves fewer
// unplaced wins, a tie going to the held one. So it never costs a seat that a
// fresh pass would have found, and a day with everyone seated never pays for
// the second pass.
//
// Used where a save runs the Optimiser (`computeAfterAction`) and by the
// preview that must agree with it (`trialFits`). Reshuffle stays `applyOpt`:
// asking for a fresh pass is its whole meaning.
function _tableKey(t){return (t||[]).slice().sort().join("|");}
function _knownSet(t){
  if(!t||!t.length) return false;
  if(t.length===1) return ALL_TABLES.some(function(x){return x.id===t[0];});
  var k=_tableKey(t);
  return VALID_COMBOS.some(function(c){return _tableKey(c.ids)===k;});
}
// Whether `b` keeps its tables this pass. `others` are the slots of every OTHER
// placed party of the day, held or not, plus finished parties and blocks: two
// parties that clash both go back to the pass, so the answer is the same in any
// order.
function _keepsTables(b,others){
  var t=b.tables,size=b.size||2,pref=b.preference||"auto",s=toMins(b.time),e=bookEnd(b);
  if(!_knownSet(t)||comboCap(t)<size||!comboOk(t,pref)) return false;
  if(pref!=="auto"&&!_inZone(b,t)) return false;
  var pt=b.preferredTables;
  // Preferred tables the zone allows (J): ones outside it never call a party back.
  if(pt&&pt.length&&_tableKey(pt)!==_tableKey(t)&&comboCap(pt)>=size&&comboOk(pt,pref)&&canAssign(pt,others,s,e)) return false;
  if(!canAssign(t,others,s,e)) return false;
  // A set with fewer tables is free for it: the inefficiency banner's own test.
  if(_fewerFree(b,others)) return false;
  return true;
}
// v19.0.1 phase 1: ONE answer to "is a set with fewer tables free for `b`?",
// asked by the hold above and by `checkInefficent`, against the slots the
// optimiser itself works around. Before, the banner asked it against the day's
// unlocked parties only, so a table held by a locked, seated or completed party
// or a block looked free to it: it suggested a Reshuffle that then moved nobody.
function _fewerFree(b,others){
  var t=b.tables||[];
  if(!t.length) return false;
  var s=toMins(b.time),best=findBest(b.size||2,b.preference||"auto",s,bookEnd(b),others);
  return !!best&&best.length<t.length;
}
// The day's placed parties as the optimiser sees them: every active party with
// tables, locked and seated included, and the completed ones (`optimise`'s
// `baseSlots`), plus `base`, the day's table blocks.
function _placedOn(list,date){
  return list.filter(function(b){return b&&b.date===date&&b.time&&(b.tables||[]).length>0&&(b.status==="completed"||isActive(b));});
}
function _slotOf(b){return {tables:b.tables,s:toMins(b.time),e:bookEnd(b)};}
function _othersOf(b,placed,base){
  return base.concat(placed.filter(function(x){return x.id!==b.id;}).map(_slotOf));
}
function _unplacedOn(list,date){
  return list.filter(function(b){return b.date===date&&isActive(b)&&!(b.tables||[]).length;}).length;
}
// Who the pass holds on `list`, and how many of the day's parties are still
// `open`: active, unlocked and not held, so the pass would place them (again).
function _heldOn(list,date,blocks){
  var placed=_placedOn(list,date);
  var base=blocks?getBlockSlots(blocks,date):[];
  var held={};
  placed.forEach(function(b){
    if(b.status==="completed"||isLocked(b)) return;
    if(_keepsTables(b,_othersOf(b,placed,base))) held[b.id]=true;
  });
  var open=list.filter(function(b){return b&&b.date===date&&b.time&&isActive(b)&&!isLocked(b)&&!held[b.id];}).length;
  return {held:held,open:open};
}
// One pass: the held keep their tables, the rest are placed around them.
function _keepPass(list,date,blocks,held,freshOf){
  // The hold borrows the lock for one pass. What goes back is exactly what the
  // booking had: a `false` written where the key was absent would be a change
  // on every save (and `undefined` would make the write throw).
  var orig={};
  var marked=list.map(function(b){if(!held[b.id]) return b;orig[b.id]=b;return Object.assign({},b,{_locked:true});});
  var kept=applyOpt(marked,date,blocks).map(function(b){
    if(!held[b.id]) return b;
    var o=Object.assign({},b);
    if(Object.prototype.hasOwnProperty.call(orig[b.id],"_locked")) o._locked=orig[b.id]._locked; else delete o._locked;
    return o;
  });
  var lost=_unplacedOn(kept,date);
  if(!lost) return kept;
  var fresh=freshOf();
  return _unplacedOn(fresh,date)<lost?fresh:kept;
}
function _sameTablesOn(a,b,date){
  return a.length===b.length&&a.every(function(x,i){return x.date!==date||_tableKey(x.tables)===_tableKey(b[i].tables);});
}
// /code-review: the pass is repeated until it would move nobody, so what a
// save writes is a day the NEXT save leaves alone. One pass was not always that.
// It places a party around the others as they stood before it, and its own
// result can hold somebody `_keepsTables` turns down: a party beside its
// preferred table, which a later step of the pass had freed, or a three at two
// joined tables with the four-top's holder now free to swap. The next save,
// about anything, then moved that party (measured: 13 of 1,500 generated days
// the Optimiser had placed, after one action; all settled on the second pass,
// none cycled). Now this save makes that move, and its toast can say so.
//
// A day with nobody `open` after a pass is settled by construction (everybody
// is held, so the next pass is the identity), which is the usual case and costs
// one more hold check, no pass. The fresh pass reads nothing a keep-pass
// changes (an unlocked party's tables), so it is computed once at most.
// `KEEP_PASSES` bounds a day that would not settle: it then returns the last pass, which is
// what one pass returned before.
var KEEP_PASSES=4;
export function applyOptKeep(bookings,date,blocks){
  var fresh=null;
  var freshOf=function(){if(!fresh) fresh=applyOpt(bookings,date,blocks);return fresh;};
  var cur=_keepPass(bookings,date,blocks,_heldOn(bookings,date,blocks).held,freshOf);
  for(var i=1;i<KEEP_PASSES;i++){
    var h=_heldOn(cur,date,blocks);
    if(!h.open) return cur;
    var next=_keepPass(cur,date,blocks,h.held,freshOf);
    if(_sameTablesOn(cur,next,date)) return cur;
    cur=next;
  }
  return cur;
}

// ── Optimizer-OFF helpers ─────────────────────────────────────────────────────
// When the auto-optimizer is OFF (after 15:00 today), we do not reshuffle other
// bookings. We only find a free slot for the booking being added/edited.
export function optimizerActiveFor(date,autoOptimizerState){
  var today=todayStr();
  if(date===today&&autoOptimizerState===false) return false;
  return true;
}
// ── reshuffleOffer: where the Reshuffle button shows, and when it is orange ──
// v18.18.0 commit 16 (Patryk). Since v18.17.0 the Optimiser keeps the day
// (`applyOptKeep`): on every later day, and on today with the switch ON, a save
// places only its own party, so the day drifts from the best fit and a fresh
// pass happens only through Reshuffle (`planReshuffle`, manual-assign.js). So the
// button is offered on today and every later day, whatever the switch says. A
// past day's service is over, and it is offered nothing there.
//
//   reshuffleOffer({viewDate, today, autoOptimizer, suggest}) → null | { lit }
//
// `lit` is the orange: today with the Optimiser off (the only way the day gets
// optimised then, orange as it always was), or `suggest`, App's "Tables could
// be reshuffled" check with the Settings switch on. Dismissing the notice does
// not reach this: it hides the notice for the day and the button stays orange.
// Grey otherwise. Dates are "YYYY-MM-DD", so they compare as strings.
// It lives here, beside `optimizerActiveFor` and `unlockOffered`, because the R
// key asks it too (lib/shortcuts.js), and shortcuts.js already imports this file:
// importing manual-assign.js there moved ~21 kB out of the entry, and the 10 kB
// `customers` chunk with it, into the shared `atoms` chunk (measured, v18.18.0).
// The weight did not change; the entry's size is a number the ship run compares.
export function reshuffleOffer(o){
  if(!o||typeof o.viewDate!=="string"||typeof o.today!=="string"||o.viewDate<o.today) return null;
  return {lit:(o.viewDate===o.today&&o.autoOptimizer===false)||o.suggest===true};
}
// v17.16.2 (CT-2B-02): was `b.date===today`, which no-op'd across midnight so a
// party seated 23:30 stopped accruing at 00:00. The filter is replaced by, not
// merely removed from, the liveness test: `pastCloseMins === null` means this
// booking's own day is still open, which covers yesterday's party under a 24/25
// close AND still excludes one left seated three weeks ago, whose true elapsed
// time is 30240 minutes and would otherwise be written as its duration.
export function syncLiveDurations(bookings,today,nowM){
  return bookings.map(function(b){
    if(b.status==="seated"&&seatedIsLive(b,today,nowM)){
      var elapsed=seatedElapsed(b,today,nowM);
      if(elapsed>(b.duration||90)) return Object.assign({},b,{duration:elapsed,customDur:elapsed});
    }
    return b;
  });
}

// ── v14: Seated start-time adjustment helper ─────────────────────────────────
// When a booking's status flips to "seated", its actual start time should match
// NOW (whether the guest arrived early OR late) and the end time stays pinned to
// the ORIGINAL scheduled end — so new duration = scheduledEnd - NOW.
// Returns null (no shift) when:
//   (1) now === scheduledStart (no adjustment needed)
//   (2) now >= scheduledEnd   (arriving past original end; nonsensical to shrink)
//   (3) shifted window [now, scheduledEnd] would overlap an active booking on
//       any shared table (per user rule 3a: don't shift).
// Otherwise returns {newTime, newDuration, oldTime, direction}.
// v17.16.2 (CT-2B-01): `nowM` arrived on TODAY's axis while every value below is
// on `booking.date`'s. Seating a 23:30 booking at 00:30 gave nowM=30 against a
// scheduledEnd of 1470, so the `nowM>=scheduledEnd` guard did not fire and this
// returned newDuration = 1470-30 = **1440** — a 24-hour reservation, written to
// the database. Its conflict scan excludes completed bookings, so nothing at
// 00:30 stood in the way.
export function applySeatedShift(booking,nowM,allBookings,today){
  if(!booking||!booking.time) return null;
  var scheduledStart=toMins(booking.time);
  var scheduledDur=booking.duration||90;
  var scheduledEnd=scheduledStart+scheduledDur;
  var nm=nowOn(booking.date,today,nowM);
  // A start time is stored as HH:MM against the booking's own date, so a shift
  // to a moment OUTSIDE that date cannot be REPRESENTED: toTime wraps modulo 24,
  // and `now` must therefore fall inside [0, 1440) of the booking's own day.
  //
  // BOTH ends are load-bearing (/code-review). Past the end: writing "00:15"
  // onto yesterday's booking moves it a full day into the past. Before the
  // start: seating a booking dated TOMORROW projects `now` NEGATIVE, and the
  // first version of this guard only checked the upper bound — so seating a
  // 13:00 booking on tomorrow's date at 23:00 today gave nm = -60, cleared
  // every remaining guard (newDuration 930 is inside the clamp), and wrote
  // `toTime(-60)` = **"-1:00"** as the booking's time. The pre-v17.16.2 code was
  // safe here by accident: its `nowM >= scheduledEnd` test fired on the
  // unprojected 1380, so the axis fix REMOVED that protection.
  if(!Number.isFinite(nm)||nm<0||nm>=1440) return null;
  if(nm===scheduledStart) return null;
  if(nm>=scheduledEnd) return null;
  var myTables=booking.tables||[];
  if(myTables.length>0){
    var conflict=allBookings.some(function(other){
      if(!other||other.id===booking.id) return false;
      if(other.date!==booking.date) return false;
      if(other.status==="cancelled"||other.status==="completed") return false;
      if(!other.tables||!other.tables.length) return false;
      var shared=myTables.some(function(t){return other.tables.includes(t);});
      if(!shared) return false;
      var os=toMins(other.time);
      var oe=os+(other.duration||90);
      return overlaps(nm,scheduledEnd,os,oe);
    });
    if(conflict) return null;
  }
  var newDuration=scheduledEnd-nm;
  // Second line of defence, at the one point this reaches the database. The
  // shared axis above makes it unreachable; a duration the schedule cannot mean
  // should still be refused where it would be written, not only where it is
  // computed.
  if(!Number.isFinite(newDuration)||newDuration<=0||newDuration>1440) return null;
  return {newTime:toTime(nm),newDuration:newDuration,oldTime:booking.time,direction:nm<scheduledStart?"early":"late"};
}
// ── v18.0.0 session 8 (item 5b — ROADMAP) ───────────────────────────────────
// The shift must be computed from the booking AS IT IS BEING SAVED, not as it
// is stored.
//
// `applySeatedShift` pins the scheduled END from `booking.duration`. In
// `doSaveEdit` it ran BEFORE `formPlan` was computed, and its `newDuration`
// then overwrote `saveDur`, `saveCustDur` AND `saveOrigDurFinal` — so a length
// typed on the stepper, or re-derived by a party-size change, in the same save
// that SEATS the party was silently discarded. `plannedDuration` then carried
// the old length onward into Book Again. Pre-existing since v14.
//
// Measured live 2026-09-11 (R2): a 16:15 booking for 90 minutes, one save
// setting Seated **and** 120 minutes at 15:56, stored **109 / 109 / 109** — the
// 17:45 end pinned from the stored 90 — while the booking's own history entry
// read "duration 90→120min". The right answer is **139**, an 18:15 end.
//
// A separate function rather than an argument to `applySeatedShift`, because
// the quick-status door has no form and no such length: there, the stored
// duration IS the one being saved, and a parameter it must remember to pass
// would be a second way to get this wrong.
export function seatedShiftFor(b,nowM,list,today,savedDuration){
  if(!b) return null;
  var dur=Number(savedDuration);
  var base=(Number.isFinite(dur)&&dur>0&&dur!==b.duration)?Object.assign({},b,{duration:dur}):b;
  return applySeatedShift(base,nowM,list,today);
}
// ── v18.0.0 session 7: the length a booking was BOOKED for ───────────────────
// Book Again carries this over (Patryk, 2026-09-11): the plan, not the stay.
// It cannot be read off one field, because two writes rewrite them after the
// booking is made:
//   • the seated shift (applySeatedShift, above) moves `time` to the moment of
//     seating and rewrites `duration` AND `originalDuration` so the scheduled
//     END stays pinned — 20:30 for 150, seated at 20:15, stores 165;
//   • completion truncates `duration` (never `originalDuration`) to the real
//     stay, and an overstay grows it live (syncLiveDurations).
// `scheduledTime` is the one value neither touches, and the shift keeps
// `time + originalDuration` equal to the scheduled end — so the plan is that
// end minus the scheduled start. Where it cannot be computed (an unreadable
// time, or a recovered end that is not after the start) the stored length
// stands rather than an invented one; null only when there is no length at all.
export function plannedDuration(b){
  if(!b) return null;
  const stored=Number(b.originalDuration)||Number(b.duration);
  if(!Number.isFinite(stored)||stored<=0) return null;
  const sched=isReadableTime(b.scheduledTime)?b.scheduledTime:b.time;
  if(!isReadableTime(b.time)||!isReadableTime(sched)) return stored;
  const len=toMins(b.time)+stored-toMins(sched);
  return len>0?len:stored;
}
// ── v18.0.0 session 7: what the seat note shows ──────────────────────────────
// A booking's notes are where "nut allergy" and "birthday cake with dessert"
// live, and the moment they matter is when the party sits down. Patryk: seating a
// booking that has notes raises a popover with the note and one button.
//
// ONE predicate for the two doors a booking is seated through — `updateStatus`
// (the quick-status popup, the List card, the S key) and `doSaveEdit` (the form's
// Save) — so they cannot disagree about when it opens. Only a move INTO seated
// (re-saving a party already seated is not a seat), only a note with something in
// it. `b` is the booking as it will stand — the form path passes the EDITED one,
// so a note typed in the same save is the note shown.
//
// Returns a SNAPSHOT, not an id: the popover renders what was true at the seat,
// which is what makes its height static and keeps a booking deleted on another
// device in those seconds from blanking it. `time` is the booked time — the
// seated shift has just moved `time` to now, and staff know a party by its
// booking ("the 20:30 López party"), the reasoning Book Again already uses.
//
// v18.5.0: `tags` is `bookingTags(b, map, list)` (lib/customers.js), the
// booking's guest and occasion tags as labels. A tagged party with no note
// raises it too: "Allergy" is the note that matters most at the table. The
// labels are copied into the snapshot, like everything else on it. The caller
// passes them because a guest's tags are read from the whole list, which this
// function does not have.
export function seatNoteFor(prevStatus,nextStatus,b,tags){
  if(!b||nextStatus!=="seated"||prevStatus==="seated") return null;
  const notes=typeof b.notes==="string"?b.notes.trim():"";
  const guestTags=tags&&Array.isArray(tags.guest)?tags.guest.slice():[];
  const occasionTags=tags&&Array.isArray(tags.occasion)?tags.occasion.slice():[];
  if(!notes&&!guestTags.length&&!occasionTags.length) return null;
  return {id:b.id,name:b.name||"",size:Number(b.size)||0,time:b.scheduledTime||b.time||"",tables:Array.isArray(b.tables)?b.tables.slice():[],notes:notes,guestTags:guestTags,occasionTags:occasionTags};
}
// ── v18.0.0 session 8 (C1): leaving seated puts the booked plan back ─────────
// `applySeatedShift` moves `time` to the moment the party sat down and rewrites
// `duration` AND `originalDuration` so the scheduled END stays pinned — a 20:30
// booking for 150 minutes, seated at 20:15, is stored as 20:15 for 165. Nothing
// undid that. Walking the booking back to Confirmed left it at 20:15 for 165,
// which is a reservation nobody made, and every later read — the timeline block,
// Book Again, the day sheet — showed the arrival time as the booked time.
//
// `scheduledTime` is the one field the shift never touches, so the plan is
// recoverable exactly: the booked start IS `scheduledTime`, and the booked
// length is `plannedDuration`. `customDur` follows `openEdit`'s rule — a length
// is custom only when it differs from the size default — so an ordinary booking
// walked back does not acquire a custom length equal to the default.
//
// Null when there is nothing to put back, so neither door writes a history
// entry for a restore that restores nothing: no readable `scheduledTime` (a
// pre-v14 booking), no recoverable length, or a booking that was never shifted.
export function unseatRestore(b,size){
  if(!b) return null;
  var sched=isReadableTime(b.scheduledTime)?b.scheduledTime:null;
  if(!sched||!isReadableTime(b.time)) return null;
  var planned=plannedDuration(b);
  if(!planned) return null;
  var stored=Number(b.originalDuration)||Number(b.duration)||0;
  if(b.time===sched&&planned===stored) return null;
  var n=Number(size)||Number(b.size)||2;
  return {time:sched,duration:planned,originalDuration:planned,customDur:planned===getDur(n)?null:planned};
}
// ── v18.0.0 session 8 (item 3): a booking SAVED as seated keeps its tables ───
// v17.15.5 established this rule for a FINISHED booking — while it is being
// saved as completed or cancelled its tables are a RECORD, so they are carried
// through verbatim and it is never handed to the optimiser. A SEATED booking is
// the same rule for a different reason: the party is physically at those tables.
//
// The optimiser itself was never wrong about this. `isLocked` has covered
// `status === "seated"` since the beginning and `applyOpt` copies a locked
// booking's tables straight through. What moved a seated party was
// `unlockForOpt` in `doSaveEdit`, which rewrites the status to "confirmed"
// BEFORE the optimiser runs, precisely so it WILL consider a booking it would
// otherwise skip — the same mechanism that produced v17.15.5's two bugs, one
// status along. Measured live 2026-09-11: a seated party on table 3, its time
// edited 15:45 → 16:00, saved onto **1A** and stamped `_locked` + `_manual`,
// with the form having previewed "(auto) · was: 3" first.
//
// ONE predicate, read by every site that has to agree — the flag written twice
// is how two copies of a condition stop agreeing, which is why v17.15.5 hoisted
// `unlockForOpt` out of `buildNext` in the first place. An explicit manual
// assignment or an explicit clear still wins: those are a person saying so,
// which is different from the optimiser deciding on its own.
export function tablesPinned(status,hasManual,cleared){
  if(hasManual||cleared) return false;
  return status==="seated"||status==="completed"||status==="cancelled";
}
// ── v18.3.2: tables somebody CHOSE stay chosen when only the window moves ────
// Reported from the restaurant (Patryk, 2026-09-30): "if I have a reservation
// assigned but I change the time it reassigns though. When Optimizer is on. It
// cannot work like that." Every drag-drop, every Assign (ManualModal always
// saves `locked: true`) and every walk-in is `_locked`, the flag `applyOpt`
// reads as "copy these tables through". `doSaveEdit`'s `unlockForOpt` cleared
// it on ANY save that changed a placement input, the time included, so the
// optimiser re-chose the tables and the save then locked the booking again on
// whatever it was handed. With the optimiser off, `findFreeSlot` re-chose them.
//
// Patryk's rule: a hand-placed booking keeps its tables through an edit that
// moves only its WINDOW (the time, the length, a revival, an un-seat). A booking
// in the way that the optimiser may move is moved (`replacePinnedClashes`, the
// seated rule); a locked or seated one, or a table block, refuses the save by
// name (`handKeptRefusal`). A change to what the tables were chosen FOR (the
// party size, the date, the zone, the preferred tables) still re-places it, as
// an explicit Clear or a new pick does. Optimiser-placed bookings are left to
// the optimiser: `applyOpt` re-places every unlocked booking on every save of
// its day, so keeping one for a single save would be undone by the next.
//
// Each test agrees with `needsR` in `doSaveEdit` term for term (`size` against
// `Number(f.size)||2`, the raw preference, the sorted preferred tables), so
// "nothing but the window moved" means the same thing to both.
export function keepsHandTables(orig,draft){
  if(!orig||!draft||orig._locked!==true) return false;
  if(!(orig.tables||[]).length) return false;
  if(draft.status!=="confirmed"&&draft.status!=="pending") return false;
  if((Number(draft.size)||2)!==orig.size) return false;
  if(draft.date!==orig.date||draft.preference!==orig.preference) return false;
  function key(t){return Array.isArray(t)?t.slice().sort().join(","):"";}
  return key(draft.preferredTables)===key(orig.preferredTables);
}
// THE question every site asks (the save, the form's availability scan and its
// Tables row): will this save carry the booking's tables through? Pinned by the
// draft's STATUS, or kept because a person placed them. One function, because
// the preview and the save disagreeing is the defect this file keeps recording.
export function tablesKept(orig,draft,hasManual,cleared){
  if(tablesPinned(draft&&draft.status,hasManual,cleared)) return true;
  if(hasManual||cleared) return false;
  return keepsHandTables(orig,draft);
}
// Which of `tables` a table block covers during [s,e). Unbuffered: a block's
// window was chosen by hand, and `getBlockSlots` is never padded.
export function blockedTablesAt(tables,blocks,date,s,e){
  const busy=getBusy(getBlockSlots(blocks||[],date),s,e);
  return (tables||[]).filter(function(t){return busy.has(t);});
}
// Why a save that keeps hand-placed tables cannot land: a table is blocked for
// the new window, or a party that cannot be moved holds one. Null when it can.
// `list` is the day AFTER the save's own pass, so the parties the optimiser (or
// `replacePinnedClashes`) could move are already gone from the clash list.
export function handKeptRefusal(list,date,id,blocks){
  const b=(list||[]).find(function(x){return x.id===id;});
  if(!b) return null;
  const s=toMins(b.time);
  const blocked=blockedTablesAt(b.tables,blocks,date,s,s+(Number(b.duration)||90));
  if(blocked.length) return (blocked.length>1?"Tables "+blocked.join("+")+" are":"Table "+blocked[0]+" is")+" blocked at that time. Assign different tables.";
  const locked=pinnedClashParties(list,date,id).locked;
  return locked.length?pinnedClashRefusal(locked[0]):null;
}
// v18.3.4: `keptRefusal`, what Save will say about tables it keeps, asked before
// Save, moved to lib/booking-save.js, where it reads the save's own window
// (`editWindow`) instead of a copy of it.
// C3: seating never asked whether the table still had somebody at it. The two
// parties then hold the same table with both bookings `isLocked`, which is the
// one clash `applyOpt` cannot separate and the reconciler deliberately leaves
// alone — so nothing moves, and until v17.11.0's ClashBanner nothing said so
// either. `applySeatedShift` looks at the same overlap but only to decline to
// SHIFT the time; it seats the party regardless.
//
// Only a party that is actually SEATED counts. A confirmed booking later in the
// evening is the optimiser's problem and it has one (the displacement guard);
// somebody physically at the table is a question only a person can answer.
export function seatClashParties(tables,date,id,list){
  var ids=Array.isArray(tables)?tables:[];
  if(!ids.length) return [];
  var out=[];
  (list||[]).forEach(function(o){
    if(!o||o.id===id||o.date!==date||o.status!=="seated") return;
    var shared=(o.tables||[]).filter(function(t){return ids.indexOf(t)>=0;});
    if(shared.length) out.push({booking:o,tables:shared});
  });
  return out;
}
// The fields a seated→completed transition writes, as one place rather than
// two. `updateStatus` has computed these inline since v16.2.0 and the seat-clash
// prompt's "Complete them & seat" needs exactly the same arithmetic — a second
// copy of the truncation rule is how the two would stop agreeing about what a
// finished visit lasted.
export function completedSeatedPatch(b,today,nowM){
  var actual=Math.max(15,seatedElapsed(b,today,nowM));
  return {status:"completed",duration:actual,customDur:actual,stayedMin:actual};
}
// ── v18.0.0 session 8 (C): are these tables still usable for this window? ────
// The question a save has to ask when it changes a booking's WINDOW without
// changing anything `needsR` looks at — a length edit, a revival from
// cancelled/completed, the un-seat restore. Same slot construction as
// `findFreeSlot` (completed excluded, blocks included, turnaround padding via
// bookEnd/padEnd), so "free" means the same thing to both.
export function tablesFreeFor(list,date,id,tables,s,e,blocks){
  var ids=Array.isArray(tables)?tables:[];
  if(!ids.length) return false;
  var slots=(list||[]).filter(function(b){
    return b&&b.date===date&&b.status!=="cancelled"&&b.status!=="completed"&&b.id!==id&&(b.tables||[]).length>0;
  }).map(function(b){return {tables:b.tables,s:toMins(b.time),e:bookEnd(b)};});
  if(blocks) slots=slots.concat(getBlockSlots(blocks,date));
  return canAssign(ids,slots,s,padEnd(e));
}
// C2: a booking with no table could be seated, from every door — and once
// seated it is `isLocked`, which `applyOpt` reads as "copy its tables through",
// so a locked booking holding `[]` is never placed again by anything. The party
// is at a table nobody recorded, the floor plan shows the room emptier than it
// is, and no later pass corrects it. Refused at the door instead, with the
// thing to do rather than a silent no-op.
//
// Only the TRANSITION is refused, never a later save of a booking already in
// that state: the app declines to create the anomaly, and declines to hold
// somebody's notes edit hostage to one that already exists.
export function seatRefusal(b){
  if(!b) return null;
  if(!(b.tables||[]).length) return "Assign a table before seating this booking.";
  return null;
}
// The refusal when a pinned party no longer fits the tables it is sitting at
// (Patryk chose refuse over warn: the guests are already there, so the app
// cannot quietly decide the arithmetic is close enough). `comboCapBest` is the
// capacity rule the manual picker already uses, so the form's own Assign button
// is the way through. Null when it fits — and null when there are no tables at
// all, which is a different sentence and a different refusal.
export function seatedFitRefusal(size,tables){
  var ids=Array.isArray(tables)?tables:[];
  if(!ids.length) return null;
  var cap=comboCapBest(ids);
  if(cap>=size) return null;
  return "Party of "+size+" doesn't fit "+(ids.length>1?"tables ":"table ")+ids.join("+")+" (seats "+cap+"). Assign tables that seat "+size+".";
}
// Who does a pinned booking now clash with, and can they be moved? Split,
// because the two answers are different sentences: an unlocked booking is
// re-placed AROUND the party that is already sitting down, and a locked or
// seated one is refused by name — there is nowhere to put a second party that
// is also already at its table.
export function pinnedClashParties(list,date,pinnedId){
  var out={locked:[],movable:[]};
  findClashes(list,date).forEach(function(c){
    if(c.a!==pinnedId&&c.b!==pinnedId) return;
    var otherId=c.a===pinnedId?c.b:c.a;
    var other=(list||[]).find(function(b){return b.id===otherId;});
    if(!other) return;
    (isLocked(other)?out.locked:out.movable).push({booking:other,tables:c.tables});
  });
  return out;
}
// `tables` can legitimately be EMPTY — see findClashes: two bookings can need
// the same physical join without sharing a table id. "Table  is also held by"
// is a sentence with no table in it, so the wording branches rather than
// interpolating whatever came back.
export function pinnedClashRefusal(entry){
  if(!entry||!entry.booking) return null;
  var b=entry.booking;
  var t=(entry.tables||[]).join("+");
  return (t?("Table "+t+" is"):"Those tables are")+" also held by "+(b.name||"another booking")
    +(b.time?(" at "+b.time):"")+", who is "+(b.status==="seated"?"seated":"locked to it")
    +". Assign different tables.";
}
// Re-place whatever a pinned save displaces, newest first — `reconcile`'s own
// tie-break, so the manual and the automatic path choose the same booking to
// move and a second device reconciling the same data agrees.
//
// With the optimiser ON this is already done by the time it runs (`applyOpt`
// treats a seated booking as locked and places everyone else around it), so
// this is what makes the OFF path give the same answer instead of saving the
// clash and leaving the reconciler to move somebody 400ms later under a toast
// that says "after syncing". A booking it cannot place comes back with no
// tables, which is the existing displacement refusal's input.
//
// Returns its INPUT array when nothing moved (the v17.14.0 identity contract).
export function replacePinnedClashes(list,date,pinnedId,blocks,autoOptimizerState){
  var next=list;
  var guard=0;
  while(guard++<8){
    var movable=pinnedClashParties(next,date,pinnedId).movable;
    if(!movable.length) break;
    var pick=movable.map(function(e){return e.booking;})
      .sort(function(a,b){return (b.updatedAt||0)-(a.updatedAt||0)||(a.id<b.id?1:-1);})[0];
    var after=bookingsAfterAction(next,date,blocks,pick.id,true,autoOptimizerState);
    if(after===next) break; // it cannot be moved; the refusal below names it
    next=after;
  }
  return next;
}
export function findFreeSlot(bookings,date,time,size,pref,dur,blocks,editId,prefTables){
  // v16.0.0 follow-up: completed excluded — a completed visit's table is free.
  var slots=bookings.filter(function(b){return b.date===date&&b.status!=="cancelled"&&b.status!=="completed"&&b.id!==editId&&(b.tables||[]).length>0;}).map(function(b){return {tables:b.tables,s:toMins(b.time),e:bookEnd(b)};});
  if(blocks) slots=slots.concat(getBlockSlots(blocks,date));
  var s=toMins(time),e=padEnd(s+dur);
  var pt=Array.isArray(prefTables)?prefTables:[];
  if(pt.length>0&&canAssign(pt,slots,s,e)&&comboOk(pt,pref||"auto")&&comboCap(pt)>=size) return pt;
  var tables=findBest(size,pref||"auto",s,e,slots);
  // v18.3.1 (Patryk): a stated preference is a WISH, on every path. This fell
  // back to any zone only for "auto", so with the optimiser off (today, after
  // the cutoff) an indoor party was refused when indoor was full, while on any
  // other day `_runGreedy`'s findBestAny seated it outdoors: measured on DEV,
  // 11 guests wanting indoor were offered outdoor for tomorrow and refused for
  // tonight. The preferred zone is still tried first (findBest above); a party
  // seated outside it is flagged instead (`offZone`).
  // /code-review: and the guest's own preferred tables come before any other
  // table outside that zone. The check above tests them against the zone, so
  // with indoor full a regular's outdoor favourite lost to whatever
  // findBestAny picked.
  if(!tables&&pt.length>0&&canAssign(pt,slots,s,e)&&comboOk(pt,"auto")&&comboCap(pt)>=size) tables=pt;
  if(!tables) tables=findBestAny(size,s,e,slots);
  return tables;
}
// ── v18.3.1: a party seated outside the zone it asked for ───────────────────
// True when the booking wanted indoor or outdoor and holds tables that are not
// all in that zone. The timeline rail and the List card flag it, and a save
// that lands a party there says so (`offZoneNote`).
// Only tables the layout HAS count (/code-review): `isIn` reads an unknown id as
// outdoor, so a booking left on a renamed indoor table read "Wanted indoor,
// seated outdoor" while it sat in the Unplaced row with no real table at all.
export function offZone(b){
  const p=b&&b.preference,t=b&&b.tables;
  if((p!=="indoor"&&p!=="outdoor")||!Array.isArray(t)||!t.length) return false;
  if(!t.every(function(id){return ALL_TABLES.some(function(x){return x.id===id;});})) return false;
  return p==="indoor"?!isAllIn(t):!isAllOut(t);
}
function offZoneSeat(b){
  const other=b.preference==="indoor"?"outdoor":"indoor";
  const all=b.preference==="indoor"?isAllOut(b.tables):isAllIn(b.tables);
  return (all?"":"partly ")+other;
}
// "Wanted indoor, seated outdoor" — the flag's name and tooltip.
export function offZoneLabel(b){
  return offZone(b)?"Wanted "+b.preference+", seated "+offZoneSeat(b):"";
}
// "Seated outdoor: indoor was full." — appended to the save toast.
export function offZoneNote(b){
  return offZone(b)?"Seated "+offZoneSeat(b)+": "+b.preference+" was full.":"";
}
// v17.14.0: did this pass actually change anything? Element-wise, in order, on
// `undoKey`'s field set — which is deliberately the SAME set `dayBookingsSig`
// compares, because v17.10.2 learned that a gate NARROWER than the pass it
// guards silently discards work: that version's first attempt compared
// `id:tables` alone and threw away both the `duration` extension
// `syncLiveDurations` writes and the `_conflict` flag `applyOpt` writes. Every
// field either of those two touches is in UNDO_FIELDS, which is what makes this
// compare exactly as wide as the transform.
//
// Order differences count as a change. Nothing in this module reorders, so the
// branch is unreachable today; treating it as changed is the conservative
// direction if something ever does.
function sameBookings(a,b){
  if(a===b) return true;
  if(!Array.isArray(a)||!Array.isArray(b)||a.length!==b.length) return false;
  for(var i=0;i<a.length;i++){
    var x=a[i],y=b[i];
    if(x===y) continue;
    if(!x||!y) return false;
    if(x.id!==y.id) return false;
    if(undoKey(x)!==undoKey(y)) return false;
  }
  return true;
}
// Drop-in replacement for applyOpt() in user-triggered actions. Respects the
// autoOptimizer state for today. When ON → applyOpt as usual. When OFF → keep
// all existing tables untouched; only reassign `changedId` if forceReassign.
//
// ── v17.14.0: a no-op returns its INPUT ARRAY, not a copy ────────────────────
// This function used to return a fresh array whether or not the pass changed
// anything, which is the root cause behind the v15.6.1 reconciliation effect
// spinning forever (fixed at ONE call site in v17.10.2, by comparing
// `dayBookingsSig` before dispatching). Every other `useEffect` that depends on
// `bookings` and calls this was one line away from reintroducing the same loop
// with no warning, and the sibling manual branch survived only by accident —
// it happens to break with `next === prev`, and React bails out of identical
// state.
//
// Fixing it here removes the bug class for all 29 call sites at once: a caller
// can now compare identity and trust it. Callers must keep treating the result
// as immutable — none of them mutates it today (all read via map/filter/find),
// and the returned array may now BE the caller's own input.
export function bookingsAfterAction(updatedBks,date,blocks,changedId,forceReassign,autoOptimizerState){
  const now=new Date();const today=todayStr(now);const nowM=nowMinutes(now);
  var synced=syncLiveDurations(updatedBks,today,nowM);
  var out=computeAfterAction(synced,date,blocks,changedId,forceReassign,autoOptimizerState);
  return sameBookings(out,updatedBks)?updatedBks:out;
}
function computeAfterAction(synced,date,blocks,changedId,forceReassign,autoOptimizerState){
  // v18.17.0 (I): a save keeps what the Optimiser placed unless that costs a seat.
  if(optimizerActiveFor(date,autoOptimizerState)) return applyOptKeep(synced,date,blocks);
  // OFF path: preserve everyone's tables.
  // v19.0.1 phase 3: the changed booking's `_conflict` is derived from its
  // tables on the way out (`flagged`), as `applyOpt` writes it. The OFF
  // branches returned it untouched, so a booking the reconciler had taken off
  // its table (`tables: []`, `_conflict: true`) and that was then given one in
  // the form kept the flag, and was drawn on its table AND in the Unplaced row
  // (Rick, 2026-12-01, measured from the backup). `applyEdit` now clears it for
  // a hand-picked set itself; this is the belt, so no writer can leave a placed
  // booking flagged. Only the changed booking: nobody else's flag is this save's.
  var flagged=function(b){
    if(b.id!==changedId||b.date!==date||!isActive(b)) return Object.assign({},b);
    var c=!(b.tables||[]).length;
    return b._conflict===c?Object.assign({},b):Object.assign({},b,{_conflict:c});
  };
  if(!changedId||!forceReassign) return synced.map(flagged);
  // Find a slot for changedId without touching others
  var target=synced.find(function(b){return b.id===changedId;});
  if(!target||target.date!==date||!isActive(target)) return synced.map(flagged);
  if(isLocked(target)&&(target.tables||[]).length>0) return synced.map(flagged);
  var tables=findFreeSlot(synced.filter(function(b){return b.id!==changedId;}),date,target.time,target.size||2,target.preference||"auto",target.duration||90,blocks,null,target.preferredTables);
  return synced.map(function(b){
    if(b.id===changedId) return Object.assign({},b,{tables:tables||[],_conflict:!tables||!tables.length});
    return Object.assign({},b);
  });
}

// ── Undo support (v17.4.0) ────────────────────────────────────────────────────
// An action (edit / delete / cancel) runs bookingsAfterAction, which may ALSO
// move other bookings' tables when the optimizer reshuffles. Undo therefore has
// to put back more than the booking the user acted on — but NOT the whole day:
// rewriting bookings the action never touched would widen the window in which
// undo can clobber another device's concurrent edit (the lost-write class the
// v15.2.0–v16.0.0 CAS arc exists to prevent).
//
// `undoSnapshots(prev,next)` returns exactly those bookings that `next` changed or
// removed, each as it was and as the action left it: {id, before, after}, `after`
// null for one that was removed (v19.3.0, #21). What is put back of them, and when
// it cannot be, is `takeBack`'s (lib/delete-undo.js).
//
// The compared field set is the table's (v18.3.4): `UNDO_FIELDS` is every row of
// `BOOKING_FIELDS` (booking-fields.js) marked `undo`, and each row that is not
// says why on its own line — `updatedAt` is per-write metadata (a server echo
// must not read as a change), `history` grows on every write.
// v17.10.2 (/code-review): the separators are ASCII control characters, not "|"
// and "+". Those were reachable FROM THE DATA — a table id only has to avoid
// "|" (`idOk` in LayoutSettings.jsx), so a venue naming a joined table "1+2"
// made `["1+2"]` and `["1","2"]` the same key, and `notes` is free text that can
// contain either. A collision reads as "nothing changed": for undo that means a
// snapshot is never taken, for `dayBookingsSig` below that a real reshuffle is
// discarded. The key is only ever compared — never stored, never shown.
//
// v17.16.6 (CT-2A-11): that comment used to end "No text field in the app can
// produce a control character", and **it was an assertion nothing enforced and
// nothing was true of**. `notes` is a `<textarea>`, `sanitize` writes
// `b.notes || ""` verbatim, and a paste carries whatever bytes it carries. The
// choice was to make the sentence true or to delete it; making it true is now
// `escSep` below, so the guarantee is a property of this function rather than a
// claim about the rest of the app — which is the version of it that cannot rot
// when somebody adds a field.
//
// **It ESCAPES rather than strips, and that distinction is the whole fix.**
// Stripping the separator bytes out of each value would close the boundary-shift
// collision by opening an identical one a character away: `"a\u001fb"` and
// `"ab"` would map to the same key, so an edit between them reads as "nothing
// changed" — the very failure this exists to prevent, differing only in which
// pair of values triggers it. Caret escaping is injective, so no two distinct
// field sets can share a key at all, and the cost is nothing.
//
// The escape prefix is \u001b (ESC, the natural choice and outside the four
// separators), and it escapes ITSELF first by being inside the replaced range:
// every \u001b in the output is a prefix, never data. `+0x40` is caret notation
// — \u001b..\u001f map to [ \ ] ^ _ — so a decoder is unambiguous even though
// nothing decodes: the key is compared, and injectivity is the only property
// asked of it.
const K_ARR="\u001f", K_FLD="\u001e", K_REC="\u001d", K_LST="\u001c";
// `no-control-regex` exists to catch a control character that got into a pattern
// by ACCIDENT — a pasted byte, a mistyped escape. Here the characters are the
// entire subject: this is the one regex in the app whose job is to find them.
// Disabled with the reason rather than worked around, because every alternative
// is worse: a char-by-char loop runs on every field of every booking through
// `dayBookingsSig`, and `new RegExp("[\\u001b-\\u001f]")` is flagged by the same
// rule while hiding the range from a reader.
// eslint-disable-next-line no-control-regex
const SEP_RE=/[\u001b-\u001f]/g;
function escSep(v){
  return String(v).replace(SEP_RE,function(c){
    return "\u001b"+String.fromCharCode(c.charCodeAt(0)+0x40);
  });
}
// One field's value, as the key compares it and as an Undo does (`takeBack`).
export function undoValue(v){
  // /code-review: the null/undefined collapse is `join`'s and had to be kept.
  // `Array.prototype.join` renders a null or undefined element as the EMPTY
  // STRING, while `escSep` reaches it through `String(v)` and renders the word
  // "null" — so swapping the join for a map silently made `tables: [null]` and
  // `tables: ["null"]` one key. That is a NEW collision, in the function this
  // version exists to remove one from, and it was asymmetric with the very
  // next line, which has always spelled the two out. RTDB returns a sparse
  // array as `["1A", null, "2"]` and `sanitize` only checks `Array.isArray`,
  // so the null side is reachable; a table named "null" is permitted by
  // `idOk`. Rare together, and the point is that the escape had to be a pure
  // ADDITION to the old key, not a re-spelling of it.
  if(Array.isArray(v)) return v.slice().sort().map(function(x){
    return (x===undefined||x===null)?"":escSep(x);
  }).join(K_ARR);
  return (v===undefined||v===null)?"":escSep(v);
}
function undoKey(b){
  return UNDO_FIELDS.map(function(k){return undoValue(b[k]);}).join(K_FLD);
}
export function undoSnapshots(prev,next){
  var nextById={};
  (next||[]).forEach(function(b){ if(b&&b.id!=null) nextById[b.id]=b; });
  var out=[];
  (prev||[]).forEach(function(b){
    if(!b||b.id==null) return;
    var after=nextById[b.id]||null;
    // removed by the action, or its compared fields changed
    if(!after||undoKey(after)!==undoKey(b)) out.push({id:b.id,before:b,after:after});
  });
  return out;
}

// ── Validation / efficiency check ─────────────────────────────────────────────
export function verifyClean(bookings,date){
  var day=bookings.filter(function(b){return b.date===date&&isActive(b)&&(b.tables||[]).length>0;});
  for(var i=0;i<day.length;i++){for(var j=i+1;j<day.length;j++){var a=day[i],b=day[j];var as=toMins(a.time),ae=as+a.duration,bs=toMins(b.time),be=bs+b.duration;if(!overlaps(as,ae,bs,be)) continue;if(!canAssign(b.tables,[{tables:a.tables,s:as,e:ae}],bs,be)) return false;}}
  return true;
}
// v17.11.0: the PAIRS behind findConflicts — who clashes with WHOM, on which
// tables, over which minutes. This is the same pair-scan verifyClean and
// findConflicts already ran; it just stops throwing away the pairing.
//
// The id SET was enough for the only consumer there had ever been — the
// reconciliation effect picks one booking out of the set and relocates it, and
// does not care what it collided with. Drawing the clash needs the other half:
// a block must say "double-booked with Rita Camps on table 3", and a strip row
// is about a PAIR, not about a booking. Neither sentence is recoverable from
// `["p","r"]`.
//
// Unbuffered, deliberately, like the two functions it replaces the loop of —
// turning the turnaround setting on must never make an already-booked day
// start reporting clashes (see the v17.6.0 scope note above).
//
// `tables` is the INTERSECTION, which is the shared table in the ordinary case
// and EMPTY in the other one: canAssign also rejects a pair when each booking
// takes two or more tables from the same join cluster, since they would need
// the same physical join, and those two sets need not intersect. That case is
// unreachable in the DEFAULT layout by pigeonhole — its biggest cluster is
// three tables and two 2-subsets of a 3-set always share a member — but a join
// group of FOUR is a legitimate Settings → Layout edit, so it is reachable in a
// custom layout and pinned in the tests. Callers must handle an empty array
// rather than assume there is always a table id to name: "both on table N" is
// otherwise a sentence with no N in it. See ClashBanner's fallback wording.
export function findClashes(bookings,date){
  return clashScan(bookings,date,false);
}
// v17.14.0 (/code-review follow-up): the one scan, with the pair-building made
// optional. `findConflicts` wants ids and nothing else, and it runs inside the
// reconciliation loop — up to 20 times per dirty date, on every settled
// snapshot — so building an object and running an Array.filter intersection per
// clashing pair for it to discard is work done in the hottest path this
// function has. `idsOnly` skips both; the loop and its two rejection tests are
// shared, which is what keeps findClashes' tests a proof of BOTH contracts.
function clashScan(bookings,date,idsOnly){
  var day=bookings.filter(function(b){return b.date===date&&isActive(b)&&(b.tables||[]).length>0;});
  var out=[];var hit=idsOnly?{}:null;
  for(var i=0;i<day.length;i++){for(var j=i+1;j<day.length;j++){
    var a=day[i],b=day[j];
    var as=toMins(a.time),ae=as+a.duration,bs=toMins(b.time),be=bs+b.duration;
    if(!overlaps(as,ae,bs,be)) continue;
    if(canAssign(b.tables,[{tables:a.tables,s:as,e:ae}],bs,be)) continue;
    if(idsOnly){hit[a.id]=true;hit[b.id]=true;continue;}
    var bt=b.tables||[];
    var shared=(a.tables||[]).filter(function(t){return bt.indexOf(t)>=0;});
    out.push({a:a.id,b:b.id,tables:shared,from:Math.max(as,bs),to:Math.min(ae,be)});
  }}
  return idsOnly?Object.keys(hit):out;
}
// The stable identity of ONE clash pair, for anything that has to remember a
// particular clash across renders — today that is the strip's per-row dismissal
// Set, which is keyed by pair rather than by booking so that dismissing
// "Pau vs Rita" does not also silence "Rita vs a third party".
//
// The separator is a control character, not "|" or "+", for the reason `undoKey`
// learned in v17.10.2: a separator reachable FROM THE DATA is a collision
// waiting to happen. Booking ids are `[0-9a-z]` from `genId`, but a recurring
// occurrence id is `"r" + ruleId + "_" + date`, so "_" and "-" are already
// spoken for and the next id format is not something this function gets to know
// about. Written as the ESCAPE and never as the raw byte: a literal 0x1F in
// source is invisible in every editor, grep and diff — the same class of trap
// as the HTML entity that hid from v17.9.0's glyph sweep.
//
// It lives HERE and not in ClashBanner because a component file that also
// exports a plain function trips `react-refresh/only-export-components`, which
// is a lint ERROR and a hard CI gate — the trap Icons.jsx's StatusIcon note
// already records. It also belongs here on the merits: the id of a clash is a
// property of the clash, not of the banner that happens to list it.
export function clashRowId(c){return c.a+"\u001f"+c.b;}
// v17.14.0 (/code-review follow-up): merge overlapping [from,to) minute spans.
//
// `clashSpans` (App.jsx) emitted one band per PAIR, so three bookings all
// clashing on one table drew three coincident bands stacked on the same pixels
// — three times the paint for one fact, and any future opacity on the band
// would have compounded per pair and made a three-way clash a different colour
// from a two-way one.
//
// Touching spans merge (`from <= to`), not just strictly overlapping ones: two
// clashes that meet at 20:30 are one continuously-contested stretch of that
// row, and drawing them as two bands separated by a zero-width seam is a
// rendering artefact rather than information. Input is not mutated.
export function mergeSpans(spans){
  if(!spans||spans.length<2) return spans||[];
  var s=spans.slice().sort(function(a,b){return a.from-b.from||a.to-b.to;});
  var out=[{from:s[0].from,to:s[0].to}];
  for(var i=1;i<s.length;i++){
    var last=out[out.length-1],cur=s[i];
    if(cur.from<=last.to){ if(cur.to>last.to) last.to=cur.to; }
    else out.push({from:cur.from,to:cur.to});
  }
  return out;
}
// v15.6.1: the ids version of verifyClean's pair-scan — returns every booking
// involved in a same-table overlap on `date` (active, assigned-tables only).
// Used by App.jsx's post-sync reconciliation to pick which booking to relocate
// when the optimiser is OFF.
// v17.11.0: derived from findClashes rather than repeating its loop a third
// time. The contract is unchanged (a deduped id array) and its tests are what
// prove that. verifyClean keeps its own copy on purpose — it short-circuits at
// the first clash, and it runs over every active date on every settled
// snapshot, so making it build a pair list it then throws away would be a real
// cost for no gain.
// v17.14.0: which is exactly what THIS function was then doing. It shares the
// loop with findClashes but takes the ids-only path, so no pair object and no
// intersection filter is built for data it discards — the reconciler calls it
// up to 20 times per dirty date.
export function findConflicts(bookings,date){
  return clashScan(bookings,date,true);
}
// ── checkInefficent: could a party sit at fewer tables? ─────────────────────
// The cheap half of the "Tables could be reshuffled" notice (the confirming
// half is `reshuffleFrees`, manual-assign.js, which runs Reshuffle's own pass).
// v19.0.1 phase 1: an unlocked placed party is asked `_fewerFree` against what
// the optimiser works around (`_othersOf`: every other placed party, locked,
// seated and completed included, and the day's blocks, each to `bookEnd`).
// Before, it saw the unlocked parties alone, so a table a locked party or a
// block held looked free and the notice offered a Reshuffle that moved nobody
// (measured: a 4 on 1+2 beside a locked 2 on table 9).
// The turnaround buffer only lengthens what is busy, so it can take a
// suggestion away and never add one: a day booked back-to-back is still never
// flagged by switching it on.
export function checkInefficent(bookings,date,blocks){
  var placed=_placedOn(bookings,date);
  var base=blocks?getBlockSlots(blocks,date):[];
  return placed.some(function(b){
    if(b.status==="completed"||isLocked(b)) return false;
    return _fewerFree(b,_othersOf(b,placed,base));
  });
}

// ── Phase C1 helpers ─────────────────────────────────────────────────────────
// Five helpers consolidated from component files / App.jsx. Each was either
// duplicated across files or buried inside a closure. Moving them here makes
// them testable in isolation and removes a class of "which copy is canonical?"
// confusion. Style intentionally matches the rest of this module (var, no
// JSX) — modernisation comes in Phase C3.

// Current local time as "HH:MM" — module-level convenience for any caller
// that needs "right now" formatted as a clock string. Previously inlined in
// App.jsx and WalkinForm (`localNowTime`).
export function nowTime(){return toTime(nowMinutes());}

// Sort priority for the day-list view: seated first (most operationally
// urgent), then confirmed (upcoming), pending (awaiting confirmation, v17.0.0),
// completed (already left), cancelled.
// Previously inlined in ListView. Pure function of the status string.
export function statusOrder(s){return s==="seated"?0:s==="confirmed"?1:s==="pending"?2:s==="completed"?3:4;}

// Position-percentage helper for the timeline grid — converts a clock-minutes
// value into a CSS `left` percentage relative to the open–close span. The
// total span is computed internally from OPEN/GRID_CLOSE, so callers pass
// only the minute they want positioned. Previously inlined in TimelineView,
// where it closed over a derived `totalMins` constant.
export function pct(mins){var totalMins=(GRID_CLOSE-OPEN)*60;return ((mins-OPEN*60)/totalMins)*100+"%";}

// Live duration for the Gantt bar width on the timeline. For a seated
// booking, returns max(15, elapsed-since-seating) so the bar always shows at
// least 15 min and grows as the party stays. For non-seated, returns the
// stored duration. Previously inlined in TimelineView as a closure over
// `nowMins`. NB: ListView's similarly-shaped inline `liveDur` has different
// semantics (pinned-to-plan end-time) and is intentionally NOT consolidated
// here — that lives in ListView and is a separate concern.
// v17.16.2 (CT-2B-02): `nowMins-toMins(b.time)` mixed axes, so a seated booking
// on ANY past date measured negative and clamped to the 15-minute floor — a
// party an hour into their meal drawn as a fifteen-minute block. Bounded by
// pastCloseMins for syncLiveDurations' reason: past its own day's close a
// booking shows its STORED duration, which auto-complete has already frozen at
// the close, rather than growing without limit.
export function liveBarDur(b,nowMins,today){
  // Same liveness test as syncLiveDurations, so the bar drawn and the duration
  // stored can never disagree: a booking the writer will not touch shows the
  // value the writer left.
  if(b&&b.status==="seated"&&seatedIsLive(b,today,nowMins)){
    return Math.max(15,seatedElapsed(b,today,nowMins));
  }
  return b?b.duration:0;
}

// Capacity of a chosen subset of table ids using "best-subset greedy"
// matching. Algorithm: exact-match in VALID_COMBOS wins; otherwise find the
// largest VALID_COMBO entirely contained in `ids` and add the standalone
// capacities of any leftover ids; falls back to sum-of-standalones if no
// containing combo exists. Previously duplicated as `getCapOf` in
// ManualModal and WalkinForm. PrefPickerModal uses the simpler `comboCap`
// (also exported above) which has no greedy branch — by design, since for
// soft-hint preferences we don't need partial-match scoring.
export function comboCapBest(ids){
  if(ids.length===0) return 0;
  var k=ids.slice().sort().join("|");
  var c=VALID_COMBOS.find(function(x){return x.ids.slice().sort().join("|")===k;});
  if(c) return c.cap;
  var bestCap=0;var bestIds=[];
  VALID_COMBOS.forEach(function(combo){
    if(combo.ids.length<=ids.length&&combo.ids.every(function(id){return ids.includes(id);})&&combo.cap>bestCap){
      bestCap=combo.cap;
      bestIds=combo.ids;
    }
  });
  if(bestIds.length>0){
    var rem=ids.filter(function(id){return !bestIds.includes(id);});
    return bestCap+rem.reduce(function(a,id){var t=ALL_TABLES.find(function(x){return x.id===id;});return a+(t?t.capacity:0);},0);
  }
  return ids.reduce(function(a,id){var t=ALL_TABLES.find(function(x){return x.id===id;});return a+(t?t.capacity:0);},0);
}

// ── Range stats (v16.3.0) ─────────────────────────────────────────────────────
// Aggregate booking metrics over an inclusive date range [fromDate, toDate]
// (ISO date strings). Pure; one pass over the bookings list. Cancelled bookings
// are excluded from covers/bookings/table/hour tallies (matching daySummary);
// no-shows are counted separately (`isNoShow`, booking-fields.js).
//   totalCovers, totalBookings, avgParty
//   activeDays (distinct dates with ≥1 booking) + avgCoversPerDay
//   hours: [{hour, covers}] sorted busiest-first
//   tables: [{id, bookings, covers}] sorted by bookings desc
//   noShows
export function rangeStats(bookings,fromDate,toDate){
  var day=(bookings||[]).filter(function(b){return b&&b.date>=fromDate&&b.date<=toDate;});
  var active=day.filter(function(b){return b.status!=="cancelled";});
  var totalCovers=0,totalBookings=active.length;
  var byHour={},byTable={},dates={},noShows=0;
  day.forEach(function(b){
    if(isNoShow(b)) noShows++;
  });
  active.forEach(function(b){
    var size=Number(b.size)||2;
    totalCovers+=size;
    dates[b.date]=true;
    var h=Math.floor(toMins(b.time)/60);
    if(!byHour[h]) byHour[h]=0;
    byHour[h]+=size;
    (b.tables||[]).forEach(function(id){
      if(!byTable[id]) byTable[id]={id:id,bookings:0,covers:0};
      byTable[id].bookings+=1;byTable[id].covers+=size;
    });
  });
  var activeDays=Object.keys(dates).length;
  var hours=Object.keys(byHour).map(function(h){return {hour:Number(h),covers:byHour[h]};}).sort(function(a,b){return b.covers-a.covers;});
  var tables=Object.keys(byTable).map(function(id){return byTable[id];}).sort(function(a,b){return b.bookings-a.bookings||b.covers-a.covers;});
  return {
    totalCovers:totalCovers,
    totalBookings:totalBookings,
    avgParty:totalBookings?Math.round((totalCovers/totalBookings)*10)/10:0,
    activeDays:activeDays,
    avgCoversPerDay:activeDays?Math.round(totalCovers/activeDays):0,
    hours:hours,
    tables:tables,
    noShows:noShows
  };
}

// ── Day summary (v14.6.0) ─────────────────────────────────────────────────────
// Covers (guests) for one date, broken down by hour and by the two editable
// shifts. Covers = Σ booking.size over NON-cancelled bookings (cancelled excluded
// to match the header's dayCount; completed kept — they're still covers served).
// Each booking is bucketed by its START hour. Shift split: Afternoon = start hour
// < splitHour, Evening = start hour >= splitHour. Pure; reuses toMins.
export function daySummary(bookings,date,splitHour){
  var day=(bookings||[]).filter(function(b){return b&&b.date===date&&b.status!=="cancelled";});
  var byHour={};
  var totalCovers=0;
  var aCovers=0,aCount=0,eCovers=0,eCount=0;
  var seatedCount=0,seatedCovers=0,upcomingCount=0; // v14.8.0: live status-bar tallies
  day.forEach(function(b){
    var size=Number(b.size)||2;
    var h=Math.floor(toMins(b.time)/60);
    totalCovers+=size;
    if(!byHour[h]) byHour[h]={covers:0,count:0};
    byHour[h].covers+=size;byHour[h].count+=1;
    if(h<splitHour){aCovers+=size;aCount+=1;}else{eCovers+=size;eCount+=1;}
    if(b.status==="seated"){seatedCount+=1;seatedCovers+=size;}else if(b.status==="confirmed"||b.status==="pending"){upcomingCount+=1;} // v17.0.0: pending counts as upcoming
  });
  var hours=Object.keys(byHour).map(Number).sort(function(a,b){return a-b;}).map(function(h){
    return {hour:h,covers:byHour[h].covers,count:byHour[h].count};
  });
  return {
    totalCovers:totalCovers,
    totalBookings:day.length,
    hours:hours,
    afternoon:{covers:aCovers,count:aCount},
    evening:{covers:eCovers,count:eCount},
    seated:{count:seatedCount,covers:seatedCovers}, // v14.8.0 — live occupancy
    upcoming:{count:upcomingCount}                  // v14.8.0 — confirmed (not yet seated)
  };
}

// ── The day's deposits (v18.5.0) ──────────────────────────────────────────────
// What one date's bookings carry as deposits, split by what became of the
// booking. HELD is a deposit on a booking that still stands: pending,
// confirmed, seated or completed. FORFEITED is one on a cancelled booking, a
// no-show included (a no-show is stored as cancelled).
//
// The app has no refund field. A deposit handed back to a guest who cancelled
// counts as forfeited here until somebody takes it off the booking, and the
// line cannot say otherwise.
//
// Its own function, not two more fields on `daySummary`: that one drops every
// cancelled booking before it counts anything, and half of this is about them.
// Pure, one pass. `any` says whether the day has a deposit at all, which is
// when the line is shown.
export function depositSummary(bookings,date){
  const held={total:0,count:0},forfeited={total:0,count:0};
  (bookings||[]).forEach(function(b){
    if(!b||b.date!==date) return;
    const d=Number(b.deposit)||0;
    if(!(d>0)) return;
    const side=b.status==="cancelled"?forfeited:held;
    side.total+=d;side.count+=1;
  });
  return {held:held,forfeited:forfeited,any:held.count+forfeited.count>0};
}
// The same figures as words, one part per side that has a deposit; a side with
// none is left out, so the line never prints "0 € forfeited". The Summary panel
// draws the parts (the amount in bold) and the printed day sheet joins them
// with `depositLine`, so the screen and the paper are one derivation.
export function depositParts(sum,currency){
  const out=[];
  if(!sum) return out;
  if(sum.held.count) out.push({key:"held",amount:money(sum.held.total,currency),word:"held",count:countLabel(sum.held.count,"booking","bookings")});
  if(sum.forfeited.count) out.push({key:"forfeited",amount:money(sum.forfeited.total,currency),word:"forfeited",count:countLabel(sum.forfeited.count,"booking","bookings")});
  return out;
}
// "Deposits · 150 € held (3 bookings) · 40 € forfeited (1 booking)", or "" on a
// day with no deposit.
export function depositLine(sum,currency){
  const parts=depositParts(sum,currency);
  if(!parts.length) return "";
  return "Deposits · "+parts.map(function(p){return p.amount+" "+p.word+" ("+p.count+")";}).join(" · ");
}

// dayBookingsSig — v17.10.2. A content signature of ONE DATE's bookings: each
// booking's id paired with its `undoKey`, sorted so the answer does not depend
// on array order. Two lists with the same signature for a date are, as far as
// anything the app persists is concerned, the same day.
//
// It exists because `bookingsAfterAction` USED TO return a NEW array whether or
// not the pass changed anything, and the post-sync reconciliation effect
// (App.jsx) must be able to tell the difference. Without it that effect
// re-dispatched an identical snapshot on every commit whenever a date held a
// clash the optimizer cannot resolve — two `_locked` bookings on one table,
// which `applyOpt` copies through verbatim — and React re-ran the effect on the
// new reference forever.
//
// **v17.14.0 fixed that at the source**: `bookingsAfterAction` now returns its
// input array when the pass moved nothing, so a caller can compare identity.
// This function stays, because identity answers "did THIS pass change
// anything" while a signature answers "are these two lists the same day" —
// the reconciliation loop needs the second (it compares its own accumulated
// `next` against a pass's output across up to 20 iterations), and so would any
// future caller diffing two independently-derived snapshots.
//
// **It reuses `undoKey`'s field set deliberately, and the first version did not.**
// That version compared `id:tables` alone, which is wrong in a way that is easy
// to miss: `bookingsAfterAction` also runs `syncLiveDurations` (extending a
// seated party's `duration`/`customDur`) and `applyOpt` sets `_conflict` on
// every booking for the date. On a date that stays dirty — the all-locked clash
// this guard exists for — a tables-only comparison read those as "no change" and
// the effect DISCARDED them. Comparing the same fields undo already trusts means
// the guard cannot be narrower than the thing it is gating.
export function dayBookingsSig(list,date){
  if(!Array.isArray(list)) return "";
  var out=[];
  for(var i=0;i<list.length;i++){
    var b=list[i];
    if(!b||b.date!==date) continue;
    out.push(b.id+K_REC+undoKey(b));
  }
  return out.sort().join(K_LST);
}
