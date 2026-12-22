"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");
const {skip} = require("./helpers/pipeline.js");

const app = loadEngine();
const standard = plain(app.value("standardPatternPlan"));
const table = (name, columns, rows, dataset = "") => ({name, dataset, columns, rows});
const rowsOf = (ledger, heading) => plain(ledger.tables.find(item => item.heading === heading).rows);

function prepared(tables, domains, planRuns = {1: [skip]}, plan = standard) {
  const state = app.newComposedTrajectory(tables, app.columnAssignmentsFromDomains(domains), domains, plan);
  const issue = app.replayComposedPattern(state, {plan, planRuns});
  assert.equal(issue, undefined);
  return state;
}

test("the load ledger registers the pipeline, dataset, table and typed columns", () => {
  const ledger = app.loadLedger([table("sal_info", ["category", "sal_floor"], [["prof", 65000]], "univ_a")], "p");
  assert.deepStrictEqual(rowsOf(ledger, "pipelines"), [["p", "load", ""]]);
  assert.deepStrictEqual(rowsOf(ledger, "datasets"), [["p", "/univ_a/", "univ_a", "", "", "load", ""]]);
  assert.deepStrictEqual(rowsOf(ledger, "tables"), [["p", "/univ_a/", "sal_info", "load", ""]]);
  assert.deepStrictEqual(rowsOf(ledger, "columns"), [
    ["p", "/univ_a/", "sal_info", "category", "string", "load", ""],
    ["p", "/univ_a/", "sal_info", "sal_floor", "integer", "load", ""]]);
  assert.deepStrictEqual(rowsOf(ledger, "domains"), []);
});

test("the ledger lists every catalogue table with its declared headings", () => {
  const ledger = app.loadLedger([table("t", ["a"], [["1"]])], "p");
  const schemas = plain(app.value("catalogueSchemas"));
  assert.deepStrictEqual(plain(ledger.tables.map(item => item.heading)), plain(app.value("catalogueNames")));
  for (const item of ledger.tables) assert.deepStrictEqual(plain(item.headings), schemas[item.heading]);
});

test("identifying a column retypes it and records the surfontologisation", () => {
  const state = prepared([table("t", ["a"], [["x"], ["y"]])], [["d_a"]]);
  const ledger = app.proformaLedger(state, "p");
  assert.deepStrictEqual(rowsOf(ledger, "columns").filter(row => row[2] === "t"), [
    ["p", "/", "t", "a", "string", "load", "surfontologise_d_a"],
    ["p", "/", "t", "a", "bie-ids", "surfontologise_d_a", ""]]);
  assert.deepStrictEqual(rowsOf(ledger, "surfontologisations"), [["p", "/", "t", "a", "d_a", "d_a_values", "surfontologise_d_a", ""]]);
});

test("column pushdown retires the reference objects table and keeps its value mapping", () => {
  const state = prepared([table("t", ["a"], [["x"], ["y"]])], [["d_a"]]);
  const carriers = plain(app.proformaLedger(state, "p").carriers.map(({name, kind, constructed, retired}) => ({name, kind, constructed, retired})));
  assert.deepStrictEqual(carriers, [
    {name: "t", kind: "", constructed: "load", retired: ""},
    {name: "d_a", kind: "reference objects", constructed: "surfontologise_d_a", retired: "push_down_a"},
    {name: "d_a_values", kind: "reference object-to-value mapping", constructed: "surfontologise_d_a", retired: ""},
    {name: "cells_in_columns", kind: "", constructed: "push_down_a", retired: ""}]);
});

test("replaying a prefix of the records gives the catalogue as it stood after that step", () => {
  const state = prepared([table("t", ["a", "b"], [["x", "y"]])], [["d_a", "d_b"]]);
  const records = app.preparationRecords(state);
  const early = app.proformaLedger(state, "p", records.slice(0, 2));
  assert.deepStrictEqual(rowsOf(early, "surfontologisations").map(row => row[3]), ["a"]);
  assert.deepStrictEqual(rowsOf(early, "pushdowns"), []);
  assert.deepStrictEqual(rowsOf(app.proformaLedger(state, "p"), "pushdowns").map(row => row[3]), ["d_a", "d_b"]);
});

test("a reference table name that is already taken gets a distinct name", () => {
  // The domain is named like the source table, so its reference table cannot use that name.
  const state = prepared([table("d_a", ["a"], [["x"]])], [["d_a"]]);
  assert.deepStrictEqual(plain(app.referenceCarrier(state, "d_a")), {dataset: "", name: "d_a_objects", column: "d_a_objects", mapping: "d_a_objects_values"});
});

// Known issue (review finding D2): phase names come from display titles, so two
// runs of one pattern cannot be told apart in the catalogue or inventories.
test("two runs of the same pattern have distinct phase names", {todo: "review finding D2"}, () => {
  const tables = [table("t", ["a", "b", "c", "d", "k"], [["p", "q", "m", "n", "x"]])];
  const planRuns = {0: [{picks: [{tableIndex: 0, domain: "d_v", columns: [0, 1]}], domain: "d_h1", valueName: "v", nameColumn: "h1"},
    {picks: [{tableIndex: 0, domain: "d_w", columns: [0, 1]}], domain: "d_h2", valueName: "w", nameColumn: "h2"}], 1: [skip]};
  const state = prepared(tables, [["d_v", "d_v", "d_w", "d_w", "d_k"]], planRuns);
  const names = app.preparationRecords(state).filter(record => record.kind === "columnNames").map(record => app.proformaPhaseName(record));
  assert.equal(new Set(names).size, names.length);
});

// Known issue (review finding D5): only the catalogue table names are reserved.
// A source table named like a generated table is merged with it in the ledger.
test("a source table named cells_in_columns keeps its own columns after pushdown", {todo: "review finding D5"}, () => {
  const state = prepared([table("cells_in_columns", ["a"], [["x"]])], [["d_a"]]);
  const active = rowsOf(app.proformaLedger(state, "p"), "columns").filter(row => row[2] === "cells_in_columns" && row.at(-1) === "");
  assert.ok(active.some(row => row[3] === "a"));
});
