// src/lib/delete-undo.js
//
// v18.5.1 (ROADMAP #17) — what Delete does to the list, and what Undo puts
// back, moved out of BookingApp's `delBooking` and `undoLastAction`. The two
// are one lifecycle: a delete arms the undo that restores it. Each returns its
// conclusion and App carries it out, the shape `planCancel` has
// (lib/status-change.js): App keeps the capability gate, the skipDate write and
// its refusal, the confirm and the form it closes, the flash, the undo pill's
// timer and the date it navigates to.
//
// The date and the minutes are handed in as one reading (`useNowMins`, v19.3.0).
import { bookingsAfterAction, syncLiveDurations, undoValue, histEntry as defaultHistEntry, linesBeside, BROUGHT_BACK, countLabel, optimizerActiveFor } from "./booking-logic.js";
import { BOOKING_FIELDS, sanitize } from "./booking-fields.js";
import { memoByPrev } from "./booking-save.js";
import { writersSince } from "./draft-merge.js";
import { normalizeEmail } from "./roles.js";
import { UNDO_CONFLICT } from "./settings-undo.js";
import { rehomeGuestTags, matchesIdentity, anonymizeBooking } from "./customers.js";
import { rulesOfCustomer } from "./recurring.js";
import { voucherHeld } from "./vouchers.js";

// ── What the two confirms say ───────────────────────────────────────────────
// v18.14.0 (correction 21, Patryk): these were fixed sentences, and two of their
// claims were false. Delete said "This can't be undone" with an Undo pill armed
// straight after it. Both said the tables would be re-optimised, which does not
// happen where the Optimiser is off: `bookingsAfterAction`'s off path keeps
// everyone's tables, and that is every evening, when most of these are tapped. The
// date is the booking's own, as both transforms read it.
function tablesLine(booking,autoOptimizer){
  return booking&&optimizerActiveFor(booking.date,autoOptimizer)?" Tables will be re-optimised afterwards.":"";
}
export function deleteWords(booking,undoSecs,autoOptimizer){
  return "You can undo this for "+countLabel(undoSecs,"second","seconds")+"."+tablesLine(booking,autoOptimizer);
}
export function cancelWords(booking,autoOptimizer){
  return "The booking stays on the day, marked cancelled."+tablesLine(booking,autoOptimizer);
}

// ── planDelete ───────────────────────────────────────────────────────────────
// ctx: {id, bookings, viewDate, tableBlocks, autoOptimizer, redeemAsked,
//       vouchersOn, vouchersByCode}
// → {voucherBack}            ask the money question first; nothing is written
// → {skip, transform}        `skip` is null, or the rule and date App must park
//                            BEFORE the write (below); `transform` is memoised
//                            by `prev`, so the undo delta and the write share
//                            ONE optimiser pass (v17.4.0).
export function planDelete(ctx){
  const id=ctx.id,viewDate=ctx.viewDate,tableBlocks=ctx.tableBlocks,autoOptimizer=ctx.autoOptimizer;
  // v18.0.0 session 8 (C6): the money question, before the record goes.
  // Deleting a booking that had redeemed against a voucher asked NOTHING and
  // left the ledger entry behind — pointing at a booking that no longer
  // exists, which Settings → Vouchers renders as the literal text
  // "booking <id>" because there is no name left to resolve. The balance
  // stayed spent, so a guest's remaining money quietly belonged to a visit
  // nobody can look up.
  //
  // The same prompt as the walk-back, with `from: "delete"`: the question is
  // identical (restore the balance, or leave it spent?) and a second dialog
  // asking it differently is a second thing to keep in step. Escape abandons
  // the delete entirely, which is the safe direction — the booking is still
  // there to try again.
  if(!ctx.redeemAsked&&voucherHeld({bookings:ctx.bookings,vouchersByCode:ctx.vouchersByCode,vouchersOn:ctx.vouchersOn},id)){
    return {voucherBack:{id:id,from:"delete"}};
  }
  const target=ctx.bookings.find(function(x){return x.id===id;});
  // v16.3.0: deleting a recurring OCCURRENCE parks its date on the rule's
  // skipDates so the generator never resurrects it. Done BEFORE the booking
  // delete and UNGATED by the delete's `ok` — if the delete is held/auto-
  // retried, the skipDate must still land so the generator doesn't re-create
  // the occurrence during the hold (addSkipDate is idempotent). Silent write.
  // /code-review: if the skipDate itself is REFUSED (recurring node not loaded
  // yet — a tiny post-load window), App ABORTS the delete: deleting anyway
  // would let the generator resurrect the occurrence moments later.
  const skip=(target&&target.recurringId&&target.recurringDate)?{ruleId:target.recurringId,date:target.recurringDate}:null;
  // v18.5.0: a customer's guest tags are stored on ONE of their bookings (the
  // newest statement, lib/customers.js). If that is the booking going, the
  // statement moves to their most recent remaining one, in this same write,
  // so deleting a booking never deletes what the guest told us.
  function delTransform(b){const t=b.find(function(x){return x.id===id;});const d=t?t.date:viewDate;return bookingsAfterAction(rehomeGuestTags(b,b.filter(function(x){return x.id!==id;}),id),d,tableBlocks,null,false,autoOptimizer);}
  return {skip:skip,transform:memoByPrev(delTransform)};
}

