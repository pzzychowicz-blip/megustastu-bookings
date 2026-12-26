// tests/save-path.test.js — v18.3.4 phase 1
//
// ── CHARACTERIZATION: what the save path DOES, pinned before it moves ────────
// v18.3.4 (ROADMAP #13) moves the booking save out of `BookingApp`: `doSaveEdit`
// (355 lines) and `doSaveNew` into pure `applyEdit` / `buildBooking`, the walk-in
// and the weekly occurrence into builders beside them, and the field lists into
// one table. "Write characterization tests first" — and until now no test could
// CALL any of that code: it is closures inside `App.jsx` and `useWalkin.js`, and
// this suite deliberately has no DOM (tests/CLAUDE.md).
//
// So this file runs the app's OWN code. It lifts the functions out of the
// comment-stripped source, compiles them in one scope that binds exactly the
// names their file imports from `src/lib/` (the same module objects), plus
// recorded stubs for the React half (`setError`, the refs, `saveBookings`,
// `flash` …), and drives them through a scenario matrix with the clock frozen.
// Every free name in the lifted text must be bound — ESLint's own `no-undef`
// decides which names those are — so a stub that goes missing fails the
// COMPILE, not just the one scenario that happens to reach it.
//
// Each scenario pins what the save did: every call it made, in order and with
// its arguments (refusals and the field they name included), and the rows its
// write would touch — a created row as one line of JSON in its own key order,
// a changed row field by field, so a key that appears, vanishes, moves or
// turns `undefined` shows. The `replay` line pins the v15.7.0 contract: the
// transform handed to `saveBookings` returns the same object for the same
// `prev` and an equal result for a fresh one.
//
// ── THE RULE THAT MAKES IT WORTH HAVING ─────────────────────────────────────
// The snapshots were generated against v18.3.3's code and reviewed when they
// were taken. **No later commit may change one.** A refactor that moves code
// keeps every snapshot byte-identical; a snapshot that moves is a behaviour
// change, which is a finding, not an expectation to update. Never run this
// file with `-u` to make a refactor pass.
//
// After the move the same scenarios run against the thin wrappers that call
// the lib (the scope picks up whatever the file imports), so this keeps
// guarding App's wiring — the first test that executes the save path at all.
//
// ── DETERMINISM ─────────────────────────────────────────────────────────────
// `vi.setSystemTime` at LOCAL times (the app's clock is local: `todayStr`,
// `getHours`) and TZ pinned to the restaurant's own zone for the file, so a
// history stamp (`toISOString`, UTC) reads the same on every machine.
// `Math.random` is a counter, so `genId()` is reproducible. The default clock
// is 19:30, after the 15:00 cutoff, so `autoOptimizer` defaults to the value
// the app holds then (off); a date that is not today is the optimiser's
// whatever the switch says (`optimizerActiveFor`).

import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import process from "node:process";
import { stripComments } from "../scripts/strip-comments.mjs";
import { liftFunction, liftEffect, compiler, freeNames, importScope as scopeOf } from "./lift.js";
import * as bookingLogic from "../src/lib/booking-logic.js";
import * as bookingFields from "../src/lib/booking-fields.js";
import * as bookingSave from "../src/lib/booking-save.js";
import * as constants from "../src/lib/constants.js";
import * as customers from "../src/lib/customers.js";
import * as vouchers from "../src/lib/vouchers.js";
import * as voucherSettle from "../src/lib/voucher-settle.js";
import * as day from "../src/lib/day.js";
import * as submitGuard from "../src/lib/submitGuard.js";
import * as recurringLib from "../src/lib/recurring.js";
import * as drafts from "../src/lib/drafts.js";
import * as statusChange from "../src/lib/status-change.js";
import * as phoneCountries from "../src/lib/phone-countries.js";
import * as waLib from "../src/lib/whatsapp.js";
import * as draftMerge from "../src/lib/draft-merge.js";
import * as bookingMerge from "../src/lib/booking-merge.js";
import * as mergeCopy from "../src/lib/merge-copy.js";
import * as writePath from "../src/lib/write-path.js";
import * as dbErrorLib from "../src/lib/dbError.js";
import { appCode } from "./app-source.js";

// ── The lib modules the lifted code may bind, by basename ───────────────────
// A lifted function that names an import from any OTHER module (a component, a
// hook, firebase) fails the scope build loudly rather than running without it.
const LIB = {
  "booking-logic": bookingLogic,
  "phone-countries": phoneCountries,
  "booking-fields": bookingFields,
  "booking-save": bookingSave,
  "constants": constants,
  "customers": customers,
  "vouchers": vouchers,
  "voucher-settle": voucherSettle,
  "day": day,
  "submitGuard": submitGuard,
  "recurring": recurringLib,
  "drafts": drafts,
  "status-change": statusChange,
  // v18.16.0: `movedSlot` / `movedReplyWords`, the edit's "did the guest's time move".
  "whatsapp": waLib,
  // v19.3.0 (#2): what another device changed under the open form.
  "draft-merge": draftMerge,
  "booking-merge": bookingMerge,
  "merge-copy": mergeCopy,
  "write-path": writePath,
  // v19.3.0 (#1): the sentence a form says before the bookings have loaded.
  "dbError": dbErrorLib,
  // Settled at once: the half second itself is tests/arm-guard.test.js.
  "arm-guard": { armSettled: () => true, markArmed: () => {}, CONFIRM_MODALS: [] },
};

const read = (rel) => stripComments(readFileSync(new URL("../" + rel, import.meta.url), "utf8")).join("\n");
const APP = appCode();
const WALKIN = read("src/hooks/useWalkin.js");

const compile = compiler(LIB);
const importScope = (src, lifted) => scopeOf(LIB, src, lifted, {});

// ── App's save path, lifted ─────────────────────────────────────────────────
// `doSave` is the door both kinds of save go through (validation, the prompts,
// then one of the two paths); the helpers it and they call are App code too.
// v18.3.4: `memoByPrev` moved to lib/booking-save.js, so it is bound as an
// import now rather than lifted.
const APP_SAVE_NAMES = [
  "withClearedSeats", "undoDelta",
  "planEdit", "planNew",
  // v18.16.0: the edit's landing drafts a moved WhatsApp guest's new time.
  "draftMoved",
  "doSaveEdit", "doSaveNew", "doSave", "openEdit",
  // v19.3.0 (#1): what a new booking's landing sets off, from the data kept beside it.
  "followBooking",
  // v19.3.1: what hangs on an edit that is refused later. These runs move no money
  // (tests/late-money.test.js does).
  "withMoney", "settleMoney",
  "planRefused", "save",
  // v19.3.0 (#2): what Save has to ask first, where both devices changed one field.
  "bothAsk", "answerBoth",
];
const APP_SAVE = APP_SAVE_NAMES.map((n) => liftFunction(APP, n));
const APP_GENERATOR = [liftEffect(APP, "dueOccurrences(recurring.rules", "generate")];
const WALKIN_SAVE = ["getNextWalkinNum", "closedNow", "doSaveWalkin"].map((n) => liftFunction(WALKIN, n));

// ── The clock ───────────────────────────────────────────────────────────────
const TODAY = "2026-10-07";   // a Wednesday
const T = "2026-10-14";       // the Wednesday after: the optimiser always owns it
const NEXT = "2026-10-15";    // the Thursday after T
const PAST = "2026-09-30";    // the Wednesday before TODAY
const REAL_TZ = process.env.TZ;
beforeAll(() => { process.env.TZ = "Atlantic/Canary"; });
afterAll(() => { if (REAL_TZ === undefined) delete process.env.TZ; else process.env.TZ = REAL_TZ; });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function freeze(at) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(at));
  let seq = 0;
  vi.spyOn(Math, "random").mockImplementation(() => ((++seq * 0.137) % 1));
  const d = new Date();
  return { today: day.todayStr(d), nowMins: d.getHours() * 60 + d.getMinutes() };
}

// ── Fixtures ────────────────────────────────────────────────────────────────
// A stored booking, field for field as v18.3.3's `sanitize` returns it — built
// by hand rather than BY `sanitize`, because `sanitize` is one of the things
// this version rewrites and the inputs must not move with it.
// v18.5.0: plus the three tag fields that version's `sanitize` returns (`tags`,
// `guestTags`, `guestTagsAt`), as an untagged booking holds them. Without them
// every edit here would report `tags: <absent> → []`, which is the fixture
// being a row the app can no longer hold, and no finding about the save.
function bk(id, o) {
  const b = Object.assign({
    id, name: "Guest " + id, phone: "", date: T, time: "20:00", scheduledTime: null,
    size: 2, duration: 90, originalDuration: null, preference: "auto", notes: "",
    status: "confirmed", tables: [], customDur: null, _manual: false, _locked: false,
    _conflict: false, preferredTables: [], returnOf: null, history: [], noShow: false,
    deposit: 0, voucherCode: "", recurringId: null, recurringDate: null,
    anonymized: false, guestId: null, stayedMin: 0, updatedAt: 1,
    tags: [], guestTags: [], guestTagsAt: 0,
  }, o);
  if (b.scheduledTime === null) b.scheduledTime = b.time;
  if (b.originalDuration === null) b.originalDuration = b.duration;
  return b;
}
// The edit form's draft for `b`, exactly as `openEdit` builds it (the harness
// proves that below), with `o` on top — what a person changed before Save.
function draftOf(b, o) {
  return Object.assign({
    name: b.name, phone: b.phone || "", date: b.date, time: b.time, size: b.size,
    preference: b.preference, notes: b.notes || "", status: b.status,
    customDur: (b.originalDuration || b.duration) !== bookingLogic.getDur(b.size) ? (b.originalDuration || b.duration) : null,
    deposit: b.deposit ? String(b.deposit) : "", voucherCode: b.voucherCode || "",
    manualTables: [], preferredTables: Array.isArray(b.preferredTables) ? b.preferredTables.slice() : [], returnOf: null,
    guestId: b.guestId || null, guestSeed: null,
    tags: Array.isArray(b.tags) ? b.tags.slice() : [], guestTagEdits: [],
  }, o);
}
// A new booking's draft, as `openNew` seeds it (`EMPTY_FORM`, phone "+").
function newDraft(o) {
  return Object.assign({}, constants.EMPTY_FORM, { date: T, time: "20:00" }, o);
}
const tableIds = () => constants.ALL_TABLES.map((t) => t.id);
// Every table on `date` held at `time` by its own two-top, f01…f13.
function fullDay(date, time, locked) {
  return tableIds().map((t, i) => bk("f" + String(i + 1).padStart(2, "0"), {
    date, time, tables: [t], _locked: !!locked, _manual: !!locked,
  }));
}
// The four indoor tables held at `time` by parties nobody can move.
function indoorFull(date, time) {
  return ["10", "11", "12", "13"].map((t) => bk("in" + t.slice(1), { date, time, tables: [t], _locked: true, _manual: true }));
}

// ── What a run is reduced to ────────────────────────────────────────────────
// Absent and `undefined` are different things to Firebase (`set()` THROWS on an
// undefined property), so neither is allowed to collapse into the other here.
const J = (v) => JSON.stringify(v, (k, x) => (x === undefined ? "<undefined>" : x));
const show = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? J(o[k]) : "<absent>");
// The children a write would touch — the same question `buildPatch` asks: a
// created row in full (in its own key order), a changed row field by field, a
// deleted row by id. A row whose key ORDER moved counts as changed: the
// diff-write's `contentKey` is an order-sensitive JSON compare.
function written(before, next) {
  const byId = new Map(before.map((b) => [b.id, b]));
  const rows = {};
  next.forEach((b) => {
    const was = byId.get(b.id);
    if (!was) { rows[b.id] = "created " + J(b); return; }
    const ch = {};
    Array.from(new Set(Object.keys(was).concat(Object.keys(b)))).sort().forEach((k) => {
      const a = show(was, k), z = show(b, k);
      if (a !== z) ch[k] = a + " → " + z;
    });
    if (Object.keys(was).join() !== Object.keys(b).join()) ch["(key order)"] = Object.keys(b).join(",");
    if (Object.keys(ch).length) rows[b.id] = ch;
  });
  before.forEach((b) => { if (!next.some((n) => n.id === b.id)) rows[b.id] = "deleted"; });
  return rows;
}
function render(c) {
  return c[0] + "(" + c.slice(1).map((a) => (typeof a === "function" ? "<fn>" : J(a))).join(", ") + ")";
}
function reduce(h) {
  (h.landings || []).splice(0).forEach((land) => land());
  const out = { calls: h.calls.map(render) };
  if (h.writes.length) out.writes = h.writes.map((w) => ({ rows: written(w.prev, w.next), replay: w.replay }));
  if (h.guardRef) out.guard = h.guardRef.current;
  return out;
}
// A `saveBookings` that does what the real one does with the transform —
// applies it to the mirror (`bookingsRef.current`) — and records the result.
function saver(h, mirror, dispatchOk) {
  return (...args) => {
    const fn = args[0];
    let next, replay;
    if (typeof fn === "function") {
      next = fn(mirror);
      replay = (fn(mirror) === next ? "same prev → same object" : "same prev → recomputed")
        + "; fresh prev → " + (J(fn(mirror.map((b) => Object.assign({}, b)))) === J(next) ? "equal" : "DIFFERENT");
    } else { next = fn; replay = "value form"; }
    h.writes.push({ prev: mirror, next, replay });
    // v18.4.6: the third argument is the write's report. It is recorded by
    // the names it carries, and a dispatched write LANDS when the run is read
    // (`reduce`), after everything the handler did, as the server's answer
    // does. A held one (`dispatchOk: false`) never lands here.
    const report = args[2];
    // A user write's `isSilent` is false and says nothing; `true` is recorded.
    // v18.4.9: the report's CALLBACKS are what the snapshots name. `subject`
    // (the booking the write is about, a plain id) is kept beside them in
    // `h.subjects` and asserted by its own tests below.
    (h.subjects = h.subjects || []).push(report ? report.subject : undefined);
    const rest = (args[1] ? [args[1]] : []).concat(report ? [{ report: Object.keys(report).filter((k) => typeof report[k] === "function").sort() }] : []);
    h.calls.push(["saveBookings", typeof fn === "function" ? "<fn>" : "<value>"].concat(rest));
    if (report && report.onLanded && dispatchOk) (h.landings = h.landings || []).push(report.onLanded);
    // v18.4.8: a held write that is then dropped (`discarded: true`) is told
    // so at the same moment a landing would be, after the handler has run.
    if (report && report.onDiscarded && !dispatchOk && h.discarded) (h.landings = h.landings || []).push(report.onDiscarded);
    return dispatchOk;
  };
}

