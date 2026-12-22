"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");
const {examplePipelines} = require("./helpers/examples.js");
const {runPipeline} = require("./helpers/pipeline.js");

const app = loadEngine();
const project = changes => ({format: "unification-studio", version: 2, name: "p", sources: [], phases: [], ...changes});
// validProject returns a truthy or falsy value, not always a boolean.
const valid = candidate => Boolean(app.validProject(candidate));

test("validProject accepts a minimal pipeline file", () => {
  assert.equal(valid(project()), true);
  assert.equal(valid(project({version: 1})), true);
});

test("validProject rejects the wrong format, version or shape", () => {
  assert.equal(valid(null), false);
  assert.equal(valid(project({format: "something-else"})), false);
  assert.equal(valid(project({version: 3})), false);
  assert.equal(valid(project({name: 5})), false);
  assert.equal(valid(project({sources: [{name: "t", columns: ["a"], rows: [[{nested: true}]]}]})), false);
  assert.equal(valid(project({phases: [{heading: "x"}]})), false);
});

test("validProject accepts typed source values", () => {
  assert.equal(valid(project({sources: [{name: "t", columns: ["a", "b", "c"], rows: [["x", 1, true]]}]})), true);
});

test("checkpoints are validated by mode", () => {
  assert.equal(valid(project({checkpoint: {mode: "load", files: []}})), true);
  assert.equal(valid(project({checkpoint: {mode: "load"}})), false);
  assert.equal(valid(project({checkpoint: {mode: "trajectory"}})), false);
  assert.equal(valid(project({checkpoint: {mode: "trajectory", state: {originals: [], tables: [], pieces: [], maps: [], records: [], plan: ["sort"]}}})), false);
  assert.equal(valid(project({checkpoint: {mode: "trajectory", state: {originals: [], tables: [], pieces: [], maps: [], records: [], plan: ["union"]}}})), true);
  assert.equal(valid(project({checkpoint: {mode: "unknown"}})), false);
  assert.equal(valid(project({version: 1, checkpoint: {mode: "unknown"}})), true);
});

test("a finished pipeline survives being saved to text and read back", () => {
  const example = examplePipelines().find(item => item.pipeline === "univ_a_pipeline");
  const run = runPipeline(example);
  const saved = {...run.project, checkpoint: {mode: "single", table: run.run.table, source: run.run.source,
    selection: null, activePattern: null, viewing: run.history.indexOf(run.tuple), route: "completeness"}};
  run.app.value("session").ui.completeness = {tables: run.completeness};
  saved.phases = run.app.structuredPhaseSnapshots(saved);
  const reread = JSON.parse(JSON.stringify(saved));
  assert.equal(valid(reread), true);
  assert.deepStrictEqual(reread.phases.map(phase => phase.heading), plain(run.sheets.map(sheet => sheet.title === "Load" ? "Loaded tables" : sheet.title)));
  // The saved state alone is enough to rebuild the downstream history.
  const rebuilt = app.downstreamHistory(reread.checkpoint.source.trajectory);
  assert.deepStrictEqual(rebuilt.map(step => step.kind || "cells"), plain(run.history.map(step => step.kind || "cells")));
});

test("writeProject stores the pipeline under its id and reports storage failure", () => {
  const stored = new Map();
  const candidate = project({id: "abc"});
  assert.equal(app.writeProject(candidate, {setItem: (key, value) => stored.set(key, value)}), true);
  assert.deepStrictEqual([...stored.keys()], [app.value("projectPrefix") + "abc"]);
  assert.equal(JSON.parse(stored.get(app.value("projectPrefix") + "abc")).name, "p");
  assert.equal(typeof candidate.updatedAt, "string");
  assert.equal(app.writeProject(candidate, {setItem() { throw Error("quota exceeded"); }}), false);
});
