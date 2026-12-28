// tests/e2e/keyboard.spec.js — v19.3.2 (Patryk): the app without a mouse. Not one press in
// here comes from a pointer, once the tablet is signed in.
import { test, expect, party, answer, block, dialog, finger, message } from "./rig.js";

const three = {
  a: party("a", "Ariadna Puig", { time: "18:00", tables: ["3"] }),
  b: party("b", "Ben Soler", { time: "20:00", tables: ["3"] }),
  c: party("c", "Carla Font", { time: "18:30", tables: ["5"] }),
};
const has = (page, name) => expect(block(page, name)).toBeFocused();
const status = (place, id) => expect.poll(async () => (await place.read("bookings/" + id)).status);

test("a party is found, seated and completed with keys, and U takes a cancel back", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  await expect(block(page, "Carla Font")).toBeVisible();
  // Row by row, left to right, and it stops at the last.
  for (const name of ["Ariadna Puig", "Ben Soler", "Carla Font", "Carla Font"]) { await k.press("ArrowDown"); await has(page, name); }
  await k.press("ArrowUp"); await k.press("ArrowUp"); await has(page, "Ariadna Puig");
  // The ring is round the whole block: the button inside it is clipped, and shows none.
  expect(await block(page, "Ariadna Puig").evaluate((el) => getComputedStyle(el.closest("[data-bk]")).outlineStyle)).toBe("solid");
  await k.press("s");
  await status(place, "a").toBe("seated");
  await has(page, "Ariadna Puig");
  await k.press("c");
  await status(place, "a").toBe("completed");

  await k.press("ArrowDown"); await has(page, "Ben Soler");
  await k.press("Shift+C");
  const ask = page.getByRole("dialog");
  await expect(ask).toBeVisible();
  await page.waitForTimeout(700);
  await page.getByRole("dialog").getByRole("button", { name: /^(Yes|Cancel booking|Confirm)/ }).first().press("Enter");
  await status(place, "b").toBe("cancelled");
  await expect(message(page, /cancelled/i).first()).toBeVisible();
  await k.press("u");
  await status(place, "b").toBe("confirmed");
});

test("Esc lets a booking go, and S and D are the Summary and today again", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  await k.press("ArrowDown"); await has(page, "Ariadna Puig");
  await k.press("Escape");
  await expect(block(page, "Ariadna Puig")).not.toBeFocused();
  await k.press("s");
  await expect(page.getByRole("button", { name: /Hide/ }).first()).toBeVisible();
  await k.press("ArrowRight");
  await expect(page.getByRole("button", { name: "Today", exact: true })).toBeVisible();
  await k.press("d");
  await expect(page.getByRole("button", { name: "Today", exact: true })).toHaveCount(0);
  await status(place, "a").toBe("confirmed");
});

test("Q opens the status card, whose buttons the arrows go round, and gives the focus back", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  await k.press("ArrowDown"); await k.press("q");
  const seated = page.getByRole("button", { name: "seated", exact: true });
  await expect(seated).toBeFocused();
  await k.press("ArrowUp"); await expect(page.getByRole("button", { name: "cancelled", exact: true })).toBeFocused();
  await k.press("Tab"); await expect(seated).toBeFocused();
  await k.press("d");                                   // not the view behind it
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await k.press("Escape"); await has(page, "Ariadna Puig");
  await k.press("q"); await expect(seated).toBeFocused();
  await k.press("Enter");
  await status(place, "a").toBe("seated");
  await has(page, "Ariadna Puig");
});

test("K blocks the selected booking's table, or one picked by its name", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  await k.press("ArrowDown"); await k.press("k");
  await expect(page.getByRole("dialog")).toContainText("3");
  await k.press("Escape"); await has(page, "Ariadna Puig");
  await k.press("Escape"); await k.press("k");
  const name = (id) => page.getByRole("button", { name: id + ", block this table", exact: true });
  await expect(name("1")).toBeFocused();
  await k.press("ArrowDown"); await expect(name("2")).toBeFocused();
  await k.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: /^Block/ }).last().press("Enter");
  await expect.poll(async () => JSON.stringify(await place.read("tableBlocks"))).toContain('"tableId":"2"');
});

test("the rows, the width and the Plan's time answer their keys", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  const tall = async () => Math.round((await block(page, "Ariadna Puig").evaluate((el) => el.closest("[data-bk]").offsetHeight)));
  await expect(block(page, "Ariadna Puig")).toBeVisible();
  const was = await tall();
  await k.press("Shift+Equal"); await k.press("Shift+Equal");
  await expect.poll(tall).toBeGreaterThan(was + 3);
  const more = await tall();
  await k.press("Shift+Minus");
  await expect.poll(tall).toBeLessThan(more);
  await k.press("Shift+Digit0");
  await expect.poll(tall).toBeLessThan(was);     // every table on this short screen
  await k.press("Shift+Digit0");
  await expect.poll(tall).toBe(was);             // and the normal height again

  await k.press("p");
  await expect(page.getByText("18:00", { exact: true }).first()).toBeVisible();
  await k.press("."); await k.press(".");
  await expect(page.getByText("18:30", { exact: true }).first()).toBeVisible();
  await k.press("ArrowDown");
  await expect(page.getByRole("button", { name: /^Table 1,/ })).toBeFocused();
  await expect(page.getByRole("button", { name: /^Table 5, Carla Font/ })).toBeVisible();
});

