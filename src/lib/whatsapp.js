// src/lib/whatsapp.js
//
// WhatsApp Inbox — pure helpers (no React, no DOM). Ported from the
// pre-refactor preview (`restaurant_booking_v_unknown_preview 6.jsx`) into the
// current architecture as a sibling to booking-logic.js / reminders.js.
//
// These are the channel-agnostic primitives the WA module shares: phone
// normalisation, customer matching across the bookings list, relative/clock
// time formatting, and the 24-hour service-window calculation. The real LLM
// intent classification and Meta Cloud API plumbing live in the (deferred)
// Phase 1b backend; here we only carry what the UI + local simulator need.

// ≥ this viewport width → two-pane inbox; below → stacked (list ⇄ conversation).
export const INBOX_TWO_PANE_BREAKPOINT = 900;

// < this viewport HEIGHT → compact mode: the draft card collapses to a one-line
// bar and the composer's template chips hide behind a "Templates" button, so the
// message thread stays readable on short screens (tablet). At ≥ this height the
// full laptop layout renders unchanged. (90dvh of <820px ≈ <740px usable.)
export const INBOX_COMPACT_HEIGHT = 820;

// The WhatsApp service-conversation window: 24h from the last INBOUND message.
export const WA_WINDOW_MS = 24 * 60 * 60 * 1000;

// Inbound-text safety caps, shared client/server so every path agrees.
// A legitimate booking message is <300 chars — these only bite hostile or
// garbage input (signature-valid traffic CAN be hostile: any customer).
//   WA_MAX_TEXT_LEN   — chars STORED per message (RTDB bloat guard)
//   WA_PARSE_TEXT_LEN — chars sent to the LLM prompt (token/quota guard)
export const WA_MAX_TEXT_LEN = 4000;
export const WA_PARSE_TEXT_LEN = 1000;

// v18.15.0: at most this many AUTOMATIC drafts an hour for one number. Every
// customer message buys one Gemini call, and nothing else bounds how many one
// number can buy. A message over the limit is stored and shown as any other,
// with no draft, and Re-check (a staff press) still parses it. Counted from the
// stored messages (`parseThrottled`), so it needs no field of its own.
export const WA_PARSES_PER_HOUR = 20;
export const WA_PARSE_WINDOW_MS = 60 * 60 * 1000;

// How many of `messages` (an array, or RTDB's keyed object) the CUSTOMER sent
// in the hour up to `nowMs`. Every inbound message counts, parsed or not, so a
// number that keeps sending stays over the limit until it stops for a while:
// counting only the parsed ones would let one through every few minutes,
// forever. A message with no numeric `ts` is not counted.
export function recentInbound(messages, nowMs) {
  const since = nowMs - WA_PARSE_WINDOW_MS;
  const list = Array.isArray(messages) ? messages : (messages && typeof messages === "object" ? Object.values(messages) : []);
  let n = 0;
  for (const m of list) {
    if (m && m.direction === "in" && typeof m.ts === "number" && m.ts > since) n++;
  }
  return n;
}

// Is the NEXT message from this number over the limit? Asked before the new
// message is stored, so 20 earlier ones in the hour mean the 21st is not parsed,
// and no rolling hour ever holds more than 20 automatic parses.
export function parseThrottled(messages, nowMs) {
  return recentInbound(messages, nowMs) >= WA_PARSES_PER_HOUR;
}
// Chars kept in `lastMessageSnippet` — the conversation-LIST payload, which every
// connected device downloads on every write. The inbound path always sliced to
// this; the outbound one wrote the whole message (CT-WA-06).
export const WA_SNIPPET_LEN = 200;

// capOutbound(text) — the cap the two OUTBOUND paths never had (v18.0.0 phase 6,
// CT-WA-06). `WA_MAX_TEXT_LEN` guarded both inbound paths and neither outbound
// one: `api/wa-send.js` took `body.text` and the client's mock send took the
// composer's value, both uncapped, and the outbound `lastMessageSnippet` was
// written whole where the inbound one was already sliced.
//
// It is applied BEFORE the provider call, never after, so what is transmitted
// and what is stored are the same string. Cloud API refuses a body over 4096, so
// LIVE mode used to fail cleanly at the provider and MOCK mode — the shipping
// default — stored all of it; capping first makes the two agree instead of
// making one of them the accident that saves the other.
export function capOutbound(text) {
  return String(text == null ? "" : text).slice(0, WA_MAX_TEXT_LEN);
}
export function snippet(text) {
  return String(text == null ? "" : text).slice(0, WA_SNIPPET_LEN);
}

// replyUnarchives(conv) — does a reply from the restaurant bring this
// conversation back out of Archived? Yes (Q2), unless it is "Not a customer"
// (`muted`, v18.9.0): a supplier answered from MGT stays where the mute put it.
// One rule for every place a reply is written — a send from MGT (`storeSent`,
// api/_lib/outbound-core.js, for api/wa-send.js and api/wa-media.js), the
// client's mock send (useWhatsApp.js) and the phone's echo (`echoConvPatch`,
// wa-coexist.js). Only the echo knew about the mute
// until the /code-review, so a reply typed in MGT un-archived a muted thread
// and left it in Inbox, still muted, with no "Customer again" anywhere.
export function replyUnarchives(conv) {
  return !!(conv && conv.archived && !conv.muted);
}

