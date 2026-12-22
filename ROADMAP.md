# ROADMAP

Pending work only — deferred features, follow-ups, and ideas that haven't shipped
yet. Nothing else belongs in this file: no rationale docs, no shipped-version
history (that's `REFACTOR_LOG.md`), no architecture notes (that's `CLAUDE.md`).

**Keep this current.** When an item ships, delete its entry here in the same
PR/commit that ships it — the shipped details go in `REFACTOR_LOG.md` instead.
An item that is SETTLED is deleted too, not annotated: a withdrawal ("it was not
there") and a deliberate won't-fix ("it is there and is not worth a version")
are both decisions rather than pending work, and an entry saying "we checked and
there is nothing here" is not pending work either. The measurement and the
decision go in `REFACTOR_LOG.md`, and any evergreen lesson in `CLAUDE.md`'s
Gotchas. When new deferred work or an idea surfaces, add it here. The `mgt-workflow`
skill is responsible for checking this file at the relevant points in a
session and keeping it in sync.

---

## Deferred

- **Rule rows keep their keys by position after a change from outside** (v18.19.1
  /code-review). `useListKeys` follows a drag and a remove made in the tab, but an Undo
  (or another device) reorders or restores rules without telling it, so a restored rule
  takes its neighbour's key and the last row is keyed as new. Cosmetic (which row's
  entrance plays); the fix is keying rows by content, which changes how every row mounts.

- **`BookingApp` V2, V3 and V5** (`useInboxEntry`, `useWaitlistOffers`, `useBookingForm`). Designed in `MGT_Bookings_State_By_Domain_Design.md`, context folder. After WhatsApp go-live settles; each version needs its own approval and a fresh census first.

- **The inbox's counts onto `CountBadge`.** The WhatsApp mark's unread count (`MARK_COUNT`, InboxPanel) and the menu rows' counts (`RowBadge`, ActionMenu since v19.0.3, which the booking form's ⋯ also shows) are a small pill of their own (`T.micro`, carried from the old tabs) beside the atom `CountBadge` (`T.small`, 18px, a flat shadow). Moving them onto the atom changes how big the count looks, so it needs Patryk's eye first. Found by the v18.16.0 follow-up's `/code-review`.

- **Replace `FALLBACK_MODEL` before 2027-05-07.** `gemini-3.1-flash-lite` (`api/_lib/env.js`) shuts down that day, and the second try on an overload would then answer 404 and count as refused.

