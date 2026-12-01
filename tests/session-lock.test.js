// tests/session-lock.test.js — v19.0.0 phase 1: when a PIN device locks by
// itself (src/lib/session-lock.js).
//
// Every instant here is the restaurant's wall clock in Atlantic/Canary, set
// through day.js, so the file means the same on a Mac in Poland and on CI in
// UTC. The Canaries are UTC+0 in winter and UTC+1 in summer, which is what
// makes the clock-change case below a real one.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { setTimeZone } from "../src/lib/day.js";
import {
  LOCK_GRACE_MS, PIN_LOCK_DEFAULTS, IDLE_MINS_MIN, IDLE_MINS_MAX, END_OF_DAY_MIN, END_OF_DAY_MAX,
  momentAt, dayMoments, lastMoment, dueLock, lockReasonText,
  sanitizePinLock, PIN_LOCK_NAMES, PIN_LOCK_SWITCHES,
} from "../src/lib/session-lock.js";

beforeAll(() => { setTimeZone("Atlantic/Canary"); });
afterAll(() => { setTimeZone(null); });

const NB = " ";
const MIN = 60 * 1000;
const D = "2026-11-28"; // a Saturday in winter: Canary time is UTC
const at = (date, h, m = 0) => {
  const p = date.split("-").map(Number);
  return Date.UTC(p[0], p[1] - 1, p[2], h, m); // winter only: Canary = UTC
};
const NORMAL = { open: 13, close: 22, closed: false };
const SHIFTS = { split: 17, enabled: true };
const P = PIN_LOCK_DEFAULTS;
const hoursOf = (map) => (date) => map[date] || NORMAL;

describe("the defaults (Patryk, 2026-11-28)", () => {
  it("every switch on, idle after 10 minutes, the end of the day at 04:00, a 1-minute grace", () => {
    expect(P).toEqual({ idleOn: true, idleMins: 10, atOpen: true, atSplit: true, atClose: true,
      atEndOfDay: true, endOfDayHour: 4, onAppStart: true });
    expect(Object.isFrozen(P)).toBe(true);
    expect(LOCK_GRACE_MS).toBe(60000);
    expect([IDLE_MINS_MIN, IDLE_MINS_MAX, END_OF_DAY_MIN, END_OF_DAY_MAX]).toEqual([1, 60, 0, 6]);
  });
  it("the default end of the day is after the latest close the hours allow (25 = 01:00)", () => {
    expect(24 + P.endOfDayHour).toBeGreaterThan(25);
  });
});

describe("momentAt — the restaurant's wall clock", () => {
  it("an hour on the date, and past 24 on the next date", () => {
    expect(momentAt(D, 13)).toBe(at(D, 13));
    expect(momentAt(D, 25)).toBe(at("2026-11-29", 1));
    expect(momentAt(D, 28)).toBe(at("2026-11-29", 4));
    expect(momentAt("2026-12-31", 25), "across the year").toBe(at("2027-01-01", 1));
  });
  it("summer is UTC+1, and the spring-forward day is 23 hours long", () => {
    expect(momentAt("2026-07-15", 13)).toBe(Date.UTC(2026, 6, 15, 12, 0));
    // 2026-03-29: Canary clocks go 01:00 → 02:00. Before it UTC+0, after it UTC+1.
    expect(momentAt("2026-03-29", 0)).toBe(Date.UTC(2026, 2, 29, 0, 0));
    expect(momentAt("2026-03-29", 13)).toBe(Date.UTC(2026, 2, 29, 12, 0));
    expect(momentAt("2026-03-30", 0) - momentAt("2026-03-29", 0)).toBe(23 * 60 * MIN);
  });
});

