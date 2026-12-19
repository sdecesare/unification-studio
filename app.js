"use strict";

const storageKey = "unification-studio-domain-layout-patterns-v1";
const screen = document.querySelector("#screen");
const library = document.querySelector("#library");
const count = document.querySelector("#count");
const labels = ["Load CSV", "Surfontologise column cells", "Column pushdown", "Surfontologise columns", "Tuple arity reduction", "Completeness"];
const fullWorkflow = "full-transformation";
const sharedWorkflow = "shared-transformation";
const trajectoryWorkflow = "domain-trajectory";
let applySharedPattern;
const fullPhases = labels.slice(1, 5);
let patterns = [];
let storageError = "";
try {
  patterns = JSON.parse(localStorage.getItem(storageKey) || "[]");
} catch {
  storageError = "Saved patterns could not be read from this browser.";
}

let source;
let table;
let history = [];
let selection;
let activePattern;
let viewing = 0;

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
    selection = {kind: "column", column};
    showSelect();
  }},
  {kind: "pushdown", label: name => "Push down " + name, run: (name, column) => {
    recordPushdownStep(name, column);
    showResult(history.length - 1);
  }},
  {kind: "identify-column", label: name => "Surfontologise column " + name, run: (name, column) => {
    recordColumnStep(name, column);
    showResult(history.length - 1);
  }}
];

function singlePhases() {
  const phases = source?.trajectory ? trajectoryPhaseEntries(source.trajectory, true).map((entry, index) =>
    ({...entry, group: "trajectory-" + index})) : [{group: 0, title: labels[0], action: showLoadedTable}];
  if (source?.layout && !source.trajectory) {
    phases.push({group: 0.5, title: "Specify domains", action: showDomainSpecification});
  }
  let ready = true;
  singleColumnPhases.forEach(({kind, label, run}, index) => {
    if (source?.trajectory && index === 0) return;
    if (source?.trajectory?.inlineColumnPushdown && kind === "pushdown") return;
    const completed = new Map();
    history.forEach((step, stepIndex) => {
      if (step.kind === kind) completed.set(step.column, stepIndex);
    });
    table.columns.forEach((name, column) => {
      const recorded = completed.get(column);
      const action = recorded !== undefined ? () => showResult(recorded) : ready ? () => run(name, column) : undefined;
      phases.push({group: index + 1, column, title: label(name), action, pending: recorded === undefined});
    });
    ready = ready && completed.size === table.columns.length;
  });
  const tupleIndex = history.findIndex(step => step.kind === "tuple-reduction");
  const tupleDone = tupleIndex >= 0;
  phases.push({group: 4, title: labels[4], action: ready ? showTupleReduction : undefined, pending: !tupleDone},
    {group: 5, title: labels[5], action: tupleDone ? () => {
      viewing = tupleIndex;
      showSingleCompleteness(history[tupleIndex]);
    } : undefined});
  return phases;
}

function singleContinuation(group) {
  const next = singlePhases().find(phase => phase.group >= group && phase.pending && phase.action);
  if (!next) return button("View tuple arity reduction", showTupleReduction, "primary");
  const action = next.group === 1 ? () => runStep(next.column) : next.action;
  return button("Continue to " + next.title[0].toLowerCase() + next.title.slice(1), action, "primary");
}

function showLoadedTable() {
  const original = history.find(step => !step.kind)?.before || table;
  const loaded = (savedProject || draftProject).sources;
  page(0, "Loaded tables", "Review the original CSV tables for this pipeline.", true);
  renderSinglePhases(0);
  renderOriginalTables(loaded.length ? loaded : [original]);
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

function showDomainSpecification() {
  const original = history.find(step => !step.kind)?.before || table;
  const loaded = (savedProject || draftProject).sources;
  showDomainLayout(loaded.length ? loaded : [original], source.layout.pieces || [], {
    mode: source.layout.mode, assignments: source.layout.assignments, output: original
  });
}

function page(index, title, description, shared = false, column) {
  applySharedPattern = undefined;
  screen.classList.toggle("completeness-page", title === "Completeness");
  if (!shared) {
    if (table && (index !== 0 || title === "Loaded table")) {
      renderSinglePhases(index, column);
    } else renderPhases(labels, index, new Map());
    if (table && index > 0) checkpointProject({
      mode: "single", table, source, selection, activePattern, viewing,
      route: title === "Surfontologise column cells" ? "select"
        : title === "Completeness" ? "completeness" : title === "Tuple arity reduction" &&
          !history.some(step => step.kind === "tuple-reduction") ? "tuple" : "result",
      history: history.map(step => step.mapping instanceof Map
        ? {...step, mapping: [...step.mapping], valueMapping: true} : step)
    });
  }
  document.querySelector("#open-library").hidden = shared || index !== 1 || history.length !== 0;
  screen.replaceChildren(el("h1", title), el("p", description));
  screen.firstChild.id = "title";
  if (activePattern?.operation === fullWorkflow && index < 5) {
    screen.append(el("p", activePattern.name + " · " +
      (index === 0 ? "Load the CSV to begin." : "Phase " + index + " of " + fullPhases.length +
        " · " + fullPhases[index - 1]), "hint"));
  }
}

function parseCsv(input) {
  const text = input.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows = [];
  let row = [];
  let value = "";
  let quoted = false;
  let closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') {
        value += '"';
        i++;
      } else {
        quoted = false;
        closed = true;
      }
    } else if (char === "," || char === "\n") {
      row.push(value);
      value = "";
      closed = false;
      if (char === "\n") {
        rows.push(row);
        row = [];
      }
    } else if (closed) {
      throw Error("A closing quote must be followed by a comma or line break.");
    } else if (char === '"') {
      if (value) throw Error("Quotes inside an unquoted field must be escaped.");
      quoted = true;
    } else {
      value += char;
    }
  }
  if (quoted) throw Error("The CSV ends inside a quoted field.");
  if (row.length || value || closed) rows.push([...row, value]);
  if (!rows.length) throw Error("The CSV is empty.");
  if (rows.some(item => item.length !== rows[0].length)) {
    throw Error("Every CSV row must have the same number of fields.");
  }
  return rows;
}

function originalValue(id, kind) {
  if (kind === "column") {
    const step = history.find(item => item.kind === "identify-column" && item.id === id);
    return step && table.columns[step.column];
  }
  if (kind === "tuple") {
    const step = history.find(item => item.kind === "tuple-reduction");
    const index = step?.tuples.findIndex(([tuple]) => tuple === id);
    if (index >= 0) return step.before.rows[index].map(value => originalValue(value, "value") ?? value).join(" | ");
    return undefined;
  }
  if (source?.trajectory) {
    for (const mapping of source.trajectory.maps) {
      const entry = mapping.entries.find(([, identifier]) => identifier === id);
      if (entry) return entry[0];
    }
  }
  const column = Number(/^C(\d+)-/.exec(id)?.[1]) - 1;
  const step = history.find(item => !item.kind && item.column === column);
  if (step) return [...step.mapping].find(([, identifier]) => identifier === id)?.[0];
}

function grid(title, columns, rows, options = {}) {
  const wrap = el("div", undefined, "table-scroll");
  const node = el("table");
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
      const display = value === "" ? "(empty)" : value;
      if (options.select) {
        cell.append(selectButton(display, {kind: "cell", row, column},
          "Select cell " + columns[column] + ", row " + (row + 1) + ", " + display));
        if (selection?.kind === "column" && selection.column === column) cell.className = "selected";
        if (selection?.kind === "row" && selection.row === row) cell.className = "selected";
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
      const kind = options.originals?.get(column);
      const original = kind && (options.resolveOriginal
        ? options.resolveOriginal(value, row, column)
        : originalValue(value, kind));
      if (kind && original !== undefined) {
        hasOriginals = true;
        const target = cell.querySelector("button") || cell;
        const label = original === "" ? "(empty)" : original;
        target.replaceChildren(el("span", display, "identifier-value"), el("span", label, "original-value"));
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
    selection = item;
    showSelect();
    [...screen.querySelectorAll("table button")].find(control =>
      control.getAttribute("aria-label") === accessibleName)?.focus();
  });
  const selected = selection?.kind === item.kind &&
    selection.row === item.row && selection.column === item.column;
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
  exportProjectButton.hidden = !savedProject;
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
    return {
      name: file.name.trim(),
      dataset: file.dataset?.trim() || "",
      columns: file.hasHeader ? first : first.map((_, index) => "Column " + (index + 1)),
      rows: file.hasHeader ? rest : file.rows
    };
  }

  const load = button("Load tables", () => {
    const candidates = files.map(asTable);
    const keys = candidates.map(item => JSON.stringify([item.dataset, item.name]));
    if (candidates.some(item => !item.name) || new Set(keys).size !== keys.length) {
      message.textContent = "Give each table a non-empty name that is unique within its dataset.";
      return;
    }
    history = [];
    selection = null;
    openProjectButton.hidden = true;
    exportProjectButton.hidden = false;
    if (!reviewingProject) (savedProject || draftProject).sources = candidates;
    document.querySelector("#progress").closest("nav").hidden = false;
    showTrajectoryCatalogue(candidates, files);
  }, "primary");

  function updateLoadButton() {
    openProjectButton.hidden = reading || files.length > 0 || Boolean(savedProject);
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
        updatePreview();
      });
      pane.append(nameLabel, datasetLabel, headerLabel, preview, button("Remove " + file.filename, () => {
        files.splice(index, 1);
        refresh();
      }));
      previews.append(pane);
      updatePreview();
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

function stageCurrentCsv(current) {
  const filename = source.filename;
  const defaultName = filename.replace(/\.csv$/i, "");
  const name = current.name === filename ? defaultName : current.name;
  stageCsvFiles([{filename, name, defaultName, rows: [current.columns, ...current.rows], hasHeader: true}], true);
}

