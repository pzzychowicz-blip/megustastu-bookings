// src/firebase.js
// Environment-aware, tenant-selected Firebase initialisation.
//   npm run dev    (import.meta.env.DEV === true)  → the shared DEV project
//   npm run build  (import.meta.env.DEV === false) → the SELECTED TENANT's project
//   a Vercel PREVIEW build (v19.0.0)               → the shared DEV project
//   the browser tests' own dev server (v19.3.0)    → an emulator on this machine
//
// This split exists so local development and Claude Code sessions
// never write to the production database. The Spark plan has no
// automatic backups; isolating dev writes is the only safety net.
//
// ── v18.0.0 phase 2: the tenant layer ────────────────────────────────────────
// `VITE_TENANT=<slug>` selects a module under `src/tenants/`, each exporting
// `{ firebaseConfig, profile }`. Absent, it is `mgt` — so an unset env var
// builds exactly what this file built before, which is what makes the
// generalisation invisible to the one tenant that exists.
//
// **The DEV/PROD split is preserved exactly and comes FIRST.** `isDev` is
// resolved before the tenant is consulted, and in DEV the tenant's config is
// not read at all: there is ONE dev sandbox shared by every tenant, so
// localhost can never reach any restaurant's production database however
// `VITE_TENANT` is set. The tenant selection changes which PROD project a BUILD
// points at, and nothing else.
//
// An unknown slug THROWS rather than falling back, and so does a tenant module
// of the wrong shape. A typo'd tenant that silently resolved to MGT would point
// one restaurant's build at another restaurant's live bookings — the one failure
// mode this layer must not have, and the boot watchdog in index.html turns the
// throw into a visible message. See the `hasOwnProperty` note at the lookup:
// the first version of that guard was bypassable by five inherited keys.
//
// Note on API keys: Firebase web API keys are NOT secrets — they
// identify the project, they don't authorise access. Database Rules
// are the actual security layer. Hardcoding both configs is safe.

import { initializeApp } from "firebase/app";
import { getDatabase, forceWebSockets } from "firebase/database";
import {
  initializeAuth, connectAuthEmulator, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence,
} from "firebase/auth";
import * as mgt from "./tenants/mgt";

// Statically imported and statically keyed, deliberately: a build-time map is
// something the bundler, `grep` and a reader can all see through, where a
// dynamic import would hide which tenants exist. Adding a restaurant is a new
// module plus a line here.
const TENANTS = { mgt };

const tenantSlug = import.meta.env.VITE_TENANT || "mgt";

// `hasOwnProperty`, not a bare `TENANTS[slug]`. An object literal inherits from
// `Object.prototype`, so `TENANTS["toString"]` / `"constructor"` / `"valueOf"` /
// `"hasOwnProperty"` / `"__proto__"` all return something TRUTHY — five slugs
// that walked straight past the `if (!tenant)` below, which is the one thing
// this guard exists to prevent. Measured, not reasoned about.
//
// And the shape is checked, not just the existence: a tenant module missing
// either export would otherwise pass and fail later somewhere else — in PROD on
// `firebaseConfig.projectId` in the boot line, in DEV on `profile.name` inside
// `useGeneralSettings`' module body. Both name the symptom and not the cause.
const tenant = Object.prototype.hasOwnProperty.call(TENANTS, tenantSlug)
  ? TENANTS[tenantSlug]
  : null;
if (!tenant) {
  throw new Error(
    "[firebase] Unknown VITE_TENANT \"" + tenantSlug + "\". Known tenants: " +
    Object.keys(TENANTS).join(", ")
  );
}
if (!tenant.firebaseConfig || !tenant.profile) {
  throw new Error(
    "[firebase] Tenant \"" + tenantSlug + "\" (src/tenants/" + tenantSlug +
    ".js) must export both `firebaseConfig` and `profile`."
  );
}

// Who this restaurant is, for the app rather than for Firebase. Exported from
// here — and not imported from the tenant module directly — so every consumer
// reads the SELECTED tenant rather than a hard-coded one.
export const profile = tenant.profile;