// conversationDeletePatch(keys) — the ONE write that deletes conversations
// (v18.8.0 /code-review): each key's conversation row AND its messages, as a
// multi-path update at the database root, so neither half can outlive the
// other. The inbox's Delete and bulk delete were two writes, and messages left
// without their row are out of everyone's reach: the inbox lists conversations,
// and so does the nightly prune (api/wa-prune.js). Per key, never a whole node,
// since the rules grant `$phoneKey` and refuse a wipe. A key that cannot be one
// path segment is skipped: `update()` throws on . # $ [ ] and reads "/" as a
// deeper path.
function pathSegment(k) {
  return typeof k === "string" && !!k && !/[.#$[\]/]/.test(k);
}
export function conversationDeletePatch(keys) {
  const patch = {};
  (keys || []).forEach(function (k) {
    if (!pathSegment(k)) return;
    patch["conversations/" + k] = null;
    patch["messages/" + k] = null;
  });
  return patch;
}

// contactDeletePatch(keys) — v18.9.0: the MGT copy of the phone's contact for
// each number (`waContacts/<key>`). Delete customer asks it, because the name
// a customer is saved under is their data too (Patryk, 2026-10-15); the inbox's
// Delete and the simulator's reset do not, since deleting a chat is not
// deleting the contact on the phone, and the contact sync Meta allows after
// onboarding runs once, so a copy deleted by mistake does not come back until
// the phone edits that contact.
//
// Its OWN write, never merged into conversationDeletePatch's (/code-review): a
// multi-path update is atomic, so one path the rules refuse refuses them all,
// and between this version's deploy and its rules reaching a database (app
// first, rules second) `waContacts` has no grant there. Merged, Delete
// customer erased no conversation and no message in that window, silently.
export function contactDeletePatch(keys) {
  const patch = {};
  (keys || []).forEach(function (k) {
    if (pathSegment(k)) patch["waContacts/" + k] = null;
  });
  return patch;
}

// ── Media on a message (v18.8.0) ──────────────────────────────────────────
// A photo, a voice note or a document is stored as METADATA beside the
// message's text, never as bytes: `media: { kind, mediaId, mime, filename?,
// voice? }`. Meta holds the file (7 days received, 30 days sent) and
// /api/wa-media fetches it on demand, reading the id from the STORED message,
// never from a request. `text` keeps the caption, or a readable fallback
// (`mediaLabel`), so a device on an older build still shows something.
//
// Messages are read without a whitelist and written whole by the server, and
// the client only ever update()s a message's status, so an older build never
// deletes this key: no SCHEMA raise (src/lib/schema.js says when one is owed).
export const WA_MEDIA_KINDS = ["image", "audio", "document"];
// The line every other kind gets: a video, a sticker, a location, a contact
// card. Decided 2026-10-14: those stay on the phone.
export const WA_OPEN_ON_PHONE = "open WhatsApp on the phone to see it";
// v18.9.0: a message the WhatsApp Business app shows and the Cloud API cannot
// carry, which Meta delivers under coexistence as `unsupported` with error
// 131060 (a poll, a view-once photo, …). Its own line, because "open WhatsApp
// on the phone" would read as an ordinary photo or sticker.
export const WA_UNSUPPORTED_CODE = 131060;
export const WA_UNSUPPORTED_LINE = "Couldn't show this message here — check the WhatsApp Business app";
// Meta's media ids are digits; the simulator's are "MOCK.<kind>.<id>". The id
// goes into a Graph API path, so anything else is not an id, and it must START
// with a letter or digit, or ".." would be a path segment that climbs.
const MEDIA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
// "type/subtype", optionally with parameters ("audio/ogg; codecs=opus").
const MIME_RE = /^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*(\s*;.*)?$/i;
export const WA_FILENAME_LEN = 200;

// sanitizeMedia(raw) — the stored shape, or null when it is not one. Optional
// keys are OMITTED rather than undefined: RTDB refuses an undefined property
// (the root CLAUDE.md row), on both the Admin SDK and the client.
export function sanitizeMedia(raw) {
  if (!raw || typeof raw !== "object") return null;
  if (!WA_MEDIA_KINDS.includes(raw.kind)) return null;
  if (typeof raw.mediaId !== "string" || !MEDIA_ID_RE.test(raw.mediaId)) return null;
  const out = { kind: raw.kind, mediaId: raw.mediaId };
  if (typeof raw.mime === "string" && raw.mime.length <= 100 && MIME_RE.test(raw.mime)) out.mime = raw.mime;
  // A file name is a customer's text and ends up in a response header (the
  // download's Content-Disposition), so control characters go before it is kept.
  const name = raw.kind === "document" && typeof raw.filename === "string"
    ? Array.from(raw.filename).filter((ch) => ch.charCodeAt(0) > 31 && ch !== "\u007f").join("").trim().slice(0, WA_FILENAME_LEN)
    : "";
  if (name) out.filename = name;
  if (raw.kind === "audio" && raw.voice === true) out.voice = true;
  if (Number.isFinite(raw.size) && raw.size > 0) out.size = Math.round(raw.size);
  return out;
}

// What a media message is called when there is no picture to show: the
// fallback text, the snippet's lead, and the bubble's line once it expired.
export function mediaLabel(media) {
  if (!media) return "";
  if (media.kind === "image") return "Photo";
  if (media.kind === "audio") return media.voice ? "Voice message" : "Audio";
  if (media.kind === "document") return media.filename ? "Document: " + media.filename : "Document";
  return "";
}
// The conversation list's line for a media message: the label, then the
// caption when there is one.
export function mediaSnippet(media, caption) {
  const label = mediaLabel(media);
  const c = String(caption == null ? "" : caption).trim();
  return c ? label + " · " + c : label;
}

// A file's size as a person reads it: "820 KB", "2.4 MB". Bytes under a KB
// read "1 KB"; an unknown size reads "". Through `countLabel`, so the number
// and its unit never break apart.
export function fileSizeLabel(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024 * 1024) return countLabel(Math.max(1, Math.round(n / 1024)), "KB");
  return countLabel(Math.round(n / (1024 * 1024) * 10) / 10, "MB");
}

// ── Sending a photo or a PDF (v18.8.0) ─────────────────────────────────────
// What staff may send, by its type, and the kind each becomes. The composer
// sends every photo as a JPEG it has shrunk (so its location data is gone too);
// the server also takes a PNG, and nothing else.
export const WA_SEND_TYPES = { "image/jpeg": "image", "image/png": "image", "application/pdf": "document" };
export function sendKindOf(mime) {
  const base = String(mime || "").split(";")[0].trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(WA_SEND_TYPES, base) ? WA_SEND_TYPES[base] : null;
}
// Vercel refuses a request body over 4.5 MB before the function runs, so the
// file is held under it with room to spare. In binary units, as `fileSizeLabel`
// prints it: "4.2 MB".
export const WA_SEND_MAX_BYTES = Math.floor(4.2 * 1024 * 1024);
// Meta's limit on a photo's or a document's caption.
export const WA_CAPTION_MAX = 1024;

// How a media message's file can still be fetched: Meta keeps a RECEIVED file
// 7 days and one the business SENT 30 (the go-live plan's § A4). Computed from
// the message's own `ts`, so an expired bubble says so without a request.
export const WA_MEDIA_KEEP_IN_MS = 7 * 24 * 60 * 60 * 1000;
export const WA_MEDIA_KEEP_OUT_MS = 30 * 24 * 60 * 60 * 1000;
export function mediaExpired(msg, now) {
  if (!msg || !msg.media) return false;
  const keep = msg.direction === "out" ? WA_MEDIA_KEEP_OUT_MS : WA_MEDIA_KEEP_IN_MS;
  return !(Number(msg.ts) > 0) || (now == null ? Date.now() : now) - msg.ts > keep;
}

// How long the big "✓ Booking confirmed" banner stays before it dismisses
// itself (ConversationView's timer). The ✕ still dismisses it immediately, and
// a new inbound message clears acceptedBadgeDismissedAt so it re-surfaces —
// this only stops it sitting there forever once staff has seen it.
export const WA_ACCEPTED_BANNER_MS = 10000;

// Manual re-check (the ⟳✓ button): how many of the conversation's most recent
// messages — BOTH directions — are sent to the LLM. Both-directions matters:
// the whole point of the manual check is catching a request that the
// per-message automatic parse missed because it was spread over several
// messages or made after a staff reply, and a staff reply is often what the
// customer's "yes, that one" refers to.
export const WA_RECHECK_HISTORY = 12;

// How long a `parsing` flag is believed before the UI treats it as abandoned.
// The flag is set before an LLM round-trip and cleared when it lands — but if
// the tab is closed or navigated mid-request, nothing ever clears it and the
// conversation shows "Reading the message…" to every device, forever, with no
// UI to fix it. Well above the 16s of Gemini's two attempts (v18.14.1, askGemini),
// so a slow-but-live parse is never mistaken for a dead one.
export const WA_PARSING_STALE_MS = 90000;

// conversationMenuIds(conv, can) — what the ⋯ in a conversation's header holds, in
// order (v18.14.0, Patryk). Re-check wherever there is something to ask, an
// archived thread included, which is often why it was opened. Not a customer until
// it has been said: Restore reads "Customer again" after that. Delete only from
// Archived, so a live conversation is two deliberate steps from gone.
// v18.16.0 (Patryk): Archive and Restore are rows of it too, first, so the header
// holds the ⋯ and nothing else. Exactly one of the two, by the thread's state, and
// always: a conversation can be archived or restored whatever else it can do.
// Delete stays last, the row furthest from the one under the thumb.
export function conversationMenuIds(conv, can) {
  const ids = [conv.archived ? "restore" : "archive"];
  if (can.recheck) ids.push("recheck");
  if (can.mute && !conv.muted) ids.push("mute");
  if (conv.archived) ids.push("delete");
  return ids;
}

// isParsing(conv) — THE test for "an LLM round-trip is genuinely in progress".
// Use this rather than reading `conv.parsing` directly, so the staleness bound
// applies everywhere the indicator is shown. A conversation written before
// `parsingAt` existed has no timestamp; those are trusted, since the pre-
// existing inbound path always cleared the flag on both success and failure.
export function isParsing(conv) {
  if (!conv || !conv.parsing) return false;
  if (!conv.parsingAt) return true;
  return Date.now() - conv.parsingAt < WA_PARSING_STALE_MS;
}