describe("dayMoments — what one service date holds", () => {
  const kinds = (ms) => ms.map((m) => m.kind + "@" + m.hour);
  it("a normal day: opening, the split, closing, then the end of the day", () => {
    const ms = dayMoments(D, NORMAL, SHIFTS, P);
    expect(kinds(ms)).toEqual(["open@13", "split@17", "close@22", "endOfDay@28"]);
    expect(ms.map((m) => m.at)).toEqual([at(D, 13), at(D, 17), at(D, 22), at("2026-11-29", 4)]);
    expect(ms.every((m) => m.date === D)).toBe(true);
  });
  it("a closed day keeps only its end of the day", () => {
    expect(kinds(dayMoments(D, { open: 13, close: 22, closed: true }, SHIFTS, P))).toEqual(["endOfDay@28"]);
  });
  it("the split only while the shifts are on and it falls inside the day's hours (the Summary's test)", () => {
    expect(kinds(dayMoments(D, NORMAL, { split: 17, enabled: false }, P))).not.toContain("split@17");
    for (const split of [13, 22, 23, 10]) {
      expect(kinds(dayMoments(D, NORMAL, { split, enabled: true }, P)), "split " + split).toEqual(["open@13", "close@22", "endOfDay@28"]);
    }
    expect(kinds(dayMoments(D, NORMAL, null, P))).toEqual(["open@13", "close@22", "endOfDay@28"]);
  });
  it("a special day's own hours, and a close after midnight", () => {
    const ms = dayMoments(D, { open: 18, close: 25, closed: false, special: true }, SHIFTS, P);
    expect(kinds(ms)).toEqual(["open@18", "close@25", "endOfDay@28"]);
    expect(ms[1].at).toBe(at("2026-11-29", 1));
  });
  it("each switch removes its own moment, and the end-of-day hour moves it", () => {
    expect(kinds(dayMoments(D, NORMAL, SHIFTS, { ...P, atOpen: false }))).toEqual(["split@17", "close@22", "endOfDay@28"]);
    expect(kinds(dayMoments(D, NORMAL, SHIFTS, { ...P, atSplit: false }))).toEqual(["open@13", "close@22", "endOfDay@28"]);
    expect(kinds(dayMoments(D, NORMAL, SHIFTS, { ...P, atClose: false }))).toEqual(["open@13", "split@17", "endOfDay@28"]);
    expect(kinds(dayMoments(D, NORMAL, SHIFTS, { ...P, atEndOfDay: false }))).toEqual(["open@13", "split@17", "close@22"]);
    expect(kinds(dayMoments(D, NORMAL, SHIFTS, { ...P, endOfDayHour: 0 }))).toContain("endOfDay@24");
    expect(dayMoments(D, NORMAL, SHIFTS, { ...P, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false })).toEqual([]);
  });
});

describe("lastMoment — the latest moment inside a session", () => {
  const H = hoursOf({});
  it("finds the moment passed since the session started, and none before it", () => {
    expect(lastMoment(at(D, 12, 50), at(D, 13, 0), H, SHIFTS, P).kind).toBe("open");
    expect(lastMoment(at(D, 12, 50), at(D, 12, 59), H, SHIFTS, P)).toBeNull();
    expect(lastMoment(at(D, 13, 0), at(D, 16, 0), H, SHIFTS, P), "a session starting AT a moment is after it").toBeNull();
    expect(lastMoment(at(D, 13, 5), at(D, 17, 30), H, SHIFTS, P).kind).toBe("split");
  });
  it("the latest of several", () => {
    expect(lastMoment(at(D, 12, 0), at(D, 22, 30), H, SHIFTS, P).kind).toBe("close");
  });
  it("across midnight: yesterday's late close and yesterday's end of the day fall on today's date", () => {
    const late = hoursOf({ [D]: { open: 18, close: 25, closed: false } });
    const next = "2026-11-29";
    expect(lastMoment(at(D, 21, 0), at(next, 0, 30), late, SHIFTS, P)).toBeNull();
    expect(lastMoment(at(D, 21, 0), at(next, 1, 5), late, SHIFTS, P)).toMatchObject({ kind: "close", date: D });
    expect(lastMoment(at(D, 21, 0), at(next, 4, 10), late, SHIFTS, P)).toMatchObject({ kind: "endOfDay", date: D });
  });
  it("a week-old session still finds a moment, and an empty or backwards span finds none", () => {
    expect(lastMoment(at("2026-11-20", 10), at(D, 14, 0), H, SHIFTS, P)).toMatchObject({ kind: "open", date: D });
    expect(lastMoment(at(D, 14), at(D, 14), H, SHIFTS, P)).toBeNull();
    expect(lastMoment(at(D, 15), at(D, 14), H, SHIFTS, P)).toBeNull();
  });
  // 0 is what `dueLock` makes of a session start it cannot read, and it is falsy:
  // `todayStr(0)` is today, so the days before yesterday were never asked.
  it("a session start nobody can read (0) looks back as far as any", () => {
    expect(lastMoment(0, at(D, 14, 0), H, SHIFTS, P)).toMatchObject({ kind: "open", date: D });
    const shut = { open: 13, close: 22, closed: true };
    const closedFor3 = hoursOf({ [D]: shut, "2026-11-27": shut, "2026-11-26": shut });
    const openOnly = { ...P, atSplit: false, atClose: false, atEndOfDay: false };
    expect(lastMoment(0, at(D, 14, 0), closedFor3, SHIFTS, openOnly)).toMatchObject({ kind: "open", date: "2026-11-25" });
  });
});

