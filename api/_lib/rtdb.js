// api/_lib/rtdb.js
//
// WhatsApp backend — Firebase Realtime Database access via firebase-admin.
//
// Init-once pattern: serverless containers are reused between invocations, so
// the Admin app is cached at module scope (re-init throws "app already exists").
// The database URL comes from env.dbUrl(), which DEFAULTS TO THE DEV PROJECT —
// production is opt-in via an explicit WA_DB_URL, mirroring the firebase.js
// DEV/PROD split on the client (sandbox safety first).
//
// WRITE SHAPE — keyed, not arrays (the production schema from the Phase 1a
// design, §7): conversations/{phoneKey} is an object per conversation;
// messages/{phoneKey}/{msgId} is an object per message. Per-key update()/
// child-set() writes are concurrency-safe between this backend and the client
// app (two writers can't clobber each other's records the way whole-node array
// set() can). The client's onValue listeners are shape-tolerant and dedup, so
// they read this shape as-is.
//
// RTDB key constraint: keys may not contain . # $ [ ] /. Meta message ids
// ("wamid.HBg…") contain dots → sanitizeKey() maps them to "_" for use as the
// msgId path segment; the raw wamid is preserved in the message body as
// providerMsgId. **Only those six characters change.** A wamid is "wamid."
// plus base64, so a stored key also carries `+` and `=` padding (and `/`
// becomes `_`). Never check a message key against a character list: v18.8.0's
// wa-media did, left out `+` and `=`, and every received file answered 400
// (v18.9.1). Ask `sanitizeKey(k) === k`, as `isStoredMsgKey` in wa-media.js does.
//
// PHONE KEYS GO THROUGH sanitizeKey TOO, at every path-building site below.
// A well-formed one ("+34600…") is already a valid RTDB key — "+" is allowed —
// and that is exactly why this was skipped, and exactly why it should not have
// been: the value arrives from a webhook payload and from request bodies, so
// "well-formed" is an assumption about a remote party, not a property of the
// data. An unsanitized "/" is the one that matters, because it does not fail —
// it silently RE-TARGETS the write to another path. Sanitizing at the boundary
// rather than in the callers is the point: there are seven of these, and a rule
// that has to be remembered seven times is one that will be forgotten once.

// firebase-admin v14 ships the MODULAR API — the legacy namespaced surface
// (admin.credential.cert / admin.database() / admin.auth() / admin.apps) is
// gone, so import the pieces from their sub-paths.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";
import { getAuth } from "firebase-admin/auth";
import { dbUrl, serviceAccount, staffEmails, requireStaffAllowList, tenantTimeZone } from "./env.js";
import { statusWins, waAutoReplyOn } from "../../src/lib/whatsapp.js";
import { isAdminEntry, sanitizeRole, can } from "../../src/lib/roles.js";
import { sanitizeTagList } from "../../src/lib/tags.js";
import { isValidTimeZone } from "../../src/lib/day.js";

let cachedApp = null;
let cachedDb = null;

// Init-once: reuse the app across warm serverless invocations and across this
// module's getDb()/verifyStaffToken() callers.
function ensureApp() {
  if (cachedApp) return cachedApp;
  const sa = serviceAccount();
  if (!sa) {
    const err = new Error("FIREBASE_SERVICE_ACCOUNT is not configured — backend cannot reach the database. Paste the DEV service-account JSON (one line) into .env.local.");
    err.code = "NO_SERVICE_ACCOUNT";
    throw err;
  }
  const existing = getApps();
  cachedApp = existing.length ? existing[0] : initializeApp({ credential: cert(sa), databaseURL: dbUrl() });
  return cachedApp;
}

export function getDb() {
  if (cachedDb) return cachedDb;
  cachedDb = getDatabase(ensureApp());
  return cachedDb;
}

