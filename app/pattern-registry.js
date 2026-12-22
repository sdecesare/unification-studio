"use strict";

const microPatterns = {
  columnNames: {
    title: "Push down column names / unpivot",
    description: "Combine columns sharing a domain and introduce their names as values.",
    stage: "columnNames", requiresChoice:true, execute:(state,config)=>applyNamePattern(state,"columnNames",config), needed: state => repeatedDomainGroups(state.tables).length > 0
  },
  tableNames: {
    title: "Push down table names",
    description: "Introduce selected source table names as cell values.",
    stage: "tableNames", requiresChoice:true, execute:(state,config)=>applyNamePattern(state,"tableNames",config), needed: state => state.tables.length > 0
  },
  datasetNames: {
    title: "Push down dataset names",
    description: "Introduce named datasets as cell values.",
    stage: "datasetNames", requiresChoice:true, execute:(state,config)=>applyNamePattern(state,"datasetNames",config), needed: state => state.tables.some(item => item.dataset)
  },
  union: {
    title: "Union",
    description: "Combine tables whose domain schemas correspond.",
    stage: "union", execute:applyUnionPattern, needed: state => state.tables.length > 1,
    issue: state => unionTrajectory(state.tables) ? "" : "Union requires compatible domain schemas."
  },
  identifyCells: {
    title: "Surfontologise cells",
    description: "Assign shared identifiers to the currently unidentified values in each domain.",
    stage: "additional", execute:state=>recordTrajectoryDomain(state), needed: state => hasUnidentifiedCells(state)
  },
  columnPushdown: {
    title: "Column pushdown",
    description: "Relate identified cell objects to their columns.",
    stage: "additionalColumnPushdown", execute:state=>recordTrajectoryPushdown(state),
    needed: state => state.tables.some(item => item.columns.some((column, index) =>
      item.rows.some(row => row[index].identified && !column.pushedValues?.includes(row[index].value)))),
    issue: state => hasUnidentifiedCells(state) ? "Surfontologise the remaining cells before column pushdown." : referencePushdownIssue(state)
  },
  identifyColumns: {
    title: "Surfontologise columns",
    description: "Assign identifiers to the final column objects.",
    execute: state => executeColumnIdentification(state), needed: state => !downstreamRecord(state, "identify-columns")
  },
  tupleReduction: {
    title: "Tuple arity reduction",
    description: "Assign tuple IDs and represent their places.",
    execute: state => executeTupleReduction(state), needed: state => !downstreamRecord(state, "tuple-reduction")
  },
  completeness: {
    title: "Completeness",
    description: "Review the active tables, graph, catalogue and provenance."
  }
};

const composablePatternIds = ["columnNames","tableNames","datasetNames","union","identifyCells","columnPushdown"];

const finalPatternIds = ["identifyColumns","tupleReduction","completeness"];

const standardPatternPlan = ["columnNames","tableNames","datasetNames","union","identifyCells","columnPushdown"];

const earlyIdentifyPlan = ["identifyCells","columnNames","tableNames","datasetNames","union","identifyCells","columnPushdown"];

function hasUnidentifiedCells(state) {
  return state.tables.some(item => item.rows.some(row => row.some(cell => !cell.identified)));
}

function finalPatternIssue(state) {
  if (state.tables.length !== 1) return "The current Completeness implementation requires one final table. Add a compatible Union, or revise the preceding transformations.";
  if (hasUnidentifiedCells(state)) return "Some cells have no BIE-ID. Add a Surfontologise cells pattern.";
  if (microPatterns.columnPushdown.needed(state)) return "Some cell-to-column relationships are missing. Add a Column pushdown pattern.";
  return "";
}

function validatePatternPlan(plan) {
  return Array.isArray(plan) && plan.every(id => composablePatternIds.includes(id));
}

function advanceComposedPlan(state) {
  state.planIssue = "";
  while (state.planCursor < state.plan.length) {
    const id = state.plan[state.planCursor];
    const pattern = microPatterns[id];
    if (!pattern?.stage) {
      state.planIssue = "The trajectory contains an unsupported pattern.";
      state.stage = "blocked";
      return;
    }
    state.stage = pattern.stage;
    const structuralAfterPush=isProformaState(state)&&["columnNames","tableNames","datasetNames","union"].includes(id)&&
      preparationRecords(state).some(record=>record.kind==="columnPushdown")&&pattern.needed(state);
    const issue = structuralAfterPush ? "Complete structural transformations before consuming reference carriers with PF02." : pattern.issue?.(state);
    if (issue) {
      state.planIssue = issue;
      state.stage = "blocked";
      return;
    }
    if (pattern.needed(state)) return;
    state.planCursor++;
  }
  state.planIssue = finalPatternIssue(state);
  state.stage = state.planIssue ? "blocked" : "downstream";
}

