// src/components/whatsapp/TemplatesEditor.jsx
// Modal for editing the quick-reply templates (EN/ES label + text). Edits are
// staged locally; "Save all" commits the list back up to Firebase. Uses the
// shared Overlay (with the v14.4.1 pinned-footer slot) so the primary actions
// stay reachable on tall lists.

import { useState } from "react";
import { Overlay, ModalTitle, Fld, mkInp, mkArea, mkBtn, mkDangerBtn, AutoHeight } from "../atoms";
import { FoldRows } from "../FoldRows";
import { S, BTN, R, T, FW, IC } from "../../lib/constants";
import { useLargeText } from "../../lib/large-text";
import { keyHint } from "../../lib/shortcuts";
import { markArmed, armSettled } from "../../lib/arm-guard";
import { TrashIcon } from "../Icons";

// v18.14.0 (correction 26, Patryk): the buttons' ARMED width, DESIGN.md's rule for a row
// whose buttons sit beside its text: "Confirm — delete" at T.small with its mark, 137.9
// measured and rounded up. Arming used to take 60px out of the text, so the row rewrapped
// under the finger and the button could leave it.
const ARMED_W = 138;
// v18.14.0 (correction 36): the two share a column, and a column stretches its items, so
// arming Delete stretched Edit 60px to the left in one frame. Each now takes its own width
// from the right edge, and both start at Delete's resting width, 78.1 rounded up, so they
// still match at rest.
const REST_W = 79;
// v19.3.0 (#10): the two at Larger text, 155.3 and 84.7 rounded up.
const ARMED_W_LARGE = 156, REST_W_LARGE = 85;

