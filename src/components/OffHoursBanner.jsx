// src/components/OffHoursBanner.jsx
// v19.0.1 phase 5 — the notification strip's "Outside the hours" section: one
// row per confirmed or pending booking of the viewed day whose time the day's
// hours refuse (lib/off-hours.js decides which, through the form's own
// `timeRefusal`), each saying why and offering Open.
//
// Patryk (2026-12-03): a special day saved over bookings already made keeps
// them at their times, and a 13:00 party on an 18:00 day was drawn left of the
// Timeline's grid, unseen. This names it, in every view and to a screen reader
// (`notifAnnounce` reads the section like any other).
//
// Scoped to the VIEWED date, like Not on the grid: it takes the strip's
// `swapKey` and is replaced, not edited, on a date change.
//
// **No ✕**, Not on the grid's reasoning: the row clears itself the moment the
// booking is moved inside the hours, cancelled or the day's hours change, and
// a dismissal would hide what the section exists to show.
//
// **Open** is the edit form (`onOpen` is App's `VA.onEdit`, whose door asks
// `bookingEdit`): what to do about it is a new time, a new date or a call to
// the guest, and the form is where all three are. Phase 2 of the same version
// is why it can be saved there unchanged too.

import { BannerRows } from "./BannerRows";
import { mkBtn } from "./atoms";
import { guestsLabel } from "../lib/booking-logic";
import { T, FW, H } from "../lib/constants";

/**
 * @param {{b: object, why: string}[]} items  lib/off-hours `offHoursOf`
 * @param {Function} onOpen   (booking) → open the edit form on it
 * @param {string} swapKey    the viewed date
 */
export function OffHoursBanner({ items, onOpen, swapKey }) {
  const byId = new Map(items.map(function (o) { return [o.b.id, o]; }));

  function renderRow(id) {
    const o = byId.get(id);
    if (!o) return null;
    const b = o.b;
    const who = b.name || "(no name)";
    const size = Number(b.size) || 2;
    const msg = who + " (" + b.time + ", " + guestsLabel(size) + ") — " + o.why + ".";
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 0" }}>
        <span style={{ fontSize: T.body, color: "var(--danger-text)", fontWeight: FW.semi, flex: "1 1 auto", minWidth: 0 }}>{msg}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
          <button
            type="button"
            onClick={function () { onOpen(b); }}
            title={"Open " + who + "'s booking to change its time or date"}
            className="mgt-hover-scale"
            style={mkBtn({ fontSize: T.body, minHeight: H.chrome, padding: "4px 12px" })}>{"Open " + who}</button>
        </div>
      </div>
    );
  }

  return (
    <BannerRows ids={items.map(function (o) { return o.b.id; })} renderRow={renderRow} swapKey={swapKey} />
  );
}