// ── How long what staff wait on gets to answer (v19.0.0) ────────────────────
// Neither thing this module asks of Google has a limit of its own (measured,
// firebase-admin 14.5):
//
//   · the database waits for a connection FOR EVER. While there is none, get(),
//     set() and update() neither answer nor fail: 25 seconds, with a server that
//     was never there and with one that stopped, and not a line in the log.
//   · a sign-in is checked against Google's public keys, fetched by an instance's
//     first request and again every few hours: 45 seconds, with a server that took
//     the connection and said nothing.
//
// So no answer written for a database that cannot be reached was ever given. Staff
// waited until Vercel ended the function, and its bare 504 reads as "the message
// may have reached the customer" about one that had not left.
//
// inTime(asked) is for what STAFF wait on: it settles as `asked` does, or rejects
// (`late: true`) after ten seconds, the limit a message to Meta has (Patryk,
// _lib/meta.js). The webhook, the nightly prune and an onboarding's own calls do
// not use it: a write given up on is still queued in the SDK and may land later. A
// webhook that gave one up would answer 500 and be sent again, but what had landed
// by then is its claim on the automatic reply, or the message itself, which a
// resend skips as stored: the reply would never go and no draft be made
// (inbound-core.js, processInbound).
const ANSWER_MS = 10 * 1000;
export function inTime(asked, who = "the database") {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error(who + " did not answer"), { late: true })), ANSWER_MS);
  });
  return Promise.race([asked, late]).finally(() => clearTimeout(timer));
}

// unreadable(tag, what, e, res) — the answer when a read failed, or was given up
// on, before anything was done: 503 WITH a reason. A 5xx without one reads as "may
// have been sent" where a send asked (`sendError`, src/lib/wa-send-outcome.js).
export function unreadable(tag, what, e, res) {
  console.error(tag + " could not read " + what + ":", e && e.message);
  res.status(503).json({ error: "the database could not be read" });
}

// ── The staff access DECISION, as a pure function ────────────────────────────
// Split out of verifyStaffToken so it can be tested at all. The token exchange
// needs firebase-admin and a live project; the decision needs neither, and the
// decision is the part that matters — it is what stands between a stranger with
// a valid Firebase account and a backend that spends Gemini budget and, in live
// mode, sends from the restaurant's own number.
//
// This is the same rule the repo already applies to `placeWaitlist` and
// `presenceState`: logic that decides something the restaurant acts on does not
// live where a test cannot reach it.
//
// Throws with a `code` (consumed by staffAuthError below) or returns `decoded`.
export function assertStaffAllowed(decoded) {
  const allowed = staffEmails();

  if (!allowed.length) {
    if (requireStaffAllowList()) {
      // Fails CLOSED, and fails per-REQUEST rather than at boot: a misconfigured
      // live backend must not serve one request.
      const err = new Error("WA_STAFF_EMAILS is not configured. It is required whenever WA_SEND_MODE=live or WA_DB_URL points off the DEV database.");
      err.code = "NO_STAFF_ALLOWLIST";
      throw err;
    }
    return decoded;              // sandbox: any signed-in account
  }

  const email = String((decoded && decoded.email) || "").trim().toLowerCase();
  if (!email || !allowed.includes(email)) {
    const err = new Error("Not authorised: this account is not on the WhatsApp staff allow-list.");
    err.code = "NOT_STAFF";
    throw err;
  }

  // Checked SEPARATELY from membership, and with its own message, because the
  // two failures need opposite fixes and one of them is a ship-day trap: an
  // account created in the Firebase console has `emailVerified: false`, the
  // allow-list is only enforced once WA_SEND_MODE=live, so the first time this
  // fires is the day it matters most — and "not on the allow-list" would be a
  // lie about an address the operator can SEE on the list.
  //
  // The check itself stays: with signup open, an address on the list that has
  // no account yet could be self-registered by anyone, and email verification
  // is the only thing that proves the registrant owns that inbox.
  if (decoded.email_verified === false) {
    const err = new Error("Not authorised: " + email + " is on the staff allow-list but its email address is not verified. Verify it in the Firebase console (Authentication → the user → send a verification email), or clear the unverified account.");
    err.code = "EMAIL_UNVERIFIED";
    throw err;
  }
  return decoded;
}

