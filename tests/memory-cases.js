// tests/memory-cases.js — v19.3.0 (#14)
//
// What holds the in-memory server to the real one. The same cases run twice: on
// tests/memory-server.js in `npm test` (tests/memory-db.test.js) and on Firebase's own
// emulator in `npm run test:rules` (tests/rules/memory-db.test.js). A case that comes out
// differently on one of them is a fault in the stand-in, and every hook test built on it
// is in doubt until it is fixed. Never change an answer here to make one side pass.

const DAY = "2027-01-15";
export const booking = (id, extra) => ({
  id, name: "Ana", date: DAY, time: "20:00", size: 2, duration: 90, status: "confirmed", ...extra,
});
const voucher = (extra) => ({ code: "GV1", value: 50, remaining: 50, status: "open", origin: "manual", ...extra });

const SEED = {
  bookings: {
    b1: booking("b1", { updatedAt: 100, baseUpdatedAt: 0 }),
    odd: booking("odd", { date: "15/01/2027", updatedAt: 100, baseUpdatedAt: 0 }),
  },
  vouchers: { GV1: voucher({ updatedAt: 100, baseUpdatedAt: 0 }) },
  waitlist: { 0: { id: "w1", name: "Wim" } },
  waitlistRev: 3,
};
const ENFORCED = { settings: { admin: { enforceRoles: true } } };
const as = (role, more) => ({ ...SEED, ...ENFORCED, roles: { u1: { email: "staff@test", role, ...more } } });
const on = (at, base, extra) => ({ updatedAt: at, baseUpdatedAt: base, ...extra });
const NOW = { ".sv": "timestamp" };   // what `serverTimestamp()` sends
const line = (extra) => ({ at: NOW, uid: "u1", email: "staff@test", kind: "booking", text: "Ana booked", ...extra });
const logged = (role) => ({ ...as(role), activity: { e1: line({ at: 100 }) } });
const announced = { schema: { v: 9 }, schemaRev: 4 };

