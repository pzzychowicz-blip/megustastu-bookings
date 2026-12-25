// ── drop-plan — what a timeline drop does (v18.4.5, ROADMAP #17) ─────────────
// MOVED out of BookingApp's `dropOnTable`, statement for statement. What changed
// is only what the code does with its conclusion: it used to call
// `flashDragMsg` and `saveBookings` itself, and now RETURNS the conclusion, so
// the decision is reachable by a test and App keeps the two side effects.
// v18.4.7: one statement has changed since. Step 4's release of an occupant is
// `releaseSwapped` (lib/booking-save.js), where it was written out here.
//
//   planDrop(ctx) → null                  nothing to do (not this day's active
//                                         booking, or dropped on its own row)
//                 | { refuse }            the toast's text; nothing is written
//                 | { transform, done }   `saveBookings(transform)`, and `done`
//                                         is the sentence the Undo pill carries
//                                         when that lands (v18.14.0). A displacement
//                                         adds `moved`, `lead` and `post`, the
//                                         trial's list (v18.14.2)
//
//   dropPreview(ctx) → null | { tone, text }   v18.14.0 (H5): what the row under
//                                         a dragged block says before the
//                                         release. See it below.
//
// `transform` is a function of the list, as before: `saveBookings` hands it the
// fresh `prev`, so a write parked by the stale gate replays on fresh data.
//
// Two lists come in, and they are different on purpose. `liveBookings` is what
// the timeline shows (it decides occupancy); `bookings` is the stored array the
// displacement TRIAL runs on, the same array `saveBookings` will hand the
// transform. Passing one for the other changes which bookings a trial can see.
//
// `stamp(action, user)` builds a history entry. App passes nothing and gets
// `histEntry`; a test passes its own so the result has no clock in it.
//
// ── v17.0.0 correction: Timeline drag & drop (move / swap / displace) ─────
// Drop a dragged block on another table row. Round 3 semantics (Patryk):
//   1. pick the table SET the party takes at the target — the single table
//      if it seats them, else the smallest VALID_COMBO containing the target
//      that does (skipping combos with a blocked member or a seated party);
//   2. set free → plain move onto it;
//   3. exactly one overlapping booking → try the round-1 full-set SWAP first
//      (capacity both ways + canAssign);
//   4. else DISPLACE: strip the desired tables from the occupants, unlock
//      them, give the dragged booking the set, re-optimize (the manualAssign
//      Swap-busy recipe) — but commit ONLY if a trial pass re-seats every
//      displaced booking (no stranding; refusal toast otherwise).
// The dragged booking becomes _manual+_locked so the optimizer never undoes
// a hand-placed drag. Refusals surface via the dragMsg floating toast;
// success messages are gated on the saveBookings `ok` boolean (v15.4.0).
//
// ── v18.16.0: the same drag, sideways — a new TIME ───────────────────────────
// A block dragged along its own row keeps its tables and takes a new start.
// `ctx.time` is what makes a drop a re-time, and it goes through the SAME site,
// preview and displacement walk, so the two drags cannot disagree about who is in
// the way or what happens to them:
//
//   planRetime(ctx)    → null | {refuse} | {transform, done, lead, retime, moved?, post?}
//   retimePreview(ctx) / retimeCheck(ctx) → what the row says, `dropPreview`'s shape
//
// What differs, and only this (and, since the follow-up, that a sideways drag pins
// nothing, `planRetime`): the candidate is the booking's own table set (one
// candidate, no ranking); there is no swap (two parties trading TIMES is not what
// a sideways drag asks for); only a confirmed or pending booking moves (a seated
// party's time is when it sat down); and the new start answers to the form's own
// hour rules (`timeRefusal`). Decisions Patryk made on 2026-11-09: a busy slot
// moves the others like a table drop does, and a kitchen at its limit is an amber
// warning in the row, never a refusal.
import { ALL_TABLES, KITCHEN_TABLE_LIMIT } from "./constants.js";
import {
  isActive, toMins, occupancyEnd, getBlockSlots, getBusy, overlaps,
  rankCombosContaining, comboExistsFor, comboCapBest, canAssign, fewestWithin,
  bookingsAfterAction, optimizerActiveFor, histEntry as defaultHistEntry,
  getKitchenLoad, plannedDuration,
} from "./booking-logic.js";
import { releaseSwapped, givesTables, timeRefusal } from "./booking-save.js";
import { moveSentence, movedNames, sameTables, retimeLabel } from "./delete-undo.js";

