// src/components/LockScreen.jsx
//
// v19.0.0 phase 4 — the lock screen: who is unlocking, their PIN, and the way
// in when no PIN can open it (sign in with email and password). Phase 6 adds
// what a person does to their own place on the device from here: Add me,
// Forgot PIN, Change my PIN and Remove me, and a PIN chosen after an email
// sign-in.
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
// ── The views ────────────────────────────────────────────────────────────────
//   names  — one button per person on this device, then Add me and Sign in
//            with email;
//   pad    — one person's pad, in one of three modes:
//              unlock  their PIN, which unlocks on the 4th digit; under it
//                      Forgot PIN, Change my PIN and Remove me;
//              check   their PIN once more, before Change my PIN or Remove me
//                      (`checkAs`: a wrong one counts as it does at unlock);
//              new     a new PIN typed twice, after Change my PIN and after an
//                      email sign-in ("Set a PIN for next time", Not now);
//   remove — Remove me's last step, after the PIN: "Confirm — remove me";
//   email  — the login form, for Sign in with email, Add me and Forgot PIN
//            (`emailCopy`). Signing in this way unlocks for that person, after
//            the new-PIN steps where `emailNext` says so.
// One person on the device opens straight on their pad. Back (and Escape) go
// one step back: a mode of somebody's pad, and Forgot PIN's email view, to
// their pad; everything else to the names.
//
// What each answer of the vault says, who can unlock offline and the draft
// warning are `lib/lock-screen.js`'s; every sentence and decision of the phase 6
// views is `lib/pin-self.js`'s. Both are tested there.
import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { S, R, T, FW, SP, H, IC } from "../lib/constants";
import { BusyMark, mkBtn, mkDangerBtn, useDialog, InlineAlert, ALERT_TONES, Reveal, MODAL_TITLE_ATTR } from "./atoms";
import { TrashIcon } from "./Icons";
import { PinPad, PIN_PAD_HEIGHT } from "./PinPad";
import { PinStatus } from "./PinStatus";
import { LoginForm } from "./LoginForm";
import { useWinW } from "../hooks/useWinW";
import { useWinH } from "../hooks/useWinH";
import { readCachedRestaurantName } from "../hooks/useGeneralSettings";
import { PIN_LENGTH } from "../lib/pin";
import {
  peopleOf, pinState, unlockAs, checkAs, unlockChecked, setNewPin, keepSignedIn, signInMain, mainIs,
  removePerson, signOutMain, markUnlocked, logAs, tookOverFrom, LOG_WAIT_MS,
} from "../lib/pin-vault";
import { sessionLine } from "../lib/session-log";
import { unlockOption, optionText, unlockErrorText, shortName, draftWarning } from "../lib/lock-screen";
import { isPause, blockedLine } from "../lib/pin-status";
import { backFrom, needsThemHere, emailCopy, emailNext, newPinNext, padCopy, removeCopy, keepErrorText } from "../lib/pin-self";
import { mainSignInGoes } from "../lib/pin-roster";
import { unsentState } from "../lib/outbox-store";
import { afreshText, afreshSaid } from "../lib/leave";
import { lockReasonText } from "../lib/session-lock";
import { setLockKeyHandler } from "../lib/lock-keys";
import { markArmed, armSettled } from "../lib/arm-guard";

