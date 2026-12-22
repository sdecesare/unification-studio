"use strict";

// Whole-pipeline tests over the example pipelines in tests/resources.
//
// Each case runs from the source CSVs to Completeness, using only the engine
// and model files, and checks two things:
//   1. Properties that must hold for any correct run (nothing is lost).
//   2. That the output equals the stored expected output in tests/golden.
//
// The stored output has two parts. "data" is the final result tables; it
// changes only when a transformation changes. "sheets" is every worksheet
// with its catalogue and inventory; it changes whenever presentation changes.
// "sheets" is stored in full for the university cases and as a short digest
// for the others, to keep presentation-only changes easy to review.
const test = require("node:test");
const assert = require("node:assert/strict");
const {plain} = require("./helpers/app.js");
const {examplePipelines} = require("./helpers/examples.js");
const {runPipeline, runPipelineThroughViews, evidence, mechanicalDecisions, skip} = require("./helpers/pipeline.js");
const {assertMatchesGolden, digest} = require("./helpers/golden.js");

const examples = examplePipelines();
const example = name => examples.find(item => item.pipeline === name);

// Decisions chosen by the reviewer to exercise the unpivot pattern on the
// federation example. They should be replaced by the author's own pipeline
// files when those are available.
const scenarios = [
  {name: "scenarios/univ_b_unpivot_departments", pipeline: "univ_b_pipeline", decisions: {
    domains: [["d_category", "d_sal_floor", "d_sal_floor"]],
    plan: ["columnNames", "tableNames", "datasetNames", "union", "identifyCells", "columnPushdown"],
    planRuns: {0: [{picks: [{tableIndex: 0, domain: "d_sal_floor", columns: [1, 2]}], domain: "d_dept", valueName: "sal_floor", nameColumn: "dept"}],
      1: [skip], 2: [skip]}}},
  {name: "scenarios/univ_d_unpivot_categories", pipeline: "univ_d_pipeline", decisions: {
    domains: [["d_dept", "d_sal_floor", "d_sal_floor"]],
    plan: ["columnNames", "tableNames", "datasetNames", "union", "identifyCells", "columnPushdown"],
    planRuns: {0: [{picks: [{tableIndex: 0, domain: "d_sal_floor", columns: [1, 2]}], domain: "d_category", valueName: "sal_floor", nameColumn: "category"}],
      1: [skip], 2: [skip]}}},
  {name: "scenarios/univ_a_identify_cells_first", pipeline: "univ_a_pipeline", decisions: {
    domains: [["d_category", "d_dept", "d_sal_floor"]],
    plan: ["identifyCells", "columnNames", "tableNames", "datasetNames", "union", "identifyCells", "columnPushdown"],
    planRuns: {2: [skip], 3: [skip]}}}
];

const cases = [];
for (const item of examples) {
  cases.push({name: "pipelines/" + item.pipeline, pipeline: item.pipeline, tables: item.tables});
}
for (const scenario of scenarios) cases.push({...scenario, tables: example(scenario.pipeline).tables});

const catalogueOrInventory = run => new Set([...plain(run.app.value("catalogueNames")), "inventory"]);
const fullSheets = name => name.includes("univ_");

function stored(run) {
  const result = evidence(run);
  if (run.outcome !== "complete") return result;
  const skipHeadings = catalogueOrInventory(run);
  const data = plain(run.completeness).filter(item => !skipHeadings.has(item.heading) || item.heading === "tuple_place_tuple_mapping")
    .map(item => ({heading: item.heading, headings: item.headings, rows: item.rows}));
  const sheetDigests = result.sheets.map(sheet => ({title: sheet.title,
    tables: sheet.sections.flatMap(section => section.tables.map(item => item.heading + " (" + item.rows.length + ")")),
    inventoryRows: sheet.inventory ? sheet.inventory.rows.length : 0, digest: digest(sheet)}));
  return {outcome: result.outcome, records: result.records, data, sheetDigests};
}

function sourceCells(run) {
  const cells = new Map();
  for (const table of run.tables) {
    table.rows.forEach((row, rowIndex) => row.forEach((value, column) => {
      cells.set(JSON.stringify([table.dataset, table.name, String(rowIndex + 1), table.columns[column]]), String(value));
    }));
  }
  return cells;
}

// The Completeness tables are built from what the page displays, where an
// empty value is shown as the text "(empty)". See the known issue below.
const exported = value => value === "(empty)" ? "" : String(value);