test("V splits the screen and closes it, and G, H, J and ⇧P open what they name", async ({ place, device }) => {
  await place.seed({ bookings: { ...three, d: party("d", "Dora Vila", { time: "19:00", tables: [] }) } });
  const page = await device(), k = page.keyboard;
  await expect(block(page, "Ariadna Puig")).toBeVisible();
  await k.press("v");
  const down = page.getByRole("button", { name: "Top and bottom" });
  await expect(page.getByText("How should it split?")).toBeVisible();
  while (!(await down.evaluate((el) => el === document.activeElement))) await k.press("ArrowRight");
  await k.press("Enter");
  await expect(page.getByRole("button", { name: "List", exact: true }).last()).toBeFocused();
  await k.press("Enter");
  await expect(page.getByRole("button", { name: "Leave split view" })).toBeVisible();
  await k.press("v");
  await expect(page.getByRole("button", { name: "Leave split view" })).toHaveCount(0);

  await k.press("g"); await expect(dialog(page, /Waitlist/)).toBeVisible(); await k.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await k.press("Shift+P"); await expect(dialog(page, /Print/)).toBeVisible(); await k.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const lid = page.getByRole("button", { name: /^(Expand|Collapse) notifications$/ });
  const open = await lid.getAttribute("aria-expanded");
  await k.press("j");
  await expect(lid).toBeFocused();
  await expect(lid).toHaveAttribute("aria-expanded", open === "true" ? "false" : "true");
  await k.press("h"); await expect(page.getByRole("dialog")).toBeVisible();
});

// ── What the review of v19.3.2 found ─────────────────────────────────────────
for (const first of ["", " after Q has opened one too"]) test("a card opened by a hold on the Plan is not pressed by the finger lifting," + (first || " the first time"), async ({ place, device }) => {
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "18:00", tables: ["1"] }) } });
  const page = await device(), k = page.keyboard;
  await k.press("p");
  const table = page.getByRole("button", { name: /^Table 1, Ariadna Puig/ });
  await expect(table).toBeVisible();
  const seated = page.getByRole("button", { name: "seated", exact: true });
  if (first) {
    await k.press("ArrowDown"); await k.press("q");
    await expect(seated).toBeFocused();
    await k.press("Escape"); await expect(seated).toHaveCount(0);
  }
  const at = await table.boundingBox(), f = await finger(page);
  await f.down(at.x + at.width / 2, at.y + at.height / 2);
  await expect(seated).toBeVisible();
  await f.up();
  await page.waitForTimeout(600);
  await expect(seated).toBeVisible();
  await status(place, "a").toBe("confirmed");
  await seated.tap();                                   // and the next press is a press
  await status(place, "a").toBe("seated");
});

test("in a split the keys stay with the side worked in when a form closes, and a Tab takes them across", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  await expect(block(page, "Ariadna Puig")).toBeVisible();
  await k.press("v");
  await page.getByRole("button", { name: "Top and bottom" }).press("Enter");
  await page.getByRole("button", { name: "List", exact: true }).last().press("Enter");
  const side = (name) => page.getByRole("group", { name: "View" }).getByRole("button", { name, exact: true });
  const card = page.getByRole("listitem").filter({ hasText: "Carla Font" });
  await card.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await k.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card).toBeFocused();
  await expect(side("list")).toHaveAttribute("aria-current", "true");
  await block(page, "Ariadna Puig").click();             // a press here leaves the focus on the card
  await expect(page.getByRole("dialog")).toBeVisible();
  await k.press("Escape"); await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.waitForTimeout(400);
  await expect(side("timeline")).toHaveAttribute("aria-current", "true");
  await card.focus();
  await k.press("Tab");
  await expect(side("list")).toHaveAttribute("aria-current", "true");
});

test("U does nothing while another message stands where Undo was", async ({ place, device }) => {
  await place.seed({ bookings: three });
  const page = await device(), k = page.keyboard;
  await k.press("ArrowDown"); await has(page, "Ariadna Puig");
  await k.press("Shift+C");
  await answer(page.getByRole("dialog").getByRole("button", { name: /^(Yes|Cancel booking|Confirm)/ }).first());
  await status(place, "a").toBe("cancelled");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeVisible();
  await k.press("Shift+D");                             // Automatic dark mode refuses it, in the same place
  await expect(message(page, /Dark mode follows this device/)).toBeVisible();
  await expect(undo).toHaveCount(0);
  await k.press("u");
  await page.waitForTimeout(500);
  await status(place, "a").toBe("cancelled");
});
