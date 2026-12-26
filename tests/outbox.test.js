// tests/outbox.test.js — v19.3.0 (#1)
//
// What is kept of an unsent change, and what is made of it when it is sent by a page that
// opened later (lib/outbox.js). The hooks doing it are RUN in tests/use-outbox.test.js.

import { describe, it, expect } from "vitest";
import { deleteRefusal,
  rowsBetween, applyKept, toldSentences, waitingText, reconnectText, othersText, logoutText, olderText, PARTLY,
} from "../src/lib/outbox.js";
import { sanitize, isNoShow } from "../src/lib/booking-fields.js";
import { sanitizeVoucher, applyRedemption } from "../src/lib/vouchers.js";
import { appCode } from "./app-source.js";
import { compiler, liftFunction } from "./lift.js";

const line = (action, at, by = "me@mgt.test") => ({ action, at, by });
const row = (id, o) => sanitize({ id, name: "Ana", date: "2027-01-15", time: "20:00", size: 2, duration: 90, status: "confirmed", tables: ["3"], history: [line("created", 1)], updatedAt: 100, ...o });
// A change as a person makes one: the row, and a line in its history.
const change = (b, o, action = "changed", at = 50) => ({ ...b, ...o, history: b.history.concat([line(action, at)]) });
const entry = (prev, next, subject) => ({ node: "bookings", subject: subject === undefined ? null : subject, rows: rowsBetween(prev, next) });
const plain = (s) => (s || []).map((x) => x.replace(/\u00a0/g, " "));
const say = (r) => plain(toldSentences(r.told, { me: "me@mgt.test", roles: [] }));

describe("rowsBetween", () => {
  it("is what was added, changed and removed, and nothing else", () => {
    const [a, b, c] = [row("a"), row("b"), row("c")];
    const b2 = { ...b, size: 6 }, d = row("d");
    expect(rowsBetween([a, b, c], [a, b2, d])).toEqual([
      { id: "b", base: b, mine: b2 }, { id: "d", base: null, mine: d }, { id: "c", base: c, mine: null }]);
  });
  it("a fresher stamp alone is no change", () => {
    expect(rowsBetween([row("a")], [row("a", { updatedAt: 999 })])).toEqual([]);
  });
});

describe("a booking nobody else touched", () => {
  const a = row("a"), b = row("b");
  it("goes in as it was made: new, changed, removed", () => {
    const d = row("d"), a2 = change(a, { size: 6 });
    expect(applyKept([a, b], entry([a, b], [a, b, d])).list).toEqual([a, b, d]);
    expect(applyKept([a, b], entry([a, b], [a2, b])).list[0]).toMatchObject({ size: 6, history: a2.history });
    expect(applyKept([a, b], entry([a, b], [b])).list).toEqual([b]);
  });
  it("and does nothing the second time: the server had it, and only the answer was lost", () => {
    for (const next of [[a, b, row("d")], [change(a, { size: 6 }), b], [b]]) {
      const e = entry([a, b], next);
      const once = applyKept([a, b], e).list;
      const twice = applyKept(once, e);
      expect(twice.list).toBe(once);
      expect(twice.told).toEqual([]);
    }
  });
  it("a new one the server already had, and somebody has worked on since, is left alone", () => {
    const d = row("d"), list = [{ ...d, size: 5, updatedAt: 300 }];
    expect(applyKept(list, entry([], [d]))).toEqual({ list, told: [] });
  });
  it("two changes in a row go in one after the other", () => {
    const a2 = change(a, { size: 6 }, "size", 50), a3 = change(a2, { notes: "window" }, "notes", 60);
    const one = applyKept([a], entry([a], [a2])).list;
    expect(applyKept(one, entry([a2], [a3])).list[0]).toMatchObject({ size: 6, notes: "window", history: a3.history });
  });
});

