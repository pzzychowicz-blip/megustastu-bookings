# Firebase Realtime Database — Security Rules (source of truth)

`database.rules.json` in this repo is the **version-controlled source of truth** for the
RTDB Security Rules. There are now **two routes** to apply them, and every per-version
"Deployment" section below describes the console one because that is how every release
up to and including v18.0.0 was published.

## v18.0.0 — the production deploy, in order

**After the release merges — never before.** Every step is one this file already
describes in its own section below; this is the order, and each step names where
its detail lives rather than repeating it.

1. **The app first.** Confirm the production boot banner (or
   `window.__MGT_BUILD__`) reads **18.0.0** before touching the rules — app first,
   rules second, as every v18.0.0 section below says, for the reasons each gives.
2. **Then the rules, once.** Publish `database.rules.json` to PROD by the console
   or `npm run rules:deploy -- mgt-prod` (*Applying the rules — two routes*). This
   one publish carries every rules change in the release — the new
   `/vouchers/$code`, `/activity/$eid`, `/roles/$uid`, `/invites/$inviteId`,
   `settings/admin` + `adminRev` and `settings/voucherDefaults` +
   `voucherDefaultsRev`, none of which
   exist in `main`'s rules, plus the role gates added to the existing ones. Read
   the alias back before pressing enter.
3. **Create the bootstrap admin by hand** at `/roles/<your uid>` (*The one manual
   step: bootstrapping the first admin*). Nothing in the app can create it, by
   design.
