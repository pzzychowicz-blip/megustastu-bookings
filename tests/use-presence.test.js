// @vitest-environment happy-dom
// tests/use-presence.test.js — v19.3.0 (#14)
//
// `usePresence` RUN on the real Firebase SDK and the restaurant's own rules
// (tests/CLAUDE.md, "The saving hooks are RUN"): who is on, which the restaurant reads
// before it locks a tablet from another room.

import { describe, it, expect, vi } from "vitest";
import { wifiOff, wifiOn } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import { usePresence } from "../src/hooks/usePresence.js";
import { BEAT_MS, PRUNE_MS, STALE_MS } from "../src/lib/presence-state.js";
import { resetPinStore, setLockState, setPinDevice, setPinVault } from "../src/lib/pin-store.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const START = new Date(2027, 0, 15, 18, 0);
const MIN = 60 * 1000;
const b = bench(START);
const rows = () => b.server.read("presence") || {};
const mine = () => Object.values(rows()).filter((r) => r.email === "staff@test");
const seen = (hook) => hook.now.devices.map((d) => d.email).sort().join(" ");
const other = (ago, extra) => ({ email: "ben@test", ua: "Tablet", since: START.getTime() - ago, lastSeen: START.getTime() - ago, ...extra });
async function start(tree, how) {
  if (tree) b.server.seed({ presence: tree });
  const hook = await mountHook(usePresence, {}, how);
  await pass(200);
  return hook;
}

describe("this device's own row", () => {
  it("is there once it is connected, dated by the server, and once only", async () => {
    b.server.skew = 90 * 1000;
    const hook = await start(null, { strict: true });
    expect(Object.keys(rows())).toEqual([hook.now.myKey]);
    const [row] = mine();
    expect([row.since === row.lastSeen, Math.round((row.since - START.getTime()) / 1000)]).toEqual([true, 90]);
    expect([seen(hook), Math.round(hook.now.offset / 1000)]).toEqual(["staff@test", 90]);
  });

  it("is kept alive by a beat, which leaves when it came on alone", async () => {
    await start();
    const [was] = mine();
    await pass(BEAT_MS * 3 + 1000);
    const [now] = mine();
    expect([now.since, now.lastSeen > was.lastSeen + BEAT_MS * 2]).toEqual([was.since, true]);
  });

  it("goes with the connection, and is a new one when that comes back", async () => {
    const hook = await start();
    const first = hook.now.myKey;
    await happens(() => wifiOff(b.server));
    expect(rows()).toEqual({});
    await pass(5 * MIN);
    expect(rows()).toEqual({});                 // no beat while there is nobody to hear it
    await happens(() => wifiOn(b.server));
    await pass(2000);
    expect(Object.keys(rows())).toEqual([hook.now.myKey]);
    expect(hook.now.myKey).not.toBe(first);
    expect(mine()[0].since - START.getTime()).toBeGreaterThan(5 * MIN);
  });

  it("goes when somebody signs out, and stays gone", async () => {
    const hook = await start();
    await hook.unmount();
    await pass(BEAT_MS * 2);
    expect(rows()).toEqual({});
  });

  it("says at once that the tablet was locked, not at the next beat", async () => {
    resetPinStore();
    setPinDevice({ id: "abc123", name: "Bar", since: 1 });
    setPinVault({ v: 1, people: { u1: { uid: "u1", email: "staff@test", addedAt: 1 } } });
    setLockState({ locked: false, uid: "u1", since: 1 });
    await start();
    expect(mine()[0].pin).toEqual({ id: "abc123", name: "Bar", locked: false });
    await happens(() => setLockState({ locked: true, uid: "u1", since: 2 }));
    await pass(100);
    expect(mine()[0].pin.locked).toBe(true);
    resetPinStore();
  });
});

describe("the other devices", () => {
  it("are listed while they are heard from, and a dead one's row is taken away once", async () => {
    const hook = await start({
      on: other(MIN),
      quiet: other(STALE_MS + MIN, { email: "cid@test" }),
      dead: other(PRUNE_MS + MIN, { email: "dan@test" }),
    });
    expect(seen(hook)).toBe("ben@test staff@test");
    expect(Object.keys(rows()).filter((k) => k !== hook.now.myKey).sort()).toEqual(["on", "quiet"]);
    // Only what was dead when this device came on: it does not go round again by itself.
    b.server.seed({ "presence/late": other(PRUNE_MS + MIN, { email: "eva@test" }) });
    await pass(1000);
    expect(rows().late).toBeTruthy();
  });

  // The tablet's own clock is 20 minutes slow or fast. Judged by it, every row in the
  // restaurant is dead, or none ever is.
  it.each([[20 * MIN], [-20 * MIN]])("are judged by the server's clock (%i ms out)", async (skew) => {
    b.server.skew = skew;
    const hook = await start({ on: other(MIN - skew), dead: other(PRUNE_MS + MIN - skew, { email: "dan@test" }) });
    expect(seen(hook)).toBe("ben@test staff@test");
    expect([!!rows().on, !!rows().dead]).toEqual([true, false]);
  });

  it("come and go on the screen as they do", async () => {
    const hook = await start();
    const ben = b.server.device("ben", "ben@test");
    await happens(() => ben.update("presence", { b1: other(0) }));
    await pass(100);
    expect(seen(hook)).toBe("ben@test staff@test");
    await happens(() => ben.update("presence", { b1: null }));
    await pass(100);
    expect(seen(hook)).toBe("staff@test");
  });
});
