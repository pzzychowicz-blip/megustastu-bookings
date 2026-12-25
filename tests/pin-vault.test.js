// tests/pin-vault.test.js — v19.0.0 phase 2: the session vault
// (src/lib/pin-vault.js).
//
// Three parts: the storage shape (pure), the store over localStorage (a Map
// stands in for it), and the named-app operations, with Firebase mocked at its
// edges only (`../src/firebase.js`, `firebase/app`, `firebase/auth` and, since
// phase 9, `firebase/database`) so each call can be read back: which options a
// vault app is built from, which persistence, which Auth gets which user, and
// over whose connection a sign-in entry is written. A fourth part reads the
// source (comments stripped) for what must never be there: a config of its own.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const fb = vi.hoisted(() => {
  // `writes`: what reached a database, and over which app's connection.
  // `setResult`: what each write answers (a refusal, or one that never lands).
  const state = { apps: [], calls: [], tokenError: null, signOutError: null, writes: [], keys: 0, setResult: null };
  const mainOptions = { apiKey: "main-key", projectId: "main-project" };
  const mainAuth = { app: { name: "[DEFAULT]", options: mainOptions }, currentUser: null, authStateReady: async () => {} };
  const user = (uid, email) => ({ uid, email, getIdToken: async () => { if (state.tokenError) throw state.tokenError; return "t"; } });
  return { state, mainOptions, mainAuth, user };
});

vi.mock("../src/firebase", () => ({ auth: fb.mainAuth, db: { app: { name: "[DEFAULT]" } } }));
vi.mock("firebase/app", () => ({
  initializeApp: (options, name) => {
    const app = { name, options, deleted: false };
    fb.state.apps.push(app);
    fb.state.calls.push(["initializeApp", name, options]);
    return app;
  },
  getApps: () => fb.state.apps.filter((a) => !a.deleted),
  deleteApp: async (app) => { app.deleted = true; fb.state.calls.push(["deleteApp", app.name]); },
}));
vi.mock("firebase/database", () => ({
  getDatabase: (app) => {
    fb.state.calls.push(["getDatabase", app.name]);
    if (!app.db) app.db = { app };
    return app.db;
  },
  ref: (db, path) => ({ db, path }),
  push: (r) => ({ db: r.db, path: r.path + "/k" + (++fb.state.keys) }),
  set: (r, value) => {
    fb.state.calls.push(["set", r.db.app.name, r.path]);
    fb.state.writes.push({ app: r.db.app.name, path: r.path, value });
    return fb.state.setResult ? fb.state.setResult() : Promise.resolve();
  },
  // Phase 10: an approved action's write (`updateAs`).
  update: (r, patch) => {
    fb.state.calls.push(["update", r.db.app.name, r.path === undefined ? "(root)" : r.path]);
    fb.state.writes.push({ app: r.db.app.name, path: r.path === undefined ? "(root)" : r.path, patch });
    return fb.state.setResult ? fb.state.setResult() : Promise.resolve();
  },
  serverTimestamp: () => ({ ".sv": "timestamp" }),
  goOnline: (db) => { fb.state.calls.push(["goOnline", db.app.name]); },
  goOffline: (db) => { fb.state.calls.push(["goOffline", db.app.name]); },
}));
vi.mock("firebase/auth", () => ({
  indexedDBLocalPersistence: "IDB",
  inMemoryPersistence: "MEM",
  initializeAuth: (app, deps) => {
    fb.state.calls.push(["initializeAuth", app.name, deps]);
    // The SDK's own rule: the same options again answer with the instance it
    // has, other options throw.
    if (app.auth) {
      if (app.authDeps.persistence === deps.persistence) return app.auth;
      const e = new Error("already"); e.code = "auth/already-initialized"; throw e;
    }
    app.authDeps = deps;
    app.auth = { app, currentUser: null, authStateReady: async () => {} };
    return app.auth;
  },
  updateCurrentUser: async (a, u) => {
    fb.state.calls.push(["updateCurrentUser", a.app.name, u && u.uid]);
    a.currentUser = u ? { ...u } : null;
  },
  signInWithEmailAndPassword: async (a, email, pw) => {
    fb.state.calls.push(["signIn", a.app.name, email]);
    if (pw !== "right") { const e = new Error("bad"); e.code = "auth/invalid-credential"; throw e; }
    a.currentUser = fb.user("uidB", email);
    return { user: a.currentUser };
  },
  signOut: async (a) => {
    fb.state.calls.push(["signOut", a.app.name]);
    if (fb.state.signOutError) throw fb.state.signOutError;
    a.currentUser = null;
  },
  EmailAuthProvider: { credential: (email, password) => ({ email, password }) },
  reauthenticateWithCredential: async (u, cred) => {
    fb.state.calls.push(["reauth", u.uid, cred.email]);
    if (cred.password !== "right") { const e = new Error("bad"); e.code = "auth/invalid-credential"; throw e; }
    return { user: u };
  },
}));

import {
  PIN_DEVICE_KEY, PIN_VAULT_KEY, PIN_LOCK_KEY, VAULT_APP_PREFIX, NAME_MAX,
  sanitizePinDevice, sanitizePinPerson, sanitizePinVault, sanitizeLockState, peopleOf,
  withPerson, withoutPerson, withPin, withUnlock, withWrongPin, newDeviceId,
  pinState, setPinDevice, setPinVault, setLockState, clearPinStorage, subscribePin, resetPinStore,
  enrolCurrent, enrolWithPassword, signInMain, joinDevice, dropCopy, switchTo, hasSession, forget, turnPinOff,
  personStatus, confirmPassword, passwordError,
  withVerifier, markUnlocked, lockNow, lockAtAppStart, unlockAs,
  withTriesReset, checkAs, unlockChecked, setNewPin, keepSignedIn, mainIs, removePerson, signOutMain, signInError,
  logAs, tookOverFrom, LOG_WAIT_MS, approveAs, updateAs,
} from "../src/lib/pin-vault.js";
import { hasUnsent, keepUnsent, resetUnsent } from "../src/lib/outbox-store.js";
import { setActivitySink } from "../src/lib/activitySink.js";
import { makeVerifier, checkPin, PIN_ROUNDS } from "../src/lib/pin.js";
import { setTimeZone } from "../src/lib/day.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let V;
beforeEach(async () => {
  V = V || await makeVerifier("4821", { rounds: 10000 });
});

const person = (uid, extra) => ({ uid, email: uid + "@x.es", ...extra });
const EMPTY = { people: {} };

