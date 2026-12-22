// tests/sheet-room.test.js — v19.0.0 follow-up: over a phone's sheet the refusal
// toast (and a manager's approval) stands at the bottom of the screen, above what
// the sheet keeps pinned there. What is under the sheet's scrolling part is the
// room (src/lib/sheet-room.js), and `toastPlace` puts the pill on it.
//
// The elements are plain objects with the four numbers the module reads, and the
// ResizeObserver is a fake that calls back when told to, as the browser's does on
// observing and at every change of size.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { toastBox, toastPlace, EDGE_CLEAR } from "../src/lib/toast-box.js";
import { appCode } from "./app-source.js";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const flat = (s) => s.replace(/\s+/g, " ");

// A sheet over a whole 800px screen: the part that scrolls, `body` tall, with the
// rest under it. The root is a fixed box, so nothing is its offsetParent.
const sheetOf = (body, screen = 800) => {
  const root = { offsetParent: null, offsetTop: 0, offsetHeight: screen };
  return { offsetParent: root, offsetTop: 0, offsetHeight: body };
};

let watchers, room;
class FakeObserver {
  constructor(cb) { this.cb = cb; this.seen = []; watchers.push(this); }
  observe(el) { this.seen.push(el); }
  disconnect() { this.seen = []; }
}

beforeEach(async () => {
  watchers = [];
  globalThis.ResizeObserver = FakeObserver;
  vi.resetModules();
  room = await import("../src/lib/sheet-room.js");
});
afterEach(() => { delete globalThis.ResizeObserver; });

describe("what is under the part of a sheet that scrolls", () => {
  it("is the rest of the screen: the buttons, and the keyboard's padding under them", () => {
    expect(room.roomUnder(sheetOf(731))).toBe(69);
    expect(room.roomUnder(sheetOf(390))).toBe(410);
    expect(room.roomUnder(sheetOf(800))).toBe(0);
  });

  it("adds the boxes between it and the sheet, and is never less than nothing", () => {
    const root = { offsetParent: null, offsetTop: 0, offsetHeight: 800 };
    const card = { offsetParent: root, offsetTop: 10, offsetHeight: 780 };
    const thread = { offsetParent: card, offsetTop: 160, offsetHeight: 400 };
    expect(room.roomUnder(thread)).toBe(800 - 570);
    expect(room.roomUnder(sheetOf(900))).toBe(0);
  });
});

describe("the sheet on screen", () => {
  it("is none to begin with, and there is no room to leave", () => {
    expect(room.sheetUp()).toBe(false);
    expect(room.roomNow()).toBe(0);
  });

  it("is the newest, and the one under it again once that has gone", () => {
    const form = room.addSheet(sheetOf(700));
    expect(room.sheetUp()).toBe(true);
    expect(room.roomNow()).toBe(100);
    const confirm = room.addSheet(sheetOf(740));
    expect(room.roomNow()).toBe(60);
    confirm();
    expect(room.sheetUp()).toBe(true);
    expect(room.roomNow()).toBe(100);
    form();
    expect(room.sheetUp()).toBe(false);
  });

  it("is what opens as another leaves, whichever is taken out first", () => {
    const approval = room.addSheet(sheetOf(730));
    const form = room.addSheet(sheetOf(650));
    approval();
    expect(room.roomNow()).toBe(150);
    expect(room.sheetUp()).toBe(true);
    form();
  });

  it("with none left, leaves the room as it was: a pill still up does not drop", () => {
    const form = room.addSheet(sheetOf(700));
    const heard = vi.fn();
    room.subscribeRoom(heard);
    form();
    expect(room.roomNow()).toBe(100);
    expect(heard).not.toHaveBeenCalled();
  });

  it("is taken out once, however often it is asked", () => {
    const a = room.addSheet(sheetOf(700));
    const b = room.addSheet(sheetOf(600));
    a(); a();
    expect(room.sheetUp()).toBe(true);
    expect(room.roomNow()).toBe(200);
    b();
    expect(room.sheetUp()).toBe(false);
  });
});

