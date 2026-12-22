"use strict";

// Reads the example pipelines under tests/resources/example_pipelines.
// Layout: <pipeline>_pipeline/<dataset>/<table>/<table>.csv with a
// <table>.schema.csv beside it.
const fs = require("node:fs");
const path = require("node:path");

const examplesRoot = path.join(__dirname, "..", "resources", "example_pipelines");
const directories = folder => fs.readdirSync(folder, {withFileTypes: true})
  .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();

function examplePipelines() {
  return directories(examplesRoot).map(pipeline => {
    const [dataset] = directories(path.join(examplesRoot, pipeline));
    const datasetFolder = path.join(examplesRoot, pipeline, dataset);
    const tables = directories(datasetFolder).map(name => ({
      name, dataset,
      csv: fs.readFileSync(path.join(datasetFolder, name, name + ".csv"), "utf8"),
      schemaCsv: fs.readFileSync(path.join(datasetFolder, name, name + ".schema.csv"), "utf8")
    }));
    return {pipeline, dataset, tables};
  });
}

/** Builds a source table the way the load screen does: first row as column
 *  names, then inferred column types and typed values. */
function sourceTable(app, {name, dataset, csv}) {
  const [columns, ...rawRows] = app.parseCsv(csv);
  const columnTypes = app.sourceColumnTypes(rawRows, columns.length);
  return {name, dataset, columns, columnTypes,
    rows: rawRows.map(row => row.map((value, index) => app.typedValue(value, columnTypes[index])))};
}

module.exports = {examplePipelines, sourceTable, examplesRoot};
