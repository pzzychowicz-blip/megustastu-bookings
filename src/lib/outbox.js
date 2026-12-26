// src/lib/outbox.js
//
// ── v19.3.0 (#1, Patryk): nothing made offline is lost ──────────────────────
// The Firebase SDK keeps what it could not send in the PAGE's memory. A booking taken
// with no connection said "Booking saved.", and a reload before the connection came back
// lost it (measured, scan of 2026-12-24). So every change is put on the device before it
// is sent, and taken off when the server has it.
//
// This is what is kept and what is made of it, pure. Where it is kept is
// `outbox-store.js`; who sends it on the next start is `useOutbox`.
//
// **An entry is what one write CHANGED**, row by row: `base`, the row the change was made
// on, and `mine`, the row as it left it (null: there was none, or it was removed). The
// write itself is a function in the app's queue, and a function cannot be kept.
//
// By the time it is sent another device may have changed the same row. Then the two
// changes are put together by the rules a late save already has (Patryk, decision 13):
// what only this device changed goes in, what both changed stays theirs and is said.
// `tests/outbox.test.js`.
import { bookingChanged } from "./write-path.js";
import { UNDO_THINGS } from "./delete-undo.js";
import { undoValue, countLabel, linesBeside, plannedDuration, syncLiveDurations } from "./booking-logic.js";
import { todayStr, nowMinutes } from "./day.js";
import { sanitize } from "./booking-fields.js";
import { BOOKING_MERGE } from "./booking-merge.js";
import { givesTables, goneRefusal } from "./booking-save.js";
import { writersSince } from "./draft-merge.js";
import { keptSentence } from "./merge-copy.js";
import { sanitizeVoucher, formatCode } from "./vouchers.js";

// ── rowsBetween: what a write changed ────────────────────────────────────────
// → [{id, base, mine}], for any list of things with an `id`.
export function rowsBetween(prev, next) {
  const was = {}, is = {};
  (prev || []).forEach(function (r) { if (r && r.id != null) was[r.id] = r; });
  const rows = [], at = {};
  (next || []).forEach(function (r) {
    if (!r || r.id == null) return;
    is[r.id] = true;
    const base = was[r.id] || null;
    if (base && !bookingChanged(base, r)) return;
    if (r.id in at) { rows[at[r.id]].mine = r; return; }
    at[r.id] = rows.push({ id: r.id, base: base, mine: r }) - 1;
  });
  Object.keys(was).forEach(function (id) { if (!is[id]) rows.push({ id: was[id].id, base: was[id], mine: null }); });
  return rows;
}

// ── mergeColumns: one row changed here and, since, somewhere else ────────────
// `things` are the columns that say one thing between them. Changed in different columns
// of one thing, both changes stand; the same column in both, and the whole thing stays
// theirs. → {row, clashes}, `clashes` the things that stayed.
function mergeColumns(things, value, base, mine, now, live, stays) {
  const alike = function (k, a, b) { return value(a[k]) === value(b[k]); };
  const was = live(base), here = live(mine), there = live(now);
  const back = {}, clashes = [];
  things.forEach(function (keys) {
    const changed = keys.filter(function (k) { return !alike(k, base, mine) && !alike(k, here, there); });
    if (!changed.length) return;
    if ((stays && stays(keys)) || changed.some(function (k) { return !alike(k, base, now) && !alike(k, was, there); })) { clashes.push(keys); return; }
    changed.forEach(function (k) { back[k] = mine[k]; });
  });
  return { back: back, clashes: clashes };
}

// ── Bookings ─────────────────────────────────────────────────────────────────
// The columns of the row a field of the form is read from, where they are not its own key.
const COLUMNS = { customDur: ["duration", "originalDuration", "customDur"] };
const JOINED = ["notes", "tags"];
const joinOf = function (key) { return BOOKING_MERGE.fields.find(function (f) { return f.key === key; }).join; };
// What a line in the history says once part of its change stayed the other device's. It
// also keeps a "no show" that did not go in from being counted as one (`isNoShow`).
export const PARTLY = " (sent later, not all of it saved)";

