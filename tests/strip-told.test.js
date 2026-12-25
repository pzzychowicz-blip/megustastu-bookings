// @vitest-environment happy-dom
// tests/strip-told.test.js — v19.3.0 (#9): on a short screen the notification strip starts
// as one line when its only news is already on the Timeline under it. The real strip runs
// here; which screen that is, is App's `stripTold`.
import { describe, it, expect, afterEach } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { NotificationStrip } from "../src/components/NotificationStrip.jsx";
import { appBannerSections } from "../src/components/AppBanners.jsx";
import { appCode } from "./app-source.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const section = (id, count = 1) => ({ id, title: id, count, tone: "red", tint: "pink", node: createElement("p", null, id + " rows") });
const LOST = section("unplaced", 2), LATE = section("late");

let root = null;
function strip(first) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  let props = { collapseMax: 6, place: "mon timeline", swapKey: "mon", ...first };
  const draw = (more) => act(() => { props = { ...props, ...more }; root.render(createElement(NotificationStrip, props)); });
  draw({});
  const lid = () => host.querySelector("button[aria-expanded]");
  return { draw, open: () => lid().getAttribute("aria-expanded") === "true", tap: () => act(() => lid().click()) };
}
afterEach(() => { act(() => root.unmount()); document.body.innerHTML = ""; });

describe("a strip whose news is on the screen under it", () => {
  it("starts as one line, and in full where it is told nowhere else", () => {
    expect(strip({ sections: [LOST], told: true }).open()).toBe(false);
    act(() => root.unmount());
    expect(strip({ sections: [LOST], told: false }).open()).toBe(true);
  });
  it("opens for news told nowhere else, unless there is too much of it", () => {
    const few = strip({ sections: [LOST], told: true });
    few.draw({ sections: [LOST, LATE], told: false });
    expect(few.open()).toBe(true);
    act(() => root.unmount());
    const many = strip({ sections: [LOST], told: true, collapseMax: 2 });
    many.draw({ sections: [LOST, LATE], told: false });
    expect(many.open()).toBe(false);
  });
  it("is not folded under somebody reading: the other news resolving leaves it open", () => {
    const s = strip({ sections: [LOST, LATE], told: false });
    s.draw({ sections: [LOST], told: true });
    expect(s.open()).toBe(true);
  });
  it("starts again as one line on another day or view", () => {
    const s = strip({ sections: [LATE], told: false });
    s.draw({ sections: [LOST], told: true, place: "tue timeline", swapKey: "tue" });
    expect(s.open()).toBe(false);
    s.draw({ told: false, place: "tue" });          // the List has no Unplaced rows
    expect(s.open()).toBe(true);
    s.draw({ told: true, place: "tue timeline" });
    expect(s.open()).toBe(false);
  });
  it("is the person's once they have pressed it", () => {
    const s = strip({ sections: [LOST], told: true });
    s.tap();
    expect(s.open()).toBe(true);
    s.draw({ place: "tue timeline", swapKey: "tue" });
    expect(s.open()).toBe(true);
    s.tap();
    s.draw({ sections: [LOST, LATE], told: false });
    expect(s.open()).toBe(false);
  });
});

describe("a section that is one sentence about several things", () => {
  const offline = () => appBannerSections({ isOnline: false, waiting: "12 changes are saved on this device.", waitingCount: 12 });
  it("starts open like any other sentence, and is still marked with how many", () => {
    const [sent] = offline();
    expect([sent.count, strip({ sections: [sent], collapseMax: 2 }).open()]).toEqual([12, true]);
  });
  it("so does what could not be saved", () => {
    const held = appBannerSections({ isOnline: true, parkedWrites: ["Ana, 20:00", "Ben, 20:00", "Cleo, 21:00"] });
    expect([held.length, held[0].count, strip({ sections: held, collapseMax: 2 }).open()]).toEqual([1, 3, true]);
  });
  it("with more beside it than the setting allows, it folds", () => {
    expect(strip({ sections: offline().concat(LOST), collapseMax: 2 }).open()).toBe(false);
  });
});

describe("which screen tells it already (App)", () => {
  const App = appCode().replace(/\s+/g, " ");
  it("a short one, out of full screen, with the Timeline up and nothing else to say", () => {
    expect(App).toContain('const timelineUp=split?split.a==="timeline"||split.b==="timeline":view==="timeline";');
    expect(App).toContain('const stripTold=compact&&!full&&timelineUp&&notifSections.length===1&&notifSections[0].id==="unplaced";');
    expect(App).toContain('told={stripTold} place={viewDate+(timelineUp?" timeline":"")}');
  });
});
