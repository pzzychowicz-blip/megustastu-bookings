// src/components/BlockLabel.jsx
//
// The line of a Timeline block: the start time, the name, the party's size, the status
// mark and the flags, on one line or two. `face` is `blockFace`'s answer (lib/block-face.js),
// so nothing is decided here; the button's place is TimelineBlock's. (v19.3.0, #17)

import { R, M, FW, IC } from "../lib/constants";
import { HOUR_PILL } from "../lib/timeline-look";
import { RAIL_KEYS } from "./blockFlags";
import { Reveal, SizeRing } from "./atoms";
import { ClashIcon, StatusIcon } from "./Icons";

// v17.11.0: the word for each status, for the status mark's accessible name and
// hover title. It is the LIST CARD's vocabulary, not a new one — the badge there
// has always said "Seated" / "Confirmed", and the whole point of putting a mark
// on the block is that the two views stop describing one attribute two ways.
// `cancelled` is here for completeness; the timeline filters those out.
const STATUS_LABEL = {
  pending: "Pending — awaiting confirmation",
  confirmed: "Confirmed",
  seated: "Seated",
  completed: "Completed",
  cancelled: "Cancelled",
};

// v17.9.0: one wrapper for every marker on the block's right-hand flag rail.
// Module scope, per the inline-sub-component rule — a component declared inside
// TimelineBlock's body would be a new TYPE on every render and remount all four
// flags each time. `title` carries what the glyph cannot: the deposit's amount,
// the no-show count, which booking an overstay is blocking.
//
// /code-review fix: `role="img"` + `aria-label`, not `title` alone. These four
// flags used to be TEXT inside the label string ("[L]", the currency symbol,
// "!!"), so a screen reader read them out as part of the block. As bare SVGs
// they are `aria-hidden` (every icon in Icons.jsx is, correctly — an icon beside
// its own label must not be announced twice), and a plain `<span title>` with no
// role gets no reliable accessible name, so the information simply left the
// accessibility tree. These are the block's EXCEPTION states — locked against
// the optimizer, money taken, someone sitting in a table the next booking needs
// — i.e. exactly what this whole change argued was too important to let the
// ellipsis eat. Losing them to a screen reader instead is the same loss by
// another route. The label text already existed; only the attribute was missing.
function BlockFlag({ title, children }) {
  return (
    <span role="img" aria-label={title} title={title} style={{
      flexShrink: 0, marginLeft: 4, display: "flex", alignItems: "center",
      position: "relative"
    }}>{children}</span>
  );
}