// ── withUndoDelta ────────────────────────────────────────────────────────────
// v18.14.0 (H5). A move's Undo is armed when its write LANDS, and a write held by
// the stale gate replays on a fresh `prev`, so what it moved can only be read
// inside the transform, on the list it really ran on. `memoByPrev` keeps that to
// one optimiser pass per list, as `planDelete` does.
// → {transform, delta(), post(), age()}   `delta` and `post` answer for the
//   transform's latest run; `age` is the ms since this was made, for a landing
//   too late to offer an Undo.
export function withUndoDelta(transform,deltaOf){
  const at=Date.now();
  let delta=[],after=[];
  return {
    transform:memoByPrev(function(prev){const post=transform(prev);delta=deltaOf(prev,post);after=post;return post;}),
    delta:function(){return delta;},
    post:function(){return after;},
    age:function(){return Date.now()-at;},
  };
}

// ── What a move says ─────────────────────────────────────────────────────────
// v18.14.2. With the Optimiser on, a drop or an assign can re-seat the whole day,
// and the pill named only the party that gave up its table: "David moved to 8 —
// Reilly reassigned." while seven others had moved too, measured on an iPad. So the
// sentence is finished when the write lands, from what really moved, for the same
// reason the Undo is armed there: a held write replays on a fresh list.
//
// `delta` holds the tables everyone had, `post` what they have. A delta entry can
// be a party that only changed some other field, so the tables are compared, as
// a set, because the optimiser may hand the same ones back in another order.
// `first` are the parties the action itself displaced, who lead the sentence.
export function sameTables(a,b){return (a.tables||[]).slice().sort().join("+")===(b.tables||[]).slice().sort().join("+");}
export function movedNames(delta,post,id,first){
  const byId={};
  (post||[]).forEach(function(b){byId[b.id]=b;});
  const moved=(delta||[]).filter(function(b){const now=byId[b.id];return b.id!==id&&now&&!sameTables(b,now);});
  const led=(first||[]).map(function(f){return moved.find(function(b){return b.id===f.id;});}).filter(Boolean);
  return led.concat(moved.filter(function(b){return led.indexOf(b)<0;})).map(function(b){return b.name;}).filter(Boolean);
}
// Two names at most: the pill is one line under a thumb. Patryk's choice, over a
// bare count and over the old sentence.
export function moveSentence(lead,names){
  if(!names.length) return lead+".";
  if(names.length===1) return lead+" — "+names[0]+" moved.";
  if(names.length===2) return lead+" — "+names[0]+" and "+names[1]+" moved.";
  return lead+" — "+names[0]+" and "+(names.length-1)+" others moved.";
}
// A plan with no `lead` (a swap, a free table, a reshuffle) already says all of it.
// `delta` is `undoSnapshots`' here, the parties the write really changed.
// v19.3.0: a swap whose other party stayed where it is by then (`planDrop`) was a move.
export function landedSentence(plan,sentence,delta,id){
  if(plan&&plan.alone&&!delta.some(function(s){return s.id===plan.other&&s.after&&!sameTables(s.before,s.after);})) return plan.alone;
  if(!plan||!plan.lead) return sentence;
  const names=movedNames(delta.map(function(s){return s.before;}),delta.map(function(s){return s.after;}).filter(Boolean),id,plan.moved);
  return (plan.retime?retimeSentence:moveSentence)(plan.lead,names);
}
// v18.16.0: a time drag's pill is compact (Patryk): "Marcos · 19:00 → 19:30", with
// Undo beside it. A table drop keeps its sentence. Who else the write moved follows
// in the same shape, two names at most and then a count, from what really changed
// tables, exactly as `moveSentence` counts them.
export function retimeLabel(name,from,to){return name+" · "+from+" → "+to;}
export function retimeSentence(lead,names){
  if(!names.length) return lead;
  if(names.length<=2) return lead+" · moved "+names.join(", ");
  return lead+" · moved "+names[0]+" and "+(names.length-1)+" others";
}

