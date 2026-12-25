// tests/approval-modal.test.js — v19.0.0 phase 10: the "Approval needed" dialog
// (src/components/ApprovalModal.jsx) and the pill that says an approval holds.
//
// The dialog's own handlers are lifted out of its comment-stripped source and run
// (tests/lift.js), because keys arrive faster than React draws and every rule here is
// about what one does NOW: which pad takes a digit, what a late answer may still do,
// and which keys reach the app underneath. The pills are called as the functions they
// are and their element trees read; nothing is mounted.
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { liftFunction, compiler } from "./lift.js";
import { appCode } from "./app-source.js";
import * as pin from "../src/lib/pin.js";
import * as lockScreen from "../src/lib/lock-screen.js";
import * as sessionLog from "../src/lib/session-log.js";
import * as approvalCopy from "../src/lib/approval-copy.js";
import * as pinStatus from "../src/lib/pin-status.js";
import { RefusalToast } from "../src/components/RefusalToast.jsx";
import { StatusToasts } from "../src/components/StatusToasts.jsx";
import { PinPad } from "../src/components/PinPad.jsx";
import { Toast } from "../src/components/atoms.jsx";
import { MODAL_Z } from "../src/hooks/useModalStack.js";
import { setPinDevice, setPinVault, resetPinStore, pinState } from "../src/lib/pin-store.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const SRC = read("components/ApprovalModal.jsx");
const APP = appCode();

// Every element in a tree of React elements, depth first.
function elements(node, out = []) {
  if (Array.isArray(node)) node.forEach((n) => elements(n, out));
  else if (node && typeof node === "object" && node.props) {
    out.push(node);
    elements(node.props.children, out);
  }
  return out;
}

