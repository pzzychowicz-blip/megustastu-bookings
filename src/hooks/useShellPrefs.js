// src/hooks/useShellPrefs.js
//
// v18.13.2: what this device and this account have set the shell to, out of
// BookingApp, in `useSettingsPanel`'s shape: the statements moved verbatim and in
// their original order, the hook returns plain per-render values and functions,
// and App destructures them at the call.
//
//   themePref, isDark, onToggleDark, onToggleAutoTheme      the theme
//   appWidth, onSetAppWidth                                 App width
//   appWidthFit, onToggleAppWidthFit                        Fit width, v18.18.0
//   reduceMotion, planGestures, planAvail, navLocked,
//   splitEnabled, and their onToggle*                       the five PREF_SPEC booleans
//   swEnabled, onToggleSw                                   the offline shell's switch
//   tlSettings, onSetTlSetting                              Timeline zoom and follow
//   largeText, onToggleLargeText                            Larger text
//   indoorTint, onToggleIndoorTint                          Tint indoor tables on the Timeline
//   cellBook, onToggleCellBook                              Tap an empty cell to book, on the Timeline
//   vibrateOnDrag, onToggleVibrate                          Vibrate on drag (lib/haptics.js)
//   dragHold, onSetDragHold                                 Drag hold (lib/drag-hold.js), v18.17.0
//   fitHeight, onSetFitHeight, canFit                       Fit height (lib/row-fit.js), v19.1.0
//   rows {hand, fit}, onSetRowSize(px | "fit" | "base")       the Timeline's rows, for the card on screen
//   planFits, onSetPlanWide(wide)                           the Plan's floor, the same way
//   split, focusedPane, setFocusedPane, applySplit,
//   fitTimeline, confirmSplit, swapSides, toggleSplitDir,
//   exitSplit, setSplitRatio, splitSideBySideOk             Split View
//   shellFixed                                              the fixed shell's one flag
//
// `pickView` stays in App: it is a view switch first and reads `view` and
// `bumpSlide`, so it takes `applySplit`, `fitTimeline` and `setFocusedPane` from
// here. App's mount effect sets `<body>`'s baseline style and sits above this hook's
// call, so it still runs before the `shellFixed` effect here (effects fire in
// declaration order). **Never pass the returned object as a prop**: it is new every
// render, and a memoised view would re-render with it.
//
// The offline shell's effect below is the registration. Its `bookingsReady` gate is
// load-bearing: read the `mgt-service-worker` skill before changing it.

import { useState, useRef, useEffect, useLayoutEffect } from "react";
import { VIEW_ORDER, SPLIT_DIVIDER_PX } from "../lib/constants";
import { readSwEnabled, setSwEnabled, applyServiceWorker } from "../lib/serviceWorker";
import { readVibrate, setVibrate } from "../lib/haptics";
import { readDragHold, setDragHold } from "../lib/drag-hold";
import { FIT_ROW_MIN, clampRow, isPhoneScreen } from "../lib/row-fit";
import { pageW } from "../lib/page-size";
import { useThemeMode } from "./useThemeMode";
import { PREF_SPEC, PREF_NAMES, readPrefValue, prefLocalValue } from "./useUserPrefs";

// ── v17.9.0: DEV-only theme override ──────────────────────────────────────────
// Since v17.6.0 the theme follows the signed-in ACCOUNT (settings/users/{uid}/
// prefs), and that overrides both localStorage["mgt-theme"] and OS emulation. So
// looking at dark mode meant toggling it in Settings — i.e. WRITING to the real
// user's saved preferences to inspect a colour. v17.8.0's contrast pass avoided
// that by computing ratios against the token values instead, which is sound, and
// is not the same thing as looking at the screen.
//
// `?theme=dark` / `?theme=light` forces the theme for one page load. It is inert
// in production twice over: Vite strips the `import.meta.env.DEV` branch from the
// bundle, and index.html's no-flash script (which has no import.meta.env of its
// own) gates on hostname.
//
// The NON-write is the whole point. While an override is live the prefs-seeding
// effect skips its theme branch and onToggleDark skips saveUserPrefs, so a theme
// check leaves the signed-in user's node exactly as it found it.
function devThemeOverride(){
  if(!import.meta.env.DEV) return undefined;
  try{
    const v=new URLSearchParams(window.location.search).get("theme");
    if(v==="dark") return true;
    if(v==="light") return false;
  }catch{/* ignore */}
  return undefined;
}
// Read once at module load: the override is a property of how the page was
// opened, so it cannot change without a reload.
const DEV_THEME_FORCED=devThemeOverride()!==undefined;

// ── v14.2.0: Dark-mode preference reader ──────────────────────────────────────
// Per-device theme lives in localStorage["mgt-theme"]. Returns the explicit
// preference for useThemeMode: true (dark) | false (light) | undefined (follow
// the OS live — which is also what "auto", v18.0.0's Automatic dark mode, reads as). MUST
// mirror the no-flash inline script in index.html — same key,
// same value convention ("dark"/"light"), and since v17.9.0 the same
// ?theme= override, which wins over the stored key at both sites.
export function readThemePref(){
  const forced=devThemeOverride();
  if(forced!==undefined) return forced;
  try{
    const v=localStorage.getItem("mgt-theme");
    if(v==="dark") return true;
    if(v==="light") return false;
  }catch{/* ignore */}
  return undefined;
}

// v17.0.0 correction: per-device max app width (px). localStorage like the
// theme — screen size is a device property, not restaurant config. The 1.08
// hover-scale lift overflowed the viewport at a fixed 1600 on smaller
// monitors, so the width is a Settings→General stepper (900–2400, step 50).
// Round 3: no stored value → default to THIS screen's width minus 150px
// margins each side (rounded to 50), so the app fills the browser out of the
// box without ever overflowing it.
const APP_WIDTH_MIN=900, APP_WIDTH_MAX=2400;

