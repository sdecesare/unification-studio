"use strict";

const storageKey = "unification-studio-patterns-v1";
const screen = document.querySelector("#screen");
const library = document.querySelector("#library");
const count = document.querySelector("#count");
const labels = ["Load CSV", "Surfontologise column cells", "Surfontologise columns", "Pushdown", "Tuple arity reduction", "Save pattern"];
const fullWorkflow = "full-transformation";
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
let uploadVersion = 0;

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

function page(index, title, description) {
  document.querySelector("#progress").replaceChildren(...labels.map((label, i) => {
    const item = el("li", (i + 1) + "  " + label);
    if (i === index) item.setAttribute("aria-current", "step");
    return item;
  }));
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
      const display = value === "" ? "(empty)" : value;
      if (options.select) {
        cell.append(selectButton(display, {kind: "cell", row, column},
          "Select cell " + columns[column] + ", row " + (row + 1) + ", " + display));
        if (selection?.kind === "column" && selection.column === column) cell.className = "selected";
        if (selection?.kind === "row" && selection.row === row) cell.className = "selected";
      } else if (column === options.linkColumn) {
        const key = options.keys[row];
        const link = button(display, () => options.link(key));
        link.dataset.link = key;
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

function tupleGraph(mapping, describe) {
  const details = el("details");
  details.append(el("summary", "Show graph"));
  const controls = el("div", undefined, "actions");
  const label = el("label", "Tuple ");
  const picker = el("select");
  const tuples = [...new Set(mapping.map(([tuple]) => tuple))];
  for (const [value, title] of [["", "All tuples"], ...tuples.map(id => [id, id])]) {
    const option = el("option", title);
    option.value = value;
    picker.append(option);
  }
  label.append(picker);
  const host = el("div", undefined, "table-scroll graph-scroll");
  controls.append(label);
  details.append(controls, host);

  function draw() {
    const rows = picker.value ? mapping.filter(([tuple]) => tuple === picker.value) : mapping;
    const shown = [...new Set(rows.map(([tuple]) => tuple))];
    const objects = [...new Set(rows.map(([, object]) => object))];
    const height = Math.max(shown.length, objects.length, 2) * 52 + 50;
    const left = new Map(shown.map((id, index) => [id, 46 + index * 52]));
    const right = new Map(objects.map((id, index) => [id, 46 + index * 52]));
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 800 " + height);
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Tuple graph with " + shown.length + " tuple nodes, " +
      objects.length + " object nodes, and " + rows.length + " relationships. The mapping table lists each relationship.");
    const shape = (tag, attrs, value) => {
      const node = document.createElementNS(svg.namespaceURI, tag);
      for (const [name, attribute] of Object.entries(attrs)) node.setAttribute(name, attribute);
      if (value !== undefined) node.textContent = value;
      svg.append(node);
      return node;
    };
    shape("text", {x: 20, y: 16, class: "graph-label"}, "Tuples");
    shape("text", {x: 580, y: 16, class: "graph-label"}, "Objects");
    rows.forEach(([tuple, object, place]) => {
      const y1 = left.get(tuple);
      const y2 = right.get(object);
      const role = describe(place, "column") ?? place;
      const path = shape("path", {d: "M 220 " + y1 + " C 360 " + y1 + ", 420 " + y2 + ", 568 " + y2,
        class: "graph-edge"});
      const tooltip = document.createElementNS(svg.namespaceURI, "title");
      tooltip.textContent = tuple + " → " + object + " · " + role + " (" + place + ")";
      path.append(tooltip);
      shape("path", {d: "M 568 " + (y2 - 4) + " L 578 " + y2 + " L 568 " + (y2 + 4),
        class: "graph-arrow"});
      if (shown.length === 1) shape("text", {x: 440, y: y2 - 7, class: "graph-label"}, role);
    });
    function drawNodes(nodes, x, kind) {
      nodes.forEach((y, id) => {
        shape("rect", {x, y: y - 15, width: 200, height: 30, rx: 6, class: "graph-node"});
        const original = describe(id, kind);
        const text = shape("text", {x: x + 10, y: y + 5, class: "graph-label"},
          original && kind === "value" ? id + " · " + original : id);
        if (text.textContent.length > 26) text.textContent = text.textContent.slice(0, 25) + "…";
        const tooltip = document.createElementNS(svg.namespaceURI, "title");
        tooltip.textContent = original ? id + " · " + original : id;
        text.append(tooltip);
      });
    }
    drawNodes(left, 20, "tuple");
    drawNodes(right, 580, "value");
    host.replaceChildren(svg);
  }
  picker.addEventListener("change", draw);
  details.addEventListener("toggle", () => {
    if (details.open && !host.firstChild) draw();
  });
  return details;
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
  page(0, "Load a CSV", "Preview your table and confirm the column names before loading.");
  const input = el("input");
  input.type = "file";
  input.accept = ".csv,text/csv";
  input.setAttribute("aria-label", "Choose CSV file");
  const header = el("input");
  header.type = "checkbox";
  header.checked = true;
  const label = el("label");
  label.append(header, " First row contains column names");
  const preview = el("div");
  const message = el("p");
  message.setAttribute("role", "alert");
  const load = button("Load table", () => {
    table = readTable();
    history = [];
    selection = null;
    showSelect();
  }, "primary");

  function readTable() {
    const [first, ...rest] = source.rows;
    return {
      name: source.name,
      columns: header.checked ? first : first.map((_, i) => "Column " + (i + 1)),
      rows: header.checked ? rest : source.rows
    };
  }

  function refresh() {
    preview.replaceChildren();
    load.disabled = !source;
    if (!source) return;
    const candidate = readTable();
    load.disabled = !candidate.rows.length;
    preview.append(grid(source.name + " · " + candidate.rows.length + " rows · " +
      candidate.columns.length + " columns", candidate.columns, candidate.rows.slice(0, 20)));
    if (candidate.rows.length > 20) preview.append(el("p", "Showing the first 20 rows."));
    if (load.disabled) preview.append(el("p", "The table needs at least one data row."));
  }

  function readSource(name, text) {
    source = null;
    message.textContent = "";
    try {
      source = {name, rows: parseCsv(text)};
    } catch (error) {
      message.textContent = error.message;
    }
    refresh();
  }

  input.addEventListener("change", async () => {
    const version = ++uploadVersion;
    const file = input.files[0];
    if (!file) return;
    source = null;
    message.textContent = "";
    refresh();
    try {
      const text = await file.text();
      if (version === uploadVersion && input.isConnected) readSource(file.name, text);
    } catch {
      if (version === uploadVersion && input.isConnected) message.textContent = "Could not read this file.";
    }
  });
  header.addEventListener("change", refresh);
  const actions = el("div", undefined, "actions");
  actions.append(input, button("Load multiple CSVs", showSharedDomainWorkbench));
  screen.append(actions, label, message, preview, load);
  refresh();
}

function transformedColumns() {
  return new Set(history.filter(step => !step.kind).map(step => step.column));
}

function valueColumns(steps = history) {
  return new Map(steps.filter(step => !step.kind).map(step => [step.column, "value"]));
}

function linksToHistory() {
  const details = el("details");
  details.append(el("summary", "Step history · " + history.length));
  [undefined, "identify-column", "pushdown", "tuple-reduction"].forEach((kind, phase) => {
    const list = el("div", undefined, "actions");
    history.forEach((step, i) => {
      if (step.kind === kind) list.append(button(step.title || "Surfontologise cells in " + table.columns[step.column],
        () => showResult(i)));
    });
    if (list.childElementCount) details.append(el("h3", fullPhases[phase]), list);
  });
  return details;
}

function showSelect() {
  page(1, "Surfontologise column cells", "Select a column to surfontologise, or inspect a row or cell.");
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
  actions.append(button("Load another CSV", () => {
    source = null;
    table = null;
    history = [];
    selection = null;
    showLoad();
  }));
  screen.append(layout, actions, linksToHistory());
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
    if (!history.some(step => step.kind === "identify-column" && step.column === column)) recordColumnStep(name, column);
  }
  for (const [column, name] of table.columns.entries()) {
    if (!history.some(step => step.kind === "pushdown" && step.column === column)) recordPushdownStep(name, column);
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
  page(1, "Inspect the cell result", "Click a value or identifier to trace its match across the tables.");
  const layout = el("div", undefined, "grid");
  function highlight(id) {
    layout.querySelectorAll("[data-link]").forEach(node =>
      node.classList.toggle("linked", node.dataset.link === id));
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
  if (transformedColumns().size === table.columns.length) {
    actions.append(button("Continue to surfontologise columns", showColumnPhase, "primary"));
  }
  screen.append(layout, actions, linksToHistory());
}

function recordColumnStep(name, column) {
  const path = "/" + [table.name, name].map(encodeURIComponent).join("/") +
    (table.columns.indexOf(name) !== table.columns.lastIndexOf(name) ? "#" + (column + 1) : "");
  history.push({kind: "identify-column", title: "Surfontologise column " + name,
    column, path, id: "COL-" + (column + 1)});
}

function showColumnPhase() {
  page(2, "Surfontologise columns", "Give each original column its own object identifier.");
  const completed = new Set(history.filter(step => step.kind === "identify-column").map(step => step.column));
  const actions = el("div", undefined, "actions");
  table.columns.forEach((name, column) => {
    const control = button("Surfontologise column " + name, () => {
      recordColumnStep(name, column);
      showResult(history.length - 1);
    });
    control.disabled = completed.has(column);
    actions.append(control);
  });
  screen.append(grid(table.name, table.columns, table.rows, {originals: valueColumns()}), actions, linksToHistory());
}

function showColumnResult(step) {
  page(2, step.title, "The identifier represents the source column itself.");
  const previous = history.slice(0, viewing).filter(item => item.kind === "identify-column");
  const mappings = [...previous, step].map(item => [item.id, item.path]);
  const layout = el("div", undefined, "grid");
  const before = el("section", undefined, "pane");
  before.append(el("h2", "Before"), grid("Source column", ["Column path"], [[step.path]]));
  const after = el("section", undefined, "pane after");
  after.append(el("h2", "After"),
    grid("columns · Reference objects", ["bie_ids"], mappings.map(([id]) => [id]),
      {originals: new Map([[0, "column"]])}),
    grid("columns_values · Value mapping", ["bie_ids", "values"], mappings,
      {originals: new Map([[0, "column"]])}));
  layout.append(before, after);
  const sourceTable = el("details");
  sourceTable.append(el("summary", "View source table"),
    grid(table.name, table.columns, table.rows, {originals: valueColumns()}));
  screen.append(layout, button("Back to columns", showColumnPhase), sourceTable, linksToHistory());
  if (history.filter(item => item.kind === "identify-column").length === table.columns.length) {
    screen.append(button("Continue to pushdown", showPushdown, "primary"));
  }
}
function recordPushdownStep(name, column) {
  const values = history.find(step => !step.kind && step.column === column);
  const object = history.find(step => step.kind === "identify-column" && step.column === column);
  const rows = [...values.mapping.values()].map(id => [id, object.id]);
  history.push({kind: "pushdown", title: "Push down " + name, column, rows});
}

function showPushdown() {
  page(3, "Pushdown", "Choose a reference column to record which values belong to its source column.");
  const actions = el("div", undefined, "actions");
  const completed = new Set(history.filter(step => step.kind === "pushdown").map(step => step.column));
  for (const [column, name] of table.columns.entries()) {
    const control = button("Push down " + name, () => {
      recordPushdownStep(name, column);
      showResult(history.length - 1);
    });
    control.disabled = completed.has(column);
    actions.append(control);
  }
  screen.append(grid(table.name, table.columns, table.rows, {originals: valueColumns()}), actions, linksToHistory());
}

function showPushdownResult(step) {
  const name = table.columns[step.column];
  page(3, step.title, "Each distinct reference value is paired with its source column identifier.");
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
  layout.append(before, after);
  const sourceTable = el("details");
  sourceTable.append(el("summary", "View source table"),
    grid(table.name, table.columns, table.rows, {originals: valueColumns()}));
  screen.append(layout, button("Choose another column", showPushdown), sourceTable, linksToHistory());
  if (history.filter(item => item.kind === "pushdown").length === table.columns.length) {
    screen.append(button("Continue to tuple arity reduction", showTupleReduction, "primary"));
  }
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
    }, "primary"), linksToHistory());
}

