// src/components/LockScreen.jsx
//
// v19.0.0 phase 4 — the lock screen: who is unlocking, their PIN, and the way
// in when no PIN can open it (sign in with email and password).
//
// ── Where it sits ────────────────────────────────────────────────────────────
// Lazy (App's `lazyChunk`, preloaded on a PIN device), and drawn INSIDE App's
// opaque cover (`LockCover.jsx`), which is there from the first frame of a
// lock, so nothing shows through while this chunk loads. The app underneath
// stays mounted, its page `inert` (`locked` is part of BookingApp's
// `anyModal`), and every keydown is held by the key guard (lib/lock-keys.js)
// and handed to `onKey` here. So this screen handles its own keys in that
// handler and nowhere else: a React `onKeyDown` in it would never fire. The
// one exception is Tab, let through for the dialog's focus trap.
//
// It is a SCREEN, not a modal, and does not use `Overlay`: it covers the whole
// app on an opaque ground, so Overlay's blurred scrim would blur nothing (and
// blurs are capped at four), and there is no page behind it to return to. It
// takes `useDialog` for what a dialog owes assistive technology: the role,
// `aria-modal`, a name (the heading marked as the title), focus taken in and
// handed back. The card is the login screen's (DESIGN.md, the lock screen).
//
// ── Three views ──────────────────────────────────────────────────────────────
//   names  — one button per person on this device, and "Sign in with email";
//   pad    — that person's PIN, which submits on the 4th digit;
//   email  — the login form, for a person with no PIN (never set, or cleared
//            after 15 wrong tries), a sign-in the device lost, or anybody
//            not on the list. Signing in this way unlocks for that person.
// One person on the device opens straight on their pad.
//
// What each answer of `unlockAs` says, who can unlock offline and the draft
// warning are `lib/lock-screen.js`'s, tested there.
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { S, R, T, FW, SP, H } from "../lib/constants";
import { mkBtn, useDialog, InlineAlert, ALERT_TONES, Reveal, MODAL_TITLE_ATTR } from "./atoms";
import { PinPad } from "./PinPad";
import { LoginForm } from "./LoginForm";
import { useWinW } from "../hooks/useWinW";
import { useWinH } from "../hooks/useWinH";
import { readCachedRestaurantName } from "../hooks/useGeneralSettings";
import { PIN_LENGTH, waitText } from "../lib/pin";
import { peopleOf, unlockAs, markUnlocked } from "../lib/pin-vault";
import { unlockOption, optionText, unlockErrorText, shortName, draftWarning } from "../lib/lock-screen";
import { lockReasonText } from "../lib/session-lock";
import { setLockKeyHandler } from "../lib/lock-keys";

const TITLE_ATTR = { [MODAL_TITLE_ATTR]: "" };
const HEAD = { fontSize: T.title, fontWeight: FW.bold, color: S.text, margin: 0 };
const LINE = { fontSize: T.lead, color: S.muted, marginTop: SP.tight };
// v19.0.0 phase 5: why it is locked, above the person's name on the pad. A
// device with one person opens straight on the pad, so without it the
// automatic locks would never say which one it was.
const REASON = { fontSize: T.body, fontWeight: FW.medium, color: S.muted, marginBottom: SP.hair };
const WARN = ALERT_TONES.warn;
const OFFLINE = ALERT_TONES.offline;

function firstView(people, ctx) {
  if (people.length === 1 && unlockOption(people[0], ctx).ok) return { kind: "pad", uid: people[0].uid };
  return { kind: "names" };
}

