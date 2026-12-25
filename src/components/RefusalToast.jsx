// ── RefusalToast ─────────────────────────────────────────────────────────────
// v18.4.5: the refusal toast ("You don't have permission to …", ⇧D under
// Automatic dark mode, a drop on no table) in a layer of its own, ABOVE every
// modal and popup.
//
// It was one of StatusToasts' one-slot toasts, and that layer is inside the main
// view at z-index 60 while every `Overlay` is at 200. So a tap refused from
// INSIDE a modal — Accept, Open booking and Apply changes in the WhatsApp inbox
// since v18.3.5, anything in Settings — drew its answer under the dialog, and on
// a phone, where the dialog is a sheet over the whole view, the tap looked like
// it did nothing. A control that silently no-ops reads as broken, which is the
// reason `refused` raises a toast at all.
//
// Four properties, each load-bearing:
//  • ALWAYS mounted, and its own `role="status"` region. A live region must
//    already be in the DOM when its content changes (StatusToasts' note), and
//    this one sits at the app's root, outside the `inert` view, so it is
//    announced with a modal open.
//  • `position: fixed` at the root, z-index above the popups (300 / 301 — the
//    highest layer the app draws). Fixed, not absolute, because z-index only
//    competes inside a stacking context and the main view's wrapper is one.
//  • `pointerEvents: none`: it is drawn over a dialog's controls for some
//    seconds (`readingMs`) and must never take the tap meant for them.
//  • NO `backdrop-filter` — the pill is the opaque `ToastPill`, so this layer
//    adds nothing to the four-blur budget.
//
// `msg` is `{text, show, good, low, top, left, width} | null`. App keeps the box
// and the text in the message when it turns `show` off, so the pill fades out
// where it was, still saying what it said.
//
// v19.0.0 follow-up: `low` is "raised over a phone's sheet", and then the pill is
// at the bottom of the screen, above the sheet's buttons (Patryk), not at the box:
// the box is the view's, under the sheet, and the pill lay over the form's fields.
// It follows the sheet while it shows (`roomNow`, lib/sheet-room.js) and keeps its
// place while it fades, when the dialog it stood on has usually gone.
//
// v19.0.0 phase 10: a manager's approval is said here too (`good`, in the success
// tone) when it opened a form or a dialog, which is where a refusal shows
// (Patryk). It shows only while the approval holds under something (`approved`),
// so the save that spends it takes the pill away with it: at this z it would be
// drawn over the Undo that save brings. With nothing open, StatusToasts says it.
import { useState, useSyncExternalStore } from "react";
import { Toast, ToastPill } from "./atoms";
import { roomNow, subscribeRoom } from "../lib/sheet-room";
import { toastPlace } from "../lib/toast-box";

// Above PopupShell's scrim (300) and the popup cards (301).
const REFUSAL_Z = 400;

const NO_BOX = { top: 0, left: 0, width: 0 };

function Layer({ box, show, children }) {
  const room = useSyncExternalStore(subscribeRoom, roomNow, roomNow);
  const [kept, setKept] = useState(room);
  if (show && kept !== room) setKept(room);
  return (
    <div
      role="status"
      aria-live="polite"
      style={Object.assign({
        position: "fixed",
        zIndex: REFUSAL_Z, boxSizing: "border-box",
        display: "flex", justifyContent: "center",
        pointerEvents: "none",
      }, toastPlace(box, kept))}>
      {children}
    </div>
  );
}

export function RefusalToast({ msg, approved }) {
  const show = !!msg && msg.show && (!msg.good || approved);
  return (
    <Layer box={msg || NO_BOX} show={show}>
      <div style={{ width: "100%", maxWidth: 360, display: "grid", justifyItems: "center", textAlign: "center" }}>
        <Toast show={show} style={{ width: "fit-content", justifySelf: "center" }}>
          {msg ? <ToastPill tone={msg.good ? "var(--success-text)" : "var(--warn-text)"}>{msg.text}</ToastPill> : null}
        </Toast>
      </div>
    </Layer>
  );
}
