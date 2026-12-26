// tests/memory-server.js — v19.3.0 (#14)
//
// The database server, in this process. It answers the REAL Firebase SDK over a
// `WebSocket` that never leaves the page, so the half of the client that decides what a
// hook sees (the echo of a write, its rollback, the queue while offline, the order after
// a reconnect, `get()` answering from the device's own memory) is Firebase's code. A
// hand-written stand-in for the SDK would have been a guess at each of those.
//
// What a test can turn:
//   latency                    ms each way. Raise it for an answer that comes late; with
//                              `goDown()` before it arrives, for one that never does
//   gap                        ms between two things it says, never 0: a socket hands them over
//                              one by one, and the page acts on the first before it hears the next
//   goDown() / comeBack()      the connection. The SDK reconnects by itself, as on a
//                              device: `online()` in tests/memory-db.js is the quick way
//   refuse = (paths) => bool   refuse a write the rules would allow
//   device(uid)                another device, held to the same rules: a test cannot
//                              plant a write the real database would never take
//   seed(tree)                 a console edit, which no rule binds
//   writes                     every write that arrived, in order, and whether it was taken
//   skew                       ms its clock is ahead of the device's
//
// It does what the hooks under test need and throws for the rest (transactions, a query by
// a field the rules do not index), so a missing part is an error and never a wrong answer.

import { indexesAt, keysOf, mayRead, mayWrite, readAt, stored, writeAt } from "./memory-rules.js";
import { answer as queryAnswer } from "./memory-query.js";

const servers = new Map();   // host → server, for the socket to find its own

const within = (a, b) => a.length <= b.length && a.every((k, i) => k === b[i]);
const refused = { s: "permission_denied", d: "Permission denied" };

export class MemoryServer {
  constructor(host, auth) {
    this.host = host;
    this.auth = auth;          // who the device under test is signed in as, or null
    this.tree = null;
    this.latency = 10;
    this.gap = 1;
    this.skew = 0;
    this.up = true;
    this.refuse = null;
    this.writes = [];
    this.sockets = new Set();
    servers.set(host, this);
  }

  now() { return Date.now() + this.skew; }

  close() { servers.delete(this.host); this.goDown(); }

  read(path) { return readAt(this.tree, keysOf(path)); }

  seed(tree) {
    const before = this.tree;
    Object.keys(tree).forEach((path) => { this.tree = writeAt(this.tree, keysOf(path), stored(tree[path])); });
    if (before !== this.tree) this.publish(Object.keys(tree).map(keysOf));
  }

  // ── The connection ─────────────────────────────────────────────────────────
  // What is on its way when it drops is lost, in both directions: a write that arrived
  // stays written though its answer never comes.
  goDown() {
    this.up = false;
    const open = [...this.sockets];
    this.sockets.clear();
    open.forEach((socket) => { this.leave(socket); socket.drop(); });
  }
  comeBack() { this.up = true; }

  // What a device asked to have written once it is gone (`onDisconnect`), by the rules as
  // they stand then. Here at once; a real server first waits to be sure, up to a minute.
  leave(socket) {
    socket.last.splice(0).forEach(({ path, patch }) => this.take(this.auth, path, patch));
  }

  accept(socket) {
    if (!this.up) { socket.drop(); return; }
    this.sockets.add(socket);
    socket.onopen?.();
    this.tell(socket, { t: "c", d: { t: "h", d: { ts: this.now(), v: "5", h: this.host, s: "memory" } } });
  }

  // In order, whatever `latency` was changed to in between, and through a sleep, which moves
  // the clock and leaves what is on its way its old wait: each wait that ends hands over the
  // OLDEST message still on its way.
  tell(socket, message) {
    socket.onItsWay.push(JSON.stringify(message));
    socket.nextAt = Math.max(socket.nextAt + this.gap, Date.now() + this.latency);
    setTimeout(() => {
      const text = socket.onItsWay.shift();
      if (this.sockets.has(socket)) socket.onmessage?.({ data: text });
    }, socket.nextAt - Date.now());
  }

