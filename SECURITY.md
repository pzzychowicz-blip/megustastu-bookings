# Security — headers, CSP, and Firebase access

Operational notes for the app's security posture. Companion to
`database.rules.json` / `database.rules.README.md` (the Realtime Database rules).

---

## 1. HTTP security headers (`vercel.json`)

`vercel.json` sets response headers on every route, in two rules: the app's, and the
`/wa-connect` page's, whose policy adds Meta's SDK (v18.9.0). Vercel
applies them to the deployed site only — **they do NOT apply to
`npm run dev` on localhost**, so local development is unaffected.

**Enforced** (safe, no app impact):

| Header | Value | Purpose |
|---|---|---|
| `X-Frame-Options` | `DENY` | Anti-clickjacking (no framing). |
| `X-Content-Type-Options` | `nosniff` | Block MIME sniffing. |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | Don't leak full URLs off-site. |
| `Strict-Transport-Security` | `max-age=31536000` | Force HTTPS for a year. |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()` | Disable APIs the app never uses; opt out of FLoC. |

And every answer from `/api` carries `Cache-Control: no-store` (v19.0.0): what the server
functions answer is customers, and Vercel's default lets a browser keep it.

**Enforced since 2026-07-24** (shipped report-only first per the plan; flipped
after verifying on production: `curl -I` showed all headers live, the deployed
inline-script hash matched the pinned `sha256-…` byte-for-byte, and a static
scan of the built bundle found no `eval`, no worker instantiation, no external
fonts/images, and every network endpoint covered by `connect-src`):

- `Content-Security-Policy` — the full policy below.

### CSP directives, and why each is what it is

- `script-src 'self' 'sha256-…'` — the Vite module bundle is same-origin
  (`'self'`); the **one inline `<script>`** (the no-flash theme init in
  `index.html`) is pinned by **hash**, so `script-src` never needs the much
  weaker `'unsafe-inline'`.
- `style-src 'self' 'unsafe-inline'` — the app is inline-style-based
  (thousands of `style={…}` props; the stylesheet itself has been a hashed
  `src/index.css` asset since v17.15.1, no longer a `<style>` block in
  `index.html`); `'unsafe-inline'` for **styles** is unavoidable and low-risk.
- `connect-src` — sign-in (`identitytoolkit.googleapis.com`), its token
  (`securetoken.googleapis.com`) and the databases
  (`wss://*.europe-west1.firebasedatabase.app`: the SDK is sent on from a database's
  address to a server in the same domain). Narrowed in v19.0.0 from every
  `googleapis.com` host and every Firebase database there is, which was somewhere to
  send the bookings for any script that got into the page. **A restaurant whose
  database is in another region adds its domain here**, and `tests/csp.test.js` fails
  until it does.
