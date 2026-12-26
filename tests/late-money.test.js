// @vitest-environment happy-dom
// tests/late-money.test.js — v19.3.1
//
// A booking change made with no connection can be refused when it is sent: another device got
// there first. What hung on it must hear so: the gift voucher's money, and the mark on a
// guest's request to cancel. App's own functions, lifted, on the real saving hooks, with the
// app left open and with it closed in between.
import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, closeApp, happens, mountHook, pass } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { compiler, liftFunction } from "./lift.js";
import { appCode } from "./app-source.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { useVouchers } from "../src/hooks/useVouchers.js";
import { useOutbox } from "../src/hooks/useOutbox.js";
import { SCHEMA, setStoredSchema } from "../src/lib/schema.js";
import * as vouchers from "../src/lib/vouchers.js";
import * as voucherSettle from "../src/lib/voucher-settle.js";
import * as statusChange from "../src/lib/status-change.js";
import * as deleteUndo from "../src/lib/delete-undo.js";
import * as outbox from "../src/lib/outbox.js";
import * as writePath from "../src/lib/write-path.js";
import * as bookingLogic from "../src/lib/booking-logic.js";
import * as bookingSave from "../src/lib/booking-save.js";
import * as submitGuard from "../src/lib/submitGuard.js";
import * as waLib from "../src/lib/whatsapp.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const FRI = "2027-01-15", NOW = 1205, CODE = "ABCD2345", APP = appCode();
const b = bench(new Date(2027, 0, 15, 20, 5));
const LIB = {
  vouchers, "voucher-settle": voucherSettle, "status-change": statusChange, "delete-undo": deleteUndo, outbox, "write-path": writePath,
  "booking-logic": bookingLogic, "booking-save": bookingSave, submitGuard, whatsapp: waLib, "arm-guard": { armSettled: () => true, markArmed: () => {} },
};
const LIFTED = ["withRedeemAsked", "withMoney", "settleMoney", "statusReport", "deleteReport", "followBooking", "settleAsked", "settleBackAsked", "updateStatus", "doCancelBooking", "delBooking", "undoDelta"]
  .map((n) => liftFunction(APP, n));

let chats = [];
const nothing = () => {};
function useApp() {
  const P = usePersistence({ autoOptimizer: false, today: FRI, nowMins: NOW });
  const V = useVouchers({ setWriteWarning: P.setWriteWarning, userEmail: "staff@test", currency: "€" });
  // Compiled for each render, as App's functions are made: each reads the lists of its own.
  const app = compiler(LIB)(APP, LIFTED, {
    bookings: P.bookings, saveBookings: P.saveBookings, setWriteWarning: P.setWriteWarning, vouchersByCode: V.vouchersByCode, redeemVoucher: V.redeemVoucher, putBackVoucher: V.putBackVoucher,
    vouchersOn: true, viewDate: FRI, today: FRI, nowMins: NOW, tableBlocks: [], autoOptimizer: false, tagList: null, mergeCtx: {}, generalSettings: { currency: "€", undoSecs: 10 },
    redeemAskedRef: { current: false }, moneyRef: { current: null }, seatAskedRef: { current: false }, saveGuardRef: { current: null }, editId: null, recurring: { rules: [] },
    queueMicrotask, getUser: () => "staff@test", refused: () => false, deleteRefused: () => false, askAbout: () => ({}), later: () => nothing, can: () => true, weekReturns: () => false,
    approvalVia: nothing, addSkipDate: nothing, doSave: nothing, draftMoved: nothing, addRule: nothing, removeFromWaitlist: nothing, releaseWaitlistEntry: nothing,
    flash: nothing, flashDragMsg: nothing, flashRefusal: nothing, armUndo: nothing, withdrawUndo: nothing, setShowForm: nothing, setSeatNote: nothing, setSeatClash: nothing,
    setVoucherAsk: nothing, setVoucherBack: nothing, setVoucherCarry: nothing, setConfirmCancel: nothing, setConfirmDel: nothing,
    wa: { autoHandleCancelIntent: (id) => chats.push(id), completeDraftAccept: nothing, linkBookingByPhone: nothing },
  });
  useOutbox({ uid: "u1", connected: P.isOnline && P.hasConnected, act: {
    ready: () => P.firstLoadCount.current !== null && V.vouchersLoaded.current,
    saveBookings: P.saveBookings, saveVouchers: V.saveVouchers, skipDay: nothing, hold: nothing,
    drop: (a) => { if (a.money) app.settleMoney(a.money, false, null); }, follow: (a, moved) => app.followBooking(a, moved),
    say: (told) => { const s = outbox.toldSentences(told, {}); if (s.length) P.setWriteWarning((was) => writePath.withWarning(was, s)); },
  } });
  return { P, app };
}
async function open() { setStoredSchema(SCHEMA); const hook = await mountHook(useApp); await pass(2500); return hook; }

