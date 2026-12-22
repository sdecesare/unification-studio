"use strict";

// Screens for the phases after preparation: column pushdown, column
// identification and tuple arity reduction, and the phase list that links them.

const singleColumnPhases = [
  {kind: undefined, label: name => "Surfontologise " + name + " cells", run: (_, column) => {
    session.run.selection = {kind: "column", column};
    showSelect();
  }},
  {kind: "pushdown", label: name => "Push down " + name, run: (name, column) => {
    recordPushdownStep(name, column);
    showResult(session.run.history.length - 1);
  }},
  {kind: "identify-column", label: name => "Surfontologise column " + name, run: (name, column) => {
    recordColumnStep(name, column);
    showResult(session.run.history.length - 1);
  }}
];

function singlePhases() {
  const phases = session.run.source?.trajectory ? trajectoryPhaseEntries(session.run.source.trajectory, true).map((entry, index) =>
    ({...entry, group: "trajectory-" + index})) : [{group: 0, title: labels[0], action: showLoadedTable}];
  if (session.run.source?.layout && !session.run.source.trajectory) {
    phases.push({group: 0.5, title: "Specify domains", action: showDomainSpecification});
  }
  let ready = true;
  if(isProformaState(session.run.source?.trajectory)){
    const index=session.run.history.findIndex(step=>step.kind==="identify-columns");
    ready=index>=0;
    phases.push({group:3,title:"Surfontologise columns",pending:!ready,
      action:ready?()=>showResult(index):showColumnIdentification});
  }else singleColumnPhases.forEach(({kind, label, run}, index) => {
    if (session.run.source?.trajectory && index === 0) return;
    if (session.run.source?.trajectory?.inlineColumnPushdown && kind === "pushdown") return;
    const completed = new Map();
    session.run.history.forEach((step, stepIndex) => {
      if (step.kind === kind) completed.set(step.column, stepIndex);
    });
    session.run.table.columns.forEach((name, column) => {
      const recorded = completed.get(column);
      const action = recorded !== undefined ? () => showResult(recorded) : ready ? () => run(name, column) : undefined;
      phases.push({group: index + 1, column, title: label(name), action, pending: recorded === undefined});
    });
    ready = ready && completed.size === session.run.table.columns.length;
  });
  const tupleIndex = session.run.history.findIndex(step => step.kind === "tuple-reduction");
  const tupleDone = tupleIndex >= 0;
  phases.push({group: 4, title: labels[4], action: ready ? showTupleReduction : undefined, pending: !tupleDone},
    {group: 5, title: labels[5], action: tupleDone ? () => {
      session.run.viewing = tupleIndex;
      showSingleCompleteness(session.run.history[tupleIndex]);
    } : undefined});
  return phases;
}

function singleContinuation(group) {
  const next = singlePhases().find(phase => phase.group >= group && phase.pending && phase.action);
  if (!next) return button("View tuple arity reduction", showTupleReduction, "primary");
  const action = next.group === 1 ? () => runStep(next.column) : next.action;
  return button("Continue to " + next.title[0].toLowerCase() + next.title.slice(1), action, "primary");
}

function renderSinglePhases(group, column) {
  const phases = singlePhases();
  const active = phases.findIndex(phase => phase.group === group &&
    (column === undefined || phase.column === column));
  renderPhases(phases.map(phase => phase.title), active,
    new Map(phases.map((phase, position) => [position, phase.action])));
}

function transformedColumns() {
  return new Set(session.run.history.filter(step => !step.kind).map(step => step.column));
}

function valueColumns(steps = session.run.history) {
  return new Map(steps.filter(step => !step.kind).map(step => [step.column, "value"]));
}

function runEntirePattern() {
  const state = session.run.source?.trajectory;
  if (isProformaState(state)) {
    completeTrajectory(state);
    session.run.history = downstreamHistory(state);
    showResult(session.run.history.length - 1);
    return;
  }
  const completed = transformedColumns();
  for (const column of session.run.table.columns.keys()) {
    if (!completed.has(column)) recordCellStep(column);
  }
  for (const [column, name] of session.run.table.columns.entries()) {
    if (!session.run.history.some(step => step.kind === "pushdown" && step.column === column)) recordPushdownStep(name, column);
  }
  if(isProformaState(session.run.source?.trajectory)){
    if(!session.run.history.some(step=>step.kind==="identify-columns"))recordAllColumnsStep();
  }else for (const [column, name] of session.run.table.columns.entries()) {
    if (!session.run.history.some(step => step.kind === "identify-column" && step.column === column)) recordColumnStep(name, column);
  }
  if (!session.run.history.some(step => step.kind === "tuple-reduction")) recordTupleStep();
  showResult(session.run.history.length - 1);
}