// ── dropSite: what stands at the target ──────────────────────────────────────
// v18.14.0 (H5): the first half of `planDrop`, moved up here unchanged, so the
// warning on the row and the drop it warns about read one answer to "who is in
// the way". No trial runs in here, which is what makes it cheap enough to ask
// during a drag.
// → null | {refuse} | {src,cur,size,s,e,blockSlots,dayActive,candSets,occOf,desired,occ}
function sameSet(a,b){
  return a.length===b.length&&a.slice().sort().join("|")===b.slice().sort().join("|");
}
function dropSite(ctx){
  const id=ctx.id,targetId=ctx.targetId,liveBookings=ctx.liveBookings;
  const viewDate=ctx.viewDate,nowMins=ctx.nowMins,today=ctx.today;
  const tableBlocks=ctx.tableBlocks;
  const src=liveBookings.find(function(b){return b.id===id;});
  if(!src||src.date!==viewDate||!isActive(src)) return null;
  const cur=src.tables||[];
  const retime=ctx.time!=null;
  if(retime?ctx.time===src.time:(cur.length===1&&cur[0]===targetId)) return null; // released where it began
  const size=src.size||2;
  if(retime){
    // v18.16.0: who may be re-timed, and to when, before anything about tables.
    if(src.status!=="confirmed"&&src.status!=="pending") return {refuse:firstName(src.name)+" is seated — the time is when the party sat down."};
    if(cur.length===0) return {refuse:"Give "+firstName(src.name)+" a table first — then the time can be dragged."};
    const late=timeRefusal(src.date,toMins(ctx.time));
    if(late) return {refuse:late.message};
  }
  // A re-time keeps the booking's LENGTH: the new window is as long as the old
  // one, turnaround included, starting at the new minute.
  const s=retime?toMins(ctx.time):toMins(src.time);
  const e=Math.max(retime?s+(occupancyEnd(src,nowMins,today)-toMins(src.time)):occupancyEnd(src,nowMins,today),s+1);
  const blockSlots=getBlockSlots(tableBlocks,src.date);
  const busyBlocked=getBusy(blockSlots,s,e);
  if(retime){
    const shut=cur.filter(function(t){return busyBlocked.has(t);});
    if(shut.length) return {refuse:"Table "+shut.join("+")+" is blocked then."};
  }else if(busyBlocked.has(targetId)) return {refuse:"Table "+targetId+" is blocked then."};
  // Day's other active bookings (completed = free, the v16.0.0 rule) + the
  // tables held by SEATED parties over the span — those are immovable.
  const dayActive=liveBookings.filter(function(b){return b.date===src.date&&b.id!==id&&isActive(b)&&b.status!=="completed";});
  const isOver=function(b){return overlaps(s,e,toMins(b.time),occupancyEnd(b,nowMins,today));};
  const seatedOn=new Set();
  dayActive.forEach(function(b){if(b.status==="seated"&&isOver(b))(b.tables||[]).forEach(function(t){seatedOn.add(t);});});
  // 1. Candidate table sets at the target, in PURE optimizer order (round 4,
  //    Patryk-confirmed): the single table if it seats the party, else every
  //    VALID_COMBO containing the target that does — ranked exactly like
  //    findBest ranks combos (rankCombosContaining), NOT by raw capacity.
  // v18.16.0: a re-time has one candidate, the tables the booking already holds.
  if(retime){
    const occOfCur=function(set){return dayActive.filter(function(b){return isOver(b)&&(b.tables||[]).some(function(t){return set.includes(t);});});};
    return {src:src,cur:cur,size:size,s:s,e:e,blockSlots:blockSlots,dayActive:dayActive,candSets:[cur.slice()],occOf:occOfCur,desired:cur.slice(),occ:occOfCur(cur),retime:true};
  }
  const cap1=(ALL_TABLES.find(function(t){return t.id===targetId;})||{}).capacity||0;
  // v17.0.0 review fix #1: cap the candidate walk. Step 4 runs a full
  // bookingsAfterAction TRIAL per candidate (optimise can be 70–500ms when a
  // day has unplaceable bookings); an unbounded ~20-combo walk on a busy day
  // could freeze the UI for seconds before the refusal toast. The top few
  // ranked combos are the only realistic placements; deeper ones would strand
  // more parties anyway.
  const MAX_CAND=8;
  const ranked=cap1>=size?[]:rankCombosContaining(targetId,size);
  const candSets=cap1>=size
    ?[[targetId]]
    :ranked
      .filter(function(c){return !c.ids.some(function(t){return busyBlocked.has(t)||seatedOn.has(t);});})
      .map(function(c){return c.ids.slice();})
      .slice(0,MAX_CAND);
  // /code-review #2: name the ACTUAL reason (only reachable when cap1<size —
  // a fitting single table always yields a candidate). "Won't fit" was a lie
  // when a big-enough combo exists but the drag's waste/avoid rules excluded
  // it: that's a "use Manual assign", not a dead end.
  if(candSets.length===0){
    return {refuse:ranked.length>0
      ? "The tables needed to join with "+targetId+" are busy or blocked then."
      : comboExistsFor(targetId,size)
        ? "Party of "+size+" would need too many tables joined at "+targetId+" — use Manual assign."
        : "Party of "+size+" won't fit at "+targetId+", even with joined tables."};
  }
  const occOf=function(set){return dayActive.filter(function(b){return isOver(b)&&(b.tables||[]).some(function(t){return set.includes(t);});});};
  const desired=candSets[0];
  // v18.17.0 (F): released where it began, for a party on JOINED tables. The test
  // at the top asks only about a party on one table; a party on 3+4 dropped on its
  // own row 4 went on as a move onto the set it already held (the party itself is
  // not in `dayActive`, so its own tables read as free), was locked, and got
  // "moved to 3+4 (drag)" in its history. The row's first choice being the tables
  // it has is nothing to do. A party the one row seats alone still moves onto it:
  // its first choice is that single table, which is a different set.
  if(sameSet(desired,cur)) return null;
  return {src:src,cur:cur,size:size,s:s,e:e,blockSlots:blockSlots,dayActive:dayActive,candSets:candSets,occOf:occOf,desired:desired,occ:occOf(desired)};
}

