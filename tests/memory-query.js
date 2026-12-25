// tests/memory-query.js — v19.3.0 (#14)
//
// What a query answers, for tests/memory-server.js: the children of one node in the order
// of one of their fields, cut to a range and to so many from one end. How Firebase orders
// values and keys is held by the cases both databases run (`log`, tests/memory-cases.js).

import { keysOf, readAt } from "./memory-rules.js";

// Nothing, false, true, numbers, text, and then whatever has children.
const rank = (v) => (v === null ? 0 : v === false ? 1 : v === true ? 2 : typeof v === "number" ? 3 : typeof v === "string" ? 4 : 5);
function byValue(a, b) {
  const apart = rank(a) - rank(b);
  if (apart || rank(a) < 3 || rank(a) > 4 || a === b) return apart;
  return a < b ? -1 : 1;
}
// Keys that are whole numbers come first, by size; "[MIN_NAME]" and "[MAX_NAME]" are the
// SDK's own ends of the line.
const whole = (k) => (/^(0|-?[1-9]\d{0,9})$/.test(k) && Math.abs(Number(k)) <= 2147483648 ? Number(k) : null);
function byKey(a, b) {
  if (a === b) return 0;
  if (a === "[MIN_NAME]" || b === "[MAX_NAME]") return -1;
  if (b === "[MIN_NAME]" || a === "[MAX_NAME]") return 1;
  const [x, y] = [whole(a), whole(b)];
  if (x !== null && y !== null) return x - y;
  if (x !== null || y !== null) return x !== null ? -1 : 1;
  return a < b ? -1 : 1;
}

// `q` is as the SDK sends it: `i` the field, `sp`/`sn` and `ep`/`en` the ends (value, key),
// `sin`/`ein` whether each end is in, `l` how many and `vf` from which end.
export function answer(node, q) {
  if (!q.i || q.i[0] === ".") throw new Error("memory-query: ordering by " + (q.i || "priority") + " is not built yet");
  const at = keysOf(q.i);
  let rows = Object.keys(node || {}).map((key) => ({ key, value: readAt(node[key], at) }));
  rows.sort((a, b) => byValue(a.value, b.value) || byKey(a.key, b.key));
  const from = (row, value, key) => byValue(row.value, value) || (key === undefined ? 0 : byKey(row.key, key));
  if ("sp" in q) rows = rows.filter((row) => (q.sin === false ? from(row, q.sp, q.sn) > 0 : from(row, q.sp, q.sn) >= 0));
  if ("ep" in q) rows = rows.filter((row) => (q.ein === false ? from(row, q.ep, q.en) < 0 : from(row, q.ep, q.en) <= 0));
  if (q.l) rows = q.vf === "l" ? rows.slice(0, q.l) : rows.slice(-q.l);
  return rows.length ? Object.fromEntries(rows.map(({ key }) => [key, node[key]])) : null;
}
