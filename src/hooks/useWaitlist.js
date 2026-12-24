// src/hooks/useWaitlist.js
//
// v16.0.0 — Waitlist persistence + CRUD. Firebase node `waitlist` (the 6th
// persisted collection), cloned from the useReminders shape: whole-array
// set() with the loaded-ref write-guard (small, low-contention list — the
// per-node diff model bookings use would be overkill). Reports refusals via
// the shared setWriteWarning banner, like every other collection.
//
// Entry shape: { id, name, phone, size, date, prefTime|null, notes,
//                createdAt, status:"waiting", preference? }
// v18.2.0 phase 68 (L-1): `preference` — "indoor" or "outdoor", the zone the
// party asked for — is kept when one was stated and OMITTED otherwise (Firebase
// throws on an undefined property; an absent key reads as "auto"), so the match
// can honour it (`placeWaitlist`) and the row can say it.
// v18.11.0: `tags` — the party's OCCASION tag ids (a birthday), kept when there
// are any and OMITTED otherwise, for the same two reasons. Book from the
// waitlist opens the form with them. No SCHEMA raise: nothing reads this node
// through a whitelist (the listener stores entries as they are and every write
// is the mirror plus a change), so an older build carries the key through.
// Ordering is first-come-first-served (createdAt asc) — the panel sorts.
// `available` (does a table fit right now?) is DERIVED in BookingApp via
// trialFits, never persisted.
//
// Auto-prune: entries whose date has passed are silently dropped on load
// (the pruneOldReminderFires pattern) — a stale waitlist has no value.
//
// GOTCHA (hit live during v16.0.0 QA): set() must NOT run inside the setState
// updater here. Firebase fires local listeners SYNCHRONOUSLY on set(), so the
// echo's setWaitlist lands mid-update and React (StrictMode dev) re-applies
// the queued concat updater on the echo state → the entry duplicates AND the
// duplicate is persisted. Fix = the ref-mirror pattern: compute the next array
// ONCE from a ref of current state, then setState + set() as plain statements
// (see memory/firebase-set-in-updater-doubling — useReminders still carries
// the old shape; port this fix if its adds ever double).

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { genId } from "../lib/booking-logic";
import { attachRev, writeWithRev } from "../lib/revGuard";
import { dbError, NOT_LOADED_TEXT } from "../lib/dbError";
// v18.0.0 session 8: the activity log.
import { settingsWriteEntry } from "../lib/activity";
import { emitActivity } from "../lib/activitySink";
// v19.0.0 phase 10: a manager's approval is spent by the first write it lets through.
import { spendApproval } from "../lib/approval";
import { todayStr } from "../lib/day";
import { withoutHeld } from "../lib/waitlist-match";
import { cleanTagIds } from "../lib/tags";
// v19.3.0 (#1): a party is on the device until the server has it.
import { MAX_RETRIES, RETRY_MS } from "../lib/write-path";
import { rowsBetween, applyKept } from "../lib/outbox";
import { keepUnsent, forgetUnsent, releaseUnsent } from "../lib/outbox-store";