describe("a booking another device changed meanwhile", () => {
  const a = row("a");
  const theirs = (o) => ({ ...a, ...o, updatedAt: 300, history: a.history.concat([line("theirs", 40, "ben@mgt.test")]) });

  it("keeps both changes where they are about different things", () => {
    const r = applyKept([theirs({ size: 5 })], entry([a], [change(a, { notes: "window", tables: ["7"] })], "a"));
    expect(r.list[0]).toMatchObject({ size: 5, notes: "window", tables: ["7"], updatedAt: 300 });
    expect(r.list[0].history.map((h) => h.action)).toEqual(["created", "theirs", "changed"]);
    expect(r.told).toEqual([]);
  });
  it("keeps theirs where both changed one thing, puts the rest in, and says so", () => {
    const r = applyKept([theirs({ size: 3 })], entry([a], [change(a, { size: 6, deposit: 20 })], "a"));
    expect(r.list[0]).toMatchObject({ size: 3, deposit: 20 });
    expect(r.list[0].history.at(-1).action).toBe("changed" + PARTLY);
    expect(say(r)).toEqual(["Ana, 20:00: guests stayed 3, because ben changed it too. Your 6 was not saved."]);
  });
  it("puts two notes together, and asks nobody", () => {
    const r = applyKept([theirs({ notes: "nut allergy" })], entry([a], [change(a, { notes: "window" })], "a"));
    expect([r.list[0].notes, r.told]).toEqual(["nut allergy\nwindow", []]);
  });
  it("a new time stands beside a new date, and a table beside a lock", () => {
    const r = applyKept([theirs({ date: "2027-01-16", _locked: true })], entry([a], [change(a, { time: "21:00", scheduledTime: "21:00", tables: ["5"] })], "a"));
    expect(r.list[0]).toMatchObject({ date: "2027-01-16", time: "21:00", tables: ["5"], _locked: true });
  });
  it("a table both chose stays where they put it", () => {
    const r = applyKept([theirs({ tables: ["9"] })], entry([a], [change(a, { tables: ["5"], _locked: true })], "a"));
    expect([r.list[0].tables, r.list[0]._locked]).toEqual([["9"], false]);
    expect(say(r)).toEqual(["Ana, 20:00: tables stayed 9, because ben changed them too. Your 5 was not saved."]);
  });
  it("a no-show that did not go in is never counted as one", () => {
    const r = applyKept([theirs({ status: "completed" })], entry([a], [change(a, { status: "cancelled", noShow: true }, "no show")], "a"));
    expect(r.list[0]).toMatchObject({ status: "completed", noShow: false });
    expect(isNoShow({ ...r.list[0], status: "cancelled" })).toBe(false);
  });
  it("the same change made twice is one", () => {
    const r = applyKept([theirs({ size: 6 })], entry([a], [change(a, { size: 6 })], "a"));
    expect([r.list[0].size, r.told]).toEqual([6, []]);
  });
  it("one the Optimiser moved along with somebody's change stays on their table, in silence", () => {
    const b = row("b", { name: "Cleo", tables: ["4"] });
    const e = entry([a, b], [change(a, { size: 6 }), { ...b, tables: ["8"] }], "a");
    const r = applyKept([a, { ...b, tables: ["9"], updatedAt: 300 }], e);
    expect([r.list[0].size, r.list[1].tables, r.told]).toEqual([6, ["9"], []]);
  });
  // The review of v19.3.0: Ben sat down at 3 elsewhere, and the late change put him on 7.
  it.each([["sat down", { status: "seated" }], ["cancelled", { status: "cancelled" }], ["more guests", { size: 6 }], ["later", { time: "22:00" }],
    ["longer", { duration: 150, originalDuration: 150, customDur: 150 }]])("…and so does one whose table is as it was, but who has since: %s", (_, there) => {
    const b = row("b", { name: "Ben", tables: ["3"] });
    const e = entry([a, b], [change(a, { size: 4, tables: ["3"] }), { ...b, tables: ["7"] }], "a");
    const r = applyKept([a, { ...b, ...there, updatedAt: 300 }], e);
    expect([r.list[0].tables, r.list[1].tables, r.list[1].status, r.told]).toEqual([["3"], ["3"], there.status || "confirmed", []]);
  });
  it.each(["seated", "completed", "cancelled"])("a party %s since is not moved by a late change, whose rest goes in, and that is said", (status) => {
    const there = theirs({ status });
    const r = applyKept([there], entry([a], [change(a, { tables: ["7"], _locked: true, notes: "window" })], "a"));
    expect(r.list[0]).toMatchObject({ status, tables: a.tables, _locked: false, notes: "window" });
    expect(say(r)).toEqual([expect.stringMatching(/^Ana, 20:00: tables stayed /)]);
    const later = applyKept([there], entry([a], [change(a, { time: "21:00", scheduledTime: "21:00" })], "a"));
    expect(later.list[0]).toMatchObject({ time: "20:00", scheduledTime: "20:00" });
  });
  it("Reshuffle and unlock, sent late, leaves a party that has sat down since where it sits", () => {
    const e = entry([a], [change(a, { tables: ["7"] }, "unlocked by Reshuffle")]);
    const there = { ...a, status: "seated", updatedAt: 300 };
    expect(applyKept([there], e).list[0]).toEqual(there);
    expect(applyKept([a], e).list[0].tables).toEqual(["7"]);
  });
  it("a swap whose other party stayed does not say in the history that it was all saved", () => {
    const b = row("b", { name: "Ben", tables: ["3"] });
    const e = entry([a, b], [change(a, { tables: ["3"] }, "swapped tables with Ben"), change(b, { tables: ["7"] })], "a");
    expect(applyKept([a, { ...b, status: "seated", updatedAt: 300 }], e).list[0].history.at(-1).action).toBe("swapped tables with Ben" + PARTLY);
  });
  // The other party of a swap has a line of its own, and the same holds of it.
  it.each(["seated", "completed", "cancelled"])("the other party of a swap stays where it was once it is %s, and no line says it moved", (status) => {
    const b = row("b", { name: "Ben", tables: ["3"] });
    const swapped = change(b, { tables: ["7"] });
    const e = entry([a, b], [change(a, { tables: ["3"] }), swapped], "a");
    const there = { ...b, status, updatedAt: 300 };
    expect(applyKept([a, there], e).list[1]).toEqual(there);
    expect(applyKept([a, b], e).list[1].tables).toEqual(["7"]);
  });
  // Whoever was moved along was moved for Ana, by a swap or by the Optimiser (no line of its own).
  it.each([
    ["sits down", { status: "seated" }], ["leaves", { status: "completed" }], ["is cancelled", { status: "cancelled" }], ["is moved", { tables: ["9"] }],
  ])("nobody is moved for a party that %s there, and what else they were given goes in", (_, there) => {
    const b = row("b", { name: "Ben", tables: ["4"] }), c = row("c", { name: "Cleo", tables: ["5"] });
    const e = entry([a, b, c], [change(a, { tables: ["4", "5"] }), change(b, { tables: ["3"] }, "swapped"), { ...c, tables: ["7"], guestTags: ["vip"], guestTagsAt: 9 }], "a");
    const r = applyKept([theirs(there), b, c], e);
    expect(r.list.map((x) => x.tables.join("+"))).toEqual([(there.tables || a.tables).join("+"), "4", "5"]);
    expect([r.list[1], r.list[2].guestTags]).toEqual([b, ["vip"]]);
    expect(say(r)).toEqual([expect.stringMatching(/^Ana, 20:00: tables stayed /)]);
    // A change of hers that is not about her place holds nobody back.
    expect(applyKept([theirs({ notes: "nut allergy" }), b, c], e).list.map((x) => x.tables.join("+"))).toEqual(["4+5", "3", "7"]);
  });
  it("nor for one whose table was given away here by a delete that did not go in", () => {
    const b = row("b", { name: "Ben", tables: [] });
    const r = applyKept([theirs({ notes: "nut allergy" }), b], entry([a, b], [{ ...b, tables: a.tables }], "a"));
    expect([r.list.length, r.list[1].tables, say(r)]).toEqual([2, [], [expect.stringMatching(/^Ana, 20:00 was not deleted/)]]);
  });
  it("what else came along with somebody's change still goes in, a note there or not", () => {
    const b = row("b", { name: "Ben", tables: ["3"] });
    const e = entry([a, b], [change(a, { size: 4 }), { ...b, tables: ["7"], guestTags: ["vip"], guestTagsAt: 9 }], "a");
    expect(applyKept([a, { ...b, notes: "window", updatedAt: 300 }], e).list[1]).toMatchObject({ tables: ["7"], notes: "window", guestTags: ["vip"] });
    expect(applyKept([a, { ...b, status: "seated", updatedAt: 300 }], e).list[1]).toMatchObject({ tables: ["3"], guestTags: ["vip"] });
  });
  it("a party seated here and still growing on the other device is not two changes", () => {
    const seated = row("a", { status: "seated" });
    const grown = { ...seated, duration: 130, customDur: 130, updatedAt: 300 };
    const live = (b) => (b.status === "seated" ? { ...b, duration: 140, customDur: 140 } : b);
    const r = applyKept([grown], entry([seated], [change(seated, { status: "completed", duration: 100 })], "a"), live);
    expect([r.list[0].status, r.list[0].duration, r.told]).toEqual(["completed", 100, []]);
  });
});