describe("the storage shape", () => {
  it("a device record needs a real id; anything else is PIN login off", () => {
    expect(sanitizePinDevice({ id: "abc123def", name: "  Bar tablet ", since: 5 })).toEqual({ id: "abc123def", name: "Bar tablet", since: 5 });
    for (const junk of [null, undefined, "x", [], {}, { id: "" }, { id: "AB" }, { id: "has space1" }, { id: 12345678 }]) {
      expect(sanitizePinDevice(junk), JSON.stringify(junk)).toBeNull();
    }
    expect(sanitizePinDevice({ id: "abc123", name: "x".repeat(99), since: "junk" })).toEqual({ id: "abc123", name: "x".repeat(NAME_MAX), since: 0 });
  });
  it("a person must be stored under their own uid, with an email", () => {
    const p = sanitizePinPerson({ uid: "u1", email: "a@x.es", name: "Ana", verifier: V, setAt: 9, fails: 2, pausedUntil: 3, lastUnlockAt: 4, addedAt: 1, listedAt: 6, extra: "dropped" }, "u1");
    expect(p).toEqual({ uid: "u1", email: "a@x.es", name: "Ana", verifier: V, setAt: 9, fails: 2, pausedUntil: 3, lastUnlockAt: 4, addedAt: 1, listedAt: 6 });
    expect(sanitizePinPerson({ uid: "u1", email: "a@x.es" }, "u2"), "a record claiming another uid").toBeNull();
    expect(sanitizePinPerson({ uid: "u1", email: "" }, "u1")).toBeNull();
    expect(sanitizePinPerson({ uid: "../x", email: "a@x.es" }, "../x")).toBeNull();
  });
  it("junk counts and stamps read as none, and a junk check value as no PIN", () => {
    const p = sanitizePinPerson({ uid: "u1", email: "a@x.es", verifier: { ...V, rounds: 5 }, fails: -1, pausedUntil: NaN, setAt: "9", listedAt: "soon" }, "u1");
    expect(p).toMatchObject({ verifier: null, fails: 0, pausedUntil: 0, setAt: 0, listedAt: 0, name: "" });
  });
  it("a vault keeps the good people and drops the rest", () => {
    const v = sanitizePinVault({ people: { u1: person("u1"), u2: { uid: "u9", email: "x@x.es" }, u3: "junk" }, other: 1 });
    expect(Object.keys(v.people)).toEqual(["u1"]);
    for (const junk of [null, [], { people: [] }, { people: "x" }]) expect(sanitizePinVault(junk)).toEqual(EMPTY);
  });
  it("the lock reads as LOCKED unless it says otherwise, and keeps only a reason's own fields", () => {
    for (const junk of [null, undefined, "x", {}, { locked: "false" }, { locked: 0 }]) {
      expect(sanitizeLockState(junk).locked, JSON.stringify(junk)).toBe(true);
    }
    expect(sanitizeLockState({ locked: false, uid: "u1", since: 7 })).toEqual({ locked: false, reason: null, uid: "u1", since: 7 });
    expect(sanitizeLockState({ reason: { reason: "idle", mins: 10, hour: 3, by: "x" } }).reason).toEqual({ reason: "idle", mins: 10 });
    expect(sanitizeLockState({ reason: { reason: "idle", mins: 999 } }).reason).toEqual({ reason: "idle", mins: 10 });
    expect(sanitizeLockState({ reason: { reason: "split", hour: 17, mins: 2 } }).reason).toEqual({ reason: "split", hour: 17 });
    expect(sanitizeLockState({ reason: { reason: "manual", by: " Ana " } }).reason).toEqual({ reason: "manual", by: "Ana" });
    expect(sanitizeLockState({ reason: { reason: "hack" } }).reason).toBeNull();
    expect(sanitizeLockState({ uid: "a/b" }).uid).toBeNull();
  });
  it("lists people by name, else email, then uid", () => {
    const v = sanitizePinVault({ people: { c: person("c", { name: "ben" }), a: person("a", { name: "Ana" }), b: person("b") } });
    expect(peopleOf(v).map((p) => p.uid)).toEqual(["a", "b", "c"]);
    expect(peopleOf(null)).toEqual([]);
  });
});

describe("the transforms", () => {
  it("enrol a new person with no PIN; re-enrol keeps their PIN and history", () => {
    const one = withPerson(EMPTY, { uid: "u1", email: "a@x.es", name: "Ana" }, 100);
    expect(one.people.u1).toMatchObject({ verifier: null, setAt: 0, fails: 0, addedAt: 100, name: "Ana" });
    const pinned = withPin(one, "u1", V, 200);
    const again = withPerson(pinned, { uid: "u1", email: "a@x.es" }, 300);
    expect(again.people.u1).toMatchObject({ verifier: V, setAt: 200, addedAt: 100, name: "Ana" });
  });
  it("a PIN resets the tries; an unlock resets them and is recorded", () => {
    let v = withPerson(EMPTY, person("u1"), 1);
    v = withWrongPin(v, "u1", 10).vault;
    v = withPin(v, "u1", V, 20);
    expect(v.people.u1).toMatchObject({ fails: 0, pausedUntil: 0, setAt: 20 });
    v = withWrongPin(v, "u1", 30).vault;
    v = withUnlock(v, "u1", 40);
    expect(v.people.u1).toMatchObject({ fails: 0, pausedUntil: 0, lastUnlockAt: 40 });
  });
  it("wrong PINs follow pin.js, and the 15th clears the PIN but keeps the count", () => {
    let v = withPin(withPerson(EMPTY, person("u1"), 1), "u1", V, 2);
    let r;
    for (let i = 0; i < 5; i++) ({ vault: v, result: r } = withWrongPin(v, "u1", 1000));
    expect(r).toMatchObject({ fails: 5, pausedUntil: 31000 });
    expect(v.people.u1).toMatchObject({ fails: 5, pausedUntil: 31000, verifier: V });
    for (let i = 0; i < 10; i++) ({ vault: v, result: r } = withWrongPin(v, "u1", 1000));
    expect(r.cleared).toBe(true);
    expect(v.people.u1).toMatchObject({ fails: 15, pausedUntil: 0, verifier: null, setAt: 0 });
  });
  it("a missing person changes nothing, and says so by handing the vault back", () => {
    expect(withPin(EMPTY, "nope", V, 1)).toBe(EMPTY);
    expect(withUnlock(EMPTY, "nope", 1)).toBe(EMPTY);
    expect(withoutPerson(EMPTY, "nope")).toBe(EMPTY);
    expect(withWrongPin(EMPTY, "nope", 1)).toEqual({ vault: EMPTY, result: null });
    expect(withoutPerson(withPerson(EMPTY, person("u1"), 1), "u1")).toEqual(EMPTY);
  });
  it("a device id is short, lower-case and fresh each time", () => {
    const a = newDeviceId(), b = newDeviceId();
    expect(a).toMatch(/^[a-z0-9]{6,24}$/);
    expect(a).not.toBe(b);
    expect(sanitizePinDevice({ id: a })).not.toBeNull();
  });
});

describe("a person's line in Settings (phase 3)", () => {
  const NB = "\u00a0";
  // Saturday 28 November 2026, 15:00 at the restaurant (Canary winter is UTC).
  const NOW = Date.UTC(2026, 10, 28, 15, 0);
  const at = (d, h, m) => Date.UTC(2026, 10, d, h, m);
  beforeEach(() => { setTimeZone("Atlantic/Canary"); });
  const p = (extra) => sanitizePinPerson({ uid: "u1", email: "a@x.es", ...extra }, "u1");
  it("no PIN yet is the admin's to act on", () => {
    expect(personStatus(p({}), NOW)).toEqual({ text: "No PIN yet", tone: "warn" });
  });
  it("a PIN cleared after 15 wrong tries says so, worst first", () => {
    expect(personStatus(p({ fails: 15 }), NOW)).toEqual({ text: "PIN cleared after 15" + NB + "wrong tries", tone: "danger" });
  });
  it("a pause says what is left, rounded up, and how many tries", () => {
    expect(personStatus(p({ verifier: V, fails: 9, pausedUntil: NOW + 7.5 * 60000, setAt: at(28, 9, 0) }), NOW))
      .toEqual({ text: "Paused for 8" + NB + "minutes after 9" + NB + "wrong tries", tone: "warn" });
    expect(personStatus(p({ verifier: V, fails: 5, pausedUntil: NOW - 1, setAt: at(28, 9, 0) }), NOW).text, "a pause that has run out is over")
      .toBe("PIN set today at 09:00 · not used yet");
  });
  it("when it was set and last used: today with the time, another day as the house date", () => {
    expect(personStatus(p({ verifier: V, setAt: at(26, 10, 0), lastUnlockAt: at(28, 14, 5) }), NOW))
      .toEqual({ text: "PIN set Thu" + NB + "26.11 · last unlock today at 14:05", tone: "muted" });
    expect(personStatus(p({ verifier: V }), NOW).text, "a value with no stamp").toBe("PIN set · not used yet");
  });
  it("reads the RESTAURANT's day, not the device's", () => {
    // 23:30 UTC on the 27th is still the 27th in the Canaries, and the 28th in Madrid.
    const late = Date.UTC(2026, 10, 27, 23, 30);
    expect(personStatus(p({ verifier: V, setAt: late }), NOW).text).toBe("PIN set Fri" + NB + "27.11 · not used yet");
    setTimeZone("Europe/Madrid");
    expect(personStatus(p({ verifier: V, setAt: late }), NOW).text).toBe("PIN set today at 00:30 · not used yet");
  });
  it("nobody is no line", () => {
    expect(personStatus(null, NOW)).toEqual({ text: "", tone: "muted" });
  });
});

