// tests/lock-screen.test.js — v19.0.0 phase 4: what the lock screen decides
// (src/lib/lock-screen.js): whether the app is covered, who can unlock now,
// and what it says.
import { describe, it, expect } from "vitest";
import {
  coverOf, withHold, shortName, unlockOption, optionText, unlockErrorText, draftNoteOf, draftWarning,
} from "../src/lib/lock-screen.js";
import { CLEAR_AFTER } from "../src/lib/pin.js";

const NBSP = " ";
const V = { alg: "PBKDF2-SHA256", rounds: 100000, salt: "s", hash: "h" };
const ana = { uid: "uidA", email: "ana.lopez@x.es", name: "", verifier: V, fails: 0, pausedUntil: 0 };
const state = (lock, people) => ({
  device: { id: "dev123", name: "Bar", since: 1 },
  vault: { people: people === undefined ? { uidA: ana } : people },
  lock: lock,
});
const UNLOCKED_A = { locked: false, reason: null, uid: "uidA", since: 5 };

describe("is the app covered?", () => {
  it("PIN login off, or on with nobody on the device: never covered", () => {
    expect(coverOf({ device: null, vault: { people: { uidA: ana } }, lock: UNLOCKED_A }, { uid: "uidA" }, false)).toEqual({ pinOn: false, covered: false, screen: false });
    expect(coverOf(state(UNLOCKED_A, {}), null, false).pinOn).toBe(false);
  });
  it("on, unlocked, and the person signed in is the one who unlocked: open", () => {
    expect(coverOf(state(UNLOCKED_A), { uid: "uidA" }, false)).toEqual({ pinOn: true, covered: false, screen: false });
  });
  it("locked, nobody signed in, somebody else signed in, or no uid: covered, with the names", () => {
    const locked = { ...UNLOCKED_A, locked: true };
    for (const [lock, user, why] of [
      [locked, { uid: "uidA" }, "locked"],
      [UNLOCKED_A, null, "signed out"],
      [UNLOCKED_A, { uid: "uidB" }, "a sign-in that is not the unlocked person's"],
      [{ ...UNLOCKED_A, uid: null }, { uid: "uidA" }, "an unlock with no uid"],
    ]) {
      expect(coverOf(state(lock), user, false), why).toEqual({ pinOn: true, covered: true, screen: true });
    }
  });
  it("a device whose only PIN was cleared stays covered: fifteen wrong guesses must not open it", () => {
    const cleared = { ...ana, verifier: null, fails: CLEAR_AFTER };
    expect(coverOf(state({ ...UNLOCKED_A, locked: true }, { uidA: cleared }), { uid: "uidA" }, false).covered).toBe(true);
  });
  it("while the sign-in is still being read: covered, blank when it was unlocked, names when locked", () => {
    expect(coverOf(state(UNLOCKED_A), null, true)).toEqual({ pinOn: true, covered: true, screen: false });
    expect(coverOf(state({ ...UNLOCKED_A, locked: true }), null, true)).toEqual({ pinOn: true, covered: true, screen: true });
  });
  // v19.0.0 follow-up: an unlocked device covered while it reconnects (lock-hold.js).
  it("the hold covers an unlocked device, blank, and is told apart from a lock", () => {
    const open = coverOf(state(UNLOCKED_A), { uid: "uidA" }, false);
    expect(withHold(open, true)).toEqual({ pinOn: true, covered: true, screen: false, held: true });
    expect(withHold(open, false)).toEqual({ pinOn: true, covered: false, screen: false, held: false });
    const shut = coverOf(state({ ...UNLOCKED_A, locked: true }), { uid: "uidA" }, false);
    expect(withHold(shut, true), "a lock is a lock").toEqual({ pinOn: true, covered: true, screen: true, held: false });
    const booting = coverOf(state(UNLOCKED_A), null, true);
    expect(withHold(booting, true)).toEqual({ pinOn: true, covered: true, screen: false, held: false });
    const off = coverOf({ device: null, vault: { people: {} }, lock: UNLOCKED_A }, { uid: "uidA" }, false);
    expect(withHold(off, true), "no PIN login, no cover").toEqual({ pinOn: false, covered: false, screen: false, held: false });
  });
});

describe("who can unlock now", () => {
  const ctx = { now: 1000, online: true, sessionUid: "uidA" };
  it("a person with a PIN and no pause can", () => {
    expect(unlockOption(ana, ctx)).toEqual({ ok: true });
  });
  it("no PIN, a PIN cleared after the 15th wrong try, a pause: in that order", () => {
    expect(unlockOption({ ...ana, verifier: null }, ctx)).toEqual({ ok: false, why: "noPin" });
    expect(unlockOption({ ...ana, verifier: null, fails: CLEAR_AFTER, pausedUntil: 9e12 }, ctx)).toEqual({ ok: false, why: "cleared" });
    expect(unlockOption({ ...ana, fails: 5, pausedUntil: 31000 }, ctx)).toEqual({ ok: false, why: "paused", left: 30000 });
  });
  it("offline only the last person can; online anybody", () => {
    const ben = { ...ana, uid: "uidB" };
    expect(unlockOption(ben, { ...ctx, online: false })).toEqual({ ok: false, why: "offline" });
    expect(unlockOption(ana, { ...ctx, online: false })).toEqual({ ok: true });
    expect(unlockOption(ben, ctx)).toEqual({ ok: true });
  });
  it("says why under the name", () => {
    expect(optionText({ why: "noPin" })).toBe("No PIN yet");
    expect(optionText({ why: "cleared" })).toBe("PIN cleared. Sign in with email");
    expect(optionText({ why: "paused", left: 61000 })).toBe("Paused for 2" + NBSP + "minutes");
    expect(optionText({ why: "offline" })).toBe("Offline");
    expect(optionText({ ok: true })).toBe("");
  });
});

