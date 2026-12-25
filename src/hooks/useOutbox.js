// src/hooks/useOutbox.js
//
// ── v19.3.0 (#1, Patryk): what this device still has to send ────────────────
// Every change is on the device until the server has it (`lib/outbox.js`), and each saving
// hook sends its own. This is the rest of it: what a page that has gone left behind (a
// reload, a closed app, a tablet that ran flat) is sent by the next one, and what is
// waiting is told to a person.
//
// It goes out through the app's own savers, so every guard, the compare-and-swap and the
// activity log are the ones any save has. In the order it was made, because a booking and
// the change to it can both be here, and only once every list it touches has been read.
//
// `act` is App's, as it is at that moment:
//   ready()                 has everything been read?
//   saveBookings, saveVouchers, saveWaitlist, saveBlocks
//   skipDay(skip)           mark a standing booking's day before its week is deleted, or
//                           the generator would make it again
//   hold(after)             what a booking on its way holds (its waitlist party)
//   follow(after, moved)    what the booking's landing sets off. `moved` is {before, after},
//                           the booking as the write found it and left it
//   drop(after)             …and what its loss gives back
//   say(told)               what did not go in as it was made
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { applyKept } from "../lib/outbox";
import {
  subscribeUnsent, unsentState, claimUnsent, hasUnclaimed, forgetUnsent, releaseUnsent, parkUnsent, markLate, countGone,
} from "../lib/outbox-store";
import { SCHEMA, schemaAllows } from "../lib/schema";
import { syncLiveDurations } from "../lib/booking-logic";
import { todayStr, nowMinutes } from "../lib/day";
import { restart } from "../lib/message-time";

// How often to look for something left behind, and how long to wait after finding that
// another window is still seeing it through.
const LOOK_MS = 1000;
const LEAVE_MS = 15000;
// A change this old with the connection up is said to be waiting. An ordinary save is
// taken in a tenth of a second.
export const SLOW_MS = 10000;
const SENT_MS = 4000;

// Before there is a page (tests/first-render.test.js).
const NOTHING = { n: 0, stuck: 0, loose: 0, late: 0, gone: 0, others: [] };

// As a seated party's length is on every device by now: it grows by itself.
function live(b) { return syncLiveDurations([b], todayStr(), nowMinutes())[0]; }

export function useOutbox({ uid, connected, act }) {
  const state = useSyncExternalStore(subscribeUnsent, function () { return unsentState(uid); }, function () { return NOTHING; });
  const actRef = useRef(act);
  useLayoutEffect(function () { actRef.current = act; });
  // Kept by an older version of the app, so a person decides (Patryk's plan): what this
  // version stores may have changed. {entry} each.
  const [older, setOlder] = useState([]);
  const olderRef = useRef(older);
  useLayoutEffect(function () { olderRef.current = older; });
  useEffect(function () { return function () { olderRef.current.forEach(function (e) { releaseUnsent(e.id); }); }; }, []);
  const [sent, setSent] = useState(0);
  const sentTimer = useRef(null);
  const [slow, setSlow] = useState(false);

  function send(entry) {
    const A = actRef.current;
    if (entry.node === "bookings") {
      let last = { told: [] }, moved = null;
      if (entry.skip) A.skipDay(entry.skip);
      if (entry.after) A.hold(entry.after);
      A.saveBookings(function (prev) {
        last = applyKept(prev, entry, live);
        const id = entry.subject;
        const was = prev.find(function (b) { return b.id === id; }), is = last.list.find(function (b) { return b.id === id; });
        moved = was && is ? { before: was, after: is } : null;
        return last.list;
      }, entry.silent, {
        kept: entry.id, subject: entry.subject, after: entry.after, skip: entry.skip,
        onLanded: function () {
          if (!entry.silent) actRef.current.say(last.told);
          if (entry.after) actRef.current.follow(entry.after, moved);
        },
        onDiscarded: function () { if (entry.after) actRef.current.drop(entry.after); },
      }, 0, entry.label);
      return;
    }
    let told = [];
    const next = function (prev) { const r = applyKept(prev, entry); told = r.told; return r.list; };
    if (entry.node === "vouchers") A.saveVouchers(next, false, entry.id);
    else if (entry.node === "waitlist") A.saveWaitlist(next, false, { kept: entry.id, tries: 0 });
    else if (entry.node === "tableBlocks") A.saveBlocks(next, false, { kept: entry.id, tries: 0 });
    else forgetUnsent(entry.id, false);
    A.say(told);
  }
  function sendAll(list) {
    const wait = [];
    list.forEach(function (e) {
      if (e.schema === SCHEMA) send(e);
      else { parkUnsent(e.id); wait.push(e); }
    });
    if (wait.length) setOlder(function (was) { return was.concat(wait); });
  }

  // Look for something left behind, and send it once everything it touches has been read.
  useEffect(function () {
    let gone = false, busy = false, rest = 0;
    const t = setInterval(function () {
      if (busy || Date.now() < rest || !hasUnclaimed(uid) || !schemaAllows() || !actRef.current.ready()) return;
      busy = true;
      claimUnsent(uid).then(function (list) {
        busy = false;
        if (gone) { list.forEach(function (e) { releaseUnsent(e.id); }); return; }
        if (!list.length) rest = Date.now() + LEAVE_MS;
        sendAll(list);
      }, function () { busy = false; rest = Date.now() + LEAVE_MS; });
    }, LOOK_MS);
    return function () { gone = true; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one look a second for as long as this person is signed in; `sendAll` reads refs, setters and imports only
  }, [uid]);

  // Whatever is waiting while there is no connection has been waited for: its going is said.
  useEffect(function () { if (!connected) markLate(uid); }, [connected, uid, state]);
  useEffect(function () {
    return subscribeUnsent(function () {
      const u = unsentState(uid);
      if (u.late || !u.gone) return;
      setSent(countGone());
      restart(sentTimer, function () { setSent(0); }, SENT_MS);
    });
  }, [uid]);

  // Connected, and still not taken.
  const waiting = state.n > state.stuck;
  useEffect(function () {
    if (!waiting) return undefined;
    const t = setTimeout(function () { setSlow(true); }, SLOW_MS);
    return function () { clearTimeout(t); setSlow(false); };
  }, [waiting]);

  // A change this device cannot keep goes with the page, so the browser asks first.
  const loose = state.loose > 0;
  useEffect(function () {
    if (!loose) return undefined;
    function ask(e) { e.preventDefault(); e.returnValue = ""; }
    window.addEventListener("beforeunload", ask);
    return function () { window.removeEventListener("beforeunload", ask); };
  }, [loose]);

  return {
    unsent: state, sent, slow,
    olderLabels: older.map(function (e) { return e.label; }),
    sendOlder: function () { setOlder([]); older.forEach(send); },
    dropOlder: function () {
      setOlder([]);
      older.forEach(function (e) { forgetUnsent(e.id, false); });
    },
  };
}
