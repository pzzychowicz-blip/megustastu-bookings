// src/components/PinSettings.jsx
//
// v19.0.0 phase 3 — Settings → Admin → PIN login, the half about THIS DEVICE:
// whether this browser is a PIN device, what it is called, who is on it, and
// their PINs. That half is the device's own and writes no database node.
// Phase 5 added the half every PIN device shares, when it locks by itself
// (All PIN devices, `settings/admin.pinLock`), which is synced, needs no
// password (the database lets only an admin write it) and IS in Settings' Undo.
// Phase 11 put the PIN devices connected now, and Lock all PIN devices, above it.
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
// ── The device half is not in Settings' Undo, and why ───────────────────────
// The Undo takes back a write to a database node, and that half writes none:
// the device record, the people and their PINs' check values are this
// browser's localStorage, and each person's sign-in its IndexedDB
// (`lib/pin-vault.js`). An Undo of turning it off could not bring the sign-ins
// back either: they are gone, and each person would be added again.
//
// ── Which page can do it ─────────────────────────────────────────────────────
// A PIN's check value is PBKDF2 through Web Crypto, which only a secure page has
// (`pinSupported`). The dev server reached by the Mac's LAN address is plain
// http, so there the section says why instead of offering a switch.
//
// ── Phase 6: the people, managed ─────────────────────────────────────────────
// Add someone (their email and password, typed by them, then their PIN),
// Release (a person paused after wrong tries may try again now) and Remove (two
// taps: their sign-in off this device, their account untouched). The same
// three things a person does for themselves on the lock screen (Add me, Forgot
// PIN, Remove me) need no admin.

import { useState, useEffect, useRef, useId, useSyncExternalStore } from "react";
import { T, FW, SP, IC, exitHold } from "../lib/constants";
import { afterFrame } from "../lib/after-frame";
import { intoView } from "../lib/into-view";
import { BusyMark, Section, Toggle, InlineAlert, ALERT_TONES, Reveal, RowSlot, mkInp, mkSel, mkBtn, mkSolidBtn, mkDangerBtn } from "./atoms";
import { reduceMotionOn } from "../lib/reduce-motion";
import { TrashIcon, LockIcon } from "./Icons";
import { FoldRows } from "./FoldRows";
import { PinField } from "./PinField";
import { useIntoView } from "../hooks/useIntoView";
import { countLabel } from "../lib/booking-logic";
import { hourLabel } from "../lib/time-grid";
import { pinRefusal, makeVerifier, pinSupported, pauseLeft } from "../lib/pin";
import { PIN_LOCK_DEFAULTS, PIN_LOCK_NAMES, IDLE_MINS_MIN, IDLE_MINS_MAX, END_OF_DAY_MIN, END_OF_DAY_MAX } from "../lib/session-lock";
import { keepErrorText, lostWith } from "../lib/pin-self";
import { hasUnsent } from "../lib/outbox-store";
import { shortName } from "../lib/lock-screen";
import { pinDevicesOf } from "../lib/presence-state";
import { personName } from "../lib/roles";
import { logSession, deviceName } from "../lib/session-log";
import { markArmed, armSettled } from "../lib/arm-guard";
import {
  NAME_MAX, pinState, subscribePin, peopleOf, personStatus, stampText,
  setPinDevice, setPinVault, setLockState, keepStorage, newDeviceId,
  withPin, withTriesReset, enrolCurrent, enrolWithPassword, joinDevice, dropCopy, removePerson, turnPinOff,
  confirmPassword, passwordError, signInError,
} from "../lib/pin-vault";

const TITLE = { fontWeight: FW.bold, fontSize: T.body, color: "var(--text-primary)" };
const SUBTITLE = { fontWeight: FW.semi, fontSize: T.body, color: "var(--text-primary)" };
const HINT = { fontSize: T.micro, color: "var(--text-muted)", marginTop: SP.hair };
// A person's line, in the tone `personStatus` gives it. Each ink is registered
// on the Section's fill (`--bg-soft`) in tests/contrast.test.js.
const TONE_INK = { muted: "var(--text-muted)", warn: "var(--warn-text)", danger: "var(--danger-text)" };

const NAME_FIRST = "Name this device first, so the activity log can say which device it was.";
const NAME_KEPT = "A PIN device needs a name, so the activity log can say which device it was.";

