// src/components/LateBanner.jsx
// v16.1.1: the "Running late" banner — one row per TODAY'S confirmed booking that
// is past its start time (driven by App's lateMap: {id: "warn"|"noshow"}).
//
// Each ROW eases in AND out via Reveal — the mount/unmount lifecycle lives in
// the shared useRevealRows hook (v16.3.0; was inlined here since v16.1.1). See
// that hook for the renderIds/openIds/sig mechanism.
//
// The No-show button (offerNoShow = lateMap[id]==="noshow", read live from the
// prop) slides in via Presence, matching the Today button. onNoShow(id) →
// doCancelBooking(id, true).
//
// v16.3.0: (1) the banner is COLLAPSIBLE (open by default) — the header row is a
// click-toggle (Summary's ▲/▼ pattern) and the rows wrap in an outer <Reveal>
// (nested Reveals are fine — each clips only while animating). (2) each row gains
// an ✕ dismiss button (right of No-show, both warn+noshow stages) → onDismiss(id).
// Dismissed ids live in BookingApp (`lateDismissed`, session-only) because the
// whole banner must collapse when the last row is dismissed — the lateMap prop
// here is already the DISMISS-FILTERED map (the list/timeline amber highlights
// read the unfiltered one).

import { BannerRows } from "./BannerRows";
import { Presence, mkBtn } from "./atoms";
import { lateMins, countLabel } from "../lib/booking-logic";
import { BTN, T, FW, IC, H } from "../lib/constants";
import { CloseIcon, NoShowIcon } from "./Icons";

export function LateBanner({ lateMap, bookings, nowMins, today = "", onNoShow, onDismiss, }) {
  // v17.0.0 review fix #6: the collapsible/Reveal scaffolding moved to the
  // shared BannerRows shell (also used by OverlapBanner); this file supplies
  // only the row content. The No-show button (offerNoShow = lateMap[id]===
  // "noshow", read live) slides in via Presence, matching the Today button.
  const byId = new Map(bookings.map(function (b) { return [b.id, b]; }));

  function renderRow(id) {
    const b = byId.get(id);
    // v19.2.0: nor for one that is not late any more. Seated, it is still in `bookings`, so
    // its row folded away saying "(20:24) — 0 min late"; null, and Reveal folds the row as
    // it last looked.
    if (!b || !(id in lateMap)) return null;
    const offerNoShow = lateMap[id] === "noshow";
    // v17.15.6: both controls carry the BOOKING. One row per late party, so in
    // the source this was one string and on a busy evening it was six identical
    // buttons — the v17.15.4/.5 defect, in the one place where nothing can be
    // inherited: a BannerRows row is a bare <div> with no naming ancestor, so
    // unlike ListView's card actions (which sit inside a named `listitem` and
    // deliberately keep their static names) there is no context to fall back on.
    //
    // The two names are shaped differently on purpose. The ✕ has no visible
    // text, so it takes a whole sentence. "No show" HAS text, so the visible
    // label LEADS and the guest only disambiguates — v17.15.4's own /code-review
    // finding (WCAG 2.5.3): a name that paraphrases the visible text stops a
    // voice-control user saying what they can read.
    const who = b.name || "(no name)";
    return (
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", padding: "8px 0" }}>
        <span style={{ fontSize: T.body, color: "var(--warn-text)", fontWeight: FW.semi, flex: "1 1 auto", minWidth: 0 }}>{b.name + " (" + b.time + ") — " + countLabel(lateMins(b, nowMins, today), "min") + " late"}</span>
        {/* v18.18.0 (Patryk): the buttons are ONE group, so where the sentence takes
            the row and they wrap under it, they keep the right together (DESIGN.md,
            "A control keeps its side"). `space-between` left a lone one at the left. */}
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: "auto" }}>
          <Presence show={offerNoShow} inClass="mgt-slide-in" outClass="mgt-slide-out" tag="span">
            <button
              onClick={function () { onNoShow(id); }}
              aria-label={"No show (" + who + ")"}
              title={"Cancel " + who + "'s booking as a no-show"}
              className="mgt-hover-scale"
              style={mkBtn({ fontSize: T.body, minHeight: H.chrome, padding: "4px 12px", background: BTN.orange, display: "inline-flex", alignItems: "center", gap: 6 })}><NoShowIcon size={IC.control} />No show</button>
          </Presence>
          <button
            onClick={function () { onDismiss(id); }}
            aria-label={"Dismiss the running-late alert for " + who}
            title={"Hide this alert for " + who}
            className="mgt-hover-scale mgt-press"
            style={mkBtn({ fontSize: T.body, width: H.chrome, height: H.chrome, minHeight: H.chrome, padding: 0, display: "inline-flex", alignItems: "center", justifyContent: "center", background: BTN.quiet })}><CloseIcon size={IC.control} /></button>
        </div>
      </div>
    );
  }

  return (
    <BannerRows ids={Object.keys(lateMap)} renderRow={renderRow} />
  );
}
