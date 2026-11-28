// src/components/PinSettings.jsx
//
// v19.0.0 phase 3 — Settings → Admin → PIN login, the half about THIS DEVICE:
// whether this browser is a PIN device, what it is called, who is on it, and
// their PINs. Phase 5 adds the half every PIN device shares (when it locks),
// which is synced; this half is the device's own and writes no database node.
//
// ── Behind the admin's password, once each time Settings opens ──────────────
// "Add me" copies the sign-in on screen and Set PIN puts a PIN on anybody
// listed, so a tablet an admin left signed in would let whoever picked it up
// become the admin from then on, with a PIN of their own choosing. The password
// (`confirmPassword`, a re-authentication against Firebase) is asked first. The
// yes is SettingsContent's state, `unlocked` here: it survives a tab switch and
// goes when Settings closes, and when another person signs in (BookingApp is
// keyed on the uid, so Settings remounts).
//
// ── Not in Settings' Undo, and why ──────────────────────────────────────────
// The Undo takes back a write to a database node, and nothing here writes one:
// the device record, the people and their PINs' check values are this
// browser's localStorage, and each person's sign-in its IndexedDB
// (`lib/pin-vault.js`). An Undo of turning it off could not bring the sign-ins
// back either: they are gone, and each person would be added again.
//
// ── Which page can do it ─────────────────────────────────────────────────────
// A PIN's check value is PBKDF2 through Web Crypto, which only a secure page has
// (`pinSupported`). The dev server reached by the Mac's LAN address is plain
// http, so there the section says why instead of offering a switch.

import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { T, FW, SP } from "../lib/constants";
import { Section, Toggle, InlineAlert, ALERT_TONES, Reveal, mkInp, mkBtn, mkSolidBtn } from "./atoms";
import { FoldRows } from "./FoldRows";
import { countLabel } from "../lib/booking-logic";
import { PIN_LENGTH, pinRefusal, makeVerifier, pinSupported } from "../lib/pin";
import {
  NAME_MAX, pinState, subscribePin, peopleOf, personStatus, stampText,
  setPinDevice, setPinVault, setLockState, clearPinStorage, keepStorage, newDeviceId,
  withPerson, withPin, enrolCurrent, forgetAll, confirmPassword, passwordError,
} from "../lib/pin-vault";

const TITLE = { fontWeight: FW.bold, fontSize: T.body, color: "var(--text-primary)" };
const SUBTITLE = { fontWeight: FW.semi, fontSize: T.body, color: "var(--text-primary)" };
const HINT = { fontSize: T.micro, color: "var(--text-muted)", marginTop: SP.hair };
// A person's line, in the tone `personStatus` gives it. Each ink is registered
// on the Section's fill (`--bg-soft`) in tests/contrast.test.js.
const TONE_INK = { muted: "var(--text-muted)", warn: "var(--warn-text)", danger: "var(--danger-text)" };

const NAME_FIRST = "Name this device first, so the activity log can say which device it was.";
const NAME_KEPT = "A PIN device needs a name, so the activity log can say which device it was.";

function digitsOf(v) {
  return String(v).replace(/\D/g, "").slice(0, PIN_LENGTH);
}

export function PinSettings({ myUid, unlocked, onUnlock, onDirty }) {
  const supported = pinSupported();
  return (
    <Section>
      <div style={TITLE}>PIN login</div>
      <div style={HINT}>
        For a tablet the team shares: each person unlocks the app with their own
        4-digit PIN, so every change is still signed with their name. The PINs and
        sign-ins stay on the device; nothing about them is stored in the database.
      </div>
      <div style={{ ...SUBTITLE, marginTop: SP.wide }}>This device</div>
      {!supported
        ? <InlineAlert tone={ALERT_TONES.warn.tone} tint={ALERT_TONES.warn.tint} style={{ marginTop: SP.base }}>
            PIN login needs a secure page (an https address, or localhost). This one
            was opened over plain http, so PIN login cannot be set up here.
          </InlineAlert>
        : <>
            <Reveal show={!unlocked}>
              {!unlocked ? <PasswordGate onUnlock={onUnlock} /> : null}
            </Reveal>
            <Reveal show={unlocked}>
              {unlocked ? <DevicePanel myUid={myUid} onDirty={onDirty} /> : null}
            </Reveal>
          </>}
    </Section>
  );
}

