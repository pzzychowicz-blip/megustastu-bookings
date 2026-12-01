// tests/install-scripts.test.js — v19.0.0 (Patryk, 2026-11-30: no to all of them)
//
// A package may run a script of its own when it is installed, on this Mac, in CI
// and in Vercel's build, which holds the deployment's keys. npm 12 blocks one
// that `package.json` has not decided about, with a warning on every install;
// npm 11 runs it. `allowScripts` is the decision, and this fails a new dependency
// that brings a script until somebody has read it and answered.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const json = (name) => JSON.parse(readFileSync(join(ROOT, name), "utf8"));

describe("install scripts", () => {
  const packages = json("package-lock.json").packages;
  const named = [...new Set(Object.keys(packages).filter((k) => packages[k].hasInstallScript).map((k) => k.split("node_modules/").pop()))].sort();

  it("the lockfile's own list is what this reads", () => {
    expect(Object.keys(packages).length).toBeGreaterThan(100);
    expect(named.length).toBeGreaterThan(0);
  });

  it("every package that has one is decided, the answer is no, and none is decided that has none", () => {
    expect(json("package.json").allowScripts).toEqual(Object.fromEntries(named.map((n) => [n, false])));
  });
});