// Verify a staff Firebase ID token (the client's auth.currentUser.getIdToken()).
// Returns the decoded token ({ email, uid, … }) or throws.
//
// Two checks, not one. `verifyIdToken` answers "is this a valid token for this
// Firebase project", which is NOT the same question as "is this staff": these
// endpoints grant abilities the client security rules do not — live Gemini
// calls billed to us, live sends from the restaurant's number — and Firebase
// email/password signup is on by default. The second check is
// `assertStaffAllowed` above; see env.js for WA_STAFF_EMAILS.
//
// v19.0.0: a sign-in that could not be CHECKED is not a refused one. The SDK gives
// a key fetch that failed the code of a bad token, so its words tell them apart
// (measured, 14.5: a 500, HTML, no connection, no such host, a reset). It is
// `SIGNIN_UNCHECKED`, a 503: "invalid token" would send staff to sign in again for
// a fault that is not theirs. Words the SDK changes one day read as the 401 again.
const KEYS_UNREAD = /^(Error fetching public keys|Error while making request)/;
export async function verifyStaffToken(idToken) {
  let decoded;
  try {
    decoded = await inTime(getAuth(ensureApp()).verifyIdToken(idToken), "Google");
  } catch (e) {
    if (!e.late && !KEYS_UNREAD.test(e.message)) throw e;
    console.error("[wa] a sign-in could not be checked:", e.message);
    const err = new Error("your sign-in could not be checked, try again in a moment");
    err.code = "SIGNIN_UNCHECKED";
    throw err;
  }
  return assertStaffAllowed(decoded);
}

// ── The admin gate (v18.9.0, api/wa-onboard.js) ─────────────────────────────
// Connecting the restaurant's number to MGT is an admin's act. The answer is
// the CLIENT's own question: `isAdminEntry` on the account's `/roles` row,
// exactly what useRoles asks for `isAdmin`, so the server can neither let
// through an account the app treats as staff nor refuse one it shows the
// Connect link to. `settingsAdmin` is never governed by the enforcement flag
// (`ALWAYS_ENFORCED`, roles.js), so the flag is not read: with it off, a
// non-admin account still is not an admin. Asked AFTER verifyStaffToken.
//
// A read that FAILS is not a refusal (/code-review): it reached
// staffAuthError's default, so an admin was told "invalid token" and sent to
// sign in again, which cannot help when the database did not answer. It is
// `ROLES_UNREADABLE`, a 503 that says to try again.
export async function assertWaAdmin(decoded) {
  const uid = decoded && typeof decoded.uid === "string" ? decoded.uid : "";
  let snap = null;
  if (uid) {
    try {
      snap = await inTime(getDb().ref("roles/" + sanitizeKey(uid)).get());
    } catch (e) {
      console.error("[wa] the account's role could not be read:", e && e.message);
      const err = new Error("Could not check your role just now: try again in a moment.");
      err.code = "ROLES_UNREADABLE";
      throw err;
    }
  }
  const entry = snap && snap.exists() ? sanitizeRole(snap.val(), uid) : null;
  if (!isAdminEntry(entry)) {
    const err = new Error("Not authorised: only an admin can connect the WhatsApp Business app.");
    err.code = "NOT_ADMIN";
    throw err;
  }
  return decoded;
}

// v18.10.0: may this account use a capability the server serves itself, such
// as `waCostView` (the WhatsApp cost counter, api/wa-usage.js)? The client's
// own question, `can(entry, cap, enforceRoles)`, asked of the same two stored
// facts: the account's `/roles` row and `settings/admin.enforceRoles`, which
// the rules read as on only when it is exactly `true`. With it off, `can`
// grants every capability but `settingsAdmin`, here as in the app. A read that
// fails is `ROLES_UNREADABLE`, as in assertWaAdmin; a refusal is `NOT_ALLOWED`
// with `refusal` as its sentence. Asked AFTER verifyStaffToken.
export async function assertCapability(decoded, cap, refusal) {
  const uid = decoded && typeof decoded.uid === "string" ? decoded.uid : "";
  let snaps;
  try {
    snaps = await inTime(Promise.all([
      uid ? getDb().ref("roles/" + sanitizeKey(uid)).get() : Promise.resolve(null),
      getDb().ref("settings/admin/enforceRoles").get(),
    ]));
  } catch (e) {
    console.error("[wa] the account's role could not be read:", e && e.message);
    const err = new Error("Could not check your role just now: try again in a moment.");
    err.code = "ROLES_UNREADABLE";
    throw err;
  }
  const [roleSnap, flagSnap] = snaps;
  const entry = roleSnap && roleSnap.exists() ? sanitizeRole(roleSnap.val(), uid) : null;
  const enforce = !!(flagSnap && flagSnap.exists() && flagSnap.val() === true);
  if (!can(entry, cap, enforce)) {
    const err = new Error(refusal);
    err.code = "NOT_ALLOWED";
    throw err;
  }
  return decoded;
}

