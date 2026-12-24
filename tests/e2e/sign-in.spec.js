// tests/e2e/sign-in.spec.js — v19.3.0 (#14): the way in and the way out.
import { test, expect, party, block, openWindow, ready, signIn } from "./rig.js";

test("a wrong password is refused, the right one opens the restaurant, and Log out closes it", async ({ place, newDevice }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { tables: ["3"] }) } });
  const page = await newDevice();
  await signIn(page, "not-it");
  await expect(page.getByRole("alert")).toHaveText("Invalid email or password.");
  await signIn(page);
  await ready(page);
  await expect(block(page, "Ariadna Puig")).toBeVisible();

  await page.getByRole("button", { name: "Connected to the server" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByLabel("Password")).toBeVisible();
  await expect(page.getByText("Ariadna Puig")).toHaveCount(0);
});

test("the device keeps the sign-in: the app opened again asks nobody", async ({ device }) => {
  const page = await device();
  await page.close();
  const again = await openWindow(page);
  await expect(again.getByRole("button", { name: "Connected to the server" })).toBeVisible();
  await expect(again.getByLabel("Password")).toHaveCount(0);
});