function showResult(index) {
  session.run.viewing = index;
  const step = session.run.history[index];
  if (step.kind === "tuple-reduction") {
    showTupleResult(step);
    return;
  }
  if (step.kind === "pushdown") { showPushdownResult(step); return; }
  if (step.kind === "identify-columns") {showAllColumnsResult(step);return;}
  if (step.kind) {
    showColumnResult(step);
    return;
  }
  const {before, after, column, mapping} = step;
  const name = before.columns[column];
  page(1, "Inspect the cell result", "Click a value or identifier to trace its match across the tables.", false, column);
  const layout = el("div", undefined, "grid");
  function highlight(id) {
    layout.querySelectorAll("[data-link]").forEach(node => {
      const selected = node.dataset.link === id;
      node.classList.toggle("linked", selected);
      node.setAttribute("aria-pressed", String(selected));
    });
  }
  const left = el("section", undefined, "pane");
  left.append(el("h2", "Before"), grid(before.name, before.columns, before.rows,
    {linkColumn: column, keys: before.rows.map(row => mapping.get(row[column])), link: highlight,
      originals: valueColumns(session.run.history.slice(0, index))}));
  const right = el("section", undefined, "pane after");
  const entries = [...mapping].map(([value, id]) => [id, value]);
  const keys = entries.map(([id]) => id);
  right.append(el("h2", "After"), grid(after.name, after.columns, after.rows,
    {linkColumn: column, keys: after.rows.map(row => row[column]), link: highlight,
      originals: valueColumns(session.run.history.slice(0, index + 1))}));
  right.append(grid(name + " · Reference objects", ["bie_ids"], keys.map(id => [id]),
    {linkColumn: 0, keys, link: highlight, originals: new Map([[0, "value"]])}));
  right.append(grid(name + " · Value mapping", ["bie_ids", "values"], entries,
    {linkColumn: 0, keys, link: highlight, originals: new Map([[0, "value"]])}));
  layout.append(left, right);
  const actions = el("div", undefined, "actions");
  actions.append(button("Transform another column", () => {
    session.run.selection = null;
    showSelect();
  }));
  actions.append(singleContinuation(1));
  screen.append(layout, actions);
}

function sourceColumnPath(name,column) {
  return legacySourceColumnPath(session.run.table,name,column);
}

function recordColumnStep(name, column) {
  const path = sourceColumnPath(name, column);
  addDownstreamRecord(session.run,{kind: "identify-column", title: "Surfontologise column " + name,
    column, path, id: "COL-" + (column + 1)});
}

function showColumnResult(step) {
  page(3, step.title, "The identifier represents the source column itself.", false, step.column);
  const previous = session.run.history.slice(0, session.run.viewing).filter(item => item.kind === "identify-column");
  const mappings = [...previous, step].map(item => [item.id, item.path]);
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  const pushed = session.run.history.find(item => item.kind === "pushdown" && item.column === step.column);
  const relation = {originals: new Map([[0, "value"]])};
  before.append(el("h2", "Before"), grid("cells_in_columns", ["cells", "columns"], pushed.rows, relation));
  const after = el("section", undefined, "pane after");
  after.append(el("h2", "After"),
    grid("cells_in_columns", ["cells", "columns"], pushed.rows.map(([value]) => [value, step.id]),
      {originals: new Map([[0, "value"], [1, "column"]])}),
    grid("column_objects", ["column_objects"], mappings.map(([id]) => [id]),
      {originals: new Map([[0, "column"]])}),
    grid("column_objects_values", ["bie_ids", "values"], mappings,
      {originals: new Map([[0, "column"]])}));
  if (session.run.source?.trajectory) {
    if (mappings.length === session.run.table.columns.length) {
      const ids = new Map([...previous, step].map(item => [item.column, item.id]));
      after.append(grid("element_object_set_column", ["objects", "columns"], session.run.history.filter(item => item.kind === "pushdown")
        .flatMap(item => item.rows.map(([value]) => [value, ids.get(item.column)])), {originals: new Map([[0, "value"], [1, "column"]])}));
    }
    appendTrajectoryCatalogueChanges(before, after, trajectoryDownstreamCatalogueChanges(session.run.source.trajectory, session.run.history, step, trajectoryPipelineName()));
  }
  layout.append(before, after);
  const sourceTable = el("details");
  sourceTable.append(el("summary", "View source table"),
    grid(session.run.table.name, session.run.table.columns, session.run.table.rows, {originals: valueColumns()}));
  screen.append(layout, singleContinuation(3), sourceTable);
}

function recordPushdownStep(name, column) {
  const values = session.run.history.find(step => !step.kind && step.column === column);
  const rows = [...values.mapping.values()].map(id => [id, sourceColumnPath(name, column)]);
  session.run.history.push({kind: "pushdown", title: "Push down " + name, column, rows});
}