function recordTupleStep() {
  const places = table.columns.map((name, column) => {
      const object = history.find(step => step.kind === "identify-column" && step.column === column);
      return [object.id, name];
    });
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
    grid(step.before.name + " · Tuples", ["tuples"], step.tuples, {originals: new Map([[0, "tuple"]])}),
    grid("tuple_place_tuple_mapping", ["tuples", "objects", "places"], step.mapping,
      {originals: new Map([[0, "tuple"], [1, "value"], [2, "column"]])}),
    grid("Places", ["Column ID", "Source column"], step.places,
      {originals: new Map([[0, "column"]])}));
  layout.append(before, after);
  const actions = el("div", undefined, "actions");
  actions.append(button("Save pattern", showSave, "primary"));
  actions.append(button("Review phase history", () => {
    const details = screen.querySelector("details");
    details.open = true;
    details.querySelector("summary").focus();
  }));
  screen.append(layout, tupleGraph(step.mapping, originalValue), actions, linksToHistory());
}

function showSave() {
  page(5, "Save the whole transformation",
    "Describe when this pattern applies and what the learner should check.");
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
  const name = field("Pattern name", source?.name === "salary.csv" ? "University B transformation" : "Table transformation");
  const applies = field("Applies when",
    "Every column of a CSV should be identified, pushed down, and represented as a place in a tuple.", true);
  const check = field("Output check",
    "One tuple per input row and one tuple-place mapping per input cell.", true);
  const error = el("p");
  error.setAttribute("role", "alert");
  const save = el("button", "Save pattern", "primary");
  save.type = "submit";
  const actions = el("div", undefined, "actions");
  actions.append(save, button("Back to result", () => showResult(viewing)));
  form.append(el("h2", "Saved phases"));
  const phases = el("ul");
  phases.append(...fullPhases.map(phase => el("li", phase)));
  form.append(phases);
  form.append(el("p", "On reuse · Run each phase on all columns of a fresh CSV."),
    el("p", "Settings · Own domain · Exact text matching"),
    el("p", "Repository · " + (patterns.length || "Empty")), error, actions);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const pattern = {name: name.value.trim(), applies: applies.value.trim(), check: check.value.trim(),
      operation: fullWorkflow, domain: "own", matching: "exact", phases: fullPhases, columnScope: "all"};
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
    showResult(viewing);
    openLibrary();
  });
  screen.append(form);
}

