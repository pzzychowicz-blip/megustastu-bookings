// src/hooks/useReminders.jsx
//
// Phase D2 (v14.1.9): Reminder subsystem extracted from BookingApp into a
// self-contained hook. Owns all reminder state (list, fires, editor draft,
// delete-confirm), both write-guard refs (remindersLoaded, reminderFiresLoaded),
// both Firebase listeners (reminders / reminderFires), the prune-old-fires
// effect, the 30s tick that keeps banners snooze-accurate, both guarded write
// helpers (saveReminders / saveReminderFires), all eight action handlers, and
// the banner derivation + JSX. Banner JSX is built inside the hook so the
// `markReminderDone` / `snoozeReminderFire` handlers stay internal — they're
// only ever called from those banner buttons, never from outside.
//
// Hook signature:
//   const { ... } = useReminders({ nowMins, today, setWriteWarning });
//
// `nowMins` drives banner re-evaluation (passes through to getActiveReminderBanners), and
// `today` is the day it is counted in: one reading of the clock (useNowMins, v19.3.0).
// `setWriteWarning` is the same banner setter that usePersistence owns — exposed
// from the persistence hook so multiple subsystems can surface refusals through
// one UI element. When more save helpers appear in future hooks, this same
// argument pattern will repeat.
//
// What stays in BookingApp: the confirm-delete Overlay JSX and the ReminderEditor
// modal mount (both use App-scope styling like S, BTN, Overlay). Their state
// and handlers come back from the destructure; the JSX itself is rendered
// inline by BookingApp.

import { useState, useRef, useEffect } from "react";
import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { attachRev, writeWithRev } from "../lib/revGuard";
import { BTN, R, T, FW, H } from "../lib/constants";
import { mkBtn, SmallTag } from "../components/atoms";
import { BannerRows } from "../components/BannerRows";
import { genId } from "../lib/booking-logic";
import { dbError, NOT_LOADED_TEXT, NOT_LOADED_REMINDERS } from "../lib/dbError";
// v18.0.0 session 8: the activity log. `reminderFires` is deliberately NOT
// wired — it is the app recording that it fired a reminder, not a person doing
// something, and it writes on a timer.
import { settingsWriteEntry } from "../lib/activity";
import { emitActivity } from "../lib/activitySink";
import { sameDraft } from "../lib/drafts";
import {
  getActiveReminderBanners,
  pruneOldReminderFires,
  validateReminderDraft,
  draftFromReminder,
  REMINDER_MERGE,
  REMINDER_GONE
} from "../lib/reminders";
import { answerClash, mergeOnto, startFollow } from "../lib/draft-merge";
import { changedLine, clashAsk, keptSentence } from "../lib/merge-copy";
import { useFollowRow } from "./useFollowRow";
import { todayStr } from "../lib/day";

// What the words of a change can need of the app (lib/merge-copy.js): nothing here.
const NO_CTX={};

