# GLOSSARY.md

The vocabulary of **MGT Bookings** — one name per thing, so a
conversation about the app doesn't spend half its time establishing what is
being pointed at.

Three columns throughout: **what you see** on screen · the **correct term**
(with the code identifier, so the row is greppable) · **what it does**.

**This file names things. It does not decide them.**
[`DESIGN.md`](DESIGN.md) owns the visual system and the reasoning behind every
treatment; [`CLAUDE.md`](CLAUDE.md) owns the architecture, the data rules and
the gotchas. Where a row here summarises one of them, those files win — this is
an index into them, and a third answer living here would be the exact defect
both of them warn about.

**Keep it current the way you keep `ROADMAP.md` current**: a version that adds a
user-visible surface adds its row here, in the same PR. A glossary that lags is
worse than none, because it is quoted with confidence.

Sections 1–11 are all **the shipped app** as of v18.0.0 phase 5. Section 10 was
the **WhatsApp sandbox** for eight versions, and the distinction it carried —
"real code you can read, none of it in the app the restaurant runs" — mattered
more than any other in this file. It is gone: the module is merged, and what
replaces it is a weaker but still real line. WhatsApp is **shipped and switched
off**, so its surfaces exist in the build and are absent from a restaurant whose
admin has not enabled the module. The one thing still not shipped is the
**simulator** (§10, `WaSimulator.jsx`), which is DEV-only by construction.

---

## 1. Views and navigation

