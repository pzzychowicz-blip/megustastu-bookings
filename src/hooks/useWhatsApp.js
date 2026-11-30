// src/hooks/useWhatsApp.js
//
// WhatsApp Inbox — Firebase data layer + handlers, modelled on usePersistence.
// Owns the three NEW Firebase nodes (DEV project, this sandbox):
//   conversations/{phoneKey}     — one object per conversation (KEYED — the
//                                  production schema; matches api/_lib/rtdb.js)
//   messages/{phoneKey}/{msgId}  — one object per message (KEYED). Since
//                                  v18.8.0 listened to ONE conversation at a
//                                  time, the open one (watchMessages)
//   templates/                   — staff-editable quick replies (array), under
//                                  a revGuard CAS on templatesRev since
//                                  v17.16.8 — it has ONE writer (this client),
//                                  where conversations/messages are also
//                                  written by api/_lib/rtdb.js through the
//                                  Admin SDK, which bypasses rules entirely
// plus every inbox handler ported from the pre-refactor preview, the
// draft→form handoff seam (draftSourceRef + completeDraftAccept), and the
// guarded save helpers.
//
// Write-guard contract follows usePersistence (CLAUDE.md → Critical patterns):
// a saver refuses to write until its node's initial onValue has landed. The
// empty-array wipe guard has no per-key equivalent — keyed patches/deletes
// structurally cannot blank the node (see the savers section below). The
// listeners read BOTH shapes (legacy array or keyed object) and dedup, so any
// pre-migration array data is read fine and re-lands keyed on its next write.
//
// The handlers that drive form/view overlays receive the relevant BookingApp
// setters as args (controlled-component pattern, exactly like useWalkin gets
// setViewDate/getUser). `setWriteWarning` is shared in, same as useReminders.
// The inbox-shell UI flags (showInbox / confirmArchive / confirmDeleteConv /
// returnToInboxKey) stay owned by BookingApp because they interleave with the
// global anyModal logic and the return-to-inbox effect; the hook only calls
// their setters.

import { useState, useRef, useEffect, useCallback } from "react";
import { ref, onValue, set, update } from "firebase/database";
import { db } from "../firebase";
import { dbError } from "../lib/dbError";
import { EMPTY_FORM } from "../lib/constants";
// lib/day is the app's ONE answer to "what day is it". Hand-rolling it here as
// `new Date().toISOString().slice(0,10)` gave the UTC date where every other
// surface uses the LOCAL one — see the three call sites below.
import { todayStr } from "../lib/day";
import { normalizePhone, isPhoneKey, DEFAULT_TEMPLATES, intentBannerVisible, capOutbound, snippet, conversationDeletePatch, contactDeletePatch, replyUnarchives, modifyChanges, movedReplyPlan, movedReplyUndo, conversationName } from "../lib/whatsapp";
import { sendsViaServer, sendViaBackend, sendMediaViaBackend, recheckViaBackend } from "../lib/wa-backend";
import { finishSend, sayOrStrip } from "../lib/wa-send-outcome";
import { attachRev, writeWithRev } from "../lib/revGuard";
import { clearCollapseSection } from "./useCollapseState";
import { WA_SANDBOX } from "../lib/waSandbox";
import { draftPrefill, sameRequest, requestGone, linkGone } from "../lib/draft-check";
import { keepReplyDraftsFor, draftTextOf, setReplyDraft } from "../lib/wa-reply-drafts";