// v17.14.0: `reminderEditor` and `confirmReminderDel` are now OWNED BY APP and
// passed in, because they are two entries in the app's one modal stack — the
// same "legitimately shared" arrangement `confirmKitchen` has with `useWalkin`.
// Everything else about this hook is unchanged; the editor's baseline, dirty
// flag and save path still live here, because they are about REMINDERS rather
// than about which surface is on top.
export function useReminders({ nowMins, today, setWriteWarning, reminderEditor, setReminderEditor, setConfirmReminderDel, setBothChanged }){
  // v14 p7 deployment: same write-guard pattern as bookings/tableBlocks.
  const remindersLoaded=useRef(false);
  const reminderFiresLoaded=useRef(false);
  // v14 preview 7: Reminders state.
  //   reminders        — list of staff-set reminders (see reminderAppliesTo).
  //   reminderFires    — map of slot-key → {status, until?, at?} for dismissed
  //                      or snoozed fire slots. Scoped per-day via slot-key.
  //   reminderEditor   — null = editor closed; {id, draft} = editing/creating.
  //                      Sits on top of Settings (z=250) when open. PASSED IN
  //                      since v17.14.0 — it is an entry in App's modal stack.
  //   setReminderTick  — unused readback; 30s interval bumps this so banners
  //                      re-evaluate even between nowMins minute-boundary
  //                      updates (catches snooze expiry and time-arrivals).
  const [reminders, setReminders] = useState([]);
  const [reminderFires, setReminderFires] = useState({});
  // v17.8.0 unsaved-changes guard: the draft the editor was OPENED with. Set
  // ONLY by openNewReminder / openEditReminder — the two doors — so every other
  // setReminderEditor is a user edit and correctly reads as dirty. State rather
  // than a ref: it feeds a value derived during render.
  const [reminderBaseline, setReminderBaseline] = useState(null);
  // v19.3.0 (#2): the stored reminder as the editor last showed it, and what another
  // device has changed on it since (lib/draft-merge.js). null for a new one.
  const [reminderFollow, setReminderFollow] = useState(null);
  const [, setReminderTick] = useState(0);
  // v14 p7 deployment: Firebase-persisted reminder writes, write-guarded.
  //   `reminders` uses the same empty-array safety guard as bookings: if the
  //   DB had any reminders on load, saving an empty array would be refused
  //   unless user intent is explicit (i.e. prior delete+confirm flow).
  //   `reminderFires` does NOT have that guard — fire-state is allowed to
  //   shrink to {} legitimately (e.g. prune after midnight).
  // v16.0.0: BOTH saves converted to the ref-mirror shape (compute from a live
  // ref, then setState + write as plain statements) — retiring this hook's old
  // set()-inside-updater pattern, the shape that PERSISTED a duplicate waitlist
  // entry under StrictMode (see CLAUDE.md gotcha table / useWaitlist.js). The
  // writes are revision-CAS guarded (lib/revGuard.js): a stale device's
  // overwrite is rejected server-side and the rollback echo restores state.
  const remindersRef=useRef([]);
  const reminderFiresRef=useRef({});
  const remindersRevRef=useRef(0);
  const reminderFiresRevRef=useRef(0);
  function saveReminders(next,isSilent){
    if(!remindersLoaded.current){
      console.warn("[SAFE] Refused to write reminders — initial read has not completed yet.");
      if(!isSilent) setWriteWarning(NOT_LOADED_TEXT);
      return null;
    }
    // Captured ABOVE the mirror assignment — see useWaitlist for the reason.
    const prev=remindersRef.current;
    const computed=typeof next==="function"?next(prev):next;
    remindersRef.current=computed;
    setReminders(computed);
    writeWithRev("reminders",computed,remindersRevRef,function(){
      if(!isSilent) setWriteWarning("Couldn't save — this device's data was out of date and has been refreshed. Please redo the change.");
    },function(){
      const entry=settingsWriteEntry("reminders",prev,computed,{auto:isSilent===true});
      if(entry) emitActivity([entry]);
    },undefined,{loose:!isSilent});
    // v18.20.0: what was stored, for Settings' Undo (null above: a refused
    // save records nothing). The three savers below hand it on.
    return computed;
  }
  function saveReminderFires(next){
    if(!reminderFiresLoaded.current){
      console.warn("[SAFE] Refused to write reminderFires — initial read has not completed yet.");
      return;
    }
    const computed=typeof next==="function"?next(reminderFiresRef.current):next;
    reminderFiresRef.current=computed;
    setReminderFires(computed);
    writeWithRev("reminderFires",computed,reminderFiresRevRef,function(){},undefined,undefined,{loose:false});
  }
  // Firebase listeners — reminders. Array stored; object-form also tolerated
  // (defensive — matches the tableBlocks pattern).
  useEffect(function(){
    const unsub=onValue(ref(db,"reminders"),function(snap){
      const val=snap.val();
      const arr=val?(Array.isArray(val)?val:Object.values(val)).filter(Boolean):[];
      remindersRef.current=arr;
      setReminders(arr);
      remindersLoaded.current=true;
      setReminderEditor(function(e){return e&&e.refused?Object.assign({},e,{refused:""}):e;});
    },dbError("reminders"));
    return unsub;
  },[setReminderEditor]);
  useEffect(function(){
    const unsub=onValue(ref(db,"reminderFires"),function(snap){
      const val=snap.val();
      const m=val&&typeof val==="object"?val:{};
      reminderFiresRef.current=m;
      setReminderFires(m);
      reminderFiresLoaded.current=true;
    },dbError("reminderFires"));
    return unsub;
  },[]);
  useEffect(function(){ return attachRev("reminders",remindersRevRef); },[]);
  useEffect(function(){ return attachRev("reminderFires",reminderFiresRevRef); },[]);
  // Prune fire-state entries older than today. Runs AFTER reminderFires has
  // loaded (hence the dep on reminderFiresLoaded.current via a second effect
  // that watches `reminderFires` itself — once data arrives, we clean it).
  // Using `reminderFires` as dep could loop infinitely if prune is a no-op
  // each time; we guard by only writing when the key set actually shrinks.
  useEffect(function(){
    if(!reminderFiresLoaded.current) return;
    const today=todayStr();
    const pruned=pruneOldReminderFires(reminderFires,today);
    if(Object.keys(pruned).length!==Object.keys(reminderFires||{}).length){
      saveReminderFires(pruned);
    }
   
  },[reminderFires]);
  // 30s tick so the banner list re-evaluates between nowMins ticks (which
  // only update on minute boundaries). Without this, a snooze expiring
  // mid-minute could stay hidden for up to 60s longer than intended.
  useEffect(function(){
    const t=setInterval(function(){setReminderTick(function(x){return x+1;});},30000);
    return function(){clearInterval(t);};
   
  },[]);
  // Reminder action handlers.
  function markReminderDone(fireKey){
    saveReminderFires(function(prev){const n=Object.assign({},prev);n[fireKey]={status:"done",at:Date.now()};return n;});
  }
  function snoozeReminderFire(fireKey){
    saveReminderFires(function(prev){const n=Object.assign({},prev);n[fireKey]={status:"snoozed",until:Date.now()+15*60*1000};return n;});
  }
  // v17.8.0: flatten a reminder draft before diffing it. `sameDraft`'s norm()
  // falls back to JSON.stringify for a nested object, which is key-ORDER
  // sensitive — and `recurrence` is rebuilt by spreads all over ReminderEditor,
  // so two equivalent drafts could serialise differently and read as dirty. The
  // arrays survive as arrays because norm() sorts those, which is right here:
  // reordering `times` or `days` is not an edit.
  function flatReminder(d){
    if(!d) return null;
    const rec=d.recurrence||{};
    return {text:d.text,active:d.active,times:d.times,rec_type:rec.type,rec_date:rec.date,rec_days:rec.days};
  }
  const reminderDirty=!!reminderEditor&&!sameDraft(flatReminder(reminderEditor.draft),flatReminder(reminderBaseline));

  // v19.3.0 (#2, Patryk): the open editor follows its reminder as the booking form does
  // its booking, so Save writes what was changed HERE. It wrote all four fields back as
  // the editor had them: fix a typo, and a reminder paused elsewhere was running again.
  const openRow=reminderEditor&&reminderFollow?reminders.find(function(r){return r.id===reminderEditor.id;})||null:null;
  const reminderGone=reminderEditor&&reminderFollow&&!openRow?REMINDER_GONE:"";
  useFollowRow({
    spec:REMINDER_MERGE,follow:reminderFollow,setFollow:setReminderFollow,row:openRow,
    draft:reminderEditor&&reminderEditor.draft,setDraft:function(d){setReminderEditor(function(prev){return prev?Object.assign({},prev,{draft:d}):null;});},
    baseline:reminderBaseline,setBaseline:setReminderBaseline,ctx:NO_CTX
  });
  const reminderChanged=openRow?changedLine(REMINDER_MERGE,reminderFollow,reminderEditor.draft,NO_CTX):null;
  // What Save has to ask first, as "Changed on another device too" takes it, or null.
  // App has the one window for this editor and the booking form, and `of` says whose.
  function reminderAsk(){
    const ask=openRow?clashAsk(REMINDER_MERGE,reminderFollow,reminderEditor.draft,NO_CTX):null;
    return ask?Object.assign({of:"reminder"},ask):null;
  }

  function openNewReminder(){
    const today=todayStr();
    const draft={text:"",times:["21:00"],recurrence:{type:"once",date:today,days:[]},active:true};
    setReminderBaseline(draft);
    setReminderFollow(null);
    setReminderEditor({id:"new",draft:draft});
  }
  function openEditReminder(r){
    const draft=draftFromReminder(r);
    setReminderBaseline(draft);
    setReminderFollow(startFollow(r));
    setReminderEditor({id:r.id,draft:draft});
  }
  // `answer` is {keys, side} from the window: the save it stopped, going on. It goes into
  // the editor first, which stays open when the reminder it makes is one Save refuses.
  function saveReminderFromEditor(answer){
    if(!reminderEditor) return null;
    const id=reminderEditor.id;
    let d=reminderEditor.draft;
    if(answer){
      const a=answerClash(REMINDER_MERGE,reminderFollow,d,reminderBaseline,answer.keys,answer.side);
      d=a.draft;
      setReminderEditor({id:id,draft:d});setReminderBaseline(a.baseline);setReminderFollow(a.follow);
    }
    if(reminderGone||validateReminderDraft(d)) return null; // UI button is disabled; guard here too.
    // v19.3.0 (#1, Patryk): a save before the first read keeps the editor open with what was
    // typed, and says so in it: the red strip is behind the window.
    if(!remindersLoaded.current){
      setReminderEditor({id:id,draft:d,refused:NOT_LOADED_REMINDERS});
      return null;
    }
    const ask=answer?null:reminderAsk();
    if(ask){setBothChanged(ask);return null;}
    // Normalize: dedupe times, sort ascending, trim text.
    const uniqTimes=Array.from(new Set(d.times));uniqTimes.sort();
    const cleanDraft=Object.assign({},d,{times:uniqTimes,text:d.text.trim()});
    let saved;
    if(id==="new"){
      const newR=Object.assign({id:genId(),createdAt:Date.now()},cleanDraft);
      saved=saveReminders(function(prev){return prev.concat([newR]);});
    } else {
      // Onto the reminder as this device holds it now, which can be a frame ahead of the
      // one the editor has followed. By then there is nobody to ask, so theirs stays.
      let kept=[];
      saved=saveReminders(function(prev){return prev.map(function(r){
        if(r.id!==id) return r;
        const m=mergeOnto(REMINDER_MERGE,answer?r:reminderFollow.seen,cleanDraft,r,NO_CTX);
        kept=m.kept;
        return Object.assign({},r,m.draft);
      });});
      const told=keptSentence(REMINDER_MERGE,"Reminder",kept,[],NO_CTX);
      if(told) setWriteWarning(told);
    }
    setReminderEditor(null);
    return saved;
  }
  function deleteReminder(id){
    // v14 p7 fix: open in-app confirmation. Actual removal happens in doDeleteReminder.
    setConfirmReminderDel(id);
  }
  function doDeleteReminder(id){
    const saved=saveReminders(function(prev){return prev.filter(function(r){return r.id!==id;});});
    setConfirmReminderDel(null);
    return saved;
  }
  function toggleReminderActive(id){
    return saveReminders(function(prev){return prev.map(function(r){return r.id===id?Object.assign({},r,{active:!r.active}):r;});});
  }

  // v14 p7: reminder banners. Recomputed each render (cheap). nowMins ticks
  // every minute; reminderTick forces re-render every 30s for snooze-expiry.
  // Uses TODAY (not viewDate) — reminders are operational, not tied to the
  // day being viewed. So a reminder fires at 21:00 regardless of whether
  // staff are looking at tomorrow's timeline. v19.3.0: `today` comes with `nowMins`; read
  // apart, midnight had the new day's date with 23:59, and every reminder of that day was due.
  const activeReminderBanners=getActiveReminderBanners(reminders,reminderFires,today,nowMins);
  // One row per active fire slot, stacked vertically. Amber (distinct from the
  // green success toasts and red error banners), with Done + Snooze actions.
  // v17.8.0: on the shared banner pane (see BannerRows.jsx / AppBanners.jsx) —
  // 1px border, soft tint, a semantic dot instead of the ⏰ glyph plus a 2px
  // amber ring. v17.8.0 had only just moved this off raw hex literals; the
  // literals were the correctness bug, this is the consistency one.
  // v17.8.0: this is a SECTION BODY now, not a pane. NotificationStrip owns the
  // one pane every notification shares (see NotificationStrip.jsx) and draws
  // the dot + "Reminder" title + count header, so each row here supplies only
  // its time, text and actions. The rows line up with the section titles above
  // them (NOTIF_GUTTER, applied by BannerRows since v18.19.0) and are
  // hairline-separated like every other section's. `reminderCount` is exported
  // alongside because the strip needs the count as data for its collapsed summary.
  //
  // v18.19.0 (the motion sweep): the rows go through BannerRows, as the strip's
  // six other row sections do. They were a plain map, the one section whose rows
  // did not fold: with two reminders up, Done on the first took its row out in
  // one frame and moved the second row's Done up under the finger. BannerRows
  // owns the padding to the section's gutter and the hairline between rows, so a
  // row here is its content and its 8px of height; a leaving row is the copy its
  // Reveal kept, inert until it is gone.
  const reminderCount=activeReminderBanners.length;
  const reminderByKey={};
  activeReminderBanners.forEach(function(ab){reminderByKey[ab.fireKey]=ab;});
  function reminderRow(fireKey){
      const ab=reminderByKey[fireKey];
      if(!ab) return null;
      return (
        <div
          style={{padding:"8px 0",display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><div
            style={{display:"flex",alignItems:"center",gap:8,flex:1,minWidth:0,flexWrap:"wrap"}}>{/* v17.8.0: a SOLID chip on ListView's `locked` pattern — SmallTag, the
              fill carrying the colour, --text-on-accent text, a neutral
              --border-glass rim. As dimmed amber text it was the same colour and
              nearly the same weight as the sentence beside it, so the one thing
              you scan a reminder row FOR did not separate from the thing you
              read. Graphite (--tag-flag) rather than a semantic hue: the time is
              metadata about the reminder, not a state of it, which is exactly
              what that token is for. */}
              <SmallTag label={ab.time} style={{background:"var(--tag-flag)",color:"var(--text-on-accent)",border:"1px solid var(--border-glass)",fontWeight: FW.bold,fontVariantNumeric:"tabular-nums",whiteSpace:"nowrap",flexShrink:0}} /><span
              style={{fontSize: T.body,color:"var(--text-primary)",fontWeight: FW.semi,wordBreak:"break-word"}}>{ab.reminder.text}</span></div><div style={{display:"flex",gap:6,flexShrink:0}}><button
              onClick={function(){snoozeReminderFire(ab.fireKey);}}
              title="Hide this reminder and bring it back in 15 minutes"
              className="mgt-hover-scale mgt-press"
              style={mkBtn({fontSize: T.body,minHeight:H.chrome,padding:"4px 12px",background:BTN.quiet})}>Snooze 15m</button><button
              onClick={function(){markReminderDone(ab.fireKey);}}
              title="Mark this reminder done, so it goes away"
              className="mgt-hover-scale mgt-press"
              style={mkBtn({fontSize: T.body,minHeight:H.chrome,padding:"6px 14px",background:"var(--app-success-solid)"})}>Done</button></div></div>
      );
  }
  const reminderBanners=reminderCount?<BannerRows ids={activeReminderBanners.map(function(ab){return ab.fireKey;})} renderRow={reminderRow} />:null;

  return {
    reminders,
    saveReminders,
    reminderDirty,
    saveReminderFromEditor,
    doDeleteReminder,
    openNewReminder, openEditReminder,
    deleteReminder, toggleReminderActive,
    reminderBanners, reminderCount,
    reminderChanged, reminderGone, reminderAsk,
  };
}
