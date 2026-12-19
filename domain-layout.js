"use strict";

// Match pieces within a source row. A single value repeats alongside wider pieces.
function composeDomainLayout(tables, pieces) {
  const columns = [...new Set(pieces.map(piece => piece.domain))];
  const rows = [];
  const origins = [];
  for (const [tableIndex, table] of tables.entries()) {
    const tablePieces = pieces.filter(piece => piece.kind === "dataset-name"
      ? piece.dataset === table.dataset : piece.tableIndex === tableIndex)
      .sort((left, right) => (left.left ?? -1) - (right.left ?? -1));
    for (const [rowIndex, row] of table.rows.entries()) {
      const context = {dataset: table.dataset || "", table: table.name};
      const entry = (value, kind, sourceRow = "", sourceColumn = "", columnNumber = "") => ({
        ...context, value, kind, sourceRow, sourceColumn, columnNumber
      });
      const values = columns.map(domain => tablePieces.filter(piece => piece.domain === domain)
        .flatMap(piece => {
          if (piece.kind === "dataset-name") return [entry(table.dataset, "dataset name")];
          if (piece.kind === "table-name") return [entry(table.name, "table name")];
          if (piece.kind === "headers") return table.columns.slice(piece.left, piece.right + 1)
            .map((value, offset) => entry(value, "column header", "", value, String(piece.left + offset + 1)));
          if (rowIndex < piece.top || rowIndex > piece.bottom) return [];
          return row.slice(piece.left, piece.right + 1).map((value, offset) => {
            const column = piece.left + offset;
            return entry(value, "cell", String(rowIndex + 1), table.columns[column], String(column + 1));
          });
        }));
      const width = Math.max(0, ...values.map(items => items.length));
      if (!width) continue;
      if (values.some(items => items.length > 1 && items.length !== width)) {
        return {columns, rows: [], error: `${table.name}, row ${rowIndex + 1} has pieces of incompatible widths.`};
      }
      for (let index = 0; index < width; index++) {
        const sources = values.map(items => items[items.length === 1 ? 0 : index] || entry("", "unassigned", String(rowIndex + 1)));
        origins.push(sources);
        rows.push(sources.map(source => source.value));
      }
    }
  }
  return {columns, rows, origins};
}

function trajectoryDomains(tables, pieces) {
  const domains = [];
  for (const [tableIndex, item] of tables.entries()) {
    const columns = [];
    for (const [columnIndex, name] of item.columns.entries()) {
      const assigned = item.rows.map((_, row) => pieces.find(piece => piece.kind === "cells" &&
        piece.tableIndex === tableIndex && piece.left <= columnIndex && piece.right >= columnIndex &&
        piece.top <= row && piece.bottom >= row)?.domain);
      if (assigned.some(domain => !domain) || new Set(assigned).size !== 1) {
        return {error: `Assign every cell in ${item.dataset ? item.dataset + " / " : ""}${item.name}.${name} to one domain.`};
      }
      columns.push(assigned[0]);
    }
    domains.push(columns);
  }
  return {domains};
}

const trajectoryTitles = {columnNames: "Push down column names", tableNames: "Push down table names",
  datasetNames: "Push down dataset names", reviewDomains: "Specify domains for introduced columns", union: "Union"};

function trajectoryInput(tables, domains) {
  return tables.map((item, tableIndex) => ({name: item.name, dataset: item.dataset || "", sourceIndex: tableIndex,
    columns: item.columns.map((name, index) => ({name, domain: domains[tableIndex][index]})),
    rows: item.rows.map((row, rowIndex) => row.map((value, column) => ({value, identified: false,
      origin: {dataset: item.dataset || "", table: item.name, kind: "cell", sourceRow: String(rowIndex + 1),
        sourceColumn: item.columns[column], columnNumber: String(column + 1), value}})))}));
}

function trajectoryTable(item, domain, mapping, link, targetColumn) {
  const ids = mapping && new Map(mapping.map(([id, value]) => [value, id]));
  const linkKeys = new Map();
  if (ids) item.columns.forEach((column, index) => {
    if (column.domain === domain && (targetColumn === undefined || targetColumn === index)) linkKeys.set(index, item.rows.map(row => row[index].identified ? row[index].value : ids.get(row[index].value)));
  });
  return grid([item.dataset, item.name].filter(Boolean).join(" / "), item.columns.map(column => column.name),
    item.rows.map(row => row.map(cell => cell.value)), {
      linkKeys, link, selectedColumn: targetColumn,
      originals: new Map(item.columns.map((_, index) => [index, "value"])),
      resolveOriginal: (_, row, column) => item.rows[row][column].identified ? item.rows[row][column].origin.value : undefined
    });
}

function datasetNameEditor(tables, onSave, description = "") {
  const panel = el("section", undefined, "pane dataset-name-editor");
  panel.append(el("h2", "Dataset names"));
  if (description) panel.append(el("p", description));
  const fields = tables.map(item => {
    const label = el("label", "Dataset name for " + [item.dataset, item.name].filter(Boolean).join(" / "), "field");
    const input = el("input");
    input.type = "text";
    input.value = item.dataset || "";
    input.placeholder = "e.g. University A";
    label.append(input);
    panel.append(label);
    return input;
  });
  const message = el("p");
  message.setAttribute("role", "alert");
  panel.append(button("Save dataset names", () => {
    const names = fields.map(input => input.value.trim());
    const keys = tables.map((item, index) => JSON.stringify([names[index], item.name]));
    if (new Set(keys).size !== keys.length) {
      message.textContent = "Two tables would have the same name within a dataset. Choose distinct dataset names.";
      return;
    }
    if (names.every((name, index) => name === (tables[index].dataset || ""))) {
      message.textContent = "Dataset names are already saved.";
      return;
    }
    onSave(names);
  }), message);
  return panel;
}

function showTrajectoryCatalogue(tables, files, pieces = [], loadOnly = false) {
  table = null;
  page(0, loadOnly ? "Loaded tables" : "Build catalogue", "Review the original tables and their metadata.", true);
  renderPhases(["Load CSV", "Build catalogue", "Specify domains"], loadOnly ? 0 : 1, new Map([
    [0, () => showTrajectoryCatalogue(tables, files, pieces, true)], [1, () => showTrajectoryCatalogue(tables, files, pieces)],
    [2, () => showDomainLayout(tables, pieces, null, files, true)]]));
  if (loadOnly) {
    screen.append(datasetNameEditor(tables, names => {
      const updated = tables.map((item, index) => ({...item, dataset: names[index]}));
      const updatedFiles = files?.map((file, index) => ({...file, dataset: names[index]}));
      const project = savedProject || draftProject;
      project.sources = updated;
      project.phases = [];
      showTrajectoryCatalogue(updated, updatedFiles, pieces, true);
      if (savedProject) writeProject();
    }));
    renderOriginalTables(tables);
  }
  else screen.append(...trajectoryCatalogueGrids(trajectoryBuildCatalogue(tables, trajectoryPipelineName())));
  screen.append(button("Continue to specify domains", () => showDomainLayout(tables, pieces, null, files, true), "primary"));
  if (!pieces.length) screen.append(button("Add more CSV files", () => stageCsvFiles(files || tables.map(item => ({
    name: item.name, defaultName: item.name, filename: item.name + ".csv", dataset: item.dataset,
    rows: [item.columns, ...item.rows], hasHeader: true})), true)));
  checkpointProject({mode: "trajectory-catalogue", tables, files, pieces, loadOnly});
  applySharedPattern = pattern => applyTrajectoryPattern(tables, pattern);
  applySharedPattern.trajectory = true;
  applySharedPattern.singleTable = tables.length === 1;
  document.querySelector("#open-library").hidden = loadOnly || pieces.length > 0;
}

function startCellTrajectory(tables, pieces) {
  const validation = trajectoryDomains(tables, pieces);
  if (validation.error) throw Error(validation.error);
  showTrajectoryStage(createCellTrajectory(tables, pieces, validation.domains));
}

function createCellTrajectory(tables, pieces, domains) {
  return {originals: tables, pieces, tables: trajectoryInput(tables, domains),
    initialDomains: [...new Set(pieces.map(piece => piece.domain))], initialDone: 0,
    maps: [], steps: [], stage: "columnNames", choices: {}, inlineColumnPushdown: true, structuralFirst: true, directUnpivot: true};
}

function pendingTrajectoryColumn(state) {
  if (!["initial", "additional"].includes(state.stage)) return undefined;
  const pending = state.tables.flatMap((item, tableIndex) => item.columns.flatMap((column, index) =>
    item.rows.some(row => !row[index].identified) ? [{tableIndex, column: index, domain: column.domain}] : []));
  const last = state.steps.at(-1);
  const activeDomain = last?.identificationStage === state.stage ? last.domain : undefined;
  const domain = (activeDomain && pending.find(target => target.domain === activeDomain)) ||
    (state.stage === "initial" && state.initialDomains?.map(name => pending.find(target => target.domain === name)).find(Boolean));
  return domain || pending[0];
}

function trajectoryColumnTitle(tables, target) {
  const item = tables[target.tableIndex];
  const scope = tables.length === 1 ? "" : [item.dataset, item.name].filter(Boolean).join(" / ") + " / ";
  return "Surfontologise " + scope + item.columns[target.column].name + " cells";
}

function trajectoryPushdownTitle(tables, target) {
  const item = tables[target.tableIndex];
  const scope = tables.length === 1 ? "" : [item.dataset, item.name].filter(Boolean).join(" / ") + " / ";
  return "Push down " + scope + item.columns[target.column].name;
}

function trajectoryColumnPath(item, index) {
  const name = item.columns[index].name;
  return "/" + [item.dataset, item.name, name].filter(Boolean).map(encodeURIComponent).join("/") +
    (item.columns.filter(column => column.name === name).length > 1 ? "#" + (index + 1) : "");
}

function trajectoryMembershipRows(tables) {
  return tables.flatMap(item => item.columns.flatMap((column, index) =>
    (column.pushedValues || []).map(id => [id, trajectoryColumnPath(item, index)])));
}

function trajectoryMembershipGrid(tables) {
  const values = new Map(tables.flatMap(item => item.rows.flatMap(row => row.filter(cell => cell.identified)
    .map(cell => [cell.value, cell.origin.value]))));
  return grid("cells_in_columns", ["cells", "columns"], trajectoryMembershipRows(tables), {
    originals: new Map([[0, "value"]]), resolveOriginal: id => values.get(id)
  });
}

