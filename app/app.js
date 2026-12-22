"use strict";

const storageKey = "unification-studio-domain-layout-patterns-v1";
const screen = document.querySelector("#screen");
const library = document.querySelector("#library");
const count = document.querySelector("#count");
const labels = ["Load CSV", "Surfontologise column cells", "Column pushdown", "Surfontologise columns", "Tuple arity reduction", "Completeness"];




const fullPhases = labels.slice(1, 5);


try {
  const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
  if (!Array.isArray(stored)) throw Error("Invalid pattern storage.");
  session.patterns = stored.filter(item=>item && typeof item.name==="string" && typeof item.operation==="string");
} catch {
  session.storageError = "Saved patterns could not be read from this browser.";
}

function el(tag, content, className) {
  const node = document.createElement(tag);
  if (content !== undefined) node.textContent = content;
  if (className) node.className = className;
  return node;
}

function button(title, action, className) {
  const node = el("button", title, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

function renderPhases(names, index, destinations) {
  document.querySelector("#progress").replaceChildren(...names.map((name, i) => {
    const item = el("li");
    const label = (i + 1) + "  " + name;
    const destination = destinations.get(i);
    const control = destination ? button(label, destination, "phase phase-visited")
      : el("span", label, "phase phase-future");
    if (i === index) control.setAttribute("aria-current", "step");
    item.append(control);
    return item;
  }));
}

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



function renderOriginalTables(tables) {
  const review = el("div", undefined, "layout-phase-review");
  for (const item of tables) {
    review.append(grid(item.dataset ? `${item.dataset} / ${item.name}` : item.name, item.columns, item.rows));
  }
  screen.append(review);
}

function renderSinglePhases(group, column) {
  const phases = singlePhases();
  const active = phases.findIndex(phase => phase.group === group &&
    (column === undefined || phase.column === column));
  renderPhases(phases.map(phase => phase.title), active,
    new Map(phases.map((phase, position) => [position, phase.action])));
}



function page(index, title, description, shared = false, column, route) {
  session.run.applySharedPattern = undefined;
  screen.classList.toggle("completeness-page", title === "Completeness");
  if (!shared) {
    if (session.run.table && (index !== 0 || title === "Loaded table")) {
      renderSinglePhases(index, column);
    } else renderPhases(labels, index, new Map());
    if (session.run.table && index > 0) checkpointProject({
      mode: "single", table: session.run.table, source: session.run.source, selection: session.run.selection, activePattern: session.run.activePattern, viewing: session.run.viewing,
      route: route || (title === "Surfontologise column cells" ? "select"
        : title === "Completeness" ? "completeness" : title === "Tuple arity reduction" &&
          !session.run.history.some(step => step.kind === "tuple-reduction") ? "tuple" : "result"),
      ...(session.run.source?.trajectory?.records ? {} : {history: session.run.history.map(step => step.mapping instanceof Map
        ? {...step, mapping: [...step.mapping], valueMapping: true} : step)})
    });
  }
  document.querySelector("#open-library").hidden = shared || index !== 1 || session.run.history.length !== 0;
  screen.replaceChildren(el("h1", title), el("p", description));
  screen.firstChild.id = "title";
  if (session.run.activePattern?.operation === fullWorkflow && index < 5) {
    screen.append(el("p", session.run.activePattern.name + " · " +
      (index === 0 ? "Load the CSV to begin." : "Phase " + index + " of " + fullPhases.length +
        " · " + fullPhases[index - 1]), "hint"));
  }
}

function originalValue(id, kind) {
  if (kind === "column") {
    const step = session.run.history.find(item => item.kind === "identify-column" && item.id === id);
    return step && session.run.table.columns[step.column];
  }
  if (kind === "tuple") {
    const step = session.run.history.find(item => item.kind === "tuple-reduction");
    const index = step?.tuples.findIndex(([tuple]) => tuple === id);
    if (index >= 0) return step.before.rows[index].map(value => originalValue(value, "value") ?? value).join(" | ");
    return undefined;
  }
  if (session.run.source?.trajectory) {
    for (const mapping of session.run.source.trajectory.maps) {
      const entry = mapping.entries.find(([, identifier]) => identifier === id);
      if (entry) return entry[0];
    }
  }
  const column = Number(/^C(\d+)-/.exec(id)?.[1]) - 1;
  const step = session.run.history.find(item => !item.kind && item.column === column);
  if (step) return [...step.mapping].find(([, identifier]) => identifier === id)?.[0];
}

function grid(title, columns, rows, options = {}) {
  const model=gridViewModel(title,columns,rows,options,originalValue);
  const originalByCell=new Map(model.originals.map(([r,c,value])=>[r+":"+c,value]));
  const wrap = el("div", undefined, "table-scroll");
  const node = el("table");
  if (title === "inventory") node.classList.add("inventory-table");
  const caption = el("caption");
  const captionContent = el("div", undefined, "table-caption");
  captionContent.append(el("span", title));
  caption.append(captionContent);
  node.append(caption);
  const head = node.createTHead().insertRow();
  if (options.select) head.append(el("th", "Row"));
  columns.forEach((name, column) => {
    const cell = el("th");
    cell.scope = "col";
    if (column === options.selectedColumn) cell.classList.add("selected");
    if (options.select) cell.append(selectButton(name, {kind: "column", column}, "Select column " + name));
    else cell.textContent = name;
    head.append(cell);
  });
  const body = node.createTBody();
  let hasOriginals = false;
  rows.forEach((values, row) => {
    const line = body.insertRow();
    if (options.select) {
      const key = el("th");
      key.scope = "row";
      key.append(selectButton(String(row + 1), {kind: "row", row}, "Select row " + (row + 1)));
      line.append(key);
    }
    values.forEach((value, column) => {
      const cell = line.insertCell();
      if (column === options.selectedColumn) cell.classList.add("selected");
      if (columns[column] === "notes") cell.classList.add("table-note");
      const display=model.rows[row][column+(options.select?1:0)];
      if (options.select) {
        cell.append(selectButton(display, {kind: "cell", row, column},
          "Select cell " + columns[column] + ", row " + (row + 1) + ", " + display));
        if (session.run.selection?.kind === "column" && session.run.selection.column === column) cell.className = "selected";
        if (session.run.selection?.kind === "row" && session.run.selection.row === row) cell.className = "selected";
      } else if (column === options.linkColumn || options.linkKeys?.has(column)) {
        const key = options.linkKeys?.get(column)?.[row] ?? options.keys?.[row];
        const link = button(display, () => options.link(key));
        link.dataset.link = key;
        link.setAttribute("aria-pressed", "false");
        cell.className = "selected";
        cell.append(link);
      } else {
        cell.textContent = display;
      }
      const original = originalByCell.get(row+":"+(column+(options.select?1:0)));
      if (original !== undefined) {
        hasOriginals = true;
        const target = cell.querySelector("button") || cell;
        target.replaceChildren(el("span", display, "identifier-value"), el("span", original, "original-value"));
      }
    });
  });
  if (hasOriginals) {
    const toggle = button("", () => setTableDisplay(node, !node.classList.contains("show-originals")),
      "table-display-toggle");
    captionContent.append(toggle);
    setTableDisplay(node, originalsToggle.getAttribute("aria-pressed") === "true");
  }
  wrap.append(node);
  gridModels.set(node,model);
  gridModels.set(wrap,model);
  return wrap;
}

function setTableDisplay(tableNode, readable) {
  tableNode.classList.toggle("show-originals", readable);
  const toggle = tableNode.caption.querySelector(".table-display-toggle");
  toggle.setAttribute("aria-pressed", String(readable));
  toggle.textContent = readable ? "Show IDs" : "Show values";
}

function selectButton(title, item, accessibleName) {
  const node = button(title, () => {
    session.run.selection = item;
    showSelect();
    [...screen.querySelectorAll("table button")].find(control =>
      control.getAttribute("aria-label") === accessibleName)?.focus();
  });
  const selected = session.run.selection?.kind === item.kind &&
    session.run.selection.row === item.row && session.run.selection.column === item.column;
  node.setAttribute("aria-label", accessibleName);
  node.setAttribute("aria-pressed", selected);
  if (selected) node.className = "selected";
  return node;
}

function showLoad() {
  stageCsvFiles();
}

function stageCsvFiles(files = [], openPicker = false) {
  page(0, "Load CSV files", "Add CSVs one at a time or in batches. Remove any table you don’t want to load.");
  document.querySelector("#progress").closest("nav").hidden = true;
  exportProjectButton.hidden = !session.project.saved;
  const input = el("input");
  input.type = "file";
  input.accept = ".csv,text/csv";
  input.multiple = true;
  input.setAttribute("aria-label", "Choose CSV files");
  const previews = el("div", undefined, "grid");
  const message = el("p");
  message.setAttribute("role", "alert");
  let reading = false;

  function asTable(file) {
    const [first, ...rest] = file.rows;
    const rawRows=file.hasHeader?rest:file.rows;
    const columnTypes=sourceColumnTypes(rawRows,first.length,file.columnTypes);
    return {
      name: file.name.trim(),
      dataset: file.dataset?.trim() || "",
      columns: file.hasHeader ? first : first.map((_, index) => "Column " + (index + 1)),
      columnTypes,
      rows: rawRows.map(row=>row.map((value,index)=>typedValue(value,columnTypes[index])))
    };
  }

  const load = button("Load tables", () => {
    const candidates = files.map(asTable);
    const keys = candidates.map(item => JSON.stringify([item.dataset, item.name]));
    if(candidates.some(item=>catalogueNames.includes(item.name))){
      message.textContent="A source table name conflicts with a catalogue table. Choose a distinct table name.";return;
    }
    if (candidates.some(item => !item.name) || new Set(keys).size !== keys.length) {
      message.textContent = "Give each table a non-empty name that is unique within its dataset.";
      return;
    }
    resetRun();
    openProjectButton.hidden = true;
    exportProjectButton.hidden = false;
    if (!session.project.reviewing) currentProject().sources = candidates;
    document.querySelector("#progress").closest("nav").hidden = false;
    showTrajectoryCatalogue(candidates, files);
  }, "primary");

  function updateLoadButton() {
    openProjectButton.hidden = reading || files.length > 0 || Boolean(session.project.saved);
    load.disabled = reading || !files.length || files.some(file => !asTable(file).rows.length);
    load.textContent = files.length === 1 ? "Load table" :
      files.length > 1 ? "Load " + files.length + " tables" : "Load tables";
  }

  function refresh() {
    previews.replaceChildren();
    files.forEach((file, index) => {
      const pane = el("section", undefined, "pane");
      const nameLabel = el("label", "Table name", "field");
      const name = el("input");
      name.type = "text";
      name.value = file.name;
      name.addEventListener("input", () => { file.name = name.value; });
      nameLabel.append(name);
      const datasetLabel = el("label", "Dataset name", "field");
      const dataset = el("input");
      dataset.type = "text";
      dataset.value = file.dataset || "";
      dataset.placeholder = "Optional, e.g. uni_a";
      dataset.addEventListener("input", () => {
        file.dataset = dataset.value;
        checkpointProject({mode: "load", files});
      });
      datasetLabel.append(dataset);
      const headerLabel = el("label");
      const header = el("input");
      header.type = "checkbox";
      header.checked = file.hasHeader;
      headerLabel.append(header, " First row contains column names");
      const preview = el("div");
      const typePanel=el("details",undefined,"field");
      typePanel.append(el("summary","Column data types"));
      function updateTypes(){
        const candidate=asTable(file);
        typePanel.replaceChildren(el("summary","Column data types"));
        candidate.columns.forEach((name,index)=>{
          const label=el("label",name,"field");
          const select=el("select");
          select.setAttribute("aria-label","Data type for "+name);
          for(const type of ["string","integer","number","boolean"]){
            const option=el("option",type);option.value=type;select.append(option);
          }
          select.value=candidate.columnTypes[index];
          select.addEventListener("change",()=>{
            const raw=file.hasHeader?file.rows.slice(1):file.rows;
            if(select.value!=="string"&&raw.some(row=>row[index]!==""&&typeof typedValue(row[index],select.value)==="string")){
              message.textContent="Some values are incompatible with "+select.value+" in "+name+".";
              select.value=asTable(file).columnTypes[index];return;
            }
            (file.columnTypes ||= [...candidate.columnTypes])[index]=select.value;
            updatePreview();checkpointProject({mode:"load",files});
          });
          label.append(select);typePanel.append(label);
        });
      }
      function updatePreview() {
        const candidate = asTable(file);
        preview.replaceChildren(grid(file.filename + " · " + candidate.rows.length + " rows",
          candidate.columns, candidate.rows.slice(0, 20)));
        if (!candidate.rows.length) preview.append(el("p", "This table needs at least one data row."));
        if (candidate.rows.length > 20) preview.append(el("p", "Showing the first 20 rows."));
        updateLoadButton();
      }
      header.addEventListener("change", () => {
        file.hasHeader = header.checked;
        file.columnTypes=undefined;
        updateTypes();updatePreview();
      });
      pane.append(nameLabel, datasetLabel, headerLabel, typePanel,preview, button("Remove " + file.filename, () => {
        files.splice(index, 1);
        refresh();
      }));
      previews.append(pane);
      updateTypes();updatePreview();
    });
    updateLoadButton();
    checkpointProject({mode: "load", files});
  }

  input.addEventListener("change", async () => {
    const chosen = [...input.files];
    if (!chosen.length) return;
    reading = true;
    input.disabled = true;
    updateLoadButton();
    const errors = [];
    for (const file of chosen) {
      try {
        const rows = parseCsv(await file.text());
        const defaultName = file.name.replace(/\.csv$/i, "");
        files.push({filename: file.name, name: defaultName, defaultName, rows, hasHeader: true});
      } catch (error) {
        errors.push(file.name + " · " + error.message);
      }
    }
    if (!input.isConnected) return;
    reading = false;
    input.value = "";
    input.disabled = false;
    message.textContent = errors.join(" ");
    refresh();
  });

  const actions = el("div", undefined, "actions");
  actions.append(input);
  screen.append(projectSetup(() => checkpointProject({mode: "load", files})), actions, message, previews, load);
  refresh();
  if (openPicker) input.click();
}



function transformedColumns() {
  return new Set(session.run.history.filter(step => !step.kind).map(step => step.column));
}

function valueColumns(steps = session.run.history) {
  return new Map(steps.filter(step => !step.kind).map(step => [step.column, "value"]));
}







function runEntirePattern() {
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

function catalogueTables(scope, finalTable, dataTables, domainNames, assignments) {
  const tableKey = ["pipeline_names", "dataset_names", "table_names"];
  const columnKey = [...tableKey, "column_names"];
  return [
    grid("pipelines", ["pipeline_names"], [[scope[0]]]),
    grid("datasets", ["pipeline_names", "dataset_names"], [scope]),
    grid("tables", tableKey, [[...scope, finalTable]]),
    grid("domains", ["domain_names"], [...new Set(domainNames)].map(name => [name])),
    grid("columns", columnKey, dataTables.flatMap(([name, columns]) =>
      columns.map(column => [...scope, name, column]))),
    grid("element_column_set_domain", [...columnKey, "domain_names"],
      assignments.map(row => [...scope, ...row]))
  ];
}

function inventoryTable(rows) {
  return grid("inventory", ["carrier_kinds", "table_kinds", "carrier_names", "statuses",
    "input_from_transformations", "last_shown_on", "notes"], rows);
}

function showSingleCompleteness(step) {
  session.run.viewing = session.run.history.indexOf(step);
  page(5, "Completeness", "Review the final data tables, catalogue and process inventory.",false,undefined,"completeness");
  const result=buildCompletenessModel(step,session.run,currentProject());
  const {data,inventory,layout,provenance,basename,finalTable,assignments}=result;
  const catalogue=result.catalogue ? result.catalogue.map(item=>grid(item.heading,item.headings,item.rows,
    item.heading==="tuple_place_tuple_mapping"?{originals:new Map([[0,"tuple"],[1,"value"]])}:{})) :
    catalogueTables([session.project.saved?.name || basename + "_pipeline", basename + "_dataset"],finalTable,data,assignments.map(row=>row[2]),assignments);
  const dataGrids=data.map(([name, columns, rows, , , kinds])=>grid(name,columns,rows,{
    originals:new Map(kinds.map((kind,column)=>[column,kind]))
  }));
  const place=result.placeTable||{heading:"Places",headings:["Place","Source column"],rows:step.places};
  dataGrids.push(grid(place.heading,place.headings,place.rows));
  const inventoryGrid=inventoryTable(inventory);
  const finalTables=[...dataGrids,...catalogue,inventoryGrid].map(node=>gridModels.get(node));
  session.ui.completeness={tables:finalTables};
  screen.append(el("h2","Data tables"),...dataGrids,el("h2","Catalogue"),...catalogue,
    el("p","The column-to-domain table records the domains used before tuple arity reduction."),
    el("h2","Process"),inventoryGrid);
  if (layout && !provenance) screen.append(el("p","Source provenance is unavailable for this saved pipeline because exact source selections could not be reconstructed."));
  addCompletenessGraph(screen,finalTables);
  addPatternAction(showSave);
  if (session.run.source?.trajectory?.plan) screen.append(trajectoryPlanSummary(session.run.source.trajectory,true));
  screen.scrollIntoView({block: "start"});
}

function addPatternAction(action) {
  const toolbar = el("div", undefined, "pattern-toolbar");
  toolbar.append(button("Save pattern", () => action()));
  const graph = screen.querySelector(".completeness-title .tuple-graph");
  if (graph) graph.before(toolbar);
  else screen.prepend(toolbar);
}

function addCompletenessGraph(parent, tables) {
  let heading = parent.querySelector(".completeness-title");
  if (!heading) {
    const title = parent.querySelector("h1");
    heading = el("div", undefined, "completeness-title");
    title.replaceWith(heading);
    heading.append(title);
  }
  heading.append(completenessGraph(tables));
  heading.append(button("Download spreadsheet", () => {
    if (!session.project.reviewing) captureProject();
    const project = currentProject();
    downloadTrajectoryWorkbook(project, tables, session.project.reviewing ? project.checkpoint?.source?.trajectory : session.run.source?.trajectory,
      session.project.reviewing ? project.checkpoint?.history : session.run.history);
  }));
}

function showSave(configuration) {
  const trajectory = configuration?.operation === trajectoryWorkflow || Boolean(session.run.source?.trajectory && !configuration);
  const shared = configuration?.operation === sharedWorkflow;
  const settings = configuration || (trajectory ? trajectoryPatternConfig(session.run.source.trajectory) : {
    operation: fullWorkflow, domain: "own", matching: "exact", phases: [...fullPhases, "Completeness"], columnScope: "all"
  });
  const dialog = document.querySelector("#save-pattern-dialog");
  const holder = document.querySelector("#save-pattern-form");
  const form = el("form");
  function field(labelText, defaultValue, multiline = false) {
    const label = el("label", labelText, "field");
    const input = el(multiline ? "textarea" : "input");
    if (!multiline) input.type = "text";
    input.value = defaultValue;
    input.required = true;
    label.append(input);
    form.append(label);
    return input;
  }
  const name = field("Pattern name", trajectory ? "Domain transformation" : shared ? "Multi-table transformation"
    : session.run.source?.name === "salary.csv" ? "University B transformation" : "Table transformation");
  const applies = field("Applies when",
    trajectory ? "The input tables have the same ordered column structure. The recorded domain and name-pushdown decisions apply." : shared ? "The input tables share the named columns used by these domains."
      : "Every column of a CSV should be identified, pushed down, and represented as a place in a tuple.", true);
  const check = field("Output check",
    trajectory ? "One tuple per final unified row, with a mapping and provenance record for each place." : "One tuple per input row and one tuple-place mapping per input cell.", true);
  const error = el("p");
  error.setAttribute("role", "alert");
  const save = el("button", "Save pattern", "primary");
  save.type = "submit";
  const actions = el("div", undefined, "actions");
  actions.append(save, button("Cancel", () => dialog.close()));
  form.append(el("h2", "Saved phases"));
  const phases = el("ul");
  phases.append(...settings.phases.map(phase => el("li", phase)));
  form.append(phases);
  form.append(el("p", trajectory ? "On reuse · Apply the saved domain declarations and name-pushdown choices, generating fresh identifiers and a new trajectory." : shared ? "On reuse · Apply the saved domains and matching rules to tables with the same names and columns."
    : "On reuse · Run each phase on all columns of a fresh CSV."),
    el("p", "Repository · " + (session.patterns.length || "Empty")), error, actions);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const pattern = {...settings, name: name.value.trim(), applies: applies.value.trim(), check: check.value.trim()};
    if (!pattern.name || !pattern.applies || !pattern.check) {
      error.textContent = "Complete all three fields.";
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify([...session.patterns, pattern]));
    } catch {
      error.textContent = "This browser could not save the pattern. Your entries are still here.";
      return;
    }
    session.patterns.push(pattern);
    count.textContent = session.patterns.length;
    dialog.close();
    screen.querySelector(".pattern-save-status")?.remove();
    const saved = el("p", "Pattern saved.", "hint pattern-save-status");
    saved.setAttribute("role", "status");
    screen.prepend(saved);
  });
  holder.replaceChildren(form);
  dialog.showModal();
}

