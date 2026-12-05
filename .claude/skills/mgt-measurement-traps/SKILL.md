---
name: mgt-measurement-traps
description: >-
  Traps where the TOOL, not the MGT Bookings app, produced the reading. Load BEFORE measuring or verifying anything in this repo through the Browser pane, CDP or browser automation — synthetic clicks, drags and press-and-hold; :active, focus or ARIA state; accessible names read from an automation tree; getBoundingClientRect geometry; element refs captured before a list re-sorts; focus or effect timing in a DEV (StrictMode) build; perf timings — and before treating eslint or test output as a verdict.
---

# Measurement traps — MGT Bookings

Moved here from the root `CLAUDE.md`'s Gotchas table on 2026-09-17 (`/doctor`). Each row
is a reading that looked like data about the app and was really data about the
tooling. `mgt-workflow`'s rule applies — never assert what you have not measured —
and so does its corollary: check the instrument before believing the measurement.


**This is the index.** Each row gives a trap and the first sentence of its full row, which
is not always the whole rule. The full row, with
what was measured, in which version and what to do instead, is in `reference.md` beside this
file, word for word as it stood here: read the row for the trap you are facing
(`grep -n` its words in `reference.md`) before you measure, not the whole file.

**A new trap goes in two places**: its full row at the end of `reference.md`, and one
sentence for it at the end of the table below. Never a full row here, or this file grows
back into the one every load paid for.

| Issue | First sentence (full row: `reference.md`) |
|---|---|
| Synthetic input does NOT set the UA `:active` state | Not `element.dispatchEvent`, not CDP `Input.dispatchTouchEvent` / `dispatchMouseEvent`, not `adb shell input`. |
| A perf fix aimed at a component that measures as noise | v17.15.1 planned to memoise `notifSections` on v17.15.0's measured 2.886 ms of forced layout — but v17.15.0's own early-return had already removed that, and re-measuring gave **10.9 ms/keystroke with the strip vs 10.4 ms without, and ZERO DOM mutations from it either way**. |
| An accessible NAME read out of a browser-automation tree | The tree an automation tool prints is **its own summary**, not the browser's computed name, and where the two disagree the tool is usually the wrong one. |
| eslint's last line is not its verdict | `eslint` prints **two** trailing lines, and the wrong one reads like a clean bill: `0 errors and 1 warning potentially fixable with the --fix option` is about what `--fix` could REPAIR, while `N problems (E errors, W warnings)` is the count CI gates on. |
| Focus / effect-cleanup behaviour measured in a DEV build | `main.jsx` renders inside `<React.StrictMode>`, which is dev-only and double-invokes every effect as setup → cleanup → setup. |
| A drag reproduced with browser automation | Cannot exercise anything that spans FRAMES. |
| A control measured against a WRAPPED one | The number comes back exact and answers a question nobody asked. |
| A browser-automation `ref` captured before the page re-sorts | Is a row NUMBER, not a row. |
| A `getBoundingClientRect()` taken while a CSS animation is throttled | A hidden or occluded tab throttles rAF to zero, and **a CSS animation is throttled with it** — so a modal's `mgt-card-in` freezes part-way and every rect measured inside it comes back multiplied by whatever `scale()` it stopped at. |
| A programmatic `scrollLeft` / `scrollTop` write, read back through a `scroll` handler | **The `scroll` EVENT does not arrive** in the Browser pane: it is dispatched in the rendering steps, which a hidden or occluded pane throttles like rAF — so a script that sets `el.scrollLeft = 100` and then asks the app what it recorded measures an event that never fired. |
| A hook or effect ADDED by an edit, checked in the hot-reloaded page | The new code can be half there. |
| A value a ResizeObserver maintains, read in a hidden Browser pane | **A notification waits for a frame, and a hidden pane runs none.** |
| An observer armed from your OWN event listener | **It sees only what happens after your listener runs, and the app's listener may already have run.** |
| A modal that will not close in a hidden Browser pane | **Its exit waits for a frame, and a hidden pane runs none.** |
| A fold or a fade measured in a hidden Browser pane | **Since v18.3.2 the app skips it there by design**, so a reading of "no fold at all" is the app doing its job. |
| A lint count that went DOWN | **It can be the React Compiler giving up on a component, not the code getting better.** |
| A CSS transition measured right after a reload in a hidden pane | **Check that the pane is drawing before you arm the measurement.** |
| A state that must survive a switch BETWEEN WhatsApp threads, measured with the inbox at phone width | **Below the inbox's two-pane breakpoint, Back UNMOUNTS the thread**, so a draft, a caption or an attached file is lost for that reason alone, and a reading taken there says nothing about how the composer keeps them. |
| A clock shifted in the page to reach a time of day (`window.Date` replaced, say +8h to get past closing) | **The app reads the jump as a device waking from sleep, and from then on every bookings write is HELD.** |
| A hold-opened popup, read after a CDP touch's lift on the tablet | **Sample it DURING the hold.** |
| A browser rule measured on a plain test page, then applied to the app | **The page has none of the app's own inline styles.** |
| A booking removed through `saveBookings` with writes answered in the rig (`ack_writes`) | **It comes back within 200ms**, so what you measured is a remount, not a block that left. |
| A position read on the edge you pinned | **It cannot move, so it cannot show the thing you are testing.** |
| A `focus()` or `blur()` called from a script in the Browser pane | **Does nothing when the page's document does not hold focus**, which is the pane's usual state (`document.hasFocus()` false): no focus or blur event fires, so a field that commits on blur keeps its draft and a test reads "the commit is broken". |
| An outage simulated with `goOffline(db)` from the console | **The app ends it by itself.** |
| A touch rule checked in desktop Chromium, or with fingers held perfectly still | **Neither is a thumb.** |
| A sleep, wake or idle test with the dev server running | **An edit under `src/` reloads the sleeping page**, and Vite can send the same change again for up to a minute. |
| What a waking tablet SHOWS, read from the page | **The page cannot see what is on screen before its own first frame.** |
| A content security policy tested in the Browser pane | **The pane does not enforce one.** |
| A preconnect (or any resource hint) timed under automation | **The browser may not issue it at all.** |
