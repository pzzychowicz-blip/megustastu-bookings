// src/lib/reminders.js
// Pure reminder logic — slot keys, applicability checks, active banner
// computation, fire-state pruning, draft validation. No React, no DOM, no
// Firebase.
//
// Phase A extraction (v15-refactor): moved verbatim from App v.14.1 dev.jsx
// lines 441–521. No semantic changes.

import { toMins } from "./booking-logic";
import { todayStr, nowMinutes, weekdayShort, WEEKDAY_SHORT, formatDay } from "./day";

// ── v14 preview 7: Reminder helpers (module-level, pure) ────────────────────
// `rem_<id>_<YYYY-MM-DD>_<HH:MM>` — identifies one fire slot. Per-slot keys
// let staff dismiss the 21:00 banner without affecting the 22:00 banner of
// the same reminder.
export function reminderFireKey(id,date,time){return "rem_"+id+"_"+date+"_"+time;}

// Is this reminder active for the given date? Handles both recurrence types.
// For weekly, the weekday of the DATE itself (v18.15.0: through `weekdayShort`,
// all-UTC, where it read `new Date(date+"T12:00:00").getDay()`, local noon, to
// sidestep DST; both name the date's own weekday, and a non-canonical date
// matches no weekday in either).
export function reminderAppliesTo(r,date){
  if(!r||!r.active) return false;
  var rec=r.recurrence||{};
  if(rec.type==="once") return rec.date===date;
  if(rec.type==="weekly"){
    const wd=weekdayShort(date);
    const dow=wd?WEEKDAY_SHORT.indexOf(wd):-1;
    return Array.isArray(rec.days)&&rec.days.indexOf(dow)>=0;
  }
  return false;
}

// Which reminder slots are currently needing display? A slot qualifies when
// (a) the reminder applies to `date`, (b) its time-of-day <= nowMins,
// (c) it's not marked `done`, (d) it's not snoozed past `Date.now()`.
// Sorted by time ascending (earliest-fired at top — typically most urgent).
export function getActiveReminderBanners(reminders,fires,date,nowMins){
  var out=[];
  var nowMs=Date.now();
  (reminders||[]).forEach(function(r){
    if(!reminderAppliesTo(r,date)) return;
    (r.times||[]).forEach(function(t){
      if(toMins(t)>nowMins) return;
      var key=reminderFireKey(r.id,date,t);
      var st=fires?fires[key]:null;
      if(st){
        if(st.status==="done") return;
        if(st.status==="snoozed"&&st.until&&nowMs<st.until) return;
      }
      out.push({reminder:r,time:t,fireKey:key});
    });
  });
  out.sort(function(a,b){return toMins(a.time)-toMins(b.time);});
  return out;
}

// Prune fire-state entries for dates earlier than today. Runs once on mount
// to keep storage lean — without this, dismissed entries accumulate.
// Today's entries are kept so same-day reopens don't re-fire dismissed slots.
export function pruneOldReminderFires(fires,todayStr){
  if(!fires||typeof fires!=="object") return {};
  var next={};
  Object.keys(fires).forEach(function(k){
    var m=k.match(/_(\d{4}-\d{2}-\d{2})_/);
    if(m&&m[1]>=todayStr) next[k]=fires[k];
  });
  return next;
}

// How often a reminder comes up, as its card says it: "Once on Thu 24.12",
// "Weekly: Mon, Wed". Shared with what the editor says of another device's change.
export function recurrenceText(recurrence){
  const rec=recurrence||{};
  if(rec.type==="once") return "Once on "+formatDay(rec.date);
  if(rec.type==="weekly") return "Weekly: "+(rec.days||[]).slice().sort(function(a,b){return a-b;}).map(function(i){return WEEKDAY_SHORT[i];}).join(", ");
  return "";
}

// ── v19.3.0 (#2, Patryk): a reminder changed on two devices ─────────────────
// What the editor opens with, which is also how it sees the stored one: its own
// copy, so nothing typed reaches the list before Save.
export function draftFromReminder(r){
  const rec=r.recurrence||{};
  return {text:r.text,times:(r.times||[]).slice(),recurrence:Object.assign({},rec,{days:(rec.days||[]).slice()}),active:!!r.active};
}

const inOrder=(list)=>Array.from(new Set(list||[])).sort().join(", ");
// What it does: the date for a one-off, the weekdays for a weekly one. The editor
// keeps the other half under it for a change of mind, and that is no difference.
function sameRecurrence(a,b){
  const x=a.recurrence||{},y=b.recurrence||{};
  return x.type===y.type&&(x.type==="weekly"?inOrder(x.days)===inOrder(y.days):x.date===y.date);
}

// The editor's SPEC for lib/draft-merge.js, as BOOKING_MERGE is the booking form's.
// A reminder keeps no history, so nothing says who changed it: "another device".
export const REMINDER_MERGE={
  noun:"reminder",
  view:draftFromReminder,
  fields:[
    {key:"text",label:"Text",word:"text",long:true,
      same:function(a,b){return String(a.text||"").trim()===String(b.text||"").trim();},
      text:function(d){return String(d.text||"").trim()||"none";}},
    {key:"times",label:"Times",word:"times",plural:true,
      same:function(a,b){return inOrder(a.times)===inOrder(b.times);},
      text:function(d){return inOrder(d.times)||"none";}},
    {key:"recurrence",label:"Recurrence",word:"recurrence",same:sameRecurrence,
      text:function(d){return recurrenceText(d.recurrence);}},
    {key:"active",label:"Status",word:"status",text:function(d){return d.active?"Active":"Inactive";}},
  ],
};
export const REMINDER_GONE="This reminder was deleted on another device, so it can't be saved. Make a new reminder if it is still needed.";

// Validate a reminder draft from the editor. Returns an error string, or null
// if valid. For once-reminders: at least one (date,time) combo must be in the
// future (per design decision — no dead reminders allowed). For weekly: no
// past-time check needed (recurs forever), but at least one weekday required.
export function validateReminderDraft(d){
  if(!d||!d.text||!d.text.trim()) return "Text is required.";
  if(!Array.isArray(d.times)||!d.times.length) return "Add at least one time.";
  for(var i=0;i<d.times.length;i++){if(!/^\d{2}:\d{2}$/.test(d.times[i])) return "Invalid time format.";}
  var rec=d.recurrence||{};
  if(rec.type==="once"){
    if(!rec.date) return "Pick a date.";
    // v17.16.2 (CT-2B-03): `today` and `nowM` must read ONE clock. Reading the
    // date from toISOString compared a UTC date against a local clock, so all
    // summer, between 00:00 and 01:00, a reminder for the real today skipped the
    // past-times check entirely. Since v18.15.0 both are the restaurant's clock
    // (`todayStr` and `nowMinutes` on the same instant).
    var now=new Date();var today=todayStr(now);
    if(rec.date<today) return "Date is in the past.";
    if(rec.date===today){
      const nowM=nowMinutes(now);
      var anyFuture=d.times.some(function(t){return toMins(t)>nowM;});
      if(!anyFuture) return "All times are in the past.";
    }
  } else if(rec.type==="weekly"){
    if(!Array.isArray(rec.days)||!rec.days.length) return "Pick at least one weekday.";
  } else {
    return "Pick a recurrence type.";
  }
  return null;
}