function openLibrary() {
  const list = document.querySelector("#patterns");
  count.textContent = patterns.length;
  list.replaceChildren();
  if (storageError) list.append(el("p", storageError));
  if (!patterns.length) list.append(el("p", "No saved patterns yet."));
  for (const pattern of patterns) {
    const item = el("article");
    item.append(el("h3", pattern.name), el("p", pattern.applies));
    if (pattern.operation === fullWorkflow) item.append(el("p", pattern.phases.join(" → ")));
    item.append(
      button("Use pattern", () => {
        activePattern = pattern;
        selection = null;
        library.close();
        if (table && (pattern.operation !== fullWorkflow || history.length === 0)) showSelect();
        else {
          source = null;
          showLoad();
          screen.insertBefore(el("p", "Load a CSV to use " + pattern.name + ".", "hint"), screen.children[2]);
        }
      }, "primary"));
    list.append(item);
  }
  library.showModal();
}

count.textContent = patterns.length;
document.querySelector("#open-library").addEventListener("click", openLibrary);
const originalsToggle = document.querySelector("#toggle-originals");
originalsToggle.addEventListener("click", () => {
  const visible = originalsToggle.getAttribute("aria-pressed") !== "true";
  originalsToggle.setAttribute("aria-pressed", String(visible));
  originalsToggle.textContent = visible ? "Show all IDs" : "Show values in all tables";
  screen.querySelectorAll("table:has(.table-display-toggle)").forEach(node => setTableDisplay(node, visible));
});
showLoad();

