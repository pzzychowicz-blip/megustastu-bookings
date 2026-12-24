// tests/schema.test.js — v18.6.0: the minimum schema gate (src/lib/schema.js).
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { SCHEMA, storedSchemaOf, schemaBehind, shouldAnnounce, mayAnnounceFrom, configureSchemaGate, setStoredSchema,
  writesBlocked, resetSchemaGate } from "../src/lib/schema.js";
import { BOOKING_FIELDS } from "../src/lib/booking-fields.js";
import { stripComments } from "../scripts/strip-comments.mjs";
import { appCode } from "./app-source.js";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const read = (rel) => stripComments(readFileSync(join(SRC, rel), "utf8")).join("\n");

describe("the stored number", () => {
  it("reads {v: N}, and anything else as 0", () => {
    expect(storedSchemaOf({ v: 3 })).toBe(3);
    expect(storedSchemaOf({ v: 3.9 })).toBe(3);
    for (const junk of [null, undefined, 3, "3", {}, { v: "3" }, { v: 0 }, { v: -1 }, { v: NaN }, { v: Infinity }]) {
      expect(storedSchemaOf(junk), JSON.stringify(junk)).toBe(0);
    }
  });
  it("a build is behind only when the database is strictly ahead, and never before the read", () => {
    expect(schemaBehind(2, 1)).toBe(true);
    expect(schemaBehind(1, 1)).toBe(false);
    expect(schemaBehind(0, 1)).toBe(false);
    expect(schemaBehind(null, 1)).toBe(false);
  });
  it("a build announces only a higher number, only after the read, only where enforced", () => {
    expect(shouldAnnounce(0, 1, true)).toBe(true);
    expect(shouldAnnounce(1, 2, true)).toBe(true);
    expect(shouldAnnounce(1, 1, true)).toBe(false);
    expect(shouldAnnounce(2, 1, true)).toBe(false);
    expect(shouldAnnounce(null, 1, true)).toBe(false);
    expect(shouldAnnounce(0, 1, false)).toBe(false);
  });
  // /code-review: a Vercel preview was a production build on the PROD database
  // (until v19.0.0: firebase.js, held by tests/firebase-split.test.js). Announcing
  // from one there would stop every device in the restaurant for a branch that is
  // not merged.
  it("a Vercel preview never announces; production and any other build may", () => {
    expect(mayAnnounceFrom("preview")).toBe(false);
    expect(mayAnnounceFrom("production")).toBe(true);
    expect(mayAnnounceFrom("")).toBe(true);
    expect(mayAnnounceFrom(undefined)).toBe(true);
    const H = read("hooks/useSchemaGate.js");
    expect(H).toContain("const announce = enforce && mayAnnounceFrom(import.meta.env.VITE_DEPLOY_ENV);");
    const V = readFileSync(fileURLToPath(new URL("../vite.config.js", import.meta.url)), "utf8");
    expect(V).toContain('define: { "import.meta.env.VITE_DEPLOY_ENV": JSON.stringify(process.env.VERCEL_ENV || "") },');
  });
});

