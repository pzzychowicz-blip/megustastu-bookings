// src/lib/outbox-store.js
//
// ── v19.3.0 (#1): where unsent changes are kept on this device ──────────────
// The device half of `outbox.js`: localStorage, because it is written before the tap
// returns. ONE KEY FOR EACH ENTRY, so two windows of the app never write over each other's.
//
// An entry is taken off when the server has the change, when it can never have it, and at
// Log out: it holds guests' names and phones (SECURITY.md §3).
//
//   {id, uid, by, win, tap, at, schema, node, label, subject, silent, rows, after, skip}
//
// `win` is the window that will send it. Two windows on one device must not both do so:
// each holds a lock of its own for as long as it lives (Web Locks), so an entry whose
// window's lock is free belongs to nobody, and `claimUnsent` takes it. A browser with no
// locks (a page that is not secure) counts itself the only window; what stands behind it
// is the server's compare-and-swap, as for any two devices.
//
// `tap` is the action it came from. One tap can be several writes (completing a booking
// with a voucher), and what is counted for a person is their taps.
import { auth } from "../firebase";
import { SCHEMA } from "./schema";

const KEY = "mgt-unsent:";
const WIN = Math.random().toString(36).slice(2, 10);
const LOCK = "mgt-window:";

let made = 0, tap = null, holding = false, listening = false;
let index = null;              // id → what the counts need of an entry, never its rows
const busy = new Set();        // ids this page is seeing through: sent, queued or parked
const parked = new Set();      // …the parked ones, which wait for a person and not for the net
const late = new Set();        // taps that have had to wait for a connection
let gone = 0;                  // …and how many of those the server has taken since
let loose = 0;                 // changes on their way that this device cannot keep
let version = 0;
const heard = new Set();
let memo = null;

function changed() { version++; heard.forEach(function (fn) { fn(); }); }
export function subscribeUnsent(fn) { heard.add(fn); return function () { heard.delete(fn); }; }

function metaOf(e) { return { uid: e.uid, by: e.by, tap: e.tap, win: e.win, node: e.node, silent: !!e.silent, ids: (e.rows || []).map(function (r) { return r.id; }) }; }
function parse(text) {
  try { const e = JSON.parse(text); return e && e.id && e.uid && Array.isArray(e.rows) ? e : null; } catch { return null; }
}
function readEntry(id) { try { return parse(window.localStorage.getItem(KEY + id)); } catch { return null; } }
// Another window's changes. `key` is null when all of it was cleared.
function listen() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("storage", function (ev) {
    if (ev.key !== null && ev.key.indexOf(KEY) !== 0) return;
    if (ev.key === null) { entries().clear(); late.clear(); }
    else {
      const id = ev.key.slice(KEY.length), was = entries().get(id);
      const e = ev.newValue ? parse(ev.newValue) : null;
      if (e) entries().set(e.id, metaOf(e)); else entries().delete(id);
      // Sent or given up there: nothing here is waiting for it any more, and it is that
      // window's to say so.
      if (!e && was && !tapWaits(was.tap)) late.delete(was.tap);
    }
    changed();
  });
}
function entries() {
  if (index) return index;
  index = new Map();
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      const e = k && k.indexOf(KEY) === 0 ? readEntry(k.slice(KEY.length)) : null;
      if (e) index.set(e.id, metaOf(e));
    }
  } catch { /* storage switched off: nothing is kept, and nothing is found */ }
  listen();
  return index;
}
function write(e) {
  try { window.localStorage.setItem(KEY + e.id, JSON.stringify(e)); } catch { return false; }
  entries().set(e.id, metaOf(e));
  return true;
}
function tapWaits(t) { return Array.from(entries().values()).some(function (x) { return x.tap === t; }); }
function remove(id) {
  try { window.localStorage.removeItem(KEY + id); } catch { /* it was never there */ }
  entries().delete(id);
}
const locks = function () { return (typeof navigator !== "undefined" && navigator.locks) || null; };
// Held until the page goes, which is when the browser gives it back.
function holdLock() {
  if (holding || !locks()) return;
  holding = true;
  locks().request(LOCK + WIN, function () { return new Promise(function () {}); }).catch(function () { holding = false; });
}
function tapNow() {
  if (!tap) { tap = WIN + (++made).toString(36); queueMicrotask(function () { tap = null; }); }
  return tap;
}

// ── keepUnsent: put a change on the device, before it is sent ────────────────
// `what`: {node, rows, label, subject, silent, after, skip}. With `id` it is another
// attempt at one already kept, whose tap and hour it stays. → its id, or null when it
// could not be kept (storage full or switched off, nobody signed in).
export function keepUnsent(what, id) {
  const user = auth.currentUser;
  if (!user) return null;
  const was = id ? readEntry(id) : null;
  if (id && !was) return null;                 // taken off meanwhile (Log out): never put back
  const e = Object.assign({
    id: id || Date.now().toString(36).padStart(9, "0") + (++made).toString(36).padStart(4, "0") + WIN,
    uid: user.uid, by: user.email || "", tap: was ? was.tap : tapNow(), at: Date.now(), schema: SCHEMA,
  }, was, what, { win: WIN, schema: SCHEMA });
  holdLock();
  if (!write(e)) return null;
  busy.add(e.id);
  parked.delete(e.id);
  changed();
  return e.id;
}

