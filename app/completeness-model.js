"use strict";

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

function sourceProvenance(step, columnIds, domainsByColumn, run, project) {
  const layout = run.source?.layout;
  const original = run.history.find(item => !item.kind)?.before;
  const loaded = project.sources;
  if (!layout || !original) return null;
  let origins;
  if (run.source?.trajectory) {
    origins = run.source.trajectory.tables[0].rows.map(row => row.map(cell => cell.origin));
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

function buildCompletenessModel(step,run,project) {
  if(isProformaState(run.source?.trajectory))return proformaCompletenessModel(step,run,project);
  const sourceName = step.before.name;
  const basename = sourceName.replace(/\.csv$/i, "");
  const finalTable = basename + "_tuples";
  const identifiers = run.history.filter(item => item.kind === "identify-column");
  const columnIds = new Map(identifiers.map(item => [item.column, item.id]));
  const memberships = run.history.filter(item => item.kind === "pushdown").flatMap(item =>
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
  const layout = run.source?.layout;
  const retired = [["table", layout?.mode === "kept" ? "source table" : "", sourceName, "retired",
    layout?.mode === "recomposed" ? "recompose" : layout?.mode === "kept" ? "load" : "surfontologise_column_cells",
    "tuple_arity_reduction", "The rows continue in " + finalTable + " and tuple_place_tuple_mapping."]];
  for (const item of run.history.filter(entry => !entry.kind)) {
    const name = step.before.columns[item.column];
    const unique = step.before.columns.indexOf(name) === step.before.columns.lastIndexOf(name);
    const domain = item.domain || (unique ? name : name + " [" + (item.column + 1) + "]");
    let mappingName = domain + "_values";
    while (usedNames.has(mappingName)) mappingName += "_values";
    usedNames.add(mappingName);
    assignments.push([sourceName, name, domain]);
    domainsByColumn.set(item.column, domain);
    if (!run.source?.trajectory || !data.some(entry => entry[0] === domain + "_values")) data.push([mappingName, values, [...item.mapping].map(([value, id]) => [id, value]),
      "reference object-to-value mapping", "surfontologise_column_cells", ["value"]]);
    retired.push(["table", "reference objects", domain, "retired", "surfontologise_column_cells",
      "column_pushdown", "The objects continue in element_object_set_column. The value mapping is retained."]);
  }
  const provenance = sourceProvenance(step, columnIds, domainsByColumn, run, project);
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
    ...(run.source?.trajectory ? trajectoryInventory(run.source.trajectory, sourceName) : layoutInventory(layout, sourceName)),
    ...metadata.map(([name, phase]) => retained(name, "", phase)),
    ...data.map(([name, , , kind, phase]) => retained(name, kind, phase)), ...retired];
  const catalogue=run.source?.trajectory ? trajectoryCatalogueSnapshot(run.source.trajectory,run.source.trajectory.tables,
    preparationRecords(run.source.trajectory),run.history,project.name||"pipeline",
    [...data.map(([name,columns])=>workbookTable(name,columns,[])),workbookTable("Places",["Place","Source column"],[])]) : null;
  return {data,inventory,catalogue,layout,provenance,basename,finalTable,assignments};
}

// The Completeness tables as table views, for the page, the graph, the saved
// pipeline and the workbook. Returns null for pipelines without a trajectory,
// whose catalogue is still assembled by the view.
function completenessTableViews(step, run, project) {
  const result = buildCompletenessModel(step, run, project);
  if (!result.catalogue) return null;
  const view = (title, columns, rows, options = {}) =>
    gridViewModel(title, columns, rows, options, (id, kind) => resolveOriginalValue(run, id, kind));
  const data = result.data.map(([name, columns, rows, , , kinds]) =>
    view(name, columns, rows, {originals: new Map(kinds.map((kind, column) => [column, kind]))}));
  const place = result.placeTable || {heading: "Places", headings: ["Place", "Source column"], rows: step.places};
  data.push(view(place.heading, place.headings, place.rows));
  const catalogue = result.catalogue.map(item => view(item.heading, item.headings, item.rows,
    item.heading === "tuple_place_tuple_mapping" ? {originals: new Map([[0, "tuple"], [1, "value"]])} : {}));
  const inventory = view("inventory", inventoryHeadings, result.inventory);
  return {result, tables: [...data, ...catalogue, inventory]};
}