// A row with no line of its own is nobody's change: a party the Optimiser moved along, or
// one that gave its table up. Where the other device has since changed what those tables
// were chosen for, sat the party down most of all, it stays where that device has it. If
// two parties then share a table, the reconciliation says so and moves one (v19.3.0).
// So does the other party of a swap (`along`), which has a line, once it has sat down or
// gone since: as in `releaseSwapped`, where the app was never closed. And so does each of
// them where the booking they were moved FOR stays where it is (`held`): it has sat down or
// left, another device has moved it, or it was deleted here and is not after all. Half a swap
// put Ben at the table where Ana was sitting.
const CHOSEN_FOR = ["date", "time", "size", "status", "preference", "preferredTables"];
// …and where and when it sits, which its own move does not change either by then.
const SEAT = ["date", "tables"];
const isSeat = function (keys) { return SEAT.indexOf(keys[0]) >= 0; };
const NOT_THE_SEAT = UNDO_THINGS.filter(function (keys) { return keys.indexOf("tables") < 0 && keys.indexOf("duration") < 0; });
function chosenAnew(base, now) {
  return plannedDuration(base) !== plannedDuration(now) || CHOSEN_FOR.some(function (k) { return undoValue(base[k]) !== undoValue(now[k]); });
}

// Has nobody done anything to it since? Its history aside, and a seated party's length, which
// grows by itself (`live`). Both as a read gives them (`sanitize`), or one the app has just
// made, which lacks a stored one's defaults, is never as it was. **A table the Optimiser gave
// it is nobody's doing** (v19.3.1): one counts where somebody placed it there, on either row,
// and where the party sits, which the Optimiser never moves.
const placed = function (b) { return !!(b._manual || b._locked) || !givesTables(b); };
function asItWas(base, now, live) {
  const was = live(base), is = live(now), byHand = placed(was) || placed(is);
  return UNDO_THINGS.every(function (keys) { return (!byHand && keys[0] === "tables") || keys.every(function (k) { return undoValue(was[k]) === undoValue(is[k]); }); });
}
// A row with its length as every device has it by now.
export function liveNow(b) { return syncLiveDurations([b], todayStr(), nowMinutes())[0]; }

function whoIs(b) { return (b && [b.name, b.time].filter(Boolean).join(", ")) || "a booking"; }

// → {row, told?, held?}: the row as it should be now (null: gone), what has to be said, and
// whether it keeps its seat against this change. `how`: {along, held, unswapped}, the first
// two of a row that is not the one the change is about.
function bookingRow(r, stored, live, how) {
  if (!r.base) return { row: stored || r.mine };           // a new one, or it had arrived
  const base = sanitize(r.base, r.id);
  const mine = r.mine ? sanitize(r.mine, r.id) : null;
  let lines = mine ? linesBeside(mine.history, base.history) : [];
  if (!stored) return { row: null, told: lines.length ? { what: "gone", row: base } : null };
  const now = sanitize(stored, r.id);
  if (!mine) {
    // Removed here. Somebody has worked on it since, so it stays, and that is said.
    return asItWas(base, now, live) ? { row: null } : { row: stored, told: { what: "stays", row: now }, held: true };
  }
  // The server had taken it and only its answer was lost.
  if (lines.length && !linesBeside(lines, now.history).length) return { row: stored };
  const stays = !!how.held || (givesTables(base) && !givesTables(now));
  if (stays && how.along) lines = [];
  const m = mergeColumns(!lines.length && chosenAnew(base, now) ? NOT_THE_SEAT : UNDO_THINGS, undoValue, base, mine, now, live,
    function (keys) { return stays && isSeat(keys); });
  // An Assign on the table a party had already changes no table, and names one all the same.
  const same = function (a, b) { return undoValue(a.tables) === undoValue(b.tables); };
  const pinned = !base._manual && !!mine._manual && same(base, mine) && !same(base, now);
  if (pinned && !m.clashes.some(function (keys) { return keys[0] === "tables"; })) {
    const seat = UNDO_THINGS.find(function (keys) { return keys[0] === "tables"; });
    seat.forEach(function (k) { delete m.back[k]; });
    m.clashes.push(seat);
  }
  const held = m.clashes.some(isSeat);
  const clashes = m.clashes.filter(function (keys) {
    const key = keys[0];
    const both = JOINED.indexOf(key) >= 0 ? joinOf(key)(base, mine, now) : null;
    if (both) Object.assign(m.back, both);
    return !both;
  });
  // Nothing of it is left to write, and nobody to tell.
  if (!Object.keys(m.back).length && !lines.length) return { row: stored, held: held };
  const said = clashes.length || how.unswapped ? lines.map(function (h) { return Object.assign({}, h, { action: h.action + PARTLY }); }) : lines;
  const row = Object.assign({}, now, m.back, { history: now.history.concat(said) });
  // A party the Optimiser moved along with somebody's change is nobody's change, and it
  // has no line of its own: where that clashes, the other device's floor simply stands.
  if (!clashes.length || !lines.length) return { row: row, held: held };
  const a = BOOKING_MERGE.view(mine), b = BOOKING_MERGE.view(now);
  const kept = BOOKING_MERGE.fields.filter(function (f) {
    const cols = COLUMNS[f.key] || [f.key];
    return f.text && clashes.some(function (keys) { return cols.some(function (k) { return keys.indexOf(k) >= 0; }); })
      && ((pinned && f.key === "tables") || cols.some(function (k) { return undoValue(base[k]) !== undoValue(mine[k]); }))
      && f.text(a, {}) !== f.text(b, {});
  }).map(function (f) { return { key: f.key, mine: a, theirs: b }; });
  return { row: row, held: held, told: kept.length ? { what: "kept", row: row, kept: kept, by: writersSince(base, now).by } : null };
}