// The width this device stored, or null for none (or one out of range).
function storedAppWidth(){
  try{
    const v=parseInt(localStorage.getItem("mgt-appwidth"),10);
    if(Number.isFinite(v)&&v>=APP_WIDTH_MIN&&v<=APP_WIDTH_MAX) return v;
  }catch{/* ignore */}
  return null;
}
function readAppWidth(){
  const v=storedAppWidth();
  if(v!==null) return v;
  const w=Math.round((pageW(window)-300)/50)*50;
  return Math.max(APP_WIDTH_MIN,Math.min(APP_WIDTH_MAX,w));
}

// v18.18.0 (Patryk, item 3): "Fit to screen" ("Fit width" since v19.1.0), a switch ON by default on every
// device, including one that already stored a width: the app takes the window's
// whole width, and the stored width waits until the switch is turned off. So only
// "0" is ever stored, under its own key, and `mgt-appwidth` is never read to decide it.
const APP_FIT_KEY="mgt-appwidth-fit";
function readAppWidthFit(){
  try{return localStorage.getItem(APP_FIT_KEY)!=="0";}catch{return true;}
}
// While it is on, the width the stepper and ⇧+ / ⇧− start from: the window's,
// rounded down to 50 and kept to the stepper's range, so a step is from what is seen.
export function fitAppWidth(winW){
  return Math.max(APP_WIDTH_MIN,Math.min(APP_WIDTH_MAX,Math.floor(winW/50)*50));
}
// When it is turned off with no width stored, the width stored instead: the
// window's, rounded UP to 50. The shell fills the window less its 16px sides, and
// rounding down can land under that (v18.18.0 /code-review, measured on DEV at the
// tablet's 998: fitAppWidth's 950 under a 966px shell, so the app narrowed 16px at
// the tap). Up is never under it, and stays on the stepper's 50s.
export function keptAppWidth(winW){
  return Math.max(APP_WIDTH_MIN,Math.min(APP_WIDTH_MAX,Math.ceil(winW/50)*50));
}

// v17.5.0: the persisted Split View, per device. Restored on load so a split
// survives a reload/redeploy — losing your layout on every refresh would make
// the feature not worth setting up.
const SPLIT_KEY="mgt-split";   // also PREF_SPEC.splitEnabled.clears — keep in step
// v17.14.0: read one of the boolean prefs off this device, per its
// PREF_SPEC convention. The try/catch is the same one the four initializers
// each carried; the default on a throw is the pref's own default, which is
// exactly what an absent key means.
function readPrefLS(name){
  const spec=PREF_SPEC[name];
  try{return readPrefValue(spec.store,localStorage.getItem(spec.ls));}
  catch{return readPrefValue(spec.store,null);}
}
// Validate HARD, and return null on anything unexpected: a hand-edited or
// half-written key must never be able to wedge the app in a broken layout, and
// the same view appearing twice would collide on the singleton per-view state
// (timelineZoom / selectedListId / showFinished).
function readSplit(){
  try{
    if(!readPrefLS("splitEnabled")) return null;   // master switch off — v17.14.0: was a
    // second hand-written read of the same key, which is the drift PREF_SPEC exists to stop.
    if(typeof window!=="undefined"&&pageW(window)<600) return null; // tablet/desktop only
    const s=JSON.parse(localStorage.getItem(SPLIT_KEY)||"null");
    if(!s||typeof s!=="object") return null;
    if(VIEW_ORDER.indexOf(s.a)===-1||VIEW_ORDER.indexOf(s.b)===-1||s.a===s.b) return null;
    if(s.dir!=="v"&&s.dir!=="h") return null;
    const r=Number(s.ratio);
    return {a:s.a,b:s.b,dir:s.dir,ratio:Number.isFinite(r)&&r>=0.2&&r<=0.8?r:0.5};
  }catch{return null;}
}

// ── v17.11.0: a Timeline needs horizontal room, and a side-by-side split
// halves exactly the dimension it needs most ────────────────────────────────
// The `winW < 600` gate above already says "a view needs room, and a Timeline in
// a ~180px pane is unusable". That reasoning is about the PANE and was only ever
// applied to the WINDOW. Measured live at 1280px in a 50/50 side-by-side split:
// the Timeline's own scroller is **371px against a 2896px grid — 13% of the
// service visible at once**.
//
// Scrolling a timeline is normal; that is not the complaint. The complaint is
// that a half-width Timeline can show you the whole day OR readable blocks and
// never both, and the view exists to do both — "where does the evening stand" is
// the question it answers.
//
// The number is derived, not chosen. Measured on the live DOM, a pane loses
// ~124px to the table-label column (58) and the card's own padding and gutters
// before the grid starts. On the reference 10-hour day a 90-minute booking is
// 15% of the grid, and v17.9.1's own width budget says a block needs 138px
// (NAME_MIN 55 + the assign handle 41 + the size ring 24 + v17.11.0's status
// mark 18) before its guest name renders at all. 138 / 0.15 = 920px of grid,
// + 124 = 1044. Rounded up to the divider-inclusive figure below.
//
// A STACKED split is always fine — it halves the height, and fewer visible table
// rows is what scrolling is for.
const MIN_TL_PANE=1050;
// `tlPane` is "a" or "b" — which side the Timeline is on. Pure, so the menu, the
// view-switcher and the repair effect all ask the same question one way.
function tlPaneOk(appW,dir,ratio,tlPane){
  if(dir!=="v") return true;
  const share=tlPane==="a"?ratio:1-ratio;
  return (appW-SPLIT_DIVIDER_PX)*share>=MIN_TL_PANE;
}
// v19.0.0: may this split be drawn side by side, at its OWN ratio? One question, asked
// by the repair effect, fitTimeline and the header's direction button, so they cannot
// disagree: the button used to write `v` and the repair `h` straight back. A split
// with no Timeline always may.
export function sideBySideFits(appW,s){
  const tlPane=s.a==="timeline"?"a":s.b==="timeline"?"b":null;
  return !tlPane||tlPaneOk(appW,"v",s.ratio,tlPane);
}
// Why the button is refused: its hover text, and what a tap on it says.
export const SPLIT_NARROW_TEXT="Too narrow to put the timeline side by side.";

