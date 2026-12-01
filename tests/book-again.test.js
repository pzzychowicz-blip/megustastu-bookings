// tests/book-again.test.js — v18.5.1 (ROADMAP #17)
//
// `againDraft` is the draft Book Again opens the form with, moved out of
// BookingApp's `bookAgain`. When it moved, the old function (lifted from the
// commit before) and the new one (lifted from App.jsx) were run over 100,000
// generated sources with the same calls and the same draft every time; that
// comparison is in REFACTOR_LOG. These are the cases that stay.
import { describe, it, expect } from "vitest";
import { againDraft } from "../src/lib/booking-save.js";
import { getDur, bookAgainOffered } from "../src/lib/booking-logic.js";
import { sanitizeVoucher } from "../src/lib/vouchers.js";
import { EMPTY_FORM } from "../src/lib/constants.js";
import { todayStr } from "../src/lib/day.js";
import { appCode } from "./app-source.js";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

const TODAY = todayStr();
const NOW = Date.now();
const src = (extra) => Object.assign(
  { id: "s1", name: "Ana", phone: "+34 600 000 001", date: TODAY, time: "20:15", scheduledTime: "20:30", size: 4,
    duration: 90, originalDuration: 90, customDur: null, status: "completed", tables: ["3"], preference: "indoor",
    preferredTables: ["3", "4"], notes: "by the window", deposit: 20, voucherCode: "", tags: ["o-birthday"],
    guestTags: ["g-vip"], guestTagsAt: 5, history: [{ action: "created" }] }, extra || {});
const again = (b, ctx) => againDraft(b, Object.assign({ vouchersOn: true, vouchersByCode: {}, bookings: [b], now: NOW }, ctx || {}));

describe("againDraft", () => {
  it("copies who and the plan, and leaves the day, the note and the money behind", () => {
    const d = again(src());
    expect([d.name, d.phone, d.size, d.preference, d.preferredTables]).toEqual(["Ana", "+34 600 000 001", 4, "indoor", ["3", "4"]]);
    expect(d.time).toBe("20:30");                    // the booked time, not the seated-shifted 20:15
    expect([d.date, d.notes, d.status, d.returnOf]).toEqual(["", "", "confirmed", "s1"]);
    expect([d.deposit, d.manualTables, d.voucherCode]).toEqual([EMPTY_FORM.deposit, [], ""]);
    expect([d.tags, d.guestTagEdits]).toEqual([EMPTY_FORM.tags, EMPTY_FORM.guestTagEdits]);
  });
  it("its preferred tables are a copy, never the source's array", () => {
    const s = src();
    expect(again(s).preferredTables).not.toBe(s.preferredTables);
  });
  it("falls back: time when there is no scheduledTime, 13:00 with neither, 2 guests, auto", () => {
    expect(again(src({ scheduledTime: "" })).time).toBe("20:15");
    const d = again(src({ scheduledTime: "", time: "", size: 0, preference: "", preferredTables: undefined }));
    expect([d.time, d.size, d.preference, d.preferredTables]).toEqual(["13:00", 2, "auto", []]);
  });
  it("a planned length rides along only when it is not the size's default, clamped to 15–480", () => {
    const def = getDur(4);
    // Not seated-shifted (time is the booked time), so the planned length is `duration`.
    const at = (dur) => again(src({ time: "20:30", duration: dur, originalDuration: dur })).customDur;
    expect(at(def)).toBe(null);
    expect(at(def + 60)).toBe(def + 60);
    expect(at(2000)).toBe(480);
    expect(at(5)).toBe(15);
  });
  it("a seated-shifted source gives its PLANNED length, not the stay", () => {
    // Booked 20:30 for the default; seated at 20:15, so stored as 20:15 for 15 more.
    const def = getDur(4);
    expect(again(src({ time: "20:15", scheduledTime: "20:30", duration: def + 15, originalDuration: def + 15 })).customDur).toBe(null);
  });

  const voucher = (over) => sanitizeVoucher(Object.assign({ value: 50, remaining: 40, status: "active", issuedAt: 1 }, over || {}), "USED2345");
  it("the voucher follows a COMPLETED visit while it can still be attached", () => {
    const s = src({ voucherCode: "used 2345" });
    expect(again(s, { vouchersByCode: { USED2345: voucher() } }).voucherCode).toBe("USED2345");
  });
  it("and does not from a seated visit, a void voucher, an unknown code, or with the module off", () => {
    const by = { USED2345: voucher() };
    expect(again(src({ voucherCode: "USED2345", status: "seated" }), { vouchersByCode: by }).voucherCode).toBe("");
    expect(again(src({ voucherCode: "USED2345" }), { vouchersByCode: { USED2345: voucher({ status: "void" }) } }).voucherCode).toBe("");
    expect(again(src({ voucherCode: "NOPE0000" }), { vouchersByCode: by }).voucherCode).toBe("");
    expect(again(src({ voucherCode: "USED2345" }), { vouchersByCode: by, vouchersOn: false }).voucherCode).toBe("");
  });
  it("with no `now` handed in, it reads the clock itself: an expired voucher stays behind", () => {
    const s = src({ voucherCode: "USED2345" });
    const ctx = (v) => ({ vouchersOn: true, vouchersByCode: { USED2345: v }, bookings: [s] });
    expect(againDraft(s, ctx(voucher({ expiresAt: Date.now() - 1000 }))).voucherCode).toBe("");
    expect(againDraft(s, ctx(voucher({ expiresAt: Date.now() + 86400000 }))).voucherCode).toBe("USED2345");
  });
  it("nor when it is already on somebody's live booking", () => {
    const s = src({ voucherCode: "USED2345" });
    const live = src({ id: "x9", status: "confirmed", voucherCode: "USED2345" });
    expect(again(s, { vouchersByCode: { USED2345: voucher() }, bookings: [s, live] }).voucherCode).toBe("");
  });

  it("a guest with a phone needs no guestId: the phone is the identity", () => {
    const d = again(src({ guestId: "gold" }));
    expect([d.guestId, d.guestSeed]).toEqual([null, null]);
  });
  it("a phone-less guest is joined: an existing guestId is adopted, else one is minted and seeded", () => {
    expect([again(src({ phone: "", guestId: "gq" })).guestId, again(src({ phone: "", guestId: "gq" })).guestSeed]).toEqual(["gq", null]);
    const d = again(src({ phone: "", guestId: null }));
    expect([d.guestId, d.guestSeed]).toEqual(["gs1", "s1"]);
  });
});