function pendingTrajectoryPushdown(state) {
  if (!["earlyColumnPushdown", "additionalColumnPushdown"].includes(state.stage)) return undefined;
  for (const [tableIndex, item] of state.tables.entries()) {
    const column = item.columns.findIndex((field, index) => {
      const cells = item.rows.map(row => row[index]);
      return cells.every(cell => cell.identified) && (!field.pushedValues || cells.some(cell => !field.pushedValues.includes(cell.value)));
    });
    if (column >= 0) return {tableIndex, column};
  }
}

// Omit structural transformations whose input does not require them.
function advanceTrajectoryStage(state) {
  if (state.stage === "initial" && !pendingTrajectoryColumn(state)) {
    state.stage = state.inlineColumnPushdown ? "earlyColumnPushdown" : "columnNames";
  }
  if (state.stage === "earlyColumnPushdown" && !pendingTrajectoryPushdown(state)) {
    state.stage = "columnNames";
  }
  if (state.stage === "columnNames" && !repeatedDomainGroups(state.tables).length) {
    state.stage = "tableNames";
  }
  if (state.stage === "tableNames" && !state.structuralFirst && state.tables.every(item => item.originalName)) {
    state.stage = "datasetNames";
  }
  if (state.stage === "datasetNames" && state.tables.every(item => !item.dataset)) {
    state.stage = "union";
  }
  if (state.stage === "reviewDomains") state.stage = "union";
  if (state.stage === "union" && state.tables.length === 1) {
    state.stage = "additional";
  }
  if (state.stage === "additional" && !pendingTrajectoryColumn(state)) {
    state.stage = state.inlineColumnPushdown ? "additionalColumnPushdown" : "downstream";
  }
  if (state.stage === "additionalColumnPushdown" && !pendingTrajectoryPushdown(state)) {
    state.stage = "downstream";
  }
}

function nextTrajectoryTitle(state) {
  const target = pendingTrajectoryColumn(state);
  if (target) return trajectoryDomainTitle(state, state.stage, target.domain);
  const pushdown = pendingTrajectoryPushdown(state);
  if (pushdown) return trajectoryPushdownTitle(state.tables, pushdown);
  return trajectoryTitles[state.stage] || (state.inlineColumnPushdown ? "Surfontologise columns" : "Column pushdown");
}

function trajectoryDomainTitle(state, stage, domain) {
  const added = !state.structuralFirst && stage === "additional" && state.initialDomains?.includes(domain);
  return "Surfontologise " + (added ? "new " + domain + " values" : domain);
}

function trajectoryPhaseGroups(state, includePending = false) {
  const groups = [];
  const domains = new Map();
  const groupFor = (stage, domain) => {
    const key = JSON.stringify([stage, domain]);
    if (!domains.has(key)) {
      const group = {title: trajectoryDomainTitle(state, stage, domain), domain, stage, indices: []};
      domains.set(key, group);
      groups.push(group);
    }
    return domains.get(key);
  };
  state.steps.forEach((step, index) => {
    if (step.target && step.identificationStage) groupFor(step.identificationStage, step.domain).indices.push(index);
    else groups.push({title: step.title, indices: [index]});
  });
  if (includePending && state.stage !== "downstream") {
    const target = pendingTrajectoryColumn(state);
    if (target) groupFor(state.stage, target.domain).pending = target;
    else groups.push({title: nextTrajectoryTitle(state), indices: [], pending: true});
  }
  return groups;
}

function trajectoryPhaseEntries(state, completed = false) {
  const early = ["Load CSV", "Build catalogue", "Specify domains"].map((title, i) => ({title, action: () => showTrajectoryEarly(state, i, completed)}));
  return [...early, ...trajectoryPhaseGroups(state, !completed).map(group => ({title: group.title,
    action: group.indices.length ? () => showTrajectoryResult(state, group.indices.at(-1), completed) : () => showTrajectoryStage(state)}))];
}

function renderTrajectoryNavigation(state, active, completed = false) {
  if (completed) {
    renderSinglePhases("trajectory-" + active);
    return;
  }
  const entries = trajectoryPhaseEntries(state);
  renderPhases(entries.map(entry => entry.title), active, new Map(entries.map((entry, i) => [i, entry.action])));
}

function showTrajectoryEarly(state, index, completed = false) {
  if (index === 2) {
    showDomainLayout(state.originals, state.pieces, {state, completed}, null, true);
    return;
  }
  page(0, index === 0 ? "Loaded tables" : "Build catalogue", "Review the original source tables and metadata.", true);
  renderTrajectoryNavigation(state, index, completed);
  if (index === 0) {
    screen.append(datasetNameEditor(state.originals, names => renameTrajectoryDatasets(state, names),
      "Domain assignments and completed column steps are preserved. If dataset-name pushdown has already been passed, the pipeline resumes from that phase so its results use the new names."));
    renderOriginalTables(state.originals);
    if (!completed) screen.append(button("Continue to " + nextTrajectoryTitle(state), () => showTrajectoryStage(state), "primary"));
  }
  else {
    const review = el("div", undefined, "layout-phase-review");
    review.append(...trajectoryCatalogueGrids(trajectoryBuildCatalogue(state.originals, trajectoryPipelineName())));
    screen.append(review);
  }
}

function renameTrajectoryDatasets(state, names) {
  const originals = state.originals;
  const byOrigin = new Map(originals.map((item, index) => [JSON.stringify([item.dataset || "", item.name]), names[index]]));
  const updated = originals.map((item, index) => ({...item, dataset: names[index]}));
  if (["reviewDomains", "union", "additional", "additionalColumnPushdown", "downstream"].includes(state.stage)) {
    const cutoff = state.steps.findIndex((step, index) => step.title === trajectoryTitles.datasetNames || step.title === trajectoryTitles.reviewDomains || step.title === "Union" ||
      step.identificationStage === "additional" || (step.mapping && !step.identificationStage && index >= state.initialDone));
    if (cutoff >= 0) {
      state.steps = state.steps.slice(0, cutoff);
      state.tables = state.steps.at(-1)?.after || trajectoryInput(originals, trajectoryDomains(originals, state.pieces).domains);
      const maps = new Map();
      for (const step of state.steps) if (step.mapping) maps.set(step.domain, step.mapping.map(([id, value]) => [value, id]));
      state.maps = [...maps].map(([domain, entries]) => ({domain, entries}));
    }
    state.stage = "datasetNames";
    delete state.choices.datasetNames;
  }
  const renameTable = item => ({...item, dataset: names[item.sourceIndex] ?? item.dataset,
    rows: item.rows.map(row => row.map(cell => ({...cell, origin: {...cell.origin,
      dataset: byOrigin.get(JSON.stringify([cell.origin.dataset || "", cell.origin.table])) ?? cell.origin.dataset}})))});
  state.originals = updated;
  state.tables = state.tables.map(renameTable);
  state.steps = state.steps.map(step => {
    const before = step.before.map(renameTable);
    return {...step, before, after: step.after.map(renameTable),
      title: step.target ? trajectoryColumnTitle(before, step.target) : step.columnPushdown ? trajectoryPushdownTitle(before, step.columnPushdown) : step.title};
  });
  advanceTrajectoryStage(state);
  const project = savedProject || draftProject;
  project.sources = updated;
  // Replace captured views of earlier phases using their renamed, authoritative tables.
  project.phases = [];
  project.phases = trajectoryWorkbookSheets(project, [], state).filter(sheet => sheet.title !== "Completeness").map((sheet, index) => {
    const heading = sheet.title === "Load" ? "Loaded tables" : sheet.title;
    const phase = (index + 1) + "  " + (sheet.title === "Load" ? "Load CSV" : sheet.title);
    const sections = sheet.sections.map(section => ({...section, tables: section.tables.map(item => ({...item, originals: item.originals || []}))}));
    return {heading, phase, description: sheet.description, sections, graphs: [],
      key: JSON.stringify([phase, heading, sections.some(section => section.label.startsWith("After"))])};
  });
  table = source = selection = activePattern = null;
  history = [];
  checkpointProject({mode: "trajectory", state});
  showTrajectoryEarly(state, 0);
  if (savedProject) writeProject();
}

function trajectoryIdentify(state, target) {
  const {domain, tableIndex, column} = target;
  let mapping = state.maps.find(item => item.domain === domain);
  if (!mapping) {
    mapping = {domain, entries: []};
    state.maps.push(mapping);
  }
  const prefix = "C" + (state.maps.indexOf(mapping) + 1) + "-";
  const ids = new Map(mapping.entries);
  state.tables = state.tables.map((item, index) => index !== tableIndex ? item : ({...item, rows: item.rows.map(row => row.map((cell, position) => {
    if (position !== column || cell.identified) return cell;
    if (!ids.has(cell.value)) ids.set(cell.value, prefix + String(ids.size + 1).padStart(2, "0"));
    return {...cell, value: ids.get(cell.value), identified: true};
  }))}));
  mapping.entries = [...ids];
  return mapping.entries.map(([value, id]) => [id, value]);
}

function finishTrajectoryStep(state, title, before, description, mapping, domain) {
  state.steps.push({title, before, after: state.tables, description, mapping, domain});
  showTrajectoryResult(state, state.steps.length - 1);
}

function showTrajectoryResult(state, index, completed = false) {
  if (!completed) advanceTrajectoryStage(state);
  const groups = trajectoryPhaseGroups(state, !completed);
  const position = groups.findIndex(group => group.indices.includes(index));
  const group = groups[position];
  const steps = group.indices.map(i => state.steps[i]);
  page(0, group.title, group.domain ? "Surfontologise each column in this domain separately using the shared identifier mapping." : steps[0].description, true);
  renderTrajectoryNavigation(state, position + 3, completed);
  const results = el("div", undefined, completed ? "trajectory-domain-results layout-phase-review" : "trajectory-domain-results");
  for (const step of steps) results.append(trajectoryResultLayout(step, state));
  screen.append(results);
  if (!completed) {
    checkpointProject({mode: "trajectory", state, resultIndex: index});
    if (state.stage === "downstream") screen.append(button("Continue to " + nextTrajectoryTitle(state).toLowerCase(), () => enterTrajectoryDownstream(state), "primary"));
    else {
      const next = pendingTrajectoryColumn(state);
      const label = group.pending && next ? trajectoryColumnTitle(state.tables, next) : nextTrajectoryTitle(state);
      screen.append(button("Continue to " + label, () => {
        if (next) runTrajectoryDomain(state);
        else if (pendingTrajectoryPushdown(state)) runTrajectoryPushdown(state);
        else showTrajectoryStage(state);
      }, "primary"));
    }
  }
}

