// ── useUndoPill ──────────────────────────────────────────────────────────────
// The app's one Undo pill: what it offers and for how long (v19.3.0; a state and
// a timer in App from v17.4.0). App says WHAT is offered (`armUndo`) and what
// taking it does (`undoLastAction`).
//
// Its seconds are seconds on the screen (Patryk, 2026-12-24), as Settings ("how
// long Undo stays on screen") and the delete question ("You can undo this for 10
// seconds") say. `covered` is whether a message stands in its place
// (`coversUndo`, lib/message-time.js), and the count waits until that has gone:
// a refused drop had left the move before it 4.8 of its 10 seconds.
//
//   showUndo(info, ms)      puts one up, in place of any before → the pill
//   noteUndo(pill, clause)  adds a clause to one that is up, for what is learned
//                           when its write lands (v18.16.0: the guest's reply was
//                           drafted) → whether it was said, so that the caller can
//                           say it some other way: a pill that has gone or been
//                           replaced takes nothing
//   dropUndo()              takes it down
//   withdrawUndo(pill)      takes that one down and no other: what it offers to take back never
//                           went in (v19.3.1), and the strip has just said so
import { useEffect, useRef, useState } from "react";
import { countdown } from "../lib/message-time";

export function useUndoPill(covered) {
  const [undoInfo, setUndoInfo] = useState(null);
  // The count of the pill on the screen, which is also how one is told from the next.
  const pillRef = useRef(null);

  // `undoInfo` as well: a pill can come up under a message that is already there.
  useEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    if (covered) pill.hold(); else pill.run();
  }, [covered, undoInfo]);

  function dropUndo() {
    if (pillRef.current) pillRef.current.stop();
    pillRef.current = null;
    setUndoInfo(null);
  }
  function showUndo(info, ms) {
    if (pillRef.current) pillRef.current.stop();
    pillRef.current = countdown(ms, dropUndo);
    setUndoInfo(info);
    return pillRef.current;
  }
  function noteUndo(pill, clause) {
    if (!pill || pillRef.current !== pill) return false;
    setUndoInfo((u) => (u ? Object.assign({}, u, u.label ? { label: u.label + " · " + clause } : { note: u.note ? u.note + " · " + clause : clause }) : u));
    return true;
  }
  function withdrawUndo(pill) { if (pill && pillRef.current === pill) dropUndo(); }
  return { undoInfo, showUndo, noteUndo, dropUndo, withdrawUndo };
}
