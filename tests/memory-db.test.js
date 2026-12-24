// tests/memory-db.test.js — v19.3.0 (#14)
//
// The in-memory database, held to the cases Firebase's emulator is held to
// (tests/memory-cases.js says why). tests/rules/memory-db.test.js is the other half.

import { describe, it, expect, afterEach, vi } from "vitest";
import { sdk, openDb, closeDb, firebase } from "./memory-db.js";
import { VERDICTS, STORY, story } from "./memory-cases.js";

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
    expect(() => server.hear(socket, { t: "d", d: { r: 1, a: "o", b: { p: "/presence/x", d: null } } })).toThrow(/does not do yet/);
    expect(() => new WebSocket("wss://megustastu-bookings-dev-default-rtdb.europe-west1.firebasedatabase.app/.ws")).toThrow(/refused to open a real connection/);
  });
});
