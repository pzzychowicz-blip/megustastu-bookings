// tests/e2e/comes-back.spec.js — v19.3.3 (Patryk): the List comes back where it was left.
import { test, expect, party, signIn, ready } from "./rig.js";

const names = ["Ariadna Puig", "Ben Soler", "Carla Font", "Dani Roca", "Eva Mas", "Ferran Gil", "Gemma Pol", "Hugo Vila", "Iris Camps"];
const nine = Object.fromEntries(names.map((name, i) => ["p" + i, party("p" + i, name, { time: "19:00", tables: [String(i + 1)] })]));
// By its key: with the whole page scrolling the buttons have gone up with the header, and
// whoever goes back to them leaves the List at its top.
const byKey = (page, name) => page.keyboard.press(name[0].toLowerCase());
const view = (page, name) => page.getByRole("group", { name: "View" }).getByRole("button", { name }).click();
const card = (page, name) => page.getByRole("main").getByRole("listitem").filter({ hasText: name });
const topOf = async (page, name) => Math.round((await card(page, name).boundingBox()).y);
// Standing still: the same place twice, a view's slide and a notice's fold being over.
async function still(page, name) {
  let was = null;
  for (let i = 0; i < 60; i++) {
    const y = await topOf(page, name);
    if (y === was) return y;
    was = y;
    await page.waitForTimeout(150);
  }
  throw new Error(name + "'s card never stood still");
}

for (const [shell, off, waiting, go] of [
  ["with the header pinned", {}, null, view],
  ["with the whole page scrolling", { "mgt-fit-h": "0" }, null, byKey],
  // On a short screen the Timeline folds this notice and the List opens it again.
  ["under a notice the Timeline folds", {}, { z: party("z", "Zoe Lara", { time: "19:00", tables: [] }) }, view],
]) {
  test("the List is where it was left, " + shell, async ({ place, newDevice }) => {
    await place.seed({ bookings: { ...nine, ...waiting } });
    const page = await newDevice();
    await page.addInitScript((set) => { for (const [k, v] of Object.entries(set)) localStorage.setItem(k, v); }, off);
    await signIn(page); await ready(page);
    for (const other of ["Plan", "Timeline"]) {
      await go(page, "List");
      await card(page, "Gemma Pol").evaluate((el) => el.scrollIntoView({ block: "center" }));
      const left = await still(page, "Gemma Pol");
      expect(left).toBeGreaterThan(0);
      await go(page, other);
      await expect(card(page, "Gemma Pol")).toHaveCount(0);
      await page.waitForTimeout(700);
      await go(page, "List");
      expect(Math.abs(await still(page, "Gemma Pol") - left), "after the " + other).toBeLessThanOrEqual(1);
    }
  });
}
