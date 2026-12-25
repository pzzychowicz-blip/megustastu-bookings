// tests/hook-rig.js — v19.3.0 (#14)
//
// Mounts one hook in a page (happy-dom), so a test can run what a hook really does: its
// effects, its listeners, its timers. For the saving hooks, on tests/memory-db.js. A file
// that uses it opens with `// @vitest-environment happy-dom`; the rest of the suite stays
// without a page, which is what keeps it fast.
//
// It mounts HOOKS. A component is still not mounted here (tests/CLAUDE.md).

import { act, createElement, StrictMode, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { closeDb, openDb, reopenDb } from "./memory-db.js";
import { resetUnsent } from "../src/lib/outbox-store.js";
import { setActivitySink, resetActivitySink } from "../src/lib/activitySink.js";
import { markHoursRead } from "../src/lib/constants.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const mounted = [];

function Host({ useIt, args, onRender }) {
  const value = useIt(args);
  useLayoutEffect(() => { onRender(value); });
  return null;
}

// mountHook(useIt, args, { strict }) → {
//   now             what the hook returned last
//   render(more)    draw it again, with these arguments changed
//   run(fn)         do something with `now` as a person would, and answer what it answered
//   unmount()
// }
// `strict` mounts it the way the dev server does: every effect twice, every updater twice.
export async function mountHook(useIt, args = {}, { strict = false } = {}) {
  const root = createRoot(document.createElement("div"));
  let given = args;
  const rig = { now: null };
  const draw = () => {
    const host = createElement(Host, { useIt, args: given, onRender: (value) => { rig.now = value; } });
    return act(async () => { root.render(strict ? createElement(StrictMode, null, host) : host); });
  };
  rig.render = (more) => { given = { ...given, ...more }; return draw(); };
  rig.run = async (fn) => {
    let answer;
    await act(async () => { answer = fn(rig.now); });
    return answer;
  };
  rig.unmount = () => act(async () => { root.unmount(); });
  mounted.push(rig);
  await draw();
  return rig;
}

// Something that happens TO the page and not through the hook: the wifi going, a push.
export const happens = (fn) => act(async () => { fn(); });

// Let `ms` of the test's clock go by, one timer at a time: React draws only when an `act`
// ends, so a wait taken in one step would hide what an effect does on the way.
export async function pass(ms) {
  let over = false;
  setTimeout(() => { over = true; }, ms);
  while (!over) await act(async () => { await vi.advanceTimersToNextTimerAsync(); });
}

// The app closed and opened again: every hook gone, the SDK's memory with them, and only
// what the device itself keeps still there. The test mounts its hooks again.
export async function closeApp(server) {
  for (const rig of mounted.splice(0)) await rig.unmount();
  await reopenDb(server);
  resetUnsent();
}

// The device asleep: the clock moves and nothing on it runs, so no timer fires for the
// time that went by.
export const sleep = (ms) => { vi.setSystemTime(Date.now() + ms); };

// ── What every file that runs a saving hook starts from ──────────────────────
// A clock standing at `at` (this machine's own time, as a tablet's is), an empty database
// with this device signed in to it, and the console listened to: the hooks and the SDK
// both speak there on purpose when a write is refused, and React when something is wrong,
// which fails the test; a test that expects an error line names it in `mayError`. `logged`
// is what would have gone to the activity log.
export function bench(at) {
  const b = { server: null, logged: [], warned: [], mayError: null };
  beforeEach(() => {
    vi.useFakeTimers({ now: at });
    localStorage.clear();
    resetUnsent();
    markHoursRead();   // no hook here reads them, and the app writes nothing by itself before
    b.server = openDb();
    b.logged = [];
    b.warned = [];
    b.mayError = null;
    setActivitySink((entries) => { b.logged.push(...entries); });
    vi.spyOn(console, "warn").mockImplementation((...words) => { b.warned.push(words.join(" ")); });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    const wrong = console.error.mock.calls.map((words) => words.join(" ")).filter((line) => !b.mayError?.test(line));
    for (const rig of mounted.splice(0)) await rig.unmount();
    await closeDb(b.server);
    resetActivitySink();
    vi.restoreAllMocks();
    vi.useRealTimers();
    expect(wrong).toEqual([]);
  });
  return b;
}
