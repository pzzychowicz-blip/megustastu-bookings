// tests/e2e/offline.spec.js — v19.3.0 (#1, #14): nothing made offline is lost.
import { test, expect, party, block, dialog, message, answer, logIn, openWindow, setStatus } from "./rig.js";

const kept = (page) => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mgt-unsent:")).length);
const strip = (page) => page.getByRole("region", { name: "Notifications" });
async function cut(page) {
  await page.line.cut();
  await expect(page.getByRole("button", { name: "Lost connection to the server" })).toBeVisible();
}
async function book(page, name) {
  await page.getByRole("button", { name: "+ New" }).click();
  const form = dialog(page, "New booking");
  await form.getByLabel("Customer name").fill(name);
  await form.getByLabel("Time").fill("20:00");
  await form.getByRole("button", { name: "Save booking" }).click();
  await expect(form).toHaveCount(0);
}

test("booked offline, the app closed, opened again and reconnected: it arrives", async ({ place, device }) => {
  const page = await device();
  await cut(page);
  await book(page, "Ariadna Puig");
  await expect(message(page, "Saved on this device, not sent yet.")).toBeVisible();
  await expect(strip(page)).toContainText("1 change is saved on this device");
  expect([await kept(page), await place.bookings()]).toEqual([1, []]);

  // The app closed and opened again with the database still out of reach, then the wifi back.
  await page.close();
  const again = await openWindow(page, { connected: false });
  await expect(strip(again)).toContainText("1 change is saved on this device");
  expect(await place.bookings()).toEqual([]);
  await again.line.mend();
  await expect(message(again, "Connected again. 1 change sent.")).toBeVisible();
  await expect(block(again, "Ariadna Puig")).toBeVisible();
  expect((await place.bookings()).map((b) => [b.name, b.time])).toEqual([["Ariadna Puig", "20:00"]]);
  await expect.poll(() => kept(again)).toBe(0);
});

test("an edit made offline goes in beside what another device did meanwhile", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "18:00", tables: ["3"] }) } });
  const page = await device();
  const other = await device("ben");
  await cut(page);
  await block(page, "Ariadna Puig").click();
  const form = dialog(page, "Edit booking");
  await form.getByLabel("Notes").fill("Cake at ten");
  await form.getByRole("button", { name: "Save booking" }).click();
  await expect(form).toHaveCount(0);
  await setStatus(other, "Ariadna Puig", "seated");
  await expect.poll(async () => (await place.read("bookings/a")).status).toBe("seated");
  await page.line.mend();
  await expect(message(page, "Connected again. 1 change sent.")).toBeVisible();
  expect(await place.read("bookings/a")).toMatchObject({ status: "seated", notes: "Cake at ten", tables: ["3"] });
});

// The server refuses both, one answer after the other, and each was tried again too soon.
test("two changes to one party made offline, and one on another device meanwhile: all three stand", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "18:00", tables: ["3"] }) } });
  const page = await device(), other = await device("ben");
  const write = async (p, label, text) => {
    await block(p, "Ariadna Puig").click();
    const form = dialog(p, "Edit booking");
    await form.getByLabel(label).fill(text);
    await form.getByRole("button", { name: "Save booking" }).click();
    await expect(form).toHaveCount(0);
  };
  await cut(page);
  await write(page, "Notes", "Cake at ten");
  await setStatus(page, "Ariadna Puig", "seated");
  await write(other, "Deposit", "20");
  await expect.poll(async () => (await place.read("bookings/a")).deposit).toBe(20);
  await page.line.mend();
  await expect(message(page, "Connected again. 2 changes sent.")).toBeVisible();
  expect(await place.read("bookings/a")).toMatchObject({ status: "seated", notes: "Cake at ten", deposit: 20 });
  await expect(page.getByText(/Couldn't save/)).toHaveCount(0);
});

// Each window holds a Web Lock for as long as it lives, which the hook tests can only
// stand in for: here they are the browser's own. The second window has the connection the
// first has lost, so it could send the change at any moment, and may only once it is alone.
test("two windows on one device: a change waits for the window that made it, and goes from the other once that one closes", async ({ place, device }) => {
  const page = await device();
  const second = await openWindow(page);
  await cut(page);
  await book(page, "Ariadna Puig");
  expect(await kept(page)).toBe(1);
  // It looks once a second (`useOutbox`), and leaves what another window holds.
  await second.waitForTimeout(3000);
  expect([await place.bookings(), await kept(second)]).toEqual([[], 1]);

  await page.close();
  // It leaves such a change alone for a quarter of a minute (`LEAVE_MS`), so the clock is
  // moved on. At each look, because the closed window's lock is let go a moment later.
  await expect.poll(async () => {
    await second.clock.fastForward("00:16");
    return (await place.bookings()).map((b) => b.name);
  }, { intervals: [500] }).toEqual(["Ariadna Puig"]);
  await expect(block(second, "Ariadna Puig")).toBeVisible();
  await expect.poll(() => kept(second)).toBe(0);
  await expect(second.getByText(/Couldn't save/)).toHaveCount(0);
});

// The SDK holds an unsent write in the page's memory, and sent it as whoever signed in next.
test("logged out with a change not sent, and somebody else in before the connection is back: it is gone, as it was said", async ({ place, device, newDevice }) => {
  await newDevice("ben");
  const page = await device();
  await cut(page);
  await book(page, "Ariadna Puig");
  await page.getByRole("button", { name: "Lost connection to the server" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await answer(dialog(page, "Not sent yet").getByRole("button", { name: "Log out" }));
  await expect(page.getByLabel("Password")).toBeVisible();
  expect(await kept(page)).toBe(0);

  page.who = "ben";
  await logIn(page);
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await page.line.mend();
  await expect(page.getByRole("button", { name: "Connected to the server" })).toBeVisible();
  await book(page, "Biel Roca");
  await expect.poll(async () => (await place.bookings()).map((b) => b.name)).toEqual(["Biel Roca"]);
});

// The other window of the device holds the change in ITS memory, where Log out was not pressed.
test("logged out in one window, the change of the other goes with it", async ({ place, device, newDevice }) => {
  await newDevice("ben");
  const page = await device();
  const second = await openWindow(page);
  for (const w of [page, second]) await expect(w.getByRole("button", { name: "Connected to the server" })).toBeVisible();
  await cut(page);
  await cut(second);
  await book(second, "Ariadna Puig");
  await page.getByRole("button", { name: "Lost connection to the server" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await answer(dialog(page, "Not sent yet").getByRole("button", { name: "Log out" }));
  for (const w of [page, second]) await expect(w.getByLabel("Password")).toBeVisible();

  page.who = "ben";
  await logIn(page);
  for (const w of [page, second]) await expect(w.getByLabel("Password")).toHaveCount(0);
  await second.line.mend();
  await page.line.mend();
  for (const w of [page, second]) await expect(w.getByRole("button", { name: "Connected to the server" })).toBeVisible();
  await book(second, "Biel Roca");
  await expect.poll(async () => (await place.bookings()).map((b) => b.name)).toEqual(["Biel Roca"]);
});