function currentIdentificationStage(state) {
  return state.plan ? "plan:" + state.planCursor : state.stage;
}

function newComposedTrajectory(tables, pieces, domains, plan = standardPatternPlan) {
  const state = createCellTrajectory(tables, pieces, domains);
  state.plan = [...plan];
  state.planCursor = 0;
  state.planRuns = {};
  return state;
}

function applyNamePattern(state, stage, config) {
  const before = state.tables;
  const planIndex=state.planCursor;
  const {picks, domain, valueName, nameColumn = domain} = config;
  if (picks.length) state.tables = stage === "columnNames"
    ? pushColumnNames(before, picks, domain, valueName, nameColumn, state.directUnpivot)
    : pushCarrierNames(before, picks.map(group => group.tableIndex), domain, stage === "tableNames" ? "table name" : "dataset name", nameColumn);
  if (stage === "columnNames" && state.structuralFirst) (state.choices.columnNames ||= []).push(config);
  else state.choices[stage] = config;
  if (state.plan) {
    (state.planRuns[state.planCursor] ||= []).push(config);
    if (stage !== "columnNames" || !picks.length) state.planCursor++;
  } else {
    state.stage = {columnNames: state.structuralFirst && picks.length ? "columnNames" : "tableNames",
      tableNames:"datasetNames", datasetNames:"union"}[stage];
  }
  addPreparationRecord(state,{title:trajectoryTitles[stage], before, after:state.tables, patternId:stage, planIndex, skipped:!picks.length,
    description:picks.length ? "Selected names become cell values in the " + domain + " domain." : "This pushdown was skipped."});
  advanceTrajectoryStage(state);
}

function applyUnionPattern(state) {
  const planIndex=state.planCursor;
  const before = state.tables;
  const unified = unionTrajectory(before);
  if (!unified) return false;
  state.tables = unified;
  if (state.plan) state.planCursor++;
  else state.stage = "additional";
  addPreparationRecord(state,{title:"Union",before,after:unified,patternId:"union",planIndex,
    description:"Combine rows using the matching domains, retaining the source of every cell."});
  advanceTrajectoryStage(state);
  return true;
}

function replayComposedPattern(state, pattern) {
  if (!validatePatternPlan(pattern.plan)) return "This saved trajectory has unsupported patterns.";
  state.plan=[...pattern.plan];state.planCursor=0;state.planRuns={};state.planStarted=true;
  advanceTrajectoryStage(state);
  while (state.stage!=="downstream") {
    if (state.stage==="blocked") return state.planIssue;
    const id=state.plan[state.planCursor];
    const definition=microPatterns[id];
    if (definition.requiresChoice) {
      const configurations=pattern.planRuns?.[state.planCursor] || [];
      const config=configurations[(state.planRuns[state.planCursor]||[]).length];
      if (!config) return "The saved trajectory is missing a name-pushdown decision.";
      const picks=config.picks;
      if (!Array.isArray(picks) || picks.some(group=>!state.tables[group.tableIndex] ||
        (id==="datasetNames" && !state.tables[group.tableIndex].dataset) ||
        (id==="columnNames" && !repeatedDomainGroups(state.tables).some(candidate=>
          candidate.tableIndex===group.tableIndex && candidate.domain===group.domain &&
          JSON.stringify(candidate.columns)===JSON.stringify(group.columns))))) {
        return "The saved name-pushdown selection is incompatible with the input.";
      }
      definition.execute(state,config);
    } else definition.execute(state);
  }
  return undefined;
}

// The final patterns act on the single prepared table. They record their
// result on the trajectory, like the preparation patterns.
function downstreamRecord(state, kind) {
  return ensureTransformationRecords(state).find(step => step.scope === "downstream" && step.kind === kind);
}

function addDownstreamStateRecord(state, step) {
  const recorded = {...step, scope: "downstream"};
  ensureTransformationRecords(state).push(recorded);
  return recorded;
}

function executeColumnIdentification(state) {
  return addDownstreamStateRecord(state, proformaColumnIdentification(state));
}

function executeTupleReduction(state) {
  const table = downstreamTable(state);
  const places = table.columns.map((name, column) => ["place" + (column + 1), name]);
  const tuples = table.rows.map((_, row) => ["TUP-" + (row + 1)]);
  const mapping = table.rows.flatMap((row, index) => row.map((object, column) =>
    [tuples[index][0], object, places[column][0]]));
  return addDownstreamStateRecord(state, {kind: "tuple-reduction", title: "Tuple arity reduction", before: table, places, tuples, mapping});
}

// Runs the final patterns that have not run yet, on a trajectory whose
// preparation is complete.
function completeTrajectory(state) {
  for (const id of ["identifyColumns", "tupleReduction"]) {
    if (microPatterns[id].needed(state)) microPatterns[id].execute(state);
  }
  return state;
}
