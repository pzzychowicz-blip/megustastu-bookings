// @vitest-environment happy-dom
// tests/use-persistence.test.js — v19.3.0 (#14)
//
// `usePersistence` RUN: its listeners, its guards, its queue and its clock, on the real
// Firebase SDK and the restaurant's own rules (tests/CLAUDE.md, "The saving hooks are
// RUN"). tests/write-gate.test.js holds the gates' order on code lifted out of the hook;
// this is the hook itself, from a tap to what the server holds.

import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, happens, mountHook, pass, sleep } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { useNowMins } from "../src/hooks/useNowMins.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { useOperatingHours } from "../src/hooks/useOperatingHours.js";
import { markHoursRead, setHourExceptions, setWeekHours, DEFAULT_WEEK_HOURS } from "../src/lib/constants.js";
import { histEntry, undoSnapshots } from "../src/lib/booking-logic.js";
import { applyEdit } from "../src/lib/booking-save.js";
import { draftFromBooking } from "../src/lib/booking-fields.js";
import { planUndo } from "../src/lib/delete-undo.js";
import { NOT_LOADED_TEXT, removesEveryText } from "../src/lib/dbError.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const FRI = "2027-01-15";
const SIX = 18 * 60;
const HOUR = 60 * 60 * 1000;
const b = bench(new Date(2027, 0, 15, 18, 0));   // the day `booking()` is on

const row = (id, extra) => booking(id, { updatedAt: 100, baseUpdatedAt: 0, ...extra });
const seed = () => b.server.seed({
  bookings: { a: row("a"), b: row("b", { name: "Ben", time: "21:00", size: 4 }) },
});
const mount = (args, how) => mountHook(usePersistence, { autoOptimizer: false, today: FRI, nowMins: SIX, ...args }, how);
async function start(args, how) {
  seed();
  const hook = await mount(args, how);
  await pass(100);
  return hook;
}

// An edit as the app makes one: decided once, with its line in the booking's own history,
// and then a plain change of whatever list it is given, so a replay is the same edit.
function resize(id, size) {
  const line = histEntry("size → " + size);
  return (prev) => prev.map((x) => (x.id === id ? { ...x, size, history: x.history.concat([line]) } : x));
}
const onScreen = (hook) => hook.now.bookings.map((x) => x.name + " " + x.size).join(", ");
const stored = (id) => b.server.read("bookings/" + id);
const sent = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => (w.ok ? "took " : "refused ") + w.paths.join(" "));
// What a save's caller is told, and in what order.
function told(more) {
  const heard = [];
  return Object.assign({ heard, onLanded: () => heard.push("landed"), onDiscarded: () => heard.push("discarded") }, more);
}

describe("the first read", () => {
  it("is what makes the bookings ready", async () => {
    seed();
    const hook = await mount();
    expect([hook.now.bookingsReady, onScreen(hook)]).toEqual([false, ""]);
    await pass(100);
    expect([hook.now.bookingsReady, onScreen(hook)]).toEqual([true, "Ana 2, Ben 4"]);
    expect([hook.now.firstLoadCount.current, hook.now.loadBannerShown]).toEqual([2, true]);
    await pass(6000);
    expect(hook.now.loadBannerShown).toBe(false);
  });

  it("refuses every save made before it, and leaves the server alone", async () => {
    seed();
    const hook = await mount();
    const [mine, silent] = [told(), told()];
    expect(await hook.run((h) => h.saveBookings([], true, silent))).toBe(false);
    expect(hook.now.writeWarning).toBeNull();
    expect(await hook.run((h) => h.saveBookings(resize("a", 6), false, mine))).toBe(false);
    expect(hook.now.writeWarning).toBe(NOT_LOADED_TEXT);
    expect([mine.heard, silent.heard]).toEqual([["discarded"], ["discarded"]]);
    await pass(100);
    expect([onScreen(hook), sent()]).toEqual(["Ana 2, Ben 4", []]);
  });

  it("is said to be stuck after fifteen seconds, and still works when it comes", async () => {
    b.server.goDown();
    seed();
    const hook = await mount();
    await pass(14900);
    expect(hook.now.loadStalled).toBe(false);
    await pass(200);
    expect([hook.now.loadStalled, hook.now.hasConnected]).toEqual([true, false]);
    b.server.comeBack();
    await pass(60000);
    expect([hook.now.bookingsReady, hook.now.hasConnected]).toEqual([true, true]);
  });

  it("of a database still in the old list shape moves it to one node a booking, once", async () => {
    b.server.seed({ bookings: [row("a"), row("b", { name: "Ben" })] });
    const hook = await mount();
    await pass(100);
    expect([Object.keys(b.server.read("bookings")), onScreen(hook)]).toEqual([["a", "b"], "Ana 2, Ben 2"]);
    await hook.run((h) => h.saveBookings(resize("a", 6)));
    await pass(100);
    expect(sent()).toEqual(["took bookings/0 bookings/1 bookings/a bookings/b", "took bookings/a"]);
  });

  it("says which read the server refused", async () => {
    b.server.auth = null;
    b.mayError = /listener CANCELLED/;
    const hook = await start();
    expect(hook.now.bookingsReady).toBe(false);
    expect(hook.now.readError).toMatchObject({ path: "bookings", code: "PERMISSION_DENIED" });
  });
});