// ── The admin's password ────────────────────────────────────────────────────
function PasswordGate({ onUnlock }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  function submit() {
    if (busy) return;
    if (!pw) { setErr("Enter your password."); return; }
    setBusy(true);
    setErr(null);
    confirmPassword(pw).then(function () {
      setBusy(false);
      setPw("");
      onUnlock();
    }, function (e) {
      setBusy(false);
      setErr(passwordError(e));
    });
  }

  return (
    <div>
      <div style={HINT}>
        Enter your password to change PIN login on this device. It is asked once
        each time Settings opens.
      </div>
      <div style={{ display: "flex", gap: SP.base, flexWrap: "wrap", marginTop: SP.base }}>
        <input
          className="mgt-hover-scale"
          type="password"
          autoComplete="current-password"
          enterKeyHint="go"
          aria-label="Your password"
          title="Your own account's password, to change PIN login on this device"
          placeholder="Your password"
          value={pw}
          onChange={function (e) { setPw(e.target.value); if (err) setErr(null); }}
          onKeyDown={function (e) { if (e.key === "Enter") { e.preventDefault(); submit(); } }}
          style={{ ...mkInp(), flex: "1 1 200px", minWidth: 0 }}
        />
        <button
          type="button"
          className="mgt-hover-scale"
          onClick={submit}
          disabled={busy}
          title="Check the password and show this device's PIN login settings"
          style={{ ...mkSolidBtn("var(--accent)"), opacity: busy ? 0.7 : 1, cursor: busy ? "wait" : "pointer" }}
        >{busy ? "Checking…" : "Continue"}</button>
      </div>
      {/* Always mounted, only its child conditional: a live region that
          arrives holding its message announces nothing. */}
      <div role="alert">
        <Reveal show={!!err}>
          {err ? <InlineAlert style={{ marginTop: SP.base }}>{err}</InlineAlert> : null}
        </Reveal>
      </div>
      <div style={{ ...HINT, marginTop: SP.base }}>
        On a device the team shares, never let the browser save your password:
        anyone could fill it in here.
      </div>
    </div>
  );
}

