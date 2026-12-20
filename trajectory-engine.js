"use strict";

const trajectoryTitles = {columnNames: "Push down column names", tableNames: "Push down table names",
  datasetNames: "Push down dataset names", reviewDomains: "Specify domains for introduced columns", union: "Union"};

function columnAssignment(tableIndex, columnIndex, domain) {
  return {kind: "column", tableIndex, columnIndex, domain};
}

function trajectoryDomains(tables, assignments) {
  if (assignments.length && assignments.every(item => item.kind === "cells")) {
    return legacyTrajectoryDomains(tables, assignments);
  }
  const domains = tables.map(item => Array(item.columns.length).fill(null));
  for (const assignment of assignments) {
    const {kind, tableIndex, columnIndex, domain} = assignment;
    if (kind !== "column" || !Number.isInteger(tableIndex) ||
        !Number.isInteger(columnIndex) || !domains[tableIndex] ||
        columnIndex < 0 || columnIndex >= domains[tableIndex].length ||
        typeof domain !== "string" || !domain.trim()) {
      return {error: "Invalid column-to-domain assignment."};
    }
    if (domains[tableIndex][columnIndex] !== null) {
      return {error: "A column can belong to only one domain in this pipeline."};
    }
    domains[tableIndex][columnIndex] = domain;
  }
  for (const [tableIndex, item] of tables.entries()) {
    const missing = domains[tableIndex].indexOf(null);
    if (missing >= 0) {
      const name = [item.dataset, item.name, item.columns[missing]].filter(Boolean).join(" / ");
      return {error: "Assign the column " + name + " to a domain."};
    }
  }
  return {domains};
}

function columnAssignmentsFromDomains(domains, domainOrder = []) {
  const assignments = domains.flatMap((names, tableIndex) =>
    names.map((name, columnIndex) => columnAssignment(tableIndex, columnIndex, name)));
  if (domainOrder.length) {
    assignments.sort((left, right) => domainOrder.indexOf(left.domain) - domainOrder.indexOf(right.domain));
  }
  return assignments;
}

function trajectoryInput(tables, domains) {
  return tables.map((item, tableIndex) => ({name: item.name, dataset: item.dataset || "", sourceIndex: tableIndex,
    columns: item.columns.map((name, index) => ({name, domain: domains[tableIndex][index], datatype:datatypeOf(item,index)})),
    rows: item.rows.map((row, rowIndex) => row.map((value, column) => ({value, identified: false,
      origin: {dataset: item.dataset || "", table: item.name, kind: "cell", sourceRow: String(rowIndex + 1),
        sourceColumn: item.columns[column], columnNumber: String(column + 1), value}})))}));
}

function createCellTrajectory(tables, pieces, domains) {
  const initialDomains = [...new Set(pieces.map(piece => piece.domain))];
  const assignments = pieces.every(piece => piece.kind === "column")
    ? pieces : columnAssignmentsFromDomains(domains, initialDomains);
  return {originals: tables, pieces: assignments, tables: trajectoryInput(tables, domains),
    initialDomains, initialDone: 0, conformanceVersion:proformaVersion,referenceCarriers:Object.create(null),
    maps: [], records: [], stage: "columnNames", choices: {}, inlineColumnPushdown: true, structuralFirst: true, directUnpivot: true};
}

function pendingTrajectoryColumn(state) {
  if (!["initial", "additional"].includes(state.stage)) return undefined;
  const pending = state.tables.flatMap((item, tableIndex) => item.columns.flatMap((column, index) =>
    item.rows.some(row => !row[index].identified) ? [{tableIndex, column: index, domain: column.domain}] : []));
  const last = preparationRecords(state).at(-1);
  const activeDomain = last?.identificationStage === currentIdentificationStage(state) ? last.domain : undefined;
  const domain = (activeDomain && pending.find(target => target.domain === activeDomain)) ||
    (state.stage === "initial" && state.initialDomains?.map(name => pending.find(target => target.domain === name)).find(Boolean));
  return domain || pending[0];
}

