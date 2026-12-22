// tests/conversation-menu.test.js
// v18.14.0 (correction 6): the ⋯ in a conversation's header. What it holds and which row
// a key moves to are pure, so they run here. The rest is read from the source, as the
// suite does for anything that takes a browser: how it behaves, in and out, by tap and by
// key, was measured live and is in REFACTOR_LOG.

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripComments } from "../scripts/strip-comments.mjs";
import { conversationMenuIds } from "../src/lib/whatsapp.js";
import { activatesItself, nextMenuIndex } from "../src/lib/keyboard.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "src");
const read = (rel) => stripComments(readFileSync(join(SRC, rel), "utf8")).join("\n");
const Menu = read("components/ActionMenu.jsx");
// v19.0.3: the menu moved to components/ActionMenu.jsx (the booking form uses it
// too); the inbox's file is a wrapper giving it the Re-check arrow.
const Wrapper = read("components/whatsapp/ConversationMenu.jsx");
const View = read("components/whatsapp/ConversationView.jsx");
const Inbox = read("components/whatsapp/InboxPanel.jsx");

describe("what the ⋯ holds", () => {
  const both = { recheck: true, mute: true };
  // v18.16.0 (Patryk): Archive or Restore leads, where it was the header's own button.
  it("a live conversation: Archive, Re-check and Not a customer, no Delete", () => {
    expect(conversationMenuIds({}, both)).toEqual(["archive", "recheck", "mute"]);
  });
  it("an archived one leads with Restore and adds Delete, last, so red is never the row under the thumb", () => {
    expect(conversationMenuIds({ archived: true }, both)).toEqual(["restore", "recheck", "mute", "delete"]);
  });
  it("a conversation already muted is not offered it again", () => {
    expect(conversationMenuIds({ archived: true, muted: true }, both)).toEqual(["restore", "recheck", "delete"]);
  });
  it("exactly one of Archive and Restore, always, so the menu is never empty", () => {
    expect(conversationMenuIds({}, { recheck: false, mute: false })).toEqual(["archive"]);
    expect(conversationMenuIds({ archived: true }, { recheck: false, mute: false })).toEqual(["restore", "delete"]);
    expect(View).toContain("{menuItems.length ? <ConversationMenu");
  });
  it("a hairline stands above the first red row, and is not a row the arrows reach", () => {
    // v18.16.0 (follow-up): or above a row that asks for one (`rule`), the inbox mark's Simulator.
    expect(Menu).toContain("const rule = i > 0 && (it.rule || (it.danger && !items[i - 1].danger));");
    expect(Menu).toContain('{rule ? <div role="separator" style={RULE} /> : null}');
    expect(Menu).toContain(`querySelectorAll('[role^="menuitem"]')`);
  });
});

describe("which row a key moves to", () => {
  it("↓ and ↑ wrap", () => {
    expect(nextMenuIndex(0, "ArrowDown", 3)).toBe(1);
    expect(nextMenuIndex(2, "ArrowDown", 3)).toBe(0);
    expect(nextMenuIndex(1, "ArrowUp", 3)).toBe(0);
    expect(nextMenuIndex(0, "ArrowUp", 3)).toBe(2);
  });
  it("from no row, which is where a tap leaves it, ↓ is the first and ↑ the last", () => {
    expect(nextMenuIndex(-1, "ArrowDown", 3)).toBe(0);
    expect(nextMenuIndex(-1, "ArrowUp", 3)).toBe(2);
  });
  it("Home and End", () => {
    expect(nextMenuIndex(1, "Home", 3)).toBe(0);
    expect(nextMenuIndex(1, "End", 3)).toBe(2);
  });
  it("any other key is not the menu's, so it is left alone", () => {
    expect(nextMenuIndex(0, "Enter", 3)).toBe(null);
    expect(nextMenuIndex(0, "a", 3)).toBe(null);
    expect(nextMenuIndex(0, "ArrowDown", 0)).toBe(null);
  });
  it("Enter on a row is the row's own, not the modal's", () => {
    const row = { tagName: "BUTTON" };
    expect(activatesItself(row)).toBe(true);
  });
});