// [what it is, path, patch, allowed, seed (SEED), uid ("u1", null = signed out)]
export const VERDICTS = [
  ["a new booking", "bookings", { n1: booking("n1", on(200, 0)) }, true],
  ["a new booking that names no base", "bookings", { n1: booking("n1", { updatedAt: 200 }) }, false],
  ["a new booking based on one that is gone", "bookings", { n1: booking("n1", on(200, 100)) }, false],
  ["an edit of what is stored", "bookings", { b1: booking("b1", on(200, 100, { size: 4 })) }, true],
  ["an edit of an older version", "bookings", { b1: booking("b1", on(200, 90, { size: 4 })) }, false],
  ["an edit with a stamp that is not newer", "bookings", { b1: booking("b1", on(100, 100, { size: 4 })) }, false],
  ["an edit with no stamp", "bookings", { b1: booking("b1", { size: 4 }) }, false],
  ["two bookings, both right", "bookings", { b1: booking("b1", on(200, 100)), n1: booking("n1", on(201, 0)) }, true],
  ["two bookings, one of them stale", "bookings", { b1: booking("b1", on(200, 90)), n1: booking("n1", on(201, 0)) }, false],
  ["one field of a booking by itself", "bookings/b1", { name: "Bea" }, false],
  ["every booking in one node", "", { bookings: { n1: booking("n1", on(200, 0)) } }, false],
  ["the bookings node, removed", "", { bookings: null }, false],
  ["a date in another format", "bookings", { b1: booking("b1", on(200, 100, { date: "15/01/2027" })) }, false],
  ["an odd date that was already stored", "bookings", { odd: booking("odd", on(200, 100, { date: "15/01/2027", size: 4 })) }, true],
  ["a status the app does not have", "bookings", { b1: booking("b1", on(200, 100, { status: "late" })) }, false],
  ["a size that is text", "bookings", { b1: booking("b1", on(200, 100, { size: "4" })) }, false],
  ["a length below zero", "bookings", { b1: booking("b1", on(200, 100, { duration: -1 })) }, false],
  ["no tables", "bookings", { b1: booking("b1", on(200, 100, { tables: [] })) }, true],
  ["tables as text", "bookings", { b1: booking("b1", on(200, 100, { tables: "7" })) }, false],
  ["a write by nobody", "bookings", { n1: booking("n1", on(200, 0)) }, false, SEED, null],
  ["a delete, roles not enforced", "bookings", { b1: null }, true],
  ["a delete by staff", "bookings", { b1: null }, false, as("staff")],
  ["a delete by staff given the right", "bookings", { b1: null }, true, as("staff", { extras: { bookingDelete: true } })],
  ["a delete by a manager", "bookings", { b1: null }, true, as("manager")],
  ["a delete by a manager denied the right", "bookings", { b1: null }, false, as("manager", { denies: { bookingDelete: true } })],
  ["an edit by staff", "bookings", { b1: booking("b1", on(200, 100)) }, true, as("staff")],
  ["a new voucher", "vouchers", { GV2: voucher(on(200, 0, { code: "GV2" })) }, true],
  ["a number that is taken", "vouchers", { GV1: voucher(on(200, 0)) }, false],
  ["a voucher spent from what is stored", "vouchers", { GV1: voucher(on(200, 100, { remaining: 30, redemptions: { b1: { amount: 20, at: 5, by: "x" } } })) }, true],
  ["a voucher spent by a negative amount", "vouchers", { GV1: voucher(on(200, 100, { redemptions: { b1: { amount: -20 } } })) }, false],
  ["a voucher, removed", "vouchers", { GV1: null }, false],
  ["a list with the next number", "", { waitlist: [{ id: "w2" }], waitlistRev: 4 }, true],
  ["a list with the number it has", "", { waitlist: [{ id: "w2" }], waitlistRev: 3 }, false],
  ["a list that skips a number", "", { waitlist: [{ id: "w2" }], waitlistRev: 5 }, false],
  ["a list without its number", "", { waitlist: [{ id: "w2" }] }, false],
  ["a list, removed without its number", "", { waitlist: null }, false],
  ["a list, emptied with its number", "", { waitlist: [], waitlistRev: 4 }, true],
  ["the first list there ever was", "", { tableBlocks: [{ id: "x" }], tableBlocksRev: 1 }, true],
  ["a first list that does not start at 1", "", { tableBlocks: [{ id: "x" }], tableBlocksRev: 2 }, false],
  ["a standing booking by staff", "", { recurring: { v: 1 }, recurringRev: 1 }, false, as("staff")],
  ["a standing booking by a manager", "", { recurring: { v: 1 }, recurringRev: 1 }, true, as("manager")],
  ["a reminder by staff given the right", "", { reminders: [{ id: "r" }], remindersRev: 1 }, true, as("staff", { extras: { reminderManage: true } })],
  ["a node nobody has heard of", "", { somewhere: 1 }, false],
  ["a log line, dated by the server", "activity", { e1: line() }, true],
  ["a log line dated by the device", "activity", { e1: line({ at: 1800000000000 }) }, false],
  ["a log line in somebody else's name", "activity", { e1: line({ uid: "u2" }) }, false],
  ["a log line with another email", "activity", { e1: line({ email: "ben@test" }) }, false],
  ["a log line written over", "activity", { e1: line({ text: "Nothing" }) }, false, logged("admin")],
  ["a log line deleted by staff", "activity", { e1: null }, false, logged("staff")],
  ["a log line deleted by an admin", "activity", { e1: null }, true, logged("admin")],
  ["the whole log, deleted by an admin", "", { activity: null }, false, logged("admin")],
  ["a device's own row", "presence", { k1: { email: "x", since: NOW } }, true],
  ["every device's row at once", "", { presence: null }, false, { presence: { k1: { email: "x" } } }],
  ["a conversation", "conversations", { "34600": { phoneKey: "34600" } }, true],
  ["every conversation at once", "", { conversations: null }, false, { conversations: { "34600": { phoneKey: "34600" } } }],
  ["the WhatsApp number the server is linked to", "waLink", { phoneNumberId: "1" }, false],
  ["a higher schema", "", { schema: { v: 10 }, schemaRev: 5 }, true, announced],
  ["a lower schema", "", { schema: { v: 8 }, schemaRev: 5 }, false, announced],
  ["a higher schema by staff", "", { schema: { v: 10 }, schemaRev: 5 }, false, { ...as("staff"), ...announced }],
  ["the hours by staff", "settings", { operatingHours: { days: [1] }, operatingHoursRev: 1 }, false, as("staff")],
  ["the hours by a manager", "settings", { operatingHours: { days: [1] }, operatingHoursRev: 1 }, true, as("manager")],
].map(([what, path, patch, allowed, seed = SEED, uid = "u1"]) => ({ what, path, patch, allowed, seed, uid }));

