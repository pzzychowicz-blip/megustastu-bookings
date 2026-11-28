// tests/pin-self.test.js — v19.0.0 phase 6: a person's own place on a PIN
// device, as the lock screen says and decides it (src/lib/pin-self.js): the
// email view's purpose, whether an email sign-in goes straight in, the new PIN
// typed twice, the pad's words in each mode, and the sentences for a step that
// could not keep, change or remove somebody. Plus the reason it is a file of
// its own, read in the build: the lock screen's other module ships at boot, and
// this one must not.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import {
  emailCopy, emailNext, newPinNext, PINS_DIFFER, padCopy, removeCopy, keepErrorText,
} from "../src/lib/pin-self.js";
import { CLEAR_AFTER } from "../src/lib/pin.js";

const V = { alg: "PBKDF2-SHA256", rounds: 100000, salt: "s", hash: "h" };
const ana = { uid: "uidA", email: "ana.lopez@x.es", name: "", verifier: V, fails: 0, pausedUntil: 0 };

describe("a person's own place on the device", () => {
  it("the email view says what it is for", () => {
    expect(emailCopy("add").title).toBe("Add me to this device");
    expect(emailCopy("forgot").title).toBe("Forgot your PIN?");
    expect(emailCopy("signin").title).toBe("Sign in with email");
    expect(emailCopy(undefined), "anything else is the plain sign-in").toEqual(emailCopy("signin"));
  });
  it("after an email sign-in, only somebody on the device with a PIN goes straight in", () => {
    expect(emailNext(ana, "signin")).toBeNull();
    expect(emailNext(ana, "forgot"), "a forgotten PIN is replaced").toEqual({ first: false, set: false });
    expect(emailNext(ana, "add"), "Add me again replaces it too").toEqual({ first: false, set: false });
    expect(emailNext(null, "signin"), "not on the device").toEqual({ first: true, set: true });
    expect(emailNext(null, "add")).toEqual({ first: true, set: true });
    expect(emailNext({ ...ana, verifier: null }, "signin"), "on it, no PIN yet").toEqual({ first: false, set: true });
    expect(emailNext({ ...ana, verifier: null, fails: CLEAR_AFTER }, "signin"), "cleared: they had one").toEqual({ first: false, set: false });
  });
  it("a new PIN is typed twice: an easy one is refused first, two that differ start again", () => {
    expect(newPinNext("new", "", "1234").retry).toMatch(/1234|run/);
    expect(newPinNext("new", "", "5937")).toEqual({ again: "5937" });
    expect(newPinNext("again", "5937", "5937")).toEqual({ save: "5937" });
    expect(newPinNext("again", "5937", "5938")).toEqual({ retry: PINS_DIFFER });
  });
  it("the pad says what it is for in each mode", () => {
    expect(padCopy({ mode: "unlock" }, "Locked after 10 minutes")).toEqual({ top: "Locked after 10 minutes", line: "Type your PIN" });
    expect(padCopy({ mode: "check", then: "change" }, "x")).toEqual({ top: "Change your PIN", line: "Type your current PIN" });
    expect(padCopy({ mode: "check", then: "remove" }, "x").top).toBe("Remove yourself from this device");
    expect(padCopy({ mode: "new", step: "new", set: true }, "x")).toEqual({ top: "Set a PIN for next time", line: "Type your new PIN" });
    expect(padCopy({ mode: "new", step: "again" }, "x")).toEqual({ top: "Choose a new PIN", line: "Type the same PIN again" });
  });
  it("Remove me's last step names the person and says the account stays", () => {
    const c = removeCopy("Ana");
    expect(c.title).toBe("Remove Ana from this device?");
    expect(c.line).toMatch(/^Your account is not changed\./);
  });
  it("a step that could not keep, change or remove somebody says which", () => {
    expect(keepErrorText({ error: "gone" }, "Ana")).toBe("Ana is no longer on this device.");
    expect(keepErrorText({ error: "changed" }, "Ana")).toMatch(/^Somebody else signed in/);
    expect(keepErrorText({ error: "enrol" }, "Ana")).toBe("Couldn't keep your sign-in on this device. Please try again.");
    expect(keepErrorText({ error: "forget" }, "Ana")).toBe("Couldn't take Ana's sign-in off this device. Please try again.");
    for (const junk of [null, {}, { error: "?" }]) expect(keepErrorText(junk, "Ana")).toBe("Couldn't save that. Please try again.");
  });
});

describe("only the lazy screens load it", () => {
  // Without a build, the source: nothing that runs at boot names the module.
  // Comments stripped, since lock-screen.js's own header could mention it.
  const read = (path) => stripComments(readFileSync(fileURLToPath(new URL("../" + path, import.meta.url)), "utf8")).join("\n");
  it("no boot module imports it", () => {
    for (const path of ["src/main.jsx", "src/hooks/usePinLock.js", "src/hooks/usePinRoster.js", "src/hooks/useRoles.js", "src/lib/lock-screen.js", "src/lib/pin-store.js", "src/lib/pin-roster.js"]) {
      expect(read(path), path).not.toContain("pin-self");
    }
  });
  // Skipped without a build, and visibly so (the csp.test.js convention). The
  // startup bundle is what dist/index.html loads: the entry and its
  // modulepreloads. A sentence of this module in any of those means it ships at
  // boot, which is what moving it out of lock-screen.js was for.
  const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
  const html = existsSync(DIST + "index.html") ? readFileSync(DIST + "index.html", "utf8") : null;
  const boot = html ? [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]) : [];
  it.runIf(boot.length > 0)("none of its sentences is in the startup bundle, and they are in a lazy chunk", () => {
    const words = ["Add me to this device", "Remove yourself from this device", "The two PINs are not the same. Type"];
    for (const f of boot) {
      const js = readFileSync(DIST + f, "utf8");
      for (const w of words) expect(js.includes(w), f + ": " + w).toBe(false);
    }
    const all = readdirSync(DIST + "assets").filter((f) => f.endsWith(".js")).map((f) => readFileSync(DIST + "assets/" + f, "utf8"));
    for (const w of words) expect(all.some((js) => js.includes(w)), w).toBe(true);
  });
});
