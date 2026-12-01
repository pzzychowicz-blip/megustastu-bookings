// tests/wa-send-outcome.test.js — v19.0.0 (the Vercel review)
//
// A reply sent through the server has THREE endings: it went, it did not, or
// nobody knows. The third was read as the second, so staff were offered a message
// the customer might already have. What each ending says is pure
// (src/lib/wa-send-outcome.js) and run here; so is the request itself
// (src/lib/wa-backend.js), as a production build makes it; and the server's own
// answers (api/_lib/outbound-core.js) are read by the client's code, so the two
// cannot drift. The joining of them, in the hook and the reply box, is read.

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { SENT_NOT_STORED, SEND_UNANSWERED, SEND_DROPPED, sendError, sendFailText, finishSend, sayOrStrip } from "../src/lib/wa-send-outcome.js";

// The server's half below asks the database; nothing here reaches one.
const db = vi.hoisted(() => ({ read: async () => null }));
vi.mock("../api/_lib/rtdb.js", async (orig) => Object.assign({}, await orig(), {
  getConversation: (k) => db.read(k),
  appendMessage: async () => {},
  upsertConversation: async () => {},
}));

const read = (p) => stripComments(readFileSync(new URL("../" + p, import.meta.url), "utf8")).join("\n");

let warned;
beforeEach(() => {
  warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.doUnmock("../src/firebase");
  vi.resetModules();
});

describe("the sentences (Patryk, 2026-11-30)", () => {
  it("are these", () => {
    expect(SEND_UNANSWERED).toBe("WhatsApp didn’t answer, so the message may have reached the customer. Check on the restaurant phone before sending it again.");
    expect(SEND_DROPPED).toBe("The connection dropped, so the message may have reached the customer. If it did, it appears in this chat when the connection is back.");
    expect(SENT_NOT_STORED).toBe("Sent to the customer, but it could not be saved in this thread. Don’t send it again.");
  });
  it("a send that did not go says why, once, and ends in one full stop", () => {
    expect(sendFailText(new Error("no connection"))).toBe("Couldn’t send: no connection.");
    expect(sendFailText(new Error("send failed: (#131047) Re-engagement message"))).toBe("Couldn’t send: (#131047) Re-engagement message.");
    expect(sendFailText(new Error("Send Failed: recipient not on WhatsApp."))).toBe("Couldn’t send: recipient not on WhatsApp.");
    expect(sendFailText(new Error("24h window expired — wait for the customer to message again"))).toBe("Couldn’t send: 24h window expired — wait for the customer to message again.");
    expect(sendFailText(new Error("HTTP 413"))).toBe("Couldn’t send: HTTP 413.");
  });
  it("and is a sentence whatever was thrown", () => {
    for (const e of [undefined, null, {}, new Error(""), new Error("send failed: "), new Error(" . ")]) {
      expect(sendFailText(e)).toBe("Couldn’t send: unknown error.");
    }
  });
  it("one that may have gone never says it did not", () => {
    expect(sendFailText(Object.assign(new Error("WhatsApp did not answer"), { unanswered: true }))).toBe(SEND_UNANSWERED);
    expect(sendFailText(Object.assign(new Error("could not reach the server"), { dropped: true }))).toBe(SEND_DROPPED);
    for (const s of [SEND_UNANSWERED, SEND_DROPPED]) expect(s).not.toMatch(/couldn|failed|not sent/i);
  });
});

describe("sendError: an answer that is not a yes", () => {
  it("a reason is a refusal, at any status", () => {
    for (const status of [400, 401, 403, 404, 410, 413, 429, 500, 502, 503, 504]) {
      const e = sendError(status, { error: "because" });
      expect(e.message, String(status)).toBe("because");
      expect(e.unanswered, String(status)).toBeUndefined();
    }
  });
  it("the server's own \"nobody knows\" is kept, reason or not", () => {
    expect(sendError(504, { error: "WhatsApp did not answer", unanswered: true }).unanswered).toBe(true);
    expect(sendError(504, { unanswered: true }).unanswered).toBe(true);
    // Only the literal: an answer is input.
    expect(sendError(502, { error: "no", unanswered: "yes" }).unanswered).toBeUndefined();
  });
  it("a 5xx with no reason of its own may have gone: a function that died says nothing", () => {
    for (const status of [500, 502, 503, 504]) {
      for (const body of [{}, null, undefined, [], "A server error has occurred", { error: { code: "500", message: "A server error has occurred" } }, { error: "" }]) {
        const e = sendError(status, body);
        expect(e.unanswered, status + " " + JSON.stringify(body)).toBe(true);
        expect(e.message).toBe("HTTP " + status);
      }
    }
  });
  it("a 4xx with none did not: nothing of ours ran", () => {
    for (const status of [400, 401, 403, 404, 413, 429]) {
      const e = sendError(status, {});
      expect(e.unanswered, String(status)).toBeUndefined();
      expect(sendFailText(e)).toBe("Couldn’t send: HTTP " + status + ".");
    }
  });
});

