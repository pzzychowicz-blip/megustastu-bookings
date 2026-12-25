// src/hooks/useWideCard.js
// `useWideCard` — is there room to show every table at once in a wide window? The table
// picker and the walk-in ask it (v19.3.0, #5). The rule is lib/compact-shell.js'.
//
// The height is read as the window opens and again when the WIDTH changes, never by itself:
// Android's keyboard shrinks the page, and a live height would rearrange the walk-in under
// the field being typed in. A keyboard leaves the width alone and a turn does not, so a
// tablet turned on its side with the window open shows its tables as if opened there.

import { useState } from "react";
import { useWinW } from "./useWinW";
import { pageH } from "../lib/page-size";
import { COMPACT_HEIGHT, isWideCard } from "../lib/compact-shell";

const sizeAt = (winW) => ({ winW, short: pageH(window) < COMPACT_HEIGHT });

export function useWideCard() {
  const winW = useWinW();
  const [at, setAt] = useState(() => sizeAt(winW));
  if (at.winW !== winW) setAt(sizeAt(winW));
  return isWideCard(winW, at.short);
}