function openLibrary() {
  const list = document.querySelector("#patterns");
  count.textContent = session.patterns.length;
  list.replaceChildren();
  if (session.storageError) list.append(el("p", session.storageError));
  const apply = session.run.applySharedPattern;
  const matchingPatterns = session.patterns.filter(pattern => apply?.trajectory
    ? pattern.operation === trajectoryWorkflow || (apply.singleTable && pattern.operation === fullWorkflow)
    : pattern.operation !== trajectoryWorkflow && (pattern.operation === sharedWorkflow) === Boolean(apply));
  if (!matchingPatterns.length) list.append(el("p", "No saved patterns for this workflow yet."));
  for (const pattern of matchingPatterns) {
    const item = el("article");
    item.append(el("h3", pattern.name), el("p", pattern.applies));
    if (pattern.operation === fullWorkflow) item.append(el("p", [...fullPhases, "Completeness"].join(" → ")));
    if (pattern.operation === sharedWorkflow || pattern.operation === trajectoryWorkflow) item.append(el("p", pattern.phases.join(" → ")));
    const error = el("p");
    error.setAttribute("role", "alert");
    item.append(
      button("Use pattern", () => {
        if (apply) {
          const message = apply(pattern);
          if (message) error.textContent = message;
          else library.close();
          return;
        }
        session.run.activePattern = pattern;
        session.run.selection = null;
        library.close();
        if (session.run.table && (pattern.operation !== fullWorkflow || session.run.history.length === 0)) showSelect();
        else {
          session.run.source = null;
          showLoad();
          screen.insertBefore(el("p", "Load a CSV to use " + pattern.name + ".", "hint"), screen.children[2]);
        }
      }, "primary"), error);
    list.append(item);
  }
  library.showModal();
}

