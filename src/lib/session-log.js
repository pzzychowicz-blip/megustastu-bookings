// src/lib/session-log.js
//
// v19.0.0 phase 9 — PIN login's sign-in entries, the log's "Sign-in" chip
// (`kind: "session"`): what each one says (`sessionEntry`), which device it
// happened on, and the writer for an entry the account the device holds signs.
//
// ── Who signs an entry ──────────────────────────────────────────────────────
// The rule is one sentence: an entry a person causes is written under their own
// sign-in, one the device causes (`auto`) under the account it holds. Two
// writers carry it out:
//
//   logSession(what, ctx)   through the activity sink (`emitActivity`), so under
//                           the main app's sign-in. The device's own doings (a
//                           lock by itself, a pause after wrong tries, a leaver
//                           taken off), a lock by hand, and everything an admin
//                           does in Settings, where the admin IS the main app.
//   logAs(uid, entries)     pin-vault.js: under that person's own sign-in, over
//                           their vault app's connection. What a person does on
//                           the lock screen, where the main app may be about to
//                           hold them, or may hold somebody else.
//
// Nothing here may disturb what it describes: `emitActivity` swallows every
// failure, and with no sink (BookingApp not mounted, so nobody signed in) the
// entry is simply not written, because there is no honest author for it.
//
// ── Why not activity.js, where every other entry is worded ──────────────────
// The lock screen and Settings, both lazy, write these, and App's Lock and the
// automatic locks, in the startup bundle, write them too. Built in activity.js,
// the two lazy chunks importing it made the bundler split two chunks out of the
// entry (one holding `roles.js`, `pin.js` and `session-lock.js`, the other
// `special-days.js`): the startup set grew by 1,667 bytes gz, where the whole
// phase costs it 658 from here (both measured, gzip -9). This file imports only
// modules the entry holds and the lazy chunks shared with it already.

import { emitActivity } from "./activitySink";
import { lockReasonDetail } from "./session-lock";
import { waitText, CLEAR_AFTER } from "./pin";
import { pinState } from "./pin-store";

// ── What an entry says ──────────────────────────────────────────────────────
// `what` is one of the cases below. `ctx` carries `device` (its name), `name`
// (the person an entry is about, when that is somebody other than its author),
// `self` (the author IS that person), and what each case needs. A stored
// record, so plain spaces: the screen's no-break space (`countLabel`) is for
// screens.
function plain(t) {
  return String(t).replace(/\u00a0/g, " ");
}
export function sessionEntry(what, ctx) {
  const c = ctx || {};
  const at = " · " + (c.device || "this device");
  const whose = c.self ? "their" : (c.name || "somebody") + "'s";
  const who = c.self ? "" : (c.name || "somebody");
  switch (what) {
    // `how`: "pin" or "email"; `from`: the person whose session it was, when the
    // unlock switched the device to somebody else.
    case "unlock":
      return {
        kind: "session",
        text: (c.how === "email" ? "signed in with email" : "unlocked with their PIN") + at + (c.from ? " · took over from " + c.from : ""),
      };
    // `reason`: the lock's (`session-lock.js`' shape). By hand, the author is the
    // person who locked it; by itself, the account the device held (`auto`).
    case "lock": {
      const r = c.reason || {};
      if (r.reason === "manual") return { kind: "session", text: "locked" + at };
      const d = lockReasonDetail(r);
      return { kind: "session", auto: true, text: "locked" + at + (d ? " · " + plain(d) : "") };
    }
    // v19.0.0 phase 11: the press itself, under the admin. No device: it is about
    // all of them, and each that locks says so in an entry of its own.
    case "lockAll": return { kind: "session", text: "locked all PIN devices" };
    case "join": return { kind: "session", text: "joined PIN login" + at };
    case "add": return { kind: "session", text: "added " + who + " to PIN login" + at };
    case "leave": return { kind: "session", text: "left PIN login" + at };
    case "remove": return { kind: "session", text: "removed " + who + " from PIN login" + at };
    case "pinSet": return { kind: "session", text: "set " + whose + " PIN" + at };
    case "pinChange": return { kind: "session", text: "changed " + whose + " PIN" + at };
    case "release": return { kind: "session", text: "lifted " + whose + " PIN pause" + at };
    // `fails`: the wrong tries in a row; `ms`: how long the pause is.
    case "pause":
      return {
        kind: "session", auto: true,
        text: (c.self ? "PIN" : whose + " PIN") + " paused for " + plain(waitText(c.ms)) + " after " + c.fails + " wrong tries" + at,
      };
    case "clear":
      return {
        kind: "session", auto: true,
        text: (c.self ? "PIN" : whose + " PIN") + " cleared after " + CLEAR_AFTER + " wrong tries" + at,
      };
    // `on`: PIN login switched on, or off, for the device.
    case "pinLogin": return { kind: "session", text: "turned PIN login " + (c.on ? "on" : "off") + at };
    // Somebody People no longer lists, taken off the device by itself.
    case "leaver": return { kind: "session", auto: true, text: (c.self ? "taken off PIN login" : "took " + who + " off PIN login") + at + " · no longer in People" };
    // A manager's approval (phase 10), under the approver's own sign-in. `name`:
    // who it was given to; `label`: the right in words; `detail`: what it was
    // about, a booking as its token (activity.js: no guest's name is stored);
    // `booking`: that booking's id, so the row opens it. Optional keys are left
    // out, never undefined, which Firebase throws on.
    case "approve": {
      const e = { kind: "session", text: "approved for " + (c.name || "somebody") + ": " + plain(c.label || "") + (c.detail ? " · " + plain(c.detail) : "") + at };
      if (c.booking) e.bookings = { [c.booking]: true };
      return e;
    }
    default: return null;
  }
}

// ── The device ──────────────────────────────────────────────────────────────

// This device's name, as Settings gave it ("Bar tablet"), or "" for none
// (`sessionEntry` then says "this device").
export function deviceName() {
  const d = pinState().device;
  return d && d.name ? d.name : "";
}

// `sessionEntry` with this device's name. `ctx.device` wins, for an entry
// written after the record that held the name is gone (turning PIN login off).
export function sessionLine(what, ctx) {
  return sessionEntry(what, Object.assign({ device: deviceName() }, ctx));
}

// Write one under the account the device holds now.
export function logSession(what, ctx) {
  const e = sessionLine(what, ctx);
  if (e) emitActivity([e]);
}