function showSharedDomainWorkbench() {
  const files = [];
  let tables = [];
  let domains = [];
  let selected = new Set();
  const results = [];
  const labelsById = new Map();
  const stages = ["Load tables", "Build catalogue", "Specify domains", "Surfontologise domain", "Push down table names", "Union", "Surfontologise dept", "Column pushdown", "Tuple arity reduction", "Completeness"];
  const sharedHistory = [];
  const progress = document.querySelector("#progress");
  let currentStage;

  function rememberStage() {
    const snapshot = screen.cloneNode(true);
    snapshot.querySelectorAll(".shared-navigation, form, input, button:not(.table-display-toggle)")
      .forEach(node => node.remove());
    if (snapshot.querySelector("table")) {
      const title = snapshot.querySelector("h1").textContent;
      const phase = snapshot.querySelector(".after") ? " · Result" : "";
      sharedHistory.push({stage: currentStage, title: title + phase, snapshot});
    }
  }

  function showSharedHistory() {
    const liveScreen = [...screen.childNodes];
    const liveProgress = [...progress.childNodes];
    const restore = () => {
      screen.replaceChildren(...liveScreen);
      progress.replaceChildren(...liveProgress);
      highlightStage(currentStage);
    };
    function highlightStage(stage) {
      [...progress.children].forEach((item, index) => {
        if (index === stage) item.setAttribute("aria-current", "step");
        else item.removeAttribute("aria-current");
      });
    }
    const navigation = el("div", undefined, "actions");
    navigation.append(button("Return to current step", restore));
    for (const entry of sharedHistory) {
      navigation.append(button(entry.title, () => {
        const content = entry.snapshot.cloneNode(true);
        content.querySelectorAll(".table-display-toggle").forEach(control => {
          const tableNode = control.closest("table");
          control.addEventListener("click", () =>
            setTableDisplay(tableNode, !tableNode.classList.contains("show-originals")));
        });
        screen.replaceChildren(navigation, ...content.childNodes);
        highlightStage(entry.stage);
      }));
    }
    screen.replaceChildren(el("h1", "Step history"), navigation);
    screen.firstChild.id = "title";
  }

  function sharedPage(stage, title, description) {
    if (currentStage !== undefined) rememberStage();
    currentStage = stage;
    page(stage, title, description);
    document.querySelector("#progress").replaceChildren(...stages.map((label, i) => {
      const item = el("li", (i + 1) + "  " + label);
      if (i === stage) item.setAttribute("aria-current", "step");
      return item;
    }));
    const back = el("div", undefined, "actions shared-navigation");
    back.append(button("Single CSV workflow", showLoad));
    if (sharedHistory.length) back.append(button("Step history", showSharedHistory));
    screen.append(back);
  }

  function loadPage() {
    sharedPage(0, "Load multiple CSVs", "Add each source table as a separate CSV. You can choose several files at once.");
    const input = el("input");
    input.type = "file";
    input.accept = ".csv,text/csv";
    input.multiple = true;
    input.setAttribute("aria-label", "Add CSVs");
    const previews = el("div", undefined, "grid");
    const message = el("p");
    message.setAttribute("role", "alert");
    const load = button("Load tables", () => {
      const names = files.map(file => file.name.trim());
      if (names.some(name => !name) || new Set(names).size !== names.length) {
        message.textContent = "Give each table a distinct, non-empty name.";
        return;
      }
      tables = files.map((file, index) => ({
        name: names[index], columns: file.rows[0], rows: file.rows.slice(1)
      }));
      cataloguePage();
    }, "primary");

    function refresh() {
      previews.replaceChildren();
      for (const file of files) {
        const pane = el("section", undefined, "pane");
        const label = el("label", "Table name", "field");
        const name = el("input");
        name.type = "text";
        name.value = file.name;
        name.addEventListener("input", () => { file.name = name.value; });
        label.append(name);
        pane.append(label, grid(file.filename, file.rows[0], file.rows.slice(1, 21)),
          button("Remove " + file.filename, () => {
            files.splice(files.indexOf(file), 1);
            refresh();
          }));
        previews.append(pane);
      }
      load.disabled = files.length < 2;
      load.textContent = "Load " + (files.length >= 2 ? files.length + " " : "") + "tables";
    }

    input.addEventListener("change", async () => {
      input.disabled = true;
      load.disabled = true;
      const errors = [];
      for (const file of input.files) {
        try {
          const rows = parseCsv(await file.text());
          if (rows.length < 2) throw Error("Include a header and at least one data row.");
          files.push({filename: file.name, name: file.name.replace(/\.csv$/i, ""), rows});
        } catch (error) {
          errors.push(file.name + " · " + error.message);
        }
      }
      if (!input.isConnected) return;
      input.value = "";
      input.disabled = false;
      message.textContent = errors.join(" ");
      refresh();
    });
    screen.append(input, message, previews, load);
    refresh();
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
        });
        control.setAttribute("aria-label", "Select " + item.name + "." + item.columns[column]);
        control.setAttribute("aria-pressed", String(selected.has(memberKey)));
        control.disabled = assigned(tableIndex, column);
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
    domains.forEach((domain, index) => {
      const item = el("article");
      item.append(el("h3", domain.name), el("p", domain.members.map(({tableIndex, column}) =>
        tables[tableIndex].name + "." + tables[tableIndex].columns[column]).join(", ")));
      const result = results.find(entry => entry.domain === domain);
      item.append(result ? button("View " + domain.name + " result", () => resultPage(result))
        : button("Surfontologise " + domain.name, () => runDomain(domain, index), "primary"));
      list.append(item);
    });
    screen.append(panels, form, list);
    if (canContinue()) screen.append(button("Continue to push down table names", pushNamesPage, "primary"));
  }

  function runDomain(domain, index) {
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
    sharedPage(3, "Surfontologise " + domain.name,
      "Equal values in the shared domain receive one identifier across the selected columns.");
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
    if (canContinue()) screen.append(button("Continue to push down table names", pushNamesPage, "primary"));
  }

  function cataloguePage() {
    sharedPage(1, "Build catalogue", "Record the loaded tables and their columns.");
    screen.append(grid("Tables", ["table_names"], tables.map(item => [item.name])),
      grid("Columns", ["table_names", "column_names"],
        tables.flatMap(item => item.columns.map(column => [item.name, column]))),
      button("Specify domains", specifyPage, "primary"));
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
    if (tables.some(item => item.columns.includes("dept"))) {
      screen.append(el("p", "The source tables already contain a dept column. This step needs that column name for the table names."));
      return;
    }
    const expanded = tables.map(item => ({...item, columns: [...item.columns, "dept"],
      rows: item.rows.map(row => [...row, item.name])}));
    compare(tables.map(item => tableView(item)), expanded.map(item => tableView(item, item.columns.slice(0, -1).keys())));
    screen.append(button("Back to shared domains", specifyPage),
      button("Continue to union", () => unionPage(expanded), "primary"));
  }

  function unionPage(expanded) {
    sharedPage(5, "Union", "Review which source columns correspond before combining rows into sal_info.");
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
    screen.append(button("Confirm correspondence and run union", () => {
      sharedPage(5, "Union result", "The department values preserve which source table supplied each row.");
      compare(expanded.map(item => tableView(item, item.columns.slice(0, -1).keys())),
        [tableView(combined, combined.columns.slice(0, -1).keys())]);
      screen.append(button("Surfontologise dept", () => identifyDepartments(combined), "primary"));
    }, "primary"));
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
    screen.append(button("Continue to column pushdown", () =>
      pushColumnPage(after, departments, order, [], []), "primary"));
  }

  function pushColumnPage(item, departments, remaining, objects, links) {
    const [column, ...next] = remaining;
    const name = item.columns[column];
    const values = [...new Set(item.rows.map(row => row[column]))];
    sharedPage(7, "Push down " + name, "Make this column an object and relate its reference values to it.");
    screen.append(relationView(name + " · Reference objects", ["bie_ids"], values.map(value => [value])));
    screen.append(button("Run pushdown", () => {
      const id = "COL-" + (column + 1);
      labelsById.set(id, name);
      const newObjects = [...objects, [id, name]];
      const newLinks = [...links, ...values.map(value => [value, id])];
      sharedPage(7, "Push down " + name, "The output records which objects belong to this column.");
      compare([relationView(name + " · Reference objects", ["bie_ids"], values.map(value => [value])),
        relationView("element_object_set_column", ["objects", "columns"], links)],
      [relationView("column_objects_values", ["bie_ids", "values"], newObjects, [0]),
        relationView("element_object_set_column", ["objects", "columns"], newLinks)]);
      const action = next.length ? () => pushColumnPage(item, departments, next, newObjects, newLinks)
        : () => tuplePage(item, departments, newObjects, newLinks);
      screen.append(button(next.length ? "Push down " + item.columns[next[0]] : "Continue to tuple arity reduction",
        action, "primary"));
    }, "primary"));
  }

  function tuplePage(item, departments, objects, links) {
    sharedPage(8, "Tuple arity reduction", "Give each sal_info row a tuple identifier and record the object at each place.");
    screen.append(tableView(item), button("Run tuple arity reduction", () => {
      const tuples = item.rows.map((_, index) => ["TUP-" + (index + 1)]);
      const mapping = item.rows.flatMap((row, index) => {
        const tuple = tuples[index][0];
        labelsById.set(tuple, row.map(id => labelsById.get(id)).join(" | "));
        return row.map((id, column) => [tuple, id, "COL-" + (column + 1)]);
      });
      const output = () => [
        relationView("sal_info_tuples", ["tuples"], tuples),
        relationView("tuple_place_tuple_mapping", ["tuples", "objects", "places"], mapping)
      ];
      sharedPage(8, "Tuple arity reduction result",
        tuples.length + " tuples and " + mapping.length + " tuple-place mappings.");
      compare([tableView(item)], output());
      screen.append(tupleGraph(mapping, id => labelsById.get(id)));
      screen.append(button("View completeness", () => {
        sharedPage(9, "Completeness", "The final tuples, membership links, and value mappings preserve the salary records.");
        screen.append(...output(),
          relationView("element_object_set_column", ["objects", "columns"], links),
          relationView("column_objects_values", ["bie_ids", "values"], objects, [0]),
          relationView("departments_values", ["bie_ids", "values"], departments, [0]),
          ...results.map(result => relationView(result.domain.name + "_values", ["bie_ids", "values"],
            [...result.values], [0])));
      }, "primary"));
    }, "primary"));
  }

  loadPage();
}
