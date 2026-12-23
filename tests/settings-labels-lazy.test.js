// tests/settings-labels-lazy.test.js — v19.1.0 (#47, off the ROADMAP): the sentences
// Settings' Undo pill says are 22 kB of source that only Settings needs. They were in the
// first load because the hook that keeps the history sits in App and imported them. They
// come with Settings' chunk now, which hands them to `lib/settings-undo.js` as it loads.
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { FALLBACK_LABEL, changedPaths, recordStep, setDescriber, stepLabel } from "../src/lib/settings-undo";
import { describeStep } from "../src/lib/settings-undo-labels";
import { built, chunk, everyChunk, startupChunks } from "./startup-chunks.js";

const code = (f) => stripComments(readFileSync(f, "utf8")).join("\n");
// Sentences only the labels hold (a minifier keeps string literals).
const SENTENCES = ["Activity log retention changed", "Cross-zone tables changed", "Default validity changed"];

describe("the Undo pill's sentences come with Settings", () => {
  afterEach(() => setDescriber(null));

  it("Settings hands them in as its chunk loads, outside any component", () => {
    expect(code("src/components/Settings.jsx")).toMatch(/^setDescriber\(describeStep\);$/m);
  });
  it("a step is named once they are here, and can still be taken back if they are not", () => {
    const step = { node: "settings/general", tab: "general", via: "general", before: { restaurantName: "A" }, after: { restaurantName: "B" } };
    expect(recordStep([], step, stepLabel)[0].label).toBe(FALLBACK_LABEL);
    setDescriber(describeStep);
    const said = recordStep([], step, stepLabel)[0].label;
    expect(said).toBe(describeStep(step.node, step.before, step.after, changedPaths(step.before, step.after)));
    expect(said).not.toBe(FALLBACK_LABEL);
  });
  it.runIf(built)("the first load holds none of them, and the build does", () => {
    expect(SENTENCES.filter((s) => !code("src/lib/settings-undo-labels.js").includes(s))).toEqual([]);
    const startup = startupChunks();
    expect(startup.filter((f) => SENTENCES.some((s) => chunk(f).includes(s)))).toEqual([]);
    const all = everyChunk().map(chunk).join("\n");
    expect(SENTENCES.filter((s) => !all.includes(s))).toEqual([]);
  });
});
