// @vitest-environment happy-dom
// tests/use-recurring.test.js — v19.3.0 (#14)
//
// `useRecurring` RUN on the real Firebase SDK and the restaurant's own rules
// (tests/CLAUDE.md, "The saving hooks are RUN"): the standing rules, not the weeks they
// make, which are App's generator and lib/recurring.js.

import { describe, it, expect, vi } from "vitest";
import { bench, mountHook, pass } from "./hook-rig.js";
import { useRecurring, REMOVE_RETRIES } from "../src/hooks/useRecurring.js";
import { NOT_LOADED_TEXT } from "../src/lib/dbError.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const b = bench(new Date(2027, 0, 15, 18, 0));
const rule = (id, extra) => ({
  id, name: id, phone: "", size: 2, weekday: 5, time: "20:00", preference: "auto", notes: "",
  active: true, createdAt: 5, startDate: "2027-01-08", ...extra,
});
const node = (...rules) => ({ recurring: { v: 1, enabled: true, horizonWeeks: 4, rules }, recurringRev: 3 });

const warn = vi.fn();
const mount = (how) => mountHook(useRecurring, { setWriteWarning: warn }, how);
async function start(tree, how) {
  warn.mockClear();
  b.server.seed(tree || node(rule("ana"), rule("ben")));
  const hook = await mount(how);
  await pass(100);
  return hook;
}
const ids = (hook) => hook.now.recurring.rules.map((r) => r.id);
const stored = () => Object.values(b.server.read("recurring/rules") || {});
const mine = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => w.ok);

describe("standing bookings", () => {
  it("are off until somebody turns them on", async () => {
    const hook = await start({});
    expect(hook.now.recurring).toEqual({ v: 1, enabled: false, horizonWeeks: 4, rules: [] });
    await hook.run((h) => h.setEnabled(true));
    await pass(100);
    expect([b.server.read("recurring/enabled"), b.server.read("recurringRev"), b.logged.length]).toEqual([true, 1, 1]);
  });

  it("gain a rule, whole, start date included", async () => {
    const hook = await start();
    const made = await hook.run((h) => h.addRule({ name: "Cleo", weekday: 3, time: "21:00", size: 6, startDate: "2027-01-20" }));
    expect(ids(hook)).toEqual(["ana", "ben", made.id]);
    await pass(100);
    expect(stored()[2]).toMatchObject({ name: "Cleo", weekday: 3, time: "21:00", size: 6, startDate: "2027-01-20", active: true });
  });

  it("skip a week once, however often it is asked", async () => {
    const hook = await start();
    await hook.run((h) => h.addSkipDate("ana", "2027-01-22"));
    await pass(100);
    await hook.run((h) => h.addSkipDate("ana", "2027-01-22"));
    await pass(100);
    expect(Object.values(stored()[0].skipDates)).toEqual(["2027-01-22"]);
    expect(stored()[1].skipDates).toBeUndefined();
  });

  it("cannot be touched before they have been read, and the answer is no", async () => {
    b.server.seed(node(rule("ana")));
    warn.mockClear();
    const hook = await mount();
    expect(await hook.run((h) => h.addSkipDate("ana", "2027-01-22"))).toBeNull();
    expect(warn.mock.calls).toEqual([[NOT_LOADED_TEXT]]);
    await pass(100);
    expect([ids(hook), mine()]).toEqual([["ana"], []]);
  });

  it("changed on two devices at once keep the first, and that is said", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").replace("recurring", node(rule("ana"), rule("ben", { active: false })).recurring);
    await hook.run((h) => h.setRulesActive(["ana"], false));
    await pass(5000);
    expect(hook.now.recurring.rules.map((r) => r.active)).toEqual([true, false]);
    expect([mine(), warn.mock.calls]).toEqual([[false], [[expect.stringMatching(/redo the change/)]]]);
  });
});

describe("a deleted customer's rules", () => {
  it("go at the next try when another device was writing", async () => {
    const hook = await start();
    b.server.latency = 100;
    b.server.device("u2").replace("recurring", node(rule("ana"), rule("ben", { size: 9 })).recurring);
    await hook.run((h) => h.removeRules(["ana"]));
    await pass(5000);
    expect([mine(), stored().map((r) => [r.id, r.size]), warn.mock.calls]).toEqual([[false, true], [["ben", 9]], []]);
  });

  it("are tried three more times, and then it is said", async () => {
    const hook = await start();
    b.server.refuse = () => true;
    await hook.run((h) => h.removeRules(["ana"]));
    await pass(1500);
    expect([mine().length, warn.mock.calls]).toEqual([REMOVE_RETRIES, []]);
    await pass(5000);
    expect([mine(), warn.mock.calls.length, ids(hook)]).toEqual([Array(1 + REMOVE_RETRIES).fill(false), 1, ["ana", "ben"]]);
  });

  it("are not tried by a page somebody has left", async () => {
    const hook = await start();
    b.server.refuse = () => true;
    await hook.run((h) => h.removeRules(["ana"]));
    await pass(100);
    await hook.unmount();
    await pass(5000);
    expect(mine()).toEqual([false]);
  });
});

describe("a week skipped over a manager's connection", () => {
  // `via` is the approver's own write (lib/pin-vault.js): this device never made it, so
  // the SDK has nothing to roll back when it is refused.
  const via = (answer) => vi.fn(() => (answer ? Promise.resolve() : Promise.reject(Object.assign(new Error("no"), { code: "PERMISSION_DENIED" }))));

  it("that is refused comes off this screen again, and the next save still goes through", async () => {
    const hook = await start();
    const by = via(false);
    await hook.run((h) => h.addSkipDate("ana", "2027-01-22", false, by));
    expect(by.mock.calls[0][1]).toMatchObject({ recurringRev: 4 });
    await pass(1000);
    expect(hook.now.recurring.rules[0].skipDates).toEqual([]);
    await hook.run((h) => h.addSkipDate("ben", "2027-01-29"));
    await pass(1000);
    expect([mine(), Object.values(stored()[1].skipDates)]).toEqual([[true], ["2027-01-29"]]);
  });
});
