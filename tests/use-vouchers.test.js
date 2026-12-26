// @vitest-environment happy-dom
// tests/use-vouchers.test.js — v19.3.0 (#14)
//
// `useVouchers` RUN on the real Firebase SDK and the restaurant's own rules
// (tests/CLAUDE.md, "The saving hooks are RUN"). What a voucher IS worth is
// lib/vouchers.js and tests/vouchers.test.js; this is whether the money reaches the
// server, once, and what this device says and shows when it does not.

import { describe, it, expect, vi } from "vitest";
import { bench, mountHook, pass } from "./hook-rig.js";
import { useVouchers } from "../src/hooks/useVouchers.js";
import { NOT_LOADED_TEXT } from "../src/lib/dbError.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const b = bench(new Date(2027, 0, 15, 18, 0));
const CODE = "MGT4821";
const card = (extra) => ({
  code: CODE, value: 50, remaining: 50, notes: "", status: "open", origin: "manual",
  issuedAt: 5, issuedBy: "x", updatedAt: 100, baseUpdatedAt: 0, ...extra,
});

const warn = vi.fn();
const mount = (how) => mountHook(useVouchers, { setWriteWarning: warn, userEmail: "staff@test", currency: "EUR" }, how);
async function start(vouchers, how) {
  warn.mockClear();
  b.server.seed({ vouchers: vouchers || { [CODE]: card() } });
  const hook = await mount(how);
  await pass(100);
  return hook;
}
const stored = (code = CODE) => b.server.read("vouchers/" + code);
const sent = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => (w.ok ? "took " : "refused ") + w.paths.join(" "));
const left = (hook) => hook.now.vouchersByCode[CODE].remaining;

describe("issuing", () => {
  it("stores the number typed, and the screen has it at once", async () => {
    const hook = await start();
    expect(await hook.run((h) => h.issueVoucher({ code: "abc 1234", value: 30, notes: "Christmas" }))).toEqual({ ok: true, code: "ABC1234" });
    expect(hook.now.vouchers.map((v) => v.code).sort()).toEqual(["ABC1234", CODE]);
    await pass(100);
    expect(sent()).toEqual(["took vouchers/ABC1234"]);
    expect(stored("ABC1234")).toMatchObject({ value: 30, remaining: 30, notes: "Christmas", issuedBy: "staff@test", baseUpdatedAt: 0 });
    expect("id" in stored("ABC1234")).toBe(false);   // the number is the key, and only the key
    expect([b.logged.length, warn.mock.calls]).toEqual([1, []]);
  });

  it("refuses a number that is taken without asking the server", async () => {
    const hook = await start();
    expect(await hook.run((h) => h.issueVoucher({ code: CODE, value: 30 }))).toMatchObject({ ok: false });
    await pass(100);
    expect([sent(), stored().value]).toEqual([[], 50]);
  });

  it("the same number on two devices at once is one voucher, the first", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").change("vouchers", "XYZ1234", card({ code: "XYZ1234", value: 80, remaining: 80 }));
    expect(await hook.run((h) => h.issueVoucher({ code: "XYZ1234", value: 30 }))).toMatchObject({ ok: true });
    await pass(5000);
    expect([sent(), stored("XYZ1234").value]).toEqual([["refused vouchers/XYZ1234"], 80]);
    expect(hook.now.vouchersByCode.XYZ1234.value).toBe(80);
    expect([warn.mock.calls.length, b.logged]).toEqual([1, []]);
  });

  it("is stored once on the dev server too, where React does everything twice", async () => {
    const hook = await start(null, { strict: true });
    await hook.run((h) => h.issueVoucher({ code: "ABC1234", value: 30 }));
    await pass(100);
    expect([sent(), hook.now.vouchers.length]).toEqual([["took vouchers/ABC1234"], 2]);
  });
});

describe("spending", () => {
  it("takes the amount once, however often it is said for one booking", async () => {
    const hook = await start();
    expect(await hook.run((h) => h.redeemVoucher(CODE, "b1", 20))).toBe(true);
    await pass(100);
    await hook.run((h) => h.redeemVoucher(CODE, "b1", 20));
    await pass(100);
    expect([left(hook), stored().remaining, Object.keys(stored().redemptions)]).toEqual([30, 30, ["b1"]]);
  });

  it("gives it back, and keeps a record that it did", async () => {
    const hook = await start();
    await hook.run((h) => h.redeemVoucher(CODE, "b1", 20));
    await pass(100);
    expect(await hook.run((h) => [h.putBackVoucher(CODE, "b2"), h.putBackVoucher(CODE, "b1")]), "nothing for a booking that took nothing").toEqual([0, 20]);
    await pass(100);
    expect([left(hook), stored().remaining, stored().redemptions]).toEqual([50, 50, undefined]);
    expect(Object.values(stored().reversals)).toMatchObject([{ bookingId: "b1", amount: 20, reversedBy: "staff@test" }]);
  });

  it("from a balance another device has just changed is refused, said, and not tried again", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").change("vouchers", CODE, { remaining: 10, redemptions: { z: { amount: 40, at: 5, by: "x" } } });
    await hook.run((h) => h.redeemVoucher(CODE, "b1", 20));
    expect(left(hook)).toBe(30);
    await pass(5000);
    expect([sent(), stored().remaining, left(hook)]).toEqual([["refused vouchers/" + CODE], 10, 10]);
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/voucher/)]]);
    expect(b.logged).toEqual([]);
  });
});

describe("a voucher", () => {
  it("is voided and reopened, never removed", async () => {
    const hook = await start();
    await hook.run((h) => h.voidVoucher(CODE));
    await pass(100);
    expect(stored().status).toBe("void");
    await hook.run((h) => h.voidVoucher(CODE, false));
    await pass(100);
    expect([stored().status, stored().remaining]).toEqual(["open", 50]);
  });

  it("cannot be touched before the vouchers have been read", async () => {
    b.server.seed({ vouchers: { [CODE]: card() } });
    warn.mockClear();
    const hook = await mount();
    expect(await hook.run((h) => h.redeemVoucher(CODE, "b1", 20))).toBe(false);
    expect(warn.mock.calls).toEqual([[NOT_LOADED_TEXT]]);
    await pass(100);
    expect([sent(), hook.now.vouchers.length]).toEqual([[], 1]);
  });
});
