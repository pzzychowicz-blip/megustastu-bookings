// src/lib/caret-line.js
//
// v19.3.3 (/code-review): where the line with the cursor is drawn in a <textarea>, as
// {top, bottom} on the screen; null for any other field, whose one line is the field.
//
// A booking's Notes are as tall as their text, so they can be taller than what a keyboard
// leaves of the form, and then "show the field" is not enough: it is the line being written
// that has to be seen. The browser does not say where that is, so the text up to the cursor
// is laid out once in a hidden copy of the box, in its own font and width.

const COPIED = ["boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight", "tabSize"];

export function caretLine(el) {
  if (!el || el.tagName !== "TEXTAREA") return null;
  const cs = getComputedStyle(el), copy = document.createElement("div"), mark = document.createElement("span");
  COPIED.forEach(function (k) { copy.style[k] = cs[k]; });
  Object.assign(copy.style, { position: "fixed", top: "0", left: "0", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word" });
  const at = el.selectionEnd;
  copy.append(el.value.slice(0, at), mark, el.value.slice(at));
  mark.textContent = "\u200b";   // no width, and a line of its own height
  document.body.append(copy);
  const from = copy.getBoundingClientRect().top, line = mark.getBoundingClientRect();
  copy.remove();
  const top = el.getBoundingClientRect().top - el.scrollTop - from;
  return { top: top + line.top, bottom: top + line.bottom };
}