describe("a save", () => {
  it("is on the screen at once and sends only the booking that changed", async () => {
    const hook = await start();
    const report = told();
    expect(await hook.run((h) => h.saveBookings(resize("a", 6), false, report))).toBe(true);
    expect([onScreen(hook), stored("a").size, report.heard]).toEqual(["Ana 6, Ben 4", 2, []]);
    await pass(100);
    expect(sent()).toEqual(["took bookings/a"]);
    expect(stored("a")).toMatchObject({ size: 6, baseUpdatedAt: 100 });
    expect(report.heard).toEqual(["landed"]);
    expect(b.logged).toHaveLength(1);
  });

  it("has landed when the server answers, not when it is sent", async () => {
    const hook = await start();
    b.server.latency = 1000;
    const report = told();
    await hook.run((h) => h.saveBookings(resize("a", 6), false, report));
    await pass(1900);
    expect([stored("a").size, report.heard, b.logged]).toEqual([6, [], []]);
    await pass(200);
    expect(report.heard).toEqual(["landed"]);
  });

  it("that changes nothing is never sent, and counts as landed", async () => {
    const hook = await start();
    const report = told();
    expect(await hook.run((h) => h.saveBookings((prev) => prev, false, report))).toBe(true);
    await pass(100);
    expect([sent(), report.heard, b.logged]).toEqual([[], ["landed"], []]);
  });

  it("removes a deleted booking and nothing beside it", async () => {
    const hook = await start();
    await hook.run((h) => h.saveBookings((prev) => prev.filter((x) => x.id !== "a")));
    await pass(100);
    expect([sent(), stored("a"), stored("b").size]).toEqual([["took bookings/a"], null, 4]);
  });

  it("that would leave no bookings at all is refused, and the screen keeps them", async () => {
    const hook = await start();
    const report = told();
    expect(await hook.run((h) => h.saveBookings([], false, report))).toBe(false);
    await pass(100);
    expect([onScreen(hook), sent(), report.heard]).toEqual(["Ana 2, Ben 4", [], ["discarded"]]);
    expect(hook.now.writeWarning).toBe(removesEveryText("booking"));
  });

  it("goes out once on the dev server too, where React does everything twice", async () => {
    const hook = await start({}, { strict: true });
    await hook.run((h) => h.saveBookings((prev) => prev.concat([booking("n", { name: "New" })])));
    await pass(100);
    expect([onScreen(hook), sent()]).toEqual(["Ana 2, Ben 4, New 2", ["took bookings/n"]]);
  });
});

describe("another device", () => {
  it("is on this screen without asking", async () => {
    const hook = await start();
    b.server.device("u2").change("bookings", "c", booking("c", { name: "Cleo" }));
    await pass(100);
    expect(onScreen(hook)).toBe("Ana 2, Ben 4, Cleo 2");
  });

  it("and this one, both changing one booking at once, lose nothing", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").change("bookings", "a", { notes: "window" });
    const report = told();
    await hook.run((h) => h.saveBookings(resize("a", 6), false, report));
    await pass(5000);
    expect(sent()).toEqual(["refused bookings/a", "took bookings/a"]);
    expect(stored("a")).toMatchObject({ size: 6, notes: "window" });
    expect([report.heard, b.logged.length, hook.now.parkedWrites]).toEqual([["landed"], 1, []]);
  });

  // A manager's own connection is nothing this device reads, and it can hang.
  it("a refused save does not wait for one that goes over an approver's connection", async () => {
    const hook = await start();
    await hook.run((h) => h.saveBookings(resize("b", 8), false, { via: () => new Promise(() => {}) }));
    b.server.latency = 500;
    b.server.device("u2").change("bookings", "a", { notes: "window" });
    await hook.run((h) => h.saveBookings(resize("a", 6)));
    await pass(5000);
    expect(stored("a")).toMatchObject({ size: 6, notes: "window" });
  });

  it("deleting the booking is not undone by a save on its way, and that is said", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").change("bookings", "a", null);
    const gone = "Deleted on another device.";
    const report = told({ replayRefusal: (prev) => (prev.some((x) => x.id === "a") ? null : gone) });
    await hook.run((h) => h.saveBookings(resize("a", 6), false, report));
    await pass(5000);
    expect([onScreen(hook), stored("a"), report.heard]).toEqual(["Ben 4", null, ["discarded"]]);
    expect(hook.now.writeWarning).toBe(gone);
  });
});