// ── swapOf: step 3's question ────────────────────────────────────────────────
// Can the one party in the way simply trade tables with the dragged one? Also
// cheap: capacity both ways and two `canAssign`s.
// → null | {other,newSrc,newOther}
// v18.18.0 (Patryk): each side takes only the tables it NEEDS of the other's set
// (`fewestWithin`, booking-logic.js), the dragged party the row it was dropped on
// first. Trading whole sets sat a party of 1 on 1+2 because the party of 4 it
// swapped with had been there, and the table it did not need stayed taken. The
// trimmed sets are inside the whole ones, so a swap is offered where it was before
// and the checks below run on what will be written.
function swapOf(site,nowMins,today){
  const cur=site.cur,size=site.size,s=site.s,e=site.e,occ=site.occ;
  if(!(occ.length===1&&cur.length>0&&occ[0].status!=="seated")) return null;
  const other=occ[0];
  const otherSize=other.size||2;
  const newSrc=fewestWithin(other.tables||[],size,site.desired),newOther=fewestWithin(cur,otherSize,[]);
  if(!(comboCapBest(newSrc)>=size&&comboCapBest(newOther)>=otherSize)) return null;
  const os=toMins(other.time),oe=Math.max(occupancyEnd(other,nowMins,today),os+1);
  const slots=site.dayActive.filter(function(b){return b.id!==other.id&&(b.tables||[]).length>0;}).map(function(b){return {tables:b.tables,s:toMins(b.time),e:occupancyEnd(b,nowMins,today)};}).concat(site.blockSlots);
  if(!(canAssign(newSrc,slots,s,e)&&canAssign(newOther,slots.concat([{tables:newSrc,s:s,e:e}]),os,oe))) return null;
  return {other:other,newSrc:newSrc,newOther:newOther};
}

