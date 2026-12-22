"use strict";

// Page-building helpers shared by every view: elements, buttons, the table
// renderer, the phase list and the page frame.

const labels = ["Load CSV", "Surfontologise column cells", "Column pushdown", "Surfontologise columns", "Tuple arity reduction", "Completeness"];

const fullPhases = labels.slice(1, 5);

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

function renderOriginalTables(tables) {
  const review = el("div", undefined, "layout-phase-review");
  for (const item of tables) {
    review.append(grid(item.dataset ? `${item.dataset} / ${item.name}` : item.name, item.columns, item.rows));
  }
  screen.append(review);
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

function refreshValuesControl() {
  originalsToggle.hidden = ![...screen.querySelectorAll("table")]
    .some(node => !node.closest("details:not([open])"));
}