function trajectoryColumnTitle(tables, target) {
  const item = tables[target.tableIndex];
  const scope = tables.length === 1 ? "" : [item.dataset, item.name].filter(Boolean).join(" / ") + " / ";
  return "Surfontologise " + scope + item.columns[target.column].name + " cells";
}

function trajectoryPushdownTitle(tables, target) {
  const item = tables[target.tableIndex];
  const scope = tables.length === 1 ? "" : [item.dataset, item.name].filter(Boolean).join(" / ") + " / ";
  return "Push down " + scope + item.columns[target.column].name;
}

function trajectoryColumnPath(item, index) {
  const name = item.columns[index].name;
  return "/" + [item.dataset, item.name, name].filter(Boolean).map(encodeURIComponent).join("/") +
    (item.columns.filter(column => column.name === name).length > 1 ? "#" + (index + 1) : "");
}

function trajectoryMembershipRows(tables) {
  return tables.flatMap(item => item.columns.flatMap((column, index) =>
    (column.pushedValues || []).map(id => [id, column.pushedPath || trajectoryColumnPath(item, index)])));
}

function pendingTrajectoryPushdown(state) {
  if (!["earlyColumnPushdown", "additionalColumnPushdown"].includes(state.stage)) return undefined;
  for (const [tableIndex, item] of state.tables.entries()) {
    const column = item.columns.findIndex((field, index) => {
      const cells = item.rows.map(row => row[index]);
      return cells.every(cell => cell.identified) && (!field.pushedValues || cells.some(cell => !field.pushedValues.includes(cell.value)));
    });
    if (column >= 0) return {tableIndex, column};
  }
}

function advanceTrajectoryStage(state) {
  if (state.plan) { advanceComposedPlan(state); return; }
  if (state.stage === "initial" && !pendingTrajectoryColumn(state)) {
    state.stage = state.inlineColumnPushdown ? "earlyColumnPushdown" : "columnNames";
  }
  if (state.stage === "earlyColumnPushdown" && !pendingTrajectoryPushdown(state)) {
    state.stage = "columnNames";
  }
  if (state.stage === "columnNames" && !repeatedDomainGroups(state.tables).length) {
    state.stage = "tableNames";
  }
  if (state.stage === "tableNames" && !state.structuralFirst && state.tables.every(item => item.originalName)) {
    state.stage = "datasetNames";
  }
  if (state.stage === "datasetNames" && state.tables.every(item => !item.dataset)) {
    state.stage = "union";
  }
  if (state.stage === "reviewDomains") state.stage = "union";
  if (state.stage === "union" && state.tables.length === 1) {
    state.stage = "additional";
  }
  if (state.stage === "additional" && !pendingTrajectoryColumn(state)) {
    state.stage = state.inlineColumnPushdown ? "additionalColumnPushdown" : "downstream";
  }
  if (state.stage === "additionalColumnPushdown" && !pendingTrajectoryPushdown(state)) {
    state.stage = "downstream";
  }
}

function nextTrajectoryTitle(state) {
  if (state.stage === "blocked") return "Resolve trajectory";
  const target = pendingTrajectoryColumn(state);
  if (target) return trajectoryDomainTitle(state, state.stage, target.domain);
  const pushdown = pendingTrajectoryPushdown(state);
  if (pushdown) return trajectoryPushdownTitle(state.tables, pushdown);
  return trajectoryTitles[state.stage] || (state.inlineColumnPushdown ? "Surfontologise columns" : "Column pushdown");
}

function trajectoryDomainTitle(state, stage, domain) {
  const added = !state.structuralFirst && stage === "additional" && state.initialDomains?.includes(domain);
  return "Surfontologise " + (added ? "new " : "") + "column cells – " + domain;
}