// ── takeBack: the list with an action taken back ─────────────────────────────
// v19.3.0 (#21, Patryk). An Undo put every party back as the whole row it had been, so
// it also took back whatever another device had done to that party since. Run on the real
// code: 4 guests and an allergy note went back to 2 and no note, a cancelled booking was
// confirmed again and a deleted one returned.
//   So it puts back what the action changed and nothing else, and only while that is
// still as the action left it. One thing changed again since, and nothing at all is put
// back: a party with its old table and its new hour, or one half of a swap, is a floor
// nobody chose. A party that has been cancelled or deleted since does not come back, and
// one that has sat down or left since keeps its table and its hour, since that is where
// it sat (the Optimiser moves no such party either).
//   A booking the action itself DELETED always comes back, because refusing that would
// lose it: whoever was moved along with it goes back where they can, and is otherwise
// left as they are.
//
// `TOGETHER` is the columns that say one thing between them. Somebody who locks a party
// at its new table, or gives it another hour on its new day, has changed what Undo would
// put back, though neither wrote the column the action did. Every other stored field is a
// thing by itself, a new one included, but for what a row is found by and what every
// write adds to (`history` is put together below).
const TOGETHER=[
  ["date","time","scheduledTime"],
  ["tables","_manual","_locked","_conflict"],
  ["duration","originalDuration","customDur"],
  ["status","noShow","stayedMin"],
  ["guestTags","guestTagsAt"],
  ["recurringId","recurringDate"],
];
const WHERE_IT_SITS=TOGETHER.slice(0,2);
const NOT_PUT_BACK=["id","history","updatedAt"];
export const UNDO_THINGS=TOGETHER.concat(BOOKING_FIELDS.map(function(row){return row.key;})
  .filter(function(k){return NOT_PUT_BACK.indexOf(k)<0&&!TOGETHER.some(function(t){return t.indexOf(k)>=0;});})
  .map(function(k){return [k];}));

function alike(keys,a,b){return keys.every(function(k){return undoValue(a[k])===undoValue(b[k]);});}
function offTheDay(after,now){return !now||(now.status==="cancelled"&&after.status!=="cancelled");}
function satSince(after,now){return now.status!==after.status&&(now.status==="seated"||now.status==="completed");}