describe("a save the server keeps refusing", () => {
  async function parked() {
    const hook = await start();
    b.server.refuse = () => true;
    const report = told({ subject: "a" });
    await hook.run((h) => h.saveBookings(resize("a", 6), false, report));
    await pass(5000);
    return { hook, report };
  }

  it("is tried three more times, then kept by name, with the screen back as it was", async () => {
    const { hook, report } = await parked();
    expect(sent()).toEqual(Array(4).fill("refused bookings/a"));
    expect([hook.now.parkedWrites, onScreen(hook), report.heard]).toEqual([["Ana, 20:00"], "Ana 2, Ben 4", []]);
  });

  it("lands on Retry once the server will take it", async () => {
    const { hook, report } = await parked();
    b.server.refuse = null;
    await hook.run((h) => h.retryParked());
    await pass(1000);
    expect([hook.now.parkedWrites, stored("a").size, report.heard]).toEqual([[], 6, ["landed"]]);
  });

  it("is dropped by Discard, and its caller told once", async () => {
    const { hook, report } = await parked();
    await hook.run((h) => h.discardParked());
    await hook.run((h) => h.discardParked());
    await pass(1000);
    expect([hook.now.parkedWrites, stored("a").size, report.heard]).toEqual([[], 2, ["discarded"]]);
  });

  it("is not kept when nobody made it", async () => {
    const hook = await start();
    b.server.refuse = () => true;
    const report = told();
    await hook.run((h) => h.saveBookings(resize("a", 6), true, report));
    await pass(5000);
    expect([sent(), hook.now.parkedWrites, report.heard]).toEqual([["refused bookings/a"], [], ["discarded"]]);
    expect(onScreen(hook)).toBe("Ana 2, Ben 4");
  });
});

