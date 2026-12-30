// tests/e2e/comes-back.spec.js — v19.3.3 (Patryk): the List comes back where it was left,
// and a booking's note is read whole.
import { test, expect, party, dialog, signIn, ready } from "./rig.js";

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

test("a note's box is as tall as its text, and what is typed stays in sight", async ({ place, device }) => {
  const long = "Celiac and a severe nut allergy, please tell the kitchen before anything is ordered. ".repeat(8).trim();
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "19:00", tables: ["3"], notes: long }) } });
  const page = await device();
  await view(page, "List");
  await card(page, "Ariadna Puig").getByText("Ariadna Puig").click();
  const notes = dialog(page, "Edit booking").getByLabel("Notes");
  const hidden = () => notes.evaluate((el) => el.scrollHeight - el.clientHeight);
  const tall = async () => (await notes.boundingBox()).height;
  await expect(notes).toHaveValue(long);
  expect(await hidden()).toBe(0);
  const whole = await tall();
  await notes.fill("");
  const empty = await tall();
  expect(whole).toBeGreaterThan(empty * 2);
  // Typed line by line, as a person does: the line being written is never under the buttons.
  await notes.click();
  for (let i = 1; i <= 9; i++) await page.keyboard.type("line " + i + "\n");
  await page.waitForTimeout(500);
  expect(await hidden()).toBe(0);
  const save = await dialog(page, "Edit booking").getByRole("button", { name: "Save booking" }).boundingBox();
  const box = await notes.boundingBox();
  expect(box.y + box.height - 11, "the last line's foot").toBeLessThanOrEqual(save.y);
});

// The tablet's keyboard leaves 289 of its 507px (useShortViewport.js), and a note is then
// taller than what is left of the form.
test("the line tapped in a long note stays in sight when the keyboard comes up", async ({ place, device }) => {
  const long = Array.from({ length: 14 }, (_, i) => "line " + (i + 1)).join("\n");
  await place.seed({ bookings: { a: party("a", "Ariadna Puig", { time: "19:00", tables: ["3"], notes: long }) } });
  const page = await device();
  await view(page, "List");
  await card(page, "Ariadna Puig").getByText("Ariadna Puig").click();
  const notes = dialog(page, "Edit booking").getByLabel("Notes");
  const row = 20;   // one line of the box
  for (const line of [14, 1, 8]) {
    await notes.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await notes.click({ position: { x: 30, y: 11 + row * (line - 0.5) } });
    expect(await notes.evaluate((el) => el.value.slice(0, el.selectionStart).split("\n").length)).toBe(line);
    await page.setViewportSize({ width: 998, height: 289 });
    await page.waitForTimeout(1200);
    const box = await notes.boundingBox();
    const save = await dialog(page, "Edit booking").getByRole("button", { name: "Save booking" }).boundingBox();
    const top = box.y + 11 + row * (line - 1);
    expect(top, "line " + line + "'s head").toBeGreaterThanOrEqual(0);
    expect(top + row, "line " + line + "'s foot").toBeLessThanOrEqual(save.y);
    await notes.blur();
    await page.setViewportSize({ width: 998, height: 507 });
    await page.waitForTimeout(500);
  }
});
