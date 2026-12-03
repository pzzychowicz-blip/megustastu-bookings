// tests/off-hours.test.js — v19.0.1 phase 5
//
// ── "OUTSIDE THE HOURS" ─────────────────────────────────────────────────────
// `offHoursOf` (src/lib/off-hours.js) lists the viewed day's confirmed and
// pending bookings whose time the day's hours refuse. Patryk (2026-12-03): a
// 13:00 party on a special day that opens at 18:00 was drawn left of the
// Timeline's grid, unseen, and nothing said so. The rule this file holds: the
// list refuses exactly the times the form's Save refuses (`timeRefusal`), for
// every quarter of a day, on a weekday, a special day and a closed day.
//
// It reads App and the banner comment-stripped (tests/test-hygiene.test.js).

import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { sanitize } from "../src/lib/booking-fields.js";
import { timeRefusal } from "../src/lib/booking-save.js";
import { toTime, lastStartMins } from "../src/lib/booking-logic.js";
import { setWeekHours, setHourExceptions, DEFAULT_WEEK_HOURS, hoursFor } from "../src/lib/constants.js";
import { addDays, todayStr } from "../src/lib/day.js";
import { offHoursOf, offHoursWhy } from "../src/lib/off-hours.js";
import { appCode } from "./app-source.js";

const D = addDays(todayStr(), 10);
afterEach(() => { setWeekHours(DEFAULT_WEEK_HOURS); setHourExceptions(null); });

function bk(id, o) {
  return sanitize(Object.assign({
    id, name: "Guest " + id, phone: "", date: D, time: "20:00", size: 2,
    status: "confirmed", tables: [], history: [],
  }, o), id);
}
const special = (o) => setHourExceptions({ [D]: Object.assign({ open: 18, close: 22, closed: false, note: "Private event" }, o) });

describe("offHoursWhy agrees with the form's Save", () => {
  function sweep() {
    for (let m = 0; m < 24 * 60; m += 15) {
      const refused = timeRefusal(D, m) !== null;
      expect(offHoursWhy(D, m) !== null, toTime(m)).toBe(refused);
    }
  }
  it("on the weekday's own hours, every quarter of the day", () => { sweep(); });
  it("on a special day's hours", () => { special(); expect(hoursFor(D).special).toBe(true); sweep(); });
  it("on a closed special day", () => { special({ closed: true }); sweep(); });
});

describe("offHoursWhy: the phrase", () => {
  it("names the opening, the last start, or a closed day", () => {
    special();
    expect(offHoursWhy(D, 13 * 60)).toBe("before opening at 18:00");
    expect(offHoursWhy(D, lastStartMins(22) + 15)).toBe("after the last start, " + toTime(lastStartMins(22)));
    expect(offHoursWhy(D, 23 * 60)).toBe("after the last start, " + toTime(lastStartMins(22)));
    expect(offHoursWhy(D, 18 * 60)).toBeNull();
    expect(offHoursWhy(D, lastStartMins(22))).toBeNull();
    special({ closed: true });
    expect(offHoursWhy(D, 20 * 60)).toBe("closed this day");
  });
});

describe("offHoursOf: which bookings", () => {
  it("lists confirmed and pending bookings outside the hours, and no other status", () => {
    special();
    const list = ["confirmed", "pending", "seated", "completed", "cancelled"].map((s) => bk(s, { status: s, time: "13:00" }));
    expect(offHoursOf(list, D).map((o) => o.b.id).sort()).toEqual(["confirmed", "pending"]);
  });
  it("leaves out a booking inside the hours, another date's, and an unreadable time", () => {
    special();
    const list = [bk("in", { time: "19:00" }), bk("there", { date: addDays(D, 1), time: "13:00" }), Object.assign(bk("bad", {}), { time: "" })];
    // (`sanitize` would fill an empty time in, so the stored oddity is set after it.)
    expect(offHoursOf(list, D)).toEqual([]);
  });
  it("lists every coming booking of a closed day, in time order then id", () => {
    special({ closed: true });
    const list = [bk("c", { time: "21:00" }), bk("b", { time: "19:00" }), bk("a", { time: "19:00" })];
    expect(offHoursOf(list, D).map((o) => [o.b.id, o.why])).toEqual([
      ["a", "closed this day"], ["b", "closed this day"], ["c", "closed this day"],
    ]);
  });
  it("answers an empty list for no bookings", () => {
    expect(offHoursOf(null, D)).toEqual([]);
  });
});

describe("the strip's section", () => {
  const app = appCode();
  const banner = stripComments(readFileSync(fileURLToPath(new URL("../src/components/OffHoursBanner.jsx", import.meta.url)), "utf8")).join("\n");
  it("comes right after Not on the grid, in the danger tone, with its own mark", () => {
    const un = app.indexOf('id:"unplaced"'), off = app.indexOf('id:"offhours"'), ov = app.indexOf('id:"overlap"');
    expect(un).toBeGreaterThan(-1);
    expect(off).toBeGreaterThan(un);
    expect(ov).toBeGreaterThan(off);
    const entry = app.slice(off, ov);
    expect(entry).toContain('tone:"var(--danger-text)",tint:"var(--danger-bg)",icon:OffHoursIcon');
    expect(entry).toContain('title:"Outside the hours"');
  });
  it("is derived from the viewed day and repaints on an hours change", () => {
    expect(app).toContain("return offHoursOf(bookings,viewDate);");
    expect(app).toContain("},[bookings,viewDate,hoursSig]);");
  });
  it("Open opens the edit form, and there is no ✕", () => {
    expect(app).toContain("onOpen={function(b){actionsRef.current.openEdit(b);}}");
    expect(banner).toContain("onOpen(b)");
    expect(banner).not.toMatch(/onDismiss/);
  });
});
