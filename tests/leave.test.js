// @vitest-environment happy-dom
// tests/leave.test.js — v19.3.0
//
// The SDK holds what it could not send in the page's memory, and sends it as whoever is signed
// in by then. A page that still holds something of the person before starts again for the next
// one. The same in two windows and a browser: tests/e2e/offline.spec.js.
import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { usePersistence } from "../src/hooks/usePersistence.js";
import { forgetAllUnsent } from "../src/lib/outbox-store.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const b = bench(new Date(2027, 0, 15, 18, 0));
const ANA = { uid: "u1" }, BEN = { uid: "u2" };
const size = (n) => (prev) => prev.map((x) => ({ ...x, size: n }));

describe("the next person on a page", () => {
  const reload = () => vi.spyOn(window.location, "reload").mockImplementation(() => {});
  const start = async () => {
    const { startsAfresh } = await import("../src/lib/leave.js");
    b.server.seed({ bookings: { a: booking("a", { updatedAt: 100, baseUpdatedAt: 0 }) } });
    const hook = await mountHook(usePersistence, { autoOptimizer: false, today: "2027-01-15", nowMins: 1080 });
    await pass(200);
    startsAfresh(ANA);
    return { hook, startsAfresh, again: reload() };
  };

  it.each([["kept on the device", {}], ["not kept", { keep: false }]])("gets a fresh one while a change %s is still in its memory", async (_, report) => {
    const { hook, startsAfresh, again } = await start();
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(size(6), false, report));
    expect(startsAfresh(null)).toBe(false);
    await happens(() => forgetAllUnsent("u1"));      // given up, in this window or another
    expect([startsAfresh(BEN), again.mock.calls.length]).toEqual([true, 1]);
    const { afreshText, afreshSaid } = await import("../src/lib/leave.js");
    expect(afreshText(), "for a lock screen it comes up at").toMatch(/unlock once more/);
    afreshSaid();
    expect(afreshText(), "and not at the next lock").toBe("");
    await happens(() => wifiOn(b.server));
    await pass(5000);
    expect([hook.now.isOnline, b.server.read("bookings/a/size")], "nothing goes out in between").toEqual([false, 2]);
  });
  it("goes on with this one where nothing was waiting, or the connection has taken it", async () => {
    const { hook, startsAfresh, again } = await start();
    startsAfresh(null);
    expect(startsAfresh(BEN)).toBe(false);
    b.server.latency = 500;
    await hook.run((h) => h.saveBookings(size(6)));
    expect(startsAfresh(ANA), "on its way, over a connection that is up").toBe(false);
    await pass(2000);
    expect([again.mock.calls.length, b.server.read("bookings/a/size")]).toEqual([0, 6]);
  });
  it("is somebody else, or the same person after a log out; never the one who is here", async () => {
    const { hook, startsAfresh, again } = await start();
    await happens(() => wifiOff(b.server));
    await hook.run((h) => h.saveBookings(size(6)));
    expect([startsAfresh(ANA), again.mock.calls.length]).toEqual([false, 0]);
    startsAfresh(null);
    expect(startsAfresh(ANA)).toBe(true);
  });
});
