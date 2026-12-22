"use strict";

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
    session.run.applySharedPattern = pattern => {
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
    const pipeline = session.project.saved?.name || item.name + "_pipeline";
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

function showLegacyDomainLayout(tables, savedPieces = [], review = null, stagedFiles = null, cellOnly = false) {
  let pieces = savedPieces;
  // Complete legacy assignments migrate on open. An unfinished older range
  // selection remains editable with the historical controls until completed.
  const legacyRanges = cellOnly && pieces.some(piece => piece.kind === "cells");
  const legacyValidation = legacyRanges ? legacyTrajectoryDomains(tables, pieces) : null;
  const columnOnly = cellOnly && (!legacyRanges || !legacyValidation.error);
  if (legacyRanges && columnOnly) {
    pieces = columnAssignmentsFromDomains(legacyValidation.domains, [...new Set(pieces.map(piece => piece.domain))]);
  }
  let selected = [];
  const columnControls = [];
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
    session.run.table = input;
    session.run.source = {name: session.run.table.name, filename: session.run.table.name, layout: {
      mode,
      tables: tables.map(item => ({name: item.name, dataset: item.dataset, rows: item.rows.length, columns: item.columns})),
      assignments: mode === "recomposed" ? pieces.map(piece => ({domain: piece.domain, selection: describe(piece)})) : [],
      pieces: mode === "recomposed" ? pieces : [],
      outputRows: input.rows.length
    }};
    session.run.history = [];
    session.run.selection = null;
    session.run.activePattern = null;
    showSelect();
  }

  function samePiece(left, right) {
    if (left.kind !== right.kind) return false;
    if (left.kind === "column") return left.tableIndex === right.tableIndex && left.columnIndex === right.columnIndex;
    if (left.kind === "dataset-name") return left.dataset === right.dataset;
    return left.tableIndex === right.tableIndex && left.left === right.left &&
      left.right === right.right && left.top === right.top && left.bottom === right.bottom;
  }

  function choose(piece, control, replace) {
    if (review) return;
    if (replace) selected = selected.filter(item => !replace.some(part => samePiece(item, part)));
    const exists = selected.some(item => samePiece(item, piece));
    const added = exists ? [] : columnOnly ? [piece] : uncoveredLayoutPieces(piece, selected);
    selected = exists ? selected.filter(item => !samePiece(item, piece)) : [...selected, ...added];
    highlight();
    menuAnchor = control;
    return added;
  }

  const assign = button("Assign to domain", () => {
    const name = domain.value.trim();
    if (!selected.length || !name) {
      notice.textContent = columnOnly ? "Select at least one column and enter a domain name." : "Select a piece and enter a domain name.";
      return;
    }
    const overlaps = (piece, other) => columnOnly ? samePiece(piece, other) : piece.kind === other.kind &&
      (piece.kind === "dataset-name" ? piece.dataset === other.dataset :
       piece.tableIndex === other.tableIndex && (piece.kind === "table-name" ||
        (piece.left <= other.right && other.left <= piece.right &&
         (piece.kind === "headers" || (piece.top <= other.bottom && other.top <= piece.bottom)))));
    const conflict = selected.some(piece => pieces.some(other => other.domain !== name && overlaps(piece, other)));
    if (conflict) {
      notice.textContent = columnOnly ? "Remove the existing domain assignment before reassigning a column." : "Remove the existing assignment before reassigning an overlapping piece.";
      return;
    }
    const additions = columnOnly
      ? selected.filter(piece => !pieces.some(other => samePiece(piece, other)))
      : selected.flatMap(piece => uncoveredLayoutPieces(piece, pieces));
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
    if (columnOnly) {
      for (const {assignment, control, col} of columnControls) {
        const assigned = pieces.find(piece => samePiece(piece, assignment));
        const picked = selected.some(piece => samePiece(piece, assignment));
        const color = assigned ? palette[names.indexOf(assigned.domain) % palette.length] : "";
        control.setAttribute("aria-pressed", String(picked));
        control.style.backgroundColor = color;
        control.title = assigned ? assigned.domain : "";
        col.style.backgroundColor = picked ? "#d2eae3" : color;
      }
      notice.textContent = selected.length
        ? selected.length + " selected: " + selected.map(describe).join(" · ")
        : "Select columns from any source table.";
      return;
    }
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
    if (piece.kind === "column") return `${tableLabel} / ${table.columns[piece.columnIndex]}`;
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
    if (columnOnly) {
      const colgroup = el("colgroup");
      colgroup.append(el("col"));
      matrix.append(colgroup);
      const head = matrix.createTHead().insertRow();
      head.append(el("th", "Row"));
      table.columns.forEach((name, columnIndex) => {
        const col = el("col");
        colgroup.append(col);
        const assignment = {kind: "column", tableIndex, columnIndex};
        const control = button(name, () => choose(assignment, control));
        control.setAttribute("aria-label", "Select column " + name);
        control.disabled = Boolean(review);
        const header = el("th");
        header.scope = "col";
        header.append(control);
        head.append(header);
        columnControls.push({assignment, control, col});
      });
      const body = matrix.createTBody();
      table.rows.forEach((row, index) => {
        const line = body.insertRow();
        line.append(el("th", String(index + 1)));
        row.forEach(value => line.insertCell().textContent = value);
      });
      scroller.append(matrix);
      card.append(el("h3", table.name), scroller);
      return card;
    }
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
      domainList.replaceChildren(el("h2", columnOnly ? "Domains and columns" : "Domains and pieces"));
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
      const schema = !validation.error && tables.map((item, tableIndex) => ({
        name: item.name, dataset: item.dataset,
        columns: item.columns.map((name, columnIndex) => ({name, domain: validation.domains[tableIndex][columnIndex]}))
      }));
      if (schema) preview.append(...trajectoryCatalogueGrids(trajectoryDomainCatalogue(schema, trajectoryPipelineName())));
      if (!review) {
        const next = button("Continue to design trajectory", () => startCellTrajectory(tables, pieces), "primary");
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

  if (!review) session.run.table = null;
  page(0, "Specify domains", columnOnly ? "Select whole columns by their headings and assign them to shared domains. The source tables remain intact. Column, table and dataset names are processed in later phases." : cellOnly ? "Complete the saved cell-range assignments to resume this older pipeline." : review ? "Review the original tables, domain assignments and the table passed to surfontologisation." : "Select cells, headers, table names or dataset names across the loaded tables, then assign the selected pieces to a domain. Drag or Shift-click to select a range. Click a selected piece again to remove it.", true);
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
        return columnOnly ? columnAssignment(0, column, domainName) : {kind: "cells", tableIndex: 0,
          left: column, right: column, top: 0, bottom: tables[0].rows.length - 1, domain: domainName};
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

function stageCurrentCsv(current) {
  const filename = session.run.source.filename;
  const defaultName = filename.replace(/\.csv$/i, "");
  const name = current.name === filename ? defaultName : current.name;
  stageCsvFiles([{filename, name, defaultName, rows: [current.columns, ...current.rows], hasHeader: true}], true);
}

function showSelect() {
  if (!session.run.selection && session.run.history.length === 0 && session.run.table.columns.length) {
    session.run.selection = {kind: "column", column: 0};
  }
  page(1, "Surfontologise column cells", "Select a column to surfontologise, or inspect a row or cell.", false,
    session.run.selection?.kind === "column" ? session.run.selection.column : undefined);
  const layout = el("div", undefined, "grid");
  const input = el("section", undefined, "pane");
  input.append(el("h2", "Input table"), grid(session.run.table.name, session.run.table.columns, session.run.table.rows,
    {select: true, originals: valueColumns()}));
  const action = el("section", undefined, "pane");
  const column = session.run.selection?.column;
  const isColumn = session.run.selection?.kind === "column";
  const alreadyRun = isColumn && transformedColumns().has(column);
  action.append(el("h2", session.run.activePattern?.name || "Surfontologise"));
  if (session.run.activePattern) {
    action.append(el("p", session.run.activePattern.applies), el("p", "Output check · " + session.run.activePattern.check));
    if (session.run.activePattern.operation === fullWorkflow) {
      action.append(el("p", "Apply this step to every column before continuing."));
      action.append(button("Run entire pattern", runEntirePattern, "primary"));
    }
    action.append(button("Clear pattern", () => {
      session.run.activePattern = null;
      showSelect();
    }));
  }
  const status = !session.run.selection ? "Select a column heading to continue."
    : isColumn ? "Selected column · " + session.run.table.columns[column]
    : session.run.selection.kind === "row" ? "Selected row · " + (session.run.selection.row + 1)
    : "Selected cell · " + session.run.table.columns[column] + ", row " + (session.run.selection.row + 1) +
        " · " + (session.run.table.rows[session.run.selection.row][column] || "(empty)");
  action.append(el("p", status, "hint"), el("p", "Own domain · Exact text matching"));
  if (alreadyRun) action.append(el("p", "This column already has identifiers in the current table."));
  const run = button("Run step", () => runStep(column), "primary");
  run.disabled = !isColumn || alreadyRun;
  action.append(run);
  layout.append(input, action);
  const actions = el("div", undefined, "actions");
  if (session.run.source && !session.run.history.length) actions.append(button("Add another CSV", () => stageCurrentCsv(session.run.table)));
  actions.append(button("Load another CSV", () => {
    session.run.source = null;
    session.run.table = null;
    session.run.history = [];
    session.run.selection = null;
    showLoad();
  }));
  screen.append(layout, actions);
}

function recordCellStep(column) {
  const before = session.run.table;
  const mapping = new Map();
  const rows = before.rows.map(row => {
    const value = row[column];
    if (!mapping.has(value)) {
      const id = "C" + (column + 1) + "-" + String(mapping.size + 1).padStart(2, "0");
      mapping.set(value, id);
    }
    return row.map((cell, i) => i === column ? mapping.get(value) : cell);
  });
  session.run.table = {...before, rows};
  session.run.history.push({before, after: session.run.table, column, mapping});
}

function runStep(column) {
  recordCellStep(column);
  if (session.run.activePattern?.operation !== fullWorkflow) session.run.activePattern = null;
  showResult(session.run.history.length - 1);
}

function showLoadedTable() {
  const original = session.run.history.find(step => !step.kind)?.before || session.run.table;
  const loaded = currentProject().sources;
  page(0, "Loaded tables", "Review the original CSV tables for this pipeline.", true);
  renderSinglePhases(0);
  renderOriginalTables(loaded.length ? loaded : [original]);
}

function showDomainSpecification() {
  const original = session.run.history.find(step => !step.kind)?.before || session.run.table;
  const loaded = currentProject().sources;
  showDomainLayout(loaded.length ? loaded : [original], session.run.source.layout.pieces || [], {
    mode: session.run.source.layout.mode, assignments: session.run.source.layout.assignments, output: original
  });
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
