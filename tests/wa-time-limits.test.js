// tests/wa-time-limits.test.js — v19.0.0
//
// No call to Meta waits for ever, and a message that MAY have reached a customer
// is never called a failed one (Patryk, 2026-11-30). Two halves, on purpose:
//
//   · the LIMITS run with `fetch` stubbed to stall and fake timers, as
//     tests/gemini-overload.test.js runs Gemini's;
//   · what a failure MEANS runs over real sockets: the global fetch is pointed at
//     a server on this machine, so the errors are Node's own. Which of them mean
//     "nothing was sent" was measured, and a Node that says it differently one
//     day has to fail here rather than tell staff to send twice.

import { describe, it, expect, vi, beforeEach, afterEach, beforeAll, afterAll } from "vitest";
import net from "node:net";
import http from "node:http";
import { readFileSync } from "node:fs";
import { Buffer } from "node:buffer";
import {
  sendText, sendMedia, uploadMedia, mediaInfo, downloadMedia,
  exchangeCode, subscribeApp, requestSmbSync, pricingAnalytics, phoneInfo,
} from "../api/_lib/meta.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const KEY = "+34600111222";
const TOKEN = "EAA-the-restaurants-own-token";
const REAL = { simulated: false };
const realFetch = globalThis.fetch;

// What fetch does when the timer fires: a real AbortError.
const stalls = (url, opts) => new Promise((_, reject) => {
  opts.signal.addEventListener("abort", () => reject(Object.assign(new Error("This operation was aborted"), { name: "AbortError" })));
});

beforeEach(() => {
  vi.stubEnv("WA_SEND_MODE", "live");
  vi.stubEnv("META_WA_TOKEN", TOKEN);
  vi.stubEnv("META_PHONE_NUMBER_ID", "555");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const CALLS = [
  ["sendText", 10, () => sendText(KEY, "hola", REAL)],
  ["sendMedia", 10, () => sendMedia(KEY, { kind: "image", mediaId: "1" }, REAL)],
  ["uploadMedia", 60, () => uploadMedia(Buffer.from("x"), "image/jpeg", "a.jpg", "image", REAL)],
  ["mediaInfo", 10, () => mediaInfo("1")],
  ["downloadMedia", 15, () => downloadMedia("https://lookaside.fbsbx.com/x")],
  ["pricingAnalytics", 15, () => pricingAnalytics("10033", 1, 2, TOKEN)],
  ["exchangeCode", 30, () => exchangeCode("code", "app", "secret")],
  ["subscribeApp", 30, () => subscribeApp("10033", TOKEN)],
  ["requestSmbSync", 30, () => requestSmbSync("555", "history", TOKEN)],
  ["phoneInfo", 30, () => phoneInfo("555", TOKEN)],
];
const SENDS = ["sendText", "sendMedia"];

describe("every call to Meta has a limit", () => {
  it.each(CALLS)("%s gives up after %i seconds, and not before", async (name, seconds, call) => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(stalls));
    let ended = null;
    const p = call().then(() => { ended = "ok"; }, (e) => { ended = e; });
    await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
    expect(ended).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await p;
    expect(ended).toMatchObject({ message: "WhatsApp did not answer", noAnswer: true, neverSent: false });
    // Only a message may have reached somebody. An upload, a lookup or a step of
    // an onboarding that got no answer is a plain failure.
    expect(ended.unanswered === true).toBe(SENDS.includes(name));
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the list above is every call there is, and the file has one fetch for a new one to go through", () => {
    const src = stripComments(readFileSync(new URL("../api/_lib/meta.js", import.meta.url), "utf8")).join("\n");
    expect(src.match(/\bfetch\(/g)).toHaveLength(1);
    const callers = [...src.matchAll(/export (?:async )?function (\w+)\(/g)].map((m) => m[1])
      .filter((n) => !["verifySignature", "simulatedOf", "isMediaHost"].includes(n));
    expect(callers.sort()).toEqual(CALLS.map((c) => c[0]).sort());
  });

  it.each(CALLS)("%s leaves no timer behind, whatever the answer and with none", async (name, seconds, call) => {
    vi.useFakeTimers();
    const answers = { access_token: "t", id: "77", messages: [{ id: "wamid.X" }], url: "https://lookaside.fbsbx.com/x" };
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(answers))));
    await call();
    expect(vi.getTimerCount()).toBe(0);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: { message: "no" } }), { status: 400 })));
    await expect(call()).rejects.toThrow();
    expect(vi.getTimerCount()).toBe(0);
    vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED", syscall: "connect" } }); }));
    await expect(call()).rejects.toThrow("could not reach WhatsApp");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("the body is under the limit too: one that stalls after the headers is cut", async () => {
    vi.useFakeTimers();
    const half = vi.fn(async (url, opts) => ({ ok: true, status: 200, json: () => stalls(url, opts) }));
    vi.stubGlobal("fetch", half);
    // A message's status says it was accepted, and only its id is lost.
    const sent = sendText(KEY, "hola", REAL);
    await vi.advanceTimersByTimeAsync(10000);
    await expect(sent).resolves.toEqual({ wamid: null, status: "sent" });
    // A write is done when its status says so: Meta runs a sync once, and it ran.
    const sub = subscribeApp("10033", TOKEN);
    const sync = requestSmbSync("555", "history", TOKEN);
    await vi.advanceTimersByTimeAsync(30000);
    await expect(sub).resolves.toEqual({});
    await expect(sync).resolves.toBeNull();
    // A read's body IS its answer: none is not "0 messages" and not "not on the app".
    const reads = [pricingAnalytics("10033", 1, 2, TOKEN), phoneInfo("555", TOKEN), mediaInfo("1")];
    reads.forEach((r) => r.catch(() => {}));
    await vi.advanceTimersByTimeAsync(30000);
    for (const r of reads) await expect(r).rejects.toMatchObject({ message: "WhatsApp did not answer", noAnswer: true });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a file that has begun to arrive is never cut, however long it takes", async () => {
    vi.useFakeTimers();
    let signal;
    vi.stubGlobal("fetch", vi.fn(async (url, opts) => { signal = opts.signal; return new Response("bytes"); }));
    const res = await downloadMedia("https://lookaside.fbsbx.com/x");
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(signal.aborted).toBe(false);
    expect(await res.text()).toBe("bytes");
  });
});

