# MGT Refactor Log

From v19.0.0 on, newest at the bottom. Phase 0 to v18.20.0 is in `REFACTOR_LOG_ARCHIVE.md`, moved there
word for word on 2026-12-25 (v19.3.0).

## v19.0.0 — PIN login on the restaurant tablet

**Date:** 2026-11-28 · **Branch:** `feat/v19.0.0-pin-login`

**Why:** staff sign in with email and password, so the shared tablet stays signed in as one person for days and every change
is credited to them. Patryk wants a SumUp-style PIN login on the main tablet: quick to use, with every change credited to the
person who really made it. Every booking-history line (`getUser()`) and every activity entry (the rule
`uid === auth.uid && email === auth.token.email`) is stamped with the signed-in Firebase account, so "who did it" is only true
if each PIN unlock really switches the Firebase sign-in to that person. **The PIN is checked on the tablet** (a session vault:
one named Firebase app per enrolled person, switched into the main app with `updateCurrentUser`), not on a server; the server
version is a ROADMAP idea. The approved plan, with every decision from five rounds of questions, is
`/Users/patrykzychowicz/.claude/plans/1-log-in-options-happy-allen-of-c3355372-9177-43bb-b809-c60f9e145fc2.md`.
**His decisions** (2026-11-28): everyone has their own login; Enforce roles stays on in production; lock moments are idle,
opening, the Afternoon/Evening split, closing, the end of the day and app start, each behind a switch, admins only; 4-digit
PINs, easy ones refused; 5 wrong tries pause, doubling, capped at 15 minutes, 15 in a row clear the PIN; the admin replaces a
PIN and never sees one; each person keeps their own display preferences; a different person unlocking over an unsaved draft is
warned, then the draft is discarded; offline, automatic locks pause and only the last person can unlock; leavers leave the
tablet once People loads without them; a manager PIN covers service and money rights plus Delete booking. **`SCHEMA` 6 → 9**
(`settings/admin.pinLock`, phase 5; `settings/layout.v` and `settings/admin.lockAll`, the last additions). No rules change, no service-worker
change; the Vercel review (below) narrowed the CSP and gave the endpoints their time limits.

### Step 0 — the spike (DEV, nothing committed)

Run in the page from the console, through the app's own module instances (`getApp() === auth.app` confirmed), at 998×507 with
the Browser pane drawing (32 frames in 500 ms):
- **The copy:** `initializeApp(auth.app.options, "mgt-pin-spike")` + `initializeAuth(app, {persistence:
  indexedDBLocalPersistence})`, then `updateCurrentUser(vaultAuth, auth.currentUser)`: a separate object with the same refresh
  token, in 108 ms. No iframe loaded (no popup resolver). Its forced token refresh worked on its own (512 ms) and its own
  database connection read `settings/general`.
- **The switch:** `signOut(auth)` (the login screen at 63 ms), two seconds there, then `updateCurrentUser(auth,
  vaultAuth.currentUser)`: resolved in **53 ms**, BookingApp's header back at **149 ms**, the day's bookings drawn at **314
  ms** (cold: every listener had detached). Under the plan's 1-second line, so **no warm App-level `bookings` listener**.
- **Writes under the switched sign-in:** an activity entry (`kind: "session"`) was accepted by the rule (uid, email,
  `at === now`) and read back with this account's uid and email; a booking edit through the form (WA-SIM Klaus Bauer +
  Birthday) landed in 167 ms with the history line "edited: occasion tags: Birthday" by `patrykmgtbooking@test.com`. Both stay
  on DEV.
- **Signing a named app out revokes nothing**: after `signOut(vaultAuth)` + `deleteApp`, the main sign-in's forced refresh
  still worked (427 ms), and IndexedDB held only the main key. So removing a person from the tablet forgets the local copy and
  leaves their sign-in valid elsewhere, which is why a lost tablet is a password change (RUNBOOK, phase 6).
- **Not measurable here:** DEV holds 226 bookings (122 kB of JSON; a fresh download of the node took 106–173 ms against 55 ms
  for a tiny node). PROD's bookings node is larger, and a person switch re-reads it. **Device check after merge:** time a
  person switch on the tablet with PROD data; over about a second, the warm listener is the remedy.

### Phase 1 — PIN rules and the lock schedule

- **`src/lib/pin.js`:** `pinRefusal` (4 digits; the 24 easy PINs refused: one digit four times and straight runs up or down,
  not wrapping, so 7890 is allowed) · the wrong-try schedule, `pauseMs` / `afterWrongPin` / `pauseLeft` (Patryk's reading,
  asked: the 5th wrong try pauses 30 s and EVERY try after it doubles the pause, capped at 15 min, so the 10th–14th wait 15
  min each, and the 15th clears the PIN; 90.5 minutes of pauses in all) · the pad's sentences, `wrongPinText` / `waitText`
  (counts through `countLabel`) · the check value, `makeVerifier` / `checkPin` / `isVerifier` / `needsRehash`: PBKDF2-SHA256,
  a 16-byte random salt per value, **100,000 rounds** (Patryk's pick over OWASP's 600,000: measured in Node on a Mac at 7.7 ms
  against 45.4 ms; with 10,000 possible PINs anyone holding the value can try them all whatever the rounds, so the rounds are
  set for unlock speed, and they are stored with the value so a later raise re-hashes at the next good unlock).
  `makeVerifier` refuses an easy PIN itself, and `checkPin` reads any junk as a wrong PIN, never a throw.
- **`src/lib/session-lock.js`:** `PIN_LOCK_DEFAULTS` (Patryk, asked: every switch on, idle after 10 minutes, the end of the
  day at 04:00, which is after the latest close the hours allow), `momentAt` (the restaurant's wall clock through `day.js`,
  past 24 onto the next date), `dayMoments` (opening, the split only inside the day's hours as the Summary tests it, closing,
  the end of the day; a closed day keeps only the end of the day), `lastMoment` (yesterday's late close and end of the day
  fall on today's date), `dueLock` (a moment locks a session that started before it after a minute without input; idle after
  `idleMins`; offline pauses both; the reason that came due first wins; junk stamps lock) and `lockReasonText`. Pure: `now`,
  the last input, the session start, `hoursOf` and the shifts are passed in.
- **Tests:** `tests/pin.test.js` (the 24 easy PINs out of all 10,000, the schedule and its 90.5-minute total, the sentences,
  a round trip, a known-answer check against Node's `pbkdf2Sync`, fresh salts, junk) and `tests/session-lock.test.js` (in
  Atlantic/Canary: the spring-forward day is 23 hours, a special day, a close at 25, each switch, the grace, "once", offline,
  which reason wins, the session-start floor, junk). 38 tests.
- **Docs:** `src/lib/CLAUDE.md` (both modules); ROADMAP → Ideas gains the four ideas the plan deferred.
- **Gate:** entry 152.65 kB gz (unchanged: nothing imports the new modules yet) · 4960 tests · lint 0 errors, 63 warnings ·
  style OK.

### Phase 2 — the session vault

- **`src/lib/pin-vault.js`**, one file as planned, in three parts. **The storage shape:** `mgt-pin-device` (this device's
  PIN-login record: an id, a name, when it was turned on; present means on), `mgt-pin-vault` (the people, keyed by uid: email,
  name, the PIN's check value, when it was set, wrong tries, pause, last unlock, when added) and `mgt-pin-lock` (locked, the
  reason, whose session and since when), each with a sanitiser. A person must be stored under their own uid, and **anything but
  an explicit `locked: false` reads as locked**. Pure transforms (`withPerson`, `withoutPerson`, `withPin`, `withUnlock`,
  `withWrongPin`) return the same vault when the person is not there. **The store:** `pinState()` / `subscribePin` for
  `useSyncExternalStore` over the three keys (`wa-reply-drafts.js`'s shape; storage that throws keeps the state in memory;
  another tab follows through the `storage` event). **The named apps:** `enrolCurrent` (Add me: `updateCurrentUser` into
  `mgt-pin-<uid>`), `enrolWithPassword` (someone else: signed in inside a throwaway `inMemoryPersistence` app, copied into
  theirs, the throwaway deleted even when the password is wrong), `switchTo` (`{same}` with no auth change; the vault user's
  token proven with `getIdToken` BEFORE `updateCurrentUser(auth, …)`, so a dead sign-in answers `signedOut` or `offline` and
  never replaces the one on screen), `hasSession`, `forget` (signs the vault app out and deletes it) and `forgetAll`.