describe("names", () => {
  it("the stored name, else the email's first part", () => {
    expect(shortName(ana)).toBe("ana.lopez");
    expect(shortName({ ...ana, name: "Ana" })).toBe("Ana");
    expect(shortName({ ...ana, email: "noat" })).toBe("noat");
    expect(shortName(null)).toBe("");
  });
});

describe("what the pad says when it did not unlock", () => {
  it("every answer of unlockAs has its sentence", () => {
    expect(unlockErrorText({ error: "wrong", result: { fails: 1, pausedUntil: 0, cleared: false } }, "Ben", "Ana")).toBe("Wrong PIN. 4" + NBSP + "tries left before a pause.");
    expect(unlockErrorText({ error: "paused", left: 30000 }, "Ben", "Ana")).toBe("Paused for 30" + NBSP + "seconds after too many wrong tries.");
    expect(unlockErrorText({ error: "noPin" }, "Ben", "Ana")).toBe("No PIN is set for Ben on this device.");
    expect(unlockErrorText({ error: "offline" }, "Ben", "Ana")).toBe("Offline: only Ana can unlock right now.");
    expect(unlockErrorText({ error: "offline" }, "Ben", "")).toBe("Offline: nobody can unlock right now.");
    expect(unlockErrorText({ error: "network" }, "Ben", "Ana")).toBe("No connection, so this device can't switch to Ben. Try again online.");
    expect(unlockErrorText({ error: "signedOut" }, "Ben", "Ana")).toBe("This device no longer holds Ben's sign-in. Sign in with email.");
    expect(unlockErrorText({ error: "gone" }, "Ben", "Ana")).toBe("Ben is no longer on this device.");
    expect(unlockErrorText({ error: "???" }, "Ben", "Ana")).toBe("Couldn't unlock. Please try again.");
  });
});

describe("the unsaved draft", () => {
  it("nothing unsaved is no note", () => {
    expect(draftNoteOf({})).toBeNull();
    expect(draftNoteOf(null)).toBeNull();
  });
  it("names the booking by its time only, never the guest, and an edit as changes", () => {
    expect(draftNoteOf({ form: true, formTime: "20:00" })).toEqual({ what: "an unsaved booking for 20:00", n: 1 });
    expect(draftNoteOf({ form: true, formTime: "20:00", editing: true })).toEqual({ what: "unsaved changes to a booking for 20:00", n: 1 });
    expect(draftNoteOf({ form: true, formTime: "" })).toEqual({ what: "an unsaved booking", n: 1 });
    expect(draftNoteOf({ form: true, formTime: "soon" }).what, "an unreadable time is left out").toBe("an unsaved booking");
  });
  it("each drafting surface has its words, the booking form first, and counts them all", () => {
    const all = { form: true, formTime: "13:30", walkin: true, manual: true, reminder: true, block: true, special: true, settings: true };
    expect(draftNoteOf(all)).toEqual({ what: "an unsaved booking for 13:30", n: 7 });
    expect(draftNoteOf({ walkin: true }).what).toBe("an unsaved walk-in");
    expect(draftNoteOf({ manual: true }).what).toBe("unsaved table choices");
    expect(draftNoteOf({ reminder: true }).what).toBe("an unsaved reminder");
    expect(draftNoteOf({ block: true }).what).toBe("an unsaved table block");
    expect(draftNoteOf({ special: true }).what).toBe("an unsaved special day");
    expect(draftNoteOf({ settings: true }).what).toBe("unsaved changes in Settings");
  });
  it("the warning before somebody else unlocks over it", () => {
    expect(draftWarning({ what: "an unsaved booking for 20:00", n: 1 }, "Ana", "Ben")).toBe("Ana has an unsaved booking for 20:00. Unlocking as Ben discards it.");
    expect(draftWarning({ what: "an unsaved walk-in", n: 2 }, "Ana", "Ben")).toBe("Ana has an unsaved walk-in and 1" + NBSP + "other unsaved change. Unlocking as Ben discards them.");
    expect(draftWarning({ what: "an unsaved walk-in", n: 3 }, "Ana", null)).toBe("Ana has an unsaved walk-in and 2" + NBSP + "other unsaved changes. Signing in as somebody else discards them.");
  });
});