// ── Vouchers ─────────────────────────────────────────────────────────────────
// Money: the balance and its ledger are one thing.
const VOUCHER_THINGS = [["value"], ["remaining", "redemptions", "reversals"], ["notes"], ["status"], ["expiresAt"]];
const plain = function (v) { return v; };
const asJson = function (v) { return JSON.stringify(v === undefined ? null : v); };
function voucherRow(r, stored) {
  if (!r.mine) return { row: stored };                     // a voucher is never deleted
  const mine = sanitizeVoucher(r.mine, r.id);
  if (!stored) return { row: mine };
  const now = sanitizeVoucher(stored, r.id);
  const whole = function (v) { return asJson(Object.assign({}, v, { updatedAt: 0 })); };
  if (whole(mine) === whole(now)) return { row: stored };
  if (!r.base) return { row: stored, told: mine.issuedAt === now.issuedAt ? null : { what: "taken", code: r.id } };
  const m = mergeColumns(VOUCHER_THINGS, asJson, sanitizeVoucher(r.base, r.id), mine, now, plain);
  return {
    row: Object.keys(m.back).length ? Object.assign({}, now, m.back) : stored,
    told: m.clashes.length ? { what: "voucher", code: r.id } : null,
  };
}

// ── The waitlist and the table blocks ────────────────────────────────────────
// Things that are added and removed, never edited, so two devices' changes always both
// stand. The very list when there is nothing left to do.
function itemRow(r, stored) { return { row: r.mine ? stored || r.mine : null }; }

const RULES = { bookings: bookingRow, vouchers: voucherRow, waitlist: itemRow, tableBlocks: itemRow };
const idOf = function (node, r) { return node === "vouchers" ? r.code : r.id; };

// ── applyKept: an entry, onto the list as it is now ──────────────────────────
// → {list, told}: `list` is the one that came in when nothing changes. A write about ONE
// booking (`subject`) that has been deleted since does nothing at all, as a replay does:
// whoever was moved along with it was moved for it.
export function applyKept(list, entry, live) {
  const rule = RULES[entry.node], by = {}, out = {}, told = [];
  (list || []).forEach(function (r) { if (r) by[idOf(entry.node, r)] = r; });
  const about = entry.subject != null && entry.rows.find(function (r) { return r.id === entry.subject; });
  if (about && about.base && about.mine && !by[about.id]) return { list: list, told: [{ what: "gone", row: about.base }] };
  let moved = false;
  const other = function (r) { return r.id !== entry.subject; };
  const unswapped = entry.node === "bookings" && entry.rows.some(function (r) {
    const now = by[r.id];
    return other(r) && r.base && r.mine && now && givesTables(r.base) && !givesTables(now) && linesBeside(r.mine.history, r.base.history).length > 0;
  });
  const put = function (r, held) { return rule(r, by[r.id] || null, live || plain, { along: other(r), held: held, unswapped: unswapped }); };
  const first = about ? put(about, false) : null;
  entry.rows.forEach(function (r) {
    const stored = by[r.id] || null, a = r === about ? first : put(r, !!(first && first.held));
    if (a.told) told.push(a.told);
    if (a.row !== stored) { moved = true; out[r.id] = a.row; }
  });
  if (!moved) return { list: list, told: told };
  const next = (list || []).filter(function (r) { return !r || out[idOf(entry.node, r)] !== null; })
    .map(function (r) { return (r && out[idOf(entry.node, r)]) || r; });
  entry.rows.forEach(function (r) { if (out[r.id] && !by[r.id]) next.push(out[r.id]); });
  return { list: next, told: told };
}

