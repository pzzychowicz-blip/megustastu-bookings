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
  "stillOn", "signedIn", "notNow", "unlockIfTheirs", "unlockedByEmail",
].map((n) => liftFunction(SRC, n));
const compile = compiler({ pin, "lock-screen": lockScreen, "session-log": sessionLog, "pin-self": pinSelf, "pin-status": pinStatus, "arm-guard": armGuard });
const flush = () => new Promise((r) => setTimeout(r, 0));
const VERIFIER = { alg: "PBKDF2-SHA256", rounds: 100000, salt: "AAAAAAAAAAAAAAAAAAAAAA==", hash: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=" };
const person = (uid, name) => ({ uid, email: uid + "@x.es", name, verifier: VERIFIER });

// The screen on `o.view`. `o.keep`: what `keepSignedIn` answers; `o.main`: who the
// main app holds (whoever is asked about, when a scenario does not say).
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
    mainIs: (uid) => (o.main === undefined ? true : o.main === uid),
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

// Two tabs of the app on one device share the main sign-in: unlocked for the first
// person while it holds the second's, the app writes as the second.
describe("an email sign-in the main app no longer holds", () => {
  const SIGNIN = { kind: "email", purpose: "signin" };
  const NEW = (uid, first) => ({ kind: "pad", uid, mode: "new", step: "new", after: "signin", first, set: first, email: uid + "@x.es" });
  const CHANGED = "Somebody else signed in on this device meanwhile. Please sign in again.";
  it("does not unlock, and says why: straight in, Not now, and Not now for somebody new", async () => {
    const straight = screen({ view: SIGNIN, keep: { error: "changed" }, main: "ana" });
    straight.fn.signedIn(SIGNIN, { uid: "ben", email: "ben@x.es" });
    await flush();
    expect([straight.log, straight.msg]).toEqual([["keep ben"], CHANGED]);
    const later = screen({ view: NEW("ben", false), keep: { error: "changed" }, main: "ana" });
    later.fn.notNow(later.env.viewRef.current);
    await flush();
    expect([later.log, later.msg]).toEqual([["keep ben"], CHANGED]);
    const first = screen({ view: NEW("new", true), main: "ana" });
    first.fn.notNow(first.env.viewRef.current);
    await flush();
    expect([first.log, first.msg], "nothing is kept for them, so nothing else would have asked").toEqual([[], CHANGED]);
  });
  it("nor when nobody is signed in any more, whatever the copy answered", async () => {
    for (const keep of [{ error: "enrol" }, { ok: true }]) {
      const h = screen({ view: SIGNIN, keep, main: null });
      h.fn.signedIn(SIGNIN, { uid: "ben", email: "ben@x.es" });
      await flush();
      expect([h.log, h.msg]).toEqual([["keep ben"], CHANGED]);
    }
  });
  it("a copy that could not be kept is no reason to leave its owner out", async () => {
    const h = screen({ view: SIGNIN, keep: { error: "enrol" }, main: "ben" });
    h.fn.signedIn(SIGNIN, { uid: "ben", email: "ben@x.es" });
    await flush();
    expect(h.log).toEqual(["keep ben", "unlock ben", "log ben: signed in with email"]);
  });
  it("PIN login turned off meanwhile has no lock to open", async () => {
    const h = screen({ view: SIGNIN, keep: { error: "off" }, main: "ben" });
    h.fn.signedIn(SIGNIN, { uid: "ben", email: "ben@x.es" });
    await flush();
    expect([h.log, h.msg]).toEqual([["keep ben"], "PIN login was turned off on this device."]);
  });
});

describe("a PIN chosen after an email sign-in", () => {
  const AGAIN = (uid, first) => ({ kind: "pad", uid, mode: "new", step: "again", after: "signin", first, set: first, email: uid + "@x.es" });
  function typed(h) {
    h.env.fresh.current = "5937";
    for (const d of "5937") h.fn.press(d);
  }
  it("is saved, logged and unlocks", async () => {
    const h = screen({ view: AGAIN("new", true) });
    typed(h);
    await flush();
    expect(h.log).toEqual([
      "keep new with a PIN",
      "log new: joined PIN login, set their PIN",
      "unlock new",
      "log new: signed in with email",
    ]);
    const ben = screen({ view: AGAIN("ben", false) });
    typed(ben);
    await flush();
    expect(ben.log.slice(0, 2), "somebody on the device already, with a PIN").toEqual(["keep ben with a PIN", "log ben: changed their PIN"]);
  });
  it("Back while it saves: the save is logged all the same, and nobody is unlocked", async () => {
    const h = screen({ view: AGAIN("new", true) });
    typed(h);
    h.fn.back();
    await flush();
    expect(h.log).toEqual(["keep new with a PIN", "view names", "log new: joined PIN login, set their PIN"]);
  });
  it("not saved is neither logged nor an unlock, and says why", async () => {
    const h = screen({ view: AGAIN("ben", false), keep: { error: "gone" } });
    typed(h);
    await flush();
    expect([h.log, h.msg]).toEqual([["keep ben with a PIN"], "Ben is no longer on this device."]);
  });
  it("saved for somebody the main app no longer holds: logged, and not unlocked", async () => {
    const h = screen({ view: AGAIN("new", true), main: "ana" });
    typed(h);
    await flush();
    expect(h.log).toEqual(["keep new with a PIN", "log new: joined PIN login, set their PIN"]);
    expect(h.msg).toBe("Somebody else signed in on this device meanwhile. Please sign in again.");
  });
});

// Somebody taken off the device under the pad: by Settings in another tab, or because
// People lists them no more.
describe("a pad whose person has gone from the device", () => {
  const PAD = (mode, o) => ({ kind: "pad", uid: "ben", mode, ...o });
  const CHANGE = PAD("new", { step: "new", after: "change" });
  const SIGNIN = PAD("new", { step: "new", after: "signin", first: false, set: false, email: "ben@x.es" });
  it("takes no digit, in any mode", () => {
    for (const v of [PAD("unlock"), PAD("check", { then: "change" }), CHANGE, { ...CHANGE, step: "again" }]) {
      setPinVault({ people: { ana: person("ana", "Ana"), ben: person("ben", "Ben") } });
      expect(screen({ view: v }).fn.takesDigits(v), v.mode + " while they are on it").toBe(true);
      setPinVault({ people: { ana: person("ana", "Ana") } });
      const h = screen({ view: v });
      for (const d of "5937") h.fn.press(d);
      expect([h.fn.takesDigits(v), h.env.typed.current], v.mode + " once they have gone").toEqual([false, ""]);
    }
  });
  it("but for a new PIN after an email sign-in, which somebody new to the device types too", () => {
    setPinVault({ people: { ana: person("ana", "Ana") } });
    expect(screen({ view: SIGNIN }).fn.takesDigits(SIGNIN)).toBe(true);
  });
  it("and what is drawn asks the same question", () => {
    expect(SRC).toContain('const kind = needsThemHere(view) && !person ? "names" : view.kind;');
    expect(SRC.match(/needsThemHere\(/g), "the drawing and the digits").toHaveLength(2);
  });
});

// v19.3.0: the sentence after a restart (lib/leave.js) goes with the screen that said it.
describe("the restart sentence", () => {
  it("is not said again at the next lock", () => {
    const code = stripComments(readFileSync(new URL("../src/components/LockScreen.jsx", import.meta.url), "utf8")).join("\n");
    expect(code).toContain("useState(afreshText)");
    expect(code).toContain("return function () { here.current = false; afreshSaid(); }; }, []);");
  });
});
