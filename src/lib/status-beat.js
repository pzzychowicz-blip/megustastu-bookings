// src/lib/status-beat.js
//
// v19.2.0 (Patryk) — "colour first, then move". When a status changes, its colour answers
// at once and what follows from it (a List card's new place, a Timeline block's new
// length) waits STATUS_BEAT. This is the pure half: which bookings are still drawn as
// they were. `useStatusBeat` keeps the clock.

import { M } from "./constants";

// About a third of the whole wash, by when the colour's front is past the middle.
export const STATUS_BEAT = Math.round(M.dur.wash * 0.36);

// "Nobody is held" as ONE identity, so an idle view is never handed a new Map.
export const NOT_HELD = new Map();

const moved = (a, b) => a.time !== b.time || a.duration !== b.duration
  || (a.tables || []).join("\u001f") !== (b.tables || []).join("\u001f");

// held: Map(id → the booking as it was before the change), from one list to the next.
//
// A change with no status in it holds nobody new, and leaves a hold that is running as it
// is (the SAME Map, so its clock does not start again). One with a status in it holds
// every booking whose status changed, and every one it moved with it, or a party the
// optimiser re-seated would set off before the colour. A booking held already keeps its
// FIRST version, which is what is on the screen. One that has gone is let go.
export function heldAfter(held, before, after) {
  const was = new Map(before.map((b) => [b.id, b]));
  const changed = after.some((b) => was.has(b.id) && was.get(b.id).status !== b.status);
  const now = new Set(after.map((b) => b.id));
  const gone = Array.from(held.keys()).some((id) => !now.has(id));
  if (!changed && !gone) return held;
  const next = new Map();
  held.forEach((b, id) => { if (now.has(id)) next.set(id, b); });
  if (changed) {
    after.forEach((b) => {
      const p = was.get(b.id);
      if (p && !next.has(b.id) && (p.status !== b.status || moved(p, b))) next.set(b.id, p);
    });
  }
  return next.size ? next : NOT_HELD;
}

// The list as it is drawn: each held booking in its old shape. The SAME list when nobody is.
export function drawnList(list, held) {
  return held.size ? list.map((b) => held.get(b.id) || b) : list;
}
