// tests/pin-status.test.js — v19.0.0 follow-up: the status line of the two PIN
// screens (src/components/PinStatus.jsx, src/lib/pin-status.js). Its sentences and
// what outranks what are pure; the component is called as the function it is and its
// element tree read; nothing is mounted.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { PinStatus } from "../src/components/PinStatus.jsx";
import { AlertIcon, OfflineIcon } from "../src/components/Icons.jsx";
import { isPause, blockedLine } from "../src/lib/pin-status.js";
import { afterWrongPin, pausedText, pinRefusal, wrongPinText, CLEAR_AFTER } from "../src/lib/pin.js";
import { unlockErrorText } from "../src/lib/lock-screen.js";
import { approvalErrorText, APPROVAL_NAMES, APPROVAL_OFFLINE } from "../src/lib/approval-copy.js";
import { PINS_DIFFER, keepErrorText, padCopy } from "../src/lib/pin-self.js";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");

// A tree of elements with every function component called, so what is read is what
// is drawn. Icons stay as they are.
function draw(node) {
  if (Array.isArray(node)) return node.map(draw);
  if (!node || typeof node !== "object" || !node.props) return node;
  if (typeof node.type === "function" && node.type !== AlertIcon && node.type !== OfflineIcon) return draw(node.type(node.props));
  return { ...node, props: { ...node.props, children: draw(node.props.children) } };
}
function all(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => all(n, out));
  else if (node && typeof node === "object" && node.props) { out.push(node); all(node.props.children, out); }
  return out;
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join("");
  if (node === null || node === undefined || typeof node === "boolean") return "";
  return typeof node === "object" ? text(node.props.children) : String(node);
}
// The box and its two regions.
function line(props) {
  const box = draw(PinStatus({ line: "Type your PIN", tone: null, counting: false, refusal: "", heard: "", ...props }));
  const els = all(box);
  const alert = els.filter((e) => e.props.role === "alert");
  const status = els.filter((e) => e.props.role === "status");
  expect(alert).toHaveLength(1);
  expect(status).toHaveLength(1);
  const hidden = (e) => e.props.className === "mgt-sr-only";
  const marks = els.filter((e) => e.type === AlertIcon || e.type === OfflineIcon).map((e) => (e.type === AlertIcon ? "alert" : "offline"));
  return {
    box, marks,
    alert: text(alert[0]), alertDrawn: !!text(alert[0]) && !all(alert[0]).some(hidden),
    status: text(status[0]), statusDrawn: !hidden(status[0]), live: status[0].props["aria-live"],
  };
}

describe("what the line shows, and what is heard", () => {
  it("at rest: the line, in its own region, and an alert that is there and empty", () => {
    const r = line({});
    expect(r).toMatchObject({ alert: "", status: "Type your PIN", statusDrawn: true, marks: [] });
    expect(r.live).toBeUndefined();
  });
  it("a refusal takes the line's place, with the warning mark; the line stays in its region, hidden", () => {
    const r = line({ refusal: "Wrong PIN. 4 tries left before a pause." });
    expect(r).toMatchObject({ alert: "Wrong PIN. 4 tries left before a pause.", alertDrawn: true, status: "Type your PIN", statusDrawn: false, marks: ["alert"] });
  });
  it("a pause outranks an older refusal, and its region is off, or it would be read out every second", () => {
    const r = line({ line: "Paused for 30 seconds.", tone: "danger", counting: true, refusal: "Wrong PIN." });
    expect(r).toMatchObject({ alert: "", status: "Paused for 30 seconds.", statusDrawn: true, live: "off", marks: ["alert"] });
  });
  it("what started the pause is heard once, and never drawn beside the line that counts", () => {
    const r = line({ line: "Paused for 30 seconds.", tone: "danger", counting: true, heard: "Wrong PIN. Paused for 30 seconds." });
    expect(r).toMatchObject({ alert: "Wrong PIN. Paused for 30 seconds.", alertDrawn: false, status: "Paused for 30 seconds.", statusDrawn: true });
  });
  it("offline in its own tone and mark, read out when it comes", () => {
    const r = line({ line: "Offline: only Ana can unlock right now.", tone: "offline", refusal: "Ben is no longer on this device." });
    expect(r).toMatchObject({ alert: "", status: "Offline: only Ana can unlock right now.", statusDrawn: true, marks: ["offline"] });
    expect(r.live).toBeUndefined();
  });
  // The point of the line: what is under it never moves.
  it("is two lines tall whatever it says", () => {
    const boxes = [{}, { refusal: "x" }, { tone: "danger", counting: true }, { tone: "offline" }, { heard: "x" }].map((p) => line(p).box.props.style);
    for (const s of boxes) expect({ minHeight: s.minHeight, lineHeight: s.lineHeight, height: s.height }).toEqual({ minHeight: "2.8em", lineHeight: 1.4, height: undefined });
  });
});

