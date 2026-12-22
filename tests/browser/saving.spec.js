"use strict";

const {test, expect, csvPath, heading, screen, chooseCsvFiles, loadCsvFiles, startStandardTrajectory, runToCompleteness,
  runSingleTable, engineRun, asShown, readTables, download} = require("./helpers.js");

test("a named pipeline is saved in the browser and resumes after the page is reloaded", async ({page}) => {
  await screen(page).getByLabel("Pipeline name").fill("Salary floors");
  await page.getByRole("button", {name: "Name pipeline"}).click();
  await loadCsvFiles(page, csvPath("univ_a", "sal_info"));
  await page.getByRole("button", {name: "Use one domain per column"}).click();
  await expect(page.locator("#project-status")).toHaveText("Salary floors · Saved in this browser");

  await page.reload();
  await expect(heading(page)).toHaveText("Load CSV files");
  await page.getByRole("button", {name: "Open pipeline"}).click();
  await page.locator("#local-projects").getByRole("button", {name: /^Salary floors/}).click();
  await expect(page.locator("#project-status")).toHaveText("Salary floors · Reviewing saved pipeline");
  await page.getByRole("button", {name: "Resume pipeline"}).click();
  await expect(heading(page)).toHaveText("Specify domains");
  await expect(page.getByLabel("Domain name for d_category")).toHaveValue("d_category");

  await startStandardTrajectory(page);
  await runToCompleteness(page);
  const engine = engineRun([["univ_a", "sal_info"]], "Salary floors");
  expect(await readTables(page)).toEqual(asShown(engine.completeness));

  const file = await download(page, "Download pipeline");
  expect(file.name).toBe("Salary floors.unification.json");
  const saved = JSON.parse(file.bytes.toString("utf8"));
  expect(saved).toMatchObject({format: "unification-studio", version: 2, name: "Salary floors"});
  expect(saved.sources.map(source => source.name)).toEqual(["sal_info"]);
  expect(saved.phases.map(phase => phase.heading)).toEqual(engine.sheets.map(sheet => sheet.title === "Load" ? "Loaded tables" : sheet.title));
});

test("a downloaded pipeline file opens for review in a fresh browser", async ({page, browser}) => {
  await screen(page).getByLabel("Pipeline name").fill("Portable");
  await page.getByRole("button", {name: "Name pipeline"}).click();
  await runSingleTable(page, csvPath("univ_a", "sal_info"));
  const file = await download(page, "Download pipeline");

  const other = await (await browser.newContext()).newPage();
  await other.goto(page.url());
  await other.getByRole("button", {name: "Open pipeline"}).click();
  await other.getByLabel("Choose a pipeline file").setInputFiles({name: file.name, mimeType: "application/json", buffer: file.bytes});
  await expect(other.locator("#project-status")).toHaveText("Portable · Reviewing saved pipeline");
  await expect(other.locator("#screen h1")).toHaveText("Completeness");
  expect(await readTables(other)).toEqual(await readTables(page));
  await other.context().close();
});

test("a saved pattern replays the whole trajectory on a fresh CSV", async ({page}) => {
  await runSingleTable(page, csvPath("univ_a", "sal_info"));
  await page.getByRole("button", {name: "Save pattern"}).click();
  const dialog = page.locator("#save-pattern-dialog");
  await dialog.getByLabel("Pattern name").fill("Salary pattern");
  await dialog.getByRole("button", {name: "Save pattern"}).click();
  await expect(screen(page).getByText("Pattern saved.")).toBeVisible();

  await page.getByRole("button", {name: "Start a new pipeline"}).click();
  await page.getByRole("button", {name: "Start without downloading"}).click();
  await chooseCsvFiles(page, csvPath("univ_a", "sal_info"));
  await page.getByRole("button", {name: /^Patterns/}).click();
  await page.locator("#library").getByRole("button", {name: "Use pattern"}).click();
  await expect(heading(page)).toHaveText("Tuple arity reduction");
  await page.getByRole("button", {name: "View completeness"}).click();
  await expect(heading(page)).toHaveText("Completeness");
  expect(await readTables(page)).toEqual(asShown(engineRun([["univ_a", "sal_info"]]).completeness));
});