export function useWaitlist({ setWriteWarning }){
  const waitlistLoaded=useRef(false);
  const [waitlist, setWaitlist] = useState([]);
  const waitlistRef=useRef([]); // mirror for updater-free saves (see gotcha above)
  const waitlistRevRef=useRef(0); // v16.0.0: revision-CAS ref (lib/revGuard.js)

  // v18.3.2: a useCallback, so the prune below can list it. It reads refs, two
  // state setters and imports, and the lint now checks that it keeps to them.
  // v19.3.0 (#1): the write is kept on the device until it lands, and one the server
  // refused, because another device had changed the list, is made again on the list as it
  // is now (`again`): parties are only added and removed, so both devices' changes stand.
  // It used to be said and dropped, and a party taken offline went with it.
  const saveRef=useRef(null);
  const aliveRef=useRef(false);
  useEffect(function(){aliveRef.current=true;return function(){aliveRef.current=false;};},[]);
  const saveWaitlist=useCallback(function(next,isSilent,again){
    if(!waitlistLoaded.current){
      console.warn("[SAFE] Refused to write waitlist — initial read has not completed yet.");
      if(!isSilent) setWriteWarning(NOT_LOADED_TEXT);
      if(again) releaseUnsent(again.kept);
      return;
    }
    // Captured ABOVE the mirror assignment — one line later and `prev` and
    // `computed` are the same object, so the diff reports nothing changed.
    const prev=waitlistRef.current;
    const computed=typeof next==="function"?next(prev):next;
    waitlistRef.current=computed;
    setWaitlist(computed);
    if(!isSilent&&!again) spendApproval();
    const rows=rowsBetween(prev,computed),tries=(again&&again.tries)||0;
    const kept=isSilent||!rows.length?null:keepUnsent({node:"waitlist",rows:rows,label:rows.map(function(r){return (r.mine||r.base).name;}).filter(Boolean).join(", ")+" (waitlist)"},again&&again.kept);
    if(again&&!rows.length){forgetUnsent(again.kept,true);return;}   // it had arrived
    // v16.0.0: revision-CAS write — a stale device's overwrite is rejected
    // server-side; the rollback echo restores waitlistRef/state via onValue.
    writeWithRev("waitlist",computed,waitlistRevRef,function(){
      if(kept&&tries<MAX_RETRIES){
        setTimeout(function(){
          if(aliveRef.current) saveRef.current(function(now){return applyKept(now,{node:"waitlist",rows:rows}).list;},isSilent,{kept:kept,tries:tries+1});
          else releaseUnsent(kept);
        },RETRY_MS*(tries+1));
        return;
      }
      forgetUnsent(kept,false);
      if(!isSilent) setWriteWarning("Couldn't save — this device's data was out of date and has been refreshed. Please redo the change.");
    },function(){
      forgetUnsent(kept,true);
      const entry=settingsWriteEntry("waitlist",prev,computed,{auto:isSilent===true});
      if(entry) emitActivity([entry]);
    },null,{loose:!isSilent&&!kept,onBlocked:function(){releaseUnsent(kept);}});
  },[setWriteWarning]);
  useEffect(function(){saveRef.current=saveWaitlist;},[saveWaitlist]);

  useEffect(function(){
    const unsub=onValue(ref(db,"waitlist"),function(snap){
      const val=snap.val();
      const arr=val?(Array.isArray(val)?val:Object.values(val)).filter(Boolean):[];
      waitlistRef.current=arr;
      setWaitlist(arr);
      waitlistLoaded.current=true;
    },dbError("waitlist"));
    return unsub;
  },[]);
  useEffect(function(){ return attachRev("waitlist",waitlistRevRef); },[]);

  // Auto-prune past-date entries once per load (and whenever a snapshot brings
  // stale ones in). Silent write — an auto-effect, per the write-guard contract.
  useEffect(function(){
    if(!waitlistLoaded.current) return;
    const today=todayStr();
    const stale=waitlist.some(function(w){return w&&w.date&&w.date<today;});
    if(!stale) return;
    saveWaitlist(function(prev){return prev.filter(function(w){return w&&(!w.date||w.date>=today);});},true);
  },[waitlist,saveWaitlist]);

  // ── CRUD ────────────────────────────────────────────────────────────────────
  // addToWaitlist accepts the raw fields (typically the booking/walk-in form's
  // current draft) and stamps id/createdAt/status.
  function addToWaitlist({name,phone,size,date,prefTime,notes,preference,tags}){
    const entry={
      id:genId(),
      name:name||"",
      phone:phone||"",
      size:Number(size)||2,
      date:date||todayStr(),
      prefTime:prefTime||null,
      notes:notes||"",
      createdAt:Date.now(),
      status:"waiting"
    };
    if(preference==="indoor"||preference==="outdoor") entry.preference=preference;
    const occ=cleanTagIds(tags);
    if(occ.length) entry.tags=occ;
    saveWaitlist(function(prev){return prev.concat([entry]);});
    return entry;
  }
  function removeFromWaitlist(id){
    saveWaitlist(function(prev){return prev.filter(function(w){return w.id!==id;});});
  }

  // ── v18.4.8: a party being booked ───────────────────────────────────────────
  // Book from the panel used to remove the entry as the booking was
  // dispatched, and a booking that then never landed (held, parked, discarded
  // from the banner, or lost with the tab) had lost its party as well. The
  // entry now stays stored until the booking lands. In between it is HELD: an
  // id in this per-device list, left out of the `waitlist` this hook returns,
  // so the panel, the badge and the matcher all stop offering it. Released
  // when the booking lands (after the removal) or is discarded. A reload
  // empties it, which is right: a booking still queued then is gone too.
  const [held,setHeld]=useState([]);
  const holdEntry=useCallback(function(id){
    setHeld(function(h){return h.includes(id)?h:h.concat([id]);});
  },[]);
  const releaseEntry=useCallback(function(id){
    setHeld(function(h){return h.includes(id)?h.filter(function(x){return x!==id;}):h;});
  },[]);
  const shown=useMemo(function(){return withoutHeld(waitlist,held);},[waitlist,held]);

  return { waitlist:shown, waitlistLoaded, saveWaitlist, addToWaitlist, removeFromWaitlist, holdEntry, releaseEntry };
}
