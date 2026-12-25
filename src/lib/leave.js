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
import { goOffline, goOnline } from "firebase/database";
import { auth, db } from "../firebase";
import { forgetAllUnsent } from "./outbox-store";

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

// True once: somebody has signed in on a page that must not go on.
export function startsAfresh(user) {
  if (!user || !spent) return false;
  window.location.reload();
  return true;
}