- `img-src 'self' data: blob:` and `media-src 'self' blob:` (a WhatsApp photo or voice
  note is a blob URL) · `font-src 'self'` (system-font stack, no web fonts)
  · `frame-src 'none'` (since v19.0.0: sign-in is email and password, and it starts
  without the SDK's popup code, the only thing here that would open a frame) ·
  `object-src 'none'` · `base-uri 'self'` · `form-action 'self'` ·
  `frame-ancestors 'none'`.

### If you change the inline no-flash script

The CSP hash is computed over the **exact bytes** of the inline `<script>` in
`index.html`. Editing that script (e.g. new localStorage keys) changes the
hash. **The CSP is now ENFORCED — a stale hash breaks the theme no-flash script
in production.** Recompute it in the same PR as any edit to that script:

```bash
npm run build
node -e 'const fs=require("fs"),c=require("crypto");const m=fs.readFileSync("dist/index.html","utf8").match(/<script>([\s\S]*?)<\/script>/);console.log("sha256-"+c.createHash("sha256").update(m[1],"utf8").digest("base64"))'
```

Paste the printed `sha256-…` into `vercel.json`'s `script-src`.

### If the enforced CSP ever blocks something legitimate

Symptom: a red `Refused to load/connect …` console error naming the directive.
Fix: add the origin to that directive in `vercel.json` and redeploy. As an
emergency rollback, rename the key back to
`Content-Security-Policy-Report-Only` — the app works again immediately while
you diagnose.

---

## 2. Who can read and write the database

Rewritten for v18.0.0 on 2026-09-23. The earlier version described a single
`".read"/".write": "auth != null"` pair for the whole database, which stopped being
true in v16.0.0 for writes and never covered roles, the server tier or WhatsApp.

**Reads: every signed-in account can read everything.** `.read` is `auth != null`
at the ROOT, and read permission cascades down and cannot be revoked at a child. So any
account that can sign in reads every booking and phone number, the vouchers, the
activity log, roles and invites, and (once WhatsApp is live) every conversation and
message. This is why nothing secret may ever be stored in the database, and why the
item below is still the most important one.

1. ✅ **Self-signup is disabled.** Verified by Patryk on 2026-07-24 (Firebase Console →
   Authentication → Settings → *User actions*). Without it, anyone could register
   through the Identity Toolkit API and read the whole database, because the app having
   no sign-up screen does not close the API. **If the Auth configuration is ever reset,
   check this first.** (`api/_lib/env.js` makes the same point from the server side:
   Firebase's DEFAULT is signup on, so "has a token" is not "is staff".)

**Writes are granted per path, never globally.** There has been no root `.write` since
v17.16.7. Every writable node carries its own grant, and every write proves it was based
on the data it replaces: a per-child compare-and-swap for `bookings`, `vouchers`, `roles`
and `invites`, or a `<name>Rev` +1 pair for whole-node collections. `activity` is
append-only and bound to its author, and `presence` is per-connection.
`database.rules.README.md` has every node.

**Roles (v18.0.0).** Each account has a level and capability grants at `/roles/$uid`.
The rules gate eight capabilities: `settingsWrite`, `settingsAdmin`, `hoursEdit`,
`layoutEdit`, `reminderManage`, `recurringManage`, `bookingDelete` and
`customerDelete`.
**`settings/admin.enforceRoles` is ON in production.** All six deploy steps were done
(confirmed by Patryk, 2026-09-23). An account with no role row reads as staff. **One
capability has no rule behind it: `dataExport`** (Download backup). The file is built
from reads, and reads cannot be restricted per account (above), so hiding the button is
the whole of that control.

2. **(Optional, defence in depth) Restrict READS to accounts with a role row**, e.g.
   root `.read`: `auth != null && root.child('roles').child(auth.uid).exists()`. Every
   real account has had a row since v18.0.0, so this would be the read-side twin of the
   role gates. It is not done, and it needs its own design: a new account writes its
   row as the app loads, and every listener would fail until that write lands. Test in
   the emulator and on DEV before PROD.

**The server tier (`api/`, v18.0.0).** Production routes eight functions (four until
v18.8.0; `api/CLAUDE.md` has each one): `wa-inbound`, `wa-send`, `wa-recheck`,
`wa-config`, `wa-media`, `wa-prune`, `wa-onboard` and `wa-usage`. They write through
**firebase-admin, which bypasses the security rules entirely**, so their gates are in
code:
- `wa-send`, `wa-recheck`, `wa-config`, `wa-media`, `wa-onboard` and `wa-usage` verify a
  Firebase ID token (`verifyStaffToken`, `api/_lib/rtdb.js`). When sending live, or when
  pointed at any database but DEV, they also require the account's email to be on
  `WA_STAFF_EMAILS` (`requireStaffAllowList`, `api/_lib/env.js`). `wa-onboard` then
  asks for an admin and `wa-usage` for the `waCostView` capability, both read from
  `/roles` on the server.
- `wa-inbound` is a public webhook and checks Meta's HMAC signature
  (`api/_lib/meta.js`). `WA_ALLOW_UNSIGNED=1` switches that check off, so it belongs
  to the local harness and to no Vercel project.
- `wa-prune` is called by Vercel Cron and answers only to `CRON_SECRET`.
- Keys (the Meta token, the Gemini key, the service account) live in the deployment's
  environment variables and never in the database. Nor in an answer or a log line: a call
  that fails is reported in the app's own words, never in `fetch`'s, whose message quotes
  a header it refuses (Meta's bearer, v19.0.0) and whose URL holds the key (Gemini,
  v18.14.1).
- The simulator's endpoints are left out of production deployments by `.vercelignore`,
  and return 404 unless `WA_SIM_ENABLED=1`.

---

## 3. Personal data (GDPR)

An EU business (Fuerteventura, Spain). What the app keeps about people, and where:

| Where | What | Kept for |
|---|---|---|
| `bookings` | guest names, phone numbers, free-text notes (allergies, occasions), history | **no automatic purge** (an auto-erase was investigated and dropped) |
| `vouchers` | free-text `notes`, and `issuedBy` (the issuing account's email) | never deleted, only voided (the code is the key) |
| `activity` | every entry's author (`uid`, `email`). Guest names are never stored, except a DELETED booking's `subject` and `guestKey`. A `crash` entry holds an error's text with numbers, addresses and quoted values masked, code positions, the view and a device label, and no guest data (`src/lib/crash-report.js`) | pruned after `settings/admin.activityRetentionDays` (default 365, at most 3650) |
| `conversations`, `messages` (WhatsApp, when the module is on) | the guest's phone number (the key) and message text, up to 4,000 characters per message; a photo's, voice note's or document's Meta id and name (the file itself is never stored, Meta keeps it 7 days received, 30 sent; a device that shows one does not keep it either since v19.0.0, where the browser's cache held it for a day) | **12 months, daily prune** (v18.8.0): `api/wa-prune.js`, a Vercel Cron at 04:00 UTC behind `CRON_SECRET`, deletes each message older than `settings/admin.waRetentionDays` (default 365, at least 30, at most 3650) and a conversation whose last message is. The privacy notice states 12 months. Without `CRON_SECRET` the prune refuses to run (503) |
| A device's unsent changes (v19.3.0; localStorage, `mgt-unsent:*`) | the bookings, waitlist parties, table blocks and vouchers a change touched, before and after it: names, phones, notes | until the server has the change, usually under a second; with no connection, until it returns or somebody discards it. Log out asks and then clears that person's |
| Download backup | the database on a device: the whole of it since v18.1.1, partial before that | as long as the file is kept. Treat it as the database |

**Where data leaves Firebase** (the database itself is Google Firebase, in
`europe-west1`; the server functions that read and write it run in Paris since v19.0.0,
`cdg1` in `vercel.json`, and in Washington before):
- **Meta (WhatsApp Cloud API):** every WhatsApp message, in both directions.
- **Google (Gemini API):** in live parse mode (`WA_LLM_MODE=live`), the first 1,000
  characters of each inbound message (`WA_PARSE_TEXT_LEN`), plus up to 12 recent
  messages of the conversation on a re-check, go out to be parsed.
- **Vercel (function logs):** since v18.3.1 the parse and re-check log lines carry no
  guest content outside a sandbox deployment (`WA_SIM_ENABLED=1`): the message's length,
  the parse's intent, language, confidence and preference, and the NAMES of the fields
  it filled. A sandbox still logs the first 200 characters and the full result, which
  holds `notes` (allergies, wheelchair needs: health data, GDPR Art. 9), so a sandbox
  must never receive real guests' messages. Vercel's log retention applies: one hour,
  since hosting stays on the Hobby plan (decided 2026-10-30).

**Right to erasure.** Settings → Customers → **Delete customer & all data**
anonymizes that guest's bookings (name → "Data removed", phone, notes and history
wiped, statistics kept), redacts their entries in the activity log and, since
v18.3.1, deletes their WhatsApp `conversations/<phone>` and `messages/<phone>`, whether
the module is on or off. A guest who wrote on WhatsApp from a number that no booking
of theirs carries is not reached by it; delete that conversation from the Inbox.

**Access:** every signed-in account sees every customer's data (§2). That's acceptable
for one small team, but it's a decision, not an accident: on 2026-10-30 Patryk decided
it stays for WhatsApp go-live too, so there is no per-role read scope to build first.

The public `/privacy` page Meta requires draws on this section.

---

## 4. This repository is public

The code, the incident notes in `REFACTOR_LOG.md` and its archive, and the rules
reasoning in `database.rules.README.md` can all be read by anyone. `LICENSE` calls the code
proprietary and published for reference only (since v18.4.10; it said "confidential"
before), which is a statement about rights and does not make the contents private.
Keep that in mind when writing either.

- **No secrets are in the tree or the history.** Scanned on 2026-09-23 for private
  keys, Meta and GitHub tokens, and Gemini key values: none. Scanned again on
  2026-11-10, every commit on every branch and all 168 pull requests' heads, with the
  same answer. The two Firebase web
  `apiKey`s (`src/firebase.js` for DEV, `src/tenants/mgt.js` for PROD) are public by
  design, since they ship in every browser bundle. Access is controlled by §2, not by
  the key. GitHub's secret scanning lists exactly those two, as open alerts.
- **No package may run a script when it is installed** (v19.0.0). `package.json`'s
  `allowScripts` answers no for the three that have one: Firebase's writes a default config
  this app does not use, protobufjs's prints a warning, and fsevents ships built. npm 12
  blocks an undecided one by itself and npm 11 ignores the field, so it is also the place a
  new dependency's script is decided (`tests/install-scripts.test.js` fails until it is).
- **Three settings the repository cannot show, open since the 2026-11-10 review.** Each
  is a console check, and each decides whether something above holds:
  1. **DEV Firebase: is self-signup off, and anonymous sign-in?** Item 1 of §2 was
     verified for PROD only. The sandbox is a public address on DEV, and while its
     sends are mock its endpoints take any signed-in DEV account, so an open signup
     there lets anyone read the DEV database and spend the sandbox's Gemini key.
  2. **Is each browser key restricted to the APIs Firebase needs** (Credentials → the
     key → API restrictions)? The referrer list below does not stop a request made
     outside a browser. If the Gemini API is enabled in the same Google Cloud project
     as either Firebase project, an unrestricted web key can call it.
  3. **Vercel:** `WA_ALLOW_UNSIGNED` on neither project, `WA_SIM_ENABLED` not on
     production.
- **The local harness listens on this machine only** (`scripts/wa-backend-dev.mjs`,
  since 2026-11-10). Its webhook is unsigned and it holds the DEV service account, so
  the LAN is an opt-in (`npm run wa:backend -- --host`), and a request from a web page
  on any other origin is refused.
- **Hardening, decided 2026-10-08: restrict each browser key by HTTP referrer**, the
  DEV key first and PROD after a week on DEV shows nothing. The step is Patryk's
  (Google Cloud console → the project → APIs & Services → Credentials → the key named
  "Browser key (auto created by Firebase)" → Application restrictions → Websites).
  What the restriction can and cannot do: it stops the key being used from a page on
  another origin. It is not access control (§2 is), and a request made outside a
  browser can send any `Referer` it likes.

  **What carries the key.** Sign-in (`identitytoolkit.googleapis.com`) and the hourly
  token refresh (`securetoken.googleapis.com`). So a wrong list refuses a new sign-in
  at once, and a device already signed in can keep working until its token is next
  refreshed, up to an hour later. A check that only looks at a signed-in device in the
  first minutes proves nothing.

  **The DEV key's list, APPLIED** (project `megustastu-bookings-dev`; worked out
  2026-10-09 from what runs against DEV: every `npm run dev`, the tablet's DEV tab over
  `adb reverse`, the simulator's web clips, and the sandbox deployment; in place by
  2026-10-15). Google's rule is two per host, the bare host and the host with `/*`, and
  an entry with no port matches every port, so one pair covers 5173, 5176, 5179 and the
  rest:

  ```
  localhost
  localhost/*
  megustastu-bookings-wa-sandbox.vercel.app
  megustastu-bookings-wa-sandbox.vercel.app/*
  megustastu-bookings-dev.firebaseapp.com/*
  http://192.168.1.34:5179/*
  ```

  The last two were added after the first four. `firebaseapp.com` (2026-10-14) is the
  page a password-reset link opens: the app signs in with email and password only
  (`LoginScreen.jsx`), but without it every reset link said "expired or already used".
  The LAN address (2026-10-18) lets Patryk's iPhone sign in to a dev server started
  with `--host` on port 5179; it is bound to the Mac's current LAN IP. Probed
  2026-10-18 (a sign-in with an unknown email, the `Referer` set by hand:
  `EMAIL_NOT_FOUND` is allowed, "Requests from referer … are blocked" is refused): all
  six pass, `127.0.0.1:5173` and an outside origin are refused.

  Not listed, on purpose: `127.0.0.1` (only the emulators of the rules suite and the
  browser tests use it, with no key), and the sandbox project's per-deployment URLs (a sign-in from one of those is
  refused, which is the intent). Google's page documents the port rule and the two
  entries per host; it does not mention `localhost` as a website entry at all, which
  is one more reason DEV goes first.

  **Checking it** (the order matters): save, wait five minutes, then SIGN OUT and sign
  in again at `localhost:5173` and at the sandbox address. Then leave one of them open
  for over an hour and confirm it still saves. If either fails, set Application
  restrictions back to "None": that undoes it.

  **The PROD key's list, APPLIED** (project `megustastu-bookings`, 2026-10-25, a week
  after DEV's list settled): `megustastu-bookings.vercel.app`,
  `megustastu-bookings.vercel.app/*` and `megustastu-bookings.firebaseapp.com/*`, the
  last for password-reset links, as on DEV. Checked the way DEV was, plus one reset
  sent and opened: sign-out and sign-in, the reset, and a save more than an hour later
  all passed, a probe from the live origin was allowed and one from `example.com` was
  refused (403 `API_KEY_HTTP_REFERRER_BLOCKED`). An allowed probe answers
  `INVALID_LOGIN_CREDENTIALS` here, not `EMAIL_NOT_FOUND`: PROD has email-enumeration
  protection and DEV does not. The list leaves out Vercel's preview addresses, as DEV's does,
  so a preview can load and not sign in. A preview is also on the DEV database since
  v19.0.0 (`src/firebase.js`); until then it was on PROD (the stray-preview incident
  behind the never-push rule). The Vercel project had no custom domain on that
  date: a new domain goes on this list before it goes live.
- **Keep personal data out of it:** no backup files, exports or screenshots with real
  guests. That includes GitHub Actions artifacts and logs, which are public on a public
  repository.

---

## 5. PIN login on a shared device (v19.0.0)

A PIN says WHO is at a shared device. It is not what protects the data: that is each
person's own Firebase sign-in, which the device keeps (IndexedDB, one named app per
person, `mgt-pin-<uid>`), and a PIN unlock really switches the account, so §2's rules
and the activity log see the right person. What to do about a lost tablet, a forgotten
PIN or a leaver is `RUNBOOK.md` §6.