export function PinSettings({ myUid, unlocked, onUnlock, onDirty, policy, onSetPolicy, roles, presence, presenceKey, online, onLockAll }) {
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
      {onSetPolicy
        ? <div style={{ marginTop: SP.wide }}>
            <div style={SUBTITLE}>All PIN devices</div>
            {onLockAll ? <ConnectedDevices devices={pinDevicesOf(presence, presenceKey)} roles={roles} online={online} onLockAll={onLockAll} /> : null}
            <LockPolicy policy={policy || PIN_LOCK_DEFAULTS} onSet={onSetPolicy} />
          </div>
        : null}
    </Section>
  );
}

// ── All PIN devices: the ones connected now, and Lock all (v19.0.0 phase 11) ─
// The list is presence's (`usePresence`): each PIN device says its name and
// whether it is locked on its own child, so it follows a lock at once, and a
// device that is off is simply not here. The button raises a count in
// `settings/admin` (`useRoles`' `lockAllPinDevices`), which a device that is off
// reads when it next connects. One tap and no password (Patryk): all it can do is
// lock. Off without a connection, because the write would wait and lock the
// devices when the connection came back.
const NO_CONNECTION = "No connection. Locking the PIN devices needs one.";
const OFF_LOCKS_LATER = "A device that is off locks when it next connects.";

function ConnectedDevices({ devices, roles, online, onLockAll }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  function lockAll() {
    if (busy || !online) return;
    setNote("");
    const sent = onLockAll(function (ok) {
      setBusy(false);
      setNote(ok ? "Every PIN device was told to lock." : "The PIN devices were not told to lock.");
    });
    if (sent) setBusy(true);
    else setNote("The PIN devices were not told to lock.");
  }

  return (
    <div style={{ marginTop: SP.tight }}>
      {/* Only while online: offline this device cannot know. */}
      <Reveal show={online && devices.length === 0}>
        <div style={{ ...HINT, paddingBottom: SP.base }}>No PIN device is connected now.</div>
      </Reveal>
      <FoldRows items={devices} idOf={function (d) { return d.id; }}>{function (d) {
        return (
          <div style={{ display: "flex", alignItems: "center", gap: SP.base, flexWrap: "wrap", padding: SP.base + "px 0", borderTop: "1px solid var(--border-soft)" }}>
            <div style={{ flex: "1 1 200px", minWidth: 0 }}>
              <div style={{ fontWeight: FW.semi, fontSize: T.body, color: "var(--text-primary)" }}>{d.name || "Unnamed device"}</div>
              <div style={HINT}>{d.ua}{d.mine ? " · this device" : ""}</div>
            </div>
            <div style={{ fontSize: T.body, color: "var(--text-secondary)", marginLeft: "auto" }}>
              {d.locked ? "Locked" : "Unlocked by " + personName(d.email, roles)}
            </div>
          </div>
        );
      }}</FoldRows>
      <div style={{ ...LIST_ROW, marginTop: 0, paddingTop: SP.base, borderTop: "1px solid var(--border-soft)" }}>
        <div style={{ ...HINT, flex: "1 1 200px", minWidth: 0 }}>{online ? OFF_LOCKS_LATER : NO_CONNECTION}</div>
        <button
          type="button"
          className="mgt-hover-scale"
          onClick={lockAll}
          disabled={!online || busy}
          title="Lock every PIN device now, this one too if it is one. Whoever uses one next unlocks it with their PIN."
          style={{ ...mkBtn(), display: "inline-flex", alignItems: "center", gap: SP.snug, marginLeft: "auto", opacity: !online || busy ? 0.6 : 1, cursor: busy ? "wait" : online ? "pointer" : "not-allowed" }}
        >{busy ? <BusyMark slot={IC.control} /> : <LockIcon size={IC.control} />}{busy ? "Locking…" : "Lock all PIN devices"}</button>
      </div>
      <div role="status">
        <Reveal show={!!note}>
          {note ? <div style={{ ...HINT, marginTop: SP.base }}>{note}</div> : null}
        </Reveal>
      </div>
    </div>
  );
}

