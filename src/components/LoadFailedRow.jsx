// src/components/LoadFailedRow.jsx
// v19.1.0 (Patryk): the "Couldn't load bookings" section's one row. Its Reload used
// to restart the page with nothing on screen to say so. It now asks the server
// again IN PLACE (`onRetry`, usePersistence's retryLoad), the button turning into
// "Reloading bookings…" with a pulsing mark, and only when nothing came back does
// it offer the restart, which says "Restarting…" until the page goes.
//
// A read the server REFUSED is never asked again in place (/code-review): the refusal
// cancels every listener at once, since root `.read` is one rule, and `retryLoad`
// brings back the bookings and the table blocks alone. The hours, the tables and the
// roles would stay on the app's defaults under bookings that look right, and the next
// save would seat by them. The restart attaches them all.
//
// Props:
//   readError    — {path, code} | null, the listener the server refused
//   hasConnected — has this device reached the server at all since it opened
//   retry        — useAskAgain's state: null | "asking" | "failed"
//   onRetry      — ask again
import { useState } from "react";
import { BTN, FW, SP, T } from "../lib/constants";
import { afterFrame } from "../lib/after-frame";
import { mkBtn, BusyMark } from "./atoms";

function reason(readError, hasConnected) {
  return readError
    ? "The server refused the read (" + readError.code + " on /" + readError.path + ")."
    : hasConnected
      ? "Connected, but no data has arrived."
      : "Can’t reach the server — no connection has been established.";
}

const BUTTON = { fontSize: T.body, padding: "4px 12px", minHeight: 32 };

export function LoadFailedRow({ readError, hasConnected, retry, onRetry }) {
  const [restarting, setRestarting] = useState(false);
  const asking = retry === "asking";
  const refused = !!readError;
  function restart() {
    if (restarting) return;
    setRestarting(true);
    // A frame first, so "Restarting…" is painted before the page goes.
    afterFrame(function () { window.location.reload(); }, 0);
  }
  return (
    <>
      <span style={{ flex: "1 1 200px", minWidth: 0, fontWeight: FW.medium, color: "var(--text-primary)" }}>
        {(retry === "failed" ? "Tried again, still nothing. " : "") + reason(readError, hasConnected)}
      </span>
      <span style={{ display: "flex", flexWrap: "wrap", gap: SP.base }}>
        {refused ? null : (
          <button
            type="button"
            onClick={onRetry}
            aria-disabled={asking || undefined}
            title={asking ? "Asking the server for the bookings" : "Ask the server for the bookings again"}
            className="mgt-hover-scale mgt-press"
            style={mkBtn({ ...BUTTON, background: BTN.today })}>
            {asking ? <><BusyMark />Reloading bookings…</> : retry === "failed" ? "Try again" : "Reload"}
          </button>
        )}
        {refused || retry === "failed" ? (
          <button
            type="button"
            onClick={restart}
            aria-disabled={restarting || undefined}
            title="Close the app and open it again from the start"
            className="mgt-hover-scale mgt-press"
            style={mkBtn({ ...BUTTON, background: refused ? BTN.today : BTN.quiet })}>
            {restarting ? <><BusyMark />Restarting…</> : "Reload app"}
          </button>
        ) : null}
      </span>
    </>
  );
}
