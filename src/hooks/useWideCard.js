// src/hooks/useWideCard.js
// `useWideCard` — is there room to show every table at once in a wide window? The table
// picker and the walk-in ask it (v19.3.0, #5). The rule is lib/compact-shell.js'.
//
// The height is read ONCE, as the window opens: Android's keyboard shrinks the page, and a
// live height would rearrange the walk-in under the field being typed in. The width is
// live, because a phone can be turned with the window open.

import { useState } from "react";
import { useWinW } from "./useWinW";
import { pageH } from "../lib/page-size";
import { COMPACT_HEIGHT, isWideCard } from "../lib/compact-shell";

export function useWideCard() {
  const [short] = useState(() => pageH(window) < COMPACT_HEIGHT);
  return isWideCard(useWinW(), short);
}