// Default quick-reply templates (EN/ES). Staff-editable via the TemplatesEditor;
// persisted to Firebase `templates/` in this sandbox (was localStorage in the
// preview). Seeded once on first load when the node is empty.
export const DEFAULT_TEMPLATES = [
  { id: "t1", key: "confirm", labelEn: "Confirm", labelEs: "Confirmar", textEn: "Your booking is confirmed — see you soon!", textEs: "Su reserva está confirmada — ¡le esperamos!" },
  { id: "t2", key: "ask_size", labelEn: "Ask size", labelEs: "Pedir número", textEn: "How many people will you be?", textEs: "¿Para cuántas personas?" },
  { id: "t3", key: "ask_time", labelEn: "Ask time", labelEs: "Pedir hora", textEn: "What time would you like to come?", textEs: "¿A qué hora le gustaría venir?" },
  { id: "t4", key: "full", labelEn: "Fully booked", labelEs: "Completo", textEn: "Sorry, we're fully booked then. Could another time work?", textEs: "Lo siento, estamos completos. ¿Le sirve otra hora?" },
  { id: "t5", key: "large_group", labelEn: "Large group", labelEs: "Grupo grande", textEn: "For groups of 10+, please call us to arrange the booking.", textEs: "Para grupos de 10+, llámenos por favor para coordinar." },
];

// The auto-acknowledgment text sent on a customer's first-ever inbound message,
// matched to the detected language. (In Phase 1b this gating is server-side.)
export const AUTO_ACK_TEXT = {
  en: "Thanks for your message! We'll get back to you shortly.",
  es: "¡Gracias por su mensaje! Le contestaremos en breve.",
};

// v18.12.0: the auto-reply's switch, `settings/whatsapp.autoReply` (Settings →
// WhatsApp). Default ON, by the default-on idiom: only an explicit `false`
// turns it off, so an absent node or key reads as on and a deployment that
// never opened the setting behaves as before. One question, asked by the
// settings hook and by the webhook (`readWaAutoReply`, api/_lib/rtdb.js).
export function waAutoReplyOn(settings) {
  return !(settings && typeof settings === "object" && settings.autoReply === false);
}

// v18.12.0: is this conversation the sandbox simulator's? Its phone is made up,
// so nothing sent to it may reach Meta, whatever WA_SEND_MODE says (`simulated`,
// api/_lib/meta.js). ONE mark, `sim`, written only where the simulator CREATES
// a conversation, server or client mode. Not `_waSim` (/code-review): the
// client-mode simulator wrote that on every inbound it simulated, an existing
// real chat included, so reading it turned a real customer's thread into one
// whose replies were stored as delivered and never sent.
export function isSimConversation(conv) {
  return !!(conv && conv.sim === true);
}

// simMarkPatch(existing, sim) — the `sim` field a write to a conversation
// carries (v18.12.0 /code-review), asked by every writer that creates or
// touches one from a webhook or the simulator: `processInbound`, and the
// phone-echo and history patches (`echoConvPatch`, `historyConvPatch`,
// lib/wa-coexist.js). It is decided INSIDE the write, so no conversation the
// simulator creates is ever stored without it (a stamp written afterwards
// could fail and leave it unmarked for good). `sim` is true when the
// simulator is the writer. Two answers, else nothing:
//   · the simulator creates a conversation → `{ sim: true }`;
//   · a REAL webhook touches one marked `sim` → `{ sim: null }`, which deletes
//     the mark: somebody really is writing from that number (a chat simulated
//     from a real phone, which that person then writes to), so replies to it
//     must reach them again.
export function simMarkPatch(existing, sim) {
  if (!existing) return sim === true ? { sim: true } : {};
  if (existing.sim === true && sim !== true) return { sim: null };
  return {};
}

// ── v18.8.0 phase 8: "Suggest these" ────────────────────────────────────────
// The reply the draft card offers when a request does not fit (or lands on the
// kitchen's busiest quarter): written in code, put into the reply box and
// NEVER sent, so staff read and send it themselves. Spanish takes the formal
// register of the templates and the auto-reply above ("le", "su"). A language
// the app has no text for gets English; no language at all gets Spanish, as
// the template chips do.
//   reason   "full" (no table) · "kitchen" (a table, but the kitchen is at its
//            limit) · "hours" (outside opening hours)
//   alts     the times on the card's chips, in clock order
//   waitlist offer the waitlist too (only meaningful with "full"), or, as
//            "added", say the customer is on it already
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const DAYS_ES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MONTHS_ES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// "Friday 16 October" / "viernes 16 de octubre". A date that is not ISO is
// returned as it came: the reply is a suggestion, and staff will see it.
export function spokenDay(iso, lang) {
  const m = typeof iso === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso) : null;
  if (!m) return String(iso || "");
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const day = dt.getUTCDate();
  return lang === "es"
    ? DAYS_ES[dt.getUTCDay()] + " " + day + " de " + MONTHS_ES[dt.getUTCMonth()]
    : DAYS_EN[dt.getUTCDay()] + " " + day + " " + MONTHS_EN[dt.getUTCMonth()];
}

function joinOr(items, lang) {
  if (items.length <= 1) return items.join("");
  return items.slice(0, -1).join(", ") + (lang === "es" ? " o " : " or ") + items[items.length - 1];
}

export function availabilityReply(lang, o) {
  const es = (lang || "es") === "es";
  const alts = (o && o.alts) || [];
  const day = spokenDay(o.date, es ? "es" : "en");
  const size = Number(o.size);
  if (es) {
    const las = alts.map(function (t) { return "las " + t; });
    if (o.reason === "kitchen") {
      return "A las " + o.time + " del " + day + " tenemos la cocina muy llena. ¿Le iría bien "
        + joinOr(alts.map(function (t) { return "a las " + t; }), "es") + "?";
    }
    if (o.reason === "hours") {
      return "Lo sentimos, no aceptamos reservas a las " + o.time + "."
        + (alts.length ? " El " + day + " podemos ofrecerle " + joinOr(las, "es") + "." : "");
    }
    let s = "Lo sentimos, no tenemos mesa para " + size + " a las " + o.time + " del " + day + ".";
    if (alts.length) s += " Podemos ofrecerle " + joinOr(las, "es") + ".";
    if (o.waitlist === "added") s += " Le hemos apuntado en la lista de espera y le avisaremos si se libera una mesa.";
    else if (o.waitlist) s += (alts.length ? " Si lo prefiere," : " Si lo desea,") + " le apuntamos en la lista de espera y le avisamos si se libera una mesa.";
    return s;
  }
  if (o.reason === "kitchen") {
    return "At " + o.time + " on " + day + " our kitchen is at its busiest. Would " + joinOr(alts, "en") + " suit you instead?";
  }
  if (o.reason === "hours") {
    return "Sorry, we don't take bookings at " + o.time + "."
      + (alts.length ? " On " + day + " we could offer " + joinOr(alts, "en") + "." : "");
  }
  let s = "Sorry, we have no table for " + size + " at " + o.time + " on " + day + ".";
  if (alts.length) s += " We could offer " + joinOr(alts, "en") + ".";
  if (o.waitlist === "added") s += " We've put you on our waitlist and will let you know if a table frees up.";
  else if (o.waitlist) s += (alts.length ? " Or we can" : " We can") + " put you on our waitlist and let you know if a table frees up.";
  return s;
}

// ── v18.16.0: a moved booking's new time, drafted for its guest ──────────────
// When staff move the time of a booking that came through WhatsApp (a drag on
// the Timeline, or the form), the guest has to be told, and until now that was
// somebody remembering to open the chat. The reply is written here and put in
// that chat's reply box: a DRAFT on this device (lib/wa-reply-drafts.js), read
// and sent by a person, never sent by the app and never stored in the database.
// The same register and the same language rule as `availabilityReply` above.
export function movedReply(lang, o) {
  const es = (lang || "es") === "es";
  const day = spokenDay(o.date, es ? "es" : "en");
  return es
    ? "Hemos cambiado su reserva: ahora es el " + day + " a las " + o.time + ". Si no le va bien, díganoslo, por favor."
    : "We've moved your booking: it is now on " + day + " at " + o.time + ". If that doesn't suit you, please let us know.";
}

