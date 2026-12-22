"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");
const {examplePipelines} = require("./helpers/examples.js");

const app = loadEngine();
const parse = text => plain(app.parseCsv(text));

test("parseCsv reads plain rows", () => {
  assert.deepStrictEqual(parse("a,b\n1,2\n"), [["a", "b"], ["1", "2"]]);
});

test("parseCsv handles quoted commas, escaped quotes and quoted line breaks", () => {
  assert.deepStrictEqual(parse('a,b\n"x,1","q""r"\n"two\nlines",z'), [["a", "b"], ["x,1", 'q"r'], ["two\nlines", "z"]]);
});

test("parseCsv strips a byte-order mark and accepts Windows and old Mac line endings", () => {
  assert.deepStrictEqual(parse("\uFEFFa,b\r\n1,2\r\n"), [["a", "b"], ["1", "2"]]);
  assert.deepStrictEqual(parse("a,b\r1,2"), [["a", "b"], ["1", "2"]]);
});

test("parseCsv keeps empty fields, including a final empty quoted field", () => {
  assert.deepStrictEqual(parse('a,b\n,\n1,""'), [["a", "b"], ["", ""], ["1", ""]]);
});

test("parseCsv does not add a row for a trailing line break", () => {
  assert.equal(parse("a\n1\n").length, 2);
});

test("parseCsv rejects malformed input with a specific message", () => {
  assert.throws(() => app.parseCsv(""), /empty/);
  assert.throws(() => app.parseCsv("a,b\n1\n"), /same number of fields/);
  assert.throws(() => app.parseCsv('a\n"open'), /ends inside a quoted field/);
  assert.throws(() => app.parseCsv('a\n"x"y'), /closing quote must be followed/);
  assert.throws(() => app.parseCsv('a\nx"y'), /must be escaped/);
});

test("every example CSV parses into a header and at least one row", () => {
  for (const {pipeline, tables} of examplePipelines()) {
    for (const table of tables) {
      const rows = app.parseCsv(table.csv);
      assert.ok(rows.length >= 2, pipeline + "/" + table.name);
    }
  }
});
