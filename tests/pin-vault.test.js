// tests/pin-vault.test.js — v19.0.0 phase 2: the session vault
// (src/lib/pin-vault.js).
//
// Three parts: the storage shape (pure), the store over localStorage (a Map
// stands in for it), and the named-app operations, with Firebase mocked at its
// edges only (`../src/firebase.js`, `firebase/app`, `firebase/auth`) so each
// call can be read back: which options a vault app is built from, which
// persistence, and which Auth gets which user. A fourth part reads the source
// (comments stripped) for what must never be there: a config of its own.
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const fb = vi.hoisted(() => {
  const state = { apps: [], calls: [], tokenError: null, signOutError: null };
  const mainOptions = { apiKey: "main-key", projectId: "main-project" };
  const mainAuth = { app: { name: "[DEFAULT]", options: mainOptions }, currentUser: null, authStateReady: async () => {} };
  const user = (uid, email) => ({ uid, email, getIdToken: async () => { if (state.tokenError) throw state.tokenError; return "t"; } });
  return { state, mainOptions, mainAuth, user };
});

vi.mock("../src/firebase", () => ({ auth: fb.mainAuth }));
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
vi.mock("firebase/auth", () => ({
  indexedDBLocalPersistence: "IDB",
  inMemoryPersistence: "MEM",
  initializeAuth: (app, deps) => {
    fb.state.calls.push(["initializeAuth", app.name, deps]);
    if (app.auth) { const e = new Error("already"); e.code = "auth/already-initialized"; throw e; }
    app.auth = { app, currentUser: null, authStateReady: async () => {} };
    return app.auth;
  },
  getAuth: (app) => app.auth,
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
  enrolCurrent, enrolWithPassword, switchTo, hasSession, forget, forgetAll,
  personStatus, confirmPassword, passwordError,
  withVerifier, markUnlocked, lockNow, lockAtAppStart, unlockAs,
  withTriesReset, checkAs, unlockChecked, setNewPin, keepSignedIn, removePerson, signOutMain, signInError,
} from "../src/lib/pin-vault.js";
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
  it("an empty vault and PIN login off remove their keys; clearPinStorage removes all three", () => {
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
  it("Add me with nobody signed in refuses", async () => {
    await expect(enrolCurrent()).rejects.toThrow("Nobody is signed in on this device.");
  });
  it("Add someone signs in inside a throwaway in-memory app, copies into theirs, and deletes the throwaway", async () => {
    expect(await enrolWithPassword("b@x.es", "right")).toEqual({ uid: "uidB", email: "b@x.es" });
    const tmp = fb.state.apps[0];
    expect(tmp.name).toMatch(/^mgt-pin-add-/);
    expect(tmp.options).toBe(fb.mainOptions);
    expect(fb.state.calls).toContainEqual(["initializeAuth", tmp.name, { persistence: "MEM" }]);
    expect(fb.state.calls).toContainEqual(["updateCurrentUser", "mgt-pin-uidB", "uidB"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", tmp.name]);
    expect(fb.mainAuth.currentUser, "the main sign-in is untouched").toBeNull();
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
  it("forget signs the vault app out and deletes it; forgetAll carries on past a failure", async () => {
    fb.mainAuth.currentUser = fb.user("uidD", "d@x.es");
    await enrolCurrent();
    expect(await hasSession("uidD")).toBe(true);
    await forget("uidD");
    expect(fb.state.calls).toContainEqual(["signOut", "mgt-pin-uidD"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidD"]);
    expect(await hasSession("uidD"), "a fresh app finds nothing").toBe(false);
    expect(fb.mainAuth.currentUser.uid, "the main sign-in stays").toBe("uidD");
    expect(await forgetAll(["uidD", "uidE"])).toEqual([]);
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
    fb.mainAuth.currentUser = null;
    expect(await keepSignedIn("uidB", "5937")).toEqual({ error: "enrol" });
    expect(pinState().vault).toEqual(v);
  });
  it("Remove forgets the sign-in's copy, then the person; the main sign-in stays", async () => {
    await twoPeople();
    expect(await removePerson("uidB")).toEqual({ ok: true });
    expect(who("uidB")).toBeUndefined();
    expect(fb.state.calls).toContainEqual(["signOut", "mgt-pin-uidB"]);
    expect(fb.state.calls).toContainEqual(["deleteApp", "mgt-pin-uidB"]);
    expect(fb.mainAuth.currentUser.uid).toBe("uidA");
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
    expect(fb.state.calls).toEqual([["signOut", "[DEFAULT]"]]);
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
  it("never loads a popup resolver (the auth iframe) and never touches the database", () => {
    expect(SRC).not.toMatch(/popupRedirectResolver|browserPopupRedirectResolver/);
    expect(SRC).not.toMatch(/firebase\/database|localStorage\.setItem\([^)]*verifier/);
  });
});