// v17.2.0: per-device Timeline zoom/follow settings (theme pattern — key absent
// = default). Four localStorage keys: mgt-tl-followzoom (zoom the Follow button
// jumps to, was hard-coded 4), mgt-tl-defaultzoom (zoom on app open, was 1),
// mgt-tl-followlead (minutes of past shown behind the now-line while Following,
// was 30) and mgt-tl-maxzoom (the + button's ceiling, was 5). Per-device on
// purpose — zoom comfort depends on the device's screen, like App width.
const TL_SETTING_BOUNDS={
  followZoom:{key:"mgt-tl-followzoom",def:4,min:1,max:10,step:0.5},
  defaultZoom:{key:"mgt-tl-defaultzoom",def:1,min:1,max:10,step:0.5},
  followLead:{key:"mgt-tl-followlead",def:30,min:0,max:120,step:15},
  maxZoom:{key:"mgt-tl-maxzoom",def:5,min:2,max:10,step:0.5}
};
function readTlNum(b){
  try{
    const v=parseFloat(localStorage.getItem(b.key));
    if(Number.isFinite(v)&&v>=b.min&&v<=b.max&&Math.round(v/b.step)*b.step===v) return v;
  }catch{/* ignore */}
  return b.def;
}
// v18.14.0 (H2): per-device "Larger text", the whole app's since v19.3.0 (#10). The same reasoning as
// zoom: it answers this screen at this distance, so a phone must not inherit the
// tablet's. Default off, so only "1" is ever stored.
const LARGE_TEXT_KEY="mgt-tl-largetext";
function readLargeText(){
  try{return localStorage.getItem(LARGE_TEXT_KEY)==="1";}catch{return false;}
}
// v19.1.0 (Patryk): Fit height, this device's like the width. One switch for the
// device and one per view, stored only where it is not FIT_H_DEF's. `timeline` starts
// OFF: the normal view opens at the 44px rows it always had, and that switch and the
// Timeline's own Fit button are one thing. `minRow` is the smallest row the fit may draw.
const FIT_H_DEF={on:true,timeline:false,plan:true,list:true};
const FIT_H_KEYS={on:"mgt-fit-h",timeline:"mgt-fit-h-timeline",plan:"mgt-fit-h-plan",list:"mgt-fit-h-list"};
const FIT_ROW_BOUND=Object.assign({key:"mgt-fit-h-minrow"},FIT_ROW_MIN);
function readFitHeight(){
  const out={minRow:readTlNum(FIT_ROW_BOUND)};
  Object.keys(FIT_H_KEYS).forEach(function(k){
    out[k]=FIT_H_DEF[k];
    try{
      const v=localStorage.getItem(FIT_H_KEYS[k]);
      if(v==="0"||v==="1") out[k]=v==="1";
    }catch{/* ignore */}
  });
  return out;
}
// v19.1.0 (Patryk): the Timeline's row height set by hand, this device's. Kept apart for
// the full-screen card, which has different room. null is the card's default, stored as
// nothing: `fitHeight.timeline` says which in the normal view, and full screen fits,
// unless it holds "base", the normal height (44, or 52 with Larger text) asked for there.
const ROW_SIZE_KEYS={normal:"mgt-tl-rowh",full:"mgt-tl-rowh-full"};
function readRowSize(){
  const out={normal:null,full:null};
  try{
    Object.keys(ROW_SIZE_KEYS).forEach(function(k){
      const s=localStorage.getItem(ROW_SIZE_KEYS[k]), v=parseInt(s,10);
      if(Number.isFinite(v)) out[k]=clampRow(v);
      else if(k==="full"&&s==="base") out[k]=s;
    });
  }catch{/* ignore */}
  return out;
}
// v19.1.0 (Patryk): the Plan at the width of its card in full screen, apart from the normal
// view's, which is `fitHeight.plan`. This device's, stored only when on.
const PLAN_WIDE_FULL_KEY="mgt-plan-wide-full";
function readPlanWideFull(){
  try{return localStorage.getItem(PLAN_WIDE_FULL_KEY)==="1";}catch{return false;}
}
// v18.14.0 (correction 2): per-device "Tint indoor tables", the same reasoning as
// Larger text. Default on, so only "0" is ever stored.
const INDOOR_TINT_KEY="mgt-tl-indoortint";
function readIndoorTint(){
  try{return localStorage.getItem(INDOOR_TINT_KEY)!=="0";}catch{return true;}
}
// v18.16.0: per-device "Tap an empty cell to book". Per device like its
// neighbours, and for a reason of its own: it answers how this screen is touched
// (a tablet on the pass with wet hands, a laptop with a mouse), not who is signed
// in. Default on, so only "0" is ever stored.
const CELL_BOOK_KEY="mgt-tl-cellbook";
function readCellBook(){
  try{return localStorage.getItem(CELL_BOOK_KEY)!=="0";}catch{return true;}
}
export function readTlSettings(){
  const B=TL_SETTING_BOUNDS;
  const maxZoom=readTlNum(B.maxZoom);
  // followZoom/defaultZoom can never exceed the configured max zoom.
  return {
    maxZoom:maxZoom,
    followZoom:Math.min(maxZoom,readTlNum(B.followZoom)),
    defaultZoom:Math.min(maxZoom,readTlNum(B.defaultZoom)),
    followLead:readTlNum(B.followLead)
  };
}

