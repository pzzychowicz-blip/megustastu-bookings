// ── toast-box — where a toast on the top layer is drawn (v18.4.5) ────────────
// The refusal toast is drawn in a `position: fixed` layer above every modal
// (components/RefusalToast.jsx), because inside the main view's own layer it sat
// under the dialog it was raised from. A fixed layer has no anchor of its own, so
// it borrows one: the box of StatusToasts' layer, read at the moment the refusal
// is raised. With no modal open the pill therefore lands exactly where it always
// did, in the gap of the timeline toolbar, and (v19.0.0) where that layer stands
// while the view is scrolled.
//
// Pure: a rect in, a box out, so the three ways the anchor can be unusable are
// decided here and reachable by a test rather than in an event handler.
//  • no rect (the layer is not mounted) → the whole viewport's width, top 0
//  • a top above the viewport → 0, so the toast is on screen
//  • a rect with no width (a hidden pane mid-layout) → the viewport's width
export function toastBox(rect, viewportWidth) {
  const vw = viewportWidth > 0 ? viewportWidth : 0;
  if (!rect || !(rect.width > 0)) return { top: 0, left: 0, width: vw };
  return {
    top: Math.max(0, Math.round(rect.top)),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
  };
}

// v19.0.0 follow-up — where the pill stands in that layer: at its box, at the top.
// Raised over a phone's sheet (`low`), at the bottom of the screen instead, above
// the `room` the sheet keeps pinned there (lib/sheet-room.js): the box is the
// view's, under the sheet, and the pill lay over the form's own fields.
//
// v19.1.0: never at the screen's top edge. An iPhone colours the strip round the
// camera from the fixed box it finds there. This layer waited at 0, as wide as the
// screen and with no colour of its own, so iOS found it in place of `.mgt-edge`, kept
// the last colour it had, and a change of theme left the strip in the old one until
// the app was restarted (measured, iOS 27.3).
export const EDGE_CLEAR = 12;
export function toastPlace(box, room) {
  if (box.low) return { left: 0, right: 0, bottom: room, alignItems: "flex-end", padding: "0 12px 8px" };
  return { top: Math.max(EDGE_CLEAR, box.top), left: box.left, width: box.width || "100%", alignItems: "flex-start", padding: "6px 12px 0" };
}
