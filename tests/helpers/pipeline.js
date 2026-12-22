"use strict";

const {loadEngine, loadApp, plain} = require("./app.js");
const {sourceTable} = require("./examples.js");

const skip = {picks: [], domain: "", valueName: ""};

/** Decisions that need no judgement: one domain per distinct column name,
 *  the standard trajectory, and no name pushdowns except that a pipeline
 *  with several tables pushes down its table names before the union. */
function mechanicalDecisions(tables) {
  const pushTables = tables.length > 1;
  return {
    domains: tables.map(table => table.columns.map(name => "d_" + name)),
    plan: ["columnNames", "tableNames", "datasetNames", "union", "identifyCells", "columnPushdown"],
    // Keyed by position in the plan; each entry is the choice for one run of that pattern.
    planRuns: {
      1: [pushTables ? {picks: tables.map((_, tableIndex) => ({tableIndex})), domain: "d_table_name",
        valueName: "", nameColumn: "table_name"} : skip],
      2: [skip]
    }
  };
}

function prepare(app, {pipeline, tables: inputs, decisions}) {
  const tables = inputs.map(input => sourceTable(app, input));
  const {domains, plan, planRuns} = decisions || mechanicalDecisions(tables);
  const project = {format: "unification-studio", version: 2, id: "test", name: pipeline, sources: tables, phases: []};
  const validation = app.trajectoryDomains(tables, app.columnAssignmentsFromDomains(domains));
  if (validation.error) return {app, tables, project, outcome: "invalid domains", issue: validation.error};
  const state = app.newComposedTrajectory(tables, app.columnAssignmentsFromDomains(domains), domains, plan);
  const issue = app.replayComposedPattern(state, {plan, planRuns});
  const records = plain(app.preparationRecords(state).map(record =>
    ({kind: record.kind, title: record.title, skipped: Boolean(record.skipped)})));
  return {app, tables, project, state, records, outcome: issue ? "blocked" : "complete", issue};
}

/** Runs one pipeline from source tables to Completeness using only the engine
 *  and model files. No page code is loaded. */
function runPipeline(input) {
  const prepared = prepare(loadEngine(), input);
  if (prepared.outcome !== "complete") return prepared;
  const {app, state, project} = prepared;
  app.completeTrajectory(state);
  const run = app.downstreamRun(state);
  const tuple = run.history.find(step => step.kind === "tuple-reduction");
  const completeness = app.completenessTableViews(tuple, run, project).tables;
  const sheets = app.trajectoryWorkbookSheets(project, completeness, state, run.history);
  return {...prepared, run, history: run.history, tuple, completeness, sheets};
}

/** The same pipeline driven the way the page drives it: through the view
 *  files, against a stand-in page. */
function runPipelineThroughViews(input) {
  const prepared = prepare(loadApp(), input);
  if (prepared.outcome !== "complete") return prepared;
  const {app, state, project} = prepared;
  const session = app.value("session");
  session.project.saved = project;
  app.enterTrajectoryDownstream(state, true);
  const tuple = session.run.history.find(step => step.kind === "tuple-reduction");
  app.showSingleCompleteness(tuple);
  const completeness = session.ui.completeness.tables;
  const sheets = app.trajectoryWorkbookSheets(project, completeness, state, session.run.history);
  return {...prepared, run: session.run, history: session.run.history, tuple, completeness, sheets};
}

/** The part of a run that is stored as the expected output. */
function evidence(run) {
  if (run.outcome !== "complete") return plain({outcome: run.outcome, issue: run.issue, records: run.records});
  const table = item => ({heading: item.heading, headings: item.headings, rows: item.rows,
    ...(item.originals?.length ? {originals: item.originals} : {})});
  return plain({outcome: run.outcome, records: run.records,
    sheets: run.sheets.map(sheet => ({title: sheet.title, description: sheet.description,
      sections: sheet.sections.map(section => ({label: section.label, tables: section.tables.map(table)})),
      inventory: sheet.inventory ? table(sheet.inventory) : null}))});
}

module.exports = {runPipeline, runPipelineThroughViews, evidence, mechanicalDecisions, skip};
