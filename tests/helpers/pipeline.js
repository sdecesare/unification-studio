"use strict";

const {loadApp, plain} = require("./app.js");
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

/** Runs one pipeline from source tables to Completeness in a fresh app
 *  context and returns what the app would show and export. */
function runPipeline({pipeline, tables: inputs, decisions}) {
  const app = loadApp();
  const tables = inputs.map(input => sourceTable(app, input));
  const {domains, plan, planRuns} = decisions || mechanicalDecisions(tables);
  const session = app.value("session");
  const project = {format: "unification-studio", version: 2, id: "test", name: pipeline, sources: tables, phases: []};
  session.project.saved = project;

  const validation = app.trajectoryDomains(tables, app.columnAssignmentsFromDomains(domains));
  if (validation.error) return {app, outcome: "invalid domains", issue: validation.error};
  const state = app.newComposedTrajectory(tables, app.columnAssignmentsFromDomains(domains), domains, plan);
  const issue = app.replayComposedPattern(state, {plan, planRuns});
  const records = () => plain(app.preparationRecords(state).map(record =>
    ({kind: record.kind, title: record.title, skipped: Boolean(record.skipped)})));
  if (issue) return {app, state, tables, outcome: "blocked", issue, records: records()};

  app.enterTrajectoryDownstream(state, true);
  const history = session.run.history;
  const tuple = history.find(step => step.kind === "tuple-reduction");
  app.showSingleCompleteness(tuple);
  const completeness = session.ui.completeness.tables;
  const sheets = app.trajectoryWorkbookSheets(project, completeness, state, history);
  return {app, state, tables, history, tuple, completeness, sheets, outcome: "complete", records: records()};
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

module.exports = {runPipeline, evidence, mechanicalDecisions, skip};
