// src/components/ChangedLine.jsx
//
// v19.3.0 (#2, Patryk) — the line over an open form's buttons that says what another
// device has changed on the record being edited: "Ana changed this booking at 13:42:
// guests 6 → 5". The fields it names have already followed, so it explains values that
// moved with nobody touching them. In the FOOTER because that is the one part of the
// form always on screen, and because the next thing read is Save.
//
// `line` is `changedLine`'s answer (lib/merge-copy.js); `gone` a sentence for a record
// that can no longer be saved, which is drawn as a refusal because Save will be one.
// The `role="status"` region is mounted before the first change, or it says nothing.
import { FW, IC, S, SP, T } from "../lib/constants";
import { InlineAlert, Reveal } from "./atoms";
import { HistoryIcon } from "./Icons";

export function ChangedLine({ line, gone }) {
  return (
    <div role="status">
      <Reveal show={!!(gone || line)}>
        {gone ? <InlineAlert style={{ marginBottom: SP.mid }}>{gone}</InlineAlert> : line ? (
          <div style={{ display: "flex", gap: SP.base, paddingBottom: SP.mid, fontSize: T.body, color: "var(--text-secondary)" }}>
            <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0, paddingTop: SP.hair }}><HistoryIcon size={IC.control} /></span>
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {line.lead ? <strong style={{ color: S.text, fontWeight: FW.bold }}>{line.lead}</strong> : null}
              {/* Each its own box, with the dot that follows it, so the line breaks between
                  two of them and never between "14:00" and "→ 14:15". */}
              {line.items.map(function (t, i) { return <span key={t}>{" "}<span style={{ display: "inline-block" }}>{t + (i < line.items.length - 1 ? "\u00a0·" : "")}</span></span>; })}
              {line.also ? <span style={{ display: "block" }}>{line.also}</span> : null}
            </span>
          </div>
        ) : null}
      </Reveal>
    </div>
  );
}
