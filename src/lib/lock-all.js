// src/lib/lock-all.js
//
// v19.0.0 phase 11 — Lock all PIN devices (Settings → Admin → PIN login), for a
// tablet left somewhere or lost: what a press stores, what each device does when
// it reads one, and the order a press does it in. `useRoles` is its one caller:
// it owns `settings/admin`, where the press is kept (`lockAll: {n, by}`, admin-only
// to write in the rules, like the rest of the node).
//
// A press raises a COUNT, and every device keeps the last count it has heard, so
// two devices' clocks never matter and a press is acted on once. Kept on every
// device, PIN or not: one that turns PIN login on later has heard the old presses.
//
// Boot code (`useRoles` is in the entry), so it imports only what the entry holds.
//
// ── What it cannot do ───────────────────────────────────────────────────────
// Nothing reaches a device that is off: it locks when it next reads the node. A
// device that unlocks before it has heard a press locks once more when it does,
// which is the safe side. And it only locks: the sign-ins stay on the device, so
// a lost tablet still means a password change for everyone on it (RUNBOOK).

import { lockIfOpen } from "./pin-store";
import { logSession } from "./session-log";
import { cleanPersonName } from "./roles";

export const PIN_LOCKALL_KEY = "mgt-pin-lockall";

// ── What is stored ──────────────────────────────────────────────────────────
export function sanitizeLockAll(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    n: Number.isInteger(src.n) && src.n > 0 ? src.n : 0,
    by: cleanPersonName(src.by),
  };
}

// The node as SETTINGS has it: without the press. Settings' Undo compares the
// stored node with what a step wrote and writes back what a step found, so a press
// it could see would make every older step "Changed on another device", and an
// Undo would put an old count back. Only `useRoles`' mirror holds it, and its
// `writeAdmin` merges onto the mirror.
export function withoutLockAll(s) {
  const c = Object.assign({}, s);
  delete c.lockAll;
  return c;
}

// ── The last press this device has heard ────────────────────────────────────
// Read from storage every time, never cached: two tabs of one device share it,
// and a tab with its own copy would act on a press the other tab had acted on
// already, and lock whoever had unlocked since. The variable stands in only where
// storage is blocked, and for that page.
let heardHere = null;
export function readLockAllSeen() {
  try {
    const s = localStorage.getItem(PIN_LOCKALL_KEY);
    const n = s === null ? null : Number(s);
    if (Number.isInteger(n) && n >= 0 && s !== "") return n;
  } catch { /* blocked: the variable */ }
  return heardHere;
}
export function keepLockAllSeen(n) {
  heardHere = Number.isInteger(n) && n >= 0 ? n : null;
  try {
    if (heardHere === null) localStorage.removeItem(PIN_LOCKALL_KEY);
    else localStorage.setItem(PIN_LOCKALL_KEY, String(heardHere));
  } catch { /* kept in memory for this page */ }
}

// ── Hearing one ─────────────────────────────────────────────────────────────
// `req` as READ from the database. Never heard one before → remember it, lock
// nothing: a new device is not late for a press from last month. Higher than the
// last one heard → lock. Lower (a refused press rolled back, a backup restored) →
// remember it, lock nothing. The same one again → nothing. → whether this device locked.
// A device off through both a restore that lowers the count and the next press can miss
// that press.
export function hearLockAll(req) {
  const seen = readLockAllSeen();
  keepLockAllSeen(req.n);
  return seen !== null && req.n > seen && lockThisDevice(req.by);
}

// This device's part: an unlocked PIN device locks, and says so in the sign-in
// log (its own doing, so `auto`). One locked already keeps its reason.
function lockThisDevice(by) {
  const reason = { reason: "remote", by: by };
  if (!lockIfOpen(reason)) return false;
  logSession("lock", { reason: reason });
  return true;
}

// ── Pressing it ─────────────────────────────────────────────────────────────
// `stored()` is the node's `lockAll` now; `write(next, refused, landed)` writes it.
//
// The device counts its own press as heard BEFORE it writes: the write's echo
// arrives synchronously, and would lock the device over a press the server may
// still refuse. Landed: the press goes in the log under the admin, then this
// device locks like every other. Refused: what it had heard goes back, and what is
// stored now is heard again, because the press that beat this one to the server
// took the same count and has not been acted on here.
export function pressLockAll({ by, stored, write, answered }) {
  const seen = readLockAllSeen();
  const next = sanitizeLockAll({ n: stored().n + 1, by: by });
  keepLockAllSeen(next.n);
  write(next, function () {
    keepLockAllSeen(seen);
    hearLockAll(stored());
    if (answered) answered(false);
  }, function () {
    logSession("lockAll");
    lockThisDevice(next.by);
    if (answered) answered(true);
  });
}