- **WhatsApp coexistence: the rehearsal, then the restaurant's number.** The code
  shipped in v18.9.0 (Embedded Signup at `/wa-connect`, the four coexistence webhooks,
  contact sync, phone replies, history import, the disconnect banner, Not a customer).
  What is left needs Meta and a phone. The sandbox's rig is ready (the four coexistence
  webhook fields, Facebook Login for Business and its Embedded Signup configuration,
  `META_APP_ID` + `META_ES_CONFIG_ID`, all done 17 October). **The number (decided
  2026-10-26): Patryk's own Spanish number, already on the Business app**, not a
  disposable SIM. Before connecting it: v18.12.0 merged (simulator chats never send for
  real; Settings → WhatsApp → Auto-reply turned OFF on the sandbox, so his contacts get no
  greeting), the simulator's Clear conversations (the chats from before v18.12.0 carry no
  `sim` mark and would still send live), `WA_LLM_MODE=mock` on the sandbox (his contacts' messages never reach
  Gemini), and the Business app's greeting message off. All of that was done on
  2026-10-26. **The gate (R-5) ran on 2026-10-26 and Meta refused the direct route**, in
  Live and in Development mode alike: "Me Gustas Tú can't onboard customers right now",
  shown before any screen about a WhatsApp account or a number, so the number was never
  connected and nothing was imported. **The verdict (R-11): the Tech Provider route**
  (Patryk). Business verification of the *Me Gustas Tu* portfolio first (refused twice on
  its documents, resubmitted 2026-10-30, waiting for Meta), then Tech Provider onboarding and App Review for advanced
  access to `whatsapp_business_messaging` and `whatsapp_business_management` on the
  sandbox app, then the gate again; the go-live page's T1–T4 has the detail. R-17's
  sandbox settings stay in place for that rerun, **except `WA_LLM_MODE`: since 2026-11-02 the
  sandbox is `live` again, on `GEMINI_MODEL=gemini-3.1-flash-lite`, because in mock no draft
  is really tested. Before the rerun set it back to `mock` and delete `GEMINI_MODEL`.** **After the rerun's verdict:** disconnect the number (R-10) and wipe the
  imported WhatsApp data from DEV (conversations, messages, `waContacts`), since it is
  six months of his real chats. **Findings the rehearsal owns:** the `extras` shape FB.login takes (Embedded Signup Builder,
  "Check a launch config"); whether `META_WA_TOKEN` may send and retry the syncs on the
  converted account, which as a Tech Provider decides more than it did (Meta's coexistence
  page says a Tech Provider uses business tokens exclusively, and `api/wa-onboard.js` uses
  the signup's business token once and keeps none, so a refusal means keeping that token
  in an environment variable for production); history chunk sizes against Vercel's 4.5 MB
  request cap; whether an echo ever names a message
  MGT sent (if never, `handleEchoes` finds a phone reply by its key alone instead of
  reading the whole thread for each new one; if it can, the scan stays, or `providerMsgId`
  gets an index); and how long one history thread takes to import, which decides whether
  `importThread` reads and writes the conversation in one transaction (a customer writing
  inside that round trip has the message marked read and, on an old thread, archived; the
  transaction costs about one more round trip per thread, on the path nearest Vercel's
  time limit). Both from v18.9.0's `/code-review`. **Where the answers are:** `waLink/measured`
  in the DEV database (the largest and the slowest history delivery, each with its bytes,
  milliseconds, threads and messages; `historyBegun` above `historyDeliveries`, a delivery the
  time limit ended; `historyChunks`, the chunks that landed per phase, where a gap is one the
  4.5 MB cap refused before MGT saw it; `mgtEchoes`, absent for as long as no echo has named a
  message MGT sent), and one `[wa-inbound] coexistence delivery` line per delivery in
  Vercel's logs, which a Hobby project keeps for an hour. If the rehearsal passes, the
  restaurant's number, with the Business app's greeting message turned off.

The entries marked `#N` come from the tech-debt scans of **2026-09-23** (and its
`/code-review`) and **2026-10-30**. `#N` is the item's number in its register, and the
reports have the evidence for each: in `megustastu-bookings context/`,
`Archive/Documentation/Claude workflow md files/MGT_Bookings_Tech_Debt_Scan_2026-09-23.md`
and `MGT_Bookings_Tech_Debt_Scan_2026-10-30.md`.

