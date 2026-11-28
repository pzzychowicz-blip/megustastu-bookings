// src/lib/pin-roster.js
//
// v19.0.0 phase 6 — this device's PIN people kept in step with People (`/roles`,
// the Admin tab's list of who may use the app). Pure: the vault (`pin-store.js`'s
// shape) and the role rows go in, a plan comes out, and BookingApp's
// `usePinRoster` carries it out on every read of the roles. It imports only
// `roles.js`, which the startup bundle holds anyway, so it costs next to nothing.

import { cleanPersonName } from "./roles.js";

// ── Who has LEFT ─────────────────────────────────────────────────────────────
// Patryk's rule: somebody removed from People is taken off the tablet
// automatically, once it reads People without them. "Not in People" is not
// enough to say so: an account enters People the first time it signs in to the
// app (useRoles' self-registration), and Settings' Add someone puts a person on
// the device with their password alone, so somebody new can be on the device and
// in nobody's People yet. So the device stamps `listedAt` the first time it reads
// a person in People, and only a person stamped and then absent has left.
//
// An EMPTY People reads as nobody leaving: a database whose `/roles` was never
// set up, or was wiped in the console, is not a reason to forget everybody's
// sign-in, and in every ordinary case the person signed in fills it at once by
// registering themselves.
//
// ── Names (v19.0.0 phase 7) ──────────────────────────────────────────────────
// The lock screen is drawn before anybody is signed in, when nothing can read
// People, so each person's name is COPIED onto the device: a person People lists
// takes the name People gives them on every read (`cleanPersonName`, "" for
// none, which the lock screen says as the first part of their email), so an
// admin's rename reaches the tiles the next time the device reads People. A
// person People does not list keeps the name the device has.

// → `{vault, leavers}`: `vault` with `listedAt` stamped on everybody People lists
// who has no stamp yet and each listed person's name as People has it (the SAME
// vault when nothing changes, so a caller can tell nothing changed and an effect
// cannot loop on its own write), and the uids of the people who have left, sorted.
export function rosterPlan(vault, roles, now) {
  const people = vault && vault.people ? vault.people : {};
  const rows = Array.isArray(roles) ? roles : [];
  const inPeople = {};
  rows.forEach(function (r) {
    if (r && typeof r.uid === "string" && r.uid) inPeople[r.uid] = r;
  });
  let next = null;
  const leavers = [];
  Object.keys(people).forEach(function (uid) {
    const p = people[uid];
    const row = inPeople[uid];
    if (row) {
      const stamp = !(p.listedAt > 0);
      const name = cleanPersonName(row.name);
      if (stamp || p.name !== name) {
        if (!next) next = Object.assign({}, people);
        next[uid] = Object.assign({}, p, stamp ? { listedAt: now } : null, { name: name });
      }
    } else if (rows.length && p.listedAt > 0) {
      leavers.push(uid);
    }
  });
  return { vault: next ? { people: next } : vault, leavers: leavers.sort() };
}

// Is `uid` somebody this PIN device lists as having left People? `useRoles` asks
// before it registers the person signed in: a leaver who unlocks the device
// before it has read People without them would otherwise put themselves back in
// People from this very device, undoing the removal before `usePinRoster` takes
// them off. `state` is `pinState()`, and the caller has already found no row for
// them in People.
export function isListedLeaver(state, uid) {
  const people = state && state.device && state.vault ? state.vault.people : null;
  const p = people && typeof uid === "string" ? people[uid] : null;
  return !!p && p.listedAt > 0;
}

// Taking people off the device: must the MAIN sign-in go too? Yes when it is one
// of theirs: their copy is gone, so the device could never switch back to them,
// and somebody taken off must not stay signed in on it. And yes when nobody is
// left while the device is locked: PIN login is then off, and the app would open
// unlocked on whoever the main app holds. Asked BEFORE the people go, so the
// sign-out comes first and the app under the lock never shows for a frame.
// `mainUid` is who the main app holds (or null), `removed` the uids going, `left`
// how many people the device keeps, `locked` whether it is locked now.
export function mainSignInGoes(mainUid, removed, left, locked) {
  if (!mainUid) return false;
  if ((removed || []).indexOf(mainUid) >= 0) return true;
  return left === 0 && !!locked;
}