| What you see | Correct term | What it does |
|---|---|---|
| The **T · L · P** buttons in the header | **view switcher** (`ViewSwitcher.jsx`) | Switches the main view. Right-click or press-and-hold opens the split menu. Since v18.2.0 one **segmented control** (`SEG_TRACK` / `segStyle`, shared with Settings' tab bar): the chosen view is a lifted pill, never the accent fill "+ New" wears. It keeps its own place in the header; phase 23 had it glide to stand over the Summary card's left edge, and phase 64 took that out (Patryk). |
| Horizontal grid, one row per table, bookings as coloured bars | **Timeline view** (`TimelineView.jsx`) | The service view — the whole day at a glance, Gantt-style. |
| Vertical stack of booking cards | **List view** (`ListView.jsx`) | Sorted cards with full detail and per-booking actions. Since v18.2.0 each card is laid out in columns, so its size, status badge, flags and buttons line up with the card above: the name, then covers, then status, then flags. The name column is as wide as that day's longest name (at most 180px); the rest are fixed. |
| Top-down drawing of the room | **Plan view** (`PlanView.jsx`) | The floor plan, filled by occupancy at a chosen minute. |
| Two views at once, with a draggable divider | **split view** (`SplitLayout.jsx`, `split` state) | Tablet/desktop only (≥600px). The same view can never fill both panes. |
| The two-step popup that sets a split up | **split menu** (`SplitMenu.jsx`) | Direction, then which second view. Both steps are quiet buttons, and step 2 has **Back** to step 1 (v18.16.0). |
| Corner brackets around one pane | **focused pane** | Which half the keyboard acts on. |
| ‹ date › row under the header | **date-nav row** (`<nav aria-label="Date">`) | Previous day · viewed date · next day. The viewed date is a **date field**, so it names its weekday. |
| "8 covers · 4 bookings" card beside or under the date controls | **Summary** (`Summary.jsx`) | The viewed day's covers and bookings; today also seated · upcoming · seats filled · freeing soon. Press it (or `S`, except in the List view, where `S` seats the selected booking) for the hourly breakdown, Print (the **print chooser**, v18.4.0) and More. Since v18.2.0 it sits beside the date controls only when it fits there on one line, and on its own line under them otherwise. Since v18.14.0 the opened part is a card of its own, the full width of the page, under that row. Since v18.18.0 it opens on the day's **notes list**, and with Lock navigation on (or in Split View) it stops at the bottom of the screen and scrolls inside, the view under it giving way while it is open. |
| "Notes (9)" and a row per booking — "19:00 Noel ① [3] Regular, likes the corner" — first in the opened Summary | **notes list** (`dayNotes`, `lib/day-notes.js`; `NotesList` in `Summary.jsx`) | v18.18.0 (Patryk). Every booking of the viewed day with a note or a tag, cancelled ones left out, in time order: the time it was booked for, the name, the **size ring**, the **table badges**, then the tags in bold and the note, as the printed day sheet's Notes column has them. Each is a column, every row's cells starting at the same x (the List card's alignment); on a phone the note takes a line of its own under the name. A row opens that booking in the edit form. |
| "Deposits  30 € held (1 booking)  20 € forfeited (1 booking)" under the Summary's hourly bars | **deposits line** (`depositSummary`, `booking-logic.js`) | v18.5.0. The viewed day's deposits. **Held**: on a booking that still stands (pending, confirmed, seated, completed). **Forfeited**: on a cancelled booking, a no-show included. Shown only on a day that has a deposit, and a side with nothing is left out. The app has no refund field, so a deposit given back counts as forfeited until it is taken off the booking. The printed day sheet carries the same words as a header line. |
| "freeing soon: [6] ~6m, [4] ~12m" in the Summary | **freeing-soon list** (`freeingList` in App, `freeingSoon` in booking-logic) | Today's seated parties whose time is up within the freeing-soon window (Settings, 5–60 min), soonest first; three, then "+N". Each table is a **table badge** (v18.2.0). The Plan view's own version is the **freeing-soon pill** (§6). |
| The date currently on screen | **viewed date** (`viewDate`) | Distinct from **today** — most notifications are today-only, clashes are not. |
| "Fri 11/09/2026" — a date pill that names its weekday | **date field** (`DateField`, `atoms.jsx`) | A native date input with its weekday inside the same pill (v18.0.0 session 7): the header's viewed date, the booking form's Date field, the Activity log's From/To and (v18.1.0) the Reminder editor's Date — every date input in the app. No date, no weekday. Its focus ring is drawn on the pill, not on the input inside it. |
| "Thu 24.09", or "Fri 15.01.2027" in another year | **house date** (`formatDay`, `lib/day.js`) | v18.2.0. How every day is WRITTEN on screen, where the date field is how one is typed: lists, titles, a booking's history, the Activity log, the WhatsApp cards. No weekday on a voucher's dates or on the Week view's range; the year always on the printed Day sheet. Stored text (history, the log) keeps ISO and is written this way on the way out (`formatDaysIn`). The weekday and the day never part across lines (a no-break space, phase 54). Not "short date", not "display date". |
| 🇪🇸 +34 ▾ beside the phone number | **country-code picker** (`CountryPicker`) | v18.1.0. A searchable list of every country's calling code — type a name, an ISO code or digits — with the restaurant's **pinned countries** on top. Opens under the phone field; Escape and Enter act on the list, never on the form behind it. v18.2.0: reads a muted **Code** until a country is picked or typed; there is no default country. v18.18.0: `above` opens it upward, for a pill with only the Save row under it (the phone refusal's Other code…). v18.18.0: the ▾ turns up as the list opens and back as it closes; an upward one starts ▴ and turns ▾. |
| The booking form's phone number | **phone field** (`PhoneField`) | v18.1.0. Country-code picker + the number. Still stored as ONE string (`booking.phone`, "+34 600 123 456"); the split is only on screen. Typing "+44 …" into the number box moves the picker. v18.2.0: Save refuses a typed number without a code — "Choose the country code for this phone number." (`phoneHasCode`); an edit that leaves an old code-less number untouched still saves. A number typed WITH a pinned country's code but no "+" ("44 7700 900123", 11+ digits) takes that code when you leave the box, or at Save (`withTypedCode`); clearing the box forgets a country the field found. Phase 66: a British mobile typed the home way ("07911 123456", 🇬🇧 pinned) becomes "+44 7911 123456", and a home 0 kept after +44 is dropped. |
| "Choose the country code…" with a row of flags and codes | **phone refusal** (`NO_CODE_REFUSAL`; `pinnedCodes`, `lib/phone-countries.js`; `pickPhoneCode`, App) | v18.14.0. Save and Add to waitlist refuse a number that names no country. The pinned countries sit in the refusal: a tap writes the code and carries on with what was refused. No default country is assumed. v18.18.0: under the codes, a row of its own, **Other code…** opens the whole country list upward, its search box beside the button, every country in it (a pinned one too); a pick there is a code's tap. With no pins it stands alone under the sentence. |
| "+34 612345678" — a phone on screen | **house phone format** (`formatPhone`, `lib/customers.js`) | v18.2.0 phase 50. How every phone is WRITTEN on screen, where the phone field is how one is typed: the List card, the Day sheet, the waitlist, Customers, Find a booking, WhatsApp. The real calling code (from the country picker's table), one space, the digits. The stored text keeps what was typed. |
| Countries at the top of the code list | **pinned countries** (`settings/general.pinnedCountries`) | v18.1.0. Chosen in Settings → General → Restaurant. Seeded with Spain, UK, Germany, France, Italy, Netherlands. |
| Pinned header and nav that don't scroll away | **fixed shell** (`shellFixed`) | One layout mode behind both "Lock navigation" and split view. |
| A tighter shell on a short screen, with Follow and zoom in the header | **compact layout** (`isCompact`, `toolbarFolded`) | v18.14.0. Below 640px tall, not on a phone. Drops the subtitle and the spare spacing on every view; on a lone Timeline, Follow and zoom move to the header, first among its controls before Timeline / List / Plan (v18.18.0, the right-hand side they have everywhere else), and Optimiser and Reshuffle into the opened Summary. In the inbox, with two panes: the panel takes the screen and the number leaves the conversation's header (Select, Needs action and search are in the title row on every screen since the v18.16.0 follow-up). |
| Walk-in and "+ New" pinned to the bottom of a phone | **bottom bar** (`MOBILE_BAR`) | v18.2.0, phones only (<600px). The two create actions, thumb-reachable, instead of wrapping onto a second header row. Inside `<header>`, so it goes inert under a modal. |
| A pill that appears at the top-left on Tab | **skip link** (`.mgt-skip`) | Jumps keyboard focus past the header to the bookings. |

---

## 2. Booking statuses

Five statuses, one flag. `StatusIcon` (`Icons.jsx`) is the single source of the
mark for each — the List card, the edit form's Status row, the quick-status
popup, the timeline block and (v17.15.7) the floor-plan table all read it, so
they cannot drift.

| What you see | Correct term | What it does |
|---|---|---|
| "Pending — awaiting confirmation", hourglass, pale amber | **pending** | Booked but unconfirmed. Its only forward status is Confirmed; seated/completed are hidden everywhere. |
| "Confirmed", tick, amber | **confirmed** | Booked and expected. Occupies its table, counts for the optimiser and late-tracking. |
| "Seated", chair, green | **seated** | The party is at the table. Never reshuffled by the optimiser. |
| "Completed", double tick, grey-green | **completed** | The visit ended. **The table counts as free everywhere** — any new availability check must exclude completed. |
| "Cancelled", ✕, muted | **cancelled** | Called off. Folds into the finished section. |
| Amber "no-show ×N" tag | **no-show** (`noShow` flag, `isNoShow()`) | A **flag on a cancelled booking**, not a sixth status. Counted per phone number. |
| The single-word status word on a List card | **status badge** (`SBadge`) | A solid tag carrying the status. |
| Row of status buttons on a card or popup | **status changers** (`STATUS_BTN_BG`) | Move a booking one step. Each carries its own `StatusIcon`. Since v18.14.0 Completed wears the button grey here, and its pale fill stays on blocks. |

---

## 3. The notification strip

Every in-flow notification shares **one pane**. Collapsed height is one row
however many fire — that is the whole point of it.

| What you see | Correct term | What it does |
|---|---|---|
| The single pane above the view | **notification strip** (`NotificationStrip.jsx`) | Holds every in-flow notification. `role="region"`, not a live region. |
| One titled block inside it | **section** (`notifSections` in `App.jsx`) | `{id, tone, tint, icon, title, count, node}`. Severity order is decided in App, not in the strip. |
| The always-visible top row | **lid** | Worst section's title + the tally. Press it to expand. |
| "⧉2 ⏳1" on the right | **tally** | Icon + count per live section. Stays visible when the strip opens. |
| "+2 more" | **overflow count** | How many sections the collapsed lid isn't naming. |
| Amber "Running late" rows | **Running late** section (`LateBanner.jsx`) | Confirmed bookings past their time today. Offers No show. |
| Amber "Overlap warnings" rows | **Overlap warnings** section (`OverlapBanner.jsx`) | A **seated** party overstaying into the next booking. A prediction. Its Reassign (`planReassign`) moves the next booking alone; since v18.17.0 a locked one is moved too and keeps its lock on the new tables, and it asks the Move tables capability (`bookingAssign`), as a drag does. |
| Red "Double-booked" / "Double-bookings" rows | **clash** section (`ClashBanner.jsx`, `findClashes`) | Two bookings genuinely on one table. **Not** an overlap warning — the schedule is already wrong. Offers Assign. |
| Red "Not on the grid" rows, dashed-square mark | **Not on the grid** section (`UnplacedBanner.jsx`, `UnplacedIcon`, `unplacedOf`) | v18.2.0. Every booking in the timeline's **Unplaced row**, one row each, saying why (no table · a table the layout does not have · an optimiser conflict). Offers Assign. No ✕: it clears itself when the booking is placed. |
| Green "Waitlist — table free" rows | **waitlist availability** section (`WaitAvailBanner.jsx`) | A waiting party a table now fits. Offers Book. |
| "Reminder(s)" rows | **reminder banner** (`useReminders.jsx`) | A reminder inside its fire window. Snooze / Done. |
| A reminder with faded text and a "Paused" tag | **paused reminder** (`active: false`) | Switched off in Settings → Reminders: it does not fire. Since v18.2.0 only its words fade; Edit and Delete stay at full strength, because both still work. |
| "Working offline" | **offline section** (`appBannerSections`) | The socket is down; edits queue. |
| "Couldn't save" | **write-error section** | A write was refused. Carries either a transient warning with a **Dismiss**, or a **parked write** with **Discard** and **Retry**. Since v18.4.6 the warning can also be a change replayed after its booking was deleted on another device ("The change to Rita, 21:00 was not saved: …", `goneRefusal`). |
| "P3 Smoke Test, 19:30 — not saved, and undone", with **Discard** / **Retry** | **parked write** (`parkedWrites`, `usePersistence.js`) | A change whose automatic retries ran out. It is kept and named instead of dropped: **Retry** runs a fresh round of attempts on resynced data, **Discard** accepts the loss, in two taps since v18.14.0 ("Confirm — discard"). The change is already undone on screen — the banner names it so you know what to redo. The booking named is the one the action was about, with the others its save moved counted ("and 2 others"), since v18.4.9. |
| "This device needs refreshing", with one **Refresh** button | **update-required card** (`UpdateRequired.jsx`, `useSchemaGate.js`, `writesBlocked`) | v18.6.0. Another device runs a newer version that stores something this one does not know, so this device refuses to save until it is reloaded. Cannot be dismissed. The **schema gate** behind it (`SCHEMA`, `src/lib/schema.js`) is a stored number, separate from the app version. |
| "Couldn't load bookings" | **load-failure section** | The initial read failed. Permanent until reload. |
| "Closed this day" | **closed-day section** | The viewed weekday has no opening hours. Suppresses the empty-day prompt. |
| "Tables could be reshuffled" | **inefficiency section** | The optimiser could do better. Offers Reshuffle. v18.18.0: today and later days only, never a past one; while its check fires the **Reshuffle button** is orange, and Dismiss hides only the section (the button stays orange; the Settings switch "Reshuffle suggestions" turns both off). |
| "Reshuffle and unlock 2" on the Reshuffle confirm | **Reshuffle and unlock N** (`planReshuffle`'s `unlock`, `lockedOn`, `lib/manual-assign.js`) | v18.17.0. Offered only when the viewed day has locked bookings that have not sat down: unlocks them, then reshuffles, so they may move. The plain Reshuffle beside it keeps every lock, and so does Enter. One Undo puts back the tables and the locks. Refused, in the saves' "Not enough capacity" sentence, when taking the locks off would leave a party that has a table without one. |
| The ✕ on a row | **row dismissal** (`useDismissals.js`) | Session-only. Late/overlap/waitlist reset on a date change; clash prunes against live pairs instead. |

---

## 4. Labels and chips

`DESIGN.md` fixes this as **three treatments, and context decides which** — a
fourth shape (pale fill + matching border + third-shade text) is banned.

| What you see | Correct term | What it does |
|---|---|---|
| Solid fill, white text — `manual`, `locked`, `★`, `no-show ×2`, `N min late` | **solid tag** | Used where a tag competes inside a busy row. Neutral `--border-glass` rim. |
| Teal or purple pill holding a table's id — "6", "12" | **table badge** (`TBadge`, `atoms.jsx`) | Names a table; the fill says outdoor (teal) or indoor (purple). The List card, the booking form, the seat-note and seat-clash modals, and (v18.2.0) the Summary's freeing-soon list. The timeline's row labels draw the same badge in its own copy, over the same fill. v18.2.0 phase 69: a table the layout does not have (`unplacedReason` "missing") is drawn DASHED, with no fill, named "Table 9, not in the layout" (`missing`). |
| No fill, 2px border, text in the same hue — "N visits", "N no-shows" | **outline chip** (`OutlineChip`, `atoms.jsx`) | A count or a disclosure standing alone. Border is derived from its ink via `color-mix`. |
| The same, but clickable (▸/▾) — "Regular · N past visits" | **chip button** (`OutlineChip as="button"`) | A disclosure. Reveals past bookings / no-shows. |
| Coloured text, no fill, no border — "Table free · HH:MM", "This device" | **text treatment** | Where the colour carries itself unaided. |
| Red message inside a form: "Text is required." | **inline alert** (`InlineAlert`, `atoms.jsx`) | A strip section, inside a modal. `role="alert"` wrapper stays mounted; only the child is conditional. |
| Tinted panel with a mark, a heading and a list under it — the Blocked list, a guest's Past bookings / No-shows, the kitchen-busy notice | **alert panel** (`AlertPanel` + `AlertRow`, `AlertPanel.jsx`) | The notification strip's section shape for a titled LIST, as `InlineAlert` is for one sentence. Picks a `role` from `ALERT_TONES`, which supplies tone AND tint as one decision. A panel that collapses (`onHeaderClick`) has a real **toggle button** as its heading, with `aria-expanded` (v18.3.0); the header's own buttons sit beside it, never inside it. |
| The coloured pill at the top of a modal | **title pill** (`ModalTitle`) | An `<h2>` that also names the dialog. Create/act surfaces wear their action's colour; configure/read surfaces wear neutral grey. |
| Small mark at the top of a section | **section mark** (`SectionMark`) | The section's icon at header size. |
| The browser's tooltip over a control, e.g. "Open the WhatsApp inbox (I)" | **hover description** (`title`; `description` on an atom that draws the control; the key from `keyHint`, `lib/shortcuts.js`) | v18.18.0. Every button, field, switch, link and chip has one: what pressing it does, starting with a verb, with the key last where one works there. Mouse only, so the tablets and phones never show it, and the meaning still has to be on the control. `check:style` Rule 14 fails a control without one, and a key typed in by hand. How to write one: `DESIGN.md`, "Every control carries a hover description". |

---

## 5. The timeline

| What you see | Correct term | What it does |
|---|---|---|
| One coloured bar | **block** (`TimelineBlock`) | One booking. Reads left-to-right: identity, then status. |
| "Unplaced" rows at the top of the grid, on a rose ground above a dashed line | **Unplaced row** (`unplaced`, `packLanes`, `lib/unplaced.js`) | v18.2.0 (was the bottom "unassigned" row). Bookings the table rows cannot show: no tables, a table the layout does not have, or an optimiser conflict. One lane per overlapping booking. A booking with SOME real tables is on those rows AND here. Blocks work as anywhere else, including a drag onto a table. Only drawn when something is unplaced; since v18.3.2 it eases open and shut, the table rows moving with it. |
| Holding a block until it lifts, then moving it to another row | **drag-and-drop** (`beginDrag`, App's `dropOnTable`) | Touch arms after this device's **Drag hold** (800ms unless changed, below; the quick-status card goes), a mouse after 6px. The drop moves the booking or swaps it with the row's occupant, onto a table set containing the row it was dropped on. v18.3.1: near the top or bottom edge the timeline scrolls under the block (**edge scroll**, `lib/edge-scroll.js`). v18.16.0: the first 6px choose the drag's one direction; sideways is the time drag, below. v18.17.0: Escape puts a lifted block back with nothing written, and a party on joined tables dropped on its own other row is not a move. v18.18.0: a **swap** gives each party only the tables it needs of the other's set (`fewestWithin`), the dragged party the row it was dropped on, so a party of 1 that trades with a party of 4 on 1+2 takes one table and the other is freed. |
| Moving a lifted block sideways along its row, in quarter-hour steps, with a chip on it showing its table and the new time | **time drag** (`dragAxis`, `draggedStart`, `lib/cell-offer.js`; `planRetime`, `lib/drop-plan.js`; App's `retimeBooking`) | v18.16.0. The booking takes the new start and keeps its tables and its length. It is not pinned there (v18.16.0 follow-up, Patryk): a drag along the row chose a time, so the booking keeps whatever lock it had, and the optimiser may still move one it placed. A party in the way at the new time is moved as a table drop moves it, or the drag is refused. Confirmed and pending bookings only: a seated party's time is when it sat down. The row warning speaks for it too, and adds "Kitchen busy at 20:00" in amber, which refuses nothing. The Undo pill reads `Marcos Vidal · 19:00 → 19:30`. Near the left or right edge the grid scrolls under the block. |
| The row under a dragged block turning amber or red, with "Moves Yara, Ariadna" at its left end | **row warning** (`dropPreview`, `dropCheck`, `lib/drop-plan.js`; `DropHint`, `TimelineView.jsx`) | v18.14.0. Says what the release will do. Blue: free. Amber: the drop goes through and moves somebody ("Swaps with Lena Brandt", "Moves Yara, Ariadna"). Red: it will be refused ("Yara is seated here", "Can't move Yara, Ariadna", "Table 4 is blocked then."). With the Optimiser on, amber is a guess until the finger rests, then the row checks it against the real plan and counts everyone that plan re-seats ("Moves Rosanna, Mike, Andrea +2"). It never stops the drop; Undo is the safety. |
| The fixed-width strip of marks at the block's right | **flag rail** (`railFlags`) | `StatusIcon` leads, then the flags below. Every item is `flexShrink: 0`. |
| Banknote mark | **deposit flag** (`DepositIcon`) | A deposit was taken. Amount is in the hover title, and on the List card beside the mark, written the one money way, "20 €" (`money`, v18.2.0). |
| White folded corner, top left of a timeline block, with a pencil in it | **note corner** (`hasNote`, `TimelineBlock` in `TimelineView.jsx`) | The booking has something to read before the party sits: a note, or (v18.5.1) a tag, the guest's or the occasion's. The words are in the edit form, on the List card and on the seat note; the tags are also the block's hover title. |
| Star | **preferred flag** (`StarIcon`) | The booking has preferred tables. The app seats it there when they are free and in the zone it asked for; since v18.17.0 the zone wins when they are not, and with that zone full the preferred tables come before any other table. |
| House with an arrow down inside it | **indoor flag** (`IndoorIcon`) | v18.2.0. The booking's seating preference is indoor. The List card adds the word. With the deposit, the last flag a narrow block drops. |
| House with an arrow leaving it | **outdoor flag** (`OutdoorIcon`) | v18.2.0. The booking's seating preference is outdoor (the terrace). As the indoor flag. |
| Alert triangle on a block's rail, or "Wanted indoor" in amber on a List card | **seated outside its zone** (`offZone`, `booking-logic.js`) | v18.3.1. The party asked for indoor (or outdoor) and holds tables that are not all there, because a preference is a wish: the preferred zone is tried first, the other when it is full. The block's zone flag becomes the alert mark, named "Wanted indoor, seated outdoor"; the save that put it there says "Seated outdoor: indoor was full." when the app chose the tables (not for tables picked by hand). |
| Padlock | **locked flag** (`LockIcon`) | The optimiser will not move it. Every walk-in, every drag-drop and every Assign sets this. Since v18.3.2 an edit that moves only its time keeps its tables too (`tablesKept`): a party in the way is moved, or the save is refused by name. |
| "Unlock", with the padlock, on the status card | **Unlock** (`unlockOffered`, `lib/booking-logic.js`; `planUnlock`, `lib/manual-assign.js`; App's `unlockBooking`) | v18.17.0. Takes the lock off a confirmed or pending booking and hands it back to the optimiser: on a day the Optimiser owns it gives its tables back and is placed again at once, around everybody else (keep the day), otherwise it stays put until the next Reshuffle. Undoable. Never offered for a seated party. Refused, in the saves' "Not enough capacity" sentence, when handing the tables back would leave a party without one (a lock can hold a party where the optimiser never would). |
| Crossed circle | **repeat-no-show flag** (`NoShowIcon`) | 2+ past no-shows on that phone number. |
| Two offset bars | **overstaying flag** (`OverlapIcon`) | This party is sitting into the next booking's slot. |
| Two overlapping squares | **double-booked marker** (`ClashIcon`) | Another booking claims this table now. Outranks the overstay warning. |
| 5px stripe inside a red-bordered block | **clash band** (`ClashBand`) | Spans the exact minutes both bookings claim. Its right edge is the minute the earlier booking ends. Sits lower on a two-line day, clear of the time. |
| The dark "20:30" pill on a block | **start-time chip** | Always shown on a confirmed or pending block: beside the name when *every* such block that day has room (`chipRoomFor`), on line 2 when not. |
| "Larger text" in Settings → App | **Larger text** (`largeText`, `TL_LARGE`) | v18.14.0. This device only. Bigger names, times and table numbers on the Timeline, with 52px rows in place of 44. The print sheet is not affected. |
| "Tint indoor tables" in Settings → App | **Tint indoor tables** (`indoorTint`, `--tl-indoor-bg`) | v18.14.0. This device only, on by default. A pale shade of the indoor purple behind the indoor rows and their table numbers. Not on the printed Timeline. |
| An empty quarter hour on the Timeline lit pale blue, with a chip beside it holding the table's number and a time | **cell marker** (`CellMarker`, `CellChip`, `TimelineView.jsx`; `cellOffer`, `lib/cell-offer.js`) | v18.16.0. An empty cell starts a booking: the form opens at that time with the table as the preferred one (the star), so the optimiser still seats the party. A mouse sees the marker on hover and a click opens the form; on a touch screen the first tap shows it and a second tap on it opens the form. Not offered over a booking, a waitlist ghost or a blocked span, past the day's last start, or on a closed day. **From the keyboard it is `N` with a block focused**: a new booking on that block's table, right after that booking (`nextFreeAfter`; when the day has no such time left, the plain new booking). |
| "Tap an empty cell to book" in Settings → App | **Tap an empty cell to book** (`cellBook`, `mgt-tl-cellbook`) | v18.16.0. This device only, on by default. Turns the cell marker off, for a screen where a touch on the empty grid should do nothing. |
| "Vibrate on drag" in Settings → App | **Vibrate on drag** (`pulse`, `lib/haptics.js`) | v18.14.0. This device only, on by default. A short buzz when a dragged block lifts and when it lands on another row; in a time drag (v18.16.0), on each quarter it steps to and when the new time lands. Hidden where the browser has no vibration (iOS). A tablet with no motor shows the switch and stays still. |
| "Drag hold" (Short · Normal · Long) in Settings → App | **Drag hold** (`dragHoldMs`, `lib/drag-hold.js`) | v18.17.0. This device only. How long a finger holds a Timeline block before it lifts to be moved: 600, 800 or 1000ms, Normal the default. The status card still opens at 400ms first. A mouse drag starts on movement and never waits for it. |
| A block with the name above and the time under it | **two-line block** (`twoLineBlock`) | v18.14.0. A confirmed or pending block on a day that cannot fit the chip beside every name. The name gets the whole line. Seated and completed blocks stay on one line. |
| The `=` handle at the block's right edge | **assign handle** (`AssignIcon`) | Opens manual table assignment. A real `<button>`, sibling to the block's button wrapper. |
| Dimmed, semi-transparent block | **waitlist ghost** (`WaitGhost`, `waitGhosts`) | A waiting party a table would fit. Tap to book. Dashed at 0.4 when it needs a re-optimise. |
| Faint tail after a block | **turnaround tail** | The `TURN_BUFFER` minutes the table stays unavailable. |
| Vertical line that moves | **now-line** | Current time. |
| "2x · Whole day" / "1x" between − and + | **zoom reset** (`TimelineZoomControls`, `zoomLevel`) | v18.14.0. "Whole day" while zoomed, because a press brings the whole day back. "1x" when it is already showing. Since the v18.16.0 follow-up the level is always on it ("1.5x · Whole day"), in a box as wide as "2.5x" so − and + stay put. |
| "13:00" labels across the top | **hour pill** (`--tl-hour-pill`, `hourLabel()`) | The grid header. Same pill the block's start-time chip uses. |
| The strip of hours that stays at the top while the rows scroll under it | **sticky ruler** (`ruler`, `syncRuler`, `TimelineView.jsx`) | v18.14.0. Sticks to whatever scrolls, so it holds with Lock navigation on or off and in split view. Carries the hour pills and the now-pill, and follows the grid sideways. |
| "Follow" / "Following" button | **follow** (`followNow`) | Auto-scrolls and zooms to the current time. Today only. |
| "Optimiser: ON/OFF" button | **optimiser toggle** | Today only, after the **Reshuffle button** (v18.18.0). See §8 on the spelling. |
| "Reshuffle" at the left of the Timeline's toolbar, grey or orange | **Reshuffle button** (`OptimiserControls`; `reshuffleOffer`, `lib/booking-logic.js`; App's `openReshuffle`, `forceReshuffle`; `planReshuffle`, `lib/manual-assign.js`) | Re-seats the day's unlocked bookings in one fresh pass, after the **Reshuffle confirm**, and the Undo pill takes it back. Since v18.18.0 on today and every later day, whatever the Optimiser switch says (never a past day), first in its row, before today's optimiser toggle; grey, and orange on today with the Optimiser off or while the **inefficiency section**'s check fires. Away from today the confirm names the day ("Reshuffle all bookings on Sun 22.11?"). `R` does the same, on the same days. v18.18.0: it asks **Move tables** (`bookingAssign`) before the confirm opens, as a drag, Assign and Unlock do, and so do the inefficiency section's Reshuffle and `R`, because all three go through `openReshuffle`. |
| A save that leaves everybody else where they were | **keep the day** (`applyOptKeep`, `lib/booking-logic.js`) | v18.17.0. On a day the Optimiser owns, a save places the new or changed party around the others, and moves somebody else only when their tables stop suiting them or when that is the only way to seat everyone. Reshuffle is still a full fresh pass. The toast says "Tables re-optimised." only when somebody else moved, "Booking saved." otherwise. |

---

## 6. The floor plan

| What you see | Correct term | What it does |
|---|---|---|
| The drawn room | **floor plan** (`layout.floorPlan`) | Tables, walls and doors, in cm. |
| One drawn table | **table glyph** (`TableGlyph`, `FloorGlyphs.jsx`) | Shape, size, rotation, per-side chairs. Operable — Enter/Space when it has an `onClick`. |
| The colour filling a table | **occupancy fill** | seated · confirmed · pending · free · blocked, at the selected minute. |
| The small white mark under a table's id | **status mark** (`StatusIcon`, v17.15.7) | The occupant's status as a SHAPE, so the fill is never the only signal. Drawn only where the fill names a status — never on blocked, free or resetting. |
| Diagonal hatching | **blocked** | A table block covers this minute. |
| The scrolling ruler under a fixed centre marker | **time axis** (`TimeAxis.jsx`) | Scrub the day. Snaps to 15 min on idle; tap to scroll a time to centre. Opens on now today, and on the day's first booking any other day (`firstStartOf`, v18.2.0 phase 67). |
| The pill in the middle of the header row | **selected-time badge** | The minute the fills are drawn for. Sits exactly on the axis's centre marker. |
| "Now" button | **now button** | Jumps the selection to the current minute and re-centres the tape. Today only. |
| seated / confirmed / pending swatches, top right | **legend** | What the fills mean. Each chip carries its status mark, because the room draws one. The three are the complete set a table can show. |
| "free in about N minutes" pill | **freeing-soon pill** (`freeingSoon`, `freeSoonWindow`) | A table about to turn over. |
| Dashed muted outline | **resetting** | The table is inside its turnaround buffer. |
| "until 19:30" under a free table | **free-until label** (`freeWindow`, `lib/plan-avail.js`) | v18.2.0. How long a free table stays free at the selected minute. Nothing when it is free to closing. Behind **Table availability** (Settings → App, per person, on by default). |
| Dashed amber outline, amber "until …" | **too short for a walk-in** | v18.2.0. The table is free, but not for a default-size walk-in's visit plus the turnaround — the walk-in form's "busy". The Walk-in here offer reads the same answer, so it is not offered there. |
| "Walk-in here" in the tap popover | **walk-in shortcut** | Offered on **free** tables today only. |

---

## 7. Modals, popovers and toasts

The distinction is load-bearing: a **modal** is a dialog (scrim, focus trap,
`role="dialog"`); a **popup** is not, and must not claim to be.

| What you see | Correct term | What it does |
|---|---|---|
| Blurred backdrop + centred card | **modal** (`Overlay`, `atoms.jsx`) | Every modal in the app — see the note below. |
| Full-screen sheet on a phone | **sheet** | `Overlay`'s `<600px` branch. No scrim, so no backdrop-click — the footer button is the only exit. |
| Buttons pinned at the modal's bottom | **footer slot** (`footer={…}`) | Body scrolls above it. |
| "Unsaved changes", with **Discard** and **Keep editing** | **discard confirm** (`discardModal`, `App.jsx`) | The one confirm nobody asked for: closing a surface with a draft raises it. Keep editing is the solid blue on the right, and Enter, Escape and a tap outside all take it. Discard is the red on the left. Six surfaces share it. |
| A saturated button that commits or destroys — Save booking, Seat, Block, Delete, Discard, No show | **solid button** (`mkSolidBtn`, v17.15.0) | `mkBtn`'s counterpart for an action with consequences. `background` is required, so nobody answers the colour question by accident. Twelve hand-written copies before it, which had already produced one live disagreement: "No show" wore two different oranges. |
| A pale button with a thin edge and grey words — Back, Close, a day arrow, the header's gear and search, Follow while it is off | **quiet button** (`BTN.quiet`; `mkBtn()` with no fill) | v18.14.0: every secondary grey in the app, one look: the field's pale fill and edge, `--text-secondary` words, no shadow, same size. The FILL decides, in `mkBtn` and `mkSolidBtn`, so `cond ? solid : BTN.quiet` carries its ink, edge and shadow with it. |
| The red button that deletes, removes, voids, unblocks or clears, with a bin on Delete and Remove | **destructive button** (`mkDangerBtn`; in a confirm dialog `mkDangerConfirm`; the bin is `TrashIcon`) | v18.2.0 phase 62: ONE solid red (`--app-danger-solid`), at rest and armed; a two-tap confirm changes only its label ("Confirm — delete"), and for half a second after that a second tap does nothing, as for a confirm dialog's action once the dialog appears (v18.14.0, `lib/arm-guard.js`). The editors' small icon-only ×s are the quiet exception: **editor ×** (`mkRemoveX`, phase 63), the danger tint, named for the item it removes. |
| Which surface Escape closes | **modal stack** (`useModalStack.js`, `MODAL_Z`) | One ordered stack replacing eighteen visibility booleans. `MODAL_Z` **is** the z-order as data; `topModal()` is what Escape acts on. Read state as `modalOpen.<id>`, write via `setModalFns.<id>` — both generated from `MODAL_Z`, so a surface without a rank has no setter and no Escape action, and `tests/modal-stack.test.js` fails the build. |
| Small popup over a block or table | **quick-status popup** (`QuickStatusPopup.jsx`) | Right-click / press-and-hold. Status changes during service. Paints `--tl-popup-scrim`, not `--scrim`. v18.2.0: also opened by a List card's ⋯, where it adds **Delete** and is `startArmed` (focus moves in, Esc closes, focus returns), and leaves out what the card already offers (`omitStatus`, `omitNoShow`, phase 60). |
| The centred card and scrim a popup sits in | **popup shell** (`PopupShell`, `atoms.jsx`) | v18.3.0. The one shell the quick-status popup, the split menu and the Plan view's table popover (`TablePopover`) share: a body portal on `--tl-popup-scrim` at z=300. It animates out through `ModalPresence`, and while it leaves it lets taps through to what is underneath. |
| "⋯" at the end of a List card | **more actions** (`MoreIcon`, ListView's `menuFor`) | v18.2.0. Opens the quick-status popup for that booking. The card itself shows only Assign, No show when due, and the **next step** (`nextStatusOf`); the popup offers neither of those again (phase 60, ListView's `cardActionsOf`). |
| "Note — Maria López" over a party just seated | **seat note** (`SeatNoteModal.jsx`, modal id `seatnote`) | A booking's notes, put in front of whoever seats the party (v18.0.0 session 7). Raised by every seat — the quick-status popup, the List card, the S key and the form's Save — never by a walk-in. One button, Done. |
| The booking form | **booking form** (`BookingFormModal.jsx`) | New and edit. Controlled — state lives in `BookingApp`. |
| "No table for 8 at 21:00", four times and Add to waitlist above a form's buttons | **availability line** (`AvailLine.jsx`; the times are `lineTimes`, `booking-logic.js`) | v18.14.0. The booking form's and the walk-in's answer on whether a table is free, in the footer so it stays on screen with the keyboard up. A tap on a time changes the form's time, and today it offers only times still ahead. Add to waitlist is for a new booking. One row on a tablet; where it wraps the buttons stretch edge to edge, and on a phone Add to waitlist is a full-width bar under the times. A picked or kept table that Save will refuse shows Save's own sentence instead, in amber. Save stays the final check. Before it, the walk-in form's **availability banner** (`AvailBanner.jsx`) was the booking form's too. While a refused answer is re-checked it keeps its band and reads "Checking the tables…"; a check quicker than that leaves the line as it was until the new answer replaces it (v18.19.0). |
| The walk-in form | **walk-in form** (`WalkinForm.jsx`) | |
| Table picker with Swap busy | **manual assign** (`ManualModal.jsx`) | Pin a booking to chosen tables. Busy tables are pale red and readable (v18.14.0); with Swap busy on, a party that can move shows amber at full strength. |
| From/To over a table | **table block editor** (`BlockModal.jsx`) | Makes a table unavailable for a window. |
| Search over all dates | **find a booking** (`SearchPanel.jsx`) | `/` shortcut. Jumps to the day and focuses the card. Since v18.2.0 its results are columns: on a tablet one line per result (date · time · name · guests · phone · status) in a 720px card; on a phone two lines, with the columns still aligned. |
| Week / Month popover | **More** (`WeekView.jsx`) | `M`. Opened from Summary's More button. Week · Month · Stats. The Month's blue shading is the day's covers against the month's busiest day, with a "Fewer covers ▭ More" key under the grid (v18.2.0); its cells are opaque (`--bg-cal-cell`), so nothing behind the popover tints them. On a tablet it hangs from the top like Settings (`anchor="top"`, phase 61), so switching mode moves only its bottom edge. Stats' five tiles sit five across on the card and three over two on a phone, and its table usage draws table badges, a table the layout lacks dashed (phase 74). |
| "That table is still occupied" before a party is seated | **seat-clash confirm** (`SeatClashModal.jsx`, modal id `seatclash`) | Asked when the table you are seating a party onto still has a seated party at it (v18.0.0 session 8). Three answers — *Complete them & seat* · *Seat anyway* · *Back* — because refusing outright is wrong (most evenings the previous party has left and nobody tapped Complete) and seating silently is the bug. Escape and the backdrop mean Back. Raised from both seating doors through `seatClashParties` |
| The clock-with-a-backwards-arrow button in the booking form's footer | **History icon button** (`HistoryIcon`, `Icons.jsx`) | Opens the history popup (v18.0.0 session 8). Icon-only since session 8 — it was the words "History (4)" and took the width of three controls in a footer that also holds Book again and Delete. The COUNT moved into the accessible name ("History, 4 entries") and the tooltip, so nothing was lost by dropping the text |
| Per-booking audit trail | **history popup** (`HistoryPopup.jsx`) | |
| The green "Book again" button, with a calendar and a return arrow | **Book again** (`bookAgain` in `App.jsx`, `againDraft`, `bookAgainOffered`; mark `BookAgainIcon`) | A new booking for a guest who has been, opened pre-filled from their visit (guest, size, plan; never the note, deposit or occasion tags) with the title "Book again". Offered for a SEATED or COMPLETED booking only (`bookAgainOffered`, every door asks it). Its doors (v18.19.0): the edit form's footer and `B` there; the card a hold or right-click opens on a Timeline block or Plan table, which is also the List card's ⋯; and a COMPLETED List card's next-step slot (its ⋯ then leaves it out); `B` on a selected List card or a focused Timeline block; and beside each seated or completed result in Find a booking (a column every row keeps while any result offers it; under the result on a phone). |
| Dot + popover in the header | **connection status** (`ConnectionStatus.jsx`) | Green/amber/red. Lists connected devices and the signed-in email; holds Log out and Reconnect now. It ends the header's controls on a tablet and its title row on a phone (v18.2.0 phase 79). On a PIN device Log out is **Lock** (v19.0.0). |
| "Ana · Lock" beside the dot | **who's-on chip** (`WhoChip.jsx`) | v19.0.0, on a PIN device only: who the app is signed in as, and one tap to lock it. The lock screen then says "Locked by Ana"; anybody on the device unlocks it with their PIN, and Ana gets back exactly what she left. |
| Floating message, bottom centre | **status toast** (`StatusToasts.jsx`) | **One slot** — the highest-priority live toast only, crossfading in place. `role="status"`. |
| The same pill saying the app would not do something | **refusal toast** (`RefusalToast.jsx`) | The answer to a tap or key the app refused: a missing permission, ⇧D under Automatic dark mode, Seated with no table, and (v18.4.6) Print in an iPhone or iPad Home Screen app, where iOS ignores the print call: "Printing isn't available in the Home Screen app. Open the app in Safari to print." (`printOrReport`, `lib/print-end.js`). Its own layer, above every modal and popup, for 3.5s. Takes no taps. |
| "Booking cancelled · Undo" | **undo pill** | The one toast you act on. `undoSecs` in settings. Since v18.14.0 also after a drop, the picker's Assign and Reshuffle, carrying the action's own sentence, armed when the write lands (`saveMove`). Undo puts back every party the action moved. v18.16.0: a pill can gain a clause after it is up (`noteUndo`), for what is learned when the write lands: " · reply drafted" (see **moved reply**). |
| "Nothing booked for this day yet" + two buttons | **empty-day prompt** (`EmptyDay.jsx`) | Renders **nothing** on a closed day — the strip's closed-day section is that case's empty state. |
| "MGT Bookings hit an error" + Try again / Reload app | **error screen** (`ErrorBoundary.jsx`, v17.16.0) | What the app shows instead of a white screen when a render throws. Deliberately **not** a modal: there is no app behind it to dim, so it is a plain centred card on `--bg-app` with no scrim and no `Overlay`. Not a live region either — it moves focus instead. |

### What `Overlay` actually is

`Overlay` (`atoms.jsx`) is **the component that turns content into a dialog**.
You give it children and it supplies everything a dialog has to have. Not a
styling wrapper — most of what it does is invisible until it's missing.

It owns seven things, and the point is that no call site has to remember any of
them:

| It supplies | Why it can't be left to the call site |
|---|---|
| The **scrim** and its blur | The blur budget is capped at 4 simultaneous instances (a real tablet perf bug at 51). One owner, one count. |
| **Sheet vs card** | `<600px` renders a full-screen sheet that slides up; above that, a centred card that fades and scales. One breakpoint, not twelve. (The WA sandbox adds a third mode — see §10.) |
| `role="dialog"` + `aria-modal` | Without them a screen reader isn't told anything happened. |
| The **accessible name** | Resolved from the DOM — `ModalTitle`'s `<h2>`, else the first heading, else `"Dialog"`. A prop was written and thrown away: it would need to stay correct at twelve call sites, and `aria-labelledby` pointing at a missing id leaves the dialog **nameless**, which is worse than not trying. |
| **Focus in, focus back** | Focuses the dialog container itself — not the first input (pops the tablet keyboard) and not the first button (puts a destructive action one Enter away). Restores focus to the opener on close. |
| The **focus trap** | Tab stays inside. |
| The **pinned footer** (`footer={…}`) | Body scrolls, actions stay put. Mobile gets a sticky bar with safe-area padding. |

**What it deliberately does *not* own: Escape.** `useKeyboardShortcuts` handles
that app-wide, acting on the top of the modal stack via `escapeAction`. So a
guarded close — the "Unsaved changes" confirm — must be named there too; wrapping
`onClose` at the mount site is a back door Escape walks straight past.

**Why "every modal uses it" is enforced structurally.** The check is
`var(--scrim)` may appear in **exactly one file** (`tests/a11y.test.js`), not
"every modal has a dialog role". `ReminderEditor` spent eleven versions off
`Overlay` for a plausible-sounding reason — it renders at z=250, the scrim is
200 — which was false: the discard confirm sits at **z=260** on `Overlay` by
wrapping it in a positioned div, because `position` + `z-index` makes a stacking
context. It lost five guarantees nothing on screen reveals. A role-based
assertion would have caught none of it, because the file wasn't a modal that
forgot its role — it was a modal that had left. **To stack above another modal:
wrap `Overlay` in a positioned div. Never hand-write a scrim.**

A **popup** is not this. The quick-status popup and the split menu paint
`--tl-popup-scrim` and have no focus trap — so they must not claim `role="dialog"`,
for the same reason the connection popover carries `aria-haspopup` but not
`aria-modal`. Claiming a guarantee you don't provide is the defect.

---

| "How much of it did this bill use?" | **redeem prompt** (`VoucherRedeemModal.jsx`) | Raised BY a completion, the way the kitchen confirm is raised by a save. Three exits: redeem, complete without using it, or Escape (which completes nothing). |
| The "Gift voucher" field in the booking form | **voucher picker** (`VoucherPicker.jsx`) | Attaches a voucher to a booking. **Attaching is not redeeming** — it writes `booking.voucherCode` and moves no money. |

## 8. Domain concepts

Where the real ambiguity lives.

| What you see | Correct term | What it does |
|---|---|---|
| "Optimiser: ON" in the UI | **optimiser** (UI) / **optimizer** (code) | **A deliberate split.** UI copy is British (`Optimiser`, `Auto-optimiser`); every identifier is American (`autoOptimizer`, `optimizerActiveFor`, `settings/optimizer`). Don't "fix" either side. |
| Tables rearranging themselves | **reshuffle** (`bookingsAfterAction`, `applyOpt`) | The optimiser reassigning tables to fit more in. Never touches seated or `_locked` bookings. One that moves nobody says "No tables needed moving." |
| "Daily cutoff" in Settings | **cutoff** (`settings/optimizer.cutoff`) | The hour the optimiser stops acting on today. Off at 15:00, back on at the new day. |
| A party that walked in | **walk-in** | `_manual: true, _locked: true` — immune to the optimiser. |
| The ⏳ N badge in the date-nav row | **waitlist** (`useWaitlist.js`) | Parties waiting for a table, FCFS by `createdAt`. A party being booked is **held** (v18.4.8): off the badge, the panel and the timeline on this device from Save until its booking lands, and back if the booking is discarded. |
| A waitlist party matched to a table | **waitlist match** (`placeWaitlist`, `lib/waitlist-match.js`) | The zone the party asked for first (the entry's `preference`, "Indoor" / "Outdoor" on its row), the other zone when it is full (v18.3.1: a preference is a wish; v18.2.0 phase 68 had it strict). **Sequential, not parallel** — each match is held as a synthetic locked booking the next scan sees. |
| "Separation between bookings" | **turnaround buffer** (`TURN_BUFFER`, `padEnd`) | Minutes a table stays unavailable after a party leaves. Off by default. **Placement only** — it never makes an already-booked day report clashes. |
| Tables that can be pushed together | **join group** (`joinGroups`) | Which tables are physically adjacent. A table belongs to at most one. |
| A run of joined tables used as one | **combo** (`VALID_COMBOS`) | **Derived** from join groups, not hand-listed. Every contiguous run of ≥2. |
| A combo spanning two groups | **mega combo** (`megaCombos`) | Declared by hand, appended to the derived list. |
| A table's full run | **cluster** (`CLUSTERS`) | The ≥2 run containing it, else itself. |
| Indoor / outdoor | **zone** (`ZONE_OF`) | Purple indoor, teal outdoor. |
| "Tables picked together" in Settings → Layout | **pick rules** (`pickRules`, live as `PICK_RULES`; asked through `pickBlockedBy`) | Two tables (the Pair) a host can pick by hand in one set only with the tables under Needs. Enforced by the table picker and the walk-in form; a set that is a declared combo is let through. |
| "Table priorities" in Settings → Layout | **priorities** (`PRIORITIES`) | The optimiser's heuristics as data — size bands, combo rules, anchors, swap rules. |
| "Party of 3 to 4" in Table priorities | **size rule** (a band, `priorities.bands`, read by `findBest`) | One rule per range of party sizes. The first rule that covers a party's size is the one used; a size with no rule gets the smallest free single table that seats it, else the best joined tables. |
| **Prefer** in a size rule | **preferred tables** (`band.prefer`) | Ranked tables tried first: the first that seats the party, suits its zone and is free is taken, and the search stops there. Not the booking's own preferred tables (★ in the form), which are tried before any rule. |
| **Avoid** in a size rule | **avoided tables** (`band.avoid`) | The last single tables tried, after every other single; with the switch off they still come before joined tables (measured, v18.18.0). They can be part of joined tables. |
| **Try first**: Table order · Indoor · Outdoor | **zone order** (`band.zoneOrder`) | Which zone's single tables come first, for a guest with no zone wish. A guest who asked for indoor or outdoor only gets tables in that zone. |
| "Then try joined tables before other single tables" | **joined first** (`band.combosFirst`) | After Prefer: on, joined tables before the other single tables; off, the other single tables (Avoid last of them) before joined tables. Worded so in v18.18.0; it read "Try joined tables before single tables", which hid that Prefer comes first either way. |
| "No table outside Prefer seats 3, so this changes nothing here." under that switch | **"changes nothing" note** (`joinFirstMatters`, `booking-logic.js`) | v18.18.0. Shown where no table outside the rule's Prefer list seats its smallest party, so the switch cannot change any party's tables. Eases in and out as Prefer or the sizes change. |
| **Combo preferences** in Table priorities | **combo rules** (`priorities.comboRules`) | Which joined tables come first, by party size: higher priority first, "avoid" ones only when nothing else fits. |
| **Cross-zone combos**: Anchors · Require | **anchors**, **mixed require** (`priorities.anchors`, `priorities.mixedRequire`) | Anchors are ranked tables favoured inside an indoor + outdoor join; such a join is placed automatically only when it holds every table under Require (none chosen = any). |
| **Swap rules**: "Free 9 from a party of 4 for a party of 3" | **swap rule** (`priorities.swapRules`) | When the two parties overlap, the table goes to the smaller one and the bigger one moves, only if nobody loses a table. |
| ⋮⋮ at the start of a rule, a table or (as the chip itself) a ranked chip in Settings → Layout | **drag grip** (`gripProps`, `useDragReorder.js`; `GripIcon`) | v18.19.1. Drag it to move the item; the list saves the new order on release. ↑/↓ on the focused grip moves it one place. Tables move only among their own zone, and a join group's chips only inside that group. |
| "Size rules reordered · Undo" or "General · Daily cutoff changed · Undo" in the middle of the Settings footer, Close on its right | **Settings Undo pill** (`SettingsUndoToast`; `useSettingsUndo`; `lib/settings-undo.js`, `lib/settings-undo-labels.js`) | v18.19.1 for Layout, v18.20.0 for every tab. Takes back the last change made anywhere in Settings, one step a press, back to when Settings opened; it names the step the next press takes back, with its tab first while you are on another. Taps on one control in a row are one step. Stays until Settings closes, which forgets the steps. If another device has changed that setting since, it says "Changed on another device, can't undo", drops that setting's steps and keeps the rest. Ctrl+Z / ⌘Z does the same. Not undoable: Delete customer, Issue voucher, Backup, the log, Remove person and invitations, WhatsApp's Disconnect. |
| Afternoon / Evening | **day shift** (`settings/dayShifts`) | The split hour the summary counts against. |
| "4 guests", "1 guest" — a party's size | **size** / **covers** (`guestsLabel`, `booking-logic.js`) | `size` is one booking's party, and the screen says it one way: **"N guests"** (v18.2.0; it said "4 pax" on twenty-one lines). **Covers** is the day's total served (the Summary, the Month view, the Day sheet's head). "Party of N" stays in sentences ("Party of 6 won't fit at 3"), where it is the noun, not the label. In a booking's ROW the size is the **size ring** (`SizeRing`, the number in an 18px circle, titled "N guests"): the List card, a timeline block, a waitlist ghost, and the Plan view's table popover (v18.2.0 phase 43, which printed "Name (2)"). Never "(N)". The number and the word never part across lines (a no-break space, phase 54; since phase 77 every other count on screen too, through `countLabel`). |
| "Default length of new bookings by party size" | **duration tiers** (`DUR_TIERS`) | Size → default duration, plus a catch-all. |
| An amber card border and "N min late" | **running late** (`lateState`) | `null` → `"warn"` → `"noshow"` against the configured thresholds. Today only. |
| A weekly booking | **standing booking** / **recurring rule** (`useRecurring.js`) | The **rule** lives in `recurring`; each generated booking is an **occurrence** in `/bookings` with a deterministic id. Off by default. A paused rule looks like a paused reminder: its words faded and a "Paused" tag (v18.2.0 phase 55). |
| A returning guest, matched by phone | **customer** (`customerIndex`) | **Derived from bookings** — there is no customers collection. |
| A returning guest with no phone | **linked guest** (`guestId`) | Minted only when a human picks an existing phone-less guest from the name dropdown. Never merges by accident. |
| "Data removed" | **anonymised booking** (`anonymized`) | Deleting a customer keeps the stats and wipes the identity. |
| "Tags" section at the top of Settings → Customers | **tag list** (`settings/tags`, `lib/tags.js`, `TagListEditor.jsx`) | v18.5.0. The fixed list of tags a booking can carry, in two kinds: **guest tags** (about the person) and **occasion tags** (about one visit). Seeded with Allergy, Vegetarian, Vegan, Gluten-free, VIP and Birthday, Anniversary. A booking stores a tag's id, so renaming a tag renames it everywhere, and a removed tag stops showing on the bookings that carried it. Editing needs `settingsWrite`. |
| "Guest tags" chips in the booking form and in an opened customer; the words on a List card, e.g. "Allergy · VIP" | **guest tag** (`guestTags` + `guestTagsAt`, `guestTagMap` / `bookingTags` in `lib/customers.js`, `TagChips.jsx`) | v18.5.0. A tag about the PERSON. It follows the guest: tapped on one booking, it shows on all of theirs, past and future. A guest is whoever shares the phone number, or was joined from the name list; a booking with no phone that was never joined keeps its tags to itself. Stored as a dated statement on ONE of the guest's bookings, and the newest statement is what they have. Shown in the form, on the List card, in Settings → Customers, on the seat note, on the printed day sheet and in a timeline block's title. Erased by Delete customer. The history and the activity log say "guest tags updated" and never which. |
| A row of tag chips above the List's cards, e.g. "Allergy 2 · Birthday 1" | **tag filter** (`listTagFilter` in App, `filterByTags` / `dayTagChips` in `lib/tag-filter.js`) | v18.5.1. Narrows the List to the viewed day's bookings with ANY chosen tag, guest or occasion. One chip per tag somebody on the day has; the number is the bookings still to come or seated. Kept from day to day, cleared by a reload; a chosen tag nobody has that day keeps its chip so it can be switched off. ↑/↓ skip the hidden cards. |
| "Allergy", "VIP"… beside All / Regulars / No-shows in Settings → Customers | **customer tag filter** (`filter` = `"tag:<id>"` in `CustomersSettings.jsx`, `guestTagChoices` / `customersWithTag`) | v18.5.1. Shows the customers with that guest tag. One at a time, like the three beside it; only a tag somebody has gets a chip; occasion tags are not offered. |
| A tag's name typed into Find a booking | **tag search** (`searchBookings`' `tags` argument, `lib/customers.js`) | v18.5.1. Three or more letters of a tag's name match every booking carrying it, on any date, beside the name match. A result that matched by tag has the matching tag's name under the guest's name (`matchedTagLabels`). Digits are still a phone search. |
| "Occasion" chips in the booking form; the words after the guest tags on a List card, e.g. "Birthday" | **occasion tag** (`tags`, `bookingTags`) | v18.5.0. A tag about ONE visit. It stays on the booking it was tapped on: Book Again does not copy it, and a standing booking's next week does not have it. Named in the history line ("occasion tags: Birthday"). Erased by Delete customer. Since v18.11.0 a WhatsApp message that names one ("es un cumpleaños") switches it on in the draft (`draftData.occasions`): the model may answer only with the restaurant's own occasion tags. Guest tags are never read from a message. A party put on the waitlist keeps its occasion tags (the waitlist row names them) and Book brings them back. A change request naming one ("it's our anniversary") lists it in the request banner, and Apply changes adds it to the booking's occasion tags. |
| The green dot / amber dot / red dot | **connection state** | Green connected · amber **connecting** (never handshaked) · red lost. The three are distinct on purpose. |
| Other devices in the popover | **presence** (`usePresence.js`) | Ephemeral, per-connection. A device is "connected" only inside a 150s staleness window. |
| "MGT Bookings" vs "Me Gustas Tú" | **app name** (`APP_NAME`) vs **restaurant name** (`settings/general.restaurantName`) | Two different things, and confusing them has shipped a bug (v17.15.2: the printed day-sheet footer built the app's name out of a restaurant setting). `APP_NAME` is one constant in `lib/constants.js`; the restaurant name is configurable and seeds from the tenant profile. A fallback from one to the other is fine; a **composition** of the two is not. |
| Settings → General → Restaurant → **Time zone**, "Atlantic / Canary UTC+1" | **restaurant time zone** (`settings/general.timeZone`, seeded from the tenant's `profile.timeZone`; `setTimeZone` / `wallClock` in `lib/day.js`; `TimeZonePicker.jsx`) | v18.15.0. Where the restaurant is. Every "now" and "today" in the app (the now-line, late warnings, auto-extend, today's date, the log's and history's times) is read in this zone, so a device elsewhere shows and writes the restaurant's clock. A booking's own date and time are the restaurant's wall clock and never move with it. The server reads the same setting for the WhatsApp drafts' "today". Not "timezone" (one word) on screen, not "locale". The picker's ▾ turns up while its list is open (v18.18.0). |
| "Canary time", small, beside the viewed date | **clock note** (`clockNote` in App, `zoneNote`, `lib/time-zones.js`) | v18.15.0. Shown only while THIS device's clock reads differently from the restaurant's (offsets compared: a device in Lisbon or London shows nothing next to the Canaries), so somebody abroad knows the now-line and every time on screen are the restaurant's. Its tooltip names the zone and its offset. Not a warning, and it has no ✕. |
| Which restaurant this build is for | **tenant** (`VITE_TENANT`, `src/tenants/<slug>.js`, `profile`) | One module per restaurant, exporting `{ firebaseConfig, profile }` — the profile carries `slug`, `name`, `locale`, `waContext`. Selects the PRODUCTION project only: `import.meta.env.DEV` still forces the one shared DEV sandbox, whatever the tenant. Shown in the boot banner beside the DEV/PROD badge. |

---

| Settings → Admin → **Open the log**: every change, who made it, and when | **activity log** (`/activity`, `ActivityLogModal.jsx`, modal id `activity`; `lib/activity.js` decides what each entry SAYS, `hooks/useActivityLog.js` writes and reads it) | One entry per thing that happened — a booking's own history entries, deletions, voucher movements, settings changes, sign-ins (v18.0.0 session 8). Create-only: an entry cannot be edited or deleted, and is pruned by an admin after 12 months. **Guest names are not stored in it** — the text holds `{b:<id>}` tokens resolved against the live bookings list, so an anonymised booking reads "Data removed" with no pass over the log, and only a DELETED booking's entry carries a name (plus an indexed `guestKey`, which is how erasure finds it). Readable by any signed-in account, because root `.read` cascades — the panel says so rather than implying otherwise. **Since v18.2.0 a booking row leads with the booking's current name** ("Anna Priks · created"), resolved at display from the id the entry carries (`rowText`) — the text itself is still only the action |
| A log row the app made rather than a person | **Automatic entry** (`auto: true`) | The optimiser re-placing tables, the close-time auto-complete, a silent write. A reshuffle is ONE row ("2 bookings re-placed"), not one per booking, and the per-minute overstay extension is not recorded at all — a duration-only change touches neither a booking's history nor its tables, which are the only two things the log reads |
| "Move the rest of this voucher?" after a visit is completed | **carry prompt** (`VoucherCarryModal.jsx`, modal id `vouchercarry`; `carryTarget`, `lib/vouchers.js`) | Offers a voucher's leftover balance to the same guest's next live booking (v18.0.0 session 8). Raised after the redeem prompt is answered and its write dispatched — on BOTH answers, since "Complete without using it" leaves the whole balance behind. It prefers the booking made by Book Again from this visit, else the guest's earliest later one, and never a booking that already carries a voucher. *Move it* attaches the number (attaching is not redeeming); *Not now*, Escape and the backdrop leave it open and attachable by hand. This is the answer to "what about Book Again from a seated booking" — the code cannot be copied while the visit still holds it |
| The "Copy" button beside a voucher number | **Copy** (`CopyBtn`, `VouchersSettings.jsx`) | Puts the formatted number on the clipboard, in Settings → Vouchers and on the "Issued …" confirmation (v18.0.0 session 8). A TEXT button, not an icon: the usual copy glyph is two overlapping sheets, which is `ClashIcon`'s silhouette, and that mark is an identity in the notification strip's tally. The word and the name change together ("Copy" → "Copied"), which keeps Label-in-Name true in both states |
| A gift voucher's number | **voucher code** (`normalizeCode`, `lib/vouchers.js`) | The child key of `/vouchers/{CODE}`, so uniqueness is a property of the storage. Generated codes avoid `0/O` and `1/I/L`; a manual code is stored exactly as typed. |
| A voucher that has been taken out of use | **voided** (`status: "void"`) | Not deleted — deleting would free the number for re-issue. **A voucher is never deleted anywhere in the app.** |
| A completed booking whose voucher was never recorded | **unsettled** (`isUnsettled`, `UnsettledBanner.jsx`) | Reached by the close-time auto-complete (nobody is there to answer) or by "Complete without using it". Surfaces as a strip section that clears itself when recorded. |
| What a voucher has left | **remaining** (`remainingOf`) | DERIVED as `value − redeemedTotal(ledger)`, never decremented — which is what makes a replayed redemption idempotent. |
| A voucher used on a visit | **redemption** (`v.redemptions[bookingId]`; `applyRedemption` / `removeRedemption`, `lib/vouchers.js`) | One ledger entry per booking, keyed by the booking's id — so a retried or replayed redemption rewrites the same entry instead of adding a second, and a walk-back removes exactly that one. **Remaining** is derived from these. |

## 9. Settings and admin

Nine tabs, split by **audience**: what the restaurant *is*, then what it
*holds*, then how *you* look at it, then reference — and, since v18.0.0, who may
do what. **A tab can be conditional on two different questions, asked in this
order** by `visibleTabs`: a **module** gate hides it from everybody, admin
included, when the restaurant does not have the feature — Vouchers, WhatsApp
(*does this restaurant have it*); a **capability** gate shows it only to an
account holding one of its capabilities — General, Layout, Reminders, WhatsApp,
Admin (*may you*). Customers, App and Shortcuts are always there. (Shortcuts itself lists the WhatsApp keys only with the module on, and the simulator's `X` only in the sandbox, since v18.2.0.)

| What you see | Correct term | What it does |
|---|---|---|
| General · Layout · Customers · Vouchers · Reminders · WhatsApp · App · Shortcuts · Admin | **settings tabs** (`SETTINGS_TABS`, `SettingsChrome.jsx`) | **One list, never duplicated** — the tab bar renders it and the ←/→ nav derives its cycle from it. Since v18.0.0 both read it through **`visibleTabs(can, hasModule)`**, so a gated tab is filtered out of the render *and* the cycle. The module is checked FIRST: off hides the tab from everybody, an admin included. **WhatsApp (v18.0.0 phase 5) is the first tab carrying BOTH gates** — `module: "whatsapp"` and `caps: ["settingsWrite"]` — which is the pair `visibleTabs` was written for. **Since v18.2.0 all of them are always in view**: one row on a tablet (the 800px Settings card), a balanced grid where one row does not fit (3 × 3 on a phone; `tabColumns`). The Settings card hangs from a fixed top, so the tabs stay where they are while the body changes height. |
| Settings › App › **Automatic dark mode**, above **Dark mode** | **automatic theme** (`theme: "auto"`, `useUserPrefs.js`) | Follows this device's light/dark setting, live. Dark mode is locked while it is on. Saved per account like the theme itself; an account that never chose reads as Automatic. |
| The Vouchers tab body | **vouchers settings** (`VouchersSettings.jsx`) | Issue · search · filter · void, plus the default validity period. Records and their configuration in one place. There is **no delete** — see `CLAUDE.md`. |
| "Default validity", in months | **voucher expiry period** (`settings/voucherDefaults.expiryMonths`) | Seeds `expiresAt` on a newly issued voucher. `0` means never. |
| Opening hours, shifts, durations, late thresholds | **General** | The restaurant's operating rules. Restaurant-wide. |
| Settings › General › Opening hours › **Special days** · the Summary's **Hours for this day** | **special day** (`lib/special-days.js`; `SpecialDayModal.jsx`) | v18.10.0. One date or a run of dates (up to 92) that is **Closed**, or **Open** with its own hours, plus an optional note ("Christmas"). Replaces the weekday's hours on those dates only, everywhere a date's hours are read (`hoursFor`): new bookings, walk-ins, standing weeks, the waitlist, the WhatsApp draft check, the timeline's **Closed this day** notice (which then names the note) and the header's hours. Saving one over bookings already made names them and KEEPS them ("Save, keep 3 bookings"); nothing is moved or cancelled. Listed under Opening hours, past ones faded for 30 days. Needs **Change opening hours** (`hoursEdit`). Not a table **block**, which closes one table. |
| Tables, combos, priorities, floor plan | **Layout** (`LayoutSettings.jsx`) | The physical room. |
| Theme, app width, reduce animations, zoom steppers | **App** | Read once by whoever is *holding* the device. Five of eight follow the account. |
| Settings › App › **Fit to screen**, above App width | **fit to screen** (`appWidthFit`, `useShellPrefs.js`; `mgt-appwidth-fit`) | v18.18.0. On by default on every device, one that already set a width included: the app takes the window's whole width, less its 16px gutter, and follows a resize. **App width** folds away under it while it is on. Turning it off brings back the width this device set (with none set, the width on screen, so nothing jumps), and a width set by hand, the stepper's or ⇧+ / ⇧−'s, turns it off. This device only. |
| Drag-and-drop room editor | **floor plan editor** (`FloorPlanEditor.jsx`) | Snap-10 canvas, walls, doors, per-side chairs. |
| "Shared across all devices" | **restaurant-wide setting** | The six `settings/*` nodes. |
| "This device only" | **per-device setting** | Fit to screen and App width, the four zoom values, the saved split layout — properties of the screen. |
| A setting that follows you to another device | **user preference** (`settings/users/{uid}/prefs`) | Theme · reduce motion · plan gestures · nav lock · split view · table availability (v18.2.0). Tri-state: `null` means never chosen — and `theme` takes a third value, `"auto"` (the **automatic theme**). |
| The Admin tab body | **Admin** (`AdminSettings.jsx`) | People, their levels, invitations, and the enforcement switch. Admin-only at both layers — the tab is filtered out, and the rules refuse the writes regardless. Since v18.2.0 **Remove** takes two taps ("Confirm — remove"), is not offered on your own row, and says what it does: it deletes the person's level and capabilities, and does not lock them out — they return with no level the next time they open the app. |
| Staff · Manager · Admin | **level** (`role`, `/roles/{uid}`) | The three named tiers. `staff` runs a service; `manager` owns money and configuration; `admin` also administers the app. An absent level reads as **staff**. The names on screen ARE the code's values — `staff` · `manager` · `admin` — unlike **optimiser** / `optimizer`, this file's one deliberate UI-vs-code split, so there is no second spelling to look for. |
| A single ticked cell on someone's row | **extra** (`/roles/{uid}/extras/{cap}`) | One capability granted to one person **on top of** their level. The map that ADDS; its opposite is a **deny**, so a level is always a floor. |
| A cell switched **off** on someone's row (red ✕) | **deny** (`/roles/{uid}/denies/{cap}`) | One capability taken away from one person, below what their level grants — v18.0.0 phase 3, Patryk's call, because a level that cannot be reduced is a minimum rather than a default. A tick and a deny can never both be set for one capability: `setCapability` clears both maps and picks one from the level, so the screen only asks "should this person have this?". A deny is a present `true`, never `false` — the rules test `.val() !== true`. An admin may not deny their own `settingsAdmin`; that is the last-admin invariant. |
| "See WhatsApp costs" | **`waCostView`** | v18.10.0. Who sees **Messages and cost** in Settings › WhatsApp: managers and admins by default, grantable to a member of staff. Not rule-enforced (nothing is stored to guard), but `/api/wa-usage` asks the same `can()` before it asks Meta, so a hidden section is also a refused request. |
| "Export the data" | **`dataExport`** | The one gated capability with **no rule behind it**, and `CAPABILITIES` says so rather than letting the enforced chip imply otherwise: the backup file is built client-side out of reads, and `.read` is `auth != null` at the root, so gating it server-side would mean restructuring every read in the app. Hiding the button covers the real threat and no more. |
| "Take bookings", "Delete bookings", "Change settings" … | **capability** (`CAPABILITIES`, `src/lib/roles.js`) | The nineteen things the app gates on, in four groups (`CAP_GROUPS`) — Service, Money, Configuration, Data and access. Nineteen since v18.10.0 added `waCostView`; eighteen before that because v18.0.0 phase 3 split `settingsWrite` into five: reminders, standing bookings, the opening hours, the floor plan, and what was left. Each split capability kept `manager` as its floor, so the split changed nobody's access on the day it shipped. The UI always asks `can("bookingDelete")`, **never** `role === "admin"`. |
| The "enforced by the server" chip | **rule-enforced capability** (`RULE_ENFORCED`) | **Seven** the database refuses too — `settingsAdmin`, `settingsWrite`, `bookingDelete`, `reminderManage`, `recurringManage`, `hoursEdit`, `layoutEdit`. The other twelve are UI gates and the panel says so. |
| The Capabilities pop-up | **capability grid** (`RolesModal`, `AdminSettings.jsx`) | Pick a person, read their capabilities against all three levels side by side. Only their own column takes a tick. |
| The Modules section | **module registry** (`settings/admin.modules`, `src/lib/modules.js`) | Whole features this restaurant has, or does not: **Gift vouchers** (ships on) and **WhatsApp inbox** (ships off). Off hides every surface of the module from everybody, admin included — the tab, the booking-form picker, the list chips, the redeem modal, the unsettled banner and the printed column — and deletes nothing, so switching it back on restores what was there. Under project-per-restaurant this is the whole of "restaurant B has no WhatsApp". |
| A module switch (`Toggle`) | **module switch** (`moduleOn`, `setModuleEnabled`) | A **module** answers *does this restaurant have it*; a **capability** answers *may this person do it*. They are different questions and compose one way only — `moduleOn` is asked first, so a capability grant can never re-open a switched-off feature. |
| "1 voucher is still open, worth 75 €…" | **hide warning** (`hideWarning`, `src/lib/modules.js`) | Shown before the vouchers switch moves, because an open voucher is money the restaurant owes and hiding it makes a liability invisible. It **refuses nothing** — an admin who has read the number may still switch off — and the toggle does not move until they answer. No open vouchers, no question. |
| The Integrations section | **integrations panel** (`AdminSettings.jsx`) | Names the server-side keys (Meta, Gemini, the service account) and where they live: **the deployment's environment variables, never this database**. `.read` is `auth != null` at the root and read permission cascades down, so a key stored here would be readable by every member of staff. **Since v18.0.0 phase 5 it also says WHETHER each is set**, from `/api/wa-config` — a boolean per key, never a value. **THREE states, and the third is the point**: `· set`, `· not set`, and a bare key name meaning *we could not ask*, which is what a local dev server produces since it runs no serverless functions. A panel about secrets must never render "not set" for a key it never enquired about. **Since v18.9.2 its closing sentence names the Gemini model** the backend calls ("Message understanding is live, on gemini-3.5-flash-lite"; in mock, the one it will call once live; live with no Gemini key, that the built-in parser runs instead): not a secret, and the effective id, the default when `GEMINI_MODEL` is unset. |
| "Enforce roles" | **role enforcement** (`settings/admin.enforceRoles`) | Ships **off**, so the app behaves exactly as before until it is switched on. Off is also what makes the rules deploy rolling-safe. |
| A person who has been invited but never signed in | **pending invitation** (`/invites/{id}`) | Waits on the People list. It grants nothing by itself — an admin applies it in one tap once that person signs in. |
| Settings → Admin → **PIN login** | **PIN login** (`PinSettings.jsx`; `lib/pin.js`, `lib/pin-vault.js`) | v19.0.0. On a tablet the team shares, each person unlocks the app with their own 4-digit PIN, and the sign-in on screen really becomes theirs, so a booking's history and the activity log still say who did it. Its **This device** half opens after the admin's own password, asked once each time Settings opens. The PINs and sign-ins are never stored in the database; only the **lock policy** is. Needs a secure page (https, or localhost). |
| "Use PIN login on this device", with a **Device name** | **PIN device** (`mgt-pin-device`, `setPinDevice`) | One browser that has PIN login on. It must be named first, so the activity log can say which device it was. Turning it off removes every sign-in it holds, after asking when anyone is on it; nobody's account changes. |
| "People on this device", **Add me**, **Set PIN** / **Change PIN** | **session vault** (`mgt-pin-vault`; one Firebase app per person, `mgt-pin-<uid>`) | Who can unlock this device with a PIN, and the copy of each one's sign-in the device keeps. **Add me** copies the sign-in on screen. A PIN is replaced, never shown: only a salted PBKDF2 check value is kept, on the device. Signing a copy out revokes nothing, so a lost tablet is a password change for each person on it. |
| The screen with the names and "Locked after 10 minutes without use" | **lock screen** (`LockScreen.jsx` inside App's `LockCover`; `lib/lock-screen.js`) | v19.0.0. Covers the whole app on a PIN device until somebody unlocks it: their name, then their PIN, or **Sign in with email** for anybody with no PIN. The app stays open underneath, so the same person gets back exactly what they left; somebody else is warned first that their unlock discards an unsaved draft. Offline, only the last person can unlock. |
| The twelve round keys and four dots | **PIN pad** (`PinPad.jsx`, `H.pad`) | Types the PIN, which is checked on the 4th digit. A wrong one shakes the dots and says how many tries are left before a pause; the 5th pauses, each after doubles it to 15 minutes, and the 15th clears the PIN. The keyboard's digits and Backspace work too. |
| Settings → Admin → PIN login → **All PIN devices**: "Lock when not in use", "Lock at opening", "Lock at the shift change", "Lock at closing", "Lock at the end of the day", "Lock when the app starts" | **lock policy** (`settings/admin.pinLock`, `sanitizePinLock`; asked by `useLockTriggers`) | v19.0.0. When every PIN device locks by itself, one setting for all of them, which an admin changes without the password and can take back with Settings' Undo. Opening, the shift change and closing wait for a minute with nobody using the device; each locks once; offline nothing locks by itself. The lock screen says which one it was ("Locked for opening, 13:00"). |
| Under a person's pad: **Forgot PIN**, **Change my PIN**, **Remove me**; on the names: **Add me** | **self-service** (`LockScreen.jsx`; `lib/pin-self.js`; `checkAs`, `setNewPin`, `keepSignedIn`, `removePerson`) | v19.0.0. What a person does with their own place on a PIN device, with no admin: Add me (their email and password, then a PIN typed twice), Forgot PIN (the same, for a new PIN), Change my PIN (their PIN, then the new one twice), Remove me (their PIN, then **Confirm — remove me**). A wrong PIN here counts as it does at the unlock. Nobody's account changes. |
| "Set a PIN for next time" or "Choose a new PIN", with **Not now** | **the PIN after an email sign-in** (`emailNext`) | Asked after Sign in with email by anybody who is not on the device with a PIN. Not now unlocks without one, and somebody new stays off the device. |
| On a person's row in PIN login: **Release**, **Remove**; under the list: **Add someone** | **managing a PIN device's people** (`PinSettings.jsx`) | Release lifts a pause after wrong tries, and shows only then. Remove takes that person's sign-in off this device, in two taps. Add someone puts somebody else on it: they type their own email and password, used once and never stored, then choose their PIN. |
| The **Name** box on each person's row in People, and the name the lock screen, History and the activity log show | **a person's name** (`roles/{uid}/name`; `personName`, `cleanPersonName`) | What the app calls them. Until an admin types one, it is the first part of their email ("ana" for ana@example.com). Saved when the box loses focus, with Settings' Undo. A PIN device keeps a copy for its lock screen, refreshed each time it reads People. |
| Somebody removed from People who is still on a PIN device | **leaver** (`usePinRoster`, `rosterPlan`; a person's `listedAt`) | Taken off each PIN device the next time it reads People without them, and signed out first if they are the person signed in there. Only somebody that device has seen in People counts, and an empty People removes nobody. |
| The activity log's **Sign-in** chip: "unlocked with their PIN · Bar tablet", "locked · Bar tablet · after 10 minutes without use" | **sign-in entry** (`kind: "session"`, `sessionEntry` in `lib/session-log.js`) | v19.0.0. What happened on a PIN device, naming the device: unlocks (and whose session they took over), locks by hand or by themselves, people joining, added, leaving or removed, PINs set or changed, pauses lifted, a PIN paused or cleared after wrong tries, PIN login on or off, a leaver taken off. What a person does on the lock screen is signed by them; what the device does by itself is marked Automatic. |
| Printable sheet | **day sheet** (`DaySheet.jsx`) | Print-only DOM, hard-coded light. Prints under the name `mgt-day-sheet-YYYY-MM-DD` (v18.2.0 phase 65: the page title while printing, which is what a PDF is saved as). Columns: Time · Name · Guests · Tables · Seating (what the guest asked for, v18.4.0) · Phone · Deposit / voucher · Notes. Since v18.5.0 its header has a fourth line on a day with a deposit: the **deposits line**. |
| "Print" card: Day sheet · Timeline · Both | **print chooser** (`PrintModal.jsx`) | v18.4.0. Opened by the Summary's Print. Picks what goes on paper; for the timeline, From and To in whole hours, opening on the viewed day's opening hour and its closing hour (or the end of its last booking, if later). Stores nothing. |
| Printable grid | **timeline sheet** (`TimelineSheet.jsx`) | v18.4.0. The day's timeline on paper: a row per table, bookings in the LIGHT theme's status colours with their flags, the Unplaced lanes, blocked spans. Print-only, mounted for one print, on a landscape page; prints as `mgt-timeline-YYYY-MM-DD`. "Both" prints the day sheet first. Its **key** under the grid names the statuses on the page and, since v18.4.6, each flag on it (`legend`, `blockFlags.jsx`): "Deposit taken", "Prefers indoor", "Locked to its tables". Since v18.4.10 a narrow block shows only the flags it has room for, and the key lists only flags shown. |

---

## 10. The WhatsApp module

> **Merged in v18.0.0 phase 5, and shipped OFF.** For eight versions this note
> said the opposite, and the change is the whole of that phase: the module now
> lives on `main`, and every surface below is gated on
> `settings/admin.modules.whatsapp.enabled` — off by default, so a restaurant
> sees none of it until an admin switches it on in Settings → Admin → Modules.
> The `wa-sandbox` branch survives as the development history and as the home of
> the simulator's own Vercel project against **DEV Firebase**.
>
> **What is still not shipped is the simulator** (`WaSimulator.jsx`, the `X` key
> and the three `api/wa-sim-*` endpoints), which stays behind the build-time
> `WA_SANDBOX` constant. That is the one term in this section that a restaurant
> can never reach.
>
> Verified against the **live `wa-sandbox` branch at `17.15.0-wa-sandbox`**
> (worktree `wa-sync-17-15-0`), not just the snapshot — every `src/` and `api/`
> file in the two is byte-identical, and the branch diverges from `main` in 58
> files. Source of truth: `MGT_WA_Sandbox_MOUNT.md` plus that branch.

### The surfaces

| What you see | Correct term | What it does |
|---|---|---|
| The **WhatsApp** toolbar button, or `I` | **inbox** (`InboxPanel.jsx`) | Opens the module. Two-pane above `INBOX_TWO_PANE_BREAKPOINT`, stacked below; an `Overlay` in `panel` mode. **Both the button and the `I` key are gated on the whatsapp module** (v18.0.0 phase 5) — a shortcut is a second door to the same surface, so gating one and not the other is gating neither. No capability gate: reading and replying is service work, like taking a booking. |
| The green **WHATSAPP ▾** at the top left of the inbox, its unread count, and the menu under it | **WhatsApp menu** (`markEl` in `InboxPanel.jsx`, drawn by `ConversationMenu`) | v18.16.0 follow-up, Patryk. The mark is a button: its menu holds **Inbox** and **Archived** (a choice of one, a tick on the open list, each with its count), then a hairline, **Simulator** (sandbox only) and **Edit templates**. It reads "WHATSAPP · ARCHIVED" while Archived is open, and carries the Inbox unread count. ←/→, X and T still do what its rows do. Its ▾ turns up while the menu is open (v18.18.0). |
| Inbox · Archived (rows of the WhatsApp menu), and **Needs action** | **inbox lists** (`tab`, `ConversationList.jsx`; the count is `actionCount` on a `CountBadge`) | Needs action is a filter over the open list, in the title row beside the search: its dot on every screen since v18.17.0 (on a phone since the v18.16.0 follow-up), in the button's ink. Since v18.18.0 a red number at its corner counts the open list's conversations that need a response, which is what the filter finds; it stays while the filter is on and is gone at none (v18.17.0 turned the dot red instead). Archived sorts by `archivedAt`, the Inbox by `lastMessageAt`. Tabs in the title bar until the v18.16.0 follow-up. |
| The magnifier in the inbox's title row, and the field it opens into | **inbox search** (`searchOpen` / `searchShown`, `InboxPanel.jsx`) | v18.17.0. A round icon until pressed or `/`; the field opens out of it to 90% of the room the row leaves, and closes back into it when left empty, by its ✕ or Escape. With text it stays open. On a phone Select and Needs action fold away while it is open. Matches a conversation's names, number and last message. |
| One line per customer | **conversation row** (`ConversationRow.jsx`) | Name-or-number, snippet, relative time, plus the state marks below. |
| The thread itself | **conversation view** (`ConversationView.jsx`) | Messages and the cards below. Its header's one control is the **conversation menu** (v18.16.0), which holds Archive / Restore / Delete. |
| One message | **message bubble** (`MessageBubble.jsx`) | Incoming left, outgoing right. Carries the send status. |
| A photo, a voice note or a document inside a bubble | **media bubble** (`MediaBlock`, `MessageBubble.jsx`) | v18.8.0. A photo is a 240px thumbnail, fetched once it scrolls into view, that opens the **photo viewer**; a voice note is a Play button that becomes the player; a document is a row with its name and size that opens in a new tab (saved instead where it cannot be opened safely, or in an installed iPhone app). A caption shows under it. Its states: a grey square while loading; "— no longer on WhatsApp" once Meta has dropped the file (7 days after it was received, 30 after it was sent, worked out from the message's time without asking); "Too large to open here — open WhatsApp on the phone" over 16 MB; "Couldn't load" with **Retry**. |
| The whole photo, over the inbox | **photo viewer** (`PhotoViewer.jsx`) | v18.8.0. Opened by tapping a thumbnail. "Photo · From the customer · 17:11" (or "Sent"), the photo, its caption, **Save photo** and **Done**. Escape and the backdrop close it too (modal id `waphoto`). It shows the thumbnail's own download, so opening it costs nothing. |
| **Crashes** chip in the activity log, and **Download crash data** beside it | **crash entry** (`kind: "crash"`, `lib/crash-report.js`, written by `main.jsx`) | v18.13.0. One entry for anything uncaught on a device, so a fault no longer depends on somebody reporting it: at most one per fault and five per page load, with no guest data. The chip filters the log. The download needs `dataExport` and saves every crash entry, and only those, as a file. |
| A red number on the Settings gear, the **Admin** tab, **Open the log** and the **Crashes** chip | **crash trail** (`useCrashTrail`, `crashTrail` in `lib/crash-report.js`; `crashSeenAt` in the person's prefs; `CountBadge` in `atoms.jsx`) | v18.15.0. How many crashes this admin has not seen yet, on each step from the header to the crash list, so a fault on a device is noticed without anybody going looking. Only for accounts with the Admin tab (`settingsAdmin`). Turning the **Crashes** chip ON clears it, on every device the person uses, and not for another admin. Counts up to 50, and says "50+" only when there are more. The WhatsApp button's unread count is the same badge. |
| "Keep messages for", under **WhatsApp messages** in Settings → Admin | **message retention** (`settings/admin.waRetentionDays`; the **nightly prune**, `api/wa-prune.js`) | v18.8.0. How long a customer's WhatsApp messages are kept: a year unless the restaurant changes it, with the same choices as the activity log's window. Every night at 04:00 UTC the server deletes each message older than that, and a conversation whose last message is. Shown only while the module is on. The privacy notice states 12 months, so a change here goes there too. A photo, voice note or document is Meta's to keep, not ours: the app never stored a copy. Not "auto-delete", not "cleanup" on screen; the Integrations panel's "Nightly message cleanup" names the key that runs it (`CRON_SECRET`). |
| The text box at the bottom | **reply composer** (`ReplyComposer.jsx`) | Send, and **Insert template** (the document button, `E`), which shows the templates as chips to put into the reply. Disabled outside the 24-hour window: "Conversation closed" once it has expired, "The guest hasn't written yet, so a reply can't be sent" when the guest never opened one (v18.16.0, `windowOpen`, the server's question). Its Enter / Shift+Enter hint shows only where there is a keyboard (v18.2.0). Since v18.8.0 it also has **Attach** (the paperclip). |
| The paperclip, and the file waiting above the text box | **Attach** · the **attachment chip** (`AttachChip`, `ReplyComposer.jsx`; `src/lib/wa-attach.js`) | v18.8.0. Sends a photo or a PDF to the customer. A photo is redrawn smaller before it goes (longest side 1,600px, as a JPEG), which also drops the place it was taken; a PDF over 4.2 MB is refused with a sentence saying so. The picked file waits in a chip (a thumbnail or the file's name and size, with ✕) and whatever is typed becomes its caption, sent INSIDE the same message. The chip belongs to the conversation it was picked in, so it never goes to another customer. A failed send keeps the file attached and says why. Only where replies go through the server (`sendsViaServer`). |
| "**Draft:** …" on a conversation's row | **reply draft** (`lib/wa-reply-drafts.js`, `useReplyDraft`) | v18.10.0. What is typed in a reply box and not sent, kept as it is typed: it survives closing the inbox, Back on a phone and a reload, and the conversation's row shows "Draft:" and the text instead of the last message (not on the conversation that is open). Kept on THIS device only, per conversation and per signed-in account, never in the database; gone when it is sent or emptied, and when the conversation is gone, deleted or erased on any device or pruned overnight. A picked photo or PDF is not kept, its caption is. Not the **draft booking** (the parsed request on the draft card). |
| "… · reply drafted" on an Undo pill, and the new time waiting in that guest's reply box | **moved reply** (`movedReply`, `movedSlot`, `movedReplyPlan`, `movedReplyUndo`, `lib/whatsapp.js`; `draftMovedReply` / `undoMovedReply`, `useWhatsApp`; App's `draftMoved`, `noteUndo`) | v18.16.0. When a time drag or the booking form changes the date or the time of a confirmed or pending booking that is linked to a WhatsApp conversation, the new time is written into that conversation's reply box as a **reply draft**, in the guest's language, once the write has landed. Nothing is sent: a person reads it and presses Send. The Undo pill says " · reply drafted", or " · guest's WhatsApp window is closed" when the 24-hour window has expired, or the guest never opened one (`windowOpen`), and nothing was drafted. A reply box that already holds somebody's words is left alone, and so is a muted guest's. A draft in an archived chat brings the chat back to the Inbox and the pill says " · reply drafted, chat back in Inbox"; the draft's Undo, or a move back by hand that takes it away, puts the chat back in Archived (v18.16.0 follow-up). Undo of the move takes the draft back (and puts back the draft of an earlier move, if the booking is back at that time); Undo of anything else leaves it. Moving the booking back by hand to the time the guest already knows takes an unsent draft away too. This device only, like every reply draft. |
| "Draft booking — parsed from message" | **draft card** (`DraftCard.jsx`) | What the model extracted. Accept · Accept & open · Dismiss. On a short screen it is a one-line **draft bar**; since v18.2.0, where the details and the controls do not fit on one line (a phone), the details keep line one whole and the controls take line two. Since v18.11.0 its line leads with the name the message gave ("Lucía · 6 guests · …") and ends with the **occasions** it named ("… · Birthday"), and Accept opens the form with those occasion tags pressed. |
| "Fits at 20:00" · "Kitchen may be busy at 20:00" · "No tables for 12 at 20:30" under the draft | **draft check** (`useDraftCheck`, `lib/draft-check.js`) | v18.8.0. Whether the request fits, asked before Accept, with the booking form's own scan, so the card and the form it opens agree. "Checking the tables…" while it runs. Also "23:00 is outside opening hours" and "Closed on that day". Only for a new booking with a usable size, date and time. |
| "Accept at: 17:15 · 17:30 …" on the draft | **time chips** (`TimeChip.jsx`) | v18.8.0. The nearest times that fit (or, when the kitchen is busy, the nearest quieter ones with a table). A chip is Accept at that time. The booking form's suggestion chips are the same component. |
| "Add to waitlist" → "On the waitlist" on the draft | **add the draft to the waitlist** (`addDraftToWaitlist`, App) | v18.8.0. Offered when no table is free. Fills the entry the way Accept fills the form (`draftPrefill`). Whether the customer is waiting is read from the waitlist, never stored on the conversation. |
| "Suggest these" · "Suggest a reply" on the draft | **suggested availability reply** (`availabilityReply`, `lib/whatsapp.js`) | v18.8.0. Writes the reply in the customer's language (English or Spanish), naming the day and the times on the chips, and puts it in the reply box to read before sending. Never sends. Not the simulator's ✨ Suggest reply, which writes the CUSTOMER's message. |
| "Customer is requesting changes / to cancel" | **intent banner** (`IntentBanner.jsx`) | A change or cancel request. Apply changes · Mark as handled. Its body holds what is NOT already on screen — the requested changes, or "No linked booking found" — never the linked booking, which the card above it shows; with nothing to disclose it is one line and not a toggle (v18.2.0 phase 49). Its heading is the toggle button, reachable by Tab (v18.3.0). |
| "Linked booking" | **linked booking card** (`LinkedBookingCard.jsx`) | The booking this thread is attached to. Open booking · Cancel booking. Since v18.16.0 a fixed one-line strip on a tablet or desktop (status badge, name, date, time, guests, tables), with nothing to open; on a phone it still collapses from its heading, a toggle button reachable by Tab (v18.3.0). |
| EN/ES canned replies | **quick-reply templates** (`TemplatesEditor.jsx`) | Per-template label and text in both languages. Edited from INSIDE the inbox, not from the settings tab: **Edit templates**, the pencil row of the inbox's WhatsApp menu (`T`). Since v18.2.0 it and the composer's Insert template have different names and marks; both were "Templates" with one document icon. |
| The page at **`/privacy`** | **privacy notice** (`public/privacy.html`, filled by `scripts/privacy-page.mjs`) | The one PUBLIC page of the deployment (v18.7.0): what is kept about a customer, who processes it and how to have it deleted, in English and Spanish. Not part of the app: no sign-in, no script, no link to it from any screen. Meta requires its URL before a WhatsApp app can be published. The restaurant's name and the data controller (the legal entity that runs it, with its tax ID where needed: since v18.12.1, the CB and its NIF) and its phone, email and address come from the tenant's `profile`. v18.9.0: it names the phone's contact names and the imported history, and keeps messages "up to 12 months". |
| Settings › **WhatsApp** | **WhatsApp settings tab** (`WhatsAppTabContent`, `Settings.jsx`) | The module's restaurant-wide settings: **Archive when the booking is completed**, and (v18.12.0) **Reply to a new customer's first message**, the auto-ack's switch. Needs `settingsWrite` on top of the module, unlike the inbox — changing what the whole restaurant's inbox does is configuration, whereas answering a guest is service. Since v18.10.0 the tab also opens for `waCostView` alone, and then shows only Messages and cost: each section asks its own capability. |
| Settings › WhatsApp › **Messages and cost** | **cost counter** (`WaCostSection`, `Settings.jsx`; `api/wa-usage.js`; `lib/wa-usage.js`) | v18.10.0. Meta's own count for the restaurant's WhatsApp account: this month so far (messages delivered · how many of the 1,000 free replies are used · billed · the cost) and last month on one line. Asked from Meta each time the section opens and on **Refresh**; nothing is stored. Delivered messages only, approximate, and Meta's figures, not the invoice. The account is the connected one (`waLink.wabaId`), else `META_WABA_ID`. Says so in words when sending is mock or no account is known. Not "usage", not "billing". |
| 🧪 **Simulator** in the inbox header, or `X` | **simulator** (`WaSimulator.jsx`) | Sandbox-only. Fake inbound messages to drive the pipeline. |

### Coexistence — the Business app and MGT on one number (v18.9.0)

The restaurant's number keeps running the WhatsApp Business app on the phone, and MGT
reads and answers the same chats through the Cloud API. Not "migration", not "the
second number": the number never moves.

| What you see | Correct term | What it does |
|---|---|---|
| The page at **`/wa-connect`**, "Connect WhatsApp" | **connect page** (`src/wa-connect/`, `api/wa-onboard.js`) | Links the Business app's number to MGT through Meta's Embedded Signup, then shows each step's result (subscribe · contacts · history · phone check), with Try again on a step that failed. Admins only; opened in a new tab from the section below. Its own CSP, the only one that lets Meta's SDK run. |
| Settings › WhatsApp › **Business app connection** | **Business app connection section** (`Settings.jsx`, `connectionLines`) | Admins only. What `waLink` says: connected since when and by whom, whether the phone's contacts and the chat history arrived, the last event; **Connect the Business app** / **Connect again**. Warns when the deployment's number id is not the connected one. |
| "· phone" in an outgoing bubble's meta line | **phone reply** (`source: "phone"`, an echo) | A reply typed in the Business app on the restaurant phone. It marks the conversation read and brings it back from Archived (unless it is muted); the draft is left alone. No Retry: MGT did not send it. |
| "· edited" beside a bubble's time | **edited** (`editedAt`) | The customer (or staff, on the phone) changed the message; the bubble shows the new text. Not parsed again. |
| "Message deleted by the customer" in muted italics | **deleted message** (`revokedAt`) | The customer deleted it for everyone; its text and any photo are gone from MGT too. "Message deleted on the phone" when staff deleted it there. |
| "Not saved on the restaurant phone" under the chat header | **not-saved hint** | The number has no contact on the phone. Shown only once the first contact sync has landed (`waLink.contacts.firstAt`), so it never means "not synced yet". |
| The name on a row and in the chat header | **conversation name** (`conversationName`, `lib/whatsapp.js`) | The phone's contact, else the booking name, else the WhatsApp profile name, else the number. **The phone is the master**: MGT never writes a name back. Bookings and Customers keep their own names. |
| The ⋯ at the far right of an open chat's header, and the small menu that opens under it | **conversation menu** (`ConversationMenu.jsx`, which also draws the **WhatsApp menu**; what it holds is `conversationMenuIds`, `lib/whatsapp.js`) | v18.14.0, Patryk. The header's only control since v18.16.0: Archive (or Restore, on an archived thread) leads, then Re-check and Not a customer, and on an archived thread a hairline and Delete in red, which still asks. It grows from the button, nothing dims, and a tap elsewhere closes it. Not the List card's ⋯ (**More actions**, which opens the quick-status card) and not the Summary's **More** (the week popover). |
| **Not a customer** in an open chat's ⋯ menu; **Customer again** in Archived | **mute** (`muted`, `handleMute` / `handleUnarchive`) | For a supplier, the gestor, a friend. The conversation goes to Archived with a struck bell and stays there: its messages are stored, never auto-replied to, parsed or counted as unread. Customer again (or any Restore) undoes it. |
| Red "WhatsApp is disconnected from MGT: …" at the top of the inbox | **disconnect banner** (`disconnectSentence`, `lib/wa-coexist.js`) | On every device, from `waLink`, until Meta reports the connection back. Says why and that replies from MGT will not send. |
| Old chats that appear the day the number is connected | **imported history** (`imported: true`) | Up to 180 days of the phone's 1:1 chats, sent once by Meta. Marked read, never parsed, never auto-replied; a chat with nothing in the last 7 days goes straight to Archived. A photo appears as "Photo or file — open WhatsApp on the phone to see it" until Meta sends it. |
| "Today" · "Yesterday" · "Sun 06.09" between two hairlines in a thread | **day separator** (`threadItems`, `lib/whatsapp.js`) | Before the first message of each day, as WhatsApp on the phone draws it; a bubble says only its time. Text, no fill. Enters with the first message of a new day. |
| "Couldn't show this message here — check the WhatsApp Business app" | **unsupported message** (`WA_UNSUPPORTED_LINE`, error 131060) | A message type the Cloud API cannot pass on. Read it on the phone. |

### Conversation state

| What you see | Correct term | What it does |
|---|---|---|
| Bold row, unread dot | **unread** (`conv.unread`) | Cleared by `handleMarkRead`. |
| The Needs-action tab's contents | **needs action** | A live draft or an unhandled intent — something is waiting on a human. |
| "Reading the message…" | **parsing** (`isParsing`, `parsingAt`) | The model has the message. Goes stale after `WA_PARSING_STALE_MS` (90s) so a dropped job can't hang the row forever. |
| "Draft booking parsed" | **draft status `parsed`** (`draftStatus`) | Extracted, awaiting a human. |
| "Booking confirmed" (the banner in the thread) | **draft status `accepted`** | Accepted into a real booking. It records that the draft was accepted and does not change afterwards. |
| The small status mark after a name in the conversation list | **linked booking mark** (`linkedStatus`, `lib/whatsapp.js`; `STATUS_INK`, `ConversationRow.jsx`) | v18.16.0. The status of the booking the conversation is linked to, as it stands now, drawn with `StatusIcon`: green for confirmed or seated, amber for pending, red for cancelled, quiet for completed. Nothing when that booking has been deleted. It was a green tick for any accepted draft, a cancelled booking's included. A request or a draft waiting takes its place. |
| (row goes quiet) | **draft status `dismissed`** | Rejected by a human. |
| "Archived" | **archived** (`conv.archived`) | Out of the inbox, still readable. Can auto-fire when the linked booking completes. A reply sent from MGT or the phone brings it back, and so does a moved booking's reply drafted into it (until that draft's Undo). |
| "Conversation closed" | **the 24-hour window** (`WA_WINDOW_MS`, `formatWindow`, `windowOpen`) | Meta only permits a free-form reply within 24h of the customer's last message. Outside it, and in a chat the customer never opened (no `windowExpiresAt`), the composer is closed. |
| "Window: 3h 40m left" · "Window expired" beside a chat's name | **window chip** (`windowState`, `WA_WINDOW_WARN_MS`, `lib/whatsapp.js`) | v18.16.0. Drawn only in the window's last four hours, amber and counting down by the minute, and red once it has closed. A chat with more time than that shows no chip. |
| ✓ / ✓✓ / red + **Retry** | **send status** | `sending` → `delivered`, or `failed`. Retry re-sends. |

### The pipeline and its vocabulary

| What you see | Correct term | What it does |
|---|---|---|
| A message appearing by itself | **inbound webhook** (`api/wa-inbound.js`) | Meta posts here. Statuses arrive on the same webhook — there is no `wa-status`. |
| — | **parse** (`parseMessage`, `_lib/gemini.js`) | Gemini turns free text into `{intent, …}`. |
| book / cancel / modify | **intent** (`draftData.intent`) | The three things a customer can want. Drives which card the thread shows. |
| The chip on the draft card: "Looks right" · "Check it" · "Check carefully" | **confidence** (`clampConfidence`) | How sure the parse is, capped by what the draft lacks (a usable size, date or time, or an ambiguity). Since v18.2.0 the chip says what to do with the draft; the level is its tooltip ("High confidence"). |
| Two parses of one thread not fighting | **`mergeDraft`** (`lib/whatsapp.js`) | Folds a new parse into the existing draft rather than replacing it. |
| The automatic "got it" reply | **auto-ack** (`AUTO_ACK_TEXT`) | Sent on inbound so the customer isn't left waiting. Once per number, ever. Since v18.12.0 Settings › WhatsApp › **Auto-reply** turns it off (`settings/whatsapp.autoReply`, default on); a number that first writes while it is off never gets one. |
| **Re-check** (↻) in the conversation menu: while it runs the ⋯ turns and the row reads "Checking…" | **re-check** (`api/wa-recheck.js`, `parseThread`) | A **real staff feature, not sim tooling.** Re-reads the last `WA_RECHECK_HISTORY` (12) messages *both directions* and asks what the customer wants **now**, then applies it through the same `applyParse` the webhook uses. |
| A customer message with no draft and no "analyzing…", after a burst from one number | **parse limit** (`WA_PARSES_PER_HOUR`, `parseThrottled`, `lib/whatsapp.js`; asked by `parseOverLimit`, `api/_lib/inbound-core.js`) | v18.15.0. At most 20 automatic drafts an hour for one number, counted from the customer's stored messages in the last hour. Over it, a message is stored and shown as any other, with no draft, and **Re-check** still parses it. Bounds what one number can spend on Gemini. The simulator meets it too. Nothing on screen names it; the function log does ("parse limit: 20 messages…"). |
| A photo or file appearing in a bubble | **media proxy** (`GET /api/wa-media`, `api/wa-media.js`) | v18.8.0. Meta keeps the file and the message keeps its id (`media.mediaId`). The browser names a MESSAGE, never an id; the server reads the id from the database, asks Meta for the file with the restaurant's token and streams it back. A file Meta no longer has is 410, which the bubble shows as "no longer on WhatsApp". `POST` sends one (**Attach**): the file is uploaded to Meta, then ONE message carries it and its caption. |
| `conversations/{phoneKey}` | **phone key** (`phoneKey`) | The normalised phone, used as the RTDB child key. Writes are keyed, never whole-array. |
| — | **`settings/whatsapp`** (`useWaSettings.js`) | `{v, autoArchiveOnComplete, autoArchiveSince, autoReply}` + revGuard CAS on `whatsappRev` (`autoReply` since v18.12.0). Its rules pair ships with the module (v18.0.0 phase 5); DEV is permissive, so it worked untouched there beforehand. |

### Simulator-only terms

Everything here is scaffolding. None of it ships.

| What you see | Correct term | What it does |
|---|---|---|
| "Backend mode (local Phase-1b pipeline)" / "Live pipeline (server Gemini)" | **backend mode** (`wa-backend.js`) | ON routes scenarios through the real pipeline; OFF uses canned client-side parses. |
| The 60 preset messages | **scenarios** (`wa-sim-scenarios.js`) | Canned inbound messages. |
| ✨ Suggest reply | **suggested customer reply** (`generateCustomerReply`) | Gemini writes the customer's next message so a thread can continue. |
| 🎲 Generate scenario | **generated scenario** (`api/wa-sim-generate.js`) | Gemini invents a message beyond the canned 60. |
| "Make next staff reply fail" | **forced failure** (`failNextSendRef`) | Makes the failed-bubble + Retry path demonstrable. |
| "Send a photo" · "Send a voice note" · "Send a PDF" under Reply as customer | **customer media** (`backendInbound({media})`, `simMediaMessage`) | v18.8.0. The customer sends a file, the message above as its caption. Backend mode only, since only the server writes a message's file; the sandbox endpoint takes the KIND and mints the MOCK id itself. |
| "Sample photo" · a 7-second voice note · "Sample PDF" | **mock media** (`MOCK.<kind>.<id>`, `api/_lib/mock-media/`) | v18.8.0. While `WA_SEND_MODE` is mock, a media id starting `MOCK.` is answered with a bundled sample of its kind, so the bubbles and the viewer can be tried without a Meta token. On a live deployment such an id is 410. |
| The **WhatsApp Business app (coexistence)** section | **coexistence events** (`simulateCoexist`, `lib/wa-sim.js`; `api/_lib/sim-events.js`) | v18.9.0. Save or remove a contact, reply from the phone, the customer's edit and delete, import chat history (two chats, one old), and, in backend mode only, the photo for the imported chat and Connect (simulated) / Disconnect / Reconnect / Forget. Built as Meta's webhooks and stored through the real handlers. A real connection on the database is never touched. |
| `__waSim.list()` in the console | **sim console API** (`lib/wa-sim.js`) | |
| "Harness alive on …" | **the harness** (`scripts/wa-backend-dev.mjs`) | Local backend on **:3999**, on this machine only (`npm run wa:backend -- --host` for a phone or tablet on the LAN). Re-check needs it running locally or the button reports "backend not running". |

### `panel` mode — how the inbox stopped being an exception

The single biggest 17.15.0-wa-sandbox change, and the one most worth knowing,
because it is §7's `Overlay` lesson playing out a second time.

| What you see | Correct term | What it does |
|---|---|---|
| The 1200px inbox with two scrolling panes | **`panel` mode** (`Overlay({panel})`) | A dialog that **brings its own body**. Overlay keeps the scrim, the card/sheet classes, the mobile full-screen branch and the whole dialog contract, and simply doesn't wrap the children in a padded scroll port. |
| — | **`useDialog`** | The dialog contract — role, name, focus trap, focus restore — extracted from `Overlay` in 17.9.1-wa-sandbox. |

**Why it matters.** Every ordinary `Overlay` branch gives you a padded scrolling
card at `maxWidth` 580, which is right for the twelve modals that are a column
of fields and a footer. The inbox is none of those — 1200px wide, a fixed
`min(900px, 90dvh)` tall, with a body that is a flex column of two
independently-scrolling panes. A padded scroll port around that is exactly
wrong, **so it was bespoke for its whole life — and being bespoke is what left
it, alone among the app's modals, with no role, no accessible name, no focus
trap and no focus restore** until v17.9.1 had to extract `useDialog` to reach
it. In 17.15.0 it became an `Overlay` and `useDialog` went back to having one
caller.

`panel` takes exactly `{maxWidth, height, background, blur}` and **deliberately
refuses arbitrary style**: a caller needing more than a size and a surface is
describing a different component and should have to say so out loud. Omitted —
which is every caller in prod — nothing runs and the four branches are
byte-for-byte what they were.

This is the same shape as `ReminderEditor` in §7: **a surface leaves the shared
component for a plausible reason, and takes every invisible guarantee with it.**
Two surfaces, same defect, found five versions apart.

### Two rules that bite

- **`normalizePhone` / `formatPhone` / `matchCustomerByPhone` are re-exported
  from `src/lib/customers.js`, never re-implemented.** This is the
  *complementarity contract*: one phone-identity primitive across both modules,
  never two. The explicit `.js` extension on that import is load-bearing for
  Node ESM, because the server imports the same file.
- **`useWhatsApp.js` is a consumer of App's form-handoff contract.** It isn't a
  shared file, so a prod change to how the booking form opens breaks it
  silently. Its three form-openers must all go through App's `openForm()` — a
  raw `setForm` reads as dirty immediately and pops "Unsaved changes"
  on an untouched Cancel. Its two EDIT openers open `draftFromBooking(booking)`,
  the draft `openEdit` opens (v18.3.4): a draft built by hand on `EMPTY_FORM`
  opened without the deposit and the voucher, and an unchanged Save wiped both.
  `tests/booking-fields.test.js` checks every edit opener in `src/`.

---

## 11. Terms to avoid

The tempting name, and why it's the wrong one.

| Don't say | Say | Why |
|---|---|---|
| error banner | **inline alert** | The looser name; "banner" means an in-flow strip section here. |
| badge / pill (for a count) | **outline chip** | `DESIGN.md` names three treatments; "pill" is the *radius* (`--r-pill`), not a component. |
| toast (for the strip) | **section** | Toasts are the transient floating layer. Strip sections persist. |
| overlap (for two bookings on one table) | **clash** / **double-booking** | An *overlap warning* is a seated party overstaying — a prediction. A clash is the schedule already being wrong. |
| conflict | say which one | `findConflicts` returns ids, `findClashes` returns pairs. Both exist. |
| combo (for a join group) | **join group** | The group is the adjacency; the combo is a run derived from it. |
| status (for no-show) | **flag** | No-show is a flag on a cancelled booking. |
| optimizer (in UI copy) | **optimiser** | And the reverse in code. See §8. |
| dialog (for the quick-status popup) | **popup** | It has no focus trap and must not claim one. |
| "the WhatsApp integration" | **the WhatsApp module** | Shipped since v18.0.0 but **off by default**, so "the restaurant has WhatsApp" is a question about `settings/admin.modules`, not about the build. "Integration" also overstates it — what the restaurant switches on is a module, in the same sense as Gift vouchers. |
| chat / thread | **conversation** | `conversations/{phoneKey}` is the node; every identifier says conversation. |
| status (in the WA module) | say **send status** or **draft status** | Two unrelated lifecycles: `sending/delivered/failed` on a message, `parsed/accepted/dismissed` on a draft. |
| re-check (as sim tooling) | **re-check**, a staff feature | It ships with the module. Only the simulator around it doesn't. |
| pax | **guests** (`guestsLabel`) | Trade shorthand the booking form never used: it asks for the "Number of guests", and every spoken label says "2 guests". v18.2.0 took it off all twenty-one lines that printed it, the Day sheet's column heading included. |

---

*Names come from `DESIGN.md` and the source. When they disagree, the source is
what ships — fix one of them, don't add a third.*
