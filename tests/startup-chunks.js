// tests/startup-chunks.js — v19.1.0. What the BUILD downloads before the app can paint,
// shared by the files that hold a lazy split (tests/inbox-lazy.test.js, whose helper this
// was, and tests/settings-labels-lazy.test.js). A lazy split is undone by ONE static
// import anywhere, with no error and no warning, so the build is what is read.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
export const built = existsSync(join(DIST, "index.html"));
export const chunk = (f) => readFileSync(join(DIST, "assets", f), "utf8");

// The entry, and every chunk it imports STATICALLY, transitively. A dynamic `import()`
// is not followed, which is the whole difference.
export function startupChunks() {
  const html = readFileSync(join(DIST, "index.html"), "utf8");
  const entry = html.match(/<script type="module"[^>]*src="\/assets\/([^"]+)"/)[1];
  const seen = new Set();
  (function walk(f) {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of chunk(f).matchAll(/(?:^|[;}\n])\s*import\s*(?:[^"'()]*?from\s*)?["']\.\/([^"']+\.js)["']/g)) walk(m[1]);
  })(entry);
  return [...seen];
}
export const everyChunk = () => readdirSync(join(DIST, "assets")).filter((f) => f.endsWith(".js"));
