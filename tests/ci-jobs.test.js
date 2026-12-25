// tests/ci-jobs.test.js — v19.3.0
//
// Two CI jobs start Firebase's emulators, and each has to name the CLI's version itself: it
// picks the emulator, so two versions would judge the same rules on two databases.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
const scripts = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).scripts;
const jobs = Object.fromEntries(ci.split(/^jobs:$/m)[1].split(/^ {2}(?=\w+:$)/m).slice(1).map((text) => [text.slice(0, text.indexOf(":")), text]));

describe("the CI jobs", () => {
  it("are three, and each suite runs in its own", () => {
    expect(Object.keys(jobs)).toEqual(["verify", "rules", "e2e"]);
    expect(["npm test", "npm run test:rules", "npm run test:e2e"].map((run) => Object.keys(jobs).filter((j) => jobs[j].includes("run: " + run + "\n")).join()))
      .toEqual(["verify", "rules", "e2e"]);
  });
  it("start the emulators with one version of the CLI", () => {
    const pins = ["rules", "e2e"].map((j) => jobs[j].match(/FIREBASE_TOOLS_VERSION: "([\d.]+)"/)?.[1]);
    expect(pins).toEqual([expect.stringMatching(/^\d+\.\d+\.\d+$/), pins[0]]);
    expect(ci.match(/firebase-tools@(?!\$\{\{ env\.FIREBASE_TOOLS_VERSION \}\})/)).toBeNull();
  });
  it("use the project no real one can be", () => {
    for (const s of ["test:rules", "test:e2e"]) expect(scripts[s]).toContain("--project demo-");
  });
});