// The HTTP mapping for what verifyStaffToken can throw, in ONE place. It was
// five verbatim catch blocks across the five gated endpoints, which is the
// condition that produces the next disagreement — and it had already produced
// the beginnings of one, since two of the five carried the explanatory comment
// and three did not.
//
// The distinctions it makes are the point:
//   503 — the SERVER is misconfigured. No service account (cannot verify any
//         token) or, now, a live/non-DEV backend with no staff allow-list.
//         Telling staff "invalid token" for these sends them to debug their own
//         login for a fault that is not theirs. v18.9.0: or the account's role
//         could not be read (assertWaAdmin), for the same reason. v19.0.0: or the
//         sign-in itself could not be checked (verifyStaffToken).
//   403 — the token is fine and the ACCOUNT is not allowed, either because it
//         is not on the list or because its email is unverified. Distinct from
//         401 because re-authenticating can never fix either one; the two carry
//         different MESSAGES because they need opposite fixes. v18.9.0: or
//         because the endpoint is an admin's and the account is not one
//         (assertWaAdmin). v18.10.0: or the account lacks the capability an
//         endpoint serves (assertCapability, `NOT_ALLOWED`).
//   401 — everything else: absent, expired or malformed token.
export function staffAuthError(e) {
  const code = e && e.code;
  if (code === "NO_SERVICE_ACCOUNT" || code === "NO_STAFF_ALLOWLIST" || code === "ROLES_UNREADABLE" || code === "SIGNIN_UNCHECKED") {
    return { status: 503, error: e.message };
  }
  if (code === "NOT_STAFF" || code === "EMAIL_UNVERIFIED" || code === "NOT_ADMIN" || code === "NOT_ALLOWED") return { status: 403, error: e.message };
  return { status: 401, error: "invalid token" };
}

