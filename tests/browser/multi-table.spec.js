"use strict";

const {test, expect, csvPath, heading, screen, loadCsvFiles, assignColumnsToDomain, startStandardTrajectory,
  runToCompleteness, engineRun, asShown, readTables, download} = require("./helpers.js");

test("University C: two tables share domains, table names are pushed down, and the tables are united", async ({page}) => {
  await loadCsvFiles(page, [csvPath("univ_c", "cs"), csvPath("univ_c", "math")]);
  await expect(page.getByRole("button", {name: "Continue to design trajectory"})).toBeDisabled();
  await assignColumnsToDomain(page, "category", "d_category");
  await assignColumnsToDomain(page, "sal_floor", "d_sal_floor");
  await startStandardTrajectory(page);

  const visited = await runToCompleteness(page, {onNamePushdown: async title => {
    if (title !== "Push down table names") return false;
    await screen(page).getByRole("checkbox", {name: "cs", exact: true}).check();
    await screen(page).getByRole("checkbox", {name: "math", exact: true}).check();
    await page.getByLabel("Domain for pushed-down names", {exact: true}).selectOption({label: "Create new…"});
    await page.getByLabel("New domain name", {exact: true}).fill("d_table_name");
    await page.getByLabel("Pushed-down names column", {exact: true}).selectOption({label: "Create new…"});
    await page.getByLabel("New pushed-down column name", {exact: true}).fill("table_name");
    await page.getByRole("button", {name: "Run pushdown"}).click();
    return true;
  }});
  expect(visited).toContain("Union");
  await expect(heading(page)).toHaveText("Completeness");

  const engine = engineRun([["univ_c", "cs"], ["univ_c", "math"]]);
  expect(engine.outcome).toBe("complete");
  expect(await readTables(page)).toEqual(asShown(engine.completeness));
  const workbook = await download(page, "Download spreadsheet");
  const expected = Buffer.from(await engine.app.createTrajectoryWorkbook(engine.sheets).arrayBuffer());
  expect(workbook.bytes.equals(expected), "the downloaded workbook is byte-for-byte what the engine builds").toBe(true);
});

test("tables with different domains stop at Union with an explanation", async ({page}) => {
  const file = (name, text) => ({name, mimeType: "text/csv", buffer: Buffer.from(text)});
  await loadCsvFiles(page, [file("left.csv", "x\n1\n"), file("right.csv", "z\n2\n")]);
  await assignColumnsToDomain(page, "x", "d_x");
  await assignColumnsToDomain(page, "z", "d_z");
  await startStandardTrajectory(page);
  await expect(heading(page)).toHaveText("Push down table names");
  await page.getByRole("button", {name: "Skip this phase"}).click();
  await screen(page).getByRole("button", {name: /^Continue to /}).click();
  await expect(heading(page)).toHaveText("Resolve trajectory");
  await expect(screen(page)).toContainText("Union requires compatible domain schemas.");
  await expect(page.getByRole("button", {name: "Edit remaining trajectory"})).toBeVisible();
});
