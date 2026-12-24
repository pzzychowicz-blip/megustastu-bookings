// src/lib/booking-merge.js
//
// ── v19.3.0 (#2): what a booking is made of, when two devices change it ─────
// The booking form's SPEC for lib/draft-merge.js: how the form sees a stored row, and
// one entry per thing it changes. `NOT_MERGED` is the rest of the form's keys, each with
// the reason; `tests/booking-merge.test.js` holds the two together to the form's own
// draft (`draftFromBooking`), so a field added to the form fails there until somebody
// has decided what two devices changing it means.
//
// Five fields are not a plain "the same value or another":
//   notes      both texts are kept when both devices only added to them (`joinNotes`).
//              At Save, never under somebody's fingers
//   tags       a set, so both devices' taps apply, at once. Nothing to ask
//   customDur  a seat moves the start and the length together to keep the end where it
//              was booked, which is nobody deciding on another length: a length typed
//              here stands. Only another PLANNED length is the same decision
//   tables     the form holds a pick or a Clear, never the tables themselves, which it
//              draws from the stored row. A party the Optimiser moved is nobody's
//              choice either, so only tables somebody PLACED there clash, or are told
//   guestId    a guest joined from another booking; no person changes it in this form
import { draftFromBooking, enteredPhone, getDur } from "./booking-fields.js";
import { plannedDuration, countLabel } from "./booking-logic.js";
import { normalizePhone, formatPhone } from "./customers.js";
import { normalizeCode, formatCode, money } from "./vouchers.js";
import { cleanTagIds, sameTagIds, tagLabels } from "./tags.js";
import { formatDay } from "./day.js";
import { joinNotes } from "./draft-merge.js";

export const NOT_MERGED = {
  guestTagEdits: "taps, applied at Save to the guest's tags as they are then (saveGuestTags)",
  guestSeed: "only a new booking joins a guest",
  returnOf: "only Book again sets it, on a new booking",
};

const set = (t) => (Array.isArray(t) ? t.slice().sort().join(",") : "");
const len = (d) => d.customDur || getDur(Number(d.size) || 2);
const euros = (d) => Math.max(0, Number(d.deposit) || 0);
const phoneOf = (d, ctx) => normalizePhone(enteredPhone(d.phone, ctx && ctx.prefix));
const picked = (d) => (Array.isArray(d.manualTables) ? d.manualTables : []);
const list = (t) => (t && t.length ? t.join(", ") : "none");
const SEATING = { auto: "Auto", indoor: "Indoor", outdoor: "Outdoor" };

function joinTags(was, d, now) {
  const had = cleanTagIds(was.tags), mine = cleanTagIds(d.tags);
  return { tags: cleanTagIds(cleanTagIds(now.tags)
    .filter(function (id) { return had.indexOf(id) < 0 || mine.indexOf(id) >= 0; })
    .concat(mine.filter(function (id) { return had.indexOf(id) < 0; }))) };
}

export const BOOKING_MERGE = {
  noun: "booking",
  view: function (row) {
    return Object.assign(draftFromBooking(row), {
      tables: Array.isArray(row.tables) ? row.tables : [],
      placed: !!(row._manual || row._locked),
      planned: plannedDuration(row),
    });
  },
  fields: [
    { key: "name", label: "Name", word: "name", text: (d) => d.name || "none" },
    { key: "phone", label: "Phone", word: "phone number",
      same: (a, b, ctx) => phoneOf(a, ctx) === phoneOf(b, ctx),
      text: (d, ctx) => formatPhone(phoneOf(d, ctx)) || "none" },
    { key: "date", label: "Date", word: "date", text: (d) => formatDay(d.date) || "none" },
    { key: "time", label: "Time", word: "time", text: (d) => d.time || "none" },
    { key: "size", label: "Guests", word: "number of guests",
      same: (a, b) => (Number(a.size) || 2) === (Number(b.size) || 2),
      text: (d) => String(Number(d.size) || 2) },
    { key: "preference", label: "Seating", word: "seating preference", text: (d) => SEATING[d.preference] || "Auto" },
    { key: "customDur", label: "Duration", word: "duration",
      same: (a, b) => (a.customDur || 0) === (b.customDur || 0),
      clashes: (was, now) => was.planned !== now.planned,
      told: (was, now) => len(was) !== len(now),
      text: (d) => countLabel(len(d), "min") },
    { key: "status", label: "Status", word: "status",
      text: (d) => String(d.status || "").charAt(0).toUpperCase() + String(d.status || "").slice(1) },
    { key: "tables", label: "Tables", word: "tables", plural: true, live: true,
      same: (a, b) => set(a.tables) === set(b.tables),
      touched: (d) => picked(d).length > 0 || !!d._clearManual,
      agrees: (d, now) => picked(d).length > 0 && set(picked(d)) === set(now.tables),
      take: () => ({ manualTables: [], _clearManual: false }),
      clashes: (was, now) => now.placed,
      told: (was, now) => now.placed,
      text: (d) => (d._clearManual ? "cleared" : list(picked(d).length ? picked(d) : d.tables)) },
    { key: "preferredTables", label: "Preferred tables", word: "preferred tables", plural: true,
      same: (a, b) => set(a.preferredTables) === set(b.preferredTables),
      text: (d) => list(d.preferredTables) },
    { key: "notes", label: "Notes", word: "notes", plural: true, long: true,
      same: (a, b) => String(a.notes || "").trim() === String(b.notes || "").trim(),
      join: function (was, d, now) { const n = joinNotes(was.notes, d.notes, now.notes); return n === null ? null : { notes: n }; },
      text: (d) => String(d.notes || "").trim() || "none" },
    { key: "tags", label: "Occasion", word: "occasion tags", joinNow: true, join: joinTags,
      same: (a, b) => sameTagIds(a.tags, b.tags),
      text: (d, ctx) => list(tagLabels(ctx && ctx.tagList, "occasion", cleanTagIds(d.tags))) },
    { key: "deposit", label: "Deposit", word: "deposit",
      same: (a, b) => euros(a) === euros(b),
      text: (d, ctx) => money(euros(d), (ctx && ctx.currency) || "€") },
    { key: "voucherCode", label: "Voucher", word: "voucher",
      same: (a, b) => normalizeCode(a.voucherCode) === normalizeCode(b.voucherCode),
      text: (d) => (normalizeCode(d.voucherCode) ? formatCode(d.voucherCode) : "none") },
    { key: "guestId", clashes: () => false, told: () => false,
      same: (a, b) => (a.guestId || null) === (b.guestId || null) },
  ],
};