// ── All PIN devices: when they lock by itself (v19.0.0 phase 5) ─────────────
// `settings/admin.pinLock`, one policy for every PIN device, read by each
// device's `useLockTriggers` (when) and kept on each device for the app-start
// lock (`pin-store.js`'s mirror). One part per save (`{atClose: false}`), so
// Settings' Undo names the switch or the list it took back; the names are
// `PIN_LOCK_NAMES`, which the Undo's sentences read too. The two lists are
// shown under their switch, like the Shifts' split hour: with the switch off
// they decide nothing. A list rather than a stepper: a person picks "15
// minutes", not fifteen taps (the retention lists' reason).
const IDLE_CHOICES = [1, 2, 3, 5, 10, 15, 20, 30, 45, 60];
const END_HOURS = [];
for (let h = END_OF_DAY_MIN; h <= END_OF_DAY_MAX; h++) END_HOURS.push(h);
// A stored value the list does not offer (another version, a hand edit) is
// shown as itself, so the list never claims a value the policy does not hold.
function idleChoices(v) {
  if (!Number.isInteger(v) || v < IDLE_MINS_MIN || v > IDLE_MINS_MAX || IDLE_CHOICES.indexOf(v) >= 0) return IDLE_CHOICES;
  return IDLE_CHOICES.concat(v).sort(function (a, b) { return a - b; });
}
const LIST_ROW = { display: "flex", gap: SP.base, alignItems: "center", flexWrap: "wrap", marginTop: SP.base };
// v19.0.0 (Patryk): the list at the right, under its switch; and a question's or a
// form's two buttons at the right, the one that acts last (AdminSettings has why).
const LIST_MENU = { ...mkSel(), width: "auto", marginLeft: "auto" };
const ANSWER_ROW = { display: "flex", gap: SP.base, marginTop: SP.base, flexWrap: "wrap", justifyContent: "flex-end" };
const ANSWERS = { display: "flex", gap: SP.base, flexWrap: "wrap", justifyContent: "flex-end", marginLeft: "auto" };
const LIST_LABEL = { fontSize: T.body, color: "var(--text-secondary)" };

function LockPolicy({ policy, onSet }) {
  return (
    <div style={{ marginTop: SP.wide }}>
      <div style={HINT}>
        When every PIN device locks by itself. Whoever uses it next unlocks it
        with their own PIN, so what they change carries their name.
      </div>
      <div style={{ marginTop: SP.base }}>
        <PolicySwitch k="idleOn" policy={policy} onSet={onSet}
          hint="After a time with nobody touching the screen or the keyboard."
          description="Lock every PIN device after a time with nobody using it">
          <label style={LIST_ROW}>
            <span style={LIST_LABEL}>{PIN_LOCK_NAMES.idleMins}</span>
            <select
              className="mgt-hover-scale"
              value={policy.idleMins}
              onChange={function (e) { onSet({ idleMins: Number(e.target.value) }); }}
              title="How long a PIN device waits with nobody using it before it locks"
              style={LIST_MENU}
            >
              {idleChoices(policy.idleMins).map(function (m) {
                return <option key={m} value={m}>{countLabel(m, "minute", "minutes")}</option>;
              })}
            </select>
          </label>
        </PolicySwitch>
        <PolicySwitch k="atOpen" policy={policy} onSet={onSet}
          hint="At the day's opening hour."
          description="Lock every PIN device at the day's opening hour" />
        <PolicySwitch k="atSplit" policy={policy} onSet={onSet}
          hint="At the Afternoon / Evening split, on a day the Summary shows the shifts."
          description="Lock every PIN device at the Afternoon / Evening split" />
        <PolicySwitch k="atClose" policy={policy} onSet={onSet}
          hint="At the day's closing hour."
          description="Lock every PIN device at the day's closing hour" />
        <PolicySwitch k="atEndOfDay" policy={policy} onSet={onSet}
          hint="For a device left unlocked overnight: early the next morning."
          description="Lock a PIN device still unlocked from the day before, early the next morning">
          <label style={LIST_ROW}>
            <span style={LIST_LABEL}>{PIN_LOCK_NAMES.endOfDayHour}</span>
            <select
              className="mgt-hover-scale"
              value={policy.endOfDayHour}
              onChange={function (e) { onSet({ endOfDayHour: Number(e.target.value) }); }}
              title="The hour, on the morning after, when a device still unlocked from the day before locks"
              style={LIST_MENU}
            >
              {END_HOURS.map(function (h) {
                return <option key={h} value={h}>{hourLabel(h)}</option>;
              })}
            </select>
          </label>
        </PolicySwitch>
        <PolicySwitch k="onAppStart" policy={policy} onSet={onSet}
          hint="Each time the app is opened or reloaded."
          description="Lock a PIN device each time the app opens on it" />
      </div>
      <div style={{ ...HINT, marginTop: SP.base }}>
        Opening, the shift change and closing wait for a minute with nobody using
        the device, so nobody is locked out in the middle of a booking. Each locks
        once: whoever unlocks after it is not locked again by it. While a device
        is offline, nothing locks by itself.
      </div>
    </div>
  );
}

