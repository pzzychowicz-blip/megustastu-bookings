// tests/message-time.test.js — v19.3.0
//
// A message that leaves by itself has the whole of its time, whatever was up before it.
// App's own functions are lifted from its source and run with no page (tests/lift.js);
// the hook's, "Reconnected", is in tests/use-persistence.test.js.

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as messageTime from "../src/lib/message-time.js";
import * as bookingLogic from "../src/lib/booking-logic.js";
import * as constants from "../src/lib/constants.js";
import * as toastBox from "../src/lib/toast-box.js";
import * as sheetRoom from "../src/lib/sheet-room.js";
import * as pageSize from "../src/lib/page-size.js";
import { compiler, liftFunction } from "./lift.js";
import { appCode, appSource } from "./app-source.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const { restart } = messageTime;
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

  it("all go through `restart`: App's one timer of its own is the Undo pill's", () => {
    const own = appCode().match(/[\w.]*=?setTimeout\(/g);
    expect(own).toEqual(["undoTimerRef.current=setTimeout("]);
  });
});