// ── The dialog, run ──────────────────────────────────────────────────────────
describe("the dialog's keys, digits and answers", () => {
  const NAMES = ["close", "go", "fail", "shaken", "full", "takes", "press", "erase", "onKey"];
  const LIFTED = NAMES.map((n) => liftFunction(SRC, n));
  const compile = compiler({ pin, "lock-screen": lockScreen, "session-log": sessionLog, "approval-copy": approvalCopy, "pin-status": pinStatus });
  const V = pin.makeVerifier("4821", { rounds: 10000 });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  beforeEach(async () => {
    store.clear();
    resetPinStore();
    const verifier = await V;
    setPinDevice({ id: "dev12345", name: "Bar tablet", since: 1 });
    const person = (uid, name) => ({ uid, email: uid + "@x.es", name, verifier });
    setPinVault({ people: { ana: person("ana", "Ana"), ben: person("ben", "Ben"), cas: person("cas", "Cas") } });
  });

  // One open dialog on `view`. `answers`: what each `approveAs` gives, in order
  // (a promise stays a promise, for an answer that lands late).
  function dialog(o) {
    const opts = { online: true, uids: ["ben", "cas"], view: { kind: "pad", uid: "ben" }, answers: [], ...o };
    const h = { log: [], msgs: [], heard: [], shakes: 0, digits: "", asked: [] };
    const CLOSED = { kind: "closed" };
    const env = {
      CLOSED, uids: opts.uids, online: opts.online, me: "Ana", what: "delete bookings",
      ask: { detail: "{b:b1} · 2026-11-28 20:00", booking: "b1" },
      viewRef: { current: opts.view }, typed: { current: "" }, busyRef: { current: false },
      setDigits: (v) => { h.digits = v; }, setMsg: (v) => h.msgs.push(v), setHeard: (v) => h.heard.push(v), setNow: () => {}, setBusy: () => {},
      setShakeKey: (f) => { h.shakes = f(h.shakes); }, setView: (v) => h.log.push("view " + v.kind),
      pinState,
      approveAs: (uid, p, ctx) => {
        h.asked.push(uid + " " + p + " " + ctx.online);
        const a = opts.answers.shift();
        return a instanceof Promise ? a : a === "throw" ? Promise.reject(new Error("x")) : Promise.resolve(a);
      },
      logAs: (uid, entries) => h.log.push("log " + uid + " " + entries[0].text),
      updateAs: (uid, node, patch) => { h.log.push("write " + uid + " " + node + " " + JSON.stringify(patch)); return Promise.resolve(); },
      onApproved: (by) => { h.by = by; h.log.push("approved by " + by.name); },
      onClose: () => h.log.push("closed"),
    };
    h.env = env;
    h.fn = compile(SRC, LIFTED, env);
    h.key = (key, mods) => {
      const e = { key, stopped: false, prevented: false, stopPropagation() { e.stopped = true; }, preventDefault() { e.prevented = true; }, ...mods };
      h.fn.onKey(e);
      return (e.stopped ? "stopped" : "through") + (e.prevented ? " prevented" : "");
    };
    h.type = (digits) => [...digits].forEach((d) => h.key(d));
    h.shown = () => h.msgs[h.msgs.length - 1];
    h.said = () => h.heard[h.heard.length - 1];
    return h;
  }

  it("four digits ask, over the approver picked and the connection it has", async () => {
    const h = dialog({ answers: [{ ok: true }] });
    h.type("482");
    expect(h.asked).toEqual([]);
    h.type("1");
    expect(h.asked).toEqual(["ben 4821 true"]);
  });
  it("a right PIN: the answer, whose line in the log and whose write are the approver's", async () => {
    const h = dialog({ answers: [{ ok: true }] });
    h.type("4821");
    await flush();
    expect(h.log, "App says whether there is anything to log").toEqual(["approved by Ben"]);
    h.by.log();
    await h.by.via("bookings", { b1: null });
    expect(h.log.slice(1)).toEqual([
      "log ben approved for Ana: delete bookings · {b:b1} · 2026-11-28 20:00 · Bar tablet",
      'write ben bookings {"b1":null}',
    ]);
  });
  it("after it nothing acts: the dialog is only leaving", async () => {
    const h = dialog({ answers: [{ ok: true }, { ok: true }] });
    h.type("4821");
    await flush();
    h.type("4821");
    h.key("Escape");
    await flush();
    expect(h.asked).toHaveLength(1);
    expect(h.log).toEqual(["approved by Ben"]);
  });
  it("a wrong PIN says so, shakes the dots as they are, and the pad takes four more", async () => {
    const h = dialog({ answers: [{ error: "wrong", result: { fails: 1 } }, { ok: true }] });
    h.type("1357");
    await flush();
    expect(h.digits, "filled while they shake").toHaveLength(4);
    h.fn.shaken();
    expect(h.digits).toBe("");
    expect(h.shakes).toBe(1);
    expect(h.shown()).toMatch(/Wrong PIN/);
    expect(h.log).toEqual([]);
    h.type("4821");
    expect(h.asked).toHaveLength(2);
  });
  // The line counts the pause down, so its sentence is heard and not drawn.
  it("a pause, the fifth wrong try's or one met running: heard, and no sentence beside the counting line", async () => {
    for (const [a, shakes] of [[{ error: "wrong", result: { fails: 5, pausedUntil: 9e15 } }, 1], [{ error: "paused", left: 30000 }, 0]]) {
      const h = dialog({ answers: [a] });
      h.type("1357");
      await flush();
      expect(h.said()).toMatch(/Paused for 30/);
      expect(h.shown()).toBe("");
      expect(h.shakes).toBe(shakes);
    }
  });
  it("a digit typed into the shake is the first of four, and Delete has nothing to take back", async () => {
    const h = dialog({ answers: [{ error: "wrong", result: { fails: 1 } }, { ok: true }] });
    h.type("1357");
    await flush();
    h.key("Backspace");
    expect(h.digits, "nothing of the wrong PIN is left to delete").toHaveLength(4);
    h.type("4");
    expect(h.digits).toBe("4");
    h.fn.shaken();
    expect(h.digits, "the shake's end is not a reset").toBe("4");
    h.type("821");
    expect(h.asked[1]).toBe("ben 4821 true");
  });
  it("any other answer is said without a shake, and so is a throw", async () => {
    for (const a of [{ error: "network" }, { error: "signedOut" }, "throw"]) {
      const h = dialog({ answers: [a] });
      h.type("4821");
      await flush();
      expect(h.shakes).toBe(0);
      expect(h.digits, "and the dots empty at once").toBe("");
      expect(h.shown()).not.toBe("");
      expect(h.log).toEqual([]);
    }
  });
  it("somebody taken off the device meanwhile: back to the names, with the reason", async () => {
    const h = dialog({ answers: [{ error: "gone" }] });
    h.type("4821");
    await flush();
    expect(h.log).toEqual(["view names"]);
    expect(h.shown()).toBe("Ben is no longer on this device.");
  });
  it("a check is running: no digit, no second check, no delete", async () => {
    const h = dialog({ answers: [new Promise(() => {})] });
    h.type("4821");
    h.type("9");
    h.key("Backspace");
    expect(h.asked).toHaveLength(1);
    expect(h.digits).toBe("4821");
  });
  it("Cancel while it checks: the answer does nothing, right PIN or not", async () => {
    let land;
    const h = dialog({ answers: [new Promise((r) => { land = r; })] });
    h.type("4821");
    h.key("Escape");
    expect(h.log).toEqual(["closed"]);
    land({ ok: true });
    await flush();
    expect(h.log, "no line in the log and nothing approved").toEqual(["closed"]);
  });
  it("Back while it checks: the answer is for a pad that is gone", async () => {
    let land;
    const h = dialog({ answers: [new Promise((r) => { land = r; })] });
    h.type("4821");
    h.fn.go({ kind: "names" });
    land({ error: "wrong", result: { fails: 1 } });
    await flush();
    expect(h.shakes).toBe(0);
    expect(h.msgs.filter((m) => m)).toEqual([]);
  });
  it("closing is once", () => {
    const h = dialog();
    h.key("Escape");
    h.key("Escape");
    h.fn.close();
    expect(h.log).toEqual(["closed"]);
  });

  it("no pad takes a digit offline, in a pause, with no PIN, on the names, or for somebody who lost the right", () => {
    const typed = (o, patch) => {
      if (patch) {
        const v = pinState().vault;
        setPinVault({ people: { ...v.people, ben: { ...v.people.ben, ...patch } } });
      }
      const h = dialog(o);
      h.type("4821");
      return h.asked.length + (h.digits ? 1 : 0);
    };
    expect(typed({ online: false })).toBe(0);
    expect(typed({ view: { kind: "names" } })).toBe(0);
    expect(typed({ uids: ["cas"] })).toBe(0);
    expect(typed({ answers: [{ ok: true }] }, {}), "and it does otherwise").toBe(2);
    expect(typed({}, { pausedUntil: Date.now() + 60000 })).toBe(0);
    expect(typed({}, { pausedUntil: 0, verifier: null })).toBe(0);
  });

  it("Delete takes back one digit, and on the names nothing", () => {
    const h = dialog();
    h.type("48");
    h.key("Backspace");
    expect(h.digits).toBe("4");
    h.key("Backspace");
    h.key("Backspace");
    expect(h.digits).toBe("");
    const n = dialog({ view: { kind: "names" } });
    expect(n.key("Backspace"), "taken, so the app under it does not act").toBe("stopped prevented");
  });

  // The app under the question: a letter would open a form behind it, and Enter in
  // the delete confirm would delete. Tab and a combination are the browser's.
  it("no key but Tab and a modified one reaches the app", () => {
    const h = dialog();
    for (const k of ["n", "D", "?", "ArrowDown", "Enter", " ", "/", "F2"]) expect(h.key(k), k).toBe("stopped");
    expect(h.key("5")).toBe("stopped prevented");
    expect(h.key("Tab")).toBe("through");
    expect(h.key("z", { metaKey: true })).toBe("through");
    expect(h.key("z", { ctrlKey: true })).toBe("through");
    expect(h.key("1", { altKey: true })).toBe("through");
    expect(h.digits, "a modified digit is not a digit").toBe("5");
  });
});

