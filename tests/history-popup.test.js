// tests/history-popup.test.js — v19.0.0 /code-review: a booking's History says
// who wrote each line (src/components/HistoryPopup.jsx).
//
// A render-time throw takes the whole app to the error screen, and neither the
// build nor lint sees one, so the popup is drawn here: `renderToString`, with no
// DOM and nothing mounted (tests/first-render.test.js' way). It holds no state.
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { HistoryPopup } from "../src/components/HistoryPopup.jsx";

const roles = [{ uid: "u1", email: "ana@x.es", name: "Ana" }];
// The author of each line as drawn, newest first: its name and its hover text.
function authors(...bys) {
  const history = bys.map((by, i) => ({ at: "2026-11-30T10:0" + i + ":00Z", by, action: "Moved" }));
  const booking = { id: "b1", name: "Guest", date: "2026-11-30", time: "20:00", history };
  const html = renderToString(createElement(HistoryPopup, { booking, roles, onClose() {} }));
  return [...html.matchAll(/<span(?: title="([^"]*)")? style="color:var\(--accent-text\)[^"]*">([^<]*)<\/span>/g)]
    .map((m) => [m[2], m[1]]);
}

describe("who wrote each line of a booking's history", () => {
  it("is the name People gives them, with the address as hover text; a line nobody signed is said as it is", () => {
    expect(authors("ana@x.es", "pau@x.es", "auto")).toEqual([
      ["auto", undefined], ["pau", "pau@x.es"], ["Ana", "ana@x.es"],
    ]);
  });
  // A hand edit in the console, or an import from before the app stamped them. The
  // line used to print as nothing; the hover text then asked it for its "@".
  it("stored as anything but text it is staff, and the History still opens", () => {
    for (const by of [true, 5, { a: 1 }, ["ana@x.es"], null, undefined, ""]) {
      expect(authors(by), JSON.stringify(by)).toEqual([["staff", undefined]]);
    }
  });
});
