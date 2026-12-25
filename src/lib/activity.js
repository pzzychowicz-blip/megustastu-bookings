// src/lib/activity.js — v18.0.0 session 8 (item 1)
//
// What the activity log SAYS about a write. Pure, and therefore testable: the
// v17.8.0 rule is that logic deciding something the restaurant acts on does not
// live in a `useEffect`, and "what happened, and who to" is exactly that — the
// log is the screen somebody opens when they want to know who cancelled a
// table.
//
// This module produces ENTRY BODIES. `at`, `uid` and `email` are added by
// `hooks/useActivityLog.js`, because only it has the auth context and the
// server sentinel — and because the rules require all three to be the server's
// answer rather than this module's (see database.rules.README.md, "/activity").
//
// ── NAMES ARE NOT STORED ─────────────────────────────────────────────────────
// A guest's name never enters an entry's `text`. At log time each touched
// booking's name becomes a `{b:<id>}` TOKEN, and the viewer resolves tokens
// against the live bookings list. Three things fall out of that, and the third
// is the reason it is done this way:
//
//   1. An anonymised booking reads "Data removed" in the log automatically,
//      with no pass over the log at all — because the log never held the name.
//   2. A renamed booking reads correctly in its own history.
//   3. Erasure is a property of the SHAPE rather than a migration. The only
//      entries carrying a name are the ones whose booking is DELETED and so has
//      no row to resolve against, and those carry `subject` + `guestKey` — one
//      indexed field to find them by, one field to redact.
//
// ── WHAT IS DELIBERATELY NOT LOGGED ──────────────────────────────────────────
// The per-minute overstay extension. A seated party's `duration` is rewritten
// every tick by `syncLiveDurations`, and a log that records that records
// nothing else legibly. It is skipped BY CONSTRUCTION rather than by a special
// case: a duration-only change touches neither a booking's `history` nor its
// `tables`, and those two are the only things this module reads.

// The kinds, and they are closed: `database.rules.json` validates `kind`
// against this exact list, so adding one here without adding it there produces
// a write the server refuses. The rules file cannot read this constant (the
// forced duplication this repo records for `ROLE_GRANTS`), so
// `tests/activity.test.js` asserts the two agree rather than trusting them to.
// The ONE identity rule in the app, imported rather than restated — see
// `guestKeyOf` below for what restating it cost. `customers.js` imports only
// `booking-logic.js`, so this is a one-way edge and no cycle.
import { dayRangeMs, todayStr, clockTime } from "./day";
import { identityKey } from "./customers.js";
// v18.2.0 phase 77: the retention labels are screen text (the Admin select, the
// log's footnote), so their count and word are joined like every other.
import { countLabel, linesBeside, BROUGHT_BACK } from "./booking-logic.js";
// v18.2.0 phase 81: a voucher entry's amount is money, in the app's one shape.
import { money } from "./vouchers.js";

export const ACTIVITY_KINDS = [
  "booking", "voucher", "table", "waitlist", "reminder", "standing",
  "settings", "people", "session", "data", "crash",
];

// 365 days. The SAME number is in the prune rule in `database.rules.json`, and
// for the same unavoidable reason — a rule cannot read a JS constant. The test
// reads both and compares, so a change here that is not made there fails the
// build rather than producing a prune the server refuses.
export const PRUNE_AFTER_MS = 31536000000;