function transformedColumns() {
  return new Set(history.filter(step => !step.kind).map(step => step.column));
}

function valueColumns(steps = history) {
  return new Map(steps.filter(step => !step.kind).map(step => [step.column, "value"]));
}

function showSelect() {
  if (!selection && history.length === 0 && table.columns.length) {
    selection = {kind: "column", column: 0};
  }
  page(1, "Surfontologise column cells", "Select a column to surfontologise, or inspect a row or cell.", false,
    selection?.kind === "column" ? selection.column : undefined);
  const layout = el("div", undefined, "grid");
  const input = el("section", undefined, "pane");
  input.append(el("h2", "Input table"), grid(table.name, table.columns, table.rows,
    {select: true, originals: valueColumns()}));
  const action = el("section", undefined, "pane");
  const column = selection?.column;
  const isColumn = selection?.kind === "column";
  const alreadyRun = isColumn && transformedColumns().has(column);
  action.append(el("h2", activePattern?.name || "Surfontologise"));
  if (activePattern) {
    action.append(el("p", activePattern.applies), el("p", "Output check · " + activePattern.check));
    if (activePattern.operation === fullWorkflow) {
      action.append(el("p", "Apply this step to every column before continuing."));
      action.append(button("Run entire pattern", runEntirePattern, "primary"));
    }
    action.append(button("Clear pattern", () => {
      activePattern = null;
      showSelect();
    }));
  }
  const status = !selection ? "Select a column heading to continue."
    : isColumn ? "Selected column · " + table.columns[column]
    : selection.kind === "row" ? "Selected row · " + (selection.row + 1)
    : "Selected cell · " + table.columns[column] + ", row " + (selection.row + 1) +
        " · " + (table.rows[selection.row][column] || "(empty)");
  action.append(el("p", status, "hint"), el("p", "Own domain · Exact text matching"));
  if (alreadyRun) action.append(el("p", "This column already has identifiers in the current table."));
  const run = button("Run step", () => runStep(column), "primary");
  run.disabled = !isColumn || alreadyRun;
  action.append(run);
  layout.append(input, action);
  const actions = el("div", undefined, "actions");
  if (source && !history.length) actions.append(button("Add another CSV", () => stageCurrentCsv(table)));
  actions.append(button("Load another CSV", () => {
    source = null;
    table = null;
    history = [];
    selection = null;
    showLoad();
  }));
  screen.append(layout, actions);
}

function recordCellStep(column) {
  const before = table;
  const mapping = new Map();
  const rows = before.rows.map(row => {
    const value = row[column];
    if (!mapping.has(value)) {
      const id = "C" + (column + 1) + "-" + String(mapping.size + 1).padStart(2, "0");
      mapping.set(value, id);
    }
    return row.map((cell, i) => i === column ? mapping.get(value) : cell);
  });
  table = {...before, rows};
  history.push({before, after: table, column, mapping});
}

function runStep(column) {
  recordCellStep(column);
  if (activePattern?.operation !== fullWorkflow) activePattern = null;
  showResult(history.length - 1);
}

function runEntirePattern() {
  const completed = transformedColumns();
  for (const column of table.columns.keys()) {
    if (!completed.has(column)) recordCellStep(column);
  }
  for (const [column, name] of table.columns.entries()) {
    if (!history.some(step => step.kind === "pushdown" && step.column === column)) recordPushdownStep(name, column);
  }
  for (const [column, name] of table.columns.entries()) {
    if (!history.some(step => step.kind === "identify-column" && step.column === column)) recordColumnStep(name, column);
  }
  if (!history.some(step => step.kind === "tuple-reduction")) recordTupleStep();
  showResult(history.length - 1);
}

function showResult(index) {
  viewing = index;
  const step = history[index];
  if (step.kind === "tuple-reduction") {
    showTupleResult(step);
    return;
  }
  if (step.kind === "pushdown") { showPushdownResult(step); return; }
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
      originals: valueColumns(history.slice(0, index))}));
  const right = el("section", undefined, "pane after");
  const entries = [...mapping].map(([value, id]) => [id, value]);
  const keys = entries.map(([id]) => id);
  right.append(el("h2", "After"), grid(after.name, after.columns, after.rows,
    {linkColumn: column, keys: after.rows.map(row => row[column]), link: highlight,
      originals: valueColumns(history.slice(0, index + 1))}));
  right.append(grid(name + " · Reference objects", ["bie_ids"], keys.map(id => [id]),
    {linkColumn: 0, keys, link: highlight, originals: new Map([[0, "value"]])}));
  right.append(grid(name + " · Value mapping", ["bie_ids", "values"], entries,
    {linkColumn: 0, keys, link: highlight, originals: new Map([[0, "value"]])}));
  layout.append(left, right);
  const actions = el("div", undefined, "actions");
  actions.append(button("Transform another column", () => {
    selection = null;
    showSelect();
  }));
  actions.append(singleContinuation(1));
  screen.append(layout, actions);
}

function sourceColumnPath(name, column) {
  return "/" + [table.name, name].map(encodeURIComponent).join("/") +
    (table.columns.indexOf(name) !== table.columns.lastIndexOf(name) ? "#" + (column + 1) : "");
}

function recordColumnStep(name, column) {
  const path = sourceColumnPath(name, column);
  history.push({kind: "identify-column", title: "Surfontologise column " + name,
    column, path, id: "COL-" + (column + 1)});
}

function showColumnResult(step) {
  page(3, step.title, "The identifier represents the source column itself.", false, step.column);
  const previous = history.slice(0, viewing).filter(item => item.kind === "identify-column");
  const mappings = [...previous, step].map(item => [item.id, item.path]);
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  const pushed = history.find(item => item.kind === "pushdown" && item.column === step.column);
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
  if (source?.trajectory) {
    if (mappings.length === table.columns.length) {
      const ids = new Map([...previous, step].map(item => [item.column, item.id]));
      after.append(grid("element_object_set_column", ["objects", "columns"], history.filter(item => item.kind === "pushdown")
        .flatMap(item => item.rows.map(([value]) => [value, ids.get(item.column)])), {originals: new Map([[0, "value"], [1, "column"]])}));
    }
    appendTrajectoryCatalogueChanges(before, after, trajectoryDownstreamCatalogueChanges(source.trajectory, history, step, trajectoryPipelineName()));
  }
  layout.append(before, after);
  const sourceTable = el("details");
  sourceTable.append(el("summary", "View source table"),
    grid(table.name, table.columns, table.rows, {originals: valueColumns()}));
  screen.append(layout, singleContinuation(3), sourceTable);
}
function recordPushdownStep(name, column) {
  const values = history.find(step => !step.kind && step.column === column);
  const rows = [...values.mapping.values()].map(id => [id, sourceColumnPath(name, column)]);
  history.push({kind: "pushdown", title: "Push down " + name, column, rows});
}

function showPushdownResult(step) {
  const name = table.columns[step.column];
  page(2, step.title, "Move the source column path into the data alongside each reference value.", false, step.column);
  const previous = history.slice(0, viewing).filter(item => item.kind === "pushdown").flatMap(item => item.rows);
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
  if (source?.trajectory) appendTrajectoryCatalogueChanges(before, after, trajectoryDownstreamCatalogueChanges(source.trajectory, history, step, trajectoryPipelineName()));
  layout.append(before, after);
  const sourceTable = el("details");
  sourceTable.append(el("summary", "View source table"),
    grid(table.name, table.columns, table.rows, {originals: valueColumns()}));
  screen.append(layout, singleContinuation(2), sourceTable);
}

function showTupleReduction() {
  const existing = history.findIndex(step => step.kind === "tuple-reduction");
  if (existing >= 0) {
    showResult(existing);
    return;
  }
  page(4, "Tuple arity reduction", "Use the identified source table to give each row a tuple identifier.");
  screen.append(grid(table.name, table.columns, table.rows, {originals: valueColumns()}),
    button("Run tuple arity reduction", () => {
      recordTupleStep();
      showResult(history.length - 1);
    }, "primary"));
}

function recordTupleStep() {
  const places = table.columns.map((name, column) => ["place" + (column + 1), name]);
    const tuples = table.rows.map((_, row) => ["TUP-" + (row + 1)]);
    const mapping = table.rows.flatMap((row, index) => row.map((object, column) =>
      [tuples[index][0], object, places[column][0]]));
    history.push({kind: "tuple-reduction", title: "Tuple arity reduction", before: table, places, tuples, mapping});
}

