// @vitest-environment happy-dom
// tests/use-whatsapp.test.js — v19.3.0 (#14)
//
// `useWhatsApp` RUN on the real Firebase SDK and the restaurant's own rules
// (tests/CLAUDE.md, "The saving hooks are RUN"). A conversation has two writers, this app
// and the server that takes Meta's messages, so what a tap may write is the field it
// changed and nothing beside it.

import { describe, it, expect, vi } from "vitest";
import { firebase } from "./memory-db.js";
import { bench, happens, mountHook, pass } from "./hook-rig.js";
import { booking } from "./memory-cases.js";
import { useWhatsApp } from "../src/hooks/useWhatsApp.js";
import { DEFAULT_TEMPLATES } from "../src/lib/whatsapp.js";
import { NOT_LOADED_TEXT } from "../src/lib/dbError.js";
import { setBackendEnabled } from "../src/lib/wa-backend.js";
import { DEFAULT_TAG_LIST } from "../src/lib/tags.js";

vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);

const NOW = new Date(2027, 0, 15, 18, 0).getTime();
const TODAY = "2027-01-15";
const MIN = 60 * 1000;
const b = bench(new Date(NOW));
const ANA = "+34600111222", BEN = "+34600333444";
const chat = (phoneKey, extra) => ({ phoneKey, customerName: phoneKey === ANA ? "Ana" : "Ben", lastMessageAt: NOW - MIN, lastMessageSnippet: "Hola", unread: true, archived: false, ...extra });
const msg = (id, ago, extra) => ({ id, direction: "in", text: id, ts: NOW - ago * MIN, ...extra });
const TREE = {
  conversations: { [ANA]: chat(ANA), [BEN]: chat(BEN, { unread: false }) },
  messages: { [ANA]: { a2: msg("a2", 1), z1: msg("z1", 5) }, [BEN]: { n1: msg("n1", 9) } },
  waContacts: { [ANA]: { name: "Ana P." } },
  templates: [{ id: "t1", name: "Hi", body: "Hello" }], templatesRev: 3,
};

// What App hands it, and what it was asked to open.
const did = [];
const asked = (what) => (...args) => { did.push([what, ...args]); return true; };
const app = {
  enabled: true, uid: "u1", bookings: [], formOpen: false, tagList: DEFAULT_TAG_LIST,
  waSettings: { autoArchiveOnComplete: true, autoArchiveSince: NOW - 60 * MIN },
  setWriteWarning: asked("warn"), openNew: asked("new"), openEdit: asked("edit"), later: () => null, setViewDate: asked("date"),
  setConfirmCancel: asked("cancel?"), setShowInbox: asked("inbox"), setConfirmArchive: asked("archive?"), setConfirmDeleteConv: asked("delete?"), setReturnToInboxKey: asked("back to"),
};
async function start(args, tree = TREE, how) {
  did.length = 0;
  if (tree) b.server.seed(tree);
  const hook = await mountHook(useWhatsApp, { ...app, ...args }, how);
  await pass(100);
  return hook;
}
const stored = (key = ANA) => b.server.read("conversations/" + key);
const sent = () => b.server.writes.filter((w) => w.uid === "u1").map((w) => (w.ok ? "took " : "refused ") + w.paths.join(" "));
const listening = () => [...b.server.sockets].flatMap((s) => [...s.listens.values()].map((l) => l.path.slice(1)));
const act = async (hook, fn) => { const r = await hook.run(fn); await pass(100); return r; };

describe("the module off", () => {
  it("nothing of WhatsApp is read or written, the templates included", async () => {
    const hook = await start({ enabled: false }, { conversations: TREE.conversations });
    expect([hook.now.conversations, hook.now.unreadCount, listening(), sent()]).toEqual([[], 0, [], []]);
    await hook.render({ enabled: true });
    await pass(100);
    expect([hook.now.conversations.length, sent()]).toEqual([2, ["took templates templatesRev"]]);
  });
});