// ── Retention, as a SETTING (v18.0.0 session 11) ─────────────────────────────
//
// `PRUNE_AFTER_MS` stays as the DEFAULT and the shipped promise; this is the
// knob. It became possible to have a knob at all only when session 11 took the
// year out of `database.rules.json`: before that the window was stated in two
// languages that cannot read each other, so a configurable one meant either the
// app asking for deletes the server refuses, or a number in the rules no
// setting could move.
//
// Days rather than milliseconds, because a person picks months and a stored
// `31536000000` is unreadable in the Firebase console.
//
// v18.8.0 phase 7: the numbers and the normaliser moved to `retention.js`, a
// leaf, because the WhatsApp prune (api/wa-prune.js) runs under Node ESM and
// this file's `./day` import has no extension. Re-exported here, so every
// caller keeps its import, and there is still ONE normaliser for both deletes.
export { DEFAULT_RETENTION_DAYS, RETENTION_MIN_DAYS, RETENTION_MAX_DAYS, retentionDaysOf } from "./retention.js";
import { DEFAULT_RETENTION_DAYS, retentionDaysOf } from "./retention.js";
// v18.10.0: a special day's entry names its dates and hours.
import { rangeLabel, specialHoursLabel } from "./special-days.js";
export const RETENTION_CHOICES = [
  { days: 90, label: countLabel(3, "month", "months") },
  { days: 180, label: countLabel(6, "month", "months") },
  { days: 365, label: countLabel(12, "month", "months") },
  { days: 730, label: countLabel(2, "year", "years") },
  { days: 1825, label: countLabel(5, "year", "years") },
];

/** Days → ms, through the one normaliser above. */
export function retentionMs(days) {
  return retentionDaysOf(days) * 86400000;
}

/** The label for a stored value, so the screen and the log say the same thing. */
export function retentionLabel(days) {
  const hit = RETENTION_CHOICES.find(function (c) { return c.days === Number(days); });
  return hit ? hit.label : countLabel(Number(days) || DEFAULT_RETENTION_DAYS, "day", "days");
}

// ── Tokens ───────────────────────────────────────────────────────────────────

export function bookingToken(id) { return "{b:" + id + "}"; }

// Replace each booking's NAME in `text` with its token. Plain string splitting,
// never a RegExp: a guest name is free text and can contain `(`, `.`, `+` and
// every other metacharacter, and building a pattern out of one is how a log
// entry throws while recording a booking that saved perfectly well.
//
// LONGEST NAME FIRST, which matters whenever one name is a prefix of another
// ("Ana" and "Ana María" on the same write): shortest-first would tokenise the
// prefix and leave " María" stranded beside a token.
export function tokenizeNames(text, list) {
  let out = String(text == null ? "" : text);
  const named = (Array.isArray(list) ? list : [])
    .filter(function (b) { return b && b.id && b.name; })
    .slice()
    .sort(function (a, b) { return String(b.name).length - String(a.name).length; });
  named.forEach(function (b) {
    out = out.split(b.name).join(bookingToken(b.id));
  });
  return out;
}

// The viewer's half. `byId` is a map of the LIVE bookings, so a token whose
// booking is gone resolves through `fallback` — which the caller supplies from
// the entry's own `subject.name` when it has one, and which is otherwise the
// honest "a deleted booking" rather than a raw id nobody can read.
// v19.0.0 phase 10: between the two, `gone` (`goneNames`), for an entry about a
// deleted booking that carries no name of its own: an approval to delete it.
export function renderText(text, byId, fallback, gone) {
  const src = String(text == null ? "" : text);
  const map = byId || {};
  return src.replace(/\{b:([^}]*)\}/g, function (_m, id) {
    const b = map[id];
    if (b && b.name) return b.name;
    return fallback || (gone && gone[id]) || "a deleted booking";
  });
}

// The deleted bookings the rows can name: id → the name on the row that deleted
// it. So the name stays in that ONE entry, which is the one erasure rewrites
// (`redactGuest`), and every other row about the booking reads it from there.
export function goneNames(rows) {
  const m = {};
  (rows || []).forEach(function (r) {
    const name = r && r.subject && r.subject.name;
    const ids = name && r.bookings ? Object.keys(r.bookings) : [];
    if (ids.length === 1) m[ids[0]] = name;
  });
  return m;
}

// A row's text as the log SHOWS it (v18.2.0, the design critique's X1): a row
// about ONE booking leads with that booking's current name. The entries written
// from a booking's own history carry only the action — "created", "edited: pref
// outdoor→indoor" — so every row had to be opened to learn whose it was. The
// name comes from `bookings`, which every such entry has always carried, so it
// names entries written before this as well; nothing is re-written. A row whose
// text already names its booking (a delete, or an action that mentioned the
// guest and was tokenised) is left alone, and a row with no name to give is
// left as it was rather than led by "a deleted booking".
export function rowText(r, byId, gone) {
  const text = renderText(r && r.text, byId, r && r.subject && r.subject.name, gone);
  if (!r || r.kind !== "booking" || !r.bookings) return text;
  const ids = Object.keys(r.bookings);
  if (ids.length !== 1) return text;
  if (String(r.text || "").indexOf(bookingToken(ids[0])) !== -1) return text;
  const b = byId && byId[ids[0]];
  const name = (b && b.name) || (r.subject && r.subject.name) || "";
  return name ? name + " · " + text : text;
}

