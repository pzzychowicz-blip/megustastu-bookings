// tests/session-entries.test.js — v19.0.0 phase 9: PIN login's sign-in entries
// (`sessionEntry`, src/lib/session-log.js), the log's "Sign-in" chip. What each one
// says, that a device's own doings are `auto` and a person's are not, and that a
// stored record keeps plain spaces (the screen's no-break space is for screens).
// Then the device's half (the name, the writer) and WHO signs each entry, read from
// the source with comments stripped: on the lock screen the person (`logAs`,
// tested with Firebase mocked in tests/pin-vault.test.js), everywhere else the
// account the device holds (`logSession`).
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { ACTIVITY_KINDS } from "../src/lib/activity.js";
import { lockReasonText, lockReasonDetail } from "../src/lib/session-lock.js";
import { sessionEntry, deviceName, sessionLine, logSession } from "../src/lib/session-log.js";
import { setPinDevice, resetPinStore } from "../src/lib/pin-store.js";
import { setActivitySink } from "../src/lib/activitySink.js";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const read = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");
// The body of one function: from its name to the closing brace at the indent
// of the line that declares it (two spaces inside a component, none at the top
// of a file, where `export async` may come first).
function body(src, name) {
  const at = src.indexOf("function " + name + "(");
  expect(at, name).toBeGreaterThan(-1);
  const indent = src.slice(src.lastIndexOf("\n", at) + 1, at).match(/^[ ]*/)[0];
  const end = src.indexOf("\n" + indent + "}", at);
  expect(end, name + " ends").toBeGreaterThan(at);
  return src.slice(at, end);
}
// `a` comes before `b` in `src`, and both are there (an `indexOf` of -1 would
// otherwise come before anything).
function before(src, a, b) {
  const i = src.indexOf(a), j = src.indexOf(b);
  expect(i, a).toBeGreaterThan(-1);
  expect(j, b).toBeGreaterThan(-1);
  expect(i, a + " before " + b).toBeLessThan(j);
}

const D = { device: "Bar tablet" };
const say = (what, ctx) => sessionEntry(what, { ...D, ...ctx });