function trajectoryResultLayout(step, state) {
  const result = el("section", undefined, "trajectory-column-result");
  if (step.target) result.append(el("h2", step.title));
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  const after = el("section", undefined, "pane after");
  const highlight = id => layout.querySelectorAll("[data-link]").forEach(control => {
    const selected = control.dataset.link === id;
    control.classList.toggle("linked", selected);
    control.setAttribute("aria-pressed", String(selected));
  });
  const renderTable = (item, index) => trajectoryTable(item, step.domain,
    !step.target || step.target.tableIndex === index ? step.mapping : undefined, highlight,
    step.target?.tableIndex === index ? step.target.column : undefined);
  const tablesFor = tables => step.target ? [renderTable(tables[step.target.tableIndex], step.target.tableIndex)] :
    step.columnPushdown ? [trajectoryTable(tables[step.columnPushdown.tableIndex], undefined, undefined, undefined, step.columnPushdown.column)] : tables.map(renderTable);
  const label = step.target ? " — " + step.title.slice("Surfontologise ".length) : "";
  before.append(el("h2", "Before" + label), ...tablesFor(step.before));
  after.append(el("h2", "After" + label), ...tablesFor(step.after));
  if (step.title === trajectoryTitles.reviewDomains) after.append(grid("Column domains", ["dataset_names", "table_names", "column_names", "domain_names"],
    step.after.flatMap(item => item.columns.map(column => [item.dataset, item.name, column.name, column.domain]))));
  if (step.mapping) {
    const keys = step.mapping.map(row => row[0]);
    after.append(grid(step.domain, ["bie_ids"], keys.map(id => [id]), {linkColumn: 0, keys, link: highlight}),
      grid(step.domain + "_values", ["bie_ids", "values"], step.mapping, {linkColumn: 0, keys, link: highlight}));
  }
  if (step.columnPushdown || step.title === "Union" || step.title === trajectoryTitles.columnNames) {
    const beforeRows = trajectoryMembershipRows(step.before);
    const afterRows = trajectoryMembershipRows(step.after);
    if (step.columnPushdown || beforeRows.length || afterRows.length) {
      before.append(trajectoryMembershipGrid(step.before));
      after.append(trajectoryMembershipGrid(step.after));
    }
  }
  appendTrajectoryCatalogueChanges(before, after, trajectoryStepCatalogueChanges(state, step, trajectoryPipelineName()));
  layout.append(before, after);
  result.append(layout);
  return result;
}

function recordTrajectoryDomain(state) {
  const target = pendingTrajectoryColumn(state);
  if (!target) return;
  const domain = target.domain;
  const identificationStage = state.stage;
  const title = trajectoryColumnTitle(state.tables, target);
  const before = state.tables;
  const mapping = trajectoryIdentify(state, target);
  if (identificationStage === "initial") state.initialDone++;
  advanceTrajectoryStage(state);
  state.steps.push({title, before, after: state.tables,
    description: "Surfontologise the cells in this column using the " + domain + " domain. Equal domain values reuse identifiers already assigned in earlier columns.", mapping, domain, target, identificationStage});
}

function runTrajectoryDomain(state) {
  recordTrajectoryDomain(state);
  showTrajectoryResult(state, state.steps.length - 1);
}

function recordTrajectoryPushdown(state) {
  const target = pendingTrajectoryPushdown(state);
  if (!target) return;
  const before = state.tables;
  const item = before[target.tableIndex];
  const values = [...new Set(item.rows.map(row => row[target.column].value))];
  state.tables = before.map((carrier, index) => index !== target.tableIndex ? carrier : {...carrier,
    columns: carrier.columns.map((column, position) => position === target.column ?
      {...column, pushedValues: [...new Set([...(column.pushedValues || []), ...values])]} : column)});
  state.steps.push({title: trajectoryPushdownTitle(before, target), before, after: state.tables, columnPushdown: target,
    description: "Relate the objects in this column to its column name. The original table stays intact."});
  advanceTrajectoryStage(state);
}

function runTrajectoryPushdown(state) {
  recordTrajectoryPushdown(state);
  showTrajectoryResult(state, state.steps.length - 1);
}

function nameEntry(item, value, kind, column = "", number = "") {
  return {value, identified: false, origin: {dataset: item.dataset, table: item.originalName || item.name, kind,
    sourceRow: "", sourceColumn: column, columnNumber: number, value}};
}

function repeatedDomainGroups(tables) {
  return tables.flatMap((item, tableIndex) => [...new Set(item.columns.map(column => column.domain))].map(domain => ({
    tableIndex, domain, columns: item.columns.flatMap((column, index) => column.domain === domain ? [index] : [])
  })).filter(group => group.columns.length > 1));
}

function pushColumnNames(tables, selections, headerDomain, valueName, nameColumn = headerDomain, directUnpivot = false) {
  return tables.flatMap((item, tableIndex) => {
    const choice = selections.find(group => group.tableIndex === tableIndex);
    if (!choice) return [item];
    const rest = item.columns.map((_, index) => index).filter(index => !choice.columns.includes(index));
    const parts = choice.columns.map(index => ({...item, originalName: item.originalName || item.name, name: `${item.name} / ${item.columns[index].name}`,
      columns: [...rest.map(i => item.columns[i]), {...item.columns[index], name: valueName || choice.domain, domain: choice.domain},
        {name: nameColumn, domain: headerDomain}], rows: item.rows.map(row => [...rest.map(column => row[column]), row[index],
        nameEntry(item, item.columns[index].name, "column header", item.columns[index].name, String(row[index].origin.columnNumber || index + 1))])}));
    if (!directUnpivot) return parts;
    const valueColumn = parts[0].columns[rest.length];
    const pushedValues = [...new Set(parts.flatMap(part => part.columns[rest.length].pushedValues || []))];
    const columns = [...rest.map(i => item.columns[i]), pushedValues.length ? {...valueColumn, pushedValues} : valueColumn,
      {name: nameColumn, domain: headerDomain}];
    return [{...item, columns, rows: parts.flatMap(part => part.rows)}];
  });
}

function pushCarrierNames(tables, indices, domain, kind, nameColumn = domain) {
  return tables.map((item, index) => indices.includes(index) ? {...item,
    columns: [...item.columns, {name: nameColumn, domain}], rows: item.rows.map(row => [...row,
      nameEntry(item, kind === "table name" ? item.originalName || item.name : item.dataset, kind)])} : item);
}

function unionTrajectory(tables) {
  const first = tables[0];
  const domains = first.columns.map(column => column.domain);
  const same = tables.every(item => item.columns.length === domains.length &&
    new Set(item.columns.map(column => column.domain)).size === domains.length && domains.every(domain => item.columns.some(column => column.domain === domain)));
  if (!same && tables.length > 1) return null;
  if (tables.length === 1) return tables;
  return [{name: "unified.csv", dataset: "", columns: first.columns.map(column => {
    const matching = tables.map(item => item.columns.find(field => field.domain === column.domain));
    return matching.some(field => field.pushedValues) ? {...column, pushedValues: [...new Set(matching.flatMap(field => field.pushedValues || []))]} : column;
  }),
    rows: tables.flatMap(item => {const order = domains.map(domain => item.columns.findIndex(column => column.domain === domain));
      return item.rows.map(row => order.map(column => row[column]));})}];
}

