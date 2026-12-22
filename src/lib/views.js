// src/lib/views.js
// The three views, in the order the switcher shows them, and what a hover says of each.
// v19.1.0: out of ViewSwitcher.jsx, because the full-screen bar's view menu lists the
// same three (ViewMenu.jsx).

import { keyHint } from "./shortcuts";

export const VIEWS = ["timeline", "list", "plan"];
export const VIEW_LABEL = { timeline: "Timeline", list: "List", plan: "Plan" };
export const VIEW_WORD = { timeline: "Timeline: the day as rows of tables", list: "List: the day's bookings as cards", plan: "Plan: the floor at a chosen time" };
export const VIEW_KEY = { timeline: keyHint("viewTimeline"), list: keyHint("viewList"), plan: keyHint("viewPlan") };
