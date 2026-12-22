// src/components/ViewMenu.jsx
// v19.1.0 (Patryk): Timeline, List or Plan without leaving full screen. One round button
// with the current view's mark, because the bar has 70px free on the tablet and the
// header's three words need 220, and the three in a menu under it.

import { IC } from "../lib/constants";
import { VIEWS, VIEW_LABEL, VIEW_WORD, VIEW_KEY } from "../lib/views";
import { ActionMenu } from "./ActionMenu";
import { ListViewIcon, PlanViewIcon, TimelineViewIcon } from "./Icons";

const MARK = { timeline: TimelineViewIcon, list: ListViewIcon, plan: PlanViewIcon };

export function ViewMenu({ view, onView, style }) {
  const Mark = MARK[view];
  return (
    <ActionMenu
      label="View" name={"View, " + VIEW_LABEL[view]}
      description="Show the Timeline, the List or the Plan, still in full screen"
      trigger={<Mark size={IC.chrome} />} triggerStyle={style}
      items={VIEWS.map((v) => ({
        id: v, label: VIEW_LABEL[v], checked: v === view,
        title: "Show the " + VIEW_WORD[v] + VIEW_KEY[v], onPick: () => onView(v)
      }))}
    />
  );
}