// One party: the row it goes back to (`now` itself when nothing is left to put back), or
// null when it cannot. `live` gives a seated party the length it has by now, which grows
// by itself every minute and is nobody's change.
function rowBack(s,now,live,note){
  if(!s.after) return now||(note?Object.assign({},s.before,{history:(s.before.history||[]).concat([note])}):s.before);
  if(offTheDay(s.after,now)) return null;
  // As a read gives them: a row whose echo is still on its way lacks the stored one's defaults.
  const was=sanitize(s.before),left=sanitize(s.after),is=sanitize(now);
  const wasLive=live(was),leftLive=live(left),isLive=live(is),back={};
  for(const keys of UNDO_THINGS){
    if(alike(keys,was,left)||alike(keys,wasLive,isLive)) continue;
    if(!alike(keys,leftLive,isLive)||(WHERE_IT_SITS.indexOf(keys)>=0&&satSince(left,is))) return null;
    keys.forEach(function(k){back[k]=was[k];});
  }
  if(!Object.keys(back).length) return now;
  // The action's own lines go with it and everybody else's stay. "no show" left behind
  // would be counted the day the booking is cancelled for another reason (`isNoShow`).
  const lines=linesBeside(now.history,linesBeside(s.after.history,s.before.history));
  return Object.assign({},now,back,{history:note?lines.concat([note]):lines});
}

// → {list, stuck}: `stuck` is null, or the party in the way as {after, now}, and then
//   `list` is the one that came in, untouched.
export function takeBack(list,snapshots,live,noteFor){
  const byId={},rows={};
  let stuck=null;
  (list||[]).forEach(function(b){if(b&&b.id!=null) byId[b.id]=b;});
  snapshots.forEach(function(s){
    const now=byId[s.id]||null,row=rowBack(s,now,live,noteFor?noteFor(s.id):null);
    if(row) rows[s.id]=row;
    else stuck=stuck||{after:s.after,now:now};
  });
  if(stuck&&snapshots.every(function(s){return s.after;})) return {list:list,stuck:stuck};
  const returned=snapshots.filter(function(s){return rows[s.id]&&!byId[s.id];}).map(function(s){return rows[s.id];});
  return {list:(list||[]).map(function(b){return (b&&rows[b.id])||b;}).concat(returned),stuck:null};
}

// ── What a refused Undo says ─────────────────────────────────────────────────
// Settings' words (Patryk), when somebody else has changed the party, or it has gone: a
// cancel or a delete made HERE offers its own Undo, in this one's place. Otherwise it can
// have been this device, whose next tap may offer no Undo (a party moved and then seated),
// or an Optimiser pass, which signs nothing; the second sentence is true of both.
export const UNDO_CHANGED="Changed again since then, can't undo";
function stuckWords(stuck,user){
  const me=normalizeEmail(user);
  const other=writersSince(stuck.after,stuck.now).by.some(function(by){const x=normalizeEmail(by);return x.indexOf("@")>0&&x!==me;});
  return other||offTheDay(stuck.after,stuck.now)?UNDO_CONFLICT:UNDO_CHANGED;
}
// …and the strip, of one that waited for the connection and met newer data.
function lateWords(stuck){
  const b=stuck.now||stuck.after;
  const who=[b.name,b.time].filter(Boolean).join(", ")||"a booking";
  return "The Undo was not saved: "+who+" was "+(!stuck.now?"deleted":offTheDay(stuck.after,stuck.now)?"cancelled":"changed")+" on another device.";
}