function showTrajectoryStage(state) {
  advanceTrajectoryStage(state);
  if (state.stage === "downstream") {
    enterTrajectoryDownstream(state);
    return;
  }
  const phaseGroups = trajectoryPhaseGroups(state, true);
  const position = phaseGroups.findIndex(group => group.pending);
  const group = phaseGroups[position];
  if (group?.indices.length) {
    showTrajectoryResult(state, group.indices.at(-1));
    return;
  }
  const title = nextTrajectoryTitle(state);
  page(0, title, "Review the input tables, then execute this phase.", true);
  renderTrajectoryNavigation(state, position + 3);
  checkpointProject({mode: "trajectory", state});
  const nextColumn = pendingTrajectoryColumn(state);
  const pushdownColumn = pendingTrajectoryPushdown(state);
  const selectedColumn = nextColumn || pushdownColumn;
  screen.append(...state.tables.map((item, index) => trajectoryTable(item, undefined, undefined, undefined,
    selectedColumn?.tableIndex === index ? selectedColumn.column : undefined)));
  if (nextColumn) {
    screen.append(el("p", trajectoryColumnTitle(state.tables, nextColumn) + " · Domain: " + nextColumn.domain));
    screen.append(button("Run surfontologisation", () => runTrajectoryDomain(state), "primary"));
    return;
  }
  if (pushdownColumn) {
    screen.append(button("Run column pushdown", () => runTrajectoryPushdown(state), "primary"));
    return;
  }
  if (state.stage === "union") {
    const unified = unionTrajectory(state.tables);
    if (!unified) {
      screen.append(el("p", "The tables have different domain schemas. Return to domain or pushdown planning before combining them."));
      return;
    }
    screen.append(button("Run union", () => {
      const before = state.tables;
      state.tables = unified;
      state.stage = "additional";
      advanceTrajectoryStage(state);
      finishTrajectoryStep(state, title, before, "Combine rows using the matching domains, retaining the source of every cell.");
    }, "primary"));
    return;
  }
  const stage = state.stage;
  const groups = stage === "columnNames" ? repeatedDomainGroups(state.tables) : state.tables.flatMap((item, tableIndex) =>
    (stage === "datasetNames" && !item.dataset) || (stage === "tableNames" && item.originalName && !state.structuralFirst) ? [] : [{tableIndex}]);
  const choices = stage === "datasetNames" ? [...new Set(groups.map(group => state.tables[group.tableIndex].dataset))].map(dataset => ({
    name: dataset, groups: groups.filter(group => state.tables[group.tableIndex].dataset === dataset)
  })) : groups.map(group => {
    const item = state.tables[group.tableIndex];
    return {name: [item.dataset, item.name].filter(Boolean).join(" / ") + (group.columns ? " — " + group.columns.map(index => item.columns[index].name).join(", ") : ""), groups: [group]};
  });
  if (!choices.length) {
    screen.append(el("p", stage === "columnNames" ? "No columns sharing a domain need to be combined." :
      stage === "tableNames" ? "No original table names are available for pushdown." : "No dataset names are available for pushdown."));
  } else if (stage === "datasetNames") {
    screen.append(el("p", "Select a dataset name to push it down into every table belonging to that dataset."));
  }
  const controls = choices.map(choice => {
    const label = el("label", undefined, "field trajectory-choice");
    const checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.checked = stage === "columnNames" || stage === "datasetNames";
    checkbox.setAttribute("aria-label", choice.name);
    label.append(checkbox, choice.name);
    screen.append(label);
    return {groups: choice.groups, checkbox};
  });
  const existingDomains = [...new Set(state.tables.flatMap(item => item.columns.map(column => column.domain)))];
  const existingColumns = [...new Set(state.tables.flatMap(item => item.columns.map(column => column.name)))];
  const sourceNames = stage === "columnNames" ? "column headers" : stage === "tableNames" ? "table names" : "dataset names";
  const domainName = trajectoryNameControl(existingDomains, "Domain for pushed-down names", "New domain name",
    "The domain that the original " + sourceNames + " will belong to when they become cell values.");
  const columnName = trajectoryNameControl(existingColumns, "Pushed-down names column", "New pushed-down column name",
    "The column that will contain the original " + sourceNames + " as cell values.", "Use the selected domain name");
  if (choices.length) screen.append(...domainName.controls, ...columnName.controls);
  const valueName = trajectoryNameControl(existingColumns, "Merged value column", "New merged value column name",
    "The column that receives the cell values from the selected columns, retaining their shared domain.", "Use the original shared domain name");
  if (stage === "columnNames" && choices.length) {
    screen.append(...valueName.controls);
  }
  const error = el("p"); error.setAttribute("role", "alert");
  function execute(skip) {
    const picks = skip ? [] : controls.filter(entry => entry.checkbox.checked).flatMap(entry => entry.groups);
    const domain = domainName.value();
    const nameColumn = columnName.value() || domain;
    const mergedName = valueName.value();
    if (!skip && !picks.length) {
      error.textContent = "Select at least one item to push down, or explicitly skip this phase."; return;
    }
    if (!skip && (!domainName.valid() || (domainName.isNew() && existingDomains.includes(domain)))) {
      error.textContent = "Enter a new domain name, or choose an existing domain from the list."; return;
    }
    if (!skip && (!columnName.valid() || (stage === "columnNames" && !valueName.valid()))) {
      error.textContent = "Choose an existing column name or enter a name for the new column."; return;
    }
    if (picks.some(group => {
      const item = state.tables[group.tableIndex];
      const remaining = item.columns.filter((_, i) => !group.columns?.includes(i));
      const names = remaining.map(column => column.name);
      if (group.columns) names.push(mergedName || group.domain);
      return names.includes(nameColumn) || new Set(names).size !== names.length;
    })) {
      error.textContent = "Choose distinct column names for the pushed-down names and merged values."; return;
    }
    if (stage === "columnNames" && new Set(picks.map(group => group.tableIndex)).size !== picks.length) {
      error.textContent = "Select one repeated domain per table for this pushdown."; return;
    }
    const before = state.tables;
    if (picks.length) state.tables = stage === "columnNames" ? pushColumnNames(before, picks, domain, mergedName, nameColumn, state.directUnpivot) :
      pushCarrierNames(before, picks.map(group => group.tableIndex), domain, stage === "tableNames" ? "table name" : "dataset name", nameColumn);
    const config = {picks, domain, valueName: mergedName, nameColumn};
    if (stage === "columnNames" && state.structuralFirst) {
      (state.choices.columnNames ||= []).push(config);
    } else state.choices[stage] = config;
    state.stage = {columnNames: state.structuralFirst && picks.length ? "columnNames" : "tableNames", tableNames: "datasetNames", datasetNames: "union"}[stage];
    advanceTrajectoryStage(state);
    finishTrajectoryStep(state, title, before, picks.length ? "Selected names become cell values in the " + domain + " domain." : "This pushdown was skipped.");
  }
  screen.append(error);
  if (choices.length) screen.append(button("Run pushdown", () => execute(false), "primary"));
  screen.append(button("Skip this phase", () => execute(true)));
}

function trajectoryNameControl(names, label, inputLabel, explanation, defaultLabel = "") {
  const field = el("label", label, "field trajectory-name-field");
  const select = el("select");
  select.setAttribute("aria-label", label);
  const hint = el("small", explanation);
  hint.id = label.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-hint";
  select.setAttribute("aria-describedby", hint.id);
  const first = el("option", defaultLabel || "Select a domain"); first.value = "";
  select.append(first);
  for (const name of names) { const option = el("option", name); option.value = name; select.append(option); }
  let createValue = "__create_new__";
  while (names.includes(createValue)) createValue += "_";
  const create = el("option", "Create new…"); create.value = createValue;
  select.append(create);
  field.append(select, hint);
  const newField = el("label", inputLabel, "field");
  const input = el("input");
  input.type = "text";
  newField.append(input);
  const isNew = () => select.value === createValue;
  const value = () => isNew() ? input.value.trim() : select.value;
  newField.hidden = true;
  select.addEventListener("change", () => { newField.hidden = !isNew(); if (isNew()) input.focus(); });
  return {controls: [field, newField], value, isNew, valid: () => Boolean(value()) || (!isNew() && Boolean(defaultLabel))};
}

function enterTrajectoryDownstream(state, runAll = false) {
  const item = state.tables[0];
  table = {name: item.name, columns: item.columns.map(column => column.name), rows: item.rows.map(row => row.map(cell => cell.value))};
  source = {name: table.name, filename: table.name, trajectory: state, layout: {mode: "trajectory", tables: state.originals.map(item => ({
    name: item.name, dataset: item.dataset, rows: item.rows.length, columns: item.columns})), assignments: [], outputRows: table.rows.length}};
  history = item.columns.map((column, index) => ({column: index, before: table, after: table,
    mapping: new Map(state.maps.find(map => map.domain === column.domain).entries), domain: column.domain}));
  if (state.inlineColumnPushdown) {
    history.push(...item.columns.map((column, index) => ({kind: "pushdown", column: index, carried: true,
      title: "Push down " + column.name, rows: (column.pushedValues || []).map(id => [id, sourceColumnPath(column.name, index)])})));
  }
  selection = null;
  activePattern = null;
  if (runAll) runEntirePattern();
  else singlePhases().find(phase => phase.group >= 2 && phase.pending).action();
}

function trajectoryPatternConfig(state) {
  return {operation: trajectoryWorkflow, columns: state.originals.map(item => item.columns),
    directUnpivot: Boolean(state.directUnpivot),
    domains: trajectoryDomains(state.originals, state.pieces).domains,
    domainOrder: state.initialDomains, choices: state.choices,
    phases: ["Load CSV", "Build catalogue", "Specify domains", ...trajectoryPhaseGroups(state).map(group => group.title),
      ...(state.inlineColumnPushdown ? [] : ["Column pushdown"]), "Surfontologise columns", "Tuple arity reduction", "Completeness"]};
}

function applyTrajectoryPattern(tables, pattern) {
  const legacy = pattern.operation === fullWorkflow;
  if (!legacy && JSON.stringify(tables.map(item => item.columns)) !== JSON.stringify(pattern.columns)) {
    return "The selected tables must have the same ordered column names as the saved pattern.";
  }
  const domains = legacy ? tables.map(item => item.columns) : pattern.domains;
  if (!Array.isArray(domains) || domains.length !== tables.length ||
      domains.some((names, i) => !Array.isArray(names) || names.length !== tables[i].columns.length)) return "The pattern’s domain assignments are incomplete.";
  const pieces = tables.flatMap((item, tableIndex) => item.columns.map((_, column) => ({
    kind: "cells", tableIndex, domain: domains[tableIndex][column], left: column, right: column, top: 0, bottom: item.rows.length - 1
  })));
  const state = createCellTrajectory(tables, pieces, domains);
  if (!legacy) state.directUnpivot = Boolean(pattern.directUnpivot);
  if (!legacy) state.initialDomains = pattern.domainOrder;
  for (const stage of ["columnNames", "tableNames", "datasetNames"]) {
    const saved = pattern.choices?.[stage] || {picks: [], domain: "", valueName: ""};
    for (const config of Array.isArray(saved) ? saved : [saved]) {
    const before = state.tables;
    const {picks, domain, valueName, nameColumn = domain} = config;
    if (picks.some(group => !before[group.tableIndex] || (stage === "datasetNames" && !before[group.tableIndex].dataset))) {
      return "The pattern requires dataset names or table selections that are missing from these inputs.";
    }
    if (picks.length) state.tables = stage === "columnNames" ? pushColumnNames(before, picks, domain, valueName, nameColumn, state.directUnpivot) :
      pushCarrierNames(before, picks.map(group => group.tableIndex), domain, stage === "tableNames" ? "table name" : "dataset name", nameColumn);
    state.choices[stage] = saved;
    if (picks.length) state.steps.push({title: trajectoryTitles[stage], before, after: state.tables,
      description: "Selected names become cell values in the " + domain + " domain."});
    }
  }
  const before = state.tables;
  const unified = unionTrajectory(before);
  if (!unified) return "The pattern does not produce compatible domain schemas for Union.";
  state.tables = unified;
  if (before.length > 1) state.steps.push({title: "Union", before, after: unified,
    description: "Combine rows using the matching domains, retaining the source of every cell."});
  state.stage = "additional";
  while (pendingTrajectoryColumn(state)) recordTrajectoryDomain(state);
  advanceTrajectoryStage(state);
  while (pendingTrajectoryPushdown(state)) recordTrajectoryPushdown(state);
  state.stage = "downstream";
  enterTrajectoryDownstream(state, true);
}

function trajectoryInventory(state, outputName) {
  const performed = trajectoryPhaseGroups(state).filter(group => group.indices.some(index => !trajectoryStepSkipped(state.steps[index])));
  const last = performed.at(-1)?.title || "load";
  return [
    ...state.originals.map(item => ["table", "source table", item.name, "retired", "load", "tuple_arity_reduction",
      `Dataset: ${item.dataset || "(unnamed)"}. Original table contains ${item.rows.length} rows.`]),
    ...performed.map(group => ["transformation", "", group.title, "", "", "completeness", group.domain ?
      group.indices.map(index => state.steps[index].title).join(" · ") : state.steps[group.indices[0]].description]),
    ["table", "", outputName, "retired", last, "tuple_arity_reduction", "The final tuples preserve the source occurrences."]
  ];
}

