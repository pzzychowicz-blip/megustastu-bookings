// tests/retry-report.test.js — v18.4.6, the report a bookings write carries.
//
// `saveBookings` returns its boolean at the dispatch; a held or rejected write
// is settled later, by the retry queue. The `report` is how a caller hears
// about that (`onLanded`, `replayRefusal`), and it only works if it rides with
// the write through EVERY door into the queue. There are three, written out
// three times, and no test executes the hook, so this reads it.
//
// Read STRIPPED (tests/test-hygiene.test.js): the hook's comments describe all
// of this in prose.

import { describe, it, expect } from "vitest";
import { statusRefusal } from "../src/lib/outbox.js";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { goneRefusal, movedRefusal, applyEdit } from "../src/lib/booking-save.js";
import { replayOutcome, tellDiscarded } from "../src/lib/write-path.js";
import { EMPTY_FORM } from "../src/lib/constants.js";
import { appCode } from "./app-source.js";

const HOOK = stripComments(
  readFileSync(new URL("../src/hooks/usePersistence.js", import.meta.url), "utf8")).join("\n");

function body(name, endMarker) {
  const start = HOOK.indexOf("function " + name + "(");
  const end = HOOK.indexOf(endMarker, start);
  expect(start, name).toBeGreaterThan(-1);
  expect(end, name + " end").toBeGreaterThan(start);
  return HOOK.slice(start, end);
}
const SAVE = body("saveBookings", "function saveBlocks(");
const APP_SRC = appCode();
const DRAIN = body("drainPending", "function resync(");

describe("a queued bookings write keeps its report", () => {
  it("every item built for the queue carries it", () => {
    const items = SAVE.match(/\{fn:next,[^}]*\}/g) || [];
    // v19.3.0 (#1): the legacy-shape hold and the rejection are one, `queueAgain`.
    expect(items.length, "the stale gate, and queueAgain").toBe(2);
    expect((SAVE.match(/queueAgain\((?:held|label),/g) || []).length, "its declaration, and the two").toBe(3);
    items.forEach((it) => { expect(it).toContain("report:report"); expect(it).toContain("kept:kept"); });
  });
  it("a replay hands it back to saveBookings, in the report's position", () => {
    expect(SAVE).toMatch(/^function saveBookings\(next,isSilent,report,tryN,carriedLabel,kept\)/);
    expect(DRAIN).toContain("saveBookings(item.fn,false,item.report,d.tries,item.label,item.kept)");
  });
  it("the drain asks replayOutcome on the mirror, and shows what it refuses", () => {
    expect(DRAIN).toContain("replayOutcome(item,bookingsRef.current)");
    // Added to a warning already on screen, never over it: the slot is one string
    // (`withWarning`, tests/write-path.test.js; v19.3.0, shared with App's late save).
    expect(DRAIN).toContain("if(refusals.length) setWriteWarning(function(was){return withWarning(was,refusals);});");
  });
});

// v18.4.9: the label a queued write is parked under names `report.subject`.
describe("a queued write is labelled for the booking its caller names", () => {
  it("at all four doors", () => {
    const labels = SAVE.match(/describeWrite\([^)]*\)/g) || [];
    expect(labels.length).toBe(4);   // the fourth: a delete, before the server is asked
    labels.forEach((l) => expect(l).toMatch(/,report&&report\.subject\)$/));
  });
  it("and the new booking names the id it minted", () => {
    expect(APP_SRC).toMatch(/saveBookings\(plan\.next,false,\{\s*subject:plan\.id,/);
  });
});

describe("onLanded fires for a write the server has, and only then", () => {
  it("after the update resolves, ahead of its catch", () => {
    // v19.0.0 phase 10: the one write has two ways out, this connection or an
    // approver's (`report.via`), and one promise after them.
    expect(SAVE).toContain('const sent=report&&report.via?report.via("bookings",patch):update(ref(db,"bookings"),patch);');
    const write = SAVE.indexOf("sent.then(");
    const landed = SAVE.indexOf("landed();", write);
    const caught = SAVE.indexOf("}).catch(", write);
    expect(write).toBeGreaterThan(-1);
    expect(landed).toBeGreaterThan(write);
    expect(caught, "a .catch-handled promise fulfils: landed() below it would run for a refusal").toBeGreaterThan(landed);
  });
  it("and for a replay with nothing left to write", () => {
    expect(SAVE).toMatch(/if\(!Object\.keys\(patch\)\.length\)\{landed\(\);return;\}/);
  });
  it("not for a patch skipped as a duplicate, whose twin reports", () => {
    expect(SAVE).toMatch(/if\(isDuplicatePatch\(sig,lastPatchSigRef\.current,nowMs\)\) return;/);
  });
  it("once per report, and a throw in it cannot reach the write's catch", () => {
    const fn = SAVE.slice(SAVE.indexOf("function landed("), SAVE.indexOf("const early=writeGate("));
    expect(fn).toContain("LANDED.has(report)");
    expect(HOOK, "one set for the module, not one per render").toMatch(/^const LANDED=new WeakSet\(\);$/m);
    expect(fn).toMatch(/try\{report\.onLanded\(\);\}catch/);
  });
});

