// src/lib/draft-merge.js
//
// ── v19.3.0 (#2): a form held open while another device saves ───────────────
// A form opens on a stored row and is saved minutes later, and Save wrote EVERY
// field back as the form had it. So whatever another device had changed meanwhile
// was undone, and nobody was told: the party is seated on the tablet, the phone
// adds a note to the booking it had open, and the party is Confirmed again.
//
// Three versions of the row settle it: the row as the form last showed it (`seen`),
// the form (`draft`), and the row as it is now. Patryk's rules (2026-12-24):
//   changed only there    the form follows at once, and a line says who and what
//   changed only here     it is saved, whatever happened to the other fields
//   changed in both       Save stops once, shows both values and asks
//   …and nobody to ask    (a save that goes out late, its form closed): theirs
//                         stays, the rest is saved, and the strip names it
//
// This is the arithmetic, for any form. What a booking or a reminder is made of is
// its SPEC: `view(row)`, the row as the form sees it, in the draft's own keys, and
// `fields`, one entry per thing the form changes:
//   key       its id, and its key in the draft unless `take` says otherwise
//   same      do two views agree about it? Default: the same value
//   touched   did this person change it? Default: the draft and `seen` differ
//   agrees    does the draft already say what the row says now? Default: `same`
//   take      what to put in the draft to have the row's value
//   live      the form draws it from the stored row, so while it is untouched there
//             is nothing in the draft to change
//   join      both changes at once, as draft keys, or null when they cannot both stand
//   joinNow   the join goes into the form as it happens. Without it, at Save: a text
//             somebody is typing is not rewritten under their fingers
//   clashes   are the two changes about the same decision? When not, this person's
//             stands and nothing is asked. Default: yes
//   told      is the change worth a word in the line? Default: yes
//   label, word, plural, long, text   how it is said (lib/merge-copy.js)
//
// `ctx` is handed through to a field's functions: what only the app knows (the phone
// prefix, the tag list). Imports nothing. `tests/draft-merge.test.js`.

const NONE = Object.freeze({});

const same = (f, a, b, ctx) => (f.same ? f.same(a, b, ctx) : a[f.key] === b[f.key]);
const touched = (f, d, was, ctx) => (f.touched ? f.touched(d, was, ctx) : !same(f, d, was, ctx));
const agrees = (f, d, now, ctx) => (f.agrees ? f.agrees(d, now, ctx) : same(f, d, now, ctx));
const take = (f, now) => (f.take ? f.take(now) : { [f.key]: now[f.key] });
const clashes = (f, was, now) => (f.clashes ? f.clashes(was, now) : true);
const told = (f, was, now, ctx) => (f.told ? f.told(was, now, ctx) : true);

function without(map, key) {
  const next = Object.assign({}, map);
  delete next[key];
  return next;
}

// ── writersSince: who made the changes ───────────────────────────────────────
// The authors of the history lines `row` has gained since `seen`, each once, and the
// moment of the last. Nobody when it gained none, or when its history is not `seen`'s
// with more at the end (an Undo and Delete customer both rewrite it): a name is said
// only when it is known.
export function writersSince(seen, row) {
  const had = (seen && seen.history) || [], has = (row && row.history) || [];
  const last = had[had.length - 1], there = has[had.length - 1];
  const grew = has.length > had.length && (!last || (!!there && there.at === last.at && there.action === last.action));
  const lines = grew ? has.slice(had.length) : [];
  const by = [];
  lines.forEach(function (h) { if (h && by.indexOf(h.by) < 0) by.push(h.by); });
  return { by, at: lines.length ? lines[lines.length - 1].at : null };
}

// ── What the form knows of the stored row, from the moment it opens ──────────
//   seen    the row as the form last showed it
//   clash   the fields changed in both, each with what the form had been showing
//           before (`was`) and who changed it there (`by`, `at`)
//   news    what the form followed: `changed`, {key: {was, now}}, and who and when
export function startFollow(row) {
  return row ? { seen: row, clash: NONE, news: { changed: NONE, by: [], at: null } } : null;
}

// ── followRow: the stored row has changed under the open form ────────────────
// → null when nothing the form shows is different, which is what every other snapshot
// answers (each one makes new rows, so `row !== seen` says nothing). Else the form,
// its baseline (what "unsaved changes" is measured from) and what it now knows.
//
// `seen` moves on for every field, a clashing one too, and the clash is remembered
// beside it. Comparing the draft with the OLD value instead would read somebody who
// steps the guests back to where they started as having changed nothing, and put the
// other device's number in the box they have just set.
export function followRow(spec, follow, draft, baseline, row, ctx) {
  const was = spec.view(follow.seen), now = spec.view(row);
  const who = writersSince(follow.seen, row);
  let d = draft, base = baseline, clash = follow.clash, changed = follow.news.changed, moved = false, said = false;
  function say(f) {
    const from = changed[f.key] ? changed[f.key].was : was;
    // Back to what the form had shown: there is nothing left to tell.
    if (same(f, from, now, ctx) || !told(f, from, now, ctx)) changed = changed[f.key] ? without(changed, f.key) : changed;
    else changed = Object.assign({}, changed, { [f.key]: { was: from, now } });
    said = true;
  }
  spec.fields.forEach(function (f) {
    if (same(f, was, now, ctx)) return;
    moved = true;
    const open = clash[f.key];
    if (open) {
      // Changed there again. Changed BACK there, only this person's change is left.
      clash = same(f, open.was, now, ctx) ? without(clash, f.key) : Object.assign({}, clash, { [f.key]: { was: open.was, by: who.by, at: who.at } });
      return;
    }
    if (!touched(f, d, was, ctx)) {
      if (!f.live) { d = Object.assign({}, d, take(f, now)); base = Object.assign({}, base, take(f, now)); }
      say(f);
      return;
    }
    // Both made the same change, so it is no longer an unsaved one.
    if (agrees(f, d, now, ctx)) { if (!f.live) base = Object.assign({}, base, take(f, now)); return; }
    const both = f.joinNow ? f.join(was, d, now) : null;
    if (both) { d = Object.assign({}, d, both); base = Object.assign({}, base, take(f, now)); say(f); return; }
    if (clashes(f, was, now)) clash = Object.assign({}, clash, { [f.key]: { was, by: who.by, at: who.at } });
  });
  if (!moved) return null;
  const news = !said ? follow.news : {
    changed,
    by: follow.news.by.concat(who.by.filter(function (x) { return follow.news.by.indexOf(x) < 0; })),
    at: who.at || follow.news.at,
  };
  return { follow: { seen: row, clash, news }, draft: d, baseline: base };
}