// One switch of the policy, with what it does under its name, and `children`
// (its list) shown while it is on.
function PolicySwitch({ k, hint, description, policy, onSet, children }) {
  const on = policy[k] === true;
  const name = PIN_LOCK_NAMES[k];
  return (
    <div style={{ padding: SP.base + "px 0", borderTop: "1px solid var(--border-soft)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: SP.wide, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 220px", minWidth: 0 }}>
          <div style={{ fontWeight: FW.semi, fontSize: T.body, color: "var(--text-primary)" }}>{name}</div>
          <div style={HINT}>{hint}</div>
        </div>
        <Toggle
          on={on}
          onClick={function () { onSet({ [k]: !on }); }}
          label={name}
          description={description}
        />
      </div>
      {children ? <Reveal show={on}>{on ? children : null}</Reveal> : null}
    </div>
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
        >{busy ? <><BusyMark />Checking…</> : "Continue"}</button>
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
  // Phase 6: whose Remove is armed (one at a time, People's rule), and whether
  // the Add someone form is open.
  const [armed, setArmed] = useState(null);
  const [adding, setAdding] = useState(false);

  // A pause counts down in its person's line and Release goes when it ends:
  // tick while anybody is in one. The lock screen can pause somebody while this
  // panel stays open under it, so the clock is asked again every second rather
  // than trusted from the last action here.
  const anyPaused = people.some(function (p) { return p.pausedUntil > now; });
  useEffect(function () {
    if (!anyPaused) return undefined;
    const t = setInterval(function () { setNow(Date.now()); }, 1000);
    return function () { clearInterval(t); };
  }, [anyPaused]);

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
      // Phase 9: each change here goes in the sign-in log, under the admin.
      logSession("pinLogin", { on: true, device: v });
      return;
    }
    if (!peopleOf(pinState().vault).length) { turnOff(); return; }
    answered.current = false;
    setAskOff(true);
  }

  // Off, with everybody's sign-in (`turnPinOff`). With any sign-in it could not
  // remove, it stays a PIN device and says so, rather than reading "off" over
  // sign-ins that are still here.
  function turnOff() {
    const n = peopleOf(pinState().vault).length;
    // The entry names the device, whose record goes with PIN login.
    const was = deviceName();
    setAskOff(false);
    setEditing(null);
    setAdding(false);
    setBusy("off");
    if (n) setNote("Removing the sign-ins from this device…");
    turnPinOff().then(function (failed) {
      setBusy(null);
      setNow(Date.now());
      if (failed.length) {
        setNote("");
        setErr("Couldn't remove " + countLabel(failed.length, "sign-in", "sign-ins") +
          " from this device, so PIN login stays on. Try turning it off again.");
        return;
      }
      setNote("PIN login is off on this device.");
      logSession("pinLogin", { on: false, device: was });
    });
  }

  function addMe() {
    if (busy) return;
    start();
    setBusy("add");
    enrolCurrent().then(function (r) {
      const j = joinDevice(r);
      setBusy(null);
      setNow(Date.now());
      // PIN login went off meanwhile (another tab): nobody joins.
      if (!j.ok) { setErr(keepErrorText(j, "")); return; }
      logSession("join");
      setEditing(r.uid);
      setNote("You are on this device. Choose your PIN.");
    }, function () {
      setBusy(null);
      setErr("Couldn't keep your sign-in on this device. Please try again.");
    });
  }

  // `p` is the person as the boxes opened on, so their old PIN says set or changed.
  function saved(p) {
    logSession(p.verifier ? "pinChange" : "pinSet", p.uid === myUid ? { self: true } : { name: shortName(p) });
    setEditing(null);
    setNow(Date.now());
    setNote(p.uid === myUid ? "Your PIN is saved." : "The PIN for " + (p.name || p.email) + " is saved.");
  }

  // ── Phase 6 ──
  // Somebody else, through their own email and password (`enrolWithPassword`,
  // a throwaway sign-in that changes nobody's on screen). A person already
  // listed keeps their PIN and gets a fresh copy of their sign-in, which is
  // also the repair for one this device no longer holds.
  function added(r) {
    const j = joinDevice(r);
    setAdding(false);
    setArmed(null);
    setNow(Date.now());
    // PIN login went off in the moment between their sign-in and this: nobody joins.
    if (!j.ok) { setErr(keepErrorText(j, "")); return; }
    const before = j.before;
    // A renewed sign-in changes nobody on the device, so only a new person is logged.
    if (!before) {
      const listed = pinState().vault.people[r.uid];
      logSession(r.uid === myUid ? "join" : "add", { name: listed ? shortName(listed) : "" });
    }
    if (before && before.verifier) {
      setNote((before.name || r.email) + "'s sign-in on this device is renewed. Their PIN is unchanged.");
      return;
    }
    setEditing(r.uid);
    setNote(r.uid === myUid ? "You are on this device. Choose your PIN." : r.email + " is on this device. Choose their PIN, best typed by them.");
  }

  // A pause lifted: the person may try a PIN now, and their count of wrong
  // tries starts again (`withTriesReset`).
  function release(p) {
    start();
    setArmed(null);
    setPinVault(withTriesReset(pinState().vault, p.uid));
    logSession("release", p.uid === myUid ? { self: true } : { name: shortName(p) });
    setNow(Date.now());
    setNote((p.name || p.email) + " can try a PIN again.");
  }

  // Their sign-in off this device (`removePerson`). The person signed in now
  // stays signed in: Settings is open, so the device is unlocked, and nothing
  // shows under a lock.
  function removeOne(p) {
    if (busy) return;
    start();
    setArmed(null);
    if (editing === p.uid) setEditing(null);
    setBusy("remove");
    const label = p.name || p.email;
    removePerson(p.uid).then(function (r) {
      setBusy(null);
      setNow(Date.now());
      if (!r.ok) { setErr(keepErrorText(r, label)); return; }
      logSession(p.uid === myUid ? "leave" : "remove", { name: shortName(p) });
      setNote(p.uid === myUid ? "You are no longer on this device." : label + " is no longer on this device.");
    });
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
                  {lostWith(people.filter(function (p) { return p.uid !== myUid && hasUnsent(p.uid); }).map(shortName))}
                  Turning PIN login off removes the sign-ins of {countLabel(people.length, "person", "people")} from
                  this device. Their accounts are not changed, and nothing in the database is.
                  To use PIN login here again, each person is added again.
                </InlineAlert>
                <div style={ANSWER_ROW}>
                  <button
                    type="button"
                    className="mgt-hover-scale"
                    onClick={function () { if (answered.current) return; answered.current = true; setAskOff(false); }}
                    title="Leave PIN login on for this device"
                    style={mkBtn()}
                  >Keep it on</button>
                  <button
                    type="button"
                    className="mgt-hover-scale"
                    onClick={function () { if (answered.current || busy) return; answered.current = true; turnOff(); }}
                    title="Turn PIN login off and remove everyone's sign-in from this device"
                    style={mkSolidBtn("var(--app-warn-solid)")}
                  >Turn PIN login off</button>
                </div>
              </div>
            : null}
        </Reveal>
      </div>
      <div role="status">
        <Reveal show={!!note}>
          {note ? <div style={{ ...HINT, marginTop: SP.base }}>{busy === "off" ? <BusyMark /> : null}{note}</div> : null}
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
                      onEdit={function () { start(); setArmed(null); setEditing(editing === p.uid ? null : p.uid); }}
                      onSaved={saved}
                      onCancel={function () { setEditing(null); }}
                      onDirty={onDirty}
                      onRelease={function () { release(p); }}
                      armed={armed === p.uid}
                      // Arming leaves the note and the error above the list
                      // as they are: clearing them folds them, and the row
                      // would move up under the finger before the second tap
                      // (measured on DEV: 19px, with one line of note).
                      onArm={function () { setArmed(p.uid); }}
                      onRemove={function () { removeOne(p); }}
                      removing={busy === "remove"}
                    />
                  );
                }}</FoldRows>
              </div>
              {/* Add me while you are not listed, and Add someone always:
                  one row, Add me folding out of it sideways (RowSlot) so Add
                  someone slides rather than jumps. */}
              <div style={{ ...ANSWER_ROW, alignItems: "center" }}>
                <RowSlot show={!meOn} gap={SP.base}>
                  {!meOn
                    ? <button
                        type="button"
                        className="mgt-hover-scale"
                        onClick={addMe}
                        disabled={busy === "add"}
                        title="Keep your sign-in on this device, so you can unlock it with your own PIN"
                        style={{ ...mkSolidBtn("var(--accent)"), opacity: busy === "add" ? 0.7 : 1, cursor: busy === "add" ? "wait" : "pointer" }}
                      >{busy === "add" ? <><BusyMark />Adding…</> : "Add me"}</button>
                    : null}
                </RowSlot>
                <button
                  type="button"
                  className="mgt-hover-scale"
                  aria-expanded={adding}
                  onClick={function () { start(); setArmed(null); setAdding(!adding); }}
                  title="Put somebody else on this device: they type their own email and password, then choose a PIN"
                  style={mkBtn()}
                >Add someone</button>
              </div>
              <Reveal show={adding}>
                {adding ? <AddSomeone onAdded={added} onCancel={function () { setAdding(false); }} onDirty={onDirty} /> : null}
              </Reveal>
            </div>
          : null}
      </Reveal>
    </div>
  );
}