// Did this write change WHEN the guest should come? → null | {date, time, from}.
// Only for a booking that is still to happen (confirmed or pending): a seated
// party's time is being corrected, not moved, and a finished booking's is a
// record. `before` and `after` are the booking as it stood and as it was written.
// `from` is the slot it left, `{date, time}`, which `movedReplyPlan` needs to
// tell a move from a move taken back.
//
// The time compared is the one the GUEST was given: `scheduledTime`, where the
// booking has one. A seated party's `time` is when it sat down, so walking a
// booking back from seated puts its booked start back in `time`, and comparing
// `time` alone would tell that guest their booking had moved to the time it
// always had (tests/save-path.test.js's un-seat cases found it).
function givenTime(b) { return isUsableTime(b.scheduledTime) ? b.scheduledTime : b.time; }
export function movedSlot(before, after) {
  if (!before || !after) return null;
  if (after.status !== "confirmed" && after.status !== "pending") return null;
  if (before.date === after.date && givenTime(before) === after.time) return null;
  return { date: after.date, time: after.time, from: { date: before.date, time: givenTime(before) } };
}
function sameSlot(a, b) { return !!a && !!b && a.date === b.date && a.time === b.time; }

// What to do about it → null | "closed" | {phoneKey, withdraw, rearchive?} |
// {phoneKey, text, to, from, prev, bringBack?, broughtBack?}. The hook (`draftMovedReply`) holds the refs
// and the store; the answers are here.
//   null      nothing to draft: the module is off (asked FIRST, so an off module
//             does nothing at all), no conversation is linked to this booking,
//             the guest is muted, the booking no longer says this time (an Undo
//             landed before the write did), or the reply box already holds text
//             that is somebody's own
//   "closed"  the 24-hour window is not open (`windowOpen`: it has expired, or
//             the guest never opened one), so a free-text reply cannot be sent:
//             the caller says so rather than drafting what cannot go out
//   {withdraw} empty `phoneKey`'s box and forget the draft: the booking is back
//             where the guest already knows it to be (below)
//   {…}       put `text` in `phoneKey`'s box, and remember the whole answer
// `mine` is what THIS session last drafted for the booking (the answer it was
// given then): text still in the box unchanged is ours, and a second move
// replaces it rather than leaving a reply that names the time before last.
// `to` is the time the text names and `prev` the draft of ours it replaced
// (null when the box was empty), which is what Undo needs: `movedReplyUndo`.
//
// v18.16.0 (/code-review): `from` is the slot the guest last HEARD, `{date,
// time}` or null when the caller did not say (`o.from`, `movedSlot`'s). While
// our draft sits unsent the guest has heard nothing, so it is the slot the
// booking stood in before the first of those drafts, carried from draft to
// draft; once the box is empty (sent, or cleared by hand) it is where this move
// began. A move that lands back on it is a move taken back by hand: 19:00 →
// 19:30 → 19:00 wrote "it is now at 19:00" to a guest who had never heard of
// 19:30 (reproduced in Node), where an Undo of the same move takes the draft
// away. So does this, before the window is asked about: a draft nobody should
// send goes whether or not it could be sent.
//
// v18.16.0 (follow-up, Patryk): a draft in an ARCHIVED chat waited under
// Archived, where nobody looks, while the pill said "reply drafted". The chat
// now comes back to the Inbox, by the rule a sent reply follows
// (`replyUnarchives`, so never a muted one, which stops above anyway), and the
// answer says so:
//   bringBack   true: take this chat out of Archived now
//   broughtBack {archivedAt}: a draft of this chain brought it back, and this is
//               where it stood in Archived. Carried from draft to draft (the
//               second move finds the chat already in the Inbox), and asked by
//               whatever takes the draft away again: a withdraw answers
//               `rearchive` with it, and so does `movedReplyUndo`, so the chat
//               goes back where it was, at its old place in the list. Both keys
//               are absent when they do not apply.
export function movedReplyPlan(o) {
  if (!o || o.on !== true || !o.to) return null;
  const conv = (o.conversations || []).find(function (c) { return c && c.acceptedBookingId === o.bookingId; });
  if (!conv || conv.muted) return null;
  const b = o.booking;
  if (!b || b.date !== o.to.date || b.time !== o.to.time) return null;
  const held = o.textOf(conv.phoneKey);
  const ours = !!held && !!o.mine && o.mine.phoneKey === conv.phoneKey && o.mine.text === held;
  if (held && !ours) return null;
  const from = (ours ? o.mine.from : o.from) || null;
  const carried = ours && o.mine.broughtBack ? o.mine.broughtBack : null;
  if (ours && sameSlot(from, o.to)) return withBack({ phoneKey: conv.phoneKey, withdraw: true }, "rearchive", carried);
  if (!windowOpen(conv.windowExpiresAt, o.now)) return "closed";
  const prev = ours ? withBack({ phoneKey: o.mine.phoneKey, text: o.mine.text, to: o.mine.to, from: from, prev: null }, "broughtBack", o.mine.broughtBack) : null;
  const out = { phoneKey: conv.phoneKey, text: movedReply(conv.language, o.to), to: { date: o.to.date, time: o.to.time }, from: from, prev: prev };
  if (replyUnarchives(conv)) return Object.assign(out, { bringBack: true, broughtBack: { archivedAt: Number(conv.archivedAt) || null } });
  return withBack(out, "broughtBack", carried);
}
// `obj` with `key: back` when there is one, else as it is: an absent key, so an
// answer about a chat that was never archived reads exactly as it did before.
function withBack(obj, key, back) {
  if (back) obj[key] = back;
  return obj;
}

// What an Undo does to that draft → null (nothing changes) | {mine, text?}:
// what to remember now, and what to put in the box (absent = leave the box).
// `restored` is the booking as the Undo put it back.
//   The Undo pill is one slot for every action on a booking, so the Undo that
// arrives here may be of a note, a status or a table drop made AFTER the move.
// Measured on DEV, 2026-11-10: a note edited and undone after a move emptied
// the reply box while the booking stayed moved, so the guest would never have
// been told. So the question is whether the booking still says the time the
// draft names. If it does, the move stands and so does its draft.
//   If it does not, the draft goes, but only while it is still the text put
// there (one somebody has edited is theirs now), and the draft of ours it had
// replaced comes back when the booking is back at THAT time: 19:00 → 19:30 →
// 20:00 and one Undo leaves the party at 19:30, which the guest has still not
// heard about.
//   v18.16.0 (follow-up, Patryk): when the draft goes and nothing replaces it,
// a chat the draft brought out of Archived goes back (`rearchive`, the plan's
// `broughtBack`). A draft somebody edited or sent is theirs, and so is the chat:
// it stays in the Inbox. One an earlier draft gives way to keeps it there too,
// since that draft still waits in it.
export function movedReplyUndo(mine, held, restored) {
  if (!mine || !mine.to || !restored) return null;
  const names = function (d) { return !!(d && d.to) && d.to.date === restored.date && d.to.time === givenTime(restored); };
  if (names(mine)) return null;
  if (held !== mine.text) return { mine: null };
  const prev = names(mine.prev) ? mine.prev : null;
  return withBack({ mine: prev, text: prev ? prev.text : "" }, "rearchive", prev ? null : mine.broughtBack);
}

