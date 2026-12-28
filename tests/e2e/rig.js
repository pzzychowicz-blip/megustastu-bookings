// tests/e2e/rig.js — v19.3.0 (#14): the restaurant, for one browser test.
//
// The real app in a real Chromium, on Firebase's own emulators: real sign-in, real security
// rules, real sockets. Each test gets
//
//   place    a restaurant of its own: an empty database with `database.rules.json` in force.
//            `seed` and `read` are the console, which no rule binds
//   device   a tablet signed in to it, on the test's clock. `device("ben")` is a second one
//
// Nothing here can reach a real project: the page is told where the emulators are by
// src/firebase.js, and the browser cannot resolve any name but this machine's.

import { test as base, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import process from "node:process";
import { booking } from "../memory-cases.js";
import { ARM_GUARD_MS } from "../../src/lib/arm-guard.js";

const DATABASE = "http://127.0.0.1:9000";
const AUTH = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-mgt-bookings/accounts";
const RULES = readFileSync(new URL("../../database.rules.json", import.meta.url), "utf8");
const PASSWORD = "emulator-only";
const OWNER = { authorization: "Bearer owner", "content-type": "application/json" };

export { expect };
export const DAY = "2027-06-16";                      // a Wednesday in summer time
export const at = (time, day = DAY) => new Date(day + "T" + time + ":00+01:00");
export const party = (id, name, more) => booking(id, { name, date: DAY, updatedAt: 100, baseUpdatedAt: 0, ...more });

async function ask(url, options) {
  const answer = await fetch(url, options);
  if (!answer.ok) throw new Error((options.method || "GET") + " " + url + ": " + answer.status + " " + await answer.text());
  return answer.json();
}

// The rules, put in force. An emulator that has only just started answered 404 to one of the
// first three (CI, 2026-12-28), and the flow failed before its page was open. So a 404 HERE is
// asked again, for ten seconds at most. This is the setup: a flow is never tried twice, and
// what `openPlace` asks next is what says the rules are there.
async function putRules(ns) {
  const end = Date.now() + 10000;
  for (;;) {
    const answer = await fetch(DATABASE + "/.settings/rules.json?ns=" + ns, { method: "PUT", headers: OWNER, body: RULES });
    if (answer.ok) return;
    if (answer.status !== 404 || Date.now() > end) throw new Error("the emulator took no rules for " + ns + ": " + answer.status + " " + await answer.text());
    await new Promise((again) => setTimeout(again, 250));
  }
}

// ── The restaurant ───────────────────────────────────────────────────────────
let made = 0;
async function openPlace(worker) {
  const ns = "e2e-" + worker + "-" + process.pid + "-" + (++made);
  const url = (path) => DATABASE + "/" + path + ".json?ns=" + ns;
  await putRules(ns);
  // A database with no rules answers everybody, and every flow would pass on it.
  if ((await fetch(url("bookings"))).status !== 401) throw new Error("the database rules are not in force in " + ns);
  return {
    ns,
    seed: (tree) => ask(url(""), { method: "PATCH", headers: OWNER, body: JSON.stringify(tree) }),
    read: (path) => ask(url(path), { headers: OWNER }),
    bookings: async () => Object.values(await ask(url("bookings"), { headers: OWNER }) || {}),
  };
}

// ── A tablet ─────────────────────────────────────────────────────────────────
// `openWindow(page)` is the app opened once more on the same device: what the device keeps
// is there (its sign-in, localStorage, Web Locks), and nothing a closed page had in memory.
async function openTablet(browser, ns, now) {
  const context = await browser.newContext();
  await context.clock.install({ time: now });
  // src/firebase.js names one database; each test has its own beside it.
  await context.addInitScript((own) => {
    const Real = window.WebSocket;
    window.WebSocket = class extends Real {
      constructor(url, protocols) { super(String(url).replace(/([?&]ns=)[^&]*/, "$1" + own), protocols); }
    };
  }, ns);
  context.wrong = [];
  context.on("weberror", (e) => context.wrong.push(String(e.error())));
  return context;
}
// One window, with a connection of its own to the database. `line.cut()` puts the database
// out of reach while the page itself still loads, which is what an installed app has when
// the wifi is down; `line.mend()` is the wifi back.
async function newWindow(context) {
  const page = await context.newPage();
  let up = true, socket = null;
  await page.routeWebSocket(/127\.0\.0\.1:9000/, async (asked) => {
    if (!up) { await asked.close(); return; }
    asked.connectToServer();
    socket = asked;
  });
  page.line = {
    cut: async () => { up = false; if (socket) await socket.close(); socket = null; },
    // The page is told "online" too, which is what makes the SDK try again at once.
    mend: async () => { up = true; await page.evaluate(() => window.dispatchEvent(new Event("online"))); },
  };
  return page;
}
export async function openWindow(page, { connected = true } = {}) {
  const more = await newWindow(page.context());
  if (!connected) await more.line.cut();
  await more.goto("/");
  if (connected) await ready(more);
  return more;
}

export async function signIn(page, password = PASSWORD) {
  await page.goto("/");
  await logIn(page, password);
}
export async function logIn(page, password = PASSWORD) {
  await page.getByLabel("Email").fill(page.who + "@e2e.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}
// The first read has been answered: before it nothing may be saved.
export const ready = (page) => expect(page.getByRole("main").getByText("Loading bookings…").or(page.getByRole("button", { name: "Connecting to the server" })).or(page.getByLabel("Email"))).toHaveCount(0, { timeout: 20000 });

// ── What a person sees and presses ───────────────────────────────────────────
// By role and name, as a screen reader says it: never by class, place or test id.
export const block = (page, name) => page.getByRole("main").getByRole("button", { name: new RegExp("^" + name + ", ") });
// A message is asked for by its words, inside its live region: the region itself has no
// size, because the message floats over the page.
export const message = (page, words) => page.getByRole("status").getByText(words);
export const dialog = (page, name) => page.getByRole("dialog", { name });
// A question's button. The app ignores a press in the first moment after a question
// appears, so a double tap cannot answer it (`ARM_GUARD_MS`, src/lib/arm-guard.js); nobody has
// read it by then either.
export async function answer(button) {
  await expect(button).toBeVisible();
  await button.page().waitForTimeout(ARM_GUARD_MS + 100);
  await button.click();
}
// Where to press a block: once it stands still, since a notice that is opening moves every
// row under it, and where nothing lies over it. The Undo pill of the save before can, and a
// finger put there pressed Undo (one run in five, v19.3.1). It is up for ten seconds.
export async function standing(page, name) {
  const target = block(page, name);
  let was = null;
  for (let i = 0; i < 150; i++) {
    const at = await target.boundingBox();
    if (was && at && at.x === was.x && at.y === was.y) {
      const free = await target.evaluate((el, box) => {
        const y = box.y + box.height / 2;
        for (let x = box.x + Math.min(30, box.width / 2); x < box.x + box.width; x += 10) if (el.contains(document.elementFromPoint(x, y))) return { x, y };
        return null;
      }, at);
      if (free) return free;
    }
    was = at;
    await page.waitForTimeout(100);
  }
  throw new Error(name + "'s block never stood still with nothing over it");
}
export async function hold(page, name) {
  const at = await standing(page, name);
  const f = await finger(page);
  await f.down(at.x, at.y);
  await page.waitForTimeout(550);
  await f.up();
}
// Held, then its new status pressed on the card.
export async function setStatus(page, name, status) {
  await hold(page, name);
  await page.getByTitle(new RegExp(name)).and(page.getByRole("button", { name: status, exact: true })).click();
}

// ── A finger ─────────────────────────────────────────────────────────────────
// A real touch, through the browser's own input, so the page's `touch-action`, its long
// press and the scroll it must hold back are all in it. `move` takes many small steps, as
// a finger does. How long each hold is comes from the app: the status card after 400ms,
// the drag after 800 (`DRAG_HOLDS`, src/lib/drag-hold.js).
export async function finger(page) {
  const cdp = await page.context().newCDPSession(page);
  let was = null;
  const send = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
  return {
    down: (x, y) => { was = { x, y }; return send("touchStart", [was]); },
    move: async (x, y, steps = 12) => {
      const from = was;
      for (let i = 1; i <= steps; i++) {
        was = { x: from.x + (x - from.x) * i / steps, y: from.y + (y - from.y) * i / steps };
        await send("touchMove", [was]);
        await page.waitForTimeout(16);
      }
    },
    up: () => send("touchEnd", []),
  };
}

const people = new Set();   // whose account this worker has made; the emulator keeps it for the run

export const test = base.extend({
  now: [at("18:00"), { option: true }],
  place: async ({ browserName }, give, info) => { await give(await openPlace(browserName + "-" + info.parallelIndex)); },
  // A tablet with the app not opened yet.
  newDevice: async ({ browser, place, now }, give) => {
    const tablets = [];
    await give(async (who = "ana") => {
      if (!people.has(who)) {
        // Another worker may have made it first, which is refused and just as good.
        await fetch(AUTH, { method: "POST", headers: OWNER, body: JSON.stringify({ localId: who, email: who + "@e2e.test", password: PASSWORD }) });
        people.add(who);
      }
      const context = await openTablet(browser, place.ns, now);
      tablets.push(context);
      const page = await newWindow(context);
      page.who = who;
      return page;
    });
    const wrong = tablets.flatMap((context) => context.wrong);
    for (const context of tablets) await context.close();
    expect(wrong, "errors thrown in a page").toEqual([]);
  },
  // A tablet signed in and loaded: ana's, or whoever is named.
  device: async ({ newDevice }, give) => {
    await give(async (who) => {
      const page = await newDevice(who);
      await signIn(page);
      await ready(page);
      return page;
    });
  },
});
