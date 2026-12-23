// src/components/LayoutSettings.jsx
// v15.0.0: Settings → Layout tab — the restaurant's physical table layout, fully
// editable and Firebase-shared via useLayout (settings/layout). Fully controlled:
// each change calls onSaveLayout with the next config; the Firebase echo re-renders.
//   • Tables  — add / remove / rename (id) · capacity · zone. Remove/rename of a
//     table referenced by an active FUTURE booking warns (orphan safety; we don't
//     migrate stored bookings). Rename remaps every combo reference so combos survive.
//   • Combos  — editable join-groups (reorder/add/remove/new) whose contiguous
//     sub-runs become auto-combos (per-run seat-cap override), plus cross-group
//     "mega" combos (add/edit-cap/remove). All derived into VALID_COMBOS by buildLayout.
//   • Kitchen limit.

import { useState, useEffect } from "react";
import { Section, Collapsible, Toggle, mkStep, mkBtn, mkDangerBtn, mkRemoveX, Reveal, SEG_TRACK, segStyle, TBadge } from "./atoms";
import { FloorPlanEditor } from "./FloorPlanEditor"; // v17.0.0: the drag-&-drop plan editor
import { AlertPanel, AlertRow } from "./AlertPanel";
import { contiguousRuns, comboKey, activePickRules, PICK_RULES_MAX, R, T, FW, H, IC, M, SP } from "../lib/constants";
import { AlertIcon, CheckIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, CloseIcon, EditIcon, GripIcon, TrashIcon } from "./Icons";
import { todayStr } from "../lib/day";
import { countLabel, joinFirstMatters } from "../lib/booking-logic";
import { moveItem, zoneOrdered, zoneTables, moveWithinZone } from "../lib/reorder";
import { useDragReorder, liftStyle } from "../hooks/useDragReorder";
import { useListKeys } from "../hooks/useListKeys";

// Compact ±1 stepper (no label) — mirrors Settings.jsx's MiniStepper contract.
// v17.8.0: was a private copy of the byte-identical style in Settings.jsx.
const STEP_BTN = mkStep(H.compact);
// Small circular remove (×) button — every table, join group, combo and rule
// row's remove.
// v17.8.0: SOLID, not a pale danger wash behind danger-coloured text with a
// danger-coloured border — the banned three-encodings shape, and on a
// destructive control it also read as disabled.
// v18.2.0 (the design critique, S6): the danger TINT, without that border.
// Solid red on every row made removal the loudest thing in the tab — thirteen
// of them on the tables list alone — for the rarest thing anybody does there.
// Tint and tone are the tinted-pane shape, not the triple: the rim is the glass
// one, not a third red. The red is kept for the confirmation, where removing a
// table asks first — since v18.2.0 phase 62 that is the app's one destructive
// look (`mkDangerBtn`, solid, with the trash mark), while these small editor
// ×s stay quiet (Patryk's call). Phase 63 moved this style to atoms as
// `mkRemoveX`, so the duration tier's × and the reminder editor's share it.
const X_BTN = mkRemoveX();
// The same × for CANCEL (a rename, a new table), which is not destructive and
// so wears no red at all: the stepper's neutral, like the Cancel beside the
// remove confirmation. They shared X_BTN, so the Cancel was a red × too.
const CANCEL_X = {
  ...X_BTN,
  background: "var(--bg-stepper)", border: "1px solid var(--border-soft)",
  color: "var(--text-primary)"
};
// Editable join-group chip + its micro reorder/remove buttons.
const GCHIP = {
  display: "inline-flex", alignItems: "center", gap: 2,
  background: "var(--bg-stepper)", border: "1px solid var(--border-soft)",
  borderRadius: R.pill, padding: "2px 4px", boxShadow: "var(--shadow-btn)"
};
const GCHIP_BTN = {
  background: "transparent", border: "none", padding: 0, width: 18, height: 22,
  fontSize: T.lead, fontWeight: FW.bold, color: "var(--text-muted)", cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center", lineHeight: 1
};
// An "available table" chip in the add-to-group / new-group pickers.
const PICK_CHIP = {
  fontSize: T.body, fontWeight: FW.bold, borderRadius: R.pill, padding: "4px 8px", cursor: "pointer",
  border: "1px solid var(--accent)", background: "var(--accent)", color: "var(--text-on-accent)",
  boxShadow: "var(--shadow-btn)"
};
// Small text input — table id (rename / add).
const TXT_INP = {
  background: "var(--bg-input)", border: "1px solid var(--field-edge)", borderRadius: R.pill,
  padding: "6px 8px", fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)",
  width: 70, boxSizing: "border-box", boxShadow: "var(--shadow-input)"
};
// Small select — combo / table pickers in the priorities editor (v15.9.0).
const SEL_INP = {
  // v19.0.0: mkSel's chevron (its note has why), at this 30px box's own inset.
  appearance: "none", background: "var(--select-chevron) no-repeat right 8px center / 12px, var(--bg-input)",
  border: "1px solid var(--field-edge)", borderRadius: R.pill,
  padding: "6px 8px", paddingRight: 24, fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)",
  boxShadow: "var(--shadow-input)", cursor: "pointer"
};
// Segmented mini-button (zone-order / prefer-avoid toggles in the priorities editor).
const SEG_BTN = {
  border: "1px solid var(--border-soft)", borderRadius: R.pill, padding: "4px 10px",
  fontSize: T.body, fontWeight: FW.bold, cursor: "pointer", background: "var(--bg-stepper)",
  color: "var(--text-primary)", boxShadow: "var(--shadow-btn)"
};
// Accent action button (Add / Rename / confirm).
// v17.8.0: mkBtn's shape, so the primary action here is the same object as the
// primary action everywhere else — --border-glass rim (an accent border on an
// accent fill was invisible anyway), mkBtn's weight and letter-spacing.
const ACT_BTN = mkBtn({ padding: "6px 12px", minHeight: 32, background: "var(--accent)" });
// v18.19.1 (Patryk): the row every "+ Add …" button sits in, so it keeps the
// right on every width (DESIGN.md, "A control keeps its side"). It was left,
// under the last row of a list whose ✕s all sit at the right.
const ADD_ROW = { display: "flex", justifyContent: "flex-end", marginTop: 8 };
// v18.19.1 (Patryk): a label and the stepper it names, as ONE flex item, so a
// wrapping rule row breaks between pairs and never inside one. A combo rule's
// "priority" stayed at the end of line 1 while its stepper started line 2.
const PAIR = { display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0, whiteSpace: "nowrap" };
// v18.19.1 (Patryk): the drag grip that leads a reorderable row
// (useDragReorder). Quiet, like the editors' other small controls: no fill, the
// muted ink, the chip's height so a row does not grow for it.
const GRIP = {
  background: "transparent", border: "none", padding: 0, width: 24, height: H.chip, flexShrink: 0,
  borderRadius: R.pill, color: "var(--text-muted)",
  display: "flex", alignItems: "center", justifyContent: "center"
};
// A chip's id as its grip: the chip's label, unchanged, made a button.
const CHIP_GRIP = {
  background: "transparent", border: "none", padding: "0 2px", borderRadius: R.pill,
  fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)", lineHeight: 1
};
// A reorderable row eases its lift in and out (the shadow and the ground).
const LIFT_EASE = { transition: "box-shadow " + M.tap + ", background-color " + M.tap };
// The neutral face the five add buttons share.
const ADD_BTN = { ...ACT_BTN, background: "var(--bg-stepper)", color: "var(--text-primary)", border: "1px solid var(--border-soft)" };
// A table id is joined into combo keys with "|" (comboKey), so it must be
// non-empty AND must not contain that separator — otherwise the key can't be
// split back to the right ids (comboCaps overrides + rename remap would corrupt).
const idOk = (s) => s.length > 0 && s.indexOf("|") < 0;
// v17.15.5: what to call ONE row of each repeating priorities editor, so the
// controls inside it can carry the row's identity. Each is the row's own
// visible heading, which is what makes the name findable on screen — the same
// choice v17.15.4 made for the size band's `Toggle`, hoisted here because five
// kinds of control now need it and a sixth copy is how they drift apart.
// Each takes its ROW INDEX, and that is not decoration. `addBand`, `addRule`
// and `addSwap` all append a fixed default — `{min:2,max:2}`, `declared[0].key`
// with 2–8, `tables[0].id` with 4→2 — so pressing "+ Add size rule" twice
// produces two rows whose content is character-for-character identical, and a
// name built from the content alone gives every control in one row the same
// name as its twin in the other. That is the defect this whole sweep is about,
// reappearing one level down and reachable in two clicks. The ordinal is the
// only part of a row that is guaranteed to differ.
const bandName = (b, i) => "size rule " + (i + 1) + ", party of " + b.min + " to " + b.max;
const comboName = (r, i) => "combo rule " + (i + 1) + ", " + String(r.key).split("|").join(" + ");
const swapName = (r, i) => "swap rule " + (i + 1) + ", table " + r.table;
// v18.6.1: a pick rule's chips repeat per rule, so each control names its rule.
const pickName = (i) => "pick rule " + (i + 1);
// v17.15.5: a stepper's two buttons have a NAME.
//
// Their entire content was `−` and `+`, so all thirteen steppers in this tab
// announced as twenty-six controls called "minus" and "plus" — the v17.15.4
// `Toggle` defect one control over, and worse, because there are more of them
// and several sit inside a `.map`. In the source that is one character; only
// the running page shows it as thirteen identical pairs.
//
// `label` is REQUIRED and has no default, for `ModalTitle`'s `background`
// reason: a default would be a silent fourteenth answer to a question every
// call site has to answer for itself, and "unlabelled" is precisely the state
// this exists to make unreachable. It names WHAT IS BEING STEPPED and carries
// the item's identity where the stepper repeats — `"table 5A: seats"`, not
// `"seats"`.
//
// **Label in Name (WCAG 2.5.3) does not bind here, and the distinction is the
// one v17.15.4 got wrong first.** That rule protects the words a voice-control
// user can say; `−` and `+` are glyphs doing an icon's job, not a text label,
// so there is no word being taken away — these controls were unaddressable
// before and are addressable now. A stepper labelled with real WORDS would
// have to lead with them.
//
// `description` (v18.18.0, Part 2) is the hover tooltip of both buttons, as
// "Decrease …" and "Increase …" of it: what is stepped, said more fully than
// `label` ("the seats at table 3, one at a time"). check:style Rule 14 asks every
// call site for one.
function Stepper({ value, onDec, onInc, disableDec, disableInc, label, description, width = 30 }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <button onClick={onDec} disabled={disableDec} className={disableDec ? undefined : "mgt-hover-scale"}
        aria-label={"Decrease " + label}
        title={description ? "Decrease " + description : undefined}
        style={{ ...STEP_BTN, opacity: disableDec ? 0.4 : 1, cursor: disableDec ? "not-allowed" : "pointer" }}>−</button>
      <span style={{ minWidth: width, textAlign: "center", fontSize: T.lead, fontWeight: FW.bold, color: "var(--text-primary)" }}>{value}</span>
      <button onClick={onInc} disabled={disableInc} className={disableInc ? undefined : "mgt-hover-scale"}
        aria-label={"Increase " + label}
        title={description ? "Increase " + description : undefined}
        style={{ ...STEP_BTN, opacity: disableInc ? 0.4 : 1, cursor: disableInc ? "not-allowed" : "pointer" }}>+</button>
    </div>
  );
}