describe("sessionEntry — what the Sign-in chip lists", () => {
  it("is the `session` kind the rules and the log already know", () => {
    expect(ACTIVITY_KINDS).toContain("session");
    expect(say("join").kind).toBe("session");
  });

  it("an unlock, with a PIN or by email, and whose session it took over", () => {
    expect(say("unlock", { how: "pin" })).toEqual({ kind: "session", text: "unlocked with their PIN · Bar tablet" });
    expect(say("unlock", { how: "pin", from: "Ana" }).text).toBe("unlocked with their PIN · Bar tablet · took over from Ana");
    expect(say("unlock", { how: "email" }).text).toBe("signed in with email · Bar tablet");
  });

  it("a lock by hand is the person's; one by itself is the device's, with its reason", () => {
    expect(say("lock", { reason: { reason: "manual", by: "Ana" } })).toEqual({ kind: "session", text: "locked · Bar tablet" });
    expect(say("lock", { reason: { reason: "idle", mins: 10 } })).toEqual({ kind: "session", auto: true, text: "locked · Bar tablet · after 10 minutes without use" });
    expect(say("lock", { reason: { reason: "open", hour: 13 } }).text).toBe("locked · Bar tablet · for opening, 13:00");
    expect(say("lock", { reason: { reason: "endOfDay" } }).text).toBe("locked · Bar tablet · at the end of the day");
    expect(say("lock", { reason: null }), "no reason: just locked").toEqual({ kind: "session", auto: true, text: "locked · Bar tablet" });
  });

  it("joining and leaving, and somebody added or removed by somebody else", () => {
    expect(say("join").text).toBe("joined PIN login · Bar tablet");
    expect(say("leave").text).toBe("left PIN login · Bar tablet");
    expect(say("add", { name: "Ben" }).text).toBe("added Ben to PIN login · Bar tablet");
    expect(say("remove", { name: "Ben" }).text).toBe("removed Ben from PIN login · Bar tablet");
  });

  it("a PIN set, changed or released, the author's own or somebody else's", () => {
    expect(say("pinSet", { self: true }).text).toBe("set their PIN · Bar tablet");
    expect(say("pinSet", { name: "Ben" }).text).toBe("set Ben's PIN · Bar tablet");
    expect(say("pinChange", { self: true }).text).toBe("changed their PIN · Bar tablet");
    expect(say("pinChange", { name: "Ben" }).text).toBe("changed Ben's PIN · Bar tablet");
    expect(say("release", { name: "Ben" }).text).toBe("lifted Ben's PIN pause · Bar tablet");
  });

  it("a pause and a clear are the device's doing", () => {
    expect(say("pause", { name: "Ben", fails: 5, ms: 30000 })).toEqual({ kind: "session", auto: true, text: "Ben's PIN paused for 30 seconds after 5 wrong tries · Bar tablet" });
    expect(say("pause", { self: true, fails: 7, ms: 120000 }).text).toBe("PIN paused for 2 minutes after 7 wrong tries · Bar tablet");
    expect(say("clear", { name: "Ben" })).toEqual({ kind: "session", auto: true, text: "Ben's PIN cleared after 15 wrong tries · Bar tablet" });
  });

  it("PIN login on or off, and a leaver taken off by itself", () => {
    expect(say("pinLogin", { on: true }).text).toBe("turned PIN login on · Bar tablet");
    expect(say("pinLogin", { on: false }).text).toBe("turned PIN login off · Bar tablet");
    expect(say("leaver", { name: "Ben" })).toEqual({ kind: "session", auto: true, text: "took Ben off PIN login · Bar tablet · no longer in People" });
    expect(say("leaver", { self: true }).text).toBe("taken off PIN login · Bar tablet · no longer in People");
  });

  // Phase 10. No guest's name: a booking is its token, and its id lets the row open
  // it; a key that would be undefined is left out, which Firebase throws on.
  it("an approval is the approver's: for whom, the right in words, and what it was about", () => {
    expect(say("approve", { name: "Ana", label: "delete bookings", detail: "{b:b1} · 2026-11-28 20:00", booking: "b1" })).toEqual({
      kind: "session", text: "approved for Ana: delete bookings · {b:b1} · 2026-11-28 20:00 · Bar tablet", bookings: { b1: true },
    });
    expect(say("approve", { name: "Ana", label: "block tables", detail: "table 3 · 2026-11-28" })).toEqual({
      kind: "session", text: "approved for Ana: block tables · table 3 · 2026-11-28 · Bar tablet",
    });
    const bare = say("approve", { name: "Ana", label: "take bookings", detail: undefined, booking: undefined });
    expect(bare).toEqual({ kind: "session", text: "approved for Ana: take bookings · Bar tablet" });
    expect(Object.keys(bare)).toEqual(["kind", "text"]);
    expect(bare.auto, "a person's doing").toBe(undefined);
    expect(say("approve", { name: "Ana", label: "manage the\u00a0waitlist" }).text, "plain spaces").toBe("approved for Ana: manage the waitlist · Bar tablet");
  });

  it("a device with no name is 'this device', and an unknown case is nothing", () => {
    expect(sessionEntry("join", {}).text).toBe("joined PIN login · this device");
    expect(sessionEntry("nonsense", D)).toBe(null);
  });

  it("keeps plain spaces: no screen no-break space in a stored record", () => {
    for (const e of [say("lock", { reason: { reason: "idle", mins: 5 } }), say("pause", { name: "Ben", fails: 6, ms: 60000 })]) {
      expect(e.text).not.toMatch(/\u00a0/);
    }
  });
});

describe("the lock reason, split for the log", () => {
  it("the heading is 'Locked' and the detail, as before", () => {
    expect(lockReasonDetail({ reason: "manual", by: "Ana" })).toBe("by Ana");
    expect(lockReasonText({ reason: "manual", by: "Ana" })).toBe("Locked by Ana");
    expect(lockReasonText({ reason: "manual" })).toBe("Locked");
    expect(lockReasonDetail({ reason: "appStart" })).toBe("when the app started");
    expect(lockReasonText(null)).toBe("Locked");
  });
});

describe("the device's half", () => {
  beforeEach(() => { store.clear(); resetPinStore(); });
  it("names the device as Settings did, and an entry written after its record went keeps the name it had", () => {
    expect(deviceName()).toBe("");
    expect(sessionLine("join").text).toBe("joined PIN login · this device");
    setPinDevice({ id: "dev123", name: "Bar tablet", since: 1 });
    expect(deviceName()).toBe("Bar tablet");
    expect(sessionLine("join").text).toBe("joined PIN login · Bar tablet");
    expect(sessionLine("pinLogin", { on: false, device: "Terrace" }).text).toBe("turned PIN login off · Terrace");
  });
  it("writes through the sink, so under the account the device holds, and nothing for no case", () => {
    const sunk = [];
    setActivitySink((e) => { sunk.push(...e); });
    try {
      setPinDevice({ id: "dev123", name: "Bar tablet", since: 1 });
      logSession("lock", { reason: { reason: "manual", by: "Ana" } });
      logSession("nonsense");
      expect(sunk).toEqual([{ kind: "session", text: "locked · Bar tablet" }]);
    } finally {
      setActivitySink(null);
    }
  });
});