const TITLE_ATTR = { [MODAL_TITLE_ATTR]: "" };
const HEAD = { fontSize: T.title, fontWeight: FW.bold, color: S.text, margin: 0 };
const LINE = { fontSize: T.lead, color: S.muted, marginTop: SP.tight };
// The status line's plain ink (PinStatus.jsx), where LINE was.
const STATUS = { color: S.muted, marginTop: SP.tight };
// v19.0.0 phase 5: why it is locked, above the person's name on the pad. A
// device with one person opens straight on the pad, so without it the
// automatic locks would never say which one it was. Phase 6: in the pad's other
// modes, what the pad is for ("Change your PIN").
const REASON = { fontSize: T.body, fontWeight: FW.medium, color: S.muted, marginBottom: SP.hair };
// A neutral word about what just happened ("Ana is no longer on this device"),
// in its own always-mounted `role="status"`.
const NOTE = { fontSize: T.body, color: S.muted, marginTop: SP.wide };
const WARN = ALERT_TONES.warn;
// The pad's own three, under it: smaller than its keys, because they are not
// what the pad is mostly for.
const SMALL = mkBtn({ minHeight: H.control, fontSize: T.body });
// Through `filter`, which `.mgt-hover-scale` eases and `opacity` is not in (PinPad.jsx).
const OFF = { filter: "opacity(0.5)", cursor: "default" };
// The names on the tablet, as tall as the pad a tap on one puts in their place.
const NAMES_SIDE = { minHeight: PIN_PAD_HEIGHT, display: "flex", flexDirection: "column", justifyContent: "center" };