function trajectoryStepSkipped(step) {
  return step.skipped || step.description === "This pushdown was skipped." ||
    (step.title === "Union" && step.before?.length === 1 && step.after?.length === 1);
}

// Remove coordinates already covered by another piece without removing equal values
// from different cells. The remaining rectangular fragments have no overlap.
function subtractLayoutPiece(piece, other) {
  if (piece.kind !== other.kind) return [piece];
  if (piece.kind === "dataset-name") return piece.dataset === other.dataset ? [] : [piece];
  if (piece.tableIndex !== other.tableIndex) return [piece];
  if (piece.kind === "table-name") return [];
  const left = Math.max(piece.left, other.left);
  const right = Math.min(piece.right, other.right);
  const top = Math.max(piece.top, other.top);
  const bottom = Math.min(piece.bottom, other.bottom);
  if (left > right || top > bottom) return [piece];
  const fragments = [];
  if (piece.top < top) fragments.push({...piece, bottom: top - 1});
  if (piece.bottom > bottom) fragments.push({...piece, top: bottom + 1});
  if (piece.left < left) fragments.push({...piece, top, bottom, right: left - 1});
  if (piece.right > right) fragments.push({...piece, top, bottom, left: right + 1});
  return fragments;
}

function uncoveredLayoutPieces(piece, existing) {
  return existing.reduce((remaining, other) => remaining.flatMap(part => subtractLayoutPiece(part, other)), [piece]);
}