describe("the conversations", () => {
  it("are read with who is waiting for an answer", async () => {
    const hook = await start(null, { ...TREE, conversations: { ...TREE.conversations, x: chat("+1", { archived: true }), y: chat("+2", { muted: true }) } });
    expect([hook.now.conversations.length, hook.now.unreadCount, hook.now.contacts[ANA].name]).toEqual([4, 1, "Ana P."]);
    await happens(() => b.server.device("api").update("conversations/" + BEN, { unread: true }));
    await pass(100);
    expect(hook.now.unreadCount).toBe(2);
  });

  it("a tap before they are read is refused in words, and writes nothing", async () => {
    did.length = 0;
    b.server.seed(TREE);
    const hook = await mountHook(useWhatsApp, app);
    await hook.run((h) => { h.handleMarkRead(ANA); h.bulkDeleteConversations([ANA]); });
    expect(did).toEqual([["warn", NOT_LOADED_TEXT]]);
    await pass(100);
    expect([stored().unread, sent()]).toEqual([true, []]);
  });

  it("a tap writes its own field, so a message that came in the same moment stays", async () => {
    const hook = await start();
    b.server.latency = 500;
    await hook.run((h) => h.handleMarkRead(ANA));
    expect(hook.now.unreadCount).toBe(0);
    b.server.device("api").update("conversations/" + ANA, { lastMessageSnippet: "Somos 6", lastMessageAt: NOW });
    await pass(2000);
    expect(stored()).toMatchObject({ unread: false, lastMessageSnippet: "Somos 6", lastMessageAt: NOW });
    expect(sent()).toEqual(["took " + ["conversations", ANA, "unread"].join("/")]);
  });

  it("two taps in one moment both count", async () => {
    const hook = await start();
    await act(hook, (h) => { h.handleMarkRead(ANA); h.handleMute(BEN); h.handleDismissDraft(ANA); });
    expect([stored().unread, stored().draftStatus, stored(BEN).muted, stored(BEN).archived]).toEqual([false, "dismissed", true, true]);
  });

  it("archive asks first for a party still to come, and not for one that has left", async () => {
    const linked = { conversations: { [ANA]: chat(ANA, { acceptedBookingId: "a" }), [BEN]: chat(BEN, { acceptedBookingId: "b", autoArchivedBookingId: "b" }) } };
    const hook = await start({ bookings: [booking("a"), booking("b", { status: "completed", updatedAt: NOW })] }, { ...TREE, ...linked });
    await act(hook, (h) => { h.handleArchive(ANA); h.handleArchive(BEN); });
    expect([did, !!stored().archived, stored(BEN).archived, stored(BEN).archivedAt >= NOW]).toEqual([[["archive?", ANA]], false, true, true]);
    await act(hook, (h) => h.handleUnarchive(BEN));
    expect([stored(BEN).archived, stored(BEN).archivedAt]).toEqual([false, undefined]);
  });

  it("a chat goes to the archive when its party has left, once: brought back by hand, it stays", async () => {
    const tree = { ...TREE, conversations: { [ANA]: chat(ANA, { acceptedBookingId: "a" }), [BEN]: chat(BEN, { acceptedBookingId: "old" }) } };
    const seated = booking("a", { status: "seated", updatedAt: NOW });
    const before = booking("old", { status: "completed", updatedAt: NOW - 90 * MIN });   // before the switch existed here
    const hook = await start({ bookings: [seated, before] }, tree, { strict: true });
    expect(sent()).toEqual([]);
    await hook.render({ bookings: [{ ...seated, status: "completed", updatedAt: NOW + 1 }, before] });
    await pass(100);
    expect([stored().archived, stored().autoArchivedBookingId, stored(BEN).archived]).toEqual([true, "a", false]);
    await act(hook, (h) => h.handleUnarchive(ANA));
    await hook.render({ bookings: [{ ...seated, status: "completed", updatedAt: NOW + 2 }, before] });
    await pass(100);
    expect(stored().archived).toBe(false);
  });

  it("deleting takes the chat and its messages; erasing a guest takes the contact too; the others stay", async () => {
    const hook = await start();
    await hook.run((h) => { h.watchMessages(ANA); h.watchMessages(BEN); });
    await pass(100);
    await act(hook, (h) => h.doDeleteConversation(BEN));
    expect([stored(BEN), b.server.read("messages/" + BEN), !!stored(), hook.now.messagesMap[BEN], did.at(-1)]).toEqual([null, null, true, [], ["delete?", null]]);
    await act(hook, (h) => h.eraseConversation("everybody"));
    expect(!!stored()).toBe(true);
    await act(hook, (h) => h.eraseConversation(ANA));
    expect(["conversations", "messages", "waContacts"].map((n) => b.server.read(n))).toEqual([null, null, null]);
    expect([hook.now.conversations, hook.now.contacts]).toEqual([[], {}]);
  });
});

