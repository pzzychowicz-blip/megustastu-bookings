// src/lib/pin-self.js
//
// v19.0.0 phase 6 — a person's own place on a PIN device, as the lock screen
// says and decides it: from there a person adds themselves (Add me), gets a new
// PIN after signing in with their password (Forgot PIN), changes their PIN
// (Change my PIN) and takes themselves off the device (Remove me). Pure, like
// `lock-screen.js` beside it, and a file of its own for the startup bundle:
// `lock-screen.js` is App's (the cover asks `coverOf` at boot), so everything in
// it ships in the entry chunk, while these are read only by the lazy lock screen
// and Settings (measured in REFACTOR_LOG, v19.0.0 phase 6).

import { pinRefusal, CLEAR_AFTER } from "./pin.js";

// The email view says what it is for: a plain sign-in, Add me, or Forgot PIN.
export function emailCopy(purpose) {
  if (purpose === "add") {
    return { title: "Add me to this device", line: "Sign in once with your own email and password, then choose a PIN. Next time, tap your name and type it." };
  }
  if (purpose === "forgot") {
    return { title: "Forgot your PIN?", line: "Sign in with your email and password, then choose a new PIN." };
  }
  return { title: "Sign in with email", line: "With your own email and password. It unlocks this device for you." };
}

// After an email sign-in on the lock screen, does the person choose a PIN
// before the device unlocks? Not after a plain sign-in by somebody on the
// device who has a PIN: they are in. Everybody else is offered one, and may say
// Not now. → null, or `{first, set}`: `first` when they are not on the device
// yet (Not now then leaves them off it), `set` when no PIN of theirs was ever
// set here ("Set a PIN for next time"; otherwise "Choose a new PIN", for a PIN
// forgotten or cleared after too many wrong tries).
export function emailNext(person, purpose) {
  if (purpose === "signin" && person && person.verifier) return null;
  const had = !!person && (!!person.verifier || person.fails >= CLEAR_AFTER);
  return { first: !person, set: !had };
}

// A new PIN is typed twice on the pad. `step` is "new" or "again", `fresh` the
// first typing, `pin` the four digits just typed. → `{again: pin}` (ask for it
// once more), `{save: pin}`, or `{retry: sentence}` (start again from the
// first typing, saying why).
export const PINS_DIFFER = "The two PINs are not the same. Type your new PIN again.";
export function newPinNext(step, fresh, pin) {
  if (step !== "again") {
    const why = pinRefusal(pin);
    return why ? { retry: why } : { again: pin };
  }
  return pin === fresh ? { save: pin } : { retry: PINS_DIFFER };
}

// What the pad says above and under the person's name, by what it is for. `v`
// is the pad's view: `mode` unlock (`reasonText` is why the device is locked;
// the caller adds the paused and checking states), check (their PIN before
// Change my PIN or Remove me, `then` saying which) or new (`set`, `step`).
export function padCopy(v, reasonText) {
  if (v.mode === "check") {
    return { top: v.then === "remove" ? "Remove yourself from this device" : "Change your PIN", line: "Type your current PIN" };
  }
  if (v.mode === "new") {
    return { top: v.set ? "Set a PIN for next time" : "Choose a new PIN", line: v.step === "again" ? "Type the same PIN again" : "Type your new PIN" };
  }
  return { top: reasonText, line: "Type your PIN" };
}

// Remove me's last step, after the PIN: the question and what it does.
// `unsent` (v19.3.0): some of their changes are still on this device, and go with them.
export function removeCopy(name, unsent) {
  return {
    title: "Remove " + name + " from this device?",
    line: (unsent ? "Some changes you made here have not been sent yet, and will be lost. " : "") + "Your account is not changed. To use PIN login here again, sign in with your email and password and choose a PIN.",
  };
}

// The same warning in Settings, over Remove and over turning PIN login off: `names`, who
// besides the person signed in still has something here that only they could send.
export function lostWith(names) {
  return names.length ? "Some changes made here by " + names.join(", ") + " have not been sent yet, and will be lost. " : "";
}

// One step back (Back, Keep me and Escape): a mode of somebody's pad, Remove me's last
// step and Forgot PIN's email view go back to that person's pad, the rest to the names.
// The new-PIN steps after an email sign-in go to the names, still locked: Not now is the
// way to unlock without a PIN. → the view to show, or null to stay: on the names, and on
// Remove me while it runs, where going back stopped nothing and read as "kept".
export function backFrom(v, onDevice, busy) {
  if (v.kind === "names" || (v.kind === "remove" && busy)) return null;
  const toPad = onDevice && (
    (v.kind === "pad" && v.mode !== "unlock" && v.after !== "signin") || v.kind === "remove" || v.kind === "email");
  return toPad ? { kind: "pad", uid: v.uid, mode: "unlock" } : { kind: "names" };
}

// Is a view about somebody who must still be on the device? Every pad and Remove me's
// last step: when they have gone (Settings in another tab, a leaver) the names are what
// is drawn, and no digit is taken for them. Only the new-PIN steps after an email
// sign-in are not, because that person may not be on the device yet.
export function needsThemHere(v) {
  return v.kind === "remove" || (v.kind === "pad" && !(v.mode === "new" && v.after === "signin"));
}

// The sentence for a step that could not keep, change or remove somebody
// (`keepSignedIn`, `setNewPin`, `removePerson`).
export function keepErrorText(r, name) {
  switch (r && r.error) {
    case "gone": return name + " is no longer on this device.";
    case "changed": return "Somebody else signed in on this device meanwhile. Please sign in again.";
    case "enrol": return "Couldn't keep your sign-in on this device. Please try again.";
    case "off": return "PIN login was turned off on this device.";
    case "forget": return "Couldn't take " + name + "'s sign-in off this device. Please try again.";
    default: return "Couldn't save that. Please try again.";
  }
}
