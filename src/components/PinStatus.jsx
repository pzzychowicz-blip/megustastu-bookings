// src/components/PinStatus.jsx
//
// v19.0.0 follow-up — the line under a PIN screen's words that says what is going
// on: what to do, "Checking…", a wrong PIN, a pause counting down, offline. One
// place for all of them, on the lock screen and in the approval dialog. Each had
// one of its own, and arrived by pushing down what was under it: a wrong PIN
// moved the whole pad while the PIN was being typed again (measured: 23px on the
// lock screen, 47 in the approval on a phone, where a 4821 typed at once came in
// as 4-8-2-4), and going offline moved the names.
//
// ── It never moves what is under it ──────────────────────────────────────────
// At least TWO LINES tall, whatever it says, so one sentence takes another's
// place. A third line would move the pad, so what is said while somebody types
// is written to fit two at a phone's width.
//
// ── What shows ───────────────────────────────────────────────────────────────
// A line with a `tone` (a pause, offline) is a state in which the pad takes
// nothing, so it outranks an older refusal; a refusal outranks the plain line.
//
// ── What is heard ────────────────────────────────────────────────────────────
// Two live regions, mounted before they hold anything (one that arrives with its
// message announces nothing): `alert` for the refusal, `status` for the line.
// While the line COUNTS its region is off, or it would be read out every second;
// what started the pause is `heard` instead, once, and the caller takes it away
// with the first tick, because from then on the line says another time. Under a
// refusal the line stays in its region, hidden, so it is not read out again when
// the next digit clears the refusal.
import { T, FW, SP, IC } from "../lib/constants";
import { ALERT_TONES, BusyMark } from "./atoms";
import { AlertIcon, OfflineIcon } from "./Icons";

const LINE_HEIGHT = 1.4;
const BOX = { fontSize: T.lead, lineHeight: LINE_HEIGHT, minHeight: 2 * LINE_HEIGHT + "em", overflowWrap: "anywhere" };
const TONES = {
  danger: { ink: ALERT_TONES.danger.tone, icon: AlertIcon },
  offline: { ink: ALERT_TONES.offline.tone, icon: OfflineIcon },
};

// A sentence in its tone, with its mark on the first line.
function Toned({ tone, children }) {
  const t = TONES[tone];
  const Icon = t.icon;
  return (
    <span style={{ display: "flex", gap: SP.snug, color: t.ink, fontWeight: FW.medium }}>
      <span aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", height: LINE_HEIGHT + "em", flexShrink: 0 }}>
        {Icon ? <Icon size={IC.control} /> : null}
      </span>
      <span style={{ minWidth: 0 }}>{children}</span>
    </span>
  );
}

// `style` is the plain line's ink and weight, and the box's margin.
// `busy`: the line says what is being waited for.
export function PinStatus({ line, busy, tone, counting, refusal, heard, style }) {
  const shown = tone ? "" : refusal;
  return (
    <div style={Object.assign({}, BOX, style)}>
      <div role="alert">
        {shown ? <Toned tone="danger">{shown}</Toned> : heard ? <span className="mgt-sr-only">{heard}</span> : null}
      </div>
      <div role="status" aria-live={counting ? "off" : undefined} className={shown ? "mgt-sr-only" : undefined}>
        {tone ? <Toned tone={tone}>{line}</Toned> : <>{busy ? <BusyMark /> : null}{line}</>}
      </div>
    </div>
  );
}