// ── Bookings ─────────────────────────────────────────────────────────────────

function byIdMap(list) {
  const m = {};
  (Array.isArray(list) ? list : []).forEach(function (b) { if (b && b.id) m[b.id] = b; });
  return m;
}

function sameTables(a, b) {
  const x = Array.isArray(a) ? a : [];
  const y = Array.isArray(b) ? b : [];
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

// One write in, the entries it deserves out.
//
// The RULE for what earns an entry is "did this write append to a booking's
// own history", because the log is meant to read like booking history — that is
// what was asked for, and it means the log and the per-booking History popup
// can never tell two different stories about the same change.
//
// Two things have no history entry and still matter, so they are handled
// explicitly: a DELETION (the booking is gone, so there is nothing left to
// append to) and a TABLE MOVE made by the optimiser (nobody typed it, so
// nothing wrote a history entry). The second is summarised as ONE Automatic
// entry per write rather than one per booking — a reshuffle touching five
// bookings is one event, and five rows would bury the thing a person did.
export function bookingWriteEntries(prev, computed, ctx) {
  const opts = ctx || {};
  const before = byIdMap(prev);
  const after = byIdMap(computed);
  const entries = [];

  // Deletions first, so a write that both deletes and edits reads in the order
  // it happened to the person watching.
  Object.keys(before).forEach(function (id) {
    if (after[id]) return;
    const b = before[id];
    entries.push(clean({
      kind: "booking",
      text: "deleted " + bookingToken(id) + (b.date ? " · " + b.date + (b.time ? " " + b.time : "") : ""),
      bookings: keyed([id]),
      // The ONLY entry shape that carries a name, and only because there is no
      // longer a booking to resolve its token against. `guestKey` is what
      // "Delete customer & all data" finds it by.
      subject: subjectOf(b),
      guestKey: guestKeyOf(b) || undefined,
      auto: opts.auto === true ? true : undefined,
    }));
  });

  let moved = 0;
  Object.keys(after).forEach(function (id) {
    const now = after[id];
    const was = before[id];
    const grew = newHistory(was, now);
    grew.forEach(function (h) {
      entries.push(clean({
        kind: "booking",
        text: tokenizeNames(h.action, [now]),
        bookings: keyed([id]),
        auto: opts.auto === true ? true : undefined,
      }));
    });
    // A table change with no history entry behind it is the optimiser, the
    // reconciler or a drag that did not record itself. Counted, never named:
    // see the summary below.
    if (was && !grew.length && !sameTables(was.tables, now.tables)) moved++;
  });

  if (moved > 0) {
    entries.push({
      kind: "booking",
      auto: true,
      text: moved === 1 ? "1 booking re-placed" : moved + " bookings re-placed",
    });
  }
  return entries;
}

// The lines this write gave a booking's history: the ones it did not have.
//
// v19.3.0: asked line by line. It was "is the list longer", and an Undo takes its
// action's line out and puts its own in, so the list is as long as it was: an undone
// edit or cancel left nothing here, and an undone move read as the app's own. A SHORTER
// history (an anonymisation, or another device's with less of it) still gives nothing.
//
// A booking an Undo brings back is new to the list and has its old lines with it. They
// were logged when they were written, so only what follows from its return counts.
function newHistory(was, now) {
  const list = now && Array.isArray(now.history) ? now.history : [];
  if (was && was.history === list) return [];
  const from = was ? 0 : Math.max(0, list.map(function (h) { return h && h.action; }).lastIndexOf(BROUGHT_BACK));
  return linesBeside(list.slice(from), was && was.history).filter(function (h) { return h && h.action; });
}

function subjectOf(b) {
  return {
    name: b.name || "",
    date: b.date || "",
    time: b.scheduledTime || b.time || "",
    size: Number(b.size) || 0,
  };
}

// The identity "Delete customer & all data" searches by — and it is
// `identityKey` ITSELF, not a local re-statement of it.
//
// The first version WAS a re-statement: it returned `b.phone` verbatim if the
// string held six or more digits, else the `guestId`. That disagreed with the
// app's real identity rule in two independent ways, and both make erasure MISS:
//
//   • `identityKey` stores the NORMALISED phone. A booking saved as
//     "+34 600 111 222" was filed under the punctuated string while
//     `deleteCustomer` searches by `normalizePhone(...)` — no match.
//   • `hasRealPhone`'s floor is THREE digits, not six. For a 3-to-5 digit
//     number the two functions disagree about which key even applies: this one
//     files under `guestId` while the search looks under the phone.
//
// A missed erasure is indistinguishable from a successful one — nothing appears
// on screen either way — so the only safe version is the one that cannot drift
// from what the search uses. "" when the booking has neither key, which is a
// booking nobody can ask to have erased.
function guestKeyOf(b) {
  return identityKey(b) || "";
}

function keyed(ids) {
  const m = {};
  ids.forEach(function (id) { m[id] = true; });
  return m;
}

// Drop every key whose value is `undefined`, because an ABSENT key and a key
// holding `undefined` are the same thing in JavaScript and emphatically not the
// same thing to Firebase: `set`/`push` THROWS on an undefined property. Without
// this, every human-originated entry — which is to say every entry with no
// `auto` flag — would throw inside the writer, be swallowed by `emitActivity`'s
// try/catch exactly as that catch is designed to do, and vanish. The safety net
// would hide the bug instead of surfacing it, which is the worst pairing there
// is, so the shape is fixed here where it is built rather than defended against
// downstream. It also matches the rules: `auto` validates `=== true`, and RTDB
// simply has no key for an absent one.
function clean(o) {
  const out = {};
  Object.keys(o).forEach(function (k) { if (o[k] !== undefined) out[k] = o[k]; });
  return out;
}

// ── Vouchers ─────────────────────────────────────────────────────────────────
//
// Money, so every transition is named rather than summarised. The five are the
// five things that can happen to a voucher, and `remaining` is deliberately NOT
// one of them: it is RECOMPUTED from the ledger (`useVouchers`' own rule), so
// logging it would record an arithmetic consequence as if it were an action.
export function voucherWriteEntries(prev, computed, ctx) {
  const opts = ctx || {};
  const before = {};
  (Array.isArray(prev) ? prev : []).forEach(function (v) { if (v && v.code) before[v.code] = v; });
  const entries = [];
  const mark = opts.auto === true ? true : undefined;

  (Array.isArray(computed) ? computed : []).forEach(function (v) {
    if (!v || !v.code) return;
    const was = before[v.code];
    if (!was) {
      entries.push(clean({ kind: "voucher", auto: mark, text: "issued voucher " + v.code }));
      return;
    }
    if (was.status !== "void" && v.status === "void") {
      entries.push(clean({ kind: "voucher", auto: mark, text: "voided voucher " + v.code }));
    }
    if (was.status === "void" && v.status !== "void") {
      entries.push(clean({ kind: "voucher", auto: mark, text: "reinstated voucher " + v.code }));
    }
    newKeys(was.redemptions, v.redemptions).forEach(function (bid) {
      const r = v.redemptions[bid];
      entries.push(clean({
        kind: "voucher", auto: mark,
        text: "redeemed " + amount(r && r.amount, opts.currency) + " of voucher " + v.code + " against " + bookingToken(bid),
        bookings: keyed([bid]),
      }));
    });
    newKeys(was.reversals, v.reversals).forEach(function (rid) {
      const r = v.reversals[rid];
      const bid = r && r.bookingId;
      entries.push(clean({
        kind: "voucher", auto: mark,
        text: "restored " + amount(r && r.amount, opts.currency) + " to voucher " + v.code +
          (bid ? " from " + bookingToken(bid) : ""),
        bookings: bid ? keyed([bid]) : undefined,
      }));
    });
  });
  return entries;
}

// v18.2.0 phase 81 (round 2's loose end): the amount with its currency —
// `money()`, "20 €" — where the entry said "redeemed 20 of voucher …" and left
// the reader to know which currency. `useVouchers` passes the restaurant's
// (`settings/general.currency`). Entries already stored keep the text they were
// written with: a log is a record, and nothing rewrites it. No currency (a caller
// that has none) prints the bare number, as before.
function amount(n, currency) {
  const v = Number(n);
  const x = isFinite(v) ? v : 0;
  return currency ? money(x, currency) : x + "";
}

function newKeys(was, now) {
  const old = was || {};
  return Object.keys(now || {}).filter(function (k) { return !(k in old); });
}

// ── Settings and the other whole-node collections ────────────────────────────
//
// WHICH NODE, and WHICH KEYS — never the values. A settings node holds the
// restaurant's configuration, and a log that printed the old and new value of
// every field would be a second copy of the settings screen, in a place nobody
// can edit. The keys are enough to answer "who changed the opening hours".
//
// Returns NULL when nothing actually differs, which is the case that must not
// produce an entry: `writeWithRev` is called on every save whether or not the
// user changed anything, so an unconditional entry would log a row every time
// somebody opened a settings tab and pressed save.
export function settingsWriteEntry(path, prev, next, ctx) {
  const opts = ctx || {};
  const auto = opts.auto === true ? true : undefined;
  const kind = kindForPath(path);
  const label = NODE_LABEL[path] || path;

  // ── A LIST node is not a settings object, and a key diff lies about it ─────
  // `waitlist`, `reminders`, `roles`, `invites` and the standing rules are
  // ARRAYS. A shallow key diff over an array compares INDICES, so it produces
  // "changed the waitlist · 0, 2" — positions nobody can see — and inserting one
  // entry at the front renumbers everything after it and reports the whole list
  // as changed. The honest statement about a list is how long it is.
  if (Array.isArray(prev) || Array.isArray(next)) {
    const a = Array.isArray(prev) ? prev.length : 0;
    const b = Array.isArray(next) ? next.length : 0;
    if (a === b && same(prev, next)) return null;
    if (a === b) return clean({ kind: kind, auto: auto, text: "changed " + label });
    return clean({
      kind: kind, auto: auto,
      text: (b > a ? "added to " : "removed from ") + label + " · " + a + " → " + b,
    });
  }

  const keys = changedKeys(prev, next);
  if (!keys.length) return null;
  return clean({
    kind: kind,
    auto: auto,
    text: "changed " + label + " · " + keys.join(", "),
  });
}

// v18.10.0: a special day (lib/special-days.js) is logged by what it IS — "added
// a special day · Thu 24.12 – Sat 26.12 · Closed · Christmas" — where the key
// diff above would say "changed opening hours · exceptions", the database's
// word. `verb` is "added", "changed" or "removed".
export function specialDayEntry(verb, ex) {
  if (!ex) return null;
  const parts = [rangeLabel(ex), specialHoursLabel(ex)];
  if (ex.note) parts.push(ex.note);
  return clean({ kind: kindForPath("settings/operatingHours"), text: verb + " a special day · " + parts.join(" · ") });
}

// v18.20.0 /code-review: what Settings' Undo of opening hours writes back,
// said as the change it makes. `prev` and `next` are useOperatingHours' state,
// `{week, exceptions}`. The week by the key diff, and each special day by what
// it is: an Undo of a special day leaves the week as it was, so the key diff
// alone said nothing and the log never heard that a closed day came or went
// (measured: `settingsWriteEntry` answered null). Returns a list, maybe empty.
export function hoursRestoreEntries(prev, next) {
  const out = [settingsWriteEntry("settings/operatingHours", { days: prev.week }, { days: next.week })];
  const a = prev.exceptions || {};
  const b = next.exceptions || {};
  Object.keys(b).sort().forEach(function (id) {
    if (!a[id]) out.push(specialDayEntry("added", b[id]));
    else if (!same(a[id], b[id])) out.push(specialDayEntry("changed", b[id]));
  });
  Object.keys(a).sort().forEach(function (id) { if (!b[id]) out.push(specialDayEntry("removed", a[id])); });
  return out.filter(Boolean);
}

// The node's name as a person would say it. A path is a fallback, not a label:
// "changed settings/bookingDefaults" is the database talking to itself.
const NODE_LABEL = {
  "settings/operatingHours": "opening hours",
  "settings/dayShifts": "the shift split",
  "settings/optimizer": "the optimiser settings",
  "settings/layout": "the floor plan",
  "settings/bookingDefaults": "the booking defaults",
  "settings/general": "the general settings",
  "settings/voucherDefaults": "the voucher defaults",
  "settings/tags": "the tag list",
  "settings/whatsapp": "the WhatsApp settings",
  "settings/admin": "the admin settings",
  "tableBlocks": "table blocks",
  "waitlist": "the waitlist",
  "reminders": "the reminders",
  "recurring": "the standing bookings",
  "templates": "the WhatsApp templates",
  "roles": "people and roles",
  "invites": "invitations",
};

function kindForPath(path) {
  if (path === "tableBlocks") return "table";
  if (path === "waitlist") return "waitlist";
  if (path === "reminders") return "reminder";
  if (path === "recurring") return "standing";
  if (path === "roles" || path === "invites") return "people";
  return "settings";
}

// A shallow key diff, which is the right depth for these nodes: they are flat
// records of scalars plus the odd array, and a DEEP diff of `settings/layout`
// would name `tables[3].capacity` at a person who wants to read "the floor
// plan". An array or object child compares by JSON, so a reordering counts —
// deliberately, since reordering the priorities IS the change there.
export function changedKeys(prev, next) {
  const a = prev && typeof prev === "object" ? prev : {};
  const b = next && typeof next === "object" ? next : {};
  const seen = {};
  const out = [];
  Object.keys(a).concat(Object.keys(b)).forEach(function (k) {
    if (seen[k]) return;
    seen[k] = true;
    // `v` is the schema version every one of these nodes carries. It moves on a
    // migration rather than on an edit, and naming it in the log would put a
    // word nobody recognises at the front of an otherwise readable list.
    if (k === "v") return;
    if (!same(a[k], b[k])) out.push(k);
  });
  return out.sort();
}

function same(x, y) {
  if (x === y) return true;
  if (x == null && y == null) return true;
  if (typeof x === "object" || typeof y === "object") {
    try { return JSON.stringify(x) === JSON.stringify(y); } catch { return false; }
  }
  return false;
}

// ── The prune ────────────────────────────────────────────────────────────────
//
// The client half of the rule. Both exist on purpose: the rule is what makes it
// TRUE (a client cannot delete a recent entry however it is asked to), and this
// is what makes the app ASK only for what will be allowed — a prune that sent a
// too-young entry would produce a permission error on every open of the log.
export function isPrunable(entry, now, windowMs) {
  // `entry && Number(entry.at)` is the version this shipped as for one run, and
  // it votes to DELETE a null entry: the `&&` short-circuits to `null`,
  // `Number(null)` is 0 so `isFinite` says yes, and `null < now - a year`
  // coerces to `0 < …` — true. Exactly the trap `lib/clamp.js` records, where
  // `null` and `""` are not absent because `Number()` makes both 0. Caught by
  // the test below rather than in review, which is why that test names the case
  // instead of only the happy path.
  if (!entry || typeof entry !== "object") return false;
  const at = Number(entry.at);
  if (!Number.isFinite(at) || at <= 0) return false;
  // v18.0.0 session 11: the window is an argument, defaulting to the shipped
  // year. Same guard as `pruneActivity`'s and for the same reason — a caller
  // that passes nothing prunes to the DEFAULT rather than to zero, because
  // "zero" here would mean deleting the whole log.
  const span = Number.isFinite(Number(windowMs)) && Number(windowMs) > 0
    ? Number(windowMs) : retentionMs(null);
  return at < now - span;
}


// ── The feed's WINDOW (v18.0.0 session 11) ───────────────────────────────────
//
// Two date strings in, the query's bounds out. It lives here rather than inline
// in App for the reason at the top of this file: it decides WHAT THE APP ASKS
// the database, and a thing that lands `startAt(NaN)` on the one Firebase query
// in the codebase should not also be the only place it can be tested.
//
// The whole design is in the return shape:
//
//   from / to   ms bounds, or NULL for "no bound this side". Null is the
//               resting state of both fields and means the whole log — it is
//               NOT an error, which is the distinction `useActivityFeed` then
//               has to keep, since `Number.isFinite(null)` is false and a
//               finiteness check alone would withhold the default view.
//   badDay      something was typed that is not a date. `isReadableDate`
//               accepts "2026-8-3" and "Sep 13 2026", both of which are NaN
//               once "T00:00:00" is appended — which is the whole reason
//               `dayRangeMs` exists rather than the arithmetic being inline.
//   backwards   a range that ends before it starts. Not a crash: the query
//               would simply return nothing, and that is the point — nothing
//               looks exactly like a quiet week, so the caller is given the
//               difference to say out loud.
//   ok          whether to run the query at all. `badDay` is the half that
//               MUST withhold it (NaN bounds throw inside an effect, and the
//               boundary answers a throw by unmounting the app); `backwards`
//               is withheld because there is nothing to ask.
//
// A ONE-DAY window is simply the two fields holding the same date — the FROM
// field contributing that day's first ms and the TO field its last — so "one
// day" is a position of this control rather than a mode beside it.
export function activityWindow(fromDay, toDay) {
  const a = fromDay ? dayRangeMs(fromDay) : null;
  const b = toDay ? dayRangeMs(toDay) : null;
  const badDay = (!!fromDay && !a) || (!!toDay && !b);
  const from = a ? a.from : null;
  const to = b ? b.to : null;
  const backwards = from != null && to != null && from > to;
  return { from: from, to: to, badDay: badDay, backwards: backwards, ok: !badDay && !backwards };
}


// ── Clearing the log records that it was cleared ─────────────────────────────
//
// v18.0.0 session 11. The rules used to refuse a delete of anything under a
// year old, which made the log tamper-EVIDENT by construction. "Remove by date
// or a range of dates" cannot coexist with that floor — the rule cannot tell a
// retention prune from a deliberate clear, because they are the same operation
// on the same node — so the floor moved into the app and THIS took its place.
//
// A clear writes a line naming the range and the count, so a gap in the log is
// visible rather than invisible. Be exact about what that buys: the line is
// itself deletable by the next clear, so this is tamper-evident for ONE pass
// and not tamper-proof. It is the honest half of the trade, and the screen says
// so too rather than implying more.
//
// The entry is written AFTER the deletes, so its own `at` is later than every
// entry it describes — which is what keeps it out of the range it is reporting
// even when that range ends today.
//
// `kind: "data"` because it is the same category as exporting a backup: an
// action on the RECORD rather than on the restaurant.
export function clearedEntry(fromDay, toDay, count) {
  const n = Number(count);
  if (!Number.isFinite(n) || n <= 0) return null;
  const span = fromDay && toDay
    ? (fromDay === toDay ? fromDay : fromDay + " to " + toDay)
    : fromDay ? "from " + fromDay
      : toDay ? "up to " + toDay
        : "all dates";
  return {
    kind: "data",
    text: "cleared the activity log · " + span + " · "
      + n + (n === 1 ? " entry" : " entries"),
  };
}

// ── v18.11.0 (#17): what the Clear button says when the clear comes back ────
// Moved out of `doClearActivity` (`useSettingsPanel`), which keeps the guards,
// the ref and the setters. `res` is `clearActivityAndLog`'s answer: `{removed, refused,
// truncated}`. FOUR outcomes and four sentences. Any two of them sharing a
// sentence is how one situation gets mistaken for another — which is the
// whole reason `refused` and `truncated` are separate flags rather than a
// count of zero and a count that looks complete.
export function clearOutcome(res) {
  const n = res ? res.removed : 0;
  const said = countLabel(n, "entry", "entries");
  if (res && res.refused) {
    // /code-review: this used to name ONE cause — "only once the
    // updated database rules are deployed" — which was true of DEV on the day
    // it was written and is now historical, since the rules are deployed and
    // the clear works. A refusal today means something else: a capability
    // taken away, a role changed, a write that failed. Saying the old sentence
    // would send an admin to redo a deploy they have already done, which is
    // worse than saying less.
    return n > 0
      ? "Cleared " + said + ", then the server refused the rest — check you still have permission to administer the app."
      : "The server refused that clear — check you still have permission to administer the app.";
  }
  if (res && res.truncated) return "Cleared " + said + " — there are more in that range. Press again to continue.";
  if (n > 0) return "Cleared " + said + ".";
  return "There was nothing to clear in that range.";
}
// The clear threw before it could answer.
export const CLEAR_FAILED = "Couldn't clear that range.";


// ── CSV (v18.0.0 session 11) ─────────────────────────────────────────────────
//
// The export half of "remove the data": on the free plan there are no backups,
// so a clear without a way to take a copy first is a one-way door. Pure, so the
// escaping below can be tested rather than eyeballed — which matters more here
// than usual, because every field can contain a GUEST'S NAME and names contain
// commas, quotes and apostrophes as a matter of course.
//
// Three escaping decisions, each of which is a bug if skipped:
//
//   1. Every field is quoted and internal quotes are doubled. RFC 4180. A name
//      like `O"Brien` or any text holding a comma splits into two columns
//      otherwise, silently and only for some rows.
//   2. A BOM. Excel reads a UTF-8 CSV as the local 8-bit codepage without one,
//      so "Estévez" arrives as "EstÃ©vez" — on the machines this restaurant
//      actually uses, which is the only test that counts.
//   3. A leading `=`, `+`, `-` or `@` is prefixed with an apostrophe. Those
//      four make Excel and Sheets treat the cell as a FORMULA, and the text
//      here is partly guest-controlled through resolved names. It is a
//      far-fetched attack on a restaurant's own export and a one-line
//      mitigation, which is the ratio that decides it.
function csvCell(v) {
  let t = v == null ? "" : String(v);
  if (/^[=+\-@]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}

const CSV_HEADER = ["Date", "Time", "Person", "Kind", "What happened", "Automatic"];

function stamp(ms) {
  // /code-review: an unusable `at` exports as EMPTY, not as 1970-01-01.
  // `new Date(Number(undefined) || 0)` is the epoch, and this file's whole
  // claim is that it exports "the rows AS SHOWN" — while `timeOf`/`dateOf` in
  // the modal both render "" for the same row. A spreadsheet sorted by date
  // also puts those fabricated rows at the top, which is where a reader looks
  // first. The old test only counted LINES, so it passed over the wrong bytes.
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) return { date: "", time: "" };
  // v18.15.0: the restaurant's date and time, as the panel shows them.
  return { date: todayStr(new Date(n)), time: clockTime(n) };
}

/**
 * The rows AS SHOWN, resolved. `byId` is the same booking map the panel renders
 * through, so a `{b:<id>}` token becomes the guest's CURRENT name and an
 * anonymised booking exports as "Data removed" — the file inherits the erasure
 * property rather than quietly undoing it, which a dump of the raw node would.
 */
export function activityCsv(rows, byId, gone) {
  const lines = [CSV_HEADER.map(csvCell).join(",")];
  (rows || []).forEach(function (r) {
    if (!r) return;
    const at = stamp(r.at);
    lines.push([
      at.date, at.time, r.email || "",
      r.kind || "",
      rowText(r, byId || {}, gone),
      r.auto ? "yes" : "",
    ].map(csvCell).join(","));
  });
  // CRLF, which is what RFC 4180 says and what Excel is happiest with.
  return "\ufeff" + lines.join("\r\n") + "\r\n";
}

/** `activity-2026-09-13.csv`, or `activity-2026-09-01_2026-09-13.csv`. */
export function activityCsvName(fromDay, toDay) {
  const span = fromDay && toDay
    ? (fromDay === toDay ? fromDay : fromDay + "_" + toDay)
    : fromDay ? "from-" + fromDay
      : toDay ? "to-" + toDay
        : "all";
  return "mgt-activity-" + span + ".csv";
}