// How the app says which of the two happened: a clause for the Undo pill (the
// time drag's, and the form edit's own) and a sentence for the toast slot, for
// a landing that finds its pill gone.
export function movedReplyWords(result) {
  if (result === "drafted") return { pill: "reply drafted", toast: "The new time is drafted in the guest's WhatsApp chat.", good: true };
  // v18.16.0 (follow-up): the draft brought an archived chat back to the Inbox.
  if (result === "drafted-back") return { pill: "reply drafted, chat back in Inbox", toast: "The new time is drafted in the guest's WhatsApp chat, which is back in the Inbox.", good: true };
  if (result === "closed") return { pill: "guest's WhatsApp window is closed", toast: "The guest's WhatsApp window is closed, so no reply was drafted.", good: false };
  return null;
}

// Phone-identity primitives — complementarity contract (applied at the v16.0.0
// prod sync): `src/lib/customers.js` is now the ONE home of normalizePhone /
// formatPhone / matchCustomerByPhone (ported verbatim from here; its
// matchCustomerByPhone is a strict superset — adds noShowCount/noShowBookings,
// which existing WA consumers ignore). Re-exported so every WA import path
// keeps working. Never re-add local copies.
// NB: the explicit .js extension is load-bearing — this module is ALSO imported
// by the Node server side (api/_lib), where extensionless ESM specifiers fail.
export { normalizePhone, formatPhone, matchCustomerByPhone, regularChipLabel } from "./customers.js";
// A re-export is NOT a local binding — the names above are visible to importers
// of this module and undefined INSIDE it. `describeConversation` at the foot of
// this file needs two of them, so they are imported as well. The build cannot
// see the difference (rolldown resolves the re-export for every consumer and
// never evaluates the body), which is what makes this worth stating: it fails
// at runtime, in the one function, and only when a row renders.
import { formatPhone as _formatPhone, matchCustomerByPhone as _matchByPhone, normalizePhone } from "./customers.js";
// The two "can a consumer take this apart" predicates, reused rather than
// re-expressed — see sanitizeParse below. Both files carry their explicit .js
// extension because api/_lib imports this module under Node ESM.
import { isReadableTime, countLabel } from "./booking-logic.js";
import { isReadableDate, formatDay, localDay, stepDate, clockTime } from "./day.js";
// v18.11.0: the occasion ids a parse may carry are a booking's tag ids, so they
// are cleaned by the rule a booking's are (`cleanTagIds`). tags.js imports nothing.
import { cleanTagIds, knownTagIds, unionTagIds } from "./tags.js";

// ── What a conversation is called (v18.9.0) ────────────────────────────────
// conversationName(conv, bookings, contacts) → `{ title, phoneLine, source }`:
// the ONE naming rule, read by the conversation row, the open conversation's
// header and `describeConversation` (each spelled the booking match out for
// itself until this version). In order, the first that has a name:
//
//   contact  — the name the restaurant phone saves this number under
//              (`waContacts`, synced from the WhatsApp Business app). The phone
//              is the master: staff named this person themselves.
//   booking  — the newest booking with this phone (`matchCustomerByPhone`)
//   profile  — the name the customer gave WhatsApp (Meta sends it with every
//              message), often a nickname, hence last
//   phone    — the formatted number
//
// `phoneLine` is the formatted number when the title is a name, else null (the
// title already is the number). Bookings and Settings → Customers keep their
// own names: a contact renames the conversation, never a booking.
export function conversationName(conv, bookings, contacts) {
  const key = conv ? conv.phoneKey : null;
  const number = conv ? _formatPhone(conv.phone || conv.phoneKey || "") || "" : "";
  const contact = key && contacts ? contacts[key] : null;
  const cName = contact && typeof contact.name === "string" ? contact.name.trim() : "";
  if (cName) return { title: cName, phoneLine: number || null, source: "contact" };
  const match = key ? _matchByPhone(key, bookings || []) : null;
  if (match && match.name) return { title: match.name, phoneLine: number || null, source: "booking" };
  const profile = conv && typeof conv.profileName === "string" ? conv.profileName.trim() : "";
  if (profile) return { title: profile, phoneLine: number || null, source: "profile" };
  return { title: number, phoneLine: null, source: "phone" };
}

// The names a conversation can be FOUND by in the inbox's search: every one of
// the above that it has, so a search for the booking name finds a thread the
// phone's contact now names (v18.9.0).
export function conversationSearchNames(conv, bookings, contacts) {
  const out = [];
  const contact = conv && contacts ? contacts[conv.phoneKey] : null;
  if (contact && contact.name) out.push(String(contact.name));
  const match = conv ? _matchByPhone(conv.phoneKey, bookings || []) : null;
  if (match && match.name) out.push(String(match.name));
  if (conv && conv.profileName) out.push(String(conv.profileName));
  return out;
}

// Human-readable relative time ("2 min ago", "yesterday", "3 days ago").
export function formatRelativeTime(ts) {
  if (!ts) return "";
  const diff = Date.now() - ts;
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return countLabel(m, "min") + " ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  const d = Math.floor(h / 24);
  if (d === 1) return "yesterday";
  if (d < 7) return countLabel(d, "day", "days") + " ago";
  // v18.2.0 (the design critique, C1): past a week, the house date — "Thu
  // 17.09" — where this wrote the locale's "17 Sept".
  return formatDay(localDay(ts));
}

// ── Day separators in a thread (v18.9.0) ─────────────────────────────────────
// A bubble says its clock time and nothing else (`formatClockTime`), which was
// enough while a thread held a day or two. An imported history puts months of
// a customer's messages in one thread, and "00:47" alone no longer says when
// (found checking phase 9). The thread now draws the day between messages, as
// WhatsApp on the phone does (Patryk, 2026-10-16), and the bubbles keep their
// times.
//
// threadDayLabel(day, today) — "Today", "Yesterday", else the house date
// ("Thu 24.09", with its year when that is not this year). Both arguments are
// local YYYY-MM-DD days (`localDay`, `todayStr`); "" for anything else.
export function threadDayLabel(day, today) {
  if (typeof day !== "string" || !isReadableDate(day)) return "";
  if (day === today) return "Today";
  if (typeof today === "string" && isReadableDate(today) && stepDate(today, -1) === day) return "Yesterday";
  return formatDay(day, { today });
}

// threadItems(messages, today) → the thread as it is drawn, in order: each
// message as `{ msg }`, and before the first message of each local day a
// separator `{ day, label, firstId }` (`firstId`, the message it introduces,
// so it can enter with that bubble). `messages` are in time order, as
// useWhatsApp keeps them. A message with no usable time joins the day before
// it, and draws no separator of its own.
export function threadItems(messages, today) {
  const out = [];
  let cur = "";
  (messages || []).forEach(function (m) {
    const day = m && Number(m.ts) > 0 ? localDay(m.ts) : "";
    if (day && day !== cur) {
      cur = day;
      out.push({ day, label: threadDayLabel(day, today), firstId: m.id });
    }
    out.push({ msg: m });
  });
  return out;
}

// Format a timestamp as an inline bubble caption ("14:32"), at the restaurant
// (v18.15.0: `clockTime`, lib/day.js).
export function formatClockTime(ts) {
  if (!ts) return "";
  return clockTime(ts);
}

// Format remaining time on the 24h WA window → { label, expired } or null.
export function formatWindow(expiresAt, now = Date.now()) {
  if (!expiresAt) return null;
  const diff = expiresAt - now;
  if (diff <= 0) return { label: "Window expired", expired: true };
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  if (h >= 1) return { label: "Window: " + h + "h " + m + "m left", expired: false };
  return { label: "Window: " + m + "m left", expired: false };
}