count.textContent = session.patterns.length;
document.querySelector("#open-library").addEventListener("click", openLibrary);
const originalsToggle = document.querySelector("#toggle-originals");
function refreshValuesControl() {
  originalsToggle.hidden = ![...screen.querySelectorAll("table")]
    .some(node => !node.closest("details:not([open])"));
}
new MutationObserver(refreshValuesControl).observe(screen, {
  childList: true, subtree: true, attributes: true, attributeFilter: ["open"]
});
originalsToggle.addEventListener("click", () => {
  const visible = originalsToggle.getAttribute("aria-pressed") !== "true";
  originalsToggle.setAttribute("aria-pressed", String(visible));
  originalsToggle.textContent = visible ? "Show all IDs" : "Show values in all tables";
  screen.querySelectorAll("table:has(.table-display-toggle)").forEach(node => setTableDisplay(node, visible));
});



const projectPrefix = "unification-studio-domain-layout-project:";
const projectStatus = document.querySelector("#project-status");
const exportProjectButton = document.querySelector("#export-project");
const openProjectButton = document.querySelector("#open-project");

function checkpointProject(state) {
  if (session.project.reviewing) return;
  currentProject().checkpoint = state;
  session.project.checkpointChanged = true;
  scheduleProjectCapture();
}

function nameDraft(title) {
  const id = globalThis.crypto?.randomUUID?.() || String(Date.now());
  session.project.saved = {...session.project.draft, format: "unification-studio", version: 2, id, name: title};
  session.project.reviewing = false;
  openProjectButton.hidden = true;
  exportProjectButton.hidden = false;
  session.project.checkpointChanged = true;
}

