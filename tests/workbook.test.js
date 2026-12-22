"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");
const {examplePipelines} = require("./helpers/examples.js");
const {runPipeline} = require("./helpers/pipeline.js");

const app = loadEngine();

test("workbookColumn gives spreadsheet column letters", () => {
  assert.deepStrictEqual(plain([0, 25, 26, 51, 52, 701, 702].map(index => app.workbookColumn(index))), ["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
});

test("workbookXmlEscape escapes markup and drops control characters", () => {
  assert.equal(app.workbookXmlEscape(`a<b>&"c"'d'`), "a&lt;b&gt;&amp;&quot;c&quot;&apos;d&apos;");
  assert.equal(app.workbookXmlEscape("x\u0000y\u0008z\ttab"), "xyz\ttab");
  assert.equal(app.workbookXmlEscape(null), "");
});

test("a worksheet writes numbers and booleans as typed cells and text as inline strings", () => {
  const xml = app.workbookWorksheet({title: "T", sections: [{label: "", tables: [{heading: "t", headings: ["a", "b", "c"], rows: [["x", 5, true]]}]}]});
  assert.match(xml, /<c r="A5" s="0" t="inlineStr"><is><t xml:space="preserve">x<\/t><\/is><\/c>/);
  assert.match(xml, /<c r="B5" s="0" t="n"><v>5<\/v><\/c>/);
  assert.match(xml, /<c r="C5" s="0" t="b"><v>1<\/v><\/c>/);
});

test("the workbook for a finished pipeline is a well-formed archive with one worksheet per phase", async () => {
  const run = runPipeline(examplePipelines().find(item => item.pipeline === "univ_a_pipeline"));
  const bytes = new Uint8Array(await run.app.createTrajectoryWorkbook(run.sheets).arrayBuffer());
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50, "starts with a ZIP local file header");
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, "ends with a ZIP end record");
  // Content types, package relationships, workbook, workbook relationships, styles, then the sheets.
  assert.equal(view.getUint16(end + 10, true), run.sheets.length + 5);
  assert.equal(view.getUint32(end + 16, true) + view.getUint32(end + 12, true), end, "directory offset and size reach the end record");
  const text = new TextDecoder().decode(bytes);
  const names = [...text.matchAll(/<sheet name="([^"]+)"/g)].map(match => match[1]);
  assert.equal(names.length, run.sheets.length);
  assert.equal(names[0], "T01 - Load");
  assert.equal(names.at(-1), "T99 - Completeness");
  assert.ok(names.every(name => name.length <= 31), "sheet names fit the spreadsheet limit");
  assert.equal(new Set(names).size, names.length, "sheet names are unique");
});
