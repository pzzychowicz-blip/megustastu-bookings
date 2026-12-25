// tests/e2e/midnight.spec.js — v19.3.0 (#3, #14): the day turns under an open app.
import { test, expect, party, at, block, dialog, DAY } from "./rig.js";

const NEXT = "2027-06-17";
test.use({ now: at("23:59") });
const viewed = (page) => page.getByLabel("Viewed date");

test("at midnight the screen goes on to the new day, and a new booking is dated on it", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { date: NEXT, time: "20:00", tables: ["3"] }) } });
  const page = await device();
  await expect(viewed(page)).toHaveValue(DAY);
  await page.clock.fastForward("02:00");
  await expect(viewed(page)).toHaveValue(NEXT);
  await expect(block(page, "Ariadna Puig")).toBeVisible();
  await page.getByRole("button", { name: "+ New" }).click();
  await expect(dialog(page, "New booking").getByLabel("Date")).toHaveValue(NEXT);
});

test("a form open over midnight keeps its day and says it is past, and the screen goes on once it is closed", async ({ device }) => {
  const page = await device();
  await page.getByRole("button", { name: "+ New" }).click();
  const form = dialog(page, "New booking");
  await expect(form.getByLabel("Date")).toHaveValue(DAY);
  await page.clock.fastForward("02:00");
  await expect(form.getByText("This date is in the past")).toBeVisible();
  await expect(viewed(page)).toHaveValue(DAY);
  await form.getByRole("button", { name: "Back" }).click();
  await expect(form).toHaveCount(0);
  await expect(viewed(page)).toHaveValue(NEXT);
});

// The bookings reach the page before the opening hours do, and until then every day closes
// at 22:00 (v19.2.1).
test.describe("a night that closes at one", () => {
  test.use({ now: at("22:30") });
  test("the app opened late leaves everybody at their tables", async ({ place, device }) => {
    const days = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: 13, close: 25, closed: false }]));
    await place.seed({ settings: { operatingHours: { days } }, bookings: { a: party("a", "Ariadna Puig", { time: "21:30", duration: 120, status: "seated", tables: ["3"] }) } });
    const page = await device();
    await expect(block(page, "Ariadna Puig")).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await place.bookings()).toMatchObject([{ status: "seated", duration: 120 }]);
  });
});