  // ── What the SDK asks ──────────────────────────────────────────────────────
  hear(socket, message) {
    if (!this.sockets.has(socket)) return;
    if (message.t === "c") {
      if (message.d.t === "p") this.tell(socket, { t: "c", d: { t: "o", d: null } });
      return;
    }
    const { r, a, b } = message.d;
    const answer = (body) => this.tell(socket, { t: "d", d: { r, b: body } });
    if (a === "s" || a === "unauth") { answer({ s: "ok", d: "" }); return; }
    if (a === "n") { socket.listens.delete(b.p + "|" + (b.t || "")); answer({ s: "ok", d: "" }); return; }
    if (a === "q" || a === "g") {
      const keys = keysOf(b.p);
      const query = hasQuery(b.q) ? b.q : null;
      if (query && !indexesAt(keys).includes(query.i)) throw new Error("memory-server: the rules have no .indexOn " + query.i + " for /" + b.p + ", so Firebase would send every row");
      if (!mayRead(this.tree, keys, this.auth, this.now())) { answer(refused); return; }
      const listen = { path: b.p, query, tag: b.t };
      if (a === "g") { answer({ s: "ok", d: this.seen(listen) }); return; }
      socket.listens.set(b.p + "|" + (b.t || ""), listen);
      this.push(socket, listen);
      answer({ s: "ok", d: {} });
      return;
    }
    if (a === "o" || a === "om") {
      const patch = a === "o" ? { "": b.d } : b.d;
      if (!this.allows(this.auth, b.p, patch).ok) { answer(refused); return; }
      socket.last.push({ path: b.p, patch });
      answer({ s: "ok", d: "" });
      return;
    }
    if (a === "oc") {
      socket.last = socket.last.filter((w) => !within(keysOf(b.p), keysOf(w.path)));
      answer({ s: "ok", d: "" });
      return;
    }
    if ((a === "p" || a === "m") && b.h === undefined) {
      const patch = a === "p" ? { "": b.d } : b.d;
      answer(this.take(this.auth, b.p, patch) ? { s: "ok", d: "" } : refused);
      return;
    }
    throw new Error("memory-server: the SDK asked for something this server does not do yet: " + JSON.stringify(message.d));
  }

  // One write, all of it or none: every path it names has to pass.
  allows(auth, path, patch) {
    const now = this.now();
    const paths = Object.keys(patch).map((k) => keysOf(path).concat(keysOf(k)));
    const after = Object.keys(patch).reduce((tree, k, i) => writeAt(tree, paths[i], stored(patch[k], now)), this.tree);
    return { paths, after, ok: paths.every((keys) => mayWrite(this.tree, after, keys, auth, now)) };
  }
  take(auth, path, patch) {
    const { paths, after, ok: allowed } = this.allows(auth, path, patch);
    const names = paths.map((keys) => keys.join("/"));
    const ok = allowed && !this.refuse?.(names);
    this.writes.push({ uid: auth && auth.uid, paths: names, ok });
    if (ok) { this.tree = after; this.publish(paths); }
    return ok;
  }

  publish(paths) {
    this.sockets.forEach((socket) => socket.listens.forEach((listen) => {
      const at = keysOf(listen.path);
      if (paths.some((keys) => within(at, keys) || within(keys, at))) this.push(socket, listen);
    }));
  }
  seen({ path, query }) { return query ? queryAnswer(this.read(path), query) : this.read(path); }
  // The SDK numbers a listener that has a query, and knows its answers by the number.
  push(socket, listen) {
    this.tell(socket, { t: "d", d: { a: "d", b: { p: listen.path, d: this.seen(listen), ...(listen.tag && { t: listen.tag }) } } });
  }

  // ── Another device ─────────────────────────────────────────────────────────
  device(uid, email = uid + "@test") {
    const write = (path, patch) => {
      if (!this.take({ uid, token: { email } }, path, patch)) {
        throw new Error("the rules refuse " + uid + "'s write to " + Object.keys(patch).map((k) => path + "/" + k).join(", "));
      }
    };
    return {
      update: write,
      // One child of a stamped collection (`bookings`, `vouchers`), changed from what is
      // stored now; `null` deletes it, and a new id creates it.
      change: (path, id, fields) => {
        const was = this.read(path + "/" + id);
        const at = (was && was.updatedAt) || 0;
        write(path, { [id]: fields && { ...was, ...fields, updatedAt: Math.max(Date.now(), at + 1), baseUpdatedAt: at } });
      },
      // A whole node with its `<name>Rev`, the pair the rules tie together.
      replace: (path, value) => write("", { [path]: value, [path + "Rev"]: (this.read(path + "Rev") || 0) + 1 }),
    };
  }
}

// The SDK names its query object on every `get`, an empty one for "all of it".
const hasQuery = (q) => !!q && Object.keys(q).length > 0;

// ── The socket ───────────────────────────────────────────────────────────────
// What the SDK's browser build takes for the page's `WebSocket`. A long message comes in
// pieces, their count first; a lone "0" is its keep-alive.
export class MemorySocket {
  constructor(url) {
    const host = new URL(url).host;
    this.server = servers.get(host);
    if (!this.server) throw new Error("memory-server: refused to open a real connection to " + host);
    this.listens = new Map();
    this.last = [];
    this.nextAt = 0;
    this.onItsWay = [];
    this.pieces = null;
    setTimeout(() => { if (!this.gone) this.server.accept(this); }, this.server.latency);
  }
  send(text) {
    if (this.pieces) {
      this.pieces.got.push(text);
      if (this.pieces.got.length < this.pieces.count) return;
      text = this.pieces.got.join("");
      this.pieces = null;
    } else if (/^\d{1,6}$/.test(text)) {
      if (Number(text) > 0) this.pieces = { count: Number(text), got: [] };
      return;
    }
    const message = JSON.parse(text);
    setTimeout(() => this.server.hear(this, message), this.server.latency);
  }
  close() {
    this.gone = true;
    if (this.server.sockets.delete(this)) this.server.leave(this);
  }
  drop() { this.gone = true; this.onclose?.(); }
}
