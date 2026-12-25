// src/lib/large-text.js
//
// v19.3.0 (#10, Patryk): Larger text beyond the Timeline. The sizes are CSS variables (`T`,
// constants.js; `.mgt-larger`, index.css), so a surface it reaches is wrapped in
// `LargerText` (components/) and needs nothing here. This is for what a variable cannot
// reach: a width that was measured in a font.

import { createContext, useContext } from "react";
import { T, T_PX, T_PX_LARGE } from "./constants";

// Is Larger text on? App provides it. Asked only by what is drawn on a surface it reaches: a
// width taken at the large sizes under text drawn at the small ones is a gap nobody ordered.
export const LargeText = createContext(false);
export function useLargeText() { return useContext(LargeText); }

// The size a step of `T` is drawn at, in px, for a canvas (`textWidth`, atoms.jsx).
const STEP_OF = Object.fromEntries(Object.keys(T).map(function (k) { return [T[k], k]; }));
export function stepPx(step, large) { return (large ? T_PX_LARGE : T_PX)[STEP_OF[step]]; }
