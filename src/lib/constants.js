// src/lib/constants.js
// Configuration data — table layout, capacity rules, valid combos, time bounds,
// design tokens. Pure data only (no React, no DOM). Imported by App.jsx and
// any future component that needs layout/style/range info.
//
// Phase A extraction (v15-refactor): moved verbatim from App v.14.1 dev.jsx
// lines 59–88. No semantic changes — `var` retained for now; modernisation
// happens in Phase C.

// v15.0.0: the physical table layout is now runtime-configurable (Settings →
// Layout; Firebase settings/layout, shared). DEFAULT_LAYOUT = the MGT 13-table
// layout (v18.6.1: as the restaurant runs it, tables 1–13) — what an absent or
// empty Firebase node falls back to. Each table: {id, capacity, zone}
// where zone ∈ {"indoor","outdoor"}. `kitchenLimit` is the max simultaneous
// kitchen starts (was the hard-coded KITCHEN_TABLE_LIMIT).
//
// v15.0.0 Phase 4: the combo system is now DERIVED from this config too (was the
// hard-coded VALID_COMBOS/CLUSTERS below). Three combo fields drive buildLayout():
//   • joinGroups — ordered physical "runs" of adjacent tables. Every contiguous
//     sub-run of ≥2 auto-generates a combo (cap = Σ member caps unless overridden).
//     A table not in any ≥2 group is standalone. (9 and 10 are standalone here.)
//   • comboCaps  — per-auto-combo seat-count overrides, key = comboKey(run ids)
//     (sorted, "|"-joined). Only combos whose real seat count ≠ the member sum need
//     an entry (e.g. 1+2 seats 5, not 4; but 4+5 = 4 = sum, so it's omitted).
//   • megaCombos — explicit cross-group big-party combos that pairwise adjacency
//     can't generate (each {ids, cap}). Appended to the auto combos in order.
// buildLayout(DEFAULT_LAYOUT) gives 40 combos (10 from the runs, then the 30
// megaCombos, in order) + CLUSTERS; tests/layout-default.test.js pins the count.
// WA sandbox: explicit ".js" — this file is in the Node ESM chain reached from
// src/lib/whatsapp.js via booking-logic.js (api/_lib + the :3999 harness import it).
// Node ESM does not resolve extensionless specifiers; Vite does not care either way.
import { todayStr } from "./day.js";

// ── The app's own name (v18.0.0 phase 2) ─────────────────────────────────────
// The APP is "MGT Bookings"; the RESTAURANT is whatever `settings/general.
// restaurantName` says (seeded from the selected tenant's `profile.name` —
// src/tenants/, src/firebase.js). v17.15.2 fixed a real bug from confusing the
// two: DaySheet's printed footer built the app's own name out of a restaurant
// setting, so the app was called something different at every tenant.
//
// It is a constant here because it was FOUR hand-typed copies, and one of them
// had already drifted: `Settings.jsx`'s footer said "MGT Booking System" —
// singular, with a word the other three dropped. Nothing in the repo could see
// it. `check:style` looks for literals of colour and geometry; three copies of
// one string that happen to disagree are invisible to every gate we have. The
// constant is what makes a fifth copy impossible rather than merely absent.
//
// SEVEN COPIES REMAIN, AND ARE ALLOWED, in the three files that cannot import:
// `index.html` (the <title>, the apple-mobile-web-app-title, and the boot
// watchdog's heading), `public/manifest.webmanifest` (name + short_name) and
// `public/sw.js` (its header comment, and the offline page's <title> and body
// copy). They must agree with this value; `tests/stylesheet.test.js` pins each
// one AND asserts how many there are, so a rename here fails the build until
// every one follows, and a NEW copy fails it too.
//
// The count is asserted rather than described because the first version of that
// guard described it: the comment said "two copies remain" and the test pinned
// four, leaving the boot watchdog and the offline page — the two screens a user
// sees when the app is broken — free to keep an old name silently.
export const APP_NAME = "MGT Bookings";
// v18.4.4: the three views, in the order their buttons sit. It decides which
// way a view switch slides (App.jsx), validates a restored split (useShellPrefs),
// and the T / L / P shortcuts' fallback reads it (lib/shortcuts.js). It was written out
// in both, with a comment asking that the two be kept identical.
export const VIEW_ORDER=["timeline","list","plan"];