function showDomainLayout(tables, savedPieces = [], review = null, stagedFiles = null, cellOnly = false) {
  let pieces = savedPieces;
  let selected = [];
  let menuAnchor;
  const palette = ["#d1fae5", "#dbeafe", "#fef3c7", "#f3e8ff", "#ffe4e6", "#cffafe"];
  const sourcePanel = el("section", undefined, "pane layout-source");
  const domainPanel = el("section", undefined, "pane layout-domains");
  const domainList = el("div");
  const preview = el("section", undefined, "pane after layout-preview");
  const tools = el("div", undefined, "actions layout-tools");
  tools.setAttribute("role", "group");
  tools.setAttribute("aria-label", "Assign selected pieces to a domain");
  tools.hidden = true;
  const domain = el("input");
  domain.setAttribute("aria-label", "Domain name");
  domain.setAttribute("list", "layout-domain-names");
  domain.placeholder = "Domain name";
  const suggestions = el("datalist");
  suggestions.id = "layout-domain-names";
  const notice = el("p");
  notice.setAttribute("role", "status");
  const addMore = button("Add more CSV files", () => {
    const files = stagedFiles || tables.map(item => ({
      filename: item.name + ".csv", name: item.name, defaultName: item.name,
      dataset: item.dataset, rows: [item.columns, ...item.rows], hasHeader: true
    }));
    stageCsvFiles(files, true);
  });

  function continueWithTable(input, mode) {
    table = input;
    source = {name: table.name, filename: table.name, layout: {
      mode,
      tables: tables.map(item => ({name: item.name, dataset: item.dataset, rows: item.rows.length, columns: item.columns})),
      assignments: mode === "recomposed" ? pieces.map(piece => ({domain: piece.domain, selection: describe(piece)})) : [],
      pieces: mode === "recomposed" ? pieces : [],
      outputRows: input.rows.length
    }};
    history = [];
    selection = null;
    activePattern = null;
    showSelect();
  }

  function samePiece(left, right) {
    if (left.kind !== right.kind) return false;
    if (left.kind === "dataset-name") return left.dataset === right.dataset;
    return left.tableIndex === right.tableIndex && left.left === right.left &&
      left.right === right.right && left.top === right.top && left.bottom === right.bottom;
  }

  function choose(piece, control, replace) {
    if (review) return;
    if (replace) selected = selected.filter(item => !replace.some(part => samePiece(item, part)));
    const exists = selected.some(item => samePiece(item, piece));
    const added = exists ? [] : uncoveredLayoutPieces(piece, selected);
    selected = exists ? selected.filter(item => !samePiece(item, piece)) : [...selected, ...added];
    highlight();
    menuAnchor = control;
    return added;
  }

  const assign = button("Assign to domain", () => {
    const name = domain.value.trim();
    if (!selected.length || !name) {
      notice.textContent = "Select a piece and enter a domain name.";
      return;
    }
    const overlaps = (piece, other) => piece.kind === other.kind &&
      (piece.kind === "dataset-name" ? piece.dataset === other.dataset :
       piece.tableIndex === other.tableIndex && (piece.kind === "table-name" ||
        (piece.left <= other.right && other.left <= piece.right &&
         (piece.kind === "headers" || (piece.top <= other.bottom && other.top <= piece.bottom)))));
    const conflict = selected.some(piece => pieces.some(other => other.domain !== name && overlaps(piece, other)));
    if (conflict) {
      notice.textContent = "Remove the existing assignment before reassigning an overlapping piece.";
      return;
    }
    const additions = selected.flatMap(piece => uncoveredLayoutPieces(piece, pieces));
    pieces = [...pieces, ...additions.map(piece => ({...piece, domain: name}))];
    domain.value = "";
    selected = [];
    update();
  }, "primary");
  domain.addEventListener("keydown", event => {
    if (event.key === "Enter") assign.click();
  });
  tools.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      menuAnchor?.focus({preventScroll: true});
      selected = [];
      highlight();
    }
  });
  tools.append(domain, suggestions, assign, button("Clear selection", () => {
    menuAnchor?.focus({preventScroll: true});
    selected = [];
    highlight();
  }), notice);

  function contains(piece, row, column) {
    return piece.left <= column && column <= piece.right &&
      (row === -1 ? piece.kind === "headers" : piece.kind === "cells" && piece.top <= row && row <= piece.bottom);
  }

  function highlight() {
    tools.hidden = !selected.length;
    if (!selected.length) {
      menuAnchor = undefined;
    }
    const names = [...new Set(pieces.map(piece => piece.domain))];
    for (const node of sourcePanel.querySelectorAll("[data-layout-name]")) {
      const kind = node.dataset.layoutName;
      const index = Number(node.dataset.tableIndex);
      const matches = piece => piece.kind === kind && (kind === "dataset-name"
        ? piece.dataset === tables[index].dataset : piece.tableIndex === index);
      const assigned = pieces.find(matches);
      node.setAttribute("aria-pressed", String(selected.some(matches)));
      node.style.backgroundColor = assigned ? palette[names.indexOf(assigned.domain) % palette.length] : "";
      node.title = assigned ? assigned.domain : "";
    }
    for (const node of sourcePanel.querySelectorAll("[data-layout-row]")) {
      const row = Number(node.dataset.layoutRow);
      const column = Number(node.dataset.layoutColumn);
      const index = Number(node.dataset.tableIndex);
      const matches = piece => piece.tableIndex === index && contains(piece, row, column);
      const assigned = pieces.find(matches);
      const picked = selected.some(matches);
      node.setAttribute("aria-pressed", String(picked));
      node.style.backgroundColor = assigned ? palette[names.indexOf(assigned.domain) % palette.length] : "";
      node.title = assigned ? assigned.domain : "";
    }
    notice.textContent = selected.length ? `${selected.length} selected: ${selected.map(describe).join(" · ")}` : "Select pieces from any source table.";
  }

  function describe(piece) {
    const table = tables[piece.tableIndex];
    const tableLabel = table.dataset ? `${table.dataset} / ${table.name}` : table.name;
    if (piece.kind === "dataset-name") return `dataset name “${piece.dataset}” (all its tables)`;
    if (piece.kind === "table-name") return `table name “${table.name}”${table.dataset ? ` in ${table.dataset}` : ""}`;
    const names = table.columns.slice(piece.left, piece.right + 1).join(", ");
    return piece.kind === "headers" ? `${tableLabel} headers (${names})` :
      `${tableLabel} rows ${piece.top + 1}–${piece.bottom + 1} (${names})`;
  }

  function renderTable(table, tableIndex) {
    const card = el("section", undefined, "layout-table-card");
    card.setAttribute("aria-label", table.dataset ? `${table.dataset} / ${table.name}` : table.name);
    const scroller = el("div", undefined, "table-scroll");
    const matrix = el("table", undefined, "layout-matrix");
    matrix.append(el("caption", table.name));
    let drag;
    let anchor;
    let previousAdded = [];
    function point(control) {
      return {row: Number(control.dataset.layoutRow), column: Number(control.dataset.layoutColumn)};
    }
    function rangeAt(control, extend) {
      const {row, column} = point(control);
      if (!extend || !anchor || (anchor.row === -1) !== (row === -1)) anchor = {row, column};
      return {kind: row === -1 ? "headers" : "cells", tableIndex,
        left: Math.min(anchor.column, column), right: Math.max(anchor.column, column),
        top: Math.min(anchor.row, row), bottom: Math.max(anchor.row, row)};
    }
    matrix.addEventListener("pointerdown", event => {
      if (review) return;
      const control = event.target.closest("[data-layout-row]");
      if (!control || event.button !== 0 || drag) return;
      const baseline = event.shiftKey ? selected.filter(piece => !previousAdded.some(part => samePiece(piece, part))) : selected;
      const range = rangeAt(control, event.shiftKey);
      drag = {id: event.pointerId, end: control, baseline, range};
      selected = [...baseline, ...uncoveredLayoutPieces(range, baseline)];
      highlight();
      matrix.setPointerCapture(event.pointerId);
    });
    function extendDrag(event) {
      const control = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-layout-row]");
      if (matrix.contains(control) && (point(control).row === -1) === (anchor.row === -1)) {
        drag.end = control;
        drag.range = rangeAt(control, true);
        selected = [...drag.baseline, ...uncoveredLayoutPieces(drag.range, drag.baseline)];
        highlight();
      }
    }
    matrix.addEventListener("pointermove", event => {
      if (drag?.id === event.pointerId) extendDrag(event);
    });
    matrix.addEventListener("pointerup", event => {
      if (drag?.id !== event.pointerId) return;
      extendDrag(event);
      const {end, baseline, range} = drag;
      drag = undefined;
      selected = baseline;
      previousAdded = choose(range, end);
    });
    matrix.addEventListener("lostpointercapture", event => {
      if (drag?.id !== event.pointerId) return;
      selected = drag.baseline;
      drag = anchor = undefined;
      highlight();
    });
    function sourceButton(value, row, column) {
      const node = button(value || "(blank)", event => {
        if (event.detail === 0) {
          const range = rangeAt(node, event.shiftKey);
          previousAdded = choose(range, node, event.shiftKey ? previousAdded : undefined);
        }
      });
      node.dataset.tableIndex = tableIndex;
      node.dataset.layoutRow = row;
      node.dataset.layoutColumn = column;
      node.setAttribute("aria-label", row === -1 ? `Header ${value}` : `Row ${row + 1}, ${table.columns[column]}: ${value || "blank"}`);
      return node;
    }
    const head = matrix.createTHead();
    const headers = head.insertRow();
    headers.append(el("th", "Row"));
    table.columns.forEach((name, column) => {
      const cell = el("th");
      cell.scope = "col";
      const cells = button("All cells", () => {
        anchor = undefined;
        previousAdded = [];
        choose({kind: "cells", tableIndex, left: column, right: column, top: 0, bottom: table.rows.length - 1}, cells);
      });
      cells.setAttribute("aria-label", `All cells in ${name}`);
      cell.append(cellOnly ? el("span", name) : sourceButton(name, -1, column), cells);
      headers.append(cell);
    });
    const body = matrix.createTBody();
    table.rows.forEach((row, rowIndex) => {
      const line = body.insertRow();
      line.append(el("th", String(rowIndex + 1)));
      row.forEach((value, column) => line.insertCell().append(sourceButton(value, rowIndex, column)));
    });
    scroller.append(matrix);
    card.append(cellOnly ? el("h3", table.name) : nameControl(table.name, {kind: "table-name", tableIndex}), scroller);
    return card;
  }

  function nameControl(label, piece) {
      const control = button(label, () => choose(piece, control), "layout-name-control");
    control.dataset.layoutName = piece.kind;
    control.dataset.tableIndex = piece.tableIndex;
    control.setAttribute("aria-label", `Select ${piece.kind === "dataset-name" ? "dataset" : "table"} name: ${label}`);
    return control;
  }

  function renderSource() {
    sourcePanel.replaceChildren(el("h2", "Source tables"));
    const groups = new Map();
    tables.forEach((table, tableIndex) => {
      const dataset = table.dataset || "";
      if (!groups.has(dataset)) {
        const group = el("section", undefined, "layout-dataset");
        if (dataset) group.append(cellOnly ? el("h3", dataset) : nameControl(dataset, {kind: "dataset-name", dataset, tableIndex}));
        const cards = el("div", undefined, "layout-table-cards");
        group.append(cards);
        sourcePanel.append(group);
        groups.set(dataset, cards);
      }
      groups.get(dataset).append(renderTable(table, tableIndex));
    });
    highlight();
  }

  function update() {
    if (cellOnly) {
      const names = [...new Set(pieces.map(piece => piece.domain))];
      suggestions.replaceChildren(...names.map(name => {const option = el("option"); option.value = name; return option;}));
      domainList.replaceChildren(el("h2", "Domains and pieces"));
      for (const [index, name] of names.entries()) {
        const card = el("div", undefined, "layout-domain-card");
        card.style.backgroundColor = palette[index % palette.length];
        if (review) card.append(el("h3", name));
        else {
          const editor = el("div", undefined, "domain-name-editor");
          const input = el("input");
          input.type = "text";
          input.value = name;
          input.setAttribute("aria-label", "Domain name for " + name);
          const message = el("p");
          message.setAttribute("role", "alert");
          message.hidden = true;
          const rename = () => {
            const replacement = input.value.trim();
            if (!replacement) {
              message.textContent = "Enter a domain name.";
              message.hidden = false;
              return;
            }
            pieces = pieces.map(piece => piece.domain === name ? {...piece, domain: replacement} : piece);
            update();
          };
          input.addEventListener("keydown", event => { if (event.key === "Enter") rename(); });
          editor.append(input, button("Save name", rename));
          card.append(editor, message);
        }
        pieces.forEach((piece, position) => {
          if (piece.domain !== name) return;
          const line = el("div", undefined, "layout-piece");
          line.append(el("span", describe(piece)));
          if (!review) line.append(button("Remove", () => {pieces = pieces.filter((_, i) => i !== position); update();}));
          card.append(line);
        });
        domainList.append(card);
      }
      const validation = trajectoryDomains(tables, pieces);
      preview.replaceChildren(el("h2", "Domain specification"));
      if (validation.error) preview.append(el("p", validation.error));
      else preview.append(...trajectoryCatalogueGrids(trajectoryDomainCatalogue(trajectoryInput(tables, validation.domains), trajectoryPipelineName())));
      if (!review) {
        const planned = !validation.error && createCellTrajectory(tables, pieces, validation.domains);
        if (planned) advanceTrajectoryStage(planned);
        const title = planned ? nextTrajectoryTitle(planned) : "next phase";
        const next = button("Continue to " + title[0].toLowerCase() + title.slice(1), () => startCellTrajectory(tables, pieces), "primary");
        next.disabled = Boolean(validation.error);
        preview.append(next);
        addMore.hidden = pieces.length > 0;
        checkpointProject({mode: "domain-layout", tables, pieces, files: stagedFiles, cellOnly: true});
      }
      highlight();
      return;
    }
    const result = review?.output || composeDomainLayout(tables, pieces);
    suggestions.replaceChildren(...result.columns.map(name => {
      const option = el("option");
      option.value = name;
      return option;
    }));
    domainList.replaceChildren(el("h2", "Domains and pieces"));
    const displayedAssignments = pieces.length ? pieces.map(piece => ({domain: piece.domain, selection: describe(piece)})) : review?.assignments || [];
    if (!displayedAssignments.length && !review) domainList.append(el("p", "Assigned pieces appear here."));
    if (review?.mode === "kept") domainList.replaceChildren(el("h2", "Domains and pieces"), el("p", "The original table was kept as is. Each column was used as its own domain."));
    else [...new Set(displayedAssignments.map(piece => piece.domain))].forEach((name, index) => {
      const card = el("div", undefined, "layout-domain-card");
      card.style.backgroundColor = palette[index % palette.length];
      card.append(el("h3", name));
      displayedAssignments.forEach((piece, pieceIndex) => {
        if (piece.domain !== name) return;
        const line = el("div", undefined, "layout-piece");
        const label = piece.selection;
        const remove = button("Remove", () => {
          pieces = pieces.filter((_, position) => position !== pieceIndex);
          update();
        });
        remove.setAttribute("aria-label", `Remove ${label} from ${name}`);
        line.append(el("span", label));
        if (!review) line.append(remove);
        card.append(line);
      });
      domainList.append(card);
    });
    preview.replaceChildren(el("h2", review?.mode === "kept" ? "Table kept as is" : "Recomposed table"));
    if (result.error) preview.append(el("p", result.error));
    else if (!result.rows.length) preview.append(el("p", "Assign a piece to preview the output."));
    else if (review) preview.append(grid("Domain values", result.columns, result.rows));
    else preview.append(grid("Domain values", result.columns, result.rows),
      button("Download recomposed CSV", () => {
        const csv = [result.columns, ...result.rows].map(row => row.map(value =>
          '"' + value.replaceAll('"', '""') + '"').join(",")).join("\r\n");
        const url = URL.createObjectURL(new Blob([csv], {type: "text/csv;charset=utf-8"}));
        const link = el("a");
        link.href = url;
        link.download = "recomposed.csv";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }), button("Continue with recomposed table", () => {
        continueWithTable({name: "recomposed.csv", columns: result.columns, rows: result.rows}, "recomposed");
      }, "primary"));
    if (!review) {
      addMore.hidden = pieces.length > 0;
      checkpointProject({mode: "domain-layout", tables, pieces, files: stagedFiles});
    }
    highlight();
  }

  if (!review) table = null;
  page(0, "Specify domains", cellOnly ? "Assign cell values to shared domains. The source tables remain intact. Names of columns, tables and datasets are processed in later phases." : review ? "Review the original tables, domain assignments and the table passed to surfontologisation." : "Select cells, headers, table names or dataset names across the loaded tables, then assign the selected pieces to a domain. Drag or Shift-click to select a range. Click a selected piece again to remove it.", true);
  if (review && cellOnly) renderTrajectoryNavigation(review.state, 2, review.completed);
  else if (review) renderSinglePhases(0.5);
  else if (cellOnly) renderPhases(["Load CSV", "Build catalogue", "Specify domains"], 2, new Map([[0, () => showTrajectoryCatalogue(tables, stagedFiles, pieces, true)], [1, () => showTrajectoryCatalogue(tables, stagedFiles, pieces)]]));
  else renderPhases(["Load tables", "Specify domains"], 1, new Map([[0, () => {
    page(0, "Loaded tables", "Review the original CSV tables for this pipeline.", true);
    renderPhases(["Load tables", "Specify domains"], 0, new Map([[1, () => showDomainLayout(tables, pieces, null, stagedFiles)]]));
    if (!pieces.length) screen.append(addMore);
    renderOriginalTables(tables);
  }]]));
  const layout = el("div", undefined, "domain-layout");
  if (review) layout.classList.add("layout-phase-review");
  domainPanel.append(tools, domainList);
  layout.append(sourcePanel, domainPanel);
  if (!review) screen.append(addMore);
  if (!review && tables.length === 1) {
    if (cellOnly) screen.append(button("Use one domain per column", () => {
      const usedNames = new Set();
      pieces = tables[0].columns.map((name, column) => {
        const base = "d_" + name;
        let domainName = base;
        for (let suffix = 2; usedNames.has(domainName); suffix++) domainName = base + "_" + suffix;
        usedNames.add(domainName);
        return {kind: "cells", tableIndex: 0, left: column, right: column,
          top: 0, bottom: tables[0].rows.length - 1, domain: domainName};
      });
      selected = [];
      update();
    }));
    else screen.append(button("Keep table as is", () => continueWithTable(tables[0], "kept")));
  }
  screen.append(layout);
  if (!cellOnly) screen.append(el("p", "The preview aligns pieces left to right within each source row. A single value repeats across wider pieces. Headers, table names, and dataset names repeat down the applicable source rows."));
  screen.append(preview);
  renderSource();
  update();
  if (review) {
    for (const control of sourcePanel.querySelectorAll("button")) control.disabled = true;
  }
}

// Generate an Excel workbook entirely in the browser, including when hosted offline.
function workbookTable(heading, headings, rows) {
  return {heading, headings, rows};
}

function trajectoryDomainCatalogue(tables, pipeline) {
  const columns = tables.flatMap(item => item.columns.map(column =>
    [pipeline, trajectoryDatasetName(item), item.name, column.name, column.domain]));
  return [workbookTable("domains", ["domain_names"], [...new Set(columns.map(row => row[4]))].map(domain => [domain])),
    workbookTable("element_column_set_domain", ["pipeline_names", "dataset_names", "table_names", "column_names", "domain_names"], columns)];
}

