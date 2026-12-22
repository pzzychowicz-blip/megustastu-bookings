// tests/ask-again.test.js — v19.1.0 (Patryk): Reload on "Couldn't load bookings" and
// "Reconnect now" show that they were pressed. The states are `askAfter`'s; the
// wiring is read from source (the suite has no DOM tests). Measured live on DEV with
// the first reads held back: REFACTOR_LOG v19.1.0.
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";
import { askAfter, ASK_MS } from "../src/hooks/useAskAgain.js";
import { appBannerSections } from "../src/components/AppBanners.jsx";
import { LoadFailedRow } from "../src/components/LoadFailedRow.jsx";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const APP = appCode();
const PERSIST = read("hooks/usePersistence.js");
const ROW = read("components/LoadFailedRow.jsx");
const DOT = read("components/ConnectionStatus.jsx");

describe("askAfter: where a press stands", () => {
  it("an answer ends it, whatever it stood at", () => {
    for (const s of [null, "asking", "failed"]) expect(askAfter(s, true, false)).toBe(null);
    expect(askAfter("asking", true, true), "answered wins over an old refusal").toBe(null);
  });
  it("a refusal fails a press that is waiting, and invents none", () => {
    expect(askAfter("asking", false, true)).toBe("failed");
    expect(askAfter(null, false, true)).toBe(null);
  });
  it("otherwise it stands, and gives up before the first load's own watchdog would", () => {
    expect(askAfter("asking", false, false)).toBe("asking");
    expect(askAfter("failed", false, false)).toBe("failed");
    expect(ASK_MS).toBeLessThan(Number(PERSIST.match(/const LOAD_TIMEOUT_MS = (\d+);/)[1]));
  });
});

describe("Reload asks again in place", () => {
  it("on a new connection, with the listeners attached again (a cancelled one is gone)", () => {
    expect(PERSIST).toMatch(/function retryLoad\(\)\{\s*askLoad\.start\(function\(\)\{\s*setReadError\(null\);\s*setLoadAttempt\(function\(n\)\{return n\+1;\}\);\s*restartConnection\(\);/);
    expect(PERSIST).toMatch(/goOffline\(db\);[^\n]*\n\s*forceReconnect\(\);/);
    expect((PERSIST.match(/\},\[loadAttempt\]\);/g) || []).length, "bookings and tableBlocks").toBe(2);
  });
  it("says so on the button and in the live region, and restarts only when asked to", () => {
    expect(ROW).toContain("<BusyMark />Reloading bookings…");
    expect(ROW).toContain("<BusyMark />Restarting…");
    expect(ROW.match(/location\.reload/g)).toHaveLength(1);
    expect(ROW).toMatch(/refused \|\| retry === "failed" \? \(\s*<button[\s\S]*?onClick=\{restart\}/);
    expect(APP).toContain('reloading={loadRetry==="asking"}');
    expect(read("components/AppBanners.jsx")).not.toContain("location.reload");
  });
  it("after a refusal offers the restart alone, since only that brings every listener back", () => {
    // Root .read is one rule, so a refusal cancels them all; asking again in place
    // brought the bookings back over the default hours, tables and roles.
    const row = (props) => renderToStaticMarkup(createElement(LoadFailedRow, { hasConnected: true, onRetry: () => {}, ...props }));
    const names = (html) => [...html.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
    const readError = { path: "bookings", code: "PERMISSION_DENIED" };
    for (const retry of [null, "asking", "failed"]) expect(names(row({ readError, retry })), String(retry)).toEqual(["Reload app"]);
    expect(names(row({ readError: null, retry: null }))).toEqual(["Reload"]);
    expect(names(row({ readError: null, retry: "asking" }))).toEqual(["Reloading bookings…"]);
    expect(names(row({ readError: null, retry: "failed" }))).toEqual(["Try again", "Reload app"]);
  });
  it("does not call the connection it dropped itself an outage", () => {
    const at = (loadRetry) => appBannerSections({ isOnline: false, loadFailed: true, loadRetry }).map((s) => s.id);
    expect(at("asking")).toEqual(["loadFail"]);
    expect(at("failed")).toEqual(["loadFail", "offline"]);
  });
});

describe("Reconnect now", () => {
  it("shows the press on its button, and its answer in a live region", () => {
    expect(APP).toContain("onReconnect={reconnectNow} reconnecting={reconnectState}");
    expect(DOT).toContain('{reconnecting === "asking" ? <><BusyMark />Reconnecting…</> : "Reconnect now"}');
    expect(DOT).toMatch(/<div role="status"[^>]*>\s*\{reconnecting === "failed"/);
  });
});