describe("finishSend: whether it went, and what there is to say", () => {
  const run = async (p) => {
    const told = [];
    const went = await finishSend(p, (text, failed) => told.push([text, failed]));
    return { went, told };
  };
  it("it went: nothing is said", async () => {
    for (const r of [{ ok: true, stored: true }, { ok: true }, {}, undefined, null]) {
      expect(await run(Promise.resolve(r))).toEqual({ went: true, told: [] });
    }
  });
  it("it went and the thread could not keep it: said, and it is NOT offered again", async () => {
    expect(await run(Promise.resolve({ ok: true, stored: false }))).toEqual({ went: true, told: [[SENT_NOT_STORED, false]] });
  });
  it("it did not go, or may have: false, its sentence once, and never a rejection", async () => {
    expect(await run(Promise.reject(new Error("no connection")))).toEqual({ went: false, told: [["Couldn’t send: no connection.", true]] });
    expect(await run(Promise.reject(Object.assign(new Error("x"), { unanswered: true })))).toEqual({ went: false, told: [[SEND_UNANSWERED, true]] });
    expect(await run(Promise.reject(Object.assign(new Error("x"), { dropped: true })))).toEqual({ went: false, told: [[SEND_DROPPED, true]] });
    expect(await run(Promise.reject(undefined))).toEqual({ went: false, told: [["Couldn’t send: unknown error.", true]] });
    expect(warned).toHaveBeenCalledTimes(4);
  });
  it("a tell that throws for a message that went does not turn it into one that did not", async () => {
    const said = [];
    await expect(finishSend(Promise.resolve({ stored: false }), (t) => { said.push(t); throw new Error("no box"); })).rejects.toThrow("no box");
    expect(said).toEqual([SENT_NOT_STORED]);
  });
});

describe("sayOrStrip: the box while that chat is on screen, else the strip", () => {
  const run = (answer) => {
    const box = [];
    const strip = [];
    const say = answer === undefined ? undefined : (text, failed) => { box.push([text, failed]); return answer; };
    sayOrStrip(say, (t) => strip.push(t))("the words", true);
    return { box, strip };
  };
  it("on screen: the box alone", () => {
    expect(run(true)).toEqual({ box: [["the words", true]], strip: [] });
  });
  it("another chat by now, or the box gone: the strip as well", () => {
    for (const no of [false, undefined, null, 0]) {
      const r = run(no);
      expect(r.strip, String(no)).toEqual(["the words"]);
    }
    expect(run(false).box).toEqual([["the words", true]]);
  });
});