function trajectoryPhaseGroups(state, includePending = false) {
  const groups = [];
  const domains = new Map();
  const groupFor = (stage, domain) => {
    const key = JSON.stringify([stage, domain]);
    if (!domains.has(key)) {
      const group = {title: trajectoryDomainTitle(state, stage, domain), domain, stage, indices: []};
      domains.set(key, group);
      groups.push(group);
    }
    return domains.get(key);
  };
  preparationRecords(state).forEach((step, index) => {
    if (step.kind === "identifyCells" && step.target && step.identificationStage) groupFor(step.identificationStage, step.domain).indices.push(index);
    else groups.push({title: step.title, indices: [index]});
  });
  if (includePending && state.stage !== "downstream") {
    const target = pendingTrajectoryColumn(state);
    if (target) groupFor(currentIdentificationStage(state), target.domain).pending = target;
    else groups.push({title: nextTrajectoryTitle(state), indices: [], pending: true});
  }
  return groups;
}

function trajectoryIdentify(state, target) {
  const {domain, tableIndex, column} = target;
  let mapping = state.maps.find(item => item.domain === domain);
  if (!mapping) {
    mapping = {domain, entries: []};
    state.maps.push(mapping);
  }
  const prefix = "C" + (state.maps.indexOf(mapping) + 1) + "-";
  const ids = new Map(mapping.entries);
  state.tables = state.tables.map((item, index) => index !== tableIndex ? item : ({...item, rows: item.rows.map(row => row.map((cell, position) => {
    if (position !== column || cell.identified) return cell;
    if (!ids.has(cell.value)) ids.set(cell.value, prefix + String(ids.size + 1).padStart(2, "0"));
    return {...cell, value: ids.get(cell.value), identified: true};
  }))}));
  mapping.entries = [...ids];
  return mapping.entries.map(([value, id]) => [id, value]);
}

function recordTrajectoryDomain(state) {
  const target = pendingTrajectoryColumn(state);
  if (!target) return;
  const domain = target.domain;
  const identificationStage = currentIdentificationStage(state);
  const planIndex=state.planCursor;
  const title = trajectoryColumnTitle(state.tables, target);
  const before = state.tables;
  const mapping = trajectoryIdentify(state, target);
  const reference=isProformaState(state)?referenceCarrier(state,domain):null;
  if (identificationStage === "initial") state.initialDone++;
  addPreparationRecord(state,{title, before, after: state.tables,
    description: "Surfontologise the cells in this column using the " + domain + " domain. Equal domain values reuse identifiers already assigned in earlier columns.", mapping, domain, target, identificationStage, ...(reference?{reference}:{}), patternId:"identifyCells", planIndex});
  advanceTrajectoryStage(state);
}

function recordTrajectoryPushdown(state) {
  const target = pendingTrajectoryPushdown(state);
  if (!target) return;
  const before = state.tables;
  const item = before[target.tableIndex];
  const field=item.columns[target.column];
  const reference=isProformaState(state)?referenceCarrier(state,field.domain):null;
  const values=reference?state.maps.find(map=>map.domain===field.domain).entries.map(([,id])=>id):[...new Set(item.rows.map(row=>row[target.column].value))];
  const pushedPath=reference?referenceColumnPath(reference):undefined;
  state.tables = before.map((carrier, index) => index !== target.tableIndex ? carrier : {...carrier,
    columns: carrier.columns.map((column, position) => position === target.column ?
      {...column, pushedValues: [...new Set([...(column.pushedValues || []), ...values])], ...(pushedPath?{pushedPath}:{})} : column)});
  addPreparationRecord(state,{title: trajectoryPushdownTitle(before, target), before, after: state.tables, columnPushdown: target,
    patternId:"columnPushdown",planIndex:state.planCursor, ...(reference?{reference,referenceValues:values}:{}),
    description: reference?"Push down the reference objects table column as a catalogue path and retire its carrier. The source table stays intact.":"Relate the objects in this column to its column name. The original table stays intact."});
  advanceTrajectoryStage(state);
}

function nameEntry(item, value, kind, column = "", number = "") {
  return {value, identified: false, origin: {dataset: item.dataset, table: item.originalName || item.name, kind,
    sourceRow: "", sourceColumn: column, columnNumber: number, value}};
}