- **Every app is built from `auth.app.options`** (the main app's own object) with IndexedDB persistence and no popup
  resolver, so no auth iframe loads and the DEV/PROD split cannot be bypassed from here.
- **Tests:** `tests/pin-vault.test.js` (26): the sanitisers and transforms; the store over a Map, corrupt JSON in all three keys
  reading as nothing stored; the named-app operations with Firebase mocked at its edges (`../src/firebase.js`, `firebase/app`,
  `firebase/auth`), reading back each call; and the comment-stripped source, which may name no config, no tenant and no popup
  resolver. **Two mutations, both caught:** a copied options object failed two tests, and a switch without the token check
  failed one. `tests/schema.test.js` pins the five new sanitisers WITHOUT a `SCHEMA` raise, for `sanitizeDrafts`' reason
  (localStorage only).
- **Docs:** root CLAUDE.md gains the architecture decision (37,125 → 37,945 characters); `src/lib/CLAUDE.md` the module.
- **Gate:** entry 152.65 kB gz (unchanged: nothing imports the vault yet) · 4986 tests · lint 0 errors, 63 warnings · style OK.

### Phase 3 — PIN login on this device

- **`src/components/PinSettings.jsx`**, Settings → Admin → **PIN login**, after Invite someone (how people sign in on a shared
  device sits between who may use the app and what they did). This phase is its **This device** half; phase 5 adds the synced
  half. **Behind the admin's own password, once per visit**: `confirmPassword` re-authenticates the person signed in now and
  changes nobody's sign-in; the yes is `SettingsContent`'s `pinUnlocked`, above the tab bodies, so a tab switch keeps it and
  closing Settings forgets it. Without it, anyone at a tablet an admin left signed in could Add me (a copy of the ADMIN's
  sign-in) with a PIN of their own. Behind it: **Use PIN login on this device** with a **Device name**, required before it
  turns on; **People on this device**, each with a line from `personStatus` (no PIN yet, paused, cleared, else when it was set
  and last used, on the restaurant's clock); **Add me** (`enrolCurrent`), which opens the new person's PIN boxes; **Set PIN /
  Change PIN**: two masked, digits-only boxes, `pinRefusal`, the two must match, `makeVerifier`, `withPin` on the vault read
  afresh. **Turning it off** asks first when anyone is on it (ModuleRow's question and latch), then `forgetAll` and
  `clearPinStorage`; a sign-in that could not be removed keeps its person and PIN login stays on, so the screen never reads
  "off" over sign-ins the device still holds.
- **It writes no database node**, so nothing here is in Settings' Undo and App's `<SettingsContent` gains no prop. The name box
  and a half-typed PIN report to `reportDirty`. **`pinSupported()`** (`lib/pin.js`): Web Crypto's `subtle` exists only on a
  secure page, and the dev server by the Mac's LAN address is plain http, so there the section says why instead of offering
  the switch.
- **Four calls made here, open to Patryk:** the device must be named before it turns on (the activity log will name it, phase
  9), turning it on adds nobody (Add me is its own button, so an admin who does not work the floor is never on the lock
  screen), a PIN is typed in Settings in two masked boxes (the pad belongs to the lock screen), and the section's place.
- **Measured on DEV at 998 × 507**, behind a local `useState(true)` for the password, reverted before this commit: the empty
  password and the empty name refused; on, the device record and the lock state (unlocked, this session's uid, from now);
  Add me put the account in the vault, its copy at `firebase:authUser:<key>:mgt-pin-<uid>` beside `[DEFAULT]` in IndexedDB, and
  focused the first PIN box; `1234` and a mismatch refused, letters dropped; the save stored a 100,000-round value with no PIN
  in it, in 52 ms on the Mac; a half-typed PIN raised "Unsaved changes" on Close; off asked, then left none of the three keys
  and no vault copy in IndexedDB, with the main sign-in kept; a rename was trimmed and an emptied name refused and put back;
  off with nobody on it did not ask. **Not measured:** the password check itself (Patryk's step: Claude never types a
  password) and the PBKDF2 time on the tablet.
- **A measurement trap, recorded in `mgt-measurement-traps`:** in the Browser pane `focus()` and `blur()` from a script do
  nothing (`document.hasFocus()` is false), so the name box's commit looked broken until `focusout` was dispatched.
- **Tests:** `tests/pin-vault.test.js` 26 → 35 (`confirmPassword` for the person signed in now and for nobody, `passwordError`'s
  sentences, `personStatus` in each state and on the restaurant's day rather than the device's), `tests/pin.test.js` 15 → 16
  (`pinSupported` with `subtle` taken away). **Two mutations, both caught:** dropping the cleared branch, and checking the
  password against another email.
- **Docs:** root CLAUDE.md (the secure page; 37,945 → 38,095 characters), `src/lib/CLAUDE.md`, `src/components/CLAUDE.md`,
  GLOSSARY.md (PIN login, PIN device, session vault).
- **Gate:** entry 152.65 kB gz (unchanged: the section rides in the lazy Admin chunk) · 4996 tests · lint 0 errors, 63 warnings · style OK.

### Phase 4 — the lock screen

- **The lock is App's** (`src/hooks/usePinLock.js`, `src/components/LockCover.jsx`): on a PIN device (a record and at least
  one person) the app is covered unless it is unlocked AND the person signed in is the one who unlocked it
  (`coverOf`, `src/lib/lock-screen.js`). "At least one PERSON", not "one person with a PIN": a device whose only PIN was
  cleared after 15 wrong tries stays locked, or fifteen guesses would open it. App owns the cover so it outlives the remount a
  person switch causes (`key={uid}`); BookingApp stays mounted under it, its page `inert` and its shortcuts silent through
  `locked` in `anyModal`; with nobody signed in, the lock screen stands where the login screen would. While Firebase reads
  the sign-in at boot it covers too, blank when the device was left unlocked, so a boot that opens straight in never flashes
  the names. Every other device takes the branches it always took.
- **The cover is synchronous and opaque, the screen lazy inside it** (`LockScreen`, preloaded on a PIN device): a lock shows
  the cover in the frame it starts. It fades in only over an app that was on screen; up from the first frame it is simply
  there. z 600, the one layer above the refusal toast (`tests/refusal-toast.test.js` now pins both facts).
- **The keys** (`src/lib/lock-keys.js`): ONE keydown listener on `window` in the capture phase, installed by `main.jsx`
  before the first render, so it runs before all fifteen of the app's (several capture-phase, InboxPanel's re-added each
  render; Escape would have closed the modal under the lock, Ctrl+Z undone a Settings change). While the cover is up it
  stops every key but Tab (the dialog's focus trap) and hands it to the lock screen; a key aimed outside the lock also loses
  its default, so a field behind cannot take a digit, and stray focus is pulled back in. Stopping propagation cancels no
  default action, so the lock's own fields type, Enter submits a `<form>` and a focused button clicks: **`LoginForm.jsx`**
  is the login screen's fields moved into a component of their own, as a form, so the lock screen offers the same sign-in.
- **The screen**: one button per person (greyed with the reason when they cannot unlock now: paused, offline; no PIN opens
  the email sign-in), their pad (`PinPad.jsx`: `H.pad` 64 keys, four dots that shake after a wrong PIN, the count said in a
  `role="status"`), and **Sign in with email**, which unlocks for whoever signs in and is the way in when no PIN can open
  the device. One person on the device opens straight on their pad. On the tablet in landscape the pad sits beside the words.
- **The unlock** (`unlockAs`, `lib/pin-vault.js`): gone, no PIN, a pause and offline are refused before the PIN is checked,
  so they never count as a wrong try; a wrong PIN is stored through `withWrongPin`; a right one switches (`switchTo`, which
  now waits for `authStateReady`), records the unlock and starts a new session (`markUnlocked`). A value from fewer rounds is
  made again after the unlock, never before it. The app-start lock (`lockAtAppStart`, `main.jsx`, once per page load) uses
  the default policy until phase 5 brings the synced one.
- **Offline, only the last person can unlock** (`.info/connected`, with `navigator.onLine` until the first connection);
  the others' buttons are greyed and the screen says who can. **The draft warning**: BookingApp reports what is unsaved
  (`draftNoteOf`, the seven surfaces of the unsaved-changes guard, a booking named by its time, never the guest) and the pad
  of a DIFFERENT person says "Ana has an unsaved booking for 20:00. Unlocking as Ben discards it." The same person gets it
  back.
- **Startup cost, measured: +4.5 kB gz** for everything that must decide the lock at boot (the entry and its preloaded
  chunks, gzip -9: 334,874 → 339,403 bytes). The entry alone reads 152.69 → 160.36 kB gz, more than that, because Rolldown
  moved `shortcuts.js` (10.2 kB minified) from the preloaded `atoms` chunk into it: re-chunking, not weight. The first
  version cost +5.3 kB; **`src/lib/pin-store.js`** is the boot half of the vault (the record, the people, the lock, the
  store, the three lock writes, nothing from Firebase, which a test holds), and `pin-vault.js` keeps the Firebase half, the
  people's transforms and Settings' wording, re-exporting the store so no caller changed.
- **Measured on DEV at 998 × 507** (a test PIN device set up from the console by copying the session already signed in, a
  test PIN made in the session; no password typed): PIN login off opens as before; turned on and unlocked, no cover; locked,
  the cover fades in, takes focus, the page goes inert and stops scrolling, and with one person it opens on their pad; a
  reload opens locked with no fade and the reason kept; app shortcuts (`n`, `w`, `/`) opened nothing; a wrong PIN typed on the
  keyboard with a Backspace in it counted once, shook and said "2 tries left before a pause"; the right one on the pad
  unlocked in 376 ms to the cover gone, with the app's `<main>` the same element (no remount) and guard, scroll lock and
  `inert` released. With a stand-in second person (a PIN, no sign-in on the device) and a booking form open: their pad
  warned "…has an unsaved booking for 13:15. Unlocking as Ana discards it."; their right PIN said the device no longer
  holds their sign-in and counted nothing; my own pad warned nothing and the draft was still in the form after unlocking.
  Offline (`goOffline` on the app's database): "Offline: only … can unlock right now." and the other button greyed; back
  online, a pause counted down by the second; the email view focused the email field. A phone width stacks it in one
  column. Cleaned up afterwards: PIN login off, the vault copy gone, the draft discarded.
- **A fault found and fixed while measuring**: the lock screen's keys read the view from the last render, so Escape and
  then four digits arriving before React drew the names typed a PIN into the pad that had just closed and counted a wrong try
  nobody saw. What a key acts on is now a ref set in the same function as the view (`src/CLAUDE.md`, Gotchas). Real typing
  gives React a render between keys, but the pad no longer depends on it.
- **Not measured**: the tablet itself (PBKDF2 time, the person-switch time with PROD data, the pad under a finger), a
  switch to a second REAL account (enrolling one needs its password, Patryk's step), and Sign in with email (a password).
- **Tests:** `tests/lock-screen.test.js` (15) and `tests/lock-keys.test.js` (8) are new; `tests/pin-vault.test.js` 35 → 45
  (`unlockAs` in each answer, the re-hash keeping the PIN's date, `lockNow`, `markUnlocked`, the app-start lock, and the store
  half importing nothing from Firebase). Four guards amended with their reasons: the refusal toast's top layer (the lock
  above it), Settings' preload (the lock screen preloads too), the schema gate's `anyModal` line, and the sanitiser pins,
  re-pointed at `pin-store.js` with the same prints (moved, not changed; localStorage only, so no `SCHEMA` raise). `first-render` mocks
  the eight SDK exports the vault names. **Three mutations, each caught by one test:** "on" decided by PINs instead of
  people, a key aimed outside the lock keeping its default, and the unlock without its offline rule.
- **Docs:** root CLAUDE.md (the lock and its key guard; 38,095 → 38,346 characters), `src/CLAUDE.md` (the auth shell, and a
  Gotchas row: a key handler that reads the screen from the last render), `src/lib/CLAUDE.md` (`pin-store`, `lock-screen`,
  `lock-keys`, the vault's unlock), `src/hooks/CLAUDE.md` (`usePinLock`), `src/components/CLAUDE.md` (`LockCover`,
  `LockScreen`, `PinPad`, `LoginForm`), DESIGN.md (the lock screen; `H.pad`), GLOSSARY.md (lock screen, PIN pad).
- **Gate:** entry 160.37 kB gz (the startup cost is the +4.5 kB measured above) · 5030 tests · lint 0 errors, 63 warnings · style OK.

### Phase 5 — automatic locks

- **The policy** (`settings/admin.pinLock`; its shape is `sanitizePinLock` in `src/lib/session-lock.js`, read by
  `sanitizeAdminSettings`): `{idleOn, idleMins, atOpen, atSplit, atClose, atEndOfDay, endOfDayHour, onAppStart}`, every switch
  on, 10 minutes and 04:00 by default (Patryk). A switch is off only at `false`; a number is rounded and held to its range
  (idle 1–60 minutes, the end of the day 0–6), and a non-number is its default, never its floor (`clampStep` turns null into
  the minimum: a tablet that locks every minute). **`SCHEMA` 6 → 7**: a build without the key rewrites `settings/admin` whole,
  and every lock an admin switched off reads as on again. A new field on an existing node, so no rules change.
- **The triggers** (`src/hooks/useLockTriggers.js`, in BookingApp, which holds the policy and the shifts) run only while the
  device is unlocked (`on` = a PIN device that is not covered). Use is a pointerdown, key, wheel or touch on `window`, in the
  capture phase and passive, plus the mount and the unlock. It asks `dueLock` at once, every 15 s and when the page is shown
  again, reading the session's start from the store as it asks, and it never replaces the reason of a device the store already
  holds locked. Offline pauses it inside `dueLock`; the re-run when `online` turns true catches up.
- **The app-start lock reads the device's copy of the policy** (`mgt-pin-policy`, `readPinPolicy` in `pin-store.js`), because
  `main.jsx` decides it before anybody is signed in to read the node. `useRoles` writes the copy from every READ of
  `settings/admin`, never from the default its state starts at, and on every device, so one that turns PIN login on later
  already holds it. Absent, it is the defaults, which lock.
- **Settings → Admin → PIN login → All PIN devices**: six switches, each with what it does under its name; the minutes and the
  end-of-day hour are `<select>`s under their switch, shown while it is on (the Shifts' split hour's pattern). No password: the
  rules let only an admin write the node. One part per save (`setPinLock(patch)`, merged onto the `adminRef` mirror like
  `setModuleEnabled`), so Settings' Undo names it, in the names Settings shows (`PIN_LOCK_NAMES`, one map): "Lock at closing
  switched off", "Time without use changed".
- **The pad says why it is locked**: a device with one person opens straight on their pad, which showed their name and "Type
  your PIN" and never the reason, so an automatic lock did not say which one it was (measured below). The reason is now a quiet
  line above the name.
- **A fault found and fixed while measuring**: a key dispatched at `window` itself made the guard's `contains` throw (the DOM
  throws on a target that is not a node), so the key reached nobody and the crash report filed a TypeError (one entry in DEV's
  activity log, from this measurement). The keyboard never aims at `window`, but a script or a browser extension can.
  Anything `contains` cannot read is now outside (`lock-keys.js`).
- **Startup cost: +1.1 kB gz** (the entry and its preloaded chunks, gzip -9: 339,403 → 340,477 bytes). The Settings section
  rides the lazy Settings chunk.
- **Measured on DEV at 998 × 507** (phase 4's rig: a test PIN device set up from the console, a test PIN; no password typed):
  - the section drew six switches and two lists. "Lock at closing" off wrote the node and came back through the listener (the
    device copy read `atClose: false`); the pill said "Lock at closing switched off", and Undo put it back;
  - **idle**, at 1 minute, one press and then nothing: locked between 60.0 and 64.7 s after the press (polled every 4 s), with
    reason idle, 1 minute, and whose session it was kept. Changing the setting did not lock at once, which also shows the press
    counted: the session was 2.5 minutes old;
  - **a moment**: idle off, the session's start moved to 12:59 on a day that opens at 13:00. Locked about a minute after the
    last press with "Locked for opening, 13:00", through the real `hoursFor`;
  - **offline**: the connection held down for 90 s with no reconnect (`.info/connected` logged with timestamps), and nothing
    locked although the opening was due at 60 s. Back online, it connected in 179 ms and locked 72 ms later. A first run
    without that rig was undone by the app's own reconnect watchdog (a new row in the `mgt-measurement-traps` skill);
  - **app start**: a reload with "Lock when the app starts" on opened locked, "Locked when the app started" (a Vite full
    reload, by chance); with it off, a reload opened unlocked;
  - cleaned up: the policy back to the defaults through the panel, PIN login off, the vault copy gone.
- **Not measured**: the tablet itself (waking from sleep, where the page is shown before the first touch; the order of that
  event and the touch is the device's), a moment at its real hour (moved by the session's start instead), and the split and
  closing during service.
- **Tests:** `tests/lock-triggers.test.js` is new (14: what counts as use, when it asks, `lockIfDue` locking, measuring from
  the store, keeping a reason, the device copy, and the wiring from App down to the hook). `tests/session-lock.test.js` 23 → 29
  (`sanitizePinLock` and the names), `tests/settings-undo.test.js` 43 → 44 (the sentences),
  `tests/settings-undo-coverage.test.js` 24 → 25 (each part named; a round trip with a switch off), `tests/lock-keys.test.js`
  8 → 9 (a target that is not a node), and `tests/schema.test.js` re-pinned (`sanitizeAdminSettings`, the new
  `sanitizePinLock`, `SCHEMA` 7). **Six mutations, each caught by one test:** the locked-store guard removed, the session's
  start taken from the caller, a hidden page asked, the use listener not passive, no check at once, and the guard's `try`
  removed.
- **Docs:** root CLAUDE.md (the policy and the device copy; 38,346 → 38,656 characters), `src/hooks/CLAUDE.md`
  (`useLockTriggers`, `pinLock` in `settings/admin`), `src/lib/CLAUDE.md` (`sanitizePinLock` and its names, the device copy,
  the guard's fix), `src/components/CLAUDE.md` (PinSettings' synced half, the reason on the pad), DESIGN.md (the reason line),
  GLOSSARY.md (lock policy; PIN login's database sentence), the `mgt-measurement-traps` skill (an outage simulated with
  `goOffline`).
- **Gate:** entry 161.64 kB gz (the startup cost is the +1.1 kB measured above) · 5053 tests · lint 0 errors, 63 warnings
  (each changed file's warnings the same as before; the two new files clean) · style OK.

### Phase 6 — PIN management and self-service

- **On the lock screen, a person's own place on the device** (`LockScreen.jsx`; its sentences and decisions are
  `src/lib/pin-self.js`): **Add me** beside Sign in with email on the names (their email and password, then a PIN typed
  twice); under a person's pad **Forgot PIN** (the email view with their email filled in and the cursor in the password,
  then a new PIN), **Change my PIN** (their PIN, then the new one twice, then the unlock it earned) and **Remove me** (their
  PIN, then "Remove Ana from this device?" with **Confirm — remove me**, which takes the arm guard's wait like every two-tap
  button, and **Keep me**). After **Sign in with email** by anybody who is not on the device with a PIN, the pad asks for one
  ("Set a PIN for next time", or "Choose a new PIN" for a PIN forgotten or cleared), and its bottom-left key becomes **Not
  now** (`PinPad`'s `backLabel`), which unlocks without one. Back and Escape go one step back: a mode of somebody's pad,
  Remove me's last step and Forgot PIN's email view to that person's pad; everything else to the names, still locked.
- **The vault's half** (`src/lib/pin-vault.js`): `unlockAs` is now `checkAs` + `unlockChecked`, the halves Change my PIN and
  Remove me use apart, so their PIN is checked with the unlock's refusals in the unlock's order and a wrong one is counted
  exactly as there: neither is a way round the pause. A right PIN resets the count (`withTriesReset`), as an unlock does.
  `setNewPin`, `keepSignedIn` (after an email sign-in: a copy of the sign-in now on screen, the person added when new, and
  their PIN, refused as `changed` if somebody else holds the main app by then; it also repairs a copy that stopped working),
  `removePerson` (the copy forgotten, then the person; a copy that cannot be forgotten keeps the person, turning PIN login
  off's rule), `signOutMain`, and `signInError` (Add someone's sentences, the login screen's words).
- **Settings → Admin → PIN login, on each person's row**: **Release** while they are paused (the line now counts down by the
  second, since the lock screen can pause somebody while the panel stays open under it), and **Remove**, two taps, its
  sentence under the row. Under the list, **Add someone** beside Add me: their email and password, typed by them and used
  once by a throwaway sign-in (`enrolWithPassword`, phase 2), then their PIN boxes open. Somebody already listed keeps their
  PIN and gets a fresh copy of their sign-in. A half-filled form is a draft, so closing Settings over it asks first.
- **Leavers** (`src/lib/pin-roster.js`, `src/hooks/usePinRoster.js`, in BookingApp): a PIN device stamps each person
  `listedAt` the first time it reads them in People, and a person stamped and then absent has LEFT. They are taken off the
  device on that read, locked or not; when they are the person signed in, or nobody would be left on a locked device, the main
  sign-in goes FIRST (`mainSignInGoes`), because the other order empties the vault while the app still holds a sign-in and
  shows it unlocked under a cover that is fading away. **An empty People is nobody leaving** (a `/roles` never set up, or
  wiped in the console, is not a reason to forget everybody's sign-in). `useRoles` does not register a leaver again from a
  device that lists them as gone (`isListedLeaver`), or one who unlocked it before it read People would put themselves back
  in People from that very device. People's Remove warning says what a PIN device does.
- **Decisions taken here, each Patryk's to overrule:** the `listedAt` stamp (Add someone puts a person on the device before
  People has ever listed them, so "not in People" alone would remove them at once); an empty People removes nobody; the main
  sign-in signed out first in the two cases above; a plain email sign-in by somebody on the device with a PIN goes straight
  in, everybody else is offered a PIN with Not now, and Not now leaves somebody new off the device; Change my PIN and Remove
  me ask the current PIN first; Remove me asks once more after it; Release shows only while paused; Add someone opens the
  person's PIN boxes at once; an admin may Remove themselves in Settings (they stay signed in, and leave the lock screen);
  the button reads **Change my PIN** (the plan's words). `personStatus` keeps its words.
- **`sanitizePinPerson` re-pinned without a `SCHEMA` raise**: `listedAt` is this device's localStorage, read by no other
  build (phase 2's reason).
- **Startup cost: +1.1 kB gz** (the entry and its preloaded chunks, gzip -9: 340,477 → 341,532 bytes). The roster is 837 of
  it (a build without its two call sites: 340,695), because BookingApp runs it on every device; it imports the vault's
  Firebase half only when there is a leaver. The first build cost +1,657: the lock screen's new sentences had gone into
  `lock-screen.js`, which App imports at boot for `coverOf`, so they shipped in the entry. **`src/lib/pin-self.js`** holds
  them now, read only by the lazy lock screen and Settings, and `tests/pin-self.test.js` reads the built startup files for
  three of them (and the source for any boot module importing it).
- **Measured on DEV at 998 × 507** (phase 4's rig: my session copied from the console, a test PIN, stand-ins with a PIN and
  no sign-in; no password typed):
  - the roster stamped me at its first read, about 50 ms after the vault changed, and left a stand-in People does not list
    unstamped;
  - **the pad's three buttons wrapped**: they measure 330.4px and the column under the words was 330 in the 620px card.
    The pad's card is 660 on the tablet now, with 39.6px to spare (the tablet's Roboto can be wider than San Francisco);
  - **Change my PIN** on a stand-in: a wrong current PIN counted (1, "4 tries left before a pause."), the right one set the
    count back to 0, 1234 was refused with its sentence, two different PINs started again, and 1357 typed twice saved it (the
    new PIN checks, the old one does not). The stand-in has no sign-in, so the pad said "PIN changed. This device no longer
    holds Stand-in's sign-in…" and stayed locked: the saved-and-refused path. One reading showed the old refusal still under
    "Type the same PIN again"; it was the Reveal's leaving copy in the hidden pane, gone once a frame was drawn;
  - **Remove me**: Keep me went back to the pad; a tap 8 ms after "Confirm — remove me" appeared was held back (the stand-in
    still there 1.2 s later), the next one removed them, the names said "Stand-in is no longer on this device.", and the main
    sign-in stayed;
  - **a leaver**: a stand-in stamped as listed and missing from People left within 200 ms, while a never-listed one stayed,
    I stayed, the main sign-in stayed and the device stayed locked;
  - **the email views**: Forgot PIN filled in the email and put the cursor in the password, Back went to the pad, Back again
    to the names, Add me started empty with the cursor in the email, and Escape went to the names. 399px tall of the 507;
  - **an empty alert line took 12px** (its margin was on the always-mounted wrapper), doubling the gap above the email
    view's Back: the margin is the sentence's own now;
  - **Settings** (the panel is behind the admin's password; opened through a local `useState(true)`, reverted before this
    commit): Release appeared for a paused stand-in, the line counted 29 s then 27 s, and Release cleared the pause and
    folded away with "Newbie can try a PIN again."; Remove's first tap kept the right edge (859) and grew to 160.1px, a fast
    second tap was held back and the next removed. **Arming had cleared the note above the list, which moved the row up
    19px between the two taps** (the first tap's centre stayed inside the armed button by 1px): arming leaves the note now,
    and the row stayed at 252 → 252. Another button of the row disarms it. Add someone put the cursor in the email, said
    "Enter their email and password." for an empty form, and Close over a typed email asked "Unsaved changes". Removing
    myself said "You are no longer on this device.", Add me slid back in, and Add me plus a PIN typed twice said "Your PIN is
    saved." with the main sign-in kept throughout.
- **Not measured**: everything behind a password, which is Patryk's to type — Add me, Forgot PIN and Sign in with email
  through to the new PIN and Not now; Add someone with a real account — and a leaver who is the person signed in (it signs
  the main DEV session out, which cannot be signed back in without a password; held by `mainSignInGoes`' tests and the
  order test on `usePinRoster`). And the tablet itself.
- **Tests:** `tests/pin-roster.test.js` (14) and `tests/pin-self.test.js` (8, one on the build) are new;
  `tests/pin-vault.test.js` 45 → 58 (Release, the PIN checked on its own, the unlock after it, a new PIN, keeping a sign-in,
  Remove and a copy that cannot be forgotten, the main sign-out, Add someone's sentences, `listedAt`). `tests/arm-guard.test.js`
  lists the two new two-tap buttons; `tests/schema.test.js` re-pins `sanitizePinPerson`. **Four mutations, each caught by one
  test:** an empty People removing everybody, a right PIN at the check leaving the count, the leavers taken off before the
  main sign-out, and the leaver guard dropped from `useRoles`.
- **Docs:** root CLAUDE.md (leavers, in PIN login's paragraph; 38,656 → 38,875 characters), `src/lib/CLAUDE.md`
  (`pin-vault` phase 6, `pin-roster`, `pin-self`), `src/hooks/CLAUDE.md` (`usePinRoster`), `src/components/CLAUDE.md`
  (`LockScreen`, `PinPad`, `LoginForm`, `PinSettings`), DESIGN.md (the lock screen's new views and the 660 card), GLOSSARY.md
  (self-service, the PIN after an email sign-in, Add someone · Release · Remove, leaver), RUNBOOK.md (§6, new: a lost tablet,
  a forgotten PIN, somebody leaving, turning PIN login off).
- **Gate:** entry 162.13 kB gz (the startup cost is the +1.1 kB measured above) · 5088 tests · lint 0 errors, 63 warnings
  (each changed file's warnings the same as before; the five new files clean) · style OK.

### Phase 7 — names

- **People's Name box** (`AdminSettings.jsx`, `PersonNameField`): each person's row leads with a box holding the name an
  admin gives them, its placeholder what the app calls them meanwhile, the first part of their email; "(you)" moved to the
  email line under it. An invitation keeps its address, having no row to write. The name is a draft until the box loses
  focus or Enter (the Restaurant name's way: one write per name, not one per letter), then goes through People's
  `onSetRole`, so it has Settings' Undo ("Name changed for Patryk", the person as they were named before) and is cleaned at
  `setRole` (`cleanPersonName`: one space, trimmed, at most 40). A typed, unsaved name is a draft, so closing Settings over
  it asks first. A sentence under People's heading says what the name is for. `roles/{uid}/name` was already in the rules
  and already written (as `""`), so no rules change and no `SCHEMA` raise.
- **One way to name a person** (`src/lib/roles.js`): `personName(who, roles)`, the name People gives them, else the first
  part of their email; `who` is an email (compared as `normalizeEmail` has it) or a uid, and a history line nobody signed
  ("auto", "staff") is said as it is. **History** (`HistoryPopup`) and **the activity log** (its rows, the person filter,
  and the search, which matches the name and the email's first part) name authors through it, the full address as the
  `title`; History showed the whole address before. **The lock screen's tiles** read the name stored with each person on
  the device, which `rosterPlan` now copies from People on every read of it (the lock screen is drawn while nothing can
  read People); `shortName` falls back through the same `emailFirstPart`. The who's-on chip (phase 8) will use
  `personName`.
- **People is sorted by level and then by EMAIL** (`userRows`), where it was by the name shown: a name sort would move the
  row being named when its box lost focus, under the tap that took the focus (on the next person's box, naming everybody
  in one go). With no names set the two orders are the same.
- **The device's copy cannot loop**: `cleanPersonName`'s output is trimmed and no longer than a PIN device keeps
  (`PERSON_NAME_MAX` = `pin-store.js`' `NAME_MAX`, held equal by a test), so the vault's own sanitising leaves it as written,
  and a plan run on its own sanitised result hands back the same vault.
- **Decisions taken here, each Patryk's to overrule:** the email order; the box in place of the bold name; saved on blur
  with Undo rather than by a Save button; names cleaned and capped at 40; History by name with the address on hover; the
  search matching the email's first part as well; the Undo pill naming the person as they were. **Not changed**: Settings →
  Vouchers still says "Issued … by <email>", which the plan did not list (a question for Patryk, not a ROADMAP entry); the
  activity entry for a rename is the roles write's own "changed people and roles", as for a level.
- **Startup cost: +0.5 kB gz** (341,532 → 342,032 bytes, the entry and its preloaded chunks): the three helpers in
  `roles.js`, the roster's names and History's change, all in the entry already.
- **Measured on DEV at 998 × 507** (no password typed; the Admin tab with my own admin row):
  - People shows a box per person, 260px wide and 44px tall like the level menu beside it: Patryk, an empty one with
    "patryko9996" as its placeholder, Marta and Rubén, in email order within each level;
  - typing "  Patryk   Z  " and leaving the box stored "Patryk Z", the box started again from it, the row stayed at 195 →
    195, the device's copy of my name became "Patryk Z" and the pill said "Name changed for Patryk". Undo put "Patryk" back
    in the database, on the device and in the box, and left my level as it was. The box was left with a dispatched
    `focusout` (React's `onBlur`): in the hidden pane `blur()` fires nothing, the `mgt-measurement-traps` row on `focus()`;
  - a typed, unsaved name: Close asked "Unsaved changes", and Discard closed with nothing written;
  - History of today's booking says "Patryk", with patrykmgtbooking@test.com as its `title`;
  - the activity log says "Patryk" and "patryko9996" (no name) on its rows and in the person filter; "patrykmgt" found my
    246 rows by the email's first part, and "zzzz" none.
- **Not measured**: the tablet; a rename reaching another PIN device; the lock screen's tile drawing a new name (the copy
  on the device was read; the tile is `shortName` of it, phase 4's).
- **Tests:** `tests/roles.test.js` +6 (`personName` by email and by uid, `emailFirstPart`, `cleanPersonName`, the email
  order, `setRole` cleaning a name), `tests/pin-roster.test.js` +4 (names copied, stamped and named in one pass, the copy
  reading back unchanged, the two limits equal), `tests/settings-undo.test.js` +1 (the rename's sentence). **Five mutations,
  each caught:** the roster not copying names, no trim after the cut, the name order back, the Undo sentence's name branch
  gone, and an email compared raw.
- **Docs:** `src/lib/CLAUDE.md` (`roles.js`' names, `pin-roster` and `lock-screen`), `src/hooks/CLAUDE.md` (`roles.name`,
  `usePinRoster`), `src/components/CLAUDE.md` (People's Name box, `HistoryPopup`, `ActivityLogModal`), GLOSSARY.md (a
  person's name).
- **Gate:** entry 162.63 kB gz (the startup cost is the +0.5 kB measured above) · 5099 tests · lint 0 errors, 63 warnings
  (each changed file's warnings the same as before) · style OK.

### Phase 8 — the who's-on chip

- **"Ana · Lock" beside the connection dot** (`src/components/WhoChip.jsx`), on a PIN device only (App's `whoChip`, null
  elsewhere), just before the dot in both of the dot's places: the end of the controls on a tablet, the title row on a
  phone. One tap locks, `lockNow({reason: "manual", by: name})`: the lock screen says "Locked by Ana", and the session stays
  hers, so offline only she unlocks and she gets back what she left (a draft included; anybody else is told about it before
  their unlock discards it, phase 4). Nothing is asked first, since a lock loses nothing. The name is `personName` (phase 7).
- **The dot's popover: Log out becomes Lock on a PIN device** (`ConnectionStatus`' `onLock`, which wins over `onLogout`).
  It closes the popover and locks. Logging out there would leave every PIN sign-in on the device and show the lock screen
  anyway, with nobody's session kept for an offline unlock. The dot's hover description says Lock too.
- **The chip is the quiet button at `H.chrome`**, the height of the search button and the dot beside it, text only: the
  padlock (`LockIcon`) is a booking's "locked to its tables" mark. Its `aria-label` is the visible words exactly ("Patryk ·
  Lock"): the name and "Lock" are separate flex items, and how a browser joins them into one name is its own business.
- **A long name is cut at 72px** (`CHIP_NAME_MAX`), measured: at 998 × 507 with WhatsApp on and today's zoom controls in the
  row, the chip with "Patryk" (37.9px) left the header on its line, and growing the name a pixel at a time the line held
  up to 77px and at 78 the actions took a line of their own (header 84 → 130px). An unnamed "patrykmgtbooking" is 106px.
  72 leaves 5px for a wider zoom label or the tablet's own font.
- **Decisions taken here, each Patryk's to overrule:** text only, no padlock; no confirm before the lock; the 72px cut; on
  a phone the chip in the title row with the dot (the restaurant's line under its name wraps there: header 84 → 96px); the
  popover's Lock with the chip's words ("Lock the app now, so the next person unlocks it with their PIN").
- **Startup cost: +0.3 kB gz** (342,032 → 342,312 bytes): the chip and the popover's Lock, both in the header.
- **Measured on DEV at 998 × 507** (after the app-start lock and my PIN):
  - the chip is 109 × 36 at the end of the controls line, before the dot (832 → 946), on the same line as Follow; the header
    stayed 84px;
  - a tap on the chip locked the device with `{reason: "manual", by: "Patryk"}`, my uid and my session start kept, and the
    lock screen's title said "Locked by Patryk"; the PIN unlocked it again;
  - the dot's popover showed one button, **Lock**, where Log out was, and the dot's description ended "… and Lock"; Lock
    closed the popover and locked the same way;
  - at 375 × 812 the chip (97px) sits before the dot in the title row, and the header is 96px against 84 without it.
- **Not measured**: the tablet and its font; a phone as a PIN device in service; a chip on a device that is not a PIN
  device (held by the source test: App draws it only when `pinOn`).
- **Tests:** `tests/who-chip.test.js` (new, 9: only on a PIN device, the name and the reason, both places, the lock state
  kept, the label, the cut, no padlock, Lock in Log out's place, close then lock); `tests/mobile-bar.test.js` follows the
  dot's two places. **Three mutations, each caught:** the chip on every device, Lock beside Log out, a lock without a name.
- **Docs:** `src/components/CLAUDE.md` (`WhoChip`, `ConnectionStatus`' Lock), DESIGN.md (the chip, in the lock screen's
  section), GLOSSARY.md (the who's-on chip; the dot's Lock).
- **Gate:** entry 162.93 kB gz (the startup cost is the +0.3 kB measured above) · 5108 tests · lint 0 errors, 63 warnings
  (each changed file's warnings the same as before; the new files clean) · style OK.

### Phase 9 — sign-in entries in the log

- **What the log's Sign-in chip lists now** (`kind: "session"`, already in the rules and the log; nothing wrote it until
  now): an unlock, with a PIN or by email, with "took over from Ana" when it switched the device to somebody else; a lock
  by hand; a lock by itself, with its reason (`auto`); joined, added, left and removed; a PIN set or changed, and whose;
  a pause lifted; a PIN paused after wrong tries and a PIN cleared (`auto`); PIN login turned on or off; a leaver taken off
  (`auto`). Every entry names the device, because "which tablet" is what a sign-in entry is read for. The words are
  `sessionEntry` (`src/lib/session-log.js`): "unlocked with their PIN · Bar tablet · took over from Ana", "locked · Bar
  tablet · after 10 minutes without use", "Ben's PIN paused for 30 seconds after 5 wrong tries · Bar tablet". A lock's
  reason is the lock screen's own words: `lockReasonDetail`, split out of `lockReasonText` (`session-lock.js`).
- **Who signs each entry is one rule**: an entry a person causes is written under their own sign-in, one the device causes
  (`auto`) under the account it holds.
  - **On the lock screen, the person**, through `logAs(uid, entries)` (`pin-vault.js`), over their vault app's own database
    connection. Right after an unlock switches the main app to them, the main connection may still be signed in as the
    person before (the database hears of the new token after `updateCurrentUser` resolves), and the activity rule
    (`uid === auth.uid`) would refuse the entry while the sink swallowed the refusal. The vault app has held their sign-in
    all along. Its connection is opened for the write and closed once no write waits on it (a count per person), so a
    device keeps one connection at rest. With no working copy on the device (somebody new who said Not now to a PIN),
    `logAs` writes through the main app when it is theirs.
  - **The device's doings and a lock by hand** go through `logSession`, the activity sink, so under the main app's
    sign-in: the automatic locks (`lockIfDue`), a pause or a cleared PIN (`checkAs`: whoever typed is not signed in), a
    leaver (`usePinRoster`) and App's Lock.
  - **Settings → PIN login** uses `logSession` too, since the admin is the main app there.
- **Where the author's sign-in goes away, the entry comes first.** Remove me writes "left PIN login" and waits for it (at
  most `LOG_WAIT_MS`, 4 s; offline the entry is given up rather than the person kept waiting), because the removal
  forgets the sign-in it is written with. A leaver who is the main sign-in is logged before the main app signs out; any
  other leaver once the removal went through. Turning PIN login off reads the device's name before its record goes.
- **Not logged**: the app-start lock at boot (nobody is signed in yet, so there is no honest author); a wrong PIN that
  neither pauses nor clears; a sign-in renewed through Add someone (it changes nobody on the device).
- **The builder lives in `session-log.js`, not `activity.js`** (where the plan put it, beside every other entry's words).
  Built in `activity.js`, the lazy lock screen and Settings importing it made the bundler split two chunks out of the
  entry (`roles.js`, `pin.js` and `session-lock.js` in one, `special-days.js` in the other), and the startup set grew by
  1,667 bytes gz. In a file that imports only what the entry and those chunks already share, the phase costs 658. Measured
  with gzip -9 over the entry and the chunks it preloads, against a build of phase 8's commit in a temporary worktree.
- **Decisions taken here, each Patryk's to overrule:** every unlock is an entry, the same person's too; "took over from"
  names whose session the lock held; the device's name in every entry; only the wrong tries that pause or clear a PIN are
  logged; a renewal is not; the entries' words.
- **Startup cost: +0.7 kB gz** (342,312 → 342,970 bytes).
- **Measured on DEV at 998 × 507** (device "Claude test", after the app-start lock):
  - five wrong PINs for the stand-in "Newbie" paused it and wrote "Newbie's PIN paused for 30 seconds after 5 wrong tries ·
    Claude test" (Automatic) under my account; the four before it wrote nothing;
  - my PIN unlocked and wrote "unlocked with their PIN · Claude test" under my sign-in over my vault app's connection:
    `mgt-pin-<uid>`'s database was opened, nothing was refused, and afterwards that connection was closed
    (`repo_interrupt`, not connected) while the main one stayed up;
  - the chip's Lock wrote "locked · Claude test", and an idle lock run through the live `lockIfDue` wrote "locked · Claude
    test · after 1 minute without use" (Automatic);
  - read back from `activity` by `at`, all five were accepted by the rules, and the log's Sign-in chip lists them with
    "Patryk" as the author.
- **Not measured**, each needing a password Claude does not type or a second real account: the email sign-in paths,
  Change my PIN and Remove me, Settings' PIN login handlers (behind the password), a leaver, and "took over from" between
  two real accounts (unit tested with Firebase mocked). They are Patryk's, on the tablet.
- **Tests:** `tests/session-entries.test.js` (new, 19: the words, the device's half, and who signs each entry, read from
  the source); `tests/pin-vault.test.js` (+8, with `firebase/database` mocked: an unlock over the person's own connection,
  closed after; the main app for the same person with no copy; a pause and a clear under the account the device holds;
  `tookOverFrom`; nobody on the device; a refusal; `LOG_WAIT_MS`; two writes closing the connection once. Its source test
  now holds that the only database the vault opens is a vault app's); `tests/lock-triggers.test.js` (+1: a lock by itself
  is one entry); `tests/who-chip.test.js` (the Lock logs). **Mutations: 11 run, 10 caught.** The survivor, reading the
  lock's person after the switch rather than before, changes nothing: only the unlock record moves it.
- **Docs:** `src/lib/CLAUDE.md` (`session-log.js`), `src/hooks/CLAUDE.md` (`useLockTriggers`, `usePinRoster`,
  `useActivityLog`'s three fields), `src/components/CLAUDE.md` (the lock screen,
  PIN login), `useActivityLog.js`' header (its three fields are no longer added only there), GLOSSARY.md (the sign-in
  entries).
- **Gate:** entry 163.58 kB gz (the startup cost is the +0.7 kB measured above) · 5137 tests · lint 0 errors, 63 warnings
  (each changed file's warnings the same as before, by rule) · style OK.

### Phase 10 — manager PIN

- **What it does.** On a PIN device a refusal can become a question. Somebody signed in who may not delete a booking taps
  Delete, and instead of "You don't have permission" a dialog says "Patryk can't delete bookings. Ana's PIN approves it
  this once.", with the booking it is about (guest, day, time). Whoever on the device holds the right taps their name (with
  one such person the dialog opens on their pad) and types their PIN; the dialog closes and the refused action carries on
  by itself, as the person who started it. They stay signed in, and the booking's history says it was them. The log says
  who approved it.
- **What can be approved** (`APPROVABLE`, `src/lib/approval.js`): take, edit, status, assign, table blocks, the waitlist;
  redeem, issue and void a voucher; Delete booking. Not the settings rights (somebody without them never sees those
  screens), not Delete customer data, not Export the data, not Administer the app, and not See WhatsApp costs (the server
  refuses that one, with the person's own token).
- **Who can approve**: anybody else on the device who holds the right, read with roles enforced from `/roles`. With nobody
  who can type a PIN now, the plain refusal is said, unchanged.
- **One action** (`approval.js`). An approval ends at the first of: the person's first non-silent write; the surface it
  opened closing (or one it was asked from closing with nothing opened); a lock or a change of person; five minutes. The
  write that spends it marks it at once and drops it in a microtask, because one action can ask its right twice in one
  handler (completing the party at a table and seating the next). Two approvals for ONE action add up: completing a booking
  with a voucher can need two rights, and a second approval that replaced the first had the two asking for each other for
  ever. It is module state, as `activitySink.js` is: what spends it is the write path in three hooks, and React state would
  be read one render late by the action that runs in the handler that gave it.
- **The gate is `refused(cap, how)`**, which was every refusal already. `how.again` is what an approval carries on with;
  without one a refusal is only said. It answers `false`, `true` (refused and said) or `"asked"` (nothing to say). `again`
  is always `later(name, …args)` or `laterOn(id, fn)`, which read the app's actions as they are THEN (`actionsRef`), never
  the tap's closures: the PIN takes seconds, and a booking can have changed or gone.
- **Whose connection writes.** The person's own, as always, with one exception: the rules ask Delete booking of `auth.uid`,
  so an approved delete's `update()` goes over the approver's own vault-app connection (`report.via`, `updateAs`), and so
  does the skip date of a standing booking's week, first. Every replay of that write goes the same way. This connection
  then has no local copy of it, so nothing rolls back by itself when it is refused: `writeWithRev` reads its rev again and
  `useRecurring` the node (`usePersistence` already resyncs). And **an approved delete's Undo arms when the write lands**,
  as a move's does: armed at the dispatch, a tap in between put a booking back that the delete then removed.
- **Its PIN is the lock screen's** (`approveAs` is `checkAs` plus a working copy of the sign-in): a wrong PIN counts and
  pauses the same person the same way, and a right one resets the count. A second place to type a PIN must never be a way
  round the pause. No working copy, or no network, is said and approves nothing.
- **The log line** is written over the approver's own connection, before the action's write: "approved for Patryk: delete
  bookings · {b:…} · 2026-12-05 16:00 · Bar tablet". It stores no guest's name; a deleted booking's name is read off the
  row that deleted it (`goneNames`), so erasing a customer still has ONE entry to rewrite.
- **Saves that ask again.** An approval opens a form, and the form can outlive it (a lock, five minutes). `doSaveNew`
  asked its right at Save already; `doSaveEdit`, the walk-in's Seat (both functions, since the kitchen confirm re-enters
  the second) and `forceReshuffle` ask now too. Asking again costs nothing while the approval holds.
- **Patryk's answers** (2026-11-29, four questions): a standing booking's week deleted under an approval is written by the
  approver, both writes, so they must hold Manage standing bookings as well; offline nobody can approve; the pill
  "Approved by Ana: delete bookings" shows briefly over what the approval opened; the log names the right in its own words.
- **Decisions taken here, each Patryk's to overrule:** the list above; Settings' guest-tag chips stay disabled without Edit
  bookings rather than asking; the dialog's Cancel is in its footer and the pad's Back appears only with several approvers;
  an approved delete's Undo waits for the landing; a second tap within half a second of a spent approval does nothing at
  all; the inbox's keys stand down under any other surface; the wording.

**Found and fixed while building it**
- **A double tap on the button that spends an approval put the question back.** The tap closes what it was pressed on, but
  an `Overlay` takes taps until its exit is over, so the second tap reached the same Delete and asked again for what had
  just been done (measured: 150 ms apart, the dialog came back; with `justSpent` it does not). The half second is the arm
  guard's, on the monotonic clock.
- **The inbox's keys acted under a confirm.** With "Delete conversation?" open, S toggled select mode and ↓ moved the open
  conversation (measured on the code before: yes). `InboxPanel` takes `onTop` (App's `topModalId === "inbox"`) and stands
  down; the approval dialog, whose PIN is typed on the same keyboard, is why it was found.
- **Enter can never reach the surface the question was asked from** (Delete, in the delete confirm): the dialog takes its own
  keys, and `enterAction` swallows Enter for `approve`, which `MODAL_ENTER_ORDER` lists first, for a press it did not hear.

**Two facts about the React Compiler, both measured with `eslint --stdin`**
- A ref declared BELOW the handlers that read it makes the compiler give up on the whole of BookingApp (35 findings and
  more appeared, 63 being the cap). Moving `viewActionsRef` up instead reported the strip's own closures over it (+1
  `refs`). So `actionsRef` is a second ref, declared up with `formRef`, copied from `viewActionsRef` in a layout effect.
- `Date.now()` called in `delBooking` was flagged (`purity`), so the landing's age is asked of `withUndoDelta` (`age()`).

**Measured on DEV** (998 × 507, device "Claude test". Rights were taken away by a temporary local override, and the same override
let the person signed in approve their own action, because DEV has one account Claude can be signed in as; both reverted
before the commit, with the diff against the saved clean files empty but for those lines):
- the dialog: 660 × 451 at top 28, no scroller, named "Approval needed", `aria-modal`, focus on the dialog; the names view
  660 × 293; on a phone (375 × 740) a sheet, names then pad; light and dark;
- a wrong PIN counted, shook and said "Wrong PIN. 4 tries left before a pause."; a paused person is greyed with the time
  left; Escape and Cancel approve nothing; `N` typed in the dialog opened no form under it; a lock closes it and unlocking
  does not bring it back;
- a right PIN: the delete confirm opened by itself with "Approved by Patryk: delete bookings" over it for about 3.5 s; the
  delete landed in about 500 ms **with the main connection offline** (`goOffline(db)`), which is what proves it went over
  the approver's; Undo appeared on the landing and restored the booking; the next delete asked again;
- a standing booking's week, main connection offline: the skip date (`recurringRev` 92 → 93, `skipDates` holding the
  date) and the delete both landed over the approver's, and the generator did not make it again;
- an approved edit: the pill over the form, Save spends it, the next edit asks; Completed, which saves in the tap, shows
  no pill; the walk-in's Seat and the Reshuffle ask again after a lock and an unlock, and Cancel keeps the form; with
  nothing open the pill sits in the toast slot, and it goes when Settings opens;
- offline: "You don't have permission to delete bookings. Approvals need a connection.", and an open dialog says "No
  connection. Approvals need one.";
- the activity log's rows, in order: "approved for Patryk: delete bookings · ZZ Approval A · Sat 05.12 16:00 · Claude
  test", then the delete, the deleted booking still named.
- **Not measured, Patryk's:** a real staff and manager pair with Enforce roles on, so the database refusing the staff
  member's own delete and accepting the manager's, which the offline runs above stand in for; and a finger. An approver who
  is somebody else was exercised in the unit tests only.

- **Tests (+145):** `tests/approval.test.js` (new, 75: what can be approved and by whom, the approval's life, every one of
  the 33 approvable refusals in the source by function with its `again`, the order of the questions, that the dialog's
  sentences are in no startup chunk), `tests/approval-modal.test.js` (new, 29), `tests/write-gate.test.js` (+13: a write
  spends it at its dispatch, a held one at its queueing, a replay and an auto-effect never; `via` carries a write and its
  replay, landing and refusal), `tests/pin-vault.test.js` (+8), `tests/activity.test.js` (+6), `tests/recurring.test.js`
  and `tests/rev-guard.test.js` (+5 each: the write over an approver's connection and what is read again after a refusal),
  `tests/delete-undo.test.js` (+2), `tests/modal-keys.test.js` and `tests/session-entries.test.js` (+1 each).
  **Mutations: 149 run in two batches** (104 on the core and the vault, 45 on App's wiring): every one caught but one, which
  changes nothing (`approveAs` is never called with `online: false`, the dialog having refused the digit first). The first
  pass left survivors that were missing tests, all written: a queued replay spending an approval, the pill's order, the
  inventory of the gates, Book from the waitlist's `also`, a row gone by the time of the PIN.
- **Startup cost: +2.7 kB gz** (342,970 → 345,701 bytes, gzip -9 over the entry and the chunks it preloads; both trees built
  and measured with one script). It is the approval's state and App's 33 questions; the dialog (2,879), the lock screen and
  the vault are lazy, and the dialog is preloaded with the lock screen on a PIN device.
- **Docs:** `src/CLAUDE.md` (`refused`'s answers, `actionsRef`, a save asks again, two compiler facts), `src/lib/CLAUDE.md`
  (`approval.js`, `approval-copy.js`, the vault, `session-log.js`, `revGuard.js`, `activity.js`), `src/hooks/CLAUDE.md`,
  `src/components/CLAUDE.md`, root CLAUDE.md, DESIGN.md (the dialog), GLOSSARY.md, RUNBOOK.md (an approval that says the
  device no longer holds somebody's sign-in).
- **Gate:** entry 166.29 kB gz (553.53 kB) · 5282 tests · lint 0 errors, 63 warnings (each changed file's warnings the same
  as phase 9's, by rule) · style OK.

### Adjustments after phase 10 (Patryk, 2026-11-29)

One commit each. His answers are in each item.

- **One Lock.** The "Ana · Lock" chip of phase 8 is gone (`WhoChip.jsx` deleted): it took room in a header that has none, and
  Lock is already where Log out is, in the dot's popover. The popover now says who is signed in by NAME on a PIN device, with
  the email under it, since the chip was the only place that did. The phone's header is main's again. `tests/who-chip.test.js`
  is `tests/dot-lock.test.js`, which also holds that there is one Lock.
- **One chevron in every droplist** (Patryk: "as if they were too much aligned to the right … all places across the app"). The
  browser's arrow ignores `paddingRight` in Chrome on the Mac, so v17.8.0's 18px had never moved it: measured, 5px from the
  edge, on the pill's border where a level menu is 696px wide. `mkSel` and Layout's `SEL_INP` take it away and draw the app's
  ChevronDownIcon (`--select-chevron`, one SVG per theme because an image cannot read a token; the test holds its ink to
  `--text-muted` and its path to the icon's). The country and time-zone pickers, which draw the icon themselves, move from
  12 to the same inset (`SEL_CHEVRON_INSET`, 14). Every `<select>` in the app takes one of the two styles, which
  `tests/select-chevron.test.js` (8) sweeps. Seen on DEV: both select sizes and both pickers in light, the pickers in dark.
  Not seen on the Android tablet or iOS: `appearance: none` is why it should not differ there.
- **Settings' buttons at the right** (Patryk: Invite, Remove and Capabilities, and "check what else"). His answers: People on
  one line with the controls in one group at the right; also the four menus named beside them (Time without use, End of the
  day, Keep entries for, Keep messages for), PIN login's buttons and the module question's; and outside Admin, General's
  + Add tier, Vouchers' Issue voucher, WhatsApp's Refresh and a reminder's Edit / Delete. Of two answers the one that acts is
  at the far right, so Save PIN, Add, "Turn PIN login off" and "Turn … off anyway" now follow Cancel and Keep it on.
  Measured on DEV: a person's row 176 → 76px in the 800px card; arming Remove keeps its right edge and its line (748 and
  429.25 at 800; 342 and 350.5 at 375, where the group wraps under the name); every moved button ends at its card's 859 at
  998. The PIN panel was seen with its password gate opened by a local edit, reverted before the commit. Left where they are:
  filter and tag chips, steppers beside their label, and "+ Add country", which is the last chip of its list.
  `tests/settings-right.test.js` (7).
- **The Timeline's legend explains the day's flags** (Patryk; his answers: icon and words in the pills' row, and a flag counts
  when a booking of the day CARRIES it, drawn or not, so a zoom changes nothing). `dayFlagsOf` (`blockFlags.jsx`) reads
  `railFlagsOf`, so a flag added to the block cannot go unexplained, and uses the print's `legend` words; the double-booked
  marker, which is not a rail flag, is named last. Seen on DEV, 09.12.2026: "Deposit taken · Prefers outdoor · Locked to its
  tables · 2 or more past no-shows"; a booking changed elsewhere to prefer indoor and table 3 added "Not seated in the zone
  asked for" and "Asked for particular tables", and changed back both left after their ease; today "Locked to its tables"
  alone; at 375 the lines wrap with no sideways scroll. `tests/day-flags.test.js` (8). The double-booked entry was seen in
  the tests only.
- **A standing booking's week no longer comes back** (the first of phase 10's open questions; Patryk: refuse, naming the
  right). Deleting one asks Manage standing bookings beside Delete bookings whenever the generator would make the week again
  (`weekComesBack`: its rule exists, the date is from today on, after the rule's start, not skipped). Refused: "This is one
  week of a standing booking. You don't have permission to manage standing bookings." On a PIN device it is a question, for
  the missing right, answered by somebody who holds both; both writes are theirs, the skip date first (phase 10's
  connection). A past week, a week of a removed rule or one already skipped needs Delete bookings alone, as it cannot come
  back, and the mark, which the database would only refuse, is not sent. `refused` gains `own` and `why`.
  **The bug itself was not reproduced on DEV**, where Claude has one account, an admin: the refused mark is the rules' own test
  (`tests/rules/`), and that the generator makes an unskipped week again is `tests/recurring.test.js`.
  Measured on DEV with the right taken away by a temporary override (reverted; diff against the clean copy empty): the form's
  Delete said the sentence and opened no confirm; with an approver it asked "Patryk can't manage standing bookings. Patryk's
  PIN approves it this once." over "ZZ Weekly · Tue 01.12 19:00", the right PIN opened the delete confirm by itself, and after
  Delete the booking was gone, `skipDates` held 2026-12-01 and the week was not made again.
  Tests +18: `tests/approval.test.js`, `tests/recurring.test.js` (one agrees with the generator), `tests/delete-undo.test.js`.
- **Cancelling keeps asking no right** (the second question): Patryk, leave as it is.
- **The inbox's confirms are named by their question** (a third question; Patryk: fix it). "Archive conversation?" and "Delete
  conversation?" drew their title as a `<div>`, so `Overlay` found no heading and each was announced as "Dialog"; "Delete N
  conversations?" (`InboxPanel`) was the same defect, found on the way. All three are the `<h2>` the other seven confirms use.
  Measured on DEV: "Delete conversation?" and "Delete 8 conversations?" each name their own dialog over the inbox's, with the
  same 17px / 700 / 8px below. The archive confirm was not opened there (no listed conversation had a linked booking).
  `tests/a11y.test.js` (1), and `tests/short-viewport.test.js` counts the panel's headings apart from the confirm's. Left then: the week view and the two block
  modals, named in the last block below.
- **A voucher names the person, not the email** (the fourth question; Patryk: show the name). Settings → Vouchers' "Issued … by"
  and a reversed redemption's "by" go through one component (`By`, `VouchersSettings.jsx`): `personName`, with the stored email
  as hover text, as History has it. `roles` is passed App → Settings → the tab → the row. Measured on DEV: two accounts' rows
  read "Issued 21.11 by Patryk Gmail" and "Issued 14.11 by Patryk", each with its email as the title. No reversed redemption was
  opened. `tests/voucher-by.test.js` (2).

### Last additions (Patryk, 2026-11-29)

Two questions the adjustments left open, and what ROADMAP could add to this version. One commit each; his answers are in each item.
Of the four ideas planning had deferred he took one, cut down (Lock all PIN devices); the server PIN, today's staff first and the
approval of settings stay in ROADMAP. Of the older entries: the emptied layout list and the split direction button.

- **The week view and the block dialogs have a name** (Patryk: "More", hidden). All three were announced as "Dialog": measured on the
  week view before (`aria-label` "Dialog", no `aria-labelledby`), and read from the code on the block modal's two views. The week
  view gets a hidden `<h2>` with the app's one name for it; the block modal's visible titles become `<h2>`s, at the same place in
  both views, because `useDialog` resolves the name once, on open. Measured on DEV at 998 × 507: "More"; "Table 6 — Sun 29.11", then
  "Block table 6" after + Add block with the SAME element; 17px / 700, margin 0, the title row 24px as before. `tests/a11y.test.js`
  (+2) counts headings against Overlays in every file, so a new modal without one fails; it counts and does not pair them.
- **The legend explains the note corner** (Patryk: "Note or tag", first). It is on a block with a note or a tag, so "Note" alone would
  have been untrue. `hasNoteCorner` (`blockFlags.jsx`) is the one question, asked by the block and by `dayFlagsOf`, which now takes
  `tagsOf(b)`, the block's own tag line; it stays out of `railFlagsOf`, so the rail and the printed sheet are as they were. The icon
  is `NoteCornerIcon`, a block with its corner folded and filled: six candidates rasterised at the 14px it ships at, and the block's
  pencil is a smudge at that size (Patryk's to overrule). Seen on DEV at 998 × 507, the
  booking edited by a second write: a note brings the entry in sideways, clearing it folds it away, spaces bring nothing; 09.12 reads
  "Note or tag · Deposit taken · Prefers outdoor · …". `tests/day-flags.test.js` (+5).
- **An emptied layout list stays empty** (ROADMAP, from the v18.19.1 review). Removing every join group, every cross-group combo or
  every seat count saves an empty list, RTDB drops it, and `sanitizeLayout` read the absent field as the default's, so 4 groups or 30
  combos came back on the echo and Settings' Undo said "Changed on another device". Every saved layout now carries `v: 1`
  (`priorities` and `pickRules` have theirs inside): with it an absent list is an empty one, without it (every layout stored today) it
  is the default's as before. `SCHEMA` 8, because a build without the marker saves the layout with it gone. Measured on DEV: four groups
  removed, stored with `v` and no `joinGroups`; Undo put "1 + 2" back; removed again and reloaded, 0 groups and "30 combos" (the old
  code: 4). DEV's layout restored afterwards. `tests/layout-emptied.test.js` (11, 7 of them red on the old code); six mutations of
  the marker, each caught.
- **The split button says why it cannot turn** (ROADMAP; Patryk: dimmed, a tap says why). At the tablet's 998 a Timeline does not fit
  beside another view, so the direction button wrote `v`, the repair effect wrote `h` straight back, and the title went on offering
  "Switch to side by side". `sideBySideFits` is now the one question the repair, `fitTimeline` and the button ask, at the split's own
  ratio; a turn it refuses raises the refusal toast, "Too narrow to put the timeline side by side.", which is the hover text too. The
  button is `aria-disabled`, so the tap arrives, and dimmed as the split menu's refused direction is. Its look is kept while the
  tools leave: read off a split that had just become null, the icon changed on the way out, as it already did for a side-by-side one.
  Measured on DEV: at 998, opacity 0.45, the toast drawn, the stored split untouched; at 2400, turned both ways; narrowed
  again, the repair stacked it and the button dimmed; left, still 0.45 while it faded. `tests/split-turn.test.js` (11).

### Phase 11 — Lock all PIN devices

Patryk, 2026-11-29, cut down from the "admin overview" planning had deferred: for a tablet left unlocked somewhere, or lost. **His
answers:** it locks the device it is pressed on too; one tap, no confirm; above the switches in Settings → Admin → PIN login → All PIN
devices.

- **Stored:** `settings/admin.lockAll = {n, by}`, a count and the admin's name. No rules change: the node is admin-only to write, with
  its rev pair and no `.validate`. `SCHEMA` 9, because a build without the key saves the node with the count gone. A count and not a
  time, so no two clocks are compared.
- **The rule (`lib/lock-all.js`, pure but for the lock and the log):** each device keeps the last count it heard (`mgt-pin-lockall`, PIN
  device or not). Never heard one: remember it, lock nothing. Higher: lock an unlocked PIN device. Lower (a refused press rolled back,
  a restored backup): remember it, lock nothing. A locked device keeps its reason. Read from storage every time, because a second tab
  with a copy of its own would act on a press again after somebody unlocked. It is asked in `useRoles`' `settings/admin` listener, so
  only ever of what was READ: the state's default would look like the count falling and rising, and lock everybody at each start.
- **The press (`pressLockAll`):** counted as heard here before it is written, since the echo is synchronous and the server may still
  refuse. Landed: "locked all PIN devices" under the admin, then this device's own lock, logged like every other's ("locked · Bar
  tablet · by Patryk, from Settings", Automatic). Refused: the red banner, the old count back, and the stored one heard again, because
  a press that won the race took the same count. The plan had this device lock without its own line; it has one, so every device that
  locked says so.
- **Settings' Undo does not notice it.** The state and what every admin writer returns go through `withoutLockAll`; only the mirror
  holds the press, and `writeAdmin` merges onto the mirror. `onLockAllPin` is in `NOT_UNDOABLE`: an Undo cannot unlock a device.
- **Who is connected:** a PIN device's presence child gains `pin: {id, name, locked}`, written by one `record()` for the connect, the
  heartbeat and, through `subscribePin`, the moment it changes. `locked` is `coverOf`'s, so the list says what the device shows. The
  plan had no `id`: with it two tabs of one device are one row. No rules change and no `SCHEMA` raise (presence is ephemeral; an older
  build's child has no `pin`).
- **Settings:** the devices in `FoldRows` (name, "Mac · Chrome · this device", "Unlocked by Ana" or "Locked"), then "A device that is
  off locks when it next connects." with the button at its right. Without a connection the button is off and says so, and "No PIN
  device is connected now." is hidden, because this device cannot know. The answer is said in an always-mounted `role="status"`.

**Measured on DEV, 998 × 507**, two tabs on one account, the second with the `mgt-pin-*` keys kept in memory so it stood for another
device: the list followed the first tab turning PIN login on, locking and unlocking; a press locked the first in place ("Locked by
Patryk, from Settings"), stored `{n: 1}`; an Undo of "Lock at opening" made BEFORE the press still worked after it and left the count;
the PIN unlocked it and a reload with the app-start lock off locked nothing; offline through a second press ("No PIN device is
connected now." in the other tab), it locked when it came back, once; offline, the button was disabled at 0.6 and a press wrote
nothing; pressed on the PIN device itself, it locked 419 ms later, not on its own echo, and Settings was still open under the lock
after the PIN. The log read: press, device's lock, unlock. At 390 wide the button falls under its sentence, at the right. **Not seen
live:** a refused press (the race and the refusal run in the test, against a write that echoes), a second real device, and a tablet.
**Known limits:** a device that unlocks before it has heard a press locks once more; a write in flight when the connection drops lands
on reconnect; nothing reaches a device that is off; after a restored backup lowers the count, a device off through the restore and the
next press can miss that press. Two crash entries in DEV's log ("Should have a queue") are Vite hot-swapping a hook into `ViewSwitcher`.

`tests/lock-all.test.js` (32). 23 mutations: 21 caught as written, one line was dead and went (`seen === n`, which `n > seen` already
answers), one needed a case added (which tab speaks for a device). Startup bundle (entry and preloaded chunks, gzip -9): 346,366 at
`f0c89b9c`, 346,947 after the four follow-ups, 347,864 now.

### The reviews and the device tests (2026-11-29)

`/find-animation-opportunities`, `/review-animations`, `/improve-animations` and `/security-review` over the whole branch, then the
full test on the restaurant tablet (DEV, 998 × 507, over USB) and on the iPhone 18 Pro Max and iPad Pro 13-inch simulators, iOS 27.2,
Safari. What they found, with Patryk's answers; one commit each.

- **Nothing prints while the device is locked** (security, medium; Patryk: fix it). The day sheet and the printed timeline stand beside
  `#root`, because the print stylesheet hides `#root`, so Cmd+P on the lock screen printed the day. Measured on the tablet with the print
  media emulated: `#root` hidden, the sheet shown, 7 rows, 7 phone numbers. App mounts neither while `locked`.
  `tests/under-lock.test.js` (2) also holds the list of what the print stylesheet shows; both halves of the gate mutated, each caught.
- **Everything under the lock is closed** (security, medium; Patryk: fix it). The cover is opaque over a mounted app, and only the two
  content children were `inert`: with a booking form open under the lock, its dialog was in the accessibility tree with the guest's
  name, phone and Delete, and `window.find` found the guest. App draws the app inside `UnderLock` (`inert`, `display: contents`);
  `PopupShell`, portalled to `<body>`, asks the context. Measured on the tablet: the form open, locked, the tree went from 275 nodes
  with the guest to 70 without, `window.find` false; after the PIN the form was there again. `tests/under-lock.test.js` (+3) renders it
  and lists every portal.
- **The lock hands focus back** (found checking the item above). After the same person's unlock over an open booking form, focus was on
  `<body>`, with StrictMode off too, so a keyboard was nowhere. `LockCover` keeps what had focus when it took it and gives it back in the
  commit that uncovers (`afterLock`): the control, or the dialog round a text field, so the on-screen keyboard does not rise by itself;
  nothing when another person's unlock remounted the app. In the cover's cleanup React undid it (new row in `src/CLAUDE.md`). Measured on the
  tablet: the form's dialog has focus, the keyboard stays down. `tests/focus-return.test.js` (+4).
- **`/wa-connect` asks the lock** (security, medium; Patryk: fix it). That page is a second document with the same sign-in, and the lock
  is the app's cover, so on a locked tablet it signed itself in and asked the server in the name of the person who unlocked last. It now
  asks what the cover asks (`coverOf`), live, and while that says covered it offers nothing and asks nothing. An attempt already in Meta's
  window is left to finish. The server's answer is kept with the person it answered, so the next unlock asks again. Measured on the locked
  tablet: "This device is locked…", no `wa-onboard` request. `tests/wa-connect.test.js` (+2). Its bundle 467.28 → 473.89 kB.
- **One status line, and nothing under it moves** (motion review, high; Patryk: in the status line). A wrong PIN arrived as an alert above
  the pad and pushed it down: 23px on the stacked lock screen, 47 in the approval on the iPhone (a 4821 typed at once came in as 4-8-2-4,
  a second wrong try), 45 on the iPad; going offline moved the names 23px; and the pause was said twice, one of them not counting.
  `PinStatus` is the one place, two lines tall whatever it says, on both screens. A pause or offline outranks an older refusal; a pause's
  own sentence is heard once and goes with the first tick; the live region is off while it counts (the dialog's was read out every
  second). `pausedText` also says what is left before the PIN is cleared. Four sentences shortened to fit two lines at 375px; the dialog's
  names say what to do in the line, where a lost connection takes its place. Measured in the pane at 375 × 667 over five wrong tries, the
  pause, its end and offline: the pad's 5 at 322.2 throughout on the lock screen and at 280.7 in the dialog, the names at 277.1 and 148.2
  both ways, and at 998 × 507 the words and the pad alike. `tests/pin-status.test.js` (11); the line's four inks on both card grounds in
  four themes (`tests/contrast.test.js`, +16).
- **The lock card keeps one size on the tablet** (motion review, medium; Patryk: one size for both). Tapping a name took the card from
  560 × 281 to 660 × 374 in one frame, and Back took it back. The names are 660 wide and stand on the pad's height (`PIN_PAD_HEIGHT`), and
  two names fill the row (`auto-fit`, in the approval dialog too). Measured in the pane at 998 × 507: 660 × 374 at 169, 66.5 for the names,
  the pad and the names again. `tests/pin-pad.test.js` (3), which holds that height to the pad's own drawing.
- **The pad's motion** (motion review: one high, two low; Patryk: all). Every fourth digit greyed the whole pad and its two buttons and
  brought them back 80 to 200ms later, two flashes; a check greys nothing now, and the handlers refuse a tap meanwhile. A wrong PIN emptied
  the dots in the frame the shake began, so four empty rings shook; they shake filled and empty at its `animationend` or the next digit.
  The end of a pause relit the pad in one frame; it eases over 150ms, through `filter`, which the keys' own transition lists. Measured frame
  by frame (headless, 998 × 507, 440 × 956, 1032 × 1376): filled through all 25 frames of the shake, no key disabled or greyed, the pad and
  the card still; with reduced motion the dots empty without it. `tests/pin-pad.test.js` (+4), `tests/approval-modal.test.js` (+1).
- **No tap waits for a double tap** (tablet, high; Patryk: the whole app). In a Chrome tab that opened straight onto the lock screen, taps
  landed about 200ms late and quick ones were lost (5 of 5): the browser kept its double-tap zoom on. `html { touch-action: manipulation }`
  took them to 3 to 10ms with none lost (tried live on the tablet before it was written). Pinching and scrolling are unchanged, and the
  Timeline's `pan-x` and the Plan's `none` only narrow it. `tests/stylesheet.test.js` (+1): a missing rule shows nothing and throws nothing.
- **Room for the keyboard** (iPhone and iPad, medium; Patryk: both). The lock's email form was centred in the whole cover, so the keyboard
  covered Log in and Back; the cover pads by it now (`useKeyboardInset`). And Settings' PIN boxes and Add someone opened under the fold of
  an iPhone, then under the keyboard: they bring themselves into view (`useIntoView`), and the person's row comes back once they close,
  which on the tablet Save PIN had left just above the fold. Measured on the simulators: iPhone, the card 18 to 446 of a visible 447, Log in
  313 to 357; iPad in landscape 402 visible, the card's 428 scrolling inside the cover with both fields and Log in showing; Change PIN on
  the last row above the fold, the box 246 to 290 and Save PIN 298 to 342 of a body ending at 381; Add someone the same. The Reveal and the
  scroll wait while iOS slides its sheet in (no frames ran for 1.6s the first time). `tests/into-view.test.js` (13),
  `tests/keyboard-inset.test.js` (+2).
- **A PIN box is not a password box** (iPhone and iPad, medium; Patryk: fix it). Each focus of New PIN or Again opened Safari's "Use a
  strong password?" over the keyboard. Measured on iOS 27.2, on a page with nothing else on it: a password box with `autocomplete` `off`
  and with `one-time-code`, a text box under `-webkit-text-security` with either, and one masked only after its first digit (at its second
  focus) all bring it; a plain text box does not, empty, filled, focused again or saved. So `PinField` holds dots and the digits are
  state (`pinEdit`, `lib/pin-dots.js`). Measured in the app on the iPhone: the digit keypad at once, `••••` in both boxes, no sheet on
  going back to the first, none on Save PIN. The dots are drawn at `T.display`, 22 over 17: at the field's own size they were 6px
  across. `tests/pin-dots.test.js` (15).
- **Words and buttons** (three, low; Patryk: all). While Remove me ran, Keep me and Escape went back to the pad and stopped nothing: the
  person was removed all the same, with nobody told. Now neither leaves (`backFrom`), and Keep me is greyed. The email view said "It unlocks
  the tablet for you." on a phone: this device. And in Settings' PIN login rows, at 375px with Release showing, the first tap of Remove
  wrapped the buttons, from 245 to 342 across and 351 down to 33 to 193 and 399, so the second missed it. The group reserves its armed
  width, and on a row narrower than that Remove reserves its own. Measured at 320, 340, 375, 421, 430, 500, 560, 620 and 998, paused and not,
  in Chrome, and at 375 in Safari: the right edge and the line are the same before and after. `tests/pin-self.test.js` (+5),
  `tests/settings-right.test.js` (+2).
- **A waking tablet is covered while it reconnects** (tablet, medium; Patryk: cover it, five seconds at most). A tablet that slept through its
  idle time wakes offline for about two seconds, and offline nothing locks, so the day's bookings were on screen until the connection was
  back and the lock came. Shown again offline with a lock due, the app is now covered (`lib/lock-hold.js`, `lockOrHold`), at once and with
  "Reconnecting…"; then the lock, with its own reason; or, after 5 s with no network, the app as it was. The hold is not a lock: nothing is
  stored, and no session ends. A tap on it is not use, which would have put off the lock it stands in for. Measured in the pane with the
  clock 11 minutes on and the connection cut: covered within 40ms of being shown, the app back at 5.0s, the lock ("after 10 minutes without
  use") 0.6s after the connection returned, with a press on the cover in between. `tests/lock-triggers.test.js` (+14),
  `tests/lock-screen.test.js` (+1); 19 mutations, each caught.
- **Over a phone's dialog, the pill stands above its buttons** (iPhone, low; Patryk: move it down on phones, refusals too). "Approved by
  Ana: take bookings", like any refusal raised inside a dialog, was drawn where the view's toasts float, which on a phone is halfway down
  the sheet, over the form's fields. The part of a sheet that scrolls says where it ends (`lib/sheet-room.js`), and the pill stands on what
  is under it. Measured on the iPhone (440 × 796): the form's buttons from 727, the pill 686 to 719; Settings 725 and 684 to 717, and with
  the keyboard up 382 and 326 to 374, two lines; over the inbox above the draft card, 543 to 591; closing the form as it fades, it goes from
  686 and never drops. On the iPad, and with nothing open, as before. Opening the form as the approval dialog leaves, its first frame is
  already right (177 over the form's buttons made that tall, the approval's being 69): the room is read in the commit that mounts it.
  `tests/sheet-room.test.js` (18); 25 mutations, each caught.
- **The Undo pill stays on screen when the list is scrolled** (iPhone, medium, as old as v15.8.0; Patryk: fix it in this version). The toasts
  stood at the top of the view and scrolled away with it, with Lock navigation on or off, so an Undo armed low on the List was never seen. Their
  layer is sticky now, with no height (`StatusToasts`), and the refusal toast borrows the layer's own box, so the two stand in one place.
  Measured in the pane in all three views, at 375 × 812 with Lock navigation off and at 998 × 507 with it off, on and in a split: at rest the
  pill and the view are where they were, to the tenth of a pixel; scrolled to the end it stands 12px under the top of what scrolls (120 with
  the header pinned), where it was up to 373px above the screen. With a real swipe, on the iPhone and the iPad, Lock navigation on and off: 12
  under the top in all four (the view scrolled by 221, 491, 273 and 249px), and Undo pressed there undid it on both. `tests/toast-layer.test.js`
  (8); 14 mutations, each caught.
- **Two thumbs can type a PIN** (tablet and phones, medium; Patryk: count the lift). A browser makes a click of a touch only when that finger
  was alone on the screen, so when the next finger landed before the last one lifted BOTH digits were lost. Measured on the pad in headless
  Chromium, with an overlap of 2, 5, 10, 20, 40 and 80ms, and on the iPhone and iPad (iOS 27.2), two fingers at once: 0 digits of 2 each
  time. One finger never lost any, at gaps from 200 to 0ms and holds down to 2. A digit and Delete now count when their own finger lifts
  (`liftPress`, `lib/keyboard.js`): 2 of 2 in all of them, and the right PIN typed with each finger landing 20 and 60ms before the last one
  lifted is read in order. A finger slid off its key types nothing; nor does a swipe from a key that scrolls the card (Chromium at 400 × 420,
  the iPhone on its side); the mouse, the keyboard and a script's click count once. `tests/keyboard.test.js` (+9), `tests/pin-pad.test.js`
  (+4); 19 mutations, each caught.
- **The lock hands focus back in Safari too** (iPhone and iPad, low; found in the last pass over the fixes). The app is made `inert` in the
  commit before the cover's (`ModalPresence` mounts its child in an effect), and Safari has dropped focus by the time the cover asks, so it
  kept `<body>` and gave nothing back. It asks the record of recent blurs too now (`heldAtLock`), as a dialog does. Measured on both, with a
  booking form open and locked: a focused text field gave `<body>` after the unlock and gives the form's dialog, a focused button gets focus
  itself; in Chrome both as before. `tests/focus-return.test.js` (+5); 9 mutations, each caught.
- **SECURITY.md §5, PIN login** (Patryk: add it): what the lock holds against and what it does not, where the PIN is kept, what an approval
  covers, and the two limits that are accepted.
- **The first thumb to lift counts on the tablet too** (tablet, high; found checking the fix above there, with real touches: a virtual
  touchscreen, `adb shell uinput`, Chrome 158 at 998 × 507). A lift counted only if its `touchend` could be cancelled, which is how a swipe
  that scrolled was told apart; the first of two thumbs to lift, while the other was down, has one that cannot be, so its digit was lost: 1 of
  2 at overlaps of 5, 20, 40 and 60ms, still or moving 1 to 3px (2 of 2 when the second lifted first, as Chromium on the Mac had it). And
  both browsers take two fingers for a scroll when one moves a little, 8px there and 5px on the iPhone and iPad: 0 of 2. A press is now
  judged by its own finger, which may move 16 screen px between landing and lifting. Measured: 2 of 2 in every one of those, and with moves
  of up to 12px; a whole PIN typed by two overlapping thumbs (held 80 to 140ms, overlaps 5 to 100, moves up to 5px), unlocked six times of
  six; on the iPhone and iPad two fingers that moved 5px, 2 of 2. Still nothing: a finger slid off its key, a swipe from a key that scrolled
  the card (179px in Chromium at 400 × 420, 80 on the iPhone on its side), an 18px swipe. One finger that moved 8 to 12px, which Chrome had
  called a scroll, types its digit, once. `tests/keyboard.test.js` (+6); 30 mutations, each caught.
- **The hour ruler stands under the installed app's strip** (found in the same pass, medium; as old as the strip over the ruler, v18.14.2;
  Patryk: fix it here). An installed app paints 12px of the page's colour over its top (`.mgt-edge`), and with Lock navigation off the page
  itself is what scrolls, so a stuck ruler had 9px of its hour labels under it. `--edge-h` says how much of the page's top the strip covers:
  0, 12 in an installed app, and 0 again inside `main` when the shell scrolls there. The strip's own height, the ruler's `top`, body's
  `scroll-padding-top` and a drag's edge scroll (`scrollBounds`) read it. Measured with the strip forced on (no installed DEV app to open) at
  998 × 507 in Chromium and on the tablet, the iPhone and the iPad: 9px hidden, now 0 (the labels from 3 to 15). A block focused from behind
  the ruler lands 8px clear of it, as in a tab; a booking held with a real touch under it scrolled the page from 364 to 203 and went to the
  row under the finger, undone. Unchanged: a browser tab, Lock navigation on (Chromium, iPhone), a split. `tests/timeline-ruler.test.js`
  (+6); 17 mutations, each caught.
- **The wake, measured on the tablet** (what phase 5 and the hold had not seen on a device; the screen filmed). Ten minutes asleep, the page
  frozen by Chrome at 5 min 50: "Locked after 10 minutes without use" is in the page before its first frame, 207ms after it is shown, then
  "Offline: only Patryk can unlock right now" for half a second while it reconnects. Both simulators the same, ten real minutes each. What is
  on the screen BEFORE that frame is not the page's: a kept picture of the app from when the screen went off (Android's or Chrome's), 0.8s on
  a page asleep for 20 seconds and 0.5s on a frozen one, then faded into the page. A mark put on the page as it was hidden was not in it, so
  nothing here can change it; a device locked before its screen went off shows the lock there. SECURITY.md §5 says so.

### The Vercel review (2026-11-30)

Patryk installed Vercel's plugin for Claude Code and asked which of its tools fit this app, with every finding fixed in this version. What was
run, by hand and read-only against Vercel: the functions, caching, client-side security, environment, CI and React guides, the firewall guide,
and the connector. Each finding below was measured or read in Vercel's own documentation before it counted.

- **Sign-in starts without the popup code** (low). `getAuth()` brings the SDK's popup and redirect resolver, which an app with email and
  password has no use for. On a phone, a tablet or Safari the SDK starts it on every app open and waits for it before reading the stored
  sign-in, and it begins with a `<script>` from apis.google.com that the CSP refuses: one console error per open, seen on the sandbox with a
  phone's user agent. `firebase.js` calls `initializeAuth` with `getAuth`'s own three persistences in its own order, so a device keeps the
  sign-in it has. The vault's fallback to `getAuth` is gone too: the SDK answers the same call with the instance it has. Startup JavaScript
  349,110 → 345,034 bytes gzipped. `tests/csp.test.js` (+2), `tests/pin-vault.test.js` (+1); 2 mutations, each caught.
- **A Vercel preview opens the DEV database** (medium; Patryk: use DEV, over skipping previews). Vercel builds a preview for every push to a
  pull request, of a commit nobody has merged, and it was a production build on the restaurant's database (2026-07-16), with only the key's
  referrer list and Vercel's own login in the way. `firebase.js` reads `VITE_DEPLOY_ENV`, which both builds inline from Vercel's `VERCEL_ENV`,
  and can only ever send a build TO the sandbox, as the override beside it. The check Vercel gives a pull request stays, and it is the only
  thing that tests `vercel.json` before a merge. Built both ways and read in the output: `preview` says DEV, `production` and a local build say
  PROD, in the app's chunk and in /wa-connect's. `tests/firebase-split.test.js` (5); 5 mutations, each caught.
- **The content security policy names its hosts** (medium; Patryk: narrow it). The page could talk to any googleapis.com host (Google's
  storage and spreadsheets among them), any Firebase database in the world and any firebaseapp.com frame: somewhere to send the bookings for
  any script that got in. It is now the two sign-in hosts, `wss://*.europe-west1.firebasedatabase.app` (the SDK is sent on from a database's
  address to a server in the same domain, so the domain is as narrow as it can be) and no frame at all; /wa-connect keeps Meta's hosts and
  drops its own origin and firebaseapp.com from what it may frame. Enforced on the dev server and asked in headless Chromium, because the
  Browser pane ignores a policy (`mgt-measurement-traps`): sign-in, token and both database addresses answered, seven hosts, two databases
  elsewhere and the frames were refused, nothing was refused as the app started, and a phone's user agent no longer logs the apis.google.com
  error. A restaurant with its database in another region adds its domain, and the test fails until it does. `tests/csp.test.js` (+3);
  6 mutations, each caught.
- **Sign-in's connections are opened early** (low; Patryk: yes). Nothing is drawn until Firebase has confirmed the stored sign-in with two
  Google hosts, each a connection of its own (TLS set-up 180 to 255 ms). Two `preconnect` hints open them while the bundle downloads: the
  first sign-in call 774 → 641 ms, the median of five cold starts each in real Chrome. Under automation neither Playwright nor Chrome acts on
  a hint, so the first comparison read as no gain (`mgt-measurement-traps`). The inline script and its hash are untouched.
  `tests/csp.test.js` (+1); 3 mutations, each caught.
- **The server functions run beside the database** (medium; Patryk: Paris). They ran in Washington (`iad1`, read from the sandbox's own
  `x-vercel-id`) while both databases are in Belgium, and one inbound message makes five to seven calls to the database, each waiting for the
  last. `vercel.json` says `cdg1`, the one region the free plan allows, for both projects. And each endpoint staff wait on stops after 60
  seconds, 120 for a file, instead of 300: the webhook, the nightly job and the onboarding keep 300. A `functions` key that names a file a
  project does not deploy fails its build, so none names a simulator handler. Not seen live: it takes a deployment.
  `tests/vercel-functions.test.js` (5); 7 mutations, each caught.
- **A customer's file is not kept on the device** (medium, privacy; Patryk: stop caching). `wa-media` let a browser keep a customer's photo,
  voice note or document for 24 hours, where the privacy notice (both languages) says the booking system shows it from Meta and keeps no copy
  and SECURITY.md said it was never stored. It answers `private, no-store`; the page still keeps one in memory for a minute. And every other
  answer from `/api` left with Vercel's default, `public, max-age=0, must-revalidate`: `vercel.json` says `no-store` for all of them. Checked
  and left: a long-lived header on `/assets` (the worker already serves those cache-first, and a header rule lands on a 404 too, so a device
  could keep the failure past a rollback). `tests/csp.test.js` (+2), `tests/api-handlers.test.js` (+1); 5 mutations, each caught.
- **A text the customer got is never "not sent"** (medium; found while reading for the time limits). The database write after a text's send
  was unguarded, so a database error answered 500 for a message Meta had taken: the composer put the text back and the next press sent it
  again. `wa-media` has answered 200 with `stored: false` since v18.8.0, and both endpoints now store through one function (`storeSent`,
  `api/_lib/outbound-core.js`). What the reply box says about it is the bullet on how a send ended, below. `tests/api-handlers.test.js` (+4);
  12 mutations, each caught.
- **Meta gets ten seconds to answer, and silence is not a failure** (medium; Patryk: ten seconds, and say it may have arrived). No call to
  Meta had a limit. One that hung held its function for Vercel's 300 seconds, and a SEND that hung then read as a plain failure, which staff
  answer by sending it again. `api/_lib/meta.js` has one `fetch` now, a limit for each kind of call, and sorts a failure into the two kinds
  that are opposites to a customer. Nothing left this server (a refused connection, an unknown host; measured on Node 24 and held over real
  sockets): 502, not sent. Anything else: 504 with `unanswered: true`, nothing stored, and an automatic reply that got no answer is not sent
  again. A 5xx without Graph's own error counts as no answer (something in front of Meta gave up); a 200 whose body was lost is sent; a
  read's lost body is no answer, never "0 messages this month". **The measuring found one thing worse**: `fetch` quotes a header value it
  refuses, so a Meta token with a line break inside it would have been answered to the browser and logged, in `send failed: Headers.append:
  "Bearer …"`. None of `fetch`'s own words is forwarded now. `tests/wa-time-limits.test.js` (39), `tests/api-handlers.test.js` (+8);
  40 mutations, the one missed caught by a case of its own.
- **Re-check asks the database once** (low). It read the conversation, then the messages, then the three settings, each after the last had
  answered. The five are asked for together, and the refusals come in the order they had. `tests/api-handlers.test.js` (+1, which holds every
  read until all five have begun); 4 mutations, each caught.
- **The viewed date's first value is read once** (low). `useState(todayStr())` reads the clock, in the restaurant's zone, on every render of
  BookingApp and keeps only the first answer; the simulator's panel read localStorage the same way. Both pass a function, and nothing else in
  `src/` is seeded by a call. The guide's other React rules that apply without Next.js were read against the code and found nothing.
  `tests/clock-reads.test.js` (+1); 2 mutations, each caught.
- **No package runs a script when it is installed** (low; Patryk: no to them). npm 12 blocks an install script `package.json` has not decided
  about and warns on every install; npm 11 runs it, in Vercel's build too. `allowScripts` answers no. The question named two packages
  (`@firebase/util`, `protobufjs`); npm 12.2.3, asked from a scratch copy, named a third, `fsevents`, which ships built and has nothing to
  run, so the same answer covers it. Written as `npm install-scripts deny` writes it, the lockfile unchanged, and `ls` then says nothing is
  unreviewed. npm 11.11, the one installed here, ignores the field. `tests/install-scripts.test.js` (2); 3 mutations, each caught.
- **A send whose chat could not be read says it was not sent** (low; found while writing the bullet below). Both sending endpoints read the
  conversation unguarded, so a database error left as Vercel's bare 500, which gives no reason and reads the same as a function that died
  after the message had gone. It is a 503 with its reason, and the 404, the 410 and this have one copy (`openConversation`,
  `api/_lib/outbound-core.js`; `tests/wa-moved-reply.test.js` holds both endpoints to it). `tests/api-handlers.test.js` (+2); 9 mutations, each
  caught.
- **How a send ended is said in the reply box, and a message that may have arrived is never called unsent** (medium; Patryk: both sentences,
  and the strip only where the chat is not on screen). A text's failure went to the notification strip, which is behind the open inbox and
  inert, and a connection that broke half way read as a plain failure. `src/lib/wa-send-outcome.js` sorts a send into three endings (it went,
  it did not, nobody knows) and holds their sentences; both senders are one request (`postSend`), which refuses before anything leaves where
  there is no connection, because a fetch that fails for that cannot be told from one that broke on the way. A text, a file and a Retry are all
  said by `say`, in the box of the chat they were sent from; with another chat open, or the inbox closed, the strip says it with the guest's
  name, and the sentence waits in its own chat too. The text stays in the box and the file stays attached unless the customer has it.
  **Two faults found while doing it**: a second press on Retry, while the first was still waiting for WhatsApp, sent the customer the same text
  again (one at a time per message now); and one slot held "a file is on its way" for every chat, so a second customer's file made the first
  one's look unsent, and sendable again (the box's state is four maps of chats). Live on DEV at 998×507 with the endpoint's answers stubbed in
  the page: for a text, unanswered, refused, a bare 500, no connection, stored nowhere, and an answer that came with another chat open or the
  inbox closed; for a file, unanswered, stored nowhere and an answer with another chat open; for a Retry, unanswered and refused (two presses,
  one request). Not seen there: "the connection dropped", which the dev server words as the harness not running, and two files in two chats at
  once, since one chat on DEV has an open window; both are held by tests.
  `tests/wa-send-outcome.test.js` (45), `tests/wa-media.test.js`, `tests/wa-reply-drafts.test.js`; 68 mutations, the one missed (by the
  test's own helper) caught once the helper was fixed. The startup bundle is 0.5 kB gz larger.
- **The database gets ten seconds where staff wait for it** (medium; found by the live check below). With the database out of reach a send
  hung: firebase-admin waits for a connection for ever, and `get()`, `set()` and `update()` neither answer nor fail while there is none
  (measured, 14.5: 25 seconds, with a server that was never there and with one that stopped). So the 503 above was never given where it
  mattered, Vercel would end the function after a minute, and the box would say the message may have reached the customer about one that had
  not left. `inTime` (`api/_lib/rtdb.js`) rejects after ten seconds, the limit Meta has, on the read before a send, the two writes after it, a
  file's message, a Re-check, the two role gates and the connected number. A write given up on stays queued and lands when the connection is
  back, so "Sent to the customer, but it could not be saved in this thread" may be followed by the message, and "Don't send it again" holds
  either way. The webhook, the prune and an onboarding's own calls go on waiting, because one of theirs landing late would hold its claim on
  the automatic reply or be skipped by Meta's resend: the reply and the draft would never be made. `tests/api-handlers.test.js` (+25),
  `tests/wa-send-outcome.test.js`; 30 mutations, two missed by a webhook test that stopped at its first read and caught once it asked about
  each wait.
- **A sign-in that could not be checked is not a refused one, and an endpoint's waits fit in its time** (low; found while asking what else a
  send waits for). Checking a sign-in needs Google's public keys, which an instance's first request fetches with no limit: 45 seconds on a
  server that took the connection and said nothing (measured, firebase-admin 14.5), so a send could be cut before it had begun and read as
  "may have reached the customer". And keys that could not be fetched were a 401 "invalid token", which sends staff to sign in again for a
  fault that is not theirs. Both are a 503 now, "your sign-in could not be checked, try again in a moment", on every endpoint staff call; the
  SDK gives the second the code of a bad token, so its words tell them apart. The waits of one request, each a millisecond inside its own
  limit, add up to 50 s for a text, 110 for a file and 56 for a Re-check, and a test holds each under its `maxDuration`, since past it Vercel
  answers instead. `tests/api-handlers.test.js` (+16), `tests/wa-rtdb-hardening.test.js`, `tests/wa-send-outcome.test.js`;
  18 mutations, each caught.
- **Checked live over the whole section**: the app's start, the lock by hand, the lock at the app's start and both PIN unlocks, over the
  sign-in that starts without the popup code (both sign-ins in the same IndexedDB store, nothing in the console, the test device taken off
  again). And a send from the app's own reply box through the real endpoints, with firebase-admin on the database emulator and a stand-in for
  Meta on real sockets: sent and stored (0.4 s); Meta silent (504 at 10.0 s), broken off, a gateway's 502 and a refusal, each with its own
  sentence; a 200 whose body was lost (stored); Meta out of reach, a chat whose window had shut and one that does not exist; the database out
  of reach (503 at 10.0 s, Meta not called, the text back in the box), the same press again once it was back (0.1 s), the database gone
  after Meta had taken the message (`stored: false` at 14 s; the message in its thread 6 s after the database returned), and Google's keys
  silent (503 at 10.0 s). Not seen before a deployment: the CSP, the region, the time limits and the headers as production serves them.

### /code-review fixes (the ship run)

The review (`/code-review` at max, over `origin/main...HEAD`) raised fifteen; each was checked before it was acted on, and all fifteen were
fixed here, one commit each (Patryk: every finding in this session, nothing to ROADMAP). Two more were found while the fixes were read over
and the disproved ones written up, and are fixed here too: `dropCopy` and the pause.

- **A second approval forgot what the first one had opened.** An edit approved, then a table pick approved inside its form: the second
  took the form and the picker for what it was asked FROM, so the picker closing ended both, and Save asked for the edit's right again (run
  through the real core: `bookingEdit` no longer covered). `grantApproval`, added to one in force, now keeps the first one's base less what
  has closed, and counts what is open past it as opened. `tests/approval.test.js` (+2).
- **Turning PIN login off could leave somebody's sign-in behind.** Add me, Add someone and an email sign-in on the lock screen each wrote
  the person when their sign-in answered, and nobody asked whether PIN login was still on: run through the real module, the device read off
  with `uidB` in `mgt-pin-vault` and their sign-in in IndexedDB. They join through one function now, `joinDevice`, which refuses and forgets
  the copy; turning off (`turnPinOff`) asks again until nobody is left, so one who joins while it runs goes too. Found with it: Add
  someone's Cancel, "Close without adding anybody", added them when the sign-in was already on its way, and so did closing Settings. Both
  call it off before anything is kept; pressed in the moment their copy is being written, the copy goes again (`dropCopy`, found reading the
  fix over: run, it stayed, of somebody no list on the device names). `tests/pin-vault.test.js` (+8), `tests/add-someone.test.js` (new, 5),
  `tests/session-entries.test.js`; 12 mutations, each caught.
- **Back did not call off an email sign-in on the lock screen.** The form signed in on the MAIN app, so an answer that came after Back (or
  Escape) switched the device's sign-in under the names: the app under the cover became that person's with nobody's PIN, and for somebody new
  the screen jumped to "Set a PIN for next time" (run through the screen's own functions). `LoginForm` takes how to sign in now, and the lock
  screen's is made in a throwaway app and switches the main one only if its view is still on screen over a locked device. Back stays live
  while it runs, because Firebase waits up to a minute for an answer. `tests/lock-screen-steps.test.js` (new, 6), `tests/pin-vault.test.js`
  (+1); 6 mutations, each caught.
- **An email sign-in could unlock the device as one person while the app was signed in as another.** `keepSignedIn` answered `changed` when
  the main app held somebody else by then (two tabs of the app), and the lock screen unlocked and logged the first person all the same, so
  their bookings were written as the second (run). Every email unlock without a new PIN asks `mainIs` as it happens now and says "Somebody
  else signed in on this device meanwhile."; a copy that could not be kept still lets its owner in. Found with it: the copy was made before
  the question, so the other person's sign-in stayed on a device they need not be on. `tests/lock-screen-steps.test.js` (+4),
  `tests/pin-vault.test.js`; 5 mutations, each caught.
- **Back while a new PIN was being saved lost its log lines.** After an email sign-in the person and the PIN were stored, and the sign-in log
  never said that they joined or that a PIN was set, because those lines were written with the answer and the answer belongs to the view that
  had gone (run). They go out with the save; the unlock's line stays the view's. `tests/lock-screen-steps.test.js` (+4); 2 mutations, each
  caught.
- **Change my PIN's pad outlived a removed person.** Taken off the device under it (Settings in another tab, a leaver), the new-PIN pad stood
  with no name on it and took eight digits before it said that they were gone (run), because any new-PIN pad was let stand without its
  person, and only the one after an email sign-in may. One question, `needsThemHere` (`lib/pin-self.js`), says what is drawn and what takes a
  digit. `tests/lock-screen-steps.test.js` (+3), `tests/pin-self.test.js` (+1); 3 mutations, each caught.
- **A People removal the server never took still wiped the person's PIN.** The SDK shows a removal on the device that made it at once, and
  `usePinRoster` read that as "People lists them no more": an admin's Remove that was refused, or made offline and lost with the page, deleted
  the PIN and the sign-in of somebody still in People. `useRoles` holds whoever its write removes until the server answers (`holdLeavers`),
  and nobody held has left; a refused removal's row is back before the answer is heard (read in the SDK, `repoUpdate`). `tests/pin-roster.test.js`
  (+7, useRoles' own write lifted and run); 7 mutations, each caught.
- **An approval acted on what had gone, or moved, while the PIN was typed.** Accept, Apply changes, Open booking and Add to waitlist in the
  inbox carried on with the conversation as it was tapped, so a message that came meanwhile opened the form on the old date and size; and the
  table picker's Save threw on a booking another device had deleted (run), leaving the approval in force. `approved` asks first, about the
  booking and whatever else the action names (`gone`), and then nothing is granted, nothing goes in the sign-in log, and the reason is said.
  The doors take the chat as it is then; a time chip is dropped with the request it was drawn for. The table picker's is older than this
  version: with its booking deleted under it nothing was drawn and the page stayed inert (measured on DEV: no dialog, 5 inert regions, + New
  among them), so its entry leaves the stack now, as does a question to a manager about that booking (on DEV: none inert, and "This booking
  was deleted on another device."). `tests/approval-doors.test.js` (new, 12), `tests/approval.test.js` (+3); 15 mutations, each caught.
- **A clock set back switched the automatic locks off.** `dueLock` took a session that starts, or a last use that happened, in the future as
  it stood, so the idle time was negative: after a tablet's clock that was six hours fast corrected itself, nothing locked by itself for six
  hours (run). A stamp more than a minute ahead says no more than junk does, so it locks, as junk always has; each stamp is judged on its own.
  Found with it, by the new test: an unreadable session start is 0, and `todayStr(0)` is today, so `lastMoment` looked back two days for a
  moment instead of nine. `tests/session-lock.test.js` (+4); 7 mutations, each caught.
- **A page nobody touched locked the one in use.** Two pages of the app on one device share one lock, and each counted only its own presses:
  ten minutes of booking in one tab, and the other decided "after 10 minutes without use" (run: pressed a second ago, locked). A use is
  written to `mgt-pin-use` as well, at most every five seconds, and the asking reads it from storage beside the session's start; `dueLock`
  judges it apart from the page's own, so one that cannot be read spoils nothing. Checked in two tabs on DEV, the idle one asking: no lock
  due while the other is in use, one due eleven minutes after, and without the shared use one due at once. `tests/lock-triggers.test.js`
  (+8), `tests/session-lock.test.js` (+1); 12 mutations, each caught.
- **A device could lock by a rule that was switched off.** `useRoles` started at the default policy, every lock on, and the triggers ask it
  before `settings/admin` has been read: with the idle lock off, a device opened offline and left for ten minutes locked "after 10 minutes
  without use" as its connection came back. The state starts at this device's own copy of the policy now, which the app-start lock already
  read; a device that has never read one still starts with every lock on. `tests/lock-triggers.test.js` (+4, the state's initialiser run);
  4 mutations, each caught.
- **An abandoned log line left a connection open.** The writes waiting on a person's own connection were counted by person, and one given up
  with its sign-in (Remove me, offline) never settles once its database is deleted (read in the SDK: an interrupted `set` is neither sent nor
  failed), so its one stayed: somebody who came back to the device had their next connection opened and never closed (run: `goOffline` called
  0 times). Counted by database now. `tests/pin-vault.test.js` (+1); 4 mutations, each caught, the old counting among them.
- **A booking's History could take the app to the error screen.** The hover text on each line's author asked `h.by` for its "@" without asking
  whether it was text, so a line whose author is stored as `true` or a number (a hand edit, an old import) threw as the popup opened, where
  v18.20.0 drew the line (run). Such a line is said as "staff", as one nobody signed is. `tests/history-popup.test.js` (new, 2, the popup drawn
  with no DOM); 2 mutations, each caught.
- **Settings asked to discard a change nobody had made.** People's Name box compared the cleaned draft with the stored name as it was, so a name
  with two spaces in it (a hand edit, a name from before the box) made every Close of Settings ask (run). `personNameChange` (`lib/roles.js`)
  cleans both, and the box starts from the name as the app shows it. `tests/roles.test.js` (+2); 5 mutations, each caught.
- **A test's introduction stood above other tests.** "The hook cannot go round it" in `tests/write-gate.test.js` was left above the two approval
  blocks when they were put in before its own. Moved back over it; no test changed.
- **A clock set back kept a paused PIN paused** (the clock fix's other half, found while writing up what the review had disproved). A pause set
  while the tablet's clock was six hours fast read "Paused for 361 minutes" once it was right (run), for a pause of 30 seconds. `pauseLeft`
  takes one further off than any the pad gives as none; the count stays, so the next wrong try pauses again. The three screens still start
  their tick on the stored time, because their own clock can be older than the pause. `tests/pin.test.js` (+1); 3 mutations, each caught.
- **Disproved, with nothing changed.** A wrong-PIN pause ended by moving the tablet's clock: SECURITY.md §5 says so ("The count and the clock are
  the device's"). A lock reason reading "NaN:00": every hour is rounded where it is read (`clampHours`, `lib/special-days.js`; `sanitizeShifts`;
  `sanitizePinLock`). A voucher's author crashing as History's did: `sanitizeVoucher` makes one that is not text "" (`lib/vouchers.js`). Ctrl+Z
  undoing a setting under the approval dialog: Settings' shortcut asks whether Settings is the topmost surface (`onTop`, App).
- **The dev database's crash entries** were read before the push: the newest are `usePinRoster.js:38` at 19:30, three dev pages hot-reloaded as a hook
  was added to it. A fresh load of the head filed none.
- **Gate at the ship run's head:** entry 562.87 kB / 170.02 kB gz · 5,783 tests (also in UTC and Pacific/Auckland) · lint 0 errors, 63 warnings ·
  style OK. No rules change, so no `test:rules`.

## v19.0.1 — five service fixes

**Date:** 2026-12-03 · **Branch:** `fix/v19.0.1-service-fixes`

**Why:** Patryk reported five problems from service. Four were reproduced against the real library in Node, and one (a booking
drawn on its table AND in the Unplaced row) against his PROD backup of 2026-12-03 and its activity log. The plan, with his
decisions, is `/Users/patrykzychowicz/.claude/plans/engineering-debug-there-are-a-staged-lightning-of-e2b471d4-d3c0-4a1a-a495-b57fa2366b0e.md`.
**His decisions** (2026-12-03): version 19.0.1, a patch, although two fixes add something to the screen; the Reshuffle suggestion
is fixed AND confirmed with Reshuffle's own pass; the form skips the hour rules when a save leaves the date and time unchanged;
deposits go in the Summary's notes list ("Notes and deposits (N)"); bookings the day's hours refuse get their own strip section,
"Outside the hours"; on a special day the opened Summary's first line is its hours. **No `SCHEMA` raise, no rules change**:
nothing stored changes shape.

### Phase 1 — the Reshuffle suggestion asks what Reshuffle sees

- **The fault (reproduced):** `checkInefficent` asked `findBest` against the day's UNLOCKED parties only. A table held by a
  locked, seated or completed party, or by a block, looked free to it. On DEFAULT_LAYOUT (table 9 the 4-top), a locked 2 or an
  all-day block on 9 and a 4 at 19:00: `applyOpt` seats the 4 on 1+2, `checkInefficent` on that very result said **true**, and
  a fresh `applyOpt` moved nobody, so the notice and the orange button offered a Reshuffle whose toast was "No tables needed
  moving."
- **`lib/booking-logic.js`:** `checkInefficent(bookings, date, blocks)` asks each unlocked placed party `_fewerFree` against
  `_othersOf` (every other placed party, locked, seated and completed included, plus `getBlockSlots`, each to `bookEnd`), the
  slots `_keepsTables` already used; `_heldOn` and `_keepsTables` now share the three helpers. The turnaround buffer only
  lengthens what is busy, so it can take a suggestion away and never add one (the module's buffer comment says so).
- **`lib/manual-assign.js`:** `reshuffleFrees(ctx)` runs `planReshuffle`'s plain transform once and answers true only when the
  day it leaves uses FEWER tables and leaves no MORE parties without one.
- **`hooks/useReshuffleSuggest.js`** (new): the cheap check, then the pass only when it fires, through `useDeferredCompute`
  (never in render). It holds the last answer for the same date while it recomputes, or the notice and the orange would blink
  out and back around every save. The clock is read at compute time, not a dependency (the 15 s tick).
- **App:** the `inefficient` memo is gone; `suggestOn` is the hook's answer, gated on `suggestEnabled` (the Settings switch, a
  day the Optimiser owns, today or later), so a day that cannot show the notice computes nothing.
- **Tests:** `tests/manual-assign.test.js` — a locked, seated or completed party, or a block, on 9 gives no suggestion on the
  optimiser's own day; a free 9 gives one and Reshuffle then seats the 4 there; a locked 4 is no candidate; handing 1+2 to an
  unplaced party frees nothing; App reads the hook.

### Phase 2 — a form save keeps an unchanged time out of the hour rules

- **The fault (reproduced):** `doSave` asks `draftRefusal`, which ran `timeRefusal` on every save. A party seated before
  opening has its seat time as its time (`applySeatedShift`, 12:50), and so did any booking whose day's hours changed after it
  was made: every form save of it was refused ("Bookings on this day are accepted between 13:00 and 22:00."), so it could not
  be completed from the form, while the quick-status buttons, which ask nothing of the time, could. `applyEdit` itself accepted
  the save (checked with the Optimiser on and off).
- **`lib/booking-save.js`:** `draftRefusal(f, phoneRefusal, orig)` returns null after the unreadable-time check when `orig`
  exists and the draft's date and time are the stored ones (`editWindow`'s `timeUntouched`); App's `doSave` passes `origB`. A
  new booking and any changed date or time are asked as before; name, phone and an unreadable time are still refused.
- **Tests:** `tests/form-save.test.js` (the early-seated completion, a changed time and date still refused, a day closed since,
  the other refusals) and the new `tests/edit-plan.test.js` (the same save through `applyEdit`, Optimiser on and off).

### Phase 3 — a table picked in the form takes the booking out of Unplaced

- **The evidence (Patryk's PROD backup and its activity log, Rick, Tue 01.12):** the walk-in on table 8 (seated 18:19, 126
  minutes) ran over Rick's 20:00 start; at 20:01:06 the reconciler re-placed 2 bookings and left Rick with no table and
  `_conflict: true`; the walk-in was completed at 20:25:46; at 20:28:16, :34 and :59 Rick was saved three times through the
  booking FORM's table picker ("edited: tables manually set: 8"); Manual assign cleared it at 20:30:04. His history holds no drag.
- **The fault (reproduced):** `applyEdit`'s `buildNext` wrote the hand-picked tables and copied the stored `_conflict`, and
  with the Optimiser off `computeAfterAction` returned a locked booking untouched, so Rick had `tables: ["8"]`,
  `_conflict: true` and `unplacedReason` "conflict": drawn on 8 and in the Unplaced row. With the Optimiser on, `applyOpt`
  rewrote the flag. Every drop branch, `planAssign` and `planReassign` already wrote `_conflict: false`.
- **`lib/booking-save.js`:** in the edit's `buildNext`, a hand-picked set writes `_conflict: false`; otherwise the flag stays.
- **`lib/booking-logic.js` (the belt):** `computeAfterAction`'s three Optimiser-off returns derive the CHANGED booking's flag
  from its tables (`!tables.length`, what `applyOpt` writes), and only when it differs, so a clean save still returns its
  input and nobody else's flag is touched.
- **Tests:** `tests/edit-plan.test.js` runs Rick's save with the Optimiser off and on (out of Unplaced either way), an edit
  that picks no table (the flag stays) and the belt; the off-path cases were run against the previous code first and failed
  there (2 of 6).


### Phase 4 — deposits in the Summary's notes list

- **The request (Patryk):** a booking's deposit was in the List card's flag and the timeline block's title, and the opened
  Summary had only the day's total. He chose to put it IN the notes list, renamed "Notes and deposits (N)", with the
  Deposits total line kept under the hourly bars.
- **`lib/day-notes.js`:** `dayNotes` also lists a booking with a deposit (more than 0, read as `depositSummary` reads it)
  and no note or tag, and every entry carries `deposit` (0 for none). Cancelled bookings stay out: a forfeited deposit is
  the Deposits line's.
- **`Summary.jsx`:** the header reads "Notes and deposits"; a deposit column after the tables, the List's banknote
  (`DepositIcon`) and `money`'s amount, measured into `noteColumns` like the others (the mark plus the widest amount, in
  the cell's own font) and empty at that width on a row without one, so the notes still start at one x. A list with no
  deposit at all draws no column and no gap. A hidden "deposit" goes before the amount. The ink is the row's own, so no
  new pairing on the row's fill.
- **Tests:** `tests/day-notes.test.js` lists a deposit-only booking, carries the amount on every entry, keeps a cancelled
  deposit out, and pins the header, the currency prop and the hidden word.

### Phase 5 — the "Outside the hours" notice

- **The cause:** the Timeline draws a block at its start measured from the day's opening, and only the grid's END is ever
  stretched (`extendActiveGrid`). A booking kept under a special day saved over it (bookings are kept, by Patryk's rule),
  or under hours changed since, sat left of the grid, unseen, and nothing anywhere said so.
- **`lib/off-hours.js`:** `offHoursOf(bookings, date)`, the date's confirmed and pending bookings whose time the day's hours
  refuse, with `why` ("closed this day", "before opening at 18:00", "after the last start, 21:45"). It asks the form's
  `timeRefusal` rather than copying it.
- **`OffHoursBanner.jsx` and App:** the strip's "Outside the hours" section, danger tone, right after Not on the grid, one
  row per booking with Open (the edit form) and no ✕; App's `offHoursItems` memo re-derives on `hoursSig`. Open reads
  `actionsRef` at the tap: `VA` is declared below the sections, and the same closure over `viewActionsRef` cost a compiler
  finding on that ref's assignment (6 → 7 App warnings, measured), which `actionsRef` does not.
- **`OffHoursIcon`:** a clock with a dashed rim. Judged rasterised at 14px (2× pixels), magnified, beside `LateIcon`,
  `ClosedIcon` and `UnplacedIcon`: the dashes stay open and it reads apart from all three.
- **Tests:** `tests/off-hours.test.js` sweeps every quarter of a weekday, a special day and a closed one against
  `timeRefusal`, holds the phrases and which statuses are listed, and pins the section's place, tone, mark and Open.

### Phase 6 — a special day's hours in the opened Summary

- **The request (Patryk):** on a special day, say its hours where the day is summed up. Special days only (a weekday's hours
  are the header's), and first.
- **`Summary.jsx`:** where `hoursFor(date).special`, the opened body starts with "Hours" in the hour column and
  `18:00–22:00 · note`, or `Closed · note`, in the Deposits line's shape. App already passes `hoursSig`, so saving a
  special day for the viewed date repaints the memoised panel.
- **Tests:** `tests/day-notes.test.js` pins the line, its place above the notes and the `hoursSig` prop.

### Verified on DEV (2026-12-03, the worktree's dev server on :5173, version 19.0.1 read from the page)

Staged on Sun 20.12 (and today for the Optimiser-off case) by writing bookings through the app's own Firebase module, then
driven through the app.

1. **Reshuffle suggestion.** A party of 3 on 3+4 at 19:00 with a locked party on 9 at 18:30: no notice, Reshuffle grey.
   With the locked party cancelled: "Tables could be reshuffled" and the orange button; Reshuffle moved the 3 to table 9
   (read back from the database) and both went away. DEV's rule for parties of 4 prefers joined tables, so the case used a 3.
2. **Hours rules on an unchanged time.** A party seated at 12:50 (before the 13:00 opening): the form's Time field showed
   12:50 with no invalid mark, and Completed saved. On the 18:00 special day, Emil's 13:00 booking moved to 13:15 was
   refused ("accepted between 18:00 and 22:00") and saved with only its note changed.
3. **A table picked in the form.** Optimiser off for today, a completed walk-in on 8 and "Rick test" at 20:00 with no table
   and `_conflict: true`, in Not on the grid: the form's Assign → 8 → Save stored `tables: ["8"]`, `_conflict: false`,
   history "edited: tables manually set: 8", and the strip and the Unplaced row emptied. The Optimiser was turned back on.
4. **Deposits.** "Notes and deposits (2)": the deposit-only booking with the banknote and 25 €, the note of the row without
   one still starting at the same x, the Deposits line kept.
5. **Outside the hours and the hours line.** A special day 18:00–22:00 "Private event" saved through Hours for this day:
   the Summary's first line read "Hours 18:00–22:00 · Private event", and "Outside the hours" listed Emil's 13:00 booking
   ("before opening at 18:00"); Open opened his form. The seated-then-completed 12:50 party was not listed. Switched to
   Closed: all three confirmed bookings listed as "closed this day", beside Closed this day, with two different marks in
   the tally. Both themes looked at (dark by the page's `data-theme`, after finishing the frozen colour transitions).
   No console errors.

Seen in passing, not changed: completing the seated party on a FUTURE date stored `duration: 15`, the seated → completed
truncation (`now − start`) floored on a day that has not started. Reached here by staging; whether the app lets anybody
seat a party on a future day was not checked.

### /code-review fixes (the ship run, 2026-12-03)

The review at high effort over the branch raised two findings, both nits, both fixed here; nothing went to ROADMAP.

1. **The suggestion did not hear the turnaround buffer.** Since phase 1 both halves of "Tables could be reshuffled" read
   the `TURN_BUFFER` binding (`checkInefficent` builds its slots with `bookEnd`, `reshuffleFrees` runs `applyOpt`), and
   `useReshuffleSuggest` was keyed only on `bookings`, `viewDate`, `tableBlocks`, `layout` and `enabled`. So turning
   Separation between bookings on or off in Settings left the notice and the orange as they were until the next
   booking write. The old memo read no buffer, so this version introduced it. The hook now takes App's scalar
   `turnBuffer` as a dependency, the stand-in for the binding, as `layout` already is for the combos.
2. **`src/CLAUDE.md` still said `checkInefficent` ignores the buffer.** Its turnaround-buffer section listed it beside
   `verifyClean` and `findConflicts` as not padding ends, while `booking-logic.js` (the comment above `padEnd`) says it
   does since phase 1. The line now says so, and why that cannot add a suggestion: a padded end only makes a
   fewer-table set harder to find free.


---

## v19.0.2 — the Settings Undo shortcut names all of Settings

**Date:** 2026-12-04 · **Branch:** `fix/v19.0.2-settings-undo-label`

**Why:** found while the staff manual was updated to v19.0.1. The Shortcuts tab listed Ctrl+Z / ⌘Z as "Undo the last
change in Settings → Layout", the line v18.19.1 wrote when Undo covered Layout only. v18.20.0 extended Undo to every tab
of Settings (GLOSSARY's Settings Undo pill row says so) and left the label naming the one tab it began on. The manual
already says "Undo the last change in Settings"; the app now says the same.

**Commit 1** — `src/lib/shortcuts.js`: the `settingsUndo` row's label is "Undo the last change in Settings". The label is
read by the Shortcuts tab only: the Undo pill's hover title takes the keys from `keyHint("settingsUndo")`, not the label.
No `SCHEMA` raise, no rules change, nothing stored.

**Files:** `src/lib/shortcuts.js` (+3 / −1), `src/App.jsx` (version, +1 / −1), this entry. **Behaviour change:** one line of
text in Settings → Shortcuts. Ctrl+Z / ⌘Z itself is unchanged: `useSettingsUndo` has handled it for the whole dialog, every
tab, since v18.20.0 (one window listener, `useSettingsUndo.js` 144-152), which is what makes the new wording true.

**Verification.** Gate, after an `npm ci` that brought the worktree's ESLint from 10.14.0 to the lockfile's 10.15.0: main
entry 566.61 kB, 170.92 kB gz · Tests 5817 passed (5817) · ✖ 63 problems (0 errors, 63 warnings) · style invariants OK.
Live on DEV (dev server on :5179, headless, the capture profile's session): the app reports build 19.0.2, and the Shortcuts
tab's Settings section reads "Undo the last change in Settings", with no "→ Layout" anywhere on the tab.

**Review.** `/code-review` at high effort over the branch raised one finding, a nit: this entry had no verification record.
Fixed by this paragraph and the two above it.


---

## v19.0.3 — four booking-form fixes from service

**Date:** 2026-12-14 · **Branch:** `fix/v19.0.3-form-polish`

**Why:** Patryk's list from service, four small things in the booking form. Each is its own commit below, and the
decisions he made before the work started are recorded with each.

**Commit 1 — a pasted number loses its gaps.** A number copied from a message, a contact card or an email arrived in
the phone box with its spaces ("600 123 456") and the booking kept them, while every place the app shows a phone writes
the code, one space and the digits (`formatPhone`, v18.2.0 phase 50). `cleanPastedPhone(text)` (`lib/phone-countries.js`)
takes out every kind of space (U+00A0 and the thin spaces a copied number often carries, named in the class) and the
separators people group digits with, `- . ( ) /`, and keeps a leading `+`; text with no digit comes back untouched.
`PhoneField`'s number box calls it from `onPaste` only (Patryk: a paste, not typing; a typed space stays), splices the
result into the box at the selection and sends it through the same `onNumber` path typing takes, so "+34 600 123 456"
still moves the picker to Spain and leaves "600123456" in the box. The caret goes where the text after the paste begins,
one frame on (`afterFrame`), counted from the end because a pasted code moves into the picker. Nothing stored changes
shape: no `SCHEMA` raise, no rules change. `tests/phone-countries.test.js` +4.
Verified live on DEV (worktree dev server, a synthetic paste into the new form's number box): "+34 600 123 456" left
"600123456" with the picker on Spain +34; "600 123 456" with non-breaking spaces left "600123456" and no country;
"(0044) 7700-900123" left "7700900123" on the United Kingdom +44; "1 2 3" pasted at the 3rd character of "600999" gave
"600123999" with the caret at 6.

**Commit 2 — the country search box stays inside its menu.** Patryk's screenshot was the phone refusal's "Other code…"
list, a recurring one. Measured on DEV: the search box sits in an 8px margin (`padding: SP.base`) inside a menu that is
`overflow: hidden`, and it carried `mgt-hover-scale`, whose `scale(1.08)` grows a 219–288px box by 9–12px a side, so the
lifted box and its focus ring were cut by the menu's edge. Patryk chose the tint over a wider margin: the box takes
`menuSearchBox()` (new in `atoms.jsx`), mkInp's look with its fill handed to `.mgt-ac-row` as `--row-bg`, so it tints on
hover and press and never scales, and the input is marked `@no-lift` with that reason (Rule 10). `TimeZonePicker`'s
"Search place or UTC offset" box is the same component shape with the same defect, and takes the same fix. DESIGN.md
records the rule beside the hover lift's. Live, desktop width, the new form's phone picker: the box 8px from each side
of the menu (the ring needs 4), resting fill unchanged (`rgba(255, 255, 255, 0.5)`), and under a real hover
`transform: none` with the tint `rgba(0, 102, 214, 0.12)`.

**Commit 3 — the inbox's ⋯ menu becomes a shared component (no behaviour change).** The menu Patryk asked for in
the form is `whatsapp/ConversationMenu.jsx`, and the form cannot import it: `tests/inbox-lazy.test.js` fails any file
outside `components/whatsapp/` that imports from there, because a static import puts the lazy inbox back in the
startup bundle. So the component moved to `src/components/ActionMenu.jsx` (`git mv`, its history kept), with two props:
`busyIcon` (the turning mark while `busy`, which was `RecheckIcon` imported from `whatsapp/WaIcons`; none by default)
and `above` (the menu hangs from the button's top on `mgt-pop-up-in/out`, origin the bottom corner, as CountryPicker's
`above` does). `whatsapp/ConversationMenu.jsx` is now a wrapper passing `busyIcon={RecheckIcon}`, so ConversationView
and InboxPanel are unchanged. `conversation-menu`, `destructive-buttons` and `turn-chevron` tests read the new file;
the menu test also pins the wrapper and the `above` branch.

**Commit 4 — History and Delete go in the form's ⋯.** Patryk: the form's History icon button and red Delete become
"…" as in the WhatsApp inbox; he chose History + Delete in it, with Book again staying a green button. The footer's
left group is now `{moreMenu}{bookAgainBtn}`: `moreMenu` is an `ActionMenu` (commit 3) with `above` and
`align="left"`, named "More actions for this booking", edit mode only. Rows: **History** (HistoryIcon, only when the
booking has history, its count a grey badge, the title as before with `keyHint("history")`) and, under the hairline the
menu draws above a first red row, **Delete booking** (TrashIcon, red, "Delete this booking (asks again first)" →
`onRequestDelete(editId)`, the same confirm as before). ActionMenu gained one item field, `ariaLabel`, so the History
row's spoken name keeps the words its button had since v18.0.0 ("History, 1 entry"; the visible "History 1" leads it).
`mkDangerBtn` left the form's imports. Tests: `keeps-its-side` (the footer string), `a11y` (the count in the name, now
the row's `ariaLabel`), `destructive-buttons` (the trash mark, now the row's icon), `conversation-menu` (the row's
`aria-label`). GLOSSARY: the History button's row became the booking form ⋯ menu's, and the conversation menu's row
names `ActionMenu`.

Live on DEV, an edited booking (Marta Ruiz, one history entry), desktop: the ⋯ is 36px square at the footer's left; the
menu opens upward on `mgt-pop-up-in`, inside the card (menu 433–649 × 614–715 in a card 401–981 × 41–785), rows read
"History 1" (name "History, 1 entry", title "… 1 entry (H)") and "Delete booking". With the menu open a real Escape
closed the menu only, the form stayed and focus went back to the ⋯ (a first reading that showed the form closing was
taken with the menu already shut by a second click on the same button, so Escape rightly closed the form). History
opened the Booking history popup; Delete booking raised "Delete booking? You can undo this for 10 seconds.", answered
Back. At 375×812 the menu stands inside the screen (25–241 × 646–747) above the sheet's footer.
Gate: the main entry 171.10 → 172.30 kB gz (+1.2 kB, ActionMenu now ships with the form, which is in the startup
bundle; the lazy inbox chunk keeps only its wrapper), 5822 tests, ✖ 63 problems (0 errors).

**Commit 5 — "+ N earlier" opens the guest's card in Settings → Customers.** Patryk: the line under a guest's Past
bookings (or No-shows) panel, shown past five rows, should forward to the customer's card in Settings → Customers with
the card revealed; he chose Settings opening OVER the form, Close returning to it unchanged. The line is now a
`<button type="button" className="mgt-hover-scale">`, same words plus a right chevron, in the panel title's own ink on
its tint (`ALERT_TONES`, both pairs already registered), titled "Open this guest's card in Settings → Customers". It
calls `onOpenCustomer(query, key)`: `custCard` takes the customers INDEX's key (`identityKey` of the draft, else the
entry whose `guestIds` hold the draft's `guestId`, because a guest group is filed under the phone it later took) and the
query that lists it in the tab's search (the key's digits, else the name); no index entry, no button. App passes
`openCustomerCard` (`useSettingsPanel.js`, new beside `openCustomerByName`): tab `customers`, the query, the new
`customerSeekKey`, and `setShowSettings(true)`. Settings keys `CustomersTabContent` on query + key and passes
`seekKey`, which seeds `openKey`, so the card arrives opened. `closeSettings` clears the key with the query, and
`openCustomerByName` (the activity log's door) sets it to null. New `tests/customer-card-jump.test.js` (5) holds the
wiring. GLOSSARY: the earlier link's row.

Live on DEV: Hugo Castillo's booking (10 past visits) with Guests raised to 3 and not saved; the Regular chip's panel
showed five rows and "+ 5 earlier ›"; the tap opened Settings → Customers over the form, the search box holding
"34644038762" and Hugo Castillo's card open (Guest tags, 15 bookings). The plan's gate: with the form and Settings both
open, four `backdrop-filter`s on screen (two `blur(8px)` scrims, two `blur(20px)` cards), the cap and not over it.
Close left one dialog, Edit booking, with Guests still 3, the panel open and focus on "+ 5 earlier"; Escape from the
second jump also took Settings off and left the form.

**Verification across sizes (commit 2, after the rest landed).** With the five commits in, the search boxes again: at
998×507, the phone row's picker (`mgt-pop-in`) and the refusal's "Other code…" (`mgt-pop-up-in`, search box at its
bottom) both hold the box 9px from each side of the menu (8px margin and its 1px border; the focus ring needs 4) with
`transform: none`, screenshot taken with the ring drawn whole; at 375×812 "Other code…" the same, the 315px menu inside
the screen; and Settings → General → Restaurant → Time zone's "Search place or UTC offset" 9px each side, `mgt-ac-row`,
`--row-bg` the field's own fill. ROADMAP's `CountBadge` entry now names `RowBadge` in `ActionMenu`, where it moved.

**Commit 6 — the earlier link's hover is a button's shape.** Patryk, from the pane: hovering "+ N earlier" drew the
lift's soft shadow round a square box tight on the words. The button now has `borderRadius: R.pill` and a button's
inset, `SP.hair` × `SP.base`, taken back by a negative margin of the same, so at rest the words keep their place in line
with the rows above. Measured on DEV: radius 999px, padding 2px 8px, margin −2px −8px, the row 23px tall like the five
above it; a real hover gives `:hover` true, `scale(1.08)` and the house shadow on the pill. The lift itself is the
house's (`.mgt-hover-scale`; a transparent control lifts with its shadow).

**/code-review (ship run).** Four angles over the branch; what each found and what became of it:

*Fix 1 — an erased guest's data could be saved back from the form.* "+ N earlier" opens Settings → Customers over the
form, and Delete customer there anonymises every booking of that guest, the one the form is editing included. The form
under it kept the name, phone and notes, and `applyEdit` writes those from the draft
(`Object.assign({}, b, {name: f.name, phone: cleanPhone, …notes})`), so Save put the erased data back on a row still
marked `anonymized`. New in this version from one device (Settings could not be opened over the form before); another
device's Delete customer reached it already. `applyEdit` now refuses with `ERASED_REFUSAL` when the stored row is
anonymised and the draft carries a name, phone or notes it no longer has (an anonymised booking whose draft carries
nothing of the person still saves), and its `replayRefusal` is `editReplayRefusal`, which adds the same refusal when
the row was anonymised between the dispatch and a replay. Three cases in `tests/edit-plan.test.js`.

*Fix 2 — the blur cap, with Settings over the form.* The phase 5 gate measured form + Settings at four blurs, the cap,
and its note said nothing else blurred may open with them; but Settings opens its own Overlays (the discard confirm, a
special day, the activity log), and any of them would have made six. `Overlay` takes `covered`: its scrim and card stop
blurring (`blurIf`, five declarations, the budget test's count unchanged), since the Overlay above blurs everything
under it. App passes `covered={showSettings}` to the form. Measured on DEV: the form alone 2 blurs, form + Settings 2
(4 before), and 2 again once Escape took Settings off. Pinned in `tests/customer-card-jump.test.js`.

*Fix 3 — `busy` with no busy mark.* Moving the menu made its busy mark a prop (`busyIcon`, null by default), but the ⋯
still faded out on `busy` alone, so an `ActionMenu` given `busy` and no mark drew an empty button titled "Checking…".
Nobody does that today (the inbox passes its Re-check arrow), and the form passes neither. `swapped = busy &&
!!BusyIcon` now drives the ⋯'s fade, the mark's and the title; the inbox's behaviour is unchanged.
`tests/conversation-menu.test.js` pins it.

*Gate after the fixes (ship run):* main entry 572.79 kB / **172.75 kB gz** (172.61 before the review fixes),
**5831 tests**, lint ✖ 63 (0 errors), check:style OK. No rules, schema or persisted-node
change, so no `test:rules` run and no PROD console step.

---

## v19.1.0 — Fit to height, full screen, windows with a fixed top, and a Reload that shows

**Date:** 2026-12-22 to 23 · **Branch:** `feat/v19.1.0-fit-height-full-screen` · **Behavioural change:** yes, listed per commit.
**No** `SCHEMA` raise, rules change or persisted node: every new setting is the device's own.

Patryk's requests, decided over five rounds of questions (2026-12-22): windows that keep their top still and their
title in view, a Fit to screen that covers the height as well, rows of the Timeline adjustable by hand, a button that
gives a card the whole screen, a Reload that shows it was pressed, and the iPhone's top strip following Dark mode.

**Commit 1 — Reload and Reconnect now show it.** "Reload" on "Couldn't load bookings" was a bare
`window.location.reload()` and "Reconnect now" a bare `goOnline`: neither changed anything on screen. New
`useAskAgain` (null · "asking" · "failed" after 10s, `askAfter` pure) behind both. Reload now asks IN PLACE
(`retryLoad`: a new connection and the bookings and blocks listeners attached again), its button turning into
"Reloading bookings…" with the new `BusyMark`; the toast layer says the same, being the live region and the one that
shows with the strip folded. With no answer: "Tried again, still nothing." with Try again and Reload app, the restart,
which says "Restarting…" for the frame before it goes. `TURNING` moved from ActionMenu to `atoms.jsx`.

Live on DEV at 998×570, the first two reads held back by a temporary probe: pressed, "Reloading bookings…" was on
screen at the first sample (51ms); at 10.06s Try again and Reload app; the second press loaded 270 bookings 0.6s
later. The pass found "Working offline" appearing for the first second of a reload, about the connection the reload
itself had dropped: the section now stands down while one is at work.

**Commit 2 — windows keep their top and their title.** `Overlay` takes `header`, the title and the controls that
belong to it, pinned above the scroller as `footer` is under it. **Having one is what hangs the card from
`TOP_ANCHOR`**, so it replaced `anchor="top"` (Settings' and More's alone): eighteen files pass one, every small
confirm stays centred, and `tests/window-header.test.js` holds the list. Pinned with the title: Settings' tab bar (a
portal from the lazy chunk into App's `settingsTabsSlot`), More's modes and period, Find's search box, Assign's
Selected line. While `tight` the header folds except `headerKeep` (Find's box); it folds mounted and `inert`, since
the dialog is named by the title's id. HistoryPopup's Close became a footer, being the one window without one.

Measured on DEV. One top for every window: 25px at 998×507 (New, Walk-in, Find, More, Settings), 51px at 1366×1024
(Week 630 · Month 559 · Stats 732 tall, Walk-in, four Settings tabs 617 to 922). At 998×300 with a field focused the
header eases 65 → 1px in ~350ms and back, the body 126 → 210px; Find's box stays (69px). On a phone (375×812) New and
Assign pin their header over the sheet's scroller. "Unsaved changes" is centred over Assign, as before.

*Gate (commit 2):* main entry 574.67 kB / **173.48 kB gz**, **5843 tests**, lint ✖ 63 (0 errors), check:style OK.

**Commit 3 — Booking history opens in the centre again.** Patryk, using commit 2 on DEV: pinned to the top it is "not
user friendly". `HistoryPopup.jsx` is back to what it was before commit 2, Close in its body included, and
`tests/window-header.test.js` holds it out of the list by name. Seventeen files pass a `header`.

*Gate (commit 3):* main entry 574.68 kB / 173.47 kB gz, 5844 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 4 — Fit height, and the Timeline's rows follow it.** "Fit to screen" only ever fitted the width, so it is now
**Fit width**, and **Fit height** stands under it: this device's, on by default on a tablet or computer, absent on a phone.
It pins the title bar and date row for its view (the fixed shell, Lock navigation's own setting untouched), and the
Timeline's rows take the height that is there: `rowFit` (`lib/row-fit.js`) is the arithmetic, `useRowFit` the measuring.
Rows run from **Smallest row** (32, settable 28 to 44) to 72, then the grid scrolls or leaves space. The legend and hint
fold away when keeping them would push the rows under 44. A notice resizes the rows, once it has finished folding; the
Summary does not; a press on the grid holds them.

Short rows needed a decision. Under 41px a block has one line, and at the restaurant tablet's 1.5x (162px for 90 minutes)
every block lost its start time, which v18.14.0 exists to prevent. Patryk chose what goes instead: the Assign button, on
narrow waiting blocks in short rows only. The status keeps 6px to the block's edge.

Measured on DEV with a Running late notice open (rows, tables on screen): 1366x1024 45px, 13 with the legend; 1440x900 39,
13; 1180x820 33, 13; 1920x1200 59, 13; 998x570 32, 8; 998x507 32, 6, then 9 with the notice folded and 11 with none. A
phone is unchanged at 44 and scrolls the page. Opening the Summary left the row at 33 throughout; folding the notice took
it 33 to 37 after the fold ended; pressed, it stayed at 33 until the release. A real finger is still to be tried.

*Gate (commit 4):* main entry 580.00 kB / 175.44 kB gz, 5854 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 5 — the Plan and the List fit the height too.** The measuring half of `useRowFit` is now `useFitRoom`, shared
with `usePlanFit`: the floor takes the width at which the whole room fits the height, and its hint folds as the legend
does. The tablet had to be decided: the whole room there leaves a table 18px wide with numbers 4px high (looked at, at a
scale of 0.30). Patryk chose a floor that stops at 0.55, a 33px table, and scrolls. Shrunk tables take a 44px finger box,
the phone's `hitBoxes`; their writing is drawn up to 1.3 larger; "until 19:30" would then be 70 of a table's 60, so it
reads "to 19:30" there. The List's switch only pins its header. Split panes need nothing of their own.

Measured on DEV, tables wholly on screen: 1366x1024 13 of 13 at 0.88 (it scrolled before, the floor alone 1016px tall);
1180x820 13 of 13 at 0.67 with 47px boxes; 998x507 9 of 13 with the notice open, 11 with it folded. Split over the
Timeline at 1366x1024, the Plan's 381px pane draws at 0.55.

*Gate (commit 5):* main entry 581.90 kB / 176.14 kB gz, 5861 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 6 — the row height by hand.** − / Fit / + beside the zoom (`TimelineRowControls`), and the lower edge of the
table column to drag (`RowEdge`, the split divider's rules). Either replaces the fit until Fit is pressed or the edge
double-clicked; kept on the device, apart for full screen. The buttons are not on a phone or in the compact header
(Patryk accepted that for the tablet), where the drag is. The middle button reads "Fit" or "40px" at one width, so + stays
at 1087px through every press (measured at 1180x820). A mouse drag of 81px took 13 rows from 33 to 28 and stored it.

*Gate (commit 6):* main entry 585.65 kB / 177.28 kB gz, 5866 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 7 — a card can fill the screen.** The expand button (`FullCardButton`), ⇧F, and a thin bar (`FullBar`) in place
of the header: day, Follow, zoom, row height, notices, WhatsApp when something waits, Walk-in, + New, the way out.
`useFullCard` holds it and asks the browser to hide its own bars; an iPhone cannot, and the card fills the app's window
there. A split is put aside while a card is full and comes back after it. Escape and Android's Back are the browser's
first: with a window open over the card that press leaves the card where it is.

Departure from the plan, for height: on a phone the button is on the date row, not on the card. In the Timeline's
toolbar it wrapped to a line of its own, and the List has no toolbar to put it in.

A trap: adding up the notices in App's render (`notifSections.reduce`) made the React Compiler give up on `BookingApp`,
20 errors; each new line was linted alone to find it. `FullBar` adds them up.

Measured on DEV: 998x507 13 of 13 tables at 32px (9 to 11 in the normal view), the bar one line of 36; 1180x820 13 at
52px, 44 with the notices open; 1366x1024 13 at 68; a phone 13 at 44 under three lines of bar. Rows set by hand in full
screen (64) left the normal view's 40 alone. In real Chromium the browser's full screen came and went with the card, and
stayed out of the way of an open window; the fade played 0 to 1 in 250ms both ways. A real tablet and iPhone are still
to be tried.

*Gate (commit 7):* main entry 592.38 kB / 179.22 kB gz, 5882 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 8 — the count on the cog is whole in the installed app.** A corner count reaches 6px over its button, which in
the page's first row is under `.mgt-edge`'s 12px strip: "13" had no top (iPhone 18 Pro Simulator, iOS 27.3; a browser tab
has no strip). `.mgt-top-row`, on the header and on the full-screen bar, brings it down by the overlap. The phone's
full-screen button is centred on the date beside it, 3px lower than commit 7 had it.

*Gate (commit 8):* main entry 592.45 kB / 179.25 kB gz, 5883 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 9 — an iPhone's top strip follows the theme.** Patryk's iPhone 18 Pro Max, installed app: after Dark mode was
switched in Settings the strip round the camera stayed in the old theme, until a restart. The plan's fix (`.mgt-edge` above
the window) had worked on the login screen and failed signed in. What was wrong, found by hiding one layer at a time in the
signed-in app: iOS colours that strip from a thin fixed box at the top edge, and two of ours stood in front of it.
- **The refusal toast's layer** waited at `top: 0`, as wide as the screen and transparent, all the time. iOS found it, could
  read no colour and kept the last one. `toastPlace` keeps it 12px down (`EDGE_CLEAR`). This alone put the strip right when
  Settings closed.
- **A phone's window** is a box as tall as the screen, which iOS does not take a colour from once it is up. `Overlay` draws a
  12px strip of its own (`.mgt-sheet-edge`) in the window's fill, over padding, so the strip also matches the window while it is
  open. At 6px it did not work.

Measured from screenshots on the iPhone 18 Pro Simulator (iOS 27.3), signed in, through the real switch, three flips each: the
strip was the window's colour to the digit with Settings open and the page's after it closed, installed and in Safari, where
the bar at the bottom follows too. Before: neither, in either. The WhatsApp inbox has no strip (its title bar starts 10px down);
the theme cannot be changed there by hand, and it is right again on closing.

*Gate (commit 9):* main entry 592.46 kB / 179.25 kB gz, 5884 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 10 — the Timeline opens at 44px rows again, and Fit is one press away.** Patryk asked for the size the Timeline had
before this version as the default: 44px rows (52 with Larger text), the card's full width at 1x zoom, the page scrolling
where 13 rows (572px) do not fit. The width never changed. So the normal view starts there and full screen still starts on
Fit. The middle button of − / Fit / + and a double-click on the edge now swap the two: Fit from any height, 44 from Fit.
Settings' Timeline switch under Fit height starts off and is the same thing as the button in the normal view (a height set by
hand turns it off, turning it on takes that height away, and its Undo brings it back), which is how the tablet, whose normal
view has no room for the buttons, gets Fit. While Fit height is on the header stays in place in every view, whatever the
size, so the switch no longer moves it.

Live on DEV: 1180x820 opened at 44, a press 33, a press 44, both eased (44 · 39.2 · 36.1 · 34.3 · 33 and back); + gave 48,
then a press Fit; the edge's double-click the same. Full screen opened on Fit at 52, a press 44, a press Fit, + 56, and the
normal view kept its own. At 998x507 the switch took the rows 44 to 32 and its Undo back, and 60 set by hand came back too.

*Gate (commit 10):* main entry 593.13 kB / 179.55 kB gz, 5886 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 11 — the Plan can fill the width again.** Patryk wanted the choice back. ↔ beside the legend (`PlanWidthButton`)
draws the floor at its card's width, as it was before commit 5, and back; dark while on, as Follow is. In the normal view it is
Settings' Fit height for the Plan; in full screen it has its own key (Patryk: kept apart, as the row height is). The Plan
still opens with the whole room. Not drawn where nothing is fitted.

Live on DEV: at 998x507 the floor went 495 to 938 wide and back (725 · 856 · 918 · 937 on the way, and the same steps back),
in the normal view and in full screen, each keeping its own; at 1180x820 all 13 tables show while it is off.

*Gate (commit 11):* main entry 594.12 kB / 179.85 kB gz, 5887 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 12 — swap the view without leaving full screen.** A round button on the bar with the current view's mark and a menu of
Timeline, List and Plan (`ViewMenu`, on `ActionMenu`). Patryk chose one button with a menu over a button that cycles and over
the header's three words, which need a second line on the tablet, and its place: bell, messages, view, Walk-in, + New. Three new
marks, judged at the size they ship: the Plan's was first a room with a door, which was fussy at 18px, and is a table and its
chairs. `lib/views.js` holds the views' names and hover words for the switcher and the menu. A menu open when the browser
leaves its own full screen (its first Escape) now counts as something open over the card, so the card stays.

Live on DEV: at 998x507, with a notice and 7 chats waiting, the bar stays one line of 36px and the button at x 752 in all three
views; the menu lies over the card; Escape and a tap outside close it and leave full screen alone. On a phone (375) it sits
beside the way out and adds no line. The browser's own Escape is tested against the fake document only.

*Gate (commit 12):* main entry 594.76 kB / 180.27 kB gz, 5889 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 13 — DESIGN.md says how the iPhone's top strip works.** The passage commit 9 owed. Docs only.

**Commit 14 — the live checks that were still open.** Nothing from this version, no code changed. All on DEV, in the Browser pane.
One older fault showed in the console: React attaches `wheel` as passive, so `PlanView`'s `onWheel` cannot stop the page scrolling
while it zooms ("Unable to preventDefault", once per wheel step). It is the same in v19.0.3 and dates from v17.0.0. Not fixed here.
- **998x507:** Block, Waitlist and Voucher redeem open whole, titles at 42 to 44px, footers on screen.
- **998x570, full screen:** 13 of 13 tables at 35px on Fit. Settings, Find, the inbox, New booking, Walk-in and More each cover the
  bar, hold it inert, and close on Escape with the card still full.
- **Split:** Plan beside List at 1440x900, and the Plan's button in its pane (594 to 615px wide and back); Timeline beside Plan at
  2500x1100, 13 of 13 tables and the whole floor; Timeline over Plan at 1900x900, Fit 32px and 44px by the button. Full screen out of
  a split, through all three views from the menu, and the split back after.
- **Plan at 1440x900:** opening the Summary leaves the floor its size and moves it down (248px); folding the notices grows it (623 to
  691px) and opening them brings it back. Wheel zoom draws out to the card's edge and a drag pans. Normal and full at 998x570: 495px
  wide, scrolling, no sideways overflow.

Not checked, and only a device can: a finger holding and dragging while rows resize, the row-height edge under a finger, the real
browser full screen with its first Escape and Back, and this version on the Android tablet and an iPhone.

**Commit 15 — the log names the Plan's older wheel fault.** The sentence about `PlanView`'s `onWheel` in commit 14's paragraph. Docs only.

**Commit 16 — a wheel over the Plan zooms and leaves the page still.** The fault named in commit 14, fixed on Patryk's word.
`PlanView` listens for `wheel` itself, non-passive, in place of the svg's `onWheel` prop.
**A wheel event that cannot be cancelled is not a zoom**: turned over the row above the floor, the browser scrolls first and the
event then lands on the floor that came under the pointer, which zoomed it as well.

Live on DEV at 998x507 with the floor filling the width, real wheel events: before, one turn over the floor zoomed it and scrolled
the page 200px; after, it zooms and the page stays at its place, both ways, and a turn over the row above scrolls 200px and leaves
the zoom at 1. So with zoom and pan on, the page is scrolled from outside the floor.

*Gate (commit 16):* main entry 594.90 kB / 180.32 kB gz, 5890 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 17 — full screen keeps a split, both views (Patryk).** Until now it showed the focused pane alone, as commits 7 and 12
say; that is replaced. `split` is the one split again (`storedSplit` is gone), so the panes, the divider and the focus marks are the
normal view's. A split has ONE full-screen button, after swap, turn and close in the header; its panes have none.
The bar's view button ticks both views, puts a pick in the focused pane as the header does, and holds Swap sides,
Side by side / Top and bottom, and Close split, which leaves the one view in full screen. `ActionMenu` rows gain `many` (more than
one tick) and `refused` (dimmed, and the pick still runs, so "Too narrow to put the timeline side by side." is said).
The bar leaves 6px under it for the focused pane's corner marks.

Live on DEV. At 998x507: List beside Plan, header and bar each on one line, panes 453px tall; swap, turn, Timeline into the focused
pane, the refused turn with its sentence, notices open and shut (222 to 172px a pane and back), ⇧F out and in with the split as it
was, Close split, Escape closing the menu first and full screen second. In a wide window: Timeline over Plan, 13 of 13 tables.

*Gate (commit 17):* main entry 595.61 kB / 180.44 kB gz, 5892 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 18 — Today in the full-screen bar (Patryk).** The header's Today was hidden with the header, so in full screen only D went
back. It is in the bar on any other day, in all three views, after the date: the room Follow leaves, since Follow is today's alone.
On the way out it is out of the row (`absolute`), because Follow returns at once and the two together would wrap the tablet's bar;
a phone's bar has room for both, so there it stays in the row.

Live on DEV, Timeline, List and Plan, bar height sampled every 8ms through both changes of day. At 998x507: 36px throughout, Today
271 to 333 with Follow back at 271 under it, the view button still at 752. At 375x812: 124px on the Timeline, 80px on the other two,
the same on both days.

*Gate (commit 18):* main entry 596.16 kB / 180.59 kB gz, 5893 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 19 — the booking form opens at the height it keeps (Patryk).** It opened with a "Checking table availability…" row that
folded once the scan answered, or grew by the "No table" line. Measured at 1366x1300 before: New 900 to 851px over 0.7s, Edit 984
to 935, a full evening 954 to 1013.
The page now dims at once and the form comes whole, when its scans have answered (`opened`, `Overlay`'s `waiting`). Past the 0.15s
grace a pill says "Checking the tables…". After a second it opens regardless.
The scan is two: whether there is a table, then the other times, which can take 0.6s. "No table for 2 at 20:00" is said on the
first, with the times' room kept. On a phone that line wraps, so its height is the times' as well and the form waits for them.
A later check is said in the Tables row and moves nothing; the row in the body is gone from the walk-in too.
The kitchen's "No kitchen-friendly alternatives found nearby." was in red while the search for them still ran. It says "Looking for
quieter times…" until the answer.

After, mounted at 1366x1300, 998x570 and 375x812, five kinds of evening: one height from the first frame drawn, all fifteen. Drawn at
36 to 56ms, 138 to 149ms on a full evening, 0.8s on a full evening on a phone. At 6x CPU slowdown the pill shows. A change of time
moves nothing, at 1x and 6x. In the app on DEV: New, Edit and Walk-in one height each; Escape during the wait closes it and gives the
focus back.
Still moving, as before: the content under the kitchen notice when a change of time ends it (eased), and a phone's walk-in footer
(206 to 125px) on a full evening with no other time at all.

*Gate (commit 19):* main entry 597.04 kB / 180.94 kB gz, 5903 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 20 — one sign for every wait (Patryk).** He asked whether commit 1's loading animation matches the others. It did not: Reload,
Reload app and Reconnect now turned a ring where every other wait had the breathing dot, the inbox had a turning arrow and a sweeping
bar besides, and about 17 waits changed only their words. He chose the dot, on all of them, and the sweep gone.
`BusyMark` is now that dot, used by the toasts, the opening pill, the availability line, the buttons and the lines. In a button with
an icon it stands in the icon's place (108px wide with either). The Re-check arrow and the connection's dot breathe on the same loop.
"Logging in..." and "Loading..." took the real ellipsis.
Gone: `SpinnerIcon`, `TURNING`, `mgt-spin`, `.mgt-shimmer`, `--wa-shimmer`, `--wa-draft-border`. `tests/busy-mark.test.js` holds it:
one endless animation, and no wait without the dot. Drawn side by side in both themes; the PIN screens, the simulator and
`/wa-connect` were changed in code and not opened.

*Gate (commit 20):* main entry 597.27 kB / 180.95 kB gz, 5906 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 21 — the WhatsApp inbox is a window (Patryk).** Any edge or corner resizes it, its title bar's empty part moves it, on a
tablet or a computer. His choices: the other edges stay put; down to a phone's width, one pane at a time; remembered on this device;
a double-click on the bar swaps the normal size and yours; what is behind stays dimmed; a finger too. A phone stays full screen.
`lib/panel-box.js` is the arithmetic, `PanelFrame.jsx` the frame, which holds a drag's box itself so the chats are not re-drawn per
pixel. The open conversation no longer remounts between one pane and two: a file attached and not sent would have gone with it.
Measured in Chromium with the real panel and made-up chats: 1400×900, all eight grips move only their own edges; the swap eases both
ways (1200×810 to 1000×650); at 680 one pane, the same reply box with its text, and both back at 1000; smallest 380×420; kept over a
reload; 998×507 with touch, a finger sizes, moves and double-taps, and no button is under a grip. Not measured: a real tablet, where
Android may take a pull that starts at the screen's very side for Back.

*Gate (commit 21):* main entry 597.27 kB / 180.94 kB gz, 5927 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 22 — the block table window opens in the centre again (Patryk).** Commit 2 hung it from the top with the other windows.
`BlockModal.jsx` is back to what it was before that commit, and `tests/window-header.test.js` holds both its views out of the list
by name. Measured at 1400×900 and 998×507, the add form and the list of blocks: the same room above and below in all four.

*Gate (commit 22):* main entry 597.60 kB / 180.93 kB gz, 5928 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 23 — the import cycle is gone (the review of 2026-12-22, A8).** `Overlay` draws `PanelFrame` and `PanelFrame` asked atoms
`reduceMotionOn`: the app's first cycle, from commit 21. The question is in `lib/reduce-motion.js`, asked there by all ten files, so
three hooks no longer import atoms for it. `tests/import-cycles.test.js` walks every static import under `src/` and fails on a cycle.

*Gate (commit 23):* main entry 597.60 kB / 180.94 kB gz, 5930 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 24 — a tap right after a window closes lands (the review, A1; Patryk).** Measured at 998x507: a tap on Find or "+ New" 0, 100,
200 or 260ms after Done did nothing, because the fading scrim took it. A leaving card now lets taps through, as the small popups have
since v18.3.0. All eight land. The price he accepted: a double tap on Done presses what is behind it.
**A phone's sheet still takes them.** It covers the page while it slides, and "+ New" stands under Save, so a double tap there would
open an empty form nobody asked for.
Two faults this would have opened are closed with it. A window opened again before it had gone was the same instance, so the table
picker would have kept the last booking's picks: `ModalPresence` now gives each opening its own. And the window that leaves does not
take focus back from the one that opened meanwhile.

*Gate (commit 24):* main entry 597.60 kB / 180.94 kB gz, 5931 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 25 — a window closed while it is still arriving leaves from where it was (the review, A6; Patryk).** The exit keyframes began at
full view, so it jumped there first: 0.80 to 1 and 0.91 to 1, and Find a booking, closed before it was drawn, appeared whole.
`Overlay` keeps the entrance class for the one render that reads what is drawn (`drawnNow`) and hands it to the exit as `--from-o` and
`--from-t`. A booking form closed before its first answer is never drawn at all.
Measured frame by frame, closed 0, 40, 90, 160 and 600ms after the press, at 998x507 and 375x812, in Find, Waitlist, New, Walk-in and
the inbox: opacity never rises and the sheet's place never jumps. The exit takes the 240ms it took.

*Gate (commit 25):* main entry 597.60 kB / 180.94 kB gz, 5932 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 26 — a phone's full-screen button stands in the title row (the review, A3; Patryk).** At the end of the date row it took a line of
its own at 375 to 402px whenever somebody was on the waitlist, and dropped the view 48px. It is beside the connection dot now
(`titleFull`), which always has the room. Measured at 360, 375, 402 and 440, today and the next two days: same row as the dot, page never
wider than the screen; in by a tap and out by Shift+F, focus back on it.
What it costs: on a special day with a name, the line under the title can wrap where it did not (Christmas Eve at 440, a closed Christmas
at 375 and under), 14px. A normal day's line has room everywhere.

*Gate (commit 26):* main entry 597.57 kB / 180.92 kB gz, 5932 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 27 — going full screen is one motion (the review, A5; Patryk).** The page faded for 240ms while 34 row boxes eased to their new
height for 385, both ways. The shell now holds `mgt-still` for 600ms from the press, and again from `fullscreenchange`, because a
tablet's own bars go a moment later. Measured at 998x507 and 375x812 on the Timeline and the Plan, twice each way: the size is final in
the first frame drawn, no `height` transition runs, and the fade plays as before.
Not measured: the tablet's own bars leaving, which only the device shows.

*Gate (commit 27):* main entry 597.80 kB / 181.00 kB gz, 5933 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 28 — zooming no longer moves the page on the tablet (the review, A4; Patryk).** With WhatsApp on, "2x · Whole day" was 119px where
"1x" is 51, so the compact header wrapped and the Timeline dropped 44px, from under the finger on "+". The header's reset button is the
number alone, as the full-screen bar's is; the card's own toolbar keeps the words. The button's name for a screen reader still says them.
Measured at 998x507 and 1280x600 with WhatsApp on, today and tomorrow, 1x to 4.5x: 51px at every step, the page's top at 108.

*Gate (commit 28):* main entry 597.80 kB / 180.99 kB gz, 5933 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 29 — the table picker shows twice the tables before it scrolls (the review, A2; Patryk).** At 998x507 Assign showed 3, 4 and 5 and
scrolled 500px for the rest. "Tap tables to select / deselect." is gone, as it was from the walk-in, and the groups stand in two columns
where the card has room for three buttons in each. Measured on DEV's six groups: Assign shows 3 to 8 and scrolls 174; the walk-in
scrolls 397 instead of 694, its first line of tables half under the footer as it was. A phone keeps one column: Assign scrolls 29px
less, the walk-in the same. The booking form's preferred tables draw their own copy and stay as they are.

*Gate (commit 29):* main entry 597.81 kB / 181.05 kB gz, 5934 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 30 — what the review of 2026-12-22 left goes on the ROADMAP.** The four small texts under the contrast limit, the Settings
undo labels loaded at every start, four small things, and the notes files' trim as a docs PR of its own (Patryk). No code.

**Commit 31 — letting go without moving never moves a booking (/code-review, on `main` too).** The release dropped on the table under the
FINGER. When a notice opened above the grid during the hold, the rows slid and the finger stood over another one: 3 to 2, 2 to 1 and 5 to 4
on the tablet. The hover, its hint and the release now ask `rowUnder`, the row the block is drawn over, and a block still on its own row is
not dropped. Checked on the tablet with real touch: held still while the notices opened 202px, the finger over table 1, the booking stays on
6+7 (no write); carried two rows, 1 to 3; carried through the edge scroll, it lands on the row it was drawn over.

*Gate (commit 31):* main entry 597.97 kB / 181.12 kB gz, 5938 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 32 — a refused load is put right by a restart, not by Reload (/code-review).** Commit 1's Reload attaches the bookings and the table
blocks again. A refusal cancels every listener of the app (root `.read` is one rule), so after it the bookings came back over the default
hours, tables, roles and waitlist, and the next save would have seated by them. When the server refused the read the row now offers Reload
app alone, which is what `main` does. Asking in place stays for a server that answers nothing, where no listener is lost.

*Gate (commit 32):* main entry 597.99 kB / 181.14 kB gz, 5939 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 33 — the bell's tap shows the notices, not their folded line (/code-review).** In full screen the strip kept the normal view's rule
of folding itself above a set number of notices, so with five waiting a tap on the bell opened a 36px line and a second tap was needed. It
now opens whole there. And once the last notice has gone the bell shuts with it: it stayed "open", so the next one opened the strip by itself.

*Gate (commit 33):* main entry 598.03 kB / 181.17 kB gz, 5940 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 34 — a save that did not land says so in full screen (/code-review).** "Couldn't save", with its Retry and Discard, waited behind
the bell with the day's ordinary notices: the booking went back on screen to what it was, the bell went from 4 to 5, and nothing said that a
change was lost. A parked write or a refused one now opens the notices by itself, and they fold again once it is settled, unless somebody has
used the bell meanwhile. Checked on the tablet with a write the real server refused four times: open, whole, "Andrés Vega, 20:30 — not saved,
and undone." on top; Retry lands it and the strip folds.

*Gate (commit 34):* main entry 598.32 kB / 181.29 kB gz, 5945 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 35 — a sized inbox comes out from behind an iPad's keyboard (/code-review).** The iPad's keyboard takes its share from the page
itself (1000 to 502px in the installed app, iOS 27.3 simulator), so the keyboard inset rightly read 0, nothing re-rendered, and an inbox
somebody had sized stayed where it was, 788px tall from y 204, with the reply box under the keyboard for as long as it was up.
`useKeyboardInset` now carries the page's height too, and the window is fitted to that. Checked on the iPad Pro 13 simulator, on its side:
tap the reply box and the window stands at y 8, 486px tall, the box over the keyboard; hide the keyboard and it is back at 204, 788px tall,
the stored size untouched. At its normal size the inbox always followed by itself.

*Gate (commit 35):* main entry 598.32 kB / 181.27 kB gz, 5946 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 36 — a field low in a form comes out from behind an iPad's keyboard (/code-review, on `main` too).** A window brings the focused
field to the top of its body only on a "short" screen, under 480px. An iPad's keyboard leaves 502px on its side and 941 upright, so with New
booking open a tap on Deposit left the field at y 800, out of sight, until the first key. When the page gets shorter under a window and the
focused field is no longer in view, it now goes to the same place, once; one already in view stays where it is, and a box that brings itself
into view (Settings' PIN boxes) is left to do it. Checked on the iPad Pro 13 simulator: Deposit stands at 164 to 208 with its label over it,
Customer name does not move. On the tablet a field still makes one scroll.

*Gate (commit 36):* main entry 598.32 kB / 181.28 kB gz, 5949 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 37 — the rows behind a window hold still under an iPad's keyboard (/code-review).** With Fit on, a view waits while a dialog's
keyboard has shrunk the page. It knew that by a page under 480px, and an iPad's is 502 or 941 with its keyboard up, so behind New booking the
rows shrank to the space over the keyboard and grew back when it closed. It now asks how much shorter the page is than the one the rows were
drawn for: more than 200px at the same width is a keyboard. Leaving the browser's full screen (116px) and turning the iPad are not. Checked on
the iPad Pro 13 simulator, full screen on Fit: the page 1000, 502, 1000, the rows 66px throughout.

*Gate (commit 37):* main entry 598.50 kB / 181.35 kB gz, 5950 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 38 — a quick way out of full screen takes the browser along (/code-review).** The tablet's browser needs about half a second to get
into full screen, and the way out did nothing until it was there. So the button, or Shift+F, and back within that half second closed the card
and left the browser full over the normal view, with no bars. The browser now follows the card one move at a time: when a move lands and the
card has gone the other way meanwhile, it is asked again. Checked on the tablet with nine sequences of Shift+F and Escape, 60 to 450ms apart:
card and browser end where the last press asked. The first version failed the ninth (out and straight back in): the browser's late word that
it had left was read as somebody's Back.

*Gate (commit 38):* main entry 598.50 kB / 181.43 kB gz, 5954 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 39 — an iPad's Safari is not asked for its own full screen (/code-review).** Safari on an iPad grants the request and then draws a ✕ and
the status bar over the page's top left, which is where the bar has Previous day and Next day: a tap on Previous day left full screen. The
card now fills Safari's page there, as it does on an iPhone and in the installed iPad app, which has no such request. What tells an iPad is
`"standalone" in navigator`, which iOS alone has (false on the tablet's Chrome). Checked in Safari on the iPad Pro 13 simulator: full screen,
Previous day, Next day and the way out all answer.

*Gate (commit 39):* main entry 598.53 kB / 181.45 kB gz, 5955 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 40 — a status card open keeps full screen (/code-review).** Android's Back, or the browser's own Escape, leaves full screen, unless
something is open over the card. A booking's status card and the Plan's table card were not counted: neither is a window of the stack or a
menu. So Back over a status card put the normal view back under it. `PopupShell` now marks itself `data-popup`, and the hook asks for that
beside the menus. A status card opened by a hold or a right click also had no Escape of its own, so the key went on to the app and left full
screen with the card still up; it now closes the card, as it did for the List's ⋯. On the tablet: hold a booking in full screen, Back
(the bars come back, both cards stay), Escape (the status card goes), Escape (full screen goes); and Back with nothing open still leaves.

*Gate (commit 40):* main entry 598.60 kB / 181.45 kB gz, 5956 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 41 — a sized window's edge is out of Android's Back (/code-review).** A window moved against the side of the tablet's screen stood 8px from
it, and a pull that starts within 13px of the side is Android's Back: pulling that edge left full screen, or closed the app to the launcher.
Measured on the tablet, both sides: 12 and 13 are Back, 14, 15 and 16 are the edge's. The margin at the sides is now 16, which is what the
window's normal size has there (Overlay's `SP.gutter`), so sizing it for the first time still moves nothing. Above and below stay at 8.
A pull that starts at the very bottom of the screen is Android's too, and no margin helps there: that edge is taken from inside the window.

*Gate (commit 41):* main entry 598.60 kB / 181.48 kB gz, 5958 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 42 — a phone's way out of full screen stays in its corner (/code-review).** On a phone the bar's groups wrap as they fit, and on any day but
today Today fitted on the first line after the exit: on the iPhone 18 Pro (402px) the view button and the exit slid 71px left and Today took
the corner, so Next day and then a tap at the corner went back to today. In the List and the Plan the bell could do the same as a notice
came. The first line is now a box of its own with the day, the view button and the exit, in the order they are read. Measured in all three
views, today and the next day, at 360, 375 and 440px in the tablet's Chrome and at 402 on the iPhone: the exit and the date never move, and
the bar keeps its height when the day changes (it went from 124 to 80px).

*Gate (commit 42):* main entry 598.74 kB / 181.48 kB gz, 5959 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 43 — an iPad's strip follows a change of theme (/code-review).** Dark mode turned on in Settings left a light bar with the clock over
a dark page until the app was restarted (iPad Pro 13, installed app, iOS 27.3 simulator). The review had read it as the window covering the
strip; it is the first TAP: on a page that listens for touches, as React always does, an iPad stops reading `.mgt-edge` at the first tap
anywhere (a swipe does not do it), and an iPhone never does. After that nothing set on the element, `<body>` or the metas arrives, nor does
leaving the app and coming back. A new element does: iOS shows the page through with an eighth of the old colour left, and follows every
change from then on. `useThemeMode` puts one in place on each change (`lib/edge-strip.js`). Measured with real taps through Settings: the
strip is (50,54,61) by a page of (24,27,34), where it was (226,231,241), and exact again in Light; before a tap, and on the iPhone, exact
both ways as before. An exact colour in Dark comes with the next start. Scripted clicks do not show the fault at all.

*Gate (commit 43):* main entry 598.88 kB / 181.57 kB gz, 5963 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 44 — the first drag after an empty double tap keeps up with the finger (/code-review).** A double press of the inbox's bar goes between
the normal size and one somebody made. With none made it did nothing on screen, but it noted where the window stood for an ease that
never came, and the next change of place, the first drag, played it: on the tablet the finger was at 881 with the edge at 962, and it
jumped 80ms later. The frame now notes nothing when there is nowhere to go (`onSwap` is null until there is a size). Measured again on the
tablet: finger 961, 941, 901, 881, 861, edge 962, 942, 902, 882, 862, with no animation running.

*Gate (commit 44):* main entry 598.88 kB / 181.58 kB gz, 5964 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 45 — a window opened again as it closes is there (/code-review).** Found while testing commit 44: closing a window and opening it
again within a quarter of a second could leave the whole page locked, `inert` under a window that was not drawn. The exit's timer is called
off by the cleanup of an effect that runs one render later, and building the window again takes the tablet longer than the timer has left, so
the timer fired first and unmounted the new window, with the modal stack still holding it. Reached by a second tap on the inbox's ✕ where it
stands over the WhatsApp button (commit 24 lets a tap through a leaving window), and by keys: Escape then N at 200ms, Escape then I at 140 and
200ms. Escape freed it; the tablet has none, so only a reload did. The timer now asks whether the window is wanted before it unmounts
(`usePresenceLifecycle`, under every Presence, Toast and ModalPresence). On the tablet the same nine sequences all end with the window open.

*Gate (commit 45):* main entry 598.88 kB / 181.57 kB gz, 5967 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 46 — a double tap on a window's button stops there (/code-review).** Commit 24 let a tap through a window that is closing, so the next
thing somebody presses lands. The second half of a double tap went the same way: on the tablet Save booking stands over the Assign button of
whoever is booked there, and a double tap on More's Close opened the table picker for a party nobody had chosen. On main the scrim took that
tap. Now the 44px round the press that closed the window go on taking taps until it has gone, and nothing is in them; a tap anywhere else
still lands (a booking pressed 120ms after Close opens, in all three windows tried). Measured on the tablet at 100, 150, 200, 250 and 300ms
between the taps: the second is taken every time, and the window is gone 410ms after the first press. A window closed by a key has no such spot.

*Gate (commit 46):* main entry 598.88 kB / 181.57 kB gz, 5967 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 47 — a second finger leaves a drag alone (/code-review).** A drag did not ask which finger was moving. Measured on the tablet: with one
finger on the Timeline's row edge, a second one put beside it and moved UP grew every row (49 to 54px); on the split's divider the second
finger took the divider with it (406 to 368px) and lifting it ended the first one's drag. The same gap was in the floor plan editor and, on
main too, in the Timeline's own drag: a second finger on a carried booking froze it where it was, and letting go dropped nothing. Each drag now
keeps the pointer that started it and ignores the others (`RowEdge`, `SplitLayout`, `FloorPlanEditor`, `TimelineBlock`); the
drag-to-reorder lists already did (the inbox's window: commit 49). With it, the hold on a block reads the finger on the block: it read the first finger on the glass, so
with a thumb resting on the tablet a slide across the Timeline opened the status card. All five repeated on the tablet, and the hold still opens
the card with the thumb down.

*Gate (commit 47):* main entry 599.28 kB / 181.70 kB gz, 5975 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 48 — the rows follow the screen again after a drop (/code-review).** Fit height holds the rows still while a finger is on them. The
hold ended on a `touchend` heard by the window, and a touch's end goes only to the element the touch began on: a booking dropped on another
table is drawn anew on its new row, so the one under the finger had left the page and its lift was never heard. On the tablet, in full screen,
the notices opened after such a drop over rows that stayed at 39px, and nothing resized until the next touch on the Timeline. `useFitRoom` now
listens on the pressed element as well. Repeated on the tablet: 39 to 32px as the notices open after a drop, and back.
`tests/fit-room-hold.test.js` runs the hook itself; two of its five fail on the old one.

*Gate (commit 48):* main entry 599.46 kB / 181.74 kB gz, 5980 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 49 — a second finger's lift leaves the inbox's edge to the first (/code-review).** Commit 47's five drags were repeated with a real
lift of the second finger (the test tool had been told to lift it in a way that lifts nothing). Four held. On the inbox's edge the second
finger's moves were ignored and its lift was not: the window stopped at 926px with the first finger still pulling. `PanelFrame` now ends a drag
only at the lift, cancel or lost capture of the finger that holds it, on the edges and the bar: 926 to 886px on the tablet as the first goes on.
Two more tests in `tests/second-finger.test.js`, both failing on the old frame.

*Gate (commit 49):* main entry 599.46 kB / 181.74 kB gz, 5982 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 50 — a phone on its side has no window to size (/code-review).** The WhatsApp inbox can be sized on a tablet or a computer, and it
asked for a page 600px wide, which a phone on its side has (an iPhone 18 Pro is 874). There it had the eight grips, a title bar that dragged
instead of scrolling, and any size stored for it: a window of 560 by 386 on a page of 874 by 402. `InboxPanel` now asks the screen as well,
`isPhoneScreen`, as Fit height does. Measured at 874 by 402: no grips and the normal size (842 by 362), where the tablet keeps all eight and its
own size.

*Gate (commit 50):* main entry 599.47 kB / 181.74 kB gz, 5982 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 51 — comments back beside what they describe (/code-review).** No behaviour changed. The note on "Tint indoor tables" stood over Fit
height's code, and `Overlay`'s own description was cut off from it by two helpers. `ActionMenu` listed a row key it no longer has (`turning`, now
`waiting`), a sentence in `WeekView` had lost its first word, DESIGN.md's "Room to type" left out the iPad commit 36 added, and this entry had
no paragraph for commit 15.

*Gate (commit 51):* main entry 599.47 kB / 181.74 kB gz, 5982 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 52 — fields one above the other keep their room (/code-review).** In the booking form's Notes card, Guest tags, Occasion, Deposit and
Gift voucher each stood 0px under the field above, where every other card keeps 12 (on main too, since the tags arrived in v18.5.0). The same in
Settings → Vouchers, above and below Notes. The card takes the forms' 12px gap, and the voucher form 12 above Notes and 8 to its hint. Measured
on the tablet, before and after. `tests/field-gap.test.js` reads every component's JSX for two fields that touch: five on the old code, none now.

*Gate (commit 52):* main entry 599.52 kB / 181.75 kB gz, 5984 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 53 — an iPhone on its side keeps clear of the island (/code-review).** Only the phone's layout asked for the side insets (v18.3.0), and a
phone on its side is 874px wide, so it gets the compact one: the island stood on the table numbers, a notice's mark and the first filter chip, and
14px of Settings went under it. On main too. iOS gives both sides the inset (62px each on an iPhone 18 Pro), and keeping both took the Timeline a
header line, so `lib/island-side.js` tells the page which side has the island and the other takes its room back (`--side-l` / `--side-r`). The
shell, the full-screen card and every window ask those two. Turned straight from one side to the other the page hears only `orientationchange`.
Checked on the simulator both ways round: Timeline, List, full screen, Settings (still 800px, tabs on one line) and the inbox.

*Gate (commit 53):* main entry 599.77 kB / 181.87 kB gz, 5990 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 54 — what folds is as tall as its content after a change of width (/code-review).** Turn an iPhone and the strip kept the other way's
height: "Book" half cut off upright, a gap under it on its side. While a grid item has `min-height: 0`, iOS (27.3, iPhone and iPad) does not
measure its row again when the width changes; Chrome does. So every open `Reveal` in the app had it, and a split drag or a resized inbox does
the same as a turn. A box with `overflow: hidden` folds to nothing without the zero, so it is gone from `Reveal`, a window's folding header and
the Timeline's and the Plan's legends. On main too. Measured on the simulator: the row 75px, then 53, then 75; and the strip still eases both
ways there and on the tablet. `tests/fold-width.test.js`; `tests/wa-sandbox-integrity.test.js` asked for that zero and no longer does.

*Gate (commit 54):* main entry 599.74 kB / 181.87 kB gz, 5992 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 55 — a window's colour runs on round an iPhone's keyboard (/code-review).** iOS 27 takes the keyboard's room from the page, and what shows
round the bar over its keys is `<body>`: a band of the page's colour, 79px tall, between a form's buttons and the keys. `<body>` now takes the fill
of the phone surface on top (`data-ground`: the inbox, a window, the lock's cover, in that order). The inbox's reply bar is two washes over its
panel, so it has a solid token of its own, `--wa-reply-ground`. An iPad's keyboard is as wide as the screen and shows nothing there. Measured on
the simulator in both themes, form and inbox: one colour from the buttons to the keys, and the page's again once the window has closed. The lock's
cover is held by the test alone (that simulator has no PIN). `tests/keyboard-ground.test.js`.

*Gate (commit 55):* main entry 599.76 kB / 181.87 kB gz, 5995 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 56 — a turned phone or iPad takes the layout of the way it is held (/code-review).** `innerWidth` and `innerHeight` can lag behind the page
while an iPhone or an iPad turns with its keyboard up or going down (iOS 27.3): 402 wide stood for some 30 ms on a page of 874, and a `resize` was
heard with 502 tall on one of 941. An iPhone was found so, on its side in the phone's layout, bottom bar and all: App held exactly the late pair,
402 × 402, and nothing sends another `resize` until the next turn. An iPad turned there and back with the form's keyboard up came back in the
compact layout, since only `visualViewport` hears the keyboard go. Both on main too. `pageW` / `pageH` (`lib/page-size.js`) are now the one answer
to how big the page is, for App, every window and the stored view settings; `useWinH` also hears the page grow back. Measured on both simulators:
the iPad [1376, 502] before, [1376, 1000] after; the phone's late pair came again and App kept 874. `tests/page-size.test.js`, which also fails a
new reader of the window's own numbers.

*Gate (commit 56):* main entry 599.90 kB / 181.94 kB gz, 6002 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 57 — small texts that read too pale (A7, off the ROADMAP).** The review of 2026-12-22 measured four texts under 4.5:1 in Light: a notice's
count, the pickers' group titles, the waitlist's "#1" and today's number in the month. Two causes, both swept for in every style object. A fixed
`opacity` on an ink: gone from all eight places that had one (the count three times, the lid's arrow, the "#1", a draft card's ×, a sent file's size
line at 3.43:1 in both themes, the request banner's line). And the accent used as a word: it is a fill, registered as one, and in Dark it read 2.2 to
3.8:1 as text, so blue words have a token of their own, `--accent-text`, in the 13 places that write one. `--tbl-out-text` is a step darker for the
phone's greyer sheet (4.14 → 4.55), and an empty day's 0 and a week day's bookings take the muted ink (4.12 → 4.53 in Dark).
`tests/contrast.test.js` holds the token on five grounds in four themes and fails a new faded ink or a new word in `--accent`; six old values put
back turned it red. Looked at on the tablet: the month in Light, Settings in Dark.

*Gate (commit 57):* main entry 599.86 kB / 181.93 kB gz, 6013 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 58 — the Undo pill's sentences load with Settings (#47, off the ROADMAP).** The history sits in App and imported the 22 kB file that names
each step, so every device downloaded it at every start. `Settings.jsx` hands `describeStep` to `lib/settings-undo.js` as its chunk loads
(`setDescriber`), and the hook reads it through `stepLabel`. No step can be recorded without its sentence, because every save the history wraps is
made by a control that chunk draws; a node with none still says "Setting changed". The main entry went from 599.90 to 589.57 kB (181.94 → 178.50 kB
compressed). `tests/settings-labels-lazy.test.js` reads the built files: with one static import put back, the entry grew to 599.96 kB and it failed.
Its helper is the inbox's own, moved to `tests/startup-chunks.js`. On the tablet, from a fresh load: "Lock navigation switched on", then taken back.

*Gate (commit 58):* main entry 589.57 kB / 178.50 kB gz, 6016 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 59 — the full-screen bar's zoom has a mark, as its row height has (off the ROADMAP).** Two −/+ groups stand side by side there and only one
said which it was. The zoom's middle button carries the row height's icon turned, ↔ beside ↕ (`WidthIcon`, the Plan's own, renamed from
`FillWidthIcon` now that two controls share it). 16px: the tablet's bar keeps one line with 21.7px to spare, everything showing, today and tomorrow,
at 1x and 2.5x. A phone goes without (`zoomMark`): at 390px it takes the bar a line taller on a day with nothing waiting, 124px for 88 (measured).
At 12 widths from 600 to 998 the bar's height is the same with and without it. A comment about the row-height icon stood over the full-screen one;
it is back.

*Gate (commit 59):* main entry 589.71 kB / 178.56 kB gz, 6017 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 60 — a description stands clear of the line under it (off the ROADMAP).** In Admin → Modules the last line of the description sat on the
line that starts the first row (0px), while People, the next section, keeps 8. A sweep of every Settings tab on the tablet, folds open, found two
more: the PIN devices' lock (4px) and Layout's table count (2px). They take their own tab's gap, 8 and 6. The sweep is clean now;
`tests/line-gap.test.js` holds the three.

*Gate (commit 60):* main entry 589.71 kB / 178.56 kB gz, 6020 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 61 — "to 19:30" has room in a small Plan table (off the ROADMAP).** With the floor drawn small, a free table's writing is 1.3 times larger
and the label ran from one outline to the other: 2.3px of a 33px table left at either side, measured on the tablet. One size smaller all over would
have cost the time, which is what is read, and somebody there struggles with small text. So only the word gives way: "to" at 8 units, the time at
its 10. 3.2px a side now, the time still 7.15px high. The larger tables and the normal floor's "until 19:30" are as they were.

*Gate (commit 61):* main entry 589.80 kB / 178.58 kB gz, 6020 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 62 — a seated table's mark stays inside a small table.** Seen while looking at the last one: in a 60cm table on a small floor the chair
stood with its feet across the table's bottom edge, white on the page. The writing's 1.3 took the mark's 14 units from 23.5 of the 30 to 30.6. Past
the same step where "until" turns into "to" (`TIGHT_INK`, was `UNTIL_INK`) it is `IC.inline`, 12, and starts a unit higher: on the tablet 1.8px
under the number and 2.0 above the edge. `tests/row-fit.test.js` does the sum for both sizes; with the old size put back it fails.

*Gate (commit 62):* main entry 589.84 kB / 178.60 kB gz, 6021 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 63 — a window opened by a key has no ring round it (off the ROADMAP).** `Overlay` gives its own box the focus as it opens, so the first Tab
lands inside, and after a key the browser drew the focus ring round the whole window; opened by a tap, none. A ring says which control a key would
work, and the box is not one: bare now, as `main`, the Timeline's scroller and the crash screen's card are for the same reason. Checked on the
tablet for More, New booking, Walk-in and the WhatsApp inbox: none on opening, and the first Tab rings a control inside as before.

*Gate (commit 63):* main entry 589.84 kB / 178.61 kB gz, 6022 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 64 — a double tap on the inbox's bar cannot close it.** Found in the last round on the tablet. The second tap changes the window's size as
the finger lifts, and a finger's click comes after its lift (76ms there) and asks again what is under it: with the ✕ sliding past, the window closed,
at a gap of 90, 110, 180 or 260ms between the taps. A tap that lands on a chat would have opened it. The swap now stops the click of its own tap, on
the pressed node: the change of size can take that node out of the page, and then its `touchend` reaches nobody else, `window` and React included
(measured; the first version of this fix listened on the card and changed nothing). A mouse was never affected, its click goes to the bar that holds
it. Checked with a finger both ways on the tablet, four gaps of four, and on the iPad. The row edge and the split's divider act on the browser's own
`dblclick`, after which nothing comes.

*Gate (commit 64):* main entry 589.84 kB / 178.62 kB gz, 6023 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 65 — the ⋯ of a conversation keeps to the header's line.** Seen in the inbox at 420x420 on the tablet: a chat with a phone number and the
"Window expired" chip filled the header's line, and ⋯, the last item of a row that wraps, got a second line to itself, so the last message showed
two lines of three. A phone had the same. Back and ⋯ now stand at the two ends of a row that does not wrap, and the name, the phone number and the
chips wrap between them: 64px where it was about 100, at 402 on a phone 65. Where everything has room the header is as it was, one line of 57px
(measured at 560, 700 and the tablet's normal size), and the menu still opens under its button. Selecting chats at that size, a linked booking
with a change asked for and one with a cancellation were looked at too: nothing cut, nothing past the edge.

*Gate (commit 65):* main entry 589.84 kB / 178.61 kB gz, 6023 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 66 — the last three waits have the dot too.** Found by opening `/wa-connect`, which commit 20 had changed and not opened: "Checking who is
signed in…" and "Checking your access…" stood there without it, and so did "Asking Meta…" in Settings → WhatsApp. All three wrote their ellipsis as
`&hellip;`, which the sweep in `tests/busy-mark.test.js` did not read; it reads both now, and failed on the two before the fix. Looked at with a
server that never answers.

*Gate (commit 66):* main entry 589.84 kB / 178.61 kB gz, 6023 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 67 — a phone's window colours the page behind Safari's bar too.** Dark mode switched on in Settings, in Safari on the iPhone 18 Pro
simulator: the window and the strip round the camera went dark, the 98px behind Safari's own bar stayed light until Settings was closed. The same
cause as commit 9's, at the other edge. `sheetEdge` draws a second strip at the bottom, `.mgt-sheet-foot`. Drawn, it cut the Undo pill's shadow in
a line, so it is masked out: iOS reads its colour all the same (#f0f3f8 to #1c1c1e and back, at once). Not in an installed app, which has no bar
there, and not while the footer is `tight`, where it would take the lowest 6px of the buttons' taps.

*Gate (commit 67):* main entry 589.84 kB / 178.61 kB gz, 6024 tests, lint ✖ 63 (0 errors), check:style OK.

**The review and the round on the devices (2026-12-22 and 23).** `/code-review` at max over the whole branch: 15 findings, all fixed (commits 31 to 44,
47 and 48), three of them on `main` too (31, 36, 43). Then everything again with the fixes in, on the restaurant's tablet and on the iPhone 18 Pro and
iPad Pro 13 simulators (iOS 27.3, the installed apps and Safari); what that found is 45, 46, 49 to 56, 62 and 64 to 67. Commits 57 to 61 and 63 took off
the ROADMAP what this version had put there, all but the notes trim, which stays a docs PR of its own (Patryk, 2026-12-22). Not looked at: the wait sign
on the PIN screens and the lock's cover on a phone, which need a PIN set up on the device; tests hold both.

*Moved here from `DESIGN.md` on 2026-12-23*, the readings behind commit 57: in Light a notice's count 3.5 to 4.3:1, the waitlist's "#1"
4.39, the notices' arrow 2.6 and a draft card's × 2.8; today's number on the fullest day of the month 3.37:1 over the accent's own wash;
`--accent` as a link 3.3:1 on a card in Dark, and the blue words on a quiet button ("copy → all", "+ Add tier") the worst of all. And why
the full-screen bar has ONE view button: on the tablet it has 70px free, and the header's three words need 220.

*Moved here from `src/CLAUDE.md` on 2026-12-23*: with the keyboard up, the installed app's page on the iPhone 18 Pro simulator goes from 812
to 442px (`offsetTop` 0), as the iPad's goes from 1000 to 502.

## v19.2.0 — One soft motion for every status change, and the legend in full screen

**Date:** 2026-12-23 · **Branch:** `feat/v19.2.0-status-motion` · **Behavioural change:** yes, listed per commit.
**No** `SCHEMA` raise, rules change or persisted node.

Patryk's requests: status changes "seem to be a bit chaotic", the colour behind the booking form and the List "very fast
and sharp", and full screen has no legend. Filmed frame by frame first (headless Chromium on DEV, CDP screencast, writes
held), then a throwaway lab page with today's motion beside four candidates, then three rounds of questions.

**What the films showed.** One tap on Seated, Confirmed to Seated:
- **The Timeline block flickered**: green at 62ms, amber again at 102, then the sweep to green. The overlay in the old
  colour was mounted by a passive effect, one render after the new colour had been painted. 40ms here, 169 at 4x CPU
  slowdown, 255 at 6x; Completed did the same (173 at 4x).
- **Five durations on one card** (145, 240, 385, 520, 760ms) and two axes: colour left to right, card or block moving.
- **The colour was a flash cut away**: the whole card at 50% in one frame, then a hard clip on ease-out, half of a card
  gone in the first 157 of its 760ms.
- **No common rule**: on the Timeline Seated swept, Completed faded, Confirmed jumped; in the List a completed card
  folded away still saying Seated.
- A moving List card is see-through, so its text mixed with the card it passed.
- **A double tap on a card's Seated seated the party and completed them** (90, 180 and 300ms apart).

**Commit 1 — the legend in full screen (Patryk).** v19.1.0 dropped it "whatever the height". Measured in full screen, 13
tables on Fit: rows 72px at 1920x1080, 58 at 1440x900, 48 at 1024x768, 35 at 998x570; legend and hint take 48px. Full
screen now takes the normal view's own rule (`rowFit`'s `showKey`), so `noKey` is gone from `useRowFit` and `usePlanFit`,
and with it PlanView's `full` prop.
Measured after, in full screen on Fit: 1920x1080 rows 68px, 1440x900 54, 1024x768 44, each with the legend; 998x570 (the
tablet) rows 35 with it folded, as before; a phone shows it under the grid.

*Gate (commit 1):* main entry 578.79 kB / 176.87 kB gz, 6034 tests, lint ✖ 63 (0 errors), check:style OK.

**Commit 2 — a soft colour in the List and the form (Patryk's pick of four: "Soft fill", 900ms, soft edge 120%, strength
50%).** `StatusWash.jsx` replaces the wipe there: the colour flows in from the left with a soft front (560ms on a new
curve, `--ease-through`), covers, dissolves. It is drawn by the commit that shows the new status, where the wipe came one
render of the list later, and it leaves on `animationend`, so the List's module-level maps, its detector and the form's
timer are gone. A tap on Cancelled in the form only asks, so it colours nothing now. Filmed in both themes, at 4x CPU
slowdown, and with the system's "reduce motion", where the colour comes and goes in place.

*Gate (commit 2):* main entry 578.47 kB / 176.82 kB gz, 6041 tests, lint ✖ 61 (0 errors; the two gone are the old
code's `Date.now()` in render), check:style OK.

**Commit 3 — the Timeline: one soft flow for every change, and colour first, then move (Patryk).** `StatusFlow.jsx`
covers the block with the old colour from the first frame and sends the new one across; it stays. The block's length,
start and table wait 324ms (`useStatusBeat`, `lib/status-beat.js`), then ease as they always did, and what folds inside
it closes with it, on `--t-shift` where it took 520ms. The seated outline is under the block from the tap and fades out
again at Completed. `wipe-window.js`, `--t-wipe`, the two module maps and the detector are gone. A cancelled booking
still just fades: it leaves the grid.

Filmed after: Confirmed to Seated, Seated to Completed, Pending to Confirmed, in both themes and at 4x CPU slowdown. The
old colour never comes back.

*Gate (commit 3):* main entry 579.36 kB / 177.13 kB gz, 6053 tests, lint ✖ 60 (0 errors; the third `Date.now()` in render),
check:style OK.

**Commit 4 — the List: colour first, then move or fold (Patryk).** A card keeps its place, time and buttons for the same
324ms, so one marked Completed or Cancelled turns grey or red before it folds; it used to fold still saying Seated. A
card on its way stands on the page's own ground (`data-flying`), and the one that changed goes over the others.

*Gate (commit 4):* main entry 579.61 kB / 177.22 kB gz, 6056 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 5 — a double tap on a card's status button counts once (Patryk).** Seated became Completed under the finger, so
two quick taps seated a party and completed them. For 500ms after a tap that card's button does nothing (`statusTap`,
`lib/arm-guard.js`); another card's still works.
Measured on DEV at 90, 180 and 300ms: the party ends seated.

*Gate (commit 5):* main entry 579.74 kB / 177.26 kB gz, 6059 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 6 — the form's Status section says the status it has, and its buttons fade (Patryk).** `StatusNow.jsx`: "Status
[Confirmed]  Change to:" over the buttons, the badges cross-fading. The buttons no longer slide shut through their
letters: the tapped one fades, then its room closes while the returning one's opens, then that fades in (`fade` on
`Reveal` and `RowSlot`). "Change to:" was first at the head of the buttons, as in the lab, where Pending did not fit the
line and the form below jumped 46px on every change; it ends the line above now. On a phone Cancelled hopped a line up and
back for some frames, because an opening starts two frames after a closing, so it is given a head start. No hop at 390px
at 1x and 4x CPU slowdown.

*Gate (commit 6):* main entry 580.47 kB / 177.43 kB gz, 6063 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 7 — one band for a block's two colours.** Commit 3 laid the new fill over the old one, and every fill is 85%
opaque, so a block was a shade denser until the layer went. Now one band holds both colours over a clear block
(`useStatusFlow`): the pixel at a block's end no longer changes when it stops. With the system's "reduce motion" there is no
band: the block's background takes the short fade it gets anyway.

*Gate (commit 7):* main entry 580.40 kB / 177.44 kB gz, 6063 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 8 — a seated party's name in its outline (Patryk).** A block is drawn at the minutes the party has been there, so
a party that had just sat down had no name: at 1.5x nothing of it for 35 minutes, 20 of its 78px at 50. While the block is
too short the name and size stand beside it, inside the dashed outline (`nameOutside`, `lib/block-layout.js`), and go
in when the whole name fits or there is more room inside. Measured after, at 1.5x: 78 of 78px from the first minute to
15, 68 at 30, 65 at 45, 47 at 55, 47 inside at 65. The ink is the List card's: the seated green read 4.03:1 on the
turnaround tail in Light. A tap on it opens the form, a right-click the status card, and a drag moves the block.
Still short of room, as before: a name inside a block that also wears its "~15m", 25px at 1.5x and none at 1x.

*Gate (commit 8):* main entry 581.59 kB / 177.78 kB gz, 6072 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 9 — the Running late row of a party that has just sat down folds as it was.** It read "(20:24) — 0 min late" for
the length of its fold, because the booking was still there to draw it from.

*Gate (commit 9):* main entry 581.60 kB / 177.78 kB gz, 6073 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 10 — the outline waits for the block.** Up from the tap, as commit 3 had it, its green dashes showed through the
amber block for the length of the beat. It fades in as the block draws back.

*Gate (commit 10):* main entry 581.60 kB / 177.78 kB gz, 6073 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 11 — the lint cap goes from 63 to 60**, the count after the three `Date.now()`-in-render findings left with the old
code.

*Gate (commit 11):* main entry 581.60 kB / 177.78 kB gz, 6073 tests, lint ✖ 60 (0 errors), check:style OK. Checked last on
DEV: Reduce animations and three quick changes in a row leave no layer mounted and no block without its fill, in the
List and on the Timeline. Not checked: the restaurant's tablet and a real iPhone.

**Commit 12 — the duration's Reset at the end of its own row (Patryk, from a second lab page).** It floated between Seating
preference and Duration and seemed to belong to neither. Duration takes the form's whole width, so Reset stands on the
line it resets, at the steppers' size, and says "Reset to 90 min" ("Reset" on a phone). In the walk-in form Notes goes
under Duration, and Reset no longer shows for a length that is already the party's own.

*Gate (commit 12):* main entry 581.80 kB / 177.84 kB gz, 6073 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 13 — Save pending is the quiet button with amber words (Patryk).** It was the app's one outlined button, a 2px
amber ring, and stood out more than Save booking beside it. Back's shape now, at its old place on the left.
`--pending-outline` is gone, and its test is now the words' own contrast on the quiet fill.

*Gate (commit 13):* main entry 581.67 kB / 177.81 kB gz, 6074 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 14 — Assign at the end of the booked time (Patryk: "the mix of Today and A").** A seated party's block lost its
Assign button until it was wide enough again: about an hour at 1x, past half an hour at 1.5x. It stands at the end of the
dashed outline now, from the tap to the bill, 42px wide at every minute and at 1x, 1.5x and 2x (measured by hit test),
and does not move while the block draws back or grows under it. The outline opens the booking wherever it is tapped, as it
did, and now does so after the name has gone inside too, where the empty part offered a new booking. The name is shorter
for it: 50px in the outline at 1x, 77 at 1.5x, and longer late in the visit, where the "~15m" pill had squeezed it: 20px at 1x
75 minutes in, where none of it showed, and 52 at 1.5x, where 25 did. Only a very short booking (an hour at 1x) waits for
its button. That is asked of the booked length: asked of each minute's room, the button left for a minute half way
through a visit (found by its test).

*Gate (commit 14):* main entry 582.38 kB / 178.06 kB gz, 6077 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 15 — a finger's width for a narrow block (Patryk).** A party completed after ten minutes is an 18px block at
1.5x. A block under 44px takes its taps from 44px around it, the row's height, and never over a neighbour (`tapPads`).
A block under 65px has no Assign button: the button was cut in half there, and would have taken the tap meant for the
booking. It is in the form.

*Gate (commit 15):* main entry 583.12 kB / 178.39 kB gz, 6078 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 16 — the dashed outline goes where its block goes (Patryk).** It was an element of its own under the block, kept
in step by hand for a hover and a landing and by nothing during a drag, so it stayed on the old row under a lifted block.
It is part of the block now, as the name and the button are, and `.mgt-tlghost`, its hover rules and its flip id are gone.
Measured on a drag to a free table, a swap and a refused drop: in every frame after the release (56 of 56) the outline and
the button are at the block's own height.

*Gate (commit 16):* main entry 582.85 kB / 178.29 kB gz, 6077 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 17 — a party seated late has its button too.** Whether the button fits is asked of the moment they sat down, not
of the tightest moment of the visit: 22 minutes late at 1.5x, a 90-minute booking has 122px left, and the button waited
there. The name stands on whichever side has more room for it. (Commit 15's copy of this file lacks its earlier versions,
a slip in staging it; commit 16 has them back.)

*Gate (commit 17):* main entry 582.87 kB / 178.29 kB gz, 6077 tests, lint ✖ 60 (0 errors), check:style OK. Not checked: the
restaurant's tablet and a real iPhone.

**/code-review (high): 3 findings, 3 fixed.** (1) A seated party's outline takes taps now, so on a double-booked table it
answered for the start of the next booking: 52 of its 162px at 1.5x, 42 of them the Assign button. It ends where that
booking starts (`roomAfter`).
(2) On a phone 360px wide or less the Duration row could neither shrink nor wrap and pushed the form's fields past its edge.
Reset is the word alone there, and the row wraps where even that does not fit (320px).
(3) The Unplaced row packed its lanes by a block's live width, so a seated party's outline could lie over the next booking in
its lane. A seated party is packed by its booked end.

*Gate (after the review):* main entry 583.19 kB / 178.42 kB gz, 6079 tests, lint ✖ 60 (0 errors), check:style OK.

## v19.2.1 — The app no longer completes parties that are still at their tables

**Date:** 2026-12-25 · **Branch:** `fix/v19.2.1-clock`, cut from v19.2.0 · **Behavioural change:** yes, in the cases below only.
**No** `SCHEMA` raise, rules change or persisted node. **After the deploy, reload every device that has the app open:** one still on
v19.2.0 goes on completing everybody's parties, for all of them.

Found while checking the review of v19.3.0, whose branch has the first of the two repairs. Patryk: this one alone, before New Year's Eve.
Each case was run on both versions in Chromium, on Firebase's emulators with the real rules (the rig is v19.3.0's):

| Case | v19.2.0 | v19.2.1 |
|---|---|---|
| A night that closes at 01:00, two tablets, nobody touching them, 00:00:25 | everybody completed | seated |
| The app opened at 22:30 on such a night | everybody completed, at 22:00 | seated |
| An ordinary day, a device asleep since 22:40, woken at 14:00 | completed, 530 and 510 minutes long | seated, 120 |
| Asleep since 13:05, woken at 13:50, a party due 13:30 seated at once | stored at 13:05 | stored at 13:50 |
| A night that closes at 22:00, opened at 22:30 | completed | completed, as it should be |

How often it happened in the restaurant is not known. In the third case the data has to be back before the clock's next tick, and after a
real sleep either may come first. The activity log would say "status → completed (auto, after closing)" at a time when service was on.

**Commit 1 — the date and the minutes are one reading of the clock.** App read the date afresh in every draw, and the minutes from a clock
that ticks every 15 seconds and stops while the device sleeps. A draw in between put the new day's date beside the old day's minutes: at
00:00:05 it was "23:59 tomorrow", and yesterday's service looked over. **Nobody has to touch anything**: whichever tablet ticks first
lengthens a party that sits past its time, and that write draws the others before their own tick.
- `useNowMins` hands out both, from one instant, and everything that puts a booking's date beside the minutes takes both from it: the two
  automatic writes, live lengths, late, freeing, the waitlist's matching.
- **It also reads the clock the moment the app is looked at again** (`focus`, `pageshow`, `visibilitychange`). Together but old, the pair
  still stored a party seated right after waking at the time the tablet had gone dark.
- Left to v19.3.0: reminders and Undo still read the date themselves, which can only show a reminder early for some seconds, or matter to an
  Undo pressed in them.

*Gate (commit 1):* main entry 583.51 kB / 178.47 kB gz, 6083 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 2 — what the app writes by itself waits for the opening hours.** Found while proving commit 1. The bookings are the first thing
the app reads and the hours come a moment later. In between every date has the built-in ones, 13:00 to 22:00, and no special day, so an app
opened or reloaded after 22:00 on a night that closes later completed everybody at once, in the length they would have had at 22:00.
`constants.js` knows whether the stored hours have been read (`hoursRead`), and the two automatic writes ask it. On an ordinary night nothing
changes: a party still seated after closing is completed as the app opens, as before (measured).

*Gate (commit 2):* main entry 583.55 kB / 178.48 kB gz, 6085 tests, lint ✖ 60 (0 errors), check:style OK.

## v19.3.0 — All twenty findings of the scan of 24 December

**Date:** 2026-12-24 · **Branch:** `feat/v19.3.0-scan-fixes` · **Behavioural change:** yes, listed per commit.
**No** `SCHEMA` raise, rules change or persisted node.

A scan of v19.2.0 with four skills found twenty things to fix: four that lose or misdate data, six on the tablet's
screens, one for the keyboard, two of wording, six of tech debt, and that nobody on the team has been asked. Patryk took
all of them as one version, built in nine sessions on this branch. Tests come first, because three of the data bugs sit
in hooks no test runs. `#n` below is the scan's own number.

**Commit 1 — the packages (#15).** `npm audit fix` changed nothing: the four moderate advisories (`glob`, `minimatch`,
`rimraf`, `google-gax`) sit under `@google-cloud/firestore`, which only a newer `firebase-admin` moves. The eight in-range
updates did it: `firebase-admin` 14.7.0, `vite` 8.4.6, `vitest` 5.1.2, `eslint` 10.17.0, `@vitejs/plugin-react` 6.4.0,
`@types/react`, `globals`, `eslint-plugin-react-refresh`. 9 advisories to 5, all five through Firebase's Firestore, which
the app does not import; firebase 13.5 is the first with the fix, so ROADMAP #36 and `dependabot.yml` say that now, where
they said a Firebase 13 would not help.
The lockfile compared package by package: 109 moved, 54 gone, 2 added; all 12 Linux binaries kept; `jose` still 5.10.0.
All eleven functions in `api/` load with `require(esm)` switched off (`node --no-experimental-require-module`, which does
refuse an ESM-only package), the fault that once stopped every one of them on Vercel. One deployed call after the merge
still decides it (`api/CLAUDE.md`).

*Gate (commit 1):* main entry 581.88 kB / 177.74 kB gz, 6079 tests, rules 312, lint ✖ 60 (0 errors), check:style OK.

**Commit 2 — `.env.local.example` names every variable a person sets (#16).** Six were missing: `CRON_SECRET`,
`META_APP_ID`, `META_ES_CONFIG_ID`, `META_WABA_ID`, `VITE_TENANT`, `VITE_FB_TARGET`. The two `VITE_` ones carry a warning:
the app reads them from this file too, but `vite.config.js` reads only the environment, so set here they would reach half
the build.

*Gate (commit 2):* unchanged: 581.88 kB / 177.74 kB gz, 6079 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 3 — a database in memory, so a test can run the saving hooks (#14, first half).** Eleven hooks write to the
database and no test had ever run one: their pure parts were tested and the hooks themselves read as text. `happy-dom` is
a dev package now, switched on per file.
The plan had a hand-written stand-in for `firebase/database`. Read against the SDK's source, too much of what the hooks
stand on would have been a guess: `get()` of a watched path answers from the device's own memory and never asks the
server; a refusal rolls back before its promise rejects; after a reconnect the listeners go out before the waiting
writes, and `.info/connected` turns true before either is answered. So the SDK is the real one, on a `WebSocket` that
ends in this process, and only the server is replaced. It applies `database.rules.json` itself.
What holds it to the real one is `tests/memory-cases.js`: 43 writes with the verdict each must get, and one device's
evening in the order it hears it, run on the stand-in by `npm test` and on Firebase's emulator by `npm run test:rules`.
They agreed on the first run. Broken on purpose six ways, the cases caught four; the other two (a listener told
"nothing" before what is stored, a rule that throws) were gaps in the cases, closed.
A real database cannot be reached from it: the socket throws for any host it did not make.

*Gate (commit 3):* main entry 581.88 kB / 177.74 kB gz (nothing the app ships changed), 6125 tests, rules 356, lint ✖ 60
(0 errors), check:style OK.

**Commit 4 — tests that run the five saving hooks (#14, first half).** 66 of them, for `usePersistence`, `useVouchers`,
`useWaitlist`, `useReminders` and `useRecurring`: the first read, a save, a refusal, two devices at once, a sleep, no
connection, the clock, and the old list shape. Most say what the hooks were already believed to do; nothing had shown it.
The hooks were then broken on purpose in 39 places, one at a time. The first run missed ten: five were the mutation's own
fault or a line Firebase's echo makes redundant (an advanced rev, a mirror set twice), and five were gaps, closed. The
v16.0.0 waitlist bug, a write inside a state updater, was put back and is caught.
**One thing was not as written down.** After a sleep, `resync()` was said to pull the server's bookings. It reads them with
`get()`, which answers from the device's own memory for anything it watches, online too: a woken device sent its held tap
on the old version, was refused, and landed on the second try. Nothing is lost, because the compare-and-swap is what
protects it, and not the gate. The notes say so now; whether the gate should wait for the server is for session 3.

*Gate (commit 4):* main entry 581.88 kB / 177.74 kB gz (comments only), 6191 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 5 — a second message has its whole time (#6).** "Booking saved.", "Added to the waitlist." (two doors), the sync
fix and "Reconnected" each left on a timer nobody stopped, so the one before took the next away with it. All of them, and
the two that already restarted, go through `restart` (`lib/message-time.js`).
Proof (`toast.py`, tablet, two parties seated 2.8s apart): the second message now stands 3.1s after its tap, fade
included; it stood 350ms.

*Gate (commit 5):* main entry 581.90 kB / 177.78 kB gz, 6200 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 6 — a longer refusal stays longer (#7, Patryk's numbers).** Refusals, approvals and a drop's answers all left after
3.5s, and the longest has 17 words. Now 3.5s up to seven words, half a second for each word after that, ten seconds at
most (`readingMs`): "Printing isn't available in the Home Screen app…" stands 7.5s. My proposal was 0.3s a word and 8s;
he took the slower one.
One consequence, for him to decide: a refused drop is drawn over the Undo pill of the drop before it, and the longest of
those sentences (14 words) now hides Undo for 7 of its 10 seconds, where it was 3.5.

*Gate (commit 6):* main entry 582.06 kB / 177.82 kB gz, 6212 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 7 — Tab from Gift voucher reaches Attach (#11).** The open list is a box that scrolls, and Chrome stops Tab on one
that holds nothing to focus. The field lost the focus to it, its blur closed the list, and the focus was on `<body>`.
Measured first, it was more than the voucher: **Full name does the same** when the guests found do not all fit (eight, for
"Mar"), and with a mouse, pressing the list's own scrollbar closed it. So the fix is in the shared list (`AcMenu`), which
never takes the focus from its field now. The country list closes on Tab by itself and was right.
Proof (`focus.py`): Tab goes INPUT to Attach, where it went to `<body>`. The scrollbar drags with the list open; on touch a
swipe still scrolls and a tap still picks.

*Gate (commit 7):* main entry 582.12 kB / 177.84 kB gz, 6213 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 8 — a stopped save says so in plain words (#13, Patryk's choice).** "Refused to write: not connected to the server
yet", "Refused to write: Firebase not yet connected" and "…contact support" are "Couldn't save — the app is still loading.
Try again in a moment. If it keeps happening, check the connection and reload the page." and "Couldn't save — that would
have removed every booking. Reload the page and try again." (vouchers alike). Eight hand-typed copies of the first are one
constant (`lib/dbError.js`). The console keeps its technical lines. Two snapshots of `write-gate.test.js` quote these
sentences: their four lines were edited by hand, and nothing else in it moved.
Seen on DEV with a database that never answers: one line on the tablet, four short ones on a phone.
**Found on the way, for session 3:** a booking saved before the first read is refused, as it should be, but the form closes
as if it had gone, and what was typed is lost. An app opened with no connection stays in that state until there is one.

*Gate (commit 8):* main entry 581.52 kB / 177.83 kB gz, 6216 tests, rules 356, lint ✖ 60 (0 errors), check:style OK.

**Commit 9 — Undo gets back the time a message covers it (Patryk, "give it back").** What commit 6 left for him to decide.
The Undo pill ran on a plain timer, so a refused drop took its own time out of the pill of the move before it. The pill's
seconds are seconds on the screen now, which Settings ("how long Undo stays on screen") and the delete question ("You can
undo this for 10 seconds") already said. It holds for every message that leaves by itself and ranks above the pill, not
only refusals. It does not for "Loading", "Reloading" and "Syncing": those can take minutes, and what Undo puts back is
the bookings as they were when it was armed.
The state, the timer and `noteUndo` left App for `useUndoPill`, so a test can run them; App has no timer of its own now.
Which messages count is `coversUndo`, held to the order `StatusToasts` really draws: a new one above the pill fails until
it is decided.
Proof on DEV (`undo.py`: a move lands, the next drop is refused with an 11-word sentence): Undo can be seen for 10.4s,
fades included, where it was 4.8s. Eighteen faults put in by hand are all caught, the last after one more case.

*Gate (commit 9):* main entry 582.12 kB / 178.08 kB gz, 6246 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 10 — a refusal is over once the next press is answered.** Found while measuring commit 9, and commit 6 had made
it worse. A drop is refused, the next one works, and the refusal, which ranks above what worked, stood on: the party was
on its new table and the screen still said "Can't re-seat the parties there…" for 4.3s, with the new Undo behind it.
Whatever answers a press now calls `clearRefusal` first: a save, the waitlist, another refusal, an edit's Undo, and a move
at its press. Not a move at its landing, because a refusal raised in between answers a later press.
Proof (`undo.py B`): the refusal goes 0.1s after the move that works, where it stood 4.3s.

*Gate (commit 10):* main entry 582.30 kB / 178.16 kB gz, 6257 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 11 — an Undo nobody can see takes no tap.** Found in a screenshot of commit 9. A refusal has a layer of its own
over the toast slot, and that layer lets taps through (v18.4.5, for the dialog under it). The Undo pill was left under it,
so a tap on the message, where the button was, moved the party back without a word (done on DEV: table 2 to table 1).
Older than this version, and likelier in it, since refusals stay longer and Undo now always waits for them. While a
refusal is over the slot, the slot draws nothing, as it already did for a drop's answer; `refusalOver` is the one question,
for that and for the pill's count.
Proof (`undo-tap.py`): the same tap leaves the party at table 2. `undo-c.py`: Undo is still seen for 10.0s, after 8.5s of
"Dark mode follows this device…".

*Gate (commit 11):* main entry 582.39 kB / 178.20 kB gz, 6259 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 12 — two devices can change one booking (#2, the edit form; the window, the line and both rules are Patryk's
choices from drawn pictures).** Save wrote every field back as the form had it. So a form that only added a note put a
seated party back to Confirmed, undid another device's phone number, deposit and table, and revived a cancelled and a
finished booking, all of it without a word (the scan's four cases, now `tests/booking-merge.test.js` turned round).
Three versions of the booking settle it now (`lib/draft-merge.js`; what a booking is made of is `lib/booking-merge.js`,
the words `lib/merge-copy.js`):
- The open form follows the booking. A field nobody touched here shows the other device's value at once, and a line over
  the buttons says "Ana changed this booking at 13:42: guests 6 → 5". A booking deleted there is said there too.
- Where both changed one field, Save stops once: Mine beside Theirs, and Keep theirs, Save mine or Back. Asked before the
  kitchen, the voucher and the seat, because its answer can change all three.
- Notes both devices only added to are both kept. Occasion tags are a set, so both devices' taps apply.
- A save that goes out late (offline, or refused once) finds its form closed and nobody to ask. Theirs stays for that one
  field, the rest is saved, and the strip says "Nadia, 14:00: guests stayed 5, because Ana changed it too. Your 4 was not
  saved."
`applyEdit` used to decide once, at the press, and put those decisions on whatever the booking had become. Each attempt
decides on the row it finds now (`editOn`), signed with who pressed Save and when. No snapshot of `save-path.test.js`
moved in what is written: 37 lines gained the write's `onLanded`, which every edit has now, and three name the row the
form opens on. One case came from reading my own change: Save & confirm sets a status no field holds, so a booking
cancelled elsewhere while the kitchen question stood was revived; it is asked about now. And the strip's red line is
added to, never overwritten (`withWarning`), since an evening offline can send several of these.
Proof on DEV, as a second device: guests, time, name, notes and a delete, at 998 × 507 and 375 wide, light and dark; and
the real saving hook offline against the real rules (`tests/use-persistence.test.js`). Of 25 faults put in by hand the
tests caught 20; three more after sharper cases; one was a parameter nothing needed, which went; one changes nothing.

*Gate (commit 12):* main entry 591.68 kB / 181.50 kB gz (+9.3 kB: the merge, its words and the window), 6324 tests, rules
356, lint ✖ 60 (0 errors), check:style OK.

**Commit 13 — and one reminder (#2, the reminder editor).** It saved the same way: fix a typo in a reminder somebody had
paused or moved meanwhile, and it was running again at the old time. It keeps the booking form's rules now, through the
same three files, with its own list of what a reminder is made of (`REMINDER_MERGE`). A reminder keeps no history, so the
line says "Changed on another device:" and names nobody. Its save has no queue, so nothing goes out late; the one frame
between a change arriving and being drawn is covered (theirs stays, and the strip says so).
Found with it: a reminder deleted elsewhere while its editor was open closed on Save as if it had been saved. Save is off
now, and the reason is where a refusal goes. An answer that makes a reminder Save refuses ("All times are in the past.")
goes back into the editor. The card's words for a recurrence are one function now, which the line uses too.
Proof on DEV, as a second device: paused, other days and another time against a time added here, both answers, Settings'
Undo, and a delete. Of eleven faults put in by hand four needed a sharper test first; all are caught.

*Gate (commit 13):* main entry 593.83 kB / 182.27 kB gz, 6333 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 14 — an Undo keeps what another device did (#21, added by Patryk on 24 December).** The same fault by another
door: the pill put whole rows back as they had been. Run on the real code, taking back a table move also took 4 guests and
an allergy note back to 2 and no note, confirmed a cancelled booking again and brought a deleted one back.
- A snapshot is now the party before the action AND as the action left it. `takeBack` compares that with the party as it is:
  only what the action changed goes back, and everybody else's change stays, with its line in the booking's history.
- His answer for the hard case, asked with pictures: **refuse, and say so**. If the very thing was changed since, or the
  booking was cancelled or deleted, nothing goes back and the pill's place reads "Changed on another device, can't undo".
  It is asked of every party in the Undo (a swap, a reshuffle), and one that cannot go back stops all of them.
- **Decided here, his to overrule:** a party that has sat down or left since does not go back to another table or hour,
  because that is where it sat (a held Unlock is refused for the same reason); an Undo of its note still works. A booking
  the action DELETED always comes back, since refusing would lose it, with whoever can still go back with it. And the
  sentence names another device only when it knows: a party moved here and then seated here gets "Changed again since
  then, can't undo", because the seat offers no Undo of its own and the move's pill is still up.
- Columns that say one thing are one thing (`TOGETHER`): somebody who locks a party at its new table has changed what Undo
  would put back. Two traps on the way: a seated party's length grows by itself every minute, so both sides are brought to
  the same minute first; and the action's own history lines still go with it, or an undone no-show would be counted the
  day that booking is cancelled for another reason.
- An Undo that waits for the connection is asked again on the data it meets, and the strip then names who was in the way.
Proof: on the real saving hook with the wifi gone, and on DEV with a second device (guests and a note kept; moved, seated
and cancelled there refused; 998×507 and 375). 23 faults put in by hand, 23 caught.

*Gate (commit 14):* main entry 596.49 kB / 183.08 kB gz, 6351 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 15 — the day turns by itself (#3).** The app showed the day it had been opened on until somebody changed it,
reloaded or signed in as somebody else. A tablet on the wall gets none of those overnight, so it showed yesterday in the
morning, and "+ New" booked for yesterday without a word.
- `useDayTurn` asks `dayTurn` (`lib/day-turn.js`) at every tick of the clock. A view that was on today goes to the new day;
  somebody reading next Friday, or who went back to yesterday, stays there. With a window open it waits for it to close.
- **It follows the day in service, not the calendar.** The plan's rule was "wait for the old day's close". Written that way,
  somebody who looked at tomorrow at 00:20 and came back to the night in progress would have been left on yesterday after
  the close, so the question is which day is being served (`serviceDay`), and midnight is only the usual answer.
- The lock is not a window: a locked tablet goes on under its cover, and the first unlock of the morning finds today.
- A past date in the booking form says "This date is in the past" under the date, in the place that says why a seated
  party's date is locked. Saving stays allowed. Not while that day is still in service, nor while a year is being typed
  ("0202" on its way to 2026).
Proof: the scan's `midnight.py` in the real app shows the opposite now (view and new booking on the 27th), and three more
runs beside it: a form open at midnight, a day open until 01:00 at 00:00 and at 01:00. The hook is run in the tests on the
app's own clock, in four time zones, a tablet asleep over it included. Twelve faults put in by hand, twelve caught.

*Gate (commit 15):* main entry 597.13 kB / 183.38 kB gz, 6364 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 16 — a WhatsApp message is asked for until it is stored (#4).** Meta puts several items in one delivery and takes
one answer for all of them. The webhook answered 500 ("send it again") only when nothing at all had landed, so one message
the database refused beside one it stored was gone for good behind a 200, and a test pinned exactly that.
- Now anything that did not land makes it a 500: a customer's message, a reply typed on the phone, a contact, a piece of
  the chat history. The resend is safe because everything is stored under its own id: what is there is skipped, with its
  draft and its automatic reply. A delivery receipt alone asks for nothing, since what is lost is a tick.
- The history import had its own way of asking (`{ retry: true }`). Each place that set it also counted an error, so the
  one rule covers it and the second mechanism is gone.
- An entry that cannot be read (`null`) ended the whole delivery with a 200. It is skipped now, and what follows is read.
Proof: the webhook run whole on the in-memory database, first with one path out of reach and then on Meta's resend: one copy
of each message, one automatic reply. Nine faults put in by hand; one was missed, an old gap (a history photo that fails),
which has its test now. Not run against Meta: production has no WhatsApp yet, and the rehearsal is the first real delivery.

*Gate (commit 16):* main entry 597.13 kB / 183.38 kB gz (unchanged, server code only), 6368 tests, lint ✖ 60 (0 errors),
check:style OK.

**Commit 17 — a note on a seated party is not refused for a clash it did not make.** Found by running the scan's own proof
of #2 on the finished work: the form followed the other device, and Save then refused the note, because the party the script
had made 3 no longer fitted its table for 2. The refusal is older than this version (v18.0.0 session 8), and its second half
is met on an ordinary evening: the app writes a longer stay by itself, so a party that stays into the time of the next one,
if that one was placed by hand, could not be saved at all, not even a note or a deposit.
- Both refusals (the table too small, the table also held by a locked or seated party) are asked by a save that seats the
  party or moves its time, length or size, and by no other. The form's line over the buttons asks the same, as it must.
- Not a new decision: C2 of that same session and v18.3.2 say it for the two refusals beside these ("refusing every later
  save of it would hold a notes edit hostage to a state the person editing did not create"). A v18.3.3 test held the old
  answer, written so that the form's line and Save agreed; it holds the new one, over what the app really stores.
Proof: `stale.py` in the real app, with the other device seating the party while the form is open: still seated at 20:08 with
3 guests, the note saved, the history "notes updated" alone. The scan's `stale-form` cases (seated, changed, cancelled and
completed elsewhere) keep the other device's change and the note, all four. Five faults put in by hand, five caught.

*Gate (commit 17):* main entry 597.09 kB / 183.36 kB gz, 6372 tests, rules suite 356, lint ✖ 60 (0 errors), check:style OK.

**Commit 18 — the test of commit 16 holds the order too (#4).** A message stored in a delivery that is asked for again is
read by the AI at once, or never: the resend finds it stored and skips it. The code did that only by where the lines stand,
so the test counts what was scheduled, and the comment says why it stays above the answer.

*Gate (commit 18):* main entry 597.09 kB / 183.36 kB gz, 6372 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 19 — nothing made offline is lost (#1).** A booking taken with no connection said "Booking saved.", and a reload or
a closed app before the connection came back lost it: Firebase keeps what it could not send in the page's memory alone.
- A person's change to a booking, a voucher, the waitlist or a table block is now on the device (localStorage) from before
  it is sent until the server has it. The next page that opens there sends it, through the app's own savers, so every guard,
  the compare-and-swap and the activity log are the ones any save has. No stored shape and no rule changed.
- What is kept is the rows a write CHANGED, before and after, because the write itself is a function.
- His four answers, asked before the build. **Changed elsewhere meanwhile:** put together as a late save is (decision 13),
  and the strip says what of yours stayed out. **A save before the app has loaded:** the form stays open with what was
  typed; it closed, and the text was gone. **Log out with something unsent:** it asks, Stay or Log out. **The words:** "Saved
  on this device, not sent yet.", "2 changes are saved on this device and will be sent when the connection returns. You can
  close the app.", "Connected again. 2 changes sent." The old line said "Keep this tab open", which was the only truth then.
- What the device cannot keep (a setting, a reminder, a standing booking, anything where storage is refused) makes the
  browser ask before the page goes, and the strip says to leave the app open.
- **Decided here, his to overrule:**
  - A waitlist or table-block change refused because another device came first is made again on its list, so both stand. It
    was "Please redo the change", with the party's name gone.
  - A booking deleted offline but changed elsewhere since is not deleted, and that is said. For a voucher changed in both
    places theirs stays, and that is said.
  - On a shared device a change waits for the person who made it, since each is signed by its author; the strip names them.
    Taking a person off a PIN device deletes theirs, and Remove me says so.
  - Delete customer, a write a manager approved, and a WhatsApp chat's own changes (archive, restore) are not kept.
  - A change kept by a build with another `SCHEMA` waits in the red card for Retry or Discard.
- Two windows of the app on one device never send the same change: each holds a Web Lock for as long as it lives.
Proof: `offline.py`, which now does what the scan's did and ends the other way round. On DEV: saved offline, the app closed,
opened with no database, then with one: "Connected again. 1 change sent.", on the grid and on a second device. Log out's
question and the form kept open were looked at on the tablet (998×507) and the phone (375). The saving hooks run it in
`tests/use-outbox.test.js`, the app closed and opened between.
Of 22 faults put in by hand 17 were caught at first and 21 now. The last one takes away `useOutbox`'s own question to the
schema gate, and changes nothing, because the savers ask it themselves.

*Gate (commit 19):* main entry 613.75 kB / 189.28 kB gz (+16.7: the three new modules are 12.9 of it, and they are needed before
anything is saved), 6420 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 20 — one write of a list at a time (found while building #1).** Lists stored whole (the waitlist, table blocks,
reminders, standing bookings, most settings) prove what they were based on by a number that goes up by one. Two changes made
offline went out together: another device had written first, so the first was refused for its number, and then the second's
number was right. The old list went over the other device's, without a word (measured: a party added there was gone).
`writeWithRev` sends one write of a node at a time now, and a refused one takes those behind it with it. A single change
goes out exactly as before.
Proof: the test fails on commit 19 with the other device's party missing, and passes here; the fault put back is caught.

*Gate (commit 20):* main entry 613.93 kB / 189.33 kB gz, 6421 tests, rules suite 356, lint ✖ 60 (0 errors), check:style OK.

**Commit 21 — the pages of a bad moment say what is true (#12).** The service worker's "No connection" page, shown when the
app is opened offline on a device that holds no copy of it, said "Bookings already on this device are safe, and any changes
you made will sync once you're back online." No booking was on the device, and nothing synced by itself. With commit 19 one
thing is kept, so it says that one: "Any changes not sent yet are kept on this device, and will be sent when the app opens
with a connection."
- Two more pages made the same kind of promise, that what was saved is "on the server": the crash screen and the one that
  says the app did not start. Offline that is not so. They say it is safe, and no longer where. The second is the boot
  script, so its hash in `vercel.json` moved with it.
- The worker's four properties are untouched: only the page's text changed. A device shows the new words from the second
  opening after the update, since a new worker waits for the old one.
Proof: `swpage.py`, in a real Chromium with the app's own worker, at 998×507 and 375: a booking saved offline, the stored copy
of the app cleared, the page, then the connection and Try again: "Connected again. 1 change sent." The first run met the old
worker still in charge, and showed the old sentence. Tests hold all three sentences.

*Gate (commit 21):* main entry 613.92 kB / 189.34 kB gz, 6423 tests, lint ✖ 60 (0 errors), check:style OK.

**Commit 22 — the browser tests have a database of their own (#14, second half).** `npm run test:e2e` opens the real app in
Chromium at the tablet's size, on Firebase's Database and Auth emulators, with the real sign-in form and the real rules.
- `src/firebase.js` has a third choice beside DEV and PROD, in the dev server only and only for `VITE_FB_TARGET=emulator`.
  Patryk saw the change and said yes before it was committed. The production build is the same file to the byte
  (`index-CHd0viZR.js`). A build made WITH the word set still opens the restaurant's project and holds none of the new
  code; with the guard taken out by hand it does, and the test fails.
- `tests/e2e/rig.js`: a database per test, so the flows run side by side; a second tablet; the app opened again on the same
  one; the database out of reach of one window; a real finger. The browser can resolve no name but this machine's.
- **An emulator database nobody gave rules to lets everybody in**, and only `<project>-default-rtdb` is given them. The rig
  puts `database.rules.json` in force in each and asks it to refuse a stranger before the test starts.
- Playwright 1.60.0, pinned exactly, because each version wants a browser build of its own; this one was on this Mac.
- With it, the way in and out: a wrong password, the right one, Log out, and the sign-in kept when the app is opened again.

*Gate (commit 22):* main entry 613.92 kB / 189.34 kB gz, 6427 tests, rules suite 356, lint ✖ 60 (0 errors), check:style OK.

**Commit 23 — the flows (#14).** Sixteen, in about 25 s: a new booking with a phone number, seen on a second tablet · an edit
saved after another device seated the party · the same field changed on both, and the answer · two parties seated at once on
two devices · a party for a table still taken · a walk-in, with the kitchen's question · a party dragged by finger to another
table, changed elsewhere, then Undo · dragged sideways to another time, the grid held still · a voucher attached and spent ·
booked offline, the app closed, opened with no database, then connected · an edit made offline beside another device's · two
windows on one device · midnight, and a form open over it.
- The two windows hold real Web Locks here; the hook tests can only stand in for them. The second window has the connection
  the first has lost, leaves the change alone while the first is open, and sends it once that one is gone.
- **Do they notice?** Twelve faults put into copies of the app one at a time (nothing kept on the device, no lock asked, the
  day never turning, the day turning under a form, Undo putting the whole old row back, a voucher keeping its balance, a
  drag that never starts, a page not held during one, and so on). Ten were caught at first. The other two gave the
  two-window flow its present shape, where both windows used to reconnect at once and the owner always won, and added the
  offline edit. All twelve are caught now.
- **Are they steady?** Each four times over, the offline ones six times more, and all of them with the browser slowed 4x: the
  only failures were a clock jump of the test's own, which is fixed.
- No fault of the app's was found. Two presses the app ignored on purpose looked like one at first (`ARM_GUARD_MS`).

*Gate (commit 23):* main entry 613.92 kB / 189.34 kB gz, 6427 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 24 — the flows run on every pull request (#14).** A third CI job, `e2e`, beside `verify` and `rules`: the same Java,
CLI and emulators, and Playwright's own Chromium. A flow that fails leaves its picture and trace on the run for a week.
- On `ubuntu-24.04` by name. GitHub's latest is 26.04, which Playwright 1.60 does not know.
- `npm run gate` names `test:e2e` when the branch changes what it covers, as it does `test:rules`. The workflow skill says
  when to run it.
- **Run here only, not on GitHub:** nothing of this branch is pushed. What could be tried was: a clean clone, `npm ci`, no
  cache of any kind, `CI=true`. The browser's download and its system libraries are the two steps that have not run.
- It is not a required check yet. That is a setting on GitHub, and can be made once the job has run there.

*Gate (commit 24):* main entry 613.92 kB / 189.34 kB gz, 6430 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 25 — who is on, and the log, run in a test (#14).** `usePresence` and `useActivityLog` on the in-memory server, which
had to learn three things first: queries, what a device leaves to be written when it goes, and the server's own clock. Each
is held to Firebase's emulator by the shared cases (`comings` and `log`, and 18 more verdicts of the rules).
- 21 tests: a row dated by the server and once only, the beat, a lost connection, sign-out, a lock told at once, a dead
  device's row, a tablet whose clock is 20 minutes out · a line signed and dated by the server, the feed and its pages, the
  crash read's time limit, the prune, a range cleared over several batches, a refused clear, a deleted guest's name.
- 23 faults put in by hand, 22 caught. The last takes away a second check of a date the query has already applied.
- **Found on the way, in Firebase's SDK and not in the app:** after a one-off read of the WHOLE log, an open list of its last
  lines comes up short at the next delete. The app does that only if "Back up now" ends while the log is open and a range is
  then cleared; reopening the log mends it. Nothing changed for it: the fact is in `tests/CLAUDE.md`.

*Gate (commit 25):* main entry 613.92 kB / 189.34 kB gz, 6472 tests, rules suite 376, lint ✖ 60 (0 errors), check:style OK.

**Commit 26 — the last four hooks run in a test (#14, done).** `useWhatsApp`, `useOperatingHours`, `useTagSettings` and
`useSchemaGate`, on the in-memory server. With them every hook the finding named runs, not only the code lifted out of it.
- 34 tests. WhatsApp: a tap writes its own field, so a message that comes in the same moment stays; nothing is read with
  the module off; a chat archived once when its party has left; delete and erase; one listener per open chat; a reply that
  failed; a request accepted only by the booking saved from it. Hours: what every slot check reads, the special days carried
  along by a change of the week, a refused save taken back. The gate: a device that has fallen behind stops saving the moment
  the number goes up, and starts again when it is lowered.
- 37 faults put in by hand: 34 caught at first, all 37 now. One of the three was a change of the week that dropped the special
  days, which is what a real loss there would look like.
- No fault of the app's was found.

*Gate (commit 26):* main entry 613.92 kB / 189.34 kB gz, 6506 tests, rules suite 376, browser flows 16, lint ✖ 60 (0 errors),
check:style OK.

**Commit 27 — what a Timeline block shows is a function (#17).** `TimelineBlock` had doubled in complexity in eight weeks (67 to
133). This and the next commits take it apart; nothing on screen changes. First the decisions, which were the first 110 lines of the
component: `blockFace` (`lib/block-face.js`) answers the block's place, border, lines, the seated outline, the ring, the flags and the
Assign button, and `blockSays` what is read aloud. The measured widths, the two text sizes and the hour pill are in
`lib/timeline-look.js`, because more than one file reads them now.
- **How "nothing changes" is measured.** The browser tests' own rig, with a restaurant of 20 bookings (pending, confirmed, late,
  seated for 5, 50 and 80 minutes, overstaying, double-booked, locked, unplaced, blocked, waiting) and a stopped clock: tablet, phone
  and desktop, Light and Dark, both text sizes, three zooms and the next day, five row heights, and the evening scrolled to both
  ends. 135 stills, each as a picture and as the page's own HTML, inline styles included; and 506 more moments of its HTML through a table
  drag, a time drag, the edge scroll, three status changes, a mouse with Escape and the keyboard, and another device's changes.
  Two runs of one version agree, but for anti-aliasing and the frame an animation ends on. A ring moved by 1px shows in 10 of 12.
- The old lines and the new function gave the same answer for 200,000 random blocks.
- 26 test files read or list TimelineView.jsx by name, and a "does not contain" passes for ever once its subject has moved out. They
  read `tests/timeline-source.js` now, which knows every file, and `tests/test-hygiene.test.js` fails one that goes round it.
- `tests/block-face.test.js` runs the function where three pins used to read it.

*Gate (commit 27):* main entry 614.47 kB / 189.48 kB gz, 6517 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 29 — a Timeline block has a file of its own (#17).** `TimelineBlock.jsx`, moved as it stood, with the chip it shares with the
cell marker beside it (`CellChip.jsx`). The tests that cut the block out of TimelineView.jsx by name read `blockCode()` now, so a pin
about the block cannot be met by the view. (Commit 28 is a size limit commit 27 went over by six characters.)

*Gate (commit 29):* main entry 614.47 kB / 189.67 kB gz, 6517 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 30 — the block's line is a part of its own (#17).** `BlockLabel.jsx`: the start time, the name, the size, the status mark and
the flags, on one line or two, with the wrapper that is the block's button for a screen reader. It draws `blockFace`'s answer
and decides nothing. The status mark's own check follows it (`tests/a11y.test.js`).

*Gate (commit 30):* main entry 614.69 kB / 189.80 kB gz, 6518 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 31 — the seated outline is a part of its own (#17).** `SeatedOutline.jsx`, still the block's child, and `HandleFace.jsx`, the
drawing of the Assign button that the block and the outline both hold. The test that kept the outline inside the block reads
where it is mounted now.

*Gate (commit 31):* main entry 614.79 kB / 189.78 kB gz, 6518 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 32 — a block's hold and drag are a hook (#17).** `useBlockDrag`: the status card's hold, the drag to another table or time,
the edge scroll, Escape and the settle home, moved line for line. The block's element is the block's, so it hands the hook its ref.
The drag's tests needed no edit but the file's name in the list, and the browser flows drag by a real finger.

*Gate (commit 32):* main entry 615.23 kB / 189.98 kB gz, 6518 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 33 — the note's corner, and nine defaults that did nothing (#17).** `NoteCorner.jsx`. ESLint counts a parameter's default as a
branch, and nine of the block's were `= null` on a handler that is asked for before it is called, so they went. `TimelineBlock` is
at 54, from 133; the most complex function it uses is the drag's `endDrag`, at 34.

*Gate (commit 33):* main entry 615.28 kB / 189.98 kB gz, 6518 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 34 — the ruler and the key leave the view (#17).** `TimelineRuler.jsx`: the hours, the now-pill, and which hour steps aside for it.
`TimelineKey.jsx`: the legend, the day's flags and the line of hints, with the fold Fit height shuts. The view still holds the ruler over
the grid's minute and asks the key its height, so both hand their elements back by a ref. A check that the ruler is "not inside the
grid" would have passed for ever once it had a file of its own; it reads where the ruler is mounted now.

*Gate (commit 34):* main entry 615.60 kB / 190.09 kB gz, 6518 tests, browser flows 16, lint ✖ 60 (0 errors), check:style OK.

**Commit 35 — the row's warning and the Unplaced row's height are hooks, and thirty more empty defaults go (#17).** `useDropHint`:
which row a drag is over, and what a release there would do. `useUnplacedRow`: that row's height on its way. Moved line for line,
their effects in the order they had. `TimelineView` also had 30 defaults of `= null` or `= false` on what is asked for before it is
used. Without them it is at 56, from 110, and no function of the Timeline is above 60.
- **Two lint warnings went with one of those defaults.** With `scrollDateRef = null` the check did not know it for a ref, and read
  `scrollDateRef.current = date` as changing a prop.
- A count that falls can also be the check giving up, so a fault was planted in each part. It is seen in the view, the block, its
  line and both hooks. It is not seen in `useBlockDrag`, and before this session it was not seen anywhere in the block.

*Gate (commit 35):* main entry 615.82 kB / 190.19 kB gz, 6518 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 36 — the lint cap goes from 60 to 58**, the count after the two `scrollDateRef` warnings left with that default.

*Gate (commit 36):* main entry 615.82 kB / 190.19 kB gz, 6518 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 37 — comments and test messages follow the parts (#17).** Five texts sent the reader to a file the code has left.
- **No test lost its subject.** Every search and slice the 32 test files make in source text was recorded on the code before the split
  and after it: nothing found before is missing now. All 115 "must not contain" checks read at least as much text as they did; the
  116th was commit 34's.
- **It is as fast.** 78 blocks, production build, the processor slowed six times: a full redraw takes 11.2 ms (11.0 before the split),
  the first draw 91.4 (92.6).

*Gate (commit 37):* main entry 615.82 kB / 190.19 kB gz, 6518 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 38 — lint and the tests stay in their own checkout.** The main folder holds every worktree under `.claude/worktrees`, and both
went through all of them: this session opened there, and its first lint ran for four minutes and took 3 GB. Measured in a copy with
one checkout inside another: 490 test files and 116 warnings, 244 and 58 with the two lines, and the same from inside a worktree.

*Gate (commit 38):* main entry 615.82 kB / 190.19 kB gz, 6519 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 39 — an hour's label stands on its line (#8; Patryk picked it from pictures).** It stood at half past, so a 13:30 booking began
right under "13:00", and at 20:10 the now-pill was left of "20:00". The Plan and the printed sheet already had each label on its line.
- **The day's first label starts at the ruler's edge**: centred on its line it would lose its left half.
- Which label steps aside for the now-pill is asked from the same answer that places it (`hourLabelSpot`).
- The reference pictures of session 5: with the hour labels taken out, all 135 stills and every state of the moving ones are the same (one frame of a status colour comes and goes with the number of workers, on the old code too).

*Gate (commit 39):* main entry 615.93 kB / 190.22 kB gz, 6521 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 40 — on a short screen, "Not on the grid" alone starts as one line (#9; Patryk picked it from pictures).** With two such
bookings the notice took 143px of 507, over the Unplaced rows that show the same two, each with its Assign. Now 37px, so five table
rows show whole and not two. A tap opens it, and it still gives the reason.
- Only with the Timeline up, below 640px tall, out of full screen and with nothing else to say (`stripTold`, App). The List has no Unplaced
  rows, so there it opens in full.
- **News told nowhere else opens it**, by "Collapse banners above" as always. What resolves never folds it, and one press makes it the
  person's (`told` and `place`, `NotificationStrip`).
- In the real app at 998×507: 37px on the Timeline, 143 on the List, 37 back on it, open and left open once tapped; 143 at 900px tall.
- `tests/strip-told.test.js` mounts the strip itself.

*Gate (commit 40):* main entry 616.24 kB / 190.36 kB gz, 6527 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 41 — Walk-in and Assign show every table at once on a short screen (#5; Patryk picked it from pictures).** At 998×507 on a busy
evening Walk-in showed no whole table of 13 and Assign five; now 13 in both, in Light and Dark, in their usual order.
- **The window is 950px wide there** (`useWideCard`: under 640px tall, at least 840 wide), so `TableGrid` stands in four columns. Wider alone
  was not enough: it showed 10 in Assign and none in Walk-in. So the walk-in's number stands beside the title and Selected beside
  Time and guests, and in Assign Swap busy stands beside Selected.
- The height is read once, as the window opens, or Android's keyboard could rearrange the walk-in under its Notes.
- **"busy", "cap 2" and "swap" are 12px, from 10, on every screen**; "selected" is 11, because at 12 it ran to the edge of its pill.
- With a swap picked, "Will reassign" takes its room and 10 of 13 show. That panel used to touch the group names under it: 8px now.
- A phone on its side (874×402) shows 7. A laptop and a phone held up keep the layout they had.
- The preferred-tables picker draws its own copy and keeps 10px: session 7's #10 names the pickers.
- Two notes' stories were cut to make room, no rule.

*Gate (commit 41):* main entry 616.98 kB / 190.61 kB gz, 6532 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 42 — this log is two files (#19).** It had grown to 3.2 MB in one, and a version's own entry sat at its far end. Phase 0 to
v18.20.0 is in `REFACTOR_LOG_ARCHIVE.md` now, closed; this file starts at v19.0.0 and is 0.27 MB. Each names the other.
- Moved by a script that worked on bytes: the two bodies put back together are the old file, all 3,179,810 of them. 163 entries went, 7 stayed.
- Nothing reads the log but people and Claude, and no test does. The places that sent a reader to an old version by the file's name
  say the archive now (`src/App.jsx`'s version list, `src/CLAUDE.md`, ROADMAP, SECURITY). The root `CLAUDE.md` says how to search both.

*Gate (commit 42):* main entry 616.98 kB / 190.61 kB gz, 6532 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 43 — the type scale is CSS variables (#10, a wip that commit 46 finishes).** `T` holds `var(--fs-*)`, so one class can raise the
sizes for a whole surface; the numbers are `T_PX` and `T_PX_LARGE`, for what measures text in JS (`stepPx`). The Timeline keeps sets of
its own. Nothing looks different: every Timeline picture is the same as before.

*Gate (commit 43):* main entry 617.28 kB / 190.76 kB gz, 6534 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 44 — the activity log reads on a phone.** Older than this version, found while every window was measured for #10. At 375px a
row's date, time and name left the words 36px, so a sentence stood eight lines tall with "Automatic" drawn over its end; at 320 it ran
off the screen. The words take a line of their own now where the columns leave them under 160px. On the tablet an entry looks as it did.

*Gate (commit 44):* main entry 617.28 kB / 190.76 kB gz, 6535 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 45 — an Undo is in the activity log.** Older than this version, found while making the research sheets (#20), which count Undo from
this log. An Undo takes its action's line out of the booking's history and puts its own in, and the log only asked whether the history had
grown longer:
- an undone edit or cancel was nowhere in it;
- an undone move or table change read "1 booking re-placed", Automatic, as if the app had done it;
- an undone delete copied the booking's whole history in again, every old line under the present time.

It asks line by line now (`newHistory`, `activity.js`). In the real app each of the four gives one line, in the Undo's own words, under the
person who pressed it. An undone Reshuffle still reads "N bookings re-placed", as the Reshuffle itself does.
- **`linesBeside` moved to `booking-logic.js`**, beside `histEntry`. Imported from `delete-undo.js`, it took 41 kB out of the startup file into
  a second one (the gate's build line showed it).

*Gate (commit 45):* main entry 617.06 kB / 190.73 kB gz, 6542 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 46 — Larger text reaches the whole app (#10; Patryk picked the size, the reach and the switch's place from pictures).** It
enlarged the Timeline alone, while a form's labels are 12px.
- **The four small steps go up two**, 10 · 11 · 12 · 14 to 12 · 13 · 14 · 16, as the Timeline's do. `title` and `display` stay: it is
  the small text somebody struggles with. One step was offered, and three, at which sentences in the form wrap.
- **It reaches the List, every window and popup, the notices, the messages, the opened Summary and an empty day.** Settings, the
  inbox, the lock screen and the sign-in keep their size, and so do the title bar (it would wrap), the Plan's drawing and print.
- **How**: a surface stands inside `LargerText`, a box with no layout of its own whose class raises the variables. `Overlay` and
  `PopupShell` put themselves in one, so a new window needs nothing.
- **A width that was measured in a font has a second number** (`useLargeText`): the List's columns and size ring, Find, the waitlist's
  buttons, Discard, the notes list, the activity log's dates, the table buttons.
- **All 13 tables still show in Walk-in and Assign on the tablet**, with 7 to 18px to spare in both fonts. A table button is 72px wide for
  "selected", and the taller words took their room from the space round them.
- **What it costs in height at 998×507**, below the fold: new booking 654 → 679px, edit 724 → 749, Find 690 → 728, the List 1464 → 1503.
- **No name is cut in Find or on the Plan's table card, at the normal size too (Patryk).** Book again (v18.19.0) had taken its room out of
  Find's names, so from January, when last year's dates carry their year, nearly every one ended in "…". Its window is 950px wide, from
  720; on a phone the name takes a line of its own; a very long one wraps, and Book again keeps its height beside it.
- **The switch stands beside Dark mode**, out of the Timeline's group. The user manual has it at the old place.
- Looked at as pictures, and by a script that reports text that is cut, leaves its button, covers other text or steps out of its column:
  up to 49 windows on five screens from 320px to a laptop, on the tablet also in Dark and in its own font. With the switch off every
  Timeline picture is the same, and so is every window but Find, the Plan's card and commit 44's log.

*Gate (commit 46):* main entry 617.49 kB / 190.89 kB gz, 6550 tests, browser flows 16, rules 376, lint ✖ 58 (0 errors), check:style OK.

**The review of the whole branch (session 8).** `/code-review high` over the 46 commits, then every finding reproduced on the test rig before
anything was changed. It left the edit merge, Undo, the webhook and the wide windows as they are; the Timeline's split was compared line by
line with the old file and is a move. What it found is commits 47 on, data first, older faults in the touched code included.

**Commit 47 — a change sent late does not move a party that has sat down.** What is kept of an unsent change is every row the write changed,
the parties the Optimiser moved along with it included. Sent by a page that opened later, such a move went in whenever the other device had
not touched that party's TABLES. Reproduced: offline, Ana goes from 2 to 4 guests and takes table 3, and Ben goes from 3 to 7; Ben is then
seated at 3 on another tablet; the change is sent, and Ben is on 7 in the app and Ana on 3, with no clash shown.
- A row with no line of its own in the history is nobody's change (`chosenAnew`, `lib/outbox.js`). Its seat goes in only while the date,
  time, size, status, length and wishes it was chosen for are as they were. Otherwise it stays where the other device has it, and if two
  parties then share a table, the reconciliation says so and moves the one that has not sat down.
- And if such a party was deleted elsewhere, the strip no longer says "The change to Ben was not saved": nobody had changed Ben.

*Gate (commit 47):* main entry 617.76 kB / 190.98 kB gz, 6557 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 48 — midnight on a night that closes after it.** App read the date fresh and the minutes from a clock that ticks every 15 seconds. A
draw in the first seconds after midnight (another device's change is enough) had today's date with 23:59. With a close at 24:00 that costs
nothing. With one at 01:00, as a New Year's Eve special day has, yesterday's service looked over: every party still seated was completed at
00:00:01 (reproduced; older than this version), and the view went on to tomorrow and back at the next tick (this version's, #3).
- **The date and the minutes are one reading now**, from one instant (`useNowMins` hands out both), and everything that puts a booking's
  date beside the minutes takes both from it: the two auto-effects, the view's day, live lengths, late, freeing, the waitlist's matching.

*Gate (commit 48):* main entry 617.84 kB / 191.03 kB gz, 6559 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 49 — quick taps on a slow line all count.** Every list and every setting is one node with a number (`writeWithRev`), and since #1 a
write of it waits for the one before. All of those waiting were sent, one by one, and each went back over the screen as it left, because the
SDK tells the page about a write at the send. Reproduced on a line with 150ms each way: six quick taps on a stepper from 10 ended at 13, one
of them refused; three parties added to the waitlist offline showed as 3, 2 and 3 while they were sent.
- **Only the newest waits now.** Each value is the whole node, made on the one before it, so the last one says all of them. Six taps are
  two writes, and each tap still has its own line in the activity log, once it is stored.
- **After a refusal the number goes back to the last one heard.** Found by this commit's own test: where another device's write had taken the
  very number ours asked for, the waiting change's number stayed one ahead, and the next change was refused as well.

*Gate (commit 49):* main entry 618.15 kB / 191.16 kB gz, 6563 tests, browser flows 16, lint ✖ 58 (0 errors), check:style OK.

**Commit 50 — a change lost at Log out is lost.** Log out with something not sent asks first, takes it off the device and says so (#1). The
SDK still held it in the page's memory and sent it when the connection came back, as whoever was signed in by then. In the browser: a
booking made offline, Log out, and somebody else in before the database answered again. It was stored, and the activity log had it as theirs.
- **After such a log out the page sends nothing more** (`lib/leave.js`), and the next sign-in opens a fresh one, with the sign-in kept.
- Logged out offline with nobody in before the connection is back, it was refused already, and still is. A PIN device has no Log out.

*Gate (commit 50):* main entry 618.22 kB / 191.20 kB gz, 6563 tests, browser flows 17, lint ✖ 58 (0 errors), check:style OK.

**Commit 51 — one refusal does not take another's words away.** The strip's red line is one string, and since commit 5 a late save adds to it.
Nine other places put theirs over it: a waitlist change that could not be saved, then a voucher's, and only the voucher's was on screen to be
made again. The setter every saving hook is handed adds now, each sentence once, and Dismiss clears them all.

*Gate (commit 51):* main entry 618.32 kB / 191.19 kB gz, 6564 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 52 — what cannot be kept is counted while it waits, too.** A change this device cannot put away (Delete customer, one a manager
approved, any change on a device whose storage is full) makes the browser ask before the page goes, and Log out as well. It counted only
while it was on its way. Held after a sleep until the data is fresh, refused and waiting to be made again, or in the "Couldn't save" card, it
counted as nothing, and closing the app lost it without a word. It counts now from the tap until it is sent, given up or refused for good.

*Gate (commit 52):* main entry 618.45 kB / 191.22 kB gz, 6565 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 53 — two windows on one device: "Connected again" is said in both.** Offline, a window counts what waits on the whole device, the
other window's changes too. When the other had sent its own, this one took it off the list and went on waiting for it, so "Connected again.
1 change sent." never came here, then or after any later cut, until the page was opened again.

*Gate (commit 53):* main entry 618.53 kB / 191.24 kB gz, 6566 tests, browser flows 17, lint ✖ 58 (0 errors), check:style OK.

**Commit 54 — a device that logs out is off the devices list at once.** Older than this version. The row that says a device is connected is
taken away by that device, or by the server when the connection drops. Log out did neither: the row was removed after the sign-in had gone,
the rules take nothing from nobody, and the connection stayed up for the login screen. So a tablet somebody had just signed out of stood as
connected for 150 seconds more, which is what one reads before locking a tablet from another room.
- **The connection is dropped before the sign-in goes** (`logOut`, `lib/leave.js`), and opened again behind the login screen. A person taken
  off a PIN device goes the same way.

*Gate (commit 54):* main entry 618.67 kB / 191.36 kB gz, 6566 tests, browser flows 18, lint ✖ 58 (0 errors), check:style OK.

**Commit 55 — "Working offline" starts open however many changes wait.** The strip opens by itself while it holds no more lines than the
setting allows (2, unless it has been changed), and it took a section's count for its lines. So with a third change waiting, one sentence
about three changes started folded, as did "Couldn't save". A section says how many lines it is where that is not its count.

*Gate (commit 55):* main entry 618.75 kB / 191.38 kB gz, 6569 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 56 — what an earlier page left waits for the module switches too.** A page sends it once every list it touches has been read, and it
asks for the chats only where the restaurant has WhatsApp. That is in `settings/admin`, and until it has been read the answer is no. Read
last, a booking made from a chat's request would have been sent with its chat never marked as answered. It waits for that node now.

*Gate (commit 56):* main entry 618.79 kB / 191.38 kB gz, 6570 tests, browser flows 18, lint ✖ 58 (0 errors), check:style OK.

**Commit 57 — the time now is whole just after opening.** Older than this version. The now-pill stands on its minute, and the ruler cut what
stood past its edge: at 13:02 half of "13:02" was missing, and again in the last minutes of the grid, at 22:58. It stops at either end with
all of it showing (`nowPillSpot`, beside `hourLabelSpot`), and the hour label under it steps aside as before. The line itself stays on the
minute. Measured in the browser at 13:02, 13:20, 17:03 and 22:58, with Larger text and without: whole, and touching no label.

*Gate (commit 57):* main entry 618.96 kB / 191.46 kB gz, 6572 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 58 — the browser flows run beside an open `npm run dev`.** They were written to, on a port of their own, and Vite 8.4 refused: it
lets one dev server run on a cache, and both used the folder's. Theirs is `node_modules/.vite-e2e` now. `--bypass-lock`, which Vite's own
message names, would have had two servers rewriting the same prepared packages. Tried with `npm run dev` open: refused before, 18 flows passed after.

*Gate (commit 58):* main entry 618.96 kB / 191.46 kB gz, 6572 tests, browser flows 18, lint ✖ 58 (0 errors), check:style OK.

**Commit 59 — a waiting change is not left on the screen alone.** Found while measuring commit 49 again: two devices make the very same change,
the other's lands first, and one more is waiting here. Ours is refused and the waiting one with it, but the SDK had nothing to draw back, since
what is stored is what it had sent. A stepper showed 12 with 11 stored. The waiting change was made on just what is stored, so it goes in now,
with the next number. Any other refusal takes it down as before, and what is stored is on the screen again.

*Gate (commit 59):* main entry 619.19 kB / 191.55 kB gz, 6573 tests, browser flows 18, lint ✖ 58 (0 errors), check:style OK.

**Commit 60 — the clock is read the moment the app wakes.** Older than this version, found while checking commit 48 against v19.2.0's own code.
A device's sleep stops the 15-second tick too, so for up to 15s after waking it goes on with the minutes it slept at.
- **What commit 48 had stopped was wider than midnight.** With those minutes beside the new day's date, a device asleep since after closing
  and woken in the next day's service, its data back before its tick, completed everybody at the tables (530 minutes for a party seated at
  13:10); asleep since 21:30, it stretched their stays to that hour (500). On a night that closes at 01:00 nobody has to touch anything:
  whichever device ticks first lengthens a party past its time, and that write reached the others before their own tick. All reproduced on
  v19.2.0's hooks, and none of it here. Two tests hold it.
- **What was left:** a party seated in those seconds was stored at the time the tablet went dark (due 13:30, seated 13:50, stored 13:05).
  `useNowMins` reads the clock on `focus`, `pageshow` and `visibilitychange` as well.
- How often it came up in the restaurant is not known: after a real wake the tick or the data may be first. The activity log would show
  "status → completed (auto, after closing)" at a time when service was on.

*Gate (commit 60):* main entry 619.45 kB / 191.61 kB gz, 6576 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 61 — midnight does not call the new day's reminders.** The same cause, older than this version: in the first seconds after midnight the
strip asked about the new day at 23:59, so every reminder of that day was due until the next tick, and a Done pressed then would have
silenced the evening's. `useReminders` takes `today` with `nowMins`.

*Gate (commit 61):* main entry 619.47 kB / 191.61 kB gz, 6577 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 62 — a tap after a sleep goes out when the connection outlived it.** Older than this version (v16.0.0), found while trying commit 60 in
a browser. After a gap of 90 seconds the app holds every write until the SDK says "connected" afresh, because a real sleep cuts the
connection. One that survived says nothing: a party seated right after the wake stood as "Not sent yet" under a green dot until another
device happened to write. A whole beat (10s) after the wake with no word, the connection is dropped and made again (`wakeConnection`), which
is that word. Measured in Chromium, a seat after 45 minutes: not sent in 20s before, there after 18s now, at the time it was pressed.

*Gate (commit 62):* main entry 619.55 kB / 191.64 kB gz, 6578 tests, browser flows 18, rules 376, lint ✖ 58 (0 errors), check:style OK.

**v19.2.1 merged in (25 December).** The clock (commits 48 and 60) went to the restaurant ahead of this version, on Patryk's word, and brought
a repair this branch did not have: the bookings arrive before the opening hours, so an app opened after 22:00 on a night that closes later
completed everybody at the tables. The two automatic writes ask `hoursRead()` now. The clock's code is the same on both sides, and its comments
name v19.2.1. New here: a test that runs the hook with the hours arriving late, and a rig that counts the hours as read. A browser flow for it
came with the merge and went in the next commit: with the repair taken out it still passed in two runs of five, because in a real browser the
two race.

*Gate (merge):* main entry 619.62 kB / 191.71 kB gz, 6585 tests, browser flows 18, rules 376, lint ✖ 58 (0 errors), check:style OK.

**The review of commits 47 to 62 (session 9).** `/code-review high` over what session 8 and its check had changed, read twice. Each finding was
reproduced before anything was changed. The Timeline, the clock, the late change and the wake came out clean.

**Commit 63 — a save that cannot be made does not stop the ones after it.** Commit 49's fault. The SDK throws at once at a name it has no
place for, before anything is sent, and the write that never left stayed "on its way": every later save of that setting threw as well, until
the page was reloaded, with the new values on the screen and none stored. Reached by calling a table "1.5" (commit 64). It is taken out
again now, and its number given back. On the bench: three changes of the kitchen limit after such a rename, none stored before, all now.

*Gate (commit 63):* main entry 619.68 kB / 191.72 kB gz, 6587 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 64 — a table cannot be given a name the database will not take.** Older than this version. The name box refused only `|`, and a name is
a key in the stored floor plan, where Firebase takes no `.` `#` `$` `/` `[` or `]`. "1.5" was on this device's screen at once and nowhere
else, and gone with a reload. The box says which character it is, in the words it had for `|` (`barredInTableId`, `constants.js`). A test
saves a table with each character of a keyboard in its name on the real SDK, and the two agree on every one.

*Gate (commit 64):* main entry 619.64 kB / 191.69 kB gz, 6588 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 65 — nobody is asked to redo a change that is stored.** Older than this version. Two devices make the very same change at once and
the second is refused for its number, though what is stored is what it asked for. It said "Couldn't save … please redo the change", and a
reminder switched on again is off. The SDK draws nothing back then, which is how commit 59 already knew it for the waiting change: such a
refusal counts as stored now, with its line in the activity log. The same goes for a change of our own whose answer was lost on the way.

*Gate (commit 65):* main entry 619.63 kB / 191.68 kB gz, 6589 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 66 — a change given up is not sent by another window, nor after a PIN device changes hands.** The rest of commit 50. Log out made the
window it was pressed in send nothing more. The app's other window on the device kept the change in its own memory: in the browser, a
booking made there offline, Log out here, and somebody else in before the connection was back, was stored, and logged as theirs. A PIN
device has the same two doors without a Log out: Remove me, and an email sign-in on the lock screen, which needs no database connection.
- **Every page asks at each change of person** (`startsAfresh`, `lib/leave.js`): does it still see something through that the one before made,
  with the connection down? Then it starts again for the next one. What was not given up is on the device, for the one who made it.

*Gate (commit 66):* main entry 619.93 kB / 191.80 kB gz, 6593 tests, lint ✖ 58 (0 errors), check:style OK. Browser flows 19.

**Commit 67 — leaving PIN login in Settings loses nobody's change unsaid.** This version's own (#1). Taking a person off a PIN device deletes
what they have not sent, since only they could send it, and Remove me says so. Settings' Remove and turning PIN login off did the same and
said nothing, and they did it to the person signed in as well, who stays signed in: a booking "saved on this device" was off it, and gone if
the app closed before the connection was back. Theirs stays now, and both warnings name whose changes will be lost, in Remove me's words.

*Gate (commit 67):* main entry 620.03 kB / 191.82 kB gz, 6595 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 68 — "Connected again" in both windows, also when they look at the same moment.** The rest of commit 53. A window looks every quarter of
a minute for what a closed one left, and reads the device's list afresh. Done between the other window taking its change off and the browser
saying so, it no longer knew the change by the time it heard, and went on waiting for it.

*Gate (commit 68):* main entry 620.08 kB / 191.83 kB gz, 6596 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 69 — Undo takes the date with the minutes.** What v19.2.1 had left to this version, with the reminders of commit 61. Undo read the date
itself. In the first seconds after midnight on a night that closes later, a seated party's length read as changed by somebody else, and
Undo said "Changed again since then, can't undo". `planUndo` is handed both, from one reading.

*Gate (commit 69):* main entry 620.09 kB / 191.83 kB gz, 6597 tests, lint ✖ 58 (0 errors), check:style OK.

#### On the devices (session 9)

**Commit 70 — a swap sent late takes no table from a party that has sat down since.** The rest of #47, found on the tablet. With no
connection, Nico was given Olga's table by a swap, and Olga was seated at it on another device. A change the open app sends late is decided
again on the newest data, and the swap still released the table it had been pressed for: Olga was seated at no table, "Not on the grid".
Only an app closed and reopened held her there, and that not after a drop's swap, whose other party has a history line.
- **A party seated, completed or cancelled since gives up nothing** (`givesTables`): in `releaseSwapped`, which every swap and displacement
  takes, in a drop's straight swap, and in `applyKept` for the other party of one. Two then share a table, which the strip says.

*Gate (commit 70):* main entry 620.20 kB / 191.95 kB gz, 6606 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 71 — a table block ends where the Timeline ends.** Found on the tablet; it was there since the ruler became a strip of its own.
A block stored past the grid's end (closing time plus an hour, or the day's last booking), "until 23:59" on a day that closes at 22:00, was
drawn past it and made the grid scroll further than its ruler: 208px on the tablet with a block three hours over. At the far right the hour
labels and the time now then stood over other hours. The bar is cut to the grid now (`barSpan`), as the waitlist's preview and the printed
sheet already were.

*Gate (commit 71):* main entry 620.34 kB / 191.98 kB gz, 6609 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 72 — the reminder window says why it did not save.** Found on the tablet, and this version's own (#1): opened with no connection,
Save has kept the window and its text since then, and the reason stood in the red strip behind the window. It is in the window now, over the
buttons, in the booking form's words (`NOT_LOADED_REMINDERS`); Save can be pressed again, and the next change to the reminder takes it away.

*Gate (commit 72):* main entry 620.50 kB / 192.03 kB gz, 6610 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 73 — the review of commits 63 to 72.** `/code-review medium`, read twice: eight points, all fixed here, each with its test but the leaver's.
- **A late move does not take a party from where it has sat down since.** Commit 70 held the other party of a swap; the party moved itself was
  still put on the new table, or the new hour. It is refused and the strip says so (`movedRefusal`), unless the seating was this device's own, a tap
  after the move. From a closed app the rest of the change goes in and the seat stays (`applyKept`), "Reshuffle and unlock" included.
- **The history does not call it a swap** where the other party stayed.
- **An Undo that waited** compares lengths by the clock as it is then (`clock`, `planUndo`), so a stay that grew is not somebody's change.
- **Somebody removed in People** takes what they had not sent off a PIN device with them, and the strip says whose is lost (`lostText`).
- **A page that starts again in the middle of an unlock** says so on the lock screen (`afreshText`, commit 66's own).
- The reminder window's "not loaded yet" goes when they have loaded; a table block's shortest bar ends on the grid too.

*Gate (commit 73):* main entry 622.01 kB / 192.59 kB gz, 6618 tests, lint ✖ 58 (0 errors), check:style OK.

#### On Patryk's own iPhone (session 9)

**Commit 74 — Walk-in and Assign show their tables on his phone, and after a turn.** This version's own (#5). His screenshot of Walk-in on the
phone's side, in Chrome, had the narrow window and no table in view, where the installed app shows nine.
- **The wide window starts at 780px, from 840.** Chrome's own bars leave the page 826 of that phone's 956. 780 is what three columns need beside
  an island. On his page of 826×378 nine tables can be read now, with 9 to 11px of their lower edge under the buttons.
- **A phone or the tablet turned on its side with the window open** kept the narrow one: 0 of 13 at 998×507, where one opened there shows 13.
  The height is read again when the width changes (`useWideCard`), and a keyboard never changes the width.
- **At Larger text a phone on its side stands in three columns**, not in four too narrow for a group of three tables. Whole at 874×402: 9 in
  both windows, from 8 in Walk-in and 2 in Assign. The tablet keeps its four and all 13.
- Find a booking keeps 840, as a number of its own (`ONE_LINE_MIN`). `tests/use-wide-card.test.js` runs the hook.
- On the iPhone 18 Pro (installed app): opened upright and turned, nine whole tables beside the island; turned back, the phone's own window.

*Gate (commit 74):* main entry 622.10 kB / 192.65 kB gz, 6621 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 75 — the label over the field being typed in is whole on a phone.** Older (v19.1.0), and on his other screenshot: with the keyboard up,
"Customer name" had lost the top of its letters. Where the keyboard shortens the page (Android, and Chrome on an iPhone) the app brings the
field being typed in to 8px under the top of the part that scrolls. On a phone that part starts behind the strip over the window's top edge
(`.mgt-sheet-edge`, 12px) once the title has folded. The label goes 4px under the strip now (`fieldToTop`): from 9 to 16px at 440×418.

*Gate (commit 75):* main entry 622.10 kB / 192.65 kB gz, 6621 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 76 — the lock screen says a restart once.** From the review of commits 73 to 75. "The app had to start again. Please unlock once more."
(commit 73) stood on every lock screen for a minute, so also on an ordinary lock soon after the unlock. It goes with the screen that said it
(`afreshSaid`).

*Gate (commit 76):* main entry 622.17 kB / 192.67 kB gz, 6622 tests, lint ✖ 58 (0 errors), check:style OK.

#### After the pull request opened (session 9)

**Commit 77 — several changes to one party made offline all go in.** Older than this version, and in the way of what #1 promises. Found while
measuring commit 79. With no connection a note was put on a party and the party seated, and another device added a deposit to it. Back online
neither went in: "Couldn't save 2 … have been undone", in a real browser on the emulator. One change alone was merged as it should be.
- Each change stands on the one before, so the server refuses them all, one answer at a time. The first was tried again as soon as its own answer
  came, on a list that still held the others: on a row only this device had. So was each one after it, three times over, and then all were parked.
- **A refused change waits until everything sent has its answer** (`unansweredRef`, `mustWait`), and the queue goes in the order the changes were
  made (`MADE`), one held after a sleep behind one sent before it. The gate stays shut meanwhile, so a tap in between is held behind them too.
- The tests' own server gave all its answers in one instant, which hid this. It says one thing at a time now (`gap`), and the new tests fail
  without the fix. In the browser: note, seat and deposit all stored, nothing left on the device, no card.

*Gate (commit 77):* main entry 622.53 kB / 192.82 kB gz, 6625 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 78 — two more tests of commit 77.** A tap made while a refused change waits goes in after it, and nobody waits for a write over an
approver's connection. Each fails with its half of commit 77 taken out. 6627 tests.

**Commit 79 — a late drag moves nobody for nothing, and takes nobody off a table.** Three faults session 7 found in commits 70 and 73, each after a
drag made with no connection while another device did something with the same parties (Ana at 3, Ben at 4). Both ways to the server now end the
same, the app left open and the app closed in between: `tests/late-moves.test.js` runs 26 cases both ways, and 14 of its 28 tests failed.
- **Ana swapped with Ben, and Ben moved to 9 there:** an open app pulled him back to 3 and unlocked him. `planDrop`'s swap asks whether he still has
  the tables he had at the press, and `releaseSwapped`, for every other swap, whether he holds any of those being taken. The history and the pill then
  say a move and not a swap (`landedSentence`).
- **Ana moved to 5, and given 9 and seated there:** an open app took her off it. Any place but the one at the press counted as this device's own
  doing; now only the place the move itself gives her does (`movedRefusal` takes the move). With two moves made here it could also happen at 3.
- **Ana swapped with Ben, the app closed, and Ana seated at 3 there:** Ben went to 3 as well. Whoever was moved along with a booking was moved for
  it, so where its own place stays theirs, so do theirs (`held`, `applyKept`): a swap, the Optimiser's own moves, and a delete that does not go in.
- **And a fourth, by the rule of 24 December** (where both changed one thing theirs stays, and it is said): Ana dragged here and placed by hand, or
  given another hour, there. The open app put hers over it without a word; it is refused and said now, as after closing. A table the Optimiser
  chose there is nobody's decision, as in the form, so the drag stands.

*Gate (commit 79):* main entry 623.18 kB / 193.04 kB gz, 6662 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 80 — so does a late save of the form.** The same fault by another door, found while testing commit 79. In the booking form, with no connection,
Ana was given table 5 by hand, or Ben's by Swap busy, or another hour, and she was seated at 3 on another device meanwhile. An app left open took her
off the table she was sitting at; with the Swap Ben was left with no table at all; and a party at its table got an hour yet to come. Nothing was said.
Only the date was held back. The day, the hour and the tables of a party that has sat down or left since are all theirs now (`attemptOn`, `mergeOnto`'s
`held`), what else was changed is saved, and the strip names what was not. An app closed in between did this already. Six more cases both ways, four
of which failed.

*Gate (commit 80):* main entry 623.13 kB / 193.02 kB gz, 6668 tests, lint ✖ 58 (0 errors), check:style OK.

**Commit 81 — a browser flow for commit 77.** Two changes to one party made offline and one on another device meanwhile, through the real form, the
real card and a real socket, which is where the fault showed. It fails on the old code. Also tried in the browser with real drags, on two devices:
the three cases of commit 79, the last with the app closed in between, and the new hour of commit 80. The parties stand where they should, and the
strip says "The move of Ariadna Puig, 18:00 was not saved: it has been seated since." and "…: tables stayed 3, because ben changed them too. Your 4
was not saved."

*After commit 81:* browser flows 20, rules 376.

**Commit 82 — /code-review of commits 77 to 81: an Assign on the table a party has already.** It only pins her there, so it changes no table, and
`movedRefusal`, which asked what the move changes, let it through: Ana, moved to 9 and seated there on another device, was put back at 3 without a
word. It asks now where the move would put her on the newest list. A closed app kept her at 9 and said nothing; it says so too. Four more cases
both ways, two of which failed.

*Gate (commit 82):* main entry 623.41 kB / 193.09 kB gz, 6673 tests, lint ✖ 58 (0 errors), check:style OK. Browser flows 20, rules 376.


## v19.3.1 — A tap made offline takes nothing from what another device did

**Date:** 2026-12-26 · **Branch:** `fix/v19.3.1-late-taps`, cut from v19.3.0 · **Behavioural change:** yes, in the cases below only.
**No** `SCHEMA` raise, rules change or persisted node. A device still on v19.3.0 goes on doing as before, for itself alone, until it is reloaded.

Session 7 of v19.3.0 found these after PR #193 was opened, and it was merged with them: every button that changes one party, pressed with no
connection, against everything another device may do to that party meanwhile. 150 cases, and in 28 the app that had stayed open put its own
over the other device's without a word. An app closed and opened again was right in all of them. v19.2.1 did the same, so none of it is new.
The rule is Patryk's of 24 December: where both devices changed one thing, theirs stays, and the strip says so.

**Commit 1 — a status tapped late.** Cancel, No show, Seated, Completed and Confirmed asked only whether the booking was still there. A party
cancelled here, and seated on another device meanwhile, was cancelled on every device while it sat at its table, which then looked free.
- `statusRefusal` (`lib/outbox.js`): refused where the status is neither the one the tap was made on nor the one it sets. What this device
  had tapped before stands in the list the tap was made on, so a seat and then a completion both go in. The sentence is the closed app's own
  ("Ana, 20:00: status stayed Seated, because Ben changed it too. Your Cancelled was not saved.").
- A voucher settled with a completion that does not go in stayed settled until commit 9.
- "Complete them & seat" was not tried before. It leaves a party alone that is no longer seated, and has a test.
- `tests/late-taps.test.js` is the 150 cases, both ways to the server, and stays in the suite: a new button that changes one party joins it.

**Commit 2 — the order in which the tests' database says things.** After a simulated sleep `tests/memory-server.js` could hand over a newer
message before an older one, which no connection does. One random mix in 6,000 ended with an old list on the screen because of it, on the code
as it was too. `tests/memory-cases.js` gains what the next commit stands on, held on Firebase's emulator as well: a read of a path nobody
watches is answered after everything the server had for this device's listeners, on a new connection and on an open one.

**Commit 3 — a booking deleted late.** The rules can compare nothing on a delete, so the server takes any. A party deleted with no connection,
and seated, moved, completed or given a deposit on another device meanwhile, was gone from every device, and nothing was said.
- **A person's delete asks the server first** (`askServer`, `usePersistence.js`). It leaves the screen at the tap and waits in the app's own
  queue until the server has answered a read. The SDK's queue would send it on the new connection before anything could be asked. The read is of
  a path nobody watches, because a watched one is answered from the device's own memory, online too. By that answer everything the server had for
  this device has been heard: held in `tests/memory-cases.js` on the emulator, and measured on DEV's own server, 25 times of 25 on a new
  connection and 25 of 25 on an open one, with 40 bookings changed each time.
- Then the delete is asked for on the list as it is (`deleteRefusal`, `lib/outbox.js`). A booking changed since stays, in the closed app's words:
  "Ana, 20:00 was not deleted: the booking was changed on another device since."
- What is tapped while it waits goes behind it in the order made, is on the screen, and counts as gone out. A write of the app's own is dropped,
  and made again by its effect. A snapshot in between no longer puts what is queued back as it was (`withQueued`), after a refused write either.
- **What it costs**: one more round trip for every delete, with the booking off the screen from the tap. On DEV's own server, from the app on a
  Mac: off the screen after 38 ms, and sent after 116.
- **What is left**: a change that reaches the server while the delete itself is on its way, or a connection that breaks in that tenth of a second
  (the SDK sends it again by itself). Closing it takes a rule for deletes, which has to be published by hand.
- A voucher given back with a delete that does not go in stayed given back until commit 9.
- A row the app has just made lacks a stored one's defaults, so both are read (`sanitize`) before they are compared: a walk-in added and
  deleted behind another delete had stayed.
- Checked by random mixes of taps, lost wifi, sleep and another device's changes. Of 3,000, the code before sent 219 deletes over a change
  that was already on the server. This one sent none in 9,000, nothing was left waiting, and the screen was what the server had.

**Commit 4 — a party that was already seated when she was moved here.** `movedRefusal` asked nothing of one, so a table given on this device
went over the table somebody had moved her to by hand on another. It asks the same of her now, and that she still sits is no news. With this
all 150 cases end the same in an open app and a closed one.

**Commit 5 — the Undo of a change that did not go in.** A delete made with no connection puts up "Booking deleted · Undo" at the tap. With the
wifi back within its ten seconds, the strip said that the booking was not deleted, beside a pill saying that it was. The pill now leaves with
the refusal (`withdrawUndo`, from the report's `onDiscarded`), for a delete, a cancel and an edit, and never one that has replaced it. A move
had no such pill: its Undo comes with the landing. The 45 recorded saves of `tests/save-path.test.js` name the new key, and nothing else in
them moved.

**Commit 6 — in a real browser, and in any order.** `tests/e2e/late-taps.spec.js`: two tablets signed in to one restaurant on Firebase's
emulators, one with its connection cut. "No show" and Delete pressed on that one, and the party seated on the other, end with her at her table
on both and the strip saying why. The same two flows fail on v19.3.0. A third deletes a party nobody has touched, with a tap made after it.
- `tests/queue-mixes.test.js`: 150 random mixes in every run of `npm test`, 12,000 for this version. They found the stand-in's flaw (commit 2)
  and the moment that commit 3 names as left, and nothing wrong in the queue.
- A press in the browser flows waits until the block stands still with nothing over it. The Undo pill of the save before lay over it in one run
  in five, and the test's finger pressed Undo; at first that was taken for the "Working offline" notice moving the rows.
- Not explained: in the very first run the emulator answered its first request with 404, and that flow failed. Not seen again in eight starts
  asked at once, nor in the seven runs after it.

**Commit 9 — the voucher follows the booking** (/code-review). The voucher's money moved as the booking change was sent off, and since commits 1
and 3 that change can be refused later. A party completed with 20 € off a voucher, and cancelled on another device meanwhile, stayed cancelled
with the voucher 20 € short, and nothing on screen could give it back.
- **A charge still goes with the tap**, or a completed visit reads "Voucher not recorded" until it lands. Where the completion does not go in, the
  money is put back and the strip says so ("20 € was put back on voucher ABCD-2345, because the booking was not completed.").
- **A voucher given back waits for the landing**, as its comment had said all along, and stays spent where the visit stays completed.
- The question is `moneyAfter` (`lib/voucher-settle.js`), asked by a status tap, Cancel, Delete and the form (`withMoney`). It is kept with the
  change on the device, so an app closed in between ends the same. `tests/late-money.test.js` runs App's own functions on the real hooks, both ways.

**Commit 10 — a guest's request to cancel** (/code-review). It was marked as handled at the tap, whatever became of the cancel, so a party that
stayed seated left a request nobody would look at again. It is marked once the booking is cancelled, by a later page too (`followBooking`).

**Commit 11 — a table the Optimiser gave is nobody's work** (/code-review). A delete was refused because another device had added a party and the
Optimiser there moved the deleted one along: 41 of 354 generated days. `asItWas` counts a table only where somebody chose it, on either row, or
where the party sits, for an open app and a closed one.

*Gate (2026-12-26, on `12baf3e5`): build, main entry 626.49 kB / 194.10 kB gz (v19.3.0: 623.41 / 193.09) · 7,020 tests (6,673) · lint 0 errors,
58 warnings · 0 style breaches. Rules suite 377 (376). Browser flows 23 (20), all of them 6 times over; 12,000 random mixes. The lines that
decide something were broken on purpose in a copy, and a test went red each time. Not tried on the restaurant's devices.*

## v19.3.2 — Keyboard reach, one press everywhere, and a Summary that says how to close

**Date:** 2026-12-28 · **Branch:** `feat/v19.3.2-keyboard-press-summary`, cut from v19.3.1 · **Behavioural change:** yes, listed per commit.
**No** `SCHEMA` raise, rules change or persisted node.

**Commit 1 — the split menu's Back.** Under "Which view goes alongside?" Back was as wide as its own word, under two buttons that share the
card's width. It takes that whole width now, its chevron and word centred (Patryk). Nothing else in the menu moves.

**Commit 2 — the Summary makes room for Today as Today arrives.** The pill slid in at its full width, so the strip beside it moved 72px in one
frame, and today's live numbers went in the same frame. Today and the waitlist pill stand in a `RowSlot` each, on `--t-shift`; the numbers fade.
Measured at 998 × 507: 373 → 445 in 14 drawn steps, and back. On the way out the numbers are out of the flow, or the strip would keep their
width while Today needs it and drop to a line of its own until the fade ended; where the strip has its own line (a phone) they go at once.

**Commit 3 — the Summary says how to close it.** A bare chevron was the only sign that an open Summary closes, and only the headline and the
chevron took the press: the live numbers between them tinted and did nothing.
- One button, "Details", which reads "Hide" and is lit while the Summary is open. Both words share a cell, so it never changes width or place.
- The whole strip is the toggle, with ONE handler; the button's press reaches it by bubbling. One tab stop where there were two.
- On a phone the live numbers take a line of their own, so the button stays beside the headline.
- `tests/time-zones.test.js` pinned the words around Today that commit 2 changed, and was red in that commit; put right here.

**Commit 4 — one press everywhere.** About 290 buttons only dipped and about 85 dipped and darkened (counted from their tags), so Reshuffle and
Follow answered one finger two ways on one toolbar. Under a wide row hover and press were one colour, so a mouse click showed nothing.
- Every button dips to 96% and darkens to 86%; so does a link drawn as one, which only darkened. Seven inline transitions gained `filter`.
- A row's own press mixes its hover fill with `--press-ink` (15% slate in Light, 4% white in Dark), sinks 1.5px and flattens its shadow
  (`--row-lift`). A mix, so the notices keep their severity colour. Pressing a control inside a row leaves the row as it was.
- A Timeline block darkens as a whole, on a mouse too, but not while its Assign handle is pressed (its icon answers) and not while dragged.
- Measured with a real mouse press in Chromium on the app's stylesheet, both themes: eleven presses, each as above.

**Commit 5 — the app without a mouse** (Patryk's picks on the mockup page). Every key is a row of `lib/shortcuts.js`, on the Shortcuts tab and in
its button's hover description.
- **⇧+ / ⇧− / ⇧0 are the Timeline's rows**: taller, shorter, fit. App width moved from ⇧+ / ⇧− to > and <. ⇧0 is matched by the physical key, because
  it types "=" on a Spanish or German keyboard, which is the key for taller rows.
- **A booking selected on the Timeline answers the List card's letters** (`selected` layer), found with ↑ / ↓ by row and time; Esc lets go. Only while
  its ring shows. The ring had never been seen on a block: the button that has the focus is clipped by the block's own box. It goes round the block now.
- **New**: Q status card (all three views), K block a table, V split or close it, ⇧V swap, G waitlist, J notices, H this day's hours, ⇧P print, U undo while
  its message shows, `,` and `.` the Plan's time, ↑ / ↓ the Plan's tables in number order.
- `lib/view-keys.js` + `useViewKeys`: a view hands over what only it can do for a key. The table stays pure and gets it as `env.viewDo`.
- A status card, a table's popover and the split menu keep the arrows and Tab inside (`PopupShell`), and no letter reaches the view behind them: T or D
  acted on it under an open card. A Tab into a split's pane gives that pane the keyboard; its keys acted on the other one.
- Not reachable by a key alone: the Plan's zoom and pan, which change only how it is looked at. A drag's two results have A and E.
- Browser flows: `tests/e2e/keyboard.spec.js`, six flows with no pointer press after the sign-in.

**Commits 6 to 9 — what `/code-review` found**, each held by a browser flow that failed before it.
- **A held finger's own lift pressed the card it had opened** (older, found by the flow for the next one). `useArmAfterRelease` armed on `pointerup`, and
  Chromium sends that release a `click` 14ms later, which closed the card or would have pressed the status under it. That one click is dropped.
- After Q had opened a card on the Plan, a card opened by a hold took presses at once: `byKey` was a state of its own and stayed set. One state now.
- Closing a form in a split could move the keyboard to the side nobody was working in, because the focus goes back to where it was. Only a Tab moves it now.
- U took back an earlier action while a refusal or another message stood where Undo had been. It works only while Undo can be seen.

**After the pull request — the browser flows' setup.** In CI the emulator answered 404 to one of the first three requests to put the rules in force, and
that flow failed after 46ms. Not reproduced here (189 such requests over 11 starts, all 200). `putRules` (`tests/e2e/rig.js`) asks again on that 404
alone, for ten seconds at most. Nothing the app ships.

*Gate (2026-12-28, commit 9): build, main entry 633.19 kB / 196.38 kB gz (v19.3.1: 626.49 / 194.10) · 7,055 tests · lint 0 errors,
58 warnings · 0 style breaches · 33 browser flows, all green.*

## v19.3.3 — The List keeps its place, and a note is read whole

**Date:** 2026-12-30 · **Branch:** `fix/v19.3.3-list-place-notes-height`, cut from v19.3.2 · **Behavioural change:** yes, both below (Patryk).
**No** `SCHEMA` raise, rules change or persisted node.

**The List comes back where it was left**, from the Plan as from the Timeline. The views take turns in one scroller and nothing remembered the
List's place in it: a view shorter than the scroll it was given cut it off. Measured on DEV at 998 × 640: left at 300, back at 107 through a
Plan fitted to the screen, and at 300 through the Timeline only because its rows were tall enough (460 came back as 388).
- `useKeepPlace` (new) reads the place as the List leaves and puts it back before the first paint, for the same date only. It is the List's
  distance from the top of its scroller, not the scroller's number, because the notification strip above it can have another height by then.
- A card selected with the keys takes the focus again on the way back and no longer pulls the page to itself; a new request (↑ / ↓, a search)
  still scrolls. The Timeline and the Plan open as before.
- With neither Fit height nor Lock navigation the whole page scrolls and the view buttons go up with the header, so there only the keys leave a
  scrolled List.

**A booking's Notes box is as tall as its text**, in the booking form and the walk-in (`mkNotesArea`): two lines when there is little in it, the
same 62px as before, and every line of a long note without scrolling inside the box. CSS `field-sizing`, so the form opens at its height. The
corner to drag it by is gone, since it could only hide text again; a browser without the property keeps the old box, corner included.

Seen on the iOS 27.3 simulator as well, with the keyboard up: the line being written stays above the buttons.

**What `/code-review` found:** with the tablet's keyboard up a long note is taller than what is left of the form, and `fieldToTop` put the note's
top in view, so a line tapped near its end stood under the buttons (110px, at 998 × 289). It goes on to the cursor's line now (`lib/caret-line.js`).

**Tests:** `tests/keep-place.test.js`, and five browser flows in `tests/e2e/comes-back.spec.js`, each red with the change it holds switched off.

*Gate (2026-12-30): build, main entry 633.66 kB / 196.63 kB gz (v19.3.2: 633.19 / 196.38) · 7,060 tests (7,055) · lint 0 errors, 58 warnings ·
0 style breaches · 38 browser flows (33), all green. Not tried on the restaurant's devices.*
