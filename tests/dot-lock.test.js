// tests/dot-lock.test.js — v19.0.0: Lock in the connection dot's popover, and who it
// says is signed in, read from their source (the suite has no DOM tests). What they
// must hold: only on a PIN device, a lock that names who locked it and keeps whose
// session it was, Log out turned into Lock rather than shown beside it, and no
// second Lock in the header (phase 8's chip, removed: Patryk, 2026-11-29).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { sanitizeLockState } from "../src/lib/pin-store.js";
import { lockReasonText } from "../src/lib/session-lock.js";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const APP = appCode();
const DOT = read("components/ConnectionStatus.jsx");

describe("the lock is a PIN device's, and carries a name", () => {
  it("the dot's Lock is only there, and it is the only one", () => {
    expect(APP).toContain("onLock={pinOn?lockApp:null}");
    expect(APP).not.toContain("WhoChip");
    expect((APP.match(/lockApp/g) || []).length, "its definition and the dot").toBe(2);
  });
  it("names the person as the app does, and locks with that name as the reason", () => {
    expect(APP).toContain('const whoName=pinOn?personName((auth.currentUser&&auth.currentUser.email)||"",roles):"";');
    // v19.0.0 phase 9: and the sign-in log says who locked it.
    expect(APP).toContain('function lockApp(){lockNow({reason:"manual",by:whoName});logSession("lock",{reason:{reason:"manual"}});}');
  });
  it("the lock keeps the reason and whose session it was, so the lock screen says who and offline only they unlock", () => {
    const l = sanitizeLockState({ locked: true, reason: { reason: "manual", by: "Ana" }, uid: "u1", since: 5 });
    expect(l).toEqual({ locked: true, reason: { reason: "manual", by: "Ana" }, uid: "u1", since: 5 });
    expect(lockReasonText(l.reason)).toBe("Locked by Ana");
    // `lockNow` carries the session over rather than writing its own.
    expect(read("lib/pin-store.js")).toContain("setLockState({ locked: true, reason: reason || null, uid: l.uid, since: l.since });");
  });
});

describe("the dot's Log out becomes Lock on a PIN device", () => {
  it("Lock takes Log out's place, not a place beside it", () => {
    expect(DOT).toMatch(/\{onLock \? \(\s*<button[\s\S]*?>\s*Lock\s*<\/button>\s*\) : onLogout \? \(/);
  });
  it("closes the popover, then locks", () => {
    expect(DOT).toContain("onClick={function () { setOpen(false); onLock(); }}");
  });
});

describe("the popover says who is signed in", () => {
  it("by name on a PIN device, with the email under it, and the email alone elsewhere", () => {
    expect(APP).toContain("userName={whoName}");
    expect(DOT).toMatch(/\{userName \? \(\s*<div[\s\S]*?>\s*\{userName\}\s*<\/div>\s*\) : null\}/);
    expect(DOT).toContain('{userEmail || "—"}');
  });
});
