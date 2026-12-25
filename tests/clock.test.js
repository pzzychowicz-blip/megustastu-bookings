// tests/clock.test.js — v19.2.1
//
// The date and the minutes are ONE reading of the clock (`useNowMins`). The app asked for the
// date afresh and kept the minutes for up to 15 seconds, and longer over a device's sleep. The
// close-time pass (usePersistence.js) then measured a party that was still at its table
// against a day that was not its own, and completed it. Opened late on a night that closes at
// 01:00 it did the same, by the built-in 22:00, because the bookings arrive before the hours.
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { appCode } from "./app-source.js";
import { stripComments } from "../scripts/strip-comments.mjs";
import { pastCloseMins, seatedElapsed } from "../src/lib/booking-logic.js";
import { setHourExceptions, setWeekHours, DEFAULT_WEEK_HOURS } from "../src/lib/constants.js";

const code = (file) => stripComments(readFileSync(new URL("../src/" + file, import.meta.url), "utf8")).join("\n");
const at = (h, m) => h * 60 + m;
afterEach(() => { setWeekHours(DEFAULT_WEEK_HOURS); setHourExceptions({}); });

describe("the date beside minutes that are not its own", () => {
  it("ends a night that closes at one as midnight passes", () => {
    const EVE = "2026-12-31", NEXT = "2027-01-01";
    setHourExceptions({ [EVE]: { open: 13, close: 25, closed: false } });
    // 00:00:05, on a clock that last ticked at 23:59:50.
    expect(pastCloseMins(EVE, NEXT, at(23, 59))).toBe(at(25, 0));
    // One reading, before the tick and after it: the night goes on until one.
    expect(pastCloseMins(EVE, EVE, at(23, 59))).toBe(null);
    expect(pastCloseMins(EVE, NEXT, 0)).toBe(null);
    expect(pastCloseMins(EVE, NEXT, at(1, 0))).toBe(at(25, 0));
  });
  it("ends lunch, or stretches it, on a device that slept since last night", () => {
    const LAST = "2026-12-29", TODAY = "2026-12-30";
    const ana = { date: TODAY, time: "13:10", duration: 120 };
    // Woken at 14:00. Asleep since 22:40, forty minutes after closing…
    expect(pastCloseMins(TODAY, TODAY, at(22, 40))).toBe(at(22, 0));
    expect(pastCloseMins(TODAY, LAST, at(22, 40))).toBe(null);
    // …or since 21:30, half an hour before it.
    expect(seatedElapsed(ana, TODAY, at(21, 30))).toBe(500);
    expect(seatedElapsed(ana, LAST, at(21, 30))).toBeLessThan(0);
    expect(seatedElapsed(ana, TODAY, at(14, 0))).toBe(50);
  });
});

describe("the hours the app goes by", () => {
  it("are the built-in ones until the restaurant's have been read, and it can tell", async () => {
    vi.resetModules();
    const fresh = await import("../src/lib/constants.js");
    expect([fresh.hoursFor("2026-12-31").close, fresh.hoursRead()]).toEqual([22, false]);
    fresh.setHourExceptions({ "2026-12-31": { open: 13, close: 25, closed: false } });
    fresh.markHoursRead();
    expect([fresh.hoursFor("2026-12-31").close, fresh.hoursRead()]).toEqual([25, true]);
  });
  it("have been read before it lengthens or completes a party by itself", () => {
    const passes = code("hooks/usePersistence.js").split(/useEffect\(function\(\)\{\s*/).filter((body) => /pastCloseMins\(/.test(body));
    expect(passes).toHaveLength(2);
    for (const body of passes) expect(body).toMatch(/^if\(!bookingsLoaded\.current\|\|!hoursRead\(\)\) return;/);
    // Said once the stored hours are in force, and also where the restaurant has stored none.
    expect(code("hooks/useOperatingHours.js")).toMatch(/applyHours\([^;]*\);\s*\}\s*loaded\.current = true;\s*markHoursRead\(\);/);
  });
});

describe("the date and the minutes the app works by", () => {
  it("are one reading, wherever a booking is measured or written by them", () => {
    const app = appCode();
    expect(app).toContain("const { nowMins, today } = useNowMins();");
    expect(app).toContain("usePersistence({ autoOptimizer, today, nowMins })");
    // The two automatic writes take what they are handed.
    expect(code("hooks/usePersistence.js")).not.toMatch(/\btodayStr\b|\bnowMinutes\b/);
    // Nobody in App hands `nowMins` on beside a date of its own reading.
    expect(app.match(/[^\n]*\bnowMins:nowMins\b[^\n]*todayStr\(\)[^\n]*/g)).toBe(null);
    expect(app.match(/const today\s*=\s*todayStr\(\);[^}]*\bnowMins\b/g)).toBe(null);
  });
  it("are read at the same instant, every 15 seconds and the moment the app is looked at", () => {
    const hook = code("hooks/useNowMins.js");
    expect(hook).toMatch(/const at\s*=\s*Date\.now\(\);\s*return \{ today: todayStr\(at\), nowMins: nowMinutes\(at\) \};/);
    expect(hook.match(/\btodayStr\(|\bnowMinutes\(/g)).toHaveLength(2);
    expect(hook).toContain("setInterval(tick,15000)");
    const heard = (verb) => [...hook.matchAll(new RegExp("(\\w+)\\." + verb + 'EventListener\\("(\\w+)",tick\\)', "g"))].map((m) => m[1] + " " + m[2]);
    expect(heard("add")).toEqual(["window focus", "window pageshow", "document visibilitychange"]);
    expect(heard("remove")).toEqual(heard("add"));
  });
});
