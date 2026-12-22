// src/hooks/useLineBand.js
//
// v18.14.0 (correction 10, Patryk; a hook since correction 16, when the walk-in took
// the line too): what the availability line draws while a refused answer is
// re-checked. `useDeferredCompute` reads null for the length of a check, so the line
// would fold on every change of the time and ease back with the same answer. It keeps
// its band instead (`AvailLine`, whose header says why).
//
//   const line = useLineBand(refused, pending);
//   refused        the scan's refusal; null for "a table fits" and during a check
//   pending        a check is under way
//   line.shown     the band is up: a refusal, or one being re-checked
//   line.checking  it is up for a re-check, so `AvailLine` shows its words
//   line.answer    what to draw: the live refusal or the last one, which holds the
//                  band for a re-check and for its fold once a table is found
//   line.words     the sentence that goes with `answer` (v18.19.0): `words` as the
//                  caller builds it from the live draft, held with the refusal it
//                  described. It was rebuilt from the draft during a check, so the
//                  line read "No table for 12 at 20:45" beside 21:15's times before
//                  20:45 had been asked about (measured on the tablet).
//
// v19.1.0 (commit 19): `early` is a refusal known BEFORE its other times are found
// (the search can take 0.6s on a full evening). With no band up yet it opens the band at
// once, `looking`, with room kept for the times, so nothing grows when they land. Over a
// band that is already up a re-check is drawn as it was: `checking`, until both are in.
//
// `open` says a refusal was still the answer when the check began, so a first check
// opens nothing. Both are set during render, React's own pattern for a value derived
// from the last one, so the band is never a commit behind: it holds from the render
// that starts the check.

import { useState } from "react";

export function useLineBand(refused, pending, words, early = null) {
  const [held, setHeld] = useState(null);
  const [heldWords, setHeldWords] = useState("");
  const [open, setOpen] = useState(false);
  const [first, setFirst] = useState(false); // `held` is an `early` refusal, its times still to come
  if (!pending) {
    if (open !== !!refused) setOpen(!!refused);
    if (refused && held !== refused) setHeld(refused);
    if (refused && heldWords !== words) setHeldWords(words);
    if (first) setFirst(false);
  }
  const looking = pending && !!early && (!open || first);
  if (looking) {
    if (!open) setOpen(true);
    if (!first) setFirst(true);
    if (held !== early) setHeld(early);
    if (heldWords !== words) setHeldWords(words);
  }
  const checking = pending && open && !looking;
  const live = looking ? early : refused;
  return { shown: !!live || checking, checking, looking, answer: live || held, words: live ? words : heldWords };
}
