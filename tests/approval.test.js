// tests/approval.test.js — v19.0.0 phase 10: a manager's approval of one refused
// action on a PIN device (src/lib/approval.js, App's gate, the dialog's words).
//
// Three parts. The core, run: what can be approved and by whom, and how long an
// approval lasts. App's own gate, lifted out of the comment-stripped source and run
// with the real core (tests/lift.js): what a refusal becomes, what carries on, and
// that the NEXT action is refused again. Then the wiring, read from the source:
// every approvable refusal says what an approval carries on with, and every name it
// carries on with is one App hands over.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { liftFunction, compiler } from "./lift.js";
import * as approval from "../src/lib/approval.js";
import * as roles from "../src/lib/roles.js";
import * as day from "../src/lib/day.js";
import * as activity from "../src/lib/activity.js";
import * as bookingLogic from "../src/lib/booking-logic.js";
import * as bookingSave from "../src/lib/booking-save.js";
import * as deleteUndo from "../src/lib/delete-undo.js";
import * as pinStore from "../src/lib/pin-store.js";
import * as recurringLib from "../src/lib/recurring.js";
import { APPROVAL_TITLE, APPROVAL_OFFLINE, APPROVAL_NAMES, approvalLine, approvalErrorText } from "../src/lib/approval-copy.js";

const {
  APPROVABLE, approvable, APPROVAL_MS, approverUids, askOf, needText, approvalText, trackSurface,
  grantApproval, endApproval, approvalCovers, approvalVia, approvalLive, spendApproval, noteSurfaces,
  approvalState, subscribeApproval, justSpent,
} = approval;

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const APP = appCode();
const FLAT = APP.replace(/\s+/g, "");

const NOW = Date.UTC(2026, 10, 28, 20, 0, 0);
const V = { v: 1, salt: "x" }; // the core asks only whether there is one
const person = (uid, o) => ({ uid, email: uid + "@x.es", name: "", verifier: V, fails: 0, pausedUntil: 0, ...o });
const PEOPLE = {
  ana: person("ana", { name: "Ana" }),
  ben: person("ben", { name: "Ben" }),
  cas: person("cas", { name: "cas" }),
  zoe: person("zoe", { name: "Zoe" }),
};
// Ana is staff; Ben a manager; Cas an admin; Zoe staff granted one right.
const ROLES = [
  { uid: "ana", email: "ana@x.es", role: "staff" },
  { uid: "ben", email: "ben@x.es", role: "manager" },
  { uid: "cas", email: "cas@x.es", role: "admin" },
  { uid: "zoe", email: "zoe@x.es", role: "staff", extras: { bookingDelete: true } },
];
const canOf = (uid) => (cap) => roles.can(ROLES.find((r) => r.uid === uid) || null, cap, true);
const ask = (cap, o) => askOf({ cap, can: canOf("ana"), pinOn: true, online: true, people: PEOPLE, roles: ROLES, uid: "ana", now: NOW, ...o });

describe("what can be approved", () => {
  it("the service and money rights a refusal meets in a service, and Delete booking", () => {
    expect([...APPROVABLE]).toEqual([
      "bookingCreate", "bookingEdit", "bookingStatus", "bookingAssign", "tableBlock", "waitlistManage",
      "voucherRedeem", "voucherIssue", "voucherVoid", "bookingDelete",
    ]);
    expect(Object.isFrozen(APPROVABLE)).toBe(true);
  });
  it("each is a real capability, and no setting, data or admin right is one", () => {
    const byId = new Map(roles.CAPABILITIES.map((c) => [c.id, c]));
    for (const c of APPROVABLE) expect(byId.has(c), c).toBe(true);
    for (const c of roles.CAPABILITIES) {
      if (c.group === "config") expect(approvable(c.id), c.id).toBe(false);
    }
    for (const c of ["customerDelete", "dataExport", "settingsAdmin", "waCostView"]) expect(approvable(c), c).toBe(false);
    expect(approvable("nope")).toBe(false);
  });
  // The rules name every `enforced` right. Delete booking is the only approvable
  // one among them, which is why its write alone goes over the approver's
  // connection. A second one would need the same.
  it("Delete booking is the only one the database rules ask for", () => {
    const enforced = new Set(roles.CAPABILITIES.filter((c) => c.enforced).map((c) => c.id));
    expect(APPROVABLE.filter((c) => enforced.has(c))).toEqual(["bookingDelete"]);
  });
});

describe("who can approve", () => {
  it("everybody on the device who holds it, but the person asking, by name", () => {
    expect(approverUids(PEOPLE, ROLES, ["bookingDelete"], "ana")).toEqual(["ben", "cas", "zoe"]);
    expect(approverUids(PEOPLE, ROLES, ["bookingDelete"], "ben")).toEqual(["cas", "zoe"]);
  });
  it("who holds EVERY right asked for", () => {
    expect(approverUids(PEOPLE, ROLES, ["bookingDelete", "recurringManage"], "ana")).toEqual(["ben", "cas"]);
  });
  it("a denied right is not held, whatever the level grants", () => {
    const denied = ROLES.map((r) => (r.uid === "ben" ? { ...r, denies: { bookingDelete: true } } : r));
    expect(approverUids(PEOPLE, denied, ["bookingDelete"], "ana")).toEqual(["cas", "zoe"]);
  });
  it("somebody People does not list has the staff set", () => {
    expect(approverUids(PEOPLE, [], ["bookingDelete"], "ana")).toEqual([]);
    expect(approverUids(PEOPLE, [], ["bookingEdit"], "ana")).toEqual(["ben", "cas", "zoe"]);
    expect(approverUids(PEOPLE, undefined, ["bookingEdit"], "ana")).toEqual(["ben", "cas", "zoe"]);
  });
  it("somebody in People but not on the device is nobody here", () => {
    expect(approverUids({ ana: PEOPLE.ana }, ROLES, ["bookingDelete"], "ana")).toEqual([]);
    expect(approverUids(undefined, ROLES, ["bookingDelete"], "ana")).toEqual([]);
  });
  it("two people with one name keep one order, whatever order the device stores them in", () => {
    const twins = { p2: person("p2", { name: "Sam" }), p1: person("p1", { name: "sam" }) };
    const rows = [{ uid: "p1", role: "manager" }, { uid: "p2", role: "manager" }];
    expect(approverUids(twins, rows, ["bookingDelete"], "ana")).toEqual(["p1", "p2"]);
  });
});

