// api/_lib/outbound-core.js
//
// WhatsApp backend — what follows a message STAFF sent (v19.0.0), one copy for
// the two endpoints that send one: api/wa-send.js (a text) and api/wa-media.js's
// POST (a photo or a PDF). The automatic reply is inbound-core.js's, which has a
// rule of its own for each failure.

import { appendMessage, upsertConversation } from "./rtdb.js";
import { snippet, replyUnarchives } from "../../src/lib/whatsapp.js";

// storeSent(tag, phoneKey, conv, msg, line) → is it in the thread?
//
// **The customer HAS it by now, whatever the database says next.** A failed
// write was a 500, which the composer reads as "not sent": it offered the same
// thing again, and the customer got it twice (v18.8.0 /code-review, for a file;
// a text was still written that way until v19.0.0). So a store that fails is
// an answer, never a throw: the endpoint says 200 with `stored: false`, and the
// composer says it went and is not in the thread.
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
    await appendMessage(phoneKey, msg);
  } catch (e) {
    console.error(tag + " sent, but not stored:", e && e.message);
    return false;
  }
  const patch = { lastMessageAt: msg.ts, lastMessageSnippet: snippet(line) };
  if (replyUnarchives(conv)) { patch.archived = false; patch.archivedAt = null; }
  try {
    await upsertConversation(phoneKey, patch);
  } catch (e) {
    console.error(tag + " stored, but the conversation line was not updated:", e && e.message);
  }
  return true;
}