describe("what changes under it", () => {
  it("is followed: a line over the buttons, the keyboard", () => {
    const el = sheetOf(700);
    const heard = vi.fn();
    room.addSheet(el);
    room.subscribeRoom(heard);
    el.offsetHeight = 620;
    watchers[0].cb();
    expect(room.roomNow()).toBe(180);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("says nothing when the room is the same, and nothing to who left", () => {
    const el = sheetOf(700);
    const heard = vi.fn();
    room.addSheet(el);
    const leave = room.subscribeRoom(heard);
    watchers[0].cb();
    expect(heard).not.toHaveBeenCalled();
    leave();
    el.offsetHeight = 600;
    watchers[0].cb();
    expect(heard).not.toHaveBeenCalled();
    expect(room.roomNow()).toBe(200);
  });

  it("watches the sheet on top alone, with one observer", () => {
    const under = sheetOf(700), over = sheetOf(740);
    room.addSheet(under);
    const close = room.addSheet(over);
    expect(watchers).toHaveLength(1);
    expect(watchers[0].seen).toEqual([over]);
    close();
    expect(watchers[0].seen).toEqual([under]);
  });

  it("works where there is nothing to watch with", async () => {
    delete globalThis.ResizeObserver;
    vi.resetModules();
    const plain = await import("../src/lib/sheet-room.js");
    const close = plain.addSheet(sheetOf(700));
    expect(plain.roomNow()).toBe(100);
    close();
    expect(plain.sheetUp()).toBe(false);
  });
});

describe("where the pill stands", () => {
  const box = { top: 151, left: 12, width: 1000 };
  it("at its box, as it always did", () => {
    expect(toastPlace(box, 90)).toEqual({ top: 151, left: 12, width: 1000, alignItems: "flex-start", padding: "6px 12px 0" });
    expect(toastPlace({ ...box, low: false, width: 0 }, 90).width).toBe("100%");
    // v19.1.0: at 0 it hid `.mgt-edge` from iOS, and the strip round the camera kept
    // the old theme's colour. The box it waits in before any message is the case.
    const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");
    expect(EDGE_CLEAR).toBeGreaterThanOrEqual(Number(css.match(/:root \{ --edge-h: ([1-9]\d*)px; \}/)[1]));
    expect(toastPlace({ top: 0, left: 0, width: 0 }, 0).top).toBe(EDGE_CLEAR);
    expect(toastPlace(toastBox({ top: -340, left: 0, width: 400 }, 400), 0).top).toBe(EDGE_CLEAR);
  });
  it("over a sheet, at the bottom above the room, over the whole width", () => {
    expect(toastPlace({ ...box, low: true }, 69)).toEqual({ left: 0, right: 0, bottom: 69, alignItems: "flex-end", padding: "0 12px 8px" });
  });
  it("a low pill is not also held at the box's top", () => {
    const at = toastPlace({ ...toastBox({ top: 300, left: 0, width: 400 }, 400), low: true }, 69);
    expect(at).not.toHaveProperty("top");
    expect(at).not.toHaveProperty("width");
  });
});

describe("who hands it what", () => {
  it("Overlay: a phone's sheet, by the part that scrolls, until its exit starts", () => {
    const at = flat(read("components/atoms.jsx"));
    expect(at).toContain("const sheet = mob && !panel && !leaving;");
    expect(at).toContain("useLayoutEffect(() => (sheet && scrollRef.current ? addSheet(scrollRef.current) : undefined), [sheet, footed]);");
    expect(at).toContain("const footed = !!footer;");
  });
  it("the inbox: the open thread, on a phone", () => {
    const at = flat(read("components/whatsapp/ConversationView.jsx"));
    expect(at).toContain("useLayoutEffect(() => (phone && threadRef.current ? addSheet(threadRef.current) : undefined), [phone]);");
  });
  it("App: whether the pill is low is asked as it is raised, for a refusal and an approval alike", () => {
    const app = appCode();
    const fn = app.slice(app.indexOf("function flashPerm("), app.indexOf("function refused("));
    expect(fn).toContain("low:sheetUp()");
    expect(app.match(/sheetUp\(\)/g)).toHaveLength(1);
    expect(app).toContain("function flashRefusal(text){flashPerm({text:text});}");
    expect(app).toContain("flashPerm({text:approvalText(by.name,ask.lacks),good:true});");
  });
  it("the layer follows the room while the pill shows, and keeps its place while it fades", () => {
    const at = flat(read("components/RefusalToast.jsx"));
    expect(at).toContain("const room = useSyncExternalStore(subscribeRoom, roomNow, roomNow);");
    expect(at).toContain("if (show && kept !== room) setKept(room);");
    expect(at).toContain("toastPlace(box, kept)");
    expect(at).toContain("<Layer box={msg || NO_BOX} show={show}>");
  });
});
