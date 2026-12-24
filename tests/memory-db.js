// tests/memory-db.js — v19.3.0 (#14)
//
// What a test that runs a saving hook imports: the real Firebase SDK, connected to
// tests/memory-server.js. A test file opts in with these two lines, and then every
// `firebase/database` and `src/firebase` under it is the one here:
//
//   vi.mock("firebase/database", async () => (await import("./memory-db.js")).sdk);
//   vi.mock("../src/firebase", async () => (await import("./memory-db.js")).firebase);
//
// **Nothing here can reach a real database.** The SDK's socket is MemorySocket, which
// throws for any host it did not make, and `src/firebase.js`, which holds the DEV and PROD
// addresses, is never loaded.
//
// The SDK is loaded from its BROWSER build by file: the one Node picks brings a socket of
// its own. It takes the page's `WebSocket` once, as it loads, so the global is set first.

import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { initializeApp, deleteApp } from "firebase/app";
import { MemoryServer, MemorySocket } from "./memory-server.js";

globalThis.WebSocket = MemorySocket;
const build = resolve(dirname(fileURLToPath(import.meta.url)), "../node_modules/@firebase/database/dist/index.esm.js");
export const sdk = { ...(await import(/* @vite-ignore */ pathToFileURL(build).href)) };
sdk.forceWebSockets();   // as src/firebase.js does, for its reason

let app = null;
const others = [];
let made = 0;

// A fresh database and one device on it, signed in as `uid` (null: signed out).
export function openDb({ uid = "u1", email = "staff@test" } = {}) {
  const host = "db" + (++made) + ".memory.invalid";
  const server = new MemoryServer(host, uid && { uid, token: { email } });
  app = initializeApp({ databaseURL: "https://" + host }, "memory-" + made);
  firebase.db = sdk.getDatabase(app);
  return server;
}
// The page closed and opened again: the SDK starts with nothing, so whatever it had not
// sent is gone, and the server is the one it was.
export async function reopenDb(server) {
  const was = app;
  app = null;
  await deleteApp(was);
  app = initializeApp({ databaseURL: "https://" + server.host }, "memory-" + (++made));
  firebase.db = sdk.getDatabase(app);
}
// A second connection to the same server, for what only another one can see: this device
// gone. It is signed in as the first; another person's writes are `server.device(uid)`.
export function secondDb(server) {
  others.push(initializeApp({ databaseURL: "https://" + server.host }, "memory-" + (++made)));
  return sdk.getDatabase(others[others.length - 1]);
}
export async function closeDb(server) {
  server.close();
  for (const other of others.splice(0)) await deleteApp(other);
  const was = app;
  app = null;
  firebase.db = null;
  if (was) await deleteApp(was);
}

// The wifi going and coming back, as the page hears it: the SDK drops its connection on the
// first and tries again at once on the second. `server.goDown()` / `comeBack()` alone is
// the other way it happens, a connection that dies with the wifi still up: nobody is told,
// and the SDK tries again on its own delay.
export function wifiOff(server) {
  window.dispatchEvent(new Event("offline"));
  server.goDown();
}
export function wifiOn(server) {
  server.comeBack();
  window.dispatchEvent(new Event("online"));
}

// `src/firebase.js`, as the hooks see it. `db` is read at each use, so a test gets its own.
export const firebase = { db: null, auth: { currentUser: { uid: "u1", email: "staff@test" } }, isDevDb: true };