// ── The request, as a production build makes it ───────────────────────────────
describe("the request itself (lib/wa-backend.js)", () => {
  const answer = (status, body, ok) => ({
    ok: ok === undefined ? status >= 200 && status < 300 : ok,
    status,
    json: typeof body === "function" ? body : async () => body,
  });
  const notJson = async () => { throw new SyntaxError("Unexpected token A"); };
  // `user`: null for nobody signed in; `nav`: the browser's `navigator`, so `{}` is
  // one that does not say; `dev`: the dev server.
  async function load({ user, nav = { onLine: true }, dev = false, fetch: f } = {}) {
    vi.resetModules();
    vi.stubEnv("DEV", dev);
    const asked = [];
    const token = vi.fn(async () => "tok");
    vi.doMock("../src/firebase", () => ({ auth: { currentUser: user === undefined ? { getIdToken: token } : user } }));
    vi.stubGlobal("navigator", nav);
    vi.stubGlobal("fetch", vi.fn(async (...a) => { asked.push(a); return f ? f() : answer(200, { ok: true, stored: true }); }));
    const m = await import("../src/lib/wa-backend.js");
    return { m, asked, token };
  }
  const file = { size: 3 };
  const both = [
    ["a text", (m) => m.sendViaBackend("+34600111222", "Hola")],
    ["a file", (m) => m.sendMediaViaBackend("+34600111222", file, { mime: "image/jpeg", filename: "", caption: "" })],
  ];
  const endOf = async (send, opts) => {
    const { m, asked, token } = await load(opts);
    let e = null;
    let r;
    try { r = await send(m); } catch (x) { e = x; }
    return { e, r, asked, token };
  };

  for (const [what, send] of both) {
    describe(what, () => {
      it("that went answers what the server said", async () => {
        const { e, r } = await endOf(send, { fetch: () => answer(200, { ok: true, stored: false, msgId: "m1" }) });
        expect(e).toBe(null);
        expect(r).toEqual({ ok: true, stored: false, msgId: "m1" });
      });
      it("whose 200 lost its body went: the server only says 200 once it has", async () => {
        for (const body of [notJson, null, async () => null]) {
          const { e, r } = await endOf(send, { fetch: () => answer(200, body) });
          expect(e).toBe(null);
          expect(r).toEqual({});
        }
      });
      it("with nobody signed in leaves nothing", async () => {
        const { e, asked } = await endOf(send, { user: null });
        expect(sendFailText(e)).toBe("Couldn’t send: not signed in.");
        expect(asked).toEqual([]);
      });
      it("with no connection at all is not tried: not the token, not the request", async () => {
        const { e, asked, token } = await endOf(send, { nav: { onLine: false } });
        expect(sendFailText(e)).toBe("Couldn’t send: no connection.");
        expect(asked).toEqual([]);
        expect(token).not.toHaveBeenCalled();
      });
      it("a browser that cannot say whether it is online is asked to try", async () => {
        const { e, asked } = await endOf(send, { nav: {} });
        expect(e).toBe(null);
        expect(asked.length).toBe(1);
      });
      it("whose sign-in could not be renewed offline says so, and any other sign-in error is its own", async () => {
        const failing = (code) => ({ getIdToken: async () => { throw Object.assign(new Error("Firebase: " + code), { code }); } });
        const off = await endOf(send, { user: failing("auth/network-request-failed") });
        expect(sendFailText(off.e)).toBe("Couldn’t send: no connection.");
        expect(off.asked).toEqual([]);
        const gone = await endOf(send, { user: failing("auth/user-token-expired") });
        expect(gone.e.message).toBe("Firebase: auth/user-token-expired");
        expect(gone.e.unanswered || gone.e.dropped).toBeUndefined();
        expect(gone.asked).toEqual([]);
      });
      it("that lost the server may have gone", async () => {
        const { e, asked } = await endOf(send, { fetch: () => { throw new TypeError("Failed to fetch"); } });
        expect(asked.length).toBe(1);
        expect(e.dropped).toBe(true);
        expect(sendFailText(e)).toBe(SEND_DROPPED);
      });
      it("on the dev server, the same means the harness is not running", async () => {
        const { e } = await endOf(send, { dev: true, fetch: () => { throw new TypeError("Failed to fetch"); } });
        expect(e.dropped).toBeUndefined();
        expect(sendFailText(e)).toBe("Couldn’t send: backend not running (npm run wa:backend).");
      });
      it("that the server refused says why", async () => {
        for (const [status, body, said] of [
          [502, { error: "send failed: (#131030) Recipient not in allowed list" }, "Couldn’t send: (#131030) Recipient not in allowed list."],
          [503, { error: "the database could not be read" }, "Couldn’t send: the database could not be read."],
          [401, { error: "invalid token" }, "Couldn’t send: invalid token."],
          [503, { error: "your sign-in could not be checked, try again in a moment" }, "Couldn’t send: your sign-in could not be checked, try again in a moment."],
          [413, notJson, "Couldn’t send: HTTP 413."],
          [504, { error: "WhatsApp did not answer", unanswered: true }, SEND_UNANSWERED],
          [500, notJson, SEND_UNANSWERED],
          [504, notJson, SEND_UNANSWERED],
        ]) {
          const { e } = await endOf(send, { fetch: () => answer(status, body) });
          expect(sendFailText(e), status + " " + said).toBe(said);
        }
      });
    });
  }

  it("a text is a JSON POST to its own endpoint, signed with the staff token", async () => {
    const { asked } = await endOf(both[0][1]);
    expect(asked).toEqual([["/api/wa-send", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
      body: JSON.stringify({ phoneKey: "+34600111222", text: "Hola" }),
    }]]);
  });
  it("a file is its bytes, its caption and name in headers and never in the address", async () => {
    const { m, asked } = await load();
    await m.sendMediaViaBackend("+34 600&x", file, { mime: "application/pdf", filename: "menú.pdf", caption: "¡Hola! 5 €" });
    const [url, opts] = asked[0];
    expect(url).toBe("/api/wa-media?phoneKey=%2B34%20600%26x");
    expect(opts.body).toBe(file);
    expect(opts.headers).toEqual({
      "Content-Type": "application/pdf",
      "X-Caption": encodeURIComponent("¡Hola! 5 €"),
      "X-Filename": encodeURIComponent("menú.pdf"),
      Authorization: "Bearer tok",
    });
    const bare = await load();
    await bare.m.sendMediaViaBackend("k", file, { mime: "image/jpeg", filename: "", caption: "" });
    expect(Object.keys(bare.asked[0][1].headers)).toEqual(["Content-Type", "Authorization"]);
  });
});