export var DEFAULT_LAYOUT={
  // v18.6.1: the restaurant renumbered its tables 1–13 (outdoor 1–9, indoor
  // 10–13), and this default is that layout as DEV's `settings/layout` held it:
  // read from the database on 2026-10-10 and written out here, names, seat
  // counts, priorities and floor plan. Old → new, in order:
  // 1A 1B 2 3 4 5A 5B 6 7 i1 i2 i3 i4 → 1 2 3 4 5 6 7 8 9 10 11 12 13.
  // "2", "3", "4", "6" and "7" are ids in BOTH numberings and mean different
  // tables in each, which is why nothing here may be renamed one id at a time.
  tables:[
    {id:"1",capacity:2,zone:"outdoor"},{id:"2",capacity:2,zone:"outdoor"},
    {id:"3",capacity:2,zone:"outdoor"},{id:"4",capacity:2,zone:"outdoor"},{id:"5",capacity:2,zone:"outdoor"},
    {id:"6",capacity:2,zone:"outdoor"},{id:"7",capacity:2,zone:"outdoor"},{id:"8",capacity:2,zone:"outdoor"},
    {id:"9",capacity:4,zone:"outdoor"},
    {id:"10",capacity:2,zone:"indoor"},{id:"11",capacity:2,zone:"indoor"},{id:"12",capacity:2,zone:"indoor"},{id:"13",capacity:2,zone:"indoor"}
  ],
  // Ordered physical runs (singletons 9 / 10 are omitted → standalone clusters).
  // The order is also the order the table pickers list the groups in.
  joinGroups:[["3","4","5"],["6","7","8"],["11","12","13"],["1","2"]],
  // Auto-combo seat overrides (key = sorted ids joined by "|"). "4|5" is omitted
  // because its real cap (4) equals the member sum.
  comboCaps:{"3|4":5,"3|4|5":8,"6|7":5,"7|8":5,"6|7|8":8,"11|12":5,"12|13":5,"11|12|13":8,"1|2":5},
  // Explicit cross-group big-party combos (order preserved in VALID_COMBOS).
  megaCombos:[
    {ids:["10","11","12","13"],cap:10},{ids:["1","2","9","10"],cap:11},{ids:["1","2","9","11"],cap:10},{ids:["1","2","9","12"],cap:10},
    {ids:["1","2","9","13"],cap:11},{ids:["1","2","9","10","11"],cap:12},{ids:["1","2","9","10","12"],cap:12},{ids:["1","2","9","10","13"],cap:12},
    {ids:["1","2","9","11","12"],cap:12},{ids:["1","2","9","12","13"],cap:12},{ids:["1","2","9","10","11","13"],cap:14},{ids:["1","2","9","10","12","13"],cap:14},
    {ids:["1","2","9","11","12","13"],cap:14},{ids:["1","2","9","10","11","12","13"],cap:16},{ids:["1","2","9","3","4"],cap:15},{ids:["1","2","9","3","4","5"],cap:18},
    {ids:["1","2","9","6","7"],cap:15},{ids:["1","2","9","7","8"],cap:15},{ids:["1","2","9","6","7","8"],cap:18},{ids:["3","4","5","6","7","8"],cap:16},
    {ids:["3","4","5","6","7"],cap:13},{ids:["3","4","5","7","8"],cap:13},{ids:["3","4","5","6","7","8","9"],cap:20},{ids:["3","4","5","6","7","8","10"],cap:20},
    {ids:["3","4","5","6","7","8","13"],cap:20},{ids:["1","2","9","3","4","5","6","7","8"],cap:26},{ids:["1","2","9","3","4","5","6","7"],cap:23},{ids:["1","2","9","3","4","5","7","8"],cap:23},
    {ids:["1","2","4","5","9"],cap:14},{ids:["1","2","9","10","11","12"],cap:14}
  ],
  kitchenLimit:3,
  // v15.9.0: data-driven optimizer priorities. These seed values are the
  // formerly hard-coded MGT heuristics of booking-logic.js (v18.6.1: with the
  // table ids renumbered, nothing else). Fields:
  //   • bands        — per-party-size single-table rules for findBest. First band
  //     whose min≤size≤max wins. `prefer` = ranked table ids tried first (need
  //     capacity+zone-pref+free); `avoid` = last-resort tables (used only when no
  //     other single fits); `zoneOrder` = which zone's singles to try first;
  //     `combosFirst` = try combos before (non-preferred) singles. A size with NO
  //     band takes the generic path: smallest single that fits, else best combo.
  //   • comboRules   — ranked combo preferences: first rule matching (key, size)
  //     wins. weight 1–10 (10 = strongest preference, sorts the combo earlier);
  //     avoid:true = use this combo only when nothing else works.
  //   • anchors      — ranked preferred tables INSIDE cross-zone combos (tiebreak).
  //   • swapRules    — optimizer swap pass: free `table` from a party of `fromSize`
  //     when an overlapping party of `toSize` could use it (accepted only if it
  //     doesn't increase the unassigned count).
  //   • mixedRequire — cross-zone combos are auto-assigned ONLY when they include
  //     ALL of these tables; empty = any declared cross-zone combo is allowed.
  //   • v:1          — presence marker: RTDB drops empty arrays, so an all-empty
  //     config would read back as ABSENT and wrongly re-seed these defaults; the
  //     scalar keeps the node present. Bump only on schema changes.
  priorities:{
    v:1,
    bands:[
      {min:1,max:1,prefer:[],avoid:["9"],zoneOrder:["indoor","outdoor"],combosFirst:false},
      {min:2,max:2,prefer:[],avoid:["9"],zoneOrder:["outdoor","indoor"],combosFirst:false},
      {min:3,max:4,prefer:["9"],avoid:[],zoneOrder:[],combosFirst:true}
    ],
    comboRules:[
      {key:"1|2",min:4,max:6,weight:10},
      {key:"3|4",min:4,max:4,weight:5},
      {key:"3|4|5",min:7,max:8,weight:10},
      {key:"6|7|8",min:7,max:8,weight:9},
      {key:"1|13|2|9",min:9,max:12,weight:10},
      {key:"1|10|2|9",min:9,max:12,weight:9},
      {key:"1|11|2|9",min:9,max:12,weight:7},
      {key:"1|12|2|9",min:9,max:12,weight:7},
      {key:"3|4|5|6|7",min:13,max:16,weight:10},
      {key:"3|4|5|7|8",min:13,max:16,weight:10},
      {key:"3|4|5|6|7|8",min:13,max:16,weight:10},
      {key:"13|3|4|5|6|7|8",min:17,max:20,weight:10},
      {key:"10|3|4|5|6|7|8",min:17,max:20,weight:9},
      {key:"3|4|5|6|7|8|9",min:17,max:20,weight:8},
      {key:"10|11|12|13",min:1,max:99,avoid:true}
    ],
    anchors:["13","10"],
    swapRules:[{table:"9",fromSize:4,toSize:3}],
    mixedRequire:["1","2","9"]
  },
  // v18.6.1: the room as the restaurant drew it (centimetres; see useLayout.js
  // for the shape). Until now a fresh database got an auto-placed grid. Applies
  // only where the default itself does: a stored layout keeps its own plan.
  floorPlan:{
    v:1,room:{w:900,h:700},
    tables:{
      "1":{x:810,y:240,shape:"square",w:70,h:70,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "2":{x:690,y:240,shape:"square",w:70,h:70,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "3":{x:280,y:250,shape:"square",w:60,h:60,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "4":{x:180,y:250,shape:"square",w:60,h:60,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "5":{x:70,y:250,shape:"square",w:60,h:60,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "6":{x:70,y:60,shape:"square",w:60,h:60,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "7":{x:180,y:60,shape:"square",w:60,h:60,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "8":{x:280,y:60,shape:"square",w:60,h:60,rot:0,chairs:{top:1,right:0,bottom:1,left:0}},
      "9":{x:730,y:80,shape:"square",w:90,h:90,rot:330,chairs:{top:1,right:1,bottom:1,left:1}},
      "10":{x:750,y:370,shape:"square",w:70,h:70,rot:90,chairs:{top:1,right:0,bottom:1,left:0}},
      "11":{x:100,y:370,shape:"square",w:70,h:70,rot:90,chairs:{top:1,right:0,bottom:1,left:0}},
      "12":{x:100,y:480,shape:"square",w:70,h:70,rot:90,chairs:{top:1,right:0,bottom:1,left:0}},
      "13":{x:100,y:600,shape:"square",w:70,h:70,rot:270,chairs:{top:1,right:0,bottom:1,left:0}}
    },
    walls:[{x1:0,y1:320,x2:850,y2:320},{x1:190,y1:650,x2:0,y2:650}],
    doors:[{x:530,y:320,rot:180,width:80,flip:true}]
  },
  // v18.6.1: which tables a host may pick TOGETHER by hand (the table picker and
  // the walk-in form). Each rule: the two tables of `pair` can be picked in one
  // set only when every table of `need` is in it too. The restaurant's one rule:
  // 10 and 13 are the two ends of the dining room, and they are one table only
  // when 11 and 12 are pushed in between. It was four ids written into the two
  // pickers, so renaming the indoor tables switched it off without a word.
  // `v` keeps an emptied list present in RTDB, which drops an empty array: an
  // ABSENT object reads as this default, a present one with no rules as none
  // (the priorities contract). See pickBlockedBy in booking-logic.js.
  pickRules:{v:1,rules:[{pair:["10","13"],need:["11","12"]}]}
};

// ── Layout-derived live bindings (reassigned ONLY by setLayout, below) ─────────
// `let` exports so setLayout can reassign them as live ESM bindings — every
// importer (incl. booking-logic's pure functions) sees the new layout with NO
// signature changes, exactly like the OPEN/CLOSE hours bindings. Seeded from
// DEFAULT_LAYOUT at import so module-eval-time reads are valid.
export let INDOOR=[];
export let OUTDOOR=[];
export let ALL_TABLES=[];
// v14.8.0: total restaurant capacity (Σ table capacities; 28 for the default
// layout). Denominator for the Summary status bar's "seats filled" reading.
export let TOTAL_SEATS=0;
export let TIMELINE_TABLES=[];
// id → "indoor"|"outdoor" — replaces the old isIn(id)=id.startsWith("i") heuristic
// so zoning is data-driven (booking-logic's isIn reads this).
export let ZONE_OF={};
// v15.0.0 Phase 4: combos + physical clusters are now DERIVED (was hard-coded).
// VALID_COMBOS = [{ids,cap}] (within-run auto combos then megaCombos, in order);
// CLUSTERS = id → its full ≥2 physical run (standalone → [id]). Reassigned by
// setLayout; consumed live by booking-logic (comboCap / findBest / canAssign / …).
export let VALID_COMBOS=[];
export let CLUSTERS={};
// v18.6.1: IS_MGT_LAYOUT is gone. It was true when the live layout matched
// DEFAULT_LAYOUT's fingerprint, and since v15.9.0 it chose one thing only: a
// hand-curated table-picker grouping over the one derived from the join groups.
// The database the v18.6.1 default was read from no longer matched the old
// fingerprint (three seat counts differ), so its pickers already showed the
// derived grouping, and the curated one was a second picker kept in step by
// hand. Every layout takes the derived grouping now (Patryk, 2026-10-10).
// v15.9.0: the data-driven optimizer priorities (normalized shape — see the
// DEFAULT_LAYOUT.priorities comment for field semantics). Live binding reassigned
// only by setLayout; consumed by booking-logic's _comboPri/_indoorPri/findBest/
// optimise/isMixedLarge. Seeded from DEFAULT_LAYOUT at the bottom of this file.
export let PRIORITIES={v:1,bands:[],comboRules:[],anchors:[],swapRules:[],mixedRequire:[]};
// v18.6.1: the complete pick rules of the live layout ([{pair:[a,b],need:[…]}]).
// Live binding, reassigned only by setLayout; read by pickBlockedBy.
export let PICK_RULES=[];

// The table pickers' grouping, derived from the layout (every layout). One
// section per join-group (its within-run auto-combo caps become the hint note),
// then standalone tables collected per zone. Outdoor stone / indoor violet, in
// the {name,color,note,tables} shape the pickers consume. v15.0.1: takes buildLayout's already-normalized
// tables/groups + the runCapByKey it recorded while generating the auto combos,
// so the picker hints read the SAME caps the optimizer got (one cap rule, not
// a re-implementation of it).
function buildGenericTableGroups(tables,groups,runCapByKey,capOf,zoneOf){
  var grouped={};groups.forEach(function(g){g.forEach(function(id){grouped[id]=true;});});
  var out=[];
  groups.forEach(function(g){
    var indoor=g.every(function(id){return zoneOf[id]==="indoor";});
    var note=contiguousRuns(g).map(function(run){
      return run.join("+")+" = "+runCapByKey[comboKey(run)];
    }).join(" · ");
    out.push({name:"Tables: "+g.join(" / "),color:indoor?"var(--tbl-ind-text)":"var(--tbl-out-text)",note:note||null,
      tables:g.map(function(id){return {id:id,cap:capOf[id]};})});
  });
  // Standalone tables (in no join-group), split by zone for sensible colouring.
  ["outdoor","indoor"].forEach(function(zone){
    var stand=tables.filter(function(t){return !grouped[t.id]&&zoneOf[t.id]===zone;});
    if(!stand.length) return;
    out.push({
      name:stand.length>1?("Standalone ("+zone+")"):("Table: "+stand[0].id),
      color:zone==="indoor"?"var(--tbl-ind-text)":"var(--tbl-out-text)",note:null,
      tables:stand.map(function(t){return {id:t.id,cap:t.capacity};})
    });
  });
  return out;
}

// Canonical combo key: sorted ids joined by "|". MUST match booking-logic's
// comboCap / comboCapBest matching (ids.slice().sort().join("|")) so override
// lookups and combo identity agree across the module boundary.
export function comboKey(ids){return ids.slice().sort().join("|");}
// The first character of a table's id the layout cannot be stored with, or "". The separator
// above, and what Firebase takes in no key: ids are the keys of `comboCaps` and of the floor
// plan. The save threw, with the new name already on this device's screen (v19.3.0).
export function barredInTableId(id){const m=/[|.#$/[\]]/.exec(id);return m?m[0]:"";}

// Every contiguous sub-run of length ≥2 within an ordered group, by length then
// start position. The auto-combo generator — shared by buildLayout and the Layout
// editor (LayoutSettings) so both enumerate combos identically. The L-then-start
// order is what reproduces the historical VALID_COMBOS order (2+3, 3+4, 2+3+4, …).
export function contiguousRuns(group){
  var runs=[];
  if(!Array.isArray(group)) return runs;
  for(var L=2;L<=group.length;L++){
    for(var start=0;start+L<=group.length;start++){
      runs.push(group.slice(start,start+L));
    }
  }
  return runs;
}

// v18.6.1: the pick rules as stored and edited: `pair` up to two distinct
// existing ids, `need` distinct existing ids outside the pair. A rule with a
// table missing from its pair is KEPT (Settings builds a rule one tap at a
// time, and every tap is a write); only a rule with nothing in its pair goes,
// and RTDB could not have held that one anyway. activePickRules is the subset
// the pickers enforce. Shared by sanitizeLayout and buildLayout: one reading.
export var PICK_RULES_MAX=20;
export function normalizePickRules(raw,idSet){
  raw=(raw&&typeof raw==="object")?raw:DEFAULT_LAYOUT.pickRules;
  var out=[];
  (Array.isArray(raw.rules)?raw.rules:[]).forEach(function(r){
    if(!r||typeof r!=="object"||out.length>=PICK_RULES_MAX) return;
    var pair=[];
    (Array.isArray(r.pair)?r.pair:[]).map(String).forEach(function(id){
      if(idSet[id]&&pair.indexOf(id)<0&&pair.length<2) pair.push(id);
    });
    if(!pair.length) return;
    var need=[];
    (Array.isArray(r.need)?r.need:[]).map(String).forEach(function(id){
      if(idSet[id]&&pair.indexOf(id)<0&&need.indexOf(id)<0) need.push(id);
    });
    out.push({pair:pair,need:need});
  });
  return out;
}
export function activePickRules(rules){
  return (rules||[]).filter(function(r){return r.pair.length===2&&r.need.length>0;});
}

// v15.9.0: normalize a raw priorities config against the layout's table ids.
// WHOLE-OBJECT fallback only: an absent/malformed priorities object seeds from
// DEFAULT_LAYOUT.priorities (a legacy settings/layout node predating v15.9.0);
// a PRESENT object with missing fields treats each missing field as EMPTY —
// never per-field DEFAULT — so a tenant who deliberately cleared a rule list
// doesn't get MGT's rules leaking back (RTDB drops empty arrays; the `v` scalar
// keeps an all-empty object present). Every table reference is filtered against
// the CURRENT ids, so removed/renamed tables self-heal at derive time too.
function normalizePriorities(p,idSet){
  p=(p&&typeof p==="object")?p:DEFAULT_LAYOUT.priorities;
  var has=function(id){return !!idSet[id];};
  var clampSize=function(n,d){n=Math.round(Number(n));if(!Number.isFinite(n)) n=d;return Math.max(1,Math.min(99,n));};
  var bands=(Array.isArray(p.bands)?p.bands:[]).map(function(b){
    if(!b||typeof b!=="object") return null;
    var min=clampSize(b.min,1);
    var max=Math.max(min,clampSize(b.max,min));
    var zo=[];(Array.isArray(b.zoneOrder)?b.zoneOrder:[]).forEach(function(z){
      if((z==="indoor"||z==="outdoor")&&zo.indexOf(z)<0) zo.push(z);
    });
    return {min:min,max:max,
      prefer:(Array.isArray(b.prefer)?b.prefer:[]).map(String).filter(has),
      avoid:(Array.isArray(b.avoid)?b.avoid:[]).map(String).filter(has),
      zoneOrder:zo,combosFirst:!!b.combosFirst};
  }).filter(Boolean);
  var comboRules=(Array.isArray(p.comboRules)?p.comboRules:[]).map(function(r){
    if(!r||typeof r!=="object"||!r.key) return null;
    var ids=String(r.key).split("|");
    if(!ids.length||!ids.every(has)) return null; // a rule for a removed table drops
    var min=clampSize(r.min,1);
    var max=Math.max(min,clampSize(r.max,min));
    var w=Math.round(Number(r.weight));if(!Number.isFinite(w)) w=5;
    return {key:comboKey(ids),min:min,max:max,weight:Math.max(1,Math.min(10,w)),avoid:!!r.avoid};
  }).filter(Boolean);
  var anchors=(Array.isArray(p.anchors)?p.anchors:[]).map(String).filter(has);
  var swapRules=(Array.isArray(p.swapRules)?p.swapRules:[]).map(function(r){
    if(!r||typeof r!=="object"||!has(String(r.table))) return null;
    return {table:String(r.table),fromSize:clampSize(r.fromSize,4),toSize:clampSize(r.toSize,2)};
  }).filter(Boolean);
  var mixedRequire=(Array.isArray(p.mixedRequire)?p.mixedRequire:[]).map(String).filter(has);
  return {v:1,bands:bands,comboRules:comboRules,anchors:anchors,swapRules:swapRules,mixedRequire:mixedRequire};
}

// Pure derivation: a layout config → every value the app reads at runtime,
// INCLUDING the combos + clusters (Phase 4). setLayout() assigns the result to the
// live bindings; the deep-equal verify calls this directly. buildLayout(DEFAULT_LAYOUT)
// gives the 40 combos of the MGT layout, in order, + CLUSTERS.
// Combo fields fall back to DEFAULT_LAYOUT's when absent (e.g. a Phase-3 node that
// only has tables+kitchenLimit), so an upgrade-in-place stays MGT-correct.
export function buildLayout(cfg){
  cfg=(cfg&&typeof cfg==="object")?cfg:DEFAULT_LAYOUT;
  var tables=(Array.isArray(cfg.tables)&&cfg.tables.length)?cfg.tables:DEFAULT_LAYOUT.tables;
  // ZONE keeps OUTDOOR-before-INDOOR ordering to preserve the timeline row order
  // (and ALL_TABLES order) of the original hard-coded layout.
  var outdoor=tables.filter(function(t){return t.zone!=="indoor";}).map(function(t){return {id:t.id,capacity:t.capacity};});
  var indoor=tables.filter(function(t){return t.zone==="indoor";}).map(function(t){return {id:t.id,capacity:t.capacity};});
  var allTables=outdoor.concat(indoor);
  var zoneOf={};tables.forEach(function(t){zoneOf[t.id]=t.zone==="indoor"?"indoor":"outdoor";});
  var capOf={};tables.forEach(function(t){capOf[t.id]=t.capacity;});
  var idSet={};tables.forEach(function(t){idSet[t.id]=true;});
  // Combo config — fall back to DEFAULT's when a field is absent/malformed.
  var joinGroups=Array.isArray(cfg.joinGroups)?cfg.joinGroups:DEFAULT_LAYOUT.joinGroups;
  var comboCaps=(cfg.comboCaps&&typeof cfg.comboCaps==="object")?cfg.comboCaps:DEFAULT_LAYOUT.comboCaps;
  var megaCombos=Array.isArray(cfg.megaCombos)?cfg.megaCombos:DEFAULT_LAYOUT.megaCombos;
  // Normalize each run to existing ids only (a removed table drops out of its run).
  var groups=(joinGroups||[]).map(function(g){return (Array.isArray(g)?g:[]).filter(function(id){return idSet[id];});}).filter(function(g){return g.length>0;});
  var combos=[];
  // Within-run auto combos: every contiguous sub-run of length L≥2, by L then start
  // — this order reproduces the historical VALID_COMBOS layout (e.g. 2+3, 3+4, 2+3+4).
  // Each run's cap is also recorded (runCapByKey) so the generic picker notes can
  // reuse it — the comboCaps-override-else-Σ rule lives HERE and only here (v15.0.1).
  var runCapByKey={};
  groups.forEach(function(g){
    contiguousRuns(g).forEach(function(run){
      var key=comboKey(run);
      var cap=(comboCaps&&comboCaps[key]!=null)?comboCaps[key]:run.reduce(function(a,id){return a+(capOf[id]||0);},0);
      runCapByKey[key]=cap;
      combos.push({ids:run,cap:cap});
    });
  });
  // Explicit cross-group mega combos, in order — kept only if every member exists.
  (megaCombos||[]).forEach(function(mc){
    if(!mc||!Array.isArray(mc.ids)||mc.ids.length<2) return;
    if(!mc.ids.every(function(id){return idSet[id];})) return;
    var cap=Number.isFinite(Number(mc.cap))?Number(mc.cap):mc.ids.reduce(function(a,id){return a+(capOf[id]||0);},0);
    combos.push({ids:mc.ids.slice(),cap:cap});
  });
  // Clusters: each table → its full ≥2 physical run, or [id] when standalone.
  var clusters={};
  tables.forEach(function(t){
    var grp=groups.find(function(g){return g.length>=2&&g.indexOf(t.id)>=0;});
    clusters[t.id]=grp?grp.slice():[t.id];
  });
  var kitchenLimit=Number.isFinite(Number(cfg.kitchenLimit))?Number(cfg.kitchenLimit):3;
  return {
    OUTDOOR:outdoor,INDOOR:indoor,ALL_TABLES:allTables,TIMELINE_TABLES:allTables,
    TOTAL_SEATS:allTables.reduce(function(a,t){return a+t.capacity;},0),
    ZONE_OF:zoneOf,KITCHEN_TABLE_LIMIT:kitchenLimit,
    // The picker grouping, built by setLayout (a function since v15.0.1, when
    // one path discarded it; v18.6.1 left a single caller).
    makeTableGroups:function(){return buildGenericTableGroups(tables,groups,runCapByKey,capOf,zoneOf);},
    VALID_COMBOS:combos,CLUSTERS:clusters,
    // v15.9.0: data-driven optimizer priorities (see normalizePriorities above).
    PRIORITIES:normalizePriorities(cfg.priorities,idSet),
    // v18.6.1: the rules the two table pickers enforce (complete ones only).
    PICK_RULES:activePickRules(normalizePickRules(cfg.pickRules,idSet))
  };
}

// Reassign the layout-derived bindings from a config. Called by useLayout on each
// Firebase snapshot, and once at module load (bottom of file) to seed from
// DEFAULT_LAYOUT. Only this module may reassign its own exports, so the setter
// lives here.
export function setLayout(cfg){
  var L=buildLayout(cfg);
  OUTDOOR=L.OUTDOOR;INDOOR=L.INDOOR;ALL_TABLES=L.ALL_TABLES;TIMELINE_TABLES=L.TIMELINE_TABLES;
  TOTAL_SEATS=L.TOTAL_SEATS;ZONE_OF=L.ZONE_OF;KITCHEN_TABLE_LIMIT=L.KITCHEN_TABLE_LIMIT;
  VALID_COMBOS=L.VALID_COMBOS;CLUSTERS=L.CLUSTERS;
  PRIORITIES=L.PRIORITIES; // v15.9.0 — the optimizer's data-driven heuristics
  PICK_RULES=L.PICK_RULES; // v18.6.1 — what the table pickers refuse
  TABLE_GROUPS=L.makeTableGroups();
}
// v14.4.0 / v15.0.0: OPEN/CLOSE/GRID_CLOSE + QUARTER_HOURS are runtime-editable
// (Settings → General → Opening hours), persisted to Firebase (settings/operatingHours)
// and shared across devices. `let` (not `var`) so the setters below can reassign
// them: these are live ESM bindings, so reassigning HERE updates every importer —
// including booking-logic's pure functions — with NO signature changes. A React
// re-render after the setter runs repaints the timeline/forms. GRID_CLOSE (the
// timeline's right edge) stays one hour past close — v14.5.0: a past-midnight
// close (24 = 00:00, 25 = 01:00) extends the grid past midnight (GRID_CLOSE up to
// 26). Only this module may reassign its own exports, so the setters live here.
//
// v15.0.0: opening hours are now PER-WEEKDAY. The live bindings below hold the
// ACTIVE view-day's hours; useOperatingHours(viewDate) calls setActiveDayHours()
// on each render to point them at the viewed day. For ANY OTHER date, call
// hoursFor(date) — the three date-carrying pure functions (getBlockSlots,
// findTimes, findKitchenFriendlyTimes) and the forms read that, so a booking
// whose date ≠ the active view-day stays correct. WEEK_HOURS is the module-held
// schedule (keys 0–6 = Sun–Sat, matching Date#getUTCDay). weekRange() gives a
// STABLE min-open…max-close for global settings (shift split, optimizer cutoff)
// that must NOT track the volatile active-day bindings.

// Default day = the historical MGT window (13:00–22:00, open). An absent/empty
// Firebase node falls back to this for all 7 days → byte-identical to pre-v15.
export var DEFAULT_DAY={open:13,close:22,closed:false};
export var DEFAULT_WEEK_HOURS={0:DEFAULT_DAY,1:DEFAULT_DAY,2:DEFAULT_DAY,3:DEFAULT_DAY,4:DEFAULT_DAY,5:DEFAULT_DAY,6:DEFAULT_DAY};
// Module-held weekly schedule. Replaced wholesale by setWeekHours() on each
// Firebase snapshot. Read via hoursFor()/weekRange(); never mutate in place.
var WEEK_HOURS={0:DEFAULT_DAY,1:DEFAULT_DAY,2:DEFAULT_DAY,3:DEFAULT_DAY,4:DEFAULT_DAY,5:DEFAULT_DAY,6:DEFAULT_DAY};
// v18.10.0: the special days, by date ({ "YYYY-MM-DD": {open, close, closed,
// note, …} }, `exceptionIndex` in lib/special-days.js). Replaced wholesale by
// setHourExceptions on each snapshot of settings/operatingHours; an object with
// no own prototype, so a date can never meet an inherited key.
var HOUR_EXCEPTIONS=Object.create(null);

export let OPEN=13,CLOSE=22,GRID_CLOSE=23;
// v15.0.0: layout-derived (cfg.kitchenLimit) — reassigned by setLayout, seeded
// from DEFAULT_LAYOUT at module load. `let` so the live binding can update.
export let KITCHEN_TABLE_LIMIT=3;
export let QUARTER_HOURS=Array.from({length:(GRID_CLOSE-OPEN)*4},function(_,i){return OPEN*60+i*15;});

// Weekday (0=Sun..6=Sat) for a "YYYY-MM-DD" string — all-UTC to match the app's
// date convention (mixing local getDay with UTC date strings shifts a day in
// UTC+ zones; the v14.7.0 Week-view lesson). Defensive: bad input → Sunday.
export function weekdayOf(dateStr){
  var wd=new Date(dateStr).getUTCDay();
  return Number.isFinite(wd)?wd:0;
}
// Hours for a specific date: {open, close, gridClose, closed}. THE accessor for
// any date that isn't necessarily the active view-day. Defensive against a day
// missing its open/close (e.g. a closed day stored bare).
//
// v18.10.0: a SPECIAL DAY wins over the weekday (lib/special-days.js): the date
// is looked up in HOUR_EXCEPTIONS first, and then `special` is true and `note`
// carries its label. Every reader of a date's hours follows it by itself.
export function hoursFor(dateStr){
  var x=HOUR_EXCEPTIONS[dateStr];
  if(x) return {open:x.open,close:x.close,gridClose:x.close+1,closed:!!x.closed,special:true,note:x.note||""};
  var d=WEEK_HOURS[weekdayOf(dateStr)]||DEFAULT_DAY;
  var open=Number.isFinite(d.open)?d.open:DEFAULT_DAY.open;
  var close=Number.isFinite(d.close)?d.close:DEFAULT_DAY.close;
  return {open:open,close:close,gridClose:close+1,closed:!!d.closed,special:false,note:""};
}
export function setHourExceptions(index){
  var next=Object.create(null);
  if(index&&typeof index==="object") Object.keys(index).forEach(function(d){next[d]=index[d];});
  HOUR_EXCEPTIONS=next;
}
// v19.2.1: have the restaurant's hours been read, or are these still the built-in ones (13
// to 22, no special day)? The bookings arrive first, and what the app writes by itself waits
// for this (usePersistence.js): opened at 22:30 on a night that closes at 01:00, it took
// everybody at the tables for a party that had outstayed the close, and completed them.
var HOURS_READ=false;
export function hoursRead(){return HOURS_READ;}
export function markHoursRead(read){HOURS_READ=read!==false;}   // `false` is for the tests
// Replace the whole schedule (the hook sanitizes before calling).
export function setWeekHours(week){
  if(week&&typeof week==="object") WEEK_HOURS=week;
}
// Point the live bindings at one date's hours (the active view-day). A closed
// day still yields a range so the timeline grid has dimensions; the "Closed"
// overlay is a render concern. Replaces the old single-pair setOperatingHours.
export function setActiveDayHours(dateStr){
  var h=hoursFor(dateStr);
  OPEN=h.open;CLOSE=h.close;GRID_CLOSE=h.gridClose;
  QUARTER_HOURS=Array.from({length:(GRID_CLOSE-OPEN)*4},function(_,i){return OPEN*60+i*15;});
}
// v18.2.0: stretch the ACTIVE view-day's grid to reach its latest booking.
// The grid ran OPEN…GRID_CLOSE (close + 1h) whatever was booked, so a 21:45
// party of six booked for two hours ran off the right edge at 23:00 and the
// last 45 minutes of it were drawn nowhere — found by the design critique on a
// DEV day with bookings to 23:45. Display only, and only ever LONGER: called
// during render right AFTER `setActiveDayHours` (useOperatingHours), so every
// reader of the live bindings — the timeline, pct(), the Plan's TimeAxis, the
// now-line — widens together, while `hoursFor(date)`, which the placement
// logic reads, is untouched. Rounded UP to the hour, because the grid is drawn
// in whole hours. Capped at 26 (02:00), GRID_CLOSE's documented ceiling since
// v14.5.0, so one absurd duration cannot stretch a service across a night.
var GRID_CLOSE_MAX=26;
export function extendActiveGrid(endMins){
  if(!Number.isFinite(endMins)) return;
  var want=Math.min(GRID_CLOSE_MAX,Math.ceil(endMins/60));
  if(want<=GRID_CLOSE) return;
  GRID_CLOSE=want;
  QUARTER_HOURS=Array.from({length:(GRID_CLOSE-OPEN)*4},function(_,i){return OPEN*60+i*15;});
}
// Stable min-open … max-close across the OPEN weekdays — for global settings
// (shift split, optimizer cutoff) that must not follow the volatile active-day
// bindings. Falls back to the default window if every day is closed.
export function weekRange(){
  var opens=[],closes=[];
  for(var k=0;k<7;k++){var d=WEEK_HOURS[k];if(d&&!d.closed){opens.push(d.open);closes.push(d.close);}}
  if(!opens.length) return {minOpen:DEFAULT_DAY.open,maxClose:DEFAULT_DAY.close};
  return {minOpen:Math.min.apply(null,opens),maxClose:Math.max.apply(null,closes)};
}
// ── Default booking durations — live binding (v16.1.0) ──────────────────────
// Size→duration tiers for NEW bookings (existing bookings keep their stored
// duration). An EDITABLE LIST of tiers ({tiers:[{max,dur}…] sorted by max,
// restDur for parties above the last tier}); size s gets the first tier with
// s ≤ max, else restDur. Seed = the historical hard-coded behaviour (getDur:
// size<5 → 90, else 120), so an absent Firebase node is a no-op. Reassigned
// ONLY by setDurTiers() (useBookingDefaults per snapshot) — same live-ESM-
// binding mechanism as OPEN/CLOSE/setLayout. Don't capture into a module-
// scope local; read at call time (booking-logic's getDur does).
export var DEFAULT_DUR_TIERS={tiers:[{max:1,dur:90},{max:4,dur:90}],restDur:120};
export let DUR_TIERS=DEFAULT_DUR_TIERS;
export function setDurTiers(t){
  if(t&&typeof t==="object") DUR_TIERS=t;
}

// ── Turnaround buffer between bookings — live binding (v17.6.0) ─────────────
// Minutes a table stays unavailable AFTER a booking's end, so parties are not
// seated back-to-back. 0 = the feature is off, which is the DEFAULT and makes
// an unconfigured app byte-for-byte identical to v17.5.1. Reassigned only by
// setTurnBuffer() (useBookingDefaults per snapshot), same live-ESM-binding
// mechanism as DUR_TIERS above — read at call time, never captured.
//
// Applied to booking ENDS only (booking-logic's bookEnd/padEnd), never to a
// start and never to a table BLOCK: a block's end time was chosen by hand and
// padding it would silently extend a window the user set deliberately.
export let TURN_BUFFER=0;
export function setTurnBuffer(cfg){
  const on=!!(cfg&&cfg.turnaroundEnabled);
  const n=Number(cfg&&cfg.turnaroundMin);
  TURN_BUFFER=on&&Number.isFinite(n)&&n>0?n:0;
}

export var ROW_H=44,LABEL_W=58;
// v18.14.0 (H6): the sticky ruler covers the top of the Timeline's scrollport, so
// a block reached by keyboard must not land under it (WCAG 2.4.11, Focus Not
// Obscured). The ruler's 24px and a gap. `main` and SplitLayout's panes take this,
// and the body's copy is in index.css.
export var SCROLL_CLEAR_RULER=32;
// v17.0.0: 5th status `pending` (awaiting confirmation) — yellow family;
// confirmed recolored to accent blue in index.html (the yellow moved to pending).
export var STATUS_COLORS={confirmed:{bg:"rgba(var(--status-confirmed-rgb),0.15)",text:"var(--status-confirmed-text)",border:"rgba(var(--status-confirmed-rgb),0.35)"},pending:{bg:"rgba(var(--status-pending-rgb),0.15)",text:"var(--status-pending-text)",border:"rgba(var(--status-pending-rgb),0.35)"},seated:{bg:"rgba(var(--status-seated-rgb),0.15)",text:"var(--status-seated-text)",border:"rgba(var(--status-seated-rgb),0.35)"},completed:{bg:"rgba(var(--status-completed-rgb),0.12)",text:"var(--status-completed-text)",border:"rgba(var(--status-completed-rgb),0.3)"},cancelled:{bg:"rgba(var(--status-cancelled-rgb),0.12)",text:"var(--status-cancelled-text)",border:"rgba(var(--status-cancelled-rgb),0.3)"}};
export var BLOCK_BG={confirmed:"var(--block-confirmed)",pending:"var(--block-pending)",seated:"var(--block-seated)",completed:"var(--block-completed)",cancelled:"var(--block-cancelled)"};
// v18.14.0 (M1) — the fill of a BUTTON that sets a status. Four of the five are the
// block's own fill. Completed is not: its pale grey is accepted at 2.19:1 on a block,
// whose position and width carry the status, and a button has only its word (it read
// 2.31:1 live in the quick-status popup). Anything that paints a status on a block,
// a badge or a legend keeps BLOCK_BG.
export var STATUS_BTN_BG=Object.assign({},BLOCK_BG,{completed:"var(--btn-completed)"});
// v17.8.0 — the INK each block fill carries. A fill and the text on it are one
// decision, and splitting them across two files is how "Save pending" shipped
// white-on-yellow at 1.83:1. Pair them here; tests/contrast.test.js measures
// every pair in both themes.
//
// ALL FIVE currently resolve to white. This layer briefly carried dark ink on
// the amber pair — the alternative to darkening fills v17.0.0 engineered as a
// matched-intensity pair — and that shipped for exactly one commit before
// Patryk rejected it: dark ink reads as DISABLED next to the white-inked seated
// and cancelled blocks beside it, so a status change looked like a state
// change. The amber pair is a recorded contrast exemption instead
// (tests/contrast.test.js), and the one piece of INFORMATION on a block, the
// start time, moved onto its own opaque --tl-hour-pill chip.
//
// So the indirection is not currently buying different values. It stays because
// a fill and the text on it are ONE decision, and the failure it prevents is
// exactly the one that happened here: a fill retuned in index.html while the
// ink stayed where it was in a .jsx file, unmeasured. These are CSS vars rather
// than literals so a future ink can flip per theme without JS knowing the theme.
//
// Anything painting text ON a BLOCK_BG must take the matching BLOCK_INK — that
// is a rule about the pairing, not about today's values. The translucent
// furniture inside a timeline block (the "~Nm" chip wash, the manual-assign
// divider) reads `--blk-wash` / `--blk-rule` from the flat `.mgt-blk` rule in
// index.html, and the text itself just inherits `currentColor`.
export var BLOCK_INK={confirmed:"var(--ink-confirmed)",pending:"var(--ink-pending)",seated:"var(--ink-seated)",completed:"var(--ink-completed)",cancelled:"var(--ink-cancelled)"};
// Dark mode (v14.2.0 `S`; v14.2.1 the colour sets STATUS_COLORS / BLOCK_BG /
// TBL / BTN): values reference CSS custom properties from index.html (:root
// light / [data-theme="dark"]), so a theme flip re-resolves them with zero JS.
// Alpha-composited families (STATUS_COLORS bg/border, TBL bg/border) use
// RGB-channel triplets composed here as `rgba(var(--…-rgb), a)`; single-alpha
// families (BLOCK_BG, BTN) are direct tokens. Block/table/button tokens are
// theme-invariant (saturated fills read on both themes); only status-chip
// *text* flips light in dark. `S.bg` stays the literal "transparent".
// v17.13.0 — the hairline rim on a theme-INVARIANT solid fill, as a whole
// border declaration because that is the shape all 26 call sites had:
// `border:"1px solid rgba(255,255,255,0.2)"`, hand-written in twelve files.
// One value repeated 26 times is a token that cannot be fixed — the app's
// most-repeated lesson, and the last colour to still be living it. The token
// itself is declared in index.html's :root ONLY (not the dark block) and the
// comment there says why. A rim that needs a different width or style takes
// `var(--rim-solid)` / `var(--rim-solid-strong)` inline instead.
export var RIM_SOLID="1px solid var(--rim-solid)";
export var S={bg:"transparent",card:"var(--bg-card)",border:"var(--border-card)",muted:"var(--text-muted)",text:"var(--text-primary)",accent:"var(--accent)"};
export var TBL={out:{bg:"rgba(var(--tbl-out-rgb),0.8)",text:"var(--text-on-accent)",border:"rgba(var(--tbl-out-rgb),0.5)"},ind:{bg:"rgba(var(--tbl-ind-rgb),0.8)",text:"var(--text-on-accent)",border:"rgba(var(--tbl-ind-rgb),0.5)"}};
// ── Corner-radius tokens (v17.7.0) ───────────────────────────────────────────
// The pill-radius system. Before v17.7.0 every corner was a hardcoded inline
// radius literal (4, 5, 6, 8, 9, 10, 12, 13, 14, 16, 20) across 208 call sites
// and 37 files, with no token — so the same role had drifted to three different
// values depending on the file, and any change meant another 200-site sweep.
//
// Assign BY ROLE, never by the old number: the same literal 12 meant "control"
// in one file and "card" in another.
//   pill  — every button/input/select, segmented-control tracks AND segments,
//           status chips, table badges, choice chips, steppers, quick-status
//           options. 999px because CSS clamps an oversized radius to half the
//           box, so ONE token is a true pill at every control height.
//   auth  — the login card, and nothing else.
//   sheet — modal shells and popovers.
//   card  — booking cards, list rows, settings sections, banners, panels.
//   inset — rows nested inside a card.
//
// Deliberate exceptions stay numeric literals — they are geometry, not style:
// the timeline blocks (a pill eats the manual-assign handle their
// overflow:hidden clips, and breaks the folded corner), TimeAxis's 1–2px ruler
// ticks, the floor-plan glyphs, progress-bar track+fill pairs (track and fill
// must stay equal or the fill pokes out), and `borderRadius:"50%"` circles.
export var R={pill:"var(--r-pill)",auth:"var(--r-auth)",sheet:"var(--r-sheet)",card:"var(--r-card)",inset:"var(--r-inset)"};

// ── Type scale (v17.8.0) ─────────────────────────────────────────────────────
// The third scale, after R (radii, v17.7.0) and M (motion, v17.8.0), and the
// last unscaled axis in the app.
//
// ── What was wrong ───────────────────────────────────────────────────────────
// 497 inline `fontSize` literals across 40 files, in THIRTEEN distinct values:
// 9, 10, 11, 11.5, 12, 13, 14, 15, 16, 17, 18, 20, 22. Sixteen distinct
// size/weight combinations rendered on the emptiest screen in the app — the
// timeline with one booking. Nine of the thirteen sizes sit between 9 and 18px,
// where 11→12 is a ratio of 1.09: below the threshold at which a reader
// perceives a step at all. So the app had a great many type styles and almost
// no type HIERARCHY, which is the specific way this fails — it does not look
// broken, it looks flat.
//
// The cause is the other half: there was no regular weight. 93 of the 95 text
// elements on that screen were 500 or heavier. When everything is semibold,
// weight cannot carry emphasis, so size has to carry all of it, so sizes
// multiply and crowd together. Fixing the weights is what lets the sizes thin
// out; that is why these two ship as one change and not as a rename.
//
// ── The scale ────────────────────────────────────────────────────────────────
// Six steps. Assign BY ROLE, never by the old number — as with R, the same
// literal meant different things in different files.
//   micro   — timeline chips, tiny uppercase markers. Glanced, never read.
//   small   — tags, table badges, legend chips, dense secondary rows.
//   body    — THE default. Labels, list text, buttons, most of the app.
//   lead    — section headings, form-section labels, primary dialog buttons.
//   title   — modal and dialog titles.
//   display — the app wordmark, and nothing else.
//
// Merges collapse DOWNWARD (13→12, 15→14, 18→17, 11.5→11) rather than up. A
// size that shrinks can never overflow the box it is in; a size that grows can,
// in ways a mechanical sweep of 497 sites cannot be verified against. 9→10 and
// 20→22 round up because those four sites have room and the steps are the
// scale's own ends.
//
// v19.3.0 (#10): a step is a CSS variable (`--fs-*`, index.css), so a surface Larger text
// reaches (`.mgt-larger`) is drawn at larger ones with no render and no second set of styles.
// The numbers are for what cannot read a variable, a canvas that measures text
// (`stepPx`, lib/large-text.js) and the Timeline, which has a size set of its own
// (lib/timeline-look.js). `tests/large-text.test.js` holds them to the stylesheet.
export var T={micro:"var(--fs-micro)",small:"var(--fs-small)",body:"var(--fs-body)",lead:"var(--fs-lead)",title:"var(--fs-title)",display:"var(--fs-display)"};
export var T_PX={micro:10,small:11,body:12,lead:14,title:17,display:22};
export var T_PX_LARGE={micro:12,small:13,body:14,lead:16,title:17,display:22};

// ── IC — the icon-size scale (v17.9.1) ───────────────────────────────────────
// The last unscaled axis. R (radius), T/FW (type), M (motion) and SP/H (spacing,
// control height) were each formalised after the same finding: values chosen one
// call site at a time multiply past the point where anyone can perceive a step.
// Icons had EIGHT sizes between 10 and 18 — and the tell was not the count, it
// was that ONE CONTROL wore FOUR of them: `CloseIcon` rendered at 12, 13, 14 and
// 15 in different corners of the app. `WaitIcon` had three, `StarIcon` three.
// That is not a hierarchy, it is drift, and it reads as flat for the same reason
// thirteen font sizes did.
//
// Three steps, by ROLE — assign by what the mark sits in, never by the old
// number:
//   inline  a mark inside a text run or a dense row (chips, tags, inline chevrons)
//   control the standard mark ON a control — dismiss, assign, print, status
//   chrome  header and navigation furniture, where the icon IS the button
//
// The gaps are 2px and 4px on purpose: 12->14->18 is perceptible at a glance,
// where 13->14 never was.
export var IC={inline:12,control:14,chrome:18};

// Weights, named. `regular` is the one that did not exist before v17.8.0 and is
// the point of the exercise: descriptive and secondary text takes it, so the
// semibold that everything used to wear again means something where it appears.
export var FW={regular:400,medium:500,semi:600,bold:700};

// ── Spacing scale (v17.9.0) ───────────────────────────────────────────────────
// The fourth scale, after R (radii), M (motion) and T/FW (type) — and the axis
// those three kept deferring.
//
// ── What was wrong, and what was NOT ─────────────────────────────────────────
// 97 distinct `padding` strings over 320 sites, 13 `gap` values, 15 `margin`
// values. But counting the STRINGS overstates it: the underlying numbers were
// already close to an even 2px progression, and the real defect was eight
// off-scale values that nobody chose — 1, 3, 5, 7, 9, 11, 17, 20, 22 — sitting
// beside their on-scale neighbours for no reason. `"5px 11px"` in three files,
// `"6px 9px"` in one, `"9px 14px"` next to `"8px 14px"`. That is drift, not
// design.
//
// ── Why this is LINTED and not tokenised ─────────────────────────────────────
// R, T and FW replaced every literal at every call site. This one deliberately
// does not, and the difference is that those three are SEMANTIC. `borderRadius:
// 12` was genuinely ambiguous — the same number meant "control" in one file and
// "card" in another, so only a role name could say which. `gap: 8` is not
// ambiguous; it is eight pixels. Replacing 600 readable literals with `SP.base`
// would buy nothing but indirection, and forcing the 84 one-off padding strings
// into an invented role vocabulary would mean 84 judgement calls that are
// invisible until someone opens that one screen.
//
// So the SCALE is the contract and `npm run check:style` is the enforcement: it
// parses every padding / gap / margin in src/ and fails on any component that
// is not one of these steps. Drift becomes impossible without the ergonomic cost
// of tokenising arithmetic. `SP` is exported for computed cases and for shared
// style objects, where naming the step does earn its keep.
//
// Snapping is DOWNWARD, the same rule T uses and for a related reason: a box
// that shrinks cannot overflow, one that grows can. 3→2, 5→4, 7→6, 9→8, 11→10,
// 17→16, 20→18, 22→18. The single exception is ReminderEditor's own modal
// shell, which went 22→24 to line up with the Overlay atom it visually copies —
// growing a scrolling container's padding is safe, and matching the shared modal
// mattered more than the direction of the round.
export var SP={
  none:0,     // an explicit zero, where the shorthand needs one side flat
  hair:2,     // inside a micro badge
  tight:4,    // chip insets, the tightest gap that still separates
  snug:6,     // dense rows, icon-to-label
  base:8,     // THE default gap
  mid:10,     // field insets
  wide:12,
  roomy:14,   // mkBtn's horizontal
  gutter:16,
  pane:18,    // the widest button, banner and panel insets
  section:24, // modal bodies, section separation
  xl:32       // the login card, and nothing else so far
};

// ── Control-height scale (v17.9.0) ────────────────────────────────────────────
// Heights were 28/30/32/34/36/40/44/54 across ~120 sites. 30 and 34 are the
// drift (two sites each, each one step off a neighbour); the rest encode a real
// decision, so this scale is mostly v17.8.0's sizing rule written down:
//
//   44 is a FLOOR, not a target. The v17.8.0 tap-target pass applied Apple's
//   figure to every small control and overshot — a 44px circle beside a 40px
//   date field stopped reading as chrome. Size by what a MISTAKE costs.
//
//   chip     28  non-interactive or tiny inline controls
//   compact  32  dense controls inside a modal
//   chrome   36  toolbar chrome — timeline zoom, Find/Settings, the
//                connection dot, Summary's More
//   control  40  mkBtn. The app-wide standard, and the right default
//   touch    44  decision surfaces only, where a mis-tap costs something:
//                modal footers, the quick-status popup
//   pad      64  the lock screen's PIN keys (v19.0.0): tapped four times in
//                a row, standing, often with wet hands, by somebody who may
//                struggle with small text, so the size of a phone's own pad
//
// Linted the same way as SP, and exempted the same way (/* @canvas */) — WeekView's
// 54px calendar day cell is a grid dimension, not a control.
export var H={chip:28,compact:32,chrome:36,control:40,touch:44,pad:64};

// The Split View divider's width, in px of LAYOUT (v18.3.0 /code-review).
// useShellPrefs' `tlPaneOk` takes it out of the width a timeline pane is measured by, and
// SplitLayout draws it (its touch hit area is H.touch across, on top of this).
// Here because both need it and a component file cannot export a constant
// (react-refresh): until now each kept a copy with a comment asking the two to
// change together.
export const SPLIT_DIVIDER_PX = 10;

// ── Motion tokens (v17.8.0) ───────────────────────────────────────────────────
// The same idea as `R`, for time and easing. The full rationale (why two curves
// split by direction, what each duration step is FOR, and the two documented
// exceptions) lives with the token definitions in index.html's :root — read it
// there, don't restate it here.
//
// Usage is a template string in an inline style:
//   transition: "opacity " + M.tap + ", transform " + M.tap
// M.tap / M.move / M.shift / M.status already carry BOTH the duration and the
// out-curve, because that pairing is the whole point: anything arriving,
// opening, moving or answering a finger takes --ease-out. M.exit is the mirror
// for things LEAVING, and it is rare in JS — almost every exit in this app runs
// through a CSS animation class (mgt-*-out), not an inline transition.
//
// M.dur / M.easeOut are the raw pieces, for the one caller that cannot take a
// CSS string: useFlip drives WAAPI, whose `easing` option needs a literal
// cubic-bezier() and whose `duration` needs a number. A var() there resolves to
// nothing and the animation silently runs linear — so those two MUST be kept in
// step with the CSS tokens by hand. They are the only place that can drift.
export var M={
  tap:"var(--t-tap) var(--ease-out)",
  move:"var(--t-move) var(--ease-out)",
  shift:"var(--t-shift) var(--ease-out)",
  // v17.15.0: a DISCLOSURE, which is slower than geometry on purpose — see the
  // token's own note in index.html. `Reveal` is the only consumer, and its two
  // internal timeouts come from `exitHold()` below, which reads `M.dur.reveal`
  // — the number that must stay in step with --t-reveal by hand, since a JS
  // timeout cannot read a CSS var (the same constraint as M.dur/M.easeOut).
  reveal:"var(--t-reveal) var(--ease-out)",
  status:"var(--t-status) var(--ease-out)",
  // v19.2.0: the status colour (StatusWash, and the timeline block's fill). The front's
  // curve is --ease-through, which is neither an arrival nor a departure (index.css).
  flow:"var(--t-flow) var(--ease-through)",
  wash:"var(--t-wash) linear",
  exit:"var(--t-move) var(--ease-in)",
  // The documented LINEAR exception (v17.8.0), alongside .mgt-dot-pulse's
  // ease-in-out. The two direction curves describe arrival and departure — a
  // box CONFORMING to content that has already changed has neither, so
  // decelerating into a rest position is describing a motion that isn't
  // happening. Front-loaded, it reads as a lurch: cubic-out covers 70% of a
  // height change in the first third of the time, then crawls. AutoHeight is
  // the only consumer; anything that travels still takes move/shift.
  resize:"var(--t-shift) linear",
  // Raw values — WAAPI only (plus `reveal`, which `Reveal` needs as a NUMBER to
  // time its mount/settle timeouts against, and — v19.2.0 — `wash`, which
  // STATUS_BEAT is a share of, lib/status-beat.js). Keep
  // identical to index.html's :root — these are the only values here that can drift.
  dur:{tap:145,move:240,shift:385,reveal:520,flow:560,wash:900},
  easeOut:"cubic-bezier(0.33, 1, 0.68, 1)"   /* @motion */
};

// ── Derived exit delays (v17.15.0) ────────────────────────────────────────────
// How long a LEAVING node must stay mounted for its exit to actually finish:
// its duration plus one frame of slack, as ARITHMETIC rather than as finished
// numbers, because `Reveal` takes a `speed` and has to derive its own hold from
// whichever entry of the scale that names. `EXIT_MS` and `REVEAL_EXIT_MS` are
// the two named applications of it, and they are derived rather than typed
// because every hand-typed copy of this number in the app was wrong:
//
//   EXIT_MS         every `*-out` keyframe class runs for --t-move. `Presence`
//                   used 200, its six slide-out call sites 190, `Toast` 210 and
//                   `ModalPresence` 200 — so every modal, toast and slide-out
//                   button in the app unmounted mid-animation. Measured before
//                   the fix: `mgt-scrim-out` (240ms) unmounted at currentTime
//                   167, i.e. the close was cut off at 70% and the scrim
//                   vanished while still visible.
//   REVEAL_EXIT_MS  a `Reveal` collapsing takes --t-reveal. `Reveal`'s own
//                   unmount timeout and `useRevealRows`' PRUNE_MS (350, chosen
//                   as "> Reveal's ~300ms collapse") both encoded the OLD 385ms
//                   duration as a literal, so raising --t-reveal to 520 would
//                   have silently truncated every disclosure and every departing
//                   banner row — the fix for "too snappy" breaking the exits.
//
// They live here, beside the tokens they follow, so there is one place to look
// and nothing to keep in step by hand except M.dur itself.
//
// EXIT_PAD is deliberately NOT exported (/code-review): nothing outside this
// file has a use for it, and a caller able to reach it is a caller able to
// hand-compute `M.dur.x + EXIT_PAD` — re-creating the exact split between a
// duration and its hold that `exitHold` exists to make impossible.
var EXIT_PAD = 20;
export function exitHold(speed) { return M.dur[speed] + EXIT_PAD; }
export var EXIT_MS = exitHold("move");
export var REVEAL_EXIT_MS = exitHold("reveal");

// ── ROW_FOLD (v18.3.2, O3) ────────────────────────────────────────────────────
// The `M` entry a list row folds away on when it leaves: the WhatsApp
// conversation list's rows, the waitlist panel's and the List's cards. ONE name
// for one decision, which was three hand-typed "shift"s. It is `shift` (385ms)
// by measurement: the WhatsApp list's fold was a tuned 365ms, after a 280ms one
// read as a snap in the Inbox tab, where "Needs action" removes many rows at
// once. `move` (240ms) is faster than the 280 that was rejected, which is how a
// semantic argument ("a row leaving is something LEAVING") quietly undoes a
// measurement: the O3 plan made exactly that argument, on the belief that the
// WhatsApp list used `move`, and Patryk kept `shift` for the other two on
// 2026-09-30. It is also the honest token: a `Reveal` changes geometry. Pass it
// as `speed` to both `useRevealRows` and each row's `Reveal`, so the prune and
// the collapse come from the same entry.
export const ROW_FOLD = "shift";

// v17.10.0: `guestId` is the phone-less customer identity carried by the draft
// (see customers.js → identityKey); `guestSeed` is the id of the booking that
// still needs the same stamp written BACK to it, and is draft-only — doSave
// consumes it and it is never persisted.
// v17.16.5: `date` is a GETTER, not a value. This object is built once at module
// load, so an app left open across midnight — a tablet in a restaurant, which is
// how this one is used — held yesterday's date as the new-booking default for
// the rest of the next service.
//
// Not currently reachable in a saved booking: all three `openForm` call sites
// (`openNew`, `bookAgain`, `bookFromWaitlist`) set `date` explicitly, which is
// what made it a P3 rather than a bug. It is fixed as a getter because that
// keeps every consumer unchanged — `Object.assign` and object spread both READ
// an accessor and copy its result, so the ~six call sites and the `form` /
// `formRef` / `formBaseline` initializers all keep taking a plain string — and
// because a default that is silently wrong is a trap for the next call site
// added, which will not know it has to set the field.
export var EMPTY_FORM={name:"",phone:"+",get date(){return todayStr();},time:"13:00",size:2,preference:"auto",notes:"",status:"confirmed",customDur:null,deposit:"",voucherCode:"",repeatWeekly:false,manualTables:[],preferredTables:[],returnOf:null,guestId:null,guestSeed:null,tags:[],guestTagEdits:[]};

// ── Button colour tokens ──────────────────────────────────────────────────────
// Phase B1 addition: BTN was previously defined inline in App.jsx; moved here
// so component files (atoms.jsx and future B2–B5 extractions) can import it.
export var BTN={tables:"var(--btn-tables)",edit:"var(--btn-edit)",del:"var(--btn-del)",today:"var(--btn-today)",orange:"var(--btn-orange)",quiet:"var(--btn-quiet)"};

// ── Table groupings for UI pickers ────────────────────────────────────────────
// Phase B2: shared from here (consumed by TableGrid + App.jsx's Preferred picker).
// v15.0.0: now a layout-derived live `let` binding (set by setLayout from the
// layout's join groups, v18.6.1). `tables[].cap` is the standalone capacity for
// the visual chip label.
export let TABLE_GROUPS=[];

// ── Seed all layout-derived bindings from DEFAULT_LAYOUT at module load ────────
// Runs AFTER every `let` binding above is declared (TDZ-safe). useLayout replaces
// these on the first Firebase snapshot; until then the default layout is in force.
setLayout(DEFAULT_LAYOUT);