describe("dueLock", () => {
  const base = { online: true, policy: P, hoursOf: hoursOf({}), shifts: SHIFTS };
  it("idle: after idleMins without input, measured from the last input", () => {
    const c = { ...base, sessionStart: at(D, 14, 0), lastInputAt: at(D, 14, 30) };
    expect(dueLock({ ...c, now: at(D, 14, 40) - 1 })).toBeNull();
    expect(dueLock({ ...c, now: at(D, 14, 40) })).toEqual({ reason: "idle", mins: 10, dueAt: at(D, 14, 40) });
    expect(dueLock({ ...c, policy: { ...P, idleMins: 1 }, now: at(D, 14, 31) })).toMatchObject({ reason: "idle", mins: 1 });
    expect(dueLock({ ...c, policy: { ...P, idleOn: false }, now: at(D, 16, 0) }), "idle off").toBeNull();
  });
  it("a moment waits for a minute without input, then locks", () => {
    const c = { ...base, sessionStart: at(D, 12, 50) };
    // Busy through 13:00: the last tap at 13:00:10, so the lock comes at 13:01:10.
    const busy = { ...c, lastInputAt: at(D, 13, 0) + 10000 };
    expect(dueLock({ ...busy, now: at(D, 13, 1) })).toBeNull();
    expect(dueLock({ ...busy, now: at(D, 13, 1) + 10000 })).toEqual({ reason: "open", hour: 13, dueAt: at(D, 13, 1) + 10000 });
    // Quiet since 12:55 with the idle lock off: due at 13:00 itself.
    const quiet = { ...c, policy: { ...P, idleOn: false }, lastInputAt: at(D, 12, 55) };
    expect(dueLock({ ...quiet, now: at(D, 13, 0) - 1 })).toBeNull();
    expect(dueLock({ ...quiet, now: at(D, 13, 0) })).toEqual({ reason: "open", hour: 13, dueAt: at(D, 13, 0) });
  });
  it("a moment before the session started does not count: that is what \"once\" means", () => {
    const c = { ...base, policy: { ...P, idleOn: false }, sessionStart: at(D, 13, 1), lastInputAt: at(D, 13, 1) };
    expect(dueLock({ ...c, now: at(D, 16, 59) })).toBeNull();
    expect(dueLock({ ...c, now: at(D, 17, 0) })).toMatchObject({ reason: "split" });
  });
  it("offline pauses every automatic lock, and the same question online catches up", () => {
    const c = { ...base, sessionStart: at(D, 12, 0), lastInputAt: at(D, 12, 0), now: at(D, 18, 0) };
    expect(dueLock({ ...c, online: false })).toBeNull();
    expect(dueLock(c)).toMatchObject({ reason: "idle" });
    expect(dueLock({ ...c, online: undefined }), "only an explicit false pauses").toMatchObject({ reason: "idle" });
  });
  it("when idle and a moment are both due, the one that came due first is the reason", () => {
    const c = { ...base, sessionStart: at(D, 21, 0), lastInputAt: at(D, 21, 40), now: at(D, 22, 5) };
    expect(dueLock(c)).toMatchObject({ reason: "idle", dueAt: at(D, 21, 50) });
    const lateTap = { ...c, lastInputAt: at(D, 21, 55) };
    expect(dueLock(lateTap)).toMatchObject({ reason: "close", dueAt: at(D, 22, 0) });
  });
  it("the quiet time never starts before the session, whatever lastInputAt says", () => {
    const c = { ...base, sessionStart: at(D, 15, 0), lastInputAt: at(D, 9, 0) };
    expect(dueLock({ ...c, now: at(D, 15, 9) })).toBeNull();
    expect(dueLock({ ...c, now: at(D, 15, 10) })).toMatchObject({ reason: "idle", dueAt: at(D, 15, 10) });
  });
  it("junk stamps lock: when it cannot tell, the safe answer for a lock is to lock", () => {
    for (const junk of [undefined, NaN, "13:00", null]) {
      expect(dueLock({ ...base, sessionStart: junk, lastInputAt: junk, now: at(D, 14, 0) }), String(junk)).not.toBeNull();
    }
    // Text that happens to be a number is text: as a date it is nothing at all.
    const asText = { ...base, policy: { ...P, idleOn: false }, sessionStart: String(at(D, 12, 0)), lastInputAt: 0, now: at(D, 14, 0) };
    expect(dueLock(asText)).toMatchObject({ reason: "open" });
  });
  // v19.0.0 /code-review: the tablet's clock was six hours fast when somebody
  // unlocked, and corrected itself. The idle time read as minus six hours, so for
  // six hours nothing locked by itself.
  it("a stamp ahead of the clock locks, as junk does: nobody can say how long ago it was", () => {
    const c = { ...base, sessionStart: at(D, 20, 0), lastInputAt: at(D, 20, 0), now: at(D, 14, 0) };
    expect(dueLock(c)).toMatchObject({ reason: "idle" });
    const moments = { ...c, policy: { ...P, idleOn: false } };
    expect(dueLock(moments), "with the idle lock off, the last moment").toMatchObject({ reason: "open", hour: 13 });
    const off = { ...P, idleOn: false, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false };
    expect(dueLock({ ...c, policy: off }), "and with every lock off, nothing").toBeNull();
  });
  it("each stamp is judged on its own: one ahead of the clock does not spoil the other", () => {
    const c = { ...base, policy: { ...P, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false } };
    // The session's start is good, the last use is not: quiet since the start.
    expect(dueLock({ ...c, sessionStart: at(D, 14, 0), lastInputAt: at(D, 20, 0), now: at(D, 14, 9) })).toBeNull();
    expect(dueLock({ ...c, sessionStart: at(D, 14, 0), lastInputAt: at(D, 20, 0), now: at(D, 14, 10) })).toMatchObject({ reason: "idle", dueAt: at(D, 14, 10) });
    // The last use is good, the start is not: quiet since the last use.
    expect(dueLock({ ...c, sessionStart: at(D, 20, 0), lastInputAt: at(D, 14, 0), now: at(D, 14, 9) })).toBeNull();
    expect(dueLock({ ...c, sessionStart: at(D, 20, 0), lastInputAt: at(D, 14, 0), now: at(D, 14, 10) })).toMatchObject({ reason: "idle" });
  });
  // v19.0.0 /code-review: a use in any page of the device (`mgt-pin-use`).
  it("the device was last used at the later of this page's use and any other's", () => {
    const c = { ...base, policy: { ...P, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false }, sessionStart: at(D, 14, 0) };
    const t = (own, shared, now) => dueLock({ ...c, lastInputAt: own, sharedInputAt: shared, now: now });
    expect(t(at(D, 14, 0), at(D, 14, 30), at(D, 14, 39))).toBeNull();
    expect(t(at(D, 14, 0), at(D, 14, 30), at(D, 14, 40))).toMatchObject({ reason: "idle", dueAt: at(D, 14, 40) });
    expect(t(at(D, 14, 30), at(D, 14, 0), at(D, 14, 39))).toBeNull();
    expect(t(at(D, 14, 30), at(D, 14, 0), at(D, 14, 40))).toMatchObject({ reason: "idle", dueAt: at(D, 14, 40) });
    expect(t(at(D, 14, 30), at(D, 20, 0), at(D, 14, 40)), "one ahead of the clock spoils nothing").toMatchObject({ reason: "idle", dueAt: at(D, 14, 40) });
    expect(t(at(D, 20, 0), at(D, 14, 30), at(D, 14, 39)), "either way round").toBeNull();
  });
  it("a minute ahead is a clock that corrected itself, not one set back", () => {
    const now = at(D, 14, 0);
    const c = { ...base, sessionStart: now + 60000, lastInputAt: now + 60000, now: now };
    expect(dueLock(c)).toBeNull();
    expect(dueLock({ ...c, sessionStart: now + 60001, lastInputAt: now + 60001 })).not.toBeNull();
  });
  it("with every automatic lock off, nothing is ever due", () => {
    const off = { ...P, idleOn: false, atOpen: false, atSplit: false, atClose: false, atEndOfDay: false };
    expect(dueLock({ ...base, policy: off, sessionStart: 0, lastInputAt: 0, now: at(D, 23, 0) })).toBeNull();
  });
});