function showTupleResult(step) {
  page(4, step.title, "Each input row has a tuple ID. The mapping records the object at each place in that tuple.");
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  before.append(el("h2", "Before"),
    grid(step.before.name, step.before.columns, step.before.rows, {originals: valueColumns()}));
  const after = el("section", undefined, "pane after");
  after.append(el("h2", "After"),
    grid(source?.trajectory ? step.before.name.replace(/\.csv$/i, "") + "_tuples" : step.before.name + " · Tuples", ["tuples"], step.tuples, {originals: new Map([[0, "tuple"]])}),
    grid("tuple_place_tuple_mapping", ["tuples", "objects", "places"], step.mapping,
      {originals: new Map([[0, "tuple"], [1, "value"]])}),
    grid("Places", ["Place", "Source column"], step.places));
  if (source?.trajectory) {
    const provenance = sourceProvenance(step, new Map(history.filter(item => item.kind === "identify-column").map(item => [item.column, item.id])),
      new Map(history.filter(item => !item.kind).map(item => [item.column, item.domain])));
    if (provenance) after.append(grid("object_source_provenance", ["tuples", "objects", "column_objects", "places", "domain_names",
      "source_dataset", "source_table", "source_kind", "source_row", "source_column", "source_column_number", "source_value"], provenance));
    appendTrajectoryCatalogueChanges(before, after, trajectoryDownstreamCatalogueChanges(source.trajectory, history, step, trajectoryPipelineName()));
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

function layoutInventory(layout, outputName) {
  if (!layout) return [];
  const describeInput = item => `${item.dataset ? `Dataset: ${item.dataset}. ` : ""}${item.rows} rows · Columns: ${item.columns.join(", ")}.`;
  if (layout.mode === "kept") {
    const input = layout.tables[0];
    return [["transformation", "", "Keep table as is", "", "load", "surfontologise_column_cells",
      `${input.name} continued with its original rows and columns. ${describeInput(input)}`]];
  }
  return [
    ...layout.tables.map(item => ["table", "source table", item.name, "retired", "load", "recompose",
      `${describeInput(item)} Selected pieces feed ${outputName}.`]),
    ["transformation", "", "Recompose", "", "specify_domains", "surfontologise_column_cells",
      `Produced ${outputName} with ${layout.outputRows} rows. Pieces match left to right within each source row. Single values repeat alongside wider pieces.`],
    ...layout.assignments.map(({domain, selection}) => ["domain assignment", "", domain, "", "specify_domains", "recompose", selection])
  ];
}

function sourceProvenance(step, columnIds, domainsByColumn) {
  const layout = source?.layout;
  const original = history.find(item => !item.kind)?.before;
  const loaded = (savedProject || draftProject).sources;
  if (!layout || !original) return null;
  let origins;
  if (source?.trajectory) {
    origins = source.trajectory.tables[0].rows.map(row => row.map(cell => cell.origin));
  } else if (layout.mode === "kept") {
    const input = loaded[0] || original;
    origins = original.rows.map((row, rowIndex) => row.map((value, column) => ({
      dataset: input.dataset || "", table: input.name, kind: "cell", sourceRow: String(rowIndex + 1),
      sourceColumn: original.columns[column], columnNumber: String(column + 1), value
    })));
  } else if (layout.pieces?.length && loaded.length) {
    const composed = composeDomainLayout(loaded, layout.pieces);
    if (JSON.stringify([composed.columns, composed.rows]) !== JSON.stringify([original.columns, original.rows])) return null;
    origins = composed.origins;
  }
  if (!origins || origins.length !== step.tuples.length) return null;
  return origins.flatMap((row, index) => row.map((origin, column) => [
    step.tuples[index][0], step.before.rows[index][column], columnIds.get(column), step.places[column][0],
    domainsByColumn.get(column), origin.dataset, origin.table, origin.kind, origin.sourceRow,
    origin.sourceColumn, origin.columnNumber, origin.value
  ]));
}

function showSingleCompleteness(step) {
  viewing = history.indexOf(step);
  page(5, "Completeness", "Review the final data tables, catalogue and process inventory.");
  const sourceName = step.before.name;
  const basename = sourceName.replace(/\.csv$/i, "");
  const finalTable = basename + "_tuples";
  const identifiers = history.filter(item => item.kind === "identify-column");
  const columnIds = new Map(identifiers.map(item => [item.column, item.id]));
  const memberships = history.filter(item => item.kind === "pushdown").flatMap(item =>
    item.rows.map(([object]) => [object, columnIds.get(item.column)]));
  const values = ["bie_ids", "values"];
  const data = [
    [finalTable, ["tuples"], step.tuples, "reference tuples", "tuple_arity_reduction", ["tuple"]],
    ["tuple_place_tuple_mapping", ["tuples", "objects", "places"], step.mapping, "", "tuple_arity_reduction", ["tuple", "value"]],
    ["column_objects", ["column_objects"], identifiers.map(item => [item.id]), "reference objects", "surfontologise_columns", ["column"]],
    ["column_objects_values", values, identifiers.map(item => [item.id, item.path]),
      "reference object-to-value mapping", "surfontologise_columns", ["column"]],
    ["element_object_set_column", ["objects", "columns"], memberships, "", "surfontologise_columns", ["value", "column"]]
  ];
  const usedNames = new Set(data.map(([name]) => name));
  const assignments = [];
  const domainsByColumn = new Map();
  const layout = source?.layout;
  const retired = [["table", layout?.mode === "kept" ? "source table" : "", sourceName, "retired",
    layout?.mode === "recomposed" ? "recompose" : layout?.mode === "kept" ? "load" : "surfontologise_column_cells",
    "tuple_arity_reduction", "The rows continue in " + finalTable + " and tuple_place_tuple_mapping."]];
  for (const item of history.filter(entry => !entry.kind)) {
    const name = step.before.columns[item.column];
    const unique = step.before.columns.indexOf(name) === step.before.columns.lastIndexOf(name);
    const domain = item.domain || (unique ? name : name + " [" + (item.column + 1) + "]");
    let mappingName = domain + "_values";
    while (usedNames.has(mappingName)) mappingName += "_values";
    usedNames.add(mappingName);
    assignments.push([sourceName, name, domain]);
    domainsByColumn.set(item.column, domain);
    if (!source?.trajectory || !data.some(entry => entry[0] === domain + "_values")) data.push([mappingName, values, [...item.mapping].map(([value, id]) => [id, value]),
      "reference object-to-value mapping", "surfontologise_column_cells", ["value"]]);
    retired.push(["table", "reference objects", domain, "retired", "surfontologise_column_cells",
      "column_pushdown", "The objects continue in element_object_set_column. The value mapping is retained."]);
  }
  const provenance = sourceProvenance(step, columnIds, domainsByColumn);
  if (provenance) {
    data.push(["object_source_provenance", ["tuples", "objects", "column_objects", "places", "domain_names",
      "source_dataset", "source_table", "source_kind", "source_row", "source_column", "source_column_number", "source_value"],
      provenance, "reference source provenance", layout.mode === "kept" ? "load" : "specify_domains", ["tuple", "value", "column"]]);
  }
  const retained = (name, kind, phase) => ["table", kind, name, "retained", phase, "completeness", ""];
  const metadata = [
    ["pipelines", "load"], ["datasets", "load"], ["tables", "tuple_arity_reduction"],
    ["columns", "surfontologise_columns"], ["domains", "surfontologise_column_cells"],
    ["element_column_set_domain", "surfontologise_column_cells"]
  ];
  const inventory = [["transformation", "", "completeness", "", "", "", "Shows the final data tables and catalogue."],
    ...(source?.trajectory ? trajectoryInventory(source.trajectory, sourceName) : layoutInventory(layout, sourceName)),
    ...metadata.map(([name, phase]) => retained(name, "", phase)),
    ...data.map(([name, , , kind, phase]) => retained(name, kind, phase)), ...retired];
  const catalogue = source?.trajectory ? trajectoryCatalogueGrids(trajectoryCatalogueSnapshot(source.trajectory, source.trajectory.tables,
    source.trajectory.steps, history, trajectoryPipelineName(), [...data.map(([name, columns]) => workbookTable(name, columns, [])), workbookTable("Places", ["Place", "Source column"], [])])) :
    catalogueTables([savedProject?.name || basename + "_pipeline", basename + "_dataset"], finalTable, data, assignments.map(row => row[2]), assignments);
  screen.append(el("h2", "Data tables"),
    ...data.map(([name, columns, rows, , , kinds]) => grid(name, columns, rows, {
      originals: new Map(kinds.map((kind, column) => [column, kind]))
    })),
    grid("Places", ["Place", "Source column"], step.places),
    el("h2", "Catalogue"),
    ...catalogue,
    el("p", "The column-to-domain table records the domains used before tuple arity reduction."),
    el("h2", "Process"), inventoryTable(inventory));
  if (layout && !provenance) screen.append(el("p", "Source provenance is unavailable for this saved pipeline because exact source selections could not be reconstructed."));
  addCompletenessGraph(screen, [...screen.querySelectorAll("table")].map(projectTable));
  addPatternAction(showSave);
  screen.scrollIntoView({block: "start"});
}

function addPatternAction(action) {
  const toolbar = el("div", undefined, "pattern-toolbar");
  toolbar.append(button("Save pattern", action));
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
    if (!reviewingProject) captureProject();
    const project = savedProject || draftProject;
    downloadTrajectoryWorkbook(project, tables, reviewingProject ? project.checkpoint?.source?.trajectory : source?.trajectory,
      reviewingProject ? project.checkpoint?.history : history);
  }));
}

function showSave(configuration) {
  const trajectory = configuration?.operation === trajectoryWorkflow || Boolean(source?.trajectory && !configuration);
  const shared = configuration?.operation === sharedWorkflow;
  const settings = configuration || (trajectory ? trajectoryPatternConfig(source.trajectory) : {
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
    : source?.name === "salary.csv" ? "University B transformation" : "Table transformation");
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
    el("p", "Repository · " + (patterns.length || "Empty")), error, actions);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const pattern = {...settings, name: name.value.trim(), applies: applies.value.trim(), check: check.value.trim()};
    if (!pattern.name || !pattern.applies || !pattern.check) {
      error.textContent = "Complete all three fields.";
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify([...patterns, pattern]));
    } catch {
      error.textContent = "This browser could not save the pattern. Your entries are still here.";
      return;
    }
    patterns.push(pattern);
    count.textContent = patterns.length;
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
  count.textContent = patterns.length;
  list.replaceChildren();
  if (storageError) list.append(el("p", storageError));
  const apply = applySharedPattern;
  const matchingPatterns = patterns.filter(pattern => apply?.trajectory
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
        activePattern = pattern;
        selection = null;
        library.close();
        if (table && (pattern.operation !== fullWorkflow || history.length === 0)) showSelect();
        else {
          source = null;
          showLoad();
          screen.insertBefore(el("p", "Load a CSV to use " + pattern.name + ".", "hint"), screen.children[2]);
        }
      }, "primary"), error);
    list.append(item);
  }
  library.showModal();
}

