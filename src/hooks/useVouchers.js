// src/hooks/useVouchers.js
//
// v18.0.0 phase 1 — the `/vouchers` collection: listener + guarded writes.
//
// This is the `/bookings` shape, not the `/waitlist` one, and the choice is
// forced by the data rather than preferred. `/vouchers/{CODE}` is a KEYED
// OBJECT whose key is the voucher number, so:
//
//   * uniqueness is a property of the storage — two devices issuing the same
//     number race on one path and the rules refuse the second;
//   * a per-child `updatedAt`/`baseUpdatedAt` CAS applies, exactly as it does
//     to `/bookings/$bid`, so a stale device is refused server-side whatever
//     its wall clock says;
//   * two devices touching DIFFERENT vouchers write disjoint paths and Firebase
//     merges them, instead of racing on one node.
//
// So the write is a multi-path `update()` of changed children, built by
// `lib/write-path.js` — which is already generic over "a list of things with
// ids". The only adaptation is that a voucher's id IS its code (`withId` /
// `stripId` below).
//
// ── WHAT THIS DELIBERATELY DOES NOT HAVE ─────────────────────────────────────
// The v15.2.0 client-side freshness gate and the v15.4.0 retry queue live in
// `usePersistence.js`, wired to that hook's heartbeat, and are NOT replicated
// here. Vouchers are low-contention (a handful of writes a week against
// bookings' constant traffic) and the protection that actually closed the
// 2026-07-05 incident is the SERVER-side CAS, which this node has in full. A
// refused write therefore surfaces as a banner the person who made it can act
// on, rather than being replayed silently — which for money is the better of
// the two behaviours anyway.
//
// ── AND WHAT IT HAS NO ROUTE TO AT ALL ───────────────────────────────────────
// There is NO delete. Not "there is no button for it" — there is no function.
// A voucher is VOIDED (`status: "void"`), which keeps the child, and therefore
// the key, and therefore the number, occupied forever. Deleting one would free
// its number for the generator to re-issue, which is the single thing the whole
// model exists to prevent. See the header of `lib/vouchers.js`.

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { ref, onValue, update } from "firebase/database";
import { db } from "../firebase";
import { dbError, describeWriteError, NOT_LOADED_TEXT, removesEveryText } from "../lib/dbError";
import { buildPatch, patchSignature, isDuplicatePatch } from "../lib/write-path";
import { writesBlocked } from "../lib/schema";
// v18.0.0 session 8: the activity log. `activitySink` imports nothing;
// `activity.js` imports `customers.js` for `identityKey` — deliberately, so the
// key a deleted booking is filed under cannot drift from the key erasure
// searches by. Both are pure.
import { voucherWriteEntries } from "../lib/activity";
import { emitActivity } from "../lib/activitySink";
// v19.0.0 phase 10: a manager's approval is spent by the first write it lets through.
import { spendApproval } from "../lib/approval";
// v19.3.0 (#1): a voucher's change is on the device until the server has it.
import { rowsBetween } from "../lib/outbox";
import { keepUnsent, forgetUnsent, releaseUnsent, trackLoose } from "../lib/outbox-store";
import {
  normalizeCode, codeSet, validateIssue, applyRedemption,
  sanitizeVoucher, sanitizeVouchers, voucherIndex, removeRedemption, formatCode,
} from "../lib/vouchers";

// write-path.js keys everything off `id`; a voucher's identity is its code.
function withId(v) { return Object.assign({}, v, { id: v.code }); }
function stripId(v) { const c = Object.assign({}, v); delete c.id; return c; }