describe("the wiring", () => {
  const APP = appCode().replace(/\s+/g, "");
  it("bookAgain opens the form with againDraft, through openForm, and builds no draft itself", () => {
    const i = APP.indexOf("functionbookAgain(");
    const body = APP.slice(i, APP.indexOf("useWalkin(", i));
    expect(body).toContain("pendingWaitlistRef.current=null;openForm(againDraft(sourceBooking,{vouchersOn:vouchersOn,vouchersByCode:vouchersByCode,bookings:bookings}));setEditId(null);");
    expect(body).not.toContain("EMPTY_FORM");
    expect(body).not.toContain("attachRefusal(");
  });
});

// v18.5.1: `bookingCreate` was asked by one of the three doors to the
// new-booking form. Measured on DEV with it denied: "+ New" refused, Book again
// opened the form and Save wrote a booking.
describe("a new booking needs bookingCreate, whichever door it came through", () => {
  const APP = appCode().replace(/\s+/g, "");
  // v19.0.0 phase 10: every one of them says what a manager's approval carries on
  // with, so a door with no `again` is a door the pad can never open.
  const GATE = /if\(refused\("bookingCreate",(?:Object\.assign\()?\{again:[^]*?\}(?:,how\))?\)\)return/;
  // The function a position in App sits in: the nearest `function name(` before it.
  const ownerOf = (at) => { const m = [...APP.slice(0, at).matchAll(/function([A-Za-z0-9_]+)\(/g)]; return m[m.length - 1][1]; };

  it("the save is the guarantee: doSaveNew asks before it plans anything", () => {
    const i = APP.indexOf("functiondoSaveNew(f0){");
    expect(i).toBeGreaterThan(-1);
    expect(APP.slice(i, i + 120)).toContain('functiondoSaveNew(f0){if(refused("bookingCreate",{again:later("doSave")}))return;');
  });
  it("every door that opens the form asks, except the edit's, which asks bookingEdit", () => {
    // Calls only: the declaration `function openForm(` is not a door.
    const doors = [...APP.matchAll(/(?<!function)openForm\(/g)].map((m) => ownerOf(m.index));
    expect(doors.sort()).toEqual(["bookAgain", "bookFromWaitlist", "openEdit", "openNewWith"]);
    for (const name of ["bookAgain", "bookFromWaitlist", "openNewWith"]) {
      const i = APP.indexOf("function" + name + "(");
      const body = APP.slice(i, APP.indexOf("openForm(", i));
      expect(body, name).toMatch(GATE);
    }
    const e = APP.indexOf("functionopenEdit(");
    expect(APP.slice(e, APP.indexOf("openForm(", e))).toContain('if(refused("bookingEdit",Object.assign({again:laterOn(b.id,function(A,now){A.openEdit(now,changes);})},askAbout(b.id),how)))returnfalse;');
    // Phase 10: and the edit's SAVE asks, as the new booking's does: the door may
    // have been opened by an approval that has ended since, with the form still up.
    const s = APP.indexOf("functiondoSaveEdit(f,bookings,liveBookings){");
    expect(APP.slice(s, s + 200)).toContain('functiondoSaveEdit(f,bookings,liveBookings){if(refused("bookingEdit",Object.assign({again:later("doSave")},askAbout(editId))))return;constplan=planEdit(');
  });
});


// ── v18.19.0: Book again's doors ─────────────────────────────────────────────
// One predicate (`bookAgainOffered`) answers who may be booked again, and every
// door asks it. Before v18.19.0 the only door was the edit form; the card a hold
// or right-click opens, the List card and Find a booking had none.
const comp = (f) => stripComments(readFileSync(new URL("../src/components/" + f, import.meta.url), "utf8")).join("\n");

describe("bookAgainOffered", () => {
  it("is seated or completed, and nothing else", () => {
    const got = ["pending", "confirmed", "seated", "completed", "cancelled", ""].map((status) => bookAgainOffered({ status }));
    expect(got).toEqual([false, false, true, true, false, false]);
    expect(bookAgainOffered(null)).toBe(false);
    expect(bookAgainOffered(undefined)).toBe(false);
  });
  it("the form's button asks it, rather than writing the statuses out", () => {
    const f = comp("BookingFormModal.jsx");
    expect(f).toContain("if(!bookAgainOffered(cur)) return null;");
    expect(f).not.toMatch(/cur\.status!=="seated"&&cur\.status!=="completed"/);
  });
});

describe("the quick-status card offers Book again", () => {
  it("App hands every view one stable wrapper, read through the ref", () => {
    const app = appCode();
    expect(app).toContain("onBookAgain:function(b){R.current.bookAgain(b);},");
    expect(app.match(/onBookAgain=\{VA\.onBookAgain\}/g)).toHaveLength(3);
  });
  it("all three places the card opens hand it onBookAgain", () => {
    for (const f of ["TimelineView.jsx", "ListView.jsx", "PlanView.jsx"]) {
      expect(comp(f), f).toMatch(/<QuickStatusPopup[^]*?onBookAgain=\{onBookAgain\}/);
    }
  });
  it("the card shows it where bookAgainOffered says so, and acts like every other pick", () => {
    const q = comp("QuickStatusPopup.jsx");
    expect(q).toContain("onBookAgain && !omitBookAgain && bookAgainOffered(booking) ?");
    expect(q.replace(/\s+/g, "")).toContain("if(!armed||leaving)return;skipExit();handBack();onBookAgain(booking);onClose();");
  });
});

describe("a completed List card shows Book again in its next step's slot", () => {
  const List = comp("ListView.jsx");
  it("only where there is no next step, and the ⋯ card then leaves it out", () => {
    expect(List).toContain("again: !next && bookAgainOffered(b)");
    expect(List).toContain(") : acts.again && onBookAgain ? (");
    expect(comp("QuickStatusPopup.jsx")).toContain("onBookAgain && !omitBookAgain && bookAgainOffered(booking) ?");
  });
  it("NEXT_COL wide like the status buttons, through stopped() so the card does not also open", () => {
    const at = List.indexOf(") : acts.again && onBookAgain ? (");
    const btn = List.slice(at, List.indexOf("</button>", at));
    expect(btn).toContain("minWidth: NEXT_COL");
    expect(btn).toContain("onClick={stopped(() => onBookAgain(b))}");
  });
});

describe("Find a booking offers Book again on a seated or completed result", () => {
  const Find = comp("SearchPanel.jsx");
  it("as a SIBLING of the result's row, never inside its button", () => {
    const at = Find.indexOf("const again = againCol && bookAgainOffered(b) ? (");
    expect(at).toBeGreaterThan(-1);
    expect(Find).toContain("{row}{again}");
    expect(Find).toContain("onClick={function () { onBookAgain(b); }}");
  });
  it("every row reserves the column while any result offers it, so the columns stay in line", () => {
    expect(Find).toContain("const againCol = onBookAgain && results.some(bookAgainOffered);");
    expect(Find).toContain(') : againCol && !isMobile ? <span aria-hidden="true" style={{ width: AGAIN_COL, flexShrink: 0 }} /> : null;');
  });
  it("App closes the panel first, then opens the form", () => {
    expect(appCode()).toContain("onBookAgain={function(b){setShowSearch(false);bookAgain(b);}}");
  });
});
