// tests/vercel-functions.test.js — v19.0.0
//
// Where the server functions run and how long one may take (vercel.json). Vercel
// reads this file only when it builds, so a mistake here is a failed deployment
// rather than a failed test, and two of the mistakes are quiet:
//
//   · a `functions` key that names a file this project does not deploy FAILS THE
//     BUILD. The three simulator handlers are on the sandbox and not on
//     production (.vercelignore), so a key that names one, or a wildcard that
//     only they match, would build the sandbox and break the restaurant's.
//   · a new endpoint that nobody decided about gets Vercel's default, 300
//     seconds of somebody waiting.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (f) => fileURLToPath(new URL("../" + f, import.meta.url));
const vercel = JSON.parse(readFileSync(at("vercel.json"), "utf8"));
// Names, without the extension: this file reads no JavaScript.
const endpoints = readdirSync(at("api")).filter((f) => /\.js$/.test(f)).map((f) => f.slice(0, -3));
const onSandboxOnly = (f) => /^wa-sim-/.test(f);
const nameOf = (key) => (/^api\/([a-z-]+)\.js$/.exec(key) || [])[1];

// They keep Vercel's own limit: the webhook (a history delivery is a long one,
// and what is cut is sent again), the nightly job (a resumable batch), and the
// onboarding (cut half way, it has spent Meta's one sync of the phone's chats).
const UNLIMITED = ["wa-inbound", "wa-onboard", "wa-prune"];
// The free plan's ceiling, on every function.
const HOBBY_MAX = 300;

describe("vercel.json — the server functions", () => {
  it("run in one region, beside the databases (europe-west1 is in Belgium; cdg1 is Paris)", () => {
    expect(vercel.regions).toEqual(["cdg1"]);
  });
  it("the simulator's handlers are the ones production does not deploy", () => {
    const lines = readFileSync(at(".vercelignore"), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    expect(lines.filter((l) => /\.js$/.test(l)).join(" ")).toMatch(/^api\/wa-sim-\*\.js$/);
    expect(endpoints.filter(onSandboxOnly).length).toBeGreaterThan(0);
  });
  it("every limit names one file that both deployments have", () => {
    const keys = Object.keys(vercel.functions);
    expect(keys.length).toBeGreaterThan(0);
    for (const k of keys) {
      const f = nameOf(k); // a name, never a wildcard
      expect([k, endpoints.includes(f), onSandboxOnly(f)]).toEqual([k, true, false]);
    }
  });
  it("every endpoint is decided: a limit, or Vercel's own on purpose", () => {
    const limited = Object.keys(vercel.functions).map(nameOf);
    expect([...limited, ...UNLIMITED].sort()).toEqual(endpoints.filter((f) => !onSandboxOnly(f)).sort());
  });
  it("a member of staff waits a minute at most, two for a file, and no limit passes the plan's", () => {
    for (const [k, v] of Object.entries(vercel.functions)) {
      expect([k, Object.keys(v)]).toEqual([k, ["maxDuration"]]);
      expect([k, v.maxDuration]).toEqual([k, nameOf(k) === "wa-media" ? 120 : 60]);
      expect(v.maxDuration).toBeLessThanOrEqual(HOBBY_MAX);
    }
  });
});
