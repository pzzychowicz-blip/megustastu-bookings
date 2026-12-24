// tests/save-refusals.test.js — v19.3.0
//
// What staff read when this device stops a save itself: Patryk's words, in one place
// (`lib/dbError.js`). That each hook really says them is in tests/use-*.test.js; this
// holds the words, and keeps the technical ones from coming back.

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { NOT_LOADED_TEXT, removesEveryText } from "../src/lib/dbError.js";
import { stripComments } from "../scripts/strip-comments.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const files = readdirSync(SRC, { recursive: true })
  .filter((f) => /\.(js|jsx)$/.test(f))
  .map((f) => [f, stripComments(readFileSync(join(SRC, f), "utf8")).join("\n")]);

describe("a save this device stops itself", () => {
  it("says what happened and what to do", () => {
    expect(NOT_LOADED_TEXT).toBe("Couldn't save — the app is still loading. Try again in a moment. If it keeps happening, check the connection and reload the page.");
    expect(removesEveryText("booking")).toBe("Couldn't save — that would have removed every booking. Reload the page and try again.");
    expect(removesEveryText("voucher")).toBe("Couldn't save — that would have removed every voucher. Reload the page and try again.");
  });

  // Whatever is handed to the red banner as a literal. The console keeps its own lines.
  it("is never told to staff in the database's words", () => {
    const said = files.flatMap(([f, src]) => [...src.matchAll(/set\w*Warning\(\s*"((?:[^"\\]|\\.)*)"/g)].map((m) => [f, m[1]]));
    expect(said.length).toBeGreaterThan(5);
    expect(said.filter(([, text]) => /refused to write|firebase|contact support|permission_denied|\brev(ision)?\b/i.test(text))).toEqual([]);
  });

  it("is said by every hook that waits for its first read, from the one copy", () => {
    const uses = files.filter(([f]) => f !== join("lib", "dbError.js"))
      .flatMap(([f, src]) => Array((src.match(/setWriteWarning\(NOT_LOADED_TEXT\)/g) || []).length).fill(f.replace("hooks/", "")));
    expect(uses.sort()).toEqual([
      "usePersistence.js", "useRecurring.js", "useReminders.jsx", "useRoles.js",
      "useVouchers.js", "useWaitlist.js", "useWhatsApp.js", "useWhatsApp.js",
    ]);
    expect(files.filter(([, src]) => src.includes("the app is still loading")).map(([f]) => f)).toEqual([join("lib", "dbError.js")]);
  });
});