// ── The window chip, only when it matters (v18.16.0, Patryk) ─────────────────
// The header showed "Window: 23h 57m left" in green on every open chat: a third
// chip saying all is well. It is drawn now only inside the last WA_WINDOW_WARN_MS
// (his choice of 4 hours, so a lunchtime message is flagged before evening
// service), in amber, and in red once the window has closed.
//
//   windowState(expiresAt, now) → { expired, chip, nextIn }
//     expired  the composer's question, unchanged: may a free-text reply be sent
//     chip     null · { label, tone: "warn" | "danger" }
//     nextIn   ms until this answer changes, or null when it never will: the
//              start of the warning, then each minute of its countdown, then the
//              expiry. ConversationView arms ONE timeout on it, because nothing
//              else re-renders an open chat that nobody writes in, and a chip
//              that only appears with the next message is a chip that is late.
//              Never more than WA_WINDOW_RECHECK_MAX_MS (/code-review): a timer
//              keeps its delay as a 32-bit integer, so one past 2^31-1 ms (24.8
//              days) wraps, and a wrapped negative fires at once. Measured in
//              the Browser pane: `setTimeout(fn, 2 ** 31 + 1000)` ran after 0 ms.
//              The view's timer re-arms on its own beat, so a stamp that far
//              ahead would re-render the open chat every few milliseconds
//              (read from the code; the wrap is what was measured). A real
//              window is a day long; the stamps that are not are the unclamped
//              ones api/wa-inbound.js records (the year 5138), and whatever
//              the next bad one turns out to be. Capped, such a chat is asked
//              about again in 24 days, and the answer is the same.
export const WA_WINDOW_WARN_MS = 4 * 3600000;
export const WA_WINDOW_RECHECK_MAX_MS = 24 * 86400000;
export function windowState(expiresAt, now = Date.now()) {
  const f = formatWindow(expiresAt, now);
  if (!f) return { expired: false, chip: null, nextIn: null };
  if (f.expired) return { expired: true, chip: { label: f.label, tone: "danger" }, nextIn: null };
  const diff = expiresAt - now;
  if (diff > WA_WINDOW_WARN_MS) return { expired: false, chip: null, nextIn: Math.min(diff - WA_WINDOW_WARN_MS, WA_WINDOW_RECHECK_MAX_MS) };
  // The label counts whole minutes down, so it is next wrong when the remainder
  // crosses a minute. `|| 60000`: exactly on a boundary, the next one is a minute off.
  return { expired: false, chip: { label: f.label, tone: "warn" }, nextIn: diff % 60000 || 60000 };
}

// ── May a free-text reply be SENT now: the server's question ─────────────────
// v18.16.0 (/code-review). Both sending endpoints (`openConversation`,
// api/_lib/outbound-core.js, since v19.0.0) refuse a chat whose window has closed
// AND one that has no window at all
// (`!conv.windowExpiresAt || conv.windowExpiresAt <= Date.now()`): a coexistence
// chat holding only the restaurant's own messages, or imported history, was
// never opened by the guest (tests/api-handlers.test.js pins the missing stamp).
// `windowState().expired` is the composer's question and answers false for
// those, so a caller that must not promise a reply the server will refuse asks
// this one. tests/wa-moved-reply.test.js holds the server to it.
export function windowOpen(expiresAt, now = Date.now()) {
  return Number(expiresAt) > now;
}

// ── What the LLM said vs what this app can use (v18.0.0 phase 6, CT-WA-01) ───
//
// Gemini's `responseSchema` constrains the JSON *type* of every draft field and
// nothing else: `date` is described as "YYYY-MM-DD" and `time` as "HH:MM 24h",
// but a description is not a constraint, so "next tuesday" and "8 in the
// evening" are schema-valid answers. The parse is the ONE piece of this app's
// data that a customer's own words influence, and it was stored verbatim.
//
// Measured on 2026-09-10 against the running app: a draft carrying
// `time: "8 in the evening"` was accepted through the booking form and landed in
// `/bookings` — the security rules pin `date` (v17.16.11) and deliberately do
// NOT pin `time`, so nothing server-side refused it — after which `sanitize`'s
// own `isReadableTime` fallback rendered it as **13:00** on every screen. A
// party that asked for the evening reads as booked for lunch, and the stored
// row holds a value no client will ever display.
//
// So the rule is the one rtdb.js's sanitizeKey already states: validate at the
// BOUNDARY, not in the callers. A field the app cannot use becomes `null`,
// which is the shape it already handles everywhere — "the customer did not say"
// — rather than a value that looks stated and is not.
//
// The predicates are the CONSUMERS' requirements, never formats of their own —
// `isReadableTime`/`isReadableDate` are defined that way for exactly this
// reason, and reusing them is what keeps the draft and the booking agreeing.

// ── Delivery-receipt ordering (v18.0.0 phase 6, CT-WA-05) ────────────────────
// Meta does not guarantee the order of a webhook's `statuses[]`, and the receipt
// was written with a bare `set()`. Measured against the emulator: `read` arriving
// before `delivered` leaves the bubble reading "delivered" for a message the
// customer has already read — the status goes BACKWARDS.
//
// A rank, and a write that must beat the stored value. `failed` sits at the top
// because it is the one receipt staff act on: a later `delivered` for a message
// the provider rejected must not quietly bury it. An UNKNOWN status wins by
// default — Meta may add one, and refusing a receipt this app has never heard of
// would be inventing behaviour for it.
const STATUS_RANK = { sending: 0, sent: 1, delivered: 2, read: 3, failed: 4 };

export function statusWins(next, current) {
  if (!current || current === next) return true;
  const a = STATUS_RANK[next], b = STATUS_RANK[current];
  if (a === undefined || b === undefined) return true;
  return a > b;
}

// isPhoneKey(k) — is this a conversation key that identifies SOMEBODY?
//
// v18.0.0 phase 6 (CT-WA-04). `normalizePhone` strips every non-digit and keeps
// a leading "+", so `normalizePhone("+")` is `"+"` — truthy, a legal RTDB key,
// and nobody's phone number. `processInbound`'s only guard was `if (!phoneKey)`,
// which "+" passes; `api/wa-recheck.js` had already worked this out and written
// `phoneKey === "+"` by hand, so the rule existed in ONE of the two places that
// build a conversation key. Measured against the emulator: a signed payload
// whose message carries no `from` created a whole conversation at key `"+"`.
//
// The test is deliberately minimal — at least one digit, and unchanged by
// normalisation. A minimum LENGTH would be an invented rule about what counts
// as a phone number, and short codes are real.
export function isPhoneKey(k) {
  return typeof k === "string" && /[0-9]/.test(k) && normalizePhone(k) === k;
}

// A party size the app can place: a whole number of people, at least one.
// Deliberately UNBOUNDED above — a maximum party size is a decision about this
// restaurant, and the placement guard already refuses what will not fit.
export function isUsableSize(v) {
  return typeof v === "number" && Number.isInteger(v) && v >= 1;
}
export function isUsableDate(v) { return typeof v === "string" && isReadableDate(v); }
export function isUsableTime(v) { return typeof v === "string" && isReadableTime(v); }

// sanitizeParse(parse) — the door every LLM answer walks through, on the server
// (draftPatchFromParse) and in the client simulator (simulateInbound) alike.
// Returns a NEW object; `null` in, `null` out. Only the fields a booking is
// actually built from are narrowed: `name`/`notes` are free text the app only
// ever displays, and `intent`/`preference` are already gated by the enum tests
// at their own call sites. v18.11.0: `occasions`, when the parse has the key,
// becomes a clean list of tag ids (well-formed, each once, sorted), or null when
// there are none; a parse without it is left without it. Which ids the
// restaurant HAS is asked where the list is known: `parseMessage` on the
// server, and `draftOccasions` when a draft opens the form.
//
// v18.15.0: the free text is bounded too. A draft is stored on the conversation
// row (`draftData`), which every device downloads with the inbox, and nothing
// bounded how long a `notes` the model could write: a message asking for a
// ten-thousand-word note would cost every tablet that download on every write
// to the row. Each of `name`, `notes` and `ambiguity`, when the parse has the
// key, is cut to its cap in whole characters (an emoji is never split), and a
// value that is not a string becomes null: the response schema says STRING, and
// an answer that ignores it is not trusted for its type either. The notes cap
// is the most of the message the model ever reads (WA_PARSE_TEXT_LEN).
export const WA_DRAFT_TEXT_MAX = { name: 80, notes: WA_PARSE_TEXT_LEN, ambiguity: 300 };
function capText(v, max) {
  if (typeof v !== "string") return null;
  return v.length <= max ? v : Array.from(v).slice(0, max).join("");
}
export function sanitizeParse(parse) {
  if (!parse || typeof parse !== "object") return parse;
  const out = Object.assign({}, parse, {
    size: isUsableSize(parse.size) ? parse.size : null,
    date: isUsableDate(parse.date) ? parse.date : null,
    time: isUsableTime(parse.time) ? parse.time : null,
  });
  for (const k of Object.keys(WA_DRAFT_TEXT_MAX)) {
    if (parse[k] !== undefined) out[k] = capText(parse[k], WA_DRAFT_TEXT_MAX[k]);
  }
  if (parse.occasions !== undefined) {
    const occ = cleanTagIds(parse.occasions);
    out.occasions = occ.length ? occ : null;
  }
  return out;
}