function firstView(people, ctx) {
  if (people.length === 1 && unlockOption(people[0], ctx).ok) return { kind: "pad", uid: people[0].uid, mode: "unlock" };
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
  // The wrong try that started a pause: heard, not drawn (PinStatus.jsx).
  const [heard, setHeard] = useState("");
  const [note, setNote] = useState(afreshText);
  const [shakeKey, setShakeKey] = useState(0);
  // The keys act on what is on screen NOW, so the view, the digits and "a
  // check is running" are refs that change the moment they do, as well as
  // state. Measured on DEV: with the view read from the last render, Escape and
  // then four digits arriving before React drew the names again typed a PIN
  // into the pad that had just closed, and counted a wrong try nobody saw.
  const viewRef = useRef(view);
  const typed = useRef("");
  // A new PIN's first typing, while the pad asks for it again.
  const fresh = useRef("");
  const busyRef = useRef(false);
  // Whether this screen is still there for an answer to act on.
  const here = useRef(true);
  useEffect(function () { here.current = true; return function () { here.current = false; afreshSaid(); }; }, []);
  const ref = useRef(null);
  const dialog = useDialog(ref);

  const person = view.uid ? state.vault.people[view.uid] || null : null;
  // A view about somebody who was removed meanwhile shows the names.
  const kind = needsThemHere(view) && !person ? "names" : view.kind;
  const opt = person ? unlockOption(person, ctx) : null;

  // A pause counts down on screen and ends by itself: tick while anybody is in one.
  const anyPaused = people.some(function (p) { return p.pausedUntil > now; });
  useEffect(function () {
    if (!anyPaused) return undefined;
    const t = setInterval(function () { setNow(Date.now()); setHeard(""); }, 1000);
    return function () { clearInterval(t); };
  }, [anyPaused]);

  function go(next, text) {
    viewRef.current = next;
    typed.current = "";
    if (!(next.kind === "pad" && next.mode === "new" && next.step === "again")) fresh.current = "";
    setDigits("");
    setMsg(text || "");
    setHeard("");
    setNote("");
    setView(next);
  }
  // The name a view is about: the stored one, else (somebody signing in who is
  // not on the device yet) their email's first part.
  function nameOf(v) {
    const p = v.uid ? state.vault.people[v.uid] : null;
    return p ? shortName(p) : shortName({ name: "", email: v.email || "" });
  }
  // One step back (Back, Keep me and Escape): `backFrom` says where, or not at all.
  function back() {
    const v = viewRef.current;
    const to = backFrom(v, !!v.uid && !!state.vault.people[v.uid], busyRef.current);
    if (to) go(to);
  }
  // Whether the pad on screen takes a digit now: a new PIN, with nobody's checked;
  // otherwise only while that person can unlock. Never for somebody who has gone, the
  // new PIN of Change my PIN included (v19.0.0 /code-review: that pad stayed with no
  // name on it and took eight digits before it said so).
  function takesDigits(v) {
    if (v.kind !== "pad") return false;
    const p = v.uid ? state.vault.people[v.uid] : null;
    if (!p && needsThemHere(v)) return false;
    return v.mode === "new" || unlockOption(p, { now: Date.now(), online: online, sessionUid: lastUid }).ok;
  }

  // A step that waits for the vault. Its answer is said only on the view it was
  // asked from: a person who went back meanwhile has left it.
  function run(v, promise, then) {
    busyRef.current = true;
    setBusy(true);
    setMsg("");
    setHeard("");
    function settle() {
      busyRef.current = false;
      setBusy(false);
      setNow(Date.now());
    }
    promise.then(function (r) {
      settle();
      if (viewRef.current === v) then(r);
    }, function () {
      settle();
      if (viewRef.current === v) fail(unlockErrorText({ error: "?" }, nameOf(v), owner), false);
    });
  }
  // After a wrong PIN the dots stay filled for the shake (`shaken` empties them,
  // or the next digit shows its own); after any other answer they empty at once.
  function fail(text, shake, paused) {
    typed.current = "";
    if (!shake) setDigits("");
    setMsg(paused ? "" : text);
    setHeard(paused ? text : "");
    if (shake) setShakeKey(function (k) { return k + 1; });
  }
  function shaken() { setDigits(typed.current); }

  // Four digits typed, on a pad in any of its modes.
  function full(v, pin) {
    const name = nameOf(v);
    if (v.mode === "unlock") {
      run(v, unlockAs(v.uid, pin, { online: online }), function (r) {
        if (r.ok) return; // the cover leaves; nothing to say
        if (r.error === "gone") { go({ kind: "names" }, unlockErrorText(r, name, owner)); return; }
        fail(unlockErrorText(r, name, owner), r.error === "wrong", isPause(r));
      });
      return;
    }
    if (v.mode === "check") {
      run(v, checkAs(v.uid, pin, { online: online }), function (r) {
        if (!r.ok) {
          if (r.error === "gone") { go({ kind: "names" }, unlockErrorText(r, name, owner)); return; }
          fail(unlockErrorText(r, name, owner), r.error === "wrong", isPause(r));
          return;
        }
        if (v.then === "remove") {
          // The question replaces the pad under the finger that typed the
          // last digit, so a second tap is held back as on every two-tap
          // button (lib/arm-guard.js).
          markArmed();
          go({ kind: "remove", uid: v.uid });
        } else {
          go({ kind: "pad", uid: v.uid, mode: "new", step: "new", after: "change" });
        }
      });
      return;
    }
    const n = newPinNext(v.step, fresh.current, pin);
    if (n.again) {
      fresh.current = n.again;
      go(Object.assign({}, v, { step: "again" }));
      return;
    }
    if (n.retry) {
      go(Object.assign({}, v, { step: "new" }), n.retry);
      setDigits(pin);
      setShakeKey(function (k) { return k + 1; });
      return;
    }
    if (v.after === "change") {
      // The new PIN, then the unlock its old PIN has earned. A PIN saved and an
      // unlock refused says both. Phase 9: each in the sign-in log, under their
      // own sign-in (`logAs`; the unlock's is `unlockChecked`'s).
      run(v, setNewPin(v.uid, n.save).then(function (r) {
        if (r.ok) logAs(v.uid, [sessionLine("pinChange", { self: true })]);
        return r.ok ? unlockChecked(v.uid, null).then(function (u) { return Object.assign({ saved: true }, u); }) : r;
      }), function (r) {
        if (r.ok) return;
        if (r.saved) { go({ kind: "pad", uid: v.uid, mode: "unlock" }, "PIN changed. " + unlockErrorText(r, name, owner)); return; }
        fail(keepErrorText(r, name), false);
      });
      return;
    }
    // A PIN after an email sign-in. What the log is told is read before the
    // vault changes: whether there was a PIN of theirs to change, and whose
    // session this takes over.
    const mine = pinState().vault.people[v.uid];
    const had = !!(mine && mine.verifier);
    const from = tookOverFrom(v.uid);
    // What the save itself did is logged with it, whether or not they are still on
    // this view when it lands (v19.0.0 /code-review: Back while it ran, and the log
    // never heard of somebody joining or a PIN being set). Only the unlock is the
    // view's.
    run(v, keepSignedIn(v.uid, n.save).then(function (r) {
      if (r.ok) {
        logAs(v.uid, [
          v.first ? sessionLine("join") : null,
          sessionLine(had ? "pinChange" : "pinSet", { self: true }),
        ]);
      }
      return r;
    }), function (r) {
      if (r.ok) { unlockIfTheirs(v.uid, from, r); return; }
      fail(keepErrorText(r, name), false);
    });
  }

  function press(d) {
    const v = viewRef.current;
    if (!takesDigits(v) || busyRef.current || typed.current.length >= PIN_LENGTH) return;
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

  // Is an email sign-in asked for on `v` still wanted? Not once Back or Escape has
  // left `v`, nor once the device has unlocked another way (a second tab) or this
  // screen has gone. Asked when the password has been taken (`signInMain`), so a
  // sign-in called off never switches the main app.
  function stillOn(v) {
    return here.current && viewRef.current === v && pinState().lock.locked;
  }
  // After an email sign-in the main app holds that person: straight in, or the
  // new-PIN steps first (`emailNext`). The copy of their sign-in is kept either
  // way when they are on the device (`keepSignedIn`), which is also how a copy
  // that stopped working is replaced.
  function signedIn(v, u) {
    if (!u || !u.uid || viewRef.current !== v) return;
    const next = emailNext(pinState().vault.people[u.uid] || null, v.purpose);
    if (!next) {
      const from = tookOverFrom(u.uid);
      run(v, keepSignedIn(u.uid, null), function (r) { unlockIfTheirs(u.uid, from, r); });
      return;
    }
    go({ kind: "pad", uid: u.uid, mode: "new", step: "new", after: "signin", first: next.first, set: next.set, email: u.email || "" });
  }
  // Not now: unlock without a new PIN. Somebody not on the device stays off it;
  // somebody on it keeps the PIN they had, with a fresh copy of their sign-in.
  function notNow(v) {
    if (busyRef.current) return;
    const from = tookOverFrom(v.uid);
    if (v.first) { unlockIfTheirs(v.uid, from, {}); return; }
    run(v, keepSignedIn(v.uid, null), function (r) { unlockIfTheirs(v.uid, from, r); });
  }
  // Only for whoever the main app holds NOW (v19.0.0 /code-review): another tab of
  // the app may have signed somebody else in meanwhile, and the device was then
  // unlocked as one person and wrote as the other. A copy of their sign-in that
  // could not be kept is no reason to leave them out. PIN login turned off
  // meanwhile is: there is no lock to open.
  function unlockIfTheirs(uid, from, r) {
    const why = r.error === "off" ? r : mainIs(uid) ? null : { error: "changed" };
    if (why) { fail(keepErrorText(why, ""), false); return; }
    unlockedByEmail(uid, from);
  }
  // The device is theirs after an email sign-in, and the sign-in log says so
  // (phase 9). With no copy kept (Not now, for somebody new) `logAs` writes
  // through the main app, which holds them.
  function unlockedByEmail(uid, from) {
    markUnlocked(uid);
    logAs(uid, [sessionLine("unlock", { how: "email", from: from })]);
  }
  // Remove me's last step. The main sign-in goes FIRST when it must
  // (`mainSignInGoes`): theirs, or anybody's when nobody would be left, so an
  // emptied device never shows the app under the lock for a frame.
  function removeMe(v) {
    if (!armSettled()) return;
    if (busyRef.current) return;
    const name = nameOf(v);
    const goes = mainSignInGoes(user ? user.uid : null, [v.uid], people.length - 1, true);
    // Phase 9: "left PIN login" first, under their own sign-in, which the
    // removal forgets (waiting at most LOG_WAIT_MS for it).
    const out = logAs(v.uid, [sessionLine("leave")], LOG_WAIT_MS).then(function () {
      return goes ? signOutMain().then(function () { return true; }, function () { return false; }) : true;
    });
    run(v, out.then(function (ok) { return ok ? removePerson(v.uid) : { error: "forget" }; }), function (r) {
      if (!r.ok) { setMsg(keepErrorText(r, name)); return; }
      go({ kind: "names" });
      setNote(name + " is no longer on this device.");
    });
  }

  // The keys, from the guard. A field of the email form types by itself (its
  // default action); everything else is the pad's.
  function onKey(e, within) {
    if (e.key === "Escape") { back(); return; }
    const t = e.target;
    if (within && t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (viewRef.current.kind !== "pad") return;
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
  const viewKey = kind + "|" + (view.mode || "") + "|" + (view.step || "");
  useEffect(function () {
    if (kind !== "email" && ref.current) ref.current.focus({ preventScroll: true });
  }, [kind, viewKey]);

  // ── The draft warning: whose draft, and who would discard it.
  const draftUid = user ? user.uid : null;
  const draftOwner = draftUid && state.vault.people[draftUid]
    ? shortName(state.vault.people[draftUid])
    : (user && user.email ? user.email.split("@")[0] : "");
  // On a pad that ends in an unlock as somebody else (unlock, Change my PIN).
  const padUnlocks = kind === "pad" && (view.mode === "unlock" || (view.mode === "check" && view.then === "change") || view.after === "change");
  const padWarning = draft && person && draftUid && padUnlocks && person.uid !== draftUid ? draftWarning(draft, draftOwner, shortName(person)) : "";
  const emailWarning = draft && draftUid ? draftWarning(draft, draftOwner, null) : "";

  const card = {
    background: "var(--bg-sheet)",
    borderRadius: R.auth,
    border: "1px solid var(--border-sheet)",
    boxShadow: "var(--shadow-sheet)",
    padding: side ? "24px 24px" : "32px 24px",
    width: "100%",
    // v19.0.0 phase 6: 660 (was 620), so the pad's own three buttons stay on
    // one line beside the pad. They measure 330.4px on the Mac, and at 620 the
    // column under the words is 330: the row broke by under half a pixel, and
    // the tablet's Roboto can be wider than San Francisco. The names take the
    // same width, and at least the pad's height (NAMES_SIDE, below): at 560 × 281
    // the card jumped to 660 × 374 in the frame a name was tapped, and back.
    maxWidth: side && (kind === "pad" || kind === "names") ? 660 : 380,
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
  // The email view's and Remove me's: the other two say theirs in the status
  // line. The margin is the sentence's own, inside the Reveal (phase 6): on the
  // wrapper it was a 12px gap that stayed with no sentence, which doubled the
  // space above the email view's Back.
  const alertLine = (
    <div role="alert">
      <Reveal show={!!msg}>{msg ? <InlineAlert style={{ marginTop: SP.wide }}>{msg}</InlineAlert> : null}</Reveal>
    </div>
  );

  const offlineText = unlockErrorText({ error: "offline" }, "", owner);

  let body;
  if (kind === "pad") {
    const name = nameOf(view);
    const copy = padCopy(view, lockReasonText(state.lock.reason));
    // Their PIN cannot be typed now (a pause, offline, cleared): the pad and
    // the two buttons that start with a PIN wait. A new PIN is not theirs yet.
    const noPad = !!opt && !opt.ok && view.mode !== "new";
    const blocked = noPad ? blockedLine(opt, person.fails, offlineText) : null;
    const status = blocked ? blocked.line : busy ? (view.mode === "new" ? "Saving…" : "Checking…") : copy.line;
    const toNames = view.mode === "unlock";
    const signinStep = view.mode === "new" && view.after === "signin";
    // Under the unlock pad: what else a person does with their own place on the
    // device. The two that need their PIN wait for one that can be typed now.
    const actions = view.mode === "unlock" ? (
      <div style={{ display: "flex", flexWrap: "wrap", gap: SP.base, marginTop: SP.wide, justifyContent: side ? "flex-start" : "center" }}>
        <button type="button" className="mgt-hover-scale"
          onClick={function () { go({ kind: "email", purpose: "forgot", email: person.email, uid: person.uid }); }}
          title={"Sign in with " + name + "'s email and password, then choose a new PIN"}
          style={SMALL}>Forgot PIN</button>
        <button type="button" className="mgt-hover-scale" disabled={noPad}
          onClick={function () { if (!busyRef.current) go({ kind: "pad", uid: view.uid, mode: "check", then: "change" }); }}
          title={"Type " + name + "'s PIN, then choose a new one"}
          style={Object.assign({}, SMALL, noPad ? OFF : null)}>Change my PIN</button>
        <button type="button" className="mgt-hover-scale" disabled={noPad}
          onClick={function () { if (!busyRef.current) go({ kind: "pad", uid: view.uid, mode: "check", then: "remove" }); }}
          title={"Type " + name + "'s PIN to take " + name + " off this device"}
          style={Object.assign({}, SMALL, noPad ? OFF : null)}>Remove me</button>
      </div>
    ) : null;
    const words = (
      <div style={{ minWidth: 0, flex: side ? 1 : undefined }}>
        {header}
        <div style={REASON}>{copy.top}</div>
        <h2 {...TITLE_ATTR} style={HEAD}>{name}</h2>
        <PinStatus line={status} busy={!blocked && busy} tone={blocked ? blocked.tone : null} counting={!!blocked && blocked.counting}
          refusal={msg} heard={heard} style={STATUS} />
        {padWarning ? <InlineAlert tone={WARN.tone} tint={WARN.tint} style={{ marginTop: SP.wide }}>{padWarning}</InlineAlert> : null}
        {side ? actions : null}
      </div>
    );
    const pad = (
      <div style={{ marginTop: side ? SP.none : SP.section, flexShrink: 0 }}>
        <PinPad count={digits.length} onDigit={press} onDelete={erase}
          onBack={signinStep ? function () { notNow(view); } : back}
          backLabel={signinStep ? "Not now" : "Back"}
          backTitle={signinStep ? "Unlock now, without choosing a PIN" : toNames ? "Back to the names" : "Back, without changing anything"}
          disabled={noPad} shakeKey={shakeKey} onShaken={shaken} />
      </div>
    );
    body = side
      ? <div style={{ display: "flex", gap: SP.section, alignItems: "center" }}>{words}{pad}</div>
      : <>{words}{pad}{actions}</>;
  } else if (kind === "remove") {
    const name = nameOf(view);
    const copy = removeCopy(name, unsentState(view.uid).n);
    body = (
      <>
        {header}
        <h2 {...TITLE_ATTR} style={HEAD}>{copy.title}</h2>
        <div style={LINE}>{copy.line}</div>
        {alertLine}
        <button type="button" className="mgt-hover-scale" disabled={busy}
          onClick={function () { removeMe(view); }}
          title={"Take " + name + " off this device's lock screen"}
          style={mkDangerBtn({ width: "100%", marginTop: SP.gutter, minHeight: H.touch })}>
          {busy ? <BusyMark slot={IC.control} /> : <TrashIcon size={IC.control} />}{busy ? "Removing…" : "Confirm — remove me"}
        </button>
        <button type="button" onClick={back} disabled={busy} title={"Keep " + name + " on this device"} className="mgt-hover-scale"
          style={Object.assign(mkBtn({ width: "100%", marginTop: SP.wide, minHeight: H.touch }), busy ? OFF : null)}>Keep me</button>
      </>
    );
  } else if (kind === "email") {
    const copy = emailCopy(view.purpose);
    body = (
      <>
        {header}
        <h2 {...TITLE_ATTR} style={HEAD}>{copy.title}</h2>
        <div style={{ ...LINE, marginBottom: SP.gutter }}>{copy.line}</div>
        {emailWarning ? <InlineAlert tone={WARN.tone} tint={WARN.tint} style={{ marginBottom: SP.wide }}>{emailWarning}</InlineAlert> : null}
        <LoginForm autoFocus initialEmail={view.email || ""}
          signIn={function (email, password) { return signInMain(email, password, function () { return stillOn(view); }); }}
          onSignedIn={function (u) { signedIn(view, u); }} />
        {alertLine}
        <button type="button" onClick={back} title={view.uid ? "Back to the PIN pad" : "Back to the names"} className="mgt-hover-scale"
          style={mkBtn({ width: "100%", marginTop: SP.wide, minHeight: H.touch })}>Back</button>
      </>
    );
  } else {
    body = (
      <div style={side ? NAMES_SIDE : undefined}>
        {header}
        <h2 {...TITLE_ATTR} style={HEAD}>{lockReasonText(state.lock.reason)}</h2>
        <PinStatus line={online ? "Tap your name to unlock." : offlineText} tone={online ? null : "offline"} refusal={msg} style={STATUS} />
        <div style={{ display: "grid", gridTemplateColumns: side ? "repeat(auto-fit, minmax(150px, 1fr))" : "1fr", gap: SP.mid, marginTop: SP.gutter }}>
          {people.map(function (p) {
            const o = unlockOption(p, ctx);
            const name = shortName(p);
            const why = o.ok ? "" : optionText(o);
            const viaEmail = !o.ok && (o.why === "noPin" || o.why === "cleared");
            const off = !o.ok && !viaEmail;
            return (
              <button key={p.uid} type="button" disabled={off}
                onClick={function () {
                  go(o.ok ? { kind: "pad", uid: p.uid, mode: "unlock" }
                    : { kind: "email", purpose: o.why === "cleared" ? "forgot" : "signin", email: p.email });
                }}
                title={o.ok ? "Unlock as " + name : viaEmail ? name + " signs in with email and password" : name + " cannot unlock right now"}
                className="mgt-hover-scale"
                style={Object.assign(mkBtn({ minHeight: H.pad, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: SP.hair }), off ? OFF : null)}>
                <span style={{ fontSize: T.lead, fontWeight: FW.semi }}>{name}</span>
                {why ? <span style={{ fontSize: T.small, fontWeight: FW.medium }}>{why}</span> : null}
              </button>
            );
          })}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: side ? "1fr 1fr" : "1fr", gap: SP.mid, marginTop: SP.gutter }}>
          <button type="button" onClick={function () { go({ kind: "email", purpose: "add" }); }}
            title="Put yourself on this device: sign in once with your email and password, then choose a PIN"
            className="mgt-hover-scale" style={mkBtn({ width: "100%", minHeight: H.touch })}>Add me</button>
          <button type="button" onClick={function () { go({ kind: "email", purpose: "signin" }); }} title="Sign in with your email and password instead"
            className="mgt-hover-scale" style={mkBtn({ width: "100%", minHeight: H.touch })}>Sign in with email</button>
        </div>
      </div>
    );
  }

  return (
    <div ref={ref} {...dialog} style={card}>
      {body}
      {/* Always mounted: a live region that arrives holding its message
          announces nothing. */}
      <div role="status">
        <Reveal show={!!note}>{note ? <div style={NOTE}>{note}</div> : null}</Reveal>
      </div>
    </div>
  );
}