// A key `ref()` can take as ONE path segment. A conversation's key comes out of
// a row's body (see conversationKeysRef), and `ref()` throws on . # $ [ ] and
// treats "/" as a deeper path, so a listener is never built from anything else.
function isPathKey(k) {
  return typeof k === "string" && k.length > 0 && !/[.#$[\]/]/.test(k);
}

export function useWhatsApp({
  // v18.0.0 phase 5: `settings/admin.modules.whatsapp.enabled`, via App.
  enabled,
  // v18.16.0: the signed-in account, whose reply drafts this device keeps
  // (`draftMovedReply` writes one; the inbox reads them as `draftOwner`).
  uid,
  bookings,
  setWriteWarning,
  // v18.4.9: whether the booking form is open (see the draftSourceRef effect).
  formOpen,
  // settings/whatsapp (useWaSettings) — autoArchiveOnComplete here; autoReply (v18.12.0) is the server's.
  waSettings,
  // v18.11.0: the tag list (useTagSettings), so Accept opens the form with the
  // occasions the message named.
  tagList,
  // The booking form's two doors (BookingApp-owned). v18.3.5: every form-open
  // below goes through one of them, never `openForm`/`setEditId` directly, so
  // it asks the capability the same action asks everywhere else, clears a
  // pending waitlist entry, and seeds the unsaved-changes baseline.
  openNew, openEdit, later, setViewDate,
  setConfirmCancel,
  // inbox-shell UI setters (BookingApp-owned):
  setShowInbox, setConfirmArchive, setConfirmDeleteConv, setReturnToInboxKey,
}) {
  const [conversations, setConversations] = useState([]);
  const [messagesMap, setMessagesMap] = useState({}); // { phoneKey: [msg, …] }
  const [templates, setTemplates] = useState(DEFAULT_TEMPLATES);
  // v18.9.0 — coexistence. `contacts` is the restaurant phone's address book as
  // the Business app synced it (`waContacts`, keyed by phone key); `waLink` is
  // the record of the number's connection to the Business app (server-only,
  // read here). Both are written by the backend alone, so neither has a saver.
  const [contacts, setContacts] = useState({});
  const [waLink, setWaLink] = useState(null);
  const contactsRef = useRef({});

  // Write-guard refs — flip true only after each node's first onValue returns.
  // v18.8.0: `messages` is guarded PER KEY, because it is listened to per key
  // (see watchMessages): a key joins the set when its first snapshot lands and
  // leaves it when nobody watches it any more.
  const conversationsLoaded = useRef(false);
  const messagesLoadedKeys = useRef(new Set());
  const templatesLoaded = useRef(false);
  const templatesSeeded = useRef(false);
  // v17.16.8: `templates` is one of the two WA nodes with a SINGLE writer (this
  // client — the Admin backend never touches it), so unlike conversations and
  // messages it gets a real revGuard CAS rather than a bare per-child grant.
  // The published rules refuse a whole-node `set()` on it, which is what makes
  // this ref load-bearing rather than decorative. See database.rules.README.md.
  const templatesRevRef = useRef(0);
  const convFirstLoadCount = useRef(null); // #conversations on first load (empty-array guard)
  // draftSourceRef: phoneKey whose draft is being accepted. Set by
  // handleAcceptDraft, consumed by completeDraftAccept after the booking saves.
  const draftSourceRef = useRef(null);
  // v18.4.9: the source lasts as long as the form Accept & open opened. Only a
  // saved new booking took it (`takeDraftSource`), so a form closed unsaved
  // left it set, and the next new booking, from any door, marked that
  // conversation accepted and linked itself to it (reproduced on DEV). A save
  // takes the source in its handler, before the form closes, so this never
  // races it; `handleAcceptDraft` sets it with the form already opening.
  useEffect(function () { if (!formOpen) draftSourceRef.current = null; }, [formOpen]);
  // modifyApplyRef: {phoneKey, bookingId} set by handleApplyModify, consumed by
  // completeModifyApply after doSave's edit succeeds — so applying a customer's
  // requested changes auto-marks the modify request handled ONLY on a real save.
  const modifyApplyRef = useRef(null);
  // Sandbox-only: when set, the NEXT mock send resolves to "failed" instead of
  // "delivered" so the failed-bubble + Retry path is demonstrable (the mock send
  // otherwise never fails). Flipped by simFailNextSend() from the simulator;
  // consumed once. Backend mode is unaffected (the server owns message creation).
  const failNextSendRef = useRef(false);
  // Live mirrors of the two collection states. Savers compute the next value
  // from THESE (not from a setState updater) so the Firebase `set()` runs ONCE,
  // outside React's updater — under <StrictMode> updaters are double-invoked, and
  // a `set()` inside one re-enters via Firebase's synchronous local echo, which
  // appended the same message twice. Refs are kept in sync by the listeners + savers.
  const conversationsRef = useRef([]);
  // v17.16.8: the RTDB keys of `conversations`, kept separately from the parsed
  // rows above. The listener builds those with Object.values() keyed by the
  // `phoneKey` FIELD in each body, which is NOT guaranteed to equal the key the
  // row is stored under — api/_lib/rtdb.js writes at sanitizeKey(phoneKey),
  // mapping . # $ [ ] / to "_", while the body can carry the raw value. Any
  // code that builds a PATH needs this ref, never c.phoneKey; see
  // clearAllWaData.
  // The gate, read once. Every listener below depends on it, so it must be a
  // VALUE in their dep arrays — a build constant needed no dep and a runtime
  // switch does, or an admin turning WhatsApp on attaches nothing until reload.
  const on = enabled === true;
  const conversationKeysRef = useRef([]);
  const messagesMapRef = useRef({});

  // ── Listeners (read-only; never write back) ────────────────────────────────
  // PROD-leak guard (17.0.0-wa-sandbox; the gate CHANGED in v18.0.0 phase 5):
  // every listener is gated, and what it is gated ON is now the MODULE rather
  // than WA_SANDBOX. The hazard is unchanged and worth restating, because it
  // happened: a build connected to PROD Firebase attaches the templates
  // listener, which SEEDS DEFAULT_TEMPLATES into the PROD `templates` node on
  // first load — a real prod write, 2026-07-16.
  //
  // WA_SANDBOX could not survive as the gate, because it is exactly the thing
  // that made the module unreachable in production, which is what this release
  // exists to change. The module switch covers the same hazard for a stronger
  // reason: it ships OFF, so a stray preview build on the main project reads
  // `settings/admin.modules` from PROD, finds WhatsApp disabled, and attaches
  // nothing — the same outcome, now decided by the restaurant's own data
  // instead of by which env var a deployment happened to set. When an admin
  // does switch it on, seeding the templates is the intended effect of enabling
  // the module rather than a leak.
  useEffect(() => {
    if (!on) return;
    const unsub = onValue(ref(db, "conversations"), (snap) => {
      const val = snap.val();
      const raw = val ? (Array.isArray(val) ? val.filter(Boolean) : Object.values(val)) : [];
      // Dedup by phoneKey (last wins) — defensive against any write race.
      const byKey = {};
      raw.forEach((c) => { if (c && c.phoneKey) byKey[c.phoneKey] = c; });
      const arr = Object.values(byKey);
      conversationsRef.current = arr;
      conversationKeysRef.current = val ? Object.keys(val) : [];
      setConversations(arr);
      if (convFirstLoadCount.current === null) convFirstLoadCount.current = arr.length;
      conversationsLoaded.current = true;
      // v18.10.0: this device's reply drafts follow the conversations that
      // exist, so a delete anywhere, Delete customer or the nightly prune
      // takes the draft to that number with it (lib/wa-reply-drafts.js).
      keepReplyDraftsFor(Object.keys(byKey));
    }, dbError("conversations"));
    return unsub;
  }, [on]);
  // v18.9.0: the phone's contacts and the Business-app link. Read whole: the
  // address book is names keyed by phone, a few hundred small rows, and every
  // conversation row needs it to name itself. Written only by the backend
  // (api/_lib/coexist-core.js); the browser's one write is Delete customer's
  // per-key erase below.
  useEffect(() => {
    if (!on) return;
    const unsubContacts = onValue(ref(db, "waContacts"), (snap) => {
      const val = snap.val();
      const next = val && typeof val === "object" && !Array.isArray(val) ? val : {};
      contactsRef.current = next;
      setContacts(next);
    }, dbError("waContacts"));
    const unsubLink = onValue(ref(db, "waLink"), (snap) => {
      const val = snap.val();
      setWaLink(val && typeof val === "object" ? val : null);
    }, dbError("waLink"));
    return () => { unsubContacts(); unsubLink(); };
  }, [on]);
  // ── Messages: ONE conversation at a time (v18.8.0) ─────────────────────────
  // There is no permanent `messages` listener any more. It downloaded every
  // message of every conversation on every device, at open and on each change,
  // so a restaurant's whole WhatsApp history sat in the tablet's memory to show
  // the one thread on screen — and grew with every conversation it ever had.
  //
  // `watchMessages(phoneKey)` is the seam instead: InboxPanel calls it for the
  // conversation it shows (and the simulator for its customer), and the hook
  // keeps one `onValue` per watched key, attached on the first watcher and
  // detached on the last — the `useActivityFeed` precedent, a listener that
  // lives as long as somebody is looking. It is reference-counted because two
  // surfaces can watch the same key (the inbox and the simulator) and
  // StrictMode mounts every effect twice. The returned function unwatches.
  //
  // `messagesMap` keeps its shape, `{ phoneKey: [msg, …] }`, holding only the
  // watched keys. A key that is watched but whose first snapshot has not
  // landed is ABSENT, never `[]`: ConversationView tells "still loading" from
  // "this thread is empty" by that, so opening a conversation does not
  // animate its last bubble in as though it had just arrived.
  //
  // `useCallback` on `[on]`: InboxPanel lists it in an effect's deps, and an
  // identity that changed every render would detach and re-attach the
  // listener on every render. It reads refs, a state setter and imports.
  const watchersRef = useRef({}); // { phoneKey: { count, unsub } }
  const watchMessages = useCallback(function (phoneKey) {
    if (!on || !isPathKey(phoneKey)) return function () {};
    const w = watchersRef.current[phoneKey];
    if (w) {
      w.count++;
    } else {
      const unsub = onValue(ref(db, "messages/" + phoneKey), (snap) => {
        const node = snap.val();
        const list = node ? (Array.isArray(node) ? node.filter(Boolean) : Object.values(node)) : [];
        // Dedup by message id (last wins), then sort by timestamp.
        const byId = {};
        list.forEach((m) => { if (m && m.id) byId[m.id] = m; });
        const nextMap = Object.assign({}, messagesMapRef.current);
        nextMap[phoneKey] = Object.values(byId).sort((a, b) => (a.ts || 0) - (b.ts || 0));
        messagesMapRef.current = nextMap;
        setMessagesMap(nextMap);
        messagesLoadedKeys.current.add(phoneKey);
      }, dbError("messages/" + phoneKey));
      watchersRef.current[phoneKey] = { count: 1, unsub };
    }
    let done = false;
    return function unwatch() {
      if (done) return;
      done = true;
      const cur = watchersRef.current[phoneKey];
      if (!cur) return;
      cur.count--;
      if (cur.count > 0) return;
      cur.unsub();
      delete watchersRef.current[phoneKey];
      messagesLoadedKeys.current.delete(phoneKey);
      if (messagesMapRef.current[phoneKey]) {
        const nextMap = Object.assign({}, messagesMapRef.current);
        delete nextMap[phoneKey];
        messagesMapRef.current = nextMap;
        setMessagesMap(nextMap);
      }
    };
  }, [on]);
  useEffect(() => {
    if (!on) return;
    return attachRev("templates", templatesRevRef);
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const unsub = onValue(ref(db, "templates"), (snap) => {
      const val = snap.val();
      if (val) {
        setTemplates(Array.isArray(val) ? val.filter(Boolean) : Object.values(val));
      } else {
        // Empty node → seed the defaults once so staff has something to edit.
        setTemplates(DEFAULT_TEMPLATES);
        if (!templatesSeeded.current) {
          templatesSeeded.current = true;
          writeWithRev("templates", DEFAULT_TEMPLATES, templatesRevRef);
        }
      }
      templatesLoaded.current = true;
    }, dbError("templates"));
    return unsub;
  }, [on]);

  // ── Guarded savers — KEYED writes (Phase 1b backend alignment) ─────────────
  // Storage shape is the production schema: conversations/{phoneKey} is one
  // object per conversation; messages/{phoneKey}/{msgId} one object per message.
  // Per-key update()/child-set() writes are what lets this client and the
  // backend webhook write CONCURRENTLY without clobbering each other — the old
  // whole-node array set() could erase a record the other writer just added.
  // The listeners above already read both shapes (and dedup), so old array data
  // migrates implicitly: the next write after a read simply lands keyed.
  //
  // Write-guard contract: the loaded-ref half stays (no write before the first
  // onValue). The EMPTY-ARRAY guard is structurally obsolete here — a per-key
  // patch/delete cannot wipe the node — so it has no per-key equivalent.
  // Local state updates optimistically from the live ref (PLAIN value into
  // setState, Firebase write exactly ONCE, never inside an updater — the
  // StrictMode double-write lesson, §4.1); the listener echo then confirms.

  // patchConversation(phoneKey, patch | (conv)=>patch) — update() semantics on
  // an EXISTING conversation; null fields delete. No-op when the key is unknown.
  function patchConversation(phoneKey, next) {
    if (!conversationsLoaded.current) {
      console.warn("[SAFE] Refused to write conversations — initial read has not completed yet.");
      if (setWriteWarning) setWriteWarning("Refused to write: Firebase not yet connected. If this persists, reload the page.");
      return;
    }
    const conv = conversationsRef.current.find(function (c) { return c.phoneKey === phoneKey; });
    if (!conv) { console.warn("[wa] patchConversation: unknown phoneKey " + phoneKey); return; }
    const patch = typeof next === "function" ? next(conv) : next;
    if (!patch) return;
    const merged = Object.assign({}, conv, patch);
    const arr = conversationsRef.current.map(function (c) { return c.phoneKey === phoneKey ? merged : c; });
    conversationsRef.current = arr;
    setConversations(arr);
    update(ref(db, "conversations/" + phoneKey), patch).catch(function () {});
  }
  // upsertConversation(phoneKey, fullObject) — create-or-replace one record
  // (the simulator's client-mode inbound path creates conversations this way).
  function upsertConversation(phoneKey, obj) {
    if (!conversationsLoaded.current) {
      console.warn("[SAFE] Refused to write conversations — initial read has not completed yet.");
      if (setWriteWarning) setWriteWarning("Refused to write: Firebase not yet connected. If this persists, reload the page.");
      return;
    }
    const exists = conversationsRef.current.some(function (c) { return c.phoneKey === phoneKey; });
    const arr = exists
      ? conversationsRef.current.map(function (c) { return c.phoneKey === phoneKey ? obj : c; })
      : conversationsRef.current.concat([obj]);
    conversationsRef.current = arr;
    setConversations(arr);
    set(ref(db, "conversations/" + phoneKey), obj).catch(function () {});
  }
  // appendMessage — child-set at messages/{phoneKey}/{msg.id}: appending can
  // never overwrite a sibling the backend wrote a moment earlier.
  // v18.8.0: refused unless THIS key's first snapshot has landed, i.e. the
  // conversation is open and loaded. The two callers both write to the open
  // thread (the client-mode mock send, and its delivery flip below); the
  // simulator, which writes to any conversation, has its own writer
  // (simAppendMessage) because it stands in for the server.
  function appendMessage(phoneKey, msg) {
    if (!messagesLoadedKeys.current.has(phoneKey)) {
      console.warn("[SAFE] Refused to write messages/" + phoneKey + " — its first read has not completed.");
      return;
    }
    const prevArr = messagesMapRef.current[phoneKey] || [];
    const arr = prevArr.concat([msg]).sort(function (a, b) { return (a.ts || 0) - (b.ts || 0); });
    const nextMap = Object.assign({}, messagesMapRef.current); nextMap[phoneKey] = arr;
    messagesMapRef.current = nextMap;
    setMessagesMap(nextMap);
    set(ref(db, "messages/" + phoneKey + "/" + msg.id), msg).catch(function () {});
  }
  // patchMessage — update one message in place (status flips etc.).
  // Same per-key guard: an update() of a message this device has not read
  // could create a stub `{status}` where a deleted message was.
  function patchMessage(phoneKey, msgId, patch) {
    if (!messagesLoadedKeys.current.has(phoneKey)) return;
    const prevArr = messagesMapRef.current[phoneKey] || [];
    const arr = prevArr.map(function (m) { return m.id === msgId ? Object.assign({}, m, patch) : m; });
    const nextMap = Object.assign({}, messagesMapRef.current); nextMap[phoneKey] = arr;
    messagesMapRef.current = nextMap;
    setMessagesMap(nextMap);
    update(ref(db, "messages/" + phoneKey + "/" + msgId), patch).catch(function () {});
  }
  // simAppendMessage — the SIMULATOR's message writer (sandbox only). In client
  // mode wa-sim.js is the mock server: it writes inbound messages and the
  // auto-ack to any conversation, open or not, as api/_lib/rtdb.js does. So it
  // writes the way the server writes, a child-set of a fresh id that cannot
  // overwrite a sibling, with no local mirror to update; the listener of a
  // watched key echoes it. Dead in a production build (WA_SANDBOX).
  function simAppendMessage(phoneKey, msg) {
    if (!WA_SANDBOX || !on || !isPathKey(phoneKey) || !msg || !msg.id) return;
    set(ref(db, "messages/" + phoneKey + "/" + msg.id), msg).catch(function () {});
  }
  // simSetContacts — the SIMULATOR's contacts writer (sandbox only, v18.9.0):
  // one multi-path update of `waContacts` children (a contact, or null to
  // remove it), the shape api/_lib/rtdb.js's updateWaContacts writes. Each
  // path is checked on its own against the per-key grant, which is all the
  // rules give a browser. Resolves when the server has it, so the panel can
  // say a refusal. Dead in a production build (WA_SANDBOX).
  function simSetContacts(patch) {
    if (!WA_SANDBOX || !on || !patch) return Promise.resolve(false);
    const clean = {};
    Object.keys(patch).forEach(function (k) { if (isPathKey(k)) clean[k] = patch[k]; });
    if (!Object.keys(clean).length) return Promise.resolve(false);
    return update(ref(db, "waContacts"), clean).then(function () { return true; });
  }
  function saveTemplates(next) {
    if (!templatesLoaded.current) {
      console.warn("[SAFE] Refused to write templates — initial read has not completed yet.");
      return;
    }
    setTemplates(next);
    writeWithRev("templates", next, templatesRevRef);
  }

  // ── Inbox handlers ──────────────────────────────────────────────────────────
  // v19.0.0: what a send through the server ended as, and who says it, for all
  // three ways of sending (lib/wa-send-outcome.js). `say(text, failed)` is the
  // reply box's, for the chat the message was sent from; where that chat is not
  // on screen, the strip says it with the guest's name. The box is also where it
  // is READ: the strip is behind the inbox, and inert while it is open.
  function tellSend(phoneKey, say) {
    return sayOrStrip(say, function (text) {
      if (!setWriteWarning) return;
      const conv = conversationsRef.current.find(function (c) { return c.phoneKey === phoneKey; });
      setWriteWarning("WhatsApp to " + conversationName(conv || { phoneKey: phoneKey }, bookings, contactsRef.current).title + ": " + text);
    });
  }
  // handleSendReply — two paths:
  //   BACKEND mode (production; a toggle in the Sim panel): POST /api/wa-send
  //   with the staff's Firebase ID token. The SERVER appends the message +
  //   updates the conversation; this client just waits for the listener echo.
  //   How it ended is said by `tellSend`.
  //   CLIENT mode (the sandbox's default): the original mock — append locally
  //   with status "sending", update the conversation, flip to "delivered" after
  //   800ms to fake the provider round-trip.
  function handleSendReply(phoneKey, rawText, say) {
    // v18.0.0 phase 6 (CT-WA-06): capped here rather than in the mock branch, so
    // the server path sends the same string this one would have stored. The
    // server caps again at its own boundary — it takes requests this client is
    // not the only source of.
    const text = capOutbound(rawText);
    // `sendsViaServer()`, NOT `backendEnabled()`. The latter is hard-false
    // outside the sandbox, so this branch was unreachable in production and
    // every reply fell through to the mock below — appended locally and marked
    // "delivered" 800ms later, for a guest who received nothing. See the note
    // on `sendsViaServer` in lib/wa-backend.js.
    // v18.10.0 (/code-review): the server path resolves whether the message
    // went. A refused send stores nothing, so there is no failed bubble to
    // Retry, and the composer puts the text back in the box (ReplyComposer's
    // send). The mock path below needs none: its failure is a bubble.
    if (sendsViaServer()) return finishSend(sendViaBackend(phoneKey, text), tellSend(phoneKey, say));
    const msgId = "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const ts = Date.now();
    const msg = { id: msgId, direction: "out", text, ts, status: "sending", isAutoAck: false, channel: "whatsapp" };
    appendMessage(phoneKey, msg);
    patchConversation(phoneKey, function (c) {
      const patch = { lastMessageAt: ts, lastMessageSnippet: snippet(text) };
      if (replyUnarchives(c)) { patch.archived = false; patch.archivedAt = null; } // auto-unarchive on send
      return patch;
    });
    // Mock provider round-trip. A one-shot simulated failure (simFailNextSend)
    // resolves to "failed" so the failed-bubble + Retry affordance is testable.
    const willFail = failNextSendRef.current;
    failNextSendRef.current = false;
    setTimeout(() => {
      patchMessage(phoneKey, msgId, { status: willFail ? "failed" : "delivered" });
    }, 800);
  }
  // handleResend: retry a send that failed.
  //
  // The mock half (flip to "sending", then "delivered" 800ms later) is a SANDBOX
  // affordance and stays one, because a retry that always succeeds is only
  // meaningful against a failure the sandbox invented (`simFailNextSend`). Left
  // unconditional it did in production what `handleSendReply` did: reported a
  // delivery that never happened, on the one control a member of staff reaches
  // for precisely BECAUSE the first attempt failed.
  //
  // Where sends go through the server, so does a retry: re-post the original
  // text and let the server own the outcome. It appends a new message and the
  // listener echoes it, so the failed bubble is deliberately left alone rather
  // than being rewritten to a status this client cannot know.
  //
  // v19.0.0: one at a time per message. Nothing on screen changes while a retry
  // is on its way, which can be as long as WhatsApp takes to answer, and a second
  // press meanwhile sent the customer the same text again.
  const resendsRef = useRef({});
  function handleResend(phoneKey, msgId, say) {
    if (sendsViaServer()) {
      const list = messagesMapRef.current[phoneKey] || [];
      const prev = list.find(function (m) { return m && m.id === msgId; });
      // A photo or a PDF is not re-sent from here: its `text` is the caption
      // or the label "Photo", and re-posting that would send the WORD to the
      // customer. MessageBubble offers no Retry on one; staff attach it again.
      if (!prev || !prev.text || prev.media) return;
      const key = phoneKey + "/" + msgId;
      if (resendsRef.current[key]) return;
      resendsRef.current[key] = true;
      finishSend(sendViaBackend(phoneKey, prev.text), tellSend(phoneKey, say))
        .finally(function () { delete resendsRef.current[key]; });
      return;
    }
    patchMessage(phoneKey, msgId, { status: "sending" });
    setTimeout(() => { patchMessage(phoneKey, msgId, { status: "delivered" }); }, 800);
  }
  function simFailNextSend() { failNextSendRef.current = true; }

  // handleSendMedia — a photo or a PDF, with the typed text as its caption
  // (v18.8.0). Server-only: the client-side mock has no file store, so the
  // composer offers the paperclip only where `sendsViaServer()` (see the
  // returned `sendMedia`). Answers whether it went, as a text send does: the
  // composer keeps the file until it has, so sending again is one tap.
  function handleSendMedia(phoneKey, blob, meta, say) {
    return finishSend(sendMediaViaBackend(phoneKey, blob, meta), tellSend(phoneKey, say));
  }

  // A manager's approval runs a door again seconds after the tap, so the four below
  // take the conversation as it is THEN (v19.0.0 /code-review: they went on with the
  // tapped one, and Accept opened the form on a draft the guest had since changed).
  // What they hand `refused` as `gone` says first whether there is still something to
  // do. The mirror, not the state: a closure made at the tap reads it too.
  function asItIs(conv) {
    return (conv && conversationsRef.current.find(function (c) { return c.phoneKey === conv.phoneKey; })) || null;
  }
  // App's Add to waitlist, which writes at once.
  function draftGone(conv) { return requestGone(conv, asItIs(conv), true); }

  // handleAcceptDraft: close inbox, pre-fill the booking form from the draft,
  // flag draftSourceRef so doSave flips the conversation on success, and set
  // returnToInboxKey so closing the form returns to the WA module.
  // v18.8.0 phase 8: `over.time` opens the form at another time (a time chip
  // on the draft card), and the fields come from `draftPrefill`
  // (lib/draft-check.js), the rule the card's Add to waitlist reads too: the
  // name is the draft's, the customer's or the WhatsApp profile's, the phone the conversation's with
  // its "+", the seating indoor/outdoor or "auto".
  function handleAcceptDraft(tapped, over) {
    const conv = asItIs(tapped);
    if (!conv || !conv.draftData) return;
    // A time chip is an offer on the request it was drawn for.
    if (over && !sameRequest(tapped, conv)) over = null;
    const p = draftPrefill(conv, bookings, contactsRef.current, tagList);
    const date = p.date;
    const time = (over && over.time) || p.time;
    // v18.3.5: through App's `openNew`, which asks `bookingCreate` and clears a
    // waitlist entry left pending by a form closed unsaved (Save would have
    // taken that entry off the waitlist for this booking). Refused: nothing
    // below runs, and the inbox stays open under the refusal (v19.0.0 phase 10:
    // or under the question to a manager, whose yes runs this whole function
    // again, as the two edit doors below do).
    if (!openNew(Object.assign({}, EMPTY_FORM, { name: p.name, phone: p.phone, date, time, size: p.size, preference: p.preference, notes: p.notes, tags: p.tags, status: "confirmed", customDur: null, manualTables: [], preferredTables: [], returnOf: null }), { again: later("waAccept", conv, over), gone: function () { return requestGone(conv, asItIs(conv)); } })) return;
    draftSourceRef.current = conv.phoneKey;
    setReturnToInboxKey(conv.phoneKey);
    setShowInbox(false); setViewDate(date);
  }
  // completeDraftAccept: flips the conversation a new booking's draft came from
  // to accepted + links it.
  //
  // v18.4.8: in two steps. `takeDraftSource()` at the DISPATCH reads and clears
  // the ref, and `completeDraftAccept(bookingId, phoneKey)` runs when the
  // booking has LANDED (the write's `onLanded`). It ran at the dispatch, so a
  // booking that was then discarded left a conversation marked accepted and
  // linked to a booking that does not exist. The key is taken at the dispatch
  // because the ref can name another conversation by the time a write lands.
  function takeDraftSource() {
    const phoneKey = draftSourceRef.current;
    draftSourceRef.current = null;
    return phoneKey;
  }
  function completeDraftAccept(bookingId, phoneKey) {
    if (!phoneKey) return;
    // Clearing acceptedBadgeDismissedAt is what makes the "Booking confirmed"
    // banner reliably show for THIS acceptance. The stamp used to be set only by
    // a deliberate ✕, so a stale one was rare; now the 10s auto-dismiss sets it
    // every single time, and without this a conversation that was accepted once
    // before (then re-drafted by a later message or a manual re-check) would
    // silently skip its confirmation the second time round.
    patchConversation(phoneKey, { draftStatus: "accepted", acceptedBookingId: bookingId, acceptedBadgeDismissedAt: null });
  }

  // linkBookingByPhone: a booking created MANUALLY (the + New form, not via
  // Accept & open) whose phone matches an existing WhatsApp conversation links
  // itself there — the conversation window then shows the LinkedBookingCard.
  // Called from the new booking's `onLanded` (v18.4.8), AFTER completeDraftAccept
  // (whose patch lands in conversationsRef synchronously, so the early-return
  // below also covers "this save WAS the draft accept").
  // Rules: never overwrite an existing link; a PENDING draft also flips to
  // "accepted" — the manual booking fulfils the request, and leaving the draft
  // pending would invite a duplicate Accept & open for the same customer.
  function linkBookingByPhone(bookingId, phone) {
    const key = normalizePhone(phone);
    if (!key || key === "+") return;
    const conv = conversationsRef.current.find(function (c) { return c.phoneKey === key; });
    if (!conv || conv.acceptedBookingId) return;
    const patch = { acceptedBookingId: bookingId };
    // Same reset as completeDraftAccept — this path also flips the conversation
    // to "accepted", so it owes the banner the same clean slate.
    if (conv.draftStatus === "parsed") { patch.draftStatus = "accepted"; patch.acceptedBadgeDismissedAt = null; }
    patchConversation(key, patch);
  }

  function handleDismissDraft(phoneKey) {
    patchConversation(phoneKey, { draftStatus: "dismissed" });
  }
  function handleMarkRead(phoneKey) {
    patchConversation(phoneKey, { unread: false });
  }
  // The big "Booking confirmed" banner ✕. Stamps a dismissal time; the banner
  // reappears on a new inbound message (inbound clears the stamp — both the
  // simulator and the backend webhook do).
  function handleDismissAcceptedBadge(phoneKey) {
    patchConversation(phoneKey, { acceptedBadgeDismissedAt: Date.now() });
  }
  // "✓ Mark as handled" on an intent banner. Stamps intentHandledAt = now and
  // clears the per-conversation collapse so a fresh request shows expanded.
  function handleMarkIntentHandled(phoneKey) {
    patchConversation(phoneKey, { intentHandledAt: Date.now() });
    clearCollapseSection(phoneKey, "intent");
  }
  // §7 decision (2026-06-13): cancelling the LINKED booking auto-handles a
  // pending cancel-intent banner — the action IS the handling, no second click.
  // Called from doCancelBooking (App.jsx) after the save, so it covers BOTH the
  // WA-initiated flow (LinkedBookingCard → confirmCancel) and a cancel of the
  // same booking from the main list — either way the customer's request is
  // fulfilled. Gating mirrors the banner's own show condition, so a banner
  // that isn't showing never gets a phantom stamp.
  function autoHandleCancelIntent(bookingId) {
    const conv = conversationsRef.current.find(function (c) { return c.acceptedBookingId === bookingId; });
    if (!conv || !conv.draftData || conv.draftData.intent !== "cancel") return;
    if (intentBannerVisible(conv)) handleMarkIntentHandled(conv.phoneKey); // same gate the banner renders with
  }

  // ── v18.16.0: a moved booking's new time, drafted in its guest's chat ───────
  // Called where a re-time is KNOWN to have landed (App's `saveMove` for a time
  // drag, `doSaveEdit`'s `onLanded` for the form), never at a dispatch: a held or
  // refused write must not leave "we've moved your booking" in a reply box. What
  // to do is `movedReplyPlan` (lib/whatsapp.js); this holds the refs and the store.
  // → "drafted" | "drafted-back" | "closed" | null
  // `to` is `movedSlot`'s answer, which carries the slot the booking left
  // (`to.from`): a move back to where the guest already knows the booking to be
  // takes this session's unsent draft away, as an Undo of the move does, and
  // says nothing (`withdraw`).
  //
  // `bookingsRef`: the callback runs after the server answers, from a closure of
  // the render that dispatched the write, whose `bookings` is the list BEFORE it.
  // The plan asks what the booking says NOW, so an Undo that lands first drafts
  // nothing.
  const bookingsRef = useRef(bookings);
  useEffect(function () { bookingsRef.current = bookings; }, [bookings]);
  // bookingId → the plan's answer ({phoneKey, text, to, prev}): what this session
  // put in a box, so Undo can take back exactly that and a second move can
  // replace it. A ref: nothing renders it.
  const movedDraftsRef = useRef({});
  function draftMovedReply(bookingId, to) {
    const plan = movedReplyPlan({
      on: on, conversations: conversationsRef.current, bookingId: bookingId, to: to, from: to && to.from,
      booking: bookingsRef.current.find(function (b) { return b.id === bookingId; }),
      textOf: function (key) { return draftTextOf(uid, key); },
      mine: movedDraftsRef.current[bookingId], now: Date.now(),
    });
    if (!plan || plan === "closed") return plan;
    if (plan.withdraw) {
      setReplyDraft(uid, plan.phoneKey, "");
      delete movedDraftsRef.current[bookingId];
      rearchiveMoved(plan.phoneKey, plan.rearchive);
      return null;
    }
    setReplyDraft(uid, plan.phoneKey, plan.text);
    movedDraftsRef.current[bookingId] = plan;
    // v18.16.0 (follow-up, Patryk): a draft in an archived chat brings the chat
    // back to the Inbox, as a sent reply does (`bringBack`, movedReplyPlan).
    if (plan.bringBack) {
      patchConversation(plan.phoneKey, { archived: false, archivedAt: null });
      return "drafted-back";
    }
    return "drafted";
  }
  // …and when that draft is taken away again, the chat goes back to Archived, at
  // the place it had there (`back.archivedAt`), unless it is there already:
  // somebody archived it since, and their archivedAt stands.
  function rearchiveMoved(phoneKey, back) {
    if (!back) return;
    const conv = conversationsRef.current.find(function (c) { return c.phoneKey === phoneKey; });
    if (!conv || conv.archived) return;
    patchConversation(phoneKey, { archived: true, archivedAt: back.archivedAt || Date.now() });
  }
  // An Undo on that booking, with the booking as it was put back. Whether the
  // draft goes, stays or gives way to the one before it is `movedReplyUndo`
  // (lib/whatsapp.js): an Undo of something else leaves the move's draft alone.
  function undoMovedReply(bookingId, restored) {
    const mine = movedDraftsRef.current[bookingId];
    const back = movedReplyUndo(mine, mine ? draftTextOf(uid, mine.phoneKey) : "", restored);
    if (!back) return;
    if (back.mine) movedDraftsRef.current[bookingId] = back.mine; else delete movedDraftsRef.current[bookingId];
    if (typeof back.text === "string") setReplyDraft(uid, mine.phoneKey, back.text);
    rearchiveMoved(mine.phoneKey, back.rearchive);
  }

  // ── Archive / unarchive / delete ────────────────────────────────────────────
  function handleArchive(phoneKey) {
    const conv = conversations.find((c) => c.phoneKey === phoneKey);
    if (!conv) return;
    const today = todayStr();
    if (conv.acceptedBookingId) {
      const booking = bookings.find((b) => b.id === conv.acceptedBookingId);
      const isUpcoming = booking && booking.date && booking.date >= today && booking.status !== "cancelled" && booking.status !== "completed";
      if (isUpcoming) { setConfirmArchive(phoneKey); return; } // warn before archiving an upcoming linked booking
    }
    doArchive(phoneKey);
  }
  function doArchive(phoneKey) {
    patchConversation(phoneKey, { archived: true, archivedAt: Date.now() });
  }
  // v18.9.0: Restore also undoes "Not a customer", whichever door it comes
  // through (the header's Customer again, the R key, a bulk Restore): a muted
  // conversation in the Inbox would take messages and never say so.
  function handleUnarchive(phoneKey) {
    patchConversation(phoneKey, { archived: false, archivedAt: null, muted: null });
  }
  // v18.9.0 — "Not a customer" (a supplier, the gestor, a friend): archived and
  // MUTED, so its next message is stored and nothing else happens (no
  // auto-reply, no parse, no unread, it stays in Archived; processInbound on
  // the server, simulateInbound in the sandbox). Read too, so it leaves the
  // unread count at once. Undone by Restore, which the header names "Customer
  // again" for a muted conversation.
  function handleMute(phoneKey) {
    patchConversation(phoneKey, { muted: true, archived: true, archivedAt: Date.now(), unread: false });
  }
  function handleDeleteConversation(phoneKey) { setConfirmDeleteConv(phoneKey); }
  // Auto-archive on completion (settings/whatsapp.autoArchiveOnComplete, default
  // ON). Once a conversation's LINKED booking reaches "completed" the visit is
  // over, so the thread drops out of the inbox on its own.
  //
  // `autoArchivedBookingId` is what makes a manual Restore STICK: without a
  // stamp this effect re-runs on the next bookings/conversations snapshot and
  // instantly re-archives whatever staff just restored. Keying the stamp on the
  // booking id (not a bare boolean) means a LATER booking linked to the same
  // conversation still auto-archives when it completes in turn.
  //
  // GATED ON THE MODULE (v18.0.0 phase 5 review). It used to be ungated, on the
  // reasoning that "every conversation came from the gated listener, so the
  // array is empty otherwise and the loop is a no-op". That is true of a
  // BUILD-TIME constant, which never changes, and false of a runtime switch:
  // turning WhatsApp off detaches the listener but leaves `conversations`,
  // `waSettings` and `conversationsLoaded` holding their last values, so a later
  // `bookings` change re-ran this and wrote `archived` to a conversation for a
  // module the restaurant had just switched off. Phase 4's rule is that off
  // means EVERY surface, and a WRITE is the surface that matters most.
  //
  // `autoArchiveSince` (settings/whatsapp) is the cutoff that keeps this from
  // sweeping the backlog: on the first load after the feature ships, EVERY
  // conversation linked to an already-completed booking would otherwise archive
  // itself in one unattended burst. A booking only qualifies once its own
  // `updatedAt` — the per-booking CAS stamp, bumped by the write that completed
  // it — is at or after the epoch. Until the epoch is established (0) nothing
  // is archived at all, so a device that loads before the stamp lands does
  // nothing rather than guessing.
  useEffect(function () {
    if (!on) return;
    if (!waSettings || waSettings.autoArchiveOnComplete === false) return;
    if (!waSettings.autoArchiveSince) return; // epoch not established yet
    if (!conversationsLoaded.current) return;
    conversations.forEach(function (c) {
      if (!c || !c.acceptedBookingId || c.archived) return;
      if (c.autoArchivedBookingId === c.acceptedBookingId) return; // already did this one — a manual restore wins
      const b = bookings.find(function (x) { return x.id === c.acceptedBookingId; });
      if (!b || b.status !== "completed") return;
      if (!(Number(b.updatedAt) >= waSettings.autoArchiveSince)) return; // completed before the feature existed here
      patchConversation(c.phoneKey, {
        archived: true,
        archivedAt: Date.now(),
        autoArchivedBookingId: c.acceptedBookingId,
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- patchConversation is new each render; watching it would re-run this sweep on every render
  }, [on, bookings, conversations, waSettings]);
  // ── Bulk actions (multi-select) ──────────────────────────────────────────────
  // Loop the existing single-key primitives (patchConversation is per-key
  // update()-semantics, so a loop is safe). Bulk archive deliberately uses
  // doArchive directly (NOT handleArchive) to skip the per-item "upcoming linked
  // booking" warning — N popups would be unusable. Bulk delete's confirm is
  // owned by the caller (InboxPanel), so these just execute.
  function bulkArchive(keys) { (keys || []).forEach((k) => doArchive(k)); }
  function bulkUnarchive(keys) { (keys || []).forEach((k) => handleUnarchive(k)); }
  // v18.8.0 /code-review: Delete and bulk delete are ONE write per press, the
  // conversation rows and their messages together (`conversationDeletePatch`).
  // They were two `set(null)`s (`removeConversation`, `removeMessages`, gone),
  // and messages whose row was gone could be reached by nothing: the inbox and
  // the nightly prune both find a thread through its row. Guarded on the
  // CONVERSATIONS read, not a per-key messages one: the messages of a thread
  // nobody has open were never read, and a delete cannot write stale data
  // over real data, which is what a loaded guard is for.
  function deleteConversations(keys) {
    if (!conversationsLoaded.current) return;
    const patch = conversationDeletePatch(keys);
    if (!Object.keys(patch).length) return;
    const gone = new Set(keys);
    const arr = conversationsRef.current.filter(function (c) { return !gone.has(c.phoneKey); });
    if (arr.length !== conversationsRef.current.length) { conversationsRef.current = arr; setConversations(arr); }
    if (Object.keys(messagesMapRef.current).some(function (k) { return gone.has(k); })) {
      const nextMap = Object.assign({}, messagesMapRef.current);
      gone.forEach(function (k) { delete nextMap[k]; });
      messagesMapRef.current = nextMap;
      setMessagesMap(nextMap);
    }
    update(ref(db), patch).catch(function (err) { console.error("[wa] delete failed", err); });
  }
  function bulkDeleteConversations(keys) { deleteConversations(keys); }
  function doDeleteConversation(phoneKey) {
    deleteConversations([phoneKey]);
    setConfirmDeleteConv(null);
  }

  // handleCancelLinkedBooking: route through the existing confirmCancel overlay
  // so cancelling here looks identical to cancelling from the booking form.
  function handleCancelLinkedBooking(conv) {
    if (!conv || !conv.acceptedBookingId) return;
    setReturnToInboxKey(conv.phoneKey);
    setShowInbox(false);
    setConfirmCancel(conv.acceptedBookingId);
  }
  // handleOpenLinkedBooking: open the linked booking in the form for editing.
  function handleOpenLinkedBooking(tapped) {
    const conv = asItIs(tapped);
    if (!conv || !conv.acceptedBookingId) return;
    const booking = bookings.find((b) => b.id === conv.acceptedBookingId);
    if (!booking) return;
    // v18.3.5: App's `openEdit` (it asks `bookingEdit`, and opens the table's
    // draft, as this did by hand).
    if (!openEdit(booking, undefined, { again: later("waOpenLinked", conv), gone: function () { return linkGone(conv, asItIs(conv)); } })) return;
    setReturnToInboxKey(conv.phoneKey);
    setShowInbox(false); setViewDate(booking.date || todayStr());
  }

  // handleApplyModify: a customer "modify" request — open the LINKED booking in
  // the edit form, pre-filled with the parsed requested changes (date/time/size
  // from draftData, falling back to the booking's current values). Mirrors
  // handleOpenLinkedBooking but overlays the parse, so the staff reviews + taps
  // Save (the optimizer/conflict checks then run with a confirmation step). The
  // intent banner stays until "Mark as handled" — applying isn't auto-handling.
  function handleApplyModify(tapped) {
    const conv = asItIs(tapped);
    if (!conv || !conv.acceptedBookingId) return;
    const booking = bookings.find((b) => b.id === conv.acceptedBookingId);
    if (!booking) return;
    // The booking's own draft with the requested changes on top (`openEdit`),
    // so a field the request does not mention keeps its value.
    const changes = modifyChanges(conv.draftData, booking, tagList);
    if (!openEdit(booking, changes, { again: later("waApplyModify", conv), gone: function () { return linkGone(conv, asItIs(conv), true); } })) return;
    modifyApplyRef.current = { phoneKey: conv.phoneKey, bookingId: booking.id };
    setReturnToInboxKey(conv.phoneKey);
    setShowInbox(false); setViewDate(changes.date);
  }
  // completeModifyApply(bookingId, ok): called from doSave's edit-success path.
  // When this edit was started via "Apply changes" (modifyApplyRef matches) AND
  // the write actually saved (ok), mark the modify request handled — so applying
  // the change resolves the banner without a second click. A held/failed write
  // (ok===false) does NOT auto-handle (we never claim handled for an unpersisted
  // change); the ref clears either way so a later unrelated edit can't re-fire.
  function completeModifyApply(bookingId, ok) {
    const r = modifyApplyRef.current;
    if (!r || r.bookingId !== bookingId) return;
    modifyApplyRef.current = null;
    if (ok) handleMarkIntentHandled(r.phoneKey);
  }

  // ── Manual LLM re-check (the ⟳✓ button in the conversation header) ──────────
  // The staff-initiated counterpart of the automatic per-message parse, for when
  // that missed something. The server re-reads the recent thread (both
  // directions) and applies the result through the SAME applyParse the webhook
  // uses, so a re-check produces exactly the draft/banner an inbound would have.
  //
  // `parsing` is flipped on here so the existing "Reading the message…"
  // indicator covers the round-trip; the server's applyParse clears it on
  // success, and the catch clears it on failure — it can never get stuck.
  // Resolves to the server's { intent, updated } so the caller can say whether
  // anything actually changed.
  //
  // The in-flight guard lives HERE, keyed by phoneKey, not in ConversationView:
  // that component is recycled across threads, so its "running" state is wiped
  // by a switch and a user who switched away and back could fire a second
  // Gemini call while the first was still open — two parses racing to applyParse
  // the same conversation, and two billed requests. A repeat call now joins the
  // promise already in flight instead of starting another.
  const recheckInFlightRef = useRef({});
  function recheckConversation(phoneKey) {
    if (!phoneKey) return Promise.resolve(null);
    const existing = recheckInFlightRef.current[phoneKey];
    if (existing) return existing;
    patchConversation(phoneKey, { parsing: true, parsingAt: Date.now() });
    const p = recheckViaBackend(phoneKey).catch(function (e) {
      patchConversation(phoneKey, { parsing: null, parsingAt: null });
      throw e;
    });
    recheckInFlightRef.current[phoneKey] = p;
    // Clear the slot whichever way it settles; the caller still sees p's result.
    p.then(function () { delete recheckInFlightRef.current[phoneKey]; },
      function () { delete recheckInFlightRef.current[phoneKey]; });
    return p;
  }

  // Dev-only hard reset for the simulator: clear BOTH WA nodes (bypasses the
  // empty-array guard on purpose — this is an explicit "clear the sandbox"
  // action, not an accidental effect write). Never wired outside the DEV-gated
  // simulator surface.
  //
  // v17.16.8: this deletes PER KEY and no longer nulls the two nodes. A
  // whole-node `set(…, null)` is exactly the CT-2A-06 capability that v17.16.7
  // closed by deleting the root .write grant, and the rules on main grant these
  // two nodes at `$phoneKey` precisely so that the wipe stays denied while the
  // per-conversation writes and deletes keep working. Granting the wipe back
  // for these two would have spent that fix.
  //
  // ONE root-level multi-path update, not a loop of sets: RTDB applies it
  // atomically, so the simulator cannot leave half a conversation behind, and
  // each leaf is evaluated against `$phoneKey`'s own rule. The key union is
  // taken from BOTH refs — a conversation can have no messages yet, and a
  // message subtree can outlive its conversation row. v18.8.0: the messages
  // ref holds only the WATCHED keys now, so a message subtree whose
  // conversation row is already gone is no longer seen here. Since the
  // /code-review every delete in the app removes both halves in ONE write
  // (`conversationDeletePatch`), and the prune deletes a thread's messages
  // before its row, so the app no longer makes such a subtree. One made
  // before is reached by neither this nor the prune, which walks rows.
  //
  // The keys are the SNAPSHOT keys, never `c.phoneKey`. That field is what the
  // listener groups rows BY, and it comes out of each row's body, so it can
  // disagree with the key the row is stored under — the backend writes at
  // sanitizeKey(phoneKey). Building a path from it deletes something that does
  // not exist and silently leaves the real row behind, which is the "it does
  // not fail, it re-targets" hazard api/_lib/rtdb.js's own header describes.
  // Snapshot keys also cover rows the listener DROPPED (it skips any body with
  // no phoneKey field) — a hard reset has to clear those too.
  //
  // Known and accepted: this clears what the listeners have seen, so calling it
  // before the first snapshot lands is a no-op where the old whole-node null
  // was unconditional. The button lives inside the DEV-gated simulator, which
  // only renders once the inbox has data.
  function clearAllWaData() {
    const keys = new Set([
      ...conversationKeysRef.current,
      ...Object.keys(messagesMapRef.current || {}),
    ]);
    const patch = conversationDeletePatch([...keys]);
    if (!Object.keys(patch).length) return;
    update(ref(db), patch).catch(function () {});
  }

  // eraseConversation(phoneKey) — v18.3.1: the WhatsApp half of "Delete
  // customer & all data" (SECURITY.md §3). One atomic update nulls
  // conversations/<key> and messages/<key>; since v18.9.0 a second one nulls
  // waContacts/<key>, apart on purpose (`contactDeletePatch`: one refused path
  // refuses a whole multi-path update, and the rules for that node reach a
  // database after the app does).
  //
  // Deliberately NOT gated on the loaded refs the savers above check, and not on
  // the module being on: those gates stop a stale device WRITING data over real
  // data, and a delete of one guest's key cannot do that. An erasure that
  // waited for the listeners would do nothing while WhatsApp is switched off,
  // which is exactly when a guest's old chats are forgotten. The key is the
  // customer's normalised phone, which is what the backend stores under
  // (inbound-core's normalizePhone, then sanitizeKey, a no-op on "+" and
  // digits). `isPhoneKey` refuses "+" and anything that is not a key, so a
  // phone-less guest erases nothing here.
  function eraseConversation(phoneKey) {
    if (!isPhoneKey(phoneKey)) return;
    const arr = conversationsRef.current.filter(function (c) { return c.phoneKey !== phoneKey; });
    if (arr.length !== conversationsRef.current.length) { conversationsRef.current = arr; setConversations(arr); }
    conversationKeysRef.current = conversationKeysRef.current.filter(function (k) { return k !== phoneKey; });
    if (messagesMapRef.current[phoneKey]) {
      const nextMap = Object.assign({}, messagesMapRef.current);
      delete nextMap[phoneKey];
      messagesMapRef.current = nextMap;
      setMessagesMap(nextMap);
    }
    // v18.9.0: and the MGT copy of the phone's contact for the number (Patryk,
    // 2026-10-15). The confirm tells staff to delete it from the phone too:
    // MGT cannot, and the phone is the master, so an edit there brings it back.
    if (contactsRef.current[phoneKey]) {
      const nextContacts = Object.assign({}, contactsRef.current);
      delete nextContacts[phoneKey];
      contactsRef.current = nextContacts;
      setContacts(nextContacts);
    }
    update(ref(db), conversationDeletePatch([phoneKey])).catch(function (err) { console.error("[wa] erase failed for one guest", err); });
    update(ref(db), contactDeletePatch([phoneKey])).catch(function (err) { console.error("[wa] contact erase failed for one guest", err); });
  }

  const unreadCount = conversations.filter((c) => c.unread && !c.archived && !c.muted).length;

  return {
    // data
    conversations, messagesMap, templates,
    // v18.9.0: the phone's synced contacts and the Business-app link
    contacts, waLink,
    // savers (used by the simulator core — keyed shape, Phase 1b)
    patchConversation, upsertConversation, appendMessage, patchMessage,
    saveTemplates, clearAllWaData, eraseConversation,
    // v18.8.0: the per-conversation listener seam, and the simulator's writer
    watchMessages, simAppendMessage, simSetContacts,
    // derived
    unreadCount,
    // draft seam (doSave calls completeDraftAccept, then linkBookingByPhone)
    draftSourceRef, takeDraftSource, completeDraftAccept, linkBookingByPhone,
    // handlers
    handleSendReply, handleResend, simFailNextSend,
    // null where a send does not go through the server (the sandbox's client
    // mock), which is what hides the paperclip there.
    sendMedia: sendsViaServer() ? handleSendMedia : null,
    handleAcceptDraft, handleDismissDraft, handleMarkRead, draftGone,
    handleDismissAcceptedBadge, handleMarkIntentHandled, autoHandleCancelIntent,
    // v18.16.0: a moved booking's new time, drafted in its guest's chat
    draftMovedReply, undoMovedReply,
    recheckConversation,
    handleArchive, doArchive, handleUnarchive, handleMute,
    handleDeleteConversation, doDeleteConversation,
    bulkArchive, bulkUnarchive, bulkDeleteConversations,
    handleCancelLinkedBooking, handleOpenLinkedBooking, handleApplyModify, completeModifyApply,
  };
}