4. **Give every real account a level** in Settings → Admin. **Reload the app on
   every device first**, or have each account open it once: an account appears in
   the panel only when its own row exists, and the app writes that row as it
   loads — a write the old rules refuse, so a device that loaded 18.0.0 before
   step 2 had it refused silently and does not try again until it reloads
   (`useRoles`' self-registration). Nothing changes for anyone while
   `enforceRoles` is off; once it is on, an account with no row reads as
   **staff** — so this step is what decides who notices step 6.
5. **Check the last-admin guard refuses** — on your own row, choose a lower
   level: the panel refuses with "You can't remove your own admin access — ask
   another admin to do it." and the row stays Admin (the same refusal meets
   Remove, and your own capability grid's admin cell is locked outright). A
   direct write is refused by the rules (*The last-admin guarantee, and why it is
   not a count*).
6. **Only then turn `settings/admin.enforceRoles` on, outside service hours.** One
   console value, reversible in one console value (*`enforceRoles` — off, and what
   that means*).

**All six steps are done** (confirmed by Patryk, 2026-09-23), so `ROADMAP.md` no longer points here.

## Applying the rules — two routes

**1 · The Firebase console** (Realtime Database → Rules → paste → Publish). Paste from
`database.rules.json`; this file is also the canonical copy to diff against. Used for
every release so far, and for v18.0.0's own deploy.

**2 · `npm run rules:deploy -- <alias>`** (v18.0.0 phase 2). Wraps
`firebase deploy --only database --project <alias>`, with the aliases in `.firebaserc`:

| alias | project |
|---|---|
| `mgt-dev` | `megustastu-bookings-dev` |
| `mgt-prod` | `megustastu-bookings` |

```bash
npm run rules:deploy -- mgt-dev     # the shared DEV sandbox
npm run rules:deploy -- mgt-prod    # PRODUCTION — the restaurant's live data
```

Needs `firebase login` once per machine (the same global `firebase-tools` the emulator
uses — see Prerequisites).

**This does not remove the console step from v18.0.0** — it makes it repeatable for
later releases. What it changes is that "the rules that were published" and "the rules
in this file" become the same bytes by construction rather than by a careful paste.

Three properties worth knowing before using it:

- **`.firebaserc` deliberately declares NO default alias.** Omit the alias and the
  command fails with `option '-P, --project <alias_or_project_id>' argument missing`
  before contacting anything — verified. There is nothing for a bare
  `npm run rules:deploy` to fall back to, which is the point.
- **An alias that is not in `.firebaserc` is passed through as a literal project id**
  — also verified: `--project nope` resolves to a project called `nope` rather than
  erroring. A typo therefore fails at the API rather than at the CLI, and cannot reach
  the wrong one of these two projects. Read the alias back before pressing enter.
- **The order is unchanged: app first, rules second** (or rules at any time, where the
  per-version section below says so). A faster deploy route does not make a deploy
  safe to do in the other order.

## Backups and restore (v18.1.1)

Firebase keeps no backups on the free plan. There are two kinds, and the file is the
same in both:

- **Daily and automatic**: the private repo `pzzychowicz-blip/mgt-backups` builds the
  file with this app's own `buildBackup`, through a read-only service account, and
  keeps it age-encrypted as an Actions artifact (`backup.yml`). `freshness.yml` fails,
  and GitHub emails, when the newest one is over 48 hours old. Its README holds the
  key handling and `verify-restore.mjs`. **Corrected in v18.15.0**: this section said
  the manual download was the only backup long after that repo existed.
- **By hand**: **Settings → General → Download backup** (capability `dataExport`),
  which saves `mgt-backup-<date>.json`.

**What the file is.** Since v18.1.1, the whole database as the server holds it, read
in one `get()` of the root, **minus `presence` and `reminderFires`**. The reasons for
leaving those two out are in `src/lib/backup.js` and inside the file itself, under
`_backup.omitted`. Values are copied verbatim, and every `<name>Rev` counter is
included, so each node comes back with a counter that matches it. **A file saved
before v18.1.1 is partial** (no vouchers, roles, invites, activity log, WhatsApp data
or four of the settings nodes) and shaped differently (bookings as an array, settings
nested by hand). Do not import one at the root.

**The file holds every customer's personal data**: names, phone numbers, notes,
WhatsApp messages and the activity log. Treat it like the database, keep it off
shared devices, and never commit it to this repository, which is public.

**Restoring** is a Firebase-console job, never an app one:

1. **Take a fresh backup of the current state first**, even a damaged one. A restore
   replaces everything, and the state being replaced may hold something the file
   does not.
2. **Rehearse on DEV** (`megustastu-bookings-dev`) with the same file before PROD.
3. Outside service hours: Realtime Database → Data → ⋮ → **Import JSON**. **At the
   root it REPLACES THE WHOLE DATABASE** with the file. To restore one node (say
   `vouchers`), take that key out of the file into its own file and import it at
   `/vouchers`, which replaces only that node.
4. **Check your own `/roles/<uid>` row is in the file before importing at the root.**
   Roles come back as they were when the file was saved, and with `enforceRoles` on,
   a missing row reads as staff.
5. **Reload every device afterwards.** A device left open holds pre-restore data and
   rev counters. Its next write is refused by the compare-and-swap and it resyncs,
   which is safe, but a reload avoids a round of refused writes.
6. The import creates a `_backup` node, the file's own metadata. Nothing reads it, and
   the next backup drops it, so delete it in the console or leave it.

**Console imports bypass these rules entirely**, because the console acts with owner
rights. No `.validate` checks what a restore writes, so import only files this app
produced.

## Testing the rules — the local emulator (the THIRD environment)

The rules are no longer protected only by reading them. `npm run test:rules`
runs `tests/rules/database-rules.test.js` against a **local Firebase Realtime
Database emulator** loaded with **this file's** `database.rules.json` —
unmodified, read off disk at test time. There is deliberately no simplified copy
of the rules for testing; a copy is a thing that drifts.

```text
npm run dev        → DEV Firebase      → manual app testing
production build   → PROD Firebase     → never reached from a dev machine
npm run test:rules → LOCAL EMULATOR    → the real database.rules.json
npm run test:e2e   → LOCAL EMULATORS   → the whole app in a browser, on the same rules
```

The emulator does **not** become the backend for `npm run dev`. Since v19.3.0
`src/firebase.js` has a third choice beside DEV and PROD, for the dev server that
`test:e2e` starts and nothing else: no build contains it (`tests/firebase-split.test.js`).

### Prerequisites (one-off, per machine)

```bash
brew install openjdk        # the RTDB emulator is a Java jar; no sudo needed
npm i -g firebase-tools      # deliberately GLOBAL — see below
```

`openjdk` is keg-only, so it is not on `PATH` by default. The `test:rules`
script prepends `/opt/homebrew/opt/openjdk/bin` itself, so nothing global on the
machine has to change; if you would rather have `java` everywhere, add
`export PATH="/opt/homebrew/opt/openjdk/bin:$PATH"` to `~/.zshrc` and the script
still works.

`firebase-tools` is **not** a devDependency on purpose. It is a ~200 MB tool that
only ever *starts* the emulator — no app or test code imports it — and CI runs
`npm ci` in **both** jobs. As a devDependency, `verify` (build · test · lint ·
check:style) would pay for it on every PR and never run it. So CI installs it
globally in the `rules` job alone, **pinned to an exact version** so that job and
this machine evaluate the rules on the same emulator jar:

```yaml
# .github/workflows/ci.yml, job `rules`
env:
  FIREBASE_TOOLS_VERSION: "15.28.2"
```

That one value is both the install version and the cache key for
`~/.cache/firebase/emulators` (the CLI is what selects the emulator jar, so the
key cannot go stale while the pin holds). Upgrading locally means bumping it in
the same PR, or a rules failure that reproduces in only one of the two places
has two candidate causes instead of one.

### Running

```bash
npm run test:rules
```

which is:

```bash
firebase emulators:exec --only database --project demo-mgt-bookings \
  "vitest run --config vitest.rules.config.js"
```

`emulators:exec` starts the emulator on `127.0.0.1:9000`, exports
`FIREBASE_DATABASE_EMULATOR_HOST`, runs vitest, and shuts the emulator down
again. No login, no network, nothing cached between runs.

### Two independent guarantees that this can never reach a real project

1. **The project id is `demo-mgt-bookings`.** Firebase treats a `demo-` prefix
   as emulator-only — it cannot resolve to a real backend, and the emulator says
   so on startup ("Detected demo project ID ... attempts to access non-emulated
   services for this project will fail").
2. **The suite refuses to start** unless `FIREBASE_DATABASE_EMULATOR_HOST` is
   set, which only `emulators:exec` sets. Running the config directly throws and
   skips all tests rather than falling through to a network connection.

Neither one leans on the other. The failure this guards against is silent, and
would matter exactly once.

~~**There is no `.firebaserc` in this repo, deliberately.**~~ **Superseded in
v18.0.0 phase 2**, which added one — and the guarantee this paragraph described
moved rather than disappeared. It said a bare `firebase deploy` had no target and
would error instead of publishing. That is still true, because **`.firebaserc`
declares no default alias**: omitting the alias fails before contacting anything
(verified — see *Applying the rules — two routes* at the top). What changed is
that deploying is now a sanctioned route, `npm run rules:deploy -- <alias>`, which
names its project every time.

**So: never run a bare `firebase deploy`, and never `firebase use` a project.**
`firebase.json` maps `database.rules` for `emulators:exec`, which makes
`firebase deploy --only database` a working command here. A default project set
with `firebase use <prod-project>` would let it publish whatever
`database.rules.json` currently says — PROBE behaviour and all — without an alias
being read back first. The emulator is for *attacking* the rules; shipping them
goes through the explicit alias, after the app, in the order the top of this file
gives.

### What the suite asserts

298 tests as of 2026-10-08, v18.5.0 (measured — this line read 127
from v17.16.11, then 257, which was already stale against this file's OWN
"261 → 286 tests." three sections down on the day it was written, then 286,
then 293),
run on every
PR by the `rules` job in
`.github/workflows/ci.yml` as well as on demand here. The first group asserts
the rig itself is pointed at a loopback emulator and a `demo-` project — and,
since v17.16.7, that the root carries **no** `.write` key, which is asserted as
an ABSENCE because that absence is the whole of the access-control change and a
re-added root grant would leave every other test in this file green. The next
groups are what you would expect: the `auth != null` boundary, the per-`$id`
booking CAS (`updatedAt` strictly greater **and** `baseUpdatedAt` equal to
stored — the pair that closed the 2026-07-05 overwrite incident), and the eighteen
`<name>Rev` pairs (counted 2026-10-09), each swept for repeated / skipped / lower / absent /
non-numeric revisions, and — v17.16.7 — for a bare `remove()` of the node and of
its rev.

The last group is marked **`PROBE:`** and is different in kind: those tests
assert that something *is permitted* which you might wish were not. They are
findings, recorded so they can be ranked — not approvals. Do not make a PROBE
pass by weakening its assertion; change the rules, then the assertion.

**A new rev pair needs no test edit**: the sweep walks this file for every key
ending in `Rev` and grows on its own. That is deliberate — the first version
typed the twelve paths out by hand under a `describe` named "every rev pair in
the rules", which is a claim a hand-written list cannot make. A guard asserts
the walker found at least twelve and that `bookings` is *not* among them (it is
guarded per-child by the `updatedAt` CAS, not by a rev), so a walker that starts
returning nothing fails loudly instead of making the whole sweep vacuous.

## v18.13.0 — `crash`, a new `kind` on `/activity`, and its index

No permission changes: the three clauses that bind an author bind a crash entry too. Three
additions, all on `/activity`. `crash` joins the `kind` pattern, and `tests/activity.test.js`
fails if that list and `ACTIVITY_KINDS` disagree. A `crash` child holds the entry's detail
(`where`, `name`, `message`, `version`, `stack`, `component`, `view`, `device`), each a string
of at most 2,000 characters, a bound `lib/crash-report.js` stays well inside: the entry is
built from an error's text, so the server holds the size of what an account can file. `kind`
joins `.indexOn` for Download crash data, one `orderByChild("kind")` read.

**Publish the app first, then the rules.** Until these rules are live a crash entry is
refused, which `logActivity` swallows with a console line, and Download crash data cannot
read: without the index a one-shot query is refused outright (the v18.8.0 note below measured
that), so the screen says it could not be read. Nothing else depends on them, and no `SCHEMA`
raise goes with them: `activity` is append-only and read without a whitelist, so an older
build cannot delete a key it does not know, and it shows a `crash` row like any other.

## v18.8.0 — `.indexOn: ["ts"]` on `messages/$phoneKey`, for the nightly prune

No permission changes. `api/wa-prune.js` asks each live conversation only for its
messages older than the retention cutoff (`orderByChild("ts").endAt(cutoff - 1)`,
`readOldMessages` in `api/_lib/rtdb.js`) instead of reading the whole thread every
night. After the first year every regular customer's thread began before the cutoff,
so the whole-thread read grew with the restaurant's entire WhatsApp history.

**Two facts measured on the emulator through firebase-admin**, both of which decide
the code:
- With the index, the query returns the messages with `ts` below the cutoff and the
  ones with no `ts` (null sorts first), and not a `ts` stored as a string (strings
  sort after numbers). The prune filters the answer again either way.
- **Without the index, `get()` on the query is REFUSED** ("Index not defined, add
  ".indexOn": "ts" …"). A listener would be served with a warning and filtered in
  the SDK; a one-shot read is not. So `readOldMessages` catches exactly that error
  and reads the thread whole, as before. The deploy order does not matter: until
  these rules are published the prune costs what it did, and it logs once that the
  index is missing.

## v18.6.0 — `schema` + `schemaRev`, the eighteenth rev pair, and it only goes up

`/schema` is `{ v: N }`: the highest schema number any build has announced
(`src/lib/schema.js` says what the number is for). It is written by
`useSchemaGate.js` through `writeWithRev`, so it is a rev pair like every other
single node and the walker's sweep covers it with no test edit. Two clauses are
its own:

- **`newData.child('v').val() > data.child('v').val()`**: a write must RAISE the
  number. An older build cannot lower it, and neither can an admin; after a
  rollback the number is lowered by hand in the console, which bypasses rules.
- **A manager or an admin, once roles are enforced** (round 2, 2026-10-10; it was
  any signed-in account). With `settings/admin.enforceRoles` on, the writer's
  `roles/{uid}/role` must be `manager` or `admin`, on `schema` and on `schemaRev`.
  A staff-role account could otherwise write a very large number and stop every
  device from saving until it was lowered in the console (refused in the emulator
  now; allowed before, by the same test). The role alone, with no capability and
  so no `extras` or `denies`: nothing in the app shows or grants it. With
  `enforceRoles` off the rule is `auth != null`, as for every other gated path.
  **What it costs:** after a release that raises `SCHEMA`, the gate starts when the
  first manager or admin opens the refreshed app. A staff device that refreshes
  first has its announce refused (one console line, once per page load).

`newData.child('v').isNumber()` refuses a bare number, a string and a remove.
Seven tests of its own in the suite (307 in all on 2026-10-10).

### Deployment — RULES FIRST, to DEV and to PROD, before the app

The other way round from the pairs above. Until the rule is deployed `/schema`
has no grant, so the announce is refused and the gate does nothing: no device is
blocked, and no device is protected. Nothing breaks in that state (the announce
is tried once per page load and its refusal is one console line), so the order
is about when the protection starts, not about safety. Deploying the rule first
is harmless to the builds already out: none of them writes `/schema`.

On DEV the gate is advisory, so the rule there only matters to a browser that
sets `localStorage["mgt.schemaEnforce"] = "1"`.

## v18.5.0 — `settings/tags` + `tagsRev`, the seventeenth rev pair

The tag list (the guest tags and occasion tags a booking can carry) is one more
settings node: `{ v, guest: [{id, label}…], occasion: [{id, label}…] }`, written by
`useTagSettings.js` through `writeWithRev`, gated on `settingsWrite` like
`settings/general`.

**The two lines are `settings/voucherDefaults`' two, with the names swapped**, and
they were written by a script that asserted each substitution landed (the name
occurs four times in the node's line: its own key, and the sibling rev three
times). Afterwards the script compared the parsed predicates: `tags`' `.write` is
`voucherDefaults`' with `voucherDefaultsRev` replaced by `tagsRev`, and `tagsRev`'s
is `voucherDefaultsRev`'s exactly.

**What covers it in the suite.** The rev sweep and the "gate is on EVERY settings
pair" sweep both derive their lists from the rules file, so they picked the pair up
with no edit. The own-capability list is hand-written, so `settings/tags` joined it
by name (a copied rule keeps the gate it was copied with, right or wrong).
**294 → 298 tests.** Two sabotages, each restored: both lines naming `hoursEdit`
fails the two own-capability cases; the node's line with its rev check cut off
fails "rejects a write that does not bump its rev" and the bare-remove sweep.

**A booking's tags need no rule.** They are three more fields on `/bookings/$bid`
(`tags`, `guestTags`, `guestTagsAt`), which validates only the seven fields it
names and has no `$other`.

### Deployment — app FIRST, rules SECOND (rolling-safe), and what the gap looks like

Either order is safe. Old rules have no grant for `settings/tags`, so until the new
rules are published:

- the app uses the seed list (Allergy, Vegetarian, Vegan, Gluten-free, VIP ·
  Birthday, Anniversary), whose ids are fixed strings, and bookings can carry those
  tags normally;
- saving a change to the list in Settings → Customers → Tags is refused. Measured
  on DEV before its rules were updated: the new tag was on screen for 57ms, the
  list went back to the seed, and the section said "The tag list was not saved: the
  database refused the change (permission denied)."

**The PROD step, once, after the merge has deployed:** Firebase console → the
PROD project → Realtime Database → Rules → paste `database.rules.json` → Publish
(or `npm run rules:deploy -- mgt-prod`). DEV needs the same step before the list
can be edited there.

## v18.0.0 phase 3 — `/roles`, `/invites`, and the enforcement flag

The permission layer. Two new per-child-CAS nodes, one new rev pair, a gate
added to eighteen existing rules, and **one manual step that has no substitute**
— the first admin.

### The one manual step: bootstrapping the first admin

With `/roles` empty nobody holds `settingsAdmin`, and `settingsAdmin` is what
the rules require to write `/roles`. So the first admin cannot be created by the
app, by design. In the Firebase console, at `/roles/<your uid>`:

```json
{
  "uid":     "<your uid>",
  "email":   "<your sign-in email>",
  "name":    "Patryk",
  "role":    "admin",
  "addedAt":  0,
  "addedBy": "console",
  "updatedAt": 1,
  "baseUpdatedAt": 0
}
```

`updatedAt` may be any number; the app's next write to that row will carry
`baseUpdatedAt` equal to whatever is stored, so it does not need to be a real
timestamp. The uid is in the Firebase console under Authentication.

**A "first user becomes admin" rule was considered and rejected.** It is a hole
the moment the node is ever emptied — and emptying it is exactly what a
mistake, a migration or a bad console edit looks like.

### `enforceRoles` — off, and what that means

`settings/admin.enforceRoles` ships **`false`**, and every device in production
today has no `/roles` row at all. A rule that simply *required* one would stop
every device the moment it deployed — a v15.5.0-style cutover, at the
restaurant, during service. So the flag is what makes this a **rolling** deploy:

* **off (or absent)** — `bookings` and `settings/*` behave byte-for-byte as they
  did before v18.0.0. Pinned by tests, including one that removes the node
  entirely, because *absent* is the state production is actually in on the day
  this ships.
* **on** — an absent role reads as **`staff`**. Useful on a first shift,
  harmless until you say otherwise, and it is the only reading that lets the
  flag be flipped without stranding an account nobody has got to yet.

**Three paths are admin-only regardless of the flag**: `/roles`, `/invites` and
`settings/admin`. They are new here and carry no legacy traffic, so gating them
hard costs nothing — and `settings/admin` in particular *must* be, because a
flag anyone could turn on would let one staff account make everybody `staff`
with nobody left able to turn it off. That is a brick, and repairing it needs
this console.

### The last-admin guarantee, and why it is not a count

The plan asked for a rule that "refuses a write that would leave `/roles` with
no admin". **RTDB rules cannot count children** — there is no `numChildren()` —
so the literal version needs a maintained counter node, which is a second piece
of state that can drift and whose repair needs the console. That is the state
the guard exists to avoid.

Patryk chose the derived form instead: **an admin may not strip their own
`settingsAdmin`**, by level or by extra. Only a holder may write `/roles` at
all, so the set shrinks exclusively when one admin demotes *another* — and the
demoter still holds it. Zero is unreachable. One clause, no new state, and the
Admin panel asks the rule's own question (`wouldRemoveOwnAdmin`) instead of
approximating it: your own capability grid's admin cell is locked, and a lower
level or Remove on your own row is refused with the reason on screen.

The cost, stated on screen: an admin who wants to step down asks another admin.

### Self-registration creates a ROW, never a LEVEL

An invitation cannot be claimed automatically, and that is a property of RTDB
rather than a shortcut: a rule would have to look up an invitation **by the
signing-in user's email**, and rules do no string manipulation, cannot query,
and an email cannot be a key. So a user creates their own stub —

```
auth.uid === $uid && !data.exists() && newData.exists()
  && newData.child('email').val() === auth.token.email
  && newData.child('role').val() === null
  && newData.child('extras').val() === null
```

— the panel pairs it with the open invitation by email, and **an admin applies
it in one tap**. Every clause above is load-bearing and each has a test that
breaks it: without `role === null` a user grants themselves a level, and
without `extras === null` they grant themselves `settingsAdmin` instead, which
is the same hole one door over.

### The one duplication that could not be removed

Which levels grant each rule-enforced capability is written in
`src/lib/roles.js` (`ROLE_GRANTS`) **and again** in this rules file, because
rules cannot read a JS constant. Neither file can see the other, so the suite
asserts they agree *behaviourally*: it drives the real rules with each level in
turn and compares the outcome against `can()`. Change one and that test fails.
There are **seven** such capabilities driven that way after the v18.0.0 split
(`settingsWrite`, `bookingDelete`, `hoursEdit`, `layoutEdit`, `reminderManage`,
`recurringManage` and — session 8 — `customerDelete`, the activity log's
redaction) plus `settingsAdmin`, which is checked separately because the
enforcement flag does not relax it.

The same forced-duplication problem produced the copies of the gate — one per
writable node, since rules have no macros. They were applied by script and
asserted to land exactly once each, and a sweep test derives the list from this
file so a pair added later is covered without the test being edited.

**The sweep is not enough on its own, and v18.0.0 phase 3 is where that showed.**
Re-pointing four settings pairs from `settingsWrite` at `hoursEdit` /
`layoutEdit` broke nothing in it: it drives a *staff* account, which holds
neither capability, so sixteen rules all still named `settingsWrite` and every
assertion passed. What can see a split is an account carrying exactly ONE
capability as an extra — `each gated path names its OWN capability` — and its
second half matters as much as its first: an account holding every capability
EXCEPT the path's own must still be refused, or a rule left naming
`settingsWrite` passes, because a manager holds both. Proven by sabotage:
restoring `settingsWrite` on `settings/layout` fails three tests.

### The deny clause (v18.0.0 phase 3)

Every capability gate carries a second half: `(<the grant> && denies.<cap> !==
true)`. Twenty-five gates, applied by script and asserted to land exactly once
each, plus **two more in the last-admin clause**, and those two are the ones
worth understanding.

That clause says an admin may not write a version of their OWN row that stops
being an admin. It compared the level and the extras — and a deny is a third
route to the same place, one where `role` reads `"admin"` on both sides, so the
clause would have seen no change at all and let an admin lock the restaurant out
of its own administration. `isAdminEntry` in `src/lib/roles.js` checks the deny
FIRST for the same reason and in the same order; the client and the rule ask one
question, not two that agree today. Proven by sabotage: dropping the deny from
either side of that clause fails `an admin cannot deny their OWN settingsAdmin`.

The clause order matters elsewhere too. The deny sits INSIDE the
`enforceRoles !== true ||` disjunct, never beside it, so a deny stored while
experimenting does nothing until enforcement is switched on — which is the same
promise the flag makes about everything else, and the same order `can()` uses.

### Measured, not assumed

The plan asked what a role lookup costs on `bookings/$bid`, since a reshuffle
writes about five children and each evaluates the gate. **A 5-child patch under
the gate: 8 ms** (printed by the suite on every run). The predicate is ordered
`newData.exists() || <role check>`, so the two root reads happen **only on a
delete** — every ordinary booking write does no extra read at all. That gate
works only because **`.write` is evaluated for a delete and `.validate` is
not** — the v17.16.7 finding.

### One PROBE closed, one plan instruction disproved

`settings/users/$uid/prefs` gained `auth.uid === $uid`; the PROBE asserting that
any account could overwrite another's preferences is **inverted**, not deleted —
its own comment had predicted this tightening would "fail here loudly", and it
did.

The plan paired that with the same fix for `presence/$key`. **It does not
apply**, and the rule is correct as it stands: presence keys are **push keys,
not uids** (`push(ref(db,"presence"))`, `usePresence.js:135`), so
`auth.uid === $key` could never match — and the v17.8.0 staleness prune
deliberately deletes *other* devices' dead children (`usePresence.js:204`), so
any own-child-only restriction would break it. Left alone.

### Deployment — app FIRST, rules SECOND (rolling-safe)

Old rules ignore the new fields, and the new rules with `enforceRoles` off
behave as the old ones did. Order still matters for the bootstrap: publish the
rules, **then create the first admin row in the console**, and only then flip
`enforceRoles` on from the Admin tab.

## v18.0.0 — `/vouchers/$code`, the second per-child CAS, and it refuses deletes

Two additions, both in one console step: a per-child CAS on `/vouchers/$code`,
and a standard rev pair on `settings/voucherDefaults`.

**The rev pair needs no test edit** — the sweep above derives it. **The per-child
CAS does**, because the walker cannot see one; `tests/rules/database-rules.test.js`
gains a hand-written `vouchers — the per-$code CAS` group in the style of the
existing `bookings/$bid` cases. **127 → 149 tests.**

### It is `/bookings`' rule with one clause inverted, and that clause is the point

```jsonc
"vouchers": {
  "$code": {
    ".write": "auth != null && newData.exists() && newData.hasChild('updatedAt') && …"
  }
}
```

`/bookings/$bid` holds its CAS in **`.validate`**, opening with
`!newData.exists() ||` — so a delete is unconditional. That is correct there: a
multi-path null carries no base, and a cancelled booking is genuinely removed.

A voucher's number must **never** be released, because the generator excludes
every code that has ever existed and a freed number can therefore be re-issued
to a second customer. So this CAS lives in **`.write`** — which *is* evaluated
for a delete, and `.validate` is not (CT-2A-06) — and **requires
`newData.exists()`**, refusing one.

**The plan's own §1.6 draft had the booking rule's disjunct copied across**, and
`!newData.exists() ||` short-circuits the entire predicate on a delete. Same
shape as CT-2A-01, where a `!data.exists()` disjunct short-circuited the create
branch. **Measured rather than reasoned:** restoring the draft rule and
re-running the suite fails exactly one test — `a voucher canNOT be DELETED` —
which is both the proof the defect was real and the proof the test bites.

The grant sits at `$code` and **not** at `/vouchers`, so a whole-node wipe is
denied (CT-2A-04). Pinned: `remove()`, `set({})` and a replacing `set()` on the
node all fail, and the child survives a refused delete.

### Two things settled by running them rather than reasoning about them

**A sub-path write cannot slip past the CAS.** `.write` cascades down, so the
grant at `$code` also permits a write at `$code/notes` or
`$code/redemptions/$bid` — the plan flagged this as *reasoned, not measured*.
It refuses, because the `$code` predicate is then evaluated against an
`updatedAt` the sub-path write never advanced. Three such writes are pinned.

**`remaining: null` is an ABSENT field, not an invalid one**, and this corrected
a test written the other way round. RTDB cannot store null — writing it omits
the key — so the child never exists in `newData` and its `.validate` never runs.
That is exactly the "if PRESENT, must be the right shape" contract v17.16.1
describes, and it is why `sanitizeVoucher` seeds an absent `remaining` from
`value` rather than reading it as zero: the row that reaches the client is
coherent, and treating it as spent would swallow a customer's balance.

### Field shapes

`value` and `remaining` are non-negative numbers; `status` is `open|void` and
`origin` is `manual|generated`, both carrying v17.16.11's
`|| newData.val() === data.val()` grandfather clause so a stored value carried
through unchanged is always allowed; `code`/`notes`/`issuedBy` are strings;
`issuedAt`/`expiresAt` are numbers when present, and an absent `expiresAt` means
never; a ledger entry's `amount` is a non-negative number.

**Deliberately NOT validated: `remaining <= value`.** It is expressible, and it
buys nothing — any signed-in client that could inflate a balance could equally
write a fresh voucher with `value: 999999`, so the predicate does not bound the
threat it appears to. What it *would* do is refuse a write on a row whose
`value` is missing, leaving a record the app cannot repair — the hazard
v17.16.1 records for exactly this class. The client already recomputes
`remaining` from the ledger, which is where that invariant is actually kept.

### Deployment — app first, rules second

Rolling-safe in the usual direction: a pre-v18 client never writes `/vouchers`
at all, so the new rules constrain nothing it does. Publishing rules **before**
the app is also harmless here for the same reason. Do DEV first and exercise the
node, then PROD.

---

## v18.0.0 — `/activity`, create-only, and the first node with no CAS to waive

The activity log. One node, `/activity/{pushId}`, and the only one in this
database whose protection is not a compare-and-swap — which is the **exemption
test passing rather than being waived**: a CAS proves a write was based on the
version it overwrites, and here nothing may be overwritten at all. Create, and
prune after a year. There is no third operation.

**261 → 286 tests**, and **286 → 293** in session 11 (below).

> **Session 11 changed this node's delete rule, and it is the one change in
> this file that makes a guarantee WEAKER.** Read
> "Clearing a range" at the end of this section before deploying.

### Three clauses, three different lies refused

```jsonc
".write": "auth != null && ((!data.exists() && newData.exists()
            && newData.child('uid').val()   === auth.uid
            && newData.child('email').val() === auth.token.email
            && newData.child('at').val()    === now) || …prune…)"
```

`uid` and `email` stop an account writing the log **as somebody else**. `at ===
now` stops it writing history **at a time of its choosing** — an entry filed
before the thing it describes happened is worse than no entry.

### `at === now` forces the client to send the sentinel, and that is measured

A client-supplied `Date.now()` is never equal to the server's `now` at
evaluation, so the rule refuses it; only `{".sv": "timestamp"}` — resolved by
the server *before* the rules run — satisfies it. That ordering is the sort of
claim this repo has been wrong about before, so it is pinned both ways: an entry
carrying the sentinel is accepted and reads back as a number, and the same entry
carrying `Date.now()` is refused.

### The clause is in `.write` and NOT in `.validate`, or erasure breaks

`.validate` re-runs over the **merged** node when a redaction rewrites
`subject/name`, and `at` is deliberately unchanged by that write. The same
predicate in `.validate` would therefore make every entry permanently
un-redactable — the guard would eat the erasure path. `.write` is evaluated per
write and `$eid`'s create branch is already false once the entry exists, so the
redaction is granted lower down, at `subject/name`, and cascades no further.

### `subject/name` is the only personal data here, and the only writable field

Names are **not stored**: at log time each touched booking's name becomes a
`{b:<id>}` token that the viewer resolves against the live bookings list, so an
anonymised booking reads "Data removed" with no pass over the log at all. A
DELETED booking has no live row to resolve against, so it alone carries
`subject` — and "Delete customer & all data" has to be able to reach it, which
is what the `customerDelete` gate is for, flag-scoped like every other. It is
admin-only (`ROLE_GRANTS` grants `customerDelete` at the admin level alone), so
the rule deliberately does **not** copy `bookingDelete`'s manager-inclusive
shape; a manager is refused, and that is pinned.

`.indexOn: ["at", "guestKey"]` — the first for the feed's date range, the second
because erasure finds a deleted guest's entries by query rather than by scan.

### It makes `customerDelete` the EIGHTH enforced capability, and both halves are forced

`tests/rules/database-rules.test.js` scans this file for every
`extras').child('<cap>')` and asserts that set equals `RULE_ENFORCED` exactly —
**bidirectionally**. So a rule naming a capability the app has not flagged fails,
and a flag with no rule behind it fails too: the two cannot ship apart. Adding
the gate here is what moved `customerDelete` to `enforced: true` in
`src/lib/roles.js`, and `tests/roles.test.js`'s hand-typed roster had to be
edited deliberately to match.

Worth stating plainly, because the panel's chip is binary: `customerDelete` is
the one **partly** enforced capability. The log redaction is refused
server-side; the booking anonymisation behind the same tick is a loop of
ordinary booking writes and is not. It over-claims slightly rather than
under-claiming, which is the safer direction for a screen whose whole subject is
what the database will refuse.

### Deployment — app first, rules second

Rolling-safe, and in both directions: `main`'s app never writes `/activity`, so
publishing these rules early constrains nothing, and a v18 client whose rules
have not landed yet simply has its log writes refused — which the sink swallows
by design, since a refused log entry must never disturb the write it describes.
Do DEV first and exercise the node, then PROD.

---

## v17.16.11 — `date` and `status` get a FORMAT, without a data audit

Closes the CT-2A-03 follow-on, the last entry in `ROADMAP.md`'s Deferred
section. v17.16.1 validated these two as strings and deliberately not against a
pattern or a value set, and recorded why: `sanitize` reads a stored value
through unchanged (`date: b.date || ""`, `status: b.status || "confirmed"`) and
writes it back on the next save, and `persist` sends ONE multi-path `update()`
that RTDB applies **atomically** — so a single legacy `"31/08/2026"` would have
had a whole optimiser reshuffle refused, leaving staff unable to save a day that
looks perfectly normal. The entry said closing it meant auditing PROD first.

**It did not, and that is the point of the shape.** Each predicate is

```
newData.isString() && (newData.val().matches(<pattern>) || newData.val() === data.val())
```

A value **carried through unchanged** is always allowed, whatever it is, so no
record already in the database can make a day unsaveable. A value being
**introduced or changed** must be well-formed — and on a create `data.val()` is
null, so the pattern is the only way in. The hazard the entry named is removed
rather than accepted, which is why no audit gates it.

- `date` — `/^([0-9]{4}-[0-9]{2}-[0-9]{2})?$/`. An **optional group**, not an
  alternation: `""` is a shape `sanitize` itself emits and must stay legal, and
  the RTDB regex engine rejects `/^$|^…$/` outright ("unescaped ^, ^ can only
  appear at the end") — found by running it, not by reading about it.
- `status` — `/^(confirmed|pending|seated|completed|cancelled)$/`. The set comes
  from `STATUS_COLORS`, `BookingFormModal`'s `statusTargets` and every
  `updateStatus` call site, checked rather than remembered.
- `time` — **still type-only, deliberately.** `isReadableTime` accepts `"9:30"`,
  `"13:00:00"` and `":"` on purpose (v17.16.5: nothing currently working may
  move), so the client's own output is wider than any pattern worth writing,
  and a grandfather clause cannot help with values the app is still free to
  produce.

**DEV was audited anyway**, read-only over the REST API: 507 bookings, **0**
malformed dates, **0** malformed times, 4 distinct statuses all valid. PROD was
not read — Claude does not touch it — and with the grandfather clause it does
not need to be.

### What the suite proves

121 → 127 tests. The two deliberate-acceptance entries (`"an unknown status"`,
`"a malformed date"`) and the `"accepts a badly FORMATTED … date and time"` test
were **inverted with the rules**, in this file's established convention, not
weakened. Both halves were proven against a sabotaged build:

- remove `|| newData.val() === data.val()` → the two carry-through tests fail
  (2 failed / 124 passed);
- widen both patterns to `/^.*$/` → the four refusal tests fail
  (4 failed / 122 passed).

That matters because the doubled-looking predicate is exactly what a later
reader would "simplify".

### What the clause costs, and where

A CREATE has no `data`, so the grandfather arm is unreachable there **by
construction** — re-introducing a malformed value is refused even when it is a
restoration of something that existed. Two paths reach that, and both are
accepted rather than overlooked:

- **Undo of a delete.** `applyUndo` re-concats the snapshot, `persist` sees a
  child that was absent and is now present, and `stampForWrite` writes
  `baseUpdatedAt: 0`. Undoing the deletion of a malformed booking is therefore
  refused, retried, and parked with Retry/Discard (v17.16.9) — visible and
  recoverable, not silent. Pinned by *"refuses a RE-CREATE of a deleted
  malformed booking — undo's cost"*.
- **The lazy array→keyed migration** (`usePersistence.js`), whose every row
  carries `baseUpdatedAt: 0`. A legacy array node holding one malformed row
  would have the whole atomic patch refused, and `arrayShapeRef` holds every
  booking write meanwhile. Unreachable — the branch is `Array.isArray`-gated and
  both PROD and DEV have been keyed since v15.5.0 — and recorded in the comment
  at that site, which until v17.16.11 reasoned that `sanitizeAll` bounded this.

The alternative to both is normalising in `sanitize`, which would rewrite stored
data on the next save — the decision v17.16.5 explicitly declined ("normalising
a record that renders is a different decision").

### Deployment — app first, rules second

Unlike the three versions below, these rules are **not** safe to publish ahead
of the app, and not because the client writes anything new — it does not. The
grandfather clause is what makes an existing malformed record survive, and it is
`sanitize` re-emitting that record **verbatim** that the clause recognises. Any
client is fine on that count. The ordering here is the ordinary caution: publish
after the app that was tested against it, at a quiet time, and confirm a save
still lands on a busy day before walking away.

---

## v17.16.8 — the WhatsApp sandbox nodes get grants, and a decided CAS shape

v17.16.7 removed the root `.write` grant, which left four paths unwritable that
only the `wa-sandbox` branch writes: `conversations`, `messages`, `templates`
and `settings/whatsapp`. Reads kept succeeding (root `.read` is untouched), so
the sandbox looked populated and silently refused to save. That version declined
to grant them because doing so would pre-decide their CAS shape. **This version
decides the shape.**

### The shape is not the same for all four, and the reason is measurable

`api/_lib/rtdb.js` on `wa-sandbox` writes `conversations/{phoneKey}` and
`messages/{phoneKey}/{msgId}` through **firebase-admin**, and Admin SDK writes
**bypass security rules entirely**. A rev or stamp CAS on those two nodes would
therefore constrain the browser while the backend that does most of the writing
walks past it — a pin that looks like a guarantee while guaranteeing nothing,
which is the failure this repo already names for the `test:rules` openjdk
prefix. So:

| Node | Writers | Shape |
|---|---|---|
| `conversations/$phoneKey` | client **and** Admin backend | per-child grant, no CAS (`presence` shape) |
| `messages/$phoneKey` | client **and** Admin backend | per-child grant, no CAS |
| `templates` | client only | rev pair — `templatesRev` |
| `settings/whatsapp` | client only | rev pair — `whatsappRev` |

**The two per-child grants are a deliberate, documented deviation from the Rule
of law**, not an oversight. They are the second exemption after `presence`, and
unlike `presence` these are real data — so the justification is the Admin
bypass and nothing else. If the WA backend ever stops writing them, or starts
stamping `updatedAt`/`baseUpdatedAt`, they should get the real CAS.

**The grant sits at `$phoneKey`, not at `$phoneKey/$mid`.** Write permission
cascades down, so one grant covers the per-message writes *and* the "delete this
conversation" call, while the whole-node wipe stays denied. That last part is
load-bearing: `clearAllWaData()` did `set(ref(db,"conversations"), null)`, which
is exactly the CT-2A-06 capability v17.16.7 deleted the root grant to close.
Granting it back for these two nodes would have spent that win, so the sandbox
client deletes per conversation instead (see below).

### The client changed with it, on the `wa-sandbox` branch

Two changes there, because the rules above describe a client that did not yet
exist:

1. `templates` moved from a bare whole-node `set()` (the seed at
   `useWhatsApp.js:135` and the save at `:238`) onto `writeWithRev`, so the new
   `templatesRev` pair is real rather than decoration.
2. `clearAllWaData()` deletes each conversation and each message subtree by key
   instead of nulling the two nodes. **It keys off the SNAPSHOT keys, not the
   `phoneKey` field on each row** — the listener groups rows by that field and
   discards the real keys, and the backend writes at `sanitizeKey(phoneKey)`, so
   a path built from the field can name nothing and leave the real row behind.
   That is the "it does not fail, it re-targets" hazard `api/_lib/rtdb.js`'s own
   header describes; it was caught by `/code-review` here, one file over.

**`settings/whatsapp` needed no client change** — `useWaSettings.js:103`
already used `writeWithRev`. It was denied only because no rule named it.

### Deployment — rules can go FIRST, or at any time

The four nodes are unwritable today, so no client is relying on them; nothing
can regress. Publish whenever.

1. Paste `database.rules.json` into the Firebase console → Realtime Database →
   Rules → **Publish**. **DEV and PROD both**, and that is the point of this
   version: the two databases carry the same file again, which is what makes a
   missing grant fail in DEV rather than only in production.
2. On PROD the four grants are inert until the WA module merges — nothing on
   `main` writes those paths.

**Rollback** is re-publishing the previous rules from git
(`git show <commit-before-this-one>:database.rules.json` — the repo carries no
version TAGS, so name a commit or `origin/main`, not `v17.16.7`).

## v17.16.7 — the root `.write` grant is gone (CT-2A-04, CT-2A-06)

**The change is one deletion and a set of additions.** `".write": "auth != null"`
no longer sits at the root; each writable path carries its own grant. `.read` is
untouched — one signed-in account still reads the whole database, which is the
single-restaurant trust model and not what these findings were about.

Why it had to be a restructure rather than a rule: **RTDB write permission
cascades from wherever it is granted and cannot be revoked lower down.** Measured
against the emulator before the fix, a child `".write": false` on `bookings` did
not deny a whole-node delete. So while the root grant existed, no rule added
below it could have closed either finding.

### What each finding was

- **CT-2A-04** — an authenticated client could delete the entire `/bookings`
  node in one call. `.validate` is not evaluated when `newData` does not exist,
  and `/bookings` itself carried no rule; only `/bookings/$bid` did.
- **CT-2A-06** — a whole-node `remove()` bypassed the rev CAS entirely (node
  gone, rev left behind). Same cause: the CAS lived in `.validate`.

### How they are closed

1. **`/bookings` carries no `.write`; `/bookings/$bid` carries it.** The app has
   only ever written children — the v15.5.0 diff-write is a multi-path `update()`
   under `/bookings` — so a per-child grant covers every real write while a
   whole-node `set` or `remove` has no grant to stand on. Deleting ONE booking is
   a child write and is unaffected.
2. **The rev CAS moved from `.validate` to `.write`** on all twelve pairs, node
   and `<name>Rev` alike. The predicate is unchanged, character for character;
   what changes is that **`.write` is evaluated for a delete and `.validate` is
   not.** A bare `remove()` therefore fails the same CAS an ordinary write does.
3. **`presence` gains an explicit `presence/$key` grant.** It is the one node
   documented as deliberately having no rules of its own, and it would otherwise
   have become unwritable — see the hazards below.

### Two things closed that were not being aimed at

- **A deep write that skips the rev.** Ancestor `.validate` rules are not
  re-evaluated for a write landing below them, so `tableBlocks/0/from` could be
  rewritten with the rev untouched. `.write` at `tableBlocks` *is* consulted for
  a descendant write, so the CAS now covers it.
- **Arbitrary top-level nodes.** A path with no rule now has no grant. This is
  the property worth knowing when adding a node: **the write will fail loudly in
  DEV rather than working there and being unguarded in PROD.**

### The two hazards the ROADMAP entry named, and what happened to them

1. *"Deleting the last booking would be refused"* — that was true of the
   predicate probed at the time (`newData.exists() || !data.exists()` on the
   `bookings` node, which is false when the node empties). **It does not arise
   here, because no predicate was put on `/bookings` at all** — the grant moved
   down to `$bid`, where a delete is an ordinary child write. Pinned:
   "deleting ONE booking still works".
2. *"Every path not explicitly granted becomes unwritable"* — **real, and it is
   now the model.** The writable surface was enumerated from the source rather
   than guessed: `usePersistence.js` (the bookings diff-write, and the legacy
   array→keyed migration), `revGuard.js` (all twelve rev pairs) and
   `usePresence.js`. Each has a grant and each is exercised by a test.

   **That enumeration was of THIS branch's `src/`, and the DEV database has a
   second writer** — the `wa-sandbox` branch, a parallel Vercel deployment
   forced onto DEV Firebase, which writes `conversations`, `messages`,
   `templates` and `settings/whatsapp`. This version deliberately left all four
   denied, on the grounds that granting them would "pre-decide whether they get
   a rev CAS, which the Rule of law says they must".

   **v17.16.8 closed it by making that decision instead of deferring it** — see
   the section above. The reasoning here is kept rather than deleted because it
   is what the next such call should be weighed against: the objection was never
   to the grants, it was to shipping grants whose CAS shape nobody had thought
   about. Deciding the shape answers it; adding the grants alone would not
   have.

### One code path changed with it

The lazy array→keyed migration (`usePersistence.js`, v15.5.0) wrote the whole
`/bookings` node with `set()` — which is precisely the capability CT-2A-04 is
about, so it could not be excepted. It is a multi-path `update()` now (the old
integer keys nulled, the keyed children written in the same atomic patch), which
the rules permit and which the tests pin from both sides. The path stays
unreachable on PROD; leaving it broken was not an option, because
`arrayShapeRef` holds **every** booking write until the migration echoes, so a
legacy array node would have left the app permanently read-only for bookings.

### Deployment — rules can go FIRST, or at any time

No coordination, and no quiet window. Every client from v16.0.0 onward already
writes only the shapes and paths these rules grant; that is asserted rather than
assumed, by the group "every write shape the app actually performs still
succeeds" plus the thirteen `sanitize`-produced booking shapes already in the
suite.

The migration change is a client-side improvement and is **not** a precondition:
an older client would simply fail that one unreachable write.

1. Paste `database.rules.json` into the Firebase console → Realtime Database →
   Rules → **Publish**. PROD only; `firebase deploy` must never be run from this
   repo (see above).
2. Nothing else.

**Rollback** is re-publishing the previous rules from git
(`git show <commit-before-this-one>:database.rules.json` — the repo carries no
version TAGS, so name a commit or `origin/main`, not `v17.16.6`).

---

## v17.16.1 — the create branch is a real CAS, and fields have shapes

Two changes to `bookings/$bid`, both from the v17.15.7 crash test. **Deploy is
ROLLING-SAFE and needs no app update** — see the order below, which is the
opposite way round from v16.0.0's.

### 1 · A deleted booking can no longer be resurrected (CT-2A-01)

The validate read

```
!newData.exists() || (hasChild('updatedAt') && isNumber(...) &&
                      (!data.exists() || <the CAS>))
```

and the `!data.exists()` disjunct was a hole: once the booking was gone the CAS
branch was never reached, so **any** write carrying a numeric `updatedAt`
recreated it — including an offline device's queued edit naming a
`baseUpdatedAt` that had been deleted. It came back holding its OLD table, so if
that table had been reassigned the day was genuinely double-booked; and in the
commoner case a cancelled party simply reappeared as live with nothing on screen
saying so.

The create branch now requires **`baseUpdatedAt === 0`**, which is exactly what
`stampForWrite` writes when it has no `old` — i.e. a genuine create. A stale
edit carries the deleted version's stamp and no longer satisfies either branch.

### 2 · Field shapes (CT-2A-03, server half)

`name` · `date` · `time` · `size` · `duration` · `status` · `tables` each get a
`.validate`. Every one is **"if PRESENT, must be the right shape"**, never "must
be present" — `sanitize` fills every gap on read, and a required field the app
later stopped writing would be a rejected write in production, which is staff
unable to save.

**Every rule checks TYPE, never FORMAT**, and that is one decision applied
consistently rather than four separate concessions:

- **`status` is a string, not one of the five known values.** An unrecognised
  status is reachable in stored data, and pinning the set would refuse every
  write touching such a booking.
- **`date` and `time` are strings, not patterns.** The first version of these
  rules matched `^[0-9]{4}-[0-9]{2}-[0-9]{2}$` and `^[0-9]{1,2}:[0-9]{2}$`, and
  this version's own `/code-review` found the hazard. `sanitize` guarantees
  these are strings (`b.date || ""`, `b.time || "13:00"`) and never that they
  are well-formed, so a legacy `"31/08/2026"` survives a read and is written
  back on the next save. **`persist` sends one multi-path `update()`, which RTDB
  applies atomically** — so one such booking would reject a whole optimiser
  reshuffle, the retry queue would replay and fail, and staff would be left
  unable to save a day that looks perfectly normal. Type-only still fixes what
  CT-2A-03 reported: `toMins(t)` is `t.split(":")`, which THROWS on a number and
  merely returns NaN on a bad string.
- **Table ids are not checked against the layout.** The layout is editable in
  Settings → Layout, so the rules would duplicate it and go stale.

Checking formats is a separate decision and needs evidence of what PROD actually
holds — not a guess committed to a file deployed by hand with no staging. On
ROADMAP.

### Deployment — rules can go FIRST, or at any time

Unlike v16.0.0 (app first) and v15.5.0 (a hard cutover), this needs no
coordination: **every client from v16.0.0 onward already writes the shapes and
stamps these rules require.** That is asserted, not assumed —
`tests/rules/database-rules.test.js` runs thirteen booking shapes produced by
the app's own `sanitize` (walk-in, anonymized, pending, no tables, no date, no
time, mega-combo, recurring occurrence, joined phone-less guest, …) through the
real rules and requires every one to be accepted.

1. Paste `database.rules.json` into the Firebase console → Realtime Database →
   Rules → **Publish**. PROD only; there is no CLI step, and
   `firebase deploy` must never be run from this repo (see above).
2. Nothing else. No app refresh, no quiet window.

**Rollback** is re-publishing the previous rules from git
(`git show <commit-before-this-one>:database.rules.json` — see the note in the
v17.16.7 section: `v17.16.0` is not a tag and does not resolve).

**One code path changed with it.** `usePersistence`'s lazy array→keyed migration
(v15.5.0) wrote each child with `updatedAt` and no `baseUpdatedAt`, so the new
create branch would refuse it. It now writes `baseUpdatedAt: 0`. The path is
unreachable on PROD — the node has been keyed since v15.5.0 and the branch is
gated on `Array.isArray` — but a recovery path left knowingly broken is how a
service is lost years later, by someone who reads the code and believes it
works.

### Two findings this version does NOT fix, and why

**CLOSED IN v17.16.7** — see that section above; what follows is the record of
why v17.16.1 could not close them, and it is still the reason the fix had to be
a restructure rather than an added rule.

Both need the same structural change and neither can be fixed by adding a rule.

- **CT-2A-04** — an authenticated client can delete the entire `/bookings` node
  in one call.
- **CT-2A-06** — a whole-node `remove()` bypasses the rev CAS (node gone, rev
  left behind), which `revGuard.js` and CLAUDE.md both used to say was
  impossible. Those claims are corrected in this version.

**RTDB write permission cascades from the root `.write` and cannot be revoked
lower down** — measured against the emulator: a child `.write: false` on
`bookings` does *not* deny the delete. Closing either finding means removing
`".write": "auth != null"` from the root and granting it per path, which was
also measured and carries two hazards:

1. **Deleting the last booking would be refused.** The natural predicate is
   `newData.exists() || !data.exists()`, and removing the only booking empties
   `/bookings`, so `newData.exists()` is false.
2. **Every path not explicitly granted becomes unwritable.** `presence` fails
   immediately in the probe — the one node this repo documents as deliberately
   having no rules of its own.

Both sit inside the documented single-restaurant trust model. See ROADMAP.

---

## v17.6.0 addition — `settings/users/$uid/prefs` rev pair (per-user preferences)

v17.6.0 adds an **eighth** settings node, and the first that is **not
restaurant-wide**: `settings/users/{uid}/prefs` (`useUserPrefs.js`), holding the
five preferences that now follow the signed-in account across devices — theme,
reduce animations, Plan zoom & pan, lock navigation, split view on/off. (App
width, the four Timeline zoom values and the saved split layout stay per-device
in `localStorage` by design.)

It is guarded by the same revision-CAS pattern as every other whole-node
collection, with the pair nested one level deeper: a `prefsRev` sibling
**inside each `$uid`**, so two accounts can never contend on one revision.
`writeWithRev` builds a root multi-path `update()` keyed by the full path, so a
nested path needs no code change.

**`$uid` is a wildcard, not a per-user access rule.** The top-level
`auth != null` read/write still applies, so any signed-in staff member can in
principle write another's node — same trust model as every other node in this
single-restaurant app (everyone can already edit the layout and every booking).
If that ever needs tightening, add `".write": "$uid === auth.uid"` here.

Deploy is **rolling-safe, app first, rules second**: until the pair is pasted
the node simply has no per-node rule (the root auth rule still applies), so a
v17.6.0 app writes it fine and an older app never touches it. Paste the updated
`database.rules.json` to DEV, toggle any of the five settings and verify
`settings/users/{your-uid}/prefsRev` counts up from 1, then PROD.

Note that v17.6.0's OTHER new setting — the separation between bookings — needs
**no rules change at all**: it is two extra fields on the existing
`settings/bookingDefaults` node, which already has its rev pair.

## v16.3.0 addition — `recurring` rev pair (7th collection)

v16.3.0 adds a **seventh** persisted collection, the top-level `recurring` node (standing /
weekly booking rules, `useRecurring.js`), guarded by the same revision-CAS pattern: a
`recurringRev` sibling and a rule pair identical to `waitlist`/`waitlistRev`. The recurring
node stores only the RULES; the generated occurrences are normal `/bookings/{id}` children
(stamped `recurringId` + `recurringDate`) already covered by the per-`$id` CAS rule — no new
booking rule is needed. Deploy is **rolling-safe, app first, rules second**: until the pair is
pasted, `recurring` has no per-node rule (the root auth rule still applies), so a v16.3.0 app
writes it fine (`writeWithRev`) and an old app never touches it. Paste the updated
`database.rules.json` to DEV, verify a "Repeat weekly" booking (or a Settings → Standing
bookings edit) counts `recurringRev` up from 1, then PROD.

## v16.1.0 addition — `settings/bookingDefaults` rev pair

v16.1.0 adds a **fifth** settings node, `settings/bookingDefaults` (default booking-duration
tiers + running-late thresholds, `useBookingDefaults.js`), guarded by the same revision-CAS
pattern: a `bookingDefaultsRev` sibling and a rule pair identical to `optimizer`/`optimizerRev`.
Deploy is rolling-safe and the order is the same as v16.0.0: **app first, rules second** —
until the pair is pasted, the node simply has no per-node rule (the root auth rule still
applies); once pasted, a v16.1.0 app writes it correctly (`writeWithRev`) and an old app
never writes it at all. Paste the updated `database.rules.json` to DEV, verify a Settings →
Booking-durations / Running-late save counts `bookingDefaultsRev` up from 1, then PROD.

## What the rules do (v16.0.0 — TRUE compare-and-swap, all collections)

Motivated by the **2026-07-05 incident**: a laptop asleep at home woke and wrote its old
snapshot over a night of tablet status changes. The v15.5.0 rule only required a booking's
`updatedAt` to be **greater** than the stored one — and a stale device stamps writes with its
current wall clock, which is always greater. Greater-than is last-writer-wins, not staleness
protection. The v16.0.0 rules make every write prove **it was based on the data it is
overwriting**:

- **`bookings/$bid`** — each written child now also carries **`baseUpdatedAt`**: the
  `updatedAt` of the version the device based its write on (its last server echo of that
  booking). Overwrites require `baseUpdatedAt === stored updatedAt` (AND the stamp still
  advances). A device holding a stale copy — sleep/wake, zombie socket, offline-queue flush —
  is **rejected** no matter what its clock says; the app's existing rejection recovery
  (resync + replay user intent on fresh data, v15.4.0–15.7.0) takes over. Creates (no stored
  child) need only the stamp; deletes stay unconditional (a multi-path `null` cannot carry a
  base — documented residual; deletes are explicit user actions).
- **Every whole-node collection** — `tableBlocks`, `waitlist`, `reminders`, `reminderFires`,
  and the four `settings/*` nodes — gets the proven **v15.3.0 revision CAS**: a sibling
  `<name>Rev` integer, written atomically with the node (`update({node, nodeRev: base+1})`,
  `src/lib/revGuard.js`), and a rule pair rejecting any write whose rev is not exactly
  `stored+1`. A stale device's rev is behind, so its overwrite (or wipe — an empty array
  deletes the node, whose own `.validate` is skipped, but the **rev child's** rule still
  gates the atomic update) is rejected; the SDK's rollback echo restores its local state.

## ⚠️ Deployment (v16.0.0) — app FIRST, rules SECOND (rolling-safe)

Unlike v15.5.0 this is **not** a hard cutover, but order still matters:

1. **Merge + deploy the app.** New writes carry `baseUpdatedAt` + the rev bumps; the
   **current** rules accept both (extra fields are ignored; the whole-node collections have
   no rules yet). Devices can be refreshed at leisure at this stage.
2. **Refresh every device** (tablet + laptops + phones). Once the new rules are live, a
   pre-v16.0.0 tab's writes are rejected (no `baseUpdatedAt`, no rev bump) — that IS the
   protection working, but refreshing first avoids nuisance rejections.
3. **Apply the new rules to DEV** (console → Rules → paste `database.rules.json` → Publish).
   Verify on localhost: a normal edit/status change saves; blocks/waitlist/reminders/settings
   writes create their `<name>Rev` siblings at 1 and count up; a forced stale write (wrong
   base/rev) is rejected and the app self-recovers. Keep the prior rules text to revert.
4. **Apply to PROD** at a quiet moment. Confirm one real edit on each device type.

**Rollback:** paste the v15.5.0 rules back (git history of `database.rules.json`, commit
`fe75308`) — the app keeps writing `baseUpdatedAt`/revs, which the old rule ignores. No data
or shape change is involved; the rev siblings are harmless extra nodes.

---

# Historical: v15.5.0 rules (superseded by v16.0.0 above)

## What the rules do (v15.5.0 — per-booking-node conflict protection)

`bookings` is now stored as a **keyed object** `/bookings/{id}` — one child per booking,
not a single array (see `usePersistence.js` → "per-booking-node write model"). A single
per-child `.validate` rule enforces an optimistic, **per-booking** stamp check:

- **`bookings/$bid`** may be written only if either it's a **delete** (`!newData.exists()`),
  **or** the new value carries a numeric `updatedAt` that is **strictly greater** than the
  one currently stored (a create, where none exists yet, is allowed). A write whose
  `updatedAt` is stale (≤ the server's) — i.e. an out-of-order / behind write to the **same**
  booking — is **rejected**.

Because each booking lives at its own path, two devices editing **different** bookings (even
both offline) write disjoint paths and Firebase **merges** them — there is no whole-array race
to lose a write. Only concurrent edits to the **same** booking contend, and the stamp rule
resolves those deterministically (the later write wins; the rejected one resyncs + replays on
fresh data — `usePersistence.js`'s v15.4.0 auto-retry).

This **replaces** the v15.3.0 global `bookingsRev` compare-and-swap. The app no longer writes
`bookingsRev`; the legacy node (if present) is ignored and may be left in place or deleted.

`tableBlocks`, `reminders`, `reminderFires`, and the four `settings/*` nodes are unchanged
(they inherit the root `auth != null` rule) — only `bookings` carries the per-child stamp rule.

## ⚠️ Deployment — this is a HARD CUTOVER (not a rolling deploy like v15.3.0)

The new app and the **current (v15.3.0) rule are mutually incompatible**, so unlike v15.3.0
there is no overlap window where both old and new clients can write:

- **Old rule live + new (v15.5.0) app** → the new app's per-child writes don't bump
  `bookingsRev`, so the v15.3.0 rule **rejects** them.
- **New rule live + old (≤v15.4.0) app** → the old app's whole-array write has no `updatedAt`
  on its children, so the new rule **rejects** it.

Reads are unaffected throughout (data stays readable); only writes are gated. So cut over at a
**quiet time with a single active device**, minimising the window:

1. **Merge v15.5.0 → Vercel deploys.** Do **not** refresh devices yet — a device on v15.5.0
   can't write until the rule is swapped. Old devices keep working normally under the old rule.
2. **Test on DEV first.** In the DEV Firebase console, paste `database.rules.json`, Publish.
   On localhost (DEV), exercise the app: first load **migrates** the array to keyed children
   (watch the console / Realtime DB tree go from `0,1,2…` to `{id}` keys); a normal edit
   succeeds; a forced-stale write (older `updatedAt`) is rejected. Keep the prior DEV rules
   to revert.
3. **Cut over PROD at a quiet time, one device active.** In the PROD console paste
   `database.rules.json` → Publish, **then immediately hard-refresh** that device to v15.5.0.
   Its first load runs the one-time migration (array → `/bookings/{id}`). Confirm a real
   booking edit saves.
4. **Refresh every other device** (tablet + any laptops/phones) to v15.5.0 right after. Until a
   device is on v15.5.0 its writes are rejected (reads still fine), so don't leave one behind.

**Rollback:** paste the previous rules back (the v15.3.0 `bookings`/`bookingsRev` `.validate`,
or the bare `{ ".read": "auth != null", ".write": "auth != null" }`) and Publish. The keyed
`/bookings/{id}` data is still readable by every app version (`sanitizeAll` handles both
shapes), so a rollback loses only the per-booking server check, not data — but note that once
migrated, the node stays keyed (a v15.4.0 client would read it fine and resume whole-array
writes, which the bare rule allows).

## Migration

The first v15.5.0 client to load a legacy **array**-shaped `/bookings` writes it back **once**
as a keyed object (`usePersistence.js`, gated on `migratedRef` + connected). The echo returns
as an object, so it never loops. Booking ids (`genId()` = base-36, `[0-9a-z]`) are
path-safe child keys. Until the keyed shape echoes, per-child writes are **held**
(`arrayShapeRef`) so a string key is never mixed into the integer array. No booking field
changes shape — only a numeric `updatedAt` is added (carried through `sanitize`).


---

## v18.0.0 session 11 — `/activity`: clearing a range, and the floor that moved out of the rules

**This is a deliberate weakening, recorded as one.** Everything else in this
file tightens a guarantee; this loosens the strongest one the activity log had.

Patryk asked for the log to offer *"remove by date or a range of dates"*. Until
now the delete arm of `/activity/$eid`'s `.write` carried a twelve-month floor:

```jsonc
(!newData.exists() && data.exists()
  && data.child('at').val() < now - 31536000000      // ← gone in session 11
  && …settingsAdmin…)
```

That floor is what made the log **tamper-evident by construction** — not even an
admin could quietly remove last night. It cannot coexist with the feature,
because the rule cannot tell a retention prune from a deliberate clear: they are
**the same operation on the same node**, and a rule sees the operation, not the
button that started it.

So the floor moved from the rules into the app (`ACTIVITY_RETENTION_DAYS`), and
a compensating record took its place: a clear writes a log line naming the range
and the count (`clearedEntry`, `lib/activity.js`), written **after** the deletes
so its own server `at` falls outside the range it reports. Be exact about what
that buys — **tamper-evident for one pass, not tamper-proof**: the line is
itself deletable by the next clear. The screen says as much rather than implying
more, and so does this paragraph.

### What did NOT change, and is now asserted rather than implied

- A **staff account still cannot delete anything**, however old.
- An **admin denied `settingsAdmin`** cannot either.
- The **whole node still cannot be wiped in one call**: `activity` carries no
  `.write` of its own — only `$eid` does — and permission cascades DOWN, never
  UP. This is CT-2A-06 still holding, and it is what makes a clear something the
  app can count, report and log rather than one irreversible call.

### A multi-path delete is allowed, and that was measured

`clearActivityRange` sends **one `update()` of nulls per batch** rather than N
`remove()` calls. Whether the rules permit that is not obvious — the grant is on
`$eid` and the update is addressed to `activity` — so the suite asks the
emulator directly, and gets **yes for an admin, no for a staff account**. Both
halves are asserted: without the second, "the batch works" would be a statement
about convenience rather than about permission. CT-2A-06 exists in this repo
because someone once reasoned about where RTDB evaluates a rule instead of
running it.

### Deployment — rules FIRST this time, and that is the exception

Every other change in this file is app-first/rules-second, because the app's new
writes are refused harmlessly by the old rules until they land. **This one is
the other way round.** The app ships a *Clear this range* button that the old
rules refuse, so between the two deploys an admin sees a control that does not
work.

Measured on DEV before this was written: the clear was denied
(`update at /activity failed: permission_denied`), the app correctly claimed
nothing and wrote no "cleared N entries" line — and showed the user nothing
either, which read as a dead button. The refusal is now reported on screen
("The server refused. An admin can clear the log only once the updated database
rules are deployed."), so the intermediate state is legible rather than
mysterious. Deploying the rules first avoids it entirely.