// ── v18.4.8: the other answer — a write that will never land ────────────────
// `onDiscarded` is how a caller undoes what it did on the promise of the write
// (a waitlist party hidden while its booking was on the way). The rule is that
// every report hears ONE of the two, unless the tab goes away first.
describe("tellDiscarded — once per report, and never after it landed", () => {
  const sets = () => [new WeakSet(), new WeakSet()];
  it("calls onDiscarded once", () => {
    const [landed, discarded] = sets();
    let n = 0;
    const report = { onDiscarded: () => { n++; } };
    expect(tellDiscarded(report, landed, discarded)).toBe(true);
    expect(tellDiscarded(report, landed, discarded)).toBe(false);
    expect(n).toBe(1);
  });
  it("says nothing for a report that landed", () => {
    const [landed, discarded] = sets();
    let n = 0;
    const report = { onDiscarded: () => { n++; } };
    landed.add(report);
    expect(tellDiscarded(report, landed, discarded)).toBe(false);
    expect(n).toBe(0);
  });
  it("is quiet for no report, and for one with nothing to say", () => {
    const [landed, discarded] = sets();
    expect(tellDiscarded(undefined, landed, discarded)).toBe(false);
    expect(tellDiscarded({ onLanded() {} }, landed, discarded)).toBe(false);
  });
  it("swallows a throw, so the items behind it are still told", () => {
    const [landed, discarded] = sets();
    expect(() => tellDiscarded({ onDiscarded() { throw new Error("x"); } }, landed, discarded)).not.toThrow();
  });
});

describe("the hook tells it wherever a write is dropped", () => {
  const DISCARD = body("discardParked", "function clearStale(");
  it("Discard on the parked banner tells every item it drops", () => {
    expect(DISCARD).toContain("items.forEach(function(it){tellDiscarded(it.report,LANDED,DISCARDED);forgetUnsent(it.kept,false);it.free();});");
    expect(HOOK).toMatch(/^const DISCARDED=new WeakSet\(\);$/m);
  });
  it("a replay its caller refuses", () => {
    expect(DRAIN).toContain('else if(d.action==="refuse"){refusals.push(d.message);tellDiscarded(item.report,LANDED,DISCARDED);forgetUnsent(item.kept,false);item.free();}');
  });
  it("a write held or rejected with no place in the queue: each of the three doors queues it or says so", () => {
    expect(SAVE).toContain("function dropped(){tellDiscarded(report,LANDED,DISCARDED);forgetUnsent(kept,false);}");
    // Each door, with its own `else` on the line after its push. The stale
    // gate's push sits in a block (the optimistic show follows it), so its
    // `else` follows the block's last statement; the other two are one-liners.
    // v19.0.0 phase 10: queued spends a manager's approval, on the first attempt.
    expect(SAVE).toMatch(/enqueue\(\{fn:next,[^}]*\},safe\);[\s\S]*?setBookings\(computedHeld\);\s*if\(!tryN&&!again\) spendApproval\(\);\s*\}\s*else dropped\(\);\s*if\(early\.gate==="asking"\) return typeof next==="function"&&!isSilent;\s*markStale\(\);\s*return false;/);
    const oneLiners = SAVE.match(/if\(typeof next==="function"&&!isSilent\) ?queueAgain\((?:held,keep\(prev,computed,held\)|label,safe)\);\s*else dropped\(\);\s*markStale\(\);/g) || [];
    expect(oneLiners.length, "the legacy-shape hold and the rejection").toBe(2);
    expect((SAVE.match(/else dropped\(\);/g) || []).length).toBe(3);
  });
  it("and the two outright refusals (not loaded, the empty array)", () => {
    const refusals = SAVE.match(/dropped\(\);\s+return false;\s+\}/g) || [];
    expect(refusals.length, "not loaded and the empty array; the schema gate's is on one line").toBe(2);
  });
  it("a write parked or handed back to the queue is told nothing", () => {
    const RETRY = body("retryParked", "function discardParked(");
    expect(RETRY).not.toContain("tellDiscarded");
    expect(DRAIN.match(/tellDiscarded/g).length, "the refusal alone, not the park").toBe(1);
  });
});

