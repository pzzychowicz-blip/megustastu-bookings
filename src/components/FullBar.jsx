// src/components/FullBar.jsx
// v19.1.0 (Patryk): the thin bar a full-screen card keeps, in place of the header: the
// day, the Timeline's own controls, what is waiting, + New and Walk-in, and the way out.
//
// `slotRef` is where the Timeline draws Follow, zoom and row height (a portal: the row
// height it steps from is the view's own). On a phone + New and Walk-in stay in the
// bar at the bottom, under the thumb, so they are not repeated here, and the slot's two
// groups are the bar's own items (`contents`), which makes three lines where whole groups
// made four. **A phone's first line is the day and the way out, and nothing else**
// (/code-review): with Today or the bell let onto it, the exit moved out of the corner as
// the day changed, and a tap there went to today instead.
// Today comes with any other day, where Follow stands on today (the Timeline takes Follow
// away then), so the bar keeps its line. It leaves OUT of the row (`absolute`), because
// Follow is back at once and the two together would wrap the tablet's bar for a moment. A
// phone's has room for both.
// The view button stands after what is waiting, so nothing that arrives moves it (Patryk),
// and on a phone beside the way out, where it adds no line.

import { BTN, H, IC, R, S, SP, T, FW } from "../lib/constants";
import { keyHint } from "../lib/shortcuts";
import { countLabel } from "../lib/booking-logic";
import { stepDate } from "../lib/day";
import { CountBadge, DateField, Presence, RowSlot, mkBtn, mkSolidBtn } from "./atoms";
import { FullCardButton } from "./FullCardButton";
import { ViewMenu } from "./ViewMenu";
import { BellIcon, ChatIcon, ChevronLeftIcon, ChevronRightIcon } from "./Icons";

const ROUND = mkBtn({
  background: BTN.quiet, width: H.chrome, height: H.chrome, minHeight: H.chrome, padding: 0,
  display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, position: "relative"
});

export function FullBar({
  date, onDate, isToday, onToday, slotRef, isMobile, inert,
  sections, notesOpen, onNotes, unread, onInbox, view, onView, split, onSwapSides, onToggleDir, canTurn, onExitSplit, onWalkin, onNew, onExit
}) {
  const viewMenu = (
    <ViewMenu view={view} onView={onView} split={split} onSwapSides={onSwapSides}
      onToggleDir={onToggleDir} canTurn={canTurn} onExitSplit={onExitSplit} style={ROUND} />
  );
  const todayBtn = (
    <Presence show={!isToday} inClass="mgt-slide-in" outClass="mgt-slide-out" tag="span"
      style={isToday && !isMobile ? { position: "absolute", top: 0, left: SP.base, pointerEvents: "none" } : undefined}>
      <button onClick={onToday} className="mgt-hover-scale" title={"Go back to today" + keyHint("today")}
        style={mkBtn({ fontSize: T.body, minHeight: H.chrome, padding: "4px 12px", background: BTN.today })}>Today</button>
    </Presence>
  );
  const notes = sections.reduce((n, x) => n + (x.count || 1), 0);
  return (
    <div role="group" aria-label="Full screen controls" className="mgt-top-row" inert={inert} style={{
      display: "flex", flexWrap: "wrap", alignItems: "center", gap: SP.base, flexShrink: 0,
      marginBottom: split ? SP.snug : 0   // clear of the focused pane's corner marks
    }}>
      <div style={isMobile ? { flexBasis: "100%", display: "flex", alignItems: "center", justifyContent: "space-between" } : { display: "contents" }}>
      <nav aria-label="Date" style={{ display: "flex", alignItems: "center", gap: SP.tight }}>
        <button onClick={() => onDate(stepDate(date, -1))} className="mgt-hover-scale" style={ROUND}
          aria-label="Previous day" title={"Go to the day before" + keyHint("prevDay")}><ChevronLeftIcon size={IC.chrome} /></button>
        <button onClick={() => onDate(stepDate(date, 1))} className="mgt-hover-scale" style={ROUND}
          aria-label="Next day" title={"Go to the day after" + keyHint("nextDay")}><ChevronRightIcon size={IC.chrome} /></button>
        <DateField
          inputProps={{ "aria-label": "Viewed date" }}
          description="Pick the day to show"
          value={date}
          onChange={(e) => onDate(e.target.value)}
          style={{
            fontSize: T.body, fontWeight: FW.semi, padding: "4px 10px", minHeight: H.chrome, boxSizing: "border-box",
            borderRadius: R.pill, border: "1px solid var(--app-date-border)", background: "var(--app-date-bg)",
            color: S.text, boxShadow: "var(--shadow-input)"
          }} />
      </nav>
      {isMobile ? <div style={{ display: "flex", gap: SP.base }}>{viewMenu}<FullCardButton exit onPress={onExit} /></div> : null}
      </div>
      {isMobile ? todayBtn : (
        <span style={{ position: "relative", display: "inline-flex", height: H.chrome, marginLeft: isToday ? -SP.base : 0 }}>{todayBtn}</span>
      )}
      <div ref={slotRef} style={{ display: isMobile ? "contents" : "flex", flexWrap: "wrap", alignItems: "center", gap: SP.base }} />
      <div className="mgt-gone-empty" style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: SP.base }}>
        <RowSlot show={notes > 0} gap={SP.base}>{notes > 0 ? (
          <button onClick={onNotes} aria-expanded={notesOpen} className="mgt-hover-scale" style={ROUND}
            aria-label={countLabel(notes, "notice", "notices")}
            title={(notesOpen ? "Fold the notices away again" : "Show the day's notices") + keyHint("notices")}>
            <BellIcon size={IC.chrome} />
            <CountBadge n={notes} float background="var(--app-danger-solid)" />
          </button>
        ) : null}</RowSlot>
        <RowSlot show={unread > 0} gap={SP.base}>{unread > 0 ? (
          <button onClick={onInbox} className="mgt-hover-scale" style={ROUND}
            aria-label={"WhatsApp, " + countLabel(unread, "chat needs", "chats need") + " a response"}
            title={"Open the WhatsApp inbox" + keyHint("inbox")}>
            <ChatIcon size={IC.chrome} />
            <CountBadge n={unread} float background="var(--wa-unread-dot)" />
          </button>
        ) : null}</RowSlot>
        {isMobile ? null : (
          <>
            {viewMenu}
            <button onClick={onWalkin} className="mgt-hover-scale" title={"Seat a party that came in without a booking" + keyHint("walkin")}
              style={mkSolidBtn("var(--app-walkin)", { fontSize: T.body, minHeight: H.chrome, padding: "4px 12px" })}>Walk-in</button>
            <button onClick={onNew} className="mgt-hover-scale" title={"Make a new booking" + keyHint("newBooking")}
              style={mkSolidBtn("var(--app-new)", { fontSize: T.body, minHeight: H.chrome, padding: "4px 12px" })}>+ New</button>
          </>
        )}
        {isMobile ? null : <FullCardButton exit onPress={onExit} />}
      </div>
    </div>
  );
}