// ── What is said ─────────────────────────────────────────────────────────────
// The strip's sentences for what did not go in as it was made, each once.
export function toldSentences(told, ctx) {
  const said = [];
  told.forEach(function (t) {
    const s = t.what === "gone" ? "The change to " + whoIs(t.row) + " was not saved: the booking was deleted on another device."
      : t.what === "stays" ? whoIs(t.row) + " was not deleted: the booking was changed on another device since."
      : t.what === "taken" ? "Voucher " + formatCode(t.code) + " was not saved: another device issued one with the same number. Issue it again under a new number."
      : t.what === "voucher" ? "Voucher " + formatCode(t.code) + " was also changed on another device, and theirs was kept. Check it in Settings → Vouchers."
      : keptSentence(BOOKING_MERGE, whoIs(t.row), t.kept, t.by, ctx);
    if (s && said.indexOf(s) < 0) said.push(s);
  });
  return said;
}

// ── A tap the open app sends late (v19.3.1) ──────────────────────────────────
// The app that stayed open makes its change again on the newest data, where a closed one
// puts in what was kept. **Both end the same and say the same** (Patryk's rule of 24
// December: where both devices changed one thing, theirs stays), so what refuses a late
// tap is here, in the sentences above. Each is a `replayRefusal` (`saveBookings`).
//
// A status, Cancel and No show: a party cancelled here while another device seated it was
// cancelled at its table. One that has the status asked for already is no quarrel.
// `list` is the one the tap was made on, with what this device had changed before it.
export function statusRefusal(id, list, status, ctx) {
  const its = function (b) { return b.id === id; }, gone = goneRefusal(id, list), was = (list || []).find(its);
  return function (prev) {
    const no = gone(prev);
    if (no || !was) return no;
    const now = prev.find(its);
    if (now.status === was.status || now.status === status) return null;
    const mine = Object.assign({}, was, { status: status });
    return toldSentences([{ what: "kept", row: now, kept: [{ key: "status", mine: mine, theirs: now }], by: writersSince(was, now).by }], ctx)[0];
  };
}

// Delete booking. One that is gone already is the delete done. The server takes ANY delete,
// having nothing to compare, so `saveBookings` asks this before it sends one at all.
export function deleteRefusal(id, list) {
  const its = function (b) { return b.id === id; }, was = (list || []).find(its);
  return function (prev) {
    const now = prev.find(its);
    return !was || !now || asItWas(sanitize(was, id), sanitize(now, id), liveNow) ? null : toldSentences([{ what: "stays", row: now }])[0];
  };
}

const changes = function (n) { return countLabel(n, "change", "changes"); };
const verb = function (n, one, many) { return " " + (n === 1 ? one : many); };

// Patryk's words (2026-12-24), but for `loose`: a change this device cannot keep (a
// setting, a reminder, one a manager approved) is lost with the page, and "You can close
// the app" would be untrue beside it.
export const SAVED_HERE = "Saved on this device, not sent yet.";
export const NOT_KEPT = "Not sent yet. Keep the app open until the connection returns.";
export function waitingText(n, loose) {
  if (loose) {
    const stay = " can't be kept if the app closes, so leave it open until ";
    return n ? changes(n) + verb(n, "is", "are") + " saved on this device and will be sent when the connection returns. " + countLabel(loose, "more", "more") + stay + "then."
      : changes(loose) + stay + "the connection returns.";
  }
  if (n) return changes(n) + verb(n, "is", "are") + " saved on this device and will be sent when the connection returns. You can close the app.";
  return "You can keep working. Changes are saved on this device and sent when the connection returns.";
}
export function reconnectText(waiting, sent) {
  return "Connected again." + (waiting ? " Sending " + changes(waiting) + "…" : sent ? " " + changes(sent) + " sent." : "");
}
// Somebody else's, on a shared device: they go out under the name they were made in.
export function othersText(others) {
  return others.map(function (o) { return changes(o.n) + " made by " + o.name + " on this device" + verb(o.n, "has", "have") + " not been sent. " + (o.n === 1 ? "It goes" : "They go") + " when " + o.name + " signs in here."; }).join(" ");
}
// Somebody removed in People, taken off a PIN device with what only they could send.
export function lostText(name) {
  return "Some changes made here by " + name + " had not been sent, and are lost: " + name + " was removed in People.";
}
export function logoutText(n) {
  return changes(n) + verb(n, "has", "have") + " not been sent yet. If you log out now, " + (n === 1 ? "it is" : "they are") + " lost.";
}
// A change kept by an older version of the app waits for a person (Retry or Discard).
export function olderText(labels) {
  return (labels.length === 1 ? labels[0] || "A change" : changes(labels.length)) + ": made before the app was updated, and not sent yet.";
}
