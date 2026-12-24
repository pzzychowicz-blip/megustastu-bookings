// src/components/StatusNow.jsx
//
// v19.2.0 (Patryk) — "Status" and the status this booking has now, over the booking form's
// buttons that change it. The row offered every status but the chosen one, whose button had
// just folded away, so after the colour nothing said which it was.
//
// "Change to:" ends this line rather than starting the buttons' own: with it there, four
// buttons did not fit one line of the form, and the form below jumped as one left.
//
// Every status's badge stands in one cell, one of them seen, so a change cross-fades and
// nothing beside it moves. What is drawn is hidden from a screen reader, which hears the
// always-mounted line instead: the button that was pressed has gone from under its focus.

import { SBadge } from "./atoms";
import { FW, M, SP, T } from "../lib/constants";

export function StatusNow({ status, all }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: SP.base, marginBottom: SP.mid }}>
      <span aria-hidden="true" style={{ fontSize: T.body, color: "var(--text-secondary)", fontWeight: FW.medium }}>Status</span>
      <span aria-hidden="true" style={{ display: "inline-grid", justifyItems: "start" }}>
        {all.map(function (s) {
          return <span key={s} style={{ gridArea: "1 / 1", display: "inline-flex", opacity: s === status ? 1 : 0, transition: "opacity " + M.move }}><SBadge status={s} /></span>;
        })}
      </span>
      <span aria-hidden="true" style={{ fontSize: T.body, color: "var(--text-secondary)", fontWeight: FW.medium }}>Change to:</span>
      <span role="status" className="mgt-sr-only">{"Status: " + status}</span>
    </div>
  );
}