// ── Runners ─────────────────────────────────────────────────────────────────
// BookingApp's half of the booking form's save: everything `doSave`,
// `doSaveEdit`, `doSaveNew` and `openEdit` read that is not a lib import —
// state as values, refs as `{current}`, setters and side-effects as recorders.
// `opts`: bookings, mirror (bookings), form, editId, blocks, autoOptimizer
//   (false), swapAffected, at (TODAY 19:30), statusOverride, pendingWaitlist,
//   guard (READY), dispatchOk (true), discarded (false: a held write stays
//   queued), env (overrides).
function appEnv(opts) {
  const clock = freeze(opts.at || TODAY + "T19:30:00");
  const bookings = opts.bookings || [];
  const h = { calls: [], writes: [], guardRef: { current: opts.guard || submitGuard.READY } };
  const rec = (name) => (...args) => { h.calls.push([name].concat(args)); };
  h.pendingWaitlistRef = { current: opts.pendingWaitlist || null };
  h.discarded = opts.discarded === true;
  h.env = Object.assign({
    bookings,
    liveBookings: bookingLogic.syncLiveDurations(bookings, clock.today, clock.nowMins),
    editId: opts.editId || null,
    tableBlocks: opts.blocks || [],
    autoOptimizer: opts.autoOptimizer === true,
    swapAffected: opts.swapAffected || null,
    nowMins: clock.nowMins,
    today: clock.today,
    generalSettings: { phonePrefix: "+34", pinnedCountries: ["ES", "GB"], undoSecs: 10, defaultBookingSize: 2 },
    // v18.5.0: the tag list (`settings/tags`), which the edit hands `applyEdit`
    // for the label in an occasion tag's history clause.
    tagList: { v: 1, guest: [{ id: "g-allergy", label: "Allergy" }, { id: "g-vip", label: "VIP" }], occasion: [{ id: "o-birthday", label: "Birthday" }] },
    saveGuardRef: h.guardRef,
    statusOverrideRef: { current: opts.statusOverride || null },
    formRef: { current: opts.form || null },
    redeemAskedRef: { current: false },
    moneyRef: { current: null }, putBackVoucher: () => 0, queueMicrotask,
    seatAskedRef: { current: false },
    clearedSeatsRef: { current: null },
    // v19.3.0 (#2): the stored row as the form last showed it (`opts.follow`: with a
    // clash on it), as `openEdit` leaves it, and what the rules need of the settings.
    formFollow: opts.follow || draftMerge.startFollow(bookings.find((b) => b.id === opts.editId) || null),
    formRow: bookings.find((b) => b.id === opts.editId) || null,
    formGone: opts.gone || "",
    mergeCtx: { prefix: "+34", currency: "€", tagList: null, me: "staff@mgt.test", roles: [] },
    bothChanged: opts.bothChanged || null,
    setBothChanged: rec("setBothChanged"),
    formBaseline: opts.baseline || opts.form || null,
    setForm: rec("setForm"), setFormBaseline: rec("setFormBaseline"), setFormFollow: rec("setFormFollow"),
    resumeSaveRef: { current: false },
    // The reminder editor raises the same window; its save is the one Settings' Undo tracks.
    reminderAsk: () => opts.reminderAsk || null,
    settingsUndo: { save: { reminderSave: rec("reminderSave") } },
    setWriteWarning: (v) => { h.calls.push(["setWriteWarning", typeof v === "function" ? v(opts.warned || null) : v]); },
    pendingWaitlistRef: h.pendingWaitlistRef,
    getUser: () => "staff@mgt.test",
    setError: rec("setError"),
    setErrorField: rec("setErrorField"),
    saveBookings: saver(h, opts.mirror || bookings, opts.dispatchOk !== false),
    flash: rec("flash"),
    flashDragMsg: rec("flashDragMsg"),
    // v18.16.0: `armUndo` hands back its pill, and `noteUndo` says whether that
    // pill was still up to take a clause (`opts.pillGone`: it was not).
    armUndo: (snaps, ...rest) => { h.calls.push(["armUndo", (snaps || []).map((x) => x.id)].concat(rest)); return "pill"; },
    withdrawUndo: (pill) => h.calls.push(["withdrawUndo", pill]),
    noteUndo: (pill, clause) => { h.calls.push(["noteUndo", pill, clause]); return !!pill && !opts.pillGone; },
    setShowForm: rec("setShowForm"),
    setViewDate: rec("setViewDate"),
    setSeatNote: rec("setSeatNote"),
    addRule: (...args) => { h.calls.push(["addRule"].concat(args)); return args[0]; },
    removeFromWaitlist: rec("removeFromWaitlist"),
    holdWaitlistEntry: rec("holdWaitlistEntry"),
    releaseWaitlistEntry: rec("releaseWaitlistEntry"),
    wa: {
      completeModifyApply: rec("wa.completeModifyApply"),
      // v18.16.0: the hook's answer is the scenario's (`opts.movedReply`:
      // "drafted" · "closed" · absent, which is null, nothing linked).
      draftMovedReply: (...args) => { h.calls.push(["wa.draftMovedReply"].concat(args)); return opts.movedReply || null; },
      takeDraftSource: () => opts.draftSource || null,
      completeDraftAccept: rec("wa.completeDraftAccept"),
      linkBookingByPhone: rec("wa.linkBookingByPhone"),
    },
    voucherToAsk: () => false,
    voucherToRestore: () => false,
    setVoucherAsk: rec("setVoucherAsk"),
    setVoucherBack: rec("setVoucherBack"),
    setSeatClash: rec("setSeatClash"),
    refused: () => false,
    // v19.0.0 phase 10: what a refusal hands a manager's approval. These runs
    // refuse nothing, so it is built and thrown away.
    askAbout: () => ({}), later: () => () => {}, laterOn: () => () => {},
    standingOn: () => true,
    // v19.3.0 (#1): the bookings have loaded, and no rule is there yet (`followBooking`).
    bookingsReady: opts.ready !== false, recurring: { rules: [] },
    // v19.3.0 (#2): an edit hands over the stored row too, which is what the form is
    // followed from. The snapshots name it; its own test holds which one it is.
    openForm: (draft, row) => { h.openedOn = row; h.calls.push(["openForm", draft].concat(row ? ["row " + row.id] : [])); },
    setEditId: rec("setEditId"),
    setSwapAffected: rec("setSwapAffected"),
    setShowHistory: rec("setShowHistory"),
    confirmKitchen: opts.confirmKitchen || null,
    setConfirmKitchen: rec("setConfirmKitchen"),
    phoneDoorRef: { current: null },
  }, opts.env);
  return h;
}
// One Save of the booking form, through `doSave`.
function runSave(opts) {
  const h = appEnv(opts);
  compile(APP, APP_SAVE, h.env).doSave();
  const out = reduce(h);
  // Kept off the snapshots (non-enumerable): the tests below read it.
  Object.defineProperty(out, "subjects", { value: h.subjects || [], enumerable: false });
  if (opts.pendingWaitlist) out.pendingWaitlistAfter = h.pendingWaitlistRef.current;
  return out;
}
// One press of the form's Save button, through `save`, which asks the kitchen
// question before `doSave`. `doSave` alone cannot see that order.
function runPress(opts, statusOverride) {
  const h = appEnv(opts);
  compile(APP, APP_SAVE, h.env).save(statusOverride);
  return reduce(h);
}
// `openEdit(b)`: what the edit form opens with.
function runOpenEdit(b, env) {
  const h = appEnv({ bookings: [b], pendingWaitlist: "w1", env });
  compile(APP, APP_SAVE, h.env).openEdit(b);
  return { calls: h.calls.map(render), pendingWaitlistAfter: h.pendingWaitlistRef.current };
}
// The draft object `openEdit` hands to `openForm`.
function openEditDraft(b) {
  const h = appEnv({ bookings: [b] });
  compile(APP, APP_SAVE, h.env).openEdit(b);
  return h.calls.find((c) => c[0] === "openForm")[1];
}
// `useWalkin`'s half of the walk-in form's Seat.
function walkinEnv(opts) {
  freeze(opts.at || TODAY + "T19:30:00");
  const bookings = opts.bookings || [];
  const h = { calls: [], writes: [], guardRef: { current: opts.guard || submitGuard.READY } };
  const rec = (name) => (...args) => { h.calls.push([name].concat(args)); };
  h.env = {
    bookings,
    walkinForm: opts.form || null,
    ready: opts.ready !== false,   // v19.3.0 (#1): have the bookings loaded?
    walkinGuardRef: h.guardRef,
    setWalkinError: rec("setWalkinError"),
    saveBookings: saver(h, bookings, true),
    getUser: () => "staff@mgt.test",
    setShowWalkin: rec("setShowWalkin"),
    setViewDate: rec("setViewDate"),
  };
  return h;
}
// One Seat of the walk-in form, through `doSaveWalkin`.
function runWalkin(opts) {
  const h = walkinEnv(opts);
  compile(WALKIN, WALKIN_SAVE, h.env).doSaveWalkin();
  return reduce(h);
}
// The standing-booking generator effect's closure.
function generatorEnv(opts) {
  freeze(opts.at || TODAY + "T19:30:00");
  const bookings = opts.bookings || [];
  const h = { calls: [], writes: [], guardRef: null };
  h.env = Object.assign({
    resyncing: false,
    firstLoadCount: { current: bookings.length },
    recurring: { v: 1, enabled: true, horizonWeeks: opts.horizonWeeks || 2, rules: opts.rules || [] },
    bookings,
    tableBlocks: opts.blocks || [],
    autoOptimizer: false,
    saveBookings: saver(h, bookings, true),
  }, opts.env);
  return h;
}
// One pass of the generator effect.
function runGenerator(opts) {
  const h = generatorEnv(opts);
  compile(APP, APP_GENERATOR, h.env).generate();
  return reduce(h);
}
const weekly = (o) => Object.assign({
  id: "wk", name: "Weekly", phone: "+34 600 000 001", size: 2, weekday: 3, time: "20:00",
  preference: "auto", notes: "", active: true, skipDates: [], createdAt: 1, startDate: TODAY,
}, o);

