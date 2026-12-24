// src/lib/merge-copy.js
//
// ── v19.3.0 (#2): how two devices' changes are SAID ─────────────────────────
// The words for lib/draft-merge.js, for any form that has a spec: the line in the open
// form, the window Save stops at, and the strip's sentence for a save that went out
// late. `ctx` adds to the spec's own: `me`, the account signed in here, and `roles`.
//
// **Somebody is named only when they are known and are not you.** The restaurant's
// devices can share one account, where "Patryk changed this" on Patryk's tablet says
// nothing; "another device" is then the whole truth. A change the app made by itself
// (a party completed after closing) signs "auto", and is not said to be another
// device's.
import { clockTime } from "./day.js";
import { normalizeEmail, personName } from "./roles.js";
import { addedTo, settleForSave } from "./draft-merge.js";

const APP = "auto";

// Who changed it, as a name, or "" for "another device".
export function whoChanged(by, ctx) {
  const me = normalizeEmail(ctx && ctx.me);
  const names = [];
  let unnamed = !by || !by.length;
  (by || []).forEach(function (x) {
    const name = x === APP ? "the app" : x && x !== "staff" && normalizeEmail(x) !== me ? personName(x, ctx && ctx.roles) : "";
    if (!name) unnamed = true;
    else if (names.indexOf(name) < 0) names.push(name);
  });
  return unnamed ? "" : names.join(" and ");
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fieldOf = (spec, key) => spec.fields.find(function (f) { return f.key === key; });
function wordList(words) {
  return words.length < 2 ? words.join("") : words.slice(0, -1).join(", ") + " and " + words[words.length - 1];
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);

// ── The line in the open form ────────────────────────────────────────────────
// {lead, items, also}, or null for nothing to say: who changed it and when, each field
// that followed ("guests 6 → 5"), and a note added on both devices, whose other half is
// not in the box this person is typing in (`joinNotes` puts the two together at Save).
// A `long` text that followed is named and not quoted: it is in the form.
export function changedLine(spec, follow, draft, ctx) {
  if (!follow) return null;
  const news = follow.news;
  const items = spec.fields.filter(function (f) { return news.changed[f.key]; }).map(function (f) {
    const c = news.changed[f.key];
    const label = f.label.toLowerCase();
    return f.long ? label + " updated" : label + " " + f.text(c.was, ctx) + " → " + f.text(c.now, ctx);
  });
  const open = follow.clash.notes;
  let also = "";
  if (open) {
    const now = spec.view(follow.seen), f = fieldOf(spec, "notes");
    if (f.join(open.was, draft, now) !== null) {
      const added = addedTo(open.was.notes, now.notes);
      if (added) also = cap(whoChanged(open.by, ctx) || "another device") + " added to the notes: “" + clip(added, 90) + "”. Save keeps both texts.";
    }
  }
  if (!items.length && !also) return null;
  const who = whoChanged(news.by, ctx), at = clockTime(news.at);
  return {
    lead: items.length ? (who ? cap(who) + " changed this " + spec.noun : "Changed on another device") + (at ? " at " + at : "") + ":" : "",
    items, also,
  };
}

// ── The window Save stops at ─────────────────────────────────────────────────
// What it shows, as a snapshot: the fields both devices changed, this person's value
// beside theirs. null when Save has nothing to ask.
export function clashAsk(spec, follow, draft, ctx) {
  const asks = settleForSave(spec, follow, draft, ctx).asks;
  if (!asks.length) return null;
  const by = [], one = asks.length === 1;
  let at = null;
  asks.forEach(function (a) {
    (a.by && a.by.length ? a.by : [""]).forEach(function (x) { if (by.indexOf(x) < 0) by.push(x); });
    at = a.at || at;
  });
  const who = whoChanged(by, ctx), clock = clockTime(at);
  const what = "the " + wordList(asks.map(function (a) { return fieldOf(spec, a.key).word; })) + " of this " + spec.noun;
  const many = !one || !!fieldOf(spec, asks[0].key).plural;
  return {
    keys: asks.map(function (a) { return a.key; }),
    rows: asks.map(function (a) {
      const f = fieldOf(spec, a.key);
      return { key: a.key, label: f.label, mine: f.text(a.mine, ctx), theirs: f.text(a.theirs, ctx) };
    }),
    sentence: (who ? "You and " + who + " both changed " + what + "." : cap(what) + (many ? " were" : " was") + " changed on another device too.")
      + (many ? " Which are right?" : " Which is right?"),
    theirs: ["Theirs", [who, clock].filter(Boolean).join(", ")].filter(Boolean).join(" · "),
  };
}
// Is what the window shows still what there is to ask? Another change can land while it
// is up, and an answer counts for what was read.
export function sameAsk(a, b) { return JSON.stringify((a || {}).rows) === JSON.stringify((b || {}).rows); }

// ── A save that went out late ────────────────────────────────────────────────
// The strip's sentence for the fields `mergeOnto` kept as they were there, or null.
export function keptSentence(spec, what, kept, by, ctx) {
  if (!kept || !kept.length) return null;
  const who = whoChanged(by, ctx) || "another device";
  const at = (what ? what + ": " : "");
  const said = kept.map(function (k) {
    const f = fieldOf(spec, k.key);
    const quote = f.long ? function (s) { return "“" + s + "”"; } : function (s) { return s; };
    return { label: f.label.toLowerCase(), it: f.plural ? "them" : "it", mine: quote(f.text(k.mine, ctx)), theirs: quote(f.text(k.theirs, ctx)) };
  });
  if (said.length === 1) {
    return at + said[0].label + " stayed " + said[0].theirs + ", because " + who + " changed " + said[0].it + " too. Your " + said[0].mine + " was not saved.";
  }
  const pairs = function (side) { return said.map(function (s) { return s.label + " " + s[side]; }).join(", "); };
  return at + who + " changed the same things. Kept: " + pairs("theirs") + ". Not saved: your " + pairs("mine") + ".";
}
