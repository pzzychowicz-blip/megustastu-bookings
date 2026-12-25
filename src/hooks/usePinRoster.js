// src/hooks/usePinRoster.js
//
// v19.0.0 phase 6 — a PIN device's people kept in step with People: each one
// stamped the first time People lists them, and a person People listed and lists
// no more (an admin removed them) taken off the device, with their sign-in.
// `rosterPlan` (lib/pin-roster.js) decides; this only carries it out.
//
// BookingApp's, because the roles are (`useRoles`), and it runs while the device
// is LOCKED as well (`on` is "a PIN device", not "unlocked"): a leaver must not
// be able to unlock it. With nobody signed in nothing reads the roles, so a
// leaver can unlock in that window; their own session then reads People,
// `useRoles` does not register them again (`isListedLeaver`), and this takes them
// off and signs them out.
//
// When a leaver is the person signed in, or nobody would be left on a locked
// device, the main sign-in goes FIRST (`mainSignInGoes`), and only then the
// people: the other order empties the vault while the main app still holds a
// sign-in, PIN login reads as off for the frames in between, and the app shows
// unlocked under a cover that is fading away.
//
// Taking somebody off needs the vault's Firebase half (`removePerson`), which
// stays out of the startup bundle: it is imported when there is a leaver, which
// is rare. A person whose sign-in cannot be forgotten stays on the device
// (`removePerson`), and the next read of the roles tries again.
//
// Somebody an admin removes on THIS device goes when the server has taken the
// removal, not when it is tapped (`held`, v19.0.0 /code-review).

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { subscribePin, pinState, setPinVault, lockNow } from "../lib/pin-store";
import { rosterPlan, mainSignInGoes, heldLeavers, hearHeld } from "../lib/pin-roster";
import { shortName } from "../lib/lock-screen";
import { logSession } from "../lib/session-log";
import { hasUnsent } from "../lib/outbox-store";
import { lostText } from "../lib/outbox";

// `on`: this is a PIN device. `ready`: the roles have been read at least once.
// `roles`: their rows. `uid`: who the main app holds (BookingApp's).
// `say`: the strip, for a leaver whose unsent changes went with them (v19.3.0).
export function usePinRoster({ on, ready, roles, uid, say }) {
  const state = useSyncExternalStore(subscribePin, pinState, pinState);
  const vault = state.vault;
  const [held, setHeld] = useState(heldLeavers);
  useEffect(function () { return hearHeld(setHeld); }, []);
  // The uids being taken off right now, so a read of the roles that lands while
  // one is in flight does not start a second.
  const going = useRef(new Set());
  const sayRef = useRef(say);
  useLayoutEffect(function () { sayRef.current = say; });
  useEffect(function () {
    if (!on || !ready) return;
    const plan = rosterPlan(vault, roles, Date.now(), held);
    if (plan.vault !== vault) setPinVault(plan.vault);
    const todo = plan.leavers.filter(function (u) { return !going.current.has(u); });
    if (!todo.length) return;
    todo.forEach(function (u) { going.current.add(u); });
    const left = Object.keys(pinState().vault.people).length - todo.length;
    const signOut = mainSignInGoes(uid, todo, left, pinState().lock.locked);
    // v19.0.0 phase 9: each leaver goes in the sign-in log as the device's
    // doing, under the account it holds, named as the device knew them. Once
    // they are off it; but before the main sign-in goes, if it goes, since
    // nobody could sign an entry after that.
    const names = {};
    todo.forEach(function (u) {
      const p = pinState().vault.people[u];
      names[u] = p ? shortName(p) : "";
    });
    function noteLeaver(u) { logSession("leaver", { name: names[u], self: u === uid }); }
    import("../lib/pin-vault").then(async function (V) {
      if (signOut) {
        todo.forEach(noteLeaver);
        lockNow();
        await V.signOutMain();
      }
      for (const u of todo) {
        const lost = !signOut && hasUnsent(u);
        const r = await V.removePerson(u);
        if (lost && r && r.ok) sayRef.current(lostText(names[u]));
        if (!signOut && r && r.ok) noteLeaver(u);
      }
    }).catch(function (err) {
      console.warn("[PIN] Couldn't take a leaver off this device:", err);
    }).finally(function () {
      todo.forEach(function (u) { going.current.delete(u); });
    });
  }, [on, ready, roles, vault, uid, held]);
}