describe("the store", () => {
  beforeEach(() => { store.clear(); resetPinStore(); });
  it("nothing stored: PIN login off, nobody enrolled, locked", () => {
    expect(pinState()).toEqual({ device: null, vault: EMPTY, lock: { locked: true, reason: null, uid: null, since: 0 } });
  });
  it("corrupt JSON reads as nothing stored, never a throw", () => {
    store.set(PIN_DEVICE_KEY, "{oops"); store.set(PIN_VAULT_KEY, "nul"); store.set(PIN_LOCK_KEY, "[1,");
    expect(pinState()).toEqual({ device: null, vault: EMPTY, lock: { locked: true, reason: null, uid: null, since: 0 } });
  });
  it("writes each part to its own key, and the snapshot is the same object until something changes", () => {
    const seen = [];
    const off = subscribePin(() => seen.push(1));
    const s0 = pinState();
    expect(pinState()).toBe(s0);
    setPinDevice({ id: "dev123", name: "Tablet", since: 1 });
    setPinVault(withPerson(EMPTY, person("u1"), 1));
    setLockState({ locked: false, uid: "u1", since: 5 });
    const s1 = pinState();
    expect(s1).not.toBe(s0);
    expect(JSON.parse(store.get(PIN_DEVICE_KEY))).toEqual({ id: "dev123", name: "Tablet", since: 1 });
    expect(Object.keys(JSON.parse(store.get(PIN_VAULT_KEY)).people)).toEqual(["u1"]);
    expect(JSON.parse(store.get(PIN_LOCK_KEY))).toEqual({ locked: false, reason: null, uid: "u1", since: 5 });
    expect(seen).toHaveLength(3);
    resetPinStore();
    expect(pinState(), "read back from storage").toEqual(s1);
    off();
  });
  it("an empty vault and PIN login off remove their keys; clearPinStorage removes all that is left", () => {
    setPinVault(withPerson(EMPTY, person("u1"), 1));
    setPinVault(EMPTY);
    expect(store.has(PIN_VAULT_KEY)).toBe(false);
    setPinDevice({ id: "dev123" }); setLockState({ locked: true });
    setPinDevice(null);
    expect(store.has(PIN_DEVICE_KEY)).toBe(false);
    setPinDevice({ id: "dev123" });
    clearPinStorage();
    expect([...store.keys()]).toEqual([]);
    expect(pinState().device).toBeNull();
  });
  it("storage that throws keeps the state in memory", () => {
    const real = globalThis.localStorage;
    globalThis.localStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => {} };
    try {
      resetPinStore();
      setPinDevice({ id: "dev123" });
      expect(pinState().device).toEqual({ id: "dev123", name: "", since: 0 });
    } finally { globalThis.localStorage = real; }
  });
});

