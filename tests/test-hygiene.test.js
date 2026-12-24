// tests/test-hygiene.test.js — v18.0.0 phase 4
//
// One rule, about the tests themselves: **a test that greps JS or JSX source
// must strip comments before matching.**
//
// ── WHY THIS IS A GUARD AND NOT A CONVENTION ────────────────────────────────
// The convention already existed, and the tool already existed
// (`scripts/strip-comments.mjs`, v17.13.0, written after `check-style-invariants`
// and `a11y.test.js` each reported a false positive on prose about the thing
// they were hunting for). Two files used it. Nine did not, and nothing said so.
//
// That is the defect this repo names over and over — a fact kept in step by
// nothing gets written down N−1 times, and the missing one is invisible. It
// bit a THIRD time in v18.0.0 phase 4: `tests/settings-tabs.test.js` greps
// `useKeyboardShortcuts.js` for the `visibleTabs(` call, and the comment
// directly ABOVE that call quotes `visibleTabs(can)` in prose. Measured on the
// real file:
//
//   RAW      first `visibleTabs(` args → "can"
//   STRIPPED first `visibleTabs(` args → "K.can,K.hasModule"
//
// So the raw read answers with the SENTENCE ABOUT THE CALL. It would have
// failed the build for a correct consumer, and — worse, and the reason this is
// a guard — a `toContain("can")` assertion would have PASSED over a consumer
// that had dropped the gate entirely, because the comment satisfies it forever.
// A checker that cannot fail is worse than no checker.
//
// ── WHAT IS DELIBERATELY EXEMPT ─────────────────────────────────────────────
// CSS and HTML. `stripComments` is the JS/JSX stripper: it treats `//` as a
// line comment, and in CSS a bare `//` appears inside an unquoted
// `url(https://…)`, where running it would truncate the rest of the line.
// `tests/stylesheet.test.js` keeps its own CSS stripper for that reason, and
// `tests/csp.test.js` reads `index.html` raw because the bytes it hashes are
// the bytes the browser gets. This guard only looks at `.js` / `.jsx` / `.mjs`
// reads, so those are outside it by construction rather than by exemption.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { APP_FILES, appCode, appSource } from "./app-source.js";
import { BLOCK_FILES, VIEW_FILES, blockCode, viewCode } from "./timeline-source.js";

const TESTS = dirname(fileURLToPath(import.meta.url));

// ── Detection ───────────────────────────────────────────────────────────────
// Two facts about a file, deliberately independent of HOW it spells the read.
// The first version matched `readFileSync(<path>.js")` and under-counted by
// four, because a test is free to wrap the call in a local helper (`code(...)`,
// `src(...)`) — and a guard that silently sees fewer files than it thinks is
// the same class of defect it exists to catch.
//
// So: does the file read from disk AT ALL, and does it name a JS/JSX/MJS path
// OUTSIDE an import? The second half is what excludes the `import … from
// "../src/lib/roles.js"` lines every test has, which are module resolution and
// not a source read.
const READS_DISK = /\breadFileSync\s*\(/;
const CODE_PATH = /"[^"]*\.(?:js|jsx|mjs)"/;