describe("lockReasonText — the lock screen's first line", () => {
  it("says why, with a count and an hour where it has one", () => {
    expect(lockReasonText({ reason: "idle", mins: 10 })).toBe("Locked after 10" + NB + "minutes without use");
    expect(lockReasonText({ reason: "idle", mins: 1 })).toBe("Locked after 1" + NB + "minute without use");
    expect(lockReasonText({ reason: "open", hour: 13 })).toBe("Locked for opening, 13:00");
    expect(lockReasonText({ reason: "split", hour: 17 })).toBe("Locked for the evening shift, 17:00");
    expect(lockReasonText({ reason: "close", hour: 25 })).toBe("Locked at closing, 01:00");
    expect(lockReasonText({ reason: "endOfDay", hour: 28 })).toBe("Locked at the end of the day");
    expect(lockReasonText({ reason: "appStart" })).toBe("Locked when the app started");
    expect(lockReasonText({ reason: "manual", by: "Ana" })).toBe("Locked by Ana");
    expect(lockReasonText({ reason: "manual" })).toBe("Locked");
    expect(lockReasonText(null)).toBe("Locked");
    expect(lockReasonText({ reason: "mystery" })).toBe("Locked");
  });
  it("every reason dueLock can return has its own sentence", () => {
    for (const reason of ["idle", "open", "split", "close", "endOfDay"]) {
      expect(lockReasonText({ reason, mins: 10, hour: 13 }), reason).not.toBe("Locked");
    }
  });
});

