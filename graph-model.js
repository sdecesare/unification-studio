"use strict";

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


function buildCompletenessGraphModel(tables,selectedHeading="",focused=false,selectedNode) {
  const readableIds = new Map();
  for (const table of tables) {
    for (const [row, column, readable] of table.originals) {
      readableIds.set(table.rows[row][column], readable);
    }
  }
  const places = new Map(tables.find(table => ["column_to_generic_place_mapping","Places"].includes(table.heading))?.rows || []);
  const outputColumns = new Set(places.values());

  function fieldNode(table, column, value, row) {
    const field = table.headings[column];
    let type = table.heading + "." + field;
    let key = value;
    let label = value;
    if (["tuples", "objects", "bie_ids", "column_objects"].includes(field) || (table.heading.endsWith("_tuples")&&field===table.heading) ||
        (["element_object_set_column","cells_in_columns"].includes(table.heading) && field === "columns") || (table.heading==="cells_in_columns"&&field==="cells")) {
      type = "identifier";
      if (readableIds.has(value)) label = readableIds.get(value) + " · " + value;
    } else if (field === "places" || field === "Place" || field==="generic_places") {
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
    } else if (field === "Source column" || (table.heading==="column_to_generic_place_mapping"&&field==="columns") ||
        (table.heading === "column_objects_values" && field === "values") ||
        (field === "column_names" && table.heading === "element_column_set_domain" && outputColumns.has(value))) {
      type = "source-column";
      if (table.heading === "column_objects_values") key = readableIds.get(row[0]) || value;
    } else if (field === "column_names") {
      type = "column";
      key = JSON.stringify([row[2], value]);
      label = row[2] + "." + value;
    }
    return {id: JSON.stringify([type, key]), label: label === "" || label == null ? "(blank)" : String(label), type};
  }


    const selected = tables.filter(table => !selectedHeading || table.heading === selectedHeading);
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

  return {selected,tableNodes,rowNodes,valueNodes,edges};
}