- **Design the bookings archive at 2,500 bookings or 2.5 GB a month (#3).** Every
  device subscribes to every booking ever made, each with an uncapped `history`, and
  a resync re-reads the lot. Nothing purges old bookings. Archiving needs design,
  because customer history derives from all bookings.
  **The threshold (Patryk, 2026-10-09):** start that design when the load banner
  reads 2,500 bookings (it prints the count on every connect), or when a month's
  downloads pass 2.5 GB in Firebase console → Realtime Database → Usage, whichever
  comes first. The first is the one expected: `sanitize` costs the tablet 3.2 ms per
  1,000 bookings on every snapshot (v18.3.5), so 8 ms at about 2,900, and PROD held
  about 1,600 on 2026-10-06.
  **PROD on 2026-10-09** (the console, 10 Sept to 9 Oct): storage 1.48 MB (about
  0.93 MB thirty days earlier), downloads 549.63 MB (largest day about 80 MB),
  connections 4 at most. Against the free plan (1 GB, 10 GB a month, 100): 0.15%,
  5.5%, 4%. About 15 whole-database loads a day, so the plan's download limit is
  reached at about 22 MB, roughly three years off at this rate. `REFACTOR_LOG.md`
  v18.5.0 has the table and DEV's node-by-node sizes. Not read: the peak-load graph.

- **Firebase 13 and rules-unit-testing 6, together (#36).** After go-live (Patryk), with
  a tablet check. firebase 13.1 pins the same `@grpc/grpc-js` `~1.9.0`, so it does not
  clear that package's two advisories (`npm audit` counts them as five packages).

- **Trim DESIGN.md and the four nested CLAUDE.md files (#33, #44).** A docs PR of its own,
  straight after v19.1.0 (Patryk, 2026-12-22). Each keeps the rule and a short reason, and
  each gets a size test like the root file's, so it cannot grow back unnoticed. Characters
  on 2026-12-22: DESIGN.md 223,901 (159,990 on 2026-10-30), `src/` 81,170, `src/components/`
  115,931, `src/hooks/` 61,528, `src/lib/` 92,194.

- **Make `InboxPanel.onKey` a table (#32).** Complexity 60 on 2026-12-22 (56 on 2026-10-30). The `lib/shortcuts.js`
  pattern, after go-live.

- **Two June worktrees are left from the #37 sweep.** `awesome-meninsky-14260e` and
  `trusting-sutherland-89fdb5` hold uncommitted WhatsApp prototypes that v18 superseded. 11 files in
  each are evicted by iCloud, so they could not be archived and were not removed. Download them or
  decide they can go. Their `.env.local` files differ from the main checkout's.

- **Four small texts under 4.5:1 in Light (A7).** Measured 2026-12-22: the count on a notice
  3.6, the table group titles in the pickers 4.14 (`--tbl-out-text`), the waitlist's "#1" 4.37,
  today's number in the month 4.44. Darken each slightly and register the pair.

- **Load `settings-undo-labels.js` with Settings (#47).** 10 kB (before compression) at every
  start, needed only once Settings is open. The first load has grown 19% since 2026-10-30.

- **Small things the 2026-12-22 review left.** An icon on the full-screen bar's zoom group, as
  the row-height group beside it has; the usual gap under the descriptions in Admin → Modules;
  "to 19:30" fills a small Plan table edge to edge; the focus ring round a whole window opened
  by a key. The review is in the context folder.

- **Refresh the `.design-sync` snapshot (#39).** It is behind `atoms.jsx`.

## Designed, not implemented

Nothing at present.

## Ideas

The **2026-07-24 `/engineering:tech-debt` scan's feature shortlist** is spent: its last
two ideas, deposits reporting and structured guest tags, shipped in v18.5.0.

- **A voice note becomes a booking draft** (Patryk, 2026-10-14, after go-live checklist
  item A5-7). v18.8.0 stores and plays a customer's voice note, and nothing reads it: the
  parse runs on text only. Gemini takes audio, so the note could be fetched as the media
  proxy fetches it (`mediaInfo` + `downloadMedia`, `api/_lib/meta.js`) and parsed like a
  message. **Built after go-live** (Patryk, 2026-10-18), once real customers send them; the
  simulator's audio message can test it without Meta.

- **MGT names written back to the phone** (2026-10-15, planning v18.9.0). The phone is the
  master for contact names because Meta has no API that writes one. If the restaurant
  iPhone's Contacts sync to a Google account, the Google People API could create or rename
  the contact, and the Business app would then send the name back to MGT. Only workable
  with that Google account; check what the phone syncs to first.

- **The PIN checked by a server instead of on the tablet** (deferred in planning v19.0.0,
  2026-11-28). v19.0.0 keeps each enrolled person's sign-in on the tablet (the session vault)
  and checks the PIN there, so anyone with USB debugging on the tablet could act as anyone
  enrolled, and a lost tablet means a password change for each of them. The server version: a
  Vercel function checks the PIN against a peppered verifier and returns a Firebase custom
  token, so the tablet holds no sign-in at all, a PIN can be reset and a device revoked
  remotely, and nothing is lost with the tablet. Costs: `FIREBASE_SERVICE_ACCOUNT` on PROD, an
  endpoint and its rate limit, and no unlock while the network is down.

- **An admin overview of the PIN devices that are off** (what is left of an idea deferred in
  planning v19.0.0). v19.0.0 lists the PIN devices connected now and locks them all. What is
  not there: a device that is off, who is enrolled on each and when it was last unlocked, and
  turning PIN login off on a device remotely. All need each device to record itself in the
  database.

- **The lock screen puts today's rostered staff first** (deferred in planning v19.0.0). MGT
  Scheduling knows who works today; the lock screen could order its name buttons by it. A
  second Firebase project, so it needs a read path between the two apps.

- **Manager approval for configuration rights** (deferred in planning v19.0.0). v19.0.0's
  manager PIN covers service and money rights plus Delete booking. Settings writers would need
  the approver's own connection (the transport Delete booking uses) before a manager could
  approve a settings change for someone else.