count.textContent = patterns.length;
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

function showSharedDomainWorkbench(tables, restored) {
  let domains = restored?.domains || [];
  let selected = new Set(restored?.selected);
  const results = (restored?.results || []).map(result => ({
    ...result, domain: domains[result.domainIndex], values: new Map(result.values)
  }));
  const labelsById = new Map(restored?.labels);
  const stages = new Map([
    [0, "Load tables"], [1, "Build catalogue"], [2, "Specify domains"],
    [4, "Push down table names"], [5, "Union"], [6, "Surfontologise dept"],
    [7, "Column pushdown"], [8, "Surfontologise columns"],
    [9, "Tuple arity reduction"], [10, "Completeness"]
  ]);
  const sharedHistory = [];
  const progress = document.querySelector("#progress");
  let currentStage = 0;
  let domainsFinished = restored?.domainsFinished || false;
  let pushdownPhases = restored?.pushdownPhases || [];
  let columnIdentificationPhases = restored?.columnIdentificationPhases || [];
  let nextPhase;

  function saveSharedStep(route, ...args) {
    checkpointProject({mode: "shared", route, args, tables, domains, selected: [...selected],
      domainsFinished, pushdownPhases, columnIdentificationPhases, labels: [...labelsById],
      results: results.map(({domain, before, after, values}) =>
        ({domainIndex: domains.indexOf(domain), before, after, values: [...values]}))});
  }

  function rememberStage() {
    const snapshot = screen.cloneNode(true);
    snapshot.querySelectorAll("table button:not(.table-display-toggle)")
      .forEach(node => node.replaceWith(document.createTextNode(node.textContent)));
    snapshot.querySelectorAll(".shared-navigation, form, input, button:not(.table-display-toggle)")
      .forEach(node => node.remove());
    if (snapshot.querySelector("table")) {
      const title = snapshot.querySelector("h1").textContent;
      const phase = snapshot.querySelector(".after") ? " · Result" : "";
      sharedHistory.push({stage: currentStage, title: title + phase, snapshot});
    }
  }

  function showSharedHistory(initialStage) {
    const liveScreen = [...screen.childNodes];
    const liveProgress = [...progress.childNodes];
    const restore = () => {
      screen.replaceChildren(...liveScreen);
      progress.replaceChildren(...liveProgress);
      renderSharedPhases(currentStage);
    };
    const navigation = el("div", undefined, "actions shared-review");
    navigation.append(button("Return to current step", restore));
    function reviewStage(stage) {
      const entries = sharedHistory.filter(entry => entry.stage === stage);
      while (navigation.children.length > 1) navigation.lastChild.remove();
      for (const entry of entries) navigation.append(button(entry.title, () => showEntry(entry)));
      const entry = entries.findLast(item => item.snapshot.querySelector(".after")) || entries.at(-1);
      if (entry) showEntry(entry);
    }
    function showEntry(entry) {
        const content = entry.snapshot.cloneNode(true);
        content.querySelectorAll(".table-display-toggle").forEach(control => {
          const tableNode = control.closest("table");
          control.addEventListener("click", () =>
            setTableDisplay(tableNode, !tableNode.classList.contains("show-originals")));
        });
        screen.replaceChildren(navigation, ...content.childNodes);
        const destinations = new Map(sharedHistory.map(item => [item.stage, () => reviewStage(item.stage)]));
        destinations.set(currentStage, restore);
        renderSharedPhaseList(entry.stage, destinations);
    }
    reviewStage(initialStage);
  }

  function renderSharedPhases(stage) {
    const destinations = new Map(sharedHistory.map(entry => [entry.stage, () => showSharedHistory(entry.stage)]));
    if (domainsFinished) {
      domains.forEach((domain, index) => {
        if (!results.some(item => item.domain === domain)) destinations.set(domain, () => runDomain(domain, index));
      });
    }
    if (nextPhase) destinations.set(nextPhase.stage, nextPhase.action);
    renderSharedPhaseList(stage, destinations);
  }

  function continueTo(stage, label, action) {
    nextPhase = {stage, action};
    screen.append(button(label, action, "primary"));
    renderSharedPhases(currentStage);
  }

  function renderSharedPhaseList(stage, destinations) {
    const phases = [...stages].flatMap(entry => {
      if (entry[0] === 7 && pushdownPhases.length) return pushdownPhases;
      if (entry[0] === 8 && columnIdentificationPhases.length) return columnIdentificationPhases;
      return [entry];
    });
    phases.splice(3, 0, ...domains.map(domain => [domain, "Surfontologise " + domain.name]));
    const links = new Map();
    phases.forEach(([key], index) => {
      if (destinations.has(key)) links.set(index, destinations.get(key));
    });
    renderPhases(phases.map(([, title]) => title), phases.findIndex(([key]) => key === stage), links);
  }

  function sharedPage(stage, title, description) {
    if (currentStage !== undefined) rememberStage();
    currentStage = stage;
    nextPhase = null;
    page(stage, title, description, true);
    renderSharedPhases(stage);
    if (stage !== 10) {
      const back = el("div", undefined, "actions shared-navigation");
      back.append(button("Choose new CSV files", showLoad));
      screen.append(back);
    }
  }

  function key(tableIndex, column) {
    return tableIndex + ":" + column;
  }

  function assigned(tableIndex, column) {
    return domains.some(domain => domain.members.some(member =>
      member.tableIndex === tableIndex && member.column === column));
  }

  function specifyPage() {
    sharedPage(2, "Specify shared domains",
      "Select column headings in at least two tables, then name the shared domain.");
    saveSharedStep("domains");
    const panels = el("div", undefined, "grid");
    const form = el("form");
    const nameLabel = el("label", "Domain name", "field");
    const name = el("input");
    name.type = "text";
    name.required = true;
    nameLabel.append(name);
    const matchingLabel = el("label", "Matching rule", "field");
    const matching = el("select");
    for (const [value, title] of [["text", "Exact text"], ["integer", "Integer equality"]]) {
      const option = el("option", title);
      option.value = value;
      matching.append(option);
    }
    matchingLabel.append(matching);
    const create = el("button", "Create shared domain", "primary");
    create.type = "submit";
    const message = el("p");
    message.setAttribute("role", "alert");

    const members = () => tables.flatMap((item, tableIndex) => item.columns.flatMap((_, column) =>
      selected.has(key(tableIndex, column)) ? [{tableIndex, column}] : []));
    const spansTables = items => new Set(items.map(item => item.tableIndex)).size >= 2;
    create.disabled = !spansTables(members());

    tables.forEach((item, tableIndex) => {
      const pane = el("section", undefined, "pane");
      const rendered = grid(item.name, item.columns, item.rows);
      rendered.querySelectorAll("thead th").forEach((header, column) => {
        const memberKey = key(tableIndex, column);
        const control = button(item.columns[column], () => {
          if (selected.has(memberKey)) selected.delete(memberKey);
          else selected.add(memberKey);
          control.setAttribute("aria-pressed", String(selected.has(memberKey)));
          control.classList.toggle("selected", selected.has(memberKey));
          create.disabled = !spansTables(members());
          saveSharedStep("domains");
          captureProject();
        });
        control.setAttribute("aria-label", "Select " + item.name + "." + item.columns[column]);
        control.setAttribute("aria-pressed", String(selected.has(memberKey)));
        control.disabled = domainsFinished || assigned(tableIndex, column);
        header.replaceChildren(control);
      });
      pane.append(rendered);
      panels.append(pane);
    });

    form.addEventListener("submit", event => {
      event.preventDefault();
      const domainName = name.value.trim();
      const domainMembers = members();
      if (!domainName || domains.some(domain => domain.name === domainName)) {
        message.textContent = "Enter a new domain name.";
        return;
      }
      if (!spansTables(domainMembers)) return;
      if (matching.value === "integer" && domainMembers.some(({tableIndex, column}) =>
        tables[tableIndex].rows.some(row => !/^[+-]?\d+$/.test(row[column].trim())))) {
        message.textContent = "Integer equality requires an integer in every selected cell.";
        return;
      }
      domains.push({name: domainName, members: domainMembers, matching: matching.value});
      selected = new Set();
      specifyPage();
    });
    form.append(nameLabel, matchingLabel, create, message);
    const list = el("section");
    if (domains.length) list.append(el("h2", "Shared domains"));
    domains.forEach(domain => {
      const item = el("article");
      item.append(el("h3", domain.name), el("p", domain.members.map(({tableIndex, column}) =>
        tables[tableIndex].name + "." + tables[tableIndex].columns[column]).join(", ")));
      list.append(item);
    });
    screen.append(panels);
    if (!domainsFinished) screen.append(form);
    screen.append(list);
    if (!domainsFinished && domains.length) {
      screen.append(button("Finish creating domains", () => {
        domainsFinished = true;
        selected.clear();
        specifyPage();
      }, "primary"));
    }
    if (domainsFinished) {
      screen.append(button("Add another domain", () => {
        domainsFinished = false;
        specifyPage();
      }));
      continueAfterDomains();
    }
  }

  function continueAfterDomains() {
    const index = domains.findIndex(domain => !results.some(entry => entry.domain === domain));
    if (index >= 0) {
      const domain = domains[index];
      continueTo(domain, "Continue to surfontologise " + domain.name, () => runDomain(domain, index));
    } else if (canContinue()) {
      continueTo(4, "Continue to push down table names", pushNamesPage);
    } else {
      screen.append(el("p", "Add shared domains for the remaining columns before pushing down table names."));
    }
  }

  function runDomain(domain, index) {
    const existing = results.find(result => result.domain === domain);
    if (existing) {
      resultPage(existing);
      return;
    }
    const before = tables;
    const ids = new Map();
    const values = new Map();
    const normalize = domain.matching === "integer" ? value => BigInt(value.trim()).toString() : value => value;
    const after = before.map((item, tableIndex) => {
      const columns = new Set(domain.members.filter(member => member.tableIndex === tableIndex)
        .map(member => member.column));
      if (!columns.size) return item;
      const rows = item.rows.map(row => row.map((value, column) => {
        if (!columns.has(column)) return value;
        const canonical = normalize(value);
        if (!ids.has(canonical)) {
          const id = "D" + (index + 1) + "-" + String(ids.size + 1).padStart(2, "0");
          ids.set(canonical, id);
          values.set(id, canonical);
          labelsById.set(id, canonical);
        }
        return ids.get(canonical);
      }));
      return {...item, rows};
    });
    const result = {domain, before, after, values};
    results.push(result);
    tables = after;
    resultPage(result);
  }

  function resultPage({domain, before, after, values}) {
    sharedPage(domain, "Surfontologise " + domain.name,
      "Equal values in the shared domain receive one identifier across the selected columns.");
    saveSharedStep("domain-result", domains.indexOf(domain));
    before.forEach((item, tableIndex) => {
      if (item === after[tableIndex]) return;
      const layout = el("div", undefined, "grid");
      const left = el("section", undefined, "pane");
      const right = el("section", undefined, "pane after");
      left.append(el("h2", "Before · " + item.name), grid(item.name, item.columns, item.rows));
      const columns = new Map(domain.members.filter(member => member.tableIndex === tableIndex)
        .map(member => [member.column, "value"]));
      right.append(el("h2", "After · " + item.name), grid(item.name, item.columns, after[tableIndex].rows,
        {originals: columns, resolveOriginal: (id, row, column) => item.rows[row][column]}));
      layout.append(left, right);
      screen.append(layout);
    });
    screen.append(grid(domain.name + " · Shared value mapping", ["bie_ids", "values"], [...values], {
      originals: new Map([[0, "value"]]), resolveOriginal: id => values.get(id)
    }), button("Back to shared domains", specifyPage));
    continueAfterDomains();
  }

  function cataloguePage() {
    sharedPage(1, "Build catalogue", "Record the loaded tables and their columns.");
    saveSharedStep("catalogue");
    screen.append(grid("Tables", ["table_names"], tables.map(item => [item.name])),
      grid("Columns", ["table_names", "column_names"],
        tables.flatMap(item => item.columns.map(column => [item.name, column]))));
    applySharedPattern = pattern => {
      const applied = pattern.domains.map(domain => ({
        name: domain.name, matching: domain.matching,
        members: domain.members.map(member => {
          const tableIndex = tables.findIndex(item => item.name === member.table);
          return {tableIndex, column: tables[tableIndex]?.columns.indexOf(member.column) ?? -1};
        })
      }));
      if (applied.some(domain => domain.members.some(member => member.column < 0))) {
        return "This pattern requires the same table and column names as the saved pipeline.";
      }
      if (applied.some(domain => domain.matching === "integer" && domain.members.some(({tableIndex, column}) =>
        tables[tableIndex].rows.some(row => !/^[+-]?\d+$/.test(row[column].trim()))))) {
        return "A column in an integer-matched domain contains a value that isn’t an integer.";
      }
      domains = applied;
      domainsFinished = true;
      specifyPage();
    };
    document.querySelector("#open-library").hidden = false;
    continueTo(2, "Specify domains", specifyPage);
  }

  function canContinue() {
    return results.length > 0 && tables.every((item, tableIndex) =>
      item.columns.every((_, column) => results.some(({domain}) => domain.members.some(member =>
        member.tableIndex === tableIndex && member.column === column))));
  }

  function compare(before, after) {
    const layout = el("div", undefined, "grid");
    for (const [title, controls] of [["Before", before], ["After", after]]) {
      const pane = el("section", undefined, title === "After" ? "pane after" : "pane");
      pane.append(el("h2", title), ...controls);
      layout.append(pane);
    }
    screen.append(layout);
  }

  function tableView(item, identified = item.columns.keys()) {
    return grid(item.name, item.columns, item.rows, {
      originals: new Map([...identified].map(column => [column, "value"])),
      resolveOriginal: id => labelsById.get(id)
    });
  }

  function relationView(name, columns, rows, readableColumns = columns.keys()) {
    return grid(name, columns, rows, {
      originals: new Map([...readableColumns].map(column => [column, "value"])),
      resolveOriginal: id => labelsById.get(id)
    });
  }

  function pushNamesPage() {
    sharedPage(4, "Push down table names", "Add a dept column containing each row’s source table name.");
    saveSharedStep("push-names");
    if (tables.some(item => item.columns.includes("dept"))) {
      screen.append(el("p", "The source tables already contain a dept column. This step needs that column name for the table names."));
      return;
    }
    const expanded = tables.map(item => ({...item, columns: [...item.columns, "dept"],
      rows: item.rows.map(row => [...row, item.name])}));
    compare(tables.map(item => tableView(item)), expanded.map(item => tableView(item, item.columns.slice(0, -1).keys())));
    screen.append(button("Back to shared domains", specifyPage));
    continueTo(5, "Continue to union", () => unionPage(expanded));
  }

  function unionPage(expanded, completed = false) {
    sharedPage(5, "Union", "Review which source columns correspond before combining rows into sal_info.");
    saveSharedStep("union", expanded, completed);
    const first = expanded[0];
    const domainOf = (tableIndex, column) => results.find(({domain}) => domain.members.some(member =>
      member.tableIndex === tableIndex && member.column === column))?.domain;
    const permutations = expanded.map(item => first.columns.map(name => item.columns.indexOf(name)));
    const compatible = new Set(first.columns).size === first.columns.length &&
      expanded.every((item, tableIndex) => item.columns.length === first.columns.length &&
        permutations[tableIndex].every((column, target) => column >= 0 &&
          (first.columns[target] === "dept" || domainOf(tableIndex, column) === domainOf(0, target))));
    if (!compatible) {
      screen.append(el("p", "This Union requires unique, matching column names and a shared domain for each matching source column."),
        button("Back to shared domains", specifyPage));
      return;
    }
    const correspondence = first.columns.map((name, target) => [name, ...expanded.map((item, index) =>
      item.name + "." + item.columns[permutations[index][target]])]);
    screen.append(grid("Column correspondence", ["sal_info", ...expanded.map(item => item.name)], correspondence));
    const combined = {name: "sal_info", columns: first.columns,
      rows: expanded.flatMap((item, index) => item.rows.map(row => permutations[index].map(column => row[column])))};
    const run = () => {
      sharedPage(5, "Union result", "The department values preserve which source table supplied each row.");
      saveSharedStep("union", expanded, true);
      compare(expanded.map(item => tableView(item, item.columns.slice(0, -1).keys())),
        [tableView(combined, combined.columns.slice(0, -1).keys())]);
      continueTo(6, "Surfontologise dept", () => identifyDepartments(combined));
    };
    if (completed) run();
    else screen.append(button("Confirm correspondence and run union", run, "primary"));
  }

  function identifyDepartments(before) {
    const column = before.columns.indexOf("dept");
    const ids = new Map();
    const after = {...before, rows: before.rows.map(row => {
      const name = row[column];
      if (!ids.has(name)) {
        const id = "DEPT-" + (ids.size + 1);
        ids.set(name, id);
        labelsById.set(id, name);
      }
      return row.map((value, index) => index === column ? ids.get(name) : value);
    })};
    const departments = [...ids].map(([name, id]) => [id, name]);
    sharedPage(6, "Surfontologise dept", "Give each department value an object identifier in sal_info.");
    compare([tableView(before, before.columns.slice(0, -1).keys())], [tableView(after),
      relationView("departments_values", ["bie_ids", "values"], departments, [0])]);
    const order = after.columns.map((_, index) => index);
    const preferred = ["category", "dept", "sal_floor"];
    const rank = column => {
      const position = preferred.indexOf(after.columns[column]);
      return position < 0 ? preferred.length : position;
    };
    order.sort((a, b) => rank(a) - rank(b));
    pushdownPhases = order.map(column => [pushdownStage(column), "Push down " + after.columns[column]]);
    saveSharedStep("departments", before);
    continueTo(pushdownStage(order[0]), "Continue to push down " + after.columns[order[0]], () =>
      pushColumnPage(after, departments, order, [], []));
  }

  function pushdownStage(column) {
    return "pushdown:" + column;
  }

  function pushColumnPage(item, departments, remaining, objects, links, completed = false) {
    const [column, ...next] = remaining;
    const name = item.columns[column];
    const values = [...new Set(item.rows.map(row => row[column]))];
    sharedPage(pushdownStage(column), "Push down " + name, "Move the column name into the data alongside its reference values.");
    saveSharedStep("push-column", item, departments, remaining, objects, links, completed);
    screen.append(relationView(name + " · Reference objects", ["bie_ids"], values.map(value => [value])));
    const run = () => {
      const newObjects = [...objects, [column, name]];
      const newLinks = [...links, ...values.map(value => [value, name])];
      sharedPage(pushdownStage(column), "Push down " + name, "The output records the column name alongside each reference object.");
      compare([relationView(name + " · Reference objects", ["bie_ids"], values.map(value => [value])),
        relationView("element_object_set_column", ["objects", "columns"], links, [0])],
      [relationView("element_object_set_column", ["objects", "columns"], newLinks, [0])]);
      if (next.length) {
        continueTo(pushdownStage(next[0]), "Continue to push down " + item.columns[next[0]],
          () => pushColumnPage(item, departments, next, newObjects, newLinks));
      } else {
        columnIdentificationPhases = newObjects.map(([index, name]) =>
          [columnIdentificationStage(index), "Surfontologise " + name]);
        const [firstColumn, firstName] = newObjects[0];
        continueTo(columnIdentificationStage(firstColumn), "Continue to surfontologise " + firstName,
          () => identifyPushedColumn(item, departments, newObjects, newLinks, []));
      }
      saveSharedStep("push-column", item, departments, remaining, objects, links, true);
    };
    if (completed) run();
    else screen.append(button("Run pushdown", run, "primary"));
  }

  function columnIdentificationStage(column) {
    return "column-identification:" + column;
  }

  function identifyPushedColumn(item, departments, remaining, links, objects) {
    const [[column, name], ...next] = remaining;
    const id = "COL-" + (column + 1);
    labelsById.set(id, name);
    const updatedObjects = [...objects, [id, name]];
    const columns = ["objects", "columns"];
    const membershipView = identifiedColumns => {
      const ids = new Map(identifiedColumns.map(([identifier, original]) => [original, identifier]));
      const rows = links.map(([object, original]) => [object, ids.get(original) ?? original]);
      return grid("element_object_set_column", columns, rows, {
        originals: new Map([[0, "value"], [1, "column"]]),
        resolveOriginal: (value, row, field) => field === 0 ? labelsById.get(value)
          : ids.has(links[row][1]) ? links[row][1] : undefined
      });
    };
    sharedPage(columnIdentificationStage(column), "Surfontologise " + name,
      "Replace the pushed-down name " + name + " with its column object identifier.");
    saveSharedStep("identify-column", item, departments, remaining, links, objects);
    compare([membershipView(objects)],
      [membershipView(updatedObjects),
        relationView("column_objects_values", ["bie_ids", "values"], updatedObjects, [0])]);
    if (next.length) {
      const [[nextColumn, nextName]] = next;
      continueTo(columnIdentificationStage(nextColumn), "Continue to surfontologise " + nextName,
        () => identifyPushedColumn(item, departments, next, links, updatedObjects));
    } else {
      const ids = new Map(updatedObjects.map(([identifier, original]) => [original, identifier]));
      const identified = links.map(([object, original]) => [object, ids.get(original)]);
      continueTo(9, "Continue to tuple arity reduction", () =>
        tuplePage(item, departments, updatedObjects, identified));
    }
  }

  function completenessCatalogue(item, dataTables) {
    const pipeline = savedProject?.name || item.name + "_pipeline";
    const dataset = tables.map(sourceTable => sourceTable.name).join("_") + "_dataset";
    const domainNames = [...domains.map(domain => domain.name), "departments"];
    const unionDomains = item.columns.flatMap(column => {
      const domain = domains.find(entry => entry.members.some(member =>
        tables[member.tableIndex].columns[member.column] === column));
      const name = column === "dept" ? "departments" : domain?.name;
      return name ? [[item.name, column, name]] : [];
    });
    return catalogueTables([pipeline, dataset], "sal_info_tuples", dataTables, domainNames, unionDomains);
  }

  function completenessInventory(item, dataTables) {
    const rows = [["transformation", "", "completeness", "", "", "",
      "Shows the final data tables, catalogue and inventory."]];
    const retained = (name, kind, from, note = "") =>
      ["table", kind, name, "retained", from, "completeness", note];
    const retired = (name, kind, from, last, note) =>
      ["table", kind, name, "retired", from, last, note];
    const metadata = [
      ["pipelines", "build_catalogue"],
      ["datasets", "build_catalogue"],
      ["tables", "tuple_arity_reduction"],
      ["columns", "surfontologise_columns"],
      ["domains", "push_down_table_names"],
      ["element_column_set_domain", "union", "Shows domain membership recorded for sal_info at Union."]
    ];
    rows.push(...metadata.map(([name, from, note]) => retained(name, "", from, note)));
    rows.push(...dataTables.map(([name, , kind, from]) => retained(name, kind, from)));
    rows.push(...tables.map(sourceTable => retired(sourceTable.name, "", "push_down_table_names",
      "union", "The rows continue in " + item.name + ".")));
    rows.push(retired(item.name, "", "surfontologise_departments", "tuple_arity_reduction",
      "The rows continue in sal_info_tuples and tuple_place_tuple_mapping."));
    for (const domain of [...domains.map(entry => entry.name), "departments"]) {
      rows.push(retired(domain, "reference objects", "surfontologise_" + domain,
        "column_pushdown", "The objects continue in element_object_set_column. The value mapping is retained."));
    }
    return inventoryTable(rows);
  }

  function tuplePage(item, departments, objects, links, completed = false, completeness = false) {
    sharedPage(9, "Tuple arity reduction", "Give each sal_info row a tuple identifier and record the object at each place.");
    saveSharedStep("tuple", item, departments, objects, links, completed, completeness);
    screen.append(tableView(item));
    const run = () => {
      const tuples = item.rows.map((_, index) => ["TUP-" + (index + 1)]);
      const places = item.columns.map((name, column) => ["place" + (column + 1), name]);
      const mapping = item.rows.flatMap((row, index) => {
        const tuple = tuples[index][0];
        labelsById.set(tuple, row.map(id => labelsById.get(id)).join(" | "));
        return row.map((id, column) => [tuple, id, places[column][0]]);
      });
      const output = () => [
        relationView("sal_info_tuples", ["tuples"], tuples),
        relationView("tuple_place_tuple_mapping", ["tuples", "objects", "places"], mapping, [0, 1]),
        grid("Places", ["Place", "Source column"], places)
      ];
      sharedPage(9, "Tuple arity reduction result",
        tuples.length + " tuples and " + mapping.length + " tuple-place mappings.");
      compare([tableView(item)], output());
      saveSharedStep("tuple", item, departments, objects, links, true, false);
      const showCompleteness = () => {
        sharedPage(10, "Completeness", "The final tuples, membership links, and value mappings preserve the salary records.");
        const valueHeaders = ["bie_ids", "values"];
        const dataTables = [
          ["sal_info_tuples", ["tuples"], "reference tuples", "tuple_arity_reduction"],
          ["tuple_place_tuple_mapping", ["tuples", "objects", "places"], "", "tuple_arity_reduction"],
          ["column_objects", ["column_objects"], "reference objects", "surfontologise_columns"],
          ["column_objects_values", valueHeaders, "reference object-to-value mapping", "surfontologise_columns"],
          ["element_object_set_column", ["objects", "columns"], "", "surfontologise_columns"],
          ["departments_values", valueHeaders, "reference object-to-value mapping", "surfontologise_departments"],
          ...results.map(({domain}) =>
            [domain.name + "_values", valueHeaders, "reference object-to-value mapping", "surfontologise_" + domain.name])
        ];
        screen.append(el("h2", "Data tables"), ...output(),
          relationView("column_objects", ["column_objects"], objects.map(([id]) => [id])),
          relationView("element_object_set_column", ["objects", "columns"], links),
          relationView("column_objects_values", valueHeaders, objects, [0]),
          relationView("departments_values", valueHeaders, departments, [0]),
          ...results.map(result => relationView(result.domain.name + "_values", valueHeaders,
            [...result.values], [0])),
          el("h2", "Catalogue"), ...completenessCatalogue(item, dataTables),
          el("p", "The column-to-domain table records the membership established at Union, before tuple arity reduction."),
          el("h2", "Process"), completenessInventory(item, dataTables));
        addCompletenessGraph(screen, [...screen.querySelectorAll("table")].map(projectTable));
        addPatternAction(() => showSave({
          operation: sharedWorkflow,
          phases: ["Specify domains", ...domains.map(domain => "Surfontologise " + domain.name),
            "Push down table names", "Union", "Surfontologise dept", "Column pushdown",
            "Surfontologise columns", "Tuple arity reduction", "Completeness"],
          domains: domains.map(domain => ({
            name: domain.name, matching: domain.matching,
            members: domain.members.map(({tableIndex, column}) =>
              ({table: tables[tableIndex].name, column: tables[tableIndex].columns[column]}))
          }))
        }));
        saveSharedStep("tuple", item, departments, objects, links, true, true);
        screen.scrollIntoView({block: "start"});
      };
      if (completeness) showCompleteness();
      else continueTo(10, "View completeness", showCompleteness);
    };
    if (completed) run();
    else screen.append(button("Run tuple arity reduction", run, "primary"));
  }

  const routes = {
    catalogue: cataloguePage, domains: specifyPage,
    "domain-result": index => resultPage(results.find(result => result.domain === domains[index])),
    "push-names": pushNamesPage, union: unionPage, departments: identifyDepartments,
    "push-column": pushColumnPage, "identify-column": identifyPushedColumn, tuple: tuplePage
  };
  if (restored) {
    currentStage = undefined;
    routes[restored.route](...restored.args);
  } else cataloguePage();
}

