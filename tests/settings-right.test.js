// tests/settings-right.test.js — v19.0.0 (Patryk): what a person acts with in Settings is
// at the right of its row, and of two answers the one that acts is last, as in the
// app's dialogs. Read from the source (the suite has no DOM).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

const read = (f) => stripComments(readFileSync(new URL("../src/components/" + f + ".jsx", import.meta.url), "utf8")).join("\n");
const ADMIN = read("AdminSettings");
const PIN = read("PinSettings");

describe("Admin", () => {
  it("a person's controls are one group at the right that reserves its armed width", () => {
    expect(ADMIN).toMatch(/const PERSON_CTRLS = \{[^}]*justifyContent: "flex-end", marginLeft: "auto" \};/);
    expect(ADMIN).toContain('const PERSON_ROW_CTRLS = { ...PERSON_CTRLS, minWidth: "min(100%, " + PERSON_ARMED_W + "px)" };');
    // 440 is the group measured with the longest level and "Confirm — remove".
    expect(Number(ADMIN.match(/const PERSON_ARMED_W = (\d+);/)[1])).toBeGreaterThanOrEqual(440);
    const group = ADMIN.slice(ADMIN.indexOf("<div style={PERSON_ROW_CTRLS}>"));
    ["<select", ">Capabilities</button>", '"Confirm — remove" : "Remove"}</button>'].reduce(function (at, s) {
      const i = group.indexOf(s);
      expect(i, s).toBeGreaterThan(at);
      return i;
    }, 0);
  });
  // v19.0.0 follow-up (the motion review): PIN login's rows took nothing, and on a 375px
  // phone with Release showing the first tap of Remove wrapped the group: Remove went a
  // line down and to the left, and the second tap missed it.
  it("a PIN login row reserves its armed width too, and where that is wider than the row, Remove does", () => {
    const num = (n) => Number(PIN.match(new RegExp("const " + n + " = (\\d+);"))[1]);
    // Measured at T.body: "Confirm — remove" 160.1; with "Change PIN" and the gap 268.3;
    // "Release" with its gap 85.
    expect(num("REMOVE_ARMED_W")).toBeGreaterThanOrEqual(161);
    expect(num("ROW_ARMED_W")).toBeGreaterThanOrEqual(269);
    expect(num("RELEASE_W")).toBeGreaterThanOrEqual(85);
    expect(PIN).toContain("const room = ROW_ARMED_W + (held ? RELEASE_W : 0);");
    expect(PIN).toContain('<div style={{ ...ANSWERS, alignItems: "center", minWidth: "min(100%, " + room + "px)" }}>');
    expect(PIN).toMatch(/const ANSWERS = \{[^}]*justifyContent: "flex-end", marginLeft: "auto" \};/);
    const slot = PIN.indexOf('minWidth: "clamp(0px, (" + room + "px - 100%) * 99, " + REMOVE_ARMED_W + "px)"');
    expect(slot).toBeGreaterThan(0);
    const armed = PIN.indexOf('{armed ? "Confirm — remove" : "Remove"}</button>');
    expect(armed).toBeGreaterThan(slot);
    expect(PIN.slice(slot, armed), "Remove alone is in it").not.toContain("</div>");
  });
  it("Release's share stays once it has shown, so a pause that ends moves nothing", () => {
    expect(PIN).toContain("const [held, setHeld] = useState(paused);");
    expect(PIN).toContain("if (paused && !held) setHeld(true);");
    expect(PIN.split("setHeld(").length - 1).toBe(1);
  });
  it.each([["AdminSettings", ADMIN, "MENU_RIGHT", 2], ["PinSettings", PIN, "LIST_MENU", 2]])("%s' menus named beside them are at the right", (_, code, name, n) => {
    expect(code).toContain("const " + name + ' = { ...mkSel(), width: "auto", marginLeft: "auto" };');
    expect(code.split("style={" + name + "}").length - 1).toBe(n);
  });
  it.each([
    ["a module's question", ADMIN, ">Keep it on</button>", "off anyway</button>"],
    ["turning PIN login off", PIN, ">Keep it on</button>", ">Turn PIN login off</button>"],
    ["Add someone", PIN, ">Cancel</button>", 'Adding…</> : "Add"}</button>'],
    ["a new PIN", PIN, ">Cancel</button>", 'Saving…</> : "Save PIN"}</button>'],
  ])("%s: the answer that acts is last, at the right", (_, code, calm, act) => {
    const i = code.indexOf(act);
    expect(i).toBeGreaterThan(0);
    const before = code.slice(0, i);
    expect(before.lastIndexOf(calm)).toBeGreaterThan(before.lastIndexOf("<div style={ANSWER"));
    expect(before.lastIndexOf("<div style={ANSWER")).toBeGreaterThan(0);
  });
});
