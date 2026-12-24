// tests/e2e/booking.spec.js — v19.3.0 (#14): a booking made, and one edited on two devices.
import { test, expect, party, answer, block, dialog, message, setStatus, DAY } from "./rig.js";

test("a new booking is on the server, on a table, and on the other device", async ({ place, device }) => {
  const page = await device();
  const other = await device("ben");
  await page.getByRole("button", { name: "+ New" }).click();
  const form = dialog(page, "New booking");
  await form.getByLabel("Customer name").fill("Ariadna Puig");
  await form.getByLabel("Phone number").fill("612345678");
  await form.getByLabel("Time").fill("20:00");
  await form.getByRole("button", { name: "Increase number of guests" }).click();
  await form.getByLabel("Notes").fill("By the window");
  await form.getByRole("button", { name: "Save booking" }).click();
  // A number with no country is asked about, once.
  await form.getByRole("alert").getByRole("button", { name: "+34" }).click();
  await expect(form).toHaveCount(0);
  await expect(message(page, "Booking saved.")).toBeVisible();
  await expect(block(other, "Ariadna Puig")).toBeVisible();

  const [made, ...rest] = await place.bookings();
  expect(rest).toEqual([]);
  expect(made).toMatchObject({ name: "Ariadna Puig", date: DAY, time: "20:00", size: 3, status: "confirmed", notes: "By the window", baseUpdatedAt: 0 });
  expect(made.phone.replace(/\s/g, "")).toBe("+34612345678");
  expect(made.tables.length).toBeGreaterThan(0);
});

test("an edit saved after another device seated the party keeps both", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "18:00", tables: ["3"] }) } });
  const page = await device();
  const other = await device("ben");
  await block(page, "Ariadna Puig").click();
  const form = dialog(page, "Edit booking");
  await form.getByLabel("Notes").fill("Cake at ten");
  await setStatus(other, "Ariadna Puig", "seated");
  // The open form follows, and says whose change it was.
  await expect(form.getByRole("status").filter({ hasText: "Status: seated" })).toBeVisible();
  await expect(form.getByRole("status").filter({ hasText: "ben" })).toContainText("Confirmed → Seated");
  await form.getByRole("button", { name: "Save booking" }).click();
  await expect(form).toHaveCount(0);
  await expect.poll(() => place.read("bookings/a")).toMatchObject({ status: "seated", notes: "Cake at ten", tables: ["3"] });
});

test("the same field changed on both devices is asked about, and the answer is what is stored", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "20:00", tables: ["9"] }) } });
  const page = await device();
  const other = await device("ben");
  const guests = async (p, more) => {
    await block(p, "Ariadna Puig").click();
    for (let i = 0; i < more; i++) await dialog(p, "Edit booking").getByRole("button", { name: "Increase number of guests" }).click();
  };
  await guests(page, 1);
  await guests(other, 2);
  await dialog(other, "Edit booking").getByRole("button", { name: "Save booking" }).click();
  await expect.poll(async () => (await place.read("bookings/a")).size).toBe(4);
  await dialog(page, "Edit booking").getByRole("button", { name: "Save booking" }).click();
  const ask = dialog(page, "Changed on another device too");
  await expect(ask.getByRole("row", { name: /guests/i })).toContainText("4");
  await answer(ask.getByRole("button", { name: "Save mine" }));
  await expect.poll(async () => (await place.read("bookings/a")).size).toBe(3);
});
