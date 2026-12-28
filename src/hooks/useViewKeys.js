// src/hooks/useViewKeys.js
// v19.3.2: a view's half of the keys only it can carry out (lib/view-keys.js).
// Registered again after every commit, so a key always meets the view as it is drawn.

import { useEffect } from "react";
import { registerView } from "../lib/view-keys";

export function useViewKeys(name, api) {
  useEffect(function () { return registerView(name, api); });
}
