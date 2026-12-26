// @vitest-environment happy-dom
// tests/undo-pill.test.js — v19.3.0
//
// `useUndoPill` RUN (tests/hook-rig.js): how long the Undo pill is offered, which is its
// seconds ON THE SCREEN (Patryk). Which messages stand in its place is `coversUndo`, in
// tests/message-time.test.js; what taking it does, tests/delete-undo.test.js.

import { describe, it, expect } from "vitest";
import { bench, mountHook, pass } from "./hook-rig.js";
import { useUndoPill } from "../src/hooks/useUndoPill.js";

bench(new Date(2027, 0, 15, 20, 0));
const usePill = ({ covered }) => useUndoPill(covered);
const mount = (covered = false, how) => mountHook(usePill, { covered }, how);

const MOVED = { kind: "move", primaryId: "a", label: "Ana moved to 2.", note: "" };
const UPDATED = { kind: "edit", primaryId: "b", label: "", note: "" };
const show = (hook, info = MOVED, ms = 10000) => hook.run((h) => h.showUndo(info, ms));
const message = async (hook, ms) => {
  await hook.render({ covered: true });
  await pass(ms);
  await hook.render({ covered: false });
};
const goesAfter = async (hook, ms) => {
  await pass(ms - 1);
  expect(hook.now.undoInfo, `still up ${ms - 1}ms on`).not.toBeNull();
  await pass(1);
  expect(hook.now.undoInfo, `gone ${ms}ms on`).toBeNull();
};

describe.each([["as the app runs", false], ["as the dev server runs it", true]])("the Undo pill, %s", (_, strict) => {
  it("stands for the seconds it is given", async () => {
    const hook = await mount(false, { strict });
    await show(hook);
    expect(hook.now.undoInfo).toEqual(MOVED);
    await goesAfter(hook, 10000);
  });

  it("gets back the time a message stood on it", async () => {
    const hook = await mount(false, { strict });
    await show(hook);
    await pass(1300);
    await message(hook, 5500);
    await goesAfter(hook, 8700);
  });

  it("gets it back every time, however long they stood in all", async () => {
    const hook = await mount(false, { strict });
    await show(hook);
    for (let i = 0; i < 4; i++) { await pass(1000); await message(hook, 7000); }
    await goesAfter(hook, 6000);
  });

  it("that comes up under a message has all its seconds once that is gone", async () => {
    const hook = await mount(true, { strict });
    await show(hook);
    await pass(20000);
    await hook.render({ covered: false });
    await goesAfter(hook, 10000);
  });
});

describe("one pill at a time", () => {
  it("the next one starts its own count, and the last one's never ends it", async () => {
    const hook = await mount();
    await show(hook);
    await pass(9000);
    await show(hook, UPDATED);
    expect(hook.now.undoInfo).toEqual(UPDATED);
    await goesAfter(hook, 10000);
  });

  // v19.3.1: a delete that did not go in, said in the strip a moment after its pill came up.
  it("withdrawn, it is gone at once, and one that has replaced it is not", async () => {
    const hook = await mount();
    const first = await show(hook);
    await hook.run((h) => h.withdrawUndo(first));
    expect(hook.now.undoInfo).toBeNull();
    await show(hook, UPDATED);
    await hook.run((h) => h.withdrawUndo(first));
    await hook.run((h) => h.withdrawUndo(null));
    expect(hook.now.undoInfo).toEqual(UPDATED);
    await goesAfter(hook, 10000);
  });

  it("taken, it is gone at once, and what comes after a while is not cut short by it", async () => {
    const hook = await mount();
    await show(hook);
    await pass(3000);
    await hook.run((h) => h.dropUndo());
    expect(hook.now.undoInfo).toBeNull();
    await show(hook, UPDATED);
    await goesAfter(hook, 10000);
  });

  it("a message with no pill up holds nothing", async () => {
    const hook = await mount();
    await message(hook, 5000);
    await show(hook);
    await goesAfter(hook, 10000);
  });
});

// v18.16.0: what a write did besides, learned when it lands.
describe("a clause for a pill that is already up", () => {
  it("goes at the end of its sentence", async () => {
    const hook = await mount();
    const pill = await show(hook);
    expect(await hook.run((h) => h.noteUndo(pill, "reply drafted"))).toBe(true);
    expect(hook.now.undoInfo.label).toBe("Ana moved to 2. · reply drafted");
  });

  it("is the note of a pill worded by its kind, after any note it has", async () => {
    const hook = await mount();
    const pill = await show(hook, UPDATED);
    await hook.run((h) => h.noteUndo(pill, "tables re-optimised"));
    await hook.run((h) => h.noteUndo(pill, "reply drafted"));
    expect(hook.now.undoInfo).toEqual({ ...UPDATED, note: "tables re-optimised · reply drafted" });
  });

  it("does not start its count again, and is still taken while a message stands on it", async () => {
    const hook = await mount();
    const pill = await show(hook);
    await pass(4000);
    await hook.run((h) => h.noteUndo(pill, "one"));
    await hook.render({ covered: true });
    await pass(3000);
    expect(await hook.run((h) => h.noteUndo(pill, "two"))).toBe(true);
    await hook.render({ covered: false });
    expect(hook.now.undoInfo.label).toBe("Ana moved to 2. · one · two");
    await goesAfter(hook, 6000);
  });

  it("is refused, and said to be, by one that has been replaced, has gone, or never was", async () => {
    const hook = await mount();
    const first = await show(hook);
    const second = await show(hook, UPDATED);
    expect(await hook.run((h) => h.noteUndo(first, "late"))).toBe(false);
    expect(hook.now.undoInfo).toEqual(UPDATED);
    await pass(10000);
    expect(await hook.run((h) => h.noteUndo(second, "late"))).toBe(false);
    expect(await hook.run((h) => h.noteUndo(undefined, "late"))).toBe(false);
    expect(hook.now.undoInfo).toBeNull();
  });
});