// ── dropPreview ──────────────────────────────────────────────────────────────
// v18.14.0 (H5): a dragged party could land on a row that moved two other
// parties, and that row looked exactly like an empty one. The row now says what
// the release will do, before it happens, and the release still goes straight
// through (Patryk): Undo is the safety, the words are the warning.
//
//   null                  no target here: its own row, or not a booking that moves
//   {tone:"free"}         nobody in the way; the row keeps its blue
//   {tone:"warn",text}    the drop goes through and moves somebody else
//                         (`unsure`: a guess, see below)
//   {tone:"danger",text}  the drop will be refused, and this is why
//
// **With the Optimiser OFF it is exact, and that is most of a service.** Nothing
// re-seats a displaced party past the cutoff (`computeAfterAction`'s OFF path
// keeps everyone's tables), so a drop that would displace somebody is refused
// unless it is a swap. The trial is a copy of the list there, cheap enough to
// run for real, so the row says "Can't move …" in red. Written first without
// this, the row said "Moves …" over every one of those refusals; DEV's evening
// found it, where the same drag had gone through that morning.
//
// **With the Optimiser ON the first answer is a good guess, and the row checks it.**
// `planDrop` walks up to 8 candidates with a full optimiser trial each, 48ms at
// tablet speed on a normal day and up to 500 on a jammed one, far too heavy for a
// drag. So "Moves …" reads the FIRST candidate, with `unsure` set, and no trial runs.
// That guess was wrong on 4 of 79 rows on a normal Saturday and 48 of 79 on a
// jammed day, where the release took a lower candidate or refused. `dropCheck` is the
// answer with the real plan behind it (correction 17, Patryk): TimelineView asks it
// once per row per drag, after the finger has been still for `DROP_REST_MS`. Nothing
// else can differ: a free row is always a plain move, a swap is always a swap and
// a red row is always refused, which `tests/drop-plan.test.js` holds over generated
// days.
const MAX_NAMES=3;
function firstName(name){return String(name||"").trim().split(/\s+/)[0]||"A party";}
function shortNames(names){
  return names.slice(0,MAX_NAMES).map(function(n){return firstName(n);}).join(", ")+(names.length>MAX_NAMES?" +"+(names.length-MAX_NAMES):"");
}
function namesOf(list){return shortNames(list.map(function(b){return b.name;}));}
function rowHint(ctx,trial){
  const site=dropSite(ctx);
  if(!site) return null;
  if(site.refuse) return {tone:"danger",text:site.refuse};
  const occ=site.occ;
  if(occ.length===0) return {tone:"free"};
  const seated=occ.find(function(b){return b.status==="seated";});
  if(seated) return {tone:"danger",text:firstName(seated.name)+" is seated here"};
  const swap=site.retime?null:swapOf(site,ctx.nowMins,ctx.today);
  if(swap) return {tone:"warn",text:"Swaps with "+swap.other.name};
  if(!trial) return {tone:"warn",text:"Moves "+namesOf(occ),unsure:true};
  const plan=site.retime?planRetime(ctx):planDrop(ctx);
  if(plan.refuse) return {tone:"danger",text:"Can't move "+namesOf(occ)};
  // v18.14.2: everyone the plan's own trial re-seats, not only who was in the way:
  // the row said "Moves Reilly" over a drop that moved eight. It costs no pass, the
  // trial has run, and it is the count the pill says after the release.
  return plan.moved?{tone:"warn",text:"Moves "+shortNames(movedNames(ctx.bookings,plan.post,ctx.id,plan.moved))}:{tone:"free"};
}
export function dropPreview(ctx){return rowHint(ctx,!optimizerActiveFor(ctx.viewDate,ctx.autoOptimizer));}
export function dropCheck(ctx){return rowHint(ctx,true);}