const SPENT = { remaining: 30, redemptions: { a: { amount: 20, at: 5, by: "x" } } };
// Ana at table 3 with a voucher of 50, 20 of it spent where she has `status` completed.
async function late(status, tap, there, closed) {
  chats = [];
  b.server.seed({
    bookings: { a: booking("a", { name: "Ana", tables: ["3"], status, voucherCode: CODE, updatedAt: 100, baseUpdatedAt: 0 }), b: booking("b", { name: "Ben", tables: ["4"], updatedAt: 100, baseUpdatedAt: 0 }) },
    vouchers: { [CODE]: { code: CODE, value: 50, remaining: 50, status: "open", origin: "manual", updatedAt: 100, baseUpdatedAt: 0, ...(status === "completed" ? SPENT : {}) } },
  });
  let hook = await open();
  await happens(() => wifiOff(b.server));
  await hook.run((h) => tap(h.app));
  await pass(500);
  if (there !== undefined) b.server.device("u2").change("bookings", "a", there);
  if (closed) { await closeApp(b.server); b.server.comeBack(); hook = await open(); } else await happens(() => wifiOn(b.server));
  await pass(8000);
  const at = b.server.read("bookings/a");
  return { is: at ? at.status : "gone", left: b.server.read("vouchers/" + CODE).remaining, said: hook.now.P.writeWarning || "", chats };
}
const charge = (app) => app.settleAsked({ id: "a", status: "completed", from: "status" }, 20);
const back = (from) => (app) => app.settleBackAsked({ id: "a", status: "confirmed", from }, true);
const BACK = "20\u00a0€ was put back on voucher ABCD-2345, because the booking was not completed.";

describe.each([["left open", false], ["closed and opened again", true]])("the app %s", (what, closed) => {
  it("completed with a voucher, and nobody else touched it: the money is taken", async () => {
    expect(await late("seated", charge, undefined, closed)).toMatchObject({ is: "completed", left: 30, said: "" });
  });
  it("completed with a voucher here, cancelled there: the money goes back, and it is said", async () => {
    const end = await late("seated", charge, { status: "cancelled" }, closed);
    expect(end).toMatchObject({ is: "cancelled", left: 50, said: expect.stringContaining(BACK) });
    expect(end.said).toContain("status stayed Cancelled");
  });
  it("completed with a voucher here, deleted there: the money goes back", async () => {
    expect(await late("seated", charge, null, closed)).toMatchObject({ is: "gone", left: 50, said: expect.stringContaining(BACK) });
  });
  it.each([["status", "confirmed"], ["cancel", "cancelled"], ["delete", "gone"]])("taken back out of completed by %s: the money goes back with it", async (from, is) => {
    expect(await late("completed", back(from), undefined, closed)).toMatchObject({ is, left: 50, said: "" });
  });
  it("deleted here, changed there: she is still completed, and her voucher still spent", async () => {
    expect(await late("completed", back("delete"), { deposit: 50 }, closed)).toMatchObject({ is: "completed", left: 30, said: expect.stringContaining("was not deleted") });
  });
  it("a guest's request to cancel is handled once the booking is cancelled, and not where it stays", async () => {
    const cancel = (app) => app.doCancelBooking("a", false);
    expect(await late("confirmed", cancel, undefined, closed)).toMatchObject({ is: "cancelled", chats: ["a"] });
    expect(await late("confirmed", cancel, { status: "seated" }, closed)).toMatchObject({ is: "seated", chats: [] });
  });
});

describe("with a connection", () => {
  it("nothing is given back before the server has the booking", async () => {
    b.server.seed({
      bookings: { a: booking("a", { name: "Ana", tables: ["3"], status: "completed", voucherCode: CODE, updatedAt: 100, baseUpdatedAt: 0 }), b: booking("b", { updatedAt: 100, baseUpdatedAt: 0 }) },
      vouchers: { [CODE]: { code: CODE, value: 50, status: "open", origin: "manual", updatedAt: 100, baseUpdatedAt: 0, ...SPENT } },
    });
    const hook = await open();
    b.server.latency = 300;
    await hook.run((h) => back("cancel")(h.app));
    await pass(100);
    expect(b.server.read("vouchers/" + CODE).remaining).toBe(30);
    await pass(3000);
    expect([b.server.read("bookings/a").status, b.server.read("vouchers/" + CODE).remaining]).toEqual(["cancelled", 50]);
  });
});
