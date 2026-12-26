// tests/e2e/late-taps.spec.js — v19.3.1: a button pressed with no connection, and what
// another tablet has made of the party by the time there is one again. Every button against
// every such change is tests/late-taps.test.js; here are the two that did harm, and the
// delete that is right, on the browser's own socket and Firebase's own order of answers.
import { test, expect, party, block, dialog, message, answer, hold, setStatus } from "./rig.js";

const NAME = "Ariadna Puig";
const strip = (page) => page.getByRole("region", { name: "Notifications" });
const pill = (page) => page.getByText("Booking deleted · not sent yet");

// Two tablets, a party due half an hour ago, and this one's connection cut.
async function apart(place, device) {
  await place.seed({ bookings: { a: party("a", NAME, { time: "17:30", tables: ["3"] }), b: party("b", "Ben Soler", { time: "18:00", tables: ["4"] }) } });
  const page = await device(), other = await device("ben");
  await page.line.cut();
  await expect(page.getByRole("button", { name: "Lost connection to the server" })).toBeVisible();
  return { page, other };
}
async function remove(page) {
  await block(page, NAME).click();
  await dialog(page, "Edit booking").getByRole("button", { name: /more/i }).first().click();
  await page.getByRole("menuitem", { name: /delete/i }).click();
  await answer(page.getByRole("dialog").last().getByRole("button", { name: /delete/i }).last());
  await expect(block(page, NAME)).toHaveCount(0);
}
async function sitsDown(place, other) {
  await setStatus(other, NAME, "seated");
  await expect.poll(async () => (await place.read("bookings/a")).status).toBe("seated");
}
// At her table on both tablets, and in the database.
async function stillSeated(place, page, other) {
  for (const p of [page, other]) await expect(block(p, NAME)).toHaveAccessibleName(/seated/i);
  expect(await place.read("bookings/a")).toMatchObject({ status: "seated", tables: ["3"] });
}

test("No show with no connection, and she sits down on another tablet: she stays at her table", async ({ place, device }) => {
  const { page, other } = await apart(place, device);
  await hold(page, NAME);
  await page.getByRole("button", { name: /no show/i }).last().click();
  await expect(block(page, NAME)).toHaveCount(0);
  await sitsDown(place, other);
  await page.line.mend();
  await expect(strip(page)).toContainText(/Ariadna Puig, 1[78]:\d\d: status stayed Seated, because ben changed it too\. Your Cancelled was not saved\./);
  await stillSeated(place, page, other);
});

test("deleted with no connection, and she sits down on another tablet: she stays at her table", async ({ place, device }) => {
  const { page, other } = await apart(place, device);
  await sitsDown(place, other);
  await remove(page);
  await expect(pill(page)).toBeVisible();
  await page.line.mend();
  await expect(strip(page)).toContainText(/Ariadna Puig, 1[78]:\d\d was not deleted: the booking was changed on another device since\./);
  await expect(pill(page)).toHaveCount(0);
  await stillSeated(place, page, other);
});

test("deleted with no connection, and nobody touched her: gone from both, with what was tapped after it", async ({ place, device }) => {
  const { page, other } = await apart(place, device);
  await remove(page);
  await setStatus(page, "Ben Soler", "seated");
  expect(Object.keys(await place.read("bookings"))).toEqual(["a", "b"]);
  await page.line.mend();
  await expect(message(page, "Connected again. 2 changes sent.")).toBeVisible();
  await expect.poll(async () => (await place.bookings()).map((b) => [b.name, b.status])).toEqual([["Ben Soler", "seated"]]);
  for (const p of [page, other]) await expect(block(p, NAME)).toHaveCount(0);
  await expect(page.getByText(/Couldn't save|was not/)).toHaveCount(0);
});
