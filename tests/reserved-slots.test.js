// tests/reserved-slots.test.js — v18.14.0 (correction 26, Patryk)
//
// Three controls changed width and shoved what sat beside them, in one frame: Follow
// moved the zoom buttons 17px, an armed template Delete took 60px out of its row's text,
// and the duration Reset moved a form's columns 14 to 16px. Each has a reserved slot
// now, so nothing moves at all. These read the source, which says the slot exists; the
// numbers are measurements in the app's font, so re-measure if the font or a size moves.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

const read = (path) => stripComments(readFileSync(new URL("../src/components/" + path, import.meta.url), "utf8")).join("\n");

describe("a control that changes width keeps its widest", () => {
  it("Follow keeps \"Following\"'s width", () => {
    const zoom = read("TimelineZoomControls.jsx");
    expect(zoom).toMatch(/const FOLLOW_W = 76;/);
    expect(zoom).toMatch(/minHeight: 36, minWidth: FOLLOW_W,/);
  });
  // v18.16.0 (follow-up, Patryk): the zoom reset shows its level, "1.5x" or "2x", and
  // its box keeps the widest one, so a − or + press does not move the + beside it.
  it("the zoom level keeps \"2.5x\"'s width, in even digits", () => {
    const zoom = read("TimelineZoomControls.jsx");
    expect(zoom).toContain('const LEVEL = { display: "inline-block", minWidth: "4ch", textAlign: "center", fontVariantNumeric: "tabular-nums", whiteSpace: "pre" };');
    expect(zoom).toContain("<span style={LEVEL}>{zoomLevel(zoom)}</span>");
    expect(zoom).toMatch(/<Reveal horizontal show=\{zoom !== 1 && !terse\}>\s*\{zoom !== 1 && !terse \? <span style=\{\{ whiteSpace: "pre" \}\}> · Whole day<\/span> : null\}/);
  });
  it("a template's buttons reserve the armed width, and grow leftwards inside it", () => {
    const editor = read("whatsapp/TemplatesEditor.jsx");
    expect(editor).toMatch(/const ARMED_W = 138;/);
    expect(editor).toMatch(/minWidth: large \? ARMED_W_LARGE : ARMED_W, display: "flex", justifyContent: "flex-end", flexShrink: 0/);
  });
  // Correction 36: the column stretched its items, so arming Delete stretched Edit 60px.
  it("Edit keeps its own width while Delete arms, and the two still match at rest", () => {
    const editor = read("whatsapp/TemplatesEditor.jsx");
    expect(editor).toMatch(/flexDirection: "column", alignItems: "flex-end", gap: 4/);
    expect(editor).toContain("const restW = large ? REST_W_LARGE : REST_W;");
    expect(editor.match(/minHeight: 36, minWidth: restW,/g)).toHaveLength(2);
    expect(Number((editor.match(/const REST_W = (\d+);/) || [])[1])).toBeGreaterThanOrEqual(79);
  });
});

describe("the duration Reset", () => {
  const reset = read("DurationReset.jsx");
  it("ends its own row, at the steppers' height, so nothing in the row moves", () => {
    expect(reset).toContain('style={{ marginLeft: "auto" }}');
    expect(reset).toContain("minHeight: H.control");
  });
  it("comes and goes on both halves of the fade", () => {
    expect(reset).toMatch(/inClass="mgt-appear" outClass="mgt-ghost-out"/);
  });
  it("is the same control on both forms, in a row as wide as the form", () => {
    expect(read("BookingFormModal.jsx")).toContain('<Fld label="Duration" style={{gridColumn:"1 / -1"}}>');
    expect(read("WalkinForm.jsx")).toMatch(/<div style=\{\{ display: "flex", flexDirection: "column", gap: 12 \}\}>\s*<Fld label="Duration">/);
    for (const form of ["BookingFormModal.jsx", "WalkinForm.jsx"]) expect(read(form), form).toContain("<DurationReset show={!!");
    // A row that cannot wrap widened the whole form on a 360px phone.
    expect(read("BookingFormModal.jsx")).toContain('<Fld label="Duration" style={{gridColumn:"1 / -1"}}><div style={{display:"flex",flexWrap:"wrap",');
    expect(read("WalkinForm.jsx")).toMatch(/<Fld label="Duration">\s*<div style=\{\{ display: "flex", flexWrap: "wrap",/);
  });
});

// Correction 27: nothing can reserve a count that is usually absent, so it eases.
// v18.16.0 (follow-up): the tabs are rows of the WHATSAPP mark's menu now, and
// the unread count rides on the mark, which keeps the tab's rule.
describe("the inbox's unread count, on the WhatsApp mark", () => {
  it("opens sideways with its gap inside it", () => {
    const inbox = read("whatsapp/InboxPanel.jsx");
    expect(inbox).toMatch(/<Reveal horizontal show=\{unreadCount > 0\}>/);
    expect(inbox).toMatch(/const MARK_COUNT = \{ marginLeft: 6, fontSize: T\.micro/);
  });
});
