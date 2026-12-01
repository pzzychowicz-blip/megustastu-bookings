// src/hooks/usePinLock.js
//
// v19.0.0 phase 4 — App's view of PIN login on this device: the store
// (`pin-vault.js`), whether the app is covered (`lock-screen.js`'s `coverOf`,
// and `withHold` while a waking device reconnects) and whether the device is
// online.
//
// App's, not BookingApp's: the lock must outlive a person switch, which
// remounts BookingApp (`key={user.uid}`), and it must be there before anybody
// is signed in at all.
//
// ── Online ───────────────────────────────────────────────────────────────────
// Offline, only the last person can unlock (Patryk), because switching to
// anybody else needs the network to prove their sign-in. The signal is
// `.info/connected`, the one `usePersistence` and `usePresence` use, listened to
// only on a PIN device, so the login screen of every other device opens no
// connection it did not open before. `.info` is answered by the client, so it
// needs no sign-in. Until the first connection, `navigator.onLine` stands in:
// `.info/connected` starts false on every boot, and taking that as offline
// would grey out everybody but the last person for the first second. It lies
// only towards "online", and then the unlock itself finds out (`unlockAs`'s
// "network").

import { useSyncExternalStore, useEffect, useState } from "react";
import { ref, onValue } from "firebase/database";
import { db } from "../firebase";
import { subscribePin, pinState } from "../lib/pin-store";
import { subscribeHold, holdUp } from "../lib/lock-hold";
import { coverOf, withHold } from "../lib/lock-screen";
import { dbError } from "../lib/dbError";

export function usePinLock(user, checking) {
  const state = useSyncExternalStore(subscribePin, pinState, pinState);
  const hold = useSyncExternalStore(subscribeHold, holdUp, holdUp);
  const cover = withHold(coverOf(state, user, checking), hold);
  const pinOn = cover.pinOn;
  const [conn, setConn] = useState({ connected: false, ever: false });
  useEffect(function () {
    if (!pinOn) return undefined;
    return onValue(ref(db, ".info/connected"), function (snap) {
      const on = snap.val() === true;
      setConn(function (c) { return c.connected === on && (c.ever || !on) ? c : { connected: on, ever: c.ever || on }; });
    }, dbError(".info/connected (PIN lock)"));
  }, [pinOn]);
  const online = conn.ever ? conn.connected : (typeof navigator === "undefined" || navigator.onLine !== false);
  return { pinOn: pinOn, covered: cover.covered, screen: cover.screen, held: cover.held, state: state, online: online };
}
