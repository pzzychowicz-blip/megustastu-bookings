// src/components/BothChangedModal.jsx
//
// v19.3.0 (#2, Patryk) — "You and Ana both changed the number of guests", asked when
// Save meets a field another device has changed since this form showed it. Until now
// Save wrote this form's value over it and nobody was told.
//
// ONE answer for everything listed, picked from two drawn versions: the usual case is
// one field and somebody standing at a table, and one tap ends it. A mix is Back, and
// the form. **Neither answer is the safe one**, so neither is Escape's, the backdrop's
// or Enter's: those three go back to the form, or do nothing.
//
// It shows a SNAPSHOT (`clashAsk`, lib/merge-copy.js), and App asks again before it acts:
// a third change that lands while this is up replaces what is listed, and the answer is
// given to what was read. `AutoHeight` is for that change of rows.
import { BTN, FW, R, S, SP, T } from "../lib/constants";
import { AutoHeight, Overlay, mkBtn, mkSolidBtn } from "./atoms";
import { keyHint } from "../lib/shortcuts";

const HEAD = { fontSize: T.small, fontWeight: FW.semi, letterSpacing: "0.01em", color: "var(--text-secondary)", textAlign: "left", padding: SP.tight + "px 0" };
const CELL = { borderTop: "1px solid var(--border-soft)", padding: SP.mid + "px 0", textAlign: "left", verticalAlign: "baseline" };
const VALUE = { ...CELL, width: "50%", paddingLeft: SP.pane, fontSize: T.title, fontWeight: FW.semi, color: S.text, whiteSpace: "pre-wrap", overflowWrap: "anywhere" };

export function BothChangedModal({ ask, onBack, onTheirs, onMine }) {
  if (!ask) return null;
  const footer = (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
      <button
        type="button"
        className="mgt-hover-scale mgt-press"
        style={mkBtn({ minHeight: 44, padding: "10px 18px", background: BTN.quiet })}
        onClick={onBack}
        title={"Go back to the form without saving" + keyHint("close")}
      >Back</button>
      <button
        type="button"
        className="mgt-hover-scale mgt-press"
        style={mkSolidBtn(S.accent, { minHeight: 44, padding: "10px 18px" })}
        onClick={onTheirs}
        title="Save your other changes, and leave these as the other device set them"
      >Keep theirs</button>
      <button
        type="button"
        className="mgt-hover-scale mgt-press"
        style={mkSolidBtn(S.accent, { minHeight: 44, padding: "10px 18px" })}
        onClick={onMine}
        title="Save all your changes, these over what the other device set"
      >Save mine</button>
    </div>
  );
  return (
    <Overlay onClose={onBack} footer={footer}>
      <AutoHeight>
        <h2 style={{ fontSize: T.title, fontWeight: FW.bold, margin: 0, marginBottom: 8, color: S.text }}>
          Changed on another device too
        </h2>
        <div style={{ fontSize: T.lead, color: S.text, marginBottom: 12 }}>{ask.sentence}</div>
        <div style={{ background: "var(--bg-soft)", border: "1px solid var(--border-soft)", borderRadius: R.card, padding: "10px 14px", marginBottom: 12 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <td />
                <th scope="col" style={{ ...HEAD, paddingLeft: SP.pane }}>Mine</th>
                <th scope="col" style={{ ...HEAD, paddingLeft: SP.pane }}>{ask.theirs}</th>
              </tr>
            </thead>
            <tbody>
              {ask.rows.map(function (r) {
                return (
                  <tr key={r.key}>
                    <th scope="row" style={{ ...CELL, fontSize: T.body, fontWeight: FW.medium, color: "var(--text-secondary)" }}>{r.label}</th>
                    <td style={VALUE}>{r.mine}</td>
                    <td style={VALUE}>{r.theirs}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: T.small, color: S.muted }}>Everything else you changed is saved either way.</div>
      </AutoHeight>
    </Overlay>
  );
}
