"use strict";

const {test, expect, csvPath, heading, runSingleTable, engineRun, asShown, readTables, download} = require("./helpers.js");

test("University A runs from a CSV to Completeness and shows what the engine computes", async ({page}) => {
  const visited = await runSingleTable(page, csvPath("univ_a", "sal_info"));
  expect(visited).toContain("Push down table names");
  expect(visited).toContain("Surfontologise columns");
  expect(visited).toContain("Tuple arity reduction");
  await expect(heading(page)).toHaveText("Completeness");

  // The same pipeline on the engine alone, with the decisions the page made.
  const engine = engineRun([["univ_a", "sal_info"]]);
  expect(await readTables(page)).toEqual(asShown(engine.completeness));

  const workbook = await download(page, "Download spreadsheet");
  expect(workbook.name).toBe("surface-ontologisation.xlsx");
  const expected = Buffer.from(await engine.app.createTrajectoryWorkbook(engine.sheets).arrayBuffer());
  expect(workbook.bytes.equals(expected), "the downloaded workbook is byte-for-byte what the engine builds").toBe(true);
});

test("the sidebar lists the phases and returns to a completed one", async ({page}) => {
  await runSingleTable(page, csvPath("univ_a", "sal_info"));
  const phases = page.locator("#progress li");
  await expect(phases.last()).toContainText("Completeness");
  await expect(page.locator("#progress [aria-current]")).toContainText("Completeness");
  await page.locator("#progress").getByRole("button", {name: /Specify domains/}).click();
  await expect(heading(page)).toHaveText("Specify domains");
  await expect(page.locator("#progress [aria-current]")).toContainText("Specify domains");
  await page.locator("#progress").getByRole("button", {name: /Completeness/}).click();
  await expect(heading(page)).toHaveText("Completeness");
});

test("identifiers can be switched to their readable values", async ({page}) => {
  await runSingleTable(page, csvPath("univ_a", "sal_info"));
  const cell = page.locator("#screen table").first().locator("tbody td").first();
  await expect(cell.locator(".identifier-value")).toBeVisible();
  await expect(cell.locator(".original-value")).toBeHidden();
  await page.getByRole("button", {name: "Show values in all tables"}).click();
  await expect(cell.locator(".original-value")).toBeVisible();
  await expect(cell.locator(".original-value")).toHaveText("prof | cs | 65000");
});

test("the completeness graph opens and highlights a selected node", async ({page}) => {
  await runSingleTable(page, csvPath("univ_a", "sal_info"));
  await page.getByRole("button", {name: "Open completeness graph"}).click();
  const dialog = page.locator("dialog.completeness-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("status").first()).toHaveText(/\d+ tables, \d+ row nodes, \d+ relationships\./);
  const nodes = dialog.locator("svg rect[role=button]");
  expect(await nodes.count()).toBeGreaterThan(20);
  await expect(dialog.getByRole("button", {name: "Clear highlight"})).toBeDisabled();
  await nodes.first().click();
  await expect(dialog.getByRole("button", {name: "Clear highlight"})).toBeEnabled();
  await expect(nodes.first()).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", {name: "Close graph"}).click();
  await expect(dialog).toBeHidden();
});
