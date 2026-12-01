// src/lib/approval-copy.js
//
// v19.0.0 phase 10 — what the approval dialog says (ApprovalModal.jsx). Pure, and
// a file of its own for the startup bundle: `approval.js` is in the entry (the
// write paths call it), while these sentences are read only by the lazy dialog.

import { wrongPinText, waitText } from "./pin.js";

// `what` is the rights the person lacks, in words ("delete bookings"); `me` the
// person signed in, `name` the approver picked, or "" while nobody is: the names
// then say what to do in their status line, where a lost connection takes its place.
export const APPROVAL_TITLE = "Approval needed";
export function approvalLine(me, what, name) {
  return me + " can't " + what + "." + (name ? " " + name + "'s PIN approves it this once." : "");
}
export const APPROVAL_NAMES = "To approve it this once, tap your name and type your PIN.";

// The sentence for an approval that did not happen. `r` is `approveAs`' answer.
export const APPROVAL_OFFLINE = "No connection. Approvals need one.";
export function approvalErrorText(r, name) {
  switch (r && r.error) {
    case "wrong": return wrongPinText(r.result);
    case "paused": return "Paused for " + waitText(r.left) + " after too many wrong tries.";
    case "noPin": return "No PIN is set for " + name + " on this device.";
    case "offline":
    case "network": return APPROVAL_OFFLINE;
    case "signedOut": return "This device no longer holds " + name + "'s sign-in. " + name + " signs in on the lock screen first.";
    case "gone": return name + " is no longer on this device.";
    default: return "Couldn't approve that. Please try again.";
  }
}