function projectSetup(checkpoint, afterSave) {
  const form = el("form", undefined, "project-setup");
  if (session.project.saved && !session.project.reviewing) {
    form.hidden = true;
    return form;
  }
  const field = el("label", "Pipeline name", "field");
  const name = el("input");
  name.type = "text";
  name.required = true;
  field.append(name);
  const save = el("button", afterSave ? "Name and download" : "Name pipeline", "primary");
  save.type = "submit";
  const message = el("p");
  message.setAttribute("role", "alert");
  form.append(field, el("p", "Your progress saves in this browser. Download a pipeline file whenever you need a copy."),
    save, message);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const title = name.value.trim();
    if (!title) {
      message.textContent = "Enter a pipeline name.";
      return;
    }
    nameDraft(title);
    form.hidden = true;
    checkpoint();
    captureProject();
    afterSave?.();
  });
  return form;
}

function projectTable(node) {
  if (gridModels.has(node)) return gridModels.get(node);
  const heading = node.caption?.querySelector(".table-caption > span")?.textContent || "";
  const headings = [...node.tHead.rows[0].cells].map(cell => cell.textContent);
  const originals = [];
  const rows = [...node.tBodies[0].rows].map((row, rowIndex) => [...row.cells].map((cell, columnIndex) => {
    const readable = cell.querySelector(".original-value");
    if (readable) originals.push([rowIndex, columnIndex, readable.textContent]);
    return cell.querySelector(".identifier-value")?.textContent ?? cell.textContent;
  }));
  return {heading, headings, rows, originals};
}

