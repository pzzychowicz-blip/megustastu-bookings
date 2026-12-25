import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import process from 'node:process'
import { defineConfig, configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { renderPrivacy } from './scripts/privacy-page.mjs'

// ── v18.0.0 phase 5b/2: the simulator is not DEPLOYED, not merely unreachable ─
//
// Phase 5b got the simulator out of the ENTRY chunk, which is what stops it
// running. It did not stop it SHIPPING: Rollup emits a chunk for a dynamic
// `import()` even inside a branch it has folded to dead code, so
// `WaSimulator-*.js`, `wa-sim-*.js` and `wa-sim-scenarios-*.js` were still
// written to `dist/` and served from the restaurant's CDN. Inert, and still
// developer tooling on a production deployment (Patryk's call, session 5).
//
// This strips them at the source: in a production build the four simulator
// modules resolve to ONE virtual stub, so the chunks contain no simulator code
// to begin with. It is not an optimisation and not defence in depth — it is the
// difference between "cannot be run" and "is not there".
//
// **The condition mirrors `WA_SANDBOX` exactly** (`src/lib/waSandbox.js`:
// `SANDBOX_DEPLOY || import.meta.env.DEV`, where `SANDBOX_DEPLOY` is
// `import.meta.env.VITE_FB_TARGET === "dev"`), because
// two conditions that merely agree today are two conditions:
//   · `serve` (the dev server)        → keep. WA_SANDBOX is true there.
//   · `build` with VITE_FB_TARGET=dev → keep. That is the sandbox deployment.
//   · `build` otherwise              → STRIP. That is production.
//
// The stub's functions THROW rather than no-op. They are unreachable — the
// caller sits behind the same `WA_SANDBOX` that chose this stub — so the choice
// only decides what happens if that ever stops being true, and a silent no-op
// simulator is the worse of the two failures.
const SIM_MODULES = [
  "src/components/whatsapp/WaSimulator.jsx",
  "src/lib/wa-sim.js",
  "src/lib/wa-sim-scenarios.js",
  "src/lib/wa-backend-sim.js",
];
// The filename half of each path, extension stripped — the fragment every
// specifier for that module must contain, however it is spelled relatively.
const SIM_BASENAMES = SIM_MODULES.map((m) => m.split("/").pop().replace(/\.[jt]sx?$/, ""));
const SIM_STUB_ID = "\0mgt:wa-sim-stub";
// One stub for all four, so the export lists cannot drift apart per module.
// Every name any importer destructures has to appear here or Rollup's import
// analysis fails the build — which is the right failure: it is a compile-time
// signal that a new simulator export reached production code.
const SIM_STUB = [
  "const gone = (name) => () => {",
  "  throw new Error('[wa-sim] ' + name + ' is not available in this build. The',",
  "    'simulator is stripped from production by vite.config.js; reaching this',",
  "    'means a WhatsApp surface lost its sandbox gate.');",
  "};",
  "export const SCENARIOS_BY_ID = {};",
  "export const SCENARIOS = [];",
  "export const WaSimulator = gone('WaSimulator');",
  "export const simulateInbound = gone('simulateInbound');",
  "export const seedSampleBookings = gone('seedSampleBookings');",
  "export const clearWaSimBookings = gone('clearWaSimBookings');",
  "export const simulateBurst = gone('simulateBurst');",
  "export const backendInbound = gone('backendInbound');",
  "export const postFakeWebhook = gone('postFakeWebhook');",
  "export const postSimInbound = gone('postSimInbound');",
  "export const suggestCustomerReply = gone('suggestCustomerReply');",
  "export const generateScenario = gone('generateScenario');",
].join("\n");

function stripSimulator(isSandbox) {
  return {
    name: "mgt-strip-wa-simulator",
    apply: "build",
    enforce: "pre",
    resolveId(source, importer) {
      if (isSandbox) return null;
      if (source === SIM_STUB_ID) return SIM_STUB_ID;
      // Cheap reject FIRST. Without it this hook awaited a full `this.resolve`
      // for every specifier in the graph — node_modules included — to compare
      // against four fixed paths: a second resolution pass over the whole build
      // for four possible hits.
      //
      // DERIVED from SIM_MODULES, not hand-written. The hand-written version was
      // `/wa-sim|WaSimulator/`, which silently stopped stubbing
      // `wa-backend-sim.js` — that name does not contain the substring "wa-sim"
      // ("wa-backend-sim" breaks as "…d-sim"). A filter listing the same set as
      // the thing it filters is the two-lists defect this repo names everywhere;
      // adding a module to SIM_MODULES now updates this automatically.
      if (!SIM_BASENAMES.some((b) => source.includes(b))) return null;
      // Then resolve through Vite, so a relative specifier from any importer
      // lands on the same absolute path this list is matched against.
      return this.resolve(source, importer, { skipSelf: true }).then((r) => {
        if (!r) return null;
        const id = r.id.split("?")[0].replace(/\\/g, "/");
        return SIM_MODULES.some((m) => id.endsWith("/" + m)) ? SIM_STUB_ID : null;
      });
    },
    load(id) {
      return id === SIM_STUB_ID ? SIM_STUB : null;
    },
  };
}


// ── v18.0.0 phase 6: the install card names the RIGHT restaurant ─────────────
//
// `public/manifest.webmanifest` is the PWA install card and the home-screen add
// sheet. Its `name`/`short_name` are the APP's name and are pinned to `APP_NAME`
// by `tests/stylesheet.test.js`; its `description` was the last place in the
// repo where a RESTAURANT's name was authored into a static file — and a static
// file imports nothing, so a per-tenant value there is a build step rather than
// a constant. That is what this is.
//
// The source file is now tenant-NEUTRAL ("Staff booking management"), so it is
// correct standing alone and names nobody. This appends the restaurant from
// `src/tenants/<slug>.js` → `profile.name`, the same module `firebase.js`
// selects with `VITE_TENANT` and the same one the WhatsApp prompts take their
// context from.
//
// It runs in BOTH dev and build, from ONE loader, because two paths that merely
// agree today are two paths: a middleware serves the generated file on the dev
// server, and `closeBundle` writes it into `outDir`. `closeBundle` and not
// `generateBundle` — Vite copies `public/` AFTER the bundle is emitted, so an
// emitted asset of the same name is overwritten by the source file; writing last
// is what makes the generated one win.
// The tenant this build is for, and the project root it was read from. ONE
// loader for every plugin that fills a static file from the profile (v18.7.0
// /code-review: the privacy notice had its own copy of these four lines, and
// two copies of "which restaurant is this" is two restaurants waiting to happen).
//
// An ABSOLUTE file URL, and it has to be. Vite bundles this config into
// `node_modules/.vite-temp/` before running it, so a relative specifier
// resolves against THAT directory and the import fails with a
// `.vite-temp/src/tenants/mgt.js` that has never existed. `process.cwd()` is
// the project root during both `serve` and `build`, which is also what makes
// the callers' readFileSync correct.
async function loadTenant() {
  const slug = process.env.VITE_TENANT || "mgt";
  const root = process.cwd();
  const { profile } = await import(pathToFileURL(join(root, "src", "tenants", slug + ".js")).href);
  return { root, profile };
}

function tenantManifest() {
  let outDir = "dist";
  async function build() {
    const { root, profile } = await loadTenant();
    const src = JSON.parse(readFileSync(join(root, "public", "manifest.webmanifest"), "utf8"));
    // Appended, never replaced: the neutral sentence is the one thing this
    // cannot get wrong, and a tenant with no `name` still gets a usable card.
    const name = profile && profile.name ? String(profile.name).trim() : "";
    return JSON.stringify(
      Object.assign({}, src, { description: name ? src.description + " for " + name : src.description }),
      null, 2,
    ) + "\n";
  }
  return {
    name: "mgt-tenant-manifest",
    configResolved(cfg) { outDir = cfg.build.outDir || "dist"; },
    configureServer(server) {
      server.middlewares.use(function (req, res, next) {
        if ((req.url || "").split("?")[0] !== "/manifest.webmanifest") return next();
        build().then(function (body) {
          res.setHeader("Content-Type", "application/manifest+json");
          res.end(body);
        }, next);
      });
    },
    async closeBundle() {
      writeFileSync(join(outDir, "manifest.webmanifest"), await build());
    },
  };
}

// ── v18.7.0: the public privacy notice names the RIGHT restaurant too ────────
//
// `public/privacy.html` is the page Meta asks for before it will publish a
// WhatsApp app, served at `/privacy` (a rewrite in `vercel.json`). Its
// restaurant name and legal owner are tokens filled from the tenant's
// `profile`, by the same shape as `tenantManifest()` above and for the same
// reasons: one loader for dev and build, and `closeBundle` so the generated
// file wins over the copy of `public/`.
// The fill itself is `scripts/privacy-page.mjs`, so a test can call it.
//
// The dev middleware answers BOTH spellings, because the dev server has no
// `vercel.json`: `/privacy` is the address that is published, `/privacy.html`
// the file Vite would otherwise serve with its tokens showing.
function tenantPrivacy() {
  let outDir = "dist";
  async function build() {
    const { root, profile } = await loadTenant();
    return renderPrivacy(readFileSync(join(root, "public", "privacy.html"), "utf8"), profile);
  }
  return {
    name: "mgt-tenant-privacy",
    configResolved(cfg) { outDir = cfg.build.outDir || "dist"; },
    configureServer(server) {
      server.middlewares.use(function (req, res, next) {
        const path = (req.url || "").split("?")[0];
        if (path !== "/privacy" && path !== "/privacy.html") return next();
        build().then(function (body) {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(body);
        }, next);
      });
    },
    async closeBundle() {
      writeFileSync(join(outDir, "privacy.html"), await build());
    },
  };
}

// ── v18.9.0: the /wa-connect page, a second document ─────────────────────────
//
// `wa-connect.html` is built by its OWN config (`vite.wa-connect.config.js`,
// the second half of `npm run build`), into `dist/` beside the app, and
// `vercel.json` rewrites `/wa-connect` to it with a CSP of its own that lets
// Meta's SDK run (the app's CSP does not, and does not change).
//
// Its own build and not a second `input` here, because that was measured: as
// a second input, the modules the two pages share (src/firebase.js, the
// atoms, the constants, the stylesheet) left the app's entry (156.8 → 123.6
// kB gz) for six shared chunks totalling 37.9, i.e. 4.6 kB gz more for the
// app to load, and more requests, for a page an admin opens once. Built
// apart, the app's output is what it was, and the page carries its own copy
// of React and Firebase, which only that page downloads.
//
// The dev server serves every HTML file in the root and has no `vercel.json`,
// so this middleware is the rewrite there: the published address works on
// both, and the Settings link needs no DEV branch.
function waConnectPage() {
  return {
    name: "mgt-wa-connect-page",
    configureServer(server) {
      server.middlewares.use(function (req, res, next) {
        const [path, query] = (req.url || "").split("?");
        if (path === "/wa-connect") req.url = "/wa-connect.html" + (query ? "?" + query : "");
        next();
      });
    },
  };
}

// /code-review: hoisted out of the manualChunks callback. A regex literal is
// re-evaluated every time control reaches it, so inline these allocated two
// RegExp objects per module id inspected, on every build.
//
// The alternations are ordered LONGEST-FIRST. `react` before `react-dom` also
// works, but only because the trailing separator fails on the hyphen and the
// engine backtracks — correctness resting on a backtrack that a later edit to
// the terminator would silently remove, taking every `react-*` package with it.
const VENDOR_REACT = /[\\/]node_modules[\\/](react-dom|react|scheduler)[\\/]/;
const VENDOR_FIREBASE = /[\\/]node_modules[\\/](@firebase|firebase)[\\/]/;

// https://vite.dev/config/
export default defineConfig(function ({ command }) {
  // Exactly `WA_SANDBOX`'s two truthy cases; see the note above the plugin.
  const isSandbox = command === "serve" || process.env.VITE_FB_TARGET === "dev";
  return {
  plugins: [react(), stripSimulator(isSandbox), tenantManifest(), tenantPrivacy(), waConnectPage()],

  // v19.3.0: the browser tests' dev server (playwright.config.js) runs beside `npm run dev`
  // in one folder. Vite 8.4 lets one server run on a cache, so theirs is another: sharing
  // it (`--bypass-lock`) is two servers rewriting one set of prepared packages.
  cacheDir: process.env.VITE_FB_TARGET === "emulator" ? "node_modules/.vite-e2e" : "node_modules/.vite",

  // v18.6.0: which Vercel environment built this ("production", "preview", or
  // "" anywhere else). Two readers: src/firebase.js, which sends a PREVIEW to
  // the DEV database (v19.0.0; it was on the restaurant's until then), and the
  // schema gate, where a preview never announces (src/lib/schema.js,
  // `mayAnnounceFrom`). Not a VITE_ variable of Vercel's own, so it does not
  // depend on the project's preset. vite.wa-connect.config.js has the same line.
  define: { "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify(process.env.VERCEL_ENV || "") },

  // ── The rules suite runs somewhere else, on purpose ──────────────────────
  // `tests/rules/**` drives a LOCAL Firebase RTDB emulator against the real
  // database.rules.json. The emulator is a Java jar, and CI (.github/workflows/
  // ci.yml) runs `npm test` on ubuntu-latest with no JVM and no emulator — so
  // leaving those files inside vitest's default include would break every PR.
  //
  // They run under their own config instead: `npm run test:rules`, which starts
  // the emulator via `firebase emulators:exec` and shuts it down afterwards.
  // See vitest.rules.config.js and database.rules.README.md.
  //
  // `tests/e2e/**` (v19.3.0) is the browser's, for the same reason: `npm run test:e2e`,
  // with playwright.config.js. `.claude/worktrees/**` is other checkouts of this repo, each
  // with the whole suite in it: the main folder holds them all.
  //
  // The import above moved from 'vite' to 'vitest/config' (a superset) so that
  // `configDefaults` is available — spelling the default excludes out by hand
  // would silently drop node_modules/dist the day vitest changes them.
  test: {
    exclude: [...configDefaults.exclude, "tests/rules/**", "tests/e2e/**", ".claude/worktrees/**"],
  },

  build: {
    rollupOptions: {
      output: {
        // ── v17.15.1: vendor chunking ──────────────────────────────────────
        // React and Firebase are ~60% of the main chunk and do not change
        // between OUR releases — but before this every version bump handed the
        // tablet a fresh 203 kB gz to download, because it was all one file
        // with one content hash.
        //
        // Split out, their hashes stay put across a deploy, so the service
        // worker's cache-first /assets/ branch (public/sw.js) serves them from
        // disk and only the app chunk is re-fetched. This app ships versions
        // often, which is exactly what makes the split worth having.
        //
        // Firebase is one group, not three: app/auth/database share internal
        // @firebase/* utils, and splitting them finer just moves shared code
        // into a fourth chunk without reducing what a release invalidates.
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (VENDOR_REACT.test(id)) return 'vendor-react';
          if (VENDOR_FIREBASE.test(id)) return 'vendor-firebase';
        },
      },
    },
  },
  };
})