describe("a booking that has gone, or was removed here", () => {
  const a = row("a"), b = row("b", { name: "Cleo" });
  it("a change to one deleted elsewhere does nothing, moves nobody, and says so", () => {
    const e = entry([a, b], [change(a, { size: 6 }), { ...b, tables: ["8"] }], "a");
    const list = [b], r = applyKept(list, e);
    expect(r.list).toBe(list);
    expect(say(r)).toEqual(["The change to Ana, 20:00 was not saved: the booking was deleted on another device."]);
  });
  it("one the Optimiser moved along, deleted elsewhere, is no change of anybody's to speak of", () => {
    const r = applyKept([a], entry([a, b], [change(a, { size: 6 }), { ...b, tables: ["8"] }], "a"));
    expect([r.list.map((x) => x.id + " " + x.size), r.told]).toEqual([["a 6"], []]);
  });
  it("one deleted here goes, unless somebody has worked on it since", () => {
    const e = entry([a, b], [b]);
    const list = [{ ...a, notes: "nut allergy", updatedAt: 300 }, b], r = applyKept(list, e);
    expect(r.list).toBe(list);
    expect(say(r)).toEqual(["Ana, 20:00 was not deleted: the booking was changed on another device since."]);
  });
  // v19.3.1: a party added there makes the Optimiser move others along, which nobody did to them.
  it("and a table the Optimiser gave it since is nobody's work, where one given by hand is", () => {
    const at = (more) => { const row = { ...a, tables: ["8"], updatedAt: 300, ...more }; return [applyKept([row, b], entry([a, b], [b])).list.length, deleteRefusal("a", [a, b])([row, b])]; };
    expect(at({})).toEqual([1, null]);
    const said = "Ana, 20:00 was not deleted: the booking was changed on another device since.";
    expect([at({ _manual: true, _locked: true }), at({ size: 6 })]).toEqual([[2, said], [2, said]]);
    // Seated on both devices, at two tables: somebody chose where she sits.
    const here = { ...a, status: "seated" }, there = { ...here, tables: ["8"], updatedAt: 300 };
    expect([applyKept([there, b], entry([here, b], [b])).list.length, deleteRefusal("a", [here, b])([there, b])]).toEqual([2, said]);
  });
});