// v19.3.1. The rules can compare nothing on a delete, so the server takes any. It is asked
// about first, and goes when the server has answered (`askServer`). What each of the app's
// buttons makes of that is tests/late-taps.test.js.
describe("a delete", () => {
  const without = (id) => (prev) => prev.filter((x) => x.id !== id);
  // As `deleteRefusal` answers for a party somebody has seated since.
  const deleting = (id) => told({ subject: id, replayRefusal: (prev) => (prev.some((x) => x.id === id && x.status === "seated") ? id + " was not deleted." : null) });

  it("is off the screen at the tap and stays off it, whatever comes in before the server answers", async () => {
    const hook = await start();
    b.server.latency = 300;
    const report = deleting("a");
    expect(await hook.run((h) => h.saveBookings(without("a"), false, report))).toBe(true);
    expect([onScreen(hook), sent()]).toEqual(["Ben 4", []]);
    b.server.device("u2").change("bookings", "b", { size: 8 });
    await pass(400);
    expect([onScreen(hook), sent()], "Ben's new size is in, and Ana is not back").toEqual(["Ben 8", []]);
    await pass(1500);
    expect([sent(), stored("a"), report.heard, hook.now.resyncing]).toEqual([["took bookings/a"], null, ["landed"], false]);
  });

  // A change is made of a list only where its caller would let it go in: an edit of a
  // booking that has gone would put it back, or throw in the middle of a listener.
  it("and what waits behind it is not drawn where it is not going in", async () => {
    const hook = await start();
    b.server.seed({ "bookings/c": row("c", { name: "Cleo", size: 3 }) });
    await pass(100);
    b.server.latency = 300;
    await hook.run((h) => h.saveBookings(without("a"), false, deleting("a")));
    const edit = (prev) => { if (!prev.some((x) => x.id === "c")) throw new Error("no such booking"); return resize("c", 6)(prev); };
    await hook.run((h) => h.saveBookings(edit, false, told({ replayRefusal: (prev) => (prev.some((x) => x.id === "c") ? null : "Cleo has gone.") })));
    expect(onScreen(hook)).toBe("Ben 4, Cleo 6");
    b.server.device("u2").change("bookings", "c", null);
    await pass(400);
    expect([onScreen(hook), sent()]).toEqual(["Ben 4", []]);
    await pass(1500);
    expect([onScreen(hook), sent(), hook.now.writeWarning]).toEqual(["Ben 4", ["took bookings/a"], "Cleo has gone."]);
  });

  it("is not made of a party another device seats before the server has answered", async () => {
    const hook = await start();
    b.server.latency = 300;
    const report = deleting("a");
    await hook.run((h) => h.saveBookings(without("a"), false, report));
    b.server.device("u2").change("bookings", "a", { status: "seated" });
    await pass(2000);
    expect([sent(), stored("a").status, onScreen(hook), report.heard]).toEqual([[], "seated", "Ana 2, Ben 4", ["discarded"]]);
    expect(hook.now.writeWarning).toBe("a was not deleted.");
  });

  // An approved one goes over the approver's own connection. What is asked first is asked
  // over this device's, whose list the question is about.
  it("over an approver's connection asks here first, and goes there once", async () => {
    const hook = await start();
    b.server.seed({ "bookings/c": row("c", { name: "Cleo", size: 3 }) });
    await pass(100);
    b.server.latency = 100;
    const via = vi.fn(async (node, patch) => b.server.device("boss").update(node, patch));
    const report = Object.assign(deleting("a"), { via });
    await hook.run((h) => h.saveBookings(without("a"), false, report));
    await pass(150);
    expect([onScreen(hook), via.mock.calls]).toEqual(["Ben 4, Cleo 3", []]);
    await pass(1000);
    expect([via.mock.calls, stored("a"), report.heard]).toEqual([[["bookings", { a: null }]], null, ["landed"]]);
    const other = Object.assign(deleting("b"), { via });
    await hook.run((h) => h.saveBookings(without("b"), false, other));
    b.server.device("u2").change("bookings", "b", { status: "seated" });
    await pass(1000);
    expect([via.mock.calls.length, stored("b").status, other.heard]).toEqual([1, "seated", ["discarded"]]);
    expect(hook.now.writeWarning).toBe("b was not deleted.");
  });

  it("waits, off the screen, through hours with no connection", async () => {
    const hook = await start();
    await happens(() => wifiOff(b.server));
    await pass(100);
    await hook.run((h) => h.saveBookings(without("a"), false, deleting("a")));
    await pass(2 * HOUR);
    expect([onScreen(hook), hook.now.resyncing, sent(), b.warned.filter((w) => w.startsWith("[SAFE]"))]).toEqual(["Ben 4", false, [], []]);
    await happens(() => wifiOn(b.server));
    await pass(1000);
    expect([sent(), stored("a")]).toEqual([["took bookings/a"], null]);
  });

  // One that could not be saved, tried again by a person when the connection has gone.
  it("asks again on Retry", async () => {
    const hook = await start();
    b.server.refuse = () => true;
    await hook.run((h) => h.saveBookings(without("a"), false, deleting("a")));
    await pass(5000);
    expect([hook.now.parkedWrites, onScreen(hook)]).toEqual([["Ana, 20:00"], "Ana 2, Ben 4"]);
    b.server.refuse = null;
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.retryParked());
    b.server.device("u2").change("bookings", "a", { status: "seated" });
    await happens(() => wifiOn(b.server));
    await pass(5000);
    expect([stored("a") && stored("a").status, hook.now.writeWarning, hook.now.parkedWrites]).toEqual(["seated", "a was not deleted.", []]);
  });

  // Woken, with a connection that outlived the sleep and is then made anew: an answer on the
  // old one says nothing about what is done before the new one listens.
  it("of a device just woken waits for its new connection", async () => {
    const hook = await start();
    b.server.latency = 100;
    sleep(3 * HOUR);
    await hook.run((h) => h.saveBookings(without("a"), false, deleting("a")));
    for (let i = 0; i < 3000 && b.server.sockets.size; i++) await pass(10);
    expect([b.server.sockets.size, sent()], "between the two connections").toEqual([0, []]);
    b.server.device("u2").change("bookings", "a", { status: "seated" });
    await pass(20000);
    expect([stored("a") && stored("a").status, hook.now.writeWarning, hook.now.resyncing]).toEqual(["seated", "a was not deleted.", false]);
  });
});