// Resolves once `line` has been said since the last "·".
async function hear(said, line) {
  const from = said.lastIndexOf("·");
  for (let i = 0; i < 400; i++) {
    if (said.slice(from + 1).includes(line)) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("never heard: " + line + "\n" + said.join("\n"));
}

// ── One device's evening, in the order it hears it ───────────────────────────
// `elsewhere(name, rev)` writes the list from a second device and resolves once it is in.
export async function story({ sdk, db, elsewhere }) {
  const { ref, onValue, update, get, goOffline, goOnline } = sdk;
  const said = [];
  const list = (v) => (v ? Object.values(v).map((w) => w.name).join(" ") : "nothing");
  const patch = (name, rev) => ({ waitlist: [{ id: name, name }], waitlistRev: rev });
  const heard = (line) => hear(said, line);
  const send = (name, rev) => {
    const sent = update(ref(db), patch(name, rev)).then(() => said.push("landed"), (e) => said.push("refused " + e.code));
    said.push("sent " + name);
    return sent;
  };

  onValue(ref(db, ".info/connected"), (s) => said.push(s.val() ? "connected" : "not connected"));
  onValue(ref(db, "waitlist"), (s) => said.push("list: " + list(s.val())), (e) => said.push("cancelled " + e.code));
  await heard("list: nothing");
  said.push("·"); await send("Ana", 1);
  said.push("·"); await send("Old", 1);
  said.push("·"); await elsewhere("Bea", 2); await heard("list: Bea");
  // Away, with a write of its own waiting, while the other device moves on.
  said.push("·"); goOffline(db);
  const late = send("Cid", 3);
  said.push("read: " + list((await get(ref(db, "waitlist"))).val()));
  await elsewhere("Dan", 3);
  said.push("·"); goOnline(db); await late;
  // Away again, and nobody else writes.
  said.push("·"); goOffline(db);
  const kept = send("Eva", 4);
  goOnline(db); await kept;
  // A second listener, on something the database already holds.
  said.push("·");
  onValue(ref(db, "waitlistRev"), (s) => said.push("number: " + s.val()));
  await heard("number: 4");
  return said;
}

export const STORY = [
  "not connected",
  "connected",
  "list: nothing",
  "·",                       // its own write: heard before the call returns, and once
  "list: Ana",
  "sent Ana",
  "landed",
  "·",                       // a stale one: heard, taken back, and only then refused
  "list: Old",
  "sent Old",
  "list: Ana",
  "refused PERMISSION_DENIED",
  "·",                       // the other device's
  "list: Bea",
  "·",                       // offline: heard at once, and a read answers from this device
  "not connected",
  "list: Cid",
  "sent Cid",
  "read: Cid",
  "·",                       // back: connected before anything is answered
  "connected",
  "list: Dan",
  "refused PERMISSION_DENIED",
  "·",
  "not connected",
  "list: Eva",
  "sent Eva",
  "connected",
  "landed",
  "·",                       // what is stored, and never "nothing" first
  "number: 4",
];

// ── What a delete asks before it goes (v19.3.1) ──────────────────────────────
// `askServer` (src/hooks/usePersistence.js) reads a path that nobody watches and holds the
// delete until that is answered. It stands on this: the answer comes after everything the
// server had for this device's listeners by then, on a new connection and on an open one.
export async function question({ sdk, db, elsewhere }) {
  const { ref, onValue, get, goOffline, goOnline } = sdk;
  const said = [];
  const ask = () => get(ref(db, "unwatched")).then((s) => said.push("answered: " + s.val()));
  onValue(ref(db, "waitlist"), (s) => said.push("list: " + (s.val() ? Object.values(s.val())[0].name : "nothing")));
  await hear(said, "list: nothing");
  for (const [i, name] of ["Ana", "Bea", "Cid"].entries()) {
    said.push("·"); goOffline(db);
    const asked = ask();
    await elsewhere(name, i + 1);
    goOnline(db); await asked;
  }
  for (const [i, name] of ["Dan", "Eva", "Fay"].entries()) {
    said.push("·");
    await elsewhere(name, i + 4);
    await ask();
  }
  return said;
}

export const QUESTION = ["list: nothing"].concat(...["Ana", "Bea", "Cid", "Dan", "Eva", "Fay"].map((name) => ["·", "list: " + name, "answered: null"]));

// ── A device that comes and goes, seen by another connection ─────────────────
// `onDisconnect` and the server's clock, which are what "who is on" stands on.
export async function comings({ sdk, db, other }) {
  const { ref, onValue, onDisconnect, set, serverTimestamp, goOffline, goOnline } = sdk;
  const said = [];
  const row = (key) => ref(db, "presence/" + key);
  const told = (sent, what) => sent.then(() => said.push(what + " taken"), (e) => said.push(what + " refused " + e.code));
  onValue(ref(other, "presence"), (s) => {
    const now = "on: " + (Object.entries(s.val() || {}).map(([k, v]) => k + " " + typeof v.since).join(", ") || "nobody");
    if (said[said.length - 1] !== now) said.push(now);
  });
  await hear(said, "on: nobody");
  onDisconnect(row("k1")).remove();
  await set(row("k1"), { since: serverTimestamp() });
  await hear(said, "on: k1 number");
  // Asked for and taken back: this one stays.
  onDisconnect(row("k2")).remove();
  onDisconnect(row("k2")).cancel();
  await set(row("k2"), { since: serverTimestamp() });
  await hear(said, "on: k1 number, k2 number");
  await told(onDisconnect(ref(db, "somewhere")).set(1), "a last word where none is allowed");
  said.push("·"); goOffline(db);
  await hear(said, "on: k2 number");
  // Back, with nothing asked for this time.
  said.push("·"); goOnline(db);
  await set(row("k3"), { since: serverTimestamp() });
  await hear(said, "on: k2 number, k3 number");
  said.push("·"); goOffline(db);
  await new Promise((r) => setTimeout(r, 200));
  goOnline(db);
  return said;
}

export const COMINGS = [
  "on: nobody",
  "on: k1 number",
  "on: k1 number, k2 number",
  "a last word where none is allowed refused PERMISSION_DENIED",
  "·",
  "on: k2 number",
  "·",
  "on: k2 number, k3 number",
  "·",
];

// ── The log, asked for a part of it ──────────────────────────────────────────
// `me` is who `db` is signed in as, an admin: only an admin deletes a line.
export async function log({ sdk, db, me }) {
  const { ref, onValue, get, push, set, update, query, orderByChild, startAt, endAt, equalTo, limitToLast, serverTimestamp } = sdk;
  const said = [];
  const all = ref(db, "activity");
  const names = (snap) => { const out = []; snap.forEach((c) => { out.push(c.val().text); }); return out.join(" ") || "nothing"; };
  const id = {};
  const add = async (text, kind) => {
    const at = push(all);
    id[text] = at.key;
    await set(at, { at: serverTimestamp(), uid: me.uid, email: me.email, kind, text });
    await new Promise((r) => setTimeout(r, 5));   // the next line is dated later
  };
  const part = async (what, ...by) => { said.push(what + ": " + names(await get(query(all, ...by)))); };

  // The last two, as a list that follows. A line is heard twice when the server's date for
  // it is not the one the device guessed, so a repeat is not said.
  let latest = "", telling = true;
  onValue(query(all, orderByChild("at"), limitToLast(2)), (snap) => {
    const now = "last two: " + names(snap);
    if (telling && latest !== now) said.push(now);
    latest = now;
  });
  await hear(said, "last two: nothing");
  await add("a", "booking"); await add("b", "crash"); await add("c", "booking"); await add("d", "crash");
  await hear(said, "last two: c d");
  // Never `get(all)` here: it is the SDK's own fault that a list cut by a limit, listened to
  // at the time, is then left short by the next delete (tests/CLAUDE.md, Gotchas).
  const at = {};
  (await get(query(all, orderByChild("at"), limitToLast(9)))).forEach((c) => { at[c.val().text] = c.val().at; });
  said.push("·");
  await part("crashes", orderByChild("kind"), equalTo("crash"));
  await part("a kind there is none of", orderByChild("kind"), equalTo("voucher"));
  await part("from b", orderByChild("at"), startAt(at.b));
  await part("up to b", orderByChild("at"), endAt(at.b));
  await part("b to c", orderByChild("at"), startAt(at.b), endAt(at.c));
  await part("up to c, the last one", orderByChild("at"), endAt(at.c), limitToLast(1));
  await part("by a field no line has", orderByChild("guestKey"), limitToLast(2));
  // One goes, and the one before it comes into the last two. Only where it settles is said:
  // the device has "c" alone until the server has answered.
  telling = false;
  await update(all, { [id.d]: null });
  await new Promise((r) => setTimeout(r, 200));
  said.push("·", latest);
  return said;
}

export const LOG = [
  "last two: nothing",
  "last two: a",
  "last two: a b",
  "last two: b c",
  "last two: c d",
  "·",
  "crashes: b d",
  "a kind there is none of: nothing",
  "from b: b c d",
  "up to b: a b",
  "b to c: b c",
  "up to c, the last one: c",
  "by a field no line has: c d",
  "·",
  "last two: b c",
];