// ── The server's own answers, read by the client's code ───────────────────────
describe("what the server answers is what the client says", () => {
  const said = async (make) => {
    const out = {};
    const res = { status: (s) => { out.status = s; return { json: (b) => { out.body = JSON.parse(JSON.stringify(b)); } }; } };
    await make(await import("../api/_lib/outbound-core.js"), res);
    return sendFailText(sendError(out.status, out.body));
  };
  it("a send WhatsApp refused, and one it did not answer", async () => {
    expect(await said((c, res) => c.sendFailed("[t]", new Error("(#131047) Re-engagement message"), res))).toBe("Couldn’t send: (#131047) Re-engagement message.");
    expect(await said((c, res) => c.sendFailed("[t]", Object.assign(new Error("WhatsApp did not answer in 10 seconds"), { unanswered: true }), res))).toBe(SEND_UNANSWERED);
  });
  it("a chat that is gone, shut or could not be read: nothing was sent, and it says so", async () => {
    db.read = async () => null;
    expect(await said((c, res) => c.openConversation("[t]", "k", res))).toBe("Couldn’t send: conversation not found.");
    db.read = async () => ({ windowExpiresAt: 1 });
    expect(await said((c, res) => c.openConversation("[t]", "k", res))).toBe("Couldn’t send: 24h window expired — wait for the customer to message again.");
    db.read = async () => { throw new Error("the socket hung up"); };
    expect(await said((c, res) => c.openConversation("[t]", "k", res))).toBe("Couldn’t send: the database could not be read.");
  });
  // `sendError` reads a bare 5xx as "may have gone", which is only right while
  // every 5xx these endpoints give carries its reason.
  it("every refusal the two endpoints make carries a reason", () => {
    for (const [f, min] of [["api/wa-send.js", 3], ["api/wa-media.js", 3], ["api/_lib/outbound-core.js", 3], ["api/_lib/rtdb.js", 1]]) {
      const code = read(f);
      const all = code.match(/res\.status\((?!200\b)[^)]*\)[^;]*;/g) || [];
      expect(all.length, f).toBeGreaterThanOrEqual(min);
      expect(all.filter((s) => !/\.json\(\{ error: /.test(s)), f).toEqual([]);
    }
  });
});

// ── Joined in the hook ────────────────────────────────────────────────────────
describe("every send through the server ends in one place (useWhatsApp.js)", () => {
  const HOOK = read("src/hooks/useWhatsApp.js");
  const body = (name) => {
    const i = HOOK.indexOf("  function " + name + "(");
    expect(i, name).toBeGreaterThan(-1);
    const j = HOOK.indexOf("\n  }\n", i);
    return HOOK.slice(i, j);
  };
  it("a text, a retry and a file: each `finishSend`, each `tellSend` for its own thread", () => {
    expect(body("handleSendReply")).toContain("return finishSend(sendViaBackend(phoneKey, text), tellSend(phoneKey, say));");
    expect(body("handleResend")).toContain("finishSend(sendViaBackend(phoneKey, prev.text), tellSend(phoneKey, say))");
    expect(body("handleSendMedia")).toContain("return finishSend(sendMediaViaBackend(phoneKey, blob, meta), tellSend(phoneKey, say));");
    // …and there is no fourth way of sending.
    expect((HOOK.match(/send(Media)?ViaBackend\(/g) || []).length).toBe(3);
    expect((HOOK.match(/finishSend\(/g) || []).length).toBe(3);
  });
  it("the strip names the guest the inbox names, a deleted chat by its number", () => {
    const t = body("tellSend");
    expect(t).toContain("return sayOrStrip(say, function (text) {");
    expect(t).toContain("conversationsRef.current.find(function (c) { return c.phoneKey === phoneKey; })");
    expect(t).toContain('setWriteWarning("WhatsApp to " + conversationName(conv || { phoneKey: phoneKey }, bookings, contactsRef.current).title + ": " + text);');
    expect(HOOK).not.toMatch(/WhatsApp (re)?send failed/);
  });
  it("a Retry pressed while one is on its way sends nothing more", () => {
    const r = body("handleResend");
    expect(r).toMatch(/const key = phoneKey \+ "\/" \+ msgId;\s*if \(resendsRef\.current\[key\]\) return;\s*resendsRef\.current\[key\] = true;\s*finishSend\(/);
    expect(r).toMatch(/\.finally\(function \(\) \{ delete resendsRef\.current\[key\]; \}\);/);
  });
});

// ── Said in the reply box ─────────────────────────────────────────────────────
describe("the reply box says it, for the thread it was sent from", () => {
  const Composer = read("src/components/whatsapp/ReplyComposer.jsx");
  const View = read("src/components/whatsapp/ConversationView.jsx");
  const Panel = read("src/components/whatsapp/InboxPanel.jsx");
  it("`say` keeps it in that thread and answers whether that box is on screen", () => {
    expect(Composer).toMatch(/function say\(key, text\) \{\s*putFor\(setNotes, key, text\);\s*return threadRef\.current === key;\s*\}/);
    // A box that has gone is on no screen.
    expect(Composer).toMatch(/useEffect\(\(\) => \{\s*threadRef\.current = threadKey;\s*return \(\) => \{ threadRef\.current = null; \};\s*\}, \[threadKey\]\);/);
  });
  it("a new send clears what the last one said", () => {
    expect(Composer).toMatch(/putFor\(setSendingIn, key, true\);\s*putFor\(setNotes, key, ""\);/);
    expect(Composer).toMatch(/const typed = txt;\s*putFor\(setNotes, key, ""\);\s*const went = onSend\(/);
  });
  it("a Retry says it in the same box, and clears it first", () => {
    expect(Composer).toContain("useImperativeHandle(ref, () => ({ insert: insertTemplate, say }));");
    expect(View).toMatch(/function retrySend\(msgId\) \{\s*const key = conv\.phoneKey;\s*const say = \(text\) => \(composerRef\.current \? composerRef\.current\.say\(key, text\) : false\);\s*say\(""\);\s*onResend\(msgId, say\);\s*\}/);
    expect(View).toContain("onRetry={onResend ? retrySend : undefined}");
  });
  it("the panel and App hand it on, unwrapped", () => {
    expect(Panel).toContain("onSend={(t, say) => onSend(activeConv.phoneKey, t, say)}");
    expect(Panel).toContain("onSendMedia={onSendMedia ? (blob, meta, say) => onSendMedia(activeConv.phoneKey, blob, meta, say) : null}");
    expect(Panel).toContain("onResend={onResend ? (msgId, say) => onResend(activeConv.phoneKey, msgId, say) : undefined}");
    const app = appCode();
    for (const p of ["onSend={wa.handleSendReply}", "onSendMedia={wa.sendMedia}", "onResend={wa.handleResend}"]) expect(app).toContain(p);
  });
  // The sentences live in one file: a copy typed beside a button is one nobody
  // would think to change.
  it("no other file under src/ types a sentence of its own for this", () => {
    for (const f of ["src/hooks/useWhatsApp.js", "src/lib/wa-backend.js", "src/components/whatsapp/ReplyComposer.jsx", "src/components/whatsapp/ConversationView.jsx", "src/components/whatsapp/InboxPanel.jsx"]) {
      expect(read(f), f).not.toMatch(/Couldn[’']t send|may have reached|could not be saved in this thread/);
    }
  });
});
