// api/_lib/outbound-core.js
//
// WhatsApp backend — a send by STAFF (v19.0.0), one copy for the two endpoints
// that send: api/wa-send.js (a text) and api/wa-media.js's POST (a photo or a
// PDF). Where it goes (`openConversation`) and how it ends (`sendFailed`,
// `storeSent`). The automatic reply is inbound-core.js's, which has a rule of its
// own for each ending.

import { appendMessage, upsertConversation, getConversation, inTime, unreadable } from "./rtdb.js";
import { snippet, replyUnarchives } from "../../src/lib/whatsapp.js";

// openConversation(tag, phoneKey, res) → the conversation a send goes to, or null
// once the answer has been given:
//
//   404 — nobody has this chat: a reply never opens a thread
//   410 — its 24-hour window has shut, or never opened: WhatsApp takes no free
//         text then. The composer is already disabled; this is the same rule
//   503 — the database could not be read, or did not answer in time (`inTime`,
//         rtdb.js). **An answer, never a throw and never a wait**: nothing was
//         sent, and a crash or a function out of time leaves as Vercel's own bare
//         answer, which reads the same as one that died after the message had gone
export async function openConversation(tag, phoneKey, res) {
  let conv;
  try {
    conv = await inTime(getConversation(phoneKey));
  } catch (e) {
    unreadable(tag, "the conversation", e, res);
    return null;
  }
  if (!conv) { res.status(404).json({ error: "conversation not found" }); return null; }
  if (!conv.windowExpiresAt || conv.windowExpiresAt <= Date.now()) {
    res.status(410).json({ error: "24h window expired — wait for the customer to message again" });
    return null;
  }
  return conv;
}

// sendFailed(tag, e, res) — the answer for a send that threw (_lib/meta.js).
//
//   502 { error: "send failed: …" }       — the customer does not have it
//   504 { error, unanswered: true }        — **they may** (Patryk, 2026-11-30):
//         WhatsApp did not answer in time, or the connection broke after the
//         request left. Nothing is stored, because nobody knows. The client's
//         sentence for it (`SEND_UNANSWERED`, src/lib/wa-send-outcome.js) says to
//         look at the phone before sending it again.
export function sendFailed(tag, e, res) {
  console.error(tag + " provider send failed:", e.message);
  if (e.unanswered) res.status(504).json({ error: e.message, unanswered: true });
  else res.status(502).json({ error: "send failed: " + e.message });
}

// storeSent(tag, phoneKey, conv, msg, line) → is it in the thread?
//
// **The customer HAS it by now, whatever the database says next.** A failed
// write was a 500, which the composer reads as "not sent": it offered the same
// thing again, and the customer got it twice (v18.8.0 /code-review, for a file;
// a text was still written that way until v19.0.0). So a store that fails, or
// that the database does not confirm in time, is an answer, never a throw: the
// endpoint says 200 with `stored: false`, and the composer says it went and is
// not in the thread. A write given up on may still land; the sentence says not
// to send it again either way.
//
// The conversation's line is written second and alone: a message that is in the
// thread stays sent AND stored if only its line fails, and no line is written
// for a message the thread does not have. Replying un-archives the conversation
// unless it is "Not a customer" (`replyUnarchives`). The 24-hour window does not
// move: only a customer's own message moves it.
//
// `tag` is the endpoint's name in the log, "[wa-send]"; `line` what the list
// shows for it (a file's is not its text).
export async function storeSent(tag, phoneKey, conv, msg, line) {
  try {
    await inTime(appendMessage(phoneKey, msg));
  } catch (e) {
    console.error(tag + " sent, but not stored:", e && e.message);
    return false;
  }
  const patch = { lastMessageAt: msg.ts, lastMessageSnippet: snippet(line) };
  if (replyUnarchives(conv)) { patch.archived = false; patch.archivedAt = null; }
  try {
    await inTime(upsertConversation(phoneKey, patch));
  } catch (e) {
    console.error(tag + " stored, but the conversation line was not updated:", e && e.message);
  }
  return true;
}