function captureProject() {
  if (session.project.reviewing) return;
  const project=currentProject();
  const authoritative=structuredPhaseSnapshots(project);
  if (authoritative) {
    if (!session.project.checkpointChanged && JSON.stringify(project.phases)===JSON.stringify(authoritative)) return;
    project.phases=authoritative;
    session.project.checkpointChanged=false;
    if (session.project.saved) writeProject();
    return;
  }
  if (session.project.reviewing || !screen.querySelector("h1") ||
      screen.querySelector(".project-review, .shared-review, .layout-phase-review")) return;
  const tables = [...screen.querySelectorAll("table")];
  const heading = screen.querySelector("h1").textContent;
  const phase = document.querySelector("#progress [aria-current]")?.textContent.trim() || heading;
  const sections = [];
  for (const tableNode of tables) {
    const panel = tableNode.closest(".pane");
    const label = panel?.querySelector("h2")?.textContent || "";
    if (sections.at(-1)?.panel !== panel) sections.push({panel, label, tables: []});
    if (!sections.length) sections.push({panel, label, tables: []});
    sections.at(-1).tables.push(projectTable(tableNode));
  }
  const graphs = [...screen.querySelectorAll(".tuple-graph")].map(graph => JSON.parse(graph.dataset.projectGraph));
  const description = screen.querySelector(":scope > p")?.textContent || "";
  const key = JSON.stringify([phase, heading, sections.some(section => section.label.startsWith("After"))]);
  const snapshot = {key, phase, heading, description,
    sections: sections.map(({label, tables}) => ({label, tables})), graphs};
  const existing = project.phases.findIndex(item => item.key === key);
  if (existing < 0) project.phases.push(snapshot);
  else {
    if (!session.project.checkpointChanged && JSON.stringify(project.phases[existing]) === JSON.stringify(snapshot)) return;
    project.phases[existing] = snapshot;
  }
  session.project.checkpointChanged = false;
  if (session.project.saved) writeProject();
}

