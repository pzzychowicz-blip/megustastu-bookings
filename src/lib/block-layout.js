// src/lib/block-layout.js
// v17.9.1 — what a timeline block can afford to show at its current width.
//
// ── Why this is a module and not four lines inside TimelineBlock ──────────────
// Everything on a block except the guest name is `flexShrink: 0`, so on a narrow
// block they do not compete for space — they overflow it, and the block's
// `overflow: hidden` clips them ON TOP OF ONE ANOTHER. The worst case is neither
// rare nor theoretical: a SEATED block is drawn at its LIVE duration, so every
// party that sits down starts a few pixels wide and grows, and the markers pile
// up for the first stretch of every visit.
//
// The fix is a priority ladder, and a priority ladder is exactly the kind of
// thing that regresses silently — someone adds a sixth flag, or reorders the
// rail for visual reasons, and the marker that disappears first on a crowded
// evening becomes the one that says a party is sitting in a table the next
// booking needs. The house rule is that logic worth a REFACTOR_LOG paragraph is
// worth being reachable by a test, so the DECISION lives here and the block's parts
// keep the JSX. (Same reasoning as `waitlist-match.js` and `presence-state.js`,
// applied one level down: this decides pixels, not tables, but it decides them
// with a rule nobody can see by reading the render.)
//
// The widths themselves are in `timeline-look.js` — they are measurements of the
// block's own DOM, handed over by `blockFace`, and this module never needs to know them.

// ── The ladder ───────────────────────────────────────────────────────────────
// never dropped  the guest name (it truncates — that is what an ellipsis is
//                for) and the Assign handle (a control; losing a control because
//                a party sat down early is a different class of defect from
//                losing a marker)
// dropped 2nd    the party-size ring
// dropped 1st    the flags, one at a time, lowest priority first
//
// `keep` is the drop priority: lowest survives longest. v17.9.1 dropped the
// INFORMATIONAL flags first (deposit, preferred tables) and kept the exception
// states (locked, repeat no-show, overstaying) — v17.9.0's argument for moving
// those flags out of the truncating label string, applied to width instead of
// to text.
//
// v18.2.0 phase 22 changed the order, and it was Patryk's call: deposit and the
// indoor/outdoor preference should be visible on booking blocks, so they are
// the LAST flags to go — only the ring and the overstaying mark outlast them.
// Then repeat no-show, locked, and the preferred-tables star, first to drop.
// Overstaying stays on top: it is the one mark a host acts on during service,
// and the red border says it too. The numbers live in `railFlagsOf`
// (blockFlags.jsx); tests/block-layout.test.js pins its fixture to them.

/**
 * v18.14.0 (D1): is this block drawn on two lines?
 *
 * `showChip` is TimelineView's `chipsOn` for a block that can wear a chip, so a
 * day goes one-line only when every block fits, and otherwise every confirmed
 * and pending block is two-line: the start time never drops. Seated and completed
 * blocks have never worn a chip and stay on one line (Patryk, v16.0.0).
 */
export function twoLineBlock(status, showChip) {
  return !showChip && (status === "confirmed" || status === "pending");
}

/**
 * Decide what fits on a block of `blockPx`, given the fixed cost of the parts
 * that are never dropped.
 *
 * `fixedPx` is stated BY THE CALLER rather than assumed here, because the two
 * callers genuinely differ: a block reserves its Assign handle, while a waitlist
 * ghost has no handle but does carry an unconditional ⏳. Baking the block's
 * figure in and reusing it for the ghost would over-reserve on the ghost — reuse
 * dressed up as correctness.
 *
 * @param {number} blockPx  the block's rendered width in px
 * @param {number} fixedPx  width of the parts that never drop (name floor incl.)
 * @param {number} ringPx   width of the party-size ring + its margin
 * @param {number} flagPx   width of one flag icon + its margin
 * @param {Array<{k:string, keep:number}>} flags  active flags, in RAIL order
 * @returns {{showRing:boolean, flags:Array}} the same flag objects, rail order
 *          preserved, with the ones that do not fit removed
 */
export function visibleRail(blockPx, fixedPx, ringPx, flagPx, flags) {
  const list = flags || [];
  const room = blockPx - fixedPx;
  const showRing = room >= ringPx;
  const flagRoom = room - (showRing ? ringPx : 0);
  const n = Math.max(0, Math.min(list.length, Math.floor(flagRoom / flagPx)));
  if (n >= list.length) return { showRing, flags: list };
  // Choose by `keep`, then RESTORE rail order by filtering the original array
  // rather than returning the sorted slice. If this returned the sort's output,
  // the rendered sequence would quietly become priority order the first time a
  // block dropped a flag — so a wide block and a narrow one would disagree about
  // where the star lives.
  const kept = new Set(
    list.slice().sort((x, y) => x.keep - y.keep).slice(0, n).map((f) => f.k)
  );
  return { showRing, flags: list.filter((f) => kept.has(f.k)) };
}