// ── planUndo ─────────────────────────────────────────────────────────────────
// v17.4.0 — GENERAL undo: one pending set ({snapshots, primaryId, kind:
// "cancel"|"delete"|"edit"}) and one restore, `takeBack` above. v18.14.0 (H5): three
// more kinds, "move" (a timeline drop), "assign" (the table picker's Save) and
// "reshuffle". Every party the action moved is in the snapshots, so the floor goes back
// as it stood. A reshuffle has no primaryId: nobody was acted on, so no history entry is
// written, the same symmetry as the others below.
//
// SCOPE (deliberate, v17.4.0): undo restores THE SNAPSHOTTED BOOKINGS ONLY, and
// deliberately NOT through bookingsAfterAction. Its optimiser branch
// is taken whenever optimizerActiveFor() is true (which it ALWAYS is for a
// future date, regardless of the toggle), and a reshuffle here would
// immediately re-apply the very moves undo just reversed. syncLiveDurations
// still runs so a seated booking's live duration stays correct. If a booking
// created since the action now collides, the v15.6.1 reconciliation effect
// resolves it — the same path that handles offline merges.
//
// `clock` (v19.3.0): that reading as it is by then, for an Undo sent again later. A stay has
// grown meanwhile, and read as changed by somebody else.
// ctx: {info, getUser, today, nowMins, clock?, stamp?}  (`getUser` is asked only when there
//      is something to undo, as it was)
// → null            nothing to undo
// → {transform}     the list with the action taken back, or the list itself when it
//                   cannot be; the next two answer for its latest run
//    refusal()      what the pill says then, "" when it was taken back
//    party()        the booking acted on as it now stands, whose day App goes to
//    report         `saveBookings`': an Undo that waited is asked again, of newer data
const UNDO_NOTES={delete:BROUGHT_BACK,edit:"edit undone",move:"move undone",assign:"table change undone"};
export function planUndo(ctx){
  const info=ctx.info;
  const histEntry=ctx.stamp||defaultHistEntry;
  if(!info||!info.snapshots||!info.snapshots.length) return null;
  const user=ctx.getUser();
  const note=UNDO_NOTES[info.kind]||"cancellation undone";
  const first=info.snapshots.find(function(s){return s.id===info.primaryId;})||info.snapshots[0];
  let pressed=false;   // the first run is the press, on the app's own reading
  const run=memoByPrev(function(prev){
    const at=pressed&&ctx.clock?ctx.clock():ctx,today=at.today,nowMins=at.nowMins;
    const live=function(b){return syncLiveDurations([b],today,nowMins)[0];};
    // Only the booking the user acted on gets a history entry — the others
    // were moved by the optimizer, not by a user action, and the original
    // reshuffle didn't write history for them either (symmetry).
    const r=takeBack(prev,info.snapshots,live,function(id){return id===info.primaryId?histEntry(note,user):null;});
    return r.stuck?r:{stuck:null,list:syncLiveDurations(r.list,today,nowMins)};
  });
  let last=null;
  return {
    transform:function(prev){last=run(prev);return last.list;},
    refusal:function(){return last&&last.stuck?stuckWords(last.stuck,user):"";},
    party:function(){return (last&&last.list.find(function(b){return b.id===first.id;}))||first.before;},
    report:{subject:info.primaryId,replayRefusal:function(prev){pressed=true;const stuck=run(prev).stuck;return stuck?lateWords(stuck):null;}},
  };
}

// ── planCustomerDelete ───────────────────────────────────────────
// v18.6.0. Delete customer is several writes to several nodes, and only the
// bookings write can be held: `saveBookings` parks it behind the freshness
// gate while `saveRecurring` has no such gate. v18.5.1 removed the customer's
// standing bookings first, so a held anonymise left the rule gone and the
// bookings as they were. Measured on DEV with the gate tripped: 0 rules and 3
// named bookings on the server for 30 s, until a reconnect replayed the write.
// A reload in that time loses the parked write, and the rule with it, for good.
//
// So the rules are PAUSED first, which stops the generator exactly as removing
// them does (`dueOccurrences` skips an inactive rule) and can be taken back.
// App then:
//   - pauses `pause` and stops if that is refused;
//   - writes `transform` with a report;
//   - on `onLanded` removes `remove` and erases the rest (waitlist, WhatsApp,
//     the activity log's copy of the name);
//   - on `onDiscarded` makes `pause` active again.
// If the page dies while the write is parked, the customer is still listed
// with a paused standing booking, and deleting them again finishes it.
//
// `pause` is the rules that are active NOW, so a rule the restaurant had
// already paused is not switched on by a discard.
// → {remove, pause, transform}
export function planCustomerDelete(rules, bookings, ident){
  const remove=rulesOfCustomer(rules,bookings,ident);
  const pause=(rules||[]).filter(function(r){return r&&r.active&&remove.indexOf(r.id)!==-1;}).map(function(r){return r.id;});
  return {remove:remove,pause:pause,transform:function(prev){return prev.map(function(b){
    if(!matchesIdentity(b,ident)) return b;
    return anonymizeBooking(b);
  });}};
}
