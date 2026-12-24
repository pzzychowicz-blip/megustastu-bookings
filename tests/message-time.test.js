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
import { RefusalToast } from "../src/components/RefusalToast.jsx";
import { stripComments } from "../scripts/strip-comments.mjs";

const { restart, readingMs, countdown, coversUndo } = messageTime;
const APP = stripComments(appSource()).join("\n");
const compile = compiler({
  "message-time": messageTime, "booking-logic": bookingLogic, constants,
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
  const names = ["flash", "flashSyncFix", "flashWaitAdded", "flashPerm", "flashRefusal", "flashDragMsg"];
  const fns = compile(APP, names.map((n) => liftFunction(APP, n)), {
    setReshuffled: set("saved"), setReshuffledMsg: set("words"), setSyncFix: set("syncFix"),
    setWaitAddedShown: set("waitAdded"), setPermMsg: set("refusal"), setDragMsg: set("drag"),
    reshuffledTimer: ref(), syncFixTimer: ref(), waitAddedTimer: ref(), permMsgTimer: ref(), dragMsgTimer: ref(),
    flashNoteRef: { current: "" }, toastAnchorRef: ref(), viewDate: "2027-01-15", autoOptimizer: false,
    window: { innerWidth: 998, innerHeight: 507, document: { documentElement: { clientWidth: 998, clientHeight: 507 } } },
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
    reconnect: [{ reconnectShown: true }, { reconnected: true }],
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

  it("a refusal, whose layer is over the slot, for as long as it is shown", () => {
    const refusal = { text: "No.", show: true, low: false };
    expect(RefusalToast({ msg: refusal, approved: false }).props.show).toBe(true);
    expect(coversUndo({ refusal })).toBe(true);
    expect(coversUndo({ refusal: { ...refusal, show: false } })).toBe(false);
  });
  it("not a refusal at the foot of a phone's sheet, and not an approval, which only shows over a dialog", () => {
    expect(coversUndo({ refusal: { text: "No.", show: true, low: true } })).toBe(false);
    const approval = { text: "Approved by Ben", show: true, good: true };
    expect(RefusalToast({ msg: approval, approved: false }).props.show).toBe(false);
    expect(coversUndo({ refusal: approval })).toBe(false);
  });

  it("App asks it of the very states it draws", () => {
    const code = appCode();
    expect(code).toMatch(/useUndoPill\(coversUndo\(\{\s+reconnected: reconnectShown, syncFix, waitAdded: waitAddedShown, dragMsg, reshuffled, refusal: permMsg,\s+\}\)\);/);
    const drawn = code.slice(code.indexOf("<StatusToasts"), code.indexOf("/>", code.indexOf("<StatusToasts")));
    for (const prop of ["reconnectShown", "syncFix", "waitAddedShown", "dragMsg", "reshuffled", "undoInfo"]) expect(drawn).toContain(prop + "={" + prop + "}");
    expect(code).toContain("<RefusalToast msg={permMsg}");
  });
});
