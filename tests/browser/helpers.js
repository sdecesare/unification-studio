"use strict";

const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {test: base, expect} = require("@playwright/test");
const {examplesRoot} = require("../helpers/examples.js");

const appUrl = pathToFileURL(path.join(__dirname, "..", "..", "app", "index.html")).href;

/** The path of an example table's CSV, e.g. csvPath("univ_a", "sal_info"). */
function csvPath(dataset, table) {
  return path.join(examplesRoot, dataset + "_pipeline", dataset, table, table + ".csv");
}

// Every test starts on a fresh copy of the app and fails if the page reports
// a script error at any point.
const test = base.extend({
  page: async ({page}, use) => {
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.goto(appUrl);
    await use(page);
    expect(errors, "script errors reported by the page").toEqual([]);
  }
});

const screen = page => page.locator("#screen");
const heading = page => page.locator("#screen h1");

async function chooseCsvFiles(page, files) {
  await page.getByLabel("Choose CSV files").setInputFiles(files);
  await page.getByRole("button", {name: /^Load (table|\d+ tables)$/}).click();
  await expect(heading(page)).toHaveText("Build catalogue");
}

async function loadCsvFiles(page, files) {
  await chooseCsvFiles(page, files);
  await page.getByRole("button", {name: "Continue to specify domains"}).click();
  await expect(heading(page)).toHaveText("Specify domains");
}

/** One table, one domain per column, standard trajectory, to Completeness. */
async function runSingleTable(page, file) {
  await loadCsvFiles(page, file);
  await page.getByRole("button", {name: "Use one domain per column"}).click();
  await startStandardTrajectory(page);
  return runToCompleteness(page);
}

/** What the engine alone produces for the same tables with the page's default decisions. */
function engineRun(tables, pipeline = "pipeline") {
  const fs = require("node:fs");
  const {runPipeline} = require("../helpers/pipeline.js");
  return runPipeline({pipeline, tables: tables.map(([dataset, name]) =>
    ({name, dataset: "", csv: fs.readFileSync(csvPath(dataset, name), "utf8")}))});
}

/** Table views as the page shows them: every value as text. */
function asShown(tables) {
  const {plain} = require("../helpers/app.js");
  return plain(tables).map(table => ({heading: table.heading, headings: table.headings,
    rows: table.rows.map(row => row.map(String))}));
}

/** Assigns every column that has the given name, in any table, to one domain. */
async function assignColumnsToDomain(page, columnName, domain) {
  const controls = screen(page).getByRole("button", {name: "Select column " + columnName, exact: true});
  for (let index = 0, count = await controls.count(); index < count; index++) await controls.nth(index).click();
  await page.getByLabel("Domain name", {exact: true}).fill(domain);
  await page.getByRole("button", {name: "Assign to domain"}).click();
}

async function startStandardTrajectory(page) {
  await page.getByRole("button", {name: "Continue to design trajectory"}).click();
  await expect(heading(page)).toHaveText("Design trajectory");
  await page.getByRole("button", {name: "Standard trajectory"}).click();
  await page.getByRole("button", {name: "Start trajectory"}).click();
}

/** Presses the page's next-step button until Completeness is shown. A
 *  name-pushdown phase is skipped unless `onNamePushdown` handles it. */
async function runToCompleteness(page, {onNamePushdown} = {}) {
  const next = screen(page).getByRole("button", {name: /^(Continue to |Run |View completeness)/});
  const skipPhase = screen(page).getByRole("button", {name: "Skip this phase"});
  const visited = [];
  for (let step = 0; step < 80; step++) {
    const title = await heading(page).textContent();
    if (title === "Completeness") return visited;
    visited.push(title);
    if (await skipPhase.isVisible()) {
      if (!(onNamePushdown && await onNamePushdown(title))) await skipPhase.click();
    } else await next.first().click();
  }
  throw Error("Completeness was not reached. Screens visited: " + visited.join(" > "));
}

/** Reads every table on the screen as {heading, headings, rows}, taking the
 *  identifier where a cell offers both an identifier and its readable value. */
function readTables(page) {
  return screen(page).locator("table").evaluateAll(tables => tables.map(table => ({
    heading: table.querySelector("caption .table-caption > span")?.textContent ?? table.caption?.textContent ?? "",
    headings: [...table.tHead.rows[0].cells].map(cell => cell.textContent),
    rows: [...table.tBodies[0].rows].map(row => [...row.cells].map(cell =>
      cell.querySelector(".identifier-value")?.textContent ?? cell.textContent))
  })));
}

async function download(page, buttonName) {
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", {name: buttonName}).click()]);
  return {name: file.suggestedFilename(), bytes: require("node:fs").readFileSync(await file.path())};
}

module.exports = {test, expect, appUrl, csvPath, screen, heading, chooseCsvFiles, loadCsvFiles, runSingleTable, engineRun, asShown, assignColumnsToDomain,
  startStandardTrajectory, runToCompleteness, readTables, download};