function trajectoryPipelineName() { return savedProject?.name || "pipeline"; }

function trajectoryDatasetName(item) {
  return item.dataset || (Array.isArray(item.columns) && typeof item.columns[0] === "object" && item.sourceIndex === undefined ? item.name.replace(/\.csv$/i, "") + "_dataset" : "");
}

function trajectoryCatalogueGrids(tables) {
  return tables.map(item => grid(item.heading, item.headings, item.rows));
}

function trajectoryBuildCatalogue(tables, pipeline, originalTables = tables) {
  const tableKey = ["pipeline_names", "dataset_names", "table_names"];
  const datasets = [...new Set([...originalTables, ...tables].map(trajectoryDatasetName))];
  return [workbookTable("pipelines", ["pipeline_names"], [[pipeline]]),
    workbookTable("datasets", tableKey.slice(0, 2), datasets.map(name => [pipeline, name])),
    workbookTable("tables", tableKey, tables.filter((item, i) => tables.findIndex(other => other.name === item.name && trajectoryDatasetName(other) === trajectoryDatasetName(item)) === i)
      .map(item => [pipeline, trajectoryDatasetName(item), item.name])),
    workbookTable("columns", [...tableKey, "column_names"], tables.flatMap(item => item.columns.map(column => [pipeline, trajectoryDatasetName(item), item.name, typeof column === "string" ? column : column.name])))];
}

function trajectoryCatalogueSnapshot(state, tables, steps, downstream, pipeline, finalTables) {
  const dataset = trajectoryDatasetName(tables[0]);
  const descriptor = (name, columns) => ({name, dataset, columns});
  const active = new Map(tables.map(item => [JSON.stringify([trajectoryDatasetName(item), item.name]), item]));
  const add = (name, columns) => active.set(JSON.stringify([dataset, name]), descriptor(name, columns));
  const pushed = downstream.filter(step => step.kind === "pushdown");
  const identified = downstream.filter(step => step.kind === "identify-column");
  const tuple = downstream.find(step => step.kind === "tuple-reduction");
  if (finalTables) {
    active.clear();
    finalTables.forEach(item => add(item.heading, item.headings));
  } else {
    for (const domain of new Set(steps.filter(step => step.mapping).map(step => step.domain))) {
      const fields = tables.flatMap(item => item.columns.map((column, index) => ({column, index}))).filter(item => item.column.domain === domain);
      const retired = fields.length > 0 && fields.every(({column, index}) => column.pushedValues || (tables.length === 1 && pushed.some(step => step.column === index)));
      if (!retired) add(domain, ["bie_ids"]);
      add(domain + "_values", ["bie_ids", "values"]);
    }
    if (trajectoryMembershipRows(tables).length || pushed.length) {
      if (identified.length === tables[0].columns.length) add("element_object_set_column", ["objects", "columns"]);
      else add("cells_in_columns", ["cells", "columns"]);
    }
    if (identified.length) {
      add("column_objects", ["column_objects"]);
      add("column_objects_values", ["bie_ids", "values"]);
    }
    if (tuple) {
      tables.forEach(item => active.delete(JSON.stringify([trajectoryDatasetName(item), item.name])));
      add(tuple.before.name.replace(/\.csv$/i, "") + "_tuples", ["tuples"]);
      add("tuple_place_tuple_mapping", ["tuples", "objects", "places"]);
      add("Places", ["Place", "Source column"]);
      add("object_source_provenance", ["tuples", "objects", "column_objects", "places", "domain_names", "source_dataset", "source_table", "source_kind", "source_row", "source_column", "source_column_number", "source_value"]);
    }
  }
  return [...trajectoryBuildCatalogue([...active.values()], pipeline, state.originals),
    ...trajectoryDomainCatalogue(tables, pipeline)];
}

function trajectoryCatalogueChanges(before, after) {
  const changed = after.filter(table => JSON.stringify(table.rows) !== JSON.stringify(before.find(item => item.heading === table.heading)?.rows));
  return {before: changed.map(table => before.find(item => item.heading === table.heading) || {...table, rows: []}), after: changed};
}

function trajectoryStepCatalogueChanges(state, step, pipeline) {
  const index = state.steps.indexOf(step);
  return trajectoryCatalogueChanges(trajectoryCatalogueSnapshot(state, step.before, state.steps.slice(0, index), [], pipeline),
    trajectoryCatalogueSnapshot(state, step.after, state.steps.slice(0, index + 1), [], pipeline));
}

function trajectoryDownstreamCatalogueChanges(state, history, step, pipeline) {
  const index = history.indexOf(step);
  return trajectoryCatalogueChanges(trajectoryCatalogueSnapshot(state, state.tables, state.steps, history.slice(0, index), pipeline),
    trajectoryCatalogueSnapshot(state, state.tables, state.steps, history.slice(0, index + 1), pipeline));
}

function appendTrajectoryCatalogueChanges(before, after, changes) {
  if (!changes.after.length) return;
  before.append(trajectoryCatalogueDetails("Catalogue before", trajectoryCatalogueGrids(changes.before)));
  after.append(trajectoryCatalogueDetails("Catalogue after", trajectoryCatalogueGrids(changes.after)));
}

function trajectoryCatalogueDetails(label, tables) {
  const details = el("details", undefined, "phase-catalogue");
  details.append(el("summary", label + " (" + tables.length + (tables.length === 1 ? " table)" : " tables)")), ...tables);
  return details;
}

function trajectoryWorkbookSheets(project, completeness, trajectory, history = []) {
  const sheets = [];
  const add = (title, sections, description = "", blocks) => sheets.push({title, sections, description, blocks});
  const section = (label, tables) => ({label, tables});
  const sources = trajectory?.originals || project.sources || [];
  const sourceTables = sources.map(item => workbookTable([item.dataset, item.name].filter(Boolean).join(" / "), item.columns, item.rows));
  const recorded = new Map();
  const skipped = new Set((trajectory?.steps || []).filter(step => trajectoryStepSkipped(step) &&
    !trajectory.steps.some(other => other.title === step.title && !trajectoryStepSkipped(other))).map(step => step.title));
  for (const phase of project.phases || []) {
    if (phase.heading === "Completeness" || !phase.sections?.some(item => item.tables.length)) continue;
    if (phase.description === "This pushdown was skipped." || phase.description === "One table remains. No union is needed.") {
      skipped.add(phase.heading);
      continue;
    }
    const previous = recorded.get(phase.heading);
    const hasAfter = phase.sections.some(item => item.label?.startsWith("After"));
    if (!previous || hasAfter || !previous.sections.some(item => item.label?.startsWith("After"))) recorded.set(phase.heading, phase);
  }
  if (sourceTables.length) add("Load", [section("", sourceTables)], "Load the original source tables.");
  if (trajectory) {
    const pipeline = project.name || "pipeline";
    add("Build catalogue", [section("", trajectoryBuildCatalogue(sources, pipeline))], "Build the catalogue of the loaded tables.");
    const domains = trajectoryDomains(sources, trajectory.pieces).domains;
    add("Specify domains", [section("Source tables", sourceTables), section("Domain assignments", [
      workbookTable("domains", ["domain_names"], [...new Set(domains.flat())].map(domain => [domain])),
      workbookTable("element_column_set_domain", ["pipeline_names", "dataset_names", "table_names", "column_names", "domain_names"],
        sources.flatMap((item, i) => item.columns.map((name, j) => [pipeline, item.dataset || "", item.name, name, domains[i][j]])))
    ])], "Record the designer's domain assignments without changing the source tables.");
    const convert = item => ({...workbookTable([item.dataset, item.name].filter(Boolean).join(" / "),
      item.columns.map(column => column.name), item.rows.map(row => row.map(cell => cell.value))),
      originals: item.rows.flatMap((row, r) => row.flatMap((cell, c) => cell.identified ? [[r, c, cell.origin.value]] : []))});
    for (const group of trajectoryPhaseGroups(trajectory)) {
      const steps = group.indices.map(index => trajectory.steps[index]).filter(step => !trajectoryStepSkipped(step));
      if (!steps.length) continue;
      const blocks = steps.map(step => {
        const tablesFor = tables => step.target ? [convert(tables[step.target.tableIndex])] :
          step.columnPushdown ? [convert(tables[step.columnPushdown.tableIndex])] : tables.map(convert);
        const before = tablesFor(step.before);
        const after = tablesFor(step.after);
        const catalogue = trajectoryStepCatalogueChanges(trajectory, step, pipeline);
        if (step.title === trajectoryTitles.reviewDomains) after.push(workbookTable("Column domains", ["dataset_names", "table_names", "column_names", "domain_names"],
          step.after.flatMap(item => item.columns.map(column => [item.dataset, item.name, column.name, column.domain]))));
        if (step.mapping) after.push(workbookTable(step.domain, ["bie_ids"], step.mapping.map(([id]) => [id])),
          workbookTable(step.domain + "_values", ["bie_ids", "values"], step.mapping));
        if (step.columnPushdown || step.title === "Union" || step.title === trajectoryTitles.columnNames) {
          const beforeRows = trajectoryMembershipRows(step.before);
          const afterRows = trajectoryMembershipRows(step.after);
          if (step.columnPushdown || beforeRows.length || afterRows.length) {
            before.push(workbookTable("cells_in_columns", ["cells", "columns"], beforeRows));
            after.push(workbookTable("cells_in_columns", ["cells", "columns"], afterRows));
          }
        }
        before.push(...catalogue.before);
        after.push(...catalogue.after);
        const label = step.target ? " — " + step.title.slice("Surfontologise ".length) : "";
        return {label: step.target ? step.title : "", sections: [section("Before" + label, before), section("After" + label, after)]};
      });
      add(group.title, blocks.flatMap(block => block.sections), group.domain ?
        "Surfontologise individual columns using a shared " + group.domain + " identifier mapping." : steps[0].description, blocks);
    }
  }
  const pushed = [];
  const identified = [];
  for (const step of history || []) {
    if (!step.kind) continue;
    const catalogue = trajectory ? trajectoryDownstreamCatalogueChanges(trajectory, history, step, project.name || "pipeline") : {before: [], after: []};
    if (step.kind === "pushdown") {
      const domain = history.find(item => !item.kind && item.column === step.column)?.domain || step.title.slice("Push down ".length);
      const before = [workbookTable(domain, ["bie_ids"], step.rows.map(([id]) => [id]))];
      if (pushed.length) before.push(workbookTable("cells_in_columns", ["cells", "columns"], [...pushed]));
      pushed.push(...step.rows);
      if (trajectory && !step.carried) add(step.title, [section("Before", [...before, ...catalogue.before]), section("After", [workbookTable("cells_in_columns", ["cells", "columns"], [...pushed]), ...catalogue.after])],
        "Relate the domain objects to the source column. The value mapping remains retained.");
    } else if (step.kind === "identify-column") {
      const rows = history.find(item => item.kind === "pushdown" && item.column === step.column)?.rows || [];
      identified.push([step.id, step.path]);
      if (trajectory) add(step.title, [section("Before", [workbookTable("cells_in_columns", ["cells", "columns"], rows), ...catalogue.before]), section("After", [
        workbookTable("cells_in_columns", ["cells", "columns"], rows.map(([id]) => [id, step.id])),
        workbookTable("column_objects", ["column_objects"], identified.map(([id]) => [id])),
        workbookTable("column_objects_values", ["bie_ids", "values"], [...identified]),
        ...(identified.length === trajectory.tables[0].columns.length ? [workbookTable("element_object_set_column", ["objects", "columns"],
          history.filter(item => item.kind === "pushdown").flatMap(item => item.rows.map(([value]) => [value, history.find(entry => entry.kind === "identify-column" && entry.column === item.column).id])))] : []), ...catalogue.after
      ])], "Give the source column its own object identifier.");
    } else if (step.kind === "tuple-reduction" && trajectory) {
      const item = trajectory.tables[0];
      const tupleName = completeness.find(table => table.headings.length === 1 && table.headings[0] === "tuples")?.heading || step.before.name + "_tuples";
      add(step.title, [section("Before", [workbookTable([item.dataset, item.name].filter(Boolean).join(" / "), step.before.columns, step.before.rows), ...catalogue.before]), section("After", [
        workbookTable(tupleName, ["tuples"], step.tuples),
        workbookTable("tuple_place_tuple_mapping", ["tuples", "objects", "places"], step.mapping),
        workbookTable("Places", ["Place", "Source column"], step.places),
        ...completeness.filter(table => table.heading === "object_source_provenance"), ...catalogue.after
      ])], "Replace each source row with a tuple identifier and record its objects and places.");
    }
  }
  if (!trajectory) for (const [title, phase] of recorded) {
    if (!skipped.has(title) && (!sourceTables.length || !["Load CSV", "Loaded table", "Loaded tables"].includes(title))) add(title, phase.sections, phase.description);
  }
  const finalInventory = completeness.find(table => table.heading === "inventory");
  add("Completeness", [section("", completeness.filter(table => table.heading !== "inventory"))], "Shows the final active tables and catalogue.");
  workbookPhaseInventories(sheets);
  if (finalInventory) {
    sheets.at(-1).inventory = {...finalInventory, rows: finalInventory.rows.filter(row => row[0] !== "transformation" || !skipped.has(row[2]))};
  }
  return sheets;
}

