"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");
const {examplePipelines, sourceTable} = require("./helpers/examples.js");
const {assertMatchesGolden} = require("./helpers/golden.js");

const app = loadEngine();

test("inferDatatype recognises integers, decimals, booleans and text", () => {
  assert.equal(app.inferDatatype(["1", "2", "-5", "0"]), "integer");
  assert.equal(app.inferDatatype(["1.5", "2.25", "-0.5"]), "number");
  assert.equal(app.inferDatatype(["true", "false"]), "boolean");
  assert.equal(app.inferDatatype(["prof", "12"]), "string");
});

test("inferDatatype ignores blanks and treats an all-blank column as text", () => {
  assert.equal(app.inferDatatype(["1", "", "3"]), "integer");
  assert.equal(app.inferDatatype(["", ""]), "string");
  assert.equal(app.inferDatatype([]), "string");
});

test("inferDatatype keeps leading zeros and very large integers as text", () => {
  assert.equal(app.inferDatatype(["007", "8"]), "string");
  assert.equal(app.inferDatatype(["9007199254740993"]), "string");
});

test("typedValue converts values that fit the type and leaves the rest as text", () => {
  assert.equal(app.typedValue("12", "integer"), 12);
  assert.equal(app.typedValue("1.5", "number"), 1.5);
  assert.equal(app.typedValue("7", "number"), 7);
  assert.equal(app.typedValue("true", "boolean"), true);
  assert.equal(app.typedValue("abc", "integer"), "abc");
  assert.equal(app.typedValue("", "integer"), "");
  assert.equal(app.typedValue("12", "string"), "12");
});

// The examples come with a declared type for every column. This records where
// the app's inference disagrees with the declaration, so a change in inference
// shows up as a change to the stored list.
test("differences between inferred column types and the examples' declared schemas", () => {
  const differences = [];
  for (const {pipeline, tables} of examplePipelines()) {
    for (const table of tables) {
      const inferred = sourceTable(app, table).columnTypes;
      plain(app.parseCsv(table.schemaCsv)).slice(1).forEach(([field, declared], index) => {
        if (inferred[index] !== declared) differences.push([pipeline, table.name, field, declared, inferred[index]]);
      });
    }
  }
  assertMatchesGolden("datatype-differences", {headings: ["pipeline", "table", "column", "declared", "inferred"], differences});
});

// Known issue (review finding D6): a column mixing whole and decimal numbers is
// inferred as text because every value must contain a decimal point.
test("a column mixing whole and decimal numbers is inferred as number", {todo: "review finding D6"}, () => {
  assert.equal(app.inferDatatype(["1", "2.5"]), "number");
});
