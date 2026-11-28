// tests/pin-roster.test.js — v19.0.0 phase 6: a PIN device's people kept in
// step with People (src/lib/pin-roster.js), and the two places that carry it
// out, read from their source: `usePinRoster` (signs out FIRST, imports the
// vault only when there is a leaver) and `useRoles` (a leaver is not
// registered again from the device that lists them as gone).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { rosterPlan, isListedLeaver, mainSignInGoes } from "../src/lib/pin-roster.js";
import { sanitizePinVault, NAME_MAX } from "../src/lib/pin-store.js";
import { PERSON_NAME_MAX } from "../src/lib/roles.js";
import { appCode } from "./app-source.js";

const person = (uid, extra) => ({ uid, email: uid + "@x.es", name: "", verifier: null, fails: 0, pausedUntil: 0, listedAt: 0, ...extra });
const vaultOf = (...people) => ({ people: Object.fromEntries(people.map((p) => [p.uid, p])) });
const row = (uid) => ({ uid, email: uid + "@x.es" });

describe("who People lists, and who has left", () => {
  it("stamps the first time People lists a person, and leaves everybody else as they were", () => {
    const v = vaultOf(person("ana"), person("ben"), person("cai", { listedAt: 3 }));
    const plan = rosterPlan(v, [row("ana"), row("cai")], 100);
    expect(plan.vault.people.ana.listedAt).toBe(100);
    expect(plan.vault.people.ben, "not listed yet: not stamped, not a leaver").toBe(v.people.ben);
    expect(plan.vault.people.cai.listedAt, "stamped already: kept").toBe(3);
    expect(plan.leavers).toEqual([]);
  });
  it("hands back the SAME vault when there is nothing to stamp, so an effect cannot loop on its own write", () => {
    const v = vaultOf(person("ana", { listedAt: 3 }));
    expect(rosterPlan(v, [row("ana")], 100).vault).toBe(v);
    expect(rosterPlan(v, [row("zed")], 100).vault).toBe(v);
  });
  it("a person stamped and then absent has left, sorted; one never listed has not", () => {
    const v = vaultOf(person("dan", { listedAt: 2 }), person("ana", { listedAt: 2 }), person("new"), person("ben", { listedAt: 2 }));
    expect(rosterPlan(v, [row("ben")], 100).leavers).toEqual(["ana", "dan"]);
  });
  it("an empty or unreadable People is nobody leaving", () => {
    const v = vaultOf(person("ana", { listedAt: 2 }));
    for (const roles of [[], null, undefined, "x", {}]) {
      const plan = rosterPlan(v, roles, 100);
      expect(plan.leavers, JSON.stringify(roles)).toEqual([]);
      expect(plan.vault).toBe(v);
    }
  });
  it("a row without a usable uid lists nobody", () => {
    const v = vaultOf(person("ana", { listedAt: 2 }), person("ben"));
    const plan = rosterPlan(v, [null, "ana", { uid: "" }, { uid: 7 }, row("ben")], 100);
    expect(plan.leavers).toEqual(["ana"]);
    expect(plan.vault.people.ben.listedAt).toBe(100);
  });
  it("a vault that is not one is an empty plan", () => {
    expect(rosterPlan(null, [row("ana")], 1)).toEqual({ vault: null, leavers: [] });
  });
});