// ═════════════════════════════════════════════════════════════════════════════
describe("the harness runs the code it claims to", () => {
  it("every lifted function compiles with every free name bound", () => {
    expect(Object.keys(compile(APP, APP_SAVE, appEnv({}).env))).toEqual(APP_SAVE_NAMES);
    expect(Object.keys(compile(WALKIN, WALKIN_SAVE, walkinEnv({}).env))).toEqual(["getNextWalkinNum", "closedNow", "doSaveWalkin"]);
    expect(Object.keys(compile(APP, APP_GENERATOR, generatorEnv({}).env))).toEqual(["generate"]);
  });
  it("binds no stub the lifted code does not use", () => {
    // A stub nobody reads is a wiring that has gone and a harness that has not
    // noticed. (Run per group: the two halves of App share one env.)
    const unused = (src, lifted, env) => {
      const text = lifted.join("\n"), imports = importScope(src, text);
      const used = new Set(freeNames(text).filter((n) => !(n in imports)));
      return Object.keys(env).filter((k) => !used.has(k));
    };
    expect(unused(APP, APP_SAVE, appEnv({}).env)).toEqual([]);
    expect(unused(WALKIN, WALKIN_SAVE, walkinEnv({}).env)).toEqual([]);
    expect(unused(APP, APP_GENERATOR, generatorEnv({}).env)).toEqual([]);
  });
  it("refuses to run with a name it cannot bind", () => {
    const env = appEnv({}).env;
    delete env.armUndo;
    expect(() => compile(APP, APP_SAVE, env)).toThrow(/does not bind: armUndo/);
    expect(() => importScope('import { Overlay } from "./components/atoms";', "Overlay(")).toThrow(/does not provide/);
  });
  it("binds the very module objects the app imports", () => {
    const scope = importScope(APP, APP_SAVE.join("\n"));
    // v18.3.4: the saves' decisions are imports now (lib/booking-save.js).
    expect(scope.applyEdit).toBe(bookingSave.applyEdit);
    expect(scope.buildBooking).toBe(bookingSave.buildBooking);
    expect(scope.draftFromBooking).toBe(bookingFields.draftFromBooking);
    expect(scope.syncLiveDurations).toBe(bookingLogic.syncLiveDurations);
    // …and the other two new bookings' records (phase 7).
    expect(importScope(WALKIN, WALKIN_SAVE.join("\n")).walkinBooking).toBe(bookingSave.walkinBooking);
    // v18.4.4: the generator hands its write to `withOccurrences` (lib/recurring.js),
    // which builds the record; App no longer names `occurrenceBooking`.
    expect(importScope(APP, APP_GENERATOR.join("\n")).withOccurrences).toBe(recurringLib.withOccurrences);
  });
  it("draftOf builds exactly the draft openEdit opens with", () => {
    [
      bk("b1", { tables: ["4"], deposit: 20, voucherCode: "ABCD2345", preferredTables: ["4"], guestId: "gx", notes: "n", phone: "+34 600 000 001" }),
      bk("b2", { time: "19:30", scheduledTime: "19:00", duration: 60, originalDuration: 60, customDur: 60 }),
      bk("b3", { size: 6, duration: 120, phone: null, notes: undefined, preferredTables: "x", guestId: undefined }),
    ].forEach((b) => expect(J(draftOf(b))).toBe(J(openEditDraft(b))));
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — doSave's own refusals, before either path", () => {
  it("no name", () => {
    expect(runSave({ form: newDraft({ name: " " }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("name")",
          "setError("Customer name is required.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("a number typed without its country code", () => {
    expect(runSave({ form: newDraft({ name: "Ana", phone: "600 111 222" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("phone")",
          "setError("Choose the country code for this phone number.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("no date", () => {
    expect(runSave({ form: newDraft({ name: "Ana", date: "" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("date")",
          "setError("Please set a date.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("no time", () => {
    expect(runSave({ form: newDraft({ name: "Ana", time: "" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("time")",
          "setError("Please set a time.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("a time the app cannot read", () => {
    expect(runSave({ form: newDraft({ name: "Ana", time: "8pm" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("time")",
          "setError("That time could not be read — please set it again.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("before the day opens", () => {
    expect(runSave({ form: newDraft({ name: "Ana", time: "12:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("time")",
          "setError("Bookings on this day are accepted between 13:00 and 22:00.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("after the last start", () => {
    expect(runSave({ form: newDraft({ name: "Ana", time: "21:50" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("time")",
          "setError("The last start on Wednesdays is 21:45.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("hand-picked tables somebody else holds", () => {
    const b2 = bk("b2", { tables: ["5"] });
    expect(runSave({ bookings: [b2], form: newDraft({ name: "Ana", time: "20:30", manualTables: ["5"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Selected tables are not available at this time.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("a second tap after the save went out does nothing at all", () => {
    expect(runSave({ guard: submitGuard.DISPATCHED, form: newDraft({ name: "Ana" }) })).toMatchInlineSnapshot(`
      {
        "calls": [],
        "guard": "dispatched",
      }
    `);
  });
  it("asks about the voucher before completing", () => {
    const b1 = bk("b1", { tables: ["1"], voucherCode: "ABCD2345" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "completed" }), env: { voucherToAsk: () => true } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setVoucherAsk({"id":"b1","status":"completed","from":"form"})",
        ],
        "guard": "ready",
      }
    `);
  });
  it("asks about the redemption before walking a completed booking back", () => {
    const b1 = bk("b1", { tables: ["1"], status: "completed", voucherCode: "ABCD2345" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed" }), env: { voucherToRestore: () => true } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setVoucherBack({"id":"b1","status":"confirmed","from":"form"})",
        ],
        "guard": "ready",
      }
    `);
  });
  it("asks before seating a party on a seated party's table", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"] });
    const b2 = bk("b2", { date: TODAY, time: "18:30", tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { status: "seated" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setSeatClash({"id":"b1","status":"seated","from":"form","others":[{"id":"b2","name":"Guest b2","time":"18:30","tables":["4"]}]})",
        ],
        "guard": "ready",
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — an edit on a day the optimiser owns", () => {
  it("notes only", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { notes: "window seat" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: notes updated"}]",
                "notes": """ → "window seat"",
              },
            },
          },
        ],
      }
    `);
  });
  // v18.17.0 (I): until then any save re-placed it (4 → 1). The pass keeps a
  // party where its tables still suit it (`applyOptKeep`).
  it("notes only, on a table the optimiser would not choose: it stays there", () => {
    const b1 = bk("b1", { tables: ["4"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { notes: "window seat" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: notes updated"}]",
                "notes": """ → "window seat"",
              },
            },
          },
        ],
      }
    `);
  });
  it("nothing changed: a history line, and no undo", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: saved (no field changes)"}]",
              },
            },
          },
        ],
      }
    `);
  });
  it("a time change into another party's window", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const b2 = bk("b2", { time: "18:30", tables: ["1"] });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { time: "19:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.draftMovedReply("b1", {"date":"2026-10-14","time":"19:00","from":{"date":"2026-10-14","time":"20:00"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 20:00→19:00"}]",
                "scheduledTime": ""20:00" → "19:00"",
                "tables": "["1"] → ["2"]",
                "time": ""20:00" → "19:00"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a date change", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-15")",
          "wa.draftMovedReply("b1", {"date":"2026-10-15","time":"20:00","from":{"date":"2026-10-14","time":"20:00"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "date": ""2026-10-14" → "2026-10-15"",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: date 2026-10-14→2026-10-15"}]",
              },
            },
          },
        ],
      }
    `);
  });
  // v18.16.0: what the landing does with the hook's answer. The date change
  // above is the null case (nothing linked): the hook is asked and nothing is said.
  it("a moved WhatsApp guest: the landing says the reply is drafted, on the edit's own Undo pill", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }), movedReply: "drafted" });
    expect(out.calls.slice(-2)).toEqual([
      'wa.draftMovedReply("b1", {"date":"2026-10-15","time":"20:00","from":{"date":"2026-10-14","time":"20:00"}})',
      'noteUndo("pill", "reply drafted")',
    ]);
  });
  it("…and a closed window the same way, having drafted nothing", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }), movedReply: "closed" });
    expect(out.calls[out.calls.length - 1]).toBe('noteUndo("pill", "guest\'s WhatsApp window is closed")');
  });
  it("a landing that finds the pill gone says it in the toast slot instead", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const drafted = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }), movedReply: "drafted", pillGone: true });
    expect(drafted.calls.slice(-2)).toEqual([
      'noteUndo("pill", "reply drafted")',
      'flashDragMsg("The new time is drafted in the guest\'s WhatsApp chat.", true)',
    ]);
    const closed = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }), movedReply: "closed", pillGone: true });
    expect(closed.calls[closed.calls.length - 1]).toBe('flashDragMsg("The guest\'s WhatsApp window is closed, so no reply was drafted.", false)');
  });
  it("a held save drafts nothing: the hook is not asked until the write lands", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }), movedReply: "drafted", dispatchOk: false });
    expect(out.calls.join("\n")).not.toMatch(/draftMovedReply|flashDragMsg|noteUndo/);
  });
  // v19.3.0 (#2): every edit hears its landing now, because a save sent again on newer
  // data may have given a field up to another device. One that did neither says nothing.
  it("an edit that leaves the date and the time alone lands with nothing to say", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 3 }), movedReply: "drafted" });
    expect(out.calls).toContain('saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})');
    expect(out.calls.join("\n")).not.toMatch(/draftMovedReply|flashDragMsg|setWriteWarning/);
  });
  it("a preference change", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { preference: "indoor" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: pref auto→indoor"}]",
                "preference": ""auto" → "indoor"",
                "tables": "["1"] → ["10"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("preferred tables", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { preferredTables: ["5"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: preferred tables: 5"}]",
                "preferredTables": "[] → ["5"]",
                "tables": "["1"] → ["5"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("a bigger party on a full evening: everyone after it moves along a table", () => {
    const day = fullDay(T, "20:00", false);
    expect(runSave({ bookings: day, editId: "f01", form: draftOf(day[0], { size: 3 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("f01", true)",
          "flash(null, "")",
          "armUndo(["f01","f02","f03","f04","f05","f06","f07","f08","f09"], "f01", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "f01": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: size 2→3"}]",
                "size": "2 → 3",
                "tables": "["1"] → ["9"]",
              },
              "f02": {
                "tables": "["2"] → ["1"]",
              },
              "f03": {
                "tables": "["3"] → ["2"]",
              },
              "f04": {
                "tables": "["4"] → ["3"]",
              },
              "f05": {
                "tables": "["5"] → ["4"]",
              },
              "f06": {
                "tables": "["6"] → ["5"]",
              },
              "f07": {
                "tables": "["7"] → ["6"]",
              },
              "f08": {
                "tables": "["8"] → ["7"]",
              },
              "f09": {
                "tables": "["9"] → ["8"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("seated outside its zone, and this save put it there", () => {
    const b1 = bk("b1", { preference: "indoor", _conflict: true });
    expect(runSave({ bookings: indoorFull(T, "20:00").concat([b1]), editId: "b1", form: draftOf(b1, { notes: "anniversary" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "Seated outdoor: indoor was full.")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "_conflict": "true → false",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: notes updated"}]",
                "notes": """ → "anniversary"",
                "tables": "[] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
  // v18.17.0 (I): revived, it keeps its table while that still suits it (was 4 → 1).
  it("a cancelled booking revived", () => {
    const b1 = bk("b1", { tables: ["4"], status: "cancelled" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status cancelled→confirmed"}]",
                "status": ""cancelled" → "confirmed"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a cancelled booking with no table: its size can still be corrected", () => {
    const b1 = bk("b1", { status: "cancelled", _conflict: true });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 3 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: size 2→3"}]",
                "size": "2 → 3",
              },
            },
          },
        ],
      }
    `);
  });
  it("confirmed → pending", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "pending" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status confirmed→pending"}]",
                "status": ""confirmed" → "pending"",
              },
            },
          },
        ],
      }
    `);
  });
  it("pending → confirmed through Save & confirm", () => {
    const b1 = bk("b1", { tables: ["1"], status: "pending" });
    expect(runSave({ bookings: [b1], editId: "b1", statusOverride: "confirmed", form: draftOf(b1) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status pending→confirmed"}]",
                "status": ""pending" → "confirmed"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a guest join and nothing else: the seed is stamped, and there is no undo", () => {
    const b1 = bk("b1", { tables: ["1"], name: "Lola" });
    const b2 = bk("b2", { date: PAST, name: "Lola", tables: ["4"], status: "completed" });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { guestId: "gb2", guestSeed: "b2" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "guestId": "null → "gb2"",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: saved (no field changes)"}]",
              },
              "b2": {
                "guestId": "null → "gb2"",
              },
            },
          },
        ],
      }
    `);
  });
  // v18.17.0 (I): still refused. With everyone held it does not fit, and a fresh
  // pass would seat it only by unseating Guest f13: one party out either way, and
  // a tie keeps the held day, so the refusal is the no-tables one (it named f13).
  it("moved into a full evening it would push somebody off", () => {
    const b1 = bk("b1", { time: "18:00", tables: ["1"] });
    expect(runSave({ bookings: fullDay(T, "20:00", false).concat([b1]), editId: "b1", form: draftOf(b1, { time: "20:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("No tables available at this time — see suggestions below.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("moved into an evening nobody can be moved from: no table", () => {
    const b1 = bk("b1", { time: "18:00", tables: ["1"] });
    expect(runSave({ bookings: fullDay(T, "20:00", true).concat([b1]), editId: "b1", form: draftOf(b1, { time: "20:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("No tables available at this time — see suggestions below.")",
        ],
        "guard": "ready",
      }
    `);
  });
  // v18.3.5: this pinned a "saved" toast over a write that re-placed b2 only.
  it("the booking was deleted elsewhere while the form was open: refused, the form stays open", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const b2 = bk("b2", { tables: ["4"] });
    expect(runSave({ bookings: [b2], editId: "b1", form: draftOf(b1, { notes: "late edit" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("This booking was deleted on another device, so it can't be saved. Make a new booking if it is still needed.")",
        ],
        "guard": "ready",
      }
    `);
  });
  // v18.3.5: this pinned "keeps its no-show flag" until the walk-back cleared it.
  it("a no-show walked back to confirmed is no longer a no-show", () => {
    const b1 = bk("b1", { tables: ["1"], status: "cancelled", noShow: true, notes: "allergy: nuts\nNo show" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status cancelled→confirmed"},{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"no-show cleared"}]",
                "noShow": "true → false",
                "notes": ""allergy: nuts\\nNo show" → "allergy: nuts"",
                "status": ""cancelled" → "confirmed"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a save the write path holds: no flash and no undo, the form still closes", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", dispatchOk: false, form: draftOf(b1, { time: "20:30" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 20:00→20:30"}]",
                "scheduledTime": ""20:00" → "20:30"",
                "time": ""20:00" → "20:30"",
              },
            },
          },
        ],
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — what an edit normalises", () => {
  it("name, phone, notes, deposit and voucher together: one history line, in clause order", () => {
    const b1 = bk("b1", { tables: ["1"], name: "Ana", phone: "+34 600 000 001" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { name: "Ana María", phone: "+44 7700 900123", notes: "x", deposit: "25.5", voucherCode: "abcd-2345" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "deposit": "0 → 25.5",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: name Ana→Ana María, phone +34 600 000 001→+44 7700 900123, notes updated, deposit 0→25.5 €, voucher none→ABCD-2345"}]",
                "name": ""Ana" → "Ana María"",
                "notes": """ → "x"",
                "phone": ""+34 600 000 001" → "+44 7700 900123"",
                "voucherCode": """ → "ABCD2345"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a negative deposit and a cleared voucher", () => {
    const b1 = bk("b1", { tables: ["1"], deposit: 20, voucherCode: "ABCD2345" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { deposit: "-5", voucherCode: "" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "deposit": "20 → 0",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: deposit 20→0 €, voucher ABCD-2345→none"}]",
                "voucherCode": ""ABCD2345" → """,
              },
            },
          },
        ],
      }
    `);
  });
  it("a stored number without a code, left untouched, still saves", () => {
    const b1 = bk("b1", { tables: ["1"], phone: "600111222" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { notes: "regular" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: notes updated"}]",
                "notes": """ → "regular"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a number typed with its code but no plus gets the plus", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { phone: "34 600 111 222" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: phone none→+34 600 111 222"}]",
                "phone": """ → "+34 600 111 222"",
              },
            },
          },
        ],
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — an edit today, after the cutoff (optimiser off)", () => {
  it("a time change moves an unlocked booking to the best free table", () => {
    const b1 = bk("b1", { date: TODAY, time: "20:30", tables: ["4"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { time: "21:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
          "wa.draftMovedReply("b1", {"date":"2026-10-07","time":"21:00","from":{"date":"2026-10-07","time":"20:30"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 20:30→21:00"}]",
                "scheduledTime": ""20:30" → "21:00"",
                "tables": "["4"] → ["1"]",
                "time": ""20:30" → "21:00"",
              },
            },
          },
        ],
      }
    `);
  });
  // v18.17.0 (I): only the edited party is placed again (b2 stayed on 5; it was
  // moved to 1), so the Undo covers one booking.
  it("…and before the cutoff, with the optimiser on, the edited party is placed again", () => {
    const b1 = bk("b1", { date: TODAY, time: "20:30", tables: ["4"] });
    const b2 = bk("b2", { date: TODAY, time: "20:30", tables: ["5"] });
    expect(runSave({ at: TODAY + "T12:00:00", autoOptimizer: true, bookings: [b1, b2], editId: "b1", form: draftOf(b1, { time: "21:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
          "wa.draftMovedReply("b1", {"date":"2026-10-07","time":"21:00","from":{"date":"2026-10-07","time":"20:30"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T11:00:00.000Z","by":"staff@mgt.test","action":"edited: time 20:30→21:00"}]",
                "scheduledTime": ""20:30" → "21:00"",
                "tables": "["4"] → ["1"]",
                "time": ""20:30" → "21:00"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a longer stay whose tables are still free keeps them", () => {
    const b1 = bk("b1", { date: TODAY, tables: ["4"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { customDur: 120 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "null → 120",
                "duration": "90 → 120",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: duration 90→120min"}]",
                "originalDuration": "90 → 120",
              },
            },
          },
        ],
      }
    `);
  });
  it("a longer stay that runs into the next party is re-placed", () => {
    const b1 = bk("b1", { date: TODAY, tables: ["4"] });
    const b2 = bk("b2", { date: TODAY, time: "21:15", tables: ["4"] });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { customDur: 120 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "null → 120",
                "duration": "90 → 120",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: duration 90→120min"}]",
                "originalDuration": "90 → 120",
                "tables": "["4"] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("revived with its table still free: it keeps it", () => {
    const b1 = bk("b1", { date: TODAY, time: "20:30", tables: ["4"], status: "cancelled" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status cancelled→confirmed"}]",
                "status": ""cancelled" → "confirmed"",
              },
            },
          },
        ],
      }
    `);
  });
  it("revived with its table given away: it is re-placed", () => {
    const b1 = bk("b1", { date: TODAY, time: "20:30", tables: ["4"], status: "cancelled" });
    const b2 = bk("b2", { date: TODAY, time: "20:30", tables: ["4"] });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { status: "confirmed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status cancelled→confirmed"}]",
                "status": ""cancelled" → "confirmed"",
                "tables": "["4"] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — seating, completing and walking back (today)", () => {
  it("seat a party that arrived late: the start moves, the end stays, the seat note shows", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"], notes: "nut allergy" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "seated" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
          "setSeatNote({"id":"b1","name":"Guest b1","size":2,"time":"19:00","tables":["4"],"notes":"nut allergy","guestTags":[],"occasionTags":[]})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "null → 60",
                "duration": "90 → 60",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status confirmed→seated"},{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"seated late: time adjusted 19:00 → 19:30"}]",
                "originalDuration": "90 → 60",
                "status": ""confirmed" → "seated"",
                "time": ""19:00" → "19:30"",
              },
            },
          },
        ],
      }
    `);
  });
  it("seat a party that arrived early", () => {
    const b1 = bk("b1", { date: TODAY, time: "20:00", tables: ["4"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "seated" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "null → 120",
                "duration": "90 → 120",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status confirmed→seated"},{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"seated early: time adjusted 20:00 → 19:30"}]",
                "originalDuration": "90 → 120",
                "status": ""confirmed" → "seated"",
                "time": ""20:00" → "19:30"",
              },
            },
          },
        ],
      }
    `);
  });
  it("seat with the time edited in the same save: the typed time wins", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "seated", time: "19:15" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 19:00→19:15, status confirmed→seated"}]",
                "scheduledTime": ""19:00" → "19:15"",
                "status": ""confirmed" → "seated"",
                "time": ""19:00" → "19:15"",
              },
            },
          },
        ],
      }
    `);
  });
  it("seat a booking that has no table", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", _conflict: true });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "seated" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Assign a table before seating this booking.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("seat after completing the party at the table (the prompt's answer)", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"] });
    const b2 = bk("b2", { date: TODAY, time: "17:30", tables: ["4"], status: "seated" });
    const cleared = { ids: ["b2"], today: TODAY, nowM: 19 * 60 + 30 };
    const mirror = [b1, Object.assign({}, b2, bookingLogic.completedSeatedPatch(b2, TODAY, cleared.nowM))];
    expect(runSave({ bookings: [b1, b2], mirror, editId: "b1", form: draftOf(b1, { status: "seated" }), env: { seatAskedRef: { current: true }, clearedSeatsRef: { current: cleared } } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "null → 60",
                "duration": "90 → 60",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status confirmed→seated"},{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"seated late: time adjusted 19:00 → 19:30"}]",
                "originalDuration": "90 → 60",
                "status": ""confirmed" → "seated"",
                "time": ""19:00" → "19:30"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a seated booking cannot move to another date", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { date: NEXT }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setErrorField("date")",
          "setError("A seated booking can't be moved to another date — change the status first.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("a seated party that grows past its table", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 4 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Party of 4 doesn't fit table 4 (seats 2). Assign tables that seat 4.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("a seated stay extended onto a party locked to the table", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"], status: "seated" });
    const b2 = bk("b2", { date: TODAY, time: "20:45", tables: ["4"], _locked: true, _manual: true });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { customDur: 150 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Table 4 is also held by Guest b2 at 20:45, who is locked to it. Assign different tables.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("seated → completed: the length becomes the stay", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "completed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "null → 30",
                "duration": "90 → 30",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status seated→completed"}]",
                "status": ""seated" → "completed"",
                "stayedMin": "0 → 30",
              },
            },
          },
        ],
      }
    `);
  });
  it("confirmed → completed: the length is left alone", () => {
    const b1 = bk("b1", { date: TODAY, time: "18:00", tables: ["4"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "completed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status confirmed→completed"}]",
                "status": ""confirmed" → "completed"",
              },
            },
          },
        ],
      }
    `);
  });
  it("un-seat: the booked start and length come back", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:30", scheduledTime: "19:00", duration: 60, originalDuration: 60, customDur: 60, tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "60 → null",
                "duration": "60 → 90",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: status seated→confirmed"},{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"un-seated: time restored 19:30 → 19:00, length 60 → 90 min"}]",
                "originalDuration": "60 → 90",
                "status": ""seated" → "confirmed"",
                "time": ""19:30" → "19:00"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a seated booking's start corrected: its table stays", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:00", tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { time: "18:45" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 19:00→18:45"}]",
                "scheduledTime": ""19:00" → "18:45"",
                "time": ""19:00" → "18:45"",
              },
            },
          },
        ],
      }
    `);
  });
  it("un-seat with the time typed in the same save: the typed time wins, nothing is restored", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:30", scheduledTime: "19:00", duration: 60, originalDuration: 60, customDur: 60, tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed", time: "20:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
          "wa.draftMovedReply("b1", {"date":"2026-10-07","time":"20:00","from":{"date":"2026-10-07","time":"19:00"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 19:30→20:00, status seated→confirmed"}]",
                "scheduledTime": ""19:00" → "20:00"",
                "status": ""seated" → "confirmed"",
                "tables": "["4"] → ["1"]",
                "time": ""19:30" → "20:00"",
              },
            },
          },
        ],
      }
    `);
  });
  it("un-seat with a length typed in the same save: the start comes back, the typed length stays", () => {
    const b1 = bk("b1", { date: TODAY, time: "19:30", scheduledTime: "19:00", duration: 60, originalDuration: 60, customDur: 60, tables: ["4"], status: "seated" });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { status: "confirmed", customDur: 120 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "customDur": "60 → 120",
                "duration": "60 → 120",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: duration 60→120min, status seated→confirmed"},{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"un-seated: time restored 19:30 → 19:00"}]",
                "originalDuration": "60 → 120",
                "status": ""seated" → "confirmed"",
                "time": ""19:30" → "19:00"",
              },
            },
          },
        ],
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — tables somebody chose by hand", () => {
  it("a hand-placed booking's time change keeps its table; the unlocked party in the way moves", () => {
    const b1 = bk("b1", { tables: ["4"], _locked: true, _manual: true });
    const b2 = bk("b2", { time: "21:00", tables: ["4"] });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { time: "20:30" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash(null, "")",
          "armUndo(["b1","b2"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.draftMovedReply("b1", {"date":"2026-10-14","time":"20:30","from":{"date":"2026-10-14","time":"20:00"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 20:00→20:30"}]",
                "scheduledTime": ""20:00" → "20:30"",
                "time": ""20:00" → "20:30"",
              },
              "b2": {
                "tables": "["4"] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("…into a party locked to the same table", () => {
    const b1 = bk("b1", { tables: ["4"], _locked: true, _manual: true });
    const b2 = bk("b2", { time: "21:00", tables: ["4"], _locked: true, _manual: true });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { time: "20:30" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Table 4 is also held by Guest b2 at 21:00, who is locked to it. Assign different tables.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("…into a table block", () => {
    const b1 = bk("b1", { tables: ["4"], _locked: true, _manual: true });
    const blocks = [{ id: "k1", tableId: "4", date: T, from: "21:00", to: "22:00" }];
    expect(runSave({ bookings: [b1], blocks, editId: "b1", form: draftOf(b1, { time: "20:30" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Table 4 is blocked at that time. Assign different tables.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("…today with the optimiser off: the party in the way is re-placed before the save", () => {
    const b1 = bk("b1", { date: TODAY, tables: ["4"], _locked: true, _manual: true });
    const b2 = bk("b2", { date: TODAY, time: "21:30", tables: ["4"] });
    expect(runSave({ bookings: [b1, b2], editId: "b1", form: draftOf(b1, { time: "20:30" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash(null, "")",
          "armUndo(["b1","b2"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
          "wa.draftMovedReply("b1", {"date":"2026-10-07","time":"20:30","from":{"date":"2026-10-07","time":"20:00"}})",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: time 20:00→20:30"}]",
                "scheduledTime": ""20:00" → "20:30"",
                "time": ""20:00" → "20:30"",
              },
              "b2": {
                "tables": "["4"] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("tables picked in the form", () => {
    const b1 = bk("b1", { tables: ["1"] });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { manualTables: ["5"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "_locked": "false → true",
                "_manual": "false → true",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: tables manually set: 5"}]",
                "tables": "["1"] → ["5"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("Clear on a hand-placed booking hands it back to the optimiser", () => {
    const b1 = bk("b1", { tables: ["4"], _locked: true, _manual: true });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { _clearManual: true }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "_locked": "true → false",
                "_manual": "true → false",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: manual assignment cleared"}]",
                "tables": "["4"] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("a finished visit's size: its table is a record and stays", () => {
    const b1 = bk("b1", { date: TODAY, time: "17:00", size: 4, tables: ["9"], status: "completed", _locked: true, _manual: true });
    expect(runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 5 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash("saved", "")",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "duration": "90 → 120",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: size 4→5, duration 90→120min"}]",
                "originalDuration": "90 → 120",
                "size": "4 → 5",
              },
            },
          },
        ],
      }
    `);
  });
  it("a swap: the table is taken from the party holding it, who is re-placed", () => {
    const b1 = bk("b1", { tables: ["1"] });
    const b2 = bk("b2", { tables: ["4"], _locked: true, _manual: true });
    expect(runSave({ bookings: [b1, b2], editId: "b1", swapAffected: [{ id: "b2", tables: ["4"] }], form: draftOf(b1, { manualTables: ["4"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "flash(null, "")",
          "armUndo(["b1","b2"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "_locked": "false → true",
                "_manual": "false → true",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: tables manually set: 4"}]",
                "tables": "["1"] → ["4"]",
              },
              "b2": {
                "_locked": "true → false",
                "_manual": "true → false",
                "tables": "["4"] → ["1"]",
              },
            },
          },
        ],
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Save — a new booking", () => {
  it("a plain booking on a free evening", () => {
    expect(runSave({ form: newDraft({ name: "Ana" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("Save pending", () => {
    expect(runSave({ statusOverride: "pending", form: newDraft({ name: "Ana" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"pending","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("tables picked in the form", () => {
    expect(runSave({ form: newDraft({ name: "Ana", manualTables: ["5"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["5"],"customDur":null,"_manual":true,"_locked":true,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("nowhere to put it", () => {
    expect(runSave({ bookings: fullDay(T, "20:00", true), form: newDraft({ name: "Ana" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Could not assign a table — try manual assignment.")",
        ],
        "guard": "ready",
      }
    `);
  });
  // v18.17.0 (I): still refused; the tie between the held day and a fresh pass
  // that unseats Guest f13 keeps the held day, so it is the no-table refusal.
  it("a party that would push somebody else off", () => {
    expect(runSave({ bookings: fullDay(T, "20:00", false), form: newDraft({ name: "Ana", size: 3 }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Could not assign a table — try manual assignment.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("Book Again", () => {
    const b1 = bk("b1", { date: PAST, time: "19:15", scheduledTime: "19:00", tables: ["4"], status: "completed" });
    expect(runSave({ bookings: [b1], form: newDraft({ name: b1.name, returnOf: "b1" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"Book Again → new booking on 2026-10-14 at 20:00"}]",
              },
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Guest b1","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":"b1","recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created via Book Again (from Guest b1 on 2026-09-30 at 19:00)"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("Book Again from a booking deleted meanwhile", () => {
    expect(runSave({ form: newDraft({ name: "Guest b1", returnOf: "b1" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Guest b1","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":"b1","recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("Repeat weekly: the rule is written once the booking has landed", () => {
    expect(runSave({ form: newDraft({ name: "Weekly", phone: "+34 600 000 001", notes: "usual table", repeatWeekly: true }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "addRule({"id":"muyfzww09v3q","startDate":"2026-10-14","name":"Weekly","phone":"+34 600 000 001","size":2,"weekday":3,"time":"20:00","preference":"auto","notes":"usual table"})",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+34 600 000 001")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Weekly","phone":"+34 600 000 001","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"usual table","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":"muyfzww09v3q","recurringDate":"2026-10-14","guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("Repeat weekly, refused: no rule", () => {
    expect(runSave({ bookings: fullDay(T, "20:00", true), form: newDraft({ name: "Weekly", repeatWeekly: true }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "setError("Could not assign a table — try manual assignment.")",
        ],
        "guard": "ready",
      }
    `);
  });
  // v18.3.5 (/code-review): the toggle is hidden where `standingOn()` is false,
  // and a draft that already had it on (the capability removed while the form
  // was open) books the one visit: no rule, no stamp on the booking.
  it("Repeat weekly on a draft, where the toggle would not show: the one visit, no rule", () => {
    const out = runSave({ form: newDraft({ name: "Weekly", repeatWeekly: true }), env: { standingOn: () => false } });
    expect(out.calls.filter((c) => c.startsWith("addRule"))).toEqual([]);
    expect(out.calls).toContain('saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})');
  });
  // v18.4.6: a booking the freshness gate holds has not landed, and its rule
  // is not written. It was, first and straight to the server, and a held
  // booking discarded from the banner (or lost with the tab) left it booking
  // every later week.
  it("Repeat weekly, held: no rule until the booking lands", () => {
    const out = runSave({ form: newDraft({ name: "Weekly", repeatWeekly: true }), dispatchOk: false });
    expect(out.calls.filter((c) => c.startsWith("addRule"))).toEqual([]);
    expect(out.calls).toContain('saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})');
    expect(Object.values(out.writes[0].rows)[0], "the booking is still stamped for its rule").toMatch(/"recurringId":"[0-9a-z]+"/);
  });
  // v18.4.8: every new booking carries a report now (the WhatsApp patches run
  // when it lands), so "no rule" is what this can say, not "no report".
  it("a booking that does not repeat writes no rule", () => {
    const out = runSave({ form: newDraft({ name: "Once" }) });
    expect(out.calls.filter((c) => c.startsWith("addRule"))).toEqual([]);
    const row = Object.values(out.writes[0].rows)[0];
    expect(row).toContain('"recurringId":null');
    expect(row).toContain('"recurringDate":null');
  });
  it("a phone-less guest picked from the name list: the seed is stamped too", () => {
    const b2 = bk("b2", { date: PAST, name: "Lola", tables: ["4"], status: "completed" });
    expect(runSave({ bookings: [b2], form: newDraft({ name: "Lola", guestId: "gb2", guestSeed: "b2" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b2": {
                "guestId": "null → "gb2"",
              },
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Lola","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":"gb2","tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("…whose seed was joined elsewhere in the meantime: the seed's group wins", () => {
    const b2 = bk("b2", { date: PAST, name: "Lola", tables: ["4"], status: "completed", guestId: "gzz" });
    expect(runSave({ bookings: [b2], form: newDraft({ name: "Lola", guestId: "gb2", guestSeed: "b2" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Lola","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":"gzz","tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("a swap", () => {
    const b2 = bk("b2", { tables: ["4"], _locked: true, _manual: true });
    expect(runSave({ bookings: [b2], swapAffected: [{ id: "b2", tables: ["4"] }], form: newDraft({ name: "Ana", manualTables: ["4"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash(null, "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b2": {
                "_locked": "true → false",
                "_manual": "true → false",
                "tables": "["4"] → ["1"]",
              },
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["4"],"customDur":null,"_manual":true,"_locked":true,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("seated outside its zone", () => {
    expect(runSave({ bookings: indoorFull(T, "20:00"), form: newDraft({ name: "Ana", preference: "indoor" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "Seated outdoor: indoor was full.")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"indoor","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  // v18.4.8: these two snapshots changed with the behaviour, on purpose. The
  // entry was removed at the dispatch (`removeFromWaitlist` before
  // `setShowForm`), landed or not; it is held at the dispatch and removed
  // when the write lands, which the harness plays after the handler.
  it("from the waitlist: the entry is held at Save, and removed when the booking lands", () => {
    expect(runSave({ pendingWaitlist: "w9", form: newDraft({ name: "Ana" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "holdWaitlistEntry("w9")",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "removeFromWaitlist("w9")",
          "releaseWaitlistEntry("w9")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "pendingWaitlistAfter": null,
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("a save the write path holds: no flash, and the waitlist entry is held, not removed", () => {
    expect(runSave({ pendingWaitlist: "w9", dispatchOk: false, form: newDraft({ name: "Ana" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "holdWaitlistEntry("w9")",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "pendingWaitlistAfter": null,
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("a held save that is then discarded: the waitlist entry is shown again, and never removed", () => {
    const out = runSave({ pendingWaitlist: "w9", dispatchOk: false, discarded: true, form: newDraft({ name: "Ana" }) });
    expect(out.calls.filter((c) => /Waitlist/.test(c))).toMatchInlineSnapshot(`
      [
        "holdWaitlistEntry("w9")",
        "releaseWaitlistEntry("w9")",
      ]
    `);
  });
  // v18.4.8: the WhatsApp conversation hears about the booking when it lands.
  it("from a WhatsApp draft: the conversation is accepted and linked when the booking lands, with the source taken at Save", () => {
    const out = runSave({ draftSource: "+34600111222", form: newDraft({ name: "Ana" }) });
    const wa = out.calls.filter((c) => c.startsWith("wa.") || c.startsWith("setShowForm"));
    expect(wa).toEqual([
      "setShowForm(false)",
      'wa.completeDraftAccept("muyfzww04xjv", "+34600111222")',
      'wa.linkBookingByPhone("muyfzww04xjv", "+")',
    ]);
  });
  it("and a held save tells the conversation nothing, discarded or not", () => {
    for (const discarded of [false, true]) {
      const out = runSave({ draftSource: "+34600111222", dispatchOk: false, discarded, form: newDraft({ name: "Ana" }) });
      expect(out.calls.filter((c) => c.startsWith("wa.")), String(discarded)).toEqual([]);
    }
  });
  it("what a new booking normalises", () => {
    expect(runSave({ form: newDraft({ name: "Big table", phone: "34 600 111 222", size: "5", customDur: 150, deposit: "-5", voucherCode: "abcd-2345", notes: "cake" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+34 600 111 222")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Big table","phone":"+34 600 111 222","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":5,"duration":150,"originalDuration":150,"preference":"auto","notes":"cake","deposit":0,"voucherCode":"ABCD2345","status":"confirmed","tables":["1","2"],"customDur":150,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("today after the cutoff: the best free table, no reshuffle", () => {
    const b2 = bk("b2", { date: TODAY, time: "20:30", tables: ["4"] });
    expect(runSave({ bookings: [b2], form: newDraft({ name: "Ana", date: TODAY, time: "21:00" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-07")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"","date":"2026-10-07","time":"21:00","scheduledTime":"21:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// ── v18.5.0: tags ───────────────────────────────────────────────────────────
// New in v18.5.0, so these four were written with the feature, not taken
// against v18.3.3. They pin App's half: the tag list handed to the edit, and
// the taps (`guestTagEdits`) reaching the save. What a save does to a guest's
// tags, case by case, is tests/guest-tags.test.js.
describe("Save — tags", () => {
  const ANA = "+34 600 000 001";
  const earlier = () => bk("b2", { date: PAST, status: "completed", tables: ["4"], phone: ANA, guestTags: ["g-allergy"], guestTagsAt: 100 });

  it("an occasion tag and a guest tag in one edit: one history line, and this booking states the guest's tags", () => {
    const b1 = bk("b1", { tables: ["1"], phone: ANA });
    expect(runSave({ bookings: [b1, earlier()], editId: "b1", form: draftOf(b1, { tags: ["o-birthday"], guestTagEdits: ["+g-vip"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "guestTags": "[] → ["g-allergy","g-vip"]",
                "guestTagsAt": "0 → 1791397800000",
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: occasion tags: Birthday, guest tags updated"}]",
                "tags": "[] → ["o-birthday"]",
              },
            },
          },
        ],
      }
    `);
  });
  it("nothing tapped, on a tagged guest's booking: no tag field is written", () => {
    const b1 = bk("b1", { tables: ["1"], phone: ANA, tags: ["o-birthday"] });
    expect(runSave({ bookings: [b1, earlier()], editId: "b1", form: draftOf(b1, { notes: "window seat" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: notes updated"}]",
                "notes": """ → "window seat"",
              },
            },
          },
        ],
      }
    `);
  });
  it("a new booking for a known guest, with a tag taken off: it states what is left", () => {
    expect(runSave({ bookings: [earlier()], form: newDraft({ name: "Ana", phone: ANA, tags: ["o-birthday"], guestTagEdits: ["-g-allergy", "+g-vip"] }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded"]})",
          "flash("saved", "")",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
          "wa.completeDraftAccept("muyfzww04xjv", null)",
          "wa.linkBookingByPhone("muyfzww04xjv", "+34 600 000 001")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Ana","phone":"+34 600 000 001","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","deposit":0,"voucherCode":"","status":"confirmed","tables":["1"],"customDur":null,"_manual":false,"_locked":false,"preferredTables":[],"returnOf":null,"recurringId":null,"recurringDate":null,"guestId":null,"tags":["o-birthday"],"guestTags":["g-vip"],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"created"}],"guestTagsAt":1791397800000,"_conflict":false}",
            },
          },
        ],
      }
    `);
  });
  it("the booking holding a guest's tags is given another number: the guest it leaves keeps them", () => {
    const b1 = bk("b1", { tables: ["1"], phone: ANA, guestTags: ["g-vip"], guestTagsAt: 200 });
    expect(runSave({ bookings: [b1, earlier()], editId: "b1", form: draftOf(b1, { phone: "+34 600 000 009" }) })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setErrorField(null)",
          "saveBookings("<fn>", {"report":["onDiscarded","onLanded","replayRefusal"]})",
          "wa.completeModifyApply("b1", true)",
          "armUndo(["b1","b2"], "b1", "edit", false)",
          "setShowForm(false)",
          "setViewDate("2026-10-14")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → same object; fresh prev → equal",
            "rows": {
              "b1": {
                "history": "[] → [{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"edited: phone +34 600 000 001→+34 600 000 009"}]",
                "phone": ""+34 600 000 001" → "+34 600 000 009"",
              },
              "b2": {
                "guestTags": "["g-allergy"] → ["g-vip"]",
                "guestTagsAt": "100 → 200",
              },
            },
          },
        ],
      }
    `);
  });
});

// v19.3.0 (#2): two devices, one booking. The rules are tests/draft-merge.test.js and
// tests/booking-merge.test.js; this is App's half: when Save stops, what it hands the
// window, and what a late landing says.
describe("Save — another device changed the same booking", () => {
  const stored = () => bk("b1", { tables: ["1"], name: "Nadia", history: [{ at: "2026-10-07T17:00:00.000Z", by: "ana@mgt.test", action: "edited: size 2→5" }], size: 5 });
  // The form as it stands once Ana's 5 has arrived under a 4 typed here.
  const clashOn = (row, extra) => Object.assign(draftMerge.startFollow(row), {
    clash: { size: { was: bookingMerge.BOOKING_MERGE.view(Object.assign({}, row, { size: 2 })), by: ["ana@mgt.test"], at: "2026-10-07T17:00:00.000Z" } },
  }, extra);
  it("stops, and hands the window both values: nothing is written and the form stays", () => {
    const b1 = stored();
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 4 }), follow: clashOn(b1) });
    expect(out.writes).toBeUndefined();
    expect(out.guard).toBe("ready");
    expect(out.calls).toEqual([
      "setErrorField(null)",
      'setBothChanged({"keys":["size"],"rows":[{"key":"size","label":"Guests","mine":"4","theirs":"5"}],"sentence":"You and ana both changed the number of guests of this booking. Which is right?","theirs":"Theirs · ana, 18:00"})',
    ]);
  });
  it("comes after the field's own refusals, and before the kitchen, the voucher and the seat", () => {
    const b1 = stored();
    const nameless = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 4, name: "" }), follow: clashOn(b1) });
    expect(nameless.calls).toContain('setError("Customer name is required.")');
    expect(nameless.calls.join()).not.toContain("setBothChanged");
    // Each of the three, first without the clash: it is asked. Then with it: it waits.
    const busy = ["2", "3", "4", "5"].map((t) => bk("k" + t, { tables: [t], time: "20:00" }));
    const seatedThere = bk("s1", { date: TODAY, time: "19:00", tables: ["1"], status: "seated" });
    const today = Object.assign({}, b1, { date: TODAY });
    [
      [/setConfirmKitchen\("form"\)/, { bookings: [b1].concat(busy), form: draftOf(b1, { size: 6 }) }, b1],
      [/setVoucherAsk/, { bookings: [b1], form: draftOf(b1, { size: 6, status: "completed" }), env: { voucherToAsk: () => true } }, b1],
      [/setSeatClash/, { bookings: [today, seatedThere], form: draftOf(today, { size: 6, status: "seated" }) }, today],
    ].forEach(([asks, opts, row]) => {
      const alone = runPress(Object.assign({ editId: "b1" }, opts)).calls.join("\n");
      expect(alone).toMatch(asks);
      const both = runPress(Object.assign({ editId: "b1", follow: clashOn(row) }, opts)).calls.join("\n");
      expect(both).not.toMatch(asks);
      expect(both).toContain("setBothChanged(");
    });
  });
  it("answered, or both the same by now, there is nothing to ask and the save goes through", () => {
    const b1 = stored();
    const settled = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 4 }) });
    expect(settled.writes[0].rows.b1.size).toBe("5 → 4");
    const same = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 5, notes: "x" }), follow: clashOn(b1) });
    expect(same.guard).toBe("dispatched");
  });
  // The window's two buttons (`answerBoth`). The save itself goes on from an effect, once
  // the answer is in the form, so what is held here is what the answer leaves behind.
  function answer(side, o = {}) {
    const b1 = stored();
    const opts = Object.assign({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 4 }), follow: clashOn(b1) }, o);
    const h = appEnv(opts);
    h.env.statusOverrideRef.current = "confirmed";
    const code = compile(APP, APP_SAVE, h.env);
    if (!o.bothChanged) h.env.bothChanged = code.bothAsk();
    compile(APP, APP_SAVE, h.env).answerBoth(side);
    const got = (name) => (h.calls.find((c) => c[0] === name) || [])[1];
    return { h, got, resume: h.env.resumeSaveRef.current, override: h.env.statusOverrideRef.current };
  }
  it("Keep theirs puts their value in the form, Save mine leaves it, and the save goes on", () => {
    const theirs = answer("theirs"), mine = answer("mine");
    expect([theirs.got("setForm").size, mine.got("setForm").size]).toEqual([5, 4]);
    expect(theirs.got("setFormBaseline").size).toBe(5);
    [theirs, mine].forEach((a) => {
      expect(a.h.calls[0]).toEqual(["setBothChanged", null]);
      expect(a.got("setFormFollow").clash).toEqual({});
      expect([a.resume, a.override]).toEqual([true, "confirmed"]);
      expect(a.h.writes).toEqual([]);
    });
  });
  it("Keep theirs for the status and the tables also drops what was held beside the form", () => {
    const b1 = Object.assign(stored(), { status: "cancelled", tables: ["9"], _locked: true });
    const was = bookingMerge.BOOKING_MERGE.view(bk("b1", { tables: ["1"], size: 5 }));
    const follow = Object.assign(draftMerge.startFollow(b1), { clash: { status: { was, by: [], at: null }, tables: { was, by: [], at: null } } });
    const a = answer("theirs", { bookings: [b1], form: draftOf(b1, { status: "seated", manualTables: ["4"] }), follow });
    expect(a.got("setForm")).toMatchObject({ status: "cancelled", manualTables: [], _clearManual: false });
    expect([a.override, a.h.calls.some((c) => c[0] === "setSwapAffected" && c[1] === null)]).toEqual([null, true]);
  });
  // "Save & confirm" sets a status no field of the form holds. The kitchen question can
  // stand between that press and the save, and the form follows a cancellation meanwhile.
  it("a booking cancelled while Save & confirm waited is asked about, not revived", () => {
    const was = bk("b1", { tables: ["1"], status: "pending" });
    const b1 = Object.assign({}, was, { status: "cancelled", history: [{ at: "2026-10-07T17:00:00.000Z", by: "ana@mgt.test", action: "status → cancelled" }] });
    const form = draftOf(b1);
    const { follow } = draftMerge.followRow(bookingMerge.BOOKING_MERGE, draftMerge.startFollow(was), draftOf(was), draftOf(was), b1, {});
    expect(follow.clash).toEqual({});
    const base = { bookings: [b1], editId: "b1", form, follow };
    const asked = runSave({ ...base, statusOverride: "confirmed" });
    expect(asked.writes).toBeUndefined();
    expect(asked.calls[1]).toMatch(/^setBothChanged\(\{"keys":\["status"\],"rows":\[\{"key":"status","label":"Status","mine":"Confirmed","theirs":"Cancelled"\}\]/);
    // Either answer goes into the form, and nothing is left beside it to ask about again.
    const theirs = answer("theirs", base), mine = answer("mine", base);
    expect([theirs.got("setForm").status, theirs.override]).toEqual(["cancelled", null]);
    expect([mine.got("setForm").status, mine.override]).toEqual(["confirmed", null]);
    // Confirmed there too: there is nothing to choose between.
    const same = Object.assign({}, b1, { status: "confirmed" });
    const both = draftMerge.followRow(bookingMerge.BOOKING_MERGE, draftMerge.startFollow(was), draftOf(was), draftOf(was), same, {});
    expect(runSave({ bookings: [same], editId: "b1", form: draftOf(same), follow: both.follow, statusOverride: "confirmed" }).guard).toBe("dispatched");
  });
  it("an answer to a question that has changed since it was read is not taken", () => {
    const old = { keys: ["size"], rows: [{ key: "size", label: "Guests", mine: "4", theirs: "3" }] };
    const a = answer("theirs", { bothChanged: old });
    expect(a.h.calls.map((c) => c[0])).toEqual(["setBothChanged"]);
    expect([a.h.calls[0][1].rows[0].theirs, a.resume]).toEqual(["5", false]);
  });
  it("the reminder editor's window hands its answer to the tracked save, and the form is left alone", () => {
    const ask = { of: "reminder", keys: ["times"], rows: [{ key: "times", label: "Times", mine: "20:00", theirs: "23:30" }] };
    const a = answer("mine", { bothChanged: ask, reminderAsk: ask });
    expect(a.h.calls).toEqual([["setBothChanged", null], ["reminderSave", { keys: ["times"], side: "mine" }]]);
    expect(a.resume).toBe(false);
    // Changed there once more while it stood: the new question, and no save.
    const newer = { ...ask, rows: [{ ...ask.rows[0], theirs: "23:45" }] };
    expect(answer("mine", { bothChanged: ask, reminderAsk: newer }).h.calls).toEqual([["setBothChanged", newer]]);
  });
  it("a booking that has gone is refused by name, never asked about", () => {
    const b1 = stored();
    const out = runSave({ bookings: [], editId: "b1", form: draftOf(b1, { size: 4 }), follow: clashOn(b1), gone: "gone" });
    expect(out.calls).toEqual(["setErrorField(null)", "setError(" + JSON.stringify(bookingSave.DELETED_REFUSAL) + ")"]);
  });
  it("notes both devices only added to are saved as one text, with nothing asked", () => {
    const b1 = bk("b1", { tables: ["1"], notes: "Allergic to nuts" });
    const follow = Object.assign(draftMerge.startFollow(b1), { clash: { notes: { was: bookingMerge.BOOKING_MERGE.view(Object.assign({}, b1, { notes: "" })), by: [], at: null } } });
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { notes: "Birthday" }), follow });
    expect(out.writes[0].rows.b1.notes).toBe('"Allergic to nuts" → "Allergic to nuts\\nBirthday"');
  });
  it("a save that lands on newer data names what it left as the other device set it", () => {
    const b1 = bk("b1", { tables: ["1"], name: "Nadia" });
    const fresh = [Object.assign({}, b1, { size: 5, history: [{ at: "2026-10-07T17:00:00.000Z", by: "ana@mgt.test", action: "edited: size 2→5" }] })];
    // Held at the press, then sent on `fresh`; `warned` is what the strip says by then.
    function late(warned) {
      const h = appEnv({ bookings: [b1], editId: "b1", form: draftOf(b1, { size: 4, notes: "High chair" }), dispatchOk: false, warned });
      let held = null;
      h.env.saveBookings = (next, silent, report) => { held = { next, report }; return false; };
      compile(APP, APP_SAVE, h.env).doSave();
      const row = held.next(fresh)[0];
      expect([row.size, row.notes]).toEqual([5, "High chair"]);
      h.calls.splice(0);
      held.report.onLanded();
      return h.calls;
    }
    const line = "Nadia, 20:00: guests stayed 5, because ana changed it too. Your 4 was not saved.";
    expect(late()).toEqual([["setWriteWarning", line]]);
    expect(late("Ben, 21:00: time stayed 21:30.")).toEqual([["setWriteWarning", "Ben, 21:00: time stayed 21:30. " + line]]);
  });
});

describe("openEdit — the draft the form opens with", () => {
  it("opens on the booking as it is stored now, whatever version of it was tapped", () => {
    const now = bk("b1", { size: 5 }), drawn = bk("b1", { size: 2 });
    const h = appEnv({ bookings: [now] });
    compile(APP, APP_SAVE, h.env).openEdit(drawn);
    expect(h.openedOn).toBe(now);
    expect(h.calls.find((c) => c[0] === "openForm")[1].size).toBe(5);
  });
  it("a default-length booking", () => {
    expect(runOpenEdit(bk("b1", { tables: ["4"], deposit: 20, voucherCode: "ABCD2345", preferredTables: ["4"], guestId: "gx", phone: "+34 600 000 001", notes: "n" }))).toMatchInlineSnapshot(`
      {
        "calls": [
          "openForm({"name":"Guest b1","phone":"+34 600 000 001","date":"2026-10-14","time":"20:00","size":2,"preference":"auto","notes":"n","status":"confirmed","customDur":null,"deposit":"20","voucherCode":"ABCD2345","manualTables":[],"preferredTables":["4"],"returnOf":null,"guestId":"gx","guestSeed":null,"tags":[],"guestTagEdits":[]}, "row b1")",
          "setEditId("b1")",
          "setError("")",
          "setSwapAffected(null)",
          "setShowHistory(false)",
          "setShowForm(true)",
        ],
        "pendingWaitlistAfter": null,
      }
    `);
  });
  it("a seated-shifted booking: its stored length is the custom one", () => {
    expect(runOpenEdit(bk("b1", { time: "19:30", scheduledTime: "19:00", duration: 60, originalDuration: 60, customDur: 60, status: "seated", tables: ["4"] }))).toMatchInlineSnapshot(`
      {
        "calls": [
          "openForm({"name":"Guest b1","phone":"","date":"2026-10-14","time":"19:30","size":2,"preference":"auto","notes":"","status":"seated","customDur":60,"deposit":"","voucherCode":"","manualTables":[],"preferredTables":[],"returnOf":null,"guestId":null,"guestSeed":null,"tags":[],"guestTagEdits":[]}, "row b1")",
          "setEditId("b1")",
          "setError("")",
          "setSwapAffected(null)",
          "setShowHistory(false)",
          "setShowForm(true)",
        ],
        "pendingWaitlistAfter": null,
      }
    `);
  });
  it("sparse legacy fields", () => {
    expect(runOpenEdit(bk("b1", { size: 6, duration: 120, phone: null, notes: undefined, deposit: 0, voucherCode: undefined, preferredTables: "x", guestId: undefined }))).toMatchInlineSnapshot(`
      {
        "calls": [
          "openForm({"name":"Guest b1","phone":"","date":"2026-10-14","time":"20:00","size":6,"preference":"auto","notes":"","status":"confirmed","customDur":null,"deposit":"","voucherCode":"","manualTables":[],"preferredTables":[],"returnOf":null,"guestId":null,"guestSeed":null,"tags":[],"guestTagEdits":[]}, "row b1")",
          "setEditId("b1")",
          "setError("")",
          "setSwapAffected(null)",
          "setShowHistory(false)",
          "setShowForm(true)",
        ],
        "pendingWaitlistAfter": null,
      }
    `);
  });
  it("without the permission to edit: nothing opens", () => {
    expect(runOpenEdit(bk("b1"), { refused: (cap) => cap === "bookingEdit" })).toMatchInlineSnapshot(`
      {
        "calls": [],
        "pendingWaitlistAfter": "w1",
      }
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("Seat — a walk-in", () => {
  it("two guests on table 3", () => {
    expect(runWalkin({ form: { size: 2, notes: "", tables: ["4"], time: "19:30", customDur: null } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "saveBookings("<fn>")",
          "setShowWalkin(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → recomputed; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Walk-in 1","phone":"","date":"2026-10-07","time":"19:30","scheduledTime":"19:30","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","status":"seated","tables":["4"],"customDur":null,"_manual":true,"_locked":true,"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"walk-in created"}]}",
            },
          },
        ],
      }
    `);
  });
  it("numbered after today's walk-ins, at the current time, with a typed length", () => {
    const bookings = [
      bk("w1", { date: TODAY, name: "Walk-in 1", tables: ["1"], status: "completed" }),
      bk("w3", { date: TODAY, name: "Walk-in 3", tables: ["2"], status: "completed" }),
      bk("w7", { date: PAST, name: "Walk-in 7", tables: ["3"], status: "completed" }),
    ];
    expect(runWalkin({ bookings, form: { size: "5", notes: "high chair", tables: ["9"], time: "", customDur: 100 } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "saveBookings("<fn>")",
          "setShowWalkin(false)",
          "setViewDate("2026-10-07")",
        ],
        "guard": "dispatched",
        "writes": [
          {
            "replay": "same prev → recomputed; fresh prev → equal",
            "rows": {
              "muyfzww04xjv": "created {"id":"muyfzww04xjv","name":"Walk-in 4","phone":"","date":"2026-10-07","time":"19:30","scheduledTime":"19:30","size":5,"duration":100,"originalDuration":100,"preference":"auto","notes":"high chair","status":"seated","tables":["9"],"customDur":100,"_manual":true,"_locked":true,"history":[{"at":"2026-10-07T18:30:00.000Z","by":"staff@mgt.test","action":"walk-in created"}]}",
            },
          },
        ],
      }
    `);
  });
  it("no table chosen", () => {
    expect(runWalkin({ form: { size: 2, notes: "", tables: [], time: "19:30", customDur: null } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setWalkinError("Please assign tables first.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("after closing", () => {
    expect(runWalkin({ at: TODAY + "T22:30:00", form: { size: 2, notes: "", tables: ["4"], time: "", customDur: null } })).toMatchInlineSnapshot(`
      {
        "calls": [
          "setWalkinError("It's past closing — walk-ins can't be seated now.")",
        ],
        "guard": "ready",
      }
    `);
  });
  it("a second tap after the walk-in went out", () => {
    expect(runWalkin({ guard: submitGuard.DISPATCHED, form: { size: 2, notes: "", tables: ["4"], time: "19:30", customDur: null } })).toMatchInlineSnapshot(`
      {
        "calls": [],
        "guard": "dispatched",
      }
    `);
  });
});


// v18.14.0 (/code-review): each form's second way out. The form stays drawn for its
// exit, so a double tap reached this twice, measured: "2 waiting" from an empty list.
describe("Add to waitlist is one party for one open of the form", () => {
  function formTaps(opts) {
    const added = [], calls = [];
    const guard = { current: submitGuard.READY };
    const fns = compile(APP, [liftFunction(APP, "addFormToWaitlist")], {
      saveGuardRef: guard, phoneDoorRef: { current: null },
      waitlistLoaded: { current: !(opts && opts.early) },
      formRef: { current: Object.assign({ name: "Ana", size: 2, date: TODAY, time: "19:30", notes: "", phone: "+34 612345678" }, opts && opts.form) },
      generalSettings: { pinnedCountries: ["ES"], phonePrefix: "+34" }, viewDate: TODAY,
      refused: () => false, later: () => () => {}, addToWaitlist: (e) => added.push(e.name),
      setShowForm: (v) => calls.push("setShowForm(" + v + ")"),
      flashWaitAdded: () => calls.push("toast"),
      setErrorField: (v) => calls.push("setErrorField(" + v + ")"), setError: () => calls.push("setError"),
    });
    return { fns, added, calls, guard };
  }
  it("the booking form's second tap adds nothing", () => {
    const r = formTaps();
    r.fns.addFormToWaitlist();
    r.fns.addFormToWaitlist();
    expect(r.added).toEqual(["Ana"]);
    expect(r.calls).toEqual(["setShowForm(false)", "toast"]);
    expect(r.guard.current).toBe(submitGuard.DISPATCHED);
  });
  it("a refused phone leaves the open unspent, so the corrected number can go", () => {
    const r = formTaps({ form: { phone: "612345678" } });
    r.fns.addFormToWaitlist();
    expect(r.added).toEqual([]);
    expect(r.calls).toEqual(["setErrorField(phone)", "setError"]);
    expect(r.guard.current).toBe(submitGuard.READY);
  });
  // v19.3.0 (#1, Patryk): before the waitlist has loaded the party would go nowhere.
  it("before the first read the form stays, with what was typed, and says so", () => {
    const r = formTaps({ early: true });
    r.fns.addFormToWaitlist();
    expect([r.added, r.calls, r.guard.current]).toEqual([[], ["setErrorField(null)", "setError"], submitGuard.READY]);
  });
  function walkinTaps(guard) {
    const added = [], calls = [];
    const ref = { current: guard };
    const { onceWalkin } = compile(WALKIN, [liftFunction(WALKIN, "onceWalkin")], { walkinGuardRef: ref });
    const { addWalkinToWaitlist } = compile(APP, [liftFunction(APP, "addWalkinToWaitlist")], {
      onceWalkin, walkinForm: { size: 2, notes: "", tables: [], time: "19:30" },
      waitlistLoaded: { current: true }, setWalkinError: () => calls.push("setWalkinError"),
      generalSettings: { phonePrefix: "+34" }, refused: () => false, later: () => () => {},
      addToWaitlist: (e) => added.push(e.size),
      setShowWalkin: (v) => calls.push("setShowWalkin(" + v + ")"),
      flashWaitAdded: () => calls.push("toast"),
    });
    return { addWalkinToWaitlist, added, calls, ref };
  }
  it("the walk-in's second tap adds nothing", () => {
    const r = walkinTaps(submitGuard.READY);
    r.addWalkinToWaitlist();
    r.addWalkinToWaitlist();
    expect(r.added).toEqual([2]);
    expect(r.calls).toEqual(["setShowWalkin(false)", "toast"]);
    expect(r.ref.current).toBe(submitGuard.DISPATCHED);
  });
  it("nor does a tap after Seat went out", () => {
    const r = walkinTaps(submitGuard.DISPATCHED);
    r.addWalkinToWaitlist();
    expect(r.added).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// v19.3.0 (#1, Patryk). An app opened with no connection has no bookings yet, and Save
// closed the form on a booking nobody would ever hear of.
describe("Save before the bookings have loaded", () => {
  it("keeps the booking form open, a new booking or an edit, and writes nothing", () => {
    const b = bk("a");
    for (const o of [{ form: draftOf(b, { name: "Too early" }) }, { bookings: [b], editId: "a", form: draftOf(b, { size: 4 }) }]) {
      const out = runSave({ ...o, ready: false });
      expect(out.calls).toEqual(["setErrorField(null)", "setError(" + JSON.stringify(dbErrorLib.NOT_LOADED_FORM) + ")"]);
      expect([out.writes, out.guard]).toEqual([undefined, submitGuard.READY]);
    }
  });
  it("and the walk-in's", () => {
    const h = walkinEnv({ ready: false, form: { size: 2, notes: "", tables: ["3"], time: "19:30" } });
    compile(WALKIN, WALKIN_SAVE, h.env).doSaveWalkin();
    expect([h.calls, h.guardRef.current]).toEqual([[["setWalkinError", dbErrorLib.NOT_LOADED_FORM]], submitGuard.READY]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
describe("the weekly generator", () => {
  it("books the weeks after a rule's start", () => {
    expect(runGenerator({ rules: [weekly()] })).toMatchInlineSnapshot(`
      {
        "calls": [
          "saveBookings("<fn>", true)",
        ],
        "writes": [
          {
            "replay": "same prev → recomputed; fresh prev → equal",
            "rows": {
              "rwk_2026-10-14": "created {"id":"rwk_2026-10-14","name":"Weekly","phone":"+34 600 000 001","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","status":"confirmed","tables":["1"],"customDur":null,"deposit":0,"voucherCode":"","_manual":false,"_locked":false,"_conflict":false,"preferredTables":[],"returnOf":null,"recurringId":"wk","recurringDate":"2026-10-14","tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"auto","action":"auto-created from weekly rule"}]}",
              "rwk_2026-10-21": "created {"id":"rwk_2026-10-21","name":"Weekly","phone":"+34 600 000 001","date":"2026-10-21","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","status":"confirmed","tables":["1"],"customDur":null,"deposit":0,"voucherCode":"","_manual":false,"_locked":false,"_conflict":false,"preferredTables":[],"returnOf":null,"recurringId":"wk","recurringDate":"2026-10-21","tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"auto","action":"auto-created from weekly rule"}]}",
            },
          },
        ],
      }
    `);
  });
  // v18.3.5: today's occurrence, made at 19:30 with the optimiser off, was pinned
  // with `tables: []` until the generator placed it.
  it("skips a week that already has its booking, by id or by stamp, and places today's after the cutoff", () => {
    const bookings = [
      bk("rwk_" + T, { recurringId: "wk", recurringDate: T, tables: ["1"] }),
      bk("form1", { date: "2026-10-21", recurringId: "wk", recurringDate: "2026-10-21", tables: ["1"] }),
    ];
    expect(runGenerator({ bookings, rules: [weekly({ startDate: PAST })] })).toMatchInlineSnapshot(`
      {
        "calls": [
          "saveBookings("<fn>", true)",
        ],
        "writes": [
          {
            "replay": "same prev → recomputed; fresh prev → equal",
            "rows": {
              "rwk_2026-10-07": "created {"id":"rwk_2026-10-07","name":"Weekly","phone":"+34 600 000 001","date":"2026-10-07","time":"20:00","scheduledTime":"20:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","status":"confirmed","tables":["1"],"customDur":null,"deposit":0,"voucherCode":"","_manual":false,"_locked":false,"_conflict":false,"preferredTables":[],"returnOf":null,"recurringId":"wk","recurringDate":"2026-10-07","tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"auto","action":"auto-created from weekly rule"}]}",
            },
          },
        ],
      }
    `);
  });
  it("a big party with a zone and notes, on a full evening: written without a table", () => {
    expect(runGenerator({ bookings: fullDay(T, "20:00", true), horizonWeeks: 1, rules: [weekly({ size: 5, preference: "indoor", notes: "birthday", phone: "" })] })).toMatchInlineSnapshot(`
      {
        "calls": [
          "saveBookings("<fn>", true)",
        ],
        "writes": [
          {
            "replay": "same prev → recomputed; fresh prev → equal",
            "rows": {
              "rwk_2026-10-14": "created {"id":"rwk_2026-10-14","name":"Weekly","phone":"","date":"2026-10-14","time":"20:00","scheduledTime":"20:00","size":5,"duration":120,"originalDuration":120,"preference":"indoor","notes":"birthday","status":"confirmed","tables":[],"customDur":null,"deposit":0,"voucherCode":"","_manual":false,"_locked":false,"_conflict":true,"preferredTables":[],"returnOf":null,"recurringId":"wk","recurringDate":"2026-10-14","tags":[],"guestTags":[],"history":[{"at":"2026-10-07T18:30:00.000Z","by":"auto","action":"auto-created from weekly rule"}]}",
            },
          },
        ],
      }
    `);
  });
  it("today after the cutoff with every table taken: written unplaced, and flagged", () => {
    const h = generatorEnv({ bookings: fullDay(TODAY, "20:00", true), horizonWeeks: 1, rules: [weekly({ startDate: PAST })] });
    compile(APP, APP_GENERATOR, h.env).generate();
    const made = h.writes[0].next.find((b) => b.id === "rwk_" + TODAY);
    expect({ tables: made.tables, _conflict: made._conflict }).toEqual({ tables: [], _conflict: true });
    // Nobody else on the day was moved for it.
    expect(h.writes[0].next.filter((b) => b.date === TODAY && b.id !== made.id)).toEqual(fullDay(TODAY, "20:00", true));
  });
  it("writes nothing while disabled, resyncing or before the first load", () => {
    const rules = [weekly()];
    expect([
      runGenerator({ rules, env: { recurring: { v: 1, enabled: false, horizonWeeks: 2, rules } } }),
      runGenerator({ rules, env: { resyncing: true } }),
      runGenerator({ rules, env: { firstLoadCount: { current: null } } }),
    ]).toMatchInlineSnapshot(`
      [
        {
          "calls": [],
        },
        {
          "calls": [],
        },
        {
          "calls": [],
        },
      ]
    `);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// The three field lists in booking-logic.js, pinned by BEHAVIOUR: what a read
// keeps and in what order, which fields undo and the reconciliation compare,
// and the exact history sentence for each kind of change.
describe("the field lists", () => {
  it("sanitize: the shape of an empty row, in key order", () => {
    freeze(TODAY + "T19:30:00");
    expect(J(bookingLogic.sanitize({}, "k1"))).toMatchInlineSnapshot(`"{"id":"k1","name":"","phone":"","date":"","time":"13:00","scheduledTime":"13:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","status":"confirmed","tables":[],"customDur":null,"_manual":false,"_locked":false,"_conflict":false,"preferredTables":[],"returnOf":null,"history":[],"noShow":false,"deposit":0,"voucherCode":"","recurringId":null,"recurringDate":null,"anonymized":false,"guestId":null,"stayedMin":0,"updatedAt":0,"tags":[],"guestTags":[],"guestTagsAt":0}"`);
  });
  it("sanitize: what it does to each field it is handed badly", () => {
    freeze(TODAY + "T19:30:00");
    expect(J(bookingLogic.sanitize({
      id: "b9", name: null, phone: undefined, date: null, time: "8pm", scheduledTime: "later",
      size: "abc", duration: "0", originalDuration: "x", preference: "", notes: null, status: "",
      tables: "3", customDur: 0, _manual: 1, _locked: "", _conflict: "yes", preferredTables: null,
      returnOf: "", history: "h", noShow: 1, deposit: "-12", voucherCode: "abcd-2345",
      recurringId: "", recurringDate: 0, anonymized: 1, guestId: "", stayedMin: "33", updatedAt: "7",
      baseUpdatedAt: 5, foo: "dropped",
    }))).toMatchInlineSnapshot(`"{"id":"b9","name":"","phone":"","date":"","time":"13:00","scheduledTime":"13:00","size":2,"duration":90,"originalDuration":90,"preference":"auto","notes":"","status":"confirmed","tables":[],"customDur":null,"_manual":true,"_locked":false,"_conflict":true,"preferredTables":[],"returnOf":null,"history":[],"noShow":true,"deposit":0,"voucherCode":"ABCD2345","recurringId":null,"recurringDate":null,"anonymized":true,"guestId":null,"stayedMin":33,"updatedAt":7,"tags":[],"guestTags":[],"guestTagsAt":0}"`);
  });
  it("sanitize: a full row survives unchanged", () => {
    const b = bk("b1", { phone: "+34 600 000 001", tables: ["4"], deposit: 5, voucherCode: "ABCD2345", guestId: "g1", stayedMin: 40, history: [{ at: "x", by: "y", action: "z" }] });
    expect(J(bookingLogic.sanitize(b))).toBe(J(b));
  });
  it("which fields undo and the reconciliation compare", () => {
    const b = bk("b1", { tables: ["4"], preferredTables: ["4"] });
    const bump = (v) => (Array.isArray(v) ? v.concat(["X"]) : typeof v === "number" ? v + 1 : typeof v === "boolean" ? !v : v === null ? "X" : v + "X");
    const out = {};
    Object.keys(b).filter((k) => k !== "id").forEach((k) => {
      const after = Object.assign({}, b, { [k]: bump(b[k]) });
      const undo = bookingLogic.undoSnapshots([b], [after]).length > 0;
      const sig = bookingLogic.dayBookingsSig([b], T) !== bookingLogic.dayBookingsSig([after], T);
      out[k] = (undo ? "undo" : "-") + " " + (sig ? "sig" : "-");
    });
    expect(out).toMatchInlineSnapshot(`
      {
        "_conflict": "undo sig",
        "_locked": "undo sig",
        "_manual": "undo sig",
        "anonymized": "undo sig",
        "customDur": "undo sig",
        "date": "undo sig",
        "deposit": "undo sig",
        "duration": "undo sig",
        "guestId": "- -",
        "guestTags": "undo sig",
        "guestTagsAt": "undo sig",
        "history": "- -",
        "name": "undo sig",
        "noShow": "undo sig",
        "notes": "undo sig",
        "originalDuration": "undo sig",
        "phone": "undo sig",
        "preference": "undo sig",
        "preferredTables": "undo sig",
        "recurringDate": "undo sig",
        "recurringId": "undo sig",
        "returnOf": "undo sig",
        "scheduledTime": "undo sig",
        "size": "undo sig",
        "status": "undo sig",
        "stayedMin": "- -",
        "tables": "undo sig",
        "tags": "undo sig",
        "time": "undo sig",
        "updatedAt": "- -",
        "voucherCode": "undo sig",
      }
    `);
  });
  it("diffBooking: each change alone, all of them together, and none", () => {
    const orig = bk("b1", { name: "Ana", phone: "+34 600 000 001", tables: ["4"], deposit: 10, voucherCode: "ABCD2345", preferredTables: ["4"], notes: "a" });
    const f = draftOf(orig);
    const one = {
      name: { name: "Ana María" }, size: { size: 3 }, time: { time: "20:30" }, date: { date: NEXT },
      preference: { preference: "indoor" }, phone: { phone: "+44 7700 900123" }, phoneCleared: { phone: "+34" },
      duration: { customDur: 120 }, status: { status: "seated" }, notes: { notes: "b" },
      deposit: { deposit: "12" }, voucher: { voucherCode: "WXYZ7890" }, voucherCleared: { voucherCode: "" },
      manual: { manualTables: ["5", "6"] }, cleared: { _clearManual: true },
      preferred: { preferredTables: ["5"] }, preferredCleared: { preferredTables: [] },
    };
    const out = {};
    Object.keys(one).forEach((k) => {
      const d = Object.assign({}, f, one[k]);
      out[k] = bookingLogic.diffBooking(orig, d, Number(d.size) || 2, "+34");
    });
    const all = Object.assign({}, f, ...Object.keys(one).filter((k) => !/Cleared$/.test(k)).map((k) => one[k]));
    out.all = bookingLogic.diffBooking(orig, all, 3, "+34");
    out.none = bookingLogic.diffBooking(orig, f, 2, "+34");
    expect(out).toMatchInlineSnapshot(`
      {
        "all": "name Ana→Ana María, size 2→3, time 20:00→20:30, date 2026-10-14→2026-10-15, pref auto→indoor, phone +34 600 000 001→+44 7700 900123, duration 90→120min, status confirmed→seated, notes updated, deposit 10→12 €, voucher ABCD-2345→WXYZ-7890, tables manually set: 5, 6, manual assignment cleared, preferred tables: 5",
        "cleared": "manual assignment cleared",
        "date": "date 2026-10-14→2026-10-15",
        "deposit": "deposit 10→12 €",
        "duration": "duration 90→120min",
        "manual": "tables manually set: 5, 6",
        "name": "name Ana→Ana María",
        "none": "saved (no field changes)",
        "notes": "notes updated",
        "phone": "phone +34 600 000 001→+44 7700 900123",
        "phoneCleared": "phone +34 600 000 001→none",
        "preference": "pref auto→indoor",
        "preferred": "preferred tables: 5",
        "preferredCleared": "preferred tables: cleared",
        "size": "size 2→3",
        "status": "status confirmed→seated",
        "time": "time 20:00→20:30",
        "voucher": "voucher ABCD-2345→WXYZ-7890",
        "voucherCleared": "voucher ABCD-2345→none",
      }
    `);
  });
});

// ── v18.4.9: the booking a parked write is named after ──────────────────────
// The parked banner named the first CHANGED booking, and a save that
// reshuffles its day changes others first. Each of the form's saves tells the
// write which booking it is about (`report.subject`).
describe("the form's saves name their booking to the write", () => {
  it("an edit names the booking being edited", () => {
    const b1 = bk("b1");
    const out = runSave({ bookings: [b1], editId: "b1", form: draftOf(b1, { notes: "window seat" }) });
    expect(out.subjects).toEqual(["b1"]);
  });
  it("a new booking names the id it was minted with", () => {
    const out = runSave({ form: newDraft({ name: "Ana" }) });
    expect(out.subjects.length).toBe(1);
    expect(Object.keys(out.writes[0].rows)).toContain(out.subjects[0]);
  });
});

// v18.14.0 (H3): the path was Save → "Kitchen may be busy" → Confirm → only then
// the refusal, a question answered for a save that could not go through. Save
// asks its own plan first, and the plan is run, never written.
describe("the form's Save puts the kitchen question only to a save that can go through", () => {
  // Thirteen two-tops at 20:00, nobody movable: no table, and the kitchen busy.
  const noTable = () => ({ bookings: fullDay(T, "20:00", true), form: newDraft({ name: "Ana" }) });
  // Two starting at 20:00 reach the limit with this one, and the room is empty.
  const busyKitchen = () => ({
    bookings: [bk("a", { tables: ["1"] }), bk("b", { tables: ["2"] })],
    form: newDraft({ name: "Ana" }),
  });
  const asked = (out) => out.calls.includes('setConfirmKitchen("form")');

  it("no table: refused at once, with the save's own sentence, and the question never raised", () => {
    const out = runPress(noTable());
    expect(asked(out)).toBe(false);
    expect(out.calls.some((c) => c.startsWith("setError("))).toBe(true);
    expect(out.writes).toBeUndefined();
    expect(out.guard, "the form stays open with Save live").toBe("ready");
  });

  it("Save pending takes the same way", () => {
    const out = runPress(noTable(), "pending");
    expect(asked(out)).toBe(false);
    expect(out.calls.some((c) => c.startsWith("setError("))).toBe(true);
  });

  it("an edit into a full evening does too", () => {
    const b1 = bk("b1", { time: "18:00", tables: ["1"] });
    const out = runPress({ bookings: fullDay(T, "20:00", true).concat([b1]), editId: "b1", form: draftOf(b1, { time: "20:00" }) });
    expect(asked(out)).toBe(false);
    expect(out.calls).toContain('setError("No tables available at this time — see suggestions below.")');
    expect(out.writes).toBeUndefined();
  });

  it("a table free: the question is raised, and asking wrote nothing", () => {
    const out = runPress(busyKitchen());
    expect(asked(out)).toBe(true);
    expect(out.writes).toBeUndefined();
    expect(out.calls.some((c) => c.startsWith("setError("))).toBe(false);
  });

  it("a quiet kitchen never runs the plan twice: the save just goes", () => {
    const out = runPress({ bookings: [], form: newDraft({ name: "Ana" }) });
    expect(asked(out)).toBe(false);
    expect(out.writes.length).toBe(1);
  });

  it("a plan that throws reaches doSave's catch, which reports it, rather than dying in the button's handler", () => {
    const boom = () => { throw new Error("boom"); };
    const out = runPress(Object.assign(busyKitchen(), { env: { getUser: boom } }));
    expect(asked(out)).toBe(false);
    expect(out.calls).toContain('setError("Error: boom")');
  });
});

// v18.14.0 (H4): "Choose the country code" with the codes inside it. The tap
// changes `form.phone`, which fires the stale-error effect, so the refused action
// resumes in the effect BELOW that one. Resumed in the tap's handler, a second
// refusal is set first and cleared a frame later: the press does nothing at all.
describe("a tapped country code resumes the door that was refused", () => {
  const LIFTED = [liftFunction(APP, "pickPhoneCode"), liftEffect(APP, "const door=resumeDoorRef.current", "resume")];
  function tap(door, phone, iso) {
    const calls = [];
    let form = { phone };
    const env = {
      phoneDoorRef: { current: door }, resumeDoorRef: { current: null },
      formRef: { get current() { return form; } },
      setForm: (fn) => { form = fn(form); calls.push("setForm"); },
      doSave: () => calls.push("doSave"),
      addFormToWaitlist: () => calls.push("addFormToWaitlist"),
    };
    const fns = compile(APP, LIFTED, env);
    fns.pickPhoneCode(iso);
    const inHandler = calls.slice();
    fns.resume();
    fns.resume(); // a later change of the phone resumes nothing
    return { inHandler, calls, phone: form.phone, armed: env.resumeDoorRef.current, fns, env };
  }

  it("writes the code the way the picker does, and resumes only once it is committed", () => {
    const r = tap("save", "612345678", "ES");
    expect(r.phone).toBe("+34 612345678");
    expect(r.inHandler, "nothing resumes inside the tap").toEqual(["setForm"]);
    expect(r.calls).toEqual(["setForm", "doSave"]);
    expect(r.armed).toBe(null);
  });

  it("Add to waitlist is resumed as Add to waitlist", () => {
    expect(tap("waitlist", "07700900123", "GB").calls).toEqual(["setForm", "addFormToWaitlist"]);
  });

  // Measured on DEV: a double tap saved, and the second tap left the door armed, so
  // the next form to open saved itself, with nothing pressed.
  it("a second tap on the way out arms nothing, because it writes nothing", () => {
    const r = tap("save", "612345678", "ES");
    r.fns.pickPhoneCode("ES");
    r.fns.pickPhoneCode("GB");
    expect(r.env.resumeDoorRef.current).toBe(null);
    r.fns.resume();
    expect(r.calls).toEqual(["setForm", "doSave"]);
    expect(r.phone).toBe("+34 612345678");
  });

  it("each door says so before it asks for the phone", () => {
    const h = appEnv({ form: newDraft({ phone: "612345678" }) });
    compile(APP, APP_SAVE, h.env).doSave();
    expect(h.env.phoneDoorRef.current).toBe("save");
    expect(APP.slice(APP.indexOf("function addFormToWaitlist()"), APP.indexOf("waitlistEntry(formRef.current"))).toContain('phoneDoorRef.current="waitlist";');
  });

  it("the resume sits below the stale-error effect, which would otherwise clear a second refusal", () => {
    const stale = APP.indexOf('useEffect(function(){if(error){setError("");setErrorField(null);}}');
    const resume = APP.indexOf("useEffect(function(){const door=resumeDoorRef.current");
    expect(stale).toBeGreaterThan(-1);
    expect(resume).toBeGreaterThan(stale);
  });

  it("a save resumes doSave, not save: the refusal comes after the kitchen question, so it is answered", () => {
    expect(LIFTED[1]).toMatch(/else doSave\(\);/);
    expect(LIFTED[1]).not.toMatch(/\bsave\(/);
  });

  it("the form offers the codes on that refusal alone", () => {
    const FORM = read("src/components/BookingFormModal.jsx");
    // v18.18.0: and "Other code…" with them, on the same condition.
    expect(FORM).toContain("const noCode=error===NO_CODE_REFUSAL;");
    expect(FORM).toContain("const codes=noCode?pinnedCodes(pinnedCountries):[];");
  });
});