export function LayoutTabContent({ layout, onSaveLayout = () => {}, bookings = [], onDirty = null }) {
  const tables = (layout && Array.isArray(layout.tables)) ? layout.tables : [];
  // v18.19.1 (Patryk): the tables as the Timeline draws them, outdoor first,
  // which is what the list shows and what a table drag saves (lib/reorder.js).
  const shownTables = zoneOrdered(tables);
  const kitchenLimit = layout && Number.isFinite(layout.kitchenLimit) ? layout.kitchenLimit : 3;
  const totalSeats = tables.reduce((a, t) => a + (Number(t.capacity) || 0), 0);
  const indoorCount = tables.filter((t) => t.zone === "indoor").length;
  const outdoorCount = tables.length - indoorCount;

  function updateTable(id, patch) {
    onSaveLayout({ ...layout, tables: tables.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
  }

  // ── Add / remove / rename tables (editor C) ───────────────────────────────
  // Orphan safety: a booking stores its assigned table ids in `tables:[…]`, so
  // removing or renaming a table that an active FUTURE booking references would
  // leave that booking pointing at a table that no longer exists. We don't migrate
  // stored bookings (out of scope) — we WARN, with the count, before committing.
  const todayISO = todayStr();
  function orphanCount(id) {
    return bookings.filter(function (b) {
      return b && b.date >= todayISO && b.status !== "cancelled" && b.status !== "completed" &&
        Array.isArray(b.tables) && b.tables.indexOf(id) >= 0;
    }).length;
  }
  const idSet = {}; tables.forEach(function (t) { idSet[t.id] = true; });

  const [editId, setEditId] = useState(null);   // table id being renamed
  const [editVal, setEditVal] = useState("");
  const [pendingRemove, setPendingRemove] = useState(null); // id awaiting remove-confirm
  const [adding, setAdding] = useState(false);
  const [newId, setNewId] = useState("");
  const [newCap, setNewCap] = useState(2);
  const [newZone, setNewZone] = useState("outdoor");

  // v17.8.0 unsaved-changes guard: two drafts here commit only on an explicit
  // Add / Rename, so closing Settings mid-typing dropped them silently. A
  // rename counts as dirty only once the name actually differs from the id it
  // started as — opening the rename box changes nothing yet.
  const layoutDirty = (adding && newId.trim() !== "")
    || (editId !== null && editVal.trim() !== editId);
  useEffect(() => { if (onDirty) onDirty("layout-tables", layoutDirty); }, [layoutDirty, onDirty]);
  useEffect(() => () => { if (onDirty) onDirty("layout-tables", false); }, [onDirty]);

  function startEdit(id) { setPendingRemove(null); setEditId(id); setEditVal(id); }
  function cancelEdit() { setEditId(null); setEditVal(""); }
  // Rename remaps EVERY reference (tables + joinGroups + comboCaps keys + megaCombos
  // + v15.9.0 the priorities config) so the table's combos AND its priority rules
  // survive the rename instead of silently dropping.
  function commitEdit(oldId) {
    const nid = editVal.trim();
    if (!idOk(nid) || (nid !== oldId && idSet[nid])) return; // invalid: empty, contains "|", or collision
    if (nid !== oldId) {
      const rmap = function (x) { return x === oldId ? nid : x; };
      const cc = {};
      Object.keys(layout.comboCaps || {}).forEach(function (k) {
        cc[comboKey(k.split("|").map(rmap))] = layout.comboCaps[k];
      });
      const pri = (layout.priorities && typeof layout.priorities === "object") ? layout.priorities : {};
      // v17.0.0: floorPlan entries are keyed by table id — remap too, so the
      // table keeps its position/shape/chairs across a rename.
      const fp = (layout.floorPlan && typeof layout.floorPlan === "object") ? layout.floorPlan : null;
      const fpTables = {};
      if (fp && fp.tables) Object.keys(fp.tables).forEach(function (k) { fpTables[rmap(k)] = fp.tables[k]; });
      onSaveLayout({
        ...layout,
        ...(fp ? { floorPlan: { ...fp, tables: fpTables } } : {}),
        tables: tables.map(function (t) { return t.id === oldId ? { ...t, id: nid } : t; }),
        joinGroups: (layout.joinGroups || []).map(function (g) { return g.map(rmap); }),
        comboCaps: cc,
        megaCombos: (layout.megaCombos || []).map(function (m) { return { ...m, ids: m.ids.map(rmap) }; }),
        priorities: {
          ...pri,
          bands: (pri.bands || []).map(function (b) { return { ...b, prefer: (b.prefer || []).map(rmap), avoid: (b.avoid || []).map(rmap) }; }),
          comboRules: (pri.comboRules || []).map(function (r) { return { ...r, key: comboKey(String(r.key).split("|").map(rmap)) }; }),
          anchors: (pri.anchors || []).map(rmap),
          swapRules: (pri.swapRules || []).map(function (r) { return { ...r, table: rmap(r.table) }; }),
          mixedRequire: (pri.mixedRequire || []).map(rmap)
        },
        // v18.6.1: the pick rules name tables too, and the rule that was written
        // into the pickers by id is what a rename once switched off.
        pickRules: { v: 1, rules: pickRules.map(function (r) { return { pair: r.pair.map(rmap), need: r.need.map(rmap) }; }) }
      });
    }
    cancelEdit();
  }
  function removeTable(id) {
    setPendingRemove(null);
    // A layout needs ≥1 table — removing the last one would sanitize down to an
    // empty `tables` and reset the whole layout to DEFAULT_LAYOUT (the MGT default),
    // silently replacing the user's config. Block it here (the × is also disabled).
    if (tables.length <= 1) return;
    // sanitizeLayout + buildLayout drop the table's combos / cluster / group + any
    // mega referencing it, so we only need to drop the table itself here.
    onSaveLayout({ ...layout, tables: tables.filter(function (t) { return t.id !== id; }) });
  }
  function addTable() {
    const nid = newId.trim();
    if (!idOk(nid) || idSet[nid]) return;
    onSaveLayout({ ...layout, tables: tables.concat([{ id: nid, capacity: newCap, zone: newZone }]) });
    setAdding(false); setNewId(""); setNewCap(2); setNewZone("outdoor");
  }
  const newIdTrim = newId.trim();
  const newIdValid = idOk(newIdTrim) && !idSet[newIdTrim];
  const editTrim = editVal.trim();
  const editValid = idOk(editTrim) && (editTrim === editId || !idSet[editTrim]);

  // v15.0.0 Phase 4: combo config (derived into VALID_COMBOS by buildLayout). The
  // editor exposes the within-group ("auto") combo seat counts — the part a venue
  // actually tunes ("2+3 really seats 5"). An override writes comboCaps[key]; the
  // optimizer picks it up live. Cross-group "mega" combos are shown read-only.
  const capOf = {};
  tables.forEach((t) => { capOf[t.id] = Number(t.capacity) || 0; });
  const joinGroups = (layout && Array.isArray(layout.joinGroups)) ? layout.joinGroups : [];
  const comboCaps = (layout && layout.comboCaps && typeof layout.comboCaps === "object") ? layout.comboCaps : {};
  const mega = (layout && Array.isArray(layout.megaCombos)) ? layout.megaCombos : [];
  const autoCount = joinGroups.reduce((a, g) => a + contiguousRuns(g).length, 0);

  function setComboCap(key, cap) {
    onSaveLayout({ ...layout, comboCaps: { ...comboCaps, [key]: cap } });
  }

  // ── Cross-group (mega) combo editing ──────────────────────────────────────
  // Each mega combo's cap is editable; rows can be removed; new ones added via
  // a multi-select of ≥2 tables. Dedupe by comboKey against EVERY existing combo
  // (auto runs + other megas) so a mega can't shadow an auto-combo / duplicate
  // another mega (buildLayout appends megas without dedup).
  const existingKeys = {};
  joinGroups.forEach(function (g) {
    contiguousRuns(g).forEach(function (run) { existingKeys[comboKey(run)] = true; });
  });
  mega.forEach(function (mc) { existingKeys[comboKey(mc.ids)] = true; });

  function setMegaCap(i, cap) {
    onSaveLayout({ ...layout, megaCombos: mega.map(function (mc, idx) { return idx === i ? { ...mc, cap: cap } : mc; }) });
  }
  function removeMega(i) {
    onSaveLayout({ ...layout, megaCombos: mega.filter(function (_, idx) { return idx !== i; }) });
  }

  // Add-combo draft (local). Toggling a table re-defaults the cap to the new sum;
  // the user can then nudge it before adding.
  const [addIds, setAddIds] = useState([]);
  const [addCap, setAddCap] = useState(2);
  function toggleAdd(id) {
    const next = addIds.indexOf(id) >= 0 ? addIds.filter(function (x) { return x !== id; }) : addIds.concat([id]);
    setAddIds(next);
    setAddCap(Math.max(1, next.reduce(function (a, x) { return a + (capOf[x] || 0); }, 0)));
  }
  const addKey = comboKey(addIds);
  const addDup = addIds.length >= 2 && existingKeys[addKey];
  const canAdd = addIds.length >= 2 && !addDup;
  function addMega() {
    if (!canAdd) return;
    // Preserve table (config) order in the stored ids for a stable label.
    const ordered = tables.map(function (t) { return t.id; }).filter(function (id) { return addIds.indexOf(id) >= 0; });
    onSaveLayout({ ...layout, megaCombos: mega.concat([{ ids: ordered, cap: addCap }]) });
    setAddIds([]);
    setAddCap(2);
  }

  // ── Join-group editing ────────────────────────────────────────────────────
  // Join-groups are the ordered physical runs; their contiguous sub-runs become
  // the auto-combos shown below each group. Edits write the whole joinGroups array
  // through onSaveLayout (sanitize dedupes a table across groups + drops empties).
  // A table can live in only ONE group, so the add/new pickers offer only the
  // currently-ungrouped tables. `pickFor` = the group index whose add-picker is open.
  const [pickFor, setPickFor] = useState(null);
  const ungrouped = tables.map(function (t) { return t.id; }).filter(function (id) {
    return !joinGroups.some(function (g) { return g.indexOf(id) >= 0; });
  });
  function moveInGroup(gi, idx, dir) {
    const g = joinGroups[gi].slice();
    const j = idx + dir;
    if (j < 0 || j >= g.length) return;
    const t = g[idx]; g[idx] = g[j]; g[j] = t;
    onSaveLayout({ ...layout, joinGroups: joinGroups.map(function (x, k) { return k === gi ? g : x; }) });
  }
  function removeFromGroup(gi, id) {
    setPickFor(null);
    const next = joinGroups
      .map(function (g, k) { return k === gi ? g.filter(function (x) { return x !== id; }) : g; })
      .filter(function (g) { return g.length > 0; });
    onSaveLayout({ ...layout, joinGroups: next });
  }
  function removeGroup(gi) {
    setPickFor(null);
    onSaveLayout({ ...layout, joinGroups: joinGroups.filter(function (_, k) { return k !== gi; }) });
  }
  function addToGroup(gi, id) {
    setPickFor(null);
    onSaveLayout({ ...layout, joinGroups: joinGroups.map(function (g, k) { return k === gi ? g.concat([id]) : g; }) });
  }
  function newGroupFrom(id) {
    setPickFor(null);
    onSaveLayout({ ...layout, joinGroups: joinGroups.concat([[id]]) });
  }

  // ── v15.9.0: Table priorities — the data-driven optimizer heuristics ───────
  // Everything the optimizer used to hard-code for MGT is now this editable
  // config (see constants.js DEFAULT_LAYOUT.priorities for field semantics).
  // Fully controlled like the rest of the tab: every edit writes the whole
  // config through onSaveLayout; useLayout sanitizes + the Firebase echo repaints.
  const pri = (layout && layout.priorities && typeof layout.priorities === "object") ? layout.priorities : {};
  const priBands = Array.isArray(pri.bands) ? pri.bands : [];
  const priRules = Array.isArray(pri.comboRules) ? pri.comboRules : [];
  const priAnchors = Array.isArray(pri.anchors) ? pri.anchors : [];
  const priSwaps = Array.isArray(pri.swapRules) ? pri.swapRules : [];
  const priMixed = Array.isArray(pri.mixedRequire) ? pri.mixedRequire : [];
  // Write the FULL normalized shape every time (not just the patch) so a field
  // that RTDB dropped as an empty array is re-asserted rather than resurrected
  // from DEFAULT by the sanitize fallback.
  function savePri(patch) {
    onSaveLayout({ ...layout, priorities: { v: 1, bands: priBands, comboRules: priRules, anchors: priAnchors, swapRules: priSwaps, mixedRequire: priMixed, ...patch } });
  }
  // Declared combos (auto runs + megas, config order) for the combo-rule select.
  const declared = [];
  joinGroups.forEach(function (g) { contiguousRuns(g).forEach(function (run) { declared.push({ key: comboKey(run), label: run.join(" + ") }); }); });
  mega.forEach(function (mc) { declared.push({ key: comboKey(mc.ids), label: mc.ids.join(" + ") }); });

  // ── v18.6.1: the pick rules (settings/layout.pickRules) ─────────────────────
  // What the table picker and the walk-in form refuse: the two tables of a
  // `pair` together without every table of `need`. Controlled like the rest of
  // the tab; the whole list is written each time, under its `v` marker, so an
  // emptied list stays empty (RTDB drops an empty array, and an ABSENT object
  // reads as the default's rule).
  const pickRules = (layout && layout.pickRules && Array.isArray(layout.pickRules.rules)) ? layout.pickRules.rules : [];
  const pickActive = activePickRules(pickRules).length;
  function savePick(rules) { onSaveLayout({ ...layout, pickRules: { v: 1, rules: rules } }); }
  function setPickRule(i, patch) { savePick(pickRules.map(function (r, idx) { return idx === i ? { ...r, ...patch } : r; })); }
  function removePickRule(i) { setPriPick(null); savePick(pickRules.filter(function (_, idx) { return idx !== i; })); }
  // A new rule starts with a pair, because a rule with nothing in it is one RTDB
  // cannot hold (and sanitizeLayout drops): the first two tables, to be changed.
  function addPickRule() {
    if (tables.length < 3 || pickRules.length >= PICK_RULES_MAX) return;
    savePick(pickRules.concat([{ pair: [tables[0].id, tables[1].id], need: [] }]));
  }
  // Which chip-adder picker is open: {kind:"prefer"|"avoid"|"anchor"|"pickPair"|"pickNeed", band} | null.
  const [priPick, setPriPick] = useState(null);
  function samePick(kind, band) { return priPick && priPick.kind === kind && priPick.band === band; }

  // ── v18.19.1 (Patryk): drag to reorder ─────────────────────────────────────
  // The optimiser reads these lists in order: size rules first match wins,
  // combo rules first match per combo and size, swap rules one after another.
  // A grip leads each row (`gripEl`); a drop saves the new order once. The rules
  // have no ids, so `useListKeys` gives each row a key that follows it when the
  // list is reordered (a row keyed by index would keep its node and swap its
  // content). One `useDragReorder` serves every list in the tab.
  const bandKeys = useListKeys(priBands.length, "b");
  const ruleKeys = useListKeys(priRules.length, "c");
  const swapKeys = useListKeys(priSwaps.length, "s");
  const { rootEl: dragRoot, gripProps, itemProps, isLifted, order: dragOrder, snapshot: dragSnapshot } = useDragReorder({
    axisOf: function (list) { return list === "bands" || list === "rules" || list === "swaps" || list.indexOf("tables-") === 0 ? "y" : "wrap"; },
    // A picker under a size rule is keyed by the rule's index, so a drag closes it.
    onStart: function () { setPriPick(null); },
    onCommit: function (list, from, to) {
      // The picker is keyed by the rule's INDEX, so it closes here too: `onStart`
      // only runs for a pointer drag, and ↑/↓ on a grip comes straight here.
      if (list === "bands") { setPriPick(null); bandKeys.move(from, to); savePri({ bands: moveItem(priBands, from, to) }); }
      else if (list === "rules") { ruleKeys.move(from, to); savePri({ comboRules: moveItem(priRules, from, to) }); }
      else if (list === "swaps") { swapKeys.move(from, to); savePri({ swapRules: moveItem(priSwaps, from, to) }); }
      else if (list.indexOf("tables-") === 0) {
        // A table moves among its own zone's tables only (Patryk): the
        // Timeline draws outdoor above indoor whatever is stored, so a place
        // across zones would be saved and then ignored.
        const zt = zoneTables(shownTables, list.slice(7));
        if (zt[from]) onSaveLayout({ ...layout, tables: moveWithinZone(tables, zt[from].id, to) });
      }
      else if (list === "anchor") savePri({ anchors: moveItem(priAnchors, from, to) });
      else if (list.indexOf("prefer-") === 0) {
        const bi = Number(list.slice(7));
        if (priBands[bi]) setBand(bi, { prefer: moveItem(priBands[bi].prefer || [], from, to) });
      }
      else if (list.indexOf("group-") === 0) {
        const gi = Number(list.slice(6));
        if (joinGroups[gi]) onSaveLayout({ ...layout, joinGroups: joinGroups.map(function (g, k) { return k === gi ? moveItem(g, from, to) : g; }) });
      }
    }
  });
  // The grip itself: a <button> with no text, so its name says what it moves.
  function gripEl(list, i, count, key, name) {
    const gp = gripProps(list, i, count, key);
    return (
      <button type="button" {...gp} /* @no-lift a drag grip moves with the finger, and a hover lift under a grab would make the row jump */
        aria-label={"Move " + name}
        title={"Drag to change the order, or focus it and press the up or down arrow"}
        style={{ ...GRIP, ...gp.style }}><GripIcon size={IC.control} /></button>
    );
  }
  // A chip's grip is its id: the chip is too small for a ⋮⋮ of its own, and the
  // id is what a finger lands on. The visible id leads its name (WCAG 2.5.3).
  function chipGrip(list, i, count, id, name, title) {
    const gp = gripProps(list, i, count, id);
    return (
      <button type="button" {...gp} /* @no-lift the chip moves with the finger, and a hover lift under a grab would make it jump */
        aria-label={name} title={title + ", or focus it and use the arrow keys"}
        style={{ ...CHIP_GRIP, ...gp.style }}>{id}</button>
    );
  }

  function moveInList(list, idx, dir) {
    const j = idx + dir;
    if (j < 0 || j >= list.length) return list;
    const n = list.slice(); const t = n[idx]; n[idx] = n[j]; n[j] = t;
    return n;
  }
  function setBand(i, patch) { savePri({ bands: priBands.map(function (b, idx) { return idx === i ? { ...b, ...patch } : b; }) }); }
  function removeBand(i) { setPriPick(null); bandKeys.remove(i); savePri({ bands: priBands.filter(function (_, idx) { return idx !== i; }) }); }
  function addBand() { savePri({ bands: priBands.concat([{ min: 2, max: 2, prefer: [], avoid: [], zoneOrder: [], combosFirst: false }]) }); }
  function setRule(i, patch) { savePri({ comboRules: priRules.map(function (r, idx) { return idx === i ? { ...r, ...patch } : r; }) }); }
  function removeRule(i) { ruleKeys.remove(i); savePri({ comboRules: priRules.filter(function (_, idx) { return idx !== i; }) }); }
  function addRule() {
    if (!declared.length) return;
    savePri({ comboRules: priRules.concat([{ key: declared[0].key, min: 2, max: 8, weight: 5, avoid: false }]) });
  }
  function setSwap(i, patch) { savePri({ swapRules: priSwaps.map(function (r, idx) { return idx === i ? { ...r, ...patch } : r; }) }); }
  function removeSwap(i) { swapKeys.remove(i); savePri({ swapRules: priSwaps.filter(function (_, idx) { return idx !== i; }) }); }
  function addSwap() {
    if (!tables.length) return;
    savePri({ swapRules: priSwaps.concat([{ table: tables[0].id, fromSize: 4, toSize: 2 }]) });
  }
  function toggleMixed(id) {
    savePri({ mixedRequire: priMixed.indexOf(id) >= 0 ? priMixed.filter(function (x) { return x !== id; }) : priMixed.concat([id]) });
  }
  // zoneOrder is stored as an ordered list; the editor exposes the three useful
  // states: [] = table order, indoor-first, outdoor-first.
  function zoneMode(b) { return (b.zoneOrder && b.zoneOrder.length) ? b.zoneOrder[0] : "any"; }
  function setZoneMode(i, mode) {
    setBand(i, { zoneOrder: mode === "indoor" ? ["indoor", "outdoor"] : mode === "outdoor" ? ["outdoor", "indoor"] : [] });
  }
  const tableIds = tables.map(function (t) { return t.id; });
  // A labelled chip list with an add-picker; `ranked` adds up/down reorder buttons.
  // Plain helper returning JSX (NOT a component — no hooks/remount concerns).
  // v17.15.5: `rowName` identifies WHICH row this is — the chips inside it
  // repeat per table AND per size band, so "Move up in rank" was one string in
  // the source and a dozen identical names on the page. Null for Anchors, which
  // appears once.
  // v18.6.1: `opts.max` caps the list (a pick rule's pair is two tables),
  // `opts.exclude` keeps ids out of the add-picker (a pair's tables cannot also
  // be what the pair needs), and `opts.min` keeps that many chips: a rule whose
  // pair is emptied is one sanitizeLayout drops, so taking the last table out
  // of a Pair deleted the rule and its Needs with it (the /code-review).
  function chipRow(label, list, ranked, kind, bandIdx, onChange, rowName, opts) {
    const rowIn = rowName ? " (" + rowName + ")" : "";
    const full = !!(opts && opts.max && list.length >= opts.max);
    const skip = (opts && opts.exclude) || [];
    const keep = list.length <= ((opts && opts.min) || 0);
    const avail = full ? [] : tableIds.filter(function (id) { return list.indexOf(id) < 0 && skip.indexOf(id) < 0; });
    const open = samePick(kind, bandIdx);
    const last = list.length - 1;
    // v18.19.1: a ranked list is also dragged, by the chip's id (`chipGrip`);
    // its name in useDragReorder is per list ("prefer-2", "anchor").
    const ln = kind === "anchor" ? "anchor" : kind + "-" + bandIdx;
    const drawn = ranked ? dragOrder(ln, list.length) : list.map(function (_, i) { return i; });
    return (
      <div style={{ marginTop: 6 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)", width: 52, flexShrink: 0 }}>{label}</span>
          {list.length ? drawn.map(function (idx) {
            const id = list[idx];
            const chipProps = ranked ? itemProps(ln, id) : null;
            return (
              <span key={id} {...chipProps} style={{ ...GCHIP, ...(ranked ? LIFT_EASE : null), ...(ranked && isLifted(ln, id) ? { ...liftStyle, borderRadius: R.pill } : null) }}>
                {ranked ? (
                  <button /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ onClick={function () { dragSnapshot(ln); onChange(moveInList(list, idx, -1)); }} disabled={idx === 0}
                    title={"Move " + id + " up in " + label} aria-label={"Move " + id + " up in " + label + rowIn}
                    style={{ ...GCHIP_BTN, opacity: idx === 0 ? 0.3 : 1, cursor: idx === 0 ? "default" : "pointer" }}><ChevronUpIcon size={IC.inline} /></button>
                ) : null}
                {ranked
                  ? chipGrip(ln, idx, list.length, id, "Move " + id + " in " + label + rowIn, "Drag " + id + " to another place in " + label)
                  : <span style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)", padding: "0 2px" }}>{id}</span>}
                {ranked ? (
                  <button /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ onClick={function () { dragSnapshot(ln); onChange(moveInList(list, idx, 1)); }} disabled={idx === last}
                    title={"Move " + id + " down in " + label} aria-label={"Move " + id + " down in " + label + rowIn}
                    style={{ ...GCHIP_BTN, opacity: idx === last ? 0.3 : 1, cursor: idx === last ? "default" : "pointer" }}><ChevronDownIcon size={IC.inline} /></button>
                ) : null}
                <button /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ onClick={function () { onChange(list.filter(function (x) { return x !== id; })); }}
                  disabled={keep}
                  title={keep ? "Add another table to " + label + " first" : "Take " + id + " out of " + label} aria-label={"Remove " + id + " from " + label + rowIn}
                  style={{ ...GCHIP_BTN, color: "var(--danger-text)", opacity: keep ? 0.3 : 1, cursor: keep ? "default" : "pointer" }}><CloseIcon size={IC.inline} /></button>
              </span>
            );
          }) : <span style={{ fontSize: T.small, color: "var(--text-faint)" }}>—</span>}
          <button onClick={function () { setPriPick(open ? null : { kind: kind, band: bandIdx }); }} className="mgt-hover-scale"
            title={"Add a table to " + label} aria-label={"Add a table to " + label + rowIn} disabled={!avail.length}
            style={{ ...GCHIP_BTN, width: H.chip, height: H.chip, fontSize: T.title, color: "var(--accent-text)", border: "1px solid var(--border-soft)", borderRadius: R.pill, background: "var(--bg-stepper)", boxShadow: "var(--shadow-btn)", opacity: avail.length ? 1 : 0.3, cursor: avail.length ? "pointer" : "not-allowed" }}>+</button>
        </div>
        <Reveal show={open} inert={!open}>{open ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "6px 0 2px 58px"   /* @canvas */ }}>
            {/* v17.15.6: see the two sibling PICK_CHIP lists in the Combos
                section for why a bare id is not a name here. `label`/`rowIn`
                are the same pair the "+" button above already uses. */}
            {avail.map(function (id) {
              return (
                <button key={id} onClick={function () { setPriPick(null); onChange(list.concat([id])); }}
                  aria-label={id + " — add to " + label + rowIn}
                  title={"Add table " + id + " to " + label}
                  className="mgt-hover-scale" style={PICK_CHIP}>{id}</button>
              );
            })}
          </div>
        ) : null}</Reveal>
      </div>
    );
  }

  return (
    <div ref={dragRoot}>
      <Collapsible
        title="Tables"
        subtitle="Each table's id, capacity and zone. Shared across all devices."
        summary={countLabel(tables.length, "table", "tables") + " · " + countLabel(totalSeats, "seat", "seats")}
      >
        <div style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)", marginBottom: SP.snug }}>
          {outdoorCount} outdoor · {indoorCount} indoor · {totalSeats} seats total
        </div>
        {/* v18.19.1 (Patryk): listed by zone, outdoor first, and dragged within
            the zone: inside a zone this order is the order the optimiser tries
            single tables in, and the Timeline's row order. Two lists, so a drag
            cannot cross into the other zone; the row's zone switch moves it. */}
        {["outdoor", "indoor"].reduce(function (rows, zone) {
          const zt = zoneTables(shownTables, zone);
          return rows.concat(dragOrder("tables-" + zone, zt.length).map(function (i) { return { t: zt[i], i: i, zone: zone, count: zt.length }; }));
        }, []).map(function (row) {
          const t = row.t;
          const ln = "tables-" + row.zone;
          const cap = Number.isFinite(t.capacity) ? t.capacity : 2;
          const indoor = t.zone === "indoor";
          const editing = editId === t.id;
          const confirming = pendingRemove === t.id;
          const orph = confirming ? orphanCount(t.id) : 0;
          // Computed once per row (orphanCount re-filters all bookings) — v15.0.1.
          const renameOrph = editing && editTrim !== t.id && editValid ? orphanCount(t.id) : 0;
          return (
            <div key={t.id} {...itemProps(ln, t.id)} style={{ padding: "8px 0", borderTop: "1px solid var(--border-soft)", ...LIFT_EASE, ...(isLifted(ln, t.id) ? liftStyle : null) }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {gripEl(ln, row.i, row.count, t.id, "table " + t.id + " among the tables " + (row.zone === "indoor" ? "indoors" : "outdoors"))}
                {editing ? (
                  <input /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ value={editVal} autoFocus aria-label={"Rename table " + t.id} title={"The new name for table " + t.id + "; Enter saves it, Esc cancels"} style={{ ...TXT_INP }}
                    onChange={function (e) { setEditVal(e.target.value); }}
                    onKeyDown={function (e) { if (e.key === "Enter" && editValid) commitEdit(t.id); if (e.key === "Escape") cancelEdit(); }} />
                ) : (
                  // v18.2.0 phase 71 (round 2's S9): the table's badge, the
                  // teal / purple pill every other surface names a table with;
                  // it was plain bold text here. A slot of the old width keeps
                  // the rows' steppers in a column; a longer id widens it.
                  <span style={{ minWidth: 44, display: "inline-flex", flexShrink: 0 }}><TBadge id={t.id} /></span>
                )}
                <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>seats</span>
                <Stepper value={cap} disableDec={cap <= 1} disableInc={cap >= 20} label={"seats at table " + t.id} description={"the seats at table " + t.id + ", one at a time"}
                  onDec={function () { updateTable(t.id, { capacity: cap - 1 }); }} onInc={function () { updateTable(t.id, { capacity: cap + 1 }); }} />
                {/* v17.15.6: one per table, and it HAS visible text — so it read
                    as named while announcing "Indoor" or "Outdoor" thirteen
                    times over. The visible word LEADS and the table only
                    disambiguates (WCAG 2.5.3), the same shape as Settings'
                    "copy → all (Mon)". The name says what the button IS, not
                    what pressing it does: `aria-pressed` is not in play here
                    because this is a two-way toggle between two real values,
                    neither of which is "off". */}
                {/* v18.2.0 phase 71 (round 2's S9): a two-option SEGMENT,
                    the app's one segmented look (SEG_TRACK / segStyle). It was
                    ONE grey chip that flipped on a tap and read as a label of
                    the zone rather than a control; the segment shows both values
                    and which is on (`aria-pressed`). Each keeps the per-table
                    name above, the word leading. */}
                <div role="group" aria-label={"Zone of table " + t.id} style={{ ...SEG_TRACK, marginLeft: "auto", flexShrink: 0 }}>
                  {["indoor", "outdoor"].map(function (z) {
                    const on = indoor === (z === "indoor");
                    return (
                      <button key={z} onClick={function () { if (!on) { dragSnapshot(["tables-outdoor", "tables-indoor"]); updateTable(t.id, { zone: z }); } }} className="mgt-hover-scale"
                        aria-pressed={on}
                        aria-label={(z === "indoor" ? "Indoor" : "Outdoor") + " (table " + t.id + ")"}
                        title={"Put table " + t.id + " in the " + z + " zone"}
                        style={{ ...segStyle(on), padding: "2px 12px", minHeight: H.chip }}>
                        {z === "indoor" ? "Indoor" : "Outdoor"}
                      </button>
                    );
                  })}
                </div>
                {editing ? (
                  <>
                    <button onClick={function () { commitEdit(t.id); }} disabled={!editValid} className={editValid ? "mgt-hover-scale" : undefined}
                      title="Save name" style={{ ...ACT_BTN, padding: "4px 10px", opacity: editValid ? 1 : 0.4, cursor: editValid ? "pointer" : "not-allowed" }}><CheckIcon size={IC.control} /></button>
                    <button onClick={cancelEdit} className="mgt-hover-scale" title="Cancel" style={CANCEL_X}><CloseIcon size={IC.control} /></button>
                  </>
                ) : (
                  <>
                    {/* v17.15.6: these are icon-only, so `title` WAS their whole
                        accessible name — one per table, thirteen buttons called
                        "Rename table". The v17.15.5 precedent applies: the short
                        `title` stays as the tooltip, and a row-specific
                        `aria-label` carries the identity.
                        /code-review: the disabled reason must go IN the label,
                        not be left in `title`. An `aria-label` overrides `title`
                        for the accessible NAME, and `title`-as-description is
                        announced inconsistently — so the first version traded
                        "A layout needs at least one table" for "Remove table 1A,
                        dimmed" and the explanation was simply gone. It bought
                        nothing in exchange either: the button is disabled only
                        when ONE table exists, so there is exactly one of them on
                        screen and nothing to disambiguate. Adding a name must
                        never cost a name that was already saying more. */}
                    <button onClick={function () { startEdit(t.id); }} className="mgt-hover-scale" title={"Give table " + t.id + " a new name"}
                      aria-label={"Rename table " + t.id}
                      style={{ ...GCHIP_BTN, width: H.chip, height: H.chip, fontSize: T.lead, border: "1px solid var(--border-soft)", borderRadius: R.pill, background: "var(--bg-stepper)", boxShadow: "var(--shadow-btn)" }}><EditIcon size={IC.control} /></button>
                    <button onClick={function () { setEditId(null); setPendingRemove(t.id); }} disabled={tables.length <= 1}
                      className={tables.length <= 1 ? undefined : "mgt-hover-scale"}
                      aria-label={tables.length <= 1
                        ? "Remove table " + t.id + " (unavailable — a layout needs at least one table)"
                        : "Remove table " + t.id}
                      title={tables.length <= 1 ? "A layout needs at least one table" : "Remove table " + t.id + " from the layout (asks first)"}
                      style={{ ...X_BTN, opacity: tables.length <= 1 ? 0.4 : 1, cursor: tables.length <= 1 ? "not-allowed" : "pointer" }}><CloseIcon size={IC.control} /></button>
                  </>
                )}
              </div>
              {/* v17.15.2 /code-review: eased like the two messages below it. It
                  is the same keystroke-triggered warning in the same row, and
                  wrapping only its neighbours left two adjacent messages fired
                  by one keypress animating differently. */}
              <Reveal show={!!(editing && renameOrph > 0)}>
                {editing && renameOrph > 0 ? (
                  <div style={{ fontSize: T.small, fontWeight: FW.semi, color: "var(--warn-text)", marginTop: 4 }}>
                    {renameOrph} upcoming booking{renameOrph === 1 ? " still references" : "s still reference"} “{t.id}” — they won’t follow the rename.
                  </div>
                ) : null}
              </Reveal>
              {/* Why the save tick is disabled — mirrors the Add form's messages (v15.0.1).
                  v17.15.2: Reveal-wrapped. These appear and vanish KEYSTROKE BY
                  KEYSTROKE as you rename a table, which is the most
                  under-your-eye appearance in the app, and both were hard cuts
                  that shoved the rows below them by a line. */}
              <Reveal show={!!(editing && editTrim && (editTrim.indexOf("|") >= 0 || (editTrim !== t.id && idSet[editTrim])))}>
                {editing && editTrim && editTrim.indexOf("|") >= 0 ? (
                  <div style={{ fontSize: T.small, fontWeight: FW.semi, color: "var(--warn-text)", marginTop: 4 }}>A table id can’t contain “|”.</div>
                ) : editing && editTrim && editTrim !== t.id && idSet[editTrim] ? (
                  <div style={{ fontSize: T.small, fontWeight: FW.semi, color: "var(--warn-text)", marginTop: 4 }}>A table “{editTrim}” already exists.</div>
                ) : null}
              </Reveal>
              {/* v17.15.2: Reveal-wrapped — it opens under the × you just
                  pressed and closes under Cancel, both while you watch. */}
              <Reveal show={!!confirming}>
              {confirming ? (
                // v17.15.2: the last of the eight banned semantic triples. It is
                // a one-line section — the question IS the message — so it takes
                // AlertPanel's titled form with its confirm buttons inline, the
                // shape InlineAlert established for a modal fault.
                <AlertPanel role="warn" icon={AlertIcon} style={{ marginTop: 6 }}
                  title={orph > 0
                    ? orph + " upcoming booking" + (orph === 1 ? " uses “" : "s use “") + t.id + "”. Remove anyway?"
                    : "Remove table “" + t.id + "”?"}>
                <AlertRow first style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                    <button onClick={function () { setPendingRemove(null); }} className="mgt-hover-scale"
                      title={"Keep table " + t.id}
                      style={{ border: "1px solid var(--border-soft)", borderRadius: R.pill, padding: "4px 12px", fontSize: T.body, fontWeight: FW.bold, background: "var(--bg-stepper)", color: "var(--text-primary)", cursor: "pointer", boxShadow: "var(--shadow-btn)" }}>Cancel</button>
                    <button onClick={function () { removeTable(t.id); }} className="mgt-hover-scale"
                      title={"Remove table " + t.id + " from the layout" + (orph > 0 ? ", though upcoming bookings use it" : "")}
                      style={mkDangerBtn({ padding: "4px 12px", fontSize: T.body, minHeight: H.compact })}><TrashIcon size={IC.control} />{orph > 0 ? "Remove anyway" : "Remove"}</button>
                  </div>
                </AlertRow>
                </AlertPanel>
              ) : null}
              </Reveal>
            </div>
          );
        })}
        {/* Add a table */}
        {adding ? (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border-soft)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <input /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ value={newId} autoFocus placeholder="id" aria-label="New table id" title="The new table's name, such as 14; Enter adds it, Esc cancels" style={{ ...TXT_INP }}
              onChange={function (e) { setNewId(e.target.value); }}
              onKeyDown={function (e) { if (e.key === "Enter" && newIdValid) addTable(); if (e.key === "Escape") { setAdding(false); setNewId(""); } }} />
            <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>seats</span>
            <Stepper value={newCap} disableDec={newCap <= 1} disableInc={newCap >= 20} label="seats at the new table" description="the seats at the new table, one at a time"
              onDec={function () { setNewCap(Math.max(1, newCap - 1)); }} onInc={function () { setNewCap(Math.min(20, newCap + 1)); }} />
            {/* v18.2.0 phase 71: the same two-option segment as every table's row. */}
            <div role="group" aria-label="Zone of the new table" style={{ ...SEG_TRACK, flexShrink: 0 }}>
              {["indoor", "outdoor"].map(function (z) {
                const on = newZone === z;
                return (
                  <button key={z} onClick={function () { setNewZone(z); }} className="mgt-hover-scale"
                    aria-pressed={on}
                    aria-label={(z === "indoor" ? "Indoor" : "Outdoor") + " (new table)"}
                    title={"Put the new table in the " + z + " zone"}
                    style={{ ...segStyle(on), padding: "2px 12px", minHeight: H.chip }}>
                    {z === "indoor" ? "Indoor" : "Outdoor"}
                  </button>
                );
              })}
            </div>
            <div style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
              <button onClick={addTable} disabled={!newIdValid} className={newIdValid ? "mgt-hover-scale" : undefined}
                title="Add the new table to the layout"
                style={{ ...ACT_BTN, opacity: newIdValid ? 1 : 0.4, cursor: newIdValid ? "pointer" : "not-allowed" }}>Add</button>
              <button onClick={function () { setAdding(false); setNewId(""); }} className="mgt-hover-scale" title="Cancel" style={CANCEL_X}><CloseIcon size={IC.control} /></button>
            </div>
            {/* v17.15.2 /code-review: the ORIGINAL of the pair the rename row
                mirrors — and the first pass wrapped the mirror and left this.
                Same keystroke trigger, same ease. */}
            <Reveal show={!!(newIdTrim && (newIdTrim.indexOf("|") >= 0 || idSet[newIdTrim]))}>
              {newIdTrim && newIdTrim.indexOf("|") >= 0 ? (
                <div style={{ width: "100%", fontSize: T.small, fontWeight: FW.semi, color: "var(--warn-text)" }}>A table id can’t contain “|”.</div>
              ) : newIdTrim && idSet[newIdTrim] ? (
                <div style={{ width: "100%", fontSize: T.small, fontWeight: FW.semi, color: "var(--warn-text)" }}>A table “{newIdTrim}” already exists.</div>
              ) : null}
            </Reveal>
          </div>
        ) : (
          <div style={{ ...ADD_ROW, marginTop: 10 }}>
            <button onClick={function () { setAdding(true); }} className="mgt-hover-scale"
              title="Add a table to the layout"
              style={ADD_BTN}>+ Add table</button>
          </div>
        )}
      </Collapsible>
      <Collapsible
        title="Combos"
        subtitle="Joined tables for larger parties. Edit a combo's seat count; the optimiser uses these caps."
        summary={(autoCount + mega.length) + " combos"}
      >
        <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginBottom: 10 }}>
          Join-groups are adjacent tables that can be pushed together. Reorder or remove a table with the buttons on each chip; the seat counts below update automatically.
        </div>
        {joinGroups.map(function (group, gi) {
          const runs = contiguousRuns(group);
          const last = group.length - 1;
          return (
            <div key={gi} style={{ marginBottom: 12 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginBottom: 4 }}>
                {dragOrder("group-" + gi, group.length).map(function (idx) {
                  const id = group[idx];
                  const ln = "group-" + gi;
                  return (
                    <span key={id} {...itemProps(ln, id)} style={{ ...GCHIP, ...LIFT_EASE, ...(isLifted(ln, id) ? { ...liftStyle, borderRadius: R.pill } : null) }}>
                      {/* v17.15.6: three icon-only buttons PER CHIP, and a chip
                          per table in every group — the densest instance of this
                          defect in the app. The table id alone disambiguates and
                          no group id is needed: `sanitizeLayout` enforces
                          single-group membership, so a table appears in exactly
                          one group. */}
                      <button /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ onClick={function () { dragSnapshot("group-" + gi); moveInGroup(gi, idx, -1); }} disabled={idx === 0}
                        title={"Move " + id + " left in its joined group"} aria-label={"Move " + id + " left in its joined group"}
                        style={{ ...GCHIP_BTN, opacity: idx === 0 ? 0.3 : 1, cursor: idx === 0 ? "default" : "pointer" }}><ChevronLeftIcon size={IC.inline} /></button>
                      {chipGrip(ln, idx, group.length, id, "Move " + id + " in its joined group", "Drag " + id + " to another place in its joined group")}
                      <button /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ onClick={function () { dragSnapshot("group-" + gi); moveInGroup(gi, idx, 1); }} disabled={idx === last}
                        title={"Move " + id + " right in its joined group"} aria-label={"Move " + id + " right in its joined group"}
                        style={{ ...GCHIP_BTN, opacity: idx === last ? 0.3 : 1, cursor: idx === last ? "default" : "pointer" }}><ChevronRightIcon size={IC.inline} /></button>
                      <button /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ onClick={function () { removeFromGroup(gi, id); }} title={"Take " + id + " out of its joined group"}
                        aria-label={"Remove " + id + " from its joined group"}
                        style={{ ...GCHIP_BTN, color: "var(--danger-text)" }}><CloseIcon size={IC.inline} /></button>
                    </span>
                  );
                })}
                {/* v17.15.6: "this group" is exactly the word a name cannot use
                    — it points at context the control does not carry. The group
                    names itself by its members, which is also how it is labelled
                    on screen. */}
                <button onClick={function () { setPickFor(pickFor === gi ? null : gi); }} className="mgt-hover-scale"
                  title={"Add a table to the group " + group.join(" + ")} aria-label={"Add a table to the group " + group.join(" + ")}
                  disabled={!ungrouped.length}
                  style={{ ...GCHIP_BTN, width: H.chip, height: H.chip, fontSize: T.title, color: "var(--accent-text)", border: "1px solid var(--border-soft)", borderRadius: R.pill, background: "var(--bg-stepper)", boxShadow: "var(--shadow-btn)", opacity: ungrouped.length ? 1 : 0.3, cursor: ungrouped.length ? "pointer" : "not-allowed" }}>+</button>
                <button onClick={function () { removeGroup(gi); }} className="mgt-hover-scale" title={"Remove the group " + group.join(" + ") + " and the combos it makes"}
                  aria-label={"Remove the group " + group.join(" + ")}
                  style={{ ...X_BTN, marginLeft: "auto" }}><CloseIcon size={IC.control} /></button>
              </div>
              <Reveal show={pickFor === gi} inert={pickFor !== gi}>{pickFor === gi ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, padding: "2px 0 8px" }}>
                  {/* v17.15.6, and this is the WORST instance of the pattern in
                      the app — found by reading the computed names out of the
                      running page, which is the only thing that shows it.
                      There are THREE `PICK_CHIP` lists rendering the same table
                      ids as bare `<button>7</button>`: this one (add to THIS
                      group), the "Ungrouped" row below (start a NEW group), and
                      the priorities picker above (add to a prefer/avoid list).
                      The Ungrouped row is ALWAYS rendered, so opening either
                      picker puts two buttons named "7" on screen **that do
                      different things** — not merely ambiguous, actively
                      misleading, and reachable in one click. The visible id
                      LEADS (2.5.3) and the action follows. */}
                  {ungrouped.length ? ungrouped.map(function (id) {
                    return (
                      <button key={id} onClick={function () { addToGroup(gi, id); }}
                        aria-label={id + " — add to the group " + group.join(" + ")}
                        title={"Add table " + id + " to the group " + group.join(" + ")}
                        className="mgt-hover-scale" style={PICK_CHIP}>{id}</button>
                    );
                  }) : <span style={{ fontSize: T.small, color: "var(--text-faint)" }}>No ungrouped tables.</span>}
                </div>
              ) : null}</Reveal>
              {runs.map(function (run) {
                const key = comboKey(run);
                const sum = run.reduce(function (a, id) { return a + (capOf[id] || 0); }, 0);
                const overridden = comboCaps[key] != null;
                const cap = overridden ? comboCaps[key] : sum;
                return (
                  <div key={key} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "6px 0", borderTop: "1px solid var(--border-soft)" }}>
                    <span style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)" }}>{run.join(" + ")}</span>
                    {overridden && cap !== sum ? (
                      <span style={{ fontSize: T.small, fontWeight: FW.medium, color: "var(--text-muted)" }}>sum {sum}</span>
                    ) : null}
                    <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
                      <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>seats</span>
                      <Stepper value={cap} disableDec={cap <= 1} disableInc={cap >= 60} label={"seats at combo " + run.join(" + ")} description={"the seats at combo " + run.join(" + ") + ", one at a time"}
                        onDec={function () { setComboCap(key, cap - 1); }} onInc={function () { setComboCap(key, cap + 1); }} />
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
        <div style={{ paddingTop: 8, borderTop: "1px solid var(--border-soft)", marginBottom: 4 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)" }}>Ungrouped</span>
            {ungrouped.length ? (
              <span style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)" }}>tap to start a new group</span>
            ) : null}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
            {/* v17.15.6: the third `PICK_CHIP` list — see the group picker above.
                This row is always on screen, which is what makes the other two
                ambiguous the moment they open. "tap to start a new group" is
                said once in a sibling <span>; the name has to carry it, because
                a name is not read from the row's caption. */}
            {ungrouped.length ? ungrouped.map(function (id) {
              return (
                <button key={id} onClick={function () { newGroupFrom(id); }}
                  aria-label={id + " — start a new joined group"}
                  title={"Start a new joined group with table " + id}
                  className="mgt-hover-scale" style={PICK_CHIP}>{id}</button>
              );
            }) : <span style={{ fontSize: T.small, color: "var(--text-faint)" }}>none — every table is in a group</span>}
          </div>
        </div>
        <div style={{ marginTop: 8, paddingTop: 10, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)", marginBottom: 6 }}>
            Cross-group combos · {mega.length}
          </div>
          {mega.map(function (mc, i) {
            return (
              <div key={i} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "6px 0", borderTop: "1px solid var(--border-soft)" }}>
                <span style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)" }}>{mc.ids.join(" + ")}</span>
                <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>seats</span>
                  <Stepper value={mc.cap} disableDec={mc.cap <= 1} disableInc={mc.cap >= 60} label={"seats at combo " + mc.ids.join(" + ")} description={"the seats at combo " + mc.ids.join(" + ") + ", one at a time"}
                    onDec={function () { setMegaCap(i, mc.cap - 1); }} onInc={function () { setMegaCap(i, mc.cap + 1); }} />
                  {/* v17.15.6: the combo's members, which is what the row shows
                      and what the `Stepper` beside it already names itself by. */}
                  <button onClick={function () { removeMega(i); }} className="mgt-hover-scale" title={"Remove the cross-group combo " + mc.ids.join(" + ")}
                    aria-label={"Remove the cross-group combo " + mc.ids.join(" + ")}
                    style={X_BTN}><CloseIcon size={IC.control} /></button>
                </div>
              </div>
            );
          })}

          {/* Add a cross-group combo: pick ≥2 tables + a seat count. */}
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border-soft)" }}>
            <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)", marginBottom: 6, textAlign: "center" }}>
              Add a combo
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", marginBottom: 8 }}>
              {/* v17.15.6: the LAST bare-id list, and the only one that was
                  missing its STATE as well as its name. Selection here is
                  carried by an accent fill and nothing else, so without
                  `aria-pressed` a screen-reader user cannot tell which tables
                  they have picked — and picking tables IS the whole control.
                  `aria-pressed`, not `role="switch"`: the repo's rule is that a
                  switch is a state that STAYS (see the `Toggle` atom), while
                  these are selections inside a set being assembled. The
                  `Require` row further down already answers it this way. */}
              {tables.map(function (t) {
                const on = addIds.indexOf(t.id) >= 0;
                return (
                  <button key={t.id} onClick={function () { toggleAdd(t.id); }} className="mgt-hover-scale"
                    aria-pressed={on}
                    aria-label={t.id + " — include in the new combo"}
                    title={"Put table " + t.id + " in the new combo, or take it out"}
                    style={{
                      fontSize: T.body, fontWeight: FW.bold, borderRadius: R.pill, padding: "4px 10px", cursor: "pointer",
                      border: on ? "1px solid var(--accent)" : "1px solid var(--border-soft)",
                      background: on ? "var(--accent)" : "var(--bg-stepper)",
                      color: on ? "var(--text-on-accent)" : "var(--text-primary)",
                      boxShadow: "var(--shadow-btn)"
                    }}>
                    {t.id}
                  </button>
                );
              })}
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 18, flexWrap: "wrap" }}>
              <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>seats</span>
              <Stepper value={addCap} disableDec={addCap <= 1} disableInc={addCap >= 60} label="seats at the new combo" description="the seats at the new combo, one at a time"
                onDec={function () { setAddCap(Math.max(1, addCap - 1)); }} onInc={function () { setAddCap(Math.min(60, addCap + 1)); }} />
              <button onClick={addMega} disabled={!canAdd} className={canAdd ? "mgt-hover-scale" : undefined}
                title="Add a combo of the tables picked, across their groups"
                style={{
                  ...mkBtn({ padding: "6px 14px", minHeight: 32, background: "var(--accent)" }),
                  opacity: canAdd ? 1 : 0.4, cursor: canAdd ? "pointer" : "not-allowed"
                }}>
                Add combo
              </button>
            </div>
            <Reveal show={!!addDup || addIds.length === 1}>
              {addDup ? (
                <div style={{ fontSize: T.small, fontWeight: FW.semi, color: "var(--warn-text)", textAlign: "center", paddingTop: 6 }}>
                  That combo already exists.
                </div>
              ) : addIds.length === 1 ? (
                <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", textAlign: "center", paddingTop: 6 }}>
                  Pick at least 2 tables.
                </div>
              ) : null}
            </Reveal>
          </div>

        </div>
      </Collapsible>
      <Collapsible
        title="Table priorities"
        subtitle="Which tables the optimiser picks first, per party size. Shared across all devices."
        summary={priBands.length + (priBands.length === 1 ? " size rule · " : " size rules · ") + priRules.length + (priRules.length === 1 ? " combo rule" : " combo rules")}
      >
        <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginBottom: 6 }}>
          Rules are checked top to bottom — the first match wins. A party size with no rule gets the smallest free table (or best combo) that fits.
        </div>
        {/* v18.18.0 (Patryk, the Table priorities plan's Part B): the order inside
            one rule, which `findBest` follows. "Avoid last" would be wrong with the
            switch off, where an Avoid table comes BEFORE joined tables (measured),
            so the sentence says what is true either way. */}
        <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginBottom: 10 }}>
          Inside a rule: Prefer first, then joined tables or the other single tables, in the order the switch sets. Avoid tables are the last single tables tried.
        </div>

        {/* ── Party-size rules (bands) ── */}
        <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)" }}>Party-size rules · {priBands.length}</div>
        {dragOrder("bands", priBands.length).map(function (i) {
          const b = priBands[i];
          const key = bandKeys.keys[i];
          const zm = zoneMode(b);
          // v18.18.0: the switch cannot change this rule's tables (joinFirstMatters).
          const switchIdle = !joinFirstMatters(b, tables);
          return (
            <div key={key} {...itemProps("bands", key)} style={{ padding: "8px 0", borderTop: "1px solid var(--border-soft)", marginTop: 8, ...LIFT_EASE, ...(isLifted("bands", key) ? liftStyle : null) }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {gripEl("bands", i, priBands.length, key, bandName(b, i))}
                <span style={PAIR}>
                  <span style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-primary)" }}>Party of</span>
                  <Stepper value={b.min} disableDec={b.min <= 1} disableInc={b.min >= b.max} label={bandName(b, i) + ": smallest party size"} description={"the smallest party in size rule " + (i + 1) + ", one guest at a time"}
                    onDec={function () { setBand(i, { min: b.min - 1 }); }} onInc={function () { setBand(i, { min: b.min + 1 }); }} />
                </span>
                <span style={PAIR}>
                  <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>to</span>
                  <Stepper value={b.max} disableDec={b.max <= b.min} disableInc={b.max >= 30} label={bandName(b, i) + ": largest party size"} description={"the largest party in size rule " + (i + 1) + ", one guest at a time"}
                    onDec={function () { setBand(i, { max: b.max - 1 }); }} onInc={function () { setBand(i, { max: b.max + 1 }); }} />
                </span>
                <button onClick={function () { removeBand(i); }} className="mgt-hover-scale"
                  title={"Remove size rule " + (i + 1)} aria-label={"Remove " + bandName(b, i)}
                  style={{ ...X_BTN, marginLeft: "auto" }}><CloseIcon size={IC.control} /></button>
              </div>
              {chipRow("Prefer", b.prefer || [], true, "prefer", i, function (l) { setBand(i, { prefer: l }); }, bandName(b, i))}
              {chipRow("Avoid", b.avoid || [], false, "avoid", i, function (l) { setBand(i, { avoid: l }); }, bandName(b, i))}
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
                <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)", width: 52, flexShrink: 0 }}>Try first</span>
                {[["any", "Table order"], ["indoor", "Indoor"], ["outdoor", "Outdoor"]].map(function (opt) {
                  const on = zm === opt[0];
                  return (
                    <button key={opt[0]} onClick={function () { setZoneMode(i, opt[0]); }} className="mgt-hover-scale"
                      /* The VISIBLE label leads and the disambiguator follows —
                         v17.15.4's Label-in-Name rule. "Try first: Indoor" would
                         read better and would stop "click Indoor" working. */
                      aria-label={opt[1] + " (" + bandName(b, i) + ")"}
                      title={opt[0] === "any" ? "In size rule " + (i + 1) + ", try the other single tables in the tables list's order" : "In size rule " + (i + 1) + ", try the " + opt[0] + " single tables first"}
                      aria-pressed={on}
                      style={{ ...SEG_BTN, background: on ? "var(--accent)" : "var(--bg-stepper)", color: on ? "var(--text-on-accent)" : "var(--text-primary)", border: on ? "1px solid var(--accent)" : "1px solid var(--border-soft)" }}>
                      {opt[1]}
                    </button>
                  );
                })}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
                {/* v17.15.4: the SECOND repeating Toggle, and the one the
                    sweep nearly shipped with a static label — there is one
                    size band per rule and the app opens with three, so a
                    static name would announce three identical switches. It
                    takes the band's own heading, the "Party of N to M" line at
                    the top of this block. Found by reading the rendered names
                    out of the live page, not by reading this file: on the page
                    the repetition is one string printed three times, and in
                    the source it is one string inside a `.map`. */}
                {/* v18.18.0 (Patryk, Part B): "other" single tables, because Prefer
                    comes first whatever the switch says; the name still leads with
                    the band's (tests/a11y.test.js) and holds the words on screen. */}
                <Toggle label={bandName(b, i) + ": then try joined tables before other single tables"}
                  description={"In size rule " + (i + 1) + ", try joined tables before the single tables not in Prefer"}
                  on={!!b.combosFirst} onClick={function () { setBand(i, { combosFirst: !b.combosFirst }); }} />
                <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)" }}>Then try joined tables before other single tables</span>
              </div>
              {/* v18.18.0 (Patryk, Part B): said only where it is true, that no table
                  outside Prefer seats the rule's smallest party, so the switch changes
                  nothing (held to findBest by tests/booking-logic.test.js). It eases
                  in and out as Prefer or the sizes change. */}
              <Reveal show={switchIdle}>
                {switchIdle ? (
                  <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", paddingTop: 4, paddingLeft: 56 /* @canvas the switch's 48 and the row's gap of 8: the note starts under the switch's words */ }}>
                    No table outside Prefer seats {b.min}, so this changes nothing here.
                  </div>
                ) : null}
              </Reveal>
            </div>
          );
        })}
        <div style={ADD_ROW}>
          <button onClick={addBand} className="mgt-hover-scale"
            title="Add a rule for another range of party sizes"
            style={ADD_BTN}>+ Add size rule</button>
        </div>

        {/* ── Combo preferences ── */}
        <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)" }}>Combo preferences · {priRules.length}</div>
          <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
            Which combo the optimiser reaches for first, by party size. Higher priority wins; “avoid” combos are used only when nothing else fits.
          </div>
          {dragOrder("rules", priRules.length).map(function (i, pos) {
            const r = priRules[i];
            const key = ruleKeys.keys[i];
            const known = declared.some(function (d) { return d.key === r.key; });
            return (
              <div key={key} {...itemProps("rules", key)} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 0", borderTop: pos === 0 ? "1px solid transparent" : "1px solid var(--border-soft)", marginTop: 6, ...LIFT_EASE, ...(isLifted("rules", key) ? liftStyle : null) }}>
                {gripEl("rules", i, priRules.length, key, comboName(r, i))}
                <select /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ value={r.key} aria-label={"Combo for rule " + (i + 1)} title={"The joined tables combo rule " + (i + 1) + " is about"} onChange={function (e) { setRule(i, { key: e.target.value }); }} style={SEL_INP}>
                  {known ? null : <option value={r.key}>{String(r.key).split("|").join(" + ")}</option>}
                  {declared.map(function (d) { return <option key={d.key} value={d.key}>{d.label}</option>; })}
                </select>
                <span style={PAIR}>
                  <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>party</span>
                  <Stepper value={r.min} disableDec={r.min <= 1} disableInc={r.min >= r.max} label={comboName(r, i) + ": smallest party size"} description={"the smallest party combo rule " + (i + 1) + " applies to, one guest at a time"}
                    onDec={function () { setRule(i, { min: r.min - 1 }); }} onInc={function () { setRule(i, { min: r.min + 1 }); }} />
                </span>
                <span style={PAIR}>
                  <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>to</span>
                  <Stepper value={r.max} disableDec={r.max <= r.min} disableInc={r.max >= 30} label={comboName(r, i) + ": largest party size"} description={"the largest party combo rule " + (i + 1) + " applies to, one guest at a time"}
                    onDec={function () { setRule(i, { max: r.max - 1 }); }} onInc={function () { setRule(i, { max: r.max + 1 }); }} />
                </span>
                <button onClick={function () { setRule(i, { avoid: !r.avoid }); }} className="mgt-hover-scale"
                  title={r.avoid ? "Prefer combo rule " + (i + 1) + "'s tables again" : "Avoid combo rule " + (i + 1) + "'s tables, using them only as a last resort"}
                  aria-label={(r.avoid ? "Avoid" : "Prefer") + " (" + comboName(r, i) + ")"}
                  style={{ ...SEG_BTN, background: r.avoid ? "var(--danger-bg)" : "var(--bg-stepper)", color: r.avoid ? "var(--danger-text)" : "var(--text-primary)", border: r.avoid ? "1px solid var(--danger-border)" : "1px solid var(--border-soft)" }}>
                  {r.avoid ? "Avoid" : "Prefer"}
                </button>
                {r.avoid ? null : (
                  <span style={PAIR}>
                    <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>priority</span>
                    <Stepper value={r.weight} disableDec={r.weight <= 1} disableInc={r.weight >= 10} label={comboName(r, i) + ": priority"} description={"combo rule " + (i + 1) + "'s priority, one step at a time"}
                      onDec={function () { setRule(i, { weight: r.weight - 1 }); }} onInc={function () { setRule(i, { weight: r.weight + 1 }); }} />
                  </span>
                )}
                <button onClick={function () { removeRule(i); }} className="mgt-hover-scale"
                  title={"Remove combo rule " + (i + 1)} aria-label={"Remove " + comboName(r, i)}
                  style={{ ...X_BTN, marginLeft: "auto" }}><CloseIcon size={IC.control} /></button>
              </div>
            );
          })}
          <div style={ADD_ROW}>
            <button onClick={addRule} disabled={!declared.length} className={declared.length ? "mgt-hover-scale" : undefined}
              title="Add a preference for one combo and a range of party sizes"
              style={{ ...ADD_BTN, opacity: declared.length ? 1 : 0.4, cursor: declared.length ? "pointer" : "not-allowed" }}>+ Add combo rule</button>
          </div>
        </div>

        {/* ── Cross-zone combos ── */}
        <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)" }}>Cross-zone combos</div>
          <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
            “Anchors” are ranked tables the optimiser favours inside a combo that spans indoor + outdoor.
          </div>
          {chipRow("Anchors", priAnchors, true, "anchor", -1, function (l) { savePri({ anchors: l }); })}
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            <span style={{ fontSize: T.body, fontWeight: FW.medium, color: "var(--text-muted)", width: 52, flexShrink: 0 }}>Require</span>
            {tableIds.map(function (id) {
              const on = priMixed.indexOf(id) >= 0;
              // v17.15.6: v17.15.5 gave this row its `aria-pressed` and left the
              // NAME a bare id — so thirteen buttons here announce the same
              // words as the thirteen in "Add a combo" above, which is on
              // screen at the same time. State without identity is half a
              // control.
              return (
                <button key={id} onClick={function () { toggleMixed(id); }} className="mgt-hover-scale"
                  aria-pressed={on}
                  aria-label={id + " — require in cross-zone combos"}
                  title={"Let the app choose a cross-zone combo only with table " + id + " in it, or stop requiring it"}
                  style={{ ...PICK_CHIP, background: on ? "var(--accent)" : "var(--bg-stepper)", color: on ? "var(--text-on-accent)" : "var(--text-primary)", border: on ? "1px solid var(--accent)" : "1px solid var(--border-soft)" }}>
                  {id}
                </button>
              );
            })}
          </div>
          <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 4, paddingLeft: 58   /* @canvas */ }}>
            Cross-zone combos are only auto-assigned when they include all selected tables. None selected = any cross-zone combo.
          </div>
        </div>

        {/* ── Swap rules ── */}
        <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px solid var(--border-soft)" }}>
          <div style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)" }}>Swap rules · {priSwaps.length}</div>
          <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
            Free a table from a bigger party when a smaller overlapping party needs it (only applied when nobody loses a table).
          </div>
          {dragOrder("swaps", priSwaps.length).map(function (i, pos) {
            const r = priSwaps[i];
            const key = swapKeys.keys[i];
            return (
              <div key={key} {...itemProps("swaps", key)} style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 0", borderTop: pos === 0 ? "1px solid transparent" : "1px solid var(--border-soft)", marginTop: 6, ...LIFT_EASE, ...(isLifted("swaps", key) ? liftStyle : null) }}>
                {gripEl("swaps", i, priSwaps.length, key, swapName(r, i))}
                <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>Free</span>
                <select /* @no-lift dense chip/inline row — pre-existing, not reviewed for v18.0.0 */ value={r.table} aria-label={"Table to free, swap rule " + (i + 1)} title={"The table swap rule " + (i + 1) + " frees"} onChange={function (e) { setSwap(i, { table: e.target.value }); }} style={SEL_INP}>
                  {tableIds.indexOf(r.table) >= 0 ? null : <option value={r.table}>{r.table}</option>}
                  {tableIds.map(function (id) { return <option key={id} value={id}>{id}</option>; })}
                </select>
                <span style={PAIR}>
                  <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>from a party of</span>
                  <Stepper value={r.fromSize} disableDec={r.fromSize <= 1} disableInc={r.fromSize >= 30} label={swapName(r, i) + ": party size it is taken from"} description={"the party size swap rule " + (i + 1) + " takes table " + r.table + " from, one guest at a time"}
                    onDec={function () { setSwap(i, { fromSize: r.fromSize - 1 }); }} onInc={function () { setSwap(i, { fromSize: r.fromSize + 1 }); }} />
                </span>
                <span style={PAIR}>
                  <span style={{ fontSize: T.body, color: "var(--text-muted)", fontWeight: FW.medium }}>for a party of</span>
                  <Stepper value={r.toSize} disableDec={r.toSize <= 1} disableInc={r.toSize >= 30} label={swapName(r, i) + ": party size it is given to"} description={"the party size swap rule " + (i + 1) + " gives table " + r.table + " to, one guest at a time"}
                    onDec={function () { setSwap(i, { toSize: r.toSize - 1 }); }} onInc={function () { setSwap(i, { toSize: r.toSize + 1 }); }} />
                </span>
                <button onClick={function () { removeSwap(i); }} className="mgt-hover-scale"
                  title={"Remove swap rule " + (i + 1)} aria-label={"Remove " + swapName(r, i)}
                  style={{ ...X_BTN, marginLeft: "auto" }}><CloseIcon size={IC.control} /></button>
              </div>
            );
          })}
          <div style={ADD_ROW}>
            <button onClick={addSwap} className="mgt-hover-scale"
              title="Add a rule that frees a table from one party size for another"
              style={ADD_BTN}>+ Add swap rule</button>
          </div>
        </div>
      </Collapsible>
      {/* v18.6.1: the pick rules. They were four table ids written into the two
          pickers; here they are the layout's, and follow a rename. */}
      <Collapsible
        title="Tables picked together"
        subtitle="Two tables a host can pick together by hand only when other tables are picked too."
        summary={countLabel(pickActive, "rule", "rules")}
      >
        <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginBottom: 10 }}>
          In the table picker and the walk-in form, the two tables of a Pair can be chosen together only when every table under Needs is chosen as well. A set that is one of the Combos is always allowed.
        </div>
        {pickRules.map(function (r, i) {
          const ready = r.pair.length === 2 && r.need.length > 0;
          // A pair that IS a declared combo is always allowed (pickBlockedBy
          // lets a whole combo through), so its rule can never refuse anything.
          const moot = ready && declared.some(function (d) { return d.key === comboKey(r.pair); });
          return (
            <div key={i} style={{ padding: "8px 0", borderTop: i === 0 ? "none" : "1px solid var(--border-soft)" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: T.body, fontWeight: FW.bold, color: "var(--text-secondary)" }}>Rule {i + 1}</span>
                <button onClick={function () { removePickRule(i); }} className="mgt-hover-scale"
                  title={"Remove pick rule " + (i + 1)} aria-label={"Remove " + pickName(i)}
                  style={{ ...X_BTN, marginLeft: "auto" }}><CloseIcon size={IC.control} /></button>
              </div>
              {chipRow("Pair", r.pair, false, "pickPair", i, function (l) { setPickRule(i, { pair: l }); }, pickName(i), { max: 2, min: 1, exclude: r.need })}
              {chipRow("Needs", r.need, false, "pickNeed", i, function (l) { setPickRule(i, { need: l }); }, pickName(i), { exclude: r.pair })}
              {ready && !moot ? null : (
                <div style={{ fontSize: T.small, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 4, paddingLeft: 58   /* @canvas */ }}>
                  {moot
                    ? "This rule refuses nothing: " + r.pair.join(" + ") + " is one of the Combos, and a combo is always allowed."
                    : "Not in force yet: a rule needs two tables in its Pair and at least one under Needs."}
                </div>
              )}
            </div>
          );
        })}
        <div style={ADD_ROW}>
          <button onClick={addPickRule} className="mgt-hover-scale" disabled={tables.length < 3 || pickRules.length >= PICK_RULES_MAX}
            title="Add a pair of tables that may be picked together only with others"
            style={ADD_BTN}>+ Add rule</button>
        </div>
      </Collapsible>
      {/* v17.0.0: Floor plan — the Plan view's geometry (settings/layout.floorPlan).
          Drag tables/doors, draw walls, per-table shape/size/rotation/chairs. */}
      <Collapsible
        title="Floor plan"
        subtitle="Arrange tables, walls and doors to mirror the room — the Plan view draws this map."
        summary={Object.keys((layout.floorPlan && layout.floorPlan.tables) || {}).length + " placed"}
      >
        <FloorPlanEditor layout={layout} onSaveLayout={onSaveLayout} />
      </Collapsible>
      <Section style={{ marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18, flexWrap: "wrap" }}>
          <div style={{ textAlign: "left" }}>
            <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)" }}>Kitchen limit</div>
            <div style={{ fontSize: T.body, fontWeight: FW.regular, color: "var(--text-faint)", marginTop: 2 }}>
              Max simultaneous booking starts before a kitchen-load warning.
            </div>
          </div>
          {/* v18.18.0 (Patryk): keeps the right where the row wraps (DESIGN.md, "A control keeps its side"): at 375 it wrapped to the left. `Stepper` takes no style, so a box. */}
          <div style={{ marginLeft: "auto" }}><Stepper value={kitchenLimit} disableDec={kitchenLimit <= 1} disableInc={kitchenLimit >= 20} label="the kitchen limit" description="how many bookings may start together before the kitchen warning, one at a time"
            onDec={() => onSaveLayout({ ...layout, kitchenLimit: kitchenLimit - 1 })}
            onInc={() => onSaveLayout({ ...layout, kitchenLimit: kitchenLimit + 1 })} /></div>
        </div>
      </Section>
    </div>
  );
}
