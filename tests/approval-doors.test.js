// tests/approval-doors.test.js — v19.0.0 /code-review: what a manager's approval
// carries on with can have moved by the time the PIN is typed. Three places decide
// what happens then, and each is run here: the inbox's doors (lifted out of
// useWhatsApp), what they ask first (`requestGone`, `linkGone`), and the table picker's
// Save (App). `approved` itself, which asks before it grants, is tests/approval.test.js's.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { liftFunction, compiler } from "./lift.js";
import { appCode } from "./app-source.js";
import * as draftCheck from "../src/lib/draft-check.js";
import * as whatsapp from "../src/lib/whatsapp.js";
import * as day from "../src/lib/day.js";
import * as constants from "../src/lib/constants.js";

const { draftWaiting, sameRequest, requestGone, linkGone, REQUEST_CLOSED, REQUEST_CHANGED, LINK_CHANGED } = draftCheck;
const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");

const KEY = "34600111222";
const draft = (o) => ({ intent: "new_booking", name: "Ana", size: 4, date: "2099-06-15", time: "20:00", ...o });
const conv = (o) => ({ phoneKey: KEY, phone: "+34600111222", draftStatus: "parsed", draftData: draft(), draftUpdatedAt: 5, ...o });

describe("is the request still there to act on", () => {
  it("a booking request waits until it is accepted or dismissed, or becomes another one", () => {
    expect(draftWaiting(conv())).toBe(true);
    expect(draftWaiting(conv({ draftStatus: null })), "as the card shows it").toBe(true);
    for (const now of [conv({ draftStatus: "accepted" }), conv({ draftStatus: "dismissed" }), conv({ draftData: draft({ intent: "cancel" }) }), conv({ draftData: null }), null]) {
      expect(draftWaiting(now)).toBe(false);
      expect(requestGone(conv(), now)).toBe(REQUEST_CLOSED);
    }
  });
  it("Accept goes on with a changed request, for the form shows it; Add to waitlist writes, and does not", () => {
    const changed = conv({ draftData: draft({ time: "21:00" }) });
    expect(sameRequest(conv(), changed)).toBe(false);
    expect([requestGone(conv(), changed), requestGone(conv(), changed, true)]).toEqual(["", REQUEST_CHANGED]);
    const reread = conv({ draftUpdatedAt: 9 });
    expect(requestGone(conv(), reread, true), "read again and found the same").toBe("");
  });
  it("Open booking and Apply changes need the booking they were asked about, Apply a change still asked for", () => {
    const linked = (o) => conv({ draftStatus: "accepted", acceptedBookingId: "b1", draftData: draft({ intent: "modify", time: "21:00" }), ...o });
    expect([linkGone(linked(), linked()), linkGone(linked(), linked(), true)]).toEqual(["", ""]);
    for (const now of [linked({ acceptedBookingId: "b2" }), linked({ acceptedBookingId: null }), null]) {
      expect([linkGone(linked(), now), linkGone(linked(), now, true)]).toEqual([LINK_CHANGED, LINK_CHANGED]);
    }
    for (const now of [linked({ intentHandledAt: 9 }), linked({ draftData: draft({ intent: "cancel" }) }), linked({ draftData: null })]) {
      expect([linkGone(linked(), now), linkGone(linked(), now, true)]).toEqual(["", REQUEST_CLOSED]);
    }
    expect(linkGone(linked(), linked({ draftData: draft({ intent: "modify", time: "22:00" }) }), true), "the form shows the newer one").toBe("");
  });
});

