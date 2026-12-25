// @vitest-environment happy-dom
// tests/day-turn.test.js — v19.3.0 (#3)
//
// The view stayed on yesterday after midnight, and "+ New" then booked for it. The rule
// (`dayTurn`), and the hook run on the app's own clock (`useNowMins`), as App runs it.
import { describe, it, expect, afterEach } from "vitest";
import { useState } from "react";
import { bench, happens, mountHook, pass, sleep } from "./hook-rig.js";
import { appCode } from "./app-source.js";
import { useDayTurn } from "../src/hooks/useDayTurn.js";
import { useNowMins } from "../src/hooks/useNowMins.js";
import { isPastDay, serviceDay } from "../src/lib/day-turn.js";
import { setWeekHours, setHourExceptions, DEFAULT_WEEK_HOURS } from "../src/lib/constants.js";
import { setTimeZone, todayStr } from "../src/lib/day.js";

const FRI = "2027-01-15", SAT = "2027-01-16", SUN = "2027-01-17";
const HOUR = 60 * 60 * 1000;
bench(new Date(2027, 0, 15, 23, 59, 30));
afterEach(() => happens(() => { setWeekHours(DEFAULT_WEEK_HOURS); setHourExceptions({}); setTimeZone(null); }));
const every = (hours) => Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, hours]));
const closing = (close) => setWeekHours(every({ open: 13, close, closed: false }));

function useView({ busy = false, start }) {
  const { today, nowMins } = useNowMins();
  const [viewDate, setViewDate] = useState(() => start || todayStr());
  useDayTurn({ viewDate, today, nowMins, busy, goToDate: setViewDate });
  return { viewDate, setViewDate };
}
const view = (args) => mountHook(useView, args, { strict: true });

describe("the view, when the day turns", () => {
  it("goes on to the new day, within one tick of the clock", async () => {
    const app = await view();
    expect(app.now.viewDate).toBe(FRI);
    await pass(45000);
    expect(app.now.viewDate).toBe(SAT);
    await pass(24 * HOUR);
    expect(app.now.viewDate).toBe(SUN);
  });
  it("on a tablet that slept through it, at the first tick after it wakes", async () => {
    const app = await view();
    await sleep(33 * HOUR);
    await pass(15000);
    expect(app.now.viewDate).toBe(SUN);
  });
  it("or the moment somebody looks at it, whichever way the browser says so", async () => {
    for (const [on, type] of [[window, "focus"], [window, "pageshow"], [document, "visibilitychange"]]) {
      const app = await view({ start: todayStr() });
      await sleep(24 * HOUR);
      await happens(() => on.dispatchEvent(new Event(type)));
      expect([type, app.now.viewDate]).toEqual([type, todayStr()]);
      await app.unmount();
    }
  });
  it("stays where it is for somebody reading another day", async () => {
    const app = await view({ start: "2027-01-22" });
    await pass(45000);
    expect(app.now.viewDate).toBe("2027-01-22");
  });
  it("stays on yesterday for somebody who went back to it, the next midnight too", async () => {
    const app = await view();
    await pass(45000);
    await app.run((v) => v.setViewDate(FRI));
    await pass(25 * HOUR);
    expect([todayStr(), app.now.viewDate]).toEqual([SUN, FRI]);
  });
  it("waits for a window to close, and goes to the day it is by then", async () => {
    const app = await view({ busy: true });
    await pass(45000);
    expect(app.now.viewDate).toBe(FRI);
    await pass(24 * HOUR);
    await app.render({ busy: false });
    expect(app.now.viewDate).toBe(SUN);
  });
  it("a save that went to another day meanwhile keeps the view there", async () => {
    const app = await view({ busy: true });
    await pass(45000);
    await app.run((v) => v.setViewDate("2027-01-22"));
    await app.render({ busy: false });
    expect(app.now.viewDate).toBe("2027-01-22");
  });
  it("follows the restaurant's clock when its zone arrives after the first draw", async () => {
    const app = await view();
    await pass(45000);
    // Two hours behind this machine's day line, wherever the test runs.
    const hour = -new Date(2027, 0, 16).getTimezoneOffset() / 60 - 2;
    await happens(() => setTimeZone("Etc/GMT" + (hour > 0 ? "-" + hour : "+" + -hour)));
    expect([todayStr(), app.now.viewDate]).toEqual([FRI, FRI]);
  });
});

describe("a day whose service runs past midnight", () => {
  it("is still the day until it closes", () => {
    closing(25);
    expect([0, 59, 60, 13 * 60].map((m) => serviceDay(SAT, m))).toEqual([FRI, FRI, SAT, SAT]);
    closing(24);
    expect(serviceDay(SAT, 0)).toBe(SAT);
  });
  it("a day it was not open, or that closed early for once, turns at midnight", () => {
    closing(25);
    setHourExceptions({ [FRI]: { open: 13, close: 17, closed: false } });
    expect(serviceDay(SAT, 10)).toBe(SAT);
    setHourExceptions({ [FRI]: { open: 13, close: 25, closed: true } });
    expect(serviceDay(SAT, 10)).toBe(SAT);
  });
  it("the view does not look in on tomorrow when the app draws just after midnight", async () => {
    closing(25);
    await pass(5000);
    const app = await view();
    await pass(27000);   // 00:00:02, three seconds before the next tick
    await app.render({ busy: false });
    expect([todayStr(), app.now.viewDate]).toEqual([SAT, FRI]);
  });
  it("the view goes on at the close, also after a look at tomorrow in between", async () => {
    closing(25);
    const app = await view();
    await pass(10 * 60 * 1000);
    expect([todayStr(), app.now.viewDate]).toEqual([SAT, FRI]);
    await app.run((v) => v.setViewDate(SAT));
    await app.run((v) => v.setViewDate(FRI));
    await pass(45 * 60 * 1000);
    expect(app.now.viewDate).toBe(FRI);
    await pass(10 * 60 * 1000);
    expect(app.now.viewDate).toBe(SAT);
  });
});

describe("the booking form's date", () => {
  it("is a past one once that day's service is over", () => {
    expect([FRI, SAT, SUN].map((d) => isPastDay(d, SAT, 12 * 60))).toEqual([true, false, false]);
    closing(25);
    expect([20, 60].map((m) => isPastDay(FRI, SAT, m))).toEqual([false, true]);
  });
  it("is not one while its year is being typed, or while it is empty", () => {
    expect(["0002-12-27", "0202-12-27", "", null, undefined].map((d) => isPastDay(d, SAT, 720))).toEqual([false, false, false, false, false]);
    expect(isPastDay("2026-12-27", SAT, 720)).toBe(true);
  });
});

it("App asks with its own clock and its own windows, the lock not among them", () => {
  expect(appCode()).toContain("useDayTurn({viewDate,today,nowMins,busy:modalStack.length>0,goToDate});");
});