// v19.0.0 phase 7: the lock screen is drawn while nobody can read People, so
// each person's name is copied onto the device on every read of it.
describe("each person's name, copied from People", () => {
  it("a listed person takes People's name, cleaned; somebody People does not list keeps theirs", () => {
    const v = vaultOf(person("ana", { listedAt: 3 }), person("ben", { listedAt: 3, name: "Ben" }), person("new", { name: "Kept" }));
    const plan = rosterPlan(v, [{ ...row("ana"), name: "  Ana   García " }, { ...row("ben"), name: "" }], 100);
    expect(plan.vault.people.ana.name).toBe("Ana García");
    expect(plan.vault.people.ana.listedAt, "a rename is not a new listing").toBe(3);
    expect(plan.vault.people.ben.name, "a name cleared in People is cleared here").toBe("");
    expect(plan.vault.people.new).toBe(v.people.new);
    expect(plan.leavers).toEqual([]);
  });
  it("stamps and names in the same pass", () => {
    const plan = rosterPlan(vaultOf(person("ana")), [{ ...row("ana"), name: "Ana" }], 100);
    expect(plan.vault.people.ana).toMatchObject({ listedAt: 100, name: "Ana" });
  });
  it("the copy reads back as it was written, so the next read of People changes nothing", () => {
    // As the device keeps it: `setPinVault` sanitises, and the effect reads that
    // back. A copy the sanitiser changed would differ again on every read, and
    // the effect would write the vault for ever.
    const roles = [{ ...row("ana"), name: "  Ana   " + "x".repeat(60) + " " }];
    const once = rosterPlan(vaultOf(person("ana", { listedAt: 3 })), roles, 100).vault;
    const kept = sanitizePinVault(JSON.parse(JSON.stringify(once)));
    expect(kept.people.ana.name).toBe(once.people.ana.name);
    expect(rosterPlan(kept, roles, 200).vault).toBe(kept);
  });
  it("People's longest name is the longest a device keeps", () => {
    expect(PERSON_NAME_MAX).toBe(NAME_MAX);
  });
});

describe("a leaver is not registered again from this device", () => {
  const state = (people, device = { id: "dev123" }) => ({ device, vault: vaultOf(...people), lock: { locked: true } });
  it("only on a PIN device, only for a person stamped there", () => {
    expect(isListedLeaver(state([person("ana", { listedAt: 2 })]), "ana")).toBe(true);
    expect(isListedLeaver(state([person("ana")]), "ana"), "never read in People here").toBe(false);
    expect(isListedLeaver(state([person("ana", { listedAt: 2 })], null), "ana"), "PIN login off").toBe(false);
    expect(isListedLeaver(state([]), "ana")).toBe(false);
    expect(isListedLeaver(null, "ana")).toBe(false);
    expect(isListedLeaver(state([person("ana", { listedAt: 2 })]), null)).toBe(false);
  });
});

describe("must the main sign-in go too?", () => {
  it("when it is one of the people going", () => {
    expect(mainSignInGoes("ana", ["ana"], 3, false)).toBe(true);
    expect(mainSignInGoes("ana", ["ben", "ana"], 0, true)).toBe(true);
  });
  it("when nobody is left on a LOCKED device, whoever it holds", () => {
    expect(mainSignInGoes("cai", ["ana"], 0, true)).toBe(true);
    expect(mainSignInGoes("cai", ["ana"], 0, false), "unlocked: the app is open anyway").toBe(false);
    expect(mainSignInGoes("cai", ["ana"], 1, true), "somebody left to unlock it").toBe(false);
  });
  it("never when nobody is signed in", () => {
    expect(mainSignInGoes(null, ["ana"], 0, true)).toBe(false);
    expect(mainSignInGoes("", ["ana"], 0, true)).toBe(false);
  });
});

const read = (path) => stripComments(readFileSync(fileURLToPath(new URL("../" + path, import.meta.url)), "utf8")).join("\n");

describe("the places that carry it out", () => {
  const HOOK = read("src/hooks/usePinRoster.js");
  it("usePinRoster signs the main app out BEFORE it takes anybody off", () => {
    const out = HOOK.indexOf("V.signOutMain()");
    const off = HOOK.indexOf("V.removePerson(");
    expect(out).toBeGreaterThan(0);
    expect(off).toBeGreaterThan(out);
    expect(HOOK.indexOf("lockNow()"), "and locks first, so nothing shows between").toBeLessThan(out);
  });
  it("usePinRoster loads the vault's Firebase half only when there is a leaver", () => {
    expect(HOOK).not.toMatch(/from\s+["']\.\.\/lib\/pin-vault["']/);
    expect(HOOK).toContain('import("../lib/pin-vault")');
  });
  it("useRoles asks before it registers the person signed in", () => {
    const ROLES = read("src/hooks/useRoles.js");
    const ask = ROLES.indexOf("isListedLeaver(pinState(), uid)");
    expect(ask).toBeGreaterThan(0);
    expect(ask, "before the stub is written").toBeLessThan(ROLES.indexOf('update(ref(db, "roles"), { [uid]: stamped })'));
  });
  it("BookingApp runs it on a PIN device, locked or not", () => {
    expect(appCode()).toContain("usePinRoster({on:!!pinOn,ready:rolesReady,roles:roles,uid:uid});");
  });
});