const devConfig = {
  // The ONE shared DEV sandbox — not per-tenant, which is why it stays in this
  // file rather than moving into `src/tenants/`.
  apiKey:            "AIzaSyDZ-VQNfO_t-Fj3vlbUJBeiMeBx4OmnqXY",
  authDomain:        "megustastu-bookings-dev.firebaseapp.com",
  databaseURL:       "https://megustastu-bookings-dev-default-rtdb.europe-west1.firebasedatabase.app",
  projectId:         "megustastu-bookings-dev",
  storageBucket:     "megustastu-bookings-dev.firebasestorage.app",
  messagingSenderId: "709562849905",
  appId:             "1:709562849905:web:30bb72ea4d6469dd4519d0"
};

// Build-time override (WA sandbox deployment). A Vercel build runs `vite build`,
// where import.meta.env.DEV is false — so a deployed build would otherwise pick
// the PROD config. The sandbox Vercel project sets VITE_FB_TARGET=dev to force
// the DEV project; prod leaves it unset and behaves exactly as before. Accepts
// v18.0.0 phase 5: the two halves compose rather than compete. This override
// decides WHICH ENVIRONMENT (the shared DEV sandbox vs. a real one); the tenant
// layer decides WHICH RESTAURANT once the answer is a real one, so a sandbox
// build of any tenant lands in the same DEV project it always did.
//
// **It forces in ONE direction only, and that is the whole of its safety.**
// The sandbox's version also accepted "prod", which forced `isDev` FALSE — and
// once phase 2 made the production half tenant-selected, that arm meant a single
// line in `.env.local` pointed `npm run dev` at a real restaurant's live
// bookings. Nothing in the repo ever set it (grepped at the phase-5 review), so
// it was unused capability that could only do harm, against a CLAUDE.md rule
// that admits no exceptions: "The split is enforced in `src/firebase.js` via
// `import.meta.env.DEV`; never bypass it." An override that can only reach the
// shared DEV sandbox cannot bypass anything that matters; one that can reach
// production is the bypass. Anything other than "dev" now falls through to
// `import.meta.env.DEV`.
const __fbTarget = import.meta.env.VITE_FB_TARGET;
// v19.0.0: and a Vercel PREVIEW is never the restaurant's. Vercel builds one for
// every push to a pull request, from a commit nobody has merged, and until this
// it opened the real database (2026-07-16). The same one direction as the
// override above, for the same reason: all this can do is send a build to the
// shared sandbox. Both builds inline the name (vite.config.js and
// vite.wa-connect.config.js, from Vercel's VERCEL_ENV); a build made anywhere
// else has "". A preview cannot be signed in to either: neither project's key
// allows its address (SECURITY.md §4).
const __previewBuild = import.meta.env.VITE_DEPLOY_ENV === "preview";
const isDev = __fbTarget === "dev" || __previewBuild ? true : import.meta.env.DEV;
// v19.3.0: a third choice, for the browser tests alone (`npm run test:e2e`): Firebase's
// emulators on this machine, which start empty and end with the run. It exists in the dev
// server only. `import.meta.env.DEV` is written out as `false` in a build, so there this is
// `null` and what it holds is dropped; `tests/firebase-split.test.js` looks for it in the
// built files. The `demo-` name is Firebase's own guard: no real project can have it.
const emulator = import.meta.env.DEV && __fbTarget === "emulator" ? {
  auth: "http://127.0.0.1:9099",
  config: { apiKey: "demo", projectId: "demo-mgt-bookings", databaseURL: "http://127.0.0.1:9000?ns=demo-mgt-bookings-default-rtdb" },
} : null;
// v18.6.0: which database this build is on, for the one caller that must
// behave differently there (the schema gate is advisory on DEV, hooks/
// useSchemaGate.js). Read-only: it reports the split, it cannot change it.
export const isDevDb = isDev;
const firebaseConfig = emulator ? emulator.config : isDev ? devConfig : tenant.firebaseConfig;