describe("what a refusal becomes", () => {
  it("a question, for somebody on a PIN device whose right another person here holds", () => {
    expect(ask("bookingDelete")).toEqual({ need: ["bookingDelete"], lacks: ["bookingDelete"] });
  });
  it("the plain refusal off a PIN device, for a right nobody approves, and with nobody to ask", () => {
    expect(ask("bookingDelete", { pinOn: false })).toBe(null);
    expect(ask("settingsWrite")).toBe(null);
    expect(ask("bookingDelete", { people: { ana: PEOPLE.ana } })).toBe(null);
    expect(ask("bookingDelete", { roles: [] })).toBe(null);
  });
  it("offline it says so, and only where an approval was possible at all", () => {
    expect(ask("bookingDelete", { online: false })).toEqual({ offline: true });
    expect(ask("bookingDelete", { online: false, people: { ana: PEOPLE.ana } })).toBe(null);
    expect(ask("bookingDelete", { online: false, pinOn: false })).toBe(null);
    // Not known yet is not offline.
    expect(ask("bookingDelete", { online: undefined })).toEqual({ need: ["bookingDelete"], lacks: ["bookingDelete"] });
  });
  it("no pad for approvers who cannot type one: no PIN, or in a pause", () => {
    const stuck = { ana: PEOPLE.ana, ben: person("ben", { verifier: null }), cas: person("cas", { pausedUntil: NOW + 30000 }) };
    expect(ask("bookingDelete", { people: stuck })).toBe(null);
    // The pause over, the question is back.
    expect(ask("bookingDelete", { people: stuck, now: NOW + 30001 })).not.toBe(null);
  });
  it("`also` joins what the approver needs only where the person lacks it", () => {
    const noCreate = (cap) => cap !== "bookingCreate" && cap !== "waitlistManage";
    expect(ask("waitlistManage", { can: noCreate, also: ["bookingCreate"] }))
      .toEqual({ need: ["waitlistManage", "bookingCreate"], lacks: ["waitlistManage", "bookingCreate"] });
    const onlyWait = (cap) => cap !== "waitlistManage";
    expect(ask("waitlistManage", { can: onlyWait, also: ["bookingCreate"] }))
      .toEqual({ need: ["waitlistManage"], lacks: ["waitlistManage"] });
  });
  it("`must` is needed of the approver whatever the person holds, and named only where they lack it", () => {
    expect(ask("bookingDelete", { must: ["recurringManage"] }))
      .toEqual({ need: ["bookingDelete", "recurringManage"], lacks: ["bookingDelete", "recurringManage"] });
    const standing = (cap) => cap !== "bookingDelete";
    expect(ask("bookingDelete", { can: standing, must: ["recurringManage"] }))
      .toEqual({ need: ["bookingDelete", "recurringManage"], lacks: ["bookingDelete"] });
    // Zoe may delete and may not change a rule, so with only Zoe here: refused.
    expect(ask("bookingDelete", { people: { ana: PEOPLE.ana, zoe: PEOPLE.zoe }, must: ["recurringManage"] })).toBe(null);
  });
});

describe("the words", () => {
  it("a right as the app names it, and two of them in one sentence", () => {
    expect(needText(["bookingDelete"])).toBe("delete bookings");
    expect(needText(["waitlistManage", "bookingCreate"])).toBe("manage the waitlist and take bookings");
    expect(approvalText("Ben", ["bookingDelete"])).toBe("Approved by Ben: delete bookings");
  });
  it("the dialog says who can't, what, and what one PIN does", () => {
    expect(APPROVAL_TITLE).toBe("Approval needed");
    expect(approvalLine("Ana", "delete bookings", "Ben")).toBe("Ana can't delete bookings. Ben's PIN approves it this once.");
    // Nobody picked: what to do is the status line's, where offline takes its place.
    expect(approvalLine("Ana", "delete bookings", "")).toBe("Ana can't delete bookings.");
    expect(APPROVAL_NAMES).toBe("To approve it this once, tap your name and type your PIN.");
  });
  it("every answer `approveAs` gives has a sentence of its own", () => {
    expect(approvalErrorText({ error: "wrong", result: { fails: 1, paused: false } }, "Ben")).toMatch(/PIN/);
    expect(approvalErrorText({ error: "paused", left: 30000 }, "Ben")).toBe("Paused for 30\u00a0seconds after too many wrong tries.");
    expect(approvalErrorText({ error: "noPin" }, "Ben")).toBe("No PIN is set for Ben on this device.");
    expect(approvalErrorText({ error: "offline" }, "Ben")).toBe(APPROVAL_OFFLINE);
    expect(approvalErrorText({ error: "network" }, "Ben")).toBe(APPROVAL_OFFLINE);
    expect(approvalErrorText({ error: "signedOut" }, "Ben")).toContain("no longer holds Ben's sign-in");
    expect(approvalErrorText({ error: "gone" }, "Ben")).toBe("Ben is no longer on this device.");
    for (const junk of [{ error: "?" }, {}, null, undefined]) {
      expect(approvalErrorText(junk, "Ben")).toBe("Couldn't approve that. Please try again.");
    }
  });
});

describe("trackSurface: which surface an approval opened, and when it closed", () => {
  const T = (base, opened) => ({ base, opened });
  it("nothing has opened and nothing has closed: still waiting", () => {
    expect(trackSurface(T([], false), [])).toEqual({ track: T([], false), over: false });
    expect(trackSurface(T(["form"], false), ["form"])).toEqual({ track: T(["form"], false), over: false });
  });
  it("a surface outside the base opens, and closing it is the end", () => {
    const a = trackSurface(T([], false), ["form"]);
    expect(a).toEqual({ track: T([], true), over: false });
    expect(trackSurface(a.track, ["form", "kitchen"])).toEqual({ track: a.track, over: false });
    expect(trackSurface(a.track, ["kitchen"])).toEqual({ track: a.track, over: false });
    expect(trackSurface(a.track, [])).toEqual({ track: a.track, over: true });
  });
  it("opened from inside another: back to what it was asked from is the end", () => {
    const a = trackSurface(T(["form"], false), ["form", "del"]);
    expect(a.track.opened).toBe(true);
    expect(trackSurface(a.track, ["form"]).over).toBe(true);
  });
  it("one it was asked from closing with nothing opened is the end", () => {
    expect(trackSurface(T(["manual", "form"], false), ["form"]).over).toBe(true);
    expect(trackSurface(T(["manual"], false), []).over).toBe(true);
  });
  it("a hand-over in one commit (the confirm for the form) is not the end", () => {
    const a = trackSurface(T(["search"], false), ["form"]);
    expect(a).toEqual({ track: T(["search"], true), over: false });
  });
  it("an unchanged track is the same object, so nothing is published for it", () => {
    const t = T([], true);
    expect(trackSurface(t, ["form"]).track).toBe(t);
  });
});

