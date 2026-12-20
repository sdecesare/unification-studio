"use strict";

// Match pieces within a source row. A single value repeats alongside wider pieces.


// Read historical cell-range checkpoints using their original validation rules.


// Each assignment identifies a source column independently of its rows.










function trajectoryTable(item, domain, mapping, link, targetColumn, view=trajectoryTableView(item)) {
  const ids = mapping && new Map(mapping.map(([id, value]) => [value, id]));
  const linkKeys = new Map();
  if (ids) item.columns.forEach((column, index) => {
    if (column.domain === domain && (targetColumn === undefined || targetColumn === index)) linkKeys.set(index, item.rows.map(row => row[index].identified ? row[index].value : ids.get(row[index].value)));
  });
  return grid(view.heading, view.headings, view.rows, {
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
  session.run.table = null;
  page(0, loadOnly ? "Loaded tables" : "Build catalogue", loadOnly ? "Review the original source tables." : "Build the catalogue from the loaded source tables.", true);
  renderPhases(["Load CSV", "Build catalogue", "Specify domains"], loadOnly ? 0 : 1, new Map([
    [0, () => showTrajectoryCatalogue(tables, files, pieces, true)], [1, () => showTrajectoryCatalogue(tables, files, pieces)],
    [2, () => showDomainLayout(tables, pieces, null, files, true)]]));
  if (loadOnly) {
    screen.append(datasetNameEditor(tables, names => {
      const updated = tables.map((item, index) => ({...item, dataset: names[index]}));
      const updatedFiles = files?.map((file, index) => ({...file, dataset: names[index]}));
      const project = currentProject();
      project.sources = updated;
      project.phases = [];
      showTrajectoryCatalogue(updated, updatedFiles, pieces, true);
      if (session.project.saved) writeProject();
    }));
    renderOriginalTables(tables);
    screen.append(phaseInventoryGrid(loadPhase(tables,trajectoryPipelineName())));
  }
  else screen.append(...buildCataloguePhaseGrids(tables));
  screen.append(button("Continue to specify domains", () => showDomainLayout(tables, pieces, null, files, true), "primary"));
  if (!pieces.length) screen.append(button("Add more CSV files", () => stageCsvFiles(files || tables.map(item => ({
    name: item.name, defaultName: item.name, filename: item.name + ".csv", dataset: item.dataset,
    rows: [item.columns, ...item.rows], columnTypes:item.columnTypes, hasHeader: true})), true)));
  checkpointProject({mode: "trajectory-catalogue", tables, files, pieces, loadOnly});
  session.run.applySharedPattern = pattern => applyTrajectoryPattern(tables, pattern);
  session.run.applySharedPattern.trajectory = true;
  session.run.applySharedPattern.singleTable = tables.length === 1;
  document.querySelector("#open-library").hidden = loadOnly || pieces.length > 0;
}

function startCellTrajectory(tables, pieces) {
  const validation = trajectoryDomains(tables, pieces);
  if (validation.error) throw Error(validation.error);
  showTrajectoryDesigner(newComposedTrajectory(tables, pieces, validation.domains));
}













function trajectoryMembershipGrid(tables) {
  const values = new Map(tables.flatMap(item => item.rows.flatMap(row => row.filter(cell => cell.identified)
    .map(cell => [cell.value, cell.origin.value]))));
  return grid("cells_in_columns", ["cells", "columns"], trajectoryMembershipRows(tables), {
    originals: new Map([[0, "value"]]), resolveOriginal: id => values.get(id)
  });
}



// Omit structural transformations whose input does not require them.








function trajectoryPhaseEntries(state, completed = false) {
  const early = ["Load CSV", "Build catalogue", "Specify domains"].map((title, i) => ({title, action: () => showTrajectoryEarly(state, i, completed)}));
  if (state.plan) early.push({title:"Design trajectory",action:()=>showTrajectoryPlanReview(state,completed)});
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
  page(0, index === 0 ? "Loaded tables" : "Build catalogue", index === 0 ? "Review the original source tables." : "Build the catalogue from the loaded source tables.", true);
  renderTrajectoryNavigation(state, index, completed);
  if (index === 0) {
    screen.append(datasetNameEditor(state.originals, names => renameTrajectoryDatasets(state, names),
      state.plan ? "Changing dataset names returns to trajectory design with the domain assignments and pattern order preserved. Execute the trajectory again to use the updated names." :
        "Domain assignments and completed column steps are preserved. If dataset-name pushdown has already been passed, the pipeline resumes from that phase so its results use the new names."));
    renderOriginalTables(state.originals);
    screen.append(phaseInventoryGrid(loadPhase(state.originals,trajectoryPipelineName())));
    if (!completed) screen.append(button("Continue to " + nextTrajectoryTitle(state), () => showTrajectoryStage(state), "primary"));
  }
  else {
    const review = el("div", undefined, "layout-phase-review");
    review.append(...buildCataloguePhaseGrids(state.originals));
    screen.append(review);
  }
}

function renameTrajectoryDatasets(state, names) {
  if (state.plan) {
    const originals=state.originals.map((item,index)=>({...item,dataset:names[index]}));
    const project=session.project.saved||session.project.draft;
    project.sources=originals;
    project.phases=[];
    session.run.table=session.run.source=session.run.selection=session.run.activePattern=null;
    session.run.history=[];
    showTrajectoryDesigner(newComposedTrajectory(originals,state.pieces,trajectoryDomains(originals,state.pieces).domains,state.plan));
    if (session.project.saved) writeProject();
    return;
  }
  const originals = state.originals;
  const byOrigin = new Map(originals.map((item, index) => [JSON.stringify([item.dataset || "", item.name]), names[index]]));
  const updated = originals.map((item, index) => ({...item, dataset: names[index]}));
  if (["reviewDomains", "union", "additional", "additionalColumnPushdown", "downstream"].includes(state.stage)) {
    const cutoff = preparationRecords(state).findIndex((step, index) => step.title === trajectoryTitles.datasetNames || step.title === trajectoryTitles.reviewDomains || step.title === "Union" ||
      step.identificationStage === "additional" || (step.mapping && !step.identificationStage && index >= state.initialDone));
    if (cutoff >= 0) {
      replacePreparationRecords(state,preparationRecords(state).slice(0,cutoff));
      state.tables = preparationRecords(state).at(-1)?.after || trajectoryInput(originals, trajectoryDomains(originals, state.pieces).domains);
      const maps = new Map();
      for (const step of preparationRecords(state)) if (step.mapping) maps.set(step.domain, step.mapping.map(([id, value]) => [value, id]));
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
  replacePreparationRecords(state,preparationRecords(state).map(step => {
    const before = step.before.map(renameTable);
    return {...step, before, after: step.after.map(renameTable),
      title: step.target ? trajectoryColumnTitle(before, step.target) : step.columnPushdown ? trajectoryPushdownTitle(before, step.columnPushdown) : step.title};
  }));
  advanceTrajectoryStage(state);
  const project = currentProject();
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
  session.run.table = session.run.source = session.run.selection = session.run.activePattern = null;
  session.run.history = [];
  checkpointProject({mode: "trajectory", state});
  showTrajectoryEarly(state, 0);
  if (session.project.saved) writeProject();
}



function showTrajectoryResult(state, index, completed = false) {
  if (!completed) advanceTrajectoryStage(state);
  const groups = trajectoryPhaseGroups(state, !completed);
  const position = groups.findIndex(group => group.indices.includes(index));
  const group = groups[position];
  const steps = group.indices.map(i => preparationRecords(state)[i]);
  page(0, group.title, group.domain ? "Surfontologise each column in this domain separately using the shared identifier mapping." : steps[0].description, true);
  renderTrajectoryNavigation(state, position + (state.plan ? 4 : 3), completed);
  const results = el("div", undefined, completed ? "trajectory-domain-results layout-phase-review" : "trajectory-domain-results");
  const phase=isProformaState(state)?proformaPreparationPhase(state,group,trajectoryPipelineName()):null;
  if(phase){
    steps.filter(step=>!trajectoryStepSkipped(step)).forEach((step,index)=>results.append(trajectoryResultLayout(step,state,phase.blocks[index])));
    results.append(phaseInventoryGrid(phase));
  }else for (const step of steps) results.append(trajectoryResultLayout(step, state));
  screen.append(results);
  if (state.plan) appendTrajectoryPlanControls(state,completed);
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

function trajectoryResultLayout(step, state, view=trajectoryResultModel(state,step,trajectoryPipelineName())) {
  const result=el("section",undefined,"trajectory-column-result");
  if (step.target) result.append(el("h2",step.title));
  const layout=el("div",undefined,"grid");
  const highlight=id=>layout.querySelectorAll("[data-link]").forEach(control=>{
    const selected=control.dataset.link===id;
    control.classList.toggle("linked",selected);
    control.setAttribute("aria-pressed",String(selected));
  });
  function renderSection(section, index) {
    const panel=el("section",undefined,index ? "pane after" : "pane");
    panel.append(el("h2",section.label));
    const carrierTables=index ? step.after : step.before;
    const included=step.kind==="columnPushdown"&&step.reference ? [] : step.target ? [step.target.tableIndex] : step.columnPushdown ? [step.columnPushdown.tableIndex] : carrierTables.map((_,i)=>i);
    const catalogue=index ? view.catalogue.after : view.catalogue.before;
    const data=section.tables.slice(0,section.tables.length-catalogue.length);
    included.forEach((tableIndex,position)=>{
      panel.append(trajectoryTable(carrierTables[tableIndex],step.domain,
        !step.target || step.target.tableIndex===tableIndex ? step.mapping : undefined,highlight,
        step.target?.column ?? step.columnPushdown?.column,data[position]));
    });
    for (const item of data.slice(included.length)) {
      let options={};
      if (step.mapping && (item.heading===(step.reference?.name||step.domain) || item.heading===(step.reference?.mapping||step.domain+"_values"))) {
        options={linkColumn:0,keys:step.mapping.map(row=>row[0]),link:highlight};
      } else if (item.heading==="cells_in_columns") {
        const values=new Map(carrierTables.flatMap(table=>table.rows.flatMap(row=>row.filter(cell=>cell.identified)
          .map(cell=>[cell.value,cell.origin.value]))));
        options={originals:new Map([[0,"value"]]),resolveOriginal:id=>values.get(id)};
      }
      panel.append(grid(item.heading,item.headings,item.rows,options));
    }
    if (catalogue.length) panel.append(trajectoryCatalogueDetails(index?"Catalogue after":"Catalogue before",catalogue));
    return panel;
  }
  layout.append(...view.sections.map(renderSection));
  result.append(layout);
  return result;
}

function runTrajectoryDomain(state) {
  microPatterns.identifyCells.execute(state);
  showTrajectoryResult(state, preparationRecords(state).length - 1);
}



function runTrajectoryPushdown(state) {
  microPatterns.columnPushdown.execute(state);
  showTrajectoryResult(state, preparationRecords(state).length - 1);
}











function showTrajectoryStage(state) {
  advanceTrajectoryStage(state);
  if (state.stage === "blocked") { showBlockedTrajectory(state); return; }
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
  renderTrajectoryNavigation(state, position + (state.plan ? 4 : 3));
  checkpointProject({mode: "trajectory", state});
  if (state.plan) appendTrajectoryPlanControls(state);
  const nextColumn = pendingTrajectoryColumn(state);
  const pushdownColumn = pendingTrajectoryPushdown(state);
  const selectedColumn = nextColumn || pushdownColumn;
  if(pushdownColumn&&isProformaState(state)){
    const domain=state.tables[pushdownColumn.tableIndex].columns[pushdownColumn.column].domain;
    const ref=referenceCarrier(state,domain);
    screen.append(grid(ref.name,[ref.column],state.maps.find(map=>map.domain===domain).entries.map(([,id])=>[id])));
    const current=trajectoryMembershipRows(state.tables);
    if(current.length)screen.append(grid("cells_in_columns",["cells","columns"],current));
  }else screen.append(...state.tables.map((item, index) => trajectoryTable(item, undefined, undefined, undefined,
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
      microPatterns.union.execute(state);
      showTrajectoryResult(state, preparationRecords(state).length - 1);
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
    const config = {picks, domain, valueName: mergedName, nameColumn};
    microPatterns[stage].execute(state,config);
    showTrajectoryResult(state, preparationRecords(state).length - 1);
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
  session.run.table=downstreamTable(state);
  session.run.source={name:session.run.table.name,filename:session.run.table.name,trajectory:state,
    layout:{mode:"trajectory",tables:state.originals.map(item=>({name:item.name,dataset:item.dataset,rows:item.rows.length,columns:item.columns})),
      assignments:[],outputRows:session.run.table.rows.length}};
  session.run.history=downstreamHistory(state);
  session.run.selection = null;
  session.run.activePattern = null;
  if (runAll) runEntirePattern();
  else singlePhases().find(phase => phase.group >= 2 && phase.pending).action();
}



function applyTrajectoryPattern(tables, pattern) {
  const legacy = pattern.operation === fullWorkflow;
  if (!legacy && JSON.stringify(tables.map(item => item.columns)) !== JSON.stringify(pattern.columns)) {
    return "The selected tables must have the same ordered column names as the saved pattern.";
  }
  const domains = legacy ? tables.map(item => item.columns) : pattern.domains;
  if (!Array.isArray(domains) || domains.length !== tables.length ||
      domains.some((names, i) => !Array.isArray(names) || names.length !== tables[i].columns.length)) return "The pattern’s domain assignments are incomplete.";
  const pieces = columnAssignmentsFromDomains(domains);
  const state = createCellTrajectory(tables, pieces, domains);
  if (!legacy) state.directUnpivot = Boolean(pattern.directUnpivot);
  if (!legacy) state.initialDomains = pattern.domainOrder;
  if (pattern.plan) {
    const error=replayComposedPattern(state,pattern);
    if (error) return error;
    enterTrajectoryDownstream(state,true);
    return;
  }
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
    if (picks.length) addPreparationRecord(state,{title: trajectoryTitles[stage], before, after: state.tables,
      description: "Selected names become cell values in the " + domain + " domain."});
    }
  }
  const before = state.tables;
  const unified = unionTrajectory(before);
  if (!unified) return "The pattern does not produce compatible domain schemas for Union.";
  state.tables = unified;
  if (before.length > 1) addPreparationRecord(state,{title: "Union", before, after: unified,
    description: "Combine rows using the matching domains, retaining the source of every cell."});
  state.stage = "additional";
  while (pendingTrajectoryColumn(state)) recordTrajectoryDomain(state);
  advanceTrajectoryStage(state);
  while (pendingTrajectoryPushdown(state)) recordTrajectoryPushdown(state);
  state.stage = "downstream";
  enterTrajectoryDownstream(state, true);
}





// Remove coordinates already covered by another piece without removing equal values
// from different cells. The remaining rectangular fragments have no overlap.






// Generate an Excel workbook entirely in the browser, including when hosted offline.




function trajectoryPipelineName() { return session.project.saved?.name || "pipeline"; }



function trajectoryCatalogueGrids(tables) {
  return tables.map(item => grid(item.heading, item.headings, item.rows));
}

function phaseInventoryGrid(phase){
  const table=phase.inventory;
  return grid(table.heading,table.headings,table.rows);
}

function buildCataloguePhaseGrids(tables){
  const phase=buildCataloguePhase(tables,trajectoryPipelineName());
  return [...trajectoryCatalogueGrids(phase.sections[0].tables),phaseInventoryGrid(phase)];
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















function downloadTrajectoryWorkbook(project, tables, trajectory, history) {
  const workbook = createTrajectoryWorkbook(trajectoryWorkbookSheets(project, tables, trajectory, history));
  const url = URL.createObjectURL(workbook);
  const link = document.createElement("a");
  link.href = url;
  link.download = (project.name || "surface-ontologisation").replace(/[<>:"/\\|?*]/g, "_") + ".xlsx";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
