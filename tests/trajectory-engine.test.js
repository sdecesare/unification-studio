"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");

const app = loadEngine();
const table = (name, columns, rows, dataset = "") => ({name, dataset, columns, rows});
const values = item => plain(item.rows.map(row => row.map(cell => cell.value)));
const names = item => plain(item.columns.map(column => column.name));

test("trajectoryDomains requires every column to have exactly one domain", () => {
  const tables = [table("t", ["a", "b"], [["1", "2"]])];
  assert.match(app.trajectoryDomains(tables, [app.columnAssignment(0, 0, "d_a")]).error, /Assign the column t \/ b/);
  assert.match(app.trajectoryDomains(tables, [app.columnAssignment(0, 0, "d_a"), app.columnAssignment(0, 0, "d_x"),
    app.columnAssignment(0, 1, "d_b")]).error, /only one domain/);
  assert.match(app.trajectoryDomains(tables, [app.columnAssignment(0, 5, "d_a")]).error, /Invalid/);
  assert.deepStrictEqual(plain(app.trajectoryDomains(tables, [app.columnAssignment(0, 1, "d_b"),
    app.columnAssignment(0, 0, "d_a")]).domains), [["d_a", "d_b"]]);
});

test("trajectoryInput records where every cell came from", () => {
  const [item] = app.trajectoryInput([table("sal_info", ["category", "dept"], [["prof", "cs"]], "univ_a")], [["d_category", "d_dept"]]);
  assert.deepStrictEqual(plain(item.rows[0][1]), {value: "cs", identified: false, origin: {dataset: "univ_a", table: "sal_info",
    kind: "cell", sourceRow: "1", sourceColumn: "dept", columnNumber: "2", value: "cs"}});
});

test("pushColumnNames unpivots columns that share a domain and keeps the header as a value", () => {
  const input = app.trajectoryInput([table("sal_info", ["category", "cs", "math"], [["prof", "55000", "65000"]])],
    [["d_category", "d_sal_floor", "d_sal_floor"]]);
  const [result] = app.pushColumnNames(input, [{tableIndex: 0, domain: "d_sal_floor", columns: [1, 2]}], "d_dept", "sal_floor", "dept", true);
  assert.deepStrictEqual(names(result), ["category", "sal_floor", "dept"]);
  assert.deepStrictEqual(values(result), [["prof", "55000", "cs"], ["prof", "65000", "math"]]);
  assert.deepStrictEqual(plain(result.columns.map(column => column.domain)), ["d_category", "d_sal_floor", "d_dept"]);
  assert.equal(result.rows[1][2].origin.kind, "column header");
  assert.equal(result.rows[1][2].origin.sourceColumn, "math");
  assert.equal(result.rows[1][1].origin.sourceColumn, "math");
});

test("pushCarrierNames adds the table or dataset name to every row of the chosen tables", () => {
  const input = app.trajectoryInput([table("cs", ["category"], [["prof"]], "univ_c"), table("math", ["category"], [["prof"]], "univ_c")],
    [["d_category"], ["d_category"]]);
  const byTable = app.pushCarrierNames(input, [0, 1], "d_dept", "table name", "dept");
  assert.deepStrictEqual(byTable.map(values), [[["prof", "cs"]], [["prof", "math"]]]);
  assert.equal(byTable[1].rows[0][1].origin.kind, "table name");
  const byDataset = app.pushCarrierNames(input, [0], "d_university", "dataset name");
  assert.deepStrictEqual(byDataset.map(values), [[["prof", "univ_c"]], [["prof"]]]);
  assert.deepStrictEqual(names(byDataset[0]), ["category", "d_university"]);
});

test("unionTrajectory lines columns up by domain, not by position", () => {
  const input = app.trajectoryInput([table("a", ["x", "y"], [["1", "2"]]), table("b", ["y", "x"], [["4", "3"]])],
    [["d_x", "d_y"], ["d_y", "d_x"]]);
  const [result, ...rest] = app.unionTrajectory(input);
  assert.equal(rest.length, 0);
  assert.deepStrictEqual(values(result), [["1", "2"], ["3", "4"]]);
  assert.equal(result.rows[1][0].origin.table, "b");
});

test("unionTrajectory refuses tables whose domains differ and passes a single table through", () => {
  const different = app.trajectoryInput([table("a", ["x"], [["1"]]), table("b", ["z"], [["2"]])], [["d_x"], ["d_z"]]);
  assert.equal(app.unionTrajectory(different), null);
  const single = app.trajectoryInput([table("a", ["x"], [["1"]])], [["d_x"]]);
  assert.equal(app.unionTrajectory(single), single);
});

test("cells in one domain share identifiers across columns and tables", () => {
  const tables = [table("a", ["x"], [["red"], ["blue"]]), table("b", ["y"], [["blue"], ["green"]])];
  const domains = [["d_colour"], ["d_colour"]];
  const state = app.newComposedTrajectory(tables, app.columnAssignmentsFromDomains(domains), domains, ["identifyCells"]);
  app.advanceTrajectoryStage(state);
  while (app.pendingTrajectoryColumn(state)) app.recordTrajectoryDomain(state);
  assert.deepStrictEqual(plain(state.maps), [{domain: "d_colour", entries: [["red", "C1-01"], ["blue", "C1-02"], ["green", "C1-03"]]}]);
  assert.deepStrictEqual(state.tables.map(values), [[["C1-01"], ["C1-02"]], [["C1-02"], ["C1-03"]]]);
  assert.equal(state.tables[1].rows[0][0].origin.value, "blue");
});