describe("how long an approval lasts", () => {
  const G = { need: ["bookingDelete"], lacks: ["bookingDelete"] };
  const BEN = () => ({ name: "Ben", via: () => {} });
  const turn = () => new Promise((r) => queueMicrotask(r));
  beforeEach(() => {
    store.clear();
    pinStore.resetPinStore();
    pinStore.markUnlocked("ana");
    endApproval();
  });
  afterEach(() => { endApproval(); vi.useRealTimers(); });

  it("covers what was asked for and nothing else, and hands over the approver's write", () => {
    const by = BEN();
    expect(approvalCovers("bookingDelete")).toBe(false);
    grantApproval(G, by, []);
    expect(approvalCovers("bookingDelete")).toBe(true);
    expect(approvalCovers("bookingEdit")).toBe(false);
    expect(approvalVia("bookingDelete")).toBe(by.via);
    expect(approvalVia("bookingEdit")).toBe(null);
    expect(approvalLive()).toBe(true);
    expect(approvalState()).toEqual({ text: "Approved by Ben: delete bookings", opened: false });
  });

  it("the first write spends it: covered to the end of that turn, gone after it", async () => {
    grantApproval(G, BEN(), []);
    spendApproval();
    // One action can ask its right twice in one handler.
    expect(approvalCovers("bookingDelete")).toBe(true);
    expect(approvalLive(), "no longer worth saying").toBe(false);
    await turn();
    expect(approvalCovers("bookingDelete")).toBe(false);
    expect(approvalState()).toBe(null);
  });

  it("a spend that is heard late never ends the approval given after it", async () => {
    grantApproval(G, BEN(), []);
    spendApproval();
    grantApproval({ need: ["bookingEdit"], lacks: ["bookingEdit"] }, BEN(), []);
    await turn();
    expect(approvalCovers("bookingEdit")).toBe(true);
    // And the spent one's right did not ride along into it.
    expect(approvalCovers("bookingDelete")).toBe(false);
  });

  it("just spent: for the rights it covered, for a double tap's half second, on a clock nobody can set", async () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(5000);
    try {
      grantApproval({ need: ["bookingDelete", "recurringManage"], lacks: ["bookingDelete"] }, { name: "Ben" }, []);
      expect(justSpent("bookingDelete"), "in force is not spent").toBe(false);
      spendApproval();
      expect(justSpent("bookingDelete")).toBe(true);
      expect(justSpent("recurringManage")).toBe(true);
      expect(justSpent("bookingEdit")).toBe(false);
      await Promise.resolve();
      expect(justSpent("bookingDelete"), "once it has gone").toBe(true);
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(Date.now() - 3600000);
      clock.mockReturnValue(5499);
      expect(justSpent("bookingDelete")).toBe(true);
      clock.mockReturnValue(5500);
      expect(justSpent("bookingDelete"), "an hour taken off the device's clock").toBe(false);
    } finally { vi.useRealTimers(); clock.mockRestore(); }
  });
  it("one that ended unspent is no double tap", () => {
    const clock = vi.spyOn(performance, "now").mockReturnValue(50000);
    grantApproval({ need: ["voucherIssue"], lacks: ["voucherIssue"] }, { name: "Ben" }, []);
    endApproval();
    expect(justSpent("voucherIssue")).toBe(false);
    clock.mockRestore();
  });
  it("spending nothing is nothing", async () => {
    spendApproval();
    await turn();
    expect(approvalState()).toBe(null);
  });

  it("two approvals for one action add up, so they cannot ask for each other for ever", () => {
    grantApproval({ need: ["bookingStatus"], lacks: ["bookingStatus"] }, { name: "Ben", via: null }, []);
    grantApproval({ need: ["voucherRedeem"], lacks: ["voucherRedeem"] }, { name: "Cas", via: null }, []);
    expect(approvalCovers("bookingStatus")).toBe(true);
    expect(approvalCovers("voucherRedeem")).toBe(true);
    expect(approvalState().text).toBe("Approved by Cas: redeem vouchers");
  });

  it("a lock ends it, and so does another person", () => {
    grantApproval(G, BEN(), []);
    pinStore.lockNow({ reason: "manual", by: "Ana" });
    expect(approvalCovers("bookingDelete")).toBe(false);
    pinStore.markUnlocked("ana");
    grantApproval(G, BEN(), []);
    pinStore.markUnlocked("ben");
    expect(approvalCovers("bookingDelete")).toBe(false);
  });
  it("somebody else's wrong try, or a PIN set, is not a lock", () => {
    grantApproval(G, BEN(), []);
    pinStore.setPinVault({ people: {} });
    pinStore.setPinDevice({ id: "dev12345", name: "Bar tablet", since: 1 });
    expect(approvalCovers("bookingDelete")).toBe(true);
  });

  it("five minutes end it, by the timer", () => {
    vi.useFakeTimers();
    grantApproval(G, BEN(), []);
    vi.advanceTimersByTime(APPROVAL_MS - 1);
    expect(approvalCovers("bookingDelete")).toBe(true);
    vi.advanceTimersByTime(1);
    expect(approvalCovers("bookingDelete")).toBe(false);
    expect(approvalState()).toBe(null);
  });
  it("and by the clock, for a tablet that slept through the timer", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);
    grantApproval(G, BEN(), []);
    vi.setSystemTime(NOW + APPROVAL_MS);
    expect(approvalCovers("bookingDelete")).toBe(false);
    expect(approvalVia("bookingDelete")).toBe(null);
    expect(approvalLive()).toBe(false);
  });
  it("a second approval starts its own five minutes", () => {
    vi.useFakeTimers();
    grantApproval({ need: ["bookingStatus"], lacks: ["bookingStatus"] }, BEN(), []);
    vi.advanceTimersByTime(APPROVAL_MS - 1000);
    grantApproval({ need: ["voucherRedeem"], lacks: ["voucherRedeem"] }, BEN(), []);
    vi.advanceTimersByTime(2000);
    // The first one's timer does not end the second, and its right has run out.
    expect(approvalCovers("voucherRedeem")).toBe(true);
    expect(approvalCovers("bookingStatus")).toBe(false);
    vi.advanceTimersByTime(APPROVAL_MS);
    expect(approvalState()).toBe(null);
  });

  it("the surface it opened closing ends it, and the screen is told when one opens", () => {
    grantApproval({ need: ["bookingCreate"], lacks: ["bookingCreate"] }, BEN(), []);
    noteSurfaces([]);
    expect(approvalState().opened, "the dialog that asked is not a surface").toBe(false);
    noteSurfaces(["form"]);
    expect(approvalState()).toEqual({ text: "Approved by Ben: take bookings", opened: true });
    expect(approvalCovers("bookingCreate")).toBe(true);
    noteSurfaces([]);
    expect(approvalState()).toBe(null);
    expect(approvalCovers("bookingCreate")).toBe(false);
  });
  // Measured: the second approval took the form for something it was asked FROM, so
  // the picker closing ended both, and Save asked for the edit's right again.
  it("a second approval inside what the first opened keeps it until that closes", () => {
    grantApproval({ need: ["bookingEdit"], lacks: ["bookingEdit"] }, BEN(), []);
    noteSurfaces(["form"]);
    noteSurfaces(["form", "manual"]);
    grantApproval({ need: ["bookingAssign"], lacks: ["bookingAssign"] }, BEN(), ["form", "manual"]);
    noteSurfaces(["form"]);
    expect(approvalCovers("bookingEdit"), "Save still has it").toBe(true);
    noteSurfaces([]);
    expect(approvalState()).toBe(null);
  });
  it("and where what the first opened had closed by the second ask, both wait for the action", () => {
    grantApproval({ need: ["bookingStatus"], lacks: ["bookingStatus"] }, BEN(), ["quick"]);
    noteSurfaces(["voucher"]);
    grantApproval({ need: ["voucherRedeem"], lacks: ["voucherRedeem"] }, BEN(), []);
    noteSurfaces([]);
    expect(approvalCovers("bookingStatus")).toBe(true);
    expect(approvalCovers("voucherRedeem")).toBe(true);
    expect(approvalState().opened).toBe(false);
  });
  it("surfaces with no approval in force are nothing", () => {
    noteSurfaces(["form"]);
    noteSurfaces([]);
    expect(approvalState()).toBe(null);
  });

  it("the screen hears each change once, and one object until the next", () => {
    const heard = [];
    const off = subscribeApproval(() => heard.push(approvalState()));
    grantApproval(G, BEN(), []);
    const first = approvalState();
    expect(approvalState()).toBe(first);
    noteSurfaces([]);
    expect(approvalState(), "nothing changed").toBe(first);
    noteSurfaces(["del"]);
    noteSurfaces(["del", "kitchen"]);
    endApproval();
    endApproval();
    off();
    grantApproval(G, BEN(), []);
    expect(heard).toEqual([
      { text: "Approved by Ben: delete bookings", opened: false },
      { text: "Approved by Ben: delete bookings", opened: true },
      null,
    ]);
  });
});

