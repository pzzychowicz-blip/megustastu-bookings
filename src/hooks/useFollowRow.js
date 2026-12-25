// src/hooks/useFollowRow.js
//
// ── v19.3.0 (#2): an open form kept in step with the row it edits ───────────
// The booking form and the reminder editor call this once per render with the stored
// row as it is now. When another device has changed it, what this person has not
// touched follows at once (`followRow`, lib/draft-merge.js, which holds every rule),
// so what the form shows is what Save writes.
//
// The states are the caller's and are adjusted DURING the render that brings the row
// (React's own pattern for state that follows a prop), not in an effect: an effect
// would paint the old value once, and leave a press in that frame a draft older than
// the bookings it is saved against.
//
//   spec      what the form is made of (BOOKING_MERGE, REMINDER_MERGE)
//   follow    `startFollow(row)`, set where the form opens; null for a new record,
//             and nothing is followed
//   row       the stored row now, or null while there is none to follow (deleted
//             elsewhere, or a guest's data removed: Save refuses those by name)
import { followRow } from "../lib/draft-merge";

export function useFollowRow({ spec, follow, setFollow, row, draft, setDraft, baseline, setBaseline, ctx }) {
  if (!follow || !row || row === follow.seen) return;
  const next = followRow(spec, follow, draft, baseline, row, ctx);
  if (!next) return;
  setFollow(next.follow);
  if (next.draft !== draft) setDraft(next.draft);
  if (next.baseline !== baseline) setBaseline(next.baseline);
}