describe("how the dialog is put together", () => {
  it("its keys are a capture listener on window, let go the moment it starts to leave", () => {
    expect(SRC).toContain("if (leaving) return undefined;");
    expect(SRC).toContain('window.addEventListener("keydown", heard, true);');
    expect(SRC).toContain('window.removeEventListener("keydown", heard, true);');
    expect(SRC).not.toContain("onKeyDown");
  });
  it("a lock closes it: no question stays open on a locked device", () => {
    expect(SRC).toContain("return subscribePin(function () { if (pinState().lock.locked) closeRef.current(); });");
  });
  it("is an Overlay with a footer Cancel, a heading that names it, and its status line", () => {
    expect(SRC).toContain("<Overlay onClose={close} footer={footer}");
    expect(SRC).toMatch(/onClick=\{close\}[^>]*>Cancel<\/button>/);
    expect(SRC).toContain("<h2 {...TITLE_ATTR} style={HEAD}>{APPROVAL_TITLE}</h2>");
    expect(SRC).toContain("const TITLE_ATTR = { [MODAL_TITLE_ATTR]: \"\" };");
    expect(SRC).toContain("<PinStatus line={status}");
    expect(SRC).toContain("<AutoHeight watch={kind}>");
  });
  it("signs the line as the approver, and App writes it before the approval is in force", () => {
    expect(SRC).not.toContain("logSession");
    expect(SRC).toContain('log: function () { logAs(v.uid, [sessionLine("approve"');
    const fn = liftFunction(APP, "approved");
    expect(fn.indexOf("by.log();")).toBeGreaterThan(fn.indexOf("if(gone)"));
    expect(fn.indexOf("by.log();")).toBeLessThan(fn.indexOf("grantApproval("));
  });
  it("the pad's Back is for several approvers alone", () => {
    expect(SRC).toContain("const several = uids.length > 1;");
    expect(SRC).toContain('onBack={several ? function () { go({ kind: "names" }); } : null}');
  });
  it("App puts it above every modal and below the popups, and its answer goes through the ref", () => {
    expect(APP).toMatch(/const approvalModal=<div style=\{\{position:"relative",zIndex:270\}\}><ModalPresence show=\{!!approveAsk\}>/);
    expect(APP).toContain("onApproved={function(by){actionsRef.current.approved(by);}}");
    expect(APP).toContain("{discardModal}{logoutModal}{approvalModal}");
  });
  it("only the split menu ranks over it", () => {
    expect(MODAL_Z.slice(-2)).toEqual(["approve", "splitmenu"]);
  });
});