// ── App's gate, run ──────────────────────────────────────────────────────────
// `refused`, what it hands the dialog, and the dialog's answer, out of App and
// compiled with the real core. The booking actions around it are stubs, except
// Delete, which is App's own: it is the one that leaves over another connection.
describe("App's gate", () => {
  const LIFTED = ["refused", "askAbout", "later", "laterOn", "approved", "flashRefusal", "deleteRefused", "weekReturns", "requestDelete", "delBooking"]
    .map((n) => liftFunction(APP, n));
  const compile = compiler({
    approval, roles, day, activity, "booking-logic": bookingLogic, "booking-save": bookingSave, "delete-undo": deleteUndo, "pin-store": pinStore, recurring: recurringLib,
  });
  const TODAY = day.todayStr();
  const bk = (id, o) => ({
    id, name: "López", phone: "", date: TODAY, time: "20:00", scheduledTime: "20:00", size: 2, duration: 90,
    originalDuration: 90, status: "confirmed", tables: ["3"], notes: "", voucherCode: "", guestTags: [], guestTagsAt: 0, history: [], ...o,
  });

  // One device: Ana signed in, Ben and Cas here too, roles enforced.
  function gate(o) {
    const opts = { uid: "ana", pinOn: true, online: true, bookings: [bk("b1")], surfaces: [], ...o };
    const h = { said: [], asked: null, calls: [], via: [], sent: [], landings: [], logged: [] };
    const env = {
      can: opts.can || canOf(opts.uid), uid: opts.uid, roles: ROLES, pinOn: opts.pinOn, pinOnline: opts.online,
      bookings: opts.bookings,
      setApproveAsk: (v) => { h.asked = v; },
      flashPerm: (m) => h.said.push(m),
      modalStack: opts.surfaces.map((id) => ({ id, payload: true })),
      actionsRef: { current: {} },
      viewDate: TODAY, tableBlocks: [], autoOptimizer: false, vouchersOn: false, vouchersByCode: {},
      today: TODAY, recurring: { rules: opts.rules || [] },
      redeemAskedRef: { current: false }, generalSettings: { undoSecs: 10 }, editId: null,
      setConfirmDel: (v) => h.calls.push("confirmDel " + v),
      setVoucherBack: () => h.calls.push("voucherBack"),
      setWriteWarning: (t) => h.calls.push("warning " + t),
      setShowForm: (v) => h.calls.push("showForm " + v),
      addSkipDate: (ruleId, date, silent, via) => {
        h.calls.push("skip " + ruleId + " " + (date === TODAY ? "today" : date) + " " + silent + " " + (via ? "via" : "own"));
        return true;
      },
      saveBookings: (next, silent, report) => {
        const post = next(opts.bookings);
        h.calls.push("save " + (post.map((b) => b.id).join(",") || "nothing") + " " + (report && report.via ? "via" : "own"));
        h.sent.push({ silent, report });
        if (!silent) approval.spendApproval();
        return true;
      },
      flash: (k) => h.calls.push("flash " + k),
      deleteReport: (id, more) => Object.assign({ subject: id }, more),
      undoDelta: (prev, post) => prev.filter((b) => !post.some((x) => x.id === b.id)),
      armUndo: (snaps, id, kind) => { h.calls.push("undo " + kind + " " + snaps.map((s) => s.id).join(",")); return "pill"; },
      withdrawUndo: (pill) => h.calls.push("withdraw " + pill),
    };
    // The dialog's answer reads the ask React holds.
    Object.defineProperty(env, "approveAsk", { get: () => h.asked, enumerable: true });
    h.build = () => {
      const fn = compile(APP, LIFTED, { ...env, approveAsk: h.asked });
      env.actionsRef.current = { ...fn, bookings: env.bookings };
      return fn;
    };
    h.fn = h.build();
    // The rows as they are once the dialog has been answered.
    h.bookingsNow = (list) => { env.bookings = list; env.actionsRef.current = { ...env.actionsRef.current, bookings: list }; };
    // Ben types their PIN: the dialog's `onApproved`, in a render of its own. `logged`
    // is how much the action had done when the approver's line was written.
    h.approve = (name) => {
      h.build().approved({
        name: name || "Ben",
        log: () => h.logged.push(h.calls.length + h.said.length),
        via: (node, patch) => { h.via.push([node, patch]); },
      });
    };
    return h;
  }
  const turn = () => new Promise((r) => queueMicrotask(r));
  // The arm guard's clock, for `justSpent`: each test starts well clear of the last.
  let clock, at = 1000;

  beforeEach(() => {
    at += 10000;
    clock = vi.spyOn(performance, "now").mockReturnValue(at);
    store.clear();
    pinStore.resetPinStore();
    pinStore.setPinDevice({ id: "dev12345", name: "Bar tablet", since: 1 });
    pinStore.setPinVault({ people: { ana: person("ana", { name: "Ana", verifier: GOOD }), ben: person("ben", { name: "Ben", verifier: GOOD }), cas: person("cas", { name: "Cas", verifier: GOOD }) } });
    pinStore.markUnlocked("ana");
    endApproval();
  });
  afterEach(() => { endApproval(); clock.mockRestore(); });

  it("the people it asks are the device's own, whole enough to have a PIN", () => {
    expect(Object.keys(pinStore.pinState().vault.people).sort()).toEqual(["ana", "ben", "cas"]);
    expect(pinStore.pinState().vault.people.ben.verifier).not.toBe(null);
  });

  it("somebody who may is not asked, and nothing is said", () => {
    const h = gate({ uid: "ben" });
    expect(h.fn.refused("bookingDelete", { again: () => {} })).toBe(false);
    expect(h.asked).toBe(null);
    expect(h.said).toEqual([]);
  });
  it("a refusal with nothing to carry on with is only said", () => {
    const h = gate();
    expect(h.fn.refused("bookingDelete")).toBe(true);
    expect(h.asked).toBe(null);
    expect(h.said).toEqual([{ text: "You don't have permission to delete bookings." }]);
  });
  it("with one, it is asked, and not refused: no toast, and the caller still stops", () => {
    const h = gate();
    const again = () => {};
    expect(h.fn.refused("bookingDelete", { again, about: "x" })).toBe("asked");
    expect(h.said).toEqual([]);
    expect(h.asked).toMatchObject({ cap: "bookingDelete", need: ["bookingDelete"], lacks: ["bookingDelete"], about: "x", again });
  });
  it("offline it is refused, and says approvals need a connection", () => {
    const h = gate({ online: false });
    expect(h.fn.refused("bookingDelete", { again: () => {} })).toBe(true);
    expect(h.asked).toBe(null);
    expect(h.said).toEqual([{ text: "You don't have permission to delete bookings. Approvals need a connection." }]);
  });
  it("on a device with no PIN login it is the refusal it always was", () => {
    const h = gate({ pinOn: false });
    expect(h.fn.refused("bookingDelete", { again: () => {} })).toBe(true);
    expect(h.said).toEqual([{ text: "You don't have permission to delete bookings." }]);
  });

  it("what it is about: the guest on screen, and a token, the day and the time for the log", () => {
    const h = gate({ bookings: [bk("b1", { time: "20:20", scheduledTime: "20:00" })] });
    const a = h.fn.askAbout("b1");
    expect(a.booking).toBe("b1");
    expect(a.detail).toBe("{b:b1} · " + TODAY + " 20:00");
    expect(a.detail, "no guest's name is stored").not.toContain("López");
    expect(a.about).toBe("López · " + day.formatDay(TODAY) + " 20:00");
    expect(h.fn.askAbout("gone")).toEqual({});
  });

  it("a delete: the confirm opens once approved, the delete goes over the approver's connection, and the next is asked again", async () => {
    const h = gate({ bookings: [bk("b1"), bk("b2", { tables: ["4"] })] });
    h.fn.requestDelete("b1");
    expect(h.calls).toEqual([]);
    expect(h.asked.cap).toBe("bookingDelete");
    h.approve();
    expect(h.asked).toBe(null);
    expect(h.said).toEqual([{ text: "Approved by Ben: delete bookings", good: true }]);
    expect(h.calls).toEqual(["confirmDel b1"]);
    // The confirm's Delete.
    noteSurfaces(["del"]);
    expect(h.build().delBooking("b1")).toBe(true);
    expect(h.calls.slice(1)).toEqual(["save b2 via", "confirmDel null"]);
    // Nothing is offered back until it lands.
    h.sent[0].report.onLanded();
    expect(h.calls.slice(3)).toEqual(["flash saved", "undo delete b1"]);
    await turn();
    clock.mockReturnValue(performance.now() + 600);
    expect(h.build().delBooking("b2")).toBe(false);
    expect(h.asked.cap, "the second delete is a question of its own").toBe("bookingDelete");
    expect(h.sent).toHaveLength(1);
  });
  // Measured shape: `Overlay` takes taps for its 260 ms exit, so the second tap of a
  // double tap on the confirm's Delete arrives with the approval already spent.
  it("the second tap of a double tap asks nothing and says nothing", async () => {
    const h = gate();
    h.fn.requestDelete("b1");
    h.approve();
    const confirm = h.build();
    expect(confirm.delBooking("b1")).toBe(true);
    await turn();
    h.said.length = 0;
    expect(confirm.delBooking("b1")).toBe(false);
    expect(h.asked).toBe(null);
    expect(h.said).toEqual([]);
    expect(h.sent).toHaveLength(1);
  });
  it("somebody who may deletes exactly as before: their own connection, Undo at the dispatch", () => {
    const h = gate({ uid: "ben", bookings: [bk("b1")] });
    expect(h.fn.delBooking("b1")).toBe(true);
    expect(h.calls).toEqual(["save nothing own", "confirmDel null", "flash saved", "undo delete b1"]);
    // `deleteReport`, with nobody else's connection. Should the delete not go in after all, its
    // own pill goes with it (v19.3.1).
    expect(h.sent[0].report).toEqual({ subject: "b1", skip: null, onDiscarded: expect.any(Function) });
    h.sent[0].report.onDiscarded();
    expect(h.calls.at(-1)).toBe("withdraw pill");
  });
  it("a landing later than the pill would have lasted offers nothing", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const h = gate();
      h.fn.delBooking("b1");
      h.approve();
      expect(h.sent).toHaveLength(1);
      vi.setSystemTime(Date.now() + 11000);
      h.sent[0].report.onLanded();
      expect(h.calls.filter((c) => /^undo|^flash/.test(c))).toEqual([]);
    } finally { vi.useRealTimers(); }
  });
  it("a standing week: asked of somebody who also holds standing bookings, and its skip goes first, the same way", () => {
    const h = gate({ bookings: [bk("b1", { recurringId: "R", recurringDate: TODAY })] });
    h.fn.delBooking("b1");
    expect(h.asked.need).toEqual(["bookingDelete", "recurringManage"]);
    expect(h.asked.lacks).toEqual(["bookingDelete", "recurringManage"]);
    h.approve();
    expect(h.calls).toEqual(["skip R today true via", "save nothing via", "confirmDel null"]);
  });
  it("and a person who may delete a standing week writes both themself", () => {
    const h = gate({ uid: "ben", bookings: [bk("b1", { recurringId: "R", recurringDate: TODAY })] });
    h.fn.delBooking("b1");
    expect(h.calls.slice(0, 2)).toEqual(["skip R today true own", "save nothing own"]);
  });
  // Somebody who may delete bookings and not manage standing ones: the database
  // refuses their skip mark, so the generator made the week again.
  describe("a standing booking's week, by somebody who may only delete", () => {
    const ONLY_DELETE = (cap) => cap !== "recurringManage";
    const RULE = { id: "R", active: true, startDate: "2020-01-01", skipDates: [] };
    const week = (o) => [bk("s", { recurringId: "R", recurringDate: TODAY, ...o })];
    it("is refused, naming the right, where nobody here can approve it", () => {
      const h = gate({ pinOn: false, can: ONLY_DELETE, bookings: week(), rules: [RULE] });
      expect(h.fn.delBooking("s")).toBe(false);
      expect(h.fn.requestDelete("s")).toBe(undefined);
      expect(h.calls).toEqual([]);
      expect(h.said.map((m) => m.text)).toEqual(Array(2).fill("This is one week of a standing booking. You don't have permission to manage standing bookings."));
    });
    it("asks a manager who may both, for the right that is missing, and both writes are theirs", () => {
      const h = gate({ can: ONLY_DELETE, bookings: week(), rules: [RULE] });
      h.fn.requestDelete("s");
      expect(h.asked).toMatchObject({ cap: "bookingDelete", need: ["bookingDelete", "recurringManage"], lacks: ["recurringManage"] });
      expect(h.said).toEqual([]);
      h.approve();
      expect(h.said.map((m) => m.text)).toEqual(["Approved by Ben: manage standing bookings"]);
      h.build().delBooking("s");
      expect(h.calls.filter((c) => /^(skip|save)/.test(c))).toEqual(["skip R today true via", "save nothing via"]);
    });
    it("says it needs a connection when it could have asked", () => {
      const h = gate({ can: ONLY_DELETE, online: false, bookings: week(), rules: [RULE] });
      h.fn.requestDelete("s");
      expect(h.said[0].text).toBe("This is one week of a standing booking. You don't have permission to manage standing bookings. Approvals need a connection.");
    });
    it.each([
      ["its rule is gone", week(), []],
      ["it is in the past", week({ recurringDate: "2021-03-01" }), [RULE]],
      ["its date is skipped already", week(), [{ ...RULE, skipDates: [TODAY] }]],
    ])("goes as any booking does when %s: it cannot come back, and no mark is written", (_, bookings, rules) => {
      const h = gate({ can: ONLY_DELETE, bookings, rules });
      h.fn.delBooking("s");
      expect(h.asked).toBe(null);
      expect(h.said).toEqual([]);
      expect(h.calls.filter((c) => /^(skip|save)/.test(c))).toEqual(["save nothing own"]);
    });
    it("somebody who may do neither is told both", () => {
      const h = gate({ pinOn: false, can: (c) => c !== "recurringManage" && c !== "bookingDelete", bookings: week(), rules: [RULE] });
      h.fn.delBooking("s");
      expect(h.said[0].text).toBe("You don't have permission to delete bookings and manage standing bookings.");
    });
  });
  // Ben's approval of a plain delete, and then the person turns to a standing week
  // whose approver must hold two rights: one of them is not covered, so it asks.
  it("an approval for one right does not cover an action that needs two", () => {
    const h = gate({ bookings: [bk("b1"), bk("s", { recurringId: "R", recurringDate: TODAY })] });
    grantApproval({ need: ["bookingDelete"], lacks: ["bookingDelete"] }, { name: "Ben", via: () => {} }, []);
    expect(h.fn.delBooking("s")).toBe(false);
    expect(h.asked.need).toEqual(["bookingDelete", "recurringManage"]);
    expect(h.calls).toEqual([]);
  });

  // Complete them & seat: one write for the parties leaving, then the seat, which
  // asks the same right in the same handler. The second tap of a double tap is a
  // turn later, so the first must be let through.
  it("one action asking its right twice, with a write between, is let through", async () => {
    const h = gate();
    grantApproval({ need: ["bookingStatus"], lacks: ["bookingStatus"] }, { name: "Ben", via: () => {} }, []);
    const fn = gate({ can: (cap) => cap !== "bookingStatus" }).fn;
    expect(fn.refused("bookingStatus", { again: () => {} })).toBe(false);
    spendApproval();
    expect(fn.refused("bookingStatus", { again: () => {} })).toBe(false);
    await turn();
    expect(fn.refused("bookingStatus", { again: () => {} })).toBe("asked");
    expect(h.asked).toBe(null);
  });

  it("the action carries on as the app is THEN, with the row as it is then, or not at all", () => {
    const h = gate();
    const seen = [];
    const again = h.fn.laterOn("b1", (A, now) => seen.push(now.name));
    const env = h.build();
    expect(typeof env.later("delBooking", "b1")).toBe("function");
    again();
    expect(seen).toEqual(["López"]);
    h.bookingsNow([]);
    again();
    expect(seen).toEqual(["López"]);
  });
  // v19.0.0 /code-review: the PIN takes seconds, and the booking or the guest's
  // request can go in them.
  it("with nothing left to approve: nothing granted, nothing logged, and it says why", () => {
    const h = gate();
    h.fn.requestDelete("b1");
    h.bookingsNow([]);
    h.approve();
    expect(h.said).toEqual([{ text: "This booking was deleted on another device." }]);
    expect([h.asked, h.calls, h.logged]).toEqual([null, [], []]);
    expect(approvalState()).toBe(null);
    expect(approvalCovers("bookingDelete")).toBe(false);
  });
  it("what else an action may be about is asked then too, whatever it was at the tap", () => {
    for (const [why, said] of [["This request is no longer open.", ["This request is no longer open."]], ["", ["Approved by Ben: take bookings"]]]) {
      const h = gate({ can: (cap) => cap !== "bookingCreate" });
      let now = "never asked";
      const ran = [];
      h.fn.refused("bookingCreate", { again: () => ran.push("ran"), gone: () => now });
      expect(h.asked, "not at the tap").not.toBe(null);
      now = why;
      h.approve();
      expect(h.said.map((m) => m.text)).toEqual(said);
      expect([ran.length, h.logged.length]).toEqual(why ? [0, 0] : [1, 1]);
      endApproval();
    }
  });
  it("the approver's line is written before anything the action does", () => {
    const h = gate();
    h.fn.requestDelete("b1");
    h.approve();
    expect(h.calls).toEqual(["confirmDel b1"]);
    expect(h.logged, "before the pill and the action").toEqual([0]);
  });
  it("what the action itself says replaces the pill, so the pill is raised first", () => {
    const h = gate();
    h.fn.refused("bookingDelete", { again: () => h.build().flashRefusal("Table 3 is blocked then.") });
    h.approve();
    expect(h.said.map((m) => m.text)).toEqual(["Approved by Ben: delete bookings", "Table 3 is blocked then."]);
  });
  it("an answer with no question open does nothing", () => {
    const h = gate();
    h.approve();
    expect(h.said).toEqual([]);
    expect(approvalState()).toBe(null);
  });
  it("the surfaces open when it was asked are its base, the dialog left out", () => {
    const h = gate({ surfaces: ["form", "approve"] });
    h.fn.requestDelete("b1");
    h.approve();
    noteSurfaces(["form"]);
    expect(approvalCovers("bookingDelete"), "back on the form it was asked from").toBe(true);
    noteSurfaces(["form", "del"]);
    noteSurfaces(["form"]);
    expect(approvalCovers("bookingDelete"), "the confirm closed").toBe(false);
  });
});

