// src/components/LargerText.jsx
//
// v19.3.0 (#10, Patryk): a surface that Larger text reaches. The class raises the type scale
// for everything drawn inside (`.mgt-larger`, index.css), and only while the switch is on.
// `display: contents`, so no layout sees the box: what is inside stays the flex item, the
// sticky layer or the grid cell it was. An `Overlay` and a `PopupShell` wrap themselves.
// What measures text in JS asks `useLargeText` beside it (lib/large-text.js).

const NO_BOX = { display: "contents" };
export function LargerText({ children }) {
  return <div className="mgt-larger" style={NO_BOX}>{children}</div>;
}