// ── What a failure means, over real sockets ─────────────────────────────────
describe("sent, not sent, or nobody knows", () => {
  const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));
  const servers = {};
  let closedPort;
  beforeAll(async () => {
    servers.closes = net.createServer((s) => { s.on("error", () => {}); s.on("data", () => s.destroy()); });
    servers.resets = net.createServer((s) => { s.on("error", () => {}); s.on("data", () => s.resetAndDestroy()); });
    servers.cut = http.createServer((q, r) => { r.writeHead(200, { "content-type": "application/json", "content-length": 100 }); r.write('{"mess'); setTimeout(() => r.destroy(), 20); });
    servers.page = http.createServer((q, r) => { r.writeHead(502, { "content-type": "text/html" }); r.end("<html>Bad gateway</html>"); });
    servers.refuses = http.createServer((q, r) => { r.writeHead(500, { "content-type": "application/json" }); r.end(JSON.stringify({ error: { message: "Something went wrong", code: 131000 } })); });
    servers.bad = http.createServer((q, r) => { r.writeHead(400, { "content-type": "text/html" }); r.end("<html>"); });
    servers.ok = http.createServer((q, r) => { r.writeHead(200, { "content-type": "application/json" }); r.end(JSON.stringify({ messages: [{ id: "wamid.REAL" }] })); });
    for (const k of Object.keys(servers)) servers[k].port = await listen(servers[k]);
    const gone = net.createServer();
    closedPort = await listen(gone);
    await new Promise((r) => gone.close(r));
  });
  afterAll(() => { Object.values(servers).forEach((s) => s.close()); });
  // The real fetch, to this machine instead of Meta.
  const to = (port, host = "127.0.0.1") => vi.stubGlobal("fetch", (url, init) => realFetch("http://" + host + ":" + port + "/x", init));
  const outcome = () => sendText(KEY, "hola", REAL).then((r) => r, (e) => ({ message: e.message, unanswered: e.unanswered }));

  it("an answer is an answer", async () => {
    to(servers.ok.port);
    expect(await outcome()).toEqual({ wamid: "wamid.REAL", status: "sent" });
  });
  it("a connection refused: not sent", async () => {
    to(closedPort);
    expect(await outcome()).toEqual({ message: "could not reach WhatsApp", unanswered: false });
    to(closedPort, "localhost"); // two addresses on most machines, one error for each
    expect(await outcome()).toEqual({ message: "could not reach WhatsApp", unanswered: false });
  });
  it("a connection closed or reset after the request was read: it may have arrived", async () => {
    to(servers.closes.port);
    expect(await outcome()).toEqual({ message: "WhatsApp did not answer", unanswered: true });
    to(servers.resets.port);
    expect(await outcome()).toEqual({ message: "WhatsApp did not answer", unanswered: true });
  });
  it("a 200 whose body is cut half way: sent, with no id", async () => {
    to(servers.cut.port);
    expect(await outcome()).toEqual({ wamid: null, status: "sent" });
  });
  it("a refusal from Meta is a refusal, a 500 with its reason included; a gateway's page is not one", async () => {
    to(servers.refuses.port);
    expect(await outcome()).toEqual({ message: "Something went wrong", unanswered: false });
    to(servers.page.port);
    expect(await outcome()).toEqual({ message: "Graph API error 502", unanswered: true });
    to(servers.bad.port);
    expect(await outcome()).toEqual({ message: "Graph API error 400", unanswered: false });
  });

  // Measured: fetch quotes a header value it refuses, and that header is the
  // bearer token. Its own words were the answer to the browser and the log line.
  it.each([["a line break inside", "EAA-first\nsecond"], ["a typographic quote", "EAA-quoted’"]])("a token with %s: not sent, and never quoted", async (name, token) => {
    vi.stubEnv("META_WA_TOKEN", token);
    to(servers.ok.port);
    const r = await outcome();
    expect(r).toEqual({ message: "could not reach WhatsApp", unanswered: false });
    expect(JSON.stringify(console.warn.mock.calls)).not.toMatch(/EAA|second|quoted/);
    expect(console.warn).toHaveBeenCalledWith("[meta] a message: not sent (TypeError)");
  });

  // The kinds a test cannot raise here without leaving this machine, in the
  // shapes they were measured in.
  const failed = (cause) => Object.assign(new TypeError("fetch failed"), { cause });
  it.each([
    ["an unknown host", { code: "ENOTFOUND", syscall: "getaddrinfo" }, false],
    ["a name server that does not answer", { code: "EAI_AGAIN", syscall: "getaddrinfo" }, false],
    ["no route", { code: "ENETUNREACH", syscall: "connect" }, false],
    ["undici's own connect limit", { code: "UND_ERR_CONNECT_TIMEOUT" }, false],
    ["two addresses, both refused", { code: "ECONNREFUSED", errors: [{ code: "ECONNREFUSED", syscall: "connect" }, { code: "ECONNREFUSED", syscall: "connect" }] }, false],
    ["two addresses, one of them reached", { code: "ECONNRESET", errors: [{ code: "ECONNREFUSED", syscall: "connect" }, { code: "ECONNRESET", syscall: "read" }] }, true],
    ["a reset while reading", { code: "ECONNRESET", syscall: "read" }, true],
    ["a socket undici saw close", { code: "UND_ERR_SOCKET" }, true],
    ["no cause at all", undefined, true],
  ])("%s", async (name, cause, unanswered) => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw failed(cause); }));
    expect((await outcome()).unanswered).toBe(unanswered);
  });
});