describe("which answers are a pause", () => {
  it("the fifth wrong try and after, and one met running", () => {
    const wrong = (n) => ({ error: "wrong", result: afterWrongPin(n - 1, 1000) });
    for (let n = 1; n < 5; n++) expect(isPause(wrong(n)), n + " wrong").toBe(false);
    for (let n = 5; n < CLEAR_AFTER; n++) expect(isPause(wrong(n)), n + " wrong").toBe(true);
    expect(isPause(wrong(CLEAR_AFTER)), "cleared is said, not counted").toBe(false);
    expect(isPause({ error: "paused", left: 5000 })).toBe(true);
    for (const r of [{ ok: true }, { error: "network" }, { error: "wrong" }, null, undefined]) expect(isPause(r)).toBe(false);
  });
});

describe("the line while a PIN cannot be typed", () => {
  it("a pause counts in the danger tone, offline says who can in its own, no PIN is plain", () => {
    expect(blockedLine({ ok: false, why: "paused", left: 30000 }, 5, "x")).toEqual({ line: pausedText(30000, 5), tone: "danger", counting: true });
    expect(blockedLine({ ok: false, why: "offline" }, 0, "Offline: only Ana can unlock right now.")).toEqual({ line: "Offline: only Ana can unlock right now.", tone: "offline", counting: false });
    expect(blockedLine({ ok: false, why: "cleared" }, 15, "x")).toEqual({ line: "PIN cleared. Sign in with email", tone: null, counting: false });
    expect(blockedLine({ ok: false, why: "noPin" }, 0, "x")).toEqual({ line: "No PIN yet", tone: null, counting: false });
  });
});

// Measured in the app at 375px, where the line has 289px: every sentence of up to 80
// characters took at most two lines, and at 81 one took a third. A third line would
// move the pad under the next digit. "PIN changed." with a refusal behind it, and a
// long name, may still take one.
describe("what is said on a pad fits two lines on a phone", () => {
  const WIDEST = 80;
  it("with a short name, every one of them", () => {
    const said = [
      ...[1, 4, 5, 9, 14, 15].map((n) => wrongPinText(afterWrongPin(n - 1, 0))).filter((s) => !/Paused/.test(s)),
      pausedText(59000, 5), pausedText(900000, 14), pinRefusal("1234"), PINS_DIFFER, APPROVAL_NAMES, APPROVAL_OFFLINE,
      ...["paused", "offline", "network", "signedOut", "gone", "noPin", "?"].map((e) => unlockErrorText({ error: e, left: 30000 }, "Ana", "Ana")),
      ...["gone", "changed", "enrol", "forget", "?"].map((e) => keepErrorText({ error: e }, "Ana")),
      ...["offline", "network", "gone", "noPin", "?"].map((e) => approvalErrorText({ error: e }, "Ana")),
      padCopy({ mode: "new", step: "again" }, "").line,
    ];
    for (const s of said) expect(s.length, s).toBeLessThanOrEqual(WIDEST);
  });
});

describe("both screens draw it", () => {
  const LOCK = read("components/LockScreen.jsx");
  const APPROVE = read("components/ApprovalModal.jsx");
  it("the pad and the names, and neither keeps a place of its own for those sentences", () => {
    expect(LOCK.match(/<PinStatus /g)).toHaveLength(2);
    expect(APPROVE.match(/<PinStatus /g)).toHaveLength(1);
    expect(LOCK).toContain('<PinStatus line={online ? "Tap your name to unlock." : offlineText} tone={online ? null : "offline"} refusal={msg} style={STATUS} />');
    expect(APPROVE).not.toMatch(/InlineAlert|role="status"|role="alert"/);
    // The lock screen's own alert is left to the email view and Remove me's question.
    expect(LOCK.match(/\{alertLine\}/g)).toHaveLength(2);
  });
  it("the sentence that started a pause goes with the first tick, from when the line counts", () => {
    for (const src of [LOCK, APPROVE]) {
      expect(src).toContain('const t = setInterval(function () { setNow(Date.now()); setHeard(""); }, 1000);');
      expect(src).toContain('setMsg(paused ? "" : text);');
      expect(src).toContain('setHeard(paused ? text : "");');
    }
    expect(LOCK.match(/r\.error === "wrong", isPause\(r\)\)/g)).toHaveLength(2);
    expect(APPROVE.match(/r\.error === "wrong", isPause\(r\)\)/g)).toHaveLength(1);
  });
});
