// src/components/ApprovalModal.jsx
//
// v19.0.0 phase 10 — "Approval needed": somebody signed in on a PIN device met a
// refusal, and somebody else on it holds the right. The approver taps their name
// and types their PIN, and the person's one action carries on by itself, still as
// the person (lib/approval.js says what that covers and when it ends).
//
// Lazy, and preloaded on a PIN device (App, beside the lock screen), so the first
// refusal does not wait on the network for it.
//
// ── What it shows ────────────────────────────────────────────────────────────
// Every approver this device has, live: somebody with no PIN or in a pause is
// greyed and says so. One approver opens straight on their pad; with more, the
// names come first and the pad's Back returns to them. What the approval is FOR is
// on it when it is about a booking (`ask.about`), because the approver is agreeing
// to that and not to a right in general.
//
// ── Its PIN is the lock screen's ─────────────────────────────────────────────
// `approveAs` asks the same question the lock does, so a wrong PIN counts and
// pauses the same person the same way: a second place to type a PIN must never be
// a way round the pause.
//
// ── Its keys ─────────────────────────────────────────────────────────────────
// The digits, Backspace and Escape, from a capture listener on `window`, and NO
// key but Tab and a modified one reaches the app under it: a letter typed here
// must not open a form behind the question. Native activation is untouched (Enter
// and Space still press a focused button). It lets go the moment the dialog starts
// to leave, or what the approval opened would lose its first keys. As on the lock
// screen, the view, the digits and "a check is running" are refs as well as state,
// because keys can arrive faster than React draws.
import { useState, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { S, T, FW, SP, H, BTN } from "../lib/constants";
import { Overlay, AutoHeight, mkBtn, useModalPresence, MODAL_TITLE_ATTR } from "./atoms";
import { PinPad } from "./PinPad";
import { PinStatus } from "./PinStatus";
import { useWinW } from "../hooks/useWinW";
import { useWinH } from "../hooks/useWinH";
import { PIN_LENGTH } from "../lib/pin";
import { pinState, subscribePin, approveAs, updateAs, logAs } from "../lib/pin-vault";
import { sessionLine } from "../lib/session-log";
import { unlockOption, optionText, shortName } from "../lib/lock-screen";
import { isPause, blockedLine } from "../lib/pin-status";
import { approverUids, needText } from "../lib/approval";
import { APPROVAL_TITLE, APPROVAL_OFFLINE, APPROVAL_NAMES, approvalLine, approvalErrorText } from "../lib/approval-copy";
import { keyHint } from "../lib/shortcuts";

const TITLE_ATTR = { [MODAL_TITLE_ATTR]: "" };
const HEAD = { fontSize: T.title, fontWeight: FW.bold, color: S.text, margin: 0 };
const ABOUT = { fontSize: T.lead, fontWeight: FW.semi, color: S.text, marginTop: SP.base, overflowWrap: "anywhere" };
const LINE = { fontSize: T.lead, color: S.muted, marginTop: SP.base };
const STATUS = { color: S.text, fontWeight: FW.medium, marginTop: SP.base };
// Through `filter`, which `.mgt-hover-scale` eases and `opacity` is not in (PinPad.jsx).
const OFF = { filter: "opacity(0.5)", cursor: "default" };
// What `viewRef` holds once the dialog is done with: no key, tap or late answer
// acts after it (ModalPresence keeps the dialog mounted through its exit).
const CLOSED = { kind: "closed" };

// `ask` is App's payload: {cap, need, lacks, again, gone, detail, booking, about}.
export default function ApprovalModal({ ask, me, uid, roles, online, onApproved, onClose }) {
  const winW = useWinW();
  const winH = useWinH();
  // The restaurant's tablet in landscape (998 × 507): the pad goes beside the
  // words, as on the lock screen. With the footer the card is 451px there, under
  // Overlay's 90dvh (456).
  const side = winW >= 600 && winH < 640;
  const state = useSyncExternalStore(subscribePin, pinState);
  const { leaving } = useModalPresence();
  const people = state.vault.people;
  const uids = approverUids(people, roles, ask.need, uid);
  const [view, setView] = useState(function () {
    return uids.length === 1 ? { kind: "pad", uid: uids[0] } : { kind: "names" };
  });
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  // The wrong try that started a pause: heard, not drawn (PinStatus.jsx).
  const [heard, setHeard] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  const [now, setNow] = useState(Date.now);
  const viewRef = useRef(view);
  const typed = useRef("");
  const busyRef = useRef(false);
  const bodyRef = useRef(null);

  // Offline is asked of the dialog, not of each name: nobody can approve then.
  const ctx = { now: now, online: true, sessionUid: null };
  const what = needText(ask.lacks);
  // Somebody who left the device, or lost the right, while their pad was open.
  const person = view.kind === "pad" && uids.indexOf(view.uid) >= 0 ? people[view.uid] : null;
  const kind = person ? "pad" : "names";
  const opt = person ? unlockOption(person, ctx) : null;
  const name = person ? shortName(person) : "";

  // A pause counts down on screen and ends by itself.
  const anyPaused = uids.some(function (u) { return people[u].pausedUntil > now; });
  useEffect(function () {
    if (!anyPaused) return undefined;
    const t = setInterval(function () { setNow(Date.now()); setHeard(""); }, 1000);
    return function () { clearInterval(t); };
  }, [anyPaused]);

  function close() {
    if (viewRef.current === CLOSED) return;
    viewRef.current = CLOSED;
    onClose();
  }
  // A locked device has no question open on it.
  const closeRef = useRef(close);
  useLayoutEffect(function () { closeRef.current = close; });
  useEffect(function () {
    return subscribePin(function () { if (pinState().lock.locked) closeRef.current(); });
  }, []);

  function go(next, text) {
    viewRef.current = next;
    typed.current = "";
    setDigits("");
    setMsg(text || "");
    setHeard("");
    setNow(Date.now());
    setView(next);
  }
  // After a wrong PIN the dots stay filled for the shake, as on the lock screen.
  function fail(text, shake, paused) {
    typed.current = "";
    if (!shake) setDigits("");
    setMsg(paused ? "" : text);
    setHeard(paused ? text : "");
    if (shake) setShakeKey(function (k) { return k + 1; });
  }
  function shaken() { setDigits(typed.current); }

  // Four digits typed. Its answer counts only on the pad it was asked from.
  function full(v, pin) {
    const who = shortName(pinState().vault.people[v.uid]);
    busyRef.current = true;
    setBusy(true);
    setMsg("");
    setHeard("");
    function settle() {
      busyRef.current = false;
      setBusy(false);
      setNow(Date.now());
    }
    approveAs(v.uid, pin, { online: online }).then(function (r) {
      settle();
      if (viewRef.current !== v) return;
      if (r.ok) {
        viewRef.current = CLOSED;
        // The line is under the approver's own sign-in. App writes it, before the
        // action's own write over the same connection (`updateAs`), and only when
        // there is still something to approve.
        onApproved({
          name: who,
          log: function () { logAs(v.uid, [sessionLine("approve", { name: me, label: what, detail: ask.detail, booking: ask.booking })]); },
          via: function (node, patch) { return updateAs(v.uid, node, patch); },
        });
        return;
      }
      if (r.error === "gone") { go({ kind: "names" }, approvalErrorText(r, who)); return; }
      fail(approvalErrorText(r, who), r.error === "wrong", isPause(r));
    }, function () {
      settle();
      if (viewRef.current === v) fail(approvalErrorText({ error: "?" }, who), false);
    });
  }
  // Whether the pad on screen takes a digit now.
  function takes(v) {
    if (v.kind !== "pad" || online === false || uids.indexOf(v.uid) < 0) return false;
    const p = pinState().vault.people[v.uid];
    return !!p && unlockOption(p, { now: Date.now(), online: true, sessionUid: null }).ok;
  }
  function press(d) {
    const v = viewRef.current;
    if (!takes(v) || busyRef.current || typed.current.length >= PIN_LENGTH) return;
    typed.current += d;
    setDigits(typed.current);
    setMsg("");
    if (typed.current.length === PIN_LENGTH) full(v, typed.current);
  }
  function erase() {
    if (viewRef.current.kind !== "pad" || busyRef.current || !typed.current) return;
    typed.current = typed.current.slice(0, -1);
    setDigits(typed.current);
  }

  function onKey(e) {
    if (e.key === "Tab" || e.metaKey || e.ctrlKey || e.altKey) return;
    e.stopPropagation();
    if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === "Backspace") { e.preventDefault(); erase(); }
  }
  const keyRef = useRef(onKey);
  useLayoutEffect(function () { keyRef.current = onKey; });
  useEffect(function () {
    if (leaving) return undefined;
    function heard(e) { keyRef.current(e); }
    window.addEventListener("keydown", heard, true);
    return function () { window.removeEventListener("keydown", heard, true); };
  }, [leaving]);

  // A new view takes focus back into the dialog: the button that opened it is gone.
  const firstKind = useRef(kind);
  useEffect(function () {
    if (firstKind.current === kind) return;
    firstKind.current = kind;
    const dialog = bodyRef.current ? bodyRef.current.closest('[role="dialog"]') : null;
    if (dialog) dialog.focus({ preventScroll: true });
  }, [kind]);

  // Offline nobody can approve, whoever is picked.
  const blocked = online === false ? blockedLine({ why: "offline" }, 0, APPROVAL_OFFLINE)
    : opt && !opt.ok ? blockedLine(opt, person.fails, APPROVAL_OFFLINE) : null;
  const status = blocked ? blocked.line
    : kind === "names" ? APPROVAL_NAMES
    : busy ? "Checking…"
    : "Type " + name + "'s PIN";
  const several = uids.length > 1;

  const words = (
    <div style={{ minWidth: 0, flex: side && kind === "pad" ? 1 : undefined }}>
      <h2 {...TITLE_ATTR} style={HEAD}>{APPROVAL_TITLE}</h2>
      {ask.about ? <div style={ABOUT}>{ask.about}</div> : null}
      <div style={LINE}>{approvalLine(me, what, kind === "pad" ? name : "")}</div>
      <PinStatus line={status} busy={!blocked && kind !== "names" && !!busy} tone={blocked ? blocked.tone : null} counting={!!blocked && blocked.counting}
        refusal={msg} heard={heard} style={STATUS} />
    </div>
  );

  const body = kind === "pad" ? (
    <div style={side ? { display: "flex", gap: SP.section, alignItems: "center" } : undefined}>
      {words}
      <div style={{ marginTop: side ? SP.none : SP.section, flexShrink: 0 }}>
        <PinPad count={digits.length} onDigit={press} onDelete={erase}
          onBack={several ? function () { go({ kind: "names" }); } : null}
          backLabel="Back" backTitle="Back to the names"
          disabled={!!blocked} shakeKey={shakeKey} onShaken={shaken} />
      </div>
    </div>
  ) : (
    <div>
      {words}
      <div style={{ display: "grid", gridTemplateColumns: winW >= 600 ? "repeat(auto-fit, minmax(150px, 1fr))" : "1fr", gap: SP.mid, marginTop: SP.gutter }}>
        {uids.map(function (u) {
          const o = unlockOption(people[u], ctx);
          const n = shortName(people[u]);
          const off = !o.ok || online === false;
          return (
            <button key={u} type="button" disabled={off} className="mgt-hover-scale"
              onClick={function () { go({ kind: "pad", uid: u }); }}
              title={off ? n + " cannot approve right now" : n + " approves this with their PIN"}
              style={Object.assign(mkBtn({ minHeight: H.pad, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: SP.hair }), off ? OFF : null)}>
              <span style={{ fontSize: T.lead, fontWeight: FW.semi }}>{n}</span>
              {o.ok ? null : <span style={{ fontSize: T.small, fontWeight: FW.medium }}>{optionText(o)}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );

  const footer = (
    <div style={{ display: "flex", justifyContent: "flex-end" }}>
      <button type="button" className="mgt-hover-scale mgt-press" onClick={close}
        title={"Approve nothing; nothing changes" + keyHint("close")}
        style={mkBtn({ minHeight: H.touch, padding: "10px 18px", background: BTN.quiet })}>Cancel</button>
    </div>
  );

  return (
    <Overlay onClose={close} footer={footer} maxWidth={side ? 660 : 460}>
      <AutoHeight watch={kind}>
        <div ref={bodyRef}>{body}</div>
      </AutoHeight>
    </Overlay>
  );
}