// Visible boot signal — appears in the browser console next to the
// app version banner. Green DEV badge = safe to experiment. Red PROD
// badge = production database, every write is real.
//
// v18.0.0 phase 2: it carries the tenant too — but ONLY in PROD does the tenant
// say anything about the database, and the badge must not claim otherwise.
//
// /code-review fix: the first version printed "· tenant mgt" in both
// environments, which reads as "this database belongs to this restaurant". In
// DEV that is false — `isDev` short-circuits the tenant's `firebaseConfig`
// entirely and EVERY tenant shares the one sandbox, so two tenants run on the
// same bookings and would overwrite each other's seeded data. A badge whose
// whole job is answering "which database am I on" must not assert a scoping the
// database does not have; the pre-v17.5.1 green connection dot is the same
// mistake in the same place.
const tenantNote = emulator ? " · on this machine, for the browser tests" : isDev
  ? " · shared sandbox — tenant " + tenantSlug + " supplies the profile only"
  : " · tenant " + tenantSlug;
console.log(
  "%c[firebase] " + (isDev ? "DEV" : "PROD") + " — " + firebaseConfig.projectId + tenantNote,
  "background:" + (isDev ? "#0a0" : "#c00") + ";color:#fff;padding:2px 6px;border-radius:3px;font-weight:bold;"
);

const app = initializeApp(firebaseConfig);

// ── v17.5.1: WebSocket-only transport (the Android-tablet outage fix) ────────
// The RTDB SDK has two transports. WebSocket is the default; when a WebSocket
// attempt fails ONCE it records `firebase:previous_websocket_failure` in
// localStorage and from then on prefers LONG-POLLING on every subsequent load —
// permanently, on that device, until storage is cleared.
//
// That fallback is JSONP: it injects <script> tags into a hidden iframe
// (@firebase/database index.esm.js — createIFrame_ / doc.createElement('script')).
// Script tags are governed by the CSP's `script-src`, NOT by `connect-src`, and
// vercel.json's script-src is 'self' + one inline hash. So on any device that
// ever had a single WebSocket blip, EVERY read was blocked by CSP, forever, with
// exponential backoff — while `connect-src wss://*.firebasedatabase.app` made
// the WebSocket path look perfectly configured.
//
// That is exactly what happened to the restaurant's Android tablet: one blip,
// then a permanently dead app that no amount of reloading could fix, while the
// MacBook and iPhone (which never blipped) were fine on the same code and the
// same network. Verified on the device over USB/CDP — clearing that one
// localStorage key restored it instantly.
//
// forceWebSockets() calls BrowserPollConnection.forceDisallow(), so the JSONP
// transport is never selected and the cached failure flag becomes INERT.
//
// Deliberately NOT the alternative fix (widening script-src to the RTDB hosts):
// that was tested on the affected tablet and is INSUFFICIENT — with the hosts
// allowed the .lp scripts loaded and returned 200s, but the app still never
// received data. It would have widened the CSP for no benefit.
//
// Trade-off, accepted: no fallback on a network that blocks WebSocket outright.
// That costs nothing today, because the long-poll fallback is already 100%
// non-functional under our CSP — this replaces a silent permanent hang with a
// fast, visible connection failure (see usePersistence's load watchdog).
// MUST be called before getDatabase() — the SDK asserts transports are chosen
// before the first Database instance exists.
forceWebSockets();

export const db = getDatabase(app);

// ── v19.0.0: sign-in without the popup code ──────────────────────────────────
// `getAuth()` is this call plus the popup and redirect resolver, which the app
// has no use for: it signs in with an email and a password only. On a phone, a
// tablet or Safari the SDK starts that resolver on EVERY app open, waits for it
// before it reads the stored sign-in, and the resolver's first act is a
// <script> from apis.google.com that the CSP refuses: a console error each time
// (measured on the sandbox with a phone's user agent) and 11 kB of code for
// nothing. Without it `frame-src` can be 'none' too (vercel.json).
// The three persistences are `getAuth()`'s own list, in its own order, so a
// device keeps the sign-in it has. `tests/csp.test.js` fails a file that brings
// the resolver back, `getAuth` included.
export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});
if (import.meta.env.DEV && emulator) connectAuthEmulator(auth, emulator.auth, { disableWarnings: true });
