// tests/who-chip.test.js — v19.0.0 phase 8: the who's-on chip, "Ana · Lock", and
// the connection dot's Lock, read from their source (the suite has no DOM tests).
// What they must hold: only on a PIN device, a lock that names who locked it and
// keeps whose session it was, a label that is the visible words, and Log out
// turned into Lock rather than shown beside it.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { sanitizeLockState } from "../src/lib/pin-store.js";
import { lockReasonText } from "../src/lib/session-lock.js";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const APP = appCode();
const CHIP = read("components/WhoChip.jsx");
const DOT = read("components/ConnectionStatus.jsx");

describe("the chip is a PIN device's, and locks with a name", () => {
  it("is drawn only on a PIN device, and the dot's Lock only there", () => {
    expect(APP).toContain("const whoChip=pinOn?<WhoChip name={whoName} onLock={lockApp} />:null;");
    expect(APP).toContain("onLock={pinOn?lockApp:null}");
  });
  it("names the person as the app does, and locks with that name as the reason", () => {
    expect(APP).toContain('const whoName=pinOn?personName((auth.currentUser&&auth.currentUser.email)||"",roles):"";');
    // v19.0.0 phase 9: and the sign-in log says who locked it.
    expect(APP).toContain('function lockApp(){lockNow({reason:"manual",by:whoName});logSession("lock",{reason:{reason:"manual"}});}');
  });
  it("sits beside the dot in both of the dot's places", () => {
    expect(APP).toContain("{whoChip}{connStatus}");
    expect(APP).toContain("{isMobile?null:whoChip}{isMobile?null:connStatus}");
  });
  it("the lock keeps the reason and whose session it was, so the lock screen says who and offline only they unlock", () => {
    const l = sanitizeLockState({ locked: true, reason: { reason: "manual", by: "Ana" }, uid: "u1", since: 5 });
    expect(l).toEqual({ locked: true, reason: { reason: "manual", by: "Ana" }, uid: "u1", since: 5 });
    expect(lockReasonText(l.reason)).toBe("Locked by Ana");
    // `lockNow` carries the session over rather than writing its own.
    expect(read("lib/pin-store.js")).toContain("setLockState({ locked: true, reason: reason || null, uid: l.uid, since: l.since });");
  });
});

describe("the chip's words", () => {
  it("its label is the visible words exactly, never a paraphrase", () => {
    expect(CHIP).toContain('aria-label={name ? name + " · Lock" : "Lock"}');
    expect(CHIP).toContain("<span>Lock</span>");
  });
  it("cuts a long name, so the header keeps its line on the tablet", () => {
    expect(CHIP).toContain("const CHIP_NAME_MAX = 72;");
    expect(CHIP).toMatch(/maxWidth: CHIP_NAME_MAX, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap"/);
  });
  it("draws no padlock, which is a booking's locked-to-its-tables mark", () => {
    expect(CHIP).not.toContain("LockIcon");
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