// v19.0.0 phase 5: the synced policy, `settings/admin.pinLock`.
describe("sanitizePinLock — the policy as it is stored", () => {
  it("absent or junk is the defaults, as a plain object of its own", () => {
    for (const junk of [undefined, null, 3, "x", [], [false]]) {
      expect(sanitizePinLock(junk), JSON.stringify(junk)).toEqual(P);
    }
    expect(Object.isFrozen(sanitizePinLock(undefined))).toBe(false);
    expect(Object.keys(sanitizePinLock(undefined))).toEqual(Object.keys(P));
  });
  it("a switch is off only when it says false: anything else reads as on, the safe side for a lock", () => {
    for (const k of PIN_LOCK_SWITCHES) {
      expect(sanitizePinLock({ [k]: false })[k], k).toBe(false);
      for (const v of [true, undefined, null, 0, "false", "no"]) {
        expect(sanitizePinLock({ [k]: v })[k], k + " " + JSON.stringify(v)).toBe(true);
      }
    }
  });
  it("the numbers are rounded and held to their range, and a non-number is the default, never the floor", () => {
    expect(sanitizePinLock({ idleMins: 25 }).idleMins).toBe(25);
    expect(sanitizePinLock({ idleMins: 7.4 }).idleMins).toBe(7);
    expect(sanitizePinLock({ idleMins: 0 }).idleMins).toBe(IDLE_MINS_MIN);
    expect(sanitizePinLock({ idleMins: 600 }).idleMins).toBe(IDLE_MINS_MAX);
    expect(sanitizePinLock({ endOfDayHour: -3 }).endOfDayHour).toBe(END_OF_DAY_MIN);
    expect(sanitizePinLock({ endOfDayHour: 9 }).endOfDayHour).toBe(END_OF_DAY_MAX);
    for (const junk of [null, "15", NaN, Infinity, {}, true]) {
      expect(sanitizePinLock({ idleMins: junk, endOfDayHour: junk }), String(junk)).toMatchObject({ idleMins: P.idleMins, endOfDayHour: P.endOfDayHour });
    }
  });
  it("keeps nothing it does not know", () => {
    expect(sanitizePinLock({ atClose: false, mystery: 1, idleMins: 5 })).toEqual({ ...P, atClose: false, idleMins: 5 });
  });
  it("reading its own answer back changes nothing (the Undo compares the two)", () => {
    const v = sanitizePinLock({ idleOn: false, idleMins: 30, atSplit: false, endOfDayHour: 6, onAppStart: false });
    expect(sanitizePinLock(v)).toEqual(v);
  });
});

describe("what Settings calls each part of the policy", () => {
  it("every part has a name, and the switches are exactly the parts that are on or off", () => {
    expect(Object.keys(PIN_LOCK_NAMES).sort()).toEqual(Object.keys(P).sort());
    expect(PIN_LOCK_SWITCHES).toEqual(["idleOn", "atOpen", "atSplit", "atClose", "atEndOfDay", "onAppStart"]);
    for (const k of Object.keys(P)) expect(PIN_LOCK_NAMES[k], k).toMatch(/^[A-Z]/);
  });
});
