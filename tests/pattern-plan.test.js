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