describe("vouchers", () => {
  const v = (o) => sanitizeVoucher({ code: "ABCD2345", value: 50, remaining: 50, status: "open", issuedAt: 5, issuedBy: "me", updatedAt: 100, ...o }, "ABCD2345");
  const id = (x) => ({ ...x, id: x.code });
  const kept = (prev, next) => ({ node: "vouchers", rows: rowsBetween(prev.map(id), next.map(id)) });
  it("a redemption goes in, once", () => {
    const spent = applyRedemption(v(), "b1", 20, 60, "me"), e = kept([v()], [spent]);
    const once = applyKept([v()], e).list;
    expect(once[0]).toMatchObject({ remaining: 30 });
    expect("id" in once[0]).toBe(false);
    expect(applyKept(once, e).list).toBe(once);
  });
  it("a balance both devices moved stays theirs, and is said", () => {
    const list = [applyRedemption(v(), "b2", 40, 61, "ben")];
    const r = applyKept(list, kept([v()], [applyRedemption(v(), "b1", 20, 60, "me")]));
    expect(r.list).toBe(list);
    expect(say(r)[0]).toMatch(/^Voucher ABCD-?2345 was also changed on another device, and theirs was kept\./);
  });
  it("a number two devices issued is the other's, and is said", () => {
    const list = [v({ issuedAt: 7, value: 80, remaining: 80 })], r = applyKept(list, kept([], [v()]));
    expect(r.list).toBe(list);
    expect(say(r)[0]).toContain("another device issued one with the same number");
  });
});

describe("the waitlist and the blocks", () => {
  it.each(["waitlist", "tableBlocks"])("%s: what was added is added, what was removed is removed, whatever else is there", (node) => {
    const [x, y, z] = [{ id: "x" }, { id: "y" }, { id: "z" }];
    const e = { node, rows: rowsBetween([x], [y]) };
    const once = applyKept([x, z], e).list;
    expect(once).toEqual([z, y]);
    expect(applyKept(once, e).list).toBe(once);
  });
});