function checkNothingLost(run) {
  const tables = plain(run.completeness);
  const find = heading => tables.find(item => item.heading === heading);
  const final = run.state.tables[0];
  const rows = final.rows.length, columns = final.columns.length;
  assert.equal(run.tuple.tuples.length, rows, "one tuple per final row");
  assert.equal(find("tuple_place_tuple_mapping").rows.length, rows * columns, "one tuple-place row per final cell");

  const provenance = find("object_source_provenance");
  assert.ok(provenance, "provenance is available");
  assert.equal(provenance.rows.length, rows * columns, "one provenance row per final cell");
  const at = name => provenance.headings.indexOf(name);
  const expected = sourceCells(run);
  const seen = new Set();
  for (const row of provenance.rows) {
    if (row[at("source_kind")] !== "cell") continue;
    const key = JSON.stringify([row[at("source_dataset")], row[at("source_table")], row[at("source_row")], row[at("source_column")]]);
    assert.ok(expected.has(key), "provenance points at a real source cell: " + key);
    assert.equal(exported(row[at("source_value")]), expected.get(key), "provenance carries the source value for " + key);
    seen.add(key);
  }
  assert.equal(seen.size, expected.size, "every source cell is accounted for in provenance");

  // Every identifier in the final tuples resolves to exactly one value.
  const valueById = new Map(run.state.maps.flatMap(map => map.entries.map(([value, id]) => [id, value])));
  for (const [, object] of find("tuple_place_tuple_mapping").rows) assert.ok(valueById.has(object), "identifier has a value: " + object);
  assert.equal(valueById.size, run.state.maps.reduce((count, map) => count + map.entries.length, 0), "identifiers are unique across domains");

  for (const sheet of run.sheets) assert.ok(sheet.inventory, sheet.title + " has an inventory");
}

for (const item of cases) {
  test(item.name, () => {
    const run = runPipeline(item);
    if (run.outcome === "complete") checkNothingLost(run);
    assertMatchesGolden(item.name, stored(run));
    if (run.outcome === "complete" && fullSheets(item.name)) assertMatchesGolden(item.name + ".sheets", evidence(run).sheets);
  });
}

// Pipelines whose tables cannot be united stop at Union. Their tables are
// covered one at a time so that every example table reaches Completeness.
for (const item of examples) {
  const whole = runPipeline({pipeline: item.pipeline, tables: item.tables});
  if (whole.outcome === "complete") continue;
  for (const table of item.tables) {
    test("tables/" + item.pipeline + "." + table.name, () => {
      const run = runPipeline({pipeline: item.pipeline, tables: [table]});
      assert.equal(run.outcome, "complete", run.issue);
      checkNothingLost(run);
      assertMatchesGolden("tables/" + item.pipeline + "." + table.name, stored(run));
    });
  }
}

// The page reaches Completeness through the view files. It must produce
// exactly what the engine produces on its own.
for (const name of ["univ_a_pipeline", "univ_c_pipeline", "library_cdb1_pipeline"]) {
  test("the view files and the engine alone agree on " + name, () => {
    const input = {pipeline: name, tables: example(name).tables};
    assert.deepStrictEqual(evidence(runPipelineThroughViews(input)), evidence(runPipeline(input)));
  });
}
test("the view files and the engine alone agree on an unpivot scenario", () => {
  const input = {...scenarios[0], tables: example(scenarios[0].pipeline).tables};
  const viaViews = runPipelineThroughViews(input), viaEngine = runPipeline(input);
  assert.deepStrictEqual(evidence(viaViews), evidence(viaEngine));
  assert.deepStrictEqual(plain(viaViews.completeness), plain(viaEngine.completeness));
});

test("the mechanical decisions use one domain per column name and the standard trajectory", () => {
  const decisions = mechanicalDecisions([{columns: ["a", "b"]}, {columns: ["b", "c"]}]);
  assert.deepStrictEqual(decisions.domains, [["d_a", "d_b"], ["d_b", "d_c"]]);
  assert.equal(decisions.planRuns[1][0].picks.length, 2);
});

// Known issue: the tables used for the workbook, the graph and the saved
// pipeline come from the page's display model, so an empty source value is
// exported as the text "(empty)" and cannot be told apart from a cell that
// really contains that text.
test("an empty source value is exported as an empty cell", {todo: "display placeholder reaches the exported tables"}, () => {
  const run = runPipeline({pipeline: "p", tables: [{name: "t", dataset: "", csv: "a,b\nx,\ny,z\n"}]});
  const provenance = plain(run.completeness).find(item => item.heading === "object_source_provenance");
  const values = provenance.rows.map(row => row[provenance.headings.indexOf("source_value")]);
  assert.ok(!values.includes("(empty)"));
  assert.ok(values.includes(""));
});