describe("the messages of a chat", () => {
  it("are read while somebody looks, in order, and by two at once with one listener", async () => {
    const hook = await start();
    expect(listening().filter((p) => p.startsWith("messages"))).toEqual([]);
    const [one, two] = await hook.run((h) => [h.watchMessages(ANA), h.watchMessages(ANA)]);
    await pass(100);
    expect(hook.now.messagesMap[ANA].map((m) => m.id)).toEqual(["z1", "a2"]);   // by time, not by key
    expect(listening().filter((p) => p.startsWith("messages"))).toEqual(["messages/" + ANA]);
    await act(hook, () => { one(); one(); });          // let go twice by the same one: still once
    expect(hook.now.messagesMap[ANA].length).toBe(2);
    await act(hook, () => two());
    expect([hook.now.messagesMap[ANA], listening().filter((p) => p.startsWith("messages"))]).toEqual([undefined, []]);
    expect(await hook.run((h) => typeof h.watchMessages("a/b"))).toBe("function");
  });
});

describe("a reply", () => {
  const answered = (status, body) => vi.fn(async () => new Response(JSON.stringify(body), { status }));
  const signedIn = () => { firebase.auth.currentUser.getIdToken = async () => "token"; setBackendEnabled(true); };

  it("goes through the server alone: the app writes no message of its own", async () => {
    signedIn();
    vi.stubGlobal("fetch", answered(200, { ok: true }));
    const hook = await start();
    await act(hook, (h) => h.handleSendReply(ANA, "Hasta luego"));
    const [[url, how]] = fetch.mock.calls;
    expect([url.endsWith("/api/wa-send"), JSON.parse(how.body), how.headers.Authorization, sent()]).toEqual([true, { phoneKey: ANA, text: "Hasta luego" }, "Bearer token", []]);
    vi.unstubAllGlobals();
  });

  it("one that failed is said, with the guest's name when the chat is no longer open", async () => {
    signedIn();
    vi.stubGlobal("fetch", answered(500, { error: "x" }));
    const hook = await start();
    await act(hook, (h) => h.handleSendReply(ANA, "Hasta luego"));
    expect(did.filter((d) => d[0] === "warn")).toEqual([["warn", expect.stringMatching(/^WhatsApp to Ana/)]]);
    vi.unstubAllGlobals();
  });

  it("sent again by two quick presses goes once", async () => {
    signedIn();
    vi.stubGlobal("fetch", answered(200, { ok: true }));
    const hook = await start(null, { ...TREE, messages: { [ANA]: { f: msg("f", 1, { direction: "out", status: "failed", text: "Hola" }) } } });
    await hook.run((h) => { h.watchMessages(ANA); });
    await pass(100);
    await act(hook, (h) => { h.handleResend(ANA, "f"); h.handleResend(ANA, "f"); });
    expect(fetch).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });
});