/**
 * v19.2.0 (Patryk): does a seated party's name stand BESIDE its block, inside the dashed
 * outline of the time it booked?
 *
 * A seated block is drawn at the minutes the party has been there, so a party that had
 * just sat down lost its name: at the tablet's 1.5x no letter of it showed for the first
 * 35 minutes. Until the block has room the name takes the outline's, and it goes in when
 * the whole of it fits there, or when there is more room inside than out. A party that
 * has overstayed has no outline left, so its name is always inside.
 *
 * @param {number} insidePx   the room the block's own parts leave a name
 * @param {number} outsidePx  the outline past the block's end, less the label's inset
 * @param {number} namePx     the name's full width
 */
export function nameOutside(insidePx, outsidePx, namePx) {
  return insidePx < namePx && outsidePx >= NAME_OUT_MIN && outsidePx > insidePx;
}
// Under three letters and an ellipsis is no name.
const NAME_OUT_MIN = 24;

/**
 * v19.2.0 (Patryk): a seated party's name and its Assign button.
 *
 * The button stands at the end of the BOOKED time from the tap to the bill, where it stood
 * before the party sat: in the outline while the block is short, and the block grows under
 * it. So only what the block has already reached of it (`handleIn`) takes the block's room.
 * The name is cut shorter to make room for it, and stands on the side with more of it.
 * Only where not even three letters would have fitted beside the button as they SAT DOWN
 * (an hour's booking at 1x) does the button wait. That is asked of the start, which is the
 * same all visit: asked of the room of the minute, the button left for a minute or two
 * half way through, as the name changed sides.
 *
 * @param {number} blockPx   the block's width
 * @param {number} restPx    the outline past the block's end (0 once they have overstayed)
 * @param {number} startPx   the block's width as a party sits down
 * @param {number} fixedPx   what the block's lasting parts take (mark, clash marker, edge)
 * @param {number} pillPx    the "~Nm" pill, which comes late
 * @param {number} handlePx  the button's width
 * @param {number} insetPx   the name's inset at each side of the outline
 * @param {number} namePx    the name's full width
 * @returns {{nameOut:boolean, button:boolean, handleIn:number, outPx:number}}
 */
export function seatedLayout(blockPx, restPx, startPx, fixedPx, pillPx, handlePx, insetPx, namePx) {
  const handleIn = Math.max(0, handlePx - restPx);
  const inside = blockPx - fixedPx - pillPx - handleIn;
  const alone = restPx - 2 * insetPx;
  const beside = alone - handlePx;
  const fits = blockPx + restPx - startPx - 2 * insetPx - handlePx >= NAME_OUT_MIN;
  if (!fits && inside < Math.min(NAME_OUT_MIN, namePx) && nameOutside(inside + handleIn, alone, namePx)) {
    return { nameOut: true, button: false, handleIn: 0, outPx: alone };
  }
  const nameOut = inside < namePx && beside > Math.max(0, inside);
  return { nameOut, button: true, handleIn, outPx: nameOut ? beside : 0 };
}

/**
 * v19.2.0 (Patryk): how far past its own edges a narrow block takes a tap, so a party that
 * left after ten minutes can be opened with a finger. It looks the same. Up to `want` in
 * all, never over a neighbour, half of a gap two narrow blocks share, and never past the
 * grid's ends, where it would widen the scroller.
 *
 * @param {Array<{id:string, from:number, to:number}>} spans  one row's blocks, in px
 * @param {number} gridPx  the row's width
 * @param {number} want    the width a finger needs
 * @returns {Object<string, {left:number, right:number}>}  only the blocks that need it
 */
export function tapPads(spans, gridPx, want) {
  const list = spans.slice().sort((a, b) => a.from - b.from || a.to - b.to);
  const narrow = (s) => s.to - s.from < want;
  const pads = {};
  list.forEach((s, i) => {
    if (!narrow(s)) return;
    const prev = list[i - 1], next = list[i + 1];
    const before = Math.max(0, prev ? (s.from - prev.to) / (narrow(prev) ? 2 : 1) : s.from);
    const after = Math.max(0, next ? (next.from - s.to) / (narrow(next) ? 2 : 1) : gridPx - s.to);
    const need = want - (s.to - s.from);
    const left = Math.min(before, Math.max(need / 2, need - after));
    pads[s.id] = { left, right: Math.min(after, need - left) };
  });
  return pads;
}

/**
 * v19.2.0 (/code-review): how far past its block a seated party's outline may go before it
 * meets the next booking on its table. The outline takes taps, so on a double-booked table
 * it would answer for that one: measured, 52px of it, 42 of them the Assign button.
 *
 * @param {Array<{id:string, from:number, live:number, to:number}>} spans  one row, in px:
 *        `live` is where the block ends, `to` where its booked time does
 * @param {string} id
 * @returns {number}  Infinity when nothing follows it, 0 when something is over its end
 */
export function roomAfter(spans, id) {
  const me = spans.find((s) => s.id === id);
  let room = Infinity;
  spans.forEach((s) => { if (s !== me && s.to > me.live) room = Math.min(room, Math.max(0, s.from - me.live)); });
  return room;
}
