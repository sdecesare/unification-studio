"use strict";

function trajectoryInventory(state, outputName) {
  const performed = trajectoryPhaseGroups(state).filter(group => group.indices.some(index => !trajectoryStepSkipped(preparationRecords(state)[index])));
  const last = performed.at(-1)?.title || "load";
  return [
    ...state.originals.map(item => ["table", "source table", item.name, "retired", "load", "tuple_arity_reduction",
      `Dataset: ${item.dataset || "(unnamed)"}. Original table contains ${item.rows.length} rows.`]),
    ...performed.map(group => ["transformation", "", group.title, "", "", "completeness", group.domain ?
      group.indices.map(index => preparationRecords(state)[index].title).join(" · ") : preparationRecords(state)[group.indices[0]].description]),
    ["table", "", outputName, "retired", last, "tuple_arity_reduction", "The final tuples preserve the source occurrences."]
  ];
}

function workbookTable(heading, headings, rows) {
  return {heading, headings, rows};
}

function trajectoryDomainCatalogue(tables, pipeline) {
  const columns = tables.flatMap(item => item.columns.map(column =>
    [pipeline, trajectoryDatasetName(item), item.name, column.name, column.domain]));
  return [workbookTable("domains", ["domain_names"], [...new Set(columns.map(row => row[4]))].map(domain => [domain])),
    workbookTable("element_column_set_domain", ["pipeline_names", "dataset_names", "table_names", "column_names", "domain_names"], columns)];
}

function trajectoryDatasetName(item) {
  return item.dataset || (Array.isArray(item.columns) && typeof item.columns[0] === "object" && item.sourceIndex === undefined ? item.name.replace(/\.csv$/i, "") + "_dataset" : "");
}

function legacyBuildCatalogue(tables, pipeline, originalTables = tables) {
  const tableKey = ["pipeline_names", "dataset_names", "table_names"];
  const datasets = [...new Set([...originalTables, ...tables].map(trajectoryDatasetName))];
  return [workbookTable("pipelines", ["pipeline_names"], [[pipeline]]),
    workbookTable("datasets", tableKey.slice(0, 2), datasets.map(name => [pipeline, name])),
    workbookTable("tables", tableKey, tables.filter((item, i) => tables.findIndex(other => other.name === item.name && trajectoryDatasetName(other) === trajectoryDatasetName(item)) === i)
      .map(item => [pipeline, trajectoryDatasetName(item), item.name])),
    workbookTable("columns", [...tableKey, "column_names"], tables.flatMap(item => item.columns.map(column => [pipeline, trajectoryDatasetName(item), item.name, typeof column === "string" ? column : column.name])))];
}

function trajectoryCatalogueSnapshot(state, tables, steps, downstream, pipeline, finalTables) {
  if(isProformaState(state))return proformaLedger(state,pipeline,steps,downstream).tables;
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
    for (const domain of new Set(steps.filter(step => step.kind === "identifyCells").map(step => step.domain))) {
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
  return [...legacyBuildCatalogue([...active.values()], pipeline, state.originals),
    ...trajectoryDomainCatalogue(tables, pipeline)];
}

function trajectoryCatalogueChanges(before, after) {
  const changed = after.filter(table => JSON.stringify(table.rows) !== JSON.stringify(before.find(item => item.heading === table.heading)?.rows));
  return {before: changed.map(table => before.find(item => item.heading === table.heading) || {...table, rows: []}), after: changed};
}

function trajectoryStepCatalogueChanges(state, step, pipeline) {
  const index = preparationRecords(state).indexOf(step);
  return trajectoryCatalogueChanges(trajectoryCatalogueSnapshot(state, step.before, preparationRecords(state).slice(0, index), [], pipeline),
    trajectoryCatalogueSnapshot(state, step.after, preparationRecords(state).slice(0, index + 1), [], pipeline));
}

function trajectoryDownstreamCatalogueChanges(state, history, step, pipeline) {
  const index = history.indexOf(step);
  return trajectoryCatalogueChanges(trajectoryCatalogueSnapshot(state, state.tables, preparationRecords(state), history.slice(0, index), pipeline),
    trajectoryCatalogueSnapshot(state, state.tables, preparationRecords(state), history.slice(0, index + 1), pipeline));
}

function trajectoryResultModel(state, step, pipeline) {
  const tablesFor = tables => step.target ? [trajectoryTableView(tables[step.target.tableIndex])] :
    step.columnPushdown ? [trajectoryTableView(tables[step.columnPushdown.tableIndex])] : tables.map(trajectoryTableView);
  const referencePush=step.kind==="columnPushdown"&&step.reference;
  const before=referencePush?[workbookTable(step.reference.name,[step.reference.column],step.referenceValues.map(id=>[id]))]:tablesFor(step.before);
  const after=referencePush?[]:tablesFor(step.after);
  const catalogue = trajectoryStepCatalogueChanges(state, step, pipeline);
  if (step.kind === "reviewDomains") after.push(workbookTable("Column domains", ["dataset_names", "table_names", "column_names", "domain_names"],
    step.after.flatMap(item => item.columns.map(column => [item.dataset, item.name, column.name, column.domain]))));
  if (step.mapping) after.push(workbookTable(step.reference?.name||step.domain, [step.reference?.column||"bie_ids"], step.mapping.map(([id]) => [id])),
    workbookTable(step.reference?.mapping||step.domain+"_values", ["bie_ids", "values"], step.mapping));
  if (step.kind === "columnPushdown" || step.kind === "union" || step.kind === "columnNames") {
    const beforeRows = trajectoryMembershipRows(step.before);
    const afterRows = trajectoryMembershipRows(step.after);
    if (step.columnPushdown || beforeRows.length || afterRows.length) {
      if (!referencePush || beforeRows.length) before.push(workbookTable("cells_in_columns", ["cells", "columns"], beforeRows));
      after.push(workbookTable("cells_in_columns", ["cells", "columns"], afterRows));
    }
  }
  if(isProformaState(state)){
    // University C displays introduced-domain declarations in name-pushdown
    // results. Other catalogue changes belong in the phase inventory.
    if(["columnNames","tableNames","datasetNames"].includes(step.kind))
      after.push(...catalogue.after.filter(table=>["domains","element_column_set_domain"].includes(table.heading)));
    catalogue.before=[];
    catalogue.after=[];
  }else{
    before.push(...catalogue.before);
    after.push(...catalogue.after);
  }
  const label = step.target ? " — " + step.title.slice("Surfontologise ".length) : "";
  return {label:step.target ? step.title : "",
    sections:[{label:"Before"+label,tables:before},{label:"After"+label,tables:after}],
    catalogue};
}

function trajectoryBuildCatalogue(tables,pipeline) {
  return loadLedger(tables,pipeline).tables;
}
