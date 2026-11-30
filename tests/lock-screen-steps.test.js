// tests/lock-screen-steps.test.js — v19.0.0 /code-review: what the lock screen does
// with an ANSWER that comes while, or after, the person has moved on. An email
// sign-in takes as long as the network does and a PIN's check value a noticeable
// moment, and everything on the screen stays alive meanwhile: Back, Escape, another
// tab of the app, Settings taking somebody off the device.
//
// The screen's own functions, lifted from its source and run with no DOM
// (tests/lift.js), over the real store, the real decisions (`lib/pin-self.js`) and a
// vault that answers what each scenario says. `h.log` is what they did, in order.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { liftFunction, compiler } from "./lift.js";
import * as pin from "../src/lib/pin.js";
import * as lockScreen from "../src/lib/lock-screen.js";
import * as sessionLog from "../src/lib/session-log.js";
import * as pinSelf from "../src/lib/pin-self.js";
import * as pinStatus from "../src/lib/pin-status.js";
import * as armGuard from "../src/lib/arm-guard.js";
import { pinState, setPinDevice, setPinVault, setLockState, resetPinStore } from "../src/lib/pin-store.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const SRC = read("components/LockScreen.jsx");
const LIFTED = [
  "go", "nameOf", "back", "takesDigits", "run", "fail", "full", "press", "erase",
  "stillOn", "signedIn", "notNow", "unlockedByEmail",
].map((n) => liftFunction(SRC, n));
const compile = compiler({ pin, "lock-screen": lockScreen, "session-log": sessionLog, "pin-self": pinSelf, "pin-status": pinStatus, "arm-guard": armGuard });
const flush = () => new Promise((r) => setTimeout(r, 0));
const VERIFIER = { alg: "PBKDF2-SHA256", rounds: 100000, salt: "AAAAAAAAAAAAAAAAAAAAAA==", hash: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" };
const person = (uid, name) => ({ uid, email: uid + "@x.es", name, verifier: VERIFIER });

// The screen on `o.view`. `o.keep`: what `keepSignedIn` answers.
function screen(o) {
  const h = { log: [], msg: "" };
  h.env = {
    viewRef: { current: o.view }, typed: { current: "" }, fresh: { current: "" }, busyRef: { current: false }, here: { current: true },
    state: pinState(), online: true, lastUid: "ana", owner: "Ana",
    setDigits: () => {}, setHeard: () => {}, setNote: () => {}, setNow: () => {}, setBusy: () => {}, setShakeKey: () => {},
    setMsg: (v) => { h.msg = v; },
    setView: (v) => { h.log.push("view " + v.kind + (v.mode ? " " + v.mode : "")); },
    pinState, tookOverFrom: () => "",
    unlockAs: () => Promise.resolve({ ok: true }),
    checkAs: () => Promise.resolve({ ok: true }),
    unlockChecked: () => Promise.resolve({ ok: true }),
    setNewPin: () => Promise.resolve({ ok: true }),
    keepSignedIn: (uid, p) => { h.log.push("keep " + uid + (p ? " with a PIN" : "")); return Promise.resolve(o.keep || { ok: true }); },
    markUnlocked: (uid) => h.log.push("unlock " + uid),
    logAs: (uid, es) => h.log.push("log " + uid + ": " + es.filter(Boolean).map((e) => e.text.replace(" · Bar", "")).join(", ")),
  };
  h.fn = compile(SRC, LIFTED, h.env);
  return h;
}

beforeEach(() => {
  store.clear();
  resetPinStore();
  setPinDevice({ id: "dev12345", name: "Bar", since: 1 });
  setPinVault({ people: { ana: person("ana", "Ana"), ben: person("ben", "Ben") } });
  setLockState({ locked: true, reason: null, uid: "ana", since: 5 });
});

describe("an email sign-in that answers after the person has moved on", () => {
  const EMAIL = { kind: "email", purpose: "signin" };
  it("is wanted while its view is on screen, over a locked device", () => {
    expect(screen({ view: EMAIL }).fn.stillOn(EMAIL)).toBe(true);
  });
  it("Back calls it off, and Escape, which is the same function", () => {
    const h = screen({ view: EMAIL });
    h.fn.back();
    expect(h.log).toEqual(["view names"]);
    expect(h.fn.stillOn(EMAIL)).toBe(false);
  });
  it("so does the device unlocking another way, or this screen going", () => {
    const h = screen({ view: EMAIL });
    setLockState({ locked: false, uid: "ana", since: 9 });
    expect(h.fn.stillOn(EMAIL)).toBe(false);
    setLockState({ locked: true, uid: "ana", since: 9 });
    h.env.here.current = false;
    expect(h.fn.stillOn(EMAIL)).toBe(false);
  });
  it("and an answer that got through all the same changes nothing: no unlock, no jump to a new PIN", async () => {
    for (const u of [{ uid: "ben", email: "ben@x.es" }, { uid: "new", email: "new@x.es" }]) {
      const h = screen({ view: EMAIL });
      h.fn.back();
      h.fn.signedIn(EMAIL, u);
      await flush();
      expect(h.log, u.uid).toEqual(["view names"]);
    }
  });
  it("wanted, it unlocks whoever has a PIN here, and asks anybody else for one", async () => {
    const known = screen({ view: EMAIL });
    known.fn.signedIn(EMAIL, { uid: "ben", email: "ben@x.es" });
    await flush();
    expect(known.log).toEqual(["keep ben", "unlock ben", "log ben: signed in with email"]);
    const first = screen({ view: EMAIL });
    first.fn.signedIn(EMAIL, { uid: "new", email: "new@x.es" });
    await flush();
    expect(first.log).toEqual(["view pad new"]);
  });
  it("the form signs in apart, and asks before the main app is switched", () => {
    expect(SRC).toContain("signIn={function (email, password) { return signInMain(email, password, function () { return stillOn(view); }); }}");
    const FORM = read("components/LoginForm.jsx");
    expect(FORM).toContain("(signIn || signInHere)(email, password)");
    expect(FORM, "a sign-in called off is neither a success nor an error").toContain("if (onSignedIn && user) onSignedIn(user);");
    expect(FORM.match(/signInWithEmailAndPassword\(/g), "only the login screen's own").toHaveLength(1);
  });
});
