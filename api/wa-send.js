// api/wa-send.js
//
// WhatsApp backend — staff reply endpoint. The booking app's composer calls
// this instead of writing the outbound message client-side (the sandbox's
// 800ms mock in useWhatsApp.handleSendReply is the OFF-mode fallback).
//
//   POST { phoneKey, text }
//   Authorization: Bearer <Firebase ID token>   (auth.currentUser.getIdToken())
//
// Guards, in order:
//   401 — missing, expired or malformed staff token (verified against the SAME
//         Firebase project the database belongs to — DEV in the sandbox)
//   403 — the token is valid but the ACCOUNT may not use this endpoint: either
//         it is absent from WA_STAFF_EMAILS, or its address is on the list but
//         unverified. The two carry different messages; they need opposite
//         fixes. Re-authenticating fixes neither, which is why this is not 401.
//   503 — server misconfigured: no FIREBASE_SERVICE_ACCOUNT (no token can be
//         verified at all), or WA_STAFF_EMAILS is unset on a backend where it
//         is required (WA_SEND_MODE=live, or WA_DB_URL off the DEV database).
//         All three auth statuses come from ONE mapping, `staffAuthError`
//         in _lib/rtdb.js, shared by the five token-gated endpoints.
//   400 — missing phoneKey/text
//   404 — conversation does not exist (replies only go to existing threads)
//   410 — 24h service window expired: Cloud API would reject a free-form
//         message; only template messages are allowed then, and we opted out
//         of proactive templates (Q15). The composer is already disabled
//         client-side; this is the server-side enforcement of the same rule.
//   502 — WhatsApp refused it, or could not be reached: not sent
//   504 — `unanswered: true`: no answer (ten seconds, _lib/meta.js), so it may
//         have reached the customer (`sendFailed`, _lib/outbound-core.js)
//
// On success: sends via meta.sendText (mock → fake wamid + "delivered";
// live → Graph API + "sent", later advanced by webhook statuses[]), appends
// the outbound message (authorEmail from the verified token — the audit
// trail), updates the conversation snippet/lastMessageAt, and auto-unarchives
// (Q2: replying to an archived conversation un-archives it, unless it is
// "Not a customer"): `storeSent`, _lib/outbound-core.js. The window is NOT
// reset — only inbound customer messages reset it.
//   200 — { ok, stored, msgId, wamid, status }. **`stored: false` is a message
//         the customer HAS and this thread does not** (v19.0.0): the database
//         refused it after Meta took it. It was an uncaught throw, a 500, which
//         the composer reads as "not sent" and offers again.
//
// v18.12.0: a conversation the sandbox simulator created (`sim: true`) is sent
// as mock mode would, even on a live deployment (`simulated`, _lib/meta.js).

import { verifyStaffToken, staffAuthError, getConversation } from "./_lib/rtdb.js";
import { readJsonBody, bearerToken } from "./_lib/request.js";
import { sendText } from "./_lib/meta.js";
import { storeSent, sendFailed } from "./_lib/outbound-core.js";
import { capOutbound, isSimConversation } from "../src/lib/whatsapp.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "method not allowed" });
    return;
  }

  // ── Staff auth ──────────────────────────────────────────────────────────────
  const idToken = bearerToken(req);
  if (!idToken) { res.status(401).json({ error: "missing token" }); return; }
  let staff;
  try {
    staff = await verifyStaffToken(idToken);
  } catch (e) {
    const f = staffAuthError(e);
    res.status(f.status).json({ error: f.error });
    return;
  }

  const body = await readJsonBody(req);
  const phoneKey = body && body.phoneKey;
  // v18.0.0 phase 6 (CT-WA-06): capped BEFORE the send, so the message
  // transmitted and the message stored are the same string.
  const text = capOutbound(body && typeof body.text === "string" ? body.text.trim() : "");
  if (!phoneKey || !text) { res.status(400).json({ error: "phoneKey and text are required" }); return; }

  const conv = await getConversation(phoneKey);
  if (!conv) { res.status(404).json({ error: "conversation not found" }); return; }
  if (!conv.windowExpiresAt || conv.windowExpiresAt <= Date.now()) {
    res.status(410).json({ error: "24h window expired — wait for the customer to message again" });
    return;
  }

  // ── Send + persist ──────────────────────────────────────────────────────────
  let sent;
  try {
    // v18.12.0: a simulator conversation (`sim`) never reaches Meta, whatever
    // the send mode: its phone is made up and may be somebody's real number.
    sent = await sendText(conv.phone || phoneKey, text, { simulated: isSimConversation(conv) });
  } catch (e) {
    sendFailed("[wa-send]", e, res);
    return;
  }
  const ts = Date.now();
  const msgId = "m" + ts.toString(36) + Math.random().toString(36).slice(2, 6);
  const stored = await storeSent("[wa-send]", phoneKey, conv, {
    id: msgId,
    direction: "out",
    text,
    ts,
    status: sent.status,
    isAutoAck: false,
    channel: "whatsapp",
    providerMsgId: sent.wamid || null,
    authorEmail: staff.email || staff.uid,
  }, text);

  res.status(200).json({ ok: true, stored, msgId, wamid: sent.wamid || null, status: sent.status });
}
