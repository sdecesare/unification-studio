"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {loadEngine, plain} = require("./helpers/app.js");
const {skip} = require("./helpers/pipeline.js");

const app = loadEngine();
const standard = plain(app.value("standardPatternPlan"));
const table = (name, columns, rows, dataset = "") => ({name, dataset, columns, rows});

function start(tables, domains, plan = standard) {
  return app.newComposedTrajectory(tables, app.columnAssignmentsFromDomains(domains), domains, plan);
}

test("validatePatternPlan accepts composable patterns only", () => {
  assert.equal(app.validatePatternPlan(standard), true);
  assert.equal(app.validatePatternPlan([]), true);
  assert.equal(app.validatePatternPlan(["union", "tupleReduction"]), false);
  assert.equal(app.validatePatternPlan(["constructor"]), false);
  assert.equal(app.validatePatternPlan("union"), false);
});

test("advancing passes patterns the input does not need and stops at the first one it does", () => {
  const state = start([table("t", ["a", "b"], [["1", "2"]])], [["d_a", "d_b"]]);
  app.advanceTrajectoryStage(state);
  assert.equal(state.plan[state.planCursor], "tableNames");
  assert.equal(state.stage, "tableNames");
});

test("replay stops with a message when a saved name-pushdown decision is missing", () => {
  const state = start([table("t", ["a"], [["1"]])], [["d_a"]]);
  assert.match(app.replayComposedPattern(state, {plan: standard, planRuns: {}}), /missing a name-pushdown decision/);
});

test("replay rejects a saved selection that does not fit the input", () => {
  const state = start([table("t", ["a"], [["1"]])], [["d_a"]]);
  const planRuns = {1: [{picks: [{tableIndex: 3}], domain: "d_t", valueName: ""}]};
  assert.match(app.replayComposedPattern(state, {plan: standard, planRuns}), /incompatible with the input/);
});

test("replay rejects a plan that names an unsupported pattern", () => {
  const state = start([table("t", ["a"], [["1"]])], [["d_a"]]);
  assert.match(app.replayComposedPattern(state, {plan: ["sort"], planRuns: {}}), /unsupported patterns/);
});

test("a trajectory blocks at union when table domains differ", () => {
  const state = start([table("a", ["x"], [["1"]]), table("b", ["z"], [["2"]])], [["d_x"], ["d_z"]]);
  assert.equal(app.replayComposedPattern(state, {plan: standard, planRuns: {1: [skip]}}), "Union requires compatible domain schemas.");
  assert.equal(state.stage, "blocked");
});

test("the final checks name what is missing", () => {
  const two = start([table("a", ["x"], [["1"]]), table("b", ["x"], [["2"]])], [["d_x"], ["d_x"]], []);
  assert.match(app.replayComposedPattern(two, {plan: [], planRuns: {}}), /requires one final table/);
  const unidentified = start([table("a", ["x"], [["1"]])], [["d_x"]], []);
  assert.match(app.replayComposedPattern(unidentified, {plan: [], planRuns: {}}), /no BIE-ID/);
  const unpushed = start([table("a", ["x"], [["1"]])], [["d_x"]], ["identifyCells"]);
  assert.match(app.replayComposedPattern(unpushed, {plan: ["identifyCells"], planRuns: {}}), /cell-to-column relationships are missing/);
});

test("column pushdown blocks when two final columns share a domain", () => {
  const plan = ["identifyCells", "columnPushdown"];
  const state = start([table("t", ["a", "b"], [["1", "2"]])], [["d_v", "d_v"]], plan);
  assert.match(app.replayComposedPattern(state, {plan, planRuns: {}}), /unambiguous reference carrier/);
});

test("a complete standard trajectory records one step per column for identification and pushdown", () => {
  const state = start([table("t", ["a", "b"], [["1", "2"], ["1", "3"]])], [["d_a", "d_b"]]);
  assert.equal(app.replayComposedPattern(state, {plan: standard, planRuns: {1: [skip]}}), undefined);
  assert.equal(state.stage, "downstream");
  assert.deepStrictEqual(plain(app.preparationRecords(state).map(record => [record.kind, Boolean(record.skipped)])),
    [["tableNames", true], ["identifyCells", false], ["identifyCells", false], ["columnPushdown", false], ["columnPushdown", false]]);
});

test("the final patterns run on the engine alone and each runs once", () => {
  const state = start([table("t", ["a", "b"], [["1", "2"], ["1", "3"]])], [["d_a", "d_b"]]);
  app.replayComposedPattern(state, {plan: standard, planRuns: {1: [skip]}});
  const patterns = app.value("microPatterns");
  assert.equal(patterns.identifyColumns.needed(state), true);
  assert.equal(patterns.tupleReduction.needed(state), true);
  app.completeTrajectory(state);
  app.completeTrajectory(state);
  assert.equal(patterns.identifyColumns.needed(state), false);
  assert.equal(patterns.tupleReduction.needed(state), false);
  const downstream = state.records.filter(record => record.scope === "downstream");
  assert.deepStrictEqual(plain(downstream.map(record => record.kind)), ["identify-columns", "tuple-reduction"]);
  const tuple = downstream[1];
  assert.deepStrictEqual(plain(tuple.tuples), [["TUP-1"], ["TUP-2"]]);
  assert.deepStrictEqual(plain(tuple.places), [["place1", "a"], ["place2", "b"]]);
  assert.deepStrictEqual(plain(tuple.mapping), [["TUP-1", "C1-01", "place1"], ["TUP-1", "C2-01", "place2"],
    ["TUP-2", "C1-01", "place1"], ["TUP-2", "C2-02", "place2"]]);
});

test("the run derived from a finished trajectory lists preparation and final steps in order", () => {
  const state = start([table("t", ["a"], [["1"]])], [["d_a"]]);
  app.replayComposedPattern(state, {plan: standard, planRuns: {1: [skip]}});
  app.completeTrajectory(state);
  const run = app.downstreamRun(state);
  assert.deepStrictEqual(plain(run.table), {name: "t", columns: ["a"], rows: [["C1-01"]]});
  assert.deepStrictEqual(plain(run.history.map(step => step.kind || "cells")),
    ["cells", "pushdown", "identify-column", "identify-columns", "tuple-reduction"]);
  assert.equal(app.resolveOriginalValue(run, "C1-01", "value"), "1");
  assert.equal(app.resolveOriginalValue(run, "TUP-1", "tuple"), "1");
});
