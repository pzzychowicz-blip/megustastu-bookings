// src/components/blockFlags.jsx
//
// v18.4.0 — the flags a booking's block carries, as ONE list. It was a
// module-private function in TimelineView.jsx (v18.2.0 phase 22), read by the
// block that draws them and by `chipRoomFor`, which counts them. The printed
// timeline (TimelineSheet.jsx) draws the same flags, so the list moved here
// rather than gaining a second copy: a flag added to one grid and not the
// other is the defect phase 22 removed between the block and its chip.
//
// Rail order, left to right. `keep` is the DROP priority (1 is dropped last)
// that `visibleRail` (lib/block-layout.js) reads; `tests/block-layout.test.js`
// holds its fixture to this function.
//
// v18.4.6: `legend` is what the flag MEANS, in the few words a printed key has
// room for. On screen a flag explains itself on hover (`title`, which carries
// the booking's own figures); paper has no hover, so the printed timeline's
// key lists each flag it drew (TimelineSheet.jsx). It is on the entry, not in
// a table beside the sheet, so a flag added here cannot print unexplained.
// The zone slot has three meanings and so three legends.
//
// A .jsx file with a plain function export and no component: the entries carry
// JSX icons, and TimelineView may not export a non-component beside its own
// (react-refresh/only-export-components).

import { IC } from "../lib/constants";
import { isLocked, countLabel, offZone, offZoneLabel } from "../lib/booking-logic";
import { identityKey } from "../lib/customers";
import { money } from "../lib/vouchers";
import { chipRoom } from "../lib/timeline-look";
import { StarIcon, LockIcon, NoShowIcon, DepositIcon, OverlapIcon, IndoorIcon, OutdoorIcon, AlertIcon, ClashIcon, NoteCornerIcon } from "./Icons";

// v18.14.0 (correction 23): the slots a block keeps for them, so a flag eases in and
// out rather than snapping. The same order as the list below, and
// tests/block-layout.test.js fails when the two differ, because a key missing here
// would be a flag that is counted and never drawn.
export const RAIL_KEYS = ["dep", "zone", "pref", "lock", "ns", "over"];

export function railFlagsOf(b, noShows, warn, currency) {
  const depositAmt = Number(b.deposit) || 0;
  const zone = b.preference === "indoor" || b.preference === "outdoor" ? b.preference : null;
  const hasPrefT = b.preferredTables && b.preferredTables.length > 0;
  return [
    depositAmt > 0
      ? { k: "dep", keep: 2, legend: "Deposit taken", title: "Deposit " + money(depositAmt, currency), icon: <DepositIcon size={IC.control} /> } : null,
    // v18.3.1: seated outside the zone it asked for (a preference is a wish
    // now), the zone mark gives way to the alert mark, in the same slot, at the
    // same size, in the same BlockFlag (Patryk: a flag like the others). Warning
    // ink cannot sit on the block's status fill, so the mark says it instead.
    zone
      ? { k: "zone", keep: 3, legend: offZone(b) ? "Not seated in the zone asked for" : (zone === "indoor" ? "Prefers indoor" : "Prefers outdoor"), title: offZone(b) ? offZoneLabel(b) : (zone === "indoor" ? "Prefers indoor" : "Prefers outdoor"),
          icon: offZone(b) ? <AlertIcon size={IC.control} /> : zone === "indoor" ? <IndoorIcon size={IC.control} /> : <OutdoorIcon size={IC.control} /> } : null,
    hasPrefT
      ? { k: "pref", keep: 6, legend: "Asked for particular tables", title: "Preferred tables: " + b.preferredTables.join(", "), icon: <StarIcon size={IC.control} /> } : null,
    isLocked(b)
      ? { k: "lock", keep: 5, legend: "Locked to its tables", title: "Locked to these tables — the optimiser will not move it", icon: <LockIcon size={IC.control} /> } : null,
    noShows >= 2
      ? { k: "ns", keep: 4, legend: "2 or more past no-shows", title: countLabel(noShows, "past no-show", "past no-shows") + " on this number", icon: <NoShowIcon size={IC.control} /> } : null,
    warn && warn.overdue
      ? { k: "over", keep: 1, legend: "Overstaying", title: "Overstaying — " + warn.next + " needs this table at " + warn.nextTime, icon: <OverlapIcon size={IC.control} /> } : null
  ].filter(Boolean);
}