// occasionIdsIn(ids, occasionTags) → the ids an occasion list `[{id, label}]`
// still has, clean and sorted (v18.11.0): `knownTagIds` (tags.js) for a bare
// occasion list, which is what the server holds. The server's answer
// (`knownOccasions`, gemini.js) and Accept (`draftOccasions`) both ask it, so a
// tag removed between the message and the Accept is left out everywhere.
export function occasionIdsIn(ids, occasionTags) {
  return knownTagIds({ occasion: occasionTags || [] }, "occasion", ids);
}

// draftOccasions(draft, tagList) → the occasion tag ids a draft names that the
// restaurant's list (`settings/tags`) still has.
export function draftOccasions(draft, tagList) {
  return occasionIdsIn(draft && draft.occasions, tagList && tagList.occasion);
}

// requestedOccasions(draft, booking, tagList) → the occasions a change request
// names that its booking does NOT already carry (v18.11.0, /code-review). Only
// those are a change: the request banner lists them and Apply changes adds
// them, so a tag already on the booking is neither offered as a request nor
// counted as one.
export function requestedOccasions(draft, booking, tagList) {
  const has = cleanTagIds(booking && booking.tags);
  return draftOccasions(draft, tagList).filter(function (id) { return has.indexOf(id) < 0; });
}

// modifyChanges(draft, booking, tagList) → what "Apply changes" lays over the booking
// in the edit form (v18.13.0, #31: the decision in `handleApplyModify`, moved here so a
// test can run it). Each field is the request's, falling back to the booking's.
export function modifyChanges(draft, booking, tagList) {
  const d = draft || {};
  const date = d.date || booking.date || "";
  const time = d.time || booking.time || "13:00";
  const size = d.size != null ? d.size : (booking.size || 2);
  // A modify request that states a seating area overrides the booking's current
  // preference; otherwise ("auto"/unset) keep what the booking already had.
  const preference = (d.preference === "indoor" || d.preference === "outdoor") ? d.preference : (booking.preference || "auto");
  const changes = { date, time, size, preference };
  // v18.11.0: an occasion the request names ("it's for a birthday now") is
  // ADDED to the booking's occasion tags, never in place of them: a change
  // request says what is new, and a tag already on the booking was put there
  // by somebody. Removing one stays a tap in the form. Only the ones the
  // booking does not have yet (`requestedOccasions`), the banner's list.
  const occ = requestedOccasions(d, booking, tagList);
  if (occ.length) changes.tags = unionTagIds(booking.tags, occ);
  return changes;
}

// clampConfidence(stated, draft) — the confidence ceiling rule (decided
// 2026-06-26). HIGH is allowed ONLY when every crucial field (size, date, time)
// is present AND there is no ambiguity. Count "issues" = missing crucial fields
// + (1 if an ambiguity note is present): 0 → high · 1 → medium · 2+ → low. The
// LLM's own stated confidence is the ceiling's upper bound (so a complete draft
// the model still flagged low/medium isn't bumped up). Single source of truth,
// applied wherever a draft is finalized (mergeDraft here, the server's
// draftPatchFromParse, and the client simulator's draftData build).
export function clampConfidence(stated, draft) {
  const d = draft || {};
  // v18.0.0 phase 6 (CT-WA-03): a field counts when the app can USE it, not
  // when it is merely non-empty. The old test asked only whether something was
  // there, so the draft card rendered "5000 pax · next tuesday · 8 in the
  // evening" under a HIGH badge — the one signal staff have for "check this
  // one" vouching for the worst draft the module can produce. Measured live.
  const missing = [
    isUsableSize(d.size), isUsableDate(d.date), isUsableTime(d.time),
  ].filter((ok) => !ok).length;
  const hasAmbiguity = !!(d.ambiguity && String(d.ambiguity).trim());
  const issues = missing + (hasAmbiguity ? 1 : 0);
  const ceiling = issues >= 2 ? "low" : issues === 1 ? "medium" : "high";
  const rank = { low: 0, medium: 1, high: 2 };
  const s = rank[stated] != null ? rank[stated] : 2; // unknown stated → let the ceiling govern
  return ["low", "medium", "high"][Math.min(s, rank[ceiling])];
}

// mergeDraft — the mechanical draft-update rule, shared by the server MOCK
// parser (api/_lib/gemini.js) and the client-mode simulator (wa-sim.js) so
// every test mode exercises the same flow the LIVE path gets semantically from
// Gemini (which receives the existing draft in its prompt and merges itself).
//
// Policy (decided 2026-06-05): ANY pending draft (draftStatus "parsed") is
// updated by follow-up messages — new details fill gaps, corrections overwrite,
// confidence is re-assessed and can go up OR down. Accepted/dismissed drafts
// are never touched here (the cancel/modify intent-banner flow owns those).
//
// Rules:
//   · different intent → return the new parse unchanged (the request changed —
//     e.g. a pending new_booking turns into a cancel; replace is correct).
//   · same intent → non-null-overwrite: a field the new message states wins;
//     a field it doesn't mention keeps the old value. notes and occasions:
//     new if non-empty.
//   · confidence recomputed from the MERGED fields: size+date+time all present
//     → high · two of three → medium · else low.
//   · ambiguity: the new parse's note if present; cleared when everything is
//     filled; otherwise the old note carries over.
export function mergeDraft(oldDraft, newParse) {
  if (!oldDraft) return newParse;
  if (!newParse) return oldDraft;
  if (newParse.intent !== oldDraft.intent) return newParse;
  const pick = (a, b) => (a !== null && a !== undefined && a !== "" ? a : (b !== null && b !== undefined ? b : null));
  const merged = {
    intent: newParse.intent,
    name: pick(newParse.name, oldDraft.name),
    size: pick(newParse.size, oldDraft.size),
    date: pick(newParse.date, oldDraft.date),
    time: pick(newParse.time, oldDraft.time),
    notes: pick(newParse.notes, oldDraft.notes) || "",
    language: pick(newParse.language, oldDraft.language),
  };
  // v18.11.0: occasions as notes are: a message that names one replaces the
  // draft's, and one that names none keeps them ("es un cumpleaños", then
  // "somos 4" keeps the birthday).
  const newOcc = cleanTagIds(newParse.occasions), oldOcc = cleanTagIds(oldDraft.occasions);
  merged.occasions = newOcc.length ? newOcc : (oldOcc.length ? oldOcc : null);
  // preference: a stated area ("indoor"/"outdoor") wins; "auto" means the new
  // message didn't mention seating, so keep whatever the draft already had.
  merged.preference = (newParse.preference && newParse.preference !== "auto")
    ? newParse.preference
    : (oldDraft.preference || "auto");
  const filled = [merged.size, merged.date, merged.time].filter((v) => v !== null && v !== undefined && v !== "").length;
  merged.ambiguity = newParse.ambiguity || (filled === 3 ? null : oldDraft.ambiguity || null);
  merged.confidence = clampConfidence(newParse.confidence, merged);
  return merged;
}