describe("a device that was asleep", () => {
  // Asleep from six to nine, its connection dead, while another device seats Ana.
  async function wake() {
    const hook = await start();
    await happens(() => b.server.goDown());
    sleep(3 * HOUR);
    b.server.device("u2").change("bookings", "a", { status: "seated", notes: "at the bar" });
    b.server.comeBack();
    return hook;
  }

  it("holds a tap until it has the evening it missed, and shows it meanwhile", async () => {
    const hook = await wake();
    const report = told();
    expect(await hook.run((h) => h.saveBookings(resize("a", 6), false, report))).toBe(false);
    expect([onScreen(hook), hook.now.resyncing, sent()]).toEqual(["Ana 6, Ben 4", true, []]);
    await pass(5000);
    expect(stored("a")).toMatchObject({ size: 6, status: "seated", notes: "at the bar" });
    expect([hook.now.resyncing, report.heard]).toEqual([false, ["landed"]]);
    // The first goes out on what this device remembered: `get()` of a watched path never
    // asks the server. The rules refuse it, and the retry has the evening it missed.
    expect(sent()).toEqual(["refused bookings/a", "took bookings/a"]);
  });

  // A connection can outlive the sleep. The SDK has nothing to say then, and the tap waited
  // until another device happened to write.
  it("sends the tap within two beats when its connection outlived the sleep", async () => {
    const hook = await start();
    sleep(3 * HOUR);
    const report = told();
    expect(await hook.run((h) => h.saveBookings(resize("a", 6), false, report))).toBe(false);
    await pass(5000);
    expect([onScreen(hook), hook.now.resyncing, sent()]).toEqual(["Ana 6, Ben 4", true, []]);
    await pass(20000);
    expect([stored("a").size, hook.now.resyncing, hook.now.isOnline, report.heard]).toEqual([6, false, true, ["landed"]]);
  });

  it("never sends what the clock alone wanted to write", async () => {
    const hook = await wake();
    const report = told();
    expect(await hook.run((h) => h.saveBookings(resize("a", 6), true, report))).toBe(false);
    await pass(5000);
    expect([sent(), report.heard, stored("a").size]).toEqual([[], ["discarded"], 2]);
  });

  it("notices by itself, with nobody touching it and no connection yet", async () => {
    const hook = await start();
    await happens(() => b.server.goDown());
    sleep(3 * HOUR);
    await pass(10000);
    expect(hook.now.resyncing).toBe(true);
    b.server.comeBack();
    await pass(60000);
    expect(hook.now.resyncing).toBe(false);
  });
});