// ── The pad with no way back ─────────────────────────────────────────────────
describe("PinPad", () => {
  const pad = (o) => elements(PinPad({ count: 0, onDigit: () => {}, onDelete: () => {}, ...o }));
  const buttons = (els) => els.filter((e) => e.type === "button").map((e) => e.props.title);
  it("has a Back with somewhere to go back to, and an empty place without", () => {
    expect(buttons(pad({ onBack: () => {} }))).toContain("Back to the names");
    const none = pad({ onBack: null });
    expect(buttons(none)).toHaveLength(11);
    expect(buttons(none)).not.toContain("Back to the names");
    // The grid still has its twelve places, so the 0 stays in the middle.
    expect(none.filter((e) => e.type === "span" && e.props["aria-hidden"] === "true")).toHaveLength(1);
  });
});

// ── What says an approval holds ──────────────────────────────────────────────
describe("the pill over what an approval opened (RefusalToast)", () => {
  const box = { top: 10, left: 0, width: 500 };
  const shows = (msg, approved) => elements(RefusalToast({ msg, approved })).find((e) => e.type === Toast).props.show;
  it("a refusal shows as it always did, approval or not", () => {
    expect(shows({ text: "No.", show: true, ...box }, false)).toBe(true);
    expect(shows({ text: "No.", show: true, ...box }, true)).toBe(true);
    expect(shows({ text: "No.", show: false, ...box }, true)).toBe(false);
    expect(shows(null, true)).toBe(false);
  });
  it("an approval's only while it holds under something open: the save that spends it takes it away", () => {
    expect(shows({ text: "Approved", good: true, show: true, ...box }, true)).toBe(true);
    expect(shows({ text: "Approved", good: true, show: true, ...box }, false)).toBe(false);
    expect(shows({ text: "Approved", good: true, show: false, ...box }, true)).toBe(false);
  });
  it("in the success tone, where a refusal is a warning", () => {
    const tone = (msg) => elements(RefusalToast({ msg, approved: true })).find((e) => e.props.tone).props.tone;
    expect(tone({ text: "a", good: true, show: true, ...box })).toBe("var(--success-text)");
    expect(tone({ text: "a", show: true, ...box })).toBe("var(--warn-text)");
  });
});