// v17.9.1: the rail's flags as DATA, so "how many fit" and "which ones
// survive" are two questions with two separate answers.
//
// TWO ORDERS, ONE LIST. The ARRAY order is the RAIL order (left to right on the
// block). `keep` is the DROP priority (lowest survives longest); see
// block-layout.js. They are one literal on purpose: held apart, they drift.
//
// v18.2.0 phase 22 — built HERE, once, for both readers. TimelineBlock draws
// these and `chipRoomFor` counts them, and the count was a second hand-kept
// list of the same five conditions: a flag added to the rail and not to it
// would let the day's start-time chips claim room a block does not have. The
// same phase added a flag, which is when that would have happened.
//
// Also phase 22, Patryk: deposit and the NEW indoor/outdoor preference should
// be visible on booking blocks. At 1× on a 1280px tablet a 90-minute block is
// 126px and its fixed parts take 114, so no flag fits there at all; he chose
// to make these two the LAST flags to drop — only the size ring and the
// overstaying mark outlast them — over squeezing the name for them or moving
// them off the rail. So the ladder is no longer "informational first, then the
// exception states": deposit and the preference now outrank locked and repeat
// no-show, which still outrank the preferred-tables star. Overstaying stays on
// top — a party sitting in the next booking's table, the one mark a host acts on
// before anything else.
// v18.4.0: `railFlagsOf` lives in ./blockFlags.jsx, where the printed timeline
// (TimelineSheet) reads the same list.
export function chipRoomFor(b, noShows, warn, clash, sz) {
  return chipRoom(railFlagsOf(b, noShows, warn, "").length, clash, sz);
}

// Does the block fold its corner? The note corner says there is something to read
// before the party sits: a note, or a tag, the guest's or the occasion's (v18.5.1).
// `tags` is the booking's tag line (`tagLine(bookingTags(…))`, "" for none).
export function hasNoteCorner(b, tags) {
  return !!((b.notes && b.notes.trim()) || tags);
}

// v19.0.0 (Patryk): the flags a DAY's blocks carry, one entry per meaning, for the
// legend under the Timeline's grid: {id, icon, legend}. What a booking CARRIES, not
// what its block has room to draw, so the legend does not change with the zoom or as
// a seated block grows. In the rail's order, and inside a slot by its words (the zone
// slot has three meanings), so a booking arriving never reorders what is there. Two
// marks are not rail flags (a block never drops them) and are asked for here: the
// note corner, first, as it is at the block's left, and the double-booked marker,
// last. `tagsOf(b)` is the booking's tag line.
export function dayFlagsOf(day, nsMap, warnings, clashes, tagsOf) {
  const found = {};
  day.forEach(function (b) {
    railFlagsOf(b, nsMap[identityKey(b)] || 0, warnings[b.id], "").forEach(function (f) {
      if (!found[f.legend]) found[f.legend] = { id: f.legend, slot: RAIL_KEYS.indexOf(f.k), icon: f.icon, legend: f.legend };
    });
  });
  const list = Object.keys(found).map(function (k) { return found[k]; }).sort(function (a, b) {
    return a.slot - b.slot || (a.legend < b.legend ? -1 : 1);
  });
  if (day.some(function (b) { return hasNoteCorner(b, tagsOf(b)); })) {
    list.unshift({ id: "note", slot: -1, icon: <NoteCornerIcon size={IC.control} />, legend: "Note or tag" });
  }
  return day.some(function (b) { return clashes[b.id]; })
    ? list.concat({ id: "clash", slot: RAIL_KEYS.length, icon: <ClashIcon size={IC.control} />, legend: "Double-booked" })
    : list;
}