function resetProject() {
  session.project.saved = undefined;
  session.project.draft = {sources: [], phases: []};
  session.project.reviewing = false;
  resetRun();
  session.project.checkpointChanged = false;
  projectStatus.textContent = "";
  exportProjectButton.hidden = true;
  showLoad();
}

const newProjectDialog = document.querySelector("#new-project-dialog");
const newProjectName = document.querySelector("#new-project-name");
const newProjectError = document.querySelector("#new-project-error");

function startNewProject() {
  if (!session.project.saved && !session.project.draft.sources.length && !session.project.draft.checkpoint?.files?.length) {
    resetProject();
    return;
  }
  newProjectError.textContent = "";
  newProjectName.value = session.project.saved?.name || "";
  newProjectName.closest("label").hidden = Boolean(session.project.saved);
  newProjectDialog.showModal();
}

document.querySelector("#new-project").addEventListener("click", startNewProject);
document.querySelector("#save-and-new").addEventListener("click", () => {
  if (!session.project.saved) {
    const name = newProjectName.value.trim();
    if (!name) {
      newProjectError.textContent = "Enter a pipeline name.";
      newProjectName.focus();
      return;
    }
    nameDraft(name);
  }
  downloadProject();
  newProjectDialog.close();
  resetProject();
});
document.querySelector("#skip-and-new").addEventListener("click", () => {
  newProjectDialog.close();
  resetProject();
});

