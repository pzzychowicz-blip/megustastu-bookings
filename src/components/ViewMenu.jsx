// src/components/ViewMenu.jsx
// v19.1.0 (Patryk): Timeline, List or Plan without leaving full screen. One round button
// with the current view's mark, because the bar has 70px free on the tablet and the
// header's three words need 220, and the three in a menu under it.
//
// With a split it is the header's switcher and its tools: both views are ticked, a pick
// goes to the focused pane (App's pickView), and swap, turn and close stand under a line.

import { IC } from "../lib/constants";
import { VIEWS, VIEW_LABEL, VIEW_WORD, VIEW_KEY } from "../lib/views";
import { SPLIT_NARROW_TEXT } from "../hooks/useShellPrefs";
import { ActionMenu } from "./ActionMenu";
import { CloseIcon, ListViewIcon, PlanViewIcon, SplitSideIcon, SplitStackIcon, SwapIcon, TimelineViewIcon } from "./Icons";

const MARK = { timeline: TimelineViewIcon, list: ListViewIcon, plan: PlanViewIcon };

export function ViewMenu({ view, onView, split, onSwapSides, onToggleDir, canTurn, onExitSplit, style }) {
  const Mark = MARK[view];
  const side = !!split && split.dir === "v";
  const items = VIEWS.map((v) => ({
    id: v, label: VIEW_LABEL[v], checked: split ? split.a === v || split.b === v : v === view, many: !!split,
    title: "Show the " + VIEW_WORD[v] + VIEW_KEY[v], onPick: () => onView(v)
  }));
  if (split) items.push(
    { id: "swap", label: "Swap sides", icon: SwapIcon, rule: true, title: "Swap the two views", onPick: onSwapSides },
    {
      id: "turn", label: side ? "Top and bottom" : "Side by side", icon: side ? SplitStackIcon : SplitSideIcon,
      refused: !canTurn, title: canTurn ? (side ? "Switch to top and bottom" : "Switch to side by side") : SPLIT_NARROW_TEXT,
      onPick: onToggleDir
    },
    { id: "close", label: "Close split", icon: CloseIcon, title: "Leave split view, still in full screen", onPick: onExitSplit }
  );
  return (
    <ActionMenu
      label="View" name={"View, " + (split ? VIEW_LABEL[split.a] + " and " + VIEW_LABEL[split.b] : VIEW_LABEL[view])}
      description={split ? "Change the two views, still in full screen" : "Show the Timeline, the List or the Plan, still in full screen"}
      trigger={<Mark size={IC.chrome} />} triggerStyle={style}
      items={items}
    />
  );
}