// v17.9.0 (second pass): the label carries the NAME and nothing else.
//
// It used to accumulate four flags — " [L]" locked, " [!]" repeat no-show,
// " €" deposit, " !!" overstaying — and the v17.9.0 first pass defended them
// as "ASCII, not glyphs, and deliberately part of the truncating label
// string" while moving ★ out for the opposite reason. Both halves of that
// defence were wrong in the same way the emoji argument had been:
//
//   • Truncating with the name was never correct FOR THESE. They are the
//     exception state — locked means the optimizer must not move this party,
//     !! means someone is sitting in a table the next booking needs — and the
//     ellipsis ate them first, so the flags vanished on exactly the crowded
//     day when they matter. That is the argument that moved ★ out; it applies
//     here with more force, because a preferred table is a preference and an
//     overstay is a problem.
//   • "It is ASCII" is not a reason to look different from every other mark
//     on the same 36px surface. `[L]` in brackets beside a drawn star and a
//     drawn hourglass is the "not one medium" complaint in a plainer costume.
//
// The deposit marker was the worst of the four: it printed the CURRENCY
// SYMBOL from settings/general, so the flag for "money has been taken" was a
// different shape per restaurant setting. It is a banknote now (v17.9.1 —
// v17.9.0's coin read as a target at 11px), and the amount — which the symbol
// never showed anyway — is in the hover title.
// …and then the label stopped being a string at all: `name + " (size)"` is
// now a name span and a size ring, so nothing is concatenated here.
export function BlockLabel({ b, live, face, says, showChip, freeMin, clash, tags, sz, leaving, onOpen }) {
  const { twoLine, showRing, railFlags, nameOut, slotPx } = face;
  // v16.0.0: at-a-glance start-time chip. Compact translucent pill before the
  // name. The show/hide decision (`showChip`) is made ONCE at the TimelineView
  // level for the WHOLE day — all blocks show chips or none do (a mixed grid
  // read messy in live QA). marginLeft clears the v15.8.2 dog-ear corner so a
  // noted booking's fold never overlaps. v18.14.0 (D1): a day without this chip
  // wears the time on line 2 instead, so a block always shows it.
  // v16.1.1: wrapped in a HORIZONTAL Reveal (eases occupied width 0↔full) rather
  // than Presence (transform slide). Presence only translated the chip, so the
  // flexbox reserved/released the chip's width in one frame and the sibling name
  // span SNAPPED. With the width easing, the flex:1 name slides in lockstep.
  const timeChip = (
    <Reveal show={showChip} horizontal speed="shift" style={{ pointerEvents: "none" }}>
      {/* v17.8.0 correction (Patryk): the chip now matches the HOUR PILLS on the
          ruler above the grid — same --tl-hour-pill fill, same white text, same
          radius. It used to be a translucent white wash, which meant its
          appearance was a function of whatever block it happened to sit on: pale
          on amber, bright on green, and legible on neither at 10px. A time is a
          time wherever it appears, so it should look identical to the ruler that
          labels the same axis. This is also what lets the amber blocks keep
          white ink at 1.8:1 without the START TIME becoming unreadable — the
          chip carries its own opaque background and is not affected.
          v17.8.0 held this at `opacity: 0.8`, because at full strength an opaque
          slate pill on every block out-shouted the guest NAME beside it — the
          thing you actually read a block for. The goal was right; the mechanism
          was not, and v17.9.0 measured why.

          Opacity conflates QUIET with FAINT. Composited over each block fill it
          put the chip at 3.72–4.62:1 in every status and both themes — below AA
          in all ten cases, on the one piece of INFORMATION a block carries and
          the exact element the amber exemption in constants.js leans on. At full
          strength the same chip is 5.15–6.10:1, comfortably AA, with no token
          touched.

          And the diagnosis underneath: the chip was not too loud in absolute
          terms. It out-shouted the name because the NAME sits at 1.86–2.97:1 on
          the amber fills (the recorded exemption). Dimming the one legible
          element to match the illegible ones is levelling down.

          So the hierarchy is set by WEIGHT instead, which is what separates the
          two ideas: the chip drops to FW.medium against the name's FW.bold, so
          it recedes without going faint. Type weight is the app's own answer to
          this — it is the whole argument behind the v17.8.0 `T`/`FW` scale, that
          weight carries emphasis so size (or here, opacity) does not have to. */}
      <span style={{
        ...HOUR_PILL,
        fontSize: sz.time, flexShrink: 0, marginLeft: 6, lineHeight: sz.timeLine + "px", fontWeight: FW.medium,
        pointerEvents: "none", position: "relative"
      }}>{b.time}</span>
    </Reveal>
  );

  // The rail's marks, drawn once and placed by the line count: at the end of the
  // line on a one-line block, after the ring on line 2 on a two-line one.
  const marks = (
    <>
        {/* v17.9.0: the flag rail — the four markers that used to be appended to
            the label string, plus the ★ that was floating on the left. Order is
            Patryk's: deposit, preferred, then the exception flags, then the
            Assign handle. All flexShrink:0 — the name truncates, these survive.
            v17.9.1: …up to the point where they stop fitting, at which they are
            dropped rather than clipped on top of each other. See `visibleRail`. */}
        {/* v17.11.0: the STATUS mark leads the rail — on every block, never
            dropped, and the one marker here that is not conditional.

            A block's status was `BLOCK_BG[b.status]` and nothing else: no text,
            no mark, a WCAG 1.4.1 failure that three of the review's seven passes
            found independently. The legend at the bottom of the view is a lookup,
            not an in-context indicator, and it does nothing at all for a screen
            reader. `StatusIcon` shipped in v17.10.0 for exactly this and went
            onto buttons only.

            It leads because it is not a flag: the flags say what is unusual about
            a booking, and this says what the booking IS. It is also the only part
            of the rail that answers the question the three views used to answer
            three different ways — List names the status in a badge, Plan uses
            occupancy fills, and Timeline said it in colour alone.

            Fixed cost, like the clash marker, for the same reason: a seated block
            is drawn at its LIVE duration, so it starts a few pixels wide and
            grows, and a droppable status mark would be missing from every block
            for the first stretch of every visit — i.e. exactly while the party is
            being seated. `role="img"` + `aria-label` come from BlockFlag, so the
            status finally reaches the accessibility tree too. */}
        <BlockFlag title={STATUS_LABEL[live.status] || live.status}>
          <StatusIcon status={live.status} size={IC.control} />
        </BlockFlag>
        {/* v18.14.0 (correction 23, Patryk): a slot per flag, in rail order, so one
            that arrives or leaves opens sideways and the name slides with it.
            Mapped from `railFlags` they snapped, on a save and on a zoom, while the
            chip beside them eased. Everything that folds in a block takes the speed
            its width changes at (v19.2.0: they took --t-reveal's 520ms, so a seated
            block had closed 135ms before what was folding inside it). A flag gone from the list leaves on the copy
            its Reveal kept. */}
        {RAIL_KEYS.map((k) => {
          const f = railFlags.find((x) => x.k === k);
          return (
            <Reveal key={k} horizontal speed="shift" show={!!f} style={{ flexShrink: 0 }}>
              {f ? <BlockFlag title={f.title}>{f.icon}</BlockFlag> : null}
            </Reveal>
          );
        })}
        {/* The double-booked marker sits LAST among the markers, nearest the
            handle. v17.9.0's rail order is facts first, exception states last
            (deposit, preferred, then locked / repeat-no-show / overstaying), and
            a clash is the most severe exception of all — so it takes the end of
            that run rather than jumping the queue to the front. Outside
            `railFlags` because it is never dropped; the title names the other
            party, which is the question anyone who sees this marker asks next and
            the one thing the stripe cannot say. */}
        <Reveal horizontal speed="shift" show={!!clash} style={{ flexShrink: 0 }}>
          {clash ? (
            <BlockFlag title={"Double-booked with " + clash.names.join(", ")
              + (clash.tables.length ? " on " + (clash.tables.length === 1 ? "table " : "tables ") + clash.tables.join(", ") : "")}>
              <ClashIcon size={IC.control} />
            </BlockFlag>
          ) : null}
        </Reveal>
    </>
  );

  // ── v17.9.0 (Patryk): WHO on the left, WHAT ABOUT THEM on the right ────
  // The block used to interleave the two: a ★ between the time and the
  // name, the party size in brackets inside the name string, and the rest
  // of the flags appended after it. So the one line you scan a grid of
  // blocks for — the name — began at a position that depended on whether
  // this particular party had preferred tables, and ended wherever its
  // flags happened to stop.
  //
  // Now the left is identity and never varies (time · name · size) and
  // everything else is a fixed-width rail on the right. The name is the
  // only element that shrinks, which is the correct thing to lose.
  // v17.12.0 (/code-review): `role="button"` lives HERE, on everything
  // except the assign handle — not on the block itself.
  // ARIA makes a button's children PRESENTATIONAL, and this block CONTAINS
  // a control: the manual-assign handle (TimelineBlock.jsx). Putting the role on the
  // outer element hid that control from assistive technology, which is the
  // precise rule this same version wrote into CLAUDE.md after refusing to
  // make the List card a button for the identical reason. The first pass
  // justified it with "its flags are decorative spans, not buttons" — true
  // of the flags, false of the handle four elements further down.
  // Splitting it costs nothing in layout: this wrapper takes the same
  // `1 1 0%` the name group used to take against the handle, and the name
  // group keeps that basis inside it, so the grow/shrink distribution is
  // arithmetically what it was. The absolutely-positioned children (the
  // status colour, the note dog-ear) stay OUTSIDE it — they are painted
  // against the block's own box and have nothing to do with its name.
  // Enter and Space go through `onOpen` (the block's click), so they inherit its
  // `didLong` guard and cannot fire the edit form on the tail of a
  // press-and-hold.
  return (
    <div
      role={leaving ? undefined : "button"}
      tabIndex={leaving ? -1 : 0}
      aria-label={leaving ? undefined : says}
      /* v18.18.0 (Part 2 batch 3): the hover description. This wrapper is
         most of the block, so its title is what a resting mouse finds, and
         the innermost title wins: it carries the tags the outer `title`
         shows, or they would be seen only over the rail's edges. */
      title={leaving ? undefined : "Open " + (b.name || "(no name)") + "'s booking to edit it; right-click for its status, drag to move it" + (tags ? " · " + tags : "")}
      onKeyDown={leaving ? undefined : (e) => {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault();
        onOpen();
      }}
      style={{ flex: "1 1 0%", minWidth: 0, height: "100%", display: "flex", alignItems: "center" }}
    >
    {timeChip}
    {/* Name + size as ONE `flex: 1` group, and the `1 1 0%` basis is
        load-bearing rather than shorthand convenience. With a `0 1 auto`
        basis the group's content counts toward the line's base size, which
        tips a narrow block into flexbox's SHRINK phase — and shrink is
        distributed across every item with a non-zero basis, so the start-time
        chip gets squeezed too. It rendered "19:0" on a 144px block. A zero
        basis keeps the line in the GROW phase: the group takes whatever is
        left over, the name ellipsises inside it, and nothing else is touched.
        (This is exactly what the old `flex: 1` name span did; the regression
        came from splitting it in two without carrying the basis over.)

        The group also pushes the flag rail right on its own, so there is no
        spacer element and no marginLeft:auto that would have to be moved onto
        whichever conditional flag happens to render first. */}
    <div style={{
      flex: "1 1 0%", minWidth: 0, paddingLeft: nameOut ? 0 : 6, overflowX: "clip",
      display: "flex", flexDirection: "column", position: "relative",
      opacity: nameOut ? 0 : 1, transition: "opacity " + M.move
    }}>
      <span style={{ display: "flex", alignItems: "center", minWidth: 0 }}>
        <span style={{
          minWidth: 0, fontSize: sz.name, fontWeight: FW.bold,
          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis"
        }}>{b.name}</span>
        {/* The party size. It was "(6)" inside the name string, which put a pair
            of parentheses in the middle of the block's one bold text run and
            made the size the first thing the ellipsis took after the name. A
            ring is the same fact at a glance and it is flexShrink:0, so it
            survives. Transparent fill: it is a count, not a status, and a
            filled pill here would compete with the time chip. */}
        {/* The negative margin is what keeps this row the height of the name. The
            ring is 18 tall to the name's 13, and this Reveal is on the row while
            line 2 eases, so without it line 2 steps 2.5px as the Reveal goes.
            `overflowX: clip` above is for the same reason: `hidden` would cut the
            ring's top and bottom off, where `clip` leaves the other axis alone. */}
        <Reveal horizontal speed="shift" show={showRing && !twoLine} style={{ flexShrink: 0, marginBlock: -2.5 /* @canvas */ }}>
          <SizeRing n={b.size} style={{ marginLeft: 6, ...sz.ringStyle }} />
        </Reveal>
      </span>
      {/* v18.14.0 (D1): line 2. A day whose blocks cannot all fit the chip used
          to drop the time from every block, and ring and flags then cut the
          names shorter still. Now that day is two-line: the name alone above,
          and the time, ring, status and flags under it, the time at the name's
          own left edge. A change of zoom eases: this line opens as the one-line
          rail and chip close, and the name rises with it because the group is
          centred in the block. */}
      <Reveal speed="shift" show={twoLine}>
        <span style={{
          display: "flex", alignItems: "center",
          height: sz.ring, marginBottom: 2
        }}>
          <span style={{
            ...HOUR_PILL,
            fontSize: sz.time, flexShrink: 0, lineHeight: sz.timeLine + "px", fontWeight: FW.medium,
            pointerEvents: "none"
          }}>{b.time}</span>
          <Reveal horizontal speed="shift" show={showRing} style={{ flexShrink: 0 }}>
            <SizeRing n={b.size} style={{ marginLeft: 4, ...sz.ringStyle }} />
          </Reveal>
          {marks}
        </span>
      </Reveal>
    </div>
    <Reveal horizontal speed="shift" show={!twoLine} style={{ flexShrink: 0 }}>{marks}</Reveal>
    {/* v16.3.0: table-turn countdown pill — a seated block within ~15 min of
        its scheduled end shows "~Nm" (translucent, like the start-time chip).
        Flex item before the assign handle (no absolute overlap of the name); the
        seated block is near full width this late, so there's room. */}
    <Reveal horizontal speed="shift" show={freeMin != null} style={{ flexShrink: 0 }}>
      {freeMin != null ? (
        <span style={{
          flexShrink: 0, marginRight: 2, padding: "2px 4px", borderRadius: R.pill,
          fontSize: sz.time, fontWeight: FW.bold, lineHeight: sz.timeLine + "px", fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap", position: "relative",
          background: "var(--blk-wash)",
          pointerEvents: "none"
        }}>{"~" + freeMin + "m"}</span>
      ) : null}
    </Reveal>
    {/* The room the Assign button takes of the block. TimelineBlock draws it over this. */}
    <div style={{
      flexShrink: 0, width: slotPx,
      transition: "width " + M.shift
    }} />
    </div>
  );
}
