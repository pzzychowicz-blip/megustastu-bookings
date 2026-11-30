// src/lib/wa-send-outcome.js
//
// How a reply sent through the server ended, and what is said about it (v19.0.0).
// Pure, and it imports nothing: the sentences, the question each one answers and
// who says it. lib/wa-backend.js makes the request and marks its error, the hook
// (useWhatsApp.js) joins the two, the reply box (ReplyComposer.jsx) shows it.
//
// **A send has three endings, not two.** It went; it did not; or nobody knows,
// because WhatsApp did not answer in time or the connection broke after the
// request left. Read as a failure, the third one is how a customer gets the same
// message twice, so it has sentences of its own, which say where to look before
// sending again (Patryk, 2026-11-30):
//
//   went           nothing to say, unless `stored: false`: the customer has it and
//                  this thread does not (api/_lib/outbound-core.js, `storeSent`)
//   did not go     "Couldn’t send: …", with the reason
//   may have gone  `unanswered` (WhatsApp did not answer the server, or the server
//                  gave no reason) and `dropped` (this device lost the server)

export const SENT_NOT_STORED = "Sent to the customer, but it could not be saved in this thread. Don’t send it again.";
export const SEND_UNANSWERED = "WhatsApp didn’t answer, so the message may have reached the customer. Check on the restaurant phone before sending it again.";
export const SEND_DROPPED = "The connection dropped, so the message may have reached the customer. If it did, it appears in this chat when the connection is back.";

// sendError(status, data) → the error for an answer that is not a yes.
//
// **A 5xx with no reason of its own is "may have gone".** Every refusal our two
// endpoints make carries a sentence, so a bare one is Vercel's: a function that
// crashed or ran out of time, which says nothing about whether the message had
// left. Vercel's own body is text, or an `error` that is not a sentence.
export function sendError(status, data) {
  const why = data && typeof data.error === "string" ? data.error : "";
  const e = new Error(why || "HTTP " + status);
  if ((data && data.unanswered === true) || (status >= 500 && !why)) e.unanswered = true;
  return e;
}

// sendFailText(e) → the sentence for a send that was not answered with a yes.
// The server's reason arrives as "send failed: <Meta's words>", and the sentence
// already says that half.
export function sendFailText(e) {
  if (e && e.unanswered) return SEND_UNANSWERED;
  if (e && e.dropped) return SEND_DROPPED;
  const why = String((e && e.message) || "").replace(/^send failed:\s*/i, "").replace(/[\s.]+$/, "");
  return "Couldn’t send: " + (why || "unknown error") + ".";
}

// finishSend(sending, tell) → a promise of whether the message went, which never
// rejects: `true` is also a message the thread could not keep, because the
// customer has that one and offering it again would send it twice. `tell(text,
// failed)` is called at most once, with what there is to say.
export function finishSend(sending, tell) {
  return sending.then(
    function (r) {
      if (r && r.stored === false) tell(SENT_NOT_STORED, false);
      return true;
    },
    function (e) {
      console.warn("[wa] send:", e && e.message);
      tell(sendFailText(e), true);
      return false;
    },
  );
}

// sayOrStrip(say, strip) → the `tell` above. `say(text, failed)` is the reply
// box's: it shows the sentence and answers whether that chat is on screen. Where
// it is not (another chat by now, or the inbox closed), the notification strip
// says it, so an answer that comes late is never lost (Patryk).
export function sayOrStrip(say, strip) {
  return function (text, failed) {
    if (!(say && say(text, failed))) strip(text);
  };
}