const projectPrefix = "unification-studio-domain-layout-project:";
const projectStatus = document.querySelector("#project-status");
const exportProjectButton = document.querySelector("#export-project");
const openProjectButton = document.querySelector("#open-project");
let savedProject;
let draftProject = {sources: [], phases: []};
let reviewingProject = false;
let checkpointChanged = false;

function checkpointProject(state) {
  if (reviewingProject) return;
  (savedProject || draftProject).checkpoint = state;
  checkpointChanged = true;
}

function safeProjectFilename(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 100) + ".unification.json";
}

function nameDraft(title) {
  const id = globalThis.crypto?.randomUUID?.() || String(Date.now());
  savedProject = {...draftProject, format: "unification-studio", version: 1, id, name: title};
  reviewingProject = false;
  openProjectButton.hidden = true;
  exportProjectButton.hidden = false;
  checkpointChanged = true;
}

function projectSetup(checkpoint, afterSave) {
  const form = el("form", undefined, "project-setup");
  if (savedProject && !reviewingProject) {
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

function completenessGraph(tables) {
  const container = el("div", undefined, "tuple-graph actions");
  container.dataset.projectGraph = JSON.stringify({kind: "completeness", tables});
  const dialog = el("dialog", undefined, "completeness-dialog");
  dialog.setAttribute("aria-label", "Completeness graph");
  const heading = el("div", undefined, "graph-dialog-heading");
  heading.append(el("h2", "Completeness graph"), button("Close graph", () => dialog.close()));
  const picker = el("select");
  const all = el("option", "All tables");
  all.value = "";
  picker.append(all);
  for (const table of tables) {
    const option = el("option", table.heading);
    option.value = table.heading;
    picker.append(option);
  }
  const label = el("label", "Graph table ");
  label.append(picker);
  const summary = el("p");
  summary.setAttribute("role", "status");
  const selectionStatus = el("p");
  selectionStatus.setAttribute("role", "status");
  const host = el("div", undefined, "table-scroll graph-scroll completeness-graph");
  const clear = button("Clear highlight", () => selectGraphNode());
  const focus = button("Show only connections", () => {
    focused = !focused;
    if (!focused) picker.value = "";
    draw();
  });
  const controls = el("div", undefined, "actions graph-dialog-controls");
  const zoomReadout = el("span", "100%");
  zoomReadout.setAttribute("aria-live", "polite");
  const zoomOut = button("Zoom out", () => setZoom(zoom / 1.25));
  const zoomIn = button("Zoom in", () => setZoom(zoom * 1.25));
  const reset = button("Reset view", () => {
    setZoom(1);
    host.scrollTo(0, 0);
  });
  controls.append(label, focus, clear, zoomOut, zoomReadout, zoomIn, reset);
  dialog.append(heading, controls, summary,
    el("p", "Drag to pan. Select a table to highlight its rows and field values. Select a value or object to highlight the rows and tables containing it."), selectionStatus, host);
  container.append(button("Open completeness graph", () => {
    dialog.showModal();
    if (!host.firstChild) draw();
  }, "primary"), dialog);
  let currentGraph;
  let selectedNode;
  let focused = false;
  let zoom = 1;
  let drag;
  let suppressClick = false;

  function setZoom(value) {
    const next = Math.min(3, Math.max(0.45, value));
    const centerX = host.scrollLeft + host.clientWidth / 2;
    const centerY = host.scrollTop + host.clientHeight / 2;
    const ratio = next / zoom;
    zoom = next;
    if (currentGraph) {
      currentGraph.svg.style.width = Math.round(Math.max(host.clientWidth, 900) * zoom) + "px";
      host.scrollLeft = centerX * ratio - host.clientWidth / 2;
      host.scrollTop = centerY * ratio - host.clientHeight / 2;
    }
    zoomReadout.textContent = Math.round(zoom * 100) + "%";
    zoomOut.disabled = zoom <= 0.45;
    zoomIn.disabled = zoom >= 3;
  }

  host.addEventListener("pointerdown", event => {
    suppressClick = false;
    if (event.button !== 0 || drag || !event.target.closest("svg")) return;
    drag = {id: event.pointerId, x: event.clientX, y: event.clientY,
      left: host.scrollLeft, top: host.scrollTop, moved: false};
  });
  host.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      host.setPointerCapture(event.pointerId);
      host.classList.add("graph-dragging");
      suppressClick = true;
    }
    host.scrollLeft = drag.left - dx;
    host.scrollTop = drag.top - dy;
    event.preventDefault();
  });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    host.classList.remove("graph-dragging");
  }
  host.addEventListener("pointerup", endDrag);
  host.addEventListener("pointercancel", endDrag);
  host.addEventListener("lostpointercapture", endDrag);
  host.addEventListener("pointerleave", event => {
    if (!drag?.moved) endDrag(event);
  });
  host.addEventListener("click", event => {
    if (!suppressClick) return;
    event.stopPropagation();
    suppressClick = false;
  }, true);

  function connectedEdges(edges, id) {
    if (id === undefined) return [];
    const rows = new Set();
    const type = JSON.parse(id)[0];
    if (type === "table") {
      for (const edge of edges) {
        if (edge.from === id && edge.role === "row") rows.add(edge.to);
      }
    }
    const containingRows = new Set();
    if (type !== "row") {
      for (const edge of edges) {
        if (edge.to !== id) continue;
        const [kind, heading] = JSON.parse(edge.from);
        if (kind === "row") {
          containingRows.add(edge.from);
          if (heading === "object_source_provenance") rows.add(edge.from);
        }
      }
    }
    return edges.filter(edge => edge.from === id || edge.to === id || rows.has(edge.from) ||
      (edge.role === "row" && containingRows.has(edge.to)));
  }

  function highlightNode(id) {
    if (!currentGraph) return;
    selectedNode = id;
    const connected = new Set(id === undefined ? [] : [id]);
    const highlighted = new Set(connectedEdges(currentGraph.edges, id));
    for (const edge of currentGraph.edges) {
      const incident = highlighted.has(edge);
      if (incident) {
        connected.add(edge.from);
        connected.add(edge.to);
      }
      edge.element.classList.toggle("graph-highlight", incident);
    }
    for (const [key, node] of currentGraph.nodes) {
      node.rect.classList.toggle("graph-selected", key === id);
      node.rect.classList.toggle("graph-connected", key !== id && connected.has(key));
      node.text.classList.toggle("graph-text-highlight", connected.has(key));
      node.rect.setAttribute("aria-pressed", String(key === id));
    }
    currentGraph.svg.classList.toggle("graph-has-highlight", id !== undefined);
    clear.disabled = id === undefined;
    focus.disabled = id === undefined;
    focus.textContent = focused ? "Show full graph" : "Show only connections";
    selectionStatus.textContent = id === undefined ? "" : currentGraph.nodes.get(id).label + " · " +
      highlighted.size + " links · " + (connected.size - 1) + " connected nodes";
  }

  function selectGraphNode(id) {
    selectedNode = id;
    if (focused) {
      if (id === undefined) focused = false;
      draw();
    } else highlightNode(id);
  }

  const readableIds = new Map();
  for (const table of tables) {
    for (const [row, column, readable] of table.originals) {
      readableIds.set(table.rows[row][column], readable);
    }
  }
  const places = new Map(tables.find(table => table.heading === "Places")?.rows || []);
  const outputColumns = new Set(places.values());

  function fieldNode(table, column, value, row) {
    const field = table.headings[column];
    let type = table.heading + "." + field;
    let key = value;
    let label = value;
    if (["tuples", "objects", "bie_ids", "column_objects"].includes(field) ||
        (table.heading === "element_object_set_column" && field === "columns")) {
      type = "identifier";
      if (readableIds.has(value)) label = readableIds.get(value) + " · " + value;
    } else if (field === "places" || field === "Place") {
      type = "place";
      if (places.has(value)) label = places.get(value) + " · " + value;
    } else if (field === "pipeline_names") {
      type = "pipeline";
    } else if (field === "dataset_names") {
      type = "dataset";
    } else if (table.heading === "object_source_provenance" && field.startsWith("source_")) {
      const sourceField = name => row[table.headings.indexOf(name)];
      const dataset = sourceField("source_dataset");
      const sourceTable = sourceField("source_table");
      const sourcePrefix = [dataset, sourceTable].filter(Boolean).join(" / ");
      if (field === "source_dataset") {
        type = "dataset";
        label = value ? "Dataset: " + value : "Unnamed dataset";
      } else if (field === "source_table") {
        type = "original-table";
        key = JSON.stringify([dataset, value]);
        label = "Source table: " + sourcePrefix;
      } else if (field === "source_kind") {
        label = "Source: " + value;
      } else if (field === "source_row" || field === "source_column" || field === "source_column_number") {
        key = JSON.stringify([dataset, sourceTable, value]);
        label = value ? sourcePrefix + " · " + field.slice(7).replaceAll("_", " ") + " " + value : "Not applicable";
      } else if (field === "source_value") {
        key = JSON.stringify([sourceField("domain_names"), value]);
        label = "Original value: " + value;
      }
    } else if (field === "domain_names") {
      type = "domain";
    } else if (field === "table_names" || (field === "carrier_names" && row[0] === "table")) {
      type = "table";
    } else if (field === "Source column" ||
        (table.heading === "column_objects_values" && field === "values") ||
        (field === "column_names" && table.heading === "element_column_set_domain" && outputColumns.has(value))) {
      type = "source-column";
      if (table.heading === "column_objects_values") key = readableIds.get(row[0]) || value;
    } else if (field === "column_names") {
      type = "column";
      key = JSON.stringify([row[2], value]);
      label = row[2] + "." + value;
    }
    return {id: JSON.stringify([type, key]), label: label || "(blank)", type};
  }

  function draw() {
    const selected = tables.filter(table => !picker.value || table.heading === picker.value);
    let tableNodes = new Map();
    let rowNodes = [];
    let valueNodes = new Map();
    let edges = [];
    selected.forEach(table => {
      const tableId = JSON.stringify(["table", table.heading]);
      tableNodes.set(tableId, {id: tableId, label: table.heading, type: "table"});
      table.rows.forEach((row, index) => {
        const id = JSON.stringify(["row", table.heading, index]);
        rowNodes.push({id, label: table.heading + " · row " + (index + 1), type: "row"});
        edges.push({from: tableId, to: id, role: "row"});
        row.forEach((value, column) => {
          const field = fieldNode(table, column, value, row);
          valueNodes.set(field.id, field);
          edges.push({from: id, to: field.id, role: table.headings[column], column, value});
        });
      });
    });
    const tupleMapping = tables.find(table => table.heading === "tuple_place_tuple_mapping");
    for (const row of tupleMapping?.rows || []) {
      const tuple = fieldNode(tupleMapping, 0, row[0], row);
      if (!valueNodes.has(tuple.id)) continue;
      const object = fieldNode(tupleMapping, 1, row[1], row);
      valueNodes.set(object.id, object);
      edges.push({from: tuple.id, to: object.id, role: places.get(row[2]) || row[2], place: row[2], derived: true});
    }
    for (const key of tableNodes.keys()) valueNodes.delete(key);
    if (focused) {
      edges = connectedEdges(edges, selectedNode);
      const visible = new Set([selectedNode, ...edges.flatMap(edge => [edge.from, edge.to])]);
      tableNodes = new Map([...tableNodes].filter(([id]) => visible.has(id)));
      rowNodes = rowNodes.filter(node => visible.has(node.id));
      valueNodes = new Map([...valueNodes].filter(([id]) => visible.has(id)));
    }
    const positions = new Map();
    const lanes = [[tableNodes.values(), 20], [rowNodes, 360], [valueNodes.values(), 800]];
    for (const [nodes, x] of lanes) {
      [...nodes].forEach((node, index) => positions.set(node.id, {...node, x, y: 48 + index * 36}));
    }
    const namespace = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(namespace, "svg");
    const height = Math.max(tableNodes.size, rowNodes.length, valueNodes.size, 1) * 36 + 55;
    svg.setAttribute("viewBox", "0 0 1120 " + height);
    svg.setAttribute("role", "img");
    const tally = focused ? positions.size + " nodes, " + edges.length + " relationships"
      : selected.length + " tables, " + rowNodes.length + " row nodes, " + edges.length + " relationships";
    svg.setAttribute("aria-label", "Completeness graph: " + tally);
    summary.textContent = tally + ".";
    function shape(tag, properties, text) {
      const node = document.createElementNS(namespace, tag);
      for (const [name, value] of Object.entries(properties)) node.setAttribute(name, value);
      if (text !== undefined) node.textContent = text;
      svg.append(node);
      return node;
    }
    function tooltip(node, text) {
      const title = document.createElementNS(namespace, "title");
      title.textContent = text;
      node.append(title);
    }
    for (const [x, text] of [[20, "Tables"], [360, "Rows"], [800, "Field values and objects"]]) {
      shape("text", {x, y: 19, class: "graph-label"}, text);
    }
    for (const edge of edges) {
      const {from, to, role, column, value, place} = edge;
      const start = positions.get(from);
      const end = positions.get(to);
      const forward = end.x > start.x;
      const sameLane = end.x === start.x;
      const x1 = start.x + (forward ? 285 : 0);
      const x2 = end.x + (forward || sameLane ? 0 : 285);
      const middle = sameLane ? x1 - 70 : (x1 + x2) / 2;
      const path = shape("path", {
        d: "M " + x1 + " " + start.y + " C " + middle + " " + start.y + ", " +
          middle + " " + end.y + ", " + x2 + " " + end.y,
        class: edge.derived ? "graph-edge graph-tuple-object"
          : role === "row" ? "graph-edge graph-membership" : "graph-edge",
        "data-from": from, "data-to": to, "data-role": role,
        ...(column === undefined ? {} : {"data-field-index": column, "data-field-value": value})
      });
      const relationship = place && place !== role ? place + " – " + role : role;
      tooltip(path, start.label + " → " + relationship + " → " + end.label);
      edge.element = path;
      if (focused && edge.derived && from === selectedNode) {
        shape("text", {x: x2 - 8, y: end.y - 6, "text-anchor": "end", class: "graph-place-label"}, relationship);
      }
    }
    const nodes = new Map();
    for (const node of positions.values()) {
      const rect = shape("rect", {x: node.x, y: node.y - 13, width: 285, height: 26, rx: 6,
        class: "graph-node completeness-" + (node.type === "row" ? "row" : node.type === "table" ? "table" : "field"),
        "data-node-id": node.id, role: "button", tabindex: 0, "aria-label": node.label});
      tooltip(rect, node.label);
      const label = node.label.length > 39 ? node.label.slice(0, 38) + "…" : node.label;
      const text = shape("text", {x: node.x + 8, y: node.y + 4, class: "graph-label graph-node-text"}, label);
      tooltip(text, node.label);
      const select = () => selectGraphNode(selectedNode === node.id ? undefined : node.id);
      rect.addEventListener("click", select);
      rect.addEventListener("keydown", event => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          select();
        }
      });
      nodes.set(node.id, {rect, text, label: node.label});
    }
    host.replaceChildren(svg);
    currentGraph = {svg, nodes, edges};
    setZoom(zoom);
    host.scrollTo(0, 0);
    highlightNode(nodes.has(selectedNode) ? selectedNode : undefined);
  }
  picker.addEventListener("change", () => {
    focused = false;
    selectedNode = undefined;
    draw();
  });
  return container;
}