describe("offline", () => {
  it("a save is shown and waits, and goes out when the wifi is back", async () => {
    const hook = await start();
    await happens(() => wifiOff(b.server));
    await pass(100);
    expect(hook.now.isOnline).toBe(false);
    const report = told();
    expect(await hook.run((h) => h.saveBookings(resize("a", 6), false, report))).toBe(true);
    await pass(30000);
    expect([onScreen(hook), stored("a").size, report.heard]).toEqual(["Ana 6, Ben 4", 2, []]);
    await happens(() => wifiOn(b.server));
    await pass(1000);
    expect([stored("a").size, report.heard, hook.now.isOnline]).toEqual([6, ["landed"], true]);
  });

  it("says it is back for four seconds, counted from the last time it came back", async () => {
    const hook = await start();
    const blip = async () => { await happens(() => wifiOff(b.server)); await happens(() => wifiOn(b.server)); await pass(100); };
    await blip();
    expect(hook.now.reconnectShown).toBe(true);
    await pass(3500);
    await blip();
    await pass(3500);
    expect(hook.now.reconnectShown).toBe(true);
    await pass(500);
    expect(hook.now.reconnectShown).toBe(false);
  });

  it("two devices that each changed another booking both keep their change", async () => {
    const hook = await start();
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(resize("a", 6)));
    b.server.device("u2").change("bookings", "b", { size: 8 });
    await happens(() => wifiOn(b.server));
    await pass(1000);
    expect([onScreen(hook), stored("a").size, stored("b").size]).toEqual(["Ana 6, Ben 8", 6, 8]);
  });

  // Each change stands on the one before, so another device's change to that party has the
  // server refuse them all. Tried again while the later ones were still unanswered, each was
  // made on rows only this device had: refused three times more, and "Couldn't save 2".
  const note = (id, notes) => (prev) => prev.map((x) => (x.id === id ? { ...x, notes } : x));
  const moveTo = (id, table) => (prev) => prev.map((x) => (x.id === id ? { ...x, tables: [table], history: x.history.concat([histEntry("moved to " + table, "me@mgt.test")]) } : x));
  const seat = (id) => (prev) => prev.map((x) => (x.id === id ? { ...x, status: "seated" } : x));
  it("several changes to one party all go in beside another device's, in the order they were made", async () => {
    const hook = await start();
    const report = [told(), told(), told()];
    await happens(() => wifiOff(b.server));
    for (const [i, change] of [moveTo("a", "5"), moveTo("a", "6"), seat("a")].entries()) {
      await hook.run((h) => h.saveBookings(change, false, report[i]));
      await pass(1000);
    }
    b.server.device("u2").change("bookings", "a", { deposit: 20 });
    await pass(1000);
    await happens(() => wifiOn(b.server));
    await pass(5000);
    expect(stored("a")).toMatchObject({ status: "seated", deposit: 20, tables: { 0: "6" } });
    expect(Object.values(stored("a").history).map((h) => h.action)).toEqual(["moved to 5", "moved to 6"]);
    expect(sent()).toEqual([...Array(3).fill("refused bookings/a"), ...Array(3).fill("took bookings/a")]);
    expect([hook.now.parkedWrites, hook.now.resyncing, report.map((r) => r.heard)]).toEqual([[], false, Array(3).fill(["landed"])]);
  });

  it("a refused change waits for one to another party that the server takes", async () => {
    const hook = await start();
    const report = [told(), told()];
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(note("a", "window"), false, report[0]));
    await hook.run((h) => h.saveBookings(resize("b", 8), false, report[1]));
    await pass(1000);
    b.server.device("u2").change("bookings", "a", { deposit: 20 });
    await pass(1000);
    await happens(() => wifiOn(b.server));
    await pass(5000);
    expect(sent()).toEqual(["refused bookings/a", "took bookings/b", "took bookings/a"]);
    expect([stored("a").notes, stored("a").deposit, stored("b").size, hook.now.resyncing]).toEqual(["window", 20, 8, false]);
    expect(report.map((r) => r.heard)).toEqual([["landed"], ["landed"]]);
  });

  // v19.3.1: and the refused one stays on the screen while it waits. The party went back to
  // its old table for that moment.
  it("a tap made while a refused change waits goes in after it", async () => {
    const hook = await start();
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(moveTo("a", "5")));
    await hook.run((h) => h.saveBookings(resize("b", 8)));
    await pass(1000);
    b.server.device("u2").change("bookings", "a", { deposit: 20 });
    await pass(1000);
    b.server.gap = 500;
    await happens(() => wifiOn(b.server));
    for (let i = 0; i < 100 && !hook.now.resyncing; i++) await pass(50);
    expect([hook.now.resyncing, sent()]).toEqual([true, ["refused bookings/a", "took bookings/b"]]);
    expect(hook.now.bookings.map((x) => [x.id, x.tables, x.deposit, x.size])).toEqual([["a", ["5"], 20, 2], ["b", [], 0, 8]]);
    expect(await hook.run((h) => h.saveBookings(moveTo("a", "6")))).toBe(false);
    await pass(15000);
    expect(Object.values(stored("a").history).map((h) => h.action)).toEqual(["moved to 5", "moved to 6"]);
    expect([Object.values(stored("a").tables), stored("a").deposit, stored("b").size, hook.now.resyncing]).toEqual([["6"], 20, 8, false]);
  });

  // One sent before the sleep and never answered, one held after it.
  it("a change held after a sleep goes in after the one still unanswered from before it", async () => {
    const hook = await start();
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(moveTo("a", "5")));
    await pass(1000);
    b.server.device("u2").change("bookings", "a", { deposit: 20 });
    sleep(3 * HOUR);
    expect(await hook.run((h) => h.saveBookings(moveTo("a", "6")))).toBe(false);
    await happens(() => wifiOn(b.server));
    await pass(30000);
    expect([Object.values(stored("a").tables), stored("a").deposit, hook.now.parkedWrites]).toEqual([["6"], 20, []]);
    expect(Object.values(stored("a").history).map((h) => h.action)).toEqual(["moved to 5", "moved to 6"]);
  });

  // v19.3.0 (#2, Patryk): the form's own save, handed over as App does. Its form has long
  // closed when it meets what another device did to the same booking.
  it("an edit that waited keeps both devices' changes, and theirs where both changed one thing", async () => {
    const hook = await start();
    const rows = hook.now.bookings;
    const plan = applyEdit({
      id: "a", draft: { ...draftFromBooking(rows.find((x) => x.id === "a")), size: 6, notes: "window" }, list: rows, live: rows,
      blocks: [], swap: null, autoOptimizer: false, today: "2027-01-15", nowMins: SIX, phonePrefix: "", getUser: () => "me@mgt.test", tagList: null,
    });
    const ended = [];
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(plan.next, false, { replayRefusal: plan.replayRefusal, onLanded: () => ended.push(plan.landed()) }));
    expect(onScreen(hook)).toBe("Ana 6, Ben 4");
    b.server.device("u2").change("bookings", "a", { size: 3, status: "seated", deposit: 20 });
    await happens(() => wifiOn(b.server));
    await pass(5000);
    expect(sent()).toEqual(["refused bookings/a", "took bookings/a"]);
    expect(stored("a")).toMatchObject({ size: 3, status: "seated", deposit: 20, notes: "window" });
    expect(onScreen(hook)).toBe("Ana 3, Ben 4");
    expect(ended.map((end) => end.kept.map((k) => [k.key, k.mine.size, k.theirs.size]))).toEqual([[["size", 6, 3]]]);
  });

  // v19.3.0 (#21, Patryk): an Undo that waited. The move had landed; the wifi went before
  // the Undo did, and another device had the party open meanwhile.
  it.each([
    ["puts the table back and keeps the guests they changed", { size: 6 },
      "table 3, for 6", ["refused bookings/a", "took bookings/a"], ""],
    ["is refused when they moved the party on, and says so", { tables: ["7"] },
      "table 7, for 2", ["refused bookings/a"], "The Undo was not saved: Ana, 20:00 was changed on another device."],
  ])("an Undo that waited %s", async (_, theirs, ends, writes, said) => {
    b.server.seed({ bookings: { a: row("a", { tables: ["3"] }), b: row("b", { name: "Ben", time: "21:00", size: 4, tables: ["4"] }) } });
    const hook = await mount();
    await pass(100);
    const before = hook.now.bookings, line = histEntry("moved to 5", "me@mgt.test");
    await hook.run((h) => h.saveBookings((prev) => prev.map((x) => (x.id === "a" ? { ...x, tables: ["5"], _locked: true, history: x.history.concat([line]) } : x))));
    await pass(100);
    const plan = planUndo({ info: { snapshots: undoSnapshots(before, hook.now.bookings), primaryId: "a", kind: "move" }, getUser: () => "me@mgt.test", today: FRI, nowMins: SIX });
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(plan.transform, false, plan.report));
    expect([hook.now.bookings.find((x) => x.id === "a").tables, plan.refusal()]).toEqual([["3"], ""]);
    b.server.device("u2").change("bookings", "a", theirs);
    await happens(() => wifiOn(b.server));
    await pass(5000);
    expect(sent().slice(1)).toEqual(writes);
    expect("table " + Object.values(stored("a").tables).join("+") + ", for " + stored("a").size).toBe(ends);
    expect(hook.now.writeWarning || "").toBe(said);
  });

  // By then the SDK waits five minutes between two tries. Four moments spread over those
  // five minutes, so that one of them falls just after a try whatever its timing is.
  it.each([0, 75, 150, 225])("a connection that died in silence is back within two minutes (gone an hour and %i s)", async (more) => {
    vi.spyOn(Math, "random").mockReturnValue(0.99);
    const hook = await start();
    await happens(() => b.server.goDown());
    await pass(HOUR + more * 1000);
    expect(hook.now.isOnline).toBe(false);
    b.server.comeBack();
    await pass(130000);
    expect(hook.now.isOnline).toBe(true);
  });
});

