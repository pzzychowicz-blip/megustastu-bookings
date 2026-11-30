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
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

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
  it("both builds hand the environment's name over, the /wa-connect page's too", () => {
    const line = 'define: { "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify(process.env.VERCEL_ENV || "") },';
    for (const f of ["vite.config.js", "vite.wa-connect.config.js"]) {
      expect([f, stripComments(read(f)).join("\n").includes(line)]).toEqual([f, true]);
    }
  });
});