// ── setBeside: a value the press set and no field of the form holds ──────────
// "Save & confirm" is one. While a question of its save stands, the other device can
// change the same thing; nobody has touched the field, so the form follows it, and the
// save would then put the pressed value over a change this person never read. Where the
// form has followed `key`, the two are a clash like any other.
export function setBeside(follow, key) {
  const told = follow && follow.news.changed[key];
  if (!told) return follow;
  const open = { was: told.was, by: follow.news.by, at: follow.news.at };
  return Object.assign({}, follow, { clash: Object.assign({}, follow.clash, { [key]: open }) });
}

// ── settleForSave: the draft Save works on, and what it has to ask first ─────
// Where both changes can stand they are joined, in the draft handed back and not in
// the form. `asks` is the rest, each with the two views its values are read from.
export function settleForSave(spec, follow, draft, ctx) {
  if (!follow) return { draft, asks: [] };
  const now = spec.view(follow.seen);
  const asks = [];
  let d = draft;
  spec.fields.forEach(function (f) {
    const open = follow.clash[f.key];
    if (!open || agrees(f, d, now, ctx)) return;
    const both = f.join ? f.join(open.was, d, now) : null;
    if (both) d = Object.assign({}, d, both);
    else asks.push({ key: f.key, mine: draft, theirs: now, by: open.by, at: open.at });
  });
  return { draft: d, asks };
}

// ── answerClash: "Keep theirs" or "Save mine", for the fields that were asked ─
// Only for those: a field that joins by itself was not on the window, and goes on
// joining at Save.
export function answerClash(spec, follow, draft, baseline, keys, side) {
  const now = spec.view(follow.seen);
  let d = draft, base = baseline, clash = follow.clash;
  spec.fields.forEach(function (f) {
    if (keys.indexOf(f.key) < 0) return;
    clash = without(clash, f.key);
    if (side !== "theirs") return;
    d = Object.assign({}, d, take(f, now));
    base = Object.assign({}, base, take(f, now));
  });
  return { follow: Object.assign({}, follow, { clash }), draft: d, baseline: base };
}

// ── mergeOnto: a save that meets a newer row with its form closed ────────────
// The same rules with nobody to ask: where both changed a field and the two cannot
// be joined, theirs stays. `kept` lists those, so they can be named.
// `held`: fields that are the row's even where nobody changed them there.
export function mergeOnto(spec, seen, draft, row, ctx, held) {
  const was = spec.view(seen), now = spec.view(row);
  const kept = [];
  let d = draft;
  spec.fields.forEach(function (f) {
    const fixed = !!held && held.indexOf(f.key) >= 0;
    if (!fixed && same(f, was, now, ctx)) return;
    if (!touched(f, d, was, ctx)) { if (!f.live) d = Object.assign({}, d, take(f, now)); return; }
    if (agrees(f, d, now, ctx)) return;
    const both = f.join ? f.join(was, d, now) : null;
    if (both) { d = Object.assign({}, d, both); return; }
    if (!fixed && !clashes(f, was, now)) return;
    kept.push({ key: f.key, mine: draft, theirs: now });
    d = Object.assign({}, d, take(f, now));
  });
  return { draft: d, kept };
}

// ── joinNotes: two texts that were both only added to ────────────────────────
// Theirs, and under it what was added here: a note is where an allergy is, so neither
// text may go without anybody saying so (Patryk). null when either side rewrote or
// deleted words that were already there, which only a person can settle.
export function joinNotes(was, mine, theirs) {
  const base = String(was || "").trim(), a = String(mine || "").trim(), b = String(theirs || "").trim();
  if (!a.includes(base) || !b.includes(base)) return null;
  if (b.includes(a)) return b;
  if (a.includes(b)) return a;
  const added = addedTo(base, a);
  return added ? b + "\n" + added : b;
}
// What `text` holds beside `base`, without the comma or the full stop that joined it on.
export function addedTo(base, text) {
  const b = String(base || "").trim(), t = String(text || "").trim();
  if (!b) return t;
  const at = t.indexOf(b);
  if (at < 0) return t;
  return [t.slice(0, at).trim(), t.slice(at + b.length).replace(/^[\s,;.·–—-]+/, "").trim()].filter(Boolean).join("\n");
}