describe("the clock", () => {
  it("gives a party that stays on the time it has used, once a minute at most", async () => {
    b.server.seed({ bookings: { a: row("a", { status: "seated", time: "18:00" }) } });
    const hook = await mount({ nowMins: SIX + 60 });
    await pass(100);
    expect(sent()).toEqual([]);
    await hook.render({ nowMins: SIX + 100 });
    await pass(100);
    await hook.render({ autoOptimizer: true });
    await pass(100);
    expect([sent(), stored("a").duration]).toEqual([["took bookings/a"], 100]);
  });

  it("does not send a refused change again before the next minute", async () => {
    b.server.refuse = () => true;
    b.server.seed({ bookings: { a: row("a", { status: "seated", time: "18:00" }) } });
    const hook = await mount({ nowMins: SIX + 100 });
    await pass(5000);
    expect(sent()).toEqual(["refused bookings/a"]);
    await hook.render({ nowMins: SIX + 101 });
    await pass(5000);
    expect([sent().length, hook.now.writeWarning, hook.now.parkedWrites]).toEqual([2, null, []]);
  });

  it("completes a party still seated after closing, once, and says it was the clock", async () => {
    b.server.seed({ bookings: { a: row("a", { status: "seated", time: "20:00" }) } });
    const hook = await mount({ nowMins: 22 * 60 + 5 });
    await pass(100);
    await hook.render({ nowMins: 22 * 60 + 6 });
    await pass(100);
    expect(sent()).toEqual(["took bookings/a"]);
    expect(stored("a")).toMatchObject({ status: "completed", duration: 120 });
    expect(stored("a").history[0]).toMatchObject({ action: expect.stringContaining("after closing") });
  });

  // App's own clock, up to 15s behind: a change from another device draws the app in the
  // first seconds after midnight, when the date is already the next day's.
  it("completes nobody at midnight on a night that closes at one", async () => {
    vi.setSystemTime(new Date(2027, 0, 15, 23, 59, 50));
    await happens(() => setHourExceptions({ [FRI]: { open: 13, close: 25, closed: false } }));
    b.server.seed({ bookings: { a: row("a", { status: "seated", time: "22:00", duration: 180 }), b: row("b", { name: "Ben", time: "20:00" }) } });
    const app = await mountHook(() => usePersistence({ autoOptimizer: false, ...useNowMins() }));
    await pass(11000);
    await happens(() => b.server.device("u2").change("bookings", "b", { notes: "window" }));
    await pass(1000);
    expect([new Date().getHours(), app.now.bookings.find((x) => x.id === "b").notes, stored("a").status]).toEqual([0, "window", "seated"]);
    await pass(HOUR + 15000);
    expect(stored("a")).toMatchObject({ status: "completed", duration: 180 });
    await happens(() => setHourExceptions({}));
  });

  // The bookings arrive first. Until the hours do every day closes at 22:00, and opened later
  // than that on a night that does not, the app completed everybody at the tables at once.
  it("completes nobody when it is opened late on a night that closes at one, and does at one", async () => {
    vi.setSystemTime(new Date(2027, 0, 15, 22, 30));
    markHoursRead(false);
    const days = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: 13, close: 22, closed: false }]));
    b.server.seed({
      bookings: { a: row("a", { status: "seated", time: "20:00" }) },
      settings: { operatingHours: { days, exceptions: { eve: { from: FRI, to: FRI, open: 13, close: 25, closed: false } } } },
    });
    const app = await mountHook(() => usePersistence({ autoOptimizer: false, ...useNowMins() }));
    await pass(200);     // the bookings are here and the hours are not
    expect([app.now.bookingsReady, stored("a").status]).toEqual([true, "seated"]);
    await mountHook(() => useOperatingHours(FRI));
    await pass(5000);
    expect(stored("a").status).toBe("seated");
    await pass(65000);   // and from the next minute the visit is lengthened as always
    expect(stored("a")).toMatchObject({ status: "seated", duration: 151 });
    await pass(2.5 * HOUR);
    expect(stored("a")).toMatchObject({ status: "completed", duration: 300 });
    await happens(() => { setHourExceptions({}); setWeekHours(DEFAULT_WEEK_HOURS); });
  });

  // Last night's minutes beside the new day's date: a tablet asleep since after closing took
  // everybody at the tables for a party that had outstayed the close, and one asleep since
  // before it gave them all a stay until then. The data is here before the clock has ticked.
  it.each([[22, 40], [21, 30]])("completes and lengthens nobody on a device asleep since %i:%i and woken in the next day's service", async (h, m) => {
    vi.setSystemTime(new Date(2027, 0, 15, h, m));
    b.server.seed({ bookings: { a: row("a", { date: "2027-01-16", time: "13:10", duration: 120 }) } });
    const app = await mountHook(() => usePersistence({ autoOptimizer: false, ...useNowMins() }));
    await pass(3000);
    sleep(new Date(2027, 0, 16, 14, 0) - Date.now());
    await happens(() => b.server.device("u2").change("bookings", "a", { status: "seated" }));
    await pass(5000);
    expect([app.now.bookings[0].status, stored("a").status, stored("a").duration]).toEqual(["seated", "seated", 120]);
    await pass(20000);
    expect([stored("a").status, stored("a").duration]).toEqual(["seated", 120]);
  });
});