function viewProject(project) {
  if (project?.format==="unification-studio" && ![1,2].includes(project.version)) throw Error("This pipeline file version is unsupported.");
  if (!validProject(project)) throw Error("Choose a valid Surface Ontologisation pipeline file.");
  session.project.saved = project;
  session.project.reviewing = true;
  openProjectButton.hidden = true;
  exportProjectButton.hidden = false;
  projectStatus.textContent = project.name + " · Reviewing saved pipeline";
  document.querySelector("#open-library").hidden = true;
  const snapshots = project.phases.filter(phase => phase.sections.length);
  const names = ["Source tables", ...snapshots.map(phase => phase.heading)];
  document.querySelector("#progress").closest("nav").hidden = false;

  function show(index) {
    screen.replaceChildren();
    const review = el("div", undefined, "project-review");
    const phase = snapshots[index - 1];
    screen.classList.toggle("completeness-page", phase?.heading === "Completeness");
    const title = el("h1", phase?.heading || "Source tables");
    title.id = "title";
    review.append(title);
    if (phase?.description) review.append(el("p", phase.description));
    if (phase) {
      const comparison = el("div", undefined, "grid");
      for (const section of phase.sections) {
        const pane = el("section", undefined, section.label?.startsWith("After") ? "pane after" : "pane");
        if(section.label==="Process")pane.classList.add("inventory-pane");
        if (section.label) pane.append(el("h2", section.label));
        const collapseCatalogue = !["Completeness", "Build catalogue", "Specify domains"].includes(phase.heading);
        const catalogue = [];
        for (const item of section.tables) {
          const values = new Map(item.originals.filter(Array.isArray).map(([row, column, value]) => [row + ":" + column, value]));
          const rendered = grid(item.heading, item.headings, item.rows, {
            originals: new Map(item.headings.map((_, column) => [column, "value"])),
            resolveOriginal: (_, row, column) => values.get(row + ":" + column)
          });
          if (collapseCatalogue && ["pipelines", "datasets", "tables", "columns", "domains", "element_column_set_domain"].includes(item.heading)) catalogue.push(rendered);
          else pane.append(rendered);
        }
        if (catalogue.length) pane.append(trajectoryCatalogueDetails(section.label?.startsWith("After") ? "Catalogue after" : "Catalogue before", catalogue));
        comparison.append(pane);
      }
      review.append(comparison);
      for (const graph of phase.graphs || []) {
        if (graph?.kind === "completeness" && Array.isArray(graph.tables) && graph.tables.every(item =>
          item && Array.isArray(item.headings) && Array.isArray(item.rows) && Array.isArray(item.originals))) {
          addCompletenessGraph(review, graph.tables);
        }
      }
    } else {
      for (const item of project.sources) review.append(grid(item.name, item.columns, item.rows));
      if (!project.sources.length) review.append(el("p", "No source tables had been loaded."));
    }
    const actions = el("div", undefined, "actions");
    if (project.checkpoint) actions.append(button("Resume pipeline", () => resumeProject(project), "primary"));
    review.append(actions);
    screen.append(review);
    renderPhases(names, index, new Map(names.map((_, i) => [i, () => show(i)])));
  }
  show(snapshots.length);
}

function resumeProject(project) {
  const state = project.checkpoint;
  try {
    session.project.reviewing = false;
    resetRun();
    if (state.mode === "load") stageCsvFiles(state.files);
    else {
      document.querySelector("#progress").closest("nav").hidden = false;
      if (state.mode === "domain-layout") showDomainLayout(state.tables, state.pieces, null, state.files, state.cellOnly);
      else if (state.mode === "trajectory-catalogue") showTrajectoryCatalogue(state.tables, state.files, state.pieces, state.loadOnly);
      else if (state.mode === "trajectory-designer") showTrajectoryDesigner(state.state);
      else if (state.mode === "trajectory") {
        if (state.resultIndex !== undefined) showTrajectoryResult(state.state, state.resultIndex);
        else showTrajectoryStage(state.state);
      }
      else if (state.mode === "shared") showSharedDomainWorkbench(state.tables, state);
      else if (state.mode === "single") {
        ({table: session.run.table, source: session.run.source, selection: session.run.selection, activePattern: session.run.activePattern, viewing: session.run.viewing} = state);
        const previousHistory=(state.history || []).map(step=>step.valueMapping?{...step,mapping:new Map(step.mapping)}:step);
        if (session.run.source?.trajectory) {
          const trajectory=session.run.source.trajectory;
          ensureTransformationRecords(trajectory,previousHistory);
          session.run.history=downstreamHistory(trajectory);
        } else session.run.history=previousHistory;
        if (state.route === "select") showSelect();
        else if (state.route === "tuple") showTupleReduction();
        else if(state.route==="columns")showColumnIdentification();
        else if (state.route === "completeness") showSingleCompleteness(session.run.history[session.run.viewing]);
        else if (state.route === "save") {
          showResult(session.run.viewing);
          showSave();
        }
        else showResult(session.run.viewing);
      } else throw Error("Unknown saved workflow.");
    }
    if (usesStructuredPipeline(project.checkpoint)) project.version=2;
    captureProject();
  } catch (error) {
    console.error("Pipeline resume failed",error);
    viewProject(project);
    const message = el("p", "This checkpoint could not be resumed. The saved results are available for review.");
    message.setAttribute("role", "alert");
    screen.prepend(message);
  }
}

