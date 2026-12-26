// tests/memory-db.test.js — v19.3.0 (#14)
//
// The in-memory database, held to the cases Firebase's emulator is held to
// (tests/memory-cases.js says why). tests/rules/memory-db.test.js is the other half.

import { describe, it, expect, afterEach, vi } from "vitest";
import { sdk, openDb, secondDb, closeDb, firebase } from "./memory-db.js";
import { VERDICTS, STORY, QUESTION, COMINGS, LOG, story, question, comings, log } from "./memory-cases.js";

let server;
afterEach(async () => { await closeDb(server); vi.restoreAllMocks(); });

describe("the in-memory server applies database.rules.json", () => {
  it.each(VERDICTS)("$what: $allowed", ({ path, patch, allowed, seed, uid }) => {
    server = openDb({ uid });
    server.seed(seed);
    const before = server.tree;
    expect(server.take(server.auth, path, patch)).toBe(allowed);
    if (!allowed) expect(server.tree).toBe(before);
  });
});

describe("the real SDK on the in-memory server", () => {
  it("tells one device's evening in the emulator's order", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});   // the SDK's own line for each refusal
    server = openDb();
    server.latency = 1;
    const other = server.device("u2");
    const elsewhere = async (name) => other.replace("waitlist", [{ id: name, name }]);
    expect(await story({ sdk, db: firebase.db, elsewhere })).toEqual(STORY);
  });

  it("answers a question after what it had to tell, as the emulator does", async () => {
    server = openDb();
    server.latency = 1;
    const elsewhere = async (name) => server.device("u2").replace("waitlist", [{ id: name, name }]);
    expect(await question({ sdk, db: firebase.db, elsewhere })).toEqual(QUESTION);
  });

  // `sleep()` (tests/hook-rig.js) moves the clock on and leaves what is on its way its wait.
  it("says things in order through a sleep", async () => {
    vi.useFakeTimers();
    server = openDb();
    const said = [];
    sdk.onValue(sdk.ref(firebase.db, "waitlistRev"), (s) => said.push(s.val()));
    await vi.advanceTimersByTimeAsync(100);
    server.latency = 300;
    server.device("u2").replace("waitlist", []);
    vi.setSystemTime(Date.now() + 3600000);
    server.latency = 10;
    server.device("u2").replace("waitlist", []);
    await vi.advanceTimersByTimeAsync(1000);
    expect(said).toEqual([null, 1, 2]);
    vi.useRealTimers();
  });

  it("lets a device leave as the emulator does", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    server = openDb();
    server.latency = 1;
    expect(await comings({ sdk, db: firebase.db, other: secondDb(server) })).toEqual(COMINGS);
  });

  it("answers for a part of the log as the emulator does", async () => {
    server = openDb();
    server.latency = 1;
    server.seed({ roles: { u1: { role: "admin" } } });
    expect(await log({ sdk, db: firebase.db, me: { uid: "u1", email: "staff@test" } })).toEqual(LOG);
  });

  it("tells the device what its own clock is out by", async () => {
    server = openDb();
    server.latency = 1;
    server.skew = 60000;
    const said = [];
    sdk.onValue(sdk.ref(firebase.db, ".info/serverTimeOffset"), (s) => said.push(Math.round(s.val() / 1000)));
    await sdk.get(sdk.ref(firebase.db, "waitlist"));
    expect(said).toEqual([60]);
  });

  it("carries a write too long for one message whole", async () => {
    server = openDb();
    server.latency = 1;
    const notes = "ñ".repeat(40000);
    await sdk.update(sdk.ref(firebase.db), { waitlist: [{ id: "w", notes }], waitlistRev: 1 });
    expect(server.read("waitlist/0/notes")).toBe(notes);
  });

  it("throws for what it does not do yet, and for any host but its own", () => {
    server = openDb();
    const socket = new WebSocket("wss://" + server.host + "/.ws");
    server.sockets.add(socket);
    const asked = (a, b) => () => server.hear(socket, { t: "d", d: { r: 1, a, b } });
    expect(asked("p", { p: "/waitlist", d: null, h: "a transaction's" })).toThrow(/does not do yet/);
    expect(asked("g", { p: "/bookings", q: { i: "date" } })).toThrow(/no \.indexOn date/);
    expect(() => new WebSocket("wss://megustastu-bookings-dev-default-rtdb.europe-west1.firebasedatabase.app/.ws")).toThrow(/refused to open a real connection/);
  });
});