export function TemplatesEditor({ templates, onSave, onClose }) {
  const [list, setList] = useState(() => templates.slice().map((t) => Object.assign({}, t)));
  const [editing, setEditing] = useState(null); // template id, or "__new__"
  const [form, setForm] = useState({ key: "", labelEn: "", labelEs: "", textEn: "", textEs: "" });
  // v18.2.0 (the design critique, S6): whose Delete is armed. It removed the
  // row on ONE tap, from a solid red button on every row; it now asks first,
  // and any other action here disarms it.
  const [armedId, setArmedId] = useState(null);
  const large = useLargeText();
  const restW = large ? REST_W_LARGE : REST_W;

  function openEdit(t) { setArmedId(null); setEditing(t.id); setForm({ key: t.key, labelEn: t.labelEn, labelEs: t.labelEs, textEn: t.textEn, textEs: t.textEs }); }
  function openNew() { setArmedId(null); setEditing("__new__"); setForm({ key: "", labelEn: "", labelEs: "", textEn: "", textEs: "" }); }
  function saveEdit() {
    const f = form;
    if (!f.labelEn.trim() && !f.labelEs.trim()) return;
    if (!f.textEn.trim() && !f.textEs.trim()) return;
    if (editing === "__new__") {
      const newT = { id: "t" + Date.now().toString(36), key: f.key || "custom", labelEn: f.labelEn || f.labelEs, labelEs: f.labelEs || f.labelEn, textEn: f.textEn || f.textEs, textEs: f.textEs || f.textEn };
      setList(list.concat([newT]));
    } else {
      setList(list.map((t) => (t.id === editing ? Object.assign({}, t, { key: f.key, labelEn: f.labelEn, labelEs: f.labelEs, textEn: f.textEn, textEs: f.textEs }) : t)));
    }
    setEditing(null);
  }
  function removeT(id) { setList(list.filter((t) => t.id !== id)); }

  const rows = <FoldRows items={list} idOf={(t) => t.id}>{(t) => {
    const armed = armedId === t.id;
    const name = t.labelEn + " / " + t.labelEs;
    return (
    <div style={{ padding: "10px 12px", borderRadius: R.card, background: "var(--wa-row-bg)", border: "1px solid var(--wa-bubble-in-border)", marginBottom: 8 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: T.body, fontWeight: FW.semi, color: "var(--text-primary)", marginBottom: 2 }}>{t.labelEn + " / " + t.labelEs}</div>
          <div style={{ fontSize: T.body, color: "var(--text-muted)", marginBottom: 2 }}>{"EN: " + t.textEn}</div>
          <div style={{ fontSize: T.body, color: "var(--text-muted)" }}>{"ES: " + t.textEs}</div>
        </div>
        <div style={{ minWidth: large ? ARMED_W_LARGE : ARMED_W, display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
          {/* v18.2.0: each names its template, the visible word leading,
              for the reason the reminder rows' do (tests/a11y.test.js). */}
          <button className="mgt-hover-scale" aria-label={"Edit (" + name + ")"} title={"Change the template " + name} style={mkBtn({ fontSize: T.small, minHeight: 36, minWidth: restW, padding: "6px 12px", background: BTN.quiet })} onClick={() => openEdit(t)}>Edit</button>
          <button className="mgt-hover-scale"
            aria-label={(armed ? "Confirm — delete (" : "Delete (") + name + ")"}
            title={armed ? "Delete the template " + name + " from the list" : "Delete the template " + name + " (asks for a second tap)"}
            style={mkDangerBtn({ fontSize: T.small, minHeight: 36, minWidth: restW, padding: "6px 12px", gap: 4 })}
            onClick={() => {
              if (armed) { if (!armSettled()) return; setArmedId(null); removeT(t.id); }
              else { markArmed(); setArmedId(t.id); }
            }}
          ><TrashIcon size={IC.inline} />{armed ? "Confirm — delete" : "Delete"}</button>
        </div>
        </div>
      </div>
    </div>
    );
  }}</FoldRows>;

  const editFooter = (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      <button className="mgt-hover-scale" title="Back to the list without keeping this edit" style={mkBtn({ minHeight: 44, padding: "10px 18px", background: BTN.quiet })} onClick={() => setEditing(null)}>Cancel</button>
      <button onClick={saveEdit} title="Keep this template in the list; Save all stores it" className="mgt-hover-scale" style={mkBtn({ minHeight: 44, padding: "10px 18px", background: S.accent })}>Save template</button>
    </div>
  );
  const listFooter = (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      <button className="mgt-hover-scale" title={"Close the templates without saving the changes" + keyHint("close")} style={mkBtn({ minHeight: 44, padding: "10px 18px", background: BTN.quiet })} onClick={onClose}>Close</button>
      <button onClick={() => onSave(list)} title="Save every template and close" className="mgt-hover-scale" style={mkBtn({ minHeight: 44, padding: "10px 18px", background: S.accent })}>Save all</button>
    </div>
  );

  return (
    <Overlay onClose={onClose} footer={editing ? editFooter : listFooter}
      // Neutral: a CONFIGURE surface wears one (ModalTitle's colour rule).
      header={<ModalTitle background="var(--app-btn-grey-strong)">Quick-reply templates</ModalTitle>}>
      <div style={{ fontSize: T.body, color: "var(--text-muted)", marginBottom: 14 }}>Used as one-tap chips in the reply composer.</div>
      {/* `watch` (v17.9.1): this body is REPLACED, not grown — the list swaps
          for the edit form and back. AutoHeight's ResizeObserver is one frame
          late by design, so on a whole-content swap the new content paints
          unclipped for that frame. Keying on the editing identity re-measures
          synchronously, pre-paint. Exactly Settings' `watch={tab}` case. */}
      <AutoHeight watch={editing === null ? "list" : "edit"}>
      {/* v18.14.0 (correction 32, Patryk): the swap fades in, as a Settings tab's body does. */}
      {editing ? (
        <div key="edit" className="mgt-fade-in" style={{ padding: "14px", borderRadius: R.card, background: "var(--wa-row-active-bg)", border: "1px solid var(--wa-row-active-border)" }}>
          <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: "var(--text-primary)", marginBottom: 10 }}>{editing === "__new__" ? "New template" : "Edit template"}</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
            <Fld label="Label (EN)">{(id) => <input id={id} className="mgt-hover-scale" title="The chip's name in English" value={form.labelEn} onChange={(e) => setForm(Object.assign({}, form, { labelEn: e.target.value }))} style={mkInp()} placeholder="Confirm" />}</Fld>
            <Fld label="Label (ES)">{(id) => <input id={id} className="mgt-hover-scale" title="The chip's name in Spanish" value={form.labelEs} onChange={(e) => setForm(Object.assign({}, form, { labelEs: e.target.value }))} style={mkInp()} placeholder="Confirmar" />}</Fld>
            <Fld label="Text (EN)" style={{ gridColumn: "1 / -1" }}>{(id) => <textarea id={id} className="mgt-hover-scale" title="The English message the chip puts into a reply" value={form.textEn} onChange={(e) => setForm(Object.assign({}, form, { textEn: e.target.value }))} rows={2} style={mkArea()} placeholder="Your booking is confirmed..." />}</Fld>
            <Fld label="Text (ES)" style={{ gridColumn: "1 / -1" }}>{(id) => <textarea id={id} className="mgt-hover-scale" title="The Spanish message the chip puts into a reply" value={form.textEs} onChange={(e) => setForm(Object.assign({}, form, { textEs: e.target.value }))} rows={2} style={mkArea()} placeholder="Su reserva está confirmada..." />}</Fld>
          </div>
        </div>
      ) : (
        <div key="list" className="mgt-fade-in">
          {rows}
          <button onClick={openNew} title="Write a new quick-reply template" className="mgt-hover-scale mgt-press" style={mkBtn({ minHeight: 40, padding: "8px 14px", background: S.accent })}>+ Add template</button>
        </div>
      )}
      </AutoHeight>
    </Overlay>
  );
}
