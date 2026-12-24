// tests/draft-merge.test.js — v19.3.0 (#2)
//
// The arithmetic of two devices changing one record (lib/draft-merge.js), on a record with
// one field of each kind. What a BOOKING is made of is tests/booking-merge.test.js.
import { describe, it, expect } from "vitest";
import { addedTo, answerClash, followRow, joinNotes, mergeOnto, setBeside, settleForSave, startFollow, writersSince } from "../src/lib/draft-merge.js";

const SPEC = {
  noun: "thing",
  view: (r) => ({ size: r.size, time: r.time, notes: r.notes, tags: r.tags.slice(), len: r.len, planned: r.planned }),
  fields: [
    { key: "size" }, { key: "time" },
    { key: "notes", join: (was, d, now) => { const n = joinNotes(was.notes, d.notes, now.notes); return n === null ? null : { notes: n }; } },
    { key: "tags", joinNow: true, same: (a, b) => a.tags.join() === b.tags.join(),
      join: (was, d, now) => ({ tags: [...new Set(now.tags.concat(d.tags))].sort() }) },
    { key: "len", clashes: (was, now) => was.planned !== now.planned },
  ],
};
const row = (o) => ({ size: 2, time: "20:00", notes: "", tags: [], len: null, planned: 90, history: [], ...o });
const line = (by, at, action = "edited") => ({ by, at, action });
const formOf = (r) => SPEC.view(r);
// Open the form on `from`, type `mine` into it, and let the row become `to`.
function follow(from, mine, to, more = {}) {
  const start = startFollow(from);
  const draft = { ...formOf(from), ...mine };
  const out = followRow(SPEC, more.follow || start, more.draft || draft, more.baseline || formOf(from), to, {});
  return out || { follow: more.follow || start, draft, baseline: formOf(from), still: true };
}

describe("an open form and the row it edits", () => {
  it("answers null while nothing the form shows has changed, however new the row is", () => {
    expect(follow(row(), {}, row({ history: [line("ana", "1")], other: 9 })).still).toBe(true);
  });

  it("takes what this person has not touched, and it is not an unsaved change", () => {
    const f = follow(row(), { time: "21:00" }, row({ size: 5, history: [line("ana", "1")] }));
    expect(f.draft).toMatchObject({ size: 5, time: "21:00" });
    expect(f.baseline).toMatchObject({ size: 5, time: "20:00" });
    expect(f.follow.clash).toEqual({});
    expect(f.follow.news).toMatchObject({ by: ["ana"], at: "1" });
    expect([f.follow.news.changed.size.was.size, f.follow.news.changed.size.now.size]).toEqual([2, 5]);
  });

  it("leaves what this person changed, remembers the clash, and still moves on to the new row", () => {
    const to = row({ size: 5, history: [line("ana", "1")] });
    const f = follow(row(), { size: 4 }, to);
    expect(f.draft.size).toBe(4);
    expect(f.baseline.size).toBe(2);
    expect(f.follow.seen).toBe(to);
    expect(f.follow.clash.size).toMatchObject({ by: ["ana"], at: "1" });
    expect(f.follow.news.changed).toEqual({});
    expect(settleForSave(SPEC, f.follow, f.draft, {}).asks.map((a) => [a.key, a.mine.size, a.theirs.size])).toEqual([["size", 4, 5]]);
  });

  it("does not put the other device's number in a box somebody has just stepped back", () => {
    const f = follow(row(), { size: 4 }, row({ size: 5 }));
    const back = { ...f.draft, size: 2 };
    expect(settleForSave(SPEC, f.follow, back, {}).asks.map((a) => a.mine.size)).toEqual([2]);
  });

  it("asks nothing once both say the same, whoever said it first", () => {
    const same = follow(row(), { size: 5 }, row({ size: 5 }));
    expect(same.follow.clash).toEqual({});
    expect(same.baseline.size).toBe(5);
    const later = follow(row(), { size: 4 }, row({ size: 5 }));
    expect(settleForSave(SPEC, later.follow, { ...later.draft, size: 5 }, {}).asks).toEqual([]);
  });

  it("forgets a clash the other device took back", () => {
    const f = follow(row(), { size: 4 }, row({ size: 5 }));
    const g = followRow(SPEC, f.follow, f.draft, f.baseline, row(), {});
    expect(g.follow.clash).toEqual({});
    expect(settleForSave(SPEC, g.follow, g.draft, {}).asks).toEqual([]);
  });

  it("tells a field once, from what the form first showed to what it shows now", () => {
    const f = follow(row(), {}, row({ size: 5, history: [line("ana", "1")] }));
    const g = followRow(SPEC, f.follow, f.draft, f.baseline, row({ size: 7, history: [line("ana", "1"), line("luis", "2")] }), {});
    expect([g.follow.news.changed.size.was.size, g.follow.news.changed.size.now.size]).toEqual([2, 7]);
    expect(g.follow.news).toMatchObject({ by: ["ana", "luis"], at: "2" });
    const h = followRow(SPEC, g.follow, g.draft, g.baseline, row({ history: [line("ana", "1"), line("luis", "2"), line("ana", "3")] }), {});
    expect(h.draft.size).toBe(2);
    expect(h.follow.news.changed).toEqual({});
  });

  it("puts two sets of tags together at once, and two texts only at Save", () => {
    const f = follow(row(), { tags: ["b"], notes: "Birthday" }, row({ tags: ["a"], notes: "Nuts" }));
    expect(f.draft).toMatchObject({ tags: ["a", "b"], notes: "Birthday" });
    expect(settleForSave(SPEC, f.follow, f.draft, {})).toEqual({ draft: { ...f.draft, notes: "Nuts\nBirthday" }, asks: [] });
  });

  it("does not ask where the two changes are not about one decision", () => {
    expect(follow(row(), { len: 120 }, row({ len: 105 })).follow.clash).toEqual({});
    expect(Object.keys(follow(row(), { len: 120 }, row({ len: 105, planned: 105 })).follow.clash)).toEqual(["len"]);
  });
});