// intentBannerVisible(conv) — single source of truth for the cancel/modify
// intent-banner show condition (ConversationView render + useWhatsApp's
// autoHandleCancelIntent gate). Once handled, the banner re-shows ONLY when a
// later inbound actually RENEWS the request: gate on `draftUpdatedAt`, stamped
// exclusively where an inbound parse SETS/UPDATES the draft (server
// draftPatchFromParse, client simulateInbound). Two wrong gates rejected in
// live QA 2026-06-13: `lastMessageAt` (staff's own reply resurrected the
// banner) and a bare every-inbound stamp (a customer's "thank you" did).
// "other"/"question" parses leave drafts — and this stamp — untouched, so only
// an actionable message re-raises the alert. Conversations written before the
// field existed read as 0: a handled banner stays hidden until the next
// actionable inbound stamps it.
// pendingDraftOf(conv) → the draft a new message is merged into, or null
// (v18.11.0, /code-review). A PENDING draft only (`draftStatus` "parsed"), as
// before, and not a cancel or modify request staff have already handled: that
// request is done, so a later message starts a new one rather than carrying
// its size, time and occasions forward (an occasion staff took off the
// booking came back with the next, unrelated change). The server's two parse
// paths, the re-check and the simulator all ask it.
export function pendingDraftOf(conv) {
  if (!conv || conv.draftStatus !== "parsed" || !conv.draftData) return null;
  const intent = conv.draftData.intent;
  if ((intent === "cancel" || intent === "modify") && !intentBannerVisible(conv)) return null;
  return conv.draftData;
}

export function intentBannerVisible(conv) {
  if (!conv || !conv.draftData) return false;
  const intent = conv.draftData.intent;
  if (intent !== "cancel" && intent !== "modify") return false;
  const handledAt = conv.intentHandledAt || 0;
  if (!handledAt) return true;
  return (conv.draftUpdatedAt || 0) > handledAt;
}

// conversationOrder(archivedView) — JUST the comparator half of
// sortConversations, so a caller that must NOT re-filter can still sort the
// canonical way. ConversationList needs exactly that: while a row is easing out
// it is no longer in the filtered set (and may no longer belong to this tab at
// all, e.g. it was just archived), but it still has to hold its correct
// position for the length of the collapse. Split out rather than duplicated —
// the visible order and the ↑/↓ nav order must never drift apart.
export function conversationOrder(archivedView) {
  return (a, b) =>
    archivedView
      ? (b.archivedAt || b.lastMessageAt || 0) - (a.archivedAt || a.lastMessageAt || 0)
      : (b.lastMessageAt || 0) - (a.lastMessageAt || 0);
}

// sortConversations — the canonical inbox ordering for one tab: filter by the
// active tab (archived vs inbox), then sort newest-first. Inbox sorts by
// lastMessageAt; archived sorts by archivedAt (falling back to lastMessageAt).
// Shared by the list render (ConversationList) AND the keyboard-nav index math
// (InboxPanel) so the visible order and the ↑/↓ order can never drift apart.
// `.filter` already returns a fresh array, so the subsequent sort never mutates
// the caller's `conversations`.
export function sortConversations(conversations, archivedView) {
  if (!Array.isArray(conversations)) return [];
  return conversations
    .filter((c) => (archivedView ? c.archived : !c.archived))
    .sort(conversationOrder(archivedView));
}

// describeConversation(conv, { bookings }) — what ONE conversation row sounds
// like (17.15.0-wa-sandbox).
//
// The `describeBooking` precedent, applied to the module's own list. The row is
// a stack of a dot, a name, a glyph, a relative time and a truncated snippet;
// read as raw text that is a run of fragments with no subject, and three of the
// five things it tells you at a glance — unread, what the customer wants, that
// the thread is archived — are carried ONLY by a coloured dot or an icon. Those
// have `title` attributes, which a screen reader may or may not reach and a
// keyboard user never sees.
//
// It lives here rather than in ConversationRow for `describeBooking`'s reason:
// it is a pure function of the data, it is the one place the vocabulary is
// decided, and a component file that also exports a plain function trips
// `react-refresh/only-export-components`.
//
// The intent vocabulary is the same wording the IntentBanner prints ("requesting
// to cancel" / "requesting changes"), so what is spoken and what is shown cannot
// drift. State that belongs to the LIST rather than to the conversation —
// select mode, checked — stays at the call site, exactly as the booking card's
// clash and late clauses do.
// ── linkedStatus: what the booking a conversation is linked to IS, now ────────
// v18.16.0. The list's mark and the row's spoken label both said "booking
// confirmed" from `draftStatus === "accepted"`, which records that a draft was
// once accepted and never moves again. Reproduced on DEV on 2026-11-09: a
// linked booking cancelled from its own card, and its row went on showing the
// green tick titled "Booking confirmed" beside a card reading Cancelled.
//
//   → the linked booking's status, when the conversation names one that exists
//   → null when it names one that is gone (deleted): there is nothing to mark
//   → "confirmed" for an accepted draft with NO booking id, the shape written
//     before conversations stored one, so those rows keep the mark they had
//
// Read by ConversationRow (the mark) and `describeConversation` (the words), so
// what is drawn and what is spoken are one answer.
export function linkedStatus(conv, bookings) {
  if (!conv) return null;
  if (conv.acceptedBookingId) {
    const b = (bookings || []).find(function (x) { return x.id === conv.acceptedBookingId; });
    return b && b.status ? b.status : null;
  }
  return conv.draftStatus === "accepted" ? "confirmed" : null;
}

export function describeConversation(conv, opts) {
  if (!conv) return "";
  const parts = [];
  // v18.9.0: the title is `conversationName`'s, the one naming rule the row and
  // the header read too.
  // `match.name` is whatever the newest matching booking carries, and a booking
  // can legitimately have none — a walk-in saved without one. Falling through to
  // the number keeps the label a name rather than opening it with an empty
  // segment ("…, 34600111222, hola"), which is what `join(", ")` produces from
  // an empty first part.
  // v18.2.0 (W4): an unmatched conversation is titled by its FORMATTED number,
  // as the row and the conversation header now show it.
  const named = conversationName(conv, (opts && opts.bookings) || [], opts && opts.contacts);
  if (named.title) parts.push(named.title);
  // The number is spoken only when it is not already the name — an unmatched
  // conversation is titled by its number, and saying it twice is noise.
  // …and only then is the number a second, separate clause.
  if (named.phoneLine) parts.push(named.phoneLine);
  if (conv.unread) parts.push("unread");
  if (conv.archived) parts.push("archived");
  if (conv.muted) parts.push("not a customer"); // v18.9.0
  const intent = (conv.draftData && conv.draftData.intent) || null;
  if (isParsing(conv)) parts.push("reading the message");
  else if (intent === "cancel") parts.push("requesting to cancel");
  else if (intent === "modify") parts.push("requesting changes");
  // v18.16.0: the row's own order, a draft waiting before the booking already
  // made, and the booking's status as it stands (`linkedStatus`), where this said
  // "booking confirmed" for any accepted draft, a cancelled booking's included.
  else if (conv.draftStatus === "parsed" && conv.draftData) parts.push("draft booking");
  else {
    const status = linkedStatus(conv, (opts && opts.bookings) || []);
    if (status) parts.push("booking " + status);
  }
  const when = formatRelativeTime(conv.lastMessageAt);
  if (when) parts.push(when);
  // Last: the snippet is what the row is ABOUT, and it is spoken in full — the
  // visual ellipsis is a width constraint, not a decision about content.
  if (conv.lastMessageSnippet) parts.push(conv.lastMessageSnippet);
  return parts.join(", ");
}