describe("the inbox's doors, run again by an approval", () => {
  const SRC = read("hooks/useWhatsApp.js");
  const LIFTED = ["asItIs", "draftGone", "handleAcceptDraft", "handleOpenLinkedBooking", "handleApplyModify"].map((n) => liftFunction(SRC, n));
  const compile = compiler({ "draft-check": draftCheck, whatsapp, day, constants });
  const BOOKED = { id: "b1", name: "Ana", phone: "+34600111222", date: "2099-06-15", time: "20:00", size: 4, preference: "auto", tags: [] };

  // `refuse`: the gate asks a manager the first time, so the door stops; the test then
  // runs `h.how.again()`, as `approved` does.
  function inbox(list) {
    const h = { list: { current: list }, opened: [], refuse: true, how: null };
    const env = {
      conversationsRef: h.list, bookings: [BOOKED, { ...BOOKED, id: "b2", time: "14:00" }], contactsRef: { current: {} }, tagList: { occasion: [], guest: [] },
      draftSourceRef: { current: null }, modifyApplyRef: { current: null },
      setReturnToInboxKey: () => {}, setShowInbox: () => {}, setViewDate: () => {},
      later: (name, ...args) => () => h.fn[{ waAccept: "handleAcceptDraft", waOpenLinked: "handleOpenLinkedBooking", waApplyModify: "handleApplyModify" }[name]](...args),
      openNew: (d, how) => { h.how = how; if (h.refuse) return false; h.opened.push(d.date + " " + d.time + " ×" + d.size); return true; },
      openEdit: (b, changes, how) => { h.how = how; if (h.refuse) return false; h.opened.push(b.id + (changes ? " " + changes.time : "")); return true; },
    };
    h.env = env;
    h.fn = compile(SRC, LIFTED, env);
    h.approve = () => { const no = h.how.gone(); h.refuse = false; if (!no) h.how.again(); return no; };
    return h;
  }
  const LINKED = (o) => conv({ draftStatus: "accepted", acceptedBookingId: "b1", draftData: draft({ intent: "modify", time: "21:00" }), ...o });

  it("Accept opens the form on what the guest says by then", () => {
    const h = inbox([conv()]);
    h.fn.handleAcceptDraft(conv());
    h.list.current = [conv({ draftData: draft({ date: "2099-06-16", time: "21:00", size: 6 }) })];
    expect(h.approve()).toBe("");
    expect(h.opened).toEqual(["2099-06-16 21:00 ×6"]);
    expect(h.env.draftSourceRef.current).toBe(KEY);
  });
  it("a time chip is an offer on the request it was drawn for", () => {
    for (const [now, opened] of [[conv({ draftUpdatedAt: 9 }), "2099-06-15 20:30 ×4"], [conv({ draftData: draft({ time: "14:00" }) }), "2099-06-15 14:00 ×4"]]) {
      const h = inbox([conv()]);
      h.fn.handleAcceptDraft(conv(), { time: "20:30" });
      h.list.current = [now];
      h.approve();
      expect(h.opened).toEqual([opened]);
    }
  });
  it("and nothing once somebody else has answered, or the chat is gone", () => {
    for (const list of [[conv({ draftStatus: "accepted", acceptedBookingId: "b9" })], [conv({ draftStatus: "dismissed" })], []]) {
      const h = inbox([conv()]);
      h.fn.handleAcceptDraft(conv());
      h.list.current = list;
      expect(h.approve()).toBe(REQUEST_CLOSED);
      expect(h.opened).toEqual([]);
    }
  });
  it("Open booking and Apply changes stop at another booking; Apply takes the newest change", () => {
    const open = inbox([LINKED()]);
    open.fn.handleOpenLinkedBooking(LINKED());
    open.list.current = [LINKED({ acceptedBookingId: "b2" })];
    expect([open.approve(), open.opened]).toEqual([LINK_CHANGED, []]);
    const apply = inbox([LINKED()]);
    apply.fn.handleApplyModify(LINKED());
    apply.list.current = [LINKED({ draftData: draft({ intent: "modify", time: "22:00" }) })];
    expect([apply.approve(), apply.opened]).toEqual(["", ["b1 22:00"]]);
    expect(apply.env.modifyApplyRef.current).toEqual({ phoneKey: KEY, bookingId: "b1" });
    const handled = inbox([LINKED()]);
    handled.fn.handleApplyModify(LINKED());
    handled.list.current = [LINKED({ intentHandledAt: 9 })];
    expect([handled.approve(), handled.opened]).toEqual([REQUEST_CLOSED, []]);
  });
  it("a tap with the right goes straight through, as it did", () => {
    const h = inbox([conv(), LINKED({ phoneKey: "34600999888" })]);
    h.refuse = false;
    h.fn.handleAcceptDraft(conv(), { time: "20:30" });
    h.fn.handleOpenLinkedBooking(LINKED({ phoneKey: "34600999888" }));
    expect(h.opened).toEqual(["2099-06-15 20:30 ×4", "b1"]);
  });
  it("Add to waitlist asks the same, as a write: only what was on the card", () => {
    const h = inbox([conv()]);
    expect(h.fn.draftGone(conv())).toBe("");
    h.list.current = [conv({ draftData: draft({ time: "21:00" }) })];
    expect(h.fn.draftGone(conv())).toBe(REQUEST_CHANGED);
    expect(appCode()).toContain("gone:function(){return wa.draftGone(conv);}");
  });
});

describe("the table picker over a booking that has gone", () => {
  const APP = appCode();
  const FLAT = APP.replace(/\s+/g, "");
  it("its Save does nothing, where it threw", () => {
    for (const manualBooking of [null, { id: "b1" }]) {
      const did = [];
      const fn = compiler({})(APP, [liftFunction(APP, "assignFromPicker")], {
        manualTarget: "b1", manualBooking, showForm: false, editId: null, form: {}, refused: () => false, later: () => () => {}, askAbout: () => ({}),
        manualAssign: (id, tables) => did.push(id + " → " + tables), setForm: () => did.push("form"), setSwapAffected: () => {}, setSwapPickedFor: () => {}, swapSlot: () => null, setManualTarget: () => {},
      });
      fn.assignFromPicker(["3"], true, null);
      expect(did).toEqual(manualBooking ? ["b1 → 3"] : []);
    }
  });
  it("it leaves the modal stack, or the page would stay inert under nothing, and so does a question about it", () => {
    expect(APP).toContain("<ModalPresence show={!!manualBooking}>");
    expect(FLAT).toContain("constpickGone=!!manualTarget&&!manualBooking;");
    expect(FLAT).toContain("constaskGone=!!approveAsk&&!!approveAsk.booking&&!bookings.some(function(b){returnb.id===approveAsk.booking;});");
    expect(FLAT).toContain("if(!pickGone&&!askGone)return;if(pickGone)setManualTarget(null);if(askGone)setApproveAsk(null);flashRefusal(DELETED_NOW);");
  });
  it("Book again asks about its booking too, which the dialog does not name", () => {
    expect(FLAT).toContain('gone:function(){returnactionsRef.current.bookings.some(function(b){returnb.id===sourceBooking.id;})?"":DELETED_NOW;}');
  });
});
