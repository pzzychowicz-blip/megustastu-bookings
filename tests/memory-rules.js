// tests/memory-rules.js — v19.3.0 (#14)
//
// `database.rules.json` itself, applied to a tree in memory. The in-memory server
// (tests/memory-server.js) asks it about every write, so a refusal in a hook's test is
// the restaurant's own rule speaking and not a copy of it that could drift.
//
// A rule is a line of JavaScript but for `.matches(`, so each is compiled as one. How the
// rules are walked is held by running the same cases on Firebase's emulator
// (tests/memory-cases.js): `.write` cascades down from any level above, and `.validate` is
// asked at every level that still exists after the write, above it as well as below. A rule
// that throws here is one this file cannot read yet, and it says so: Firebase would refuse
// the write, and a refusal nobody expected reads as the hook's fault.

import file from "../database.rules.json";

const RULES = file.rules;

const isTree = (v) => v !== null && typeof v === "object";

// ── The tree ─────────────────────────────────────────────────────────────────
// What the database keeps of a value: no null, no empty object or list, and a list as
// an object by index. `now` is the server's clock, which `serverTimestamp()` asks for.
export function stored(v, now) {
  if (v === undefined || v === null) return null;
  if (!isTree(v)) return v;
  if (".sv" in v) {
    if (v[".sv"] === "timestamp" && now !== undefined) return now;
    throw new Error("memory-server: this server value is not built yet (" + JSON.stringify(v) + ")");
  }
  const out = {};
  for (const k of Object.keys(v)) {
    const child = stored(v[k], now);
    if (child !== null) out[k] = child;
  }
  return Object.keys(out).length ? out : null;
}

export const keysOf = (path) => String(path).split("/").filter(Boolean);

export function readAt(tree, keys) {
  let v = tree;
  for (const k of keys) {
    if (!isTree(v) || !Object.hasOwn(v, k)) return null;
    v = v[k];
  }
  return v;
}

// A new tree with `value` at `keys`; a branch left empty goes, as it does in the database.
export function writeAt(tree, keys, value) {
  if (!keys.length) return value;
  const next = isTree(tree) ? { ...tree } : {};
  const child = writeAt(Object.hasOwn(next, keys[0]) ? next[keys[0]] : null, keys.slice(1), value);
  if (child === null) delete next[keys[0]];
  else next[keys[0]] = child;
  return Object.keys(next).length ? next : null;
}

// ── What a rule sees ─────────────────────────────────────────────────────────
class Snap {
  constructor(tree, keys) { this.tree = tree; this.keys = keys; }
  val() { return readAt(this.tree, this.keys); }
  exists() { return this.val() !== null; }
  child(path) { return new Snap(this.tree, this.keys.concat(keysOf(path))); }
  parent() {
    if (!this.keys.length) throw new Error("parent() of the root");
    return new Snap(this.tree, this.keys.slice(0, -1));
  }
  hasChild(path) { return this.child(path).exists(); }
  hasChildren(names) { return names ? names.every((n) => this.hasChild(n)) : isTree(this.val()); }
  isNumber() { return typeof this.val() === "number"; }
  isString() { return typeof this.val() === "string"; }
  isBoolean() { return typeof this.val() === "boolean"; }
}

const compiled = new Map();
function ask(rule, names, values) {
  if (typeof rule === "boolean") return rule;
  const id = names.join() + "|" + rule;
  if (!compiled.has(id)) {
    compiled.set(id, new Function(...names, "return !!(" + rule.replace(/\.matches\(/g, ".match(") + ");"));
  }
  try { return compiled.get(id)(...values); }
  catch (e) { throw new Error("memory-rules: cannot answer this rule: " + rule, { cause: e }); }
}

// One question about one rule: `before` and `after` are whole trees, `keys` the level it
// sits at, `vars` the `$names` bound on the way there.
function passes(rule, { before, after, auth, now }, keys, vars) {
  const names = ["root", "data", "newData", "auth", "now", ...Object.keys(vars)];
  const values = [new Snap(before, []), new Snap(before, keys), new Snap(after, keys), auth, now, ...Object.values(vars)];
  return ask(rule, names, values);
}

function step(node, key, vars) {
  if (!isTree(node)) return { node: null, vars };
  if (Object.hasOwn(node, key)) return { node: node[key], vars };
  const wild = Object.keys(node).find((k) => k[0] === "$");
  return wild ? { node: node[wild], vars: { ...vars, [wild]: key } } : { node: null, vars };
}

// Every level from the root down to `keys`, with the rules that sit there.
function levels(keys) {
  const out = [{ node: RULES, keys: [], vars: {} }];
  for (const [i, key] of keys.entries()) {
    const up = out[i];
    out.push({ keys: keys.slice(0, i + 1), ...step(up.node, key, up.vars) });
  }
  return out;
}

function validBelow(ctx, level) {
  const value = readAt(ctx.after, level.keys);
  if (value === null || !level.node) return true;
  const rule = level.node[".validate"];
  if (rule !== undefined && !passes(rule, ctx, level.keys, level.vars)) return false;
  return !isTree(value) || Object.keys(value).every((key) =>
    validBelow(ctx, { keys: level.keys.concat(key), ...step(level.node, key, level.vars) }));
}

export function mayRead(tree, keys, auth, now) {
  const ctx = { before: tree, after: tree, auth, now };
  return levels(keys).some((l) => l.node && l.node[".read"] !== undefined && passes(l.node[".read"], ctx, l.keys, l.vars));
}

// `before` → `after` is the WHOLE write; `keys` is one of the paths it names. A write
// that names several is allowed only when every one of them is (tests/memory-server.js).
export function mayWrite(before, after, keys, auth, now) {
  const ctx = { before, after, auth, now };
  const path = levels(keys);
  if (!path.some((l) => l.node && l.node[".write"] !== undefined && passes(l.node[".write"], ctx, l.keys, l.vars))) return false;
  const above = path.slice(0, -1).every((l) => !l.node || l.node[".validate"] === undefined
    || readAt(after, l.keys) === null || passes(l.node[".validate"], ctx, l.keys, l.vars));
  return above && validBelow(ctx, path[path.length - 1]);
}

// The fields a query on this node may be ordered by.
export function indexesAt(keys) {
  const node = levels(keys)[keys.length].node;
  return isTree(node) ? [].concat(node[".indexOn"] || []) : [];
}