// What only App can do, read or lifted from its source.
describe("App", () => {
  const APP = appCode(), FLAT = APP.replace(/\s+/g, "");
  function logout(n, loose) {
    const did = [];
    const fns = compiler({ "outbox-store": { unsentState: () => ({ n, loose }) }, leave: { logOut: () => did.push("signed out"), logOutLosing: (uid) => did.push("out, and lose " + uid + "'s") } })(
      APP, ["askLogout", "doLogout"].map((f) => liftFunction(APP, f)),
      { uid: "u1", setConfirmLogout: (v) => did.push(v ? "ask about " + v.n : "close") });
    return { fns, did };
  }
  it("Log out goes straight out with nothing waiting, and asks with something, kept or not", () => {
    for (const [n, loose, first] of [[0, 0, "signed out"], [2, 0, "ask about 2"], [0, 1, "ask about 1"], [2, 1, "ask about 3"]]) {
      const { fns, did } = logout(n, loose);
      fns.askLogout();
      expect(did).toEqual([first]);
    }
    const { fns, did } = logout(2, 0);
    fns.doLogout();
    expect(did).toEqual(["close", "out, and lose u1's"]);
    expect(FLAT).toContain("onLogout={askLogout}");
  });
  // Whether the restaurant has WhatsApp is in settings/admin, and until that is read the
  // answer is no: a booking made from a chat was sent, and its chat never heard of it.
  it("sends what an earlier page left once every list is read, and which modules there are", () => {
    expect(FLAT).toContain("ready:function(){returnfirstLoadCount.current!==null&&blocksLoaded.current&&vouchersLoaded.current&&waitlistLoaded.current&&recurringLoaded.current&&adminLoaded.current&&(!whatsappOn||wa.conversationsLoaded.current);},");
  });
  it("hands each save what a later page has to do after it", () => {
    expect(FLAT).toContain("saveBookings(plan.next,false,{subject:plan.id,after:after,onLanded:function(){followBooking(after);}");
    expect(FLAT).toContain("saveBookings(plan.next,false,withMoney({subject:id,after:{moved:true},");
    expect(FLAT).toContain("plan&&plan.retime?{after:{moved:true}}:null");
    expect(FLAT).toContain("deleteReport(id,{skip:marks&&plan.skip?plan.skip:null,");
    expect(FLAT).toContain("follow:function(a,moved){actionsRef.current.followBooking(a,moved);}");
    expect(FLAT).toMatch(/viewActionsRef\.current=\{[^}]*settleMoney,followBooking,mergeCtx,/);
  });
  it("and never keeps Delete customer, whose erasures would die with the page", () => {
    const fn = liftFunction(APP, "deleteCustomer").replace(/\s+/g, "");
    expect(fn).toContain("saveBookings(plan.transform,false,{keep:false,onLanded:");
  });
});

describe("the words", () => {
  const T = (s) => s.replace(/\u00a0/g, " ");
  it("Patryk's, 2026-12-24", () => {
    expect(T(waitingText(2, 0))).toBe("2 changes are saved on this device and will be sent when the connection returns. You can close the app.");
    expect(T(waitingText(1, 0))).toBe("1 change is saved on this device and will be sent when the connection returns. You can close the app.");
    expect(waitingText(0, 0)).toBe("You can keep working. Changes are saved on this device and sent when the connection returns.");
    expect([reconnectText(0, 2), reconnectText(0, 0), reconnectText(2, 0)].map(T)).toEqual(["Connected again. 2 changes sent.", "Connected again.", "Connected again. Sending 2 changes…"]);
    expect(T(logoutText(2))).toBe("2 changes have not been sent yet. If you log out now, they are lost.");
    expect(T(logoutText(1))).toBe("1 change has not been sent yet. If you log out now, it is lost.");
  });
  it("never says the app can be closed over a change this device cannot keep", () => {
    for (const s of [waitingText(2, 1), waitingText(0, 1)]) {
      expect(s).not.toContain("You can close");
      expect(s).toContain("can't be kept if the app closes");
    }
  });
  it("names whose the others are, and an older version's", () => {
    expect(T(othersText([{ n: 1, name: "Ana" }, { n: 2, name: "Ben" }]))).toBe("1 change made by Ana on this device has not been sent. It goes when Ana signs in here. 2 changes made by Ben on this device have not been sent. They go when Ben signs in here.");
    expect(olderText(["Ana, 20:00"])).toBe("Ana, 20:00: made before the app was updated, and not sent yet.");
  });
});