// The server has it (`landed`), or never will.
export function forgetUnsent(id, landed) {
  if (!id) return;
  const m = entries().get(id);
  remove(id);
  busy.delete(id); parked.delete(id);
  if (m && late.has(m.tap)) {
    if (!landed) late.delete(m.tap);
    else if (!tapWaits(m.tap)) { late.delete(m.tap); gone++; }
  }
  changed();
}
// This page has stopped seeing it through, and it is still to be sent.
export function releaseUnsent(id) { if (id && busy.delete(id)) changed(); }
// It waits for a person now, in the "Couldn't save" card.
export function parkUnsent(id) {
  const m = id && entries().get(id);
  if (!m) return;
  parked.add(id); late.delete(m.tap);
  changed();
}

// Is something of these rows still to be sent? Then a write the app makes by itself on top
// of it is kept too, or the next change a person makes stands on a row nobody has.
export function touchesUnsent(node, ids) {
  return Array.from(entries().values()).some(function (m) { return m.node === node && m.ids.some(function (id) { return ids.indexOf(id) >= 0; }); });
}

// ── claimUnsent: what a page that has gone left behind ───────────────────────
// → the entries of this person that no living page is seeing through, oldest first, and
// from here on this one is.
export async function claimUnsent(uid) {
  const mine = function (held) {
    index = null; memo = null;
    const out = [];
    Array.from(entries().keys()).sort().forEach(function (id) {
      const e = readEntry(id);
      if (!e || e.uid !== uid || busy.has(id) || (e.win !== WIN && held.has(LOCK + e.win))) return;
      e.win = WIN;
      if (!write(e)) return;
      busy.add(id);
      if (!e.silent) late.add(e.tap);
      out.push(e);
    });
    // The index is new, so the word that another window has sent one (`listen`) finds it gone.
    late.forEach(function (t) { if (!tapWaits(t)) late.delete(t); });
    if (out.length) changed();
    return out;
  };
  holdLock();
  if (!locks()) return mine(new Set());
  return locks().request("mgt-unsent-claim", async function () {
    const q = await locks().query();
    return mine(new Set((q.held || []).map(function (l) { return l.name; })));
  });
}
export function hasUnclaimed(uid) {
  return Array.from(entries()).some(function (x) { return x[1].uid === uid && !busy.has(x[0]); });
}
// Log out, and a person taken off a PIN device.
export function forgetAllUnsent(uid) {
  Array.from(entries()).forEach(function (x) { if (x[1].uid === uid) { remove(x[0]); busy.delete(x[0]); parked.delete(x[0]); late.delete(x[1].tap); } });
  gone = 0;
  changed();
}

// ── What this device cannot keep ─────────────────────────────────────────────
// A setting, a reminder, a standing booking, a write a manager approved: on its way until
// `sent` settles, and lost with the page before that.
export function trackLoose(sent) {
  const done = holdLoose();
  sent.then(done, done);
}
// …and one that is not on its way yet: held until the data is fresh, or refused and to be
// made again. → what says it is not waiting any more, which counts once however often called.
export function holdLoose() {
  let held = true;
  loose++; changed();
  return function () { if (held) { held = false; loose--; changed(); } };
}

// Has this person something here that has not been sent? For a question in a render: asked of
// `unsentState`, which remembers one person's answer, two askers would redraw each other.
export function hasUnsent(uid) { return Array.from(entries().values()).some(function (m) { return m.uid === uid && !m.silent; }); }
// Does this page itself still see something through, kept on the device or not?
export function owesServer() { return busy.size > 0 || loose > 0; }

// ── What is waiting, for a person to read ────────────────────────────────────
// `n` taps kept on this device, `stuck` of them waiting for a person · `loose` ones that are not · `late` still waiting for the
// connection, `gone` sent since · `others`, per person, what somebody else left here that
// no page is seeing through. The same object while nothing changes.
export function unsentState(uid) {
  if (memo && memo.version === version && memo.uid === uid) return memo;
  const mine = new Set(), stuck = new Set(), others = {};
  entries().forEach(function (m, id) {
    if (m.silent) return;
    if (m.uid === uid) { mine.add(m.tap); if (parked.has(id)) stuck.add(m.tap); }
    else if (!busy.has(id)) { others[m.uid] = others[m.uid] || { by: m.by, taps: new Set() }; others[m.uid].taps.add(m.tap); }
  });
  memo = {
    version: version, uid: uid, n: mine.size, stuck: stuck.size, loose: loose, late: late.size, gone: gone,
    others: Object.keys(others).map(function (u) { return { uid: u, by: others[u].by, n: others[u].taps.size }; }),
  };
  return memo;
}
// Everything kept now has had to wait: the connection is down.
export function markLate(uid) {
  let more = false;
  entries().forEach(function (m, id) { if (m.uid === uid && !m.silent && !parked.has(id) && !late.has(m.tap)) { late.add(m.tap); more = true; } });
  if (more) changed();
}
export function countGone() { const n = gone; gone = 0; if (n) changed(); return n; }

// Tests only: a page that has been closed. What it kept stays, and nothing else does.
export function resetUnsent() {
  index = null; memo = null; tap = null; holding = false; gone = 0; loose = 0; version++;
  busy.clear(); parked.clear(); late.clear(); heard.clear();
}
