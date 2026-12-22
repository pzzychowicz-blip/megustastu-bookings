// tests/import-cycles.test.js
// v19.1.0: no file under src/ imports itself through others. A cycle works until a
// value one of them needs at module scope is not there yet, and that is a blank screen
// the build passes over. A dynamic import() loads later, so it is not counted.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, dirname, resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const files = readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.jsx?$/.test(f)).map((f) => join(SRC, f));

function importsOf(text, file) {
  const out = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\s[^;]*?from\s*["'](\.[^"']+)["']|^\s*import\s*["'](\.[^"']+)["']/gm)) {
    const base = resolve(dirname(file), m[1] || m[2]);
    const hit = [base, base + ".js", base + ".jsx"].find((p) => /\.jsx?$/.test(p) && existsSync(p));
    if (hit) out.push(hit);
  }
  return out;
}

function cyclesIn(graph) {
  const state = {}, path = [], found = [];
  (function walkAll() { Object.keys(graph).forEach(visit); })();
  function visit(f) {
    if (state[f] === 2) return;
    if (state[f] === 1) { found.push(path.slice(path.indexOf(f)).concat(f)); return; }
    state[f] = 1; path.push(f);
    (graph[f] || []).forEach(visit);
    path.pop(); state[f] = 2;
  }
  return found;
}

describe("imports under src/", () => {
  const graph = Object.fromEntries(files.map((f) => [f, importsOf(stripComments(readFileSync(f, "utf8")).join("\n"), f)]));

  it("reads the graph it judges", () => {
    expect(files.length).toBeGreaterThan(200);
    const atoms = graph[join(SRC, "components", "atoms.jsx")].map((f) => relative(SRC, f));
    expect(atoms).toContain(join("components", "PanelFrame.jsx"));
    expect(atoms).toContain(join("lib", "reduce-motion.js"));
    expect(cyclesIn({ a: ["b"], b: ["c"], c: ["a"] })).toEqual([["a", "b", "c", "a"]]);
  });

  it("holds no cycle", () => {
    expect(cyclesIn(graph).map((c) => c.map((f) => relative(SRC, f)).join(" → "))).toEqual([]);
  });
});
