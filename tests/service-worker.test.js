// tests/service-worker.test.js
//
// v17.10.1 (/code-review) — the worker had no tests, and it is the highest-
// consequence code in the version: v17.4.0's was withdrawn because a worker
// near the data path can starve the app of its data. CLAUDE.md's rule applies
// squarely — "if a behaviour is worth a REFACTOR_LOG paragraph it is worth
// being reachable by a test".
//
// public/sw.js is not importable (it is worker-scope script, not a module), so
// these tests read it as text and exercise the two things that are pure and
// decidable: the routing predicate, and the constant it shares with the app.
// That is deliberately not "test the whole worker" — the install/activate/
// fetch lifecycle was verified on the real tablet, which no unit test replaces.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { SW_CACHE } from "../src/lib/serviceWorker.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
// v18.0.0 phase 4: COMMENTS OFF before matching (`a11y.test.js` /
// `style-check.test.js` convention). Prose that names the thing a matcher
// hunts for is indistinguishable from the thing — measured in this repo three
// times, most recently a comment quoting `visibleTabs(can)` that made a raw
// read report the wrong arguments for the call below it.
const SW = stripComments(readFileSync(join(ROOT, "public/sw.js"), "utf8")).join("\n");

// Rebuild ASSET_RE from the worker's own source, so the test cannot drift from
// it by copying the pattern.
function assetRe() {
  const m = /const ASSET_RE = new RegExp\(([\s\S]*?)\n\);/.exec(SW);
  if (!m) throw new Error("ASSET_RE not found in public/sw.js — did it change shape?");
  return new Function("return new RegExp(" + m[1] + ")")();
}

describe("service worker — the cache name is shared with the app", () => {
  // THE drift case. Bumping the worker's cache version is the normal way to
  // invalidate a shell; if the app's copy is not bumped with it, turning
  // "Work offline" off unregisters the worker and strands its cache.
  it("public/sw.js CACHE matches lib/serviceWorker.js SW_CACHE", () => {
    const m = /const CACHE = "([^"]+)"/.exec(SW);
    expect(m, "CACHE not found in public/sw.js").not.toBeNull();
    expect(m[1]).toBe(SW_CACHE);
  });
});

describe("service worker — routing predicate", () => {
  const RE = assetRe();

  // The property that keeps the worker out of the data path. Cross-origin is
  // dropped before this predicate runs, but these are the same-origin paths a
  // Firebase-adjacent request could plausibly take.
  it.each([
    "/",                       // navigations are handled separately, not as assets
    "/src/App.jsx",            // dev module graph
    "/@vite/client",
    "/some/other/thing.json",
    "/iconography.svg",        // the over-matching case the anchoring fixed
    "/icon-legend.json",
    // v18.8.0: a WhatsApp photo is a staff-token GET under /api. Cached by the
    // worker it would outlive the token and Meta's own keep, so it must stay
    // the browser's (its `Cache-Control: private` is the only cache it gets).
    "/api/wa-media?phoneKey=%2B34600111222&msgId=wamid_P",
    "/api/wa-media",
  ])("does NOT cache-first %s", (path) => {
    expect(RE.test(path)).toBe(false);
  });

  it.each([
    "/assets/index-abc123.js",
    "/assets/index-abc123.css",
    "/icon.svg",
    "/icons.svg",
    "/icon-192.png",
    "/icon-512.png",
    "/icon-maskable-512.png",
    "/apple-touch-icon.png",
    "/favicon.svg",
    "/manifest.webmanifest",
    "/favicon.svg?v=17.4.2",           // index.html appends a version buster
    "/manifest.webmanifest?v=17.10.1",
  ])("cache-firsts %s", (path) => {
    expect(RE.test(path)).toBe(true);
  });
});