describe("who signs each entry", () => {
  const LOCK = read("components/LockScreen.jsx");
  const SET = read("components/PinSettings.jsx");
  const VAULT = read("lib/pin-vault.js");
  const ROSTER = read("hooks/usePinRoster.js");

  it("the lock screen: always the person, never the account the device holds", () => {
    expect(LOCK).not.toContain("logSession");
    expect(LOCK).toContain('if (r.ok) logAs(v.uid, [sessionLine("pinChange", { self: true })]);');
    expect(body(LOCK, "unlockedByEmail")).toContain('logAs(uid, [sessionLine("unlock", { how: "email", from: from })]);');
    // The unlock with a PIN is the vault's own, for every door that unlocks.
    expect(body(VAULT, "unlockChecked")).toContain('logAs(uid, [sessionLine("unlock", { how: "pin", from: sw.switched ? from : "" })]);');
  });
  // Written with the save, so Back while it runs cannot lose them (v19.0.0
  // /code-review); tests/lock-screen-steps.test.js runs it.
  it("a PIN after an email sign-in: set or changed is read before the vault changes, and logged with the save", () => {
    const f = body(LOCK, "full");
    before(f, "const mine = pinState().vault.people[v.uid];", "const had = !!(mine && mine.verifier);");
    before(f, "const had = !!(mine && mine.verifier);", "run(v, keepSignedIn(v.uid, n.save)");
    before(f, "const from = tookOverFrom(v.uid);", "run(v, keepSignedIn(v.uid, n.save)");
    expect(f).toContain('v.first ? sessionLine("join") : null,');
    expect(f).toContain('sessionLine(had ? "pinChange" : "pinSet", { self: true }),');
  });
  it("whose session it took over is asked before the unlock is recorded, which replaces it", () => {
    for (const fn of ["signedIn", "notNow"]) before(body(LOCK, fn), "tookOverFrom(", "unlockIfTheirs(");
    expect(body(LOCK, "unlockIfTheirs")).toContain("unlockedByEmail(uid, from);");
    before(body(LOCK, "unlockedByEmail"), "markUnlocked(uid);", "logAs(");
  });
  it("Remove me writes its entry before the sign-in it is written with is signed out or forgotten", () => {
    const b = body(LOCK, "removeMe");
    before(b, 'logAs(v.uid, [sessionLine("leave")], LOG_WAIT_MS)', "signOutMain()");
    before(b, 'logAs(v.uid, [sessionLine("leave")], LOG_WAIT_MS)', "removePerson(v.uid)");
  });
  it("a pause or a cleared PIN: the device's, never the person who typed", () => {
    const b = body(VAULT, "noteWrongTry");
    expect(b).toContain('if (r.cleared) logSession("clear", ctx);');
    expect(b).toContain('else logSession("pause", Object.assign(ctx, { fails: r.fails, ms: pauseMs(r.fails) }));');
    expect(b).not.toContain("logAs");
  });
  it("Settings: the admin, who is the main app, through the sink in every handler", () => {
    expect(SET).not.toContain("logAs");
    expect(body(SET, "toggle")).toContain('logSession("pinLogin", { on: true, device: v });');
    const off = body(SET, "turnOff");
    // The name is read while the record is there, and nothing is said of a device it
    // could not turn off.
    before(off, "const was = deviceName();", "turnPinOff()");
    before(off, "if (failed.length) {", 'logSession("pinLogin", { on: false, device: was });');
    expect(body(SET, "addMe")).toContain('logSession("join");');
    expect(body(SET, "saved")).toContain('logSession(p.verifier ? "pinChange" : "pinSet", p.uid === myUid ? { self: true } : { name: shortName(p) });');
    expect(body(SET, "added")).toContain('logSession(r.uid === myUid ? "join" : "add", { name: listed ? shortName(listed) : "" });');
    expect(body(SET, "release")).toContain('logSession("release", p.uid === myUid ? { self: true } : { name: shortName(p) });');
    before(body(SET, "removeOne"), "if (!r.ok)", 'logSession(p.uid === myUid ? "leave" : "remove", { name: shortName(p) });');
  });
  it("a leaver: the device's, once they are off it, or before the main sign-in goes when it goes", () => {
    expect(ROSTER).toContain('function noteLeaver(u) { logSession("leaver", { name: names[u], self: u === uid }); }');
    before(ROSTER, "todo.forEach(noteLeaver);", "await V.signOutMain();");
    expect(ROSTER).toContain("if (!signOut && r && r.ok) noteLeaver(u);");
    // The names are read while the people are still on the device.
    before(ROSTER, "names[u] = p ? shortName(p) : \"\";", 'import("../lib/pin-vault")');
  });
});