describe("the strip's red line", () => {
  it("keeps what one save was told when the next is told something else, each once, until it is dismissed", async () => {
    const hook = await start();
    await hook.run((h) => { h.setWriteWarning("Redo the party."); h.setWriteWarning("Redo the voucher."); h.setWriteWarning("Redo the party."); });
    expect(hook.now.writeWarning).toBe("Redo the party. Redo the voucher.");
    await hook.run((h) => h.setWriteWarning(null));
    expect(hook.now.writeWarning).toBe(null);
  });
});

describe("table blocks", () => {
  const block = (table) => ({ table, date: "2027-01-15", from: "18:00", to: "20:00" });

  it("go out as one list, with the next number", async () => {
    const hook = await start();
    expect(await hook.run((h) => h.saveBlocks((prev) => prev.concat([block("7")])))).toBe(true);
    await pass(100);
    expect([sent(), b.server.read("tableBlocksRev")]).toEqual([["took tableBlocks tableBlocksRev"], 1]);
    expect(hook.now.tableBlocks).toHaveLength(1);
  });

  it("made on an old list are refused, said, and taken back", async () => {
    const hook = await start();
    b.server.latency = 500;
    b.server.device("u2").replace("tableBlocks", [block("9")]);
    await hook.run((h) => h.saveBlocks((prev) => prev.concat([block("7")])));
    expect(hook.now.tableBlocks.map((x) => x.table)).toEqual(["7"]);
    await pass(5000);
    expect(hook.now.tableBlocks.map((x) => x.table)).toEqual(["9"]);
    expect(hook.now.writeWarning).toMatch(/redo the change/);
  });

  it("made by a device that slept are not sent, and the answer is no", async () => {
    const hook = await start();
    sleep(3 * HOUR);
    expect(await hook.run((h) => h.saveBlocks([block("7")]))).toBe(false);
    expect([hook.now.tableBlocks, sent()]).toEqual([[], []]);
  });
});
