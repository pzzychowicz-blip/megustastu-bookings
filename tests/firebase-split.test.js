// tests/firebase-split.test.js — v19.0.0
//
// Which database a build opens, decided by the two lines in src/firebase.js that
// CLAUDE.md says may never be bypassed. A wrong answer is a test build writing to
// the restaurant's bookings, and nothing on screen says so: until v19.0.0 every
// Vercel PREVIEW of a pull request was on the real database (2026-07-16, the
// incident behind the never-push rule), because `vite build` is a production
// build wherever it runs.
//
// The lines are lifted out of the source and run on every combination, rather
// than the module imported: `define` inlines VITE_DEPLOY_ENV as the file is
// transformed, so a stubbed environment would never reach it.

import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const DIST = fileURLToPath(new URL("../dist", import.meta.url));
const read = (f) => readFileSync(fileURLToPath(new URL("../" + f, import.meta.url)), "utf8");
const fb = stripComments(read("src/firebase.js")).join("\n");

// `const __fbTarget …` up to `const firebaseConfig = …;`, with a tenant to choose.
function configFor(env) {
  const from = fb.indexOf("const __fbTarget");
  const end = fb.indexOf("const firebaseConfig");
  const to = fb.indexOf(";", end) + 1;
  expect(from).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(from);
  const body = fb.slice(from, to).replaceAll("import.meta.env", "env").replace("export const isDevDb", "const isDevDb");
  return new Function("env", "devConfig", "tenant", body + "\nreturn { config: firebaseConfig, isDevDb };")(env, "DEV", { firebaseConfig: "RESTAURANT" });
}

describe("which database a build opens", () => {
  it("the dev server and the sandbox are on DEV, whatever else is set", () => {
    for (const VITE_DEPLOY_ENV of ["", "preview", "production", undefined]) {
      for (const VITE_FB_TARGET of ["dev", undefined, "prod"]) {
        expect(configFor({ DEV: true, VITE_DEPLOY_ENV, VITE_FB_TARGET })).toEqual({ config: "DEV", isDevDb: true });
      }
      expect(configFor({ DEV: false, VITE_DEPLOY_ENV, VITE_FB_TARGET: "dev" })).toEqual({ config: "DEV", isDevDb: true });
    }
  });
  it("a Vercel preview is on DEV", () => {
    for (const VITE_FB_TARGET of ["dev", undefined, "", "prod", "production"]) {
      expect(configFor({ DEV: false, VITE_DEPLOY_ENV: "preview", VITE_FB_TARGET })).toEqual({ config: "DEV", isDevDb: true });
    }
  });
  it("production, and a build made outside Vercel, is the restaurant's", () => {
    for (const VITE_DEPLOY_ENV of ["production", "", undefined]) {
      for (const VITE_FB_TARGET of [undefined, "", "prod"]) {
        expect(configFor({ DEV: false, VITE_DEPLOY_ENV, VITE_FB_TARGET })).toEqual({ config: "RESTAURANT", isDevDb: false });
      }
    }
  });
  it("nothing can point a DEV build at a restaurant", () => {
    // The whole safety of both overrides: they may only ever say DEV.
    for (const VITE_FB_TARGET of ["prod", "production", "live", "mgt"]) {
      for (const VITE_DEPLOY_ENV of ["production", "preview", ""]) {
        expect(configFor({ DEV: true, VITE_DEPLOY_ENV, VITE_FB_TARGET }).config).toBe("DEV");
      }
    }
  });
  it("the browser tests' dev server is on this machine, and no build can be", () => {
    // v19.3.0: the third choice. A build that is told "emulator" is what it was without it.
    for (const VITE_DEPLOY_ENV of ["", "preview", "production", undefined]) {
      const { config, isDevDb } = configFor({ DEV: true, VITE_DEPLOY_ENV, VITE_FB_TARGET: "emulator" });
      expect([new URL(config.databaseURL).hostname, config.projectId, isDevDb]).toEqual(["127.0.0.1", "demo-mgt-bookings", true]);
      expect(configFor({ DEV: false, VITE_DEPLOY_ENV, VITE_FB_TARGET: "emulator" })).toEqual(configFor({ DEV: false, VITE_DEPLOY_ENV }));
    }
  });
  it("only that exact word reaches it", () => {
    for (const VITE_FB_TARGET of [undefined, "", "dev", "prod", "Emulator", "true", "1"]) {
      expect(configFor({ DEV: true, VITE_DEPLOY_ENV: "", VITE_FB_TARGET }).config).toBe("DEV");
    }
  });
  // Each is a string of the third choice's own, so finding none says it was dropped whole.
  // Firebase's Auth has emulator code of its own in every build, which does nothing unasked.
  const OURS = ["demo-mgt-bookings", "127.0.0.1:9000", "127.0.0.1:9099", "for the browser tests"];
  it("the marks looked for in a build are in the source", () => {
    expect(OURS.filter((mark) => !fb.includes(mark))).toEqual([]);
  });
  it.runIf(existsSync(DIST))("a production build does not contain it", () => {
    const built = readdirSync(DIST, { recursive: true }).filter((f) => /\.(js|html)$/.test(f));
    const holding = built.filter((f) => OURS.some((mark) => readFileSync(join(DIST, f), "utf8").includes(mark)));
    expect([built.some((f) => /assets\/index-/.test(f)), holding]).toEqual([true, []]);
  });
  it("both builds hand the environment's name over, the /wa-connect page's too", () => {
    const line = 'define: { "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify(process.env.VERCEL_ENV || "") },';
    for (const f of ["vite.config.js", "vite.wa-connect.config.js"]) {
      expect([f, stripComments(read(f)).join("\n").includes(line)]).toEqual([f, true]);
    }
  });
});