// ── The device, once the password checked ───────────────────────────────────
function DevicePanel({ myUid, onDirty }) {
  const pin = useSyncExternalStore(subscribePin, pinState, pinState);
  const device = pin.device;
  const people = peopleOf(pin.vault);
  const meOn = !!pin.vault.people[myUid];
  // The clock the lines are read at: taken when the panel opens and after each
  // action here, never `Date.now()` in render (VouchersSettings' rule).
  const [now, setNow] = useState(function () { return Date.now(); });

  // The name box: a draft over the stored name. A name that changes in another
  // tab replaces the draft during render (TagListEditor's `seenLabel`).
  const stored = device ? device.name : "";
  const [name, setName] = useState(stored);
  const [seenName, setSeenName] = useState(stored);
  if (seenName !== stored) { setSeenName(stored); setName(stored); }
  const nameDirty = name.trim() !== stored;
  useEffect(function () { if (onDirty) onDirty("pin-device-name", nameDirty); }, [nameDirty, onDirty]);
  useEffect(function () { return function () { if (onDirty) onDirty("pin-device-name", false); }; }, [onDirty]);

  const [askOff, setAskOff] = useState(false);
  // ModuleRow's latch: `Reveal` keeps the question's last copy mounted through
  // its exit, so both buttons stay live for that long after the answer.
  const answered = useRef(false);
  const [busy, setBusy] = useState(null);
  const [err, setErr] = useState(null);
  const [note, setNote] = useState("");
  const [editing, setEditing] = useState(null);

  function start() { setErr(null); setNote(""); }

  function commitName() {
    if (!device) return;
    const v = name.trim();
    if (!v) { setName(stored); setErr(NAME_KEPT); return; }
    if (v === stored) { setName(stored); return; }
    setPinDevice({ id: device.id, name: v, since: device.since });
    setErr(null);
  }

  function toggle() {
    if (busy) return;
    start();
    if (!device) {
      const v = name.trim();
      if (!v) { setErr(NAME_FIRST); return; }
      const at = Date.now();
      setPinDevice({ id: newDeviceId(), name: v, since: at });
      // The session on screen is the signed-in person's, from now: the lock
      // moments (phase 5) are measured from `since`.
      setLockState({ locked: false, uid: myUid, since: at });
      // The vault lives in this origin's storage; ask the browser not to evict it.
      keepStorage();
      setNow(at);
      setNote("PIN login is on for " + v + ". Add the people who use it below.");
      return;
    }
    if (!peopleOf(pinState().vault).length) { turnOff(); return; }
    answered.current = false;
    setAskOff(true);
  }

  function turnOff() {
    const uids = peopleOf(pinState().vault).map(function (p) { return p.uid; });
    setAskOff(false);
    setEditing(null);
    if (!uids.length) {
      clearPinStorage();
      setNote("PIN login is off on this device.");
      return;
    }
    setBusy("off");
    setNote("Removing the sign-ins from this device…");
    forgetAll(uids).then(function (failed) {
      if (!failed.length) {
        clearPinStorage();
        setNote("PIN login is off on this device.");
      } else {
        // Keep exactly the people whose sign-in this device still holds: it
        // stays a PIN device and says so, rather than reading "off" over
        // sign-ins that are still here.
        const v = pinState().vault;
        const keep = {};
        failed.forEach(function (uid) { if (v.people[uid]) keep[uid] = v.people[uid]; });
        setPinVault({ people: keep });
        setNote("");
        setErr("Couldn't remove " + countLabel(failed.length, "sign-in", "sign-ins") +
          " from this device, so PIN login stays on. Try turning it off again.");
      }
      setBusy(null);
      setNow(Date.now());
    });
  }

  function addMe() {
    if (busy) return;
    start();
    setBusy("add");
    enrolCurrent().then(function (r) {
      setPinVault(withPerson(pinState().vault, { uid: r.uid, email: r.email }, Date.now()));
      setBusy(null);
      setNow(Date.now());
      setEditing(r.uid);
      setNote("You are on this device. Choose your PIN.");
    }, function () {
      setBusy(null);
      setErr("Couldn't keep your sign-in on this device. Please try again.");
    });
  }

  function saved(p) {
    setEditing(null);
    setNow(Date.now());
    setNote(p.uid === myUid ? "Your PIN is saved." : "The PIN for " + (p.name || p.email) + " is saved.");
  }

  const since = device ? stampText(device.since, now) : "";
  return (
    <div style={{ marginTop: SP.base }}>
      <div style={{ display: "flex", alignItems: "center", gap: SP.wide, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={SUBTITLE}>Use PIN login on this device</div>
          <div style={HINT}>
            {device
              ? (since ? "On since " + since + ". " : "On. ") + "The people below unlock it with their own PIN."
              : "Off. Everyone signs in with their email and password. Name this device, then turn it on."}
          </div>
        </div>
        <Toggle
          on={!!device}
          onClick={toggle}
          disabled={busy === "off"}
          label="Use PIN login on this device"
          description="Turn PIN login on or off for this device only"
        />
      </div>

      <label style={{ display: "flex", gap: SP.base, alignItems: "center", flexWrap: "wrap", marginTop: SP.base }}>
        <span style={{ fontSize: T.body, color: "var(--text-secondary)" }}>Device name</span>
        <input
          className="mgt-hover-scale"
          value={name}
          maxLength={NAME_MAX}
          placeholder="e.g. Pass tablet"
          title="What this device is called in the activity log, so it can say which one was used"
          onChange={function (e) { setName(e.target.value); if (err === NAME_FIRST || err === NAME_KEPT) setErr(null); }}
          onBlur={commitName}
          onKeyDown={function (e) { if (e.key === "Enter") e.currentTarget.blur(); }}
          style={{ ...mkInp(), flex: "1 1 200px", minWidth: 0 }}
        />
      </label>

      <div role="alert">
        <Reveal show={!!err}>
          {err ? <InlineAlert style={{ marginTop: SP.base }}>{err}</InlineAlert> : null}
        </Reveal>
        <Reveal show={askOff}>
          {askOff
            ? <div style={{ marginTop: SP.base }}>
                <InlineAlert tone={ALERT_TONES.warn.tone} tint={ALERT_TONES.warn.tint}>
                  Turning PIN login off removes the sign-ins of {countLabel(people.length, "person", "people")} from
                  this device. Their accounts are not changed, and nothing in the database is.
                  To use PIN login here again, each person is added again.
                </InlineAlert>
                <div style={{ display: "flex", gap: SP.base, marginTop: SP.base, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="mgt-hover-scale"
                    onClick={function () { if (answered.current) return; answered.current = true; turnOff(); }}
                    title="Turn PIN login off and remove everyone's sign-in from this device"
                    style={mkSolidBtn("var(--app-warn-solid)")}
                  >Turn PIN login off</button>
                  <button
                    type="button"
                    className="mgt-hover-scale"
                    onClick={function () { if (answered.current) return; answered.current = true; setAskOff(false); }}
                    title="Leave PIN login on for this device"
                    style={mkBtn()}
                  >Keep it on</button>
                </div>
              </div>
            : null}
        </Reveal>
      </div>
      <div role="status">
        <Reveal show={!!note}>
          {note ? <div style={{ ...HINT, marginTop: SP.base }}>{note}</div> : null}
        </Reveal>
      </div>

      <Reveal show={!!device}>
        {device
          ? <div style={{ marginTop: SP.wide }}>
              <div style={SUBTITLE}>People on this device</div>
              <Reveal show={people.length === 0}>
                <div style={HINT}>Nobody yet. Only the people listed here can unlock this device with a PIN.</div>
              </Reveal>
              <div style={{ marginTop: SP.tight }}>
                <FoldRows items={people} idOf={function (p) { return p.uid; }}>{function (p) {
                  return (
                    <PersonRow
                      p={p}
                      isMe={p.uid === myUid}
                      now={now}
                      editing={editing === p.uid}
                      onEdit={function () { start(); setEditing(editing === p.uid ? null : p.uid); }}
                      onSaved={saved}
                      onCancel={function () { setEditing(null); }}
                      onDirty={onDirty}
                    />
                  );
                }}</FoldRows>
              </div>
              <Reveal show={!meOn}>
                <button
                  type="button"
                  className="mgt-hover-scale"
                  onClick={addMe}
                  disabled={busy === "add"}
                  title="Keep your sign-in on this device, so you can unlock it with your own PIN"
                  style={{ ...mkSolidBtn("var(--accent)"), marginTop: SP.base, opacity: busy === "add" ? 0.7 : 1, cursor: busy === "add" ? "wait" : "pointer" }}
                >{busy === "add" ? "Adding…" : "Add me"}</button>
              </Reveal>
            </div>
          : null}
      </Reveal>
    </div>
  );
}

// ── One person on this device ───────────────────────────────────────────────
function PersonRow({ p, isMe, now, editing, onEdit, onSaved, onCancel, onDirty }) {
  const st = personStatus(p, now);
  const label = p.name || p.email;
  const verb = p.verifier ? "Change PIN" : "Set PIN";
  return (
    <div style={{ padding: SP.base + "px 0", borderTop: "1px solid var(--border-soft)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: SP.base, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <div style={{ fontWeight: FW.semi, fontSize: T.body, color: "var(--text-primary)" }}>
            {label}
            {isMe ? <span style={{ color: "var(--text-muted)", fontWeight: FW.regular }}> (you)</span> : null}
          </div>
          {p.name ? <div style={{ fontSize: T.micro, color: "var(--text-muted)" }}>{p.email}</div> : null}
          <div style={{ fontSize: T.micro, color: TONE_INK[st.tone], marginTop: SP.hair }}>{st.text}</div>
        </div>
        <button
          type="button"
          className="mgt-hover-scale"
          onClick={onEdit}
          aria-expanded={editing}
          aria-label={verb + " for " + label}
          title={p.verifier ? "Choose a new PIN for " + label + ". The old one stops working." : "Choose a PIN for " + label}
          style={mkBtn({ marginLeft: "auto" })}
        >{verb}</button>
      </div>
      <Reveal show={editing}>
        {editing ? <PinBoxes person={p} isMe={isMe} onSaved={onSaved} onCancel={onCancel} onDirty={onDirty} /> : null}
      </Reveal>
    </div>
  );
}

// ── A new PIN, typed twice ──────────────────────────────────────────────────
// Masked, so an admin who hands the device over never sees the PIN, and the
// old one is replaced, never shown: only its check value is kept.
function PinBoxes({ person, isMe, onSaved, onCancel, onDirty }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const first = useRef(null);
  const label = person.name || person.email;

  // A half-typed PIN is a draft: closing Settings over it asks first, so
  // nobody leaves believing a PIN was saved that was not.
  const dirtyId = "pin-set-" + person.uid;
  const dirty = a !== "" || b !== "";
  useEffect(function () { if (onDirty) onDirty(dirtyId, dirty); }, [dirtyId, dirty, onDirty]);
  useEffect(function () { return function () { if (onDirty) onDirty(dirtyId, false); }; }, [dirtyId, onDirty]);
  useEffect(function () { if (first.current) first.current.focus({ preventScroll: true }); }, []);

  function save() {
    if (busy) return;
    const why = pinRefusal(a);
    if (why) { setErr(why); return; }
    if (b !== a) { setErr("The two PINs are not the same."); return; }
    setBusy(true);
    setErr(null);
    makeVerifier(a).then(function (v) {
      const cur = pinState().vault;
      const next = withPin(cur, person.uid, v, Date.now());
      setBusy(false);
      if (next === cur) { setErr(label + " is no longer on this device."); return; }
      setPinVault(next);
      setA("");
      setB("");
      onSaved(person);
    }, function () {
      setBusy(false);
      setErr("Couldn't save the PIN. Please try again.");
    });
  }
  function cancel() {
    setA("");
    setB("");
    onCancel();
  }
  function onKey(e) {
    if (e.key === "Enter") { e.preventDefault(); save(); }
  }
  const box = { ...mkInp(), flex: "0 1 120px", minWidth: 0 };
  return (
    <div style={{ paddingTop: SP.base }}>
      <div style={{ display: "flex", gap: SP.base, flexWrap: "wrap", alignItems: "center" }}>
        <input
          ref={first}
          className="mgt-hover-scale"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={PIN_LENGTH}
          aria-label={"New PIN for " + label}
          title={"The 4 digits " + (isMe ? "you" : label) + " will unlock with"}
          placeholder="New PIN"
          value={a}
          onChange={function (e) { setA(digitsOf(e.target.value)); if (err) setErr(null); }}
          onKeyDown={onKey}
          style={box}
        />
        <input
          className="mgt-hover-scale"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          maxLength={PIN_LENGTH}
          aria-label={"New PIN again for " + label}
          title="The same 4 digits again, to be sure"
          placeholder="Again"
          value={b}
          onChange={function (e) { setB(digitsOf(e.target.value)); if (err) setErr(null); }}
          onKeyDown={onKey}
          style={box}
        />
        <button
          type="button"
          className="mgt-hover-scale"
          onClick={save}
          disabled={busy}
          title={"Save this PIN for " + label}
          style={{ ...mkSolidBtn("var(--accent)"), opacity: busy ? 0.7 : 1, cursor: busy ? "wait" : "pointer" }}
        >{busy ? "Saving…" : "Save PIN"}</button>
        <button
          type="button"
          className="mgt-hover-scale"
          onClick={cancel}
          title="Close without changing the PIN"
          style={mkBtn()}
        >Cancel</button>
      </div>
      <div style={{ ...HINT, marginTop: SP.tight }}>
        Four digits, not one digit four times and not a run like 1234 or 4321.
        {isMe ? null : " Best typed by " + label + ", so nobody else knows it."}
      </div>
      <div role="alert">
        <Reveal show={!!err}>
          {err ? <InlineAlert style={{ marginTop: SP.base }}>{err}</InlineAlert> : null}
        </Reveal>
      </div>
    </div>
  );
}