// ── retimePreview / retimeCheck (v18.16.0) ───────────────────────────────────
// `rowHint` with a time, plus the kitchen. A start that would bring the kitchen to
// its limit is said in amber and the release still goes through (Patryk): the
// test is the form's own (`kitchenAsk`: the other bookings starting within a
// quarter of an hour, plus this one, against `KITCHEN_TABLE_LIMIT`). It is added
// to a free or an amber answer and never to a red one, which is refused anyway.
function kitchenBusyAt(ctx){
  const src=ctx.liveBookings.find(function(b){return b.id===ctx.id;});
  if(!src) return false;
  const load=getKitchenLoad(ctx.bookings,src.date,ctx.time,plannedDuration(src),ctx.id);
  return load.starts+1>=KITCHEN_TABLE_LIMIT;
}
function withKitchen(ctx,hint){
  if(!hint||hint.tone==="danger"||!kitchenBusyAt(ctx)) return hint;
  const busy="Kitchen busy at "+ctx.time;
  return Object.assign({},hint,{tone:"warn",text:hint.text?hint.text+" · "+busy:busy});
}
export function retimePreview(ctx){return withKitchen(ctx,rowHint(ctx,!optimizerActiveFor(ctx.viewDate,ctx.autoOptimizer)));}
export function retimeCheck(ctx){return withKitchen(ctx,rowHint(ctx,true));}

// ── planRetime (v18.16.0) ────────────────────────────────────────────────────
// The dragged booking takes the new start and keeps its tables, its length and
// everything else. `scheduledTime` follows, as it does for a time typed in the
// form: this is a reschedule, not the seated shift.
//   v18.16.0 (follow-up, Patryk): a time drag does NOT pin the booking to its
// table. It was made `_manual` + `_locked` like every drop, and a table drop
// still is (somebody chose the TABLE); a sideways drag chose a time, so the
// booking keeps whatever lock it had: an optimiser-placed booking stays the
// optimiser's to move, and one somebody placed by hand (a drop, Assign, a
// walk-in, which must stay locked) stays placed. It still LANDS on its own tables
// (his choice over re-placing it like the form's time edit): the displacement's
// pass would re-seat an unlocked booking along with the others, so the booking is
// held for that one pass and handed back with the lock it had (`ownLock`).
// A drop's own flags, exactly as they were: an absent flag stays absent, because
// an `undefined` property makes the Firebase write throw (root CLAUDE.md).
function ownLock(b,was){
  const out=Object.assign({},b);
  ["_manual","_locked"].forEach(function(k){if(was&&k in was) out[k]=was[k]; else delete out[k];});
  return out;
}
export function planRetime(ctx){
  const id=ctx.id,bookings=ctx.bookings,viewDate=ctx.viewDate;
  const tableBlocks=ctx.tableBlocks,autoOptimizer=ctx.autoOptimizer,user=ctx.user;
  const histEntry=ctx.stamp||defaultHistEntry;
  const site=dropSite(ctx);
  if(!site||site.refuse) return site;
  const src=site.src,occ=site.occ,from=src.time,to=ctx.time;
  const label=retimeLabel(src.name,from,to);
  const retimed=function(b){return Object.assign({},b,{time:to,scheduledTime:to,_conflict:false,history:(b.history||[]).concat([histEntry("time "+from+"→"+to+" (drag)",user)])});};
  // Nobody in the way → only this booking changes.
  if(occ.length===0){
    return {retime:true,lead:label,done:label,transform:function(prev){return prev.map(function(b){return b.id===id?retimed(b):b;});}};
  }
  const seatedOcc=occ.find(function(b){return b.status==="seated";});
  if(seatedOcc) return {refuse:firstName(seatedOcc.name)+" is seated on "+site.cur.join("+")+" then — can't move them."};
  // Somebody is: the drop's displacement, on the one candidate. The occupants give
  // up these tables and are unlocked, the pass re-seats them, and it commits only
  // if the trial leaves none of them without a table or in a conflict.
  const taken=occ.map(function(b){return {id:b.id,tables:site.cur};});
  const transform=function(list){
    const was=list.find(function(b){return b.id===id;});
    const updated=list.map(function(b){return b.id===id?Object.assign(retimed(b),{_manual:true,_locked:true}):releaseSwapped(b,taken);});
    return bookingsAfterAction(updated,viewDate,tableBlocks,null,false,autoOptimizer).map(function(b){return b.id===id?ownLock(b,was):b;});
  };
  const trial=transform(bookings);
  const stranded=occ.find(function(o){const t=trial.find(function(x){return x.id===o.id;});return !t||(t.tables||[]).length===0||t._conflict;});
  if(stranded) return {refuse:(site.cur.length===1?"Table "+site.cur[0]+" is":"Tables "+site.cur.join("+")+" are")+" taken then by "+namesOf(occ)+" — nowhere to move them."};
  return {retime:true,lead:label,done:label,transform:transform,moved:occ,post:trial};
}