export function useVouchers({ setWriteWarning, userEmail, currency }) {
  const [vouchers, setVouchers] = useState([]);
  const vouchersRef = useRef([]);          // mirror — see the updater-side-write gotcha
  const vouchersLoaded = useRef(false);
  const firstLoadCount = useRef(null);     // null until the first read lands
  const lastStampRef = useRef(0);
  const lastPatchSigRef = useRef(null);

  // ── The write path ──────────────────────────────────────────────────────────
  // Returns TRUE if a write was dispatched (or there was nothing to write) and
  // FALSE if it was refused, so a caller never flashes "saved" over a write that
  // never left the device — the v15.4.0 lesson, where `flash()` fired
  // unconditionally.
  //
  // Computed from the REF, then `setState` and the write as plain statements.
  // Firebase fires local listeners synchronously on a write, so a write inside a
  // setState updater lands its echo mid-update and StrictMode re-applies the
  // queued updater on the echo state. That is CLAUDE.md's own gotcha row and
  // v17.16.10 (CT-2A-09) removed the last exception to it.
  //
  // `kept` (v19.3.0): what a page that has gone left on the device, being sent now
  // (`useOutbox`). One the server refuses is still not tried again: money is said.
  const saveVouchers = useCallback(function (next, isSilent, kept) {
    // v18.6.0: the schema gate (lib/schema.js): not from a build the database
    // is ahead of. `sanitizeVoucher` is a whitelist like the booking's.
    if (writesBlocked("vouchers")) { releaseUnsent(kept); return false; }
    if (!vouchersLoaded.current) {
      console.warn("[SAFE] Refused to write vouchers — initial read has not completed yet.");
      if (!isSilent) setWriteWarning(NOT_LOADED_TEXT);
      return false;
    }
    const prev = vouchersRef.current;
    const computed = (typeof next === "function") ? next(prev) : next;
    if (!Array.isArray(computed)) return false;

    // The mandatory empty-collection guard. A voucher list that has gone empty
    // would null every child — and a nulled child frees its number.
    if (computed.length === 0 && firstLoadCount.current !== null && firstLoadCount.current > 0) {
      console.warn("[SAFE] Refused to write an empty vouchers node.");
      if (!isSilent) setWriteWarning(removesEveryText("voucher"));
      return false;
    }

    vouchersRef.current = computed;
    setVouchers(computed);

    const built = buildPatch(prev.map(withId), computed.map(withId), lastStampRef.current, Date.now());
    lastStampRef.current = built.lastStamp;
    const ids = Object.keys(built.patch);
    if (!ids.length) { forgetUnsent(kept, true); return true; } // nothing actually changed — no write to make

    const patch = {};
    ids.forEach(function (id) {
      // A null would be a deletion, and this hook has no route to one — see the
      // header. If the diff ever produces one it is a bug in a caller, so it is
      // dropped here rather than sent.
      if (built.patch[id] === null) {
        console.warn("[SAFE] Refused to delete voucher " + id + " — vouchers are voided, never deleted.");
        return;
      }
      patch[id] = stripId(built.patch[id]);
    });
    if (!Object.keys(patch).length) return true;

    // StrictMode's double-invoked dispatch: identical content + identical
    // consumed base within the window is the same write, and re-sending it
    // would be refused by the CAS.
    const sig = patchSignature(patch);
    const nowMs = Date.now();
    if (isDuplicatePatch(sig, lastPatchSigRef.current, nowMs)) return true;
    lastPatchSigRef.current = { sig: sig, at: nowMs };
    if (!isSilent && !kept) spendApproval();
    const rows = rowsBetween(prev.map(withId), computed.map(withId)).filter(function (r) { return r.mine; });
    const held = isSilent ? null : keepUnsent({ node: "vouchers", rows: rows, label: "Voucher " + rows.map(function (r) { return formatCode(r.id); }).join(", ") }, kept);

    // v18.0.0 session 8: the activity log, on the SUCCESS path only — a refused
    // write must log nothing, or the log becomes a record of what people tried
    // to do rather than of what happened. `.then` before `.catch` is what makes
    // that true here; on `writeWithRev` it takes an explicit `onDone`, because a
    // promise that has already been `.catch`-handled fulfils on failure.
    //
    // `prev` and `computed` are the pair the diff needs and both are still in
    // scope: the mirror was reassigned above, so `prev` is the value captured
    // before it, never `vouchersRef.current` read again here.
    const sent = update(ref(db, "vouchers"), patch);
    if (!isSilent && !held) trackLoose(sent);
    sent.then(function () {
      forgetUnsent(held, true);
      // v18.2.0 phase 81: with the currency, so a redemption reads "20 €".
      emitActivity(voucherWriteEntries(prev, computed, { auto: isSilent === true, currency: currency }));
    }).catch(function (err) {
      console.warn(describeWriteError("vouchers", err));
      forgetUnsent(held, false);
      if (!isSilent) setWriteWarning("Couldn't save the voucher — this device's data was out of date. It has been refreshed; please redo the change.");
    });
    return true;
  }, [setWriteWarning, currency]);

  // ── The listener ────────────────────────────────────────────────────────────
  useEffect(function () {
    // The third argument is not optional in this codebase: without it a failed
    // read fires NOTHING — no console line, no state change — which is how the
    // v17.5.1 tablet outage was misattributed for a whole release cycle.
    const unsub = onValue(ref(db, "vouchers"), function (snap) {
      const arr = sanitizeVouchers(snap.val());
      vouchersRef.current = arr;
      setVouchers(arr);
      if (firstLoadCount.current === null) firstLoadCount.current = arr.length;
      vouchersLoaded.current = true;
    }, dbError("vouchers"));
    return unsub;
  }, []);

  // ── Issuing ─────────────────────────────────────────────────────────────────
  // `code` blank → generate; filled → normalise and use it. One normaliser
  // serves both paths and every redemption lookup.
  //
  // Returns `{ ok, code, error }`. The three refusals are DISTINCT on purpose —
  // "that is not a usable number" and "that number is already in use" are
  // different failures and staff can act on the difference. A duplicate is
  // caught here from the loaded set AND, independently, by the create-only rule
  // server-side; this one is the fast, specific message, not the guarantee.
  const issueVoucher = useCallback(function ({ code, value, notes, expiresAt }) {
    // The decision is `validateIssue` in lib/vouchers.js — pure and tested,
    // because whether a number may be issued is logic the restaurant acts on.
    // This function is the dispatch around it.
    const v = validateIssue({ code: code, value: value, taken: codeSet(vouchersRef.current) });
    if (!v.ok) return v;

    const rec = sanitizeVoucher({
      code: v.code,
      value: v.value,
      remaining: v.value,
      notes: notes || "",
      status: "open",
      origin: v.origin,
      issuedAt: Date.now(),
      issuedBy: userEmail || "",
      expiresAt: expiresAt === undefined ? null : expiresAt,
      redemptions: {},
    }, v.code);

    const ok = saveVouchers(function (prev) {
      // Belt-and-braces against a replay landing on a code that arrived in the
      // meantime: filter first, so the concat can never duplicate a child.
      return prev.filter(function (x) { return x.code !== v.code; }).concat([rec]);
    });
    return ok ? { ok: true, code: v.code } : { ok: false, error: "Couldn't save the voucher." };
  }, [saveVouchers, userEmail]);

  // ── Redeeming ───────────────────────────────────────────────────────────────
  // The ledger is keyed by BOOKING, which is what makes this idempotent by
  // construction: a replay writes the same child with the same amount.
  //
  // `remaining` is RECOMPUTED from `value - redeemedTotal(ledger)` rather than
  // decremented, and that is the other half of the same property. A decrement
  // applied twice is wrong; a recompute applied twice gives the same answer. It
  // also means the balance can never silently disagree with the entries it is
  // supposed to be a total of.
  const redeemVoucher = useCallback(function (code, bookingId, amount) {
    const c = normalizeCode(code);
    if (!c || !bookingId) return false;
    const at = Date.now();
    return saveVouchers(function (prev) {
      return prev.map(function (v) {
        return v.code === c ? applyRedemption(v, bookingId, amount, at, userEmail || "") : v;
      });
    });
  }, [saveVouchers, userEmail]);

  // ── Voiding ─────────────────────────────────────────────────────────────────
  // `voidVoucher` is the closest thing to a delete that exists, and it is not
  // one: the child stays, so the number stays taken.
  //
  // /code-review v18.0.0 removed `unredeemVoucher` and `updateVoucher` from here
  // as two unreferenced WRITE paths into a money collection — supported-looking
  // operations that had never run against the live database. That was right at
  // the time, and the note it left said the open question was what should happen
  // to the ledger when a completed booking is walked back.
  //
  // **v18.0.0 phase 6 answers it and it comes back (`putBackVoucher`) WITH a
  // caller** (Patryk's call): walking a completed booking back to Confirmed or
  // Seated now ASKS whether to restore the redemption, symmetric with the
  // completion that asked whether to make it. So this is no longer a write path
  // in search of a feature; `updateVoucher` stayed deleted, because nothing
  // asked for it.
  //
  // `removeRedemption` is the pure inverse of `applyRedemption` and recomputes
  // `remaining` from the ledger the same way — so applying it twice gives the
  // same answer, which is what makes it safe under the retry queue.
  //
  // v18.0.0 session 8 (item 5a): it records WHO reversed it and WHEN, the same
  // two facts `redeemVoucher` stamps on the way in — `removeRedemption` now
  // moves the entry into the voucher's `reversals` map instead of dropping it.
  // `at` is read once outside the updater so a retry replays the same key
  // (`<bookingId>_<reversedAt>`) rather than minting a second record of one
  // reversal, which is the same reasoning that puts `Date.now()` outside
  // `redeemVoucher`'s updater above.
  // v19.3.1: → what went back, 0 where that booking had taken nothing. It is asked once the
  // booking write is over, long after the render that asked, so the mirror answers.
  const putBackVoucher = useCallback(function (code, bookingId) {
    const c = normalizeCode(code);
    const held = vouchersRef.current.find(function (v) { return v.code === c; });
    const entry = held && held.redemptions && held.redemptions[bookingId];
    if (!entry) return 0;
    const at = Date.now();
    const ok = saveVouchers(function (prev) {
      return prev.map(function (v) {
        return v.code === c ? removeRedemption(v, bookingId, at, userEmail || "") : v;
      });
    });
    return ok ? entry.amount : 0;
  }, [saveVouchers, userEmail]);

  // ── Voiding ─────────────────────────────────────────────────────────────────
  const voidVoucher = useCallback(function (code, on) {
    const c = normalizeCode(code);
    if (!c) return false;
    return saveVouchers(function (prev) {
      return prev.map(function (v) {
        return v.code === c ? sanitizeVoucher(Object.assign({}, v, { status: on === false ? "open" : "void" }), c) : v;
      });
    });
  }, [saveVouchers]);

  // Memoised: a fresh object every render would defeat every downstream
  // React.memo it is passed to — the identity-only-props rule that `hoursSig`
  // and `layoutSig` exist for.
  const vouchersByCode = useMemo(function () { return voucherIndex(vouchers); }, [vouchers]);

  return {
    vouchers,
    vouchersByCode,
    vouchersLoaded: vouchersLoaded,
    saveVouchers,
    issueVoucher,
    redeemVoucher,
    putBackVoucher,
    voidVoucher,
  };
}
