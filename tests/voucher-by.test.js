// tests/voucher-by.test.js
//
// v19.0.0: a voucher's "Issued … by" and a reversal's "by" are said as History
// says a person, by the name People gives them, and the email the record holds
// is the hover text. `personName` itself is tests/roles.test.js.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";

const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
const Vouchers = read("components/VouchersSettings.jsx");

describe("a voucher names the person, not the email (v19.0.0)", () => {
  it("both lines go through the one component, which keeps the email as hover text", () => {
    expect(Vouchers).toMatch(/<By who=\{v\.issuedBy\} roles=\{roles\} \/>/);
    expect(Vouchers).toMatch(/<By who=\{e\.reversedBy\} roles=\{roles\} \/>/);
    expect(Vouchers).toMatch(/title=\{who\.indexOf\("@"\) > 0 \? who : undefined\}>\{"by " \+ personName\(who, roles\)\}/);
    expect(Vouchers).not.toMatch(/by " \+ (v|e)\./);
  });

  it("People's roster reaches it: App, Settings, the tab, the row", () => {
    expect(appCode()).toMatch(/roleRows=\{roleRows\}\s+roles=\{roles\}/);
    expect(read("components/Settings.jsx")).toMatch(/<VouchersTabContent [^>]*roles=\{roles\}/);
    expect(Vouchers).toMatch(/<VoucherRow [^>]*roles=\{roles\}/);
  });
});