describe("it is a menu, and says so", () => {
  it("the button announces what it opens", () => {
    expect(Menu).toContain('aria-haspopup="menu"');
    expect(Menu).toContain("aria-expanded={open}");
    // The ⋯ has no words, so it carries the label; a trigger with words is named by them.
    expect(Menu).toContain('label = "More actions"');
    expect(Menu).toContain("aria-label={trigger ? name : label}");
  });
  it("the rows are menuitems Tab leaves rather than walks", () => {
    expect(Menu).toContain('role="menu"');
    expect(Menu).toContain(': "menuitem"}');
    expect(Menu).toContain("tabIndex={-1}");
  });
  it("a state on a row is aria-disabled, because Chrome blurs a disabled control", () => {
    expect(Menu).toContain('aria-disabled={it.inactive || it.refused ? "true" : undefined}');
    expect(Menu).not.toMatch(/(?<!-)disabled=\{/);
    expect(Menu).toMatch(/function pick\(it\) \{\s*if \(it\.inactive\) return;/);
  });
});

describe("how it closes", () => {
  it("focus moves in for a key and not for a tap", () => {
    expect(Menu).toContain("setByKey(e.detail === 0)");
    expect(Menu).toContain("autoFocus={byKey && i === 0}");
  });
  it("focus goes back before the action, because a confirm makes the page inert", () => {
    expect(Menu).toMatch(/close\(true\);\s*it\.onPick\(\);/);
  });
  it("a tap elsewhere closes it, in the capture phase, and Escape stops at the menu", () => {
    expect(Menu).toContain('document.addEventListener("pointerdown", onDown, true)');
    expect(Menu).toContain('window.addEventListener("keydown", onKey, true)');
    expect(Menu).toMatch(/e\.key === "Escape"\) \{ e\.preventDefault\(\); e\.stopPropagation\(\); close\(true\);/);
  });
  it("the inbox's own keys stand down first, or ↓ would change the conversation", () => {
    const at = Inbox.indexOf("function onKey(e) {");
    expect(at).toBeGreaterThan(-1);
    const head = Inbox.slice(at, at + 240);
    // v19.0.0 phase 10: and they stand down altogether while anything is over the
    // inbox, whose PIN pad, confirms and photo take the same keyboard.
    expect(head).toMatch(/^function onKey\(e\) \{\s+if \(!onTop\) return;/);
    expect(head).toContain(`if (document.querySelector('[role="menu"]')) return;`);
    expect(head.indexOf("[role=")).toBeLessThan(head.indexOf('e.key === "Escape"'));
  });
  it("it does not stay open over the next conversation", () => {
    expect(View).toContain("<ConversationMenu key={conv.phoneKey}");
  });
});

describe("how it moves", () => {
  it("from the corner under the ⋯, in and out, with nothing behind it dimmed", () => {
    expect(Menu).toContain('inClass={above ? "mgt-pop-up-in" : "mgt-pop-in"}');
    expect(Menu).toContain('outClass={above ? "mgt-pop-up-out" : "mgt-pop-out"}');
    expect(Menu).toContain('transformOrigin: (above ? "bottom " : "top ") + (align === "left" ? "left" : "right")');
    expect(Menu).toContain('above = false');
    expect(Menu).toContain('align = "right"');
    expect(Menu).not.toMatch(/PopupShell|scrim/i);
  });
  it("a leaving row takes no tap", () => {
    expect(Menu).toContain('pointerEvents: open ? "auto" : "none"');
  });
  it("the ⋯ turns while the work runs, and the two marks cross-fade", () => {
    // The swap happens only when there is a mark to swap to (/code-review).
    expect(Menu).toContain("const swapped = busy && !!BusyIcon;");
    expect(Menu).toContain("opacity: swapped ? 0 : 1");
    expect(Menu).toContain("opacity: swapped ? 1 : 0");
    expect(Menu).toContain('animationPlayState: swapped ? "running" : "paused"');
    expect(Menu).toContain("<BusyIcon size={IC.chrome} />");
    expect(Wrapper).toContain("<ActionMenu busyIcon={RecheckIcon} {...props} />");
  });
  it("a row may carry a spoken name of its own (v19.0.3, the form's History count)", () => {
    expect(Menu).toContain("aria-label={it.ariaLabel}");
    expect(View).toContain("busy={running}");
  });
});

// v18.16.0 (follow-up, Patryk): the inbox's WHATSAPP mark opens this menu too.
describe("one menu, two triggers: the ⋯ and the inbox's mark", () => {
  const Inbox = read("components/whatsapp/InboxPanel.jsx");
  it("a trigger of its own is drawn in place of the ⋯, in its own style", () => {
    // v18.18.0: or a function of `open`, so the mark's chevron can turn with the menu.
    expect(Menu).toContain('{trigger ? (typeof trigger === "function" ? trigger(open) : trigger) : (');
    expect(Menu).toContain("style={trigger ? triggerStyle : mkBtn(");
  });
  it("from the left edge, it grows from its left corner", () => {
    expect(Menu).toContain('...(align === "left" ? { left: 0 } : { right: 0 })');
  });
  it("a choice of one is menuitemradio rows, the tick in the icon's slot", () => {
    expect(Menu).toContain('const radio = typeof it.checked === "boolean";');
    expect(Menu).toContain('role={radio ? (it.many ? "menuitemcheckbox" : "menuitemradio") : "menuitem"}');
    expect(Menu).toContain("aria-checked={radio ? it.checked : undefined}");
    expect(Menu).toContain("{it.checked ? <CheckIcon size={IC.control} /> : null}");
  });
  it("a row's count follows its words", () => {
    expect(Menu).toContain("{it.badge ? <RowBadge n={it.badge} fill={it.badgeFill} /> : null}");
  });
  it("the inbox's mark is that menu, opening from the left, holding the tabs, the simulator and the templates", () => {
    expect(Inbox).toContain('<ConversationMenu\n      items={markItems}\n      label="WhatsApp menu"\n      align="left"');
    expect(Inbox).toContain('{ id: "inbox", label: "Inbox", checked: tab === "inbox", badge: unreadCount, badgeFill: "var(--wa-unread-dot)"');
    expect(Inbox).toContain('{ id: "archived", label: "Archived", checked: tab === "archived", badge: archivedCount,');
    expect(Inbox).toContain('...(onOpenSim ? [{ id: "sim", label: "Simulator", icon: FlaskIcon, rule: true,');
    expect(Inbox).toContain('{ id: "templates", label: "Edit templates", icon: EditIcon, rule: !onOpenSim,');
  });
});

