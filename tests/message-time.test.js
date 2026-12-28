// tests/message-time.test.js — v19.3.0
//
// A message that leaves by itself has the whole of its time, whatever was up before it.
// App's own functions are lifted from its source and run with no page (tests/lift.js);
// the hook's, "Reconnected", is in tests/use-persistence.test.js. And the Undo pill, whose
// time waits while one stands in its place: here what counts as that, and the count; the
// pill itself is run in tests/undo-pill.test.js.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as messageTime from "../src/lib/message-time.js";
import * as bookingLogic from "../src/lib/booking-logic.js";
import * as constants from "../src/lib/constants.js";
import * as toastBox from "../src/lib/toast-box.js";
import * as sheetRoom from "../src/lib/sheet-room.js";
import * as pageSize from "../src/lib/page-size.js";
import { compiler, liftFunction } from "./lift.js";
import { appCode, appSource } from "./app-source.js";
import { PRINT_IGNORED_TEXT } from "../src/lib/print-end.js";
import { StatusToasts } from "../src/components/StatusToasts.jsx";
import * as outbox from "../src/lib/outbox.js";
import { RefusalToast } from "../src/components/RefusalToast.jsx";
import { stripComments } from "../scripts/strip-comments.mjs";

const { restart, readingMs, countdown, coversUndo, refusalOver } = messageTime;
const APP = stripComments(appSource()).join("\n");
const compile = compiler({
  "message-time": messageTime, "booking-logic": bookingLogic, constants,
  outbox, "outbox-store": { unsentState: () => ({ n: 1 }) },
  "toast-box": toastBox, "sheet-room": sheetRoom, "page-size": pageSize,
});

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("restart", () => {
  it("counts from the last message, not from the first", () => {
    const timer = { current: null };
    const hide = vi.fn();
    restart(timer, hide, 3000);
    vi.advanceTimersByTime(2800);
    restart(timer, hide, 3000);
    vi.advanceTimersByTime(2999);
    expect(hide).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it("leaves another place's message alone", () => {
    const gone = [];
    restart({ current: null }, () => gone.push("a"), 1000);
    restart({ current: null }, () => gone.push("b"), 2000);
    vi.advanceTimersByTime(2000);
    expect(gone).toEqual(["a", "b"]);
  });
});

// Patryk's numbers (2026-12-24), on the sentences staff really get.
describe("readingMs", () => {
  it.each([
    ["Booking not found.", 3500],
    ["You don't have permission to delete bookings.", 3500],                                       // 7 words
    ["Table 7 is blocked at that time.", 3500],
    ["This booking was deleted on another device.", 3500],
    ["Marcos is seated — the time is when the party sat down.", 5500],                             // 11, the dash not one
    ["A seated booking can't be moved to another date — change the status first.", 6500],         // 13
    [PRINT_IGNORED_TEXT, 7500],                                                                    // 15
    ["Dark mode follows this device while Automatic dark mode is on — turn it off in Settings → App.", 8500],
  ])("%s", (text, ms) => {
    expect(readingMs(text)).toBe(ms);
  });
  it("never more than ten seconds, and never less than 3.5 for nothing", () => {
    expect(readingMs("word ".repeat(20))).toBe(10000);
    expect(readingMs("word ".repeat(200))).toBe(10000);
    expect([readingMs(""), readingMs(null), readingMs("— →")]).toEqual([3500, 3500, 3500]);
  });
  it("counts a number and its noun as two, though a hard space joins them", () => {
    expect(readingMs("one two three four five six 2\u00a0guests")).toBe(4000);
  });
});

// Each of App's messages: what raises it, and what is on the screen.
function app() {
  const up = {};
  const set = (name) => (v) => { up[name] = typeof v === "function" ? v(up[name]) : v; };
  const ref = () => ({ current: null });
  const names = ["flash", "flashSyncFix", "flashWaitAdded", "flashPerm", "flashRefusal", "clearRefusal", "flashDragMsg", "saveMove", "armUndo"];
  const fns = compile(APP, names.map((n) => liftFunction(APP, n)), {
    setReshuffled: set("saved"), setReshuffledMsg: set("words"), setSyncFix: set("syncFix"),
    setWaitAddedShown: set("waitAdded"), setPermMsg: set("refusal"), setDragMsg: set("drag"),
    reshuffledTimer: ref(), syncFixTimer: ref(), waitAddedTimer: ref(), permMsgTimer: ref(), dragMsgTimer: ref(),
    flashNoteRef: { current: "" }, toastAnchorRef: ref(), viewDate: "2027-01-15", autoOptimizer: false,
    window: { innerWidth: 998, innerHeight: 507, document: { documentElement: { clientWidth: 998, clientHeight: 507 } } },
    // A move: the write is `landed` by hand, as the server would.
    withUndoDelta: () => ({ transform: null, delta: () => ["a"], post: () => [], age: () => 0 }), undoDelta: null,
    saveBookings: (_, silent, report) => { up.landed = report.onLanded; return true; },
    goneReport: () => ({}), planReplay: () => ({}), landedSentence: (plan, sentence) => sentence, draftMoved: () => null, movedSlot: () => null,
    isOnline: true, uid: "u1",
    generalSettings: {}, clearTimeout: (t) => clearTimeout(t), showUndo: (info) => { up.undo = info; return "pill"; },
  });
  return { up, fns };
}
const MESSAGES = [
  ["Booking saved.", (f) => f.flash("saved"), (up) => up.saved],
  ["Resolved a table conflict", (f) => f.flashSyncFix(), (up) => up.syncFix],
  ["Added to the waitlist.", (f) => f.flashWaitAdded(), (up) => up.waitAdded],
  ["a refusal", (f) => f.flashRefusal("No."), (up) => up.refusal.show],
  ["a drop's answer", (f) => f.flashDragMsg("Table 7 is blocked then."), (up) => up.drag],
];

describe("App's messages", () => {
  it.each([
    ["a refusal", (f, t) => f.flashRefusal(t), (up) => up.refusal.show],
    ["a drop's answer", (f, t) => f.flashDragMsg(t), (up) => up.drag],
  ])("%s stays as long as its sentence takes to read", (_, raise, isUp) => {
    const { up, fns } = app();
    raise(fns, PRINT_IGNORED_TEXT);
    vi.advanceTimersByTime(7499);
    expect(isUp(up)).toBeTruthy();
    vi.advanceTimersByTime(1);
    expect(isUp(up)).toBeFalsy();
  });

  it.each(MESSAGES)("%s twice in a row: the second has its full time", (_, raise, isUp) => {
    // How long one stands alone, then that same time from the second.
    const alone = app();
    raise(alone.fns);
    let stands = 0;
    while (isUp(alone.up)) { vi.advanceTimersByTime(100); stands += 100; }
    expect(stands).toBeGreaterThanOrEqual(3000);

    const { up, fns } = app();
    raise(fns);
    vi.advanceTimersByTime(stands - 200);
    raise(fns);
    vi.advanceTimersByTime(stands - 100);
    expect(isUp(up)).toBeTruthy();
    vi.advanceTimersByTime(100);
    expect(isUp(up)).toBeFalsy();
  });

  it("all go through `restart`: App has no timer of its own", () => {
    expect(appCode().match(/[\w.]*=?setTimeout\(/g)).toBeNull();
  });
});

// The answer to the last press is the one on the screen: a refusal can stand for ten seconds,
// over the place where the next one is said.
describe("a refusal is over once the next press is answered", () => {
  const REFUSALS = [
    ["a drop's answer", (f) => f.flashDragMsg("Can't re-seat the parties there without stranding one — use Manual assign."), (up) => up.drag],
    ["a refusal", (f) => f.flashRefusal(PRINT_IGNORED_TEXT), (up) => up.refusal.show],
  ];
  const ANSWERS = [
    ["a save", (f) => f.flash("saved")],
    ["a party on the waitlist", (f) => f.flashWaitAdded()],
    ["a move, before it lands", (f) => f.saveMove(null, "a", "move", "Ana moved to 2.")],
    ["an edit with nothing to say but its Undo", (f) => f.armUndo(["a"], "a", "edit", false)],
  ];
  it.each(REFUSALS.flatMap(([refusal, raise, isUp]) => ANSWERS.map(([answer, act]) => [refusal, answer, raise, isUp, act])))("%s: by %s", (_, __, raise, isUp, act) => {
    const { up, fns } = app();
    raise(fns);
    vi.advanceTimersByTime(1000);
    expect(isUp(up)).toBeTruthy();
    act(fns);
    expect(isUp(up)).toBeFalsy();
  });

  it("each by the other, which then has its own time", () => {
    const { up, fns } = app();
    fns.flashRefusal(PRINT_IGNORED_TEXT);
    fns.flashDragMsg("Table 9 is blocked then.");
    expect([up.refusal.show, up.drag.text]).toEqual([false, "Table 9 is blocked then."]);
    fns.flashRefusal(PRINT_IGNORED_TEXT);
    expect([up.refusal.show, up.drag]).toEqual([true, null]);
    vi.advanceTimersByTime(7499);
    expect(up.refusal.show).toBe(true);
    vi.advanceTimersByTime(1);
    expect(up.refusal.show).toBe(false);
  });

  it("keeps its words while it fades", () => {
    const { up, fns } = app();
    fns.flashRefusal("No.");
    fns.flash("saved");
    expect(up.refusal).toMatchObject({ text: "No.", show: false });
  });

  it("not by a move that lands after it was raised: that is the older press", () => {
    const { up, fns } = app();
    fns.saveMove(null, "a", "move", "Ana moved to 2.");
    fns.flashDragMsg("Table 9 is blocked then.");
    up.landed();
    expect(up.undo.label).toBe("Ana moved to 2.");
    expect(up.drag.text).toBe("Table 9 is blocked then.");
  });
});

describe("countdown", () => {
  const start = (ms) => {
    const done = vi.fn();
    return { done, count: countdown(ms, done), after: (t) => { vi.advanceTimersByTime(t); return done.mock.calls.length; } };
  };
  it("is over after its time, once", () => {
    const { after } = start(1000);
    expect([after(999), after(1), after(5000)]).toEqual([0, 1, 1]);
  });
  it("stands still while it is held, and goes on from there", () => {
    const { count, after } = start(1000);
    after(400);
    count.hold();
    expect(after(60000)).toBe(0);
    count.run();
    expect([after(599), after(1)]).toEqual([0, 1]);
  });
  it("told twice, does it once", () => {
    const { count, after } = start(1000);
    after(400);
    count.run();
    count.hold();
    after(300);
    count.hold();
    count.run();
    after(100);
    count.run();
    expect([after(499), after(1), after(5000)]).toEqual([0, 1, 1]);
  });
  it("called off, never ends, and neither does one that is already over begin again", () => {
    const off = start(1000);
    off.count.stop();
    off.count.run();
    expect(off.after(5000)).toBe(0);
    const held = start(1000);
    held.count.hold();
    held.count.stop();
    held.count.run();
    expect(held.after(5000)).toBe(0);
    const over = start(1000);
    over.after(1000);
    over.count.hold();
    over.count.run();
    expect(over.after(5000)).toBe(1);
  });
});

// StatusToasts draws one message at a time and decides which by its order. It is called
// here, not mounted: what it answers is a plain tree, and `show` is on one toast of it.
describe("coversUndo: what stands in the Undo pill's place", () => {
  const slot = (props) => {
    const toasts = StatusToasts({ bookingsReady: true, undoInfo: { kind: "cancel" }, ...props }).props.children.props.children;
    return { order: toasts.map((t) => t.key), up: toasts.filter((t) => t.props.show).map((t) => t.key).join() };
  };
  // What App hands StatusToasts, and the same states as it hands them to `coversUndo`.
  const OVER = {
    refusal: [{ refusal: true }, { refusal: true }],
    reconnect: [{ reconnect: "Connected again." }, { reconnected: true }],
    syncfix: [{ syncFix: true }, { syncFix: true }],
    waitadded: [{ waitAddedShown: true }, { waitAdded: true }],
    dragmsg: [{ dragMsg: { text: "Table 9 is blocked then." } }, { dragMsg: { text: "Table 9 is blocked then." } }],
    unmoved: [{ reshuffled: "unmoved" }, { reshuffled: "unmoved" }],
  };
  // On top of it as well, for as long as the server takes: Undo's seconds run on.
  const CATCHING_UP = { loading: { bookingsReady: false }, reloading: { reloading: true }, resync: { resyncing: true } };

  it.each(Object.entries(OVER))("%s", (key, [drawn, asked]) => {
    expect(slot(drawn).up).toBe(key);
    expect(coversUndo(asked)).toBe(true);
  });
  it.each(Object.entries(CATCHING_UP))("not %s, though it is drawn over it", (key, drawn) => {
    expect(slot(drawn).up).toBe(key);
  });
  it("and nothing else ranks above it: one more has to be decided here", () => {
    const { order } = slot({});
    expect(order.slice(0, order.indexOf("undo")).sort()).toEqual([...Object.keys(OVER), ...Object.keys(CATCHING_UP)].sort());
  });
  it("not a message that waits for the pill", () => {
    expect(slot({}).up).toBe("undo");
    expect(slot({ reshuffled: "saved", approval: "Approved by Ben", loadShown: true }).up).toBe("undo");
    expect([coversUndo({}), coversUndo({ reshuffled: "saved" }), coversUndo({ reshuffled: true })]).toEqual([false, false, false]);
  });

  // Its layer lets taps through, and the pill was left under it: a tap on the message, where
  // the Undo was, took the last move back.
  it("under a refusal nothing at all is drawn, whatever is on", () => {
    expect(slot({ refusal: true, bookingsReady: false, resyncing: true, dragMsg: { text: "No." } }).up).toBe("refusal");
  });
  it("a refusal is over the slot for as long as it is shown", () => {
    const refusal = { text: "No.", show: true, low: false };
    expect(RefusalToast({ msg: refusal, approved: false }).props.show).toBe(true);
    expect([refusalOver(refusal), refusalOver({ ...refusal, show: false }), refusalOver(null)]).toEqual([true, false, false]);
  });
  it("but not at the foot of a phone's sheet, and an approval only shows over a dialog", () => {
    expect(refusalOver({ text: "No.", show: true, low: true })).toBe(false);
    const approval = { text: "Approved by Ben", show: true, good: true };
    expect(RefusalToast({ msg: approval, approved: false }).props.show).toBe(false);
    expect(refusalOver(approval)).toBe(false);
  });

  it("App asks it of the very states it draws", () => {
    const code = appCode();
    expect(code).toContain("const refusalUp = refusalOver(permMsg);");
    expect(code).toMatch(/const undoCovered = coversUndo\(\{\s+refusal: refusalUp, reconnected: reconnectShown\|\|outbox\.sent>0, syncFix, waitAdded: waitAddedShown, dragMsg, reshuffled,\s+\}\);\s+const \{[^}]+\} = useUndoPill\(undoCovered\);/);
    const drawn = code.slice(code.indexOf("<StatusToasts"), code.indexOf("/>", code.indexOf("<StatusToasts")));
    for (const prop of ["syncFix", "waitAddedShown", "dragMsg", "reshuffled", "undoInfo"]) expect(drawn).toContain(prop + "={" + prop + "}");
    expect(drawn).toContain("refusal={refusalUp}");
    expect(code).toContain("<RefusalToast msg={permMsg}");
  });
});