function projectTable(node) {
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
  if (reviewingProject || !screen.querySelector("h1") ||
      screen.querySelector(".project-review, .shared-review, .layout-phase-review")) return;
  const project = savedProject || draftProject;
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
    if (!checkpointChanged && JSON.stringify(project.phases[existing]) === JSON.stringify(snapshot)) return;
    project.phases[existing] = snapshot;
  }
  checkpointChanged = false;
  if (savedProject) writeProject();
}

function writeProject() {
  const project = savedProject;
  try {
    project.updatedAt = new Date().toISOString();
    localStorage.setItem(projectPrefix + project.id, JSON.stringify(project));
    projectStatus.textContent = project.name + " · Saved in this browser";
    return true;
  } catch {
    projectStatus.textContent = project.name + " · Browser storage unavailable. Download to keep your changes.";
    return false;
  }
}

function validProject(project) {
  const strings = values => Array.isArray(values) && values.every(value => typeof value === "string");
  const tableData = item => item && strings(item.headings) && Array.isArray(item.rows) &&
    item.rows.every(strings) && Array.isArray(item.originals);
  return project?.format === "unification-studio" && project.version === 1 &&
    typeof project.name === "string" && Array.isArray(project.sources) && Array.isArray(project.phases) &&
    project.sources.every(table => table && typeof table.name === "string" && strings(table.columns) &&
      Array.isArray(table.rows) && table.rows.every(strings)) &&
    project.phases.every(phase => phase && typeof phase.heading === "string" && typeof phase.phase === "string" &&
      Array.isArray(phase.sections) && phase.sections.every(section => section && Array.isArray(section.tables) &&
        section.tables.every(tableData)));
}

