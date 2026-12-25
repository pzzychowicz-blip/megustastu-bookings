// src/lib/leave.js
//
// ── v19.3.0: Log out, and the connection it leaves behind ───────────────────
// The SDK keeps every write the server has not answered in the page's memory and sends it
// when the connection returns, as whoever is signed in by then. Log out took a change off
// the device and left it there: with somebody else signed in before the connection was
// back, the change they had been told was lost was stored, and logged under their name
// (measured in a browser). So nothing goes out from this page again, and the next sign-in
// starts a fresh one. Not a reload at the log out itself: the page is offline then.
import { signOut } from "firebase/auth";
import { goOffline, goOnline, onValue, ref } from "firebase/database";
import { auth, db } from "../firebase";
import { dbError } from "./dbError";
import { forgetAllUnsent, owesServer } from "./outbox-store";

let spent = false;

export function logOutLosing(uid) {
  spent = true;
  goOffline(db);
  forgetAllUnsent(uid);
  signOut(auth).catch(function () { spent = false; goOnline(db); });
}

// Every other way out. The connection is dropped BEFORE the sign-in goes, and opened again
// for the next person: the server takes this device's row out of `presence` with the
// connection (`onDisconnect`), and takes no write from nobody, so a row still there once the
// sign-in had gone stood as connected for STALE_MS more, 150s. Dropped a moment after it,
// the row stayed as well (measured on the emulator).
export function logOut() {
  goOffline(db);
  const back = function () { goOnline(db); };
  return signOut(auth).then(back, function (e) { back(); throw e; });
}

// Is this somebody the page must not go on with? Then it starts again. Asked at every change
// of who is signed in (App), for the log out may be another window's of the same device,
// and on a PIN device it is Remove me, or an email sign-in straight over somebody else.
//   With the connection up nothing is held: it went as who made it, or nobody may write.
//   But a sign-in needs no database connection, and can be there first.
let last = null, gap = false, owed = false;
export function startsAfresh(user) {
  const uid = user ? user.uid : null;
  if (last && uid !== last && owesServer()) owed = true;
  if (!uid) { gap = true; return false; }
  const another = !!last && (gap || uid !== last), held = owed && another && !connected();
  last = uid; gap = owed = false;
  if (!spent && !held) return false;
  goOffline(db);
  try { sessionStorage.setItem(AFRESH, String(Date.now())); } catch { /* it is only a sentence */ }
  window.location.reload();
  return true;
}
// Why a PIN device is at its lock screen again, for whoever had just unlocked it: "" but for
// the minute after such a start.
const AFRESH = "mgt-afresh";
export function afreshText() {
  let at = 0;
  try { at = Number(sessionStorage.getItem(AFRESH)) || 0; } catch { /* storage switched off */ }
  return at && Date.now() - at < 60000 ? "The app had to start again. Please unlock once more." : "";
}
// Said once: a lock soon after that start is an ordinary one.
export function afreshSaid() {
  try { sessionStorage.removeItem(AFRESH); } catch { /* storage switched off */ }
}
// The SDK answers this one at once, from what it knows.
function connected() {
  let up = false;
  onValue(ref(db, ".info/connected"), function (snap) { up = snap.val() === true; }, dbError(".info/connected (sign-in)"))();
  return up;
}
