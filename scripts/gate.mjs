// ── The gate ──────────────────────────────────────────────────────────────
// `npm run gate`: what CI's `verify` job runs, one line per step, so a green run
// here and a green PR mean the same thing. Run it before every commit.
//
// It is a script because the shell block it replaces lied twice. Each step ended
// in a grep or a tail, and a pipeline reports its LAST command's status, so a tree
// that did not compile printed healthy-looking lines and exit 0. Here every step's
// own exit code decides.
//
// Why each step reports the line it does:
// - Install. CI starts from `npm ci`; this machine runs whatever node_modules holds.
//   A worktree with an old ESLint passed here and failed in CI (v18.9.0). `npm ls`
//   cannot see drift inside a range, so run `npm ci` after a pull that changes the
//   lockfile.
// - Build. `npm run build` is two builds and ends on the /wa-connect bundle, so the
//   app's own entry is picked out by name.
// - Lint. ESLint's last line ("0 errors ... fixable") is about what --fix could
//   repair. The verdict is the "N problems" line.
// - The build finishes before the tests start: five test files read dist/.

import { execFileSync, spawn } from "node:child_process";

const started = Date.now();
const failed = [];

// ── Running a step ────────────────────────────────────────────────────────
// Resolves with the exit status and the output, without colour codes, stack frames
// or blank lines. setEncoding matters: a chunk can end inside a multi-byte character.
function run(command, args) {
  return new Promise((resolve) => {
    let out = "";
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8");
      stream.on("data", (chunk) => { out += chunk; });
    }
    child.on("error", (error) => resolve({ ok: false, lines: [String(error)] }));
    child.on("close", (code) => resolve({
      ok: code === 0,
      lines: out
        .replace(/\u001b\[[0-9;]*[A-Za-z]/g, "")
        .split("\n")
        .filter((line) => line.trim() !== "" && !/^\s+at /.test(line)),
    }));
  });
}

function report(name, ok, line, details = []) {
  console.log((ok ? "ok    " : "FAIL  ") + name.padEnd(9) + line.trim());
  for (const detail of details) console.log("      " + detail);
  if (!ok) failed.push(name);
}

function finish() {
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(failed.length ? "\ngate FAILED: " + failed.join(", ") : "\ngate passed in " + seconds + " s");
  process.exit(failed.length ? 1 : 0);
}

// ── What a failure shows ──────────────────────────────────────────────────
// A list that is cut says so, or a reader takes it for the whole of it.
function cut(lines, limit) {
  return lines.length <= limit ? lines : [...lines.slice(0, limit), "... " + (lines.length - limit) + " more lines not shown"];
}

// ESLint lists every warning too, so keep only the errors, each with its file.
function lintErrors(lines) {
  const errors = [];
  let file = "";
  for (const line of lines) {
    if (line.startsWith("/")) file = line.replace(process.cwd() + "/", "");
    else if (/^\s+\d+:\d+\s+error\s/.test(line)) errors.push(file + ":" + line.trim());
    else if (/too many warnings/i.test(line)) errors.push(line.trim());
  }
  // No error line at all means ESLint itself crashed: show what it said.
  return errors.length ? cut(errors, 20) : lines.slice(-15);
}

// Vitest prints its failures after the run, under a "Failed ..." rule.
function testFailures(lines) {
  const start = lines.findIndex((line) => /Failed (Tests|Suites)/.test(line));
  return start < 0 ? lines.slice(-30) : cut(lines.slice(start), 45);
}

// ── The steps ─────────────────────────────────────────────────────────────
const install = await run("npm", ["ls", "--depth=0"]);
if (!install.ok) {
  const mismatched = install.lines.filter((line) => /invalid|UNMET|extraneous/.test(line) && !line.startsWith("npm"));
  if (mismatched.length) report("install", false, "node_modules does not match package.json: run npm ci, then the gate again", cut(mismatched, 8));
  else report("install", false, "npm ls failed, the last lines of its output:", install.lines.slice(-15));
  finish();
}

const build = await run("npm", ["run", "build"]);
const entry = build.lines.find((line) => /assets\/index-\S+\.js/.test(line));
if (!build.ok || !entry) {
  report("build", false, build.ok ? "no main entry (assets/index-*.js) in the output" : "the last lines of its output:", build.lines.slice(-15));
  finish();
}
report("build", true, entry.replace(/\s+/g, " "));

// These three only read, so they run together.
const [tests, lint, style] = await Promise.all([
  run("npm", ["test"]),
  run("npm", ["run", "lint"]),
  run("npm", ["run", "check:style"]),
]);
const count = tests.lines.find((line) => /^\s*Tests\s+\d/.test(line)) ?? "no test count in the output";
report("tests", tests.ok, count.replace(/^\s*Tests\s+/, ""), tests.ok ? [] : testFailures(tests.lines));
const problems = lint.lines.find((line) => /\d+ problems? \(/.test(line)) ?? (lint.ok ? "0 problems" : "no verdict in the output, its last lines:");
report("lint", lint.ok, problems.replace(/^\W+/, ""), lint.ok ? [] : lintErrors(lint.lines));
const breach = style.lines.findIndex((line) => /violations/.test(line));
report("style", style.ok, style.ok ? "0 violations" : style.lines[breach] ?? "no verdict in the output",
  style.ok ? [] : breach < 0 ? style.lines.slice(-15) : cut(style.lines.slice(breach + 1), 30));

// ── The two suites on the emulators ───────────────────────────────────────
// Each is a CI job of its own, so nothing above can catch what they would. They need
// Java and firebase-tools (and the second a browser), so they are named, not run.
const EMULATED = [
  ["rules", "test:rules", ["database.rules.json", "tests/rules", "tests/memory-cases.js", "firebase.json", "vitest.rules.config.js"]],
  ["e2e", "test:e2e", ["src", "index.html", "vite.config.js", "database.rules.json", "firebase.json", "tests/e2e", "tests/memory-cases.js", "playwright.config.js"]],
];
for (const [name, script, paths] of EMULATED) {
  try {
    const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const base = git("merge-base", "origin/main", "HEAD");
    const touched = [git("diff", "--name-only", base, "--", ...paths), git("ls-files", "--others", "--exclude-standard", "--", ...paths)]
      .filter(Boolean).join("\n").split("\n").filter(Boolean);
    const shown = touched.slice(0, 4).join(" ") + (touched.length > 4 ? " and " + (touched.length - 4) + " more" : "");
    if (touched.length) console.log("next  " + name.padEnd(9) + "run npm run " + script + " too, this branch changes " + shown);
  } catch {
    console.log("next  " + name.padEnd(9) + "could not compare with origin/main: if what it covers changed, run npm run " + script + " too");
  }
}

finish();