// ── One person on this device ───────────────────────────────────────────────
// Phase 6 adds Release (while paused) and Remove, two taps like People's: the
// first arms it in place and says what it does UNDER the row, so the button
// stays under the finger for the second.
//
// ── The buttons reserve their ARMED width ────────────────────────────────────
// People's rule (AdminSettings.jsx): the group takes what it takes with Remove armed,
// so the row wraps alike before and after the first tap. On a phone that is more than
// the row once Release is there too, and the group wrapped on that tap instead: at
// 375px Remove went a line down and to the left, and the second tap missed it. So
// where the row is narrower than the group, Remove reserves its own armed width and
// the group is wrapped before the tap. Release's share stays once it has shown
// (`held`): a pause ends by itself, and Remove must not move then either.
// Measured on the Mac and rounded up: "Confirm — remove" 160.1, with "Change PIN" and
// their gap 268.3, "Release" and its gap 85. Re-measure if a label, T.body or the
// padding changes.
const REMOVE_ARMED_W = 164;
const ROW_ARMED_W = 276;
const RELEASE_W = 88;

function PersonRow({ p, isMe, now, editing, onEdit, onSaved, onCancel, onDirty, onRelease, armed, onArm, onRemove, removing }) {
  const st = personStatus(p, now);
  const label = p.name || p.email;
  const verb = p.verifier ? "Change PIN" : "Set PIN";
  const paused = !!p.verifier && pauseLeft(p.pausedUntil, now) > 0;
  const warnId = useId();
  const [held, setHeld] = useState(paused);
  if (paused && !held) setHeld(true);
  const room = ROW_ARMED_W + (held ? RELEASE_W : 0);
  // The boxes bring themselves into view (useIntoView), and on a short screen that
  // takes their row off the top. Once they have closed the row comes back, with the
  // line that says what was saved.
  const row = useRef(null);
  const was = useRef(editing);
  useEffect(function () {
    const closed = was.current && !editing;
    was.current = editing;
    if (!closed) return undefined;
    return afterFrame(function () { intoView(row.current, !reduceMotionOn()); }, exitHold("reveal"));
  }, [editing]);
  return (
    <div ref={row} style={{ padding: SP.base + "px 0", borderTop: "1px solid var(--border-soft)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: SP.base, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <div style={{ fontWeight: FW.semi, fontSize: T.body, color: "var(--text-primary)" }}>
            {label}
            {isMe ? <span style={{ color: "var(--text-muted)", fontWeight: FW.regular }}> (you)</span> : null}
          </div>
          {p.name ? <div style={{ fontSize: T.micro, color: "var(--text-muted)" }}>{p.email}</div> : null}
          <div style={{ fontSize: T.micro, color: TONE_INK[st.tone], marginTop: SP.hair }}>{st.text}</div>
        </div>
        <div style={{ ...ANSWERS, alignItems: "center", minWidth: "min(100%, " + room + "px)" }}>
          <RowSlot show={paused} gap={SP.base}>
            {paused
              ? <button
                  type="button"
                  className="mgt-hover-scale"
                  onClick={onRelease}
                  aria-label={"Release " + label}
                  title={"Let " + label + " try a PIN again now, with the count of wrong tries started again"}
                  style={mkBtn()}
                >Release</button>
              : null}
          </RowSlot>
          <button
            type="button"
            className="mgt-hover-scale"
            onClick={onEdit}
            aria-expanded={editing}
            aria-label={verb + " for " + label}
            title={p.verifier ? "Choose a new PIN for " + label + ". The old one stops working." : "Choose a PIN for " + label}
            style={mkBtn()}
          >{verb}</button>
          <div style={{ display: "flex", justifyContent: "flex-end", minWidth: "clamp(0px, (" + room + "px - 100%) * 99, " + REMOVE_ARMED_W + "px)" }}>
            <button
              type="button"
              className="mgt-hover-scale"
              disabled={removing}
              aria-describedby={armed ? warnId : undefined}
              onClick={function () {
                if (armed) { if (!armSettled()) return; onRemove(); }
                else { markArmed(); onArm(); }
              }}
              aria-label={(armed ? "Confirm — remove " : "Remove ") + label}
              title={armed ? "Take " + label + "'s sign-in off this device" : "Take " + label + "'s sign-in off this device (asks for a second tap)"}
              style={Object.assign(mkDangerBtn(), removing ? { opacity: 0.7, cursor: "wait" } : null)}
            ><TrashIcon size={IC.control} />{armed ? "Confirm — remove" : "Remove"}</button>
          </div>
        </div>
      </div>
      {/* The id only while armed: Reveal keeps a leaving copy for its exit
          (People's rule). */}
      <Reveal show={armed}>
        <div id={armed ? warnId : undefined} style={{ paddingTop: SP.base, fontSize: T.body, fontWeight: FW.bold, color: "var(--danger-text)" }}>
          {lostWith(armed && !isMe && hasUnsent(p.uid) ? [label] : [])}Takes {isMe ? "your" : label + "'s"} sign-in off this device, so {isMe ? "you" : "they"} can
          no longer unlock it with a PIN. {isMe ? "Your" : "Their"} account is not changed. Tap again to confirm.
        </div>
      </Reveal>
      <Reveal show={editing}>
        {editing ? <PinBoxes person={p} isMe={isMe} onSaved={onSaved} onCancel={onCancel} onDirty={onDirty} /> : null}
      </Reveal>
    </div>
  );
}

// ── Add someone: their email and password, then a PIN (phase 6) ─────────────
// Typed by THEM: the password is used once, by a throwaway sign-in
// (`enrolWithPassword`), and only the sign-in it gives is kept on the device,
// never the password. Nobody signed in changes. A half-typed form is a draft,
// so closing Settings over it asks first. Cancel, and closing Settings, call a
// sign-in off that is still on its way (`asked`): "Close without adding anybody"
// holds whenever it is pressed.
function AddSomeone({ onAdded, onCancel, onDirty }) {
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const first = useRef(null);
  const root = useRef(null);
  useIntoView(root);
  // Which press a sign-in's answer belongs to, moved on by Cancel and by leaving.
  const asked = useRef(0);
  useEffect(function () { return function () { asked.current += 1; }; }, []);

  const dirty = email !== "" || pw !== "";
  useEffect(function () { if (onDirty) onDirty("pin-add-someone", dirty); }, [dirty, onDirty]);
  useEffect(function () { return function () { if (onDirty) onDirty("pin-add-someone", false); }; }, [onDirty]);
  useEffect(function () { if (first.current) first.current.focus({ preventScroll: true }); }, []);

  function submit() {
    if (busy) return;
    const e = email.trim();
    if (!e || !pw) { setErr("Enter their email and password."); return; }
    setBusy(true);
    setErr(null);
    asked.current += 1;
    const mine = asked.current;
    function wanted() { return asked.current === mine; }
    enrolWithPassword(e, pw, wanted).then(function (r) {
      // Cancel can come while the copy of their sign-in is being written, too.
      if (!wanted()) { if (r) dropCopy(r.uid); return; }
      setBusy(false);
      // Null: PIN login was turned off meanwhile, which is what is said above.
      if (!r) return;
      setEmail("");
      setPw("");
      onAdded(r);
    }, function (x) {
      if (!wanted()) return;
      setBusy(false);
      setErr(signInError(x));
    });
  }
  function cancel() {
    asked.current += 1;
    setBusy(false);
    setEmail("");
    setPw("");
    onCancel();
  }
  function onKey(e) {
    if (e.key === "Enter") { e.preventDefault(); submit(); }
  }
  return (
    <div ref={root} style={{ paddingTop: SP.base }}>
      <div style={HINT}>
        Hand the device over: they type their own email and password. The password
        is used once, to keep their sign-in on this device, and is not stored.
      </div>
      <div style={{ display: "flex", gap: SP.base, flexWrap: "wrap", alignItems: "center", marginTop: SP.base }}>
        <input
          ref={first}
          className="mgt-hover-scale"
          type="email"
          autoComplete="off"
          aria-label="Their email"
          title="The email address of their staff account"
          placeholder="Their email"
          value={email}
          onChange={function (e) { setEmail(e.target.value); if (err) setErr(null); }}
          onKeyDown={onKey}
          style={{ ...mkInp(), flex: "1 1 200px", minWidth: 0 }}
        />
        <input
          className="mgt-hover-scale"
          type="password"
          autoComplete="off"
          enterKeyHint="go"
          aria-label="Their password"
          title="The password of their staff account, typed by them"
          placeholder="Their password"
          value={pw}
          onChange={function (e) { setPw(e.target.value); if (err) setErr(null); }}
          onKeyDown={onKey}
          style={{ ...mkInp(), flex: "1 1 160px", minWidth: 0 }}
        />
        <div style={ANSWERS}>
          <button
            type="button"
            className="mgt-hover-scale"
            onClick={cancel}
            title="Close without adding anybody"
            style={mkBtn()}
          >Cancel</button>
          <button
            type="button"
            className="mgt-hover-scale"
            onClick={submit}
            disabled={busy}
            title="Sign them in once and keep their sign-in on this device"
            style={{ ...mkSolidBtn("var(--accent)"), opacity: busy ? 0.7 : 1, cursor: busy ? "wait" : "pointer" }}
          >{busy ? <><BusyMark />Adding…</> : "Add"}</button>
        </div>
      </div>
      <div role="alert">
        <Reveal show={!!err}>
          {err ? <InlineAlert style={{ marginTop: SP.base }}>{err}</InlineAlert> : null}
        </Reveal>
      </div>
    </div>
  );
}

// ── A new PIN, typed twice ──────────────────────────────────────────────────
// Dots (PinField), so an admin who hands the device over never sees the PIN, and
// the old one is replaced, never shown: only its check value is kept.
function PinBoxes({ person, isMe, onSaved, onCancel, onDirty }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const first = useRef(null);
  const root = useRef(null);
  useIntoView(root);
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
  return (
    <div ref={root} style={{ paddingTop: SP.base }}>
      <div style={{ display: "flex", gap: SP.base, flexWrap: "wrap", alignItems: "center" }}>
        <PinField
          inputRef={first}
          label={"New PIN for " + label}
          description={"The 4 digits " + (isMe ? "you" : label) + " will unlock with"}
          placeholder="New PIN"
          digits={a}
          onDigits={function (v) { setA(v); if (err) setErr(null); }}
          onKeyDown={onKey}
        />
        <PinField
          label={"New PIN again for " + label}
          description="The same 4 digits again, to be sure"
          placeholder="Again"
          digits={b}
          onDigits={function (v) { setB(v); if (err) setErr(null); }}
          onKeyDown={onKey}
        />
        <div style={ANSWERS}>
          <button
            type="button"
            className="mgt-hover-scale"
            onClick={cancel}
            title="Close without changing the PIN"
            style={mkBtn()}
          >Cancel</button>
          <button
            type="button"
            className="mgt-hover-scale"
            onClick={save}
            disabled={busy}
            title={"Save this PIN for " + label}
            style={{ ...mkSolidBtn("var(--accent)"), opacity: busy ? 0.7 : 1, cursor: busy ? "wait" : "pointer" }}
          >{busy ? <><BusyMark />Saving…</> : "Save PIN"}</button>
        </div>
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