export function planDrop(ctx){
  const id=ctx.id,targetId=ctx.targetId,bookings=ctx.bookings;
  const viewDate=ctx.viewDate,nowMins=ctx.nowMins,today=ctx.today;
  const tableBlocks=ctx.tableBlocks,autoOptimizer=ctx.autoOptimizer,user=ctx.user;
  const histEntry=ctx.stamp||defaultHistEntry;
  const site=dropSite(ctx);
  if(!site||site.refuse) return site;
  const src=site.src,cur=site.cur,candSets=site.candSets,occOf=site.occOf,desired=site.desired,occ=site.occ;
  // 2. Free set → plain move.
  if(occ.length===0){
    return {transform:function(prev){return prev.map(function(b){
      if(b.id!==id) return b;
      return Object.assign({},b,{tables:desired,_manual:true,_locked:true,_conflict:false,history:(b.history||[]).concat([histEntry("moved to "+desired.join("+")+" (drag)",user)])});
    });},done:src.name+" moved to "+desired.join("+")+"."};
  }
  // 3. Exactly one occupant → try the straight full-set swap first.
  const swap=swapOf(site,nowMins,today);
  if(swap){
    const other=swap.other,newSrc=swap.newSrc,newOther=swap.newOther;
    // v17.10.0: ONLY THE BOOKING YOU DRAGGED GETS LOCKED. This branch used
    // to write `_manual:true,_locked:true` to BOTH sides, which pinned a
    // party nobody asked to pin — the optimizer could then never tidy the
    // displaced booking again, and every swap quietly grew the set of
    // hand-placed bookings. The other two paths that move an occupant out
    // of the way (step 4's displacement below, and manualAssign's
    // `affected` branch) have always unlocked them; this one was the odd
    // one out.
    //
    // The exception is real and is the reason these two flags are read off
    // the CAPTURED `other` rather than being written false outright: a
    // walk-in is `_manual+_locked` BY DEFINITION and immune to the
    // optimizer (CLAUDE.md's Gotchas table), so force-unlocking one here
    // would let a reshuffle move a party that is physically sitting down.
    // An already-locked booking therefore keeps its lock on its NEW tables;
    // an ordinary confirmed booking comes out unlocked, which is the ask.
    const otherLocked=!!other._locked,otherManual=!!other._manual;
    const line="swapped tables with "+other.name+" ("+(cur.join("+")||"none")+" → "+newSrc.join("+")+")";
    // v19.3.0: a replay finds the other party as it is by then. Once it has sat down or left
    // (`givesTables`), or another device has given it other tables, it stays there.
    const gives=function(b){return b.id===other.id&&givesTables(b)&&sameTables(b,other);};
    const alone="moved to "+newSrc.join("+");
    return {transform:function(prev){const swaps=prev.some(gives);return prev.map(function(b){
      if(b.id===id) return Object.assign({},b,{tables:newSrc,_manual:true,_locked:true,_conflict:false,history:(b.history||[]).concat([histEntry(swaps?line:alone+" (drag)",user)])});
      if(gives(b)) return Object.assign({},b,{tables:newOther,_manual:otherManual,_locked:otherLocked,_conflict:false,history:(b.history||[]).concat([histEntry("swapped tables with "+src.name+" ("+(other.tables||[]).join("+")+" → "+newOther.join("+")+")",user)])});
      return b;
    });},done:src.name+" and "+other.name+" — tables swapped.",other:other.id,alone:src.name+" "+alone+"."};
  }
  // 4. Displacement — the manualAssign Swap-busy recipe, with a trial gate.
  //    Round 4: walk the optimizer-ranked candidates in order and commit the
  //    FIRST whose trial re-seats every displaced booking conflict-free —
  //    a stranding top pick falls through to the next set, not to a refusal.
  //    v18.4.7: what an occupant is left with is `releaseSwapped`
  //    (lib/booking-save.js), the picker's Swap and the form's two saves' own
  //    release, where this wrote it out a fourth time.
  const mkTransform=function(dSet,dOcc){
    const taken=dOcc.map(function(b){return {id:b.id,tables:dSet};});
    return function(list){
      const updated=list.map(function(b){
        if(b.id===id) return Object.assign({},b,{tables:dSet,_manual:true,_locked:true,_conflict:false,history:(b.history||[]).concat([histEntry("moved to "+dSet.join("+")+" (drag)",user)])});
        return releaseSwapped(b,taken);
      });
      return bookingsAfterAction(updated,viewDate,tableBlocks,null,false,autoOptimizer);
    };
  };
  for(let ci=0;ci<candSets.length;ci++){
    const dSet=candSets[ci];
    const dOcc=ci===0?occ:occOf(dSet);
    if(dOcc.some(function(b){return b.status==="seated";})) continue; // seated = immovable (only reachable via the single-table set)
    if(dOcc.length===0){
      // a lower-ranked but FREE set (only reachable past a failed higher pick)
      return {transform:function(prev){return prev.map(function(b){
        if(b.id!==id) return b;
        return Object.assign({},b,{tables:dSet,_manual:true,_locked:true,_conflict:false,history:(b.history||[]).concat([histEntry("moved to "+dSet.join("+")+" (drag)",user)])});
      });},done:src.name+" moved to "+dSet.join("+")+"."};
    }
    const transform=mkTransform(dSet,dOcc);
    // v17.0.0 review note #2: the trial runs against the CURRENT `bookings`,
    // while the committed write re-applies `transform` to whatever fresh
    // `prev` saveBookings hands it. `transform` itself re-runs
    // bookingsAfterAction (the optimizer) on that fresh data, so the COMMIT is
    // always internally consistent; a concurrent remote echo can at worst
    // leave a displaced booking table-less (visible in the unassigned row) or
    // overlapping (the v15.6.1 reconciliation effect then self-heals). No
    // silent data loss — acceptable for a rare cross-device race.
    const trial=transform(bookings);
    const stranded=dOcc.find(function(o){const t=trial.find(function(x){return x.id===o.id;});return !t||(t.tables||[]).length===0||t._conflict;});
    if(stranded) continue;
    // v18.14.2: `done` is what is known now, `lead` what `saveMove` finishes from
    // what the write really moved (`landedSentence`, lib/delete-undo.js).
    const lead=src.name+" moved to "+dSet.join("+");
    return {transform:transform,moved:dOcc,post:trial,lead:lead,done:moveSentence(lead,dOcc.map(function(o){return o.name;}))};
  }
  const seatedOcc=occ.find(function(b){return b.status==="seated";});
  if(seatedOcc) return {refuse:seatedOcc.name+" is seated on "+targetId+"'s tables — can't move them."};
  return {refuse:"Can't re-seat the parties there without stranding one — use Manual assign."};
}