// A refused patch is not "the same write" to skip. Measured on DEV with the
// write forced to reject, before this: ONE rejection, no retry, no parked
// banner, and the booking drawn from local state with nothing on the server —
// the replay built an identical patch 40ms later and returned at the dedupe.
// After it: four attempts, then the parked banner.
describe("a rejected write disarms the duplicate-patch window", () => {
  it("in the catch, and only if the signature is still this patch's", () => {
    const caught = SAVE.slice(SAVE.indexOf("}).catch("));
    const clear = caught.indexOf('if(lastPatchSigRef.current.sig===sig) lastPatchSigRef.current={sig:"",at:0};');
    const queue = caught.indexOf("queueAgain(label,safe)");
    expect(clear).toBeGreaterThan(-1);
    expect(queue, "cleared before the write is queued for its replay").toBeGreaterThan(clear);
  });
});

// ── A change replayed after its booking was deleted on another device ────────
const APP = appCode();
const row = (o) => Object.assign({ id: "a", name: "Rita", date: "2099-06-15", time: "21:00", size: 2, duration: 90, status: "confirmed", tables: ["3"], history: [] }, o);

describe("goneRefusal — the sentence a replay shows for a booking that is gone", () => {
  it("is null while the booking is in the fresh list", () => {
    expect(goneRefusal("a", [row()])([row({ name: "Renamed" })])).toBe(null);
  });
  it("names the booking as it was when the action was taken", () => {
    expect(goneRefusal("a", [row()])([row({ id: "b" })]))
      .toBe("The change to Rita, 21:00 was not saved: the booking was deleted on another device.");
  });
  it("still has a sentence for a booking it could not name", () => {
    expect(goneRefusal("zz", [])([])).toBe("The change to a booking was not saved: the booking was deleted on another device.");
    expect(goneRefusal("a", [row({ name: "", time: "" })])([])).toContain("to a booking was");
  });
  it("is what the queue drops the write on, parked or not", () => {
    const report = { replayRefusal: goneRefusal("a", [row()]) };
    expect(replayOutcome({ tries: 0, report }, [row()]).action).toBe("retry");
    expect(replayOutcome({ tries: 0, report }, []).action).toBe("refuse");
    expect(replayOutcome({ tries: 99, report }, []).action).toBe("refuse");
  });
});

describe("the form's edit carries it", () => {
  it("applyEdit's plan has a replayRefusal for the booking it edits", () => {
    const list = [row()];
    const draft = Object.assign({}, EMPTY_FORM, list[0], { notes: "window seat" });
    const plan = applyEdit({ list, live: list, id: "a", draft, blocks: [], swap: null, autoOptimizer: false, today: "2099-06-01", nowMins: 600, phonePrefix: "+34", getUser: () => "t" });
    expect(plan.refusal).toBeUndefined();
    expect(plan.replayRefusal(list)).toBe(null);
    expect(plan.replayRefusal([])).toContain("Rita, 21:00");
    // And the replay itself is why it is needed: on a list without the
    // booking the write changes nothing for it.
    expect(plan.next([]).some((b) => b.id === "a")).toBe(false);
  });
});