describe("a request for a table", () => {
  const draft = { draftStatus: "parsed", draftUpdatedAt: NOW - MIN, draftData: { intent: "new_booking", name: "Ana", date: TODAY, time: "20:30", size: 4 } };
  const tree = (extra) => ({ ...TREE, conversations: { [ANA]: chat(ANA, { ...draft, ...extra }), [BEN]: chat(BEN) } });

  it("opens the form filled in, and is accepted only by the booking that was saved from it", async () => {
    const hook = await start(null, tree());
    await act(hook, (h) => h.handleAcceptDraft(h.conversations.find((c) => c.phoneKey === ANA)));
    expect(did[0][0]).toBe("new");
    expect(did[0][1]).toMatchObject({ name: "Ana", date: TODAY, time: "20:30", size: 4, status: "confirmed" });
    expect([did.slice(1).map((d) => d.join(" ")), stored().draftStatus]).toEqual([["back to " + ANA, "inbox false", "date " + TODAY], "parsed"]);
    const key = await hook.run((h) => h.takeDraftSource());
    await act(hook, (h) => h.completeDraftAccept("a", key));
    expect(stored()).toMatchObject({ draftStatus: "accepted", acceptedBookingId: "a" });
    expect(await hook.run((h) => h.takeDraftSource())).toBe(null);
  });

  it("a form closed without saving leaves nothing for the next booking to accept", async () => {
    const hook = await start(null, tree());
    await hook.run((h) => h.handleAcceptDraft(h.conversations.find((c) => c.phoneKey === ANA)));
    await hook.render({ formOpen: true });
    await hook.render({ formOpen: false });
    expect(await hook.run((h) => h.takeDraftSource())).toBe(null);
  });

  it("a booking made by hand for the same phone is linked, and never over another one", async () => {
    const hook = await start(null, tree());
    await act(hook, (h) => { h.linkBookingByPhone("a", "+34 600 111 222"); h.linkBookingByPhone("zz", "+"); });
    expect(stored()).toMatchObject({ acceptedBookingId: "a", draftStatus: "accepted" });
    await act(hook, (h) => h.linkBookingByPhone("other", ANA));
    expect([stored().acceptedBookingId, stored(BEN).acceptedBookingId]).toEqual(["a", undefined]);
  });

  it("asked to cancel: the banner is done once the booking is cancelled, wherever that was done", async () => {
    const hook = await start({ bookings: [booking("a")] }, tree({ acceptedBookingId: "a", draftData: { intent: "cancel" } }));
    await act(hook, (h) => { h.autoHandleCancelIntent("other"); });
    expect(stored().intentHandledAt).toBeUndefined();
    await act(hook, (h) => { h.autoHandleCancelIntent("a"); });
    expect(stored().intentHandledAt).toBeGreaterThanOrEqual(NOW);
  });

  it("asked to change: Apply opens the booking with the change, and only a save marks it done", async () => {
    const hook = await start({ bookings: [booking("a")] }, tree({ acceptedBookingId: "a", draftData: { intent: "modify", size: 6 } }));
    const conv = hook.now.conversations.find((c) => c.phoneKey === ANA);
    await act(hook, (h) => { h.handleApplyModify(conv); h.completeModifyApply("a", false); h.completeModifyApply("a", true); });
    expect([did[0][0], did[0][2], stored().intentHandledAt]).toEqual(["edit", { date: TODAY, time: "20:00", size: 6, preference: "auto" }, undefined]);
    await act(hook, (h) => { h.handleApplyModify(conv); h.completeModifyApply("a", true); });
    expect(stored().intentHandledAt).toBeGreaterThanOrEqual(NOW);
  });

  it("read again: asked once however often it is pressed, and a failure takes the busy mark off", async () => {
    firebase.auth.currentUser.getIdToken = async () => "token";
    vi.stubGlobal("fetch", vi.fn(() => new Promise((r) => { setTimeout(() => r(new Response("{}", { status: 500 })), 200); })));
    const hook = await start(null, tree());
    const failed = [];
    await hook.run((h) => { for (const p of [h.recheckConversation(ANA), h.recheckConversation(ANA)]) p.catch((e) => failed.push(e)); });
    expect(hook.now.conversations.find((c) => c.phoneKey === ANA).parsing).toBe(true);
    await pass(500);
    expect([fetch.mock.calls.length, failed.length, stored().parsing]).toEqual([1, 2, undefined]);
    vi.unstubAllGlobals();
  });
});

describe("the saved replies", () => {
  it("start as the app's own, written once, and are saved with their number", async () => {
    const hook = await start(null, { conversations: TREE.conversations }, { strict: true });
    expect([b.server.read("templatesRev"), Object.values(b.server.read("templates")).length, hook.now.templates.length]).toEqual([1, DEFAULT_TEMPLATES.length, DEFAULT_TEMPLATES.length]);
    await act(hook, (h) => h.saveTemplates([{ id: "x", name: "One", body: "1" }]));
    expect([b.server.read("templatesRev"), hook.now.templates.map((t) => t.id)]).toEqual([2, ["x"]]);
    // Emptied by somebody on purpose: not filled again behind them.
    await act(hook, (h) => h.saveTemplates([]));
    expect([b.server.read("templates"), b.server.read("templatesRev")]).toEqual([null, 3]);
  });
});