// A check value whole enough for the store to keep (the core never reads into it).
const GOOD = await (await import("../src/lib/pin.js")).makeVerifier("4821", { rounds: 10000 });

// ── The wiring ───────────────────────────────────────────────────────────────
describe("every approvable refusal in App says what an approval carries on with", () => {
  // Each call's arguments, with balanced brackets (a string's are skipped by the
  // quotes: none of these calls holds one with a bracket in it).
  function calls() {
    const out = [];
    const re = /\brefused\("([A-Za-z]+)"/g;
    let m;
    while ((m = re.exec(APP)) !== null) {
      let depth = 0, i = m.index + "refused".length;
      for (; i < APP.length; i++) {
        if (APP[i] === "(") depth++;
        else if (APP[i] === ")" && --depth === 0) break;
      }
      out.push({ cap: m[1], text: APP.slice(m.index, i + 1) });
    }
    return out;
  }
  const all = calls();
  // Where each approvable right is asked. A gate that goes away fails here by name,
  // and a new one is added on purpose. `settingsUndo`'s voidVoucher is an arrow in a
  // list, so it is filed under the function above it.
  it("every one of them, by the function that asks", () => {
    const asked = [];
    for (const m of APP.matchAll(/\brefused\("([A-Za-z]+)"/g)) {
      if (!approvable(m[1])) continue;
      const names = [...APP.slice(0, m.index).matchAll(/function ([A-Za-z]+)\(/g)];
      asked.push(names[names.length - 1][1] + " " + m[1]);
    }
    expect(asked.sort()).toEqual([
      "addBlock tableBlock", "addDraftToWaitlist waitlistManage", "addFormToWaitlist waitlistManage",
      "addWalkinToWaitlist voucherVoid", "addWalkinToWaitlist waitlistManage", "assignFromPicker bookingAssign",
      "bookAgain bookingCreate", "bookFromWaitlist bookingCreate", "bookFromWaitlist waitlistManage",
      "carryAsked bookingEdit", "clearAndSeat bookingStatus", "deleteRefused bookingDelete", "doSaveEdit bookingEdit",
      "doSaveNew bookingCreate", "doSaveWalkin bookingCreate", "dropOnTable bookingAssign", "forceReshuffle bookingAssign",
      "issueFromSettings voucherIssue", "openEdit bookingEdit", "openNewWith bookingCreate", "openReshuffle bookingAssign",
      "openSettle voucherRedeem", "openWalkin bookingCreate", "reassignBooking bookingAssign", "removeBlock tableBlock",
      "removeWaiting waitlistManage", "retimeBooking bookingEdit", "saveCustomerTag bookingEdit", "saveWalkin bookingCreate",
      "settleAsked voucherRedeem", "settleBackAsked voucherRedeem", "unlockBooking bookingAssign", "updateStatus bookingStatus",
    ]);
  });
  it("Book from the waitlist asks for both rights at once, and for the row as it is then", () => {
    const seen = [];
    const env = {
      refused: (cap, how) => { seen.push([cap, how.also, how]); return seen.length > 1; },
      actionsRef: { current: { waitlist: [{ id: "w1", name: "now" }], bookFromWaitlist: (w) => seen.push(["booked", w.name]) } },
      waitAvail: {}, openForm: () => {}, setEditId: () => {}, setError: () => {}, setSwapAffected: () => {}, setShowForm: () => {}, setShowWaitlist: () => {},
      pendingWaitlistRef: { current: null }, EMPTY_FORM: {}, cleanTagIds: (x) => x, knownTagIds: () => [], tagList: {},
    };
    const fn = compiler({ "booking-save": bookingSave })(APP, ["bookFromWaitlist", "waitingGone"].map((n) => liftFunction(APP, n)), env);
    fn.bookFromWaitlist({ id: "w1", name: "then" });
    expect(seen.map((s) => s[2].gone()), "still waiting").toEqual(["", ""]);
    expect(seen.map((s) => s.slice(0, 2))).toEqual([["waitlistManage", ["bookingCreate"]], ["bookingCreate", undefined]]);
    seen[0][2].again();
    expect(seen[2]).toEqual(["booked", "now"]);
    env.actionsRef.current.waitlist = [];
    seen[0][2].again();
    expect(seen, "and nothing for a party that has gone").toHaveLength(3);
    expect(seen.slice(0, 2).map((s) => s[2].gone())).toEqual(Array(2).fill("This party is no longer on the waitlist."));
  });
  it("finds them", () => {
    expect(all.length).toBeGreaterThan(30);
    expect(new Set(all.map((c) => c.cap))).toContain("settingsWrite");
  });
  it("with `again`", () => {
    // Two deliberate exceptions, both in Settings, where the control is already
    // withheld from somebody without the right: a guest's tags in Customers (the
    // chips are disabled) and the hook behind them.
    const bare = all.filter((c) => approvable(c.cap) && !/again:|Object\.assign\(\{again/.test(c.text)).map((c) => c.cap);
    expect(bare).toEqual(["bookingEdit"]);
    expect(FLAT).toContain('functionsaveCustomerTag(');
    const at = FLAT.indexOf('refused("bookingEdit"))');
    expect(FLAT.slice(FLAT.lastIndexOf("function", at), at)).toContain("functionsaveCustomerTag(");
  });
  it("and a right nobody can approve never carries one", () => {
    expect(all.filter((c) => !approvable(c.cap) && /again:/.test(c.text))).toEqual([]);
  });
  it("every approvable right is asked somewhere, so the list names nothing dead", () => {
    const asked = new Set(all.map((c) => c.cap));
    expect(APPROVABLE.filter((c) => !asked.has(c))).toEqual([]);
  });
  it("every name an approval carries on with is one App hands over", () => {
    const at = APP.indexOf("viewActionsRef.current={");
    const handed = new Set(APP.slice(at + "viewActionsRef.current={".length, APP.indexOf("};", at)).split(",").map((s) => s.trim().split(":")[0].trim()));
    const named = new Set();
    for (const m of APP.matchAll(/\blater\("([A-Za-z]+)"/g)) named.add(m[1]);
    for (const m of APP.matchAll(/\bA\.([A-Za-z]+)\(/g)) named.add(m[1]);
    for (const m of APP.matchAll(/\bactionsRef\.current\.([A-Za-z]+)\b/g)) named.add(m[1]);
    for (const m of read("hooks/useWhatsApp.js").matchAll(/\blater\("([A-Za-z]+)"/g)) named.add(m[1]);
    // `deleteRefused` takes its door as an argument.
    for (const m of APP.matchAll(/deleteRefused\(id,"([A-Za-z]+)"\)/g)) named.add(m[1]);
    expect(named.size).toBeGreaterThan(20);
    expect([...named].filter((n) => !handed.has(n))).toEqual([]);
  });
  it("the actions are read as they are after the last commit, from a ref above every handler", () => {
    expect(APP).toMatch(/const actionsRef=useRef\(\{\}\);/);
    expect(APP.indexOf("const actionsRef=")).toBeLessThan(APP.indexOf("function bookFromWaitlist("));
    expect(FLAT).toContain("useLayoutEffect(function(){actionsRef.current=viewActionsRef.current;});");
    expect(FLAT.indexOf("useLayoutEffect(function(){actionsRef.current=")).toBeGreaterThan(FLAT.indexOf("viewActionsRef.current={openNew"));
  });
});

describe("an approval ends with the screen it belongs to", () => {
  it("App tells it every change of the modals, before the paint, but not under its own dialog", () => {
    expect(FLAT).toContain('useLayoutEffect(function(){constids=modalStack.map(function(e){returne.id;});if(ids.indexOf("approve")<0)noteSurfaces(ids);},[modalStack]);');
  });
  it("and BookingApp going away ends it", () => {
    expect(FLAT).toContain("useEffect(function(){returnendApproval;},[]);");
  });
  it("the pill: over what it opened, else in the toast slot while nothing is open", () => {
    expect(APP).toContain("<RefusalToast msg={permMsg} approved={!!approval&&modalStack.length>0} />");
    expect(APP).toContain('approval={approval&&!approval.opened&&!modalStack.length?approval.text:""}');
  });
  it("the store is read with a server snapshot, so the first render works anywhere", () => {
    expect(APP).toContain("useSyncExternalStore(subscribeApproval,approvalState,approvalState)");
  });
});

// v19.3.0 (#1): nor what a page that has gone left on the device, sent by the next one
// (`again`, `kept`): it was approved, or needed no approval, when it was made.
describe("what spends it: a person's own write, where it is sent, and nothing else", () => {
  const spends = (rel) => (read(rel).match(/spendApproval\(\)/g) || []).length;
  it("the bookings, the blocks, the waitlist and the vouchers", () => {
    expect(spends("hooks/usePersistence.js")).toBe(3);
    expect(spends("hooks/useWaitlist.js")).toBe(1);
    expect(spends("hooks/useVouchers.js")).toBe(1);
  });
  it("each behind its own silence test, after every refusal above it", () => {
    const wait = read("hooks/useWaitlist.js"), vouch = read("hooks/useVouchers.js");
    expect(wait).toContain("if(!isSilent&&!again) spendApproval();");
    expect(wait.indexOf("if(!isSilent&&!again) spendApproval();")).toBeGreaterThan(wait.indexOf("setWaitlist(computed);"));
    expect(wait.indexOf("if(!isSilent&&!again) spendApproval();")).toBeLessThan(wait.indexOf('writeWithRev("waitlist"'));
    expect(vouch).toContain("if (!isSilent && !kept) spendApproval();");
    // Not for a double tap swallowed as a duplicate: nothing was written.
    expect(vouch.indexOf("if (isDuplicatePatch(")).toBeGreaterThan(-1);
    expect(vouch.indexOf("if (!isSilent && !kept) spendApproval();")).toBeGreaterThan(vouch.indexOf("if (isDuplicatePatch("));
  });
});

describe("boot and the bundle", () => {
  it("the core is boot code: it imports no log, no vault and no Firebase", () => {
    const src = read("lib/approval.js");
    const from = [...src.matchAll(/from "([^"]+)"/g)].map((m) => m[1]);
    expect(from.sort()).toEqual(["./arm-guard", "./lock-screen", "./pin-store", "./roles"]);
  });
  it("only the lazy dialog reads its sentences and the vault's approval", () => {
    expect(APP).not.toContain("approval-copy");
    expect(APP).not.toMatch(/from "\.\/lib\/pin-vault"/);
    expect(APP).toContain('lazyChunk(function(){return import("./components/ApprovalModal");},"Approval")');
  });
  // pin-self.test.js's idiom: what dist/index.html loads is the startup bundle.
  const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
  const html = existsSync(DIST + "index.html") ? readFileSync(DIST + "index.html", "utf8") : null;
  const boot = html ? [...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]) : [];
  it.runIf(boot.length > 0)("none of the dialog's sentences is in the startup bundle, and they are in a lazy chunk", () => {
    const words = ["Approval needed", "To approve it this once", "Approvals need one."];
    for (const f of boot) {
      const js = readFileSync(DIST + f, "utf8");
      for (const w of words) expect(js.includes(w), f + ": " + w).toBe(false);
    }
    const all = readdirSync(DIST + "assets").filter((f) => f.endsWith(".js")).map((f) => readFileSync(DIST + "assets/" + f, "utf8"));
    for (const w of words) expect(all.some((js) => js.includes(w)), w).toBe(true);
  });
});