- **What the lock holds against: a person at the device, through the app.** Nothing of the
  app is on screen, everything under the cover is `inert` (a screen reader and Find in page
  get nothing), no key reaches it and nothing prints. `/wa-connect`, on the same origin and
  with the same sign-in, asks the lock too. Printing, the modals under the cover and
  `/wa-connect` were the three findings of the security review, fixed in this version:
  **a new page on this origin, or anything portalled to `<body>`, has to ask as well.**
- **What it does not hold against: the device's storage.** The sign-ins are on its disk, as
  in any browser left signed in, so developer tools, USB debugging or a copy of the disk are
  past the lock. The tablet's own screen lock is what stands there, and a lost tablet means
  a new password for everybody on it: signing out on another device revokes nothing here.
- **The PIN is never stored**, on the device or in the database. The device keeps a salted
  PBKDF2-SHA256 value (16-byte salt, 100,000 rounds) in localStorage. It must never go in
  the database, where every account reads everything (§2) and 10,000 PINs fall to anyone who
  holds the value. The fifth wrong try pauses 30 seconds, each one after doubles it up to 15
  minutes, and the fifteenth clears the PIN. The count and the clock are the device's, so
  this stops a person guessing at the pad and not a program that can write its storage.
- **A manager's approval covers one action** (`lib/approval.js`). Where the rules ask the
  right of `auth.uid` (Delete booking, and a standing booking's skipped week) the write goes
  over the approver's own connection. The other approvable rights were client-side before
  PIN login and still are: §2 lists the eight the rules hold.
- **Known and accepted:** offline nothing locks by itself (Patryk: service goes on); and what a
  device says about itself in `presence` is that account's own word, so the list of PIN
  devices is information and not a control.
- **Not a page's to change: what a waking tablet shows first.** A kept picture of the screen
  from when it went off (Android's or Chrome's) is up for about half a second to a second
  (filmed: 0.5s and 0.8s) before the page may draw, and the page's first frame is the lock. A
  change the page makes as it is hidden is not in that picture. A device locked BEFORE its
  screen goes off shows the lock there too.