describe("the answer", () => {
  const f = follow(row(), { size: 4, time: "21:00", notes: "Birthday" }, row({ size: 5, time: "20:30", notes: "Nuts" }));
  it("theirs: the asked fields take the row's values, and a joining one goes on joining", () => {
    const a = answerClash(SPEC, f.follow, f.draft, f.baseline, ["size", "time"], "theirs");
    expect([a.draft.size, a.draft.time, a.draft.notes]).toEqual([5, "20:30", "Birthday"]);
    expect([a.baseline.size, a.baseline.time]).toEqual([5, "20:30"]);
    expect(settleForSave(SPEC, a.follow, a.draft, {})).toMatchObject({ asks: [], draft: { notes: "Nuts\nBirthday" } });
  });
  it("mine: the form stays as it is and nothing is asked again", () => {
    const a = answerClash(SPEC, f.follow, f.draft, f.baseline, ["size", "time"], "mine");
    expect(a.draft).toBe(f.draft);
    expect(settleForSave(SPEC, a.follow, a.draft, {}).asks).toEqual([]);
  });
  it("is asked again when the other device changes the field once more", () => {
    const a = answerClash(SPEC, f.follow, f.draft, f.baseline, ["size", "time"], "mine");
    const g = followRow(SPEC, a.follow, a.draft, a.baseline, row({ size: 6, time: "20:30", notes: "Nuts" }), {});
    expect(settleForSave(SPEC, g.follow, g.draft, {}).asks.map((x) => [x.key, x.theirs.size])).toEqual([["size", 6]]);
  });
});

describe("a value the press set beside the form", () => {
  it("clashes with a change the form had followed, and with nothing else", () => {
    const f = follow(row(), {}, row({ size: 5, history: [line("ana", "1")] }));
    expect(setBeside(f.follow, "size").clash.size).toMatchObject({ was: { size: 2 }, by: ["ana"], at: "1" });
    expect(setBeside(f.follow, "time")).toBe(f.follow);
    expect(setBeside(null, "size")).toBe(null);
  });
});

