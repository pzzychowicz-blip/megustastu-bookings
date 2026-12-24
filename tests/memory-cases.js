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
].map(([what, path, patch, allowed, seed = SEED, uid = "u1"]) => ({ what, path, patch, allowed, seed, uid }));

// ── One device's evening, in the order it hears it ───────────────────────────
// `elsewhere(name, rev)` writes the list from a second device and resolves once it is in.
export async function story({ sdk, db, elsewhere }) {
  const { ref, onValue, update, get, goOffline, goOnline } = sdk;
  const said = [];
  const list = (v) => (v ? Object.values(v).map((w) => w.name).join(" ") : "nothing");
  const patch = (name, rev) => ({ waitlist: [{ id: name, name }], waitlistRev: rev });
  const heard = async (line) => {
    const from = said.lastIndexOf("·");
    for (let i = 0; i < 400; i++) {
      if (said.slice(from + 1).includes(line)) return;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error("never heard: " + line + "\n" + said.join("\n"));
  };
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
