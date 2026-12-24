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
import { vi } from "vitest";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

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
  await draw();
  return rig;
}

// Let `ms` of the test's clock go by, with everything that falls due in it.
export const pass = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

// The device asleep: the clock moves and nothing on it runs, so no timer fires for the
// time that went by.
export const sleep = (ms) => { vi.setSystemTime(Date.now() + ms); };