function resetProject() {
  savedProject = undefined;
  draftProject = {sources: [], phases: []};
  reviewingProject = false;
  source = null;
  table = null;
  history = [];
  selection = null;
  activePattern = null;
  checkpointChanged = false;
  projectStatus.textContent = "";
  exportProjectButton.hidden = true;
  showLoad();
}

const newProjectDialog = document.querySelector("#new-project-dialog");
const newProjectName = document.querySelector("#new-project-name");
const newProjectError = document.querySelector("#new-project-error");

function startNewProject() {
  if (!savedProject && !draftProject.sources.length && !draftProject.checkpoint?.files?.length) {
    resetProject();
    return;
  }
  newProjectError.textContent = "";
  newProjectName.value = savedProject?.name || "";
  newProjectName.closest("label").hidden = Boolean(savedProject);
  newProjectDialog.showModal();
}

document.querySelector("#new-project").addEventListener("click", startNewProject);
document.querySelector("#save-and-new").addEventListener("click", () => {
  if (!savedProject) {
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
  if (!validProject(project)) throw Error("Choose a valid Unification Studio pipeline file.");
  savedProject = project;
  reviewingProject = true;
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
    reviewingProject = false;
    source = null;
    table = null;
    history = [];
    selection = null;
    activePattern = null;
    if (state.mode === "load") stageCsvFiles(state.files);
    else {
      document.querySelector("#progress").closest("nav").hidden = false;
      if (state.mode === "domain-layout") showDomainLayout(state.tables, state.pieces, null, state.files, state.cellOnly);
      else if (state.mode === "trajectory-catalogue") showTrajectoryCatalogue(state.tables, state.files, state.pieces, state.loadOnly);
      else if (state.mode === "trajectory") {
        if (state.resultIndex !== undefined) showTrajectoryResult(state.state, state.resultIndex);
        else showTrajectoryStage(state.state);
      }
      else if (state.mode === "shared") showSharedDomainWorkbench(state.tables, state);
      else if (state.mode === "single") {
        ({table, source, selection, activePattern, viewing} = state);
        history = state.history.map(step => step.valueMapping
          ? {...step, mapping: new Map(step.mapping)} : step);
        if (state.route === "select") showSelect();
        else if (state.route === "tuple") showTupleReduction();
        else if (state.route === "completeness") showSingleCompleteness(history[viewing]);
        else if (state.route === "save") {
          showResult(viewing);
          showSave();
        }
        else showResult(viewing);
      } else throw Error("Unknown saved workflow.");
    }
    captureProject();
  } catch {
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
              if (!reviewingProject && savedProject && storageKey === projectPrefix + savedProject.id) {
                draftProject = savedProject;
                savedProject = undefined;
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
  if (!savedProject) return;
  if (!reviewingProject) captureProject();
  if (screen.querySelector(".layout-phase-review")) writeProject();
  const url = URL.createObjectURL(new Blob([JSON.stringify(savedProject, null, 2)], {type: "application/json"}));
  const link = el("a");
  link.href = url;
  link.download = safeProjectFilename(savedProject.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
exportProjectButton.addEventListener("click", () => {
  if (savedProject) {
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
new MutationObserver(captureProject).observe(screen, {childList: true, subtree: true});
showLoad();

