// tests/e2e/service.spec.js — v19.3.0 (#14): the evening itself, by finger.
import { test, expect, party, answer, block, dialog, finger, message, setStatus } from "./rig.js";

const two = { a: party("a", "Ariadna Puig", { time: "18:00", tables: ["3"] }), b: party("b", "Ben Soler", { time: "18:00", tables: ["5"] }) };

test("two parties seated at once on two devices are both seated", async ({ place, device }) => {
  await place.seed({ bookings: two });
  const [page, other] = [await device(), await device("ben")];
  await Promise.all([setStatus(page, "Ariadna Puig", "seated"), setStatus(other, "Ben Soler", "seated")]);
  for (const p of [page, other]) for (const name of ["Ariadna Puig", "Ben Soler"]) await expect(p.getByRole("button", { name: new RegExp("^" + name + ".*seated$") })).toBeVisible();
  expect((await place.bookings()).map((b) => [b.name, b.status, b.tables.join()])).toEqual([["Ariadna Puig", "seated", "3"], ["Ben Soler", "seated", "5"]]);
});

test("a party for a table that is still taken: the one there is completed, then this one seated", async ({ place, device }) => {
  await place.seed({ bookings: {
    a: party("a", "Ariadna Puig", { time: "16:30", tables: ["3"], status: "seated", _locked: true }),
    b: party("b", "Ben Soler", { time: "18:15", tables: ["3"], _locked: true }),
  } });
  const page = await device();
  await setStatus(page, "Ben Soler", "seated");
  await answer(page.getByRole("dialog").getByRole("button", { name: "Complete them & seat" }));
  await expect.poll(async () => (await place.bookings()).map((b) => b.name + " " + b.status)).toEqual(["Ariadna Puig completed", "Ben Soler seated"]);
});

test("a walk-in is seated on the tables picked for it", async ({ place, device }) => {
  await place.seed({ bookings: two });
  const page = await device();
  await page.getByRole("button", { name: "Walk-in" }).click();
  const form = dialog(page, "Walk-in");
  await expect(form.getByRole("button", { name: "Seat", exact: true })).toBeDisabled();
  await form.getByRole("button", { name: "Increase number of guests" }).click();
  await form.getByRole("button", { name: /^9 cap/ }).click();
  await form.getByRole("button", { name: "Seat", exact: true }).click();
  // Two parties start at this hour already: the kitchen is asked about first.
  await answer(dialog(page, "Kitchen may be busy").getByRole("button", { name: "Confirm" }));
  await expect(form).toHaveCount(0);
  await expect.poll(async () => (await place.bookings()).filter((b) => !two[b.id])).toMatchObject([{ status: "seated", size: 3, tables: ["9"], time: "18:00" }]);
});

async function drag(page, name, right, down) {
  const at = await block(page, name).boundingBox();
  const f = await finger(page);
  const [x, y] = [at.x + 30, at.y + at.height / 2];
  await f.down(x, y);
  await page.waitForTimeout(950);
  await f.move(x + right, y + down);
  await f.up();
}

test("a party dragged to another table goes there, and Undo brings it back with what another device changed", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "20:00", tables: ["3"] }) } });
  const page = await device();
  const at = await block(page, "Ariadna Puig").boundingBox();
  await drag(page, "Ariadna Puig", 0, at.height);   // a block is as tall as its row, so one row down
  await expect(message(page, "Ariadna Puig moved to 4.")).toBeVisible();
  await expect.poll(async () => (await place.read("bookings/a")).tables).toEqual(["4"]);

  const now = await place.read("bookings/a");
  await place.seed({ "bookings/a": { ...now, notes: "Nut allergy", updatedAt: now.updatedAt + 1, baseUpdatedAt: now.updatedAt } });
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => place.read("bookings/a")).toMatchObject({ tables: ["3"], notes: "Nut allergy", time: "20:00" });
});

// Zoomed in, so the row can scroll sideways: the drag has to hold it still.
test("a party dragged sideways goes to that time, on its own table, and the grid stays where it was", async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "19:00", tables: ["3"] }) } });
  const page = await device();
  await page.getByRole("button", { name: "Zoom in" }).click();
  // How far the grid is scrolled, and that it can be: with nothing to scroll this says nothing.
  const scrolled = () => block(page, "Ariadna Puig").evaluate((node) => {
    let at = node.parentElement;
    while (at && !(at.scrollWidth > at.clientWidth + 100 && /auto|scroll/.test(getComputedStyle(at).overflowX))) at = at.parentElement;
    return at ? at.scrollLeft : null;
  });
  await expect.poll(scrolled).not.toBeNull();
  await block(page, "Ariadna Puig").scrollIntoViewIfNeeded();
  const before = await scrolled();
  const { width } = await block(page, "Ariadna Puig").boundingBox();
  await drag(page, "Ariadna Puig", width / 3, 0);   // 90 minutes wide: a third is half an hour
  await expect.poll(() => place.read("bookings/a")).toMatchObject({ time: "19:30", tables: ["3"] });
  expect(await scrolled()).toBe(before);
});

test("a gift voucher attached in the form is spent when the party leaves", async ({ place, device }) => {
  await place.seed({
    bookings: { a: party("a", "Ariadna Puig", { time: "18:00", tables: ["3"], status: "seated" }) },
    vouchers: { MGT4821: { code: "MGT4821", value: 50, remaining: 50, notes: "", status: "open", origin: "manual", issuedAt: 1, issuedBy: "x", updatedAt: 100, baseUpdatedAt: 0 } },
  });
  const page = await device();
  await block(page, "Ariadna Puig").click();
  const form = dialog(page, "Edit booking");
  await form.getByLabel("Gift voucher").fill("MGT4821");
  await form.getByRole("button", { name: "Attach", exact: true }).click();
  await form.getByRole("button", { name: "Save booking" }).click();
  await expect(form).toHaveCount(0);

  await setStatus(page, "Ariadna Puig", "completed");
  const spend = dialog(page, "Voucher");
  await spend.getByRole("spinbutton").fill("20");
  await answer(spend.getByRole("button", { name: "Redeem & complete" }));
  await expect.poll(async () => (await place.read("vouchers/MGT4821")).remaining).toBe(30);
  expect(await place.read("bookings/a")).toMatchObject({ status: "completed", voucherCode: "MGT4821" });
  expect((await place.read("vouchers/MGT4821")).redemptions.a).toMatchObject({ amount: 20, by: "ana@e2e.test" });
});