// The same rules with nobody to ask. Every mix of the three versions of two fields, held
// to the four sentences the rules are written in.
describe("a save that meets a newer row", () => {
  it("keeps each device's own changes, and theirs where both changed one thing", () => {
    const sizes = [2, 4, 5];
    let clashed = 0;
    for (const was of sizes) for (const mine of sizes) for (const now of sizes) for (const t of ["20:00", "21:00"]) {
      const m = mergeOnto(SPEC, row({ size: was }), { ...formOf(row({ size: was })), size: mine }, row({ size: now, time: t }), {});
      const both = mine !== was && now !== was && mine !== now;
      expect(m.draft.time).toBe(t);
      expect(m.draft.size).toBe(now === was ? mine : now === mine || mine === was || both ? now : mine);
      expect(m.kept.map((k) => [k.key, k.mine.size, k.theirs.size])).toEqual(both ? [["size", mine, now]] : []);
      clashed += both ? 1 : 0;
    }
    expect(clashed).toBeGreaterThan(0);
  });
  it("hands back the very draft when the row is as the form showed it", () => {
    const d = { ...formOf(row()), size: 4 };
    expect(mergeOnto(SPEC, row(), d, row({ history: [line("ana", "1")] }), {})).toEqual({ draft: d, kept: [] });
    expect(mergeOnto(SPEC, row(), d, row(), {}).draft).toBe(d);
  });
});

describe("who changed it", () => {
  const seen = row({ history: [line("me", "1", "created")] });
  it("is whoever signed the history lines since, each once, and the last moment", () => {
    expect(writersSince(seen, row({ history: seen.history.concat([line("ana", "2"), line("luis", "3"), line("ana", "4")]) }))).toEqual({ by: ["ana", "luis"], at: "4" });
    expect(writersSince(row(), row({ history: [line("ana", "2")] }))).toEqual({ by: ["ana"], at: "2" });
  });
  it("is nobody known when no line was added, or the history is another one", () => {
    const none = { by: [], at: null };
    expect(writersSince(seen, seen)).toEqual(none);
    expect(writersSince(seen, row())).toEqual(none);
    expect(writersSince(seen, row({ history: [line("x", "0", "other"), line("ana", "2")] }))).toEqual(none);
    expect(writersSince(null, null)).toEqual(none);
  });
});

describe("two notes", () => {
  it("both stay when both were only added to", () => {
    expect(joinNotes("", "Birthday, cake at 16:00", "Allergic to nuts")).toBe("Allergic to nuts\nBirthday, cake at 16:00");
    expect(joinNotes("Window", "Window, birthday", "Window. Allergic to nuts")).toBe("Window. Allergic to nuts\nbirthday");
    expect(joinNotes("Window", "Birthday. Window", "Window\nNuts")).toBe("Window\nNuts\nBirthday.");
    expect(joinNotes("", "- no salt", "Nuts")).toBe("Nuts\n- no salt");
  });
  it("one is enough when it already says the other", () => {
    expect(joinNotes("", "Nuts", "Nuts, birthday")).toBe("Nuts, birthday");
    expect(joinNotes("", "Nuts, birthday", " Nuts ")).toBe("Nuts, birthday");
  });
  it("a person decides when either was rewritten or cleared", () => {
    expect(joinNotes("Nut allergy", "No nut allergy after all", "Nut allergy, birthday")).toBe(null);
    expect(joinNotes("Nut allergy", "Nut allergy, birthday", "")).toBe(null);
    expect(joinNotes("Nut allergy", "", "Nut allergy, birthday")).toBe(null);
  });
  it("names what was added, without what joined it on", () => {
    expect(addedTo("Window", "Window – nuts")).toBe("nuts");
    expect(addedTo("", "Nuts")).toBe("Nuts");
    expect(addedTo("Window", "Rewritten")).toBe("Rewritten");
  });
});