describe("the same words in the toast slot, with nothing open (StatusToasts)", () => {
  const base = { bookingsReady: true, onUndo: () => {} };
  const top = (o) => {
    const on = elements(StatusToasts({ ...base, ...o })).filter((e) => e.type === Toast && e.props.show);
    expect(on.length).toBeLessThanOrEqual(1);
    return on.length ? on[0].key : null;
  };
  it("shows while it holds, and is nothing otherwise", () => {
    expect(top({ approval: "Approved by Ben: delete bookings" })).toBe("approval");
    expect(top({ approval: "" })).toBe(null);
    expect(top({})).toBe(null);
  });
  it("yields to what answers the last press, and outranks only the greeting", () => {
    const approval = "Approved by Ben: delete bookings";
    expect(top({ approval, dragMsg: { text: "x", good: false } })).toBe("dragmsg");
    expect(top({ approval, undoInfo: { kind: "delete" } })).toBe("undo");
    expect(top({ approval, reshuffled: "saved", reshuffledMsg: "x" })).toBe("reshuffled");
    expect(top({ approval, resyncing: true })).toBe("resync");
    expect(top({ approval, loadShown: true, loadMsg: "x" })).toBe("approval");
  });
});

// ── The two surfaces that had to learn of it ─────────────────────────────────
describe("Settings → Vouchers' Issue", () => {
  const V = read("components/VouchersSettings.jsx");
  it("hands over its own press, and while a manager is asked says nothing and keeps what was typed", () => {
    expect(V).toContain("}, doIssue);");
    const asked = V.indexOf("if (r && r.asked) return;");
    expect(asked).toBeGreaterThan(-1);
    expect(asked).toBeLessThan(V.indexOf("if (!r || !r.ok)"));
    expect(asked).toBeLessThan(V.indexOf('setAmount("");'));
    expect(APP).toContain('return {ok:false,asked:no==="asked",error:"You don\'t have permission to issue vouchers."};');
  });
});

describe("the inbox", () => {
  it("is told whether it is on top, by the one derivation of that", () => {
    expect(APP).toContain('onTop={topModalId==="inbox"}');
  });
  it("its three booking actions carry themselves on", () => {
    const W = read("hooks/useWhatsApp.js");
    for (const [name, call] of [["waAccept", "conv, over"], ["waOpenLinked", "conv"], ["waApplyModify", "conv"]]) {
      expect(W, name).toContain('later("' + name + '", ' + call + ")");
    }
  });
});