export function useShellPrefs({
  bookingsReady, flashRefusal, full, isMobile, prefsLoaded, saveUserPrefs,
  setSplitMenuFor, setTimelineZoom, setView, userPrefs, view, winW,
}) {
  // v17.10.1: per-device offline shell (see lib/serviceWorker.js). Default ON,
  // so only the non-default "0" is ever stored.
  const [swEnabled, setSwEnabledState] = useState(readSwEnabled);
  const swAppliedRef = useRef(false);
  // v17.10.1: install (or tear down) the offline shell.
  //
  // The `bookingsReady` gate is the safety property, not a detail. A worker is
  // only ever registered on a device where the app has demonstrably booted AND
  // received its first Firebase snapshot — so a build that cannot load its data
  // can never persist itself into a cache and serve itself back. That is the
  // precise shape of the v17.4.0 failure ("⟳ Loading bookings…" forever), and
  // it is the one condition under which caching a shell is provably safe.
  //
  // Disabling is NOT gated the same way: turning it off must work immediately,
  // on any device, in any state.
  useEffect(function(){
    if(!swEnabled){ applyServiceWorker(false); swAppliedRef.current=false; return; }
    if(!bookingsReady||swAppliedRef.current) return;
    swAppliedRef.current=true;
    applyServiceWorker(true);
  },[swEnabled,bookingsReady]);
  // ── v14.2.0: Dark-mode theme state ────────────────────────────────────────
  // themePref (localStorage-backed) feeds useThemeMode, which writes
  // <html data-theme> and returns the resolved isDark. The no-flash script in
  // index.html reads the SAME localStorage key on first paint. Toggling writes
  // the key and updates state — per device, no Firebase (no settings node).
  const [themePref,setThemePref]=useState(readThemePref);
  const isDark=useThemeMode(themePref);
  function onToggleDark(){
    // v18.0.0 session 7: locked while Automatic dark mode is on — Patryk's choice. The
    // switch renders disabled; this guard keeps any other caller from quietly
    // replacing Automatic with a fixed look.
    // /code-review: and it SAYS so. The other caller is ⇧D — global, and listed
    // in Shortcuts — and a bare return there read as a dead key for every
    // account that never chose a theme, which reads as Automatic by default.
    if(themePref===undefined){flashRefusal("Dark mode follows this device while Automatic dark mode is on — turn it off in Settings → App.");return null;}
    const next=!isDark;
    // v17.6.0: localStorage stays as the PRE-MOUNT cache — index.html's
    // no-flash script reads this key before React mounts and long before
    // Firebase resolves, so dropping it would flash the wrong theme on every
    // load. The per-user node is the source of truth.
    try{localStorage.setItem("mgt-theme",next?"dark":"light");}catch{/* ignore */}
    setThemePref(next);
    // v17.9.0: under a ?theme= override the toggle still works locally, but it
    // must not persist — the override exists so a theme can be inspected without
    // touching the signed-in user's saved settings.
    if(!DEV_THEME_FORCED) saveUserPrefs({theme:next?"dark":"light"});
    return next?"dark":"light";
  }
  // v18.0.0 session 7: the Automatic dark mode switch (Settings → App) — follow this
  // device's light/dark setting, live. Stored on the account as "auto", NEVER as
  // null: null means "never chosen", and the seeding effect below fills a
  // never-chosen account from the next device to sign in with an explicit
  // value, so Automatic picked on the iPad would be overwritten by the tablet.
  // Turning it OFF keeps the look the device is showing right now, as an explicit
  // choice — the least surprising answer, since nothing on screen changes.
  function onToggleAutoTheme(){
    if(themePref===undefined){
      const dark=isDark;
      try{localStorage.setItem("mgt-theme",dark?"dark":"light");}catch{/* ignore */}
      setThemePref(dark);
      if(!DEV_THEME_FORCED) saveUserPrefs({theme:dark?"dark":"light"});
      return dark?"dark":"light";
    }else{
      // localStorage holds "auto" rather than dropping the key: the no-flash
      // script already follows the OS for anything that is not "dark"/"light",
      // and an explicit value reads as a choice to whoever looks next.
      try{localStorage.setItem("mgt-theme","auto");}catch{/* ignore */}
      setThemePref(undefined);
      if(!DEV_THEME_FORCED) saveUserPrefs({theme:"auto"});
    }
    return "auto";
  }
  const [vibrateOnDrag,setVibrateOnDrag]=useState(readVibrate);
  function onToggleVibrate(){
    const next=!vibrateOnDrag;
    setVibrate(next);
    setVibrateOnDrag(next);
    return next;
  }
  // v18.17.0 (H): Drag hold, per device like Vibrate on drag. The block reads
  // the stored value itself when it sets its timer; this state is for Settings.
  const [dragHold,setDragHoldState]=useState(readDragHold);
  function onSetDragHold(id){
    setDragHold(id);
    const v=readDragHold();
    setDragHoldState(v);
    return v;
  }
  const [largeText,setLargeText]=useState(readLargeText);
  // v19.3.0 (#10): for the surfaces drawn in CSS variables (`.mgt-larger`, index.css), before
  // the paint that shows it. What measures text asks `useLargeText` (lib/large-text.js).
  useLayoutEffect(function(){
    if(largeText) document.documentElement.dataset.text="large"; else delete document.documentElement.dataset.text;
  },[largeText]);
  function onToggleLargeText(){
    const next=!largeText;
    try{
      if(next) localStorage.setItem(LARGE_TEXT_KEY,"1"); else localStorage.removeItem(LARGE_TEXT_KEY);
    }catch{/* ignore */}
    setLargeText(next);
    return next;
  }
  const [indoorTint,setIndoorTint]=useState(readIndoorTint);
  function onToggleIndoorTint(){
    const next=!indoorTint;
    try{
      if(next) localStorage.removeItem(INDOOR_TINT_KEY); else localStorage.setItem(INDOOR_TINT_KEY,"0");
    }catch{/* ignore */}
    setIndoorTint(next);
    return next;
  }
  const [cellBook,setCellBook]=useState(readCellBook);
  function onToggleCellBook(){
    const next=!cellBook;
    try{
      if(next) localStorage.removeItem(CELL_BOOK_KEY); else localStorage.setItem(CELL_BOOK_KEY,"0");
    }catch{/* ignore */}
    setCellBook(next);
    return next;
  }
  // v17.0.0 correction: per-device app width (see readAppWidth above).
  const [appWidth,setAppWidth]=useState(readAppWidth);
  // v18.18.0: Fit width (see readAppWidthFit above).
  const [appWidthFit,setAppWidthFit]=useState(readAppWidthFit);
  function storeFitOff(){
    try{localStorage.setItem(APP_FIT_KEY,"0");}catch{/* ignore */}
    setAppWidthFit(false);
  }
  function onSetAppWidth(next){
    const v=Math.max(APP_WIDTH_MIN,Math.min(APP_WIDTH_MAX,next));
    try{localStorage.setItem("mgt-appwidth",String(v));}catch{/* ignore */}
    setAppWidth(v);
    // A width chosen by hand, the stepper's or ⇧+ / ⇧−'s, is no longer the screen's.
    if(appWidthFit) storeFitOff();
    return {width:v,fit:false};
  }
  function onToggleAppWidthFit(){
    if(!appWidthFit){
      try{localStorage.removeItem(APP_FIT_KEY);}catch{/* ignore */}
      setAppWidthFit(true);
      return {width:storedAppWidth(),fit:true};
    }
    // Off brings the stored width back. With none stored it keeps the width on
    // screen, which it stores, so the app does not jump to the old default (the
    // screen less 300px), nor shrink by the rounding (`keptAppWidth`).
    if(storedAppWidth()===null){
      const v=keptAppWidth(winW);
      try{localStorage.setItem("mgt-appwidth",String(v));}catch{/* ignore */}
      setAppWidth(v);
    }
    storeFitOff();
    return {width:storedAppWidth(),fit:false};
  }
  // v17.1.0: per-device "Reduce animations" (Settings → General). Theme
  // pattern: localStorage["mgt-reduce-motion"]="1" + <html data-motion> —
  // the no-flash script in index.html reads the SAME key pre-mount, the CSS
  // kill-switch keys on the attribute, and atoms.jsx's useFlip checks it for
  // WAAPI animations. Keep all three in sync.
  const [reduceMotion,setReduceMotion]=useState(function(){return readPrefLS("reduceMotion");});
  // v17.10.1: per-device offline shell. localStorage ONLY — deliberately not
  // saveUserPrefs'd: clearing site data is the last-resort escape from a bad
  // worker, and a synced flag would come straight back down and re-enable it.
  function onToggleSw(){
    const next=!swEnabled;
    setSwEnabled(next);        // lib/serviceWorker.js owns the localStorage key
    setSwEnabledState(next);   // /code-review: was setSwEnabled_ — one underscore
                               // apart from the writer above, which is a name
                               // that only tells you it is not the other one.
    return next;
  }
  // ── v17.14.0: the four boolean prefs, driven by PREF_SPEC ───────────────────
  // The localStorage convention (which value is stored, which key is dropped)
  // lives once in useUserPrefs.js; these two functions are the only place that
  // TOUCHES localStorage for them, and they are shared by the initializers, the
  // toggles and the seeding effect below.
  //
  // `theme` stays written out in full above: it is a tri-state string with a
  // `?theme=` override that must skip both branches, and hiding that in a table
  // is how it would get broken.
  function writePref(name,v){
    const spec=PREF_SPEC[name];
    const str=prefLocalValue(spec.store,v);
    try{
      if(str===null) localStorage.removeItem(spec.ls); else localStorage.setItem(spec.ls,str);
      if(spec.clears&&!v) localStorage.removeItem(spec.clears);
    }catch{/* ignore */}
    // The one DOM side effect any of them has: index.html's boot script reads
    // this attribute, and the motion rules key off it.
    if(name==="reduceMotion"){
      if(v) document.documentElement.dataset.motion="reduce";
      else delete document.documentElement.dataset.motion;
    }
  }
  // Flip a pref: write it locally, set the state, sync it to the account.
  // Returns the new value so a caller can hang its own React side effect off it
  // (only splitEnabled has one — see below).
  function togglePref(name,cur,set){
    const next=!cur;
    writePref(name,next);
    set(next);
    saveUserPrefs({[name]:next});   // v17.6.0: follows the account
    return next;
  }
  function onToggleReduceMotion(){return togglePref("reduceMotion",reduceMotion,setReduceMotion);}
  // v17.1.2: per-device "Plan zoom & pan" (Settings → General). Theme pattern:
  // localStorage["mgt-plan-gestures"]="0" only when OFF (absent = on, the
  // default) — gates PlanView's wheel/pinch zoom, drag pan and double-tap reset.
  const [planGestures,setPlanGestures]=useState(function(){return readPrefLS("planGestures");});
  function onTogglePlanGestures(){return togglePref("planGestures",planGestures,setPlanGestures);}
  // v18.2.0 phase 21: "Table availability" on the Plan view (Settings → App,
  // beside Plan zoom & pan). Default ON, so the planGestures shape: only "0"
  // is ever stored. Per person, synced — Patryk's choice over restaurant-wide.
  const [planAvail,setPlanAvail]=useState(function(){return readPrefLS("planAvail");});
  function onTogglePlanAvail(){return togglePref("planAvail",planAvail,setPlanAvail);}
  // v17.5.0: per-device "Lock navigation" (Settings → General). Theme pattern,
  // but INVERTED vs planGestures because the default is OFF — only the non-
  // default value is ever stored, so localStorage["mgt-nav-lock"]="1" means on
  // and an absent key means off. Drives the `shellFixed` layout below.
  const [navLocked,setNavLocked]=useState(function(){return readPrefLS("navLocked");});
  function onToggleNavLock(){return togglePref("navLocked",navLocked,setNavLocked);}
  // v17.5.0: per-device Split View master switch (Settings → General).
  // v17.5.0 correction: default ON (was off), so the RMB / press-and-hold
  // gesture works out of the box. That puts it back on the house convention —
  // key absent = default, only the non-default "0" is stored — same shape as
  // planGestures. (navLocked stays inverted; its default really is off.)
  // While off, the gesture on a view button does nothing at all.
  const [splitEnabled,setSplitEnabled]=useState(function(){return readPrefLS("splitEnabled");});
  function onToggleSplitEnabled(){
    // Only the SWITCH syncs; the saved split LAYOUT (which two views + ratio)
    // stays per-device — PREF_SPEC drops that key, see useUserPrefs.js.
    const next=togglePref("splitEnabled",splitEnabled,setSplitEnabled);
    if(!next) setSplit(null);
    // ^ turning the feature off must also leave any active split. React state,
    //   so it stays here rather than in the table.
    return next;
  }
  // The active split, or null for a single view. Restored per-device.
  const [split,setSplit]=useState(readSplit);
  // ── v17.6.0: apply the signed-in user's preferences, or seed them ──────────
  // Runs once the account's node has loaded. For each of the synced settings
  // (theme and the PREF_SPEC booleans): a value the user HAS saved overrides this device; a value they
  // have never saved is seeded from whatever this device is currently using and
  // written up, so logging in on a configured device adopts its setup instead
  // of resetting it. localStorage is written alongside, because it is what
  // index.html's no-flash script reads before React mounts.
  //
  // Keyed on `prefsLoaded` alone: it flips false→true exactly once per uid (the
  // hook resets it when the path changes), and re-running on every later
  // snapshot would fight the user's own toggles. Reading the current local
  // values here without depending on them is the point, not an oversight.
  // The current value + setter for each boolean (five since v18.2.0 phase 21),
  // so the seeding loop below can read "what is this device using" and "how
  // do I change it" by name.
  // Rebuilt per render and read only inside the once-per-uid effect.
  const prefState={
    reduceMotion:{value:reduceMotion,set:setReduceMotion},
    planGestures:{value:planGestures,set:setPlanGestures},
    navLocked:{value:navLocked,set:setNavLocked},
    splitEnabled:{value:splitEnabled,set:setSplitEnabled},
    planAvail:{value:planAvail,set:setPlanAvail},
  };
  const seededPrefsRef=useRef(false);
  useEffect(function(){
    if(!prefsLoaded||seededPrefsRef.current) return;
    seededPrefsRef.current=true;
    const seed={};
    // v17.9.0: a ?theme= override skips BOTH branches. Applying the saved theme
    // would defeat the override; seeding from it would write the forced value up
    // as if the user had chosen it. `themePref` currently HOLDS the forced value,
    // so the else-branch is the more dangerous of the two.
    if(DEV_THEME_FORCED){
      /* leave settings/users/{uid}/prefs.theme exactly as found */
    }else if(userPrefs.theme==="dark"||userPrefs.theme==="light"){
      const dark=userPrefs.theme==="dark";
      try{localStorage.setItem("mgt-theme",userPrefs.theme);}catch{/* ignore */}
      setThemePref(dark);
    }else if(userPrefs.theme==="auto"){
      // v18.0.0 session 7: Automatic dark mode, chosen on some device of this account.
      try{localStorage.setItem("mgt-theme","auto");}catch{/* ignore */}
      setThemePref(undefined);
    }else if(themePref!==undefined){
      // Only seed an EXPLICIT device preference. `undefined` means this device
      // follows the OS, which is the absence of a choice — writing it up would
      // freeze the user to whatever the OS happened to say at first login.
      seed.theme=themePref?"dark":"light";
    }
    // v17.14.0: the booleans, one loop over PREF_SPEC. The TRI-STATE
    // semantics are untouched and are the reason this cannot be simplified
    // further: `null` means "this user has never chosen", and a sanitize that
    // returned `false` for an absent field would reset every configured device
    // on first login. Only a real boolean takes the apply branch.
    PREF_NAMES.forEach(function(name){
      const saved=userPrefs[name];
      const st=prefState[name];
      if(saved===true||saved===false){
        writePref(name,saved);
        st.set(saved);
      }else seed[name]=st.value;
    });
    // The one React side effect the table does not carry, for the same reason
    // the toggle keeps it: leaving an active split is state, not storage.
    if(userPrefs.splitEnabled===false) setSplit(null);
    if(Object.keys(seed).length) saveUserPrefs(seed);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per account, when its prefs load: it reads this device's values at that moment, on purpose (above)
  },[prefsLoaded]);
  const [focusedPane,setFocusedPane]=useState("a");
  // One writer for both the state and the key, so they can't drift.
  function applySplit(next){
    setSplit(next);
    try{
      if(next) localStorage.setItem(SPLIT_KEY,JSON.stringify(next));
      else localStorage.removeItem(SPLIT_KEY);
    }catch{/* ignore */}
  }
  // Phones collapse out of a split: the header already wraps to three rows at
  // <600px, and a Timeline in a ~180px pane is unusable. Also covers a desktop
  // window dragged narrow.
  useEffect(function(){
    if(isMobile&&split) applySplit(null);
  },[isMobile,split]);
  // v17.11.0: the width the two panes actually divide — the app is clamped to
  // the per-device App-width setting, so the WINDOW is not what a pane gets.
  // v18.18.0: unless Fit width is on, when it is.
  const shellW=appWidthFit?winW:Math.min(winW,appWidth);
  const splitSideBySideOk=tlPaneOk(shellW,"v",0.5,"a");
  // …and the repair: an existing side-by-side split whose Timeline pane has
  // become too narrow — the window was resized, the divider dragged, or the App
  // width setting lowered — turns STACKED rather than being torn down. The
  // phone rule above collapses the split because a phone cannot host one at all;
  // here the split is still perfectly viable, it is only this orientation that
  // is not, so preserving the user's intent is the better repair.
  useEffect(function(){
    if(!split||split.dir!=="v"||sideBySideFits(shellW,split)) return;
    applySplit(Object.assign({},split,{dir:"h"}));
  },[shellW,split]);
  // A phone has none (Patryk): 13 rows cannot fit it at a readable size, upright or
  // turned. `fitHeight` is returned as null there, and Settings draws no row for it.
  const [fitHeight,setFitHeight]=useState(readFitHeight);
  const [rowSize,setRowSize]=useState(readRowSize);
  const [planWideFull,setPlanWideFull]=useState(readPlanWideFull);
  const canFitHeight=!isMobile&&!isPhoneScreen(window.screen);
  const canFit=canFitHeight&&fitHeight.on;
  const planFits=canFit&&(full?!planWideFull:fitHeight.plan);
  // The header stays put in every view at every size (Patryk), so pressing Fit never
  // moves it. Only the List has a say of its own: pinning is all its switch does.
  const fitPins=canFit&&(view!=="list"||fitHeight.list);
  // `fit` is "the rows follow the screen now", so a height set by hand is not one.
  const rows=full
    ?{hand:rowSize.full==="base"?null:rowSize.full,fit:canFit&&rowSize.full===null}
    :{hand:rowSize.normal,fit:canFit&&fitHeight.timeline&&rowSize.normal===null};
  // ── v17.5.0: the fixed shell ────────────────────────────────────────────────
  // Normally <body> is the scrollport (see the mount effect near the top of
  // BookingApp) and the app is a plain `minHeight:100dvh` block that grows.
  // `shellFixed` flips that: the shell becomes a 100dvh flex COLUMN, the header
  // and date rows become flexShrink:0, and an inner region takes the scroll.
  // That is the ONE mechanism behind "lock navigation" — and Split View widens
  // this flag rather than inventing a second layout.
  // Both contributing settings default off, so the default render path is
  // byte-for-byte what shipped in v17.4.2.
  // Split View joins the SAME flag rather than getting its own layout: two
  // independently-scrolling panes need a definite height, which is exactly what
  // the fixed shell provides. Consequence, stated in CLAUDE.md: entering a
  // split pins the nav whether or not "Lock navigation" is on.
  // v19.1.0: and so does Fit height (`fitPins`): content can only fit a region with a
  // definite height. Lock navigation keeps deciding for the rest.
  const shellFixed = navLocked || !!split || !!full || fitPins;
  // Body must stop scrolling in that mode or the page gets a second scrollbar
  // outside the fixed shell. Separate from BookingApp's mount-once effect (which
  // establishes the baseline) because that effect is declared long before
  // `navLocked` exists — putting navLocked in ITS dep array would be a TDZ error.
  useEffect(function(){
    document.body.style.overflow=shellFixed?"hidden":"auto";
    return function(){document.body.style.overflow="auto";};
  },[shellFixed]);
  // v17.2.0: per-device Timeline zoom/follow settings (see readTlSettings above).
  // Stored one value per key; a value equal to its default removes the key.
  // Lowering maxZoom clamps followZoom/defaultZoom (and the live zoom) with it.
  const [tlSettings,setTlSettings]=useState(readTlSettings);
  function persistTl(name,v){
    const b=TL_SETTING_BOUNDS[name];
    try{
      if(v===b.def) localStorage.removeItem(b.key);
      else localStorage.setItem(b.key,String(v));
    }catch{/* ignore */}
  }
  function onSetTlSetting(name,next){
    const b=TL_SETTING_BOUNDS[name];
    if(!b) return null;
    let v=Math.max(b.min,Math.min(b.max,Math.round(next/b.step)*b.step));
    const out=Object.assign({},tlSettings);
    if(name==="maxZoom"){
      out.maxZoom=v;
      if(out.followZoom>v){out.followZoom=v;persistTl("followZoom",v);}
      if(out.defaultZoom>v){out.defaultZoom=v;persistTl("defaultZoom",v);}
      setTimelineZoom(function(z){return Math.min(z,v);});
    }else{
      if((name==="followZoom"||name==="defaultZoom")&&v>tlSettings.maxZoom) v=tlSettings.maxZoom;
      out[name]=v;
    }
    persistTl(name,v);
    setTlSettings(out);
    return out;
  }
  function onSetFitHeight(name,next){
    const b=name==="minRow"?FIT_ROW_BOUND:null;
    const v=b?Math.max(b.min,Math.min(b.max,next)):next===true;
    try{
      const key=b?b.key:FIT_H_KEYS[name];
      if(v===(b?b.def:FIT_H_DEF[name])) localStorage.removeItem(key); else localStorage.setItem(key,b?String(v):v?"1":"0");
    }catch{/* ignore */}
    setFitHeight(function(was){return Object.assign({},was,{[name]:v});});
    // The Timeline's switch says how tall the rows are, so a height set by hand goes.
    if(name==="timeline") storeRowSize("normal",null);
    return fitValue(Object.assign({},fitHeight,{[name]:v}),name==="timeline"?null:rowSize.normal);
  }
  // What Settings' Undo keeps: the switches, and the height one of them takes away.
  function fitValue(fit,hand){return Object.assign({},fit,{hand:hand});}
  function storeRowSize(where,v){
    try{
      if(v===null) localStorage.removeItem(ROW_SIZE_KEYS[where]); else localStorage.setItem(ROW_SIZE_KEYS[where],String(v));
    }catch{/* ignore */}
    setRowSize(function(was){return Object.assign({},was,{[where]:v});});
  }
  // The Plan's own button, for the card on screen: in the normal view it IS Settings' switch.
  function onSetPlanWide(wide){
    if(!full){ onSetFitHeight("plan",!wide); return; }
    try{
      if(wide) localStorage.setItem(PLAN_WIDE_FULL_KEY,"1"); else localStorage.removeItem(PLAN_WIDE_FULL_KEY);
    }catch{/* ignore */}
    setPlanWideFull(wide);
  }
  // For the card on screen. In the normal view "fit" and "base" ARE Settings' Timeline
  // switch, and a height set by hand turns it off; where nothing can fit, both only take
  // such a height away.
  function onSetRowSize(v){
    const where=full?"full":"normal";
    if(typeof v==="number"){
      if(!full&&canFit&&fitHeight.timeline) onSetFitHeight("timeline",false);
      storeRowSize(where,clampRow(v));
    }
    else if(!canFit) storeRowSize(where,null);
    else if(full) storeRowSize("full",v==="base"?"base":null);
    else onSetFitHeight("timeline",v==="fit");
  }
  // ── v18.20.0: Settings → App's Undo ─────────────────────────────────────────
  // Every setter above returns the value it set (the writer contract Settings'
  // Undo records by), and these two read and write a pref by VALUE, so an Undo
  // sets what was there rather than flipping a switch: a flip cannot take back
  // Automatic dark mode (three states) or Fit width (it also stores a width).
  // `name` is the step's key: a PREF_SPEC boolean, a device boolean, or one of
  // theme ("auto" / "dark" / "light"), appWidth ({width: the STORED width or
  // null, fit}), fitHeight (`fitValue`'s object), timeline (the whole tlSettings, since lowering maxZoom clamps
  // the other two) and dragHold.
  const DEVICE_FLIPS={largeText:[largeText,onToggleLargeText],indoorTint:[indoorTint,onToggleIndoorTint],cellBook:[cellBook,onToggleCellBook],vibrateOnDrag:[vibrateOnDrag,onToggleVibrate],swEnabled:[swEnabled,onToggleSw]};
  const ACCOUNT_SETS={reduceMotion:[reduceMotion,setReduceMotion],planGestures:[planGestures,setPlanGestures],planAvail:[planAvail,setPlanAvail],navLocked:[navLocked,setNavLocked],splitEnabled:[splitEnabled,setSplitEnabled]};
  function shellPrefOf(name){
    if(name==="theme") return themePref===undefined?"auto":themePref?"dark":"light";
    if(name==="appWidth") return {width:storedAppWidth(),fit:appWidthFit};
    if(name==="timeline") return tlSettings;
    if(name==="fitHeight") return fitValue(fitHeight,rowSize.normal);
    if(name==="dragHold") return dragHold;
    if(ACCOUNT_SETS[name]) return ACCOUNT_SETS[name][0];
    if(DEVICE_FLIPS[name]) return DEVICE_FLIPS[name][0];
    return undefined;
  }
  function setShellPref(name,v){
    if(name==="theme"){
      try{localStorage.setItem("mgt-theme",v);}catch{/* ignore */}
      setThemePref(v==="auto"?undefined:v==="dark");
      if(!DEV_THEME_FORCED) saveUserPrefs({theme:v});
      return true;
    }
    if(name==="appWidth"){
      try{
        if(v.width===null) localStorage.removeItem("mgt-appwidth"); else localStorage.setItem("mgt-appwidth",String(v.width));
        if(v.fit) localStorage.removeItem(APP_FIT_KEY);
      }catch{/* ignore */}
      setAppWidth(readAppWidth());
      // Off through storeFitOff, the one writer of the key's "0".
      if(v.fit) setAppWidthFit(true); else storeFitOff();
      return true;
    }
    if(name==="timeline"){
      Object.keys(TL_SETTING_BOUNDS).forEach(function(k){ if(k in v) persistTl(k,v[k]); });
      setTlSettings(Object.assign({},v));
      return true;
    }
    if(name==="fitHeight"){
      const fit=Object.assign({},v);
      delete fit.hand;
      Object.keys(fit).forEach(function(k){ onSetFitHeight(k,fit[k]); });
      storeRowSize("normal",v.hand);   // after the switches: the Timeline's clears it
      return true;
    }
    if(name==="dragHold"){ onSetDragHold(v); return true; }
    if(ACCOUNT_SETS[name]){
      writePref(name,v);
      ACCOUNT_SETS[name][1](v);
      saveUserPrefs({[name]:v});
      // Off leaves a split, as the switch does; on does not bring one back.
      if(name==="splitEnabled"&&!v) setSplit(null);
      return true;
    }
    if(DEVICE_FLIPS[name]){
      // Each of these is a plain on/off kept by its own key, so one flip from
      // the other value IS setting it.
      if(DEVICE_FLIPS[name][0]!==v) DEVICE_FLIPS[name][1]();
      return true;
    }
    return false;
  }
  // v17.14.0: turn a split stacked when the pane holding the Timeline is too
  // narrow for one. Shared by BOTH branches of App's pickView — the swap branch
  // used to skip this check entirely and lean on the repair effect to reorient
  // the layout a render later, which the user sees as the split visibly
  // flipping after a plain view tap. Asks where the timeline actually ENDS UP,
  // rather than assuming it is the view that was tapped: a swap moves both.
  function fitTimeline(next){
    if(next.dir!=="v"||sideBySideFits(shellW,next)) return next;
    return Object.assign({},next,{dir:"h"});
  }
  function confirmSplit(next){
    setSplitMenuFor(null);
    applySplit(next);
    setFocusedPane("a");
    // Keep the single-view state coherent for anything still reading `view`
    // (the search-jump, the keyboard fallback) — pane A is the one it invoked on.
    setView(next.a);
  }
  function swapSides(){
    if(!split) return;
    applySplit(Object.assign({},split,{a:split.b,b:split.a,ratio:1-split.ratio}));
    setFocusedPane(focusedPane==="a"?"b":"a");
  }
  // v19.0.0: a turn that would be undone at once is refused and said (the button is
  // dimmed, and stays pressable so a tap can be answered).
  const canTurnSplit=!split||split.dir==="v"||sideBySideFits(shellW,split);
  function toggleSplitDir(){
    if(!split) return;
    if(!canTurnSplit){flashRefusal(SPLIT_NARROW_TEXT);return;}
    applySplit(Object.assign({},split,{dir:split.dir==="v"?"h":"v"}));
  }
  function exitSplit(){ if(split){ setView(split[focusedPane]); applySplit(null); } }
  function setSplitRatio(r){ if(split) applySplit(Object.assign({},split,{ratio:r})); }

  return {
    themePref, isDark, onToggleDark, onToggleAutoTheme,
    // While Fit width is on, `appWidth` is the width on screen (fitAppWidth),
    // and the shell is drawn with no maxWidth at all (App reads `appWidthFit`).
    appWidth: appWidthFit ? fitAppWidth(winW) : appWidth, onSetAppWidth,
    appWidthFit, onToggleAppWidthFit,
    reduceMotion, onToggleReduceMotion,
    planGestures, onTogglePlanGestures,
    planAvail, onTogglePlanAvail,
    navLocked, onToggleNavLock,
    splitEnabled, onToggleSplitEnabled,
    swEnabled, onToggleSw,
    fitHeight: canFitHeight ? fitHeight : null, onSetFitHeight, canFit,
    rows, onSetRowSize, planFits, onSetPlanWide,
    tlSettings, onSetTlSetting,
    largeText, onToggleLargeText,
    indoorTint, onToggleIndoorTint,
    cellBook, onToggleCellBook,
    vibrateOnDrag, onToggleVibrate,
    dragHold, onSetDragHold,
    shellPrefOf, setShellPref,
    split, focusedPane, setFocusedPane, applySplit, fitTimeline,
    confirmSplit, swapSides, toggleSplitDir, exitSplit, setSplitRatio,
    splitSideBySideOk, canTurnSplit, shellFixed,
  };
}