// v18.7.0. Both navigation writes store under the key "/", so the worker may
// only answer for the page that IS "/": the day the origin got a second document
// (`/privacy`), opening it would have replaced a device's offline copy of the
// app. Rebuilt from the worker's own source, like ASSET_RE.
describe("service worker — which navigations it answers", () => {
  function navRe() {
    const m = /const APP_NAV_RE = (\/.+\/);/.exec(SW);
    if (!m) throw new Error("APP_NAV_RE not found in public/sw.js — did it change shape?");
    return new Function("return " + m[1])();
  }
  const NAV = navRe();

  it.each(["/", "/index.html"])("answers for the app's own page: %s", (p) => {
    expect(NAV.test(p)).toBe(true);
  });

  it.each([
    "/privacy",
    "/privacy.html",
    "/privacy/",
    "/wa-connect",          // v18.9.0, the third document
    "/wa-connect.html",
    "/api/wa-inbound",
    "/index.html/x",
    "/anything-else",
  ])("leaves %s to the browser", (p) => {
    expect(NAV.test(p)).toBe(false);
  });

  // The guard is only worth its regex if it runs BEFORE respondWith, inside the
  // navigate branch. An early return placed after it would be dead code that
  // every test above still passes.
  it("is asked before the navigation is answered", () => {
    const branch = SW.indexOf('if (req.mode === "navigate")');
    const guard = SW.indexOf("if (!APP_NAV_RE.test(url.pathname)) return;", branch);
    const respond = SW.indexOf("event.respondWith(", branch);
    expect(branch).toBeGreaterThan(-1);
    expect(guard).toBeGreaterThan(branch);
    expect(respond).toBeGreaterThan(guard);
  });

  // And the reason it exists: every stored navigation is filed under "/".
  it("stores a navigation under \"/\" and nothing else", () => {
    const navPuts = SW.match(/\.put\("([^"]*)"/g) || [];
    expect(navPuts.length).toBe(2);
    for (const p of navPuts) expect(p).toBe('.put("/"');
  });
});

describe("service worker — the safety properties are still in the file", () => {
  // Each of these is load-bearing and documented in CLAUDE.md's architecture
  // section. They fail SILENTLY if removed: the worker keeps working, and gets
  // less safe. That is this file's entry criterion.
  it("has no skipWaiting CALL (nothing swaps under a shift in progress)", () => {
    // Comments legitimately mention it (the kill switch does call it), so the
    // assertion is on code, not on the word.
    const code = SW.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(/skipWaiting\s*\(/.test(code)).toBe(false);
  });

  it("drops cross-origin requests before doing anything else", () => {
    expect(/url\.origin !== self\.location\.origin\) return/.test(SW)).toBe(true);
  });

  it("bounds how long a navigation waits for the network", () => {
    const m = /const NAV_TIMEOUT_MS = (\d+)/.exec(SW);
    expect(m, "navigation has no network timeout").not.toBeNull();
    expect(Number(m[1])).toBeGreaterThan(0);
    // Must stay well under index.html's 10s boot watchdog, or the watchdog
    // accuses a page that is still legitimately loading.
    expect(Number(m[1])).toBeLessThan(10000);
  });

  it("caches writes through waitUntil, never fire-and-forget", () => {
    const puts = SW.match(/\.put\(/g) || [];
    const waits = SW.match(/event\.waitUntil\(/g) || [];
    expect(puts.length).toBeGreaterThan(0);
    expect(waits.length).toBeGreaterThanOrEqual(puts.length);
  });
});

// v19.3.0 (#12). Read when nothing else can be: the app will not open, has crashed, or never
// started. "Bookings already on this device are safe, and any changes you made will sync" was
// untrue on every count when it was written. What IS on the device is a change not sent yet
// (src/lib/outbox-store.js), and nobody can say a booking has reached the server.
describe("what the pages of a bad moment promise", () => {
  const read = (f) => readFileSync(join(ROOT, f), "utf8");
  const said = (t) => t.replace(/"\s*\+\s*"/g, "").replace(/\s+/g, " ");

  it("the offline page: what is kept here, and what has to happen for it to go", () => {
    expect(said(/<p>([\s\S]*?)<\/p>/.exec(read("public/sw.js"))[1])).toBe(
      "MGT Bookings can't load right now. Any changes not sent yet are kept on this device, and will be sent when the app opens with a connection.");
  });

  it("the crash screen and the one that says it did not start: safe, and never where", () => {
    expect(said(read("src/components/ErrorBoundary.jsx"))).toContain("What was already saved is safe, and this has not changed it.");
    expect(said(read("index.html"))).toContain("Your bookings are safe. Try again, and if that doesn't help,");
    for (const f of ["index.html", "src/components/ErrorBoundary.jsx", "public/sw.js"]) {
      expect(said(read(f)), f).not.toMatch(/(safe|saved are) on the server|already on this device/i);
    }
  });
});
