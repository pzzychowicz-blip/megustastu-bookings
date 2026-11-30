// tests/pin.test.js — v19.0.0 phase 1: the PIN's rules, its check value and
// the wrong-try schedule (src/lib/pin.js).
import { describe, it, expect, vi } from "vitest";
import { pbkdf2Sync } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  PIN_LENGTH, isEasyPin, pinRefusal,
  PAUSE_AFTER, CLEAR_AFTER, FIRST_PAUSE_MS, MAX_PAUSE_MS, pauseMs, afterWrongPin, pauseLeft,
  waitText, wrongPinText, pausedText,
  PIN_ROUNDS, isVerifier, makeVerifier, checkPin, needsRehash, pinSupported,
} from "../src/lib/pin.js";

const NB = " ";
const all = Array.from({ length: 10000 }, (_, i) => String(i).padStart(4, "0"));

describe("which PINs are allowed", () => {
  it("four digits, nothing else", () => {
    expect(PIN_LENGTH).toBe(4);
    for (const junk of [undefined, null, 4821, "", "482", "48210", "48a1", " 4821", "4821 ", "４８２１", "-482"]) {
      expect(pinRefusal(junk), JSON.stringify(junk)).toBe("A PIN is 4 digits.");
    }
  });
  it("refuses exactly the 24 easy ones: one digit four times, and straight runs up or down", () => {
    const easy = all.filter(isEasyPin);
    expect(easy).toHaveLength(24);
    expect(easy).toEqual(expect.arrayContaining(["0000", "5555", "9999", "0123", "1234", "6789", "9876", "4321", "3210"]));
    for (const p of easy) expect(pinRefusal(p), p).toMatch(/too easy/);
  });
  it("lets the rest through, wrapped runs and near-runs included", () => {
    for (const p of ["7890", "8901", "0987", "1357", "4821", "1233", "1212", "2580"]) {
      expect(pinRefusal(p), p).toBeNull();
    }
    expect(all.filter((p) => pinRefusal(p) === null)).toHaveLength(10000 - 24);
  });
});

describe("wrong tries", () => {
  it("pauses from the 5th, doubling every try, capped at 15 minutes", () => {
    expect(PAUSE_AFTER).toBe(5);
    expect(FIRST_PAUSE_MS).toBe(30000);
    expect(MAX_PAUSE_MS).toBe(900000);
    const s = (n) => pauseMs(n) / 1000;
    expect([0, 1, 2, 3, 4].map(s)).toEqual([0, 0, 0, 0, 0]);
    expect([5, 6, 7, 8, 9].map(s)).toEqual([30, 60, 120, 240, 480]);
    expect([10, 11, 12, 13, 14].map(s)).toEqual([900, 900, 900, 900, 900]);
    expect(s(1e6), "a junk count cannot make Infinity").toBe(900);
  });
  it("a count read back from storage that is not a count is none", () => {
    for (const junk of [undefined, null, -3, 2.5, "7", NaN, {}]) expect(pauseMs(junk), String(junk)).toBe(0);
    expect(afterWrongPin("junk", 0).fails).toBe(1);
  });
  it("the 15th wrong try in a row clears the PIN, after 90.5 minutes of pauses", () => {
    expect(CLEAR_AFTER).toBe(15);
    let fails = 0, now = 0, paused = 0, r;
    for (let i = 1; i <= 15; i++) {
      r = afterWrongPin(fails, now);
      expect(r.fails).toBe(i);
      if (i < 15) {
        expect(r.cleared).toBe(false);
        expect(r.pausedUntil).toBe(i < 5 ? 0 : now + pauseMs(i));
        paused += pauseLeft(r.pausedUntil, now);
        now = Math.max(now, r.pausedUntil);
      }
      fails = r.fails;
    }
    expect(r).toEqual({ fails: 15, pausedUntil: 0, cleared: true });
    expect(paused).toBe(90.5 * 60 * 1000);
  });
  // v19.0.0 /code-review: the pause was set by a clock six hours fast, and the clock
  // corrected itself. "Paused for 361 minutes", for the fifth wrong try in a row.
  it("a pause further off than any the pad gives is none: the clock was set back since", () => {
    const real = Date.UTC(2026, 10, 30, 14, 0);
    const r = afterWrongPin(PAUSE_AFTER - 1, real + 6 * 3600000);
    expect(pauseLeft(r.pausedUntil, real + 6 * 3600000), "at the time").toBe(FIRST_PAUSE_MS);
    expect(pauseLeft(r.pausedUntil, real)).toBe(0);
    expect(pauseLeft(afterWrongPin(r.fails, real).pausedUntil, real), "the next wrong try pauses again").toBe(2 * FIRST_PAUSE_MS);
    // The longest pause, and a clock that has just moved back a minute, still count.
    expect(pauseLeft(real + MAX_PAUSE_MS, real)).toBe(MAX_PAUSE_MS);
    expect(pauseLeft(real + MAX_PAUSE_MS + 60000, real)).toBe(MAX_PAUSE_MS + 60000);
    expect(pauseLeft(real + MAX_PAUSE_MS + 60001, real)).toBe(0);
  });
  it("pauseLeft is what is left, never negative, 0 for junk", () => {
    expect(pauseLeft(1000, 400)).toBe(600);
    expect(pauseLeft(1000, 1000)).toBe(0);
    expect(pauseLeft(1000, 2000)).toBe(0);
    expect(pauseLeft(undefined, 0)).toBe(0);
    expect(pauseLeft(NaN, 0)).toBe(0);
  });
  it("says a wait rounded UP, the count joined with a no-break space", () => {
    expect(waitText(30000)).toBe("30" + NB + "seconds");
    expect(waitText(1000)).toBe("1" + NB + "second");
    expect(waitText(0), "never 0 seconds").toBe("1" + NB + "second");
    expect(waitText(59001)).toBe("1" + NB + "minute");
    expect(waitText(60000)).toBe("1" + NB + "minute");
    expect(waitText(61000)).toBe("2" + NB + "minutes");
    expect(waitText(900000)).toBe("15" + NB + "minutes");
  });
  it("the pad's sentence after each wrong try", () => {
    const say = (fails) => wrongPinText(afterWrongPin(fails - 1, 0));
    expect(say(1)).toBe("Wrong PIN. 4" + NB + "tries left before a pause.");
    expect(say(4)).toBe("Wrong PIN. 1" + NB + "try left before a pause.");
    expect(say(5)).toBe("Wrong PIN. Paused for 30" + NB + "seconds. The PIN is cleared after 10" + NB + "more wrong tries.");
    expect(say(9)).toBe("Wrong PIN. Paused for 8" + NB + "minutes. The PIN is cleared after 6" + NB + "more wrong tries.");
    expect(say(14)).toBe("Wrong PIN. Paused for 15" + NB + "minutes. The PIN is cleared after 1" + NB + "more wrong try.");
    expect(say(15)).toBe("PIN cleared after 15" + NB + "wrong tries. Sign in with email to set a new one.");
  });
  it("a pause counts down in the words the wrong try that started it ended with", () => {
    expect(pausedText(30000, 5)).toBe("Paused for 30" + NB + "seconds. The PIN is cleared after 10" + NB + "more wrong tries.");
    expect(pausedText(900, 5)).toBe("Paused for 1" + NB + "second. The PIN is cleared after 10" + NB + "more wrong tries.");
    expect(pausedText(61000, 14)).toBe("Paused for 2" + NB + "minutes. The PIN is cleared after 1" + NB + "more wrong try.");
    for (let n = 5; n < 15; n++) expect(wrongPinText(afterWrongPin(n - 1, 0))).toBe("Wrong PIN. " + pausedText(pauseMs(n), n));
  });
});