export function sanitizeKey(s) {
  return String(s).replace(/[.#$/[\]]/g, "_");
}

// ── Conversations ─────────────────────────────────────────────────────────────
export async function getConversation(phoneKey) {
  const snap = await getDb().ref("conversations/" + sanitizeKey(phoneKey)).get();
  return snap.exists() ? snap.val() : null;
}

// update() semantics — only the supplied fields change; concurrent writers to
// other fields/conversations are untouched. Setting a field to null deletes it.
export async function upsertConversation(phoneKey, patch) {
  await getDb().ref("conversations/" + sanitizeKey(phoneKey)).update(patch);
}

// ── Messages ──────────────────────────────────────────────────────────────────
// Child-set at messages/{phoneKey}/{msg.id}. Using the (sanitized) wamid as the
// msgId makes Meta webhook retries IDEMPOTENT: re-processing the same delivery
// writes the same record to the same path — no duplicate bubbles.
export async function appendMessage(phoneKey, msg) {
  await getDb().ref("messages/" + sanitizeKey(phoneKey) + "/" + sanitizeKey(msg.id)).set(msg);
}

// readMessages(phoneKey, limit) — the conversation's most recent messages,
// oldest-first, for the manual re-check (api/wa-recheck). Reads the whole keyed
// node then slices: RTDB's orderByChild("ts") would need an index rule, and a
// conversation is a handful of messages, so sorting in memory is the cheaper
// trade. Reads BOTH storage shapes for the same reason the client listener does
// (pre-migration array data).
export async function readMessages(phoneKey, limit) {
  const snap = await getDb().ref("messages/" + sanitizeKey(phoneKey)).get();
  if (!snap.exists()) return [];
  const val = snap.val() || {};
  const list = Array.isArray(val) ? val.filter(Boolean) : Object.values(val);
  list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
  return limit > 0 ? list.slice(-limit) : list;
}

// v18.8.0: one stored message, or null — what api/wa-media.js reads a media id
// from, so the id is never one a browser supplied.
export async function getMessage(phoneKey, msgId) {
  const snap = await getDb().ref("messages/" + sanitizeKey(phoneKey) + "/" + sanitizeKey(msgId)).get();
  return snap.exists() ? snap.val() : null;
}

export async function messageExists(phoneKey, msgId) {
  const snap = await getDb().ref("messages/" + sanitizeKey(phoneKey) + "/" + sanitizeKey(msgId)).get();
  return snap.exists();
}

// Delivery/read receipts: find the message whose providerMsgId matches the
// wamid from a statuses[] callback and update its status field in place.
export async function updateMessageStatusByWamid(phoneKey, wamid, status) {
  const node = await getDb().ref("messages/" + sanitizeKey(phoneKey)).get();
  if (!node.exists()) return false;
  const all = node.val() || {};
  for (const key of Object.keys(all)) {
    const m = all[key];
    if (m && m.providerMsgId === wamid) {
      // v18.0.0 phase 6 (CT-WA-05): receipts can arrive out of order, so a write
      // has to BEAT what is stored rather than simply replace it. Returning true
      // on a refused downgrade is deliberate — the callback was handled, and
      // counting it as a miss would make the webhook's `statuses` tally lie.
      if (!statusWins(status, m.status)) return true;
      await getDb().ref("messages/" + sanitizeKey(phoneKey) + "/" + key + "/status").set(status);
      return true;
    }
  }
  return false;
}

// v18.9.0: the stored message a customer's edit or delete is about, as
// `{ key, msg }`, or null. Its own wamid is the key of every message the
// webhook stored (one get); a message sent FROM MGT is keyed by its own id and
// carries the wamid as `providerMsgId`, which needs the thread read (the
// receipts above do the same).
export async function findMessageByWamid(phoneKey, wamid) {
  const key = sanitizeKey(wamid);
  const direct = await getMessage(phoneKey, key);
  if (direct) return { key, msg: direct };
  const node = await getDb().ref("messages/" + sanitizeKey(phoneKey)).get();
  if (!node.exists()) return null;
  const all = node.val() || {};
  for (const k of Object.keys(all)) {
    if (all[k] && all[k].providerMsgId === wamid) return { key: k, msg: all[k] };
  }
  return null;
}

// v18.9.0: patch one stored message in place (update() semantics, null deletes
// a field) — an edit's new text, a delete's empty one.
export async function updateMessage(phoneKey, key, patch) {
  await getDb().ref("messages/" + sanitizeKey(phoneKey) + "/" + sanitizeKey(key)).update(patch);
}

// ── Settings (read-only, for the LLM prompt constraints) ─────────────────────
// v15 schema: settings/operatingHours holds per-day {open,close} (weekHours).
// Returned as-is; gemini.js folds it into the prompt. Null when unset.
export async function readOperatingHours() {
  try {
    const snap = await getDb().ref("settings/operatingHours").get();
    return snap.exists() ? snap.val() : null;
  } catch {
    return null; // prompt falls back to the default hours line
  }
}

// v18.15.0: the restaurant's time zone (Settings → General), so a parse reads
// "today", "mañana" and "el jueves" on the restaurant's calendar and not the
// server's. Vercel runs in UTC, where the Canaries' first hour of every summer
// day is still yesterday. Read through day.js's own `isValidTimeZone`, the check
// the client's `applyClock` applies before it uses a stored zone. Absent,
// invalid or unreadable → the tenant's, from the environment (env.js,
// tenantTimeZone). Never null: a parse always has a calendar, and a blip must
// not move it to UTC. A stored zone that is not used, or a read that failed,
// says so in the log (the v18.15.0 /code-review): the fallback is right, but a
// silent one would date every draft on the tenant's calendar with nothing in
// Vercel's logs to say why. Absent is the normal state and says nothing.
export async function readTimeZone() {
  try {
    const snap = await getDb().ref("settings/general/timeZone").get();
    const v = snap.exists() ? snap.val() : null;
    if (isValidTimeZone(v)) return v;
    if (v != null) console.warn("[tz] settings/general/timeZone holds no zone this server knows; using the tenant's");
  } catch (e) {
    console.warn("[tz] settings/general/timeZone could not be read (" + (e && e.message ? e.message : String(e)) + "); using the tenant's");
  }
  return tenantTimeZone();
}

// v18.11.0: the restaurant's occasion tags, `[{id, label}]`, for the parse's
// occasions (gemini.js, responseSchemaFor). Read through the client's own
// `sanitizeTagList`, so an absent node is the seed list exactly as the booking
// form sees it, and a stored one is cleaned the same way. A failed read is
// NULL, not "none" (/code-review): the parse still runs without occasions, and
// a pending draft keeps the ones it had (gemini.js, parseOccasions), where an
// empty list would have wiped them on a blip.
export async function readOccasionTags() {
  try {
    const snap = await getDb().ref("settings/tags").get();
    return sanitizeTagList(snap.exists() ? snap.val() : null).occasion;
  } catch {
    return null;
  }
}

// v18.12.0: is the auto-reply on (`settings/whatsapp.autoReply`, Settings →
// WhatsApp)? Read through the client's own `waAutoReplyOn`, so an absent node
// is ON. A failed read is NULL, not a guess: the caller sends nothing and hands
// the auto-reply claim back, so the next message asks again. A switch that
// exists to stop messages must not send one on a blip.
export async function readWaAutoReply() {
  try {
    const snap = await getDb().ref("settings/whatsapp").get();
    return waAutoReplyOn(snap.exists() ? snap.val() : null);
  } catch {
    return null;
  }
}

// ── The Business-app link (v18.9.0) ──────────────────────────────────────────
// `waLink` is the record of the restaurant number's coexistence connection:
// which WABA and phone-number id Embedded Signup connected, when the contact and
// history syncs ran, and the last account event Meta sent. Only this module
// writes it — the rules give a browser no `.write` on it at all, by design (a
// browser that could write `phoneNumberId` could open the number guard to a
// number of its choosing). Null when the number has never been connected.
export async function readWaLink() {
  const snap = await getDb().ref("waLink").get();
  return snap.exists() ? snap.val() || null : null;
}

// Stamps `waLink/<path>` with `value` unless something is already there, and
// resolves true when this call wrote it — "the first contact sync landed" is a
// moment, and a later webhook must not move it.
export async function stampWaLinkOnce(path, value) {
  let wrote = false;
  const r = await getDb().ref("waLink/" + path).transaction(function (cur) {
    if (cur != null) { wrote = false; return undefined; }
    wrote = true;
    return value;
  });
  return !!(r && r.committed && wrote);
}

// Updates `waLink`'s own fields (update() semantics: null deletes a field).
// The keys are this code's (`linkAfterEvent`), never a webhook's.
export async function updateWaLink(patch) {
  await getDb().ref("waLink").update(patch);
}

// Rewrites `waLink/<path>` through `fn(current)` in a transaction, so two
// webhooks landing together each build on the other (history progress).
export async function transactWaLink(path, fn) {
  await getDb().ref("waLink/" + path).transaction(function (cur) { return fn(cur); });
}

// Removes `waLink` when the sandbox's simulator made it (`sim: true`) and
// resolves whether it did. A transaction that asks of what is stored, so a
// real connection recorded a moment earlier is never what "Forget" deletes.
// Only api/_lib/sim-events.js calls it.
export async function removeSimWaLink() {
  let removed = false;
  await getDb().ref("waLink").transaction(function (cur) {
    removed = !!(cur && cur.sim === true);
    return removed ? null : undefined;
  });
  return removed;
}

// ── An imported chat (v18.9.0, history) ─────────────────────────────────────
// One thread in ONE multi-path update at the root: its new messages, each
// whole under its own key, and its conversation's fields one path each, so
// nothing else in the conversation is replaced. The paths are built here, at
// the sanitising boundary, and only under `messages/<key>/` and
// `conversations/<key>/`: the Admin SDK bypasses the rules, and a root update
// is the one write that could reach anything.
export async function writeImportedThread(phoneKey, records, convPatch) {
  const k = sanitizeKey(phoneKey);
  const patch = {};
  (records || []).forEach(function (m) { patch["messages/" + k + "/" + sanitizeKey(m.id)] = m; });
  Object.keys(convPatch || {}).forEach(function (f) { patch["conversations/" + k + "/" + f] = convPatch[f]; });
  if (Object.keys(patch).length) await getDb().ref().update(patch);
}

// ── The phone's address book (v18.9.0) ──────────────────────────────────────
// `waContacts/<phoneKey>` = `{ name, first?, at }` (src/lib/wa-coexist.js
// decides it). Read per key, for the keys one webhook names, so a delivery
// costs what it carries rather than the size of the address book.
export async function readWaContactsFor(phoneKeys) {
  const out = {};
  await Promise.all(phoneKeys.map(async function (k) {
    const snap = await getDb().ref("waContacts/" + sanitizeKey(k)).get();
    if (snap.exists()) out[k] = snap.val();
  }));
  return out;
}
// One per-key update: a key set to null is deleted. Never the whole node — the
// Admin SDK bypasses the rules, so this is the only limit on what it replaces.
export async function updateWaContacts(patch) {
  const safe = {};
  Object.keys(patch).forEach(function (k) { safe[sanitizeKey(k)] = patch[k]; });
  if (Object.keys(safe).length) await getDb().ref("waContacts").update(safe);
}

// ── Retention (v18.8.0 phase 7, api/wa-prune.js) ─────────────────────────────
// What the nightly prune reads and deletes. Deletes go PER KEY (a conversation)
// and PER MESSAGE (a multi-path update of nulls under one conversation), never
// a whole-node wipe: firebase-admin bypasses the rules, so nothing but this
// code stands between the prune and every thread at once.

// The stored setting, raw: the caller normalises it (`retentionDaysOf`, the
// same function the Admin tab reads it through).
export async function readWaRetentionDays() {
  const snap = await getDb().ref("settings/admin/waRetentionDays").get();
  return snap.exists() ? snap.val() : null;
}

export async function readAllConversations() {
  const snap = await getDb().ref("conversations").get();
  return snap.exists() ? snap.val() || {} : {};
}

// One conversation's messages as stored, keyed by their child keys (an array
// node's keys are its indices, which delete the same way).
export async function readMessageNode(phoneKey) {
  const snap = await getDb().ref("messages/" + sanitizeKey(phoneKey)).get();
  return snap.exists() ? snap.val() || {} : {};
}

// One conversation's messages in a range of `ts`, keyed like readMessageNode:
// the shape both readers below share (the v18.15.0 /code-review: it was written
// out twice, and only one copy said in the log that it had fallen back). A
// query on `ts`, indexed in database.rules.json (`messages/$phoneKey`), so a
// regular customer's thread costs only the messages in range rather than its
// whole history. `range` narrows the ordered query; `tag` names the caller in
// the log.
//
// **A `get()` on a query the rules do not index is REFUSED** ("Index not
// defined"), not filtered for the SDK as a listener's is: measured on the
// emulator. So until the rules carrying the index are published, the thread is
// read whole, as before it, and the deploy order does not matter. Each caller
// says so once per warm container, under its own tag.
const warnedNoIndex = new Set();
async function readByTs(phoneKey, range, tag) {
  const node = getDb().ref("messages/" + sanitizeKey(phoneKey));
  let snap;
  try {
    snap = await range(node.orderByChild("ts")).get();
  } catch (e) {
    if (!/index not defined/i.test(String(e && e.message))) throw e;
    if (!warnedNoIndex.has(tag)) {
      warnedNoIndex.add(tag);
      console.warn("[" + tag + "] messages/$phoneKey has no .indexOn ts yet (publish database.rules.json); reading threads whole");
    }
    snap = await node.get();
  }
  return snap.exists() ? snap.val() || {} : {};
}

// The messages older than `before` (ms), for a thread the prune is NOT
// deleting (/code-review). A message with no `ts` comes too (null sorts
// first); a `ts` that is a string does not (strings sort after numbers). The
// caller filters either way. Both measured on the emulator through
// firebase-admin.
export function readOldMessages(phoneKey, before) {
  return readByTs(phoneKey, function (q) { return q.endAt(before - 1); }, "wa-prune");
}

// v18.15.0: the messages from `since` (ms) on, for the per-number parse limit
// (inbound-core.js, parseOverLimit): the same query from the other end, so one
// inbound message costs a regular customer's thread only its last hour. RTDB's
// `startAt(number)` also returns a `ts` that is a string (strings sort after
// numbers); `recentInbound` counts only numbers. Without the index the thread
// is read whole rather than the limit failing.
export function readRecentMessages(phoneKey, since) {
  return readByTs(phoneKey, function (q) { return q.startAt(since); }, "wa-limit");
}

// Deletes the conversation only if `stillOld(stored)` holds at the moment of
// the write, so a message that arrived after the prune read the list keeps its
// thread. Resolves true when it was deleted.
export async function removeConversationIf(phoneKey, stillOld) {
  let decided = false;
  const r = await getDb().ref("conversations/" + sanitizeKey(phoneKey)).transaction(function (cur) {
    // The first call may see null (nothing cached yet); returning it asks the
    // server, which re-runs this with what is stored.
    if (cur == null) { decided = false; return cur; }
    decided = stillOld(cur);
    return decided ? null : undefined; // undefined aborts: leave it as it is
  });
  return !!(r && r.committed && decided);
}

// Deletes the listed messages of one conversation in one write.
export async function removeMessages(phoneKey, ids) {
  if (!ids.length) return;
  const patch = {};
  ids.forEach(function (id) { patch[id] = null; });
  await getDb().ref("messages/" + sanitizeKey(phoneKey)).update(patch);
}
