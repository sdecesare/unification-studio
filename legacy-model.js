"use strict";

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

function legacyTrajectoryDomains(tables, pieces) {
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