function repeatedDomainGroups(tables) {
  return tables.flatMap((item, tableIndex) => [...new Set(item.columns.map(column => column.domain))].map(domain => ({
    tableIndex, domain, columns: item.columns.flatMap((column, index) => column.domain === domain ? [index] : [])
  })).filter(group => group.columns.length > 1));
}

function pushColumnNames(tables, selections, headerDomain, valueName, nameColumn = headerDomain, directUnpivot = false) {
  return tables.flatMap((item, tableIndex) => {
    const choice = selections.find(group => group.tableIndex === tableIndex);
    if (!choice) return [item];
    const rest = item.columns.map((_, index) => index).filter(index => !choice.columns.includes(index));
    const parts = choice.columns.map(index => ({...item, originalName: item.originalName || item.name, name: `${item.name} / ${item.columns[index].name}`,
      columns: [...rest.map(i => item.columns[i]), {...item.columns[index], name: valueName || choice.domain, domain: choice.domain},
        {name: nameColumn, domain: headerDomain, datatype:"string"}], rows: item.rows.map(row => [...rest.map(column => row[column]), row[index],
        nameEntry(item, item.columns[index].name, "column header", item.columns[index].name, String(row[index].origin.columnNumber || index + 1))])}));
    if (!directUnpivot) return parts;
    const valueColumn = parts[0].columns[rest.length];
    const pushedValues = [...new Set(parts.flatMap(part => part.columns[rest.length].pushedValues || []))];
    const columns = [...rest.map(i => item.columns[i]), pushedValues.length ? {...valueColumn, pushedValues} : valueColumn,
      {name: nameColumn, domain: headerDomain, datatype:"string"}];
    return [{...item, columns, rows: parts.flatMap(part => part.rows)}];
  });
}

function pushCarrierNames(tables, indices, domain, kind, nameColumn = domain) {
  return tables.map((item, index) => indices.includes(index) ? {...item,
    columns: [...item.columns, {name: nameColumn, domain, datatype:"string"}], rows: item.rows.map(row => [...row,
      nameEntry(item, kind === "table name" ? item.originalName || item.name : item.dataset, kind)])} : item);
}

function unionTrajectory(tables) {
  const first = tables[0];
  const domains = first.columns.map(column => column.domain);
  const same = tables.every(item => item.columns.length === domains.length &&
    new Set(item.columns.map(column => column.domain)).size === domains.length && domains.every(domain => item.columns.some(column => column.domain === domain)));
  if (!same && tables.length > 1) return null;
  if (tables.length === 1) return tables;
  return [{name: "unified.csv", dataset: "", columns: first.columns.map(column => {
    const matching = tables.map(item => item.columns.find(field => field.domain === column.domain));
    return matching.some(field => field.pushedValues) ? {...column, pushedValues: [...new Set(matching.flatMap(field => field.pushedValues || []))]} : column;
  }),
    rows: tables.flatMap(item => {const order = domains.map(domain => item.columns.findIndex(column => column.domain === domain));
      return item.rows.map(row => order.map(column => row[column]));})}];
}

function trajectoryPatternConfig(state) {
  return {operation: trajectoryWorkflow, columns: state.originals.map(item => item.columns),
    directUnpivot: Boolean(state.directUnpivot),
    domains: trajectoryDomains(state.originals, state.pieces).domains,
    domainOrder: state.initialDomains, choices: state.choices,
    ...(state.plan ? {plan:state.plan, planRuns:state.planRuns} : {}),
    phases: ["Load CSV", "Build catalogue", "Specify domains", ...trajectoryPhaseGroups(state).map(group => group.title),
      ...(state.inlineColumnPushdown ? [] : ["Column pushdown"]), "Surfontologise columns", "Tuple arity reduction", "Completeness"]};
}

function trajectoryStepSkipped(step) {
  return step.skipped ||
    (step.kind === "union" && step.before?.length === 1 && step.after?.length === 1);
}