function namesCodePath(src) {
  return src.split("\n").some((line) => {
    const l = line.trim();
    if (l.startsWith("import ") || l.startsWith("} from ") || l.startsWith("* ") || l.startsWith("//")) return false;
    if (/\bfrom\s+"/.test(l)) return false;
    return CODE_PATH.test(l);
  });
}

const scans = ([, src]) => READS_DISK.test(src) && namesCodePath(src);

// This file's own prose quotes `readFileSync(` and JS paths repeatedly — which
// is exactly the hazard under test — so it reads itself out of the list rather
// than pretending the irony away.
const SELF = "test-hygiene.test.js";

// Exemptions carry a REASON and are expected to have been checked, the
// `check:style` marker convention. Empty today, and that is the point: it stays
// empty unless somebody can say why a raw read is right.
const EXEMPT = {
  // "some.test.js": "why a raw read is correct here",
  // v18.8.0: it reads the three bundled media samples (a JPEG, an Ogg, a PDF)
  // to compare bytes served with bytes on disk, and reads no source; the .js
  // path the detector finds is `vi.mock("../api/_lib/gemini.js")`.
  "api-handlers.test.js": "reads binary media fixtures byte for byte, never JS source",
};

const files = readdirSync(TESTS)
  .filter((f) => f.endsWith(".test.js") && f !== SELF)
  .map((f) => [f, readFileSync(join(TESTS, f), "utf8")]);

describe("a test that greps JS source strips comments first", () => {
  it("has tests to check, so an empty glob cannot pass this file", () => {
    // The guard against the guard. A rename or a moved directory would leave
    // every assertion below iterating nothing and reporting green.
    expect(files.length).toBeGreaterThanOrEqual(20);
  });

  it("finds the source-scanning tests, and there are several", () => {
    // A floor, not the exact count: the number is free to grow and the guard
    // must not need editing when it does. It exists so a detector that has
    // quietly stopped matching anything cannot report green.
    const scanners = files.filter(scans);
    expect(scanners.length).toBeGreaterThanOrEqual(9);
  });

  // WHAT THIS CHECKS, EXACTLY: that a source-scanning test has the stripper in
  // hand — not that every read in it is stripped. A file may legitimately hold
  // both, and one does: `stylesheet.test.js` strips `main.jsx` and reads
  // `public/sw.js` RAW on purpose, because that assertion counts how often the
  // app's name appears in the file's text, header comment included (measured:
  // stripping took the count 3 → 2 and turned the suite red). So this is a
  // prompt to make the choice, not a proof that every choice was made well —
  // and saying so is the point, because a guard that claims more than it checks
  // is the thing this file exists to catch.
  it("every one of them imports stripComments", () => {
    const offenders = files
      .filter(([f, src]) => scans([f, src]) && !EXEMPT[f])
      .filter(([, src]) => !src.includes("strip-comments.mjs"))
      .map(([f]) => f);
    expect(offenders).toEqual([]);
  });

  it("every exemption names a file that exists and gives a reason", () => {
    Object.entries(EXEMPT).forEach(([f, why]) => {
      expect(files.some(([n]) => n === f)).toBe(true);
      expect(typeof why === "string" && why.length > 10).toBe(true);
    });
  });
});

// v18.13.1: `tests/app-source.js` is the one reader of App.jsx, so a hook joining
// its list widens every pin at once. A test that goes round it still passes, which
// is the defect: once its subject moves, a negative or an order pin passes while
// checking nothing. A bare "App.jsx" is left alone: it is a label, or a row in a
// table of positive pins, and a positive pin reports a move by failing. An
// `import(` is module resolution, not a source read: `first-render` runs App.
const READS_APP = /["'`](?:\.{1,2}\/)*(?:src)?\/App\.jsx["'`]|(?:(?<!\.push)\(|,\s*)["'`]App\.jsx["'`]\s*\)/;
const readsApp = (line) => !line.trim().startsWith("//") && !/\bimport\(/.test(line) && READS_APP.test(line);

describe("a test reads App's source through tests/app-source.js", () => {
  it("names App.jsx in no read of its own", () => {
    const offenders = files
      .filter(([, src]) => src.split("\n").some(readsApp))
      .map(([f]) => f);
    expect(offenders).toEqual([]);
  });

  it("the detector knows each shape a read has taken", () => {
    // The guard against the guard: these are the spellings the v18.13.1 sweep
    // replaced, and one it stopped seeing would report green over all of them.
    [
      'read("App.jsx")',
      'read("src/App.jsx")',
      'read("src", "App.jsx")',
      'read("../src/App.jsx")',
      'new URL("../src/App.jsx", import.meta.url)',
      'join(HERE, "..", "src", "App.jsx")',
      'readFileSync("src/App.jsx", "utf8")',
      // /code-review: spellings no test has used yet, and a new test could.
      "read('src/App.jsx')",
      "read(`src/App.jsx`)",
      'read("./src/App.jsx")',
      'readFileSync(join(SRC, "App.jsx"), "utf8")',
      'readFileSync(SRC + "/App.jsx", "utf8")',
    ].forEach((read) => expect(readsApp(read), read).toBe(true));
    [
      'hasnt(App, "App.jsx", X)',
      'offenders.push("App.jsx")',
      '"/src/App.jsx"',
      '["App.jsx", /x/]',
      'await import("../src/App.jsx")',
    ].forEach((label) => expect(readsApp(label), label).toBe(false));
  });

  it("the helper answers with App's source, imports included", () => {
    expect(appSource()).toMatch(/^import /m);
    expect(appCode()).toContain("function BookingApp(");
    expect(APP_FILES[0]).toBe("App.jsx");
  });
});

describe("the stripper answers the question it is imported for", () => {
  it("returns the CALL's arguments where a raw read returns the comment's", async () => {
    // The measured case, pinned rather than described. If `stripComments` ever
    // stops skipping a comment that quotes a call, this fails here — in the one
    // file whose subject is that hazard — instead of silently weakening nine
    // other tests at once.
    const { stripComments } = await import("../scripts/strip-comments.mjs");
    const src = [
      "// v18.0.0: through `visibleTabs(can)`, not the raw list.",
      "const TABS = visibleTabs(K.can, K.hasModule).map(t => t.id);",
    ].join("\n");
    const argsOf = (s) => {
      const i = s.indexOf("visibleTabs(");
      return i < 0 ? null : s.slice(i + "visibleTabs(".length, s.indexOf(")", i));
    };
    expect(argsOf(src)).toBe("can");                       // the hazard
    expect(argsOf(stripComments(src).join("\n"))).toBe("K.can, K.hasModule");
  });

  it("leaves a // inside a string alone", () => {
    // The property that makes it safe to apply to a file holding URLs — and the
    // reason it is a character scanner rather than a regex.
    return import("../scripts/strip-comments.mjs").then(({ stripComments }) => {
      const out = stripComments('const u = "https://example.com/x"; // gone').join("\n");
      expect(out).toContain("https://example.com/x");
      expect(out).not.toContain("gone");
    });
  });

  it("does not mistake a JSX self-closing tag for a regex", () => {
    // /code-review, and the reason this guard's arrival mattered: widening the
    // stripper from 2 callers to 13 without checking its blind spots is how a
    // shared checker quietly stops checking. `regexAllowedAfter` says a `/`
    // after `}` may open a regex (true in JS: `if(x){}/re/`), so `<Foo a={b} />`
    // followed by a trailing comment opened a pseudo-regex at `/>`, ran
    // unterminated to end of line, and emitted the COMMENT as code.
    return import("../scripts/strip-comments.mjs").then(({ stripComments }) => {
      const line = "  <Foo a={b} /> // aria-modal here";
      expect(stripComments(line).join("")).toBe("  <Foo a={b} /> ");
      // …without giving up the two things it must keep doing.
      expect(stripComments("  const re = /a>b/; // x").join("")).toBe("  const re = /a>b/; ");
      expect(stripComments('  if(/Edg\\//.test(ua)) br="Edge";').join(""))
        .toBe('  if(/Edg\\//.test(ua)) br="Edge";');
    });
  });
});

// v19.3.0 (#17): the same for the Timeline, whose block is files of its own.
const READS_TIMELINE = /["'`](?:[^"'`]*\/)?TimelineView\.jsx["'`],?\s*(?:\)|import\.meta|"utf8")/;
const readsTimeline = (line) => !line.trim().startsWith("//") && !/\bimport\(/.test(line) && READS_TIMELINE.test(line);

describe("a test reads the Timeline's source through tests/timeline-source.js", () => {
  it("names TimelineView.jsx in no read of its own", () => {
    expect(files.filter(([, src]) => src.split("\n").some(readsTimeline)).map(([f]) => f)).toEqual([]);
  });
  it("the detector knows each shape a read had, and leaves a label and a table of positive pins alone", () => {
    [
      'read("components/TimelineView.jsx")',
      'read("src", "components", "TimelineView.jsx")',
      'src("TimelineView.jsx")',
      'code(join(ROOT, "src/components/TimelineView.jsx"), "utf8")',
      'new URL("../src/components/TimelineView.jsx", import.meta.url)',
      'join(dirname(fileURLToPath(import.meta.url)), "..", "src", "components", "TimelineView.jsx")',
    ].forEach((read) => expect(readsTimeline(read), read).toBe(true));
    [
      'for (const f of ["TimelineView.jsx", "ListView.jsx", "PlanView.jsx"]) {',
      '"components/TimelineView.jsx":     { marks: 2, what: "x" },',
      '["components/TimelineView.jsx", /title=/],',
    ].forEach((label) => expect(readsTimeline(label), label).toBe(false));
  });
  it("the helper answers with every file, the view last", () => {
    expect(VIEW_FILES.at(-1)).toBe("components/TimelineView.jsx");
    expect(BLOCK_FILES.length).toBeGreaterThan(1);
    expect(viewCode()).toContain("export const TimelineView = memo(");
    expect(blockCode()).toContain("export function blockFace(");
  });
});