function workbookPhaseInventories(sheets) {
  const active = new Map();
  const catalogue = new Set(["pipelines", "datasets", "tables", "columns", "domains", "element_column_set_domain"]);
  const phaseName = title => title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/_$/, "");
  const kind = table => catalogue.has(table.heading) ? "" : table.headings[0] === "tuples" && table.headings.length === 1 ? "reference tuples" :
    table.headings[0] === "bie_ids" ? (table.headings.length === 1 ? "reference objects" : "reference object-to-value mapping") : "";
  let previous = "";
  for (const sheet of sheets) {
    const phase = phaseName(sheet.title);
    const before = sheet.sections.filter(section => section.label.startsWith("Before")).flatMap(section => section.tables);
    const after = sheet.sections.filter(section => !section.label.startsWith("Before")).flatMap(section => section.tables);
    const displayed = new Set([...before, ...after].map(table => table.heading));
    const retained = new Set(after.map(table => table.heading));
    const updated = new Set(after.filter(table => catalogue.has(table.heading) && before.some(input =>
      input.heading === table.heading && JSON.stringify(input.rows) !== JSON.stringify(table.rows))).map(table => table.heading));
    const retired = [];
    for (const table of before) {
      if (retained.has(table.heading)) continue;
      const prior = active.get(table.heading);
      active.delete(table.heading);
      retired.push(["table", prior?.kind || kind(table), table.heading, "retired", prior?.phase || previous, phase, "Input carrier replaced by this transformation."]);
    }
    const registryBefore = before.find(table => table.heading === "tables");
    const registryAfter = after.findLast(table => table.heading === "tables");
    if (registryBefore && registryAfter) {
      const namesAfter = new Set(registryAfter.rows.map(row => row[2]));
      for (const name of new Set(registryBefore.rows.map(row => row[2]))) {
        if (namesAfter.has(name) || !active.has(name) || retained.has(name)) continue;
        const prior = active.get(name);
        active.delete(name);
        retired.push(["table", prior.kind, name, "retired", prior.phase, phase, "The table was retired in the catalogue."]);
      }
    }
    for (const table of after) {
      const prior = active.get(table.heading);
      active.set(table.heading, {kind: prior?.kind || kind(table), phase: prior?.phase || phase});
    }
    const rows = [["transformation", "", phase, "", previous, "", sheet.description || sheet.title],
      ...[...active].map(([name, info]) => ["table", info.kind, name, "retained", info.phase,
        displayed.has(name) ? phase : "none", updated.has(name) ? "Catalogue rows updated on this worksheet." : displayed.has(name) ? "Shown on this worksheet." : "Retained from an earlier transformation."]),
      ...retired];
    sheet.inventory = workbookTable("inventory", ["carrier_kinds", "table_kinds", "carrier_names", "statuses", "input_from_transformations", "last_shown_on", "notes"], rows);
    previous = phase;
  }
}

function workbookXmlEscape(value) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function workbookColumn(index) {
  let letter = "";
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + (n - 1) % 26) + letter;
  return letter;
}

function workbookWorksheet(sheet) {
  const rows = [];
  const widths = [];
  function write(rowIndex, colIndex, contents, style = 0) {
    rows[rowIndex] ||= [];
    contents.forEach((value, offset) => {
      const column = colIndex + offset;
      const text = String(value ?? "");
      rows[rowIndex][column] = `<c r="${workbookColumn(column)}${rowIndex + 1}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${workbookXmlEscape(text)}</t></is></c>`;
      widths[column] = Math.max(widths[column] || 10, Math.min(55, text.length + 3));
    });
  }
  write(0, 0, ["# SC", "data"], 1);
  let bottom = 2;
  for (const block of sheet.blocks || [{sections: sheet.sections}]) {
    if (block.label) write(bottom++, 0, [block.label], 2);
    let col = 0;
    let end = bottom;
    for (const section of block.sections) {
      let row = bottom;
      if (section.label) write(row++, col, [section.label], 2);
      for (const table of section.tables) {
        write(row++, col, ["=> TB", table.heading], 2);
        write(row++, col, table.headings, 1);
        for (const values of table.rows) write(row++, col, values);
        row++;
      }
      end = Math.max(end, row);
      col += Math.max(2, ...section.tables.map(table => table.headings.length)) + 1;
    }
    bottom = end;
  }
  if (sheet.inventory) {
    write(bottom++, 0, ["# SC", "process"], 1);
    bottom++;
    write(bottom++, 0, ["=> TB", sheet.inventory.heading], 2);
    write(bottom++, 0, sheet.inventory.headings, 1);
    for (const values of sheet.inventory.rows) write(bottom++, 0, values);
  }
  const columns = widths.map((width, i) => width ? `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>` : "").join("");
  const data = rows.map((cells, i) => cells ? `<row r="${i + 1}">${cells.join("")}</row>` : "").join("");
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${data}</sheetData></worksheet>`;
}

function workbookZip(files) {
  const encoder = new TextEncoder();
  const crcTable = Array.from({length: 256}, (_, i) => {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xEDB88320 ^ (crc >>> 1) : crc >>> 1;
    return crc >>> 0;
  });
  const chunks = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [name, text] of files) {
    const filename = encoder.encode(name), bytes = encoder.encode(text);
    let crc = 0xFFFFFFFF;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xFFFFFFFF) >>> 0;
    const header = new Uint8Array(30), local = new DataView(header.buffer);
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint16(12, 33, true); local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true); local.setUint16(26, filename.length, true);
    chunks.push(header, filename, bytes);
    const record = new Uint8Array(46), central = new DataView(record.buffer);
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint16(14, 33, true); central.setUint32(16, crc, true); central.setUint32(20, bytes.length, true);
    central.setUint32(24, bytes.length, true); central.setUint16(28, filename.length, true); central.setUint32(42, offset, true);
    directory.push(record, filename);
    offset += header.length + filename.length + bytes.length;
    directorySize += record.length + filename.length;
  }
  const end = new Uint8Array(22), final = new DataView(end.buffer);
  final.setUint32(0, 0x06054b50, true); final.setUint16(8, files.length, true); final.setUint16(10, files.length, true);
  final.setUint32(12, directorySize, true); final.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end], {type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}

function createTrajectoryWorkbook(sheets) {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
  const files = [];
  const names = sheets.map((sheet, i) => {
    const prefix = i === sheets.length - 1 ? "T99 - " : `T${String(i + 1).padStart(2, "0")} - `;
    return prefix + sheet.title.replace(/[\\/:*?\[\]]/g, " ").slice(0, 31 - prefix.length);
  });
  files.push(["[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`]);
  files.push(["_rels/.rels", `<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  files.push(["xl/workbook.xml", `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${names.map((name, i) => `<sheet name="${workbookXmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`]);
  files.push(["xl/_rels/workbook.xml.rels", `<Relationships xmlns="${packageRel}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`]);
  files.push(["xl/styles.xml", `<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF195940"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF52645D"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  sheets.forEach((sheet, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, workbookWorksheet(sheet)]));
  return workbookZip(files);
}

function downloadTrajectoryWorkbook(project, tables, trajectory, history) {
  const workbook = createTrajectoryWorkbook(trajectoryWorkbookSheets(project, tables, trajectory, history));
  const url = URL.createObjectURL(workbook);
  const link = document.createElement("a");
  link.href = url;
  link.download = (project.name || "surface-ontologisation").replace(/[<>:"/\\|?*]/g, "_") + ".xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