describe("the named apps", () => {
  beforeEach(() => {
    fb.state.apps = []; fb.state.calls = []; fb.state.tokenError = null;
    fb.mainAuth.currentUser = null;
  });
  it("Add me copies the main sign-in into mgt-pin-<uid>, built from the main app's own options", async () => {
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    expect(await enrolCurrent()).toEqual({ uid: "uidA", email: "a@x.es" });
    const init = fb.state.calls.find((c) => c[0] === "initializeApp");
    expect(init[1]).toBe(VAULT_APP_PREFIX + "uidA");
    expect(init[2], "the SAME options object, not a copy or a config").toBe(fb.mainOptions);
    const ia = fb.state.calls.find((c) => c[0] === "initializeAuth");
    expect(ia[2]).toEqual({ persistence: "IDB" });
    expect(fb.state.calls).toContainEqual(["updateCurrentUser", "mgt-pin-uidA", "uidA"]);
  });
  it("a vault app somebody else started (a hot reload's earlier copy) is used, not failed on", async () => {
    vi.resetModules();
    const first = await import("../src/lib/pin-vault.js");
    fb.mainAuth.currentUser = fb.user("uidHot", "h@x.es");
    await first.enrolCurrent();
    const app = fb.state.apps.find((a) => a.name === VAULT_APP_PREFIX + "uidHot");
    vi.resetModules();
    const second = await import("../src/lib/pin-vault.js");
    expect(await second.enrolCurrent()).toEqual({ uid: "uidHot", email: "h@x.es" });
    expect(fb.state.apps.filter((a) => a.name === VAULT_APP_PREFIX + "uidHot")).toEqual([app]);
    expect(fb.state.calls.filter((c) => c[0] === "initializeAuth" && c[1] === app.name)).toHaveLength(2);
  });
  it("Add me with nobody signed in refuses", async () => {
    await expect(enrolCurrent()).rejects.toThrow("Nobody is signed in on this device.");
  });
  it("Add someone signs in inside a throwaway in-memory app, copies into theirs, and deletes the throwaway", async () => {
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    expect(await enrolWithPassword("b@x.es", "right")).toEqual({ uid: "uidB", email: "b@x.es" });
    const tmp = fb.state.apps[0];
    expect(tmp.name).toMatch(/^mgt-pin-add-/);
    expect(tmp.options).toBe(fb.mainOptions);
    expect(fb.state.calls).toContainEqual(["initializeAuth", tmp.name, { persistence: "MEM" }]);
    expect(fb.state.calls).toContainEqual(["updateCurrentUser", "mgt-pin-uidB", "uidB"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", tmp.name]);
    expect(fb.mainAuth.currentUser, "the main sign-in is untouched").toBeNull();
  });
  // v19.0.0 /code-review: Cancel says "Close without adding anybody", and added them.
  it("a sign-in called off while it was on its way keeps nothing of theirs", async () => {
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    expect(await enrolWithPassword("b@x.es", "right", () => false)).toBeNull();
    setPinDevice(null);
    expect(await enrolWithPassword("b@x.es", "right", () => true), "PIN login turned off meanwhile").toBeNull();
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
    expect(fb.state.apps.some((a) => a.name === VAULT_APP_PREFIX + "uidB"), "no app of theirs is made").toBe(false);
    expect(fb.state.apps.every((a) => a.deleted), "and the throwaway goes").toBe(true);
  });
  // Called off later still, while the copy was being written: the caller drops it
  // (tests/add-someone.test.js), or it stays for somebody no list here names.
  it("a copy nobody wants after all is forgotten, unless it is the renewed one of somebody here", async () => {
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    setPinVault(EMPTY);
    const r = await enrolWithPassword("b@x.es", "right", () => true);
    expect(await hasSession(r.uid)).toBe(true);
    await dropCopy(r.uid);
    expect(fb.state.calls).toContainEqual(["signOut", "mgt-pin-uidB"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidB"]);
    // Somebody on the device: their sign-in renewed, and theirs to keep.
    const again = await enrolWithPassword("b@x.es", "right", () => true);
    joinDevice(again);
    fb.state.calls = [];
    await dropCopy(again.uid);
    expect(fb.state.calls).toEqual([]);
    expect(await hasSession("uidB")).toBe(true);
    // And one that cannot be forgotten is nobody's error: nothing waits for this.
    setPinVault(EMPTY);
    fb.state.signOutError = new Error("storage");
    await expect(dropCopy("uidB")).resolves.toBeUndefined();
    expect(fb.state.calls.map((c) => c[0])).toEqual(["signOut"]);
    fb.state.signOutError = null;
    await dropCopy("uidB");
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidB"]);
  });
  // The lock screen's email sign-in: the main app's, unless Back called it off.
  it("an email sign-in on the lock screen switches the main app only if it is still wanted", async () => {
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    expect(await signInMain("b@x.es", "right", () => false)).toBeNull();
    expect(fb.mainAuth.currentUser.uid, "called off: whoever the app held, it holds").toBe("uidA");
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
    expect(await signInMain("b@x.es", "right", () => true)).toEqual({ uid: "uidB", email: "b@x.es" });
    expect(fb.state.calls).toContainEqual(["updateCurrentUser", "[DEFAULT]", "uidB"]);
    expect(fb.mainAuth.currentUser.uid).toBe("uidB");
    await expect(signInMain("b@x.es", "wrong", () => true)).rejects.toMatchObject({ code: "auth/invalid-credential" });
    expect(fb.state.apps.map((a) => [a.name.startsWith("mgt-pin-add-"), a.deleted]), "all three throwaways are gone").toEqual([[true, true], [true, true], [true, true]]);
  });
  it("a wrong password throws Firebase's error and still deletes the throwaway", async () => {
    await expect(enrolWithPassword("b@x.es", "wrong")).rejects.toMatchObject({ code: "auth/invalid-credential" });
    expect(fb.state.calls.filter((c) => c[0] === "deleteApp")).toHaveLength(1);
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
  });
  it("switching to the person on screen changes nothing", async () => {
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    expect(await switchTo("uidA")).toEqual({ same: true });
    expect(fb.state.calls).toEqual([]);
  });
  it("switching to an enrolled person puts their sign-in on the main app", async () => {
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    await enrolCurrent();
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    fb.state.calls = [];
    expect(await switchTo("uidB")).toEqual({ switched: true });
    expect(fb.state.calls).toEqual([["updateCurrentUser", "[DEFAULT]", "uidB"]]);
  });
  it("a dead or unreachable sign-in never replaces the one on screen", async () => {
    fb.mainAuth.currentUser = fb.user("uidC", "c@x.es");
    await enrolCurrent();
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    fb.state.calls = [];
    fb.state.tokenError = Object.assign(new Error("net"), { code: "auth/network-request-failed" });
    expect(await switchTo("uidC")).toEqual({ error: "offline" });
    fb.state.tokenError = Object.assign(new Error("dead"), { code: "auth/user-token-expired" });
    expect(await switchTo("uidC")).toEqual({ error: "signedOut" });
    expect(await switchTo("nobody")).toEqual({ error: "signedOut" });
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
  });
  it("forget signs the vault app out and deletes it, and leaves the main sign-in alone", async () => {
    fb.mainAuth.currentUser = fb.user("uidD", "d@x.es");
    await enrolCurrent();
    expect(await hasSession("uidD")).toBe(true);
    await forget("uidD");
    expect(fb.state.calls).toContainEqual(["signOut", "mgt-pin-uidD"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidD"]);
    expect(await hasSession("uidD"), "a fresh app finds nothing").toBe(false);
    expect(fb.mainAuth.currentUser.uid, "the main sign-in stays").toBe("uidD");
  });
  it("the admin's password is checked for the person signed in now, and changes nobody's sign-in", async () => {
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    await expect(confirmPassword("right")).resolves.toBeUndefined();
    expect(fb.state.calls).toEqual([["reauth", "uidA", "a@x.es"]]);
    await expect(confirmPassword("wrong")).rejects.toMatchObject({ code: "auth/invalid-credential" });
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser" || c[0] === "initializeApp")).toBe(false);
  });
  it("no account, or one with no email, cannot be checked, and says so", async () => {
    await expect(confirmPassword("right")).rejects.toMatchObject({ code: "mgt/no-email" });
    fb.mainAuth.currentUser = { uid: "uidZ", email: null };
    await expect(confirmPassword("right")).rejects.toMatchObject({ code: "mgt/no-email" });
    expect(fb.state.calls).toEqual([]);
  });
  it("words each way a password check fails, the four wrong-password codes as one", () => {
    const say = (code) => passwordError({ code });
    for (const c of ["auth/invalid-credential", "auth/wrong-password", "auth/invalid-login-credentials", "auth/missing-password"]) {
      expect(say(c), c).toBe("Wrong password.");
    }
    expect(say("auth/too-many-requests")).toBe("Too many attempts. Please wait a moment.");
    expect(say("auth/network-request-failed")).toBe("No connection. A password can only be checked online.");
    expect(say("auth/user-disabled")).toBe("This account is disabled.");
    expect(say("mgt/no-email")).toMatch(/cannot be checked here/);
    for (const junk of [null, undefined, "x", {}, { code: 7 }, { code: "auth/internal-error" }]) {
      expect(passwordError(junk), JSON.stringify(junk)).toBe("Couldn't check the password. Please try again.");
    }
  });
});

describe("lock and unlock (phase 4)", () => {
  beforeEach(() => {
    store.clear(); resetPinStore();
    fb.state.apps = []; fb.state.calls = []; fb.state.tokenError = null;
    fb.mainAuth.currentUser = null;
  });
  // Two people with the PIN 4821 (V, made with fewer rounds than this build
  // uses), uidB's sign-in held in its vault app, uidA on screen and the device
  // locked from uidA's session.
  async function twoPeople() {
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    await enrolCurrent();
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    let v = withPerson(withPerson(EMPTY, person("uidA"), 1), person("uidB"), 1);
    v = withPin(withPin(v, "uidA", V, 1), "uidB", V, 1);
    setPinVault(v);
    setLockState({ locked: true, reason: { reason: "idle", mins: 10 }, uid: "uidA", since: 5 });
    fb.state.calls = [];
  }
  const tries = (uid) => pinState().vault.people[uid].fails;

  it("the right PIN switches to that person, records the unlock and starts a new session", async () => {
    await twoPeople();
    const before = Date.now();
    expect(await unlockAs("uidB", "4821", { online: true })).toEqual({ ok: true, switched: true });
    expect(fb.mainAuth.currentUser.uid).toBe("uidB");
    const st = pinState();
    expect(st.lock).toMatchObject({ locked: false, reason: null, uid: "uidB" });
    expect(st.lock.since).toBeGreaterThanOrEqual(before);
    expect(st.vault.people.uidB.lastUnlockAt).toBeGreaterThanOrEqual(before);
  });
  it("the person on screen unlocks with no switch at all", async () => {
    await twoPeople();
    expect(await unlockAs("uidA", "4821", { online: true })).toEqual({ ok: true, switched: false });
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
    expect(pinState().lock).toMatchObject({ locked: false, uid: "uidA" });
  });
  it("a wrong PIN is counted and stored, and the device stays locked as it was", async () => {
    await twoPeople();
    expect(await unlockAs("uidB", "1111", { online: true })).toEqual({ error: "wrong", result: { fails: 1, pausedUntil: 0, cleared: false } });
    expect(tries("uidB")).toBe(1);
    expect(pinState().lock).toMatchObject({ locked: true, uid: "uidA", since: 5 });
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
  });
  it("a pause, no PIN or a missing person is refused before the PIN is checked, and counts nothing", async () => {
    await twoPeople();
    const v = pinState().vault;
    setPinVault({ people: { ...v.people, uidB: { ...v.people.uidB, fails: 5, pausedUntil: Date.now() + 30000 } } });
    const r = await unlockAs("uidB", "4821", { online: true });
    expect(r.error).toBe("paused");
    expect(r.left).toBeGreaterThan(29000);
    expect(tries("uidB")).toBe(5);
    setPinVault({ people: { ...v.people, uidB: { ...v.people.uidB, verifier: null } } });
    expect(await unlockAs("uidB", "4821", { online: true })).toEqual({ error: "noPin" });
    expect(await unlockAs("nobody", "4821", { online: true })).toEqual({ error: "gone" });
    expect(pinState().lock.locked).toBe(true);
  });
  it("offline, only the last person can unlock: anybody else is refused without a try", async () => {
    await twoPeople();
    expect(await unlockAs("uidB", "4821", { online: false })).toEqual({ error: "offline" });
    expect(tries("uidB")).toBe(0);
    expect(await unlockAs("uidA", "4821", { online: false })).toEqual({ ok: true, switched: false });
  });
  it("a right PIN with a sign-in the device cannot use changes nothing and is not a wrong try", async () => {
    await twoPeople();
    fb.state.tokenError = Object.assign(new Error("net"), { code: "auth/network-request-failed" });
    expect(await unlockAs("uidB", "4821", { online: true })).toEqual({ error: "network" });
    fb.state.tokenError = Object.assign(new Error("dead"), { code: "auth/user-token-expired" });
    expect(await unlockAs("uidB", "4821", { online: true })).toEqual({ error: "signedOut" });
    expect(tries("uidB")).toBe(0);
    expect(pinState().lock).toMatchObject({ locked: true, uid: "uidA" });
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
  });
  it("a check value from fewer rounds is made again after the unlock, and the PIN keeps its date", async () => {
    await twoPeople();
    expect(V.rounds).toBeLessThan(PIN_ROUNDS);
    await unlockAs("uidB", "4821", { online: true });
    await vi.waitFor(() => expect(pinState().vault.people.uidB.verifier.rounds).toBe(PIN_ROUNDS));
    const p = pinState().vault.people.uidB;
    expect(p.setAt, "the PIN did not change, so neither does when it was set").toBe(1);
    expect(await checkPin("4821", p.verifier)).toBe(true);
    expect(withVerifier(EMPTY, "nobody", V)).toBe(EMPTY);
  });
  it("lockNow keeps whose session it was; markUnlocked starts a new one", () => {
    setLockState({ locked: false, reason: null, uid: "uidA", since: 5 });
    lockNow({ reason: "manual", by: "Ana" });
    expect(pinState().lock).toEqual({ locked: true, reason: { reason: "manual", by: "Ana" }, uid: "uidA", since: 5 });
    markUnlocked("uidB");
    expect(pinState().lock).toMatchObject({ locked: false, reason: null, uid: "uidB" });
    expect(pinState().lock.since).toBeGreaterThan(5);
  });
  it("the app start locks only an unlocked PIN device with people on it, and only when asked", () => {
    setLockState({ locked: false, reason: null, uid: "uidA", since: 5 });
    expect(lockAtAppStart(true), "PIN login off").toBe(false);
    setPinDevice({ id: "dev123", name: "", since: 1 });
    expect(lockAtAppStart(true), "nobody on it").toBe(false);
    setPinVault(withPerson(EMPTY, person("uidA"), 1));
    expect(lockAtAppStart(false), "the policy says no").toBe(false);
    expect(pinState().lock.locked).toBe(false);
    expect(lockAtAppStart(true)).toBe(true);
    expect(pinState().lock).toEqual({ locked: true, reason: { reason: "appStart" }, uid: "uidA", since: 5 });
    lockNow({ reason: "idle", mins: 10 });
    expect(lockAtAppStart(true), "locked already: the reason stays").toBe(false);
    expect(pinState().lock.reason).toEqual({ reason: "idle", mins: 10 });
  });
});

describe("PIN management (phase 6)", () => {
  beforeEach(() => {
    store.clear(); resetPinStore();
    fb.state.apps = []; fb.state.calls = []; fb.state.tokenError = null; fb.state.signOutError = null;
    fb.mainAuth.currentUser = null;
  });
  // uidA (on screen) and uidB (its sign-in held in its vault app), both with the
  // PIN 4821, the device locked from uidA's session.
  async function twoPeople() {
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    await enrolCurrent();
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    let v = withPerson(withPerson(EMPTY, person("uidA"), 1), person("uidB"), 1);
    v = withPin(withPin(v, "uidA", V, 1), "uidB", V, 1);
    setPinVault(v);
    setLockState({ locked: true, reason: { reason: "idle", mins: 10 }, uid: "uidA", since: 5 });
    fb.state.calls = [];
  }
  const who = (uid) => pinState().vault.people[uid];
  function patch(uid, extra) {
    const v = pinState().vault;
    setPinVault({ people: { ...v.people, [uid]: { ...v.people[uid], ...extra } } });
  }

  it("Release lifts a pause and starts the count again; nothing to release is the same vault", () => {
    const v = withPerson(EMPTY, person("u1"), 1);
    const paused = { people: { u1: { ...v.people.u1, verifier: V, fails: 6, pausedUntil: 99 } } };
    expect(withTriesReset(paused, "u1").people.u1).toMatchObject({ fails: 0, pausedUntil: 0, verifier: V });
    expect(withTriesReset(v, "u1"), "no tries to reset").toBe(v);
    expect(withTriesReset(v, "nobody")).toBe(v);
  });
  it("a PIN checked on its own neither switches nor unlocks, and a right one resets the count", async () => {
    await twoPeople();
    patch("uidB", { fails: 3 });
    const r = await checkAs("uidB", "4821", { online: true });
    expect(r.ok).toBe(true);
    expect(r.verifier).toEqual(V);
    expect(who("uidB").fails).toBe(0);
    expect(pinState().lock).toMatchObject({ locked: true, uid: "uidA", since: 5 });
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
  });
  it("a wrong PIN checked on its own counts exactly as at the unlock, so it is no way round the pause", async () => {
    await twoPeople();
    patch("uidB", { fails: 4 });
    const r = await checkAs("uidB", "1111", { online: true });
    expect(r.error).toBe("wrong");
    expect(r.result.fails).toBe(5);
    expect(r.result.pausedUntil).toBeGreaterThan(Date.now());
    expect(who("uidB").fails).toBe(5);
    const again = await checkAs("uidB", "4821", { online: true });
    expect(again.error, "paused: the right PIN is not even checked").toBe("paused");
    expect(who("uidB").fails).toBe(5);
  });
  it("the refusals that need no PIN come first, in the unlock's order", async () => {
    await twoPeople();
    expect(await checkAs("nobody", "4821", { online: true })).toEqual({ error: "gone" });
    expect(await checkAs("uidB", "4821", { online: false })).toEqual({ error: "offline" });
    expect((await checkAs("uidA", "4821", { online: false })).ok, "offline, the last person may").toBe(true);
    patch("uidB", { verifier: null });
    expect(await checkAs("uidB", "4821", { online: true })).toEqual({ error: "noPin" });
  });
  it("the unlock after a check switches and starts a session; a sign-in it cannot use changes nothing", async () => {
    await twoPeople();
    fb.state.tokenError = Object.assign(new Error("net"), { code: "auth/network-request-failed" });
    expect(await unlockChecked("uidB", null)).toEqual({ error: "network" });
    expect(pinState().lock.locked).toBe(true);
    fb.state.tokenError = null;
    expect(await unlockChecked("uidB", null)).toEqual({ ok: true, switched: true });
    expect(pinState().lock).toMatchObject({ locked: false, uid: "uidB" });
    expect(fb.mainAuth.currentUser.uid).toBe("uidB");
  });
  it("a new PIN replaces the old one, with a clean slate of tries and a new date", async () => {
    await twoPeople();
    patch("uidB", { fails: 7 });
    const before = Date.now();
    expect(await setNewPin("uidB", "5937")).toEqual({ ok: true });
    const p = who("uidB");
    expect(await checkPin("5937", p.verifier)).toBe(true);
    expect(await checkPin("4821", p.verifier), "the old PIN stops working").toBe(false);
    expect(p.fails).toBe(0);
    expect(p.setAt).toBeGreaterThanOrEqual(before);
    expect(await setNewPin("nobody", "5937")).toEqual({ error: "gone" });
  });
  it("an email sign-in keeps a copy of the sign-in on screen, adds the person and gives them their PIN", async () => {
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    fb.mainAuth.currentUser = fb.user("uidC", "c@x.es");
    expect(await keepSignedIn("uidC", "5937")).toEqual({ ok: true });
    expect(fb.state.calls).toContainEqual(["updateCurrentUser", "mgt-pin-uidC", "uidC"]);
    const p = who("uidC");
    expect(p.email).toBe("c@x.es");
    expect(await checkPin("5937", p.verifier)).toBe(true);
  });
  it("with no PIN it renews the copy and keeps the PIN they had", async () => {
    await twoPeople();
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    expect(await keepSignedIn("uidB", null)).toEqual({ ok: true });
    expect(who("uidB").verifier).toEqual(V);
    expect(fb.state.calls).toContainEqual(["updateCurrentUser", "mgt-pin-uidB", "uidB"]);
  });
  it("keeps nothing for somebody the main app no longer holds, or when nobody is signed in", async () => {
    await twoPeople();
    const v = pinState().vault;
    expect(await keepSignedIn("uidB", "5937")).toEqual({ error: "changed" });
    expect(pinState().vault).toEqual(v);
    // Nor a copy of whoever it holds instead, who need not be on this device.
    expect(fb.state.calls.some((c) => c[0] === "updateCurrentUser")).toBe(false);
    expect(fb.state.apps.some((a) => a.name === VAULT_APP_PREFIX + "uidA")).toBe(false);
    expect([mainIs("uidA"), mainIs("uidB")]).toEqual([true, false]);
    fb.mainAuth.currentUser = null;
    expect(mainIs("uidB")).toBe(false);
    expect(await keepSignedIn("uidB", "5937")).toEqual({ error: "enrol" });
    expect(pinState().vault).toEqual(v);
  });
  // v19.0.0 /code-review: one way on to the device, and it asks whether PIN login
  // is still on. Until then whoever answered after it was turned off was written
  // to a device that says off, with their sign-in kept.
  it("joins the device: a new person, or a fresh copy for one already on it", async () => {
    await twoPeople();
    expect(joinDevice({ uid: "uidC", email: "c@x.es" })).toEqual({ ok: true, before: null });
    expect(who("uidC")).toMatchObject({ email: "c@x.es", verifier: null });
    const before = who("uidB");
    expect(joinDevice({ uid: "uidB", email: "b@x.es" })).toEqual({ ok: true, before });
    expect(who("uidB"), "their PIN is kept").toEqual({ ...before, email: "b@x.es" });
  });
  it("nobody joins a device PIN login has left: their copy is forgotten, and nothing is written", async () => {
    fb.mainAuth.currentUser = fb.user("uidC", "c@x.es");
    expect(joinDevice(await enrolCurrent())).toEqual({ error: "off" });
    await new Promise((r) => setTimeout(r, 0));
    expect(await hasSession("uidC"), "Settings' Add me").toBe(false);
    expect(await keepSignedIn("uidC", "5937")).toEqual({ error: "off" });
    await new Promise((r) => setTimeout(r, 0));
    expect(await hasSession("uidC"), "the lock screen's email sign-in").toBe(false);
    expect(pinState().vault).toEqual(EMPTY);
    expect([...store.keys()]).toEqual([]);
    expect(fb.mainAuth.currentUser.uid, "the sign-in on screen stays").toBe("uidC");
  });
  it("turning PIN login off forgets everybody's sign-in and all it kept here", async () => {
    await twoPeople();
    await enrolCurrent();
    expect(await turnPinOff()).toEqual([]);
    expect(await hasSession("uidA")).toBe(false);
    expect(await hasSession("uidB")).toBe(false);
    expect([...store.keys()]).toEqual([]);
    expect(pinState().device).toBeNull();
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
    expect(await turnPinOff(), "with nobody on it, only the storage").toEqual([]);
  });
  it("…and somebody who joins while it runs", async () => {
    await twoPeople();
    const off = turnPinOff();
    fb.mainAuth.currentUser = fb.user("uidC", "c@x.es");
    expect(joinDevice(await enrolCurrent()).ok, "the record is still there: it is turning off").toBe(true);
    expect(await off).toEqual([]);
    expect(await hasSession("uidC")).toBe(false);
    expect(pinState().vault).toEqual(EMPTY);
    expect([...store.keys()]).toEqual([]);
  });
  it("a sign-in that cannot be removed keeps PIN login on, with exactly the people it still holds", async () => {
    await twoPeople();
    fb.state.signOutError = new Error("idb");
    expect((await turnPinOff()).sort()).toEqual(["uidA", "uidB"]);
    expect(pinState().device, "never 'off' over sign-ins still here").not.toBeNull();
    expect(Object.keys(pinState().vault.people).sort()).toEqual(["uidA", "uidB"]);
    fb.state.signOutError = null;
    expect(await turnPinOff(), "and it can be turned off again").toEqual([]);
    expect(pinState().device).toBeNull();
  });
  it("Remove forgets the sign-in's copy, then the person; the main sign-in stays", async () => {
    await twoPeople();
    expect(await removePerson("uidB")).toEqual({ ok: true });
    expect(who("uidB")).toBeUndefined();
    expect(fb.state.calls).toContainEqual(["signOut", "mgt-pin-uidB"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidB"]);
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
  });
  // Taken off the list in Settings, or with everybody, they stay signed in: the change they
  // had been told was safe with the app closed was off the device, and nobody was told.
  it("what somebody who leaves has not sent goes with them, but not that of whoever stays signed in", async () => {
    vi.stubGlobal("window", { localStorage: globalThis.localStorage, addEventListener() {} });
    try {
      resetUnsent();
      await twoPeople();
      const took = (uid) => { fb.mainAuth.currentUser = fb.user(uid, uid + "@x.es"); keepUnsent({ node: "waitlist", rows: [] }); };
      const left = () => ["uidA", "uidB"].filter(hasUnsent);
      took("uidB"); took("uidA");
      expect(left()).toEqual(["uidA", "uidB"]);
      await removePerson("uidB");
      expect(left()).toEqual(["uidA"]);
      expect([await turnPinOff(), left()]).toEqual([[], ["uidA"]]);
      // Remove me on the lock screen signs the main app out first, and says so.
      await signOutMain();
      await removePerson("uidA");
      expect(left()).toEqual([]);
    } finally { vi.unstubAllGlobals(); resetUnsent(); }
  });
  it("a copy that cannot be forgotten keeps the person on the list", async () => {
    await twoPeople();
    fb.state.signOutError = new Error("idb");
    expect(await removePerson("uidB")).toEqual({ error: "forget" });
    expect(who("uidB")).toBeDefined();
  });
  it("signs the MAIN app out when asked, and only then", async () => {
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    await signOutMain();
    // Its row on the devices list goes with the connection, so that is dropped first.
    expect(fb.state.calls.map((c) => c[0] + " " + c[1])).toEqual(["goOffline [DEFAULT]", "signOut [DEFAULT]", "goOnline [DEFAULT]"]);
    expect(fb.mainAuth.currentUser).toBeNull();
  });
  it("words each way Add someone's sign-in fails, in the login screen's words", () => {
    const say = (code) => signInError({ code });
    for (const c of ["auth/invalid-credential", "auth/wrong-password", "auth/invalid-login-credentials", "auth/missing-password", "auth/user-not-found"]) {
      expect(say(c), c).toBe("Invalid email or password.");
    }
    expect(say("auth/invalid-email")).toBe("That is not an email address.");
    expect(say("auth/too-many-requests")).toBe("Too many attempts. Please wait a moment.");
    expect(say("auth/network-request-failed")).toBe("No connection. Signing in needs the network.");
    expect(say("auth/user-disabled")).toBe("This account is disabled.");
    for (const junk of [null, undefined, "x", {}, { code: 7 }, { code: "auth/internal-error" }]) {
      expect(signInError(junk), JSON.stringify(junk)).toBe("Couldn't sign in. Please try again.");
    }
  });
});

describe("the sign-in log (phase 9)", () => {
  let sunk;
  beforeEach(() => {
    store.clear(); resetPinStore();
    fb.state.apps = []; fb.state.calls = []; fb.state.tokenError = null; fb.state.signOutError = null;
    fb.state.writes = []; fb.state.keys = 0; fb.state.setResult = null;
    fb.mainAuth.currentUser = null;
    sunk = [];
    setActivitySink((entries) => { sunk.push(...entries); });
  });
  // As phase 4's: uidB's sign-in in its vault app, uidA on screen, the device
  // "Bar" locked from uidA's session.
  async function twoPeople() {
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    await enrolCurrent();
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    let v = withPerson(withPerson(EMPTY, person("uidA"), 1), person("uidB"), 1);
    v = withPin(withPin(v, "uidA", V, 1), "uidB", V, 1);
    setPinVault(v);
    setLockState({ locked: true, reason: { reason: "idle", mins: 10 }, uid: "uidA", since: 5 });
    fb.state.calls = [];
  }
  const settled = () => new Promise((r) => setTimeout(r, 0));
  function patch(uid, extra) {
    const v = pinState().vault;
    setPinVault({ people: { ...v.people, [uid]: { ...v.people[uid], ...extra } } });
  }

  it("an unlock is written under the person's own sign-in, over their vault app's connection, closed after", async () => {
    await twoPeople();
    expect(await unlockAs("uidB", "4821", { online: true })).toEqual({ ok: true, switched: true });
    await vi.waitFor(() => expect(fb.state.writes).toHaveLength(1));
    expect(fb.state.writes[0]).toEqual({
      app: "mgt-pin-uidB", path: "activity/k1",
      value: { kind: "session", text: "unlocked with their PIN · Bar · took over from uidA", at: { ".sv": "timestamp" }, uid: "uidB", email: "b@x.es" },
    });
    await vi.waitFor(() => expect(fb.state.calls).toContainEqual(["goOffline", "mgt-pin-uidB"]));
    const order = fb.state.calls.filter((c) => c[0] === "goOnline" || c[0] === "set" || c[0] === "goOffline").map((c) => c[0]);
    expect(order).toEqual(["goOnline", "set", "goOffline"]);
    expect(fb.state.calls.some((c) => c[0] === "getDatabase" && c[1] === "[DEFAULT]"), "never the main app's").toBe(false);
    expect(sunk).toEqual([]);
  });
  it("the same person unlocking took over from nobody; with no copy here, the main app (theirs) signs it", async () => {
    await twoPeople();
    // The vault apps outlive a test (the module keeps them), so uidA's copy,
    // made by an earlier one, is forgotten first.
    await forget("uidA");
    // A lock holding somebody else's session while the main app is uidA's: no
    // sign-in changed hands, so nobody was taken over from.
    setLockState({ locked: true, reason: null, uid: "uidB", since: 5 });
    expect(await unlockAs("uidA", "4821", { online: true })).toEqual({ ok: true, switched: false });
    await vi.waitFor(() => expect(sunk).toHaveLength(1));
    expect(sunk[0]).toEqual({ kind: "session", text: "unlocked with their PIN · Bar" });
    expect(fb.state.writes).toEqual([]);
  });
  it("a wrong PIN that pauses or clears is the device's, under the account it holds; one that does neither is nothing", async () => {
    await twoPeople();
    patch("uidB", { fails: 3 });
    expect((await checkAs("uidB", "1357", { online: true })).error).toBe("wrong");
    expect(sunk, "the 4th wrong try changes nothing to log").toEqual([]);
    expect((await checkAs("uidB", "1357", { online: true })).result).toMatchObject({ fails: 5, cleared: false });
    expect(sunk).toEqual([{ kind: "session", auto: true, text: "uidB's PIN paused for 30 seconds after 5 wrong tries · Bar" }]);
    patch("uidB", { fails: 14, pausedUntil: 0 });
    expect((await checkAs("uidB", "1357", { online: true })).result).toMatchObject({ cleared: true });
    expect(sunk[1]).toEqual({ kind: "session", auto: true, text: "uidB's PIN cleared after 15 wrong tries · Bar" });
    // The person whose PIN it is, signed in: their own PIN, said so.
    patch("uidA", { fails: 4 });
    await checkAs("uidA", "1357", { online: true });
    expect(sunk[2].text).toBe("PIN paused for 30 seconds after 5 wrong tries · Bar");
    expect(fb.state.writes, "never under the person who typed").toEqual([]);
  });
  it("whose session the device held: the lock's person, unless it is the one unlocking, or gone", async () => {
    await twoPeople();
    expect(tookOverFrom("uidB")).toBe("uidA");
    expect(tookOverFrom("uidA")).toBe("");
    patch("uidA", { name: "Ana" });
    expect(tookOverFrom("uidB")).toBe("Ana");
    setLockState({ locked: true, reason: null, uid: "uidGone", since: 5 });
    expect(tookOverFrom("uidB")).toBe("");
    setLockState({ locked: true, reason: null, uid: null, since: 0 });
    expect(tookOverFrom("uidB")).toBe("");
  });
  it("nobody on the device writes nothing and makes no vault app; the sink only for the main app's own person", async () => {
    await twoPeople();
    expect(await logAs("uidZ", [{ kind: "session", text: "x" }])).toBe(false);
    expect(fb.state.calls.some((c) => c[0] === "initializeApp")).toBe(false);
    expect(sunk).toEqual([]);
    fb.mainAuth.currentUser = fb.user("uidZ", "z@x.es");
    expect(await logAs("uidZ", [{ kind: "session", text: "x" }]), "a newcomer who said Not now").toBe(true);
    expect(sunk).toEqual([{ kind: "session", text: "x" }]);
    expect(await logAs("uidB", []), "nothing to write").toBe(false);
  });
  it("a refused write is false, closes the connection, and is not written again through the main app", async () => {
    await twoPeople();
    fb.state.setResult = () => Promise.reject(new Error("PERMISSION_DENIED"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await logAs("uidB", [{ kind: "session", text: "x" }])).toBe(false);
    warn.mockRestore();
    expect(fb.state.calls).toContainEqual(["goOffline", "mgt-pin-uidB"]);
    expect(sunk, "the main app holds uidA, who cannot sign uidB's entry").toEqual([]);
  });
  it("a caller about to forget the sign-in waits LOG_WAIT_MS at most; the write keeps its connection meanwhile", async () => {
    await twoPeople();
    let land;
    fb.state.setResult = () => new Promise((r) => { land = r; });
    vi.useFakeTimers();
    try {
      const p = logAs("uidB", [{ kind: "session", text: "left" }], LOG_WAIT_MS);
      await vi.advanceTimersByTimeAsync(LOG_WAIT_MS);
      expect(await p).toBe(false);
      expect(fb.state.calls.some((c) => c[0] === "goOffline"), "still waiting to land").toBe(false);
      land();
      await vi.advanceTimersByTimeAsync(0);
      expect(fb.state.calls).toContainEqual(["goOffline", "mgt-pin-uidB"]);
    } finally {
      vi.useRealTimers();
    }
  });
  it("two writes on one connection close it once, after the last", async () => {
    await twoPeople();
    const lands = [];
    fb.state.setResult = () => new Promise((r) => { lands.push(r); });
    const a = logAs("uidB", [{ kind: "session", text: "a" }]);
    const b = logAs("uidB", [{ kind: "session", text: "b" }]);
    await vi.waitFor(() => expect(lands).toHaveLength(2));
    lands[0]();
    expect(await a).toBe(true);
    await settled();
    expect(fb.state.calls.some((c) => c[0] === "goOffline")).toBe(false);
    lands[1]();
    expect(await b).toBe(true);
    expect(fb.state.calls.filter((c) => c[0] === "goOffline")).toEqual([["goOffline", "mgt-pin-uidB"]]);
  });
  // v19.0.0 /code-review: the writes were counted by person, and one given up with
  // its sign-in never settles, so its one stayed: the next connection of somebody
  // who came back to this device was never closed.
  it("a write given up with the sign-in does not keep the next connection of the same person open", async () => {
    await twoPeople();
    fb.state.setResult = () => new Promise(() => {});
    vi.useFakeTimers();
    try {
      const p = logAs("uidB", [{ kind: "session", text: "left" }], LOG_WAIT_MS);
      await vi.advanceTimersByTimeAsync(LOG_WAIT_MS);
      expect(await p).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    expect(await removePerson("uidB")).toEqual({ ok: true });
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidB"]);
    // Back on the device, with a sign-in and a database of their own.
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    await enrolCurrent();
    setPinVault(withPerson(pinState().vault, person("uidB"), 2));
    fb.state.setResult = null;
    fb.state.calls = [];
    expect(await logAs("uidB", [{ kind: "session", text: "back" }])).toBe(true);
    const order = fb.state.calls.filter((c) => /^(goOnline|set|goOffline)$/.test(c[0])).map((c) => c[0]);
    expect(order).toEqual(["goOnline", "set", "goOffline"]);
  });
});

// Ben approves one action of Ana's, with Ana still signed in: his PIN is asked as the
// lock screen asks it, his copy of the sign-in must work, and what the rules ask him
// for goes over his own connection.
describe("a manager's approval (phase 10)", () => {
  let sunk;
  beforeEach(() => {
    store.clear(); resetPinStore();
    fb.state.apps = []; fb.state.calls = []; fb.state.tokenError = null; fb.state.signOutError = null;
    fb.state.writes = []; fb.state.keys = 0; fb.state.setResult = null;
    fb.mainAuth.currentUser = null;
    sunk = [];
    setActivitySink((entries) => { sunk.push(...entries); });
  });
  // uidB's sign-in in its vault app, uidA signed in and the device unlocked.
  async function anaIsOn() {
    fb.mainAuth.currentUser = fb.user("uidB", "b@x.es");
    await enrolCurrent();
    fb.mainAuth.currentUser = fb.user("uidA", "a@x.es");
    setPinDevice({ id: "dev123", name: "Bar", since: 1 });
    let v = withPerson(withPerson(EMPTY, person("uidA"), 1), person("uidB"), 1);
    v = withPin(withPin(v, "uidA", V, 1), "uidB", V, 1);
    setPinVault(v);
    markUnlocked("uidA");
    fb.state.calls = [];
  }
  const tries = () => pinState().vault.people.uidB.fails;
  function patch(uid, extra) {
    const v = pinState().vault;
    setPinVault({ people: { ...v.people, [uid]: { ...v.people[uid], ...extra } } });
  }
  const opened = () => fb.state.calls.filter((c) => /^(goOnline|goOffline|set|update)$/.test(c[0])).map((c) => c[0]);

  it("the right PIN is a yes, and Ana stays signed in, unlocked, with nothing written yet", async () => {
    await anaIsOn();
    const lock = pinState().lock;
    expect(await approveAs("uidB", "4821", { online: true })).toEqual({ ok: true });
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
    expect(pinState().lock).toEqual(lock);
    expect(fb.state.calls.map((c) => c[0])).not.toContain("updateCurrentUser");
    expect(fb.state.writes).toEqual([]);
    expect(opened()).toEqual([]);
    expect(sunk).toEqual([]);
    expect(pinState().vault.people.uidB.lastUnlockAt, "an approval is not an unlock").toBe(0);
  });
  it("a wrong PIN counts and pauses exactly as on the lock screen; a right one resets the count", async () => {
    await anaIsOn();
    patch("uidB", { fails: 3 });
    expect((await approveAs("uidB", "1357", { online: true })).error).toBe("wrong");
    expect(tries()).toBe(4);
    expect(await approveAs("uidB", "4821", { online: true })).toEqual({ ok: true });
    expect(tries()).toBe(0);
    patch("uidB", { fails: 4 });
    expect((await approveAs("uidB", "1357", { online: true })).result).toMatchObject({ fails: 5 });
    expect((await approveAs("uidB", "4821", { online: true })).error, "the right PIN in a pause").toBe("paused");
    expect(tries(), "and a paused try is not counted").toBe(5);
    expect(sunk.map((e) => e.text)).toEqual(["uidB's PIN paused for 30 seconds after 5 wrong tries · Bar"]);
  });
  it("gone, no PIN and offline are said before any PIN is checked", async () => {
    await anaIsOn();
    expect((await approveAs("uidZ", "4821", { online: true })).error).toBe("gone");
    expect((await approveAs("uidB", "1357", { online: false })).error).toBe("offline");
    expect(tries()).toBe(0);
    patch("uidB", { verifier: null });
    expect((await approveAs("uidB", "4821", { online: true })).error).toBe("noPin");
  });
  it("a right PIN with no working sign-in is no approval: what it approves goes over that sign-in", async () => {
    await anaIsOn();
    fb.state.tokenError = Object.assign(new Error("net"), { code: "auth/network-request-failed" });
    expect(await approveAs("uidB", "4821", { online: true })).toEqual({ error: "network" });
    fb.state.tokenError = Object.assign(new Error("gone"), { code: "auth/user-token-expired" });
    expect(await approveAs("uidB", "4821", { online: true })).toEqual({ error: "signedOut" });
    fb.state.tokenError = null;
    await forget("uidB"); // the vault app made next holds nobody's sign-in
    expect(await approveAs("uidB", "4821", { online: true })).toEqual({ error: "signedOut" });
    expect(tries(), "the PIN was right each time").toBe(0);
  });

  it("the write goes over the approver's connection, opened for it and closed after", async () => {
    await anaIsOn();
    await updateAs("uidB", "bookings", { b1: null });
    expect(fb.state.writes).toEqual([{ app: "mgt-pin-uidB", path: "bookings", patch: { b1: null } }]);
    expect(opened()).toEqual(["goOnline", "update", "goOffline"]);
    expect(fb.state.calls.some((c) => c[0] === "getDatabase" && c[1] === "[DEFAULT]"), "never the main app's").toBe(false);
    await updateAs("uidB", "", { recurring: "v", recurringRev: 8 });
    expect(fb.state.writes[1]).toEqual({ app: "mgt-pin-uidB", path: "(root)", patch: { recurring: "v", recurringRev: 8 } });
  });
  it("a refusal rejects, as the main app's write does, and closes the connection", async () => {
    await anaIsOn();
    const denied = Object.assign(new Error("denied"), { code: "PERMISSION_DENIED" });
    fb.state.setResult = () => Promise.reject(denied);
    await expect(updateAs("uidB", "bookings", { b1: null })).rejects.toBe(denied);
    expect(opened()).toEqual(["goOnline", "update", "goOffline"]);
  });
  it("with no such connection to have it rejects too, so the write's own failure path runs", async () => {
    await anaIsOn();
    await expect(updateAs("uidZ", "bookings", { b1: null })).rejects.toThrow(/no working sign-in/);
    await forget("uidB"); // the vault app made next holds nobody's sign-in
    await expect(updateAs("uidB", "bookings", { b1: null })).rejects.toThrow(/no working sign-in/);
    expect(opened().filter((c) => c !== "goOffline"), "nothing was opened").toEqual([]);
    expect(fb.state.writes).toEqual([]);
  });
  // The approver's line, a standing week's skip date and the delete are three calls
  // in one handler. The server applies one connection's writes in the order it was
  // given them, so this order is what keeps the generator from bringing the week back.
  it("three in a row share one connection, in the order they were asked, closed once after the last", async () => {
    await anaIsOn();
    const all = [
      logAs("uidB", [{ kind: "session", text: "approved" }]),
      updateAs("uidB", "", { recurring: "skip", recurringRev: 8 }),
      updateAs("uidB", "bookings", { b1: null }),
    ];
    expect(await Promise.all(all)).toEqual([true, undefined, undefined]);
    expect(fb.state.writes.map((w) => w.path)).toEqual(["activity/k1", "(root)", "bookings"]);
    expect(fb.state.writes.every((w) => w.app === "mgt-pin-uidB")).toBe(true);
    expect(fb.state.calls.filter((c) => c[0] === "goOffline")).toEqual([["goOffline", "mgt-pin-uidB"]]);
    expect(opened().indexOf("goOffline")).toBe(opened().length - 1);
  });
});

describe("the source", () => {
  const SRC = stripComments(readFileSync(fileURLToPath(new URL("../src/lib/pin-vault.js", import.meta.url)), "utf8")).join("\n");
  it("builds every app from the main app's options and names no config of its own", () => {
    expect(SRC.match(/initializeApp\(auth\.app\.options, /g)).toHaveLength(2);
    expect(SRC.match(/initializeApp\(/g)).toHaveLength(2);
    for (const banned of ["apiKey", "authDomain", "databaseURL", "projectId", "firebaseConfig", "devConfig", "tenants", "VITE_"]) {
      expect(SRC, banned).not.toContain(banned);
    }
  });
  it("the store half imports nothing from Firebase, which is why it is a file of its own", () => {
    const STORE = stripComments(readFileSync(fileURLToPath(new URL("../src/lib/pin-store.js", import.meta.url)), "utf8")).join("\n");
    expect(STORE).not.toMatch(/from\s+["'](firebase\/|\.\.\/firebase|\.\/pin-vault)/);
    expect(SRC, "and the vault hands it on whole").toContain('export * from "./pin-store";');
  });
  // v19.0.0 /code-review: a door that writes the person itself skips the question
  // whether PIN login is still on here, and Add someone's Cancel only means it if
  // the answer still on its way asks.
  it("has one way on to the device, and one way off with everybody", () => {
    const read = (rel) => stripComments(readFileSync(fileURLToPath(new URL("../src/" + rel, import.meta.url)), "utf8")).join("\n");
    const SET = read("components/PinSettings.jsx"), LOCK = read("components/LockScreen.jsx");
    for (const [name, src] of [["PinSettings", SET], ["LockScreen", LOCK]]) {
      expect(src, name).not.toMatch(/withPerson\(|clearPinStorage\(|\bforget\(/);
    }
    expect(SRC.match(/setPinVault\(withPerson\(/g)).toHaveLength(1);
    expect(SET).toContain("enrolWithPassword(e, pw, wanted)");
    const add = SET.slice(SET.indexOf("function AddSomeone("), SET.indexOf("function PinBoxes("));
    expect(add.slice(add.indexOf("function cancel()"), add.indexOf("function onKey")), "Cancel").toContain("asked.current += 1;");
    expect(add, "leaving the form").toContain("useEffect(function () { return function () { asked.current += 1; }; }, []);");
    expect(add, "its answer").toContain("if (!wanted()) { if (r) dropCopy(r.uid); return; }");
    expect(add.match(/if \(!wanted\(\)\) return;/g), "and its error").toHaveLength(1);
  });
  it("never loads a popup resolver (the auth iframe) and never stores a check value by hand", () => {
    expect(SRC).not.toMatch(/popupRedirectResolver|browserPopupRedirectResolver/);
    expect(SRC).not.toMatch(/localStorage\.setItem\([^)]*verifier/);
  });
  // Phase 9: the database a vault app has is used, and only that one. The main
  // app's would sign an entry as whoever it held a moment ago; a database built
  // from a URL of its own could reach a database `firebase.js` did not choose.
  it("opens a database only as a vault app's, and closes each connection it opens", () => {
    expect(SRC.match(/getDatabase\(/g)).toHaveLength(1);
    expect(SRC).toContain("const vdb = getDatabase(a.app);");
    expect(SRC).toContain("goOnline(vdb);");
    expect(SRC).toContain("goOffline(vdb);");
  });
});
