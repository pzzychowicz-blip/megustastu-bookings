// v19.1.0 (Patryk): a WINDOW keeps its title in view and hangs from a fixed top;
// a small question stays centred over what it asks about. `Overlay`'s `header` is
// both halves, so which surfaces pass one IS the list, and it is held here.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const code = (f) => stripComments(readFileSync(join(SRC, f), "utf8")).join("\n");
const files = readdirSync(SRC, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".jsx") && f !== join("components", "atoms.jsx"));

// Each `<Overlay …>` opening tag, read with balanced braces.
function overlayTags(src) {
  const out = [];
  for (let i = src.indexOf("<Overlay"); i !== -1; i = src.indexOf("<Overlay", i + 1)) {
    let depth = 0;
    let j = i;
    for (; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}") depth--;
      else if (src[j] === ">" && depth === 0) break;
    }
    out.push(src.slice(i, j + 1));
  }
  return out;
}
const rows = files.flatMap((f) => overlayTags(code(f)).map((tag) => ({ f: f.split(/[\\/]/).pop(), tag })));
const headed = rows.filter((r) => /\bheader=\{/.test(r.tag));

describe("v19.1.0 — which surfaces are windows", () => {
  it("Booking history opens centred, with no header (Patryk)", () => {
    const own = rows.filter((r) => r.f === "HistoryPopup.jsx");
    expect(own).toHaveLength(1);
    expect(own[0].tag).not.toMatch(/\b(header|footer)=/);
  });

  it("the block table window opens centred, in both its views (Patryk)", () => {
    const own = rows.filter((r) => r.f === "BlockModal.jsx");
    expect(own).toHaveLength(2);
    for (const r of own) expect(r.tag).not.toMatch(/\bheader=/);
  });

  it("every window pins its title, and nothing else does", () => {
    const names = [...new Set(headed.map((r) => r.f))].sort();
    expect(names).toEqual([
      "ActivityLogModal.jsx", "AdminSettings.jsx", "App.jsx", "BookingFormModal.jsx",
      "ManualModal.jsx", "PrefPickerModal.jsx", "PrintModal.jsx", "ReminderEditor.jsx",
      "SearchPanel.jsx", "SpecialDayModal.jsx", "TemplatesEditor.jsx", "VoucherRedeemModal.jsx",
      "WaSimulator.jsx", "WaitlistPanel.jsx", "WalkinForm.jsx", "WeekView.jsx",
    ]);
    // App's one window is Settings; its confirms stay centred.
    expect(headed.filter((r) => r.f === "App.jsx")).toHaveLength(1);
  });

  it("a header needs a footer: Overlay's footless branches draw none", () => {
    expect(headed.filter((r) => !/\bfooter=\{/.test(r.tag)).map((r) => r.f)).toEqual([]);
    const atoms = code(join("components", "atoms.jsx"));
    expect((atoms.match(/\{headEl\(/g) || []).length, "the phone's sheet and the card").toBe(2);
  });

  it("the old anchor is gone, so there is one way to hang a card", () => {
    expect(rows.filter((r) => /\banchor=/.test(r.tag))).toEqual([]);
  });

  it("Assign's Selected line is pinned with its title", () => {
    const m = code(join("components", "ManualModal.jsx"));
    const head = m.slice(m.indexOf("const headerEl = ("), m.indexOf("<Overlay "));
    expect(head).toMatch(/<ModalTitle /);
    expect(head).toMatch(/"Selected: "/);
    expect(head).toMatch(/role="status"/);
  });
});