describe("writesBlocked", () => {
  beforeEach(() => { resetSchemaGate(); vi.restoreAllMocks(); });
  it("lets every write through until the number is read, at the same number, and below it", () => {
    expect(writesBlocked("bookings")).toBe(false);
    setStoredSchema(0); expect(writesBlocked("bookings")).toBe(false);
    setStoredSchema(SCHEMA); expect(writesBlocked("bookings")).toBe(false);
  });
  it("refuses once the database is ahead, and says which write", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    setStoredSchema(SCHEMA + 1);
    expect(writesBlocked("vouchers")).toBe(true);
    expect(warn.mock.calls[0][0]).toContain("Refused to write vouchers");
  });
  it("advisory (DEV): writes anyway, and warns once", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    configureSchemaGate({ enforce: false });
    setStoredSchema(SCHEMA + 1);
    expect(writesBlocked("bookings")).toBe(false);
    expect(writesBlocked("tableBlocks")).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

// Every writer that reads through a whitelist and writes the record whole asks
// the gate before it dispatches. A writer added later is not found by this list:
// CLAUDE.md's Rule of law names the gate as part of adding a persisted node.
describe("the writers ask it", () => {
  it("bookings, before the freshness gate, and the legacy migration", () => {
    const P = read("hooks/usePersistence.js");
    const fn = P.slice(P.indexOf("function saveBookings("), P.indexOf("function saveBlocks("));
    // v18.13.0: the order is `writeGate`'s (tests/write-gate.test.js runs it); what
    // is left to read here is that the hook hands this gate its own answer.
    expect(fn).toContain('const early=writeGate({schemaBlocked:writesBlocked("bookings"),');
    // v19.3.0 (#1): a change already kept on the device stays there, for the build that can
    // send it (`releaseUnsent`), so this is not `dropped()`, which takes it off.
    expect(fn).toContain('if(early.verdict==="refuse"){tellDiscarded(report,LANDED,DISCARDED);releaseUnsent(kept);return false;}');
    expect(P).toContain('if(writesBlocked("the bookings migration")) return;');
  });
  it("every rev-paired node, in the one function that writes them", () => {
    const R = read("lib/revGuard.js");
    const fn = R.slice(R.indexOf("export function writeWithRev("));
    expect(fn.replace(/\s+/g, "").indexOf("if(writesBlocked(path)){if(opts&&opts.onBlocked)opts.onBlocked();returnPromise.resolve();}")).toBeGreaterThan(-1);
    expect(fn.indexOf("if(writesBlocked(path))")).toBeLessThan(fn.indexOf("revRef.current = nextRev"));
  });
  it("vouchers, and roles and invites", () => {
    expect(read("hooks/useVouchers.js")).toContain('if (writesBlocked("vouchers")) { releaseUnsent(kept); return false; }');
    expect(read("hooks/useRoles.js")).toContain("if (writesBlocked(node)) return false;");
  });
  it("the hook never announces before the read, and App makes the page inert under the card", () => {
    const H = read("hooks/useSchemaGate.js");
    const ask = H.indexOf("if (!announced.current && shouldAnnounce(stored, SCHEMA, announce)) {");
    expect(ask).toBeGreaterThan(H.indexOf("const stored = storedSchemaOf(snap.val());"));
    // Once per page load: a refused announce rolls back and arrives as the old
    // number again, which looped (99 refused writes, measured on DEV).
    expect(H.indexOf("announced.current = true;")).toBeGreaterThan(ask);
    expect(H.indexOf("announced.current = true;")).toBeLessThan(H.indexOf('writeWithRev("schema"'));
    expect(H).toContain('writeWithRev("schema", { v: SCHEMA }, revRef,');
    const A = appCode();
    // /code-review: until `/schema` is read the gate lets every write through.
    // The hook is called before `usePersistence`, so its listener is attached
    // first and the number arrives before the bookings any write needs.
    expect(A.indexOf("useSchemaGate();")).toBeGreaterThan(-1);
    expect(A.indexOf("useSchemaGate();")).toBeLessThan(A.indexOf("} = usePersistence({"));
    // v19.0.0 phase 4: the lock cover (`locked`) joins it, after the card.
    expect(A).toContain("const anyModal=modalStack.length>0||schemaBlocked||!!locked;");
    expect(A).toContain("{schemaBlocked?<div style={{position:\"relative\",zIndex:350}}><UpdateRequired onRefresh={function(){window.location.reload();}} /></div>:null}");
  });
});

// ── The guard: what is stored, pinned to the number ─────────────────────────
// A fingerprint of every `sanitize*` function in src (found by walking it, not
// typed out here) and of the booking's field list. When this fails, something
// that decides what is stored has changed:
//   - a key was ADDED or REMOVED (a per-booking field, a key in a rule, a
//     voucher, a settings node): raise SCHEMA in src/lib/schema.js by one, set
//     PINNED.schema to it, and replace the prints below with the ones printed;
//   - the edit stores nothing new (a clamp, a rename inside the function, a
//     comment-free refactor): replace the prints only, and leave SCHEMA alone,
//     because raising it stops every device on the previous build from writing.
function walk(dir, out) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.jsx?$/.test(name)) out.push(p);
  }
  return out;
}
function sanitisers() {
  const prints = {};
  for (const file of walk(SRC, []).sort()) {
    const text = stripComments(readFileSync(file, "utf8")).join("\n");
    const re = /function (sanitize[A-Za-z]*)\s*\(/g;
    let m;
    while ((m = re.exec(text))) {
      let i = text.indexOf("{", text.indexOf(")", m.index)), depth = 0, end = text.length;
      for (let j = i; j < text.length; j++) {
        if (text[j] === "{") depth++;
        else if (text[j] === "}" && --depth === 0) { end = j + 1; break; }
      }
      const body = text.slice(m.index, end).replace(/\s+/g, "");
      prints[file.slice(SRC.length) + ":" + m[1]] = createHash("sha256").update(body).digest("hex").slice(0, 10);
    }
  }
  prints["BOOKING_FIELDS"] = BOOKING_FIELDS.map((r) => r.key).join(",");
  return prints;
}

const PINNED = {
  // 3: v18.8.0, `settings/admin.waRetentionDays` (sanitizeAdminSettings).
  // 4: v18.10.0, `settings/operatingHours.exceptions` (sanitizeExceptions).
  // 5: v18.12.0, `settings/whatsapp.autoReply` (sanitizeWa).
  // 6: v18.15.0, `settings/general.timeZone` (sanitizeGeneral), and in the
  //    same unreleased version `settings/users/$uid/prefs.crashSeenAt`
  //    (sanitizeUserPrefs). One raise covers both: no build between them shipped.
  //    sanitizeGeneral was re-pinned again inside the same version by its
  //    /code-review: a zone-SHAPED value is kept as stored even when this engine
  //    cannot format in it (storedZone), where the first cut replaced it with the
  //    seed. Same key, same meaning, still unreleased, so no second raise.
  // 7: v19.0.0, `settings/admin.pinLock` (sanitizeAdminSettings), whose shape
  //    is sanitizePinLock: when PIN devices lock by themselves.
  // 8: v19.0.0, `settings/layout.v` (sanitizeLayout): an absent list in a marked
  //    layout is an emptied one.
  // 9: v19.0.0, `settings/admin.lockAll` (sanitizeAdminSettings), Lock all PIN
  //    devices' count.
  schema: 9,
  prints: {
      "hooks/useBookingDefaults.js:sanitizeTiers": "8d1b9808c9",
      "hooks/useBookingDefaults.js:sanitizeBookingDefaults": "7a6d45c5c4",
      "hooks/useDayShifts.js:sanitizeShifts": "42278cbe80",
      "hooks/useGeneralSettings.js:sanitizeGeneral": "b223f7387d",
      "hooks/useLayout.js:sanitizeFloorPlan": "1c43f674f3",
      "hooks/useLayout.js:sanitizeLayout": "e68cad2a10",
      "hooks/useOptimizerSettings.js:sanitizeOptimizer": "74794693a2",
      "hooks/useRoles.js:sanitizeAdminSettings": "4784cb5c50",
      "hooks/useUserPrefs.js:sanitizeUserPrefs": "2fa28e308a",
      "hooks/useVoucherDefaults.js:sanitizeVoucherDefaults": "7abe4b008f",
      "hooks/useWaSettings.js:sanitizeWa": "1964c16116",
      "lib/booking-fields.js:sanitizeByTable": "1b03b3eeed",
      "lib/booking-fields.js:sanitize": "13df4f0302",
      "lib/booking-logic.js:sanitizeAll": "0f5dccd886",
      "lib/booking-logic.js:sanitizeBlock": "d816dc8acd",
      "lib/booking-logic.js:sanitizeBlocks": "e99a88e569",
      "lib/modules.js:sanitizeModules": "fda6f20b7d",
      // v18.13.0 (#31): these four moved here from the hooks, bodies untouched, so the
      // prints did not change and SCHEMA was not raised. Only their keys moved.
      "lib/operating-hours.js:sanitizeDay": "a3106dec44",
      "lib/operating-hours.js:sanitizeWeek": "626f2ee9fb",
      // v19.0.0 phase 2: added WITHOUT a SCHEMA raise, for sanitizeDrafts'
      // reason. They read the PIN device's own localStorage (the session vault:
      // the device record, the people and their PIN check values, the lock),
      // never the database, so no other build reads or writes what they keep.
      // Phase 4 moved them, unchanged (the same prints), to pin-store.js, the
      // boot half of the vault. Phase 6 re-pinned sanitizePinPerson, again with
      // no raise: a person gained `listedAt` (when this device first read them
      // in People, for the leavers), and it is still only this device's.
      "lib/lock-all.js:sanitizeLockAll": "72ee5526b3",
      "lib/pin-store.js:sanitizeLockState": "9327231740",
      "lib/pin-store.js:sanitizePinDevice": "a60d66b717",
      "lib/pin-store.js:sanitizePinPerson": "dec5dac247",
      "lib/pin-store.js:sanitizePinVault": "f1358e5148",
      "lib/pin-store.js:sanitizeReason": "a59e0c8702",
      "lib/recurring.js:sanitizeRule": "b047ce1ebe",
      "lib/recurring.js:sanitizeRecurring": "9f3c9986fd",
      "lib/session-lock.js:sanitizePinLock": "74c4828192",
      "lib/special-days.js:sanitizeException": "d8b74f8542",
      "lib/special-days.js:sanitizeExceptions": "87e01f6ccd",
      "lib/roles.js:sanitizeRole": "fda2bcc13d",
      "lib/roles.js:sanitizeCaps": "ffd5f289a4",
      "lib/roles.js:sanitizeRoles": "30d2d04752",
      "lib/roles.js:sanitizeInvite": "28429586db",
      "lib/roles.js:sanitizeInvites": "dca4d8e470",
      "lib/tags.js:sanitizeTagList": "5efb78d18b",
      "lib/vouchers.js:sanitizeVoucher": "ef3e67ad4b",
      "lib/vouchers.js:sanitizeVouchers": "371d5b2c85",
      // v18.10.0: added WITHOUT a SCHEMA raise. It reads this device's
      // localStorage (WhatsApp reply drafts), never the database, so no other
      // build reads or writes what it keeps.
      "lib/wa-reply-drafts.js:sanitizeDrafts": "56405e9795",
      // v18.8.0: added WITHOUT a SCHEMA raise, the one case the note above does
      // not cover. It is the server's check on what it WRITES (a message's
      // `media`), never a reader's whitelist: messages are read whole and the
      // client only update()s a status, so no build can drop the key.
      "lib/whatsapp.js:sanitizeMedia": "a8c7408304",
      // v18.11.0: re-pinned WITHOUT a SCHEMA raise, for sanitizeMedia's reason.
      // It cleans what the model ANSWERS (now `occasions` too) before the server
      // writes a draft; no reader whitelists `draftData` through it. A browser
      // only update()s a conversation's status fields, so no build drops the key.
      // v18.15.0: re-pinned WITHOUT a SCHEMA raise, for the same reason: it
      // now also caps the free text (`name`, `notes`, `ambiguity`) the server
      // writes into a draft, and still no reader whitelists through it.
      "lib/whatsapp.js:sanitizeParse": "9fbbe5fd1b",
      "BOOKING_FIELDS": "id,name,phone,date,time,scheduledTime,size,duration,originalDuration,preference,notes,status,tables,customDur,_manual,_locked,_conflict,preferredTables,returnOf,history,noShow,deposit,voucherCode,recurringId,recurringDate,anonymized,guestId,stayedMin,updatedAt,tags,guestTags,guestTagsAt"
  },
};

describe("what is stored is pinned to SCHEMA", () => {
  const now = sanitisers();
  it("found the sanitisers (a walker that returns none would pass the next test)", () => {
    expect(Object.keys(now).length).toBeGreaterThanOrEqual(25);
    expect(now["lib/booking-fields.js:sanitize"]).toBeTruthy();
    expect(now["lib/recurring.js:sanitizeRule"]).toBeTruthy();
    expect(now["lib/vouchers.js:sanitizeVoucher"]).toBeTruthy();
  });
  it("SCHEMA is the pinned number", () => {
    expect(SCHEMA).toBe(PINNED.schema);
  });
  it("no sanitiser and no booking field changed without the pin (read the note above before re-pinning)", () => {
    expect(now).toEqual(PINNED.prints);
  });
});
