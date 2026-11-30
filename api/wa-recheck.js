// api/wa-recheck.js
//
// WhatsApp backend — MANUAL re-check of one conversation. The staff-initiated
// counterpart of the webhook's automatic per-message parse, for the case the
// design always knew would happen: the LLM read a message as "question"/"other"
// when the customer was in fact asking for a change, or the request only makes
// sense across several messages. The ⟳✓ button in the conversation header
// posts here.
//
//   POST { phoneKey }
//   Authorization: Bearer <Firebase ID token>     (staff auth, NOT Meta HMAC —
//                                                  same gate as api/wa-sim-*)
//   → { intent, updated }   updated = a draft/intent was actually set
//   → 503 / 504 / 502 { error } the model could not answer, so nobody read the
//                                thread and the draft is left as it was (v18.14.1)
//   → 503 { error }            the database could not be read (v19.0.0)
//
// Unlike api/wa-sim-*, this is NOT sandbox-only tooling — it is a real staff
// feature that ships with the module. It writes through the SAME applyParse the
// webhook uses, so a re-check produces exactly the draft, the intent banner and
// the draftUpdatedAt stamp an inbound message would have produced. In
// particular a previously "handled" intent banner re-surfaces, which is correct
// here: the staff explicitly asked whether anything is outstanding.
//
// It never appends a message and never sends anything to the customer — the
// thread is read-only input.

import { verifyStaffToken, staffAuthError, getConversation, readMessages, readOperatingHours, readOccasionTags, readTimeZone, inTime, unreadable } from "./_lib/rtdb.js";
import { readJsonBody, bearerToken } from "./_lib/request.js";
import { parseThread } from "./_lib/gemini.js";
import { applyParse } from "./_lib/inbound-core.js";
import { WA_RECHECK_HISTORY, normalizePhone, isPhoneKey, pendingDraftOf } from "../src/lib/whatsapp.js";

export default async function handler(req, res) {
  if (req.method !== "POST") { res.status(405).json({ error: "method not allowed" }); return; }

  // ── Staff auth ──────────────────────────────────────────────────────────────
  const idToken = bearerToken(req);
  if (!idToken) { res.status(401).json({ error: "missing token" }); return; }
  try {
    await verifyStaffToken(idToken);
  } catch (e) {
    const f = staffAuthError(e);
    res.status(f.status).json({ error: f.error });
    return;
  }

  const body = await readJsonBody(req);
  const raw = body && typeof body.phoneKey === "string" ? body.phoneKey.trim() : "";
  // Normalise, don't trust. This is the first endpoint to take a conversation
  // key straight from a request body, and that key is concatenated into RTDB
  // paths by getConversation / readMessages / applyParse. `/` is legal in an
  // RTDB path, so an unvalidated key would let a signed-in client read and
  // WRITE arbitrary sub-paths under conversations/. Every other caller of those
  // helpers passes a normalizePhone() result — so require the client sent one,
  // and reject anything that does not round-trip through it unchanged.
  // v18.0.0 phase 6 (CT-WA-04): the hand-written version of this test — non-empty,
  // not "+", and unchanged by normalisation — is now `isPhoneKey`, shared with
  // processInbound, which had only the first third of it. Same three conditions.
  const phoneKey = normalizePhone(raw);
  if (!isPhoneKey(raw)) { res.status(400).json({ error: "valid phoneKey required" }); return; }

  let read;
  try {
    // v19.0.0: asked for together, one wait on the database instead of three.
    // None of them needs another's answer, only the key, which is checked above.
    read = await inTime(Promise.all([
      getConversation(phoneKey), readMessages(phoneKey, WA_RECHECK_HISTORY),
      readOperatingHours(), readOccasionTags(), readTimeZone(),
    ]));
  } catch (e) {
    // Nothing is written on this path: the client takes its own "analyzing…" back
    // when this answer arrives, and a database that cannot be read takes no write.
    unreadable("[wa-recheck]", "the conversation", e, res);
    return;
  }

  try {
    const [conv, history, hours, occasions, timeZone] = read;
    if (!conv) { res.status(404).json({ error: "unknown conversation" }); return; }
    if (!history.length) { res.status(400).json({ error: "no messages to check" }); return; }

    // Same draft-awareness as the inbound path: a PENDING draft is context the
    // model merges into, an accepted/dismissed one is not.
    const existingDraft = pendingDraftOf(conv);
    // isAutoAck is dropped, not passed through: the one-time "Thanks for your
    // message! We'll get back to you shortly." is a bot line, and handing it to
    // the model as a STAFF turn — under a prompt that says to ignore whatever
    // staff has already answered — biases it toward "nothing outstanding" on
    // exactly the short threads this button exists to re-examine.
    const parse = await parseThread(
      history.filter((m) => !m.isAutoAck).map((m) => ({ direction: m.direction, text: m.text })),
      { hours, existingDraft, occasions, timeZone }
    );

    // Stamp with NOW, not the last message's ts: this check happened now, and
    // draftUpdatedAt is the intent-banner re-show gate (intentBannerVisible).
    // Stamping it in the past would leave a genuine finding hidden behind an
    // older "Mark as handled".
    await inTime(applyParse(phoneKey, parse, Date.now()));

    const intent = parse ? parse.intent || null : null;
    const updated = intent === "new_booking" || intent === "cancel" || intent === "modify";
    res.status(200).json({ intent, updated });
  } catch (e) {
    // applyParse already cleared `parsing` on any path that reached it. A model
    // failure throws before that, and the CLIENT's catch only runs if the tab
    // lived through the wait (two attempts, about 16s), so it is cleared here as
    // well (/code-review): a failed parse used to reach applyParse as a null.
    // Best effort: a database failure is what may have brought us here.
    try { await inTime(applyParse(phoneKey, null, Date.now())); } catch { /* the client's catch, or the staleness bound */ }
    res.status(e.status || 500).json({ error: e.message });
  }
}
