// @vitest-environment happy-dom
// tests/use-follow-row.test.js — v19.3.0 (#2)
//
// The open form kept in step with its row, run as App runs it: the form's states are the
// caller's and the hook adjusts them in the render that brings the new row.
import { describe, it, expect } from "vitest";
import { useState } from "react";
import { bench, mountHook } from "./hook-rig.js";
import { useFollowRow } from "../src/hooks/useFollowRow.js";
import { BOOKING_MERGE } from "../src/lib/booking-merge.js";
import { startFollow } from "../src/lib/draft-merge.js";
import { draftFromBooking, sanitize } from "../src/lib/booking-fields.js";

bench(new Date(2026, 11, 26, 18, 0));
const bk = (o) => sanitize({ id: "a1", name: "Ana", phone: "", date: "2026-12-26", time: "20:00", size: 2, duration: 90, status: "confirmed", tables: ["3"], notes: "", history: [], updatedAt: 1, ...o });

let drawn = [];
function useForm({ row, opened }) {
  const [follow, setFollow] = useState(() => (opened ? startFollow(opened) : null));
  const [draft, setDraft] = useState(() => draftFromBooking(opened || row));
  const [baseline, setBaseline] = useState(draft);
  useFollowRow({ spec: BOOKING_MERGE, follow, setFollow, row, draft, setDraft, baseline, setBaseline, ctx: {} });
  drawn.push(draft.size);
  return { follow, draft, baseline, setDraft };
}
const open = async (o) => { drawn = []; return mountHook(useForm, { row: bk(), opened: bk(), ...o }, { strict: true }); };

describe("the form's row changes on another device", () => {
  it("an untouched field follows in the same draw, and the form is not dirty for it", async () => {
    const rig = await open();
    await rig.render({ row: bk({ size: 5, status: "seated" }) });
    expect(rig.now.draft).toMatchObject({ size: 5, status: "seated" });
    expect(rig.now.baseline).toEqual(rig.now.draft);
  });
  it("what was typed here stays, and the rest of the row still follows", async () => {
    const rig = await open();
    await rig.run((f) => f.setDraft((d) => ({ ...d, notes: "Cake", size: 4 })));
    await rig.render({ row: bk({ size: 5, time: "20:30" }) });
    expect(rig.now.draft).toMatchObject({ size: 4, notes: "Cake", time: "20:30" });
    expect(Object.keys(rig.now.follow.clash)).toEqual(["size"]);
  });
  it("a new copy of the same row settles without another draw of the form", async () => {
    const rig = await open();
    const before = rig.now;
    drawn = [];
    await rig.render({ row: bk({ updatedAt: 2 }) });
    expect(rig.now.draft).toBe(before.draft);
    expect(rig.now.follow).toBe(before.follow);
    expect(drawn.length).toBe(2);   // one draw, twice under StrictMode
  });
  it("nothing is followed for a new booking, nor once the row has gone", async () => {
    const fresh = await open({ opened: null });
    await fresh.render({ row: bk({ size: 5 }) });
    expect([fresh.now.draft.size, fresh.now.follow]).toEqual([2, null]);
    const rig = await open();
    await rig.render({ row: null });
    expect(rig.now.draft.size).toBe(2);
    await rig.render({ row: bk({ size: 6 }) });
    expect(rig.now.draft.size).toBe(6);
  });
});