const projectDialog = document.querySelector("#project-dialog");
const projectFile = document.querySelector("#project-file");
const projectError = document.querySelector("#project-error");

function showProjectPicker(keepOlderOpen = false) {
  projectError.textContent = "";
  projectFile.value = "";
  const list = document.querySelector("#local-projects");
  list.replaceChildren();
  try {
    const projects = Object.keys(localStorage).filter(key => key.startsWith(projectPrefix))
      .reverse().map(storageKey => {
        try { return {storageKey, project: JSON.parse(localStorage.getItem(storageKey))}; }
        catch { return null; }
      }).filter(entry => entry && validProject(entry.project));
    projects.sort((a, b) => String(b.project.updatedAt || "").localeCompare(String(a.project.updatedAt || "")));
    const names = new Set();
    const recent = el("div", undefined, "project-list");
    const older = el("details");
    const archive = el("div", undefined, "project-list");
    for (const {project, storageKey} of projects) {
      const key = project.name.trim().toLocaleLowerCase();
      const previous = names.has(key);
      names.add(key);
      const item = button(project.name, () => {
        viewProject(project);
        projectDialog.close();
      });
      const savedAt = Date.parse(project.updatedAt);
      if (Number.isFinite(savedAt)) item.append(el("small", new Date(savedAt).toLocaleString()));
      const row = el("div", undefined, "project-row");
      const remove = button("Delete", () => {
        const confirmation = el("div", undefined, "project-confirm actions");
        confirmation.append(el("span", "Delete the browser copy of " + project.name + "?"),
          button("Confirm delete", () => {
            try {
              localStorage.removeItem(storageKey);
              if (!session.project.reviewing && session.project.saved && storageKey === projectPrefix + session.project.saved.id) {
                session.project.draft = session.project.saved;
                session.project.saved = undefined;
                projectStatus.textContent = "Browser copy deleted. This run is still open.";
                exportProjectButton.hidden = true;
              }
              showProjectPicker(previous);
            } catch {
              projectError.textContent = "The browser copy could not be deleted.";
            }
          }), button("Cancel deletion", () => {
            confirmation.remove();
            remove.focus();
          }));
        row.querySelector(".project-confirm")?.remove();
        row.append(confirmation);
        confirmation.querySelector("button").focus();
      }, "project-delete");
      remove.setAttribute("aria-label", "Delete " + project.name);
      row.append(item, remove);
      (previous ? archive : recent).append(row);
    }
    if (recent.childElementCount) list.append(el("h3", "Saved in this browser"), recent);
    if (archive.childElementCount) {
      older.append(el("summary", "Older copies (" + archive.childElementCount + ")"), archive);
      older.open = keepOlderOpen;
      list.append(older);
    }
  } catch {
    projectError.textContent = "Browser copies could not be read. You can still choose a pipeline file.";
  }
}

openProjectButton.addEventListener("click", () => {
  showProjectPicker();
  projectDialog.showModal();
});
projectFile.addEventListener("change", async () => {
  const [file] = projectFile.files;
  if (!file) return;
  try {
    viewProject(JSON.parse(await file.text()));
    projectDialog.close();
  } catch (error) {
    projectError.textContent = error.message;
  }
});
function downloadProject() {
  if (!session.project.saved) return;
  if (!session.project.reviewing) captureProject();
  if (screen.querySelector(".layout-phase-review")) writeProject();
  const url = URL.createObjectURL(new Blob([JSON.stringify(session.project.saved, null, 2)], {type: "application/json"}));
  const link = el("a");
  link.href = url;
  link.download = safeProjectFilename(session.project.saved.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
exportProjectButton.addEventListener("click", () => {
  if (session.project.saved) {
    downloadProject();
    return;
  }
  const dialog = document.querySelector("#name-download-dialog");
  const holder = document.querySelector("#name-download-form");
  holder.replaceChildren(projectSetup(() => {}, () => {
    dialog.close();
    downloadProject();
  }));
  dialog.showModal();
});
new MutationObserver(()=>{if (!usesStructuredPipeline(currentProject().checkpoint)) captureProject();}).observe(screen,{childList:true,subtree:true});
