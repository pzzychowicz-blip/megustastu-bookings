// tests/pin-dots.test.js — v19.0.0 follow-up: a PIN typed on a keyboard, in a box that
// holds dots (src/lib/pin-dots.js, src/components/PinField.jsx).
import { stepPx } from "../src/lib/large-text.js";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";
import { PIN_LENGTH } from "../src/lib/pin.js";
import { PIN_DOT, dotsOf, pinEdit } from "../src/lib/pin-dots.js";
import { PinField } from "../src/components/PinField.jsx";

const code = (rel) => stripComments(readFileSync(new URL("../src/" + rel, import.meta.url), "utf8")).join("\n");

// A box as the browser edits it: `shown` with a selection, and what a key does to it.
// Then what the app makes of it, as PinField asks.
function box(digits) {
  return {
    digits,
    edit(from, to, text) {
      const shown = dotsOf(this.digits);
      const next = shown.slice(0, from) + text + shown.slice(to);
      if (next.length > PIN_LENGTH) return this;            // maxLength
      return box(pinEdit(this.digits, next, from + text.length));
    },
    type(text) { return this.edit(this.digits.length, this.digits.length, text); },
    back(at) { return at > 0 ? this.edit(at - 1, at, "") : this; },
  };
}

describe("pinEdit: the digits after an edit of the dots", () => {
  it("takes digits typed one after another at the end", () => {
    expect(box("").type("4").type("8").type("2").type("1").digits).toBe("4821");
  });
  it("takes a whole PIN pasted into an empty box, and over a selection", () => {
    expect(box("").type("4821").digits).toBe("4821");
    expect(box("4821").edit(0, 4, "7305").digits).toBe("7305");
    expect(box("4821").edit(0, 4, "7").digits).toBe("7");
  });
  it("deletes the last one, and the one at the cursor, not always the last", () => {
    expect(box("4821").back(4).digits).toBe("482");
    expect(box("4821").back(2).digits).toBe("421");
    expect(box("4821").back(1).digits).toBe("821");
    expect(box("4").back(1).digits).toBe("");
  });
  it("deletes a selection, wherever it stood", () => {
    expect(box("4821").edit(1, 3, "").digits).toBe("41");
    expect(box("4821").edit(0, 2, "").digits).toBe("21");
    expect(box("4821").edit(0, 4, "").digits).toBe("");
  });
  it("puts a digit where the cursor stood", () => {
    expect(box("421").edit(1, 1, "8").digits).toBe("4821");
    expect(box("821").edit(0, 0, "4").digits).toBe("4821");
    expect(box("4821").edit(1, 3, "9").digits).toBe("491");
  });
  it("drops what is not a digit, and keeps what was there", () => {
    expect(box("").type("a").digits).toBe("");
    expect(box("48").type("a").digits).toBe("48");
    expect(box("48").edit(1, 1, " ").digits).toBe("48");
    expect(box("").type("4 8").digits).toBe("48");
    expect(box("").type("٤").digits).toBe("");
  });
  it("never holds more than a PIN, nor loses a digit to dots pasted in", () => {
    expect(pinEdit("", "482100", 6)).toBe("4821");
    expect(pinEdit("48", PIN_DOT.repeat(4), 4)).toBe("48");
    expect(pinEdit("48", PIN_DOT.repeat(4), 0)).toBe("48");
    expect(pinEdit("48", "7" + PIN_DOT.repeat(3), 1)).toBe("748");
  });
  it("takes a missing cursor for the end", () => {
    expect(pinEdit("4821", PIN_DOT.repeat(3), null)).toBe("482");
    expect(pinEdit("4821", PIN_DOT.repeat(3), undefined)).toBe("482");
  });
  it("is the digits themselves when nothing changed, wherever the cursor stands", () => {
    for (let c = 0; c <= 4; c++) expect(pinEdit("4821", dotsOf("4821"), c), String(c)).toBe("4821");
  });
});

describe("PinField: a box a browser does not take for a password", () => {
  const seen = [];
  const el = PinField({ digits: "482", onDigits: (v) => seen.push(v), label: "New PIN for Ana", description: "The 4 digits", placeholder: "New PIN" });
  const p = el.props;

  it("is a plain text box, digits' keypad, nothing offered, four long, named", () => {
    expect(el.type).toBe("input");
    expect(p.type).toBe("text");
    expect(p.inputMode).toBe("numeric");
    expect(p.autoComplete).toBe("off");
    expect(p.maxLength).toBe(PIN_LENGTH);
    expect(p["aria-label"]).toBe("New PIN for Ana");
    expect(p.title).toBe("The 4 digits");
    expect(p.placeholder).toBe("New PIN");
  });
  it("holds dots, never the digits", () => {
    expect(p.value).toBe(dotsOf("482"));
    expect(JSON.stringify(p)).not.toContain("482");
  });
  it("has no CSS mask, which Safari takes for a password box", () => {
    expect(JSON.stringify(p.style)).not.toMatch(/textSecurity/i);
    expect(code("components/PinField.jsx")).not.toMatch(/text-?security/i);
  });
  it("hands its owner the digits after an edit", () => {
    p.onChange({ target: { value: PIN_DOT.repeat(3) + "1", selectionStart: 4 } });
    p.onChange({ target: { value: PIN_DOT.repeat(2), selectionStart: 1 } });
    expect(seen).toEqual(["4821", "42"]);
  });
  it("draws its dots larger than its placeholder", () => {
    const empty = PinField({ digits: "", onDigits: () => {}, label: "x" }).props.style.fontSize;
    expect(stepPx(p.style.fontSize)).toBeGreaterThan(stepPx(empty));
  });
});

describe("every PIN typed on a keyboard goes through it", () => {
  it("Settings has two, and no other numeric box is a password box", () => {
    expect(code("components/PinSettings.jsx").match(/<PinField\b/g)).toHaveLength(2);
    const bad = [];
    for (const f of readdirSync(new URL("../src/components/", import.meta.url))) {
      if (!f.endsWith(".jsx")) continue;
      for (const tag of code("components/" + f).match(/<input\b[^]*?\/>/g) || []) {
        if (/type="password"/.test(tag) && /inputMode="numeric"/.test(tag)) bad.push(f);
      }
    }
    expect(bad).toEqual([]);
  });
});
