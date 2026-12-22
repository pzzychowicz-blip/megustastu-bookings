// src/components/TablesPreview.jsx
//
// v18.14.0 (correction 29, Patryk): the booking form's Tables row, between its
// label and its Clear. The scan's answer is null for the length of a check
// (`useDeferredCompute`, "never show a stale answer"), so on every change of the
// time or the party the badges and "(auto)" blinked out for about 50ms and "was:"
// blinked in. The answer still leaves at once: it goes to opacity 0 in that frame.
// Its room stays, so nothing beside it moves and a phone's wrapped row keeps its
// line, and the next answer fades in where it stood. "was:" waits for the answer
// too, in `useLineBand`'s idiom: it stays as it was for the check, because a change
// of guests that keeps the same tables would otherwise open it and close it again.
//
// Direct children of the row, not a group: a phone wraps these one by one, and a
// `Reveal` around them would wrap them at every width of its ease. So when the
// answer changes size, "was:" beside it moves in that frame.
//
// v19.1.0 (commit 19, Patryk): "Checking…" stands where the answer will. It was a row
// of the form's own under this one, which opened and folded on every check and moved
// everything below it. It waits out `--t-tap`, so a quick check says nothing, and lies
// over the room the last answer keeps, taking none itself.
//
//   tables   what to show: the booking's, a pick or the scan's answer; null when
//            there is none yet
//   auto     they are the scan's, so they read "(auto)"
//   was      the sentence after them, or null
//   pending  a check is under way
//   cue      say so here; false while the footer's line is saying it

import { useState } from "react";
import { S, T, M, SP } from "../lib/constants";
import { BusyMark, RowSlot, TBadge } from "./atoms";

const ITALIC = { fontSize: T.small, color: S.muted, fontStyle: "italic" };

export function TablesPreview({ tables, auto, was, pending, cue = true }) {
  const [held, setHeld] = useState(tables);
  if (tables && (!held || tables.join() !== held.join())) setHeld(tables);
  const [heldWas, setHeldWas] = useState(was);
  if (!pending && heldWas !== was) setHeldWas(was);
  const waiting = pending && !tables;
  const shown = tables || (waiting ? held : null);
  const wasShown = pending ? heldWas : was;
  const fade = { opacity: waiting ? 0 : 1, transition: waiting ? "none" : "opacity " + M.move };
  const said = waiting && cue;
  // Over the kept room, or in the row when there is none to lie over.
  const over = !!held && { position: "absolute", left: 0, top: "50%", transform: "translateY(-50%)" };
  return (
    <>
      <span aria-hidden="true" style={{ position: "relative", alignSelf: "stretch", width: over || !said ? 0 : undefined, marginRight: over || !said ? -SP.base : 0, display: "inline-flex", alignItems: "center", pointerEvents: "none" }}>
        <span style={{ ...ITALIC, ...over, whiteSpace: "nowrap", opacity: said ? 1 : 0, transition: said ? "opacity " + M.move + " var(--t-tap)" : "opacity " + M.tap }}>{over || said ? <><BusyMark on={said} />Checking…</> : null}</span>
      </span>
      {(shown || []).map((id) => (
        <span key={id} className="mgt-appear" style={{ ...fade, display: "inline-flex" }}><TBadge id={id} /></span>
      ))}
      {shown && auto ? <span className="mgt-appear" style={{ ...ITALIC, ...fade }}>(auto)</span> : null}
      <RowSlot show={!!wasShown} gap={8}>
        {wasShown ? <span style={ITALIC}>{wasShown}</span> : null}
      </RowSlot>
    </>
  );
}
