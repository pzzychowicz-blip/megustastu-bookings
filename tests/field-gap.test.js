// tests/field-gap.test.js — v19.1.0 (/code-review): two fields, one above the other, keep
// room between them. In the booking form's Notes card and in Settings → Vouchers they had
// none, so "Occasion" stood on the edge of the chips above it, while every other card
// keeps 12px. Read off the JSX tree: a box that holds two fields has a `gap`, or the first
// has a margin under it or the second one over it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";
import { stripComments } from "../scripts/strip-comments.mjs";

const FIELDS = ["Fld", "VoucherPicker"];
const files = readdirSync("src/components", { recursive: true }).map(String).filter((f) => f.endsWith(".jsx"));

const nameOf = (el) => (el.type === "JSXElement" && el.openingElement.name.name) || "";
// What a JSX child draws: through `{…}`, `a ? <X/> : null`, `a && <X/>` and fragments.
function drawn(node) {
  if (!node) return [];
  if (node.type === "JSXElement") return [node];
  if (node.type === "JSXFragment") return node.children.flatMap(drawn);
  if (node.type === "JSXExpressionContainer") return drawn(node.expression);
  if (node.type === "ParenthesizedExpression") return drawn(node.expression);
  if (node.type === "ConditionalExpression") return drawn(node.consequent).concat(drawn(node.alternate));
  if (node.type === "LogicalExpression") return drawn(node.right);
  return [];
}
const kids = (el) => el.children.flatMap(drawn);
const holdsField = (el) => FIELDS.includes(nameOf(el)) || kids(el).some(holdsField);
// The names in an element's own `style={{…}}`, its margins and gap being what counts.
function styleKeys(el) {
  const at = el.openingElement.attributes.find((a) => a.type === "JSXAttribute" && a.name.name === "style");
  const obj = at && at.value.expression;
  return obj && obj.type === "ObjectExpression" ? obj.properties.filter((p) => p.key).map((p) => p.key.name || p.key.value) : [];
}
const has = (el, ...keys) => styleKeys(el).some((k) => keys.includes(k));
// `Section` brings its own margin; a `Reveal`'s room is inside it, with what it shows.
const under = (el) => nameOf(el) === "Section" || has(el, "marginBottom", "margin") || (nameOf(el) === "Reveal" && kids(el).every(under));
const over = (el) => has(el, "marginTop", "margin") || (nameOf(el) === "Reveal" && kids(el).every(over));

function touching(src) {
  const out = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(visit); return; }
    if (node.type === "JSXElement" && !has(node, "gap")) {
      const held = kids(node);
      held.forEach((b, i) => {
        const a = held[i - 1];
        if (a && holdsField(a) && holdsField(b) && !under(a) && !over(b)) out.push(nameOf(b));
      });
    }
    Object.keys(node).forEach((k) => { if (k !== "parent") visit(node[k]); });
  };
  visit(parseAst(stripComments(src).join("\n"), { lang: "jsx" }).body);
  return out;
}

describe("fields keep room between them", () => {
  it("in every form", () => {
    const found = files.flatMap((f) => touching(readFileSync(join("src/components", f), "utf8")).map((name) => f + ": " + name));
    expect(found).toEqual([]);
  });
  it("and the check sees them where they touch", () => {
    const two = (box, a) => "const x = <" + box + "><Fld label='A'" + (a || "") + ">{f}</Fld>{on ? <Fld label='B'>{f}</Fld> : null}</div>;";
    expect(touching(two("div"))).toEqual(["Fld"]);
    expect(touching(two("div style={{ display: 'flex', gap: 12 }}"))).toEqual([]);
    expect(touching(two("div", " style={{ marginBottom: 12 }}"))).toEqual([]);
    expect(touching("const x = <div><div><Fld>{f}</Fld></div><Fld>{f}</Fld></div>;"), "a row of fields, then a field").toEqual(["Fld"]);
    const form = readFileSync("src/components/BookingFormModal.jsx", "utf8");
    expect(form.match(/<Fld /g).length, "the form is still made of these").toBeGreaterThan(9);
  });
});