// Every change to ONE booking. A new such writer joins this list or says why
// not; the count below fails when a `saveBookings` call is added to App.
describe("every single-booking write in App hands saveBookings the report", () => {
  const calls = APP.match(/saveBookings\(/g) || [];
  const WITH = [
    // v18.16.0: the report gains an `onLanded` when the edit moved the guest's
    // time (a WhatsApp guest's reply is drafted there); `id` is `editId`, read
    // once above the call.
    ["the form's edit", "saveBookings(plan.next,false,withMoney({subject:id,after:{moved:true},replayRefusal:plan.replayRefusal,onLanded:"],
    // v18.5.1 (#17): reassign hands over `planReassign`'s transform too, told
    // apart by the error it cleared on the next line; since v18.17.0 (K) its
    // refusal is the toast, the line went, and it is told apart by the flash.
    ["reassign", /saveBookings\(plan\.transform,false,goneReport\(id,plan\.transform\)\);\s+if\(ok\) flash\(\);\s+\}/],
    // v18.14.0 (H5): a drop, the picker's Save and Reshuffle write through
    // `saveMove`, which carries the report for the two with a subject.
    ["a move", "saveBookings(move.transform,false,Object.assign(id==null?{}:goneReport(id,transform),plan&&plan.retime?{after:{moved:true}}:null,{onLanded:"],
    ["the timeline drop", /function dropOnTable\(id,targetId\)\{[\s\S]{0,400}?saveMove\(plan\.transform,id,"move",plan\.done,/],
    // v18.16.0: the same block dragged to another time, through the same door.
    ["the timeline re-time", /function retimeBooking\(id,time\)\{[\s\S]{0,400}?saveMove\(plan\.transform,id,"move",plan\.done,/],
    // v18.5.0 (#17): the status tap and the cancel both hand over a plan's
    // transform, so each is told apart by the line beside the call.
    ["a status change", /saveBookings\(plan\.transform,false,statusReport\(id,status\)\);\s+if\(ok&&plan\.flashes\)/],
    ["the voucher carry", "saveBookings(carryTransform(c,getUser(),histEntry),false,goneReport(c.to));"],
    ["cancel and no-show", /const post=plan\.transform\(bookings\);\s+const after=\{cancelled:id\};\s+let pill=null;\s+const ok=saveBookings\(plan\.transform,false,statusReport\(id,"cancelled",\{after:after,onLanded:function\(\)\{followBooking\(after\);\},onDiscarded:function\(\)\{withdrawUndo\(pill\);\}\}\)\);/],
    ["manual assign", 'saveMove(plan.transform,bookingId,"assign",plan.done,'],
  ];
  WITH.forEach(([what, code]) => it(what, () => (
    typeof code === "string" ? expect(APP).toContain(code) : expect(APP).toMatch(code))));
  it("a move is not made of a party that has sat down where it was since", () => {
    const row = (o) => ({ id: "a", name: "Olga", date: "2027-01-15", time: "19:00", scheduledTime: "19:00", tables: ["3"], status: "confirmed", ...o });
    const ask = movedRefusal("a", [row()], (list) => list.map((x) => ({ ...x, tables: ["5"] })));
    expect(ask([row({ status: "seated" })])).toBe("The move of Olga, 19:00 was not saved: it has been seated since.");
    expect(ask([])).toMatch(/deleted on another device/);
    expect([ask([row({ size: 3 })]), ask([row({ status: "seated", tables: ["5"] })])], "and one that is where the move puts it already").toEqual([null, null]);
    expect(ask([row({ status: "seated", tables: ["9"] })])).toBe("The move of Olga, 19:00 was not saved: it has been seated since.");
    expect(ask([row({ tables: ["9"], _locked: true })])).toBe("The move of Olga, 19:00 was not saved: it was moved on another device.");
    expect(ask([row({ tables: ["9"] })]), "a table the Optimiser chose there is nobody's").toBe(null);
  });
  it("goneReport is goneRefusal on the list the action was taken on", () => {
    expect(APP).toContain("function goneReport(id,move){return {subject:id,replayRefusal:(move?movedRefusal:goneRefusal)(id,bookings,move)};}");
  });
  it("statusReport asks of the status, on the list the tap was made on (v19.3.1)", () => {
    expect(APP).toContain("function statusReport(id,status,more){return withMoney(Object.assign({subject:id,replayRefusal:statusRefusal(id,bookings,status,mergeCtx)},more),function(){return status;});}");
    const row = (o) => ({ id: "a", name: "Olga", time: "19:00", status: "confirmed", history: [], ...o });
    const ask = statusRefusal("a", [row()], "cancelled", { me: "ana@x", roles: [{ uid: "u", email: "ben@x", name: "Ben" }] });
    expect(ask([row({ status: "seated", history: [{ at: "2027-01-15T19:00:00.000Z", by: "ben@x", action: "status → seated" }] })]))
      .toBe("Olga, 19:00: status stayed Seated, because Ben changed it too. Your Cancelled was not saved.");
    expect([ask([row({ size: 3 })]), ask([row({ status: "cancelled" })])]).toEqual([null, null]);
    expect(ask([])).toMatch(/deleted on another device/);
  });
  it("and the rest are decided: 17 calls, 6 of them with the report", () => {
    // Without: reconciliation and recurring generation (silent, never
    // queued), delete customer (many bookings), delete
    // (a booking already gone is the delete done), complete-and-seat's first
    // write (several parties), undo (`planUndo` brings its own), add / remove
    // block (the day, not a booking). The new booking carries `onLanded`.
    // v18.5.0: a customer's tag tapped in Settings → Customers. It names a
    // customer, not a booking: which booking holds the statement is decided
    // inside the transform (`customerTagTap`), and a replay that finds the
    // customer gone writes nothing (`setCustomerTags` returns `prev`).
    // v19.0.0 phase 10: the delete twice, since an APPROVED one goes over the
    // approver's connection (`via`) and arms its Undo on landing. v19.3.1: both with
    // `deleteReport`, by which a party somebody has worked on since stays.
    expect(calls.length).toBe(17);
    expect(APP).toContain("const ok=move?saveBookings(move.transform,false,deleteReport(id,{via:via,onLanded:function(){");
    expect(APP).toContain("}})):saveBookings(plan.transform,false,deleteReport(id,{skip:marks&&plan.skip?plan.skip:null,onDiscarded:function(){withdrawUndo(pill);}}));setConfirmDel(null);");
    expect((APP.match(/(gone|status)Report\(/g) || []).length - 2, "uses, less the declarations").toBe(5);
  });
});