describe("the check value", () => {
  it("round-trips: the right PIN checks, every other PIN does not", async () => {
    const v = await makeVerifier("4821");
    expect(isVerifier(v)).toBe(true);
    expect(v.alg).toBe("PBKDF2-SHA256");
    expect(v.rounds).toBe(PIN_ROUNDS);
    expect(PIN_ROUNDS).toBe(100000);
    expect(JSON.stringify(v), "the PIN is not in what is stored").not.toContain("4821");
    expect(await checkPin("4821", v)).toBe(true);
    for (const p of ["4822", "1482", "0000", "4812"]) expect(await checkPin(p, v), p).toBe(false);
  });
  it("is plain PBKDF2-HMAC-SHA256, 32 bytes, so any engine checks what another made", async () => {
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i * 7);
    const v = await makeVerifier("4821", { salt: salt, rounds: 20000 });
    expect(v.salt).toBe(Buffer.from(salt).toString("base64"));
    expect(v.hash).toBe(pbkdf2Sync("4821", Buffer.from(salt), 20000, 32, "sha256").toString("base64"));
    expect(await checkPin("4821", v)).toBe(true);
  });
  it("salts every value afresh, so two people with one PIN store different values", async () => {
    const a = await makeVerifier("4821"), b = await makeVerifier("4821");
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
  });
  it("refuses to make a value for a PIN the rules refuse", async () => {
    await expect(makeVerifier("1234")).rejects.toThrow(/too easy/);
    await expect(makeVerifier("12")).rejects.toThrow("A PIN is 4 digits.");
  });
  it("reads any junk as a wrong PIN, never a throw", async () => {
    const good = await makeVerifier("4821");
    const junk = [null, undefined, {}, "x", { ...good, alg: "SHA1" }, { ...good, rounds: 9999 }, { ...good, rounds: 3e6 },
      { ...good, rounds: 100000.5 }, { ...good, salt: "%%%" }, { ...good, hash: good.hash.slice(4) },
      { ...good, salt: btoa("short") }];
    for (const v of junk) {
      expect(isVerifier(v), JSON.stringify(v)).toBe(false);
      expect(await checkPin("4821", v), JSON.stringify(v)).toBe(false);
    }
    for (const p of [4821, "482", null, "48211"]) expect(await checkPin(p, good), String(p)).toBe(false);
  });
  it("a value made with fewer rounds than this build's is re-hashed at the next good unlock", async () => {
    expect(needsRehash(await makeVerifier("4821", { rounds: 50000 }))).toBe(true);
    expect(needsRehash(await makeVerifier("4821"))).toBe(false);
    expect(needsRehash(null)).toBe(false);
  });
});

describe("where a PIN can be made at all (phase 3)", () => {
  it("needs Web Crypto's subtle, which a browser offers only on a secure page", () => {
    expect(pinSupported()).toBe(true);
    const real = globalThis.crypto;
    // An http page by the LAN address: getRandomValues is there, subtle is not.
    vi.stubGlobal("crypto", { getRandomValues: real.getRandomValues.bind(real) });
    try {
      expect(pinSupported()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(pinSupported()).toBe(true);
  });
});
