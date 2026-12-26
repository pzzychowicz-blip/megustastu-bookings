// tests/rules/memory-db.test.js — v19.3.0 (#14)
//
// tests/memory-cases.js on Firebase's own emulator: the half that says what is TRUE. Its
// other half, tests/memory-db.test.js, runs the same cases on the in-memory server every
// hook test stands on. Red here with that one green means the SDK or the emulator has
// changed and the stand-in has to follow.

import process from "node:process";
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { initializeApp, deleteApp } from "firebase/app";
import * as sdk from "firebase/database";
import { VERDICTS, STORY, QUESTION, COMINGS, LOG, story, question, comings, log } from "../memory-cases.js";

const PROJECT = "demo-mgt-bookings";   // `demo-` can only ever be the emulator (database-rules.test.js)
const RULES = new URL("../../database.rules.json", import.meta.url);

let env, host, port;
const apps = [];

beforeAll(async () => {
  if (!process.env.FIREBASE_DATABASE_EMULATOR_HOST) throw new Error("run this with npm run test:rules");
  [host, port] = process.env.FIREBASE_DATABASE_EMULATOR_HOST.split(":");
  env = await initializeTestEnvironment({ projectId: PROJECT, database: { rules: readFileSync(RULES, "utf8") } });
});
beforeEach(() => env.clearDatabase());
afterAll(async () => {
  await Promise.all(apps.map((app) => deleteApp(app)));
  if (env) await env.cleanup();
});

describe("Firebase's emulator gives the same verdicts", () => {
  it.each(VERDICTS)("$what: $allowed", async ({ path, patch, allowed, seed, uid }) => {
    await env.withSecurityRulesDisabled((all) => all.database().ref().set(seed));
    const ctx = uid ? env.authenticatedContext(uid, { email: "staff@test" }) : env.unauthenticatedContext();
    const answer = await ctx.database().ref(path || undefined).update(patch).then(() => true, (e) => {
      if (e.code !== "PERMISSION_DENIED") throw e;
      return false;
    });
    expect(answer).toBe(allowed);
  });
});

describe("the real SDK on Firebase's emulator", () => {
  let made = 0;
  function device(uid) {
    const app = initializeApp({ projectId: PROJECT, databaseURL: "http://" + host + ":" + port + "?ns=" + PROJECT }, uid + "-" + (++made));
    apps.push(app);
    const db = sdk.getDatabase(app);
    sdk.connectDatabaseEmulator(db, host, Number(port), { mockUserToken: { user_id: uid, email: uid + "@test" } });
    return db;
  }

  it("tells one device's evening in the same order", async () => {
    const other = device("u2");
    const elsewhere = (name, rev) => sdk.update(sdk.ref(other), { waitlist: [{ id: name, name }], waitlistRev: rev });
    expect(await story({ sdk, db: device("u1"), elsewhere })).toEqual(STORY);
  });

  it("answers a question after what it had to tell", async () => {
    const other = device("u2");
    const elsewhere = (name, rev) => sdk.update(sdk.ref(other), { waitlist: [{ id: name, name }], waitlistRev: rev });
    expect(await question({ sdk, db: device("u1"), elsewhere })).toEqual(QUESTION);
  });

  it("lets a device leave in the same order", async () => {
    expect(await comings({ sdk, db: device("u1"), other: device("u2") })).toEqual(COMINGS);
  });

  it("answers for a part of the log in the same way", async () => {
    await env.withSecurityRulesDisabled((all) => all.database().ref("roles/u1").set({ role: "admin" }));
    expect(await log({ sdk, db: device("u1"), me: { uid: "u1", email: "u1@test" } })).toEqual(LOG);
  });
});