export default function LockScreen({ state, user, online, draft }) {
  const winW = useWinW();
  const winH = useWinH();
  // The restaurant's tablet in landscape (998 × 507): the pad goes BESIDE the
  // words, or the screen runs out of height (DESIGN.md has the numbers).
  const side = winW >= 600 && winH < 640;
  const [restaurantName] = useState(readCachedRestaurantName);
  const people = peopleOf(state.vault);
  const lastUid = state.lock.uid;
  const last = lastUid ? state.vault.people[lastUid] : null;
  const owner = last ? shortName(last) : "";
  const [now, setNow] = useState(Date.now);
  const ctx = { now: now, online: online, sessionUid: lastUid };
  const [view, setView] = useState(function () { return firstView(people, ctx); });
  const [digits, setDigits] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [shakeKey, setShakeKey] = useState(0);
  // The keys act on what is on screen NOW, so the view, the digits and "a
  // check is running" are refs that change the moment they do, as well as
  // state. Measured on DEV: with the view read from the last render, Escape and
  // then four digits arriving before React drew the names again typed a PIN
  // into the pad that had just closed, and counted a wrong try nobody saw.
  const viewRef = useRef(view);
  const typed = useRef("");
  const busyRef = useRef(false);
  const ref = useRef(null);
  const dialog = useDialog(ref);

  const person = view.kind === "pad" ? state.vault.people[view.uid] || null : null;
  // A pad whose person was removed meanwhile (Settings in another tab) shows the
  // names; the keys find nobody to type for (`padPerson`).
  const kind = view.kind === "pad" && !person ? "names" : view.kind;
  const opt = person ? unlockOption(person, ctx) : null;

  // A pause counts down on screen and ends by itself: tick while anybody is in one.
  const anyPaused = people.some(function (p) { return p.pausedUntil > now; });
  useEffect(function () {
    if (!anyPaused) return undefined;
    const t = setInterval(function () { setNow(Date.now()); }, 1000);
    return function () { clearInterval(t); };
  }, [anyPaused]);

  function go(next) {
    viewRef.current = next;
    typed.current = "";
    setDigits("");
    setMsg("");
    setView(next);
  }
  function back() { go({ kind: "names" }); }
  // Whose pad is on screen now, or null.
  function padPerson() {
    const v = viewRef.current;
    return v.kind === "pad" ? state.vault.people[v.uid] || null : null;
  }
  function onPadOf(uid) {
    const v = viewRef.current;
    return v.kind === "pad" && v.uid === uid;
  }

  function submit(p, pin) {
    const name = shortName(p);
    busyRef.current = true;
    setBusy(true);
    setMsg("");
    // The answer is said only on the pad it was typed on: a person who went
    // back meanwhile has left it.
    function done(text, shake) {
      busyRef.current = false;
      setBusy(false);
      setNow(Date.now());
      if (!onPadOf(p.uid)) return;
      typed.current = "";
      setDigits("");
      if (text) setMsg(text);
      if (shake) setShakeKey(function (k) { return k + 1; });
    }
    unlockAs(p.uid, pin, { online: online }).then(function (r) {
      if (r.ok) { done("", false); return; } // the cover leaves; nothing to say
      done(unlockErrorText(r, name, owner), r.error === "wrong");
      if (r.error === "gone" && onPadOf(p.uid)) back();
    }, function () {
      done(unlockErrorText({ error: "?" }, name, owner), false);
    });
  }
  function press(d) {
    const p = padPerson();
    if (!p || busyRef.current || typed.current.length >= PIN_LENGTH) return;
    if (!unlockOption(p, { now: Date.now(), online: online, sessionUid: lastUid }).ok) return;
    typed.current += d;
    setDigits(typed.current);
    setMsg("");
    if (typed.current.length === PIN_LENGTH) submit(p, typed.current);
  }
  function erase() {
    if (!padPerson() || busyRef.current || !typed.current) return;
    typed.current = typed.current.slice(0, -1);
    setDigits(typed.current);
  }

  // The keys, from the guard. A field of the email form types by itself (its
  // default action); everything else is the pad's.
  function onKey(e, within) {
    if (e.key === "Escape") {
      if (viewRef.current.kind !== "names") back();
      return;
    }
    const t = e.target;
    if (within && t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (!padPerson()) return;
    if (/^[0-9]$/.test(e.key)) { e.preventDefault(); press(e.key); }
    else if (e.key === "Backspace") { e.preventDefault(); erase(); }
  }
  const keyRef = useRef(onKey);
  useLayoutEffect(function () { keyRef.current = onKey; });
  useEffect(function () {
    setLockKeyHandler(function (e, within) { keyRef.current(e, within); });
    return function () { setLockKeyHandler(null); };
  }, []);

  // A new view takes focus back into the dialog: the button that opened it is
  // gone, and focus left on <body> would leave the screen reader nowhere.
  useEffect(function () {
    if (kind !== "email" && ref.current) ref.current.focus({ preventScroll: true });
  }, [kind]);

  // ── The draft warning: whose draft, and who would discard it.
  const draftUid = user ? user.uid : null;
  const draftOwner = draftUid && state.vault.people[draftUid]
    ? shortName(state.vault.people[draftUid])
    : (user && user.email ? user.email.split("@")[0] : "");
  const padWarning = draft && person && draftUid && person.uid !== draftUid ? draftWarning(draft, draftOwner, shortName(person)) : "";
  const emailWarning = draft && draftUid ? draftWarning(draft, draftOwner, null) : "";

  const card = {
    background: "var(--bg-sheet)",
    borderRadius: R.auth,
    border: "1px solid var(--border-sheet)",
    boxShadow: "var(--shadow-sheet)",
    padding: side ? "24px 24px" : "32px 24px",
    width: "100%",
    maxWidth: kind === "pad" && side ? 620 : kind === "names" && side ? 560 : 380,
    margin: "auto",
    boxSizing: "border-box",
    outline: "none",
  };

  const header = (
    <div style={{ display: "flex", alignItems: "center", gap: SP.wide, marginBottom: side ? SP.gutter : SP.section }}>
      <img src="/icon.svg" alt="" aria-hidden="true" width={36} height={36} style={{ display: "block", flexShrink: 0 }} />
      <div style={{ fontSize: T.lead, fontWeight: FW.semi, color: S.muted, minWidth: 0 }}>{restaurantName}</div>
    </div>
  );
  const alertLine = (
    <div role="alert" style={{ marginTop: SP.wide }}>
      <Reveal show={!!msg}>{msg ? <InlineAlert>{msg}</InlineAlert> : null}</Reveal>
    </div>
  );

  let body;
  if (kind === "pad") {
    const name = shortName(person);
    const status = !opt.ok
      ? (opt.why === "paused" ? "Paused for " + waitText(opt.left) + " after too many wrong tries" : optionText(opt))
      : busy ? "Checking…" : "Type your PIN";
    const words = (
      <div style={{ minWidth: 0, flex: side ? 1 : undefined }}>
        {header}
        <div style={REASON}>{lockReasonText(state.lock.reason)}</div>
        <h2 {...TITLE_ATTR} style={HEAD}>{name}</h2>
        <div style={LINE}>{status}</div>
        {padWarning ? <InlineAlert tone={WARN.tone} tint={WARN.tint} style={{ marginTop: SP.wide }}>{padWarning}</InlineAlert> : null}
        {alertLine}
      </div>
    );
    const pad = (
      <div style={{ marginTop: side ? SP.none : SP.section, flexShrink: 0 }}>
        <PinPad count={digits.length} onDigit={press} onDelete={erase} onBack={back} disabled={busy || !opt.ok} shakeKey={shakeKey} />
      </div>
    );
    body = side
      ? <div style={{ display: "flex", gap: SP.section, alignItems: "center" }}>{words}{pad}</div>
      : <>{words}{pad}</>;
  } else if (kind === "email") {
    body = (
      <>
        {header}
        <h2 {...TITLE_ATTR} style={HEAD}>Sign in with email</h2>
        <div style={{ ...LINE, marginBottom: SP.gutter }}>With your own email and password. It unlocks the tablet for you.</div>
        {emailWarning ? <InlineAlert tone={WARN.tone} tint={WARN.tint} style={{ marginBottom: SP.wide }}>{emailWarning}</InlineAlert> : null}
        <LoginForm autoFocus onSignedIn={function (u) { if (u && u.uid) markUnlocked(u.uid); }} />
        <button type="button" onClick={back} title="Back to the names" className="mgt-hover-scale"
          style={mkBtn({ width: "100%", marginTop: SP.wide, minHeight: H.touch })}>Back</button>
      </>
    );
  } else {
    body = (
      <>
        {header}
        <h2 {...TITLE_ATTR} style={HEAD}>{lockReasonText(state.lock.reason)}</h2>
        <div style={LINE}>Tap your name to unlock.</div>
        {online ? null : (
          <InlineAlert tone={OFFLINE.tone} tint={OFFLINE.tint} style={{ marginTop: SP.wide }}>
            {owner ? "Offline: only " + owner + " can unlock right now." : "Offline: nobody can unlock right now."}
          </InlineAlert>
        )}
        <div style={{ display: "grid", gridTemplateColumns: side ? "repeat(auto-fill, minmax(150px, 1fr))" : "1fr", gap: SP.mid, marginTop: SP.gutter }}>
          {people.map(function (p) {
            const o = unlockOption(p, ctx);
            const name = shortName(p);
            const why = o.ok ? "" : optionText(o);
            const viaEmail = !o.ok && (o.why === "noPin" || o.why === "cleared");
            const off = !o.ok && !viaEmail;
            return (
              <button key={p.uid} type="button" disabled={off}
                onClick={function () { go(o.ok ? { kind: "pad", uid: p.uid } : { kind: "email" }); }}
                title={o.ok ? "Unlock as " + name : viaEmail ? name + " signs in with email and password" : name + " cannot unlock right now"}
                className="mgt-hover-scale"
                style={Object.assign(mkBtn({ minHeight: H.pad, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: SP.hair }), off ? { opacity: 0.5, cursor: "default" } : null)}>
                <span style={{ fontSize: T.lead, fontWeight: FW.semi }}>{name}</span>
                {why ? <span style={{ fontSize: T.small, fontWeight: FW.medium }}>{why}</span> : null}
              </button>
            );
          })}
        </div>
        <button type="button" onClick={function () { go({ kind: "email" }); }} title="Sign in with your email and password instead"
          className="mgt-hover-scale" style={mkBtn({ width: "100%", marginTop: SP.gutter, minHeight: H.touch })}>Sign in with email</button>
      </>
    );
  }

  return (
    <div ref={ref} {...dialog} style={card}>{body}</div>
  );
}