function showPushdownResult(step) {
  const name = session.run.table.columns[step.column];
  page(2, step.title, "Move the source column path into the data alongside each reference value.", false, step.column);
  const previous = session.run.history.slice(0, session.run.viewing).filter(item => item.kind === "pushdown").flatMap(item => item.rows);
  const columns = ["cells", "columns"];
  const relation = {originals: new Map([[0, "value"], [1, "column"]])};
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  before.append(el("h2", "Before"),
    grid(name + " · Reference objects", ["bie_ids"], step.rows.map(([id]) => [id]),
      {originals: new Map([[0, "value"]])}));
  if (previous.length) before.append(grid("cells_in_columns", columns, previous, relation));
  const after = el("section", undefined, "pane after");
  after.append(el("h2", "After"), grid("cells_in_columns", columns, [...previous, ...step.rows], relation));
  if (session.run.source?.trajectory) appendTrajectoryCatalogueChanges(before, after, trajectoryDownstreamCatalogueChanges(session.run.source.trajectory, session.run.history, step, trajectoryPipelineName()));
  layout.append(before, after);
  const sourceTable = el("details");
  sourceTable.append(el("summary", "View source table"),
    grid(session.run.table.name, session.run.table.columns, session.run.table.rows, {originals: valueColumns()}));
  screen.append(layout, singleContinuation(2), sourceTable);
}

function showTupleReduction() {
  const existing = session.run.history.findIndex(step => step.kind === "tuple-reduction");
  if (existing >= 0) {
    showResult(existing);
    return;
  }
  page(4, "Tuple arity reduction", "Use the identified source table to give each row a tuple identifier.",false,undefined,"tuple");
  screen.append(grid(session.run.table.name, session.run.table.columns, session.run.table.rows, {originals: valueColumns()}),
    button("Run tuple arity reduction", () => {
      recordTupleStep();
      showResult(session.run.history.length - 1);
    }, "primary"));
}

function recordTupleStep() {
  const state = session.run.source?.trajectory;
  if (isProformaState(state)) {
    microPatterns.tupleReduction.execute(state);
    session.run.history = downstreamHistory(state);
    return;
  }
  const places = session.run.table.columns.map((name, column) => ["place" + (column + 1), name]);
    const tuples = session.run.table.rows.map((_, row) => ["TUP-" + (row + 1)]);
    const mapping = session.run.table.rows.flatMap((row, index) => row.map((object, column) =>
      [tuples[index][0], object, places[column][0]]));
    addDownstreamRecord(session.run,{kind: "tuple-reduction", title: "Tuple arity reduction", before: session.run.table, places, tuples, mapping});
}

function showTupleResult(step) {
  if(isProformaState(session.run.source?.trajectory)){
    page(4,step.title,"Each input row has a tuple ID. The mapping records the object at each generic place.",false,undefined,"result");
    screen.append(renderProformaDownstream(step),button("View completeness",()=>showSingleCompleteness(step),"primary"));
    return;
  }
  page(4, step.title, "Each input row has a tuple ID. The mapping records the object at each place in that tuple.",false,undefined,"result");
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  before.append(el("h2", "Before"),
    grid(step.before.name, step.before.columns, step.before.rows, {originals: valueColumns()}));
  const after = el("section", undefined, "pane after");
  after.append(el("h2", "After"),
    grid(session.run.source?.trajectory ? step.before.name.replace(/\.csv$/i, "") + "_tuples" : step.before.name + " · Tuples", ["tuples"], step.tuples, {originals: new Map([[0, "tuple"]])}),
    grid("tuple_place_tuple_mapping", ["tuples", "objects", "places"], step.mapping,
      {originals: new Map([[0, "tuple"], [1, "value"]])}),
    grid("Places", ["Place", "Source column"], step.places));
  if (session.run.source?.trajectory) {
    const provenance = sourceProvenance(step, new Map(session.run.history.filter(item => item.kind === "identify-column").map(item => [item.column, item.id])),
      new Map(session.run.history.filter(item => !item.kind).map(item => [item.column, item.domain])),session.run,currentProject());
    if (provenance) after.append(grid("object_source_provenance", ["tuples", "objects", "column_objects", "places", "domain_names",
      "source_dataset", "source_table", "source_kind", "source_row", "source_column", "source_column_number", "source_value"], provenance));
    appendTrajectoryCatalogueChanges(before, after, trajectoryDownstreamCatalogueChanges(session.run.source.trajectory, session.run.history, step, trajectoryPipelineName()));
  }
  layout.append(before, after);
  const actions = el("div", undefined, "actions");
  actions.append(button("View completeness", () => showSingleCompleteness(step), "primary"));
  screen.append(layout, actions);
}
