"use strict";

const {test, expect, csvPath, heading, screen} = require("./helpers.js");

const file = (name, text) => ({name, mimeType: "text/csv", buffer: Buffer.from(text)});

test("the app opens on the load screen with nothing to load", async ({page}) => {
  await expect(page).toHaveTitle(/Surface Ontologisation/);
  await expect(heading(page)).toHaveText("Load CSV files");
  await expect(page.getByRole("button", {name: "Load tables"})).toBeDisabled();
});

test("a malformed CSV is reported and not loaded", async ({page}) => {
  await page.getByLabel("Choose CSV files").setInputFiles(file("ragged.csv", "a,b\n1\n"));
  await expect(screen(page).getByRole("alert").filter({hasText: "ragged.csv"}))
    .toHaveText("ragged.csv · Every CSV row must have the same number of fields.");
  await expect(page.getByRole("button", {name: "Load tables"})).toBeDisabled();
});

test("a chosen CSV is previewed with its inferred column types, which can be changed", async ({page}) => {
  await page.getByLabel("Choose CSV files").setInputFiles(csvPath("univ_a", "sal_info"));
  await expect(screen(page).locator("table caption")).toContainText("sal_info.csv · 4 rows");
  await screen(page).getByText("Column data types").click();
  await expect(page.getByLabel("Data type for sal_floor")).toHaveValue("integer");
  await expect(page.getByLabel("Data type for category")).toHaveValue("string");
  await page.getByLabel("Data type for category").selectOption("integer");
  await expect(screen(page).getByRole("alert").filter({hasText: "incompatible"}))
    .toHaveText("Some values are incompatible with integer in category.");
  await expect(page.getByLabel("Data type for category")).toHaveValue("string");
});

test("two tables with the same name in one dataset are refused", async ({page}) => {
  await page.getByLabel("Choose CSV files").setInputFiles([file("t.csv", "a\n1\n"), file("t.csv", "a\n2\n")]);
  await page.getByRole("button", {name: "Load 2 tables"}).click();
  await expect(screen(page)).toContainText("Give each table a non-empty name that is unique within its dataset.");
  await expect(heading(page)).toHaveText("Load CSV files");
});

test("a table named like a catalogue table is refused", async ({page}) => {
  await page.getByLabel("Choose CSV files").setInputFiles(file("columns.csv", "a\n1\n"));
  await page.getByRole("button", {name: "Load table"}).click();
  await expect(screen(page)).toContainText("A source table name conflicts with a catalogue table.");
});
