// tests/busy-mark.test.js — v19.1.0 (commit 20, Patryk): one sign for every wait.
//
// The app had three (a breathing dot, a turning ring, a sweeping bar) and a dozen
// buttons with none. "Reloading bookings…" showed the ring in its button and the dot
// in its toast at the same time. This holds the one: `BusyMark`, before the words.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { stripComments } from "../scripts/strip-comments.mjs";

const SRC = new URL("../src/", import.meta.url);
const files = readdirSync(SRC, { recursive: true }).map(String).filter((f) => /\.jsx$/.test(f));
const lines = (f) => stripComments(readFileSync(new URL(f, SRC), "utf8"));
const css = readFileSync(new URL("index.css", SRC), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// Words that say something is being waited for, as drawn or as a string.
const WAIT = /[">](Loading|Reloading|Restarting|Connecting|Reconnecting|Checking|Looking for|Saving|Adding|Removing|Locking|Clearing|Reading|Sending|Asking|Logging in|Trying|Thinking|Opening|parsing|Preparing)\b[^"<{]*(…|&hellip;)/g;

// Where the wait is not drawn as "dot, words" on the same line, and why.
const ELSEWHERE = [
  ["components/StatusToasts.jsx", /busy:true/, "a toast: ToastPill draws the dot"],
  ["components/BookingFormModal.jsx", /waiting=\{/, "Overlay's opening wait: WaitPill draws it"],
  ["components/ConnectionStatus.jsx", /statusText = |title=/, "the connection's own dot breathes beside it"],
  ["components/ActionMenu.jsx", /title=/, "a hover description; the ⋯'s mark breathes"],
  ["components/ApprovalModal.jsx", /busy \?/, "handed to PinStatus, which draws the dot"],
  ["components/LockScreen.jsx", /const status = /, "handed to PinStatus, which draws the dot"],
  ["components/PinSettings.jsx", /setNote\(/, "the note's row draws the dot"],
  ["components/whatsapp/PhotoViewer.jsx", /const line = /, "drawn with the dot below"],
  ["components/whatsapp/ConversationView.jsx", /recheck: |isParsing\(conv\) \?|<div style/, "the row's and the card's own icon breathes"],
  ["components/whatsapp/MessageBubble.jsx", /loading \?/, "the message's own icon breathes"],
  ["components/whatsapp/ReplyComposer.jsx", /fileSizeLabel|placeholder=/, "the file breathes; a placeholder holds no mark"],
  ["components/whatsapp/ConversationRow.jsx", /BusyMark/, "in the chip"],
  ["wa-connect/ConnectPage.jsx", /sdk === "loading"|flow === "sending"/, "the dot leads the line"],
  ["components/whatsapp/WaSimulator.jsx", /setStatus\(/, "the status line draws the dot"],
  ["components/AvailLine.jsx", /^\s*Checking the tables…/, "the dot is the line above"],
];

describe("one sign for every wait", () => {
  it("one endless animation in the stylesheet, and none written by hand", () => {
    expect(css.match(/[^;{}]*\binfinite\b/g).map((s) => s.trim())).toEqual(["animation: mgt-dot-pulse 1.4s ease-in-out infinite"]);
    const byHand = files.filter((f) => /\binfinite\b|iterations: Infinity/.test(lines(f).join("\n")));
    expect(byHand).toEqual([]);
  });

  it("every wait that is drawn has the dot, or its own mark breathing", () => {
    const bare = [];
    let seen = 0;
    for (const f of files) {
      lines(f).forEach((line, i) => {
        if (!line.match(WAIT)) return;
        seen++;
        if (line.includes("<BusyMark")) return;
        if (ELSEWHERE.some(([file, re]) => f === file && re.test(line))) return;
        bare.push(f + ":" + (i + 1) + " " + line.trim().slice(0, 120));
      });
    }
    expect(seen, "the sweep reads the app").toBeGreaterThan(30);
    expect(bare).toEqual([]);
  });

  it("the exceptions really do draw one", () => {
    const text = (f) => lines(f).join("\n");
    for (const f of ["PinStatus", "whatsapp/PhotoViewer", "AvailLine", "PinSettings"]) expect(text("components/" + f + ".jsx")).toContain("<BusyMark");
    for (const f of ["ActionMenu", "ConnectionStatus", "whatsapp/MessageBubble", "whatsapp/ReplyComposer", "whatsapp/ConversationView"]) expect(text("components/" + f + ".jsx")).toContain("mgt-dot-pulse");
    expect(text("components/LockScreen.jsx")).toContain("busy={!blocked && busy}");
    expect(text("components/ApprovalModal.jsx")).toContain('busy={!blocked && kind !== "names" && !!busy}');
    expect(text("wa-connect/ConnectPage.jsx")).toContain('{sdk === "loading" || flow === "sending" ? <BusyMark /> : null}');
  });

  it("nobody draws a dot of their own", () => {
    const own = files.filter((f) => f !== "components/atoms.jsx")
      .flatMap((f) => (lines(f).join("\n").match(/className="mgt-dot-pulse" style=\{\{ width: \d[^}]*\}\}/g) || []).map((m) => f + " " + m));
    expect(own).toEqual([]);
  });
});
