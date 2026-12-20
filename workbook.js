"use strict";

function trajectoryWorkbookSheets(project, completeness, trajectory, history = []) {
  if (isProformaState(trajectory)) return proformaWorkbookSheets(project, completeness, trajectory, history);
  const sheets = [];
  const add = (title, sections, description = "", blocks) => sheets.push({title, sections, description, blocks});
  const section = (label, tables) => ({label, tables});
  const sources = trajectory?.originals || project.sources || [];
  const sourceTables = sources.map(item => workbookTable([item.dataset, item.name].filter(Boolean).join(" / "), item.columns, item.rows));
  const recorded = new Map();
  const skipped = new Set((trajectory ? preparationRecords(trajectory) : []).filter(step => trajectoryStepSkipped(step) &&
    !preparationRecords(trajectory).some(other => other.title === step.title && !trajectoryStepSkipped(other))).map(step => step.title));
  for (const phase of project.phases || []) {
    if (phase.heading === "Completeness" || !phase.sections?.some(item => item.tables.length)) continue;
    if (phase.description === "This pushdown was skipped." || phase.description === "One table remains. No union is needed.") {
      skipped.add(phase.heading);
      continue;
    }
    const previous = recorded.get(phase.heading);
    const hasAfter = phase.sections.some(item => item.label?.startsWith("After"));
    if (!previous || hasAfter || !previous.sections.some(item => item.label?.startsWith("After"))) recorded.set(phase.heading, phase);
  }
  if (sourceTables.length) add("Load", [section("", sourceTables)], "Load the original source tables.");
  if (trajectory) {
    const pipeline = project.name || "pipeline";
    sheets.push(buildCataloguePhase(sources,pipeline));
    const domains = trajectoryDomains(sources, trajectory.pieces).domains;
    add("Specify domains", [section("Source tables", sourceTables), section("Domain assignments", [
      workbookTable("domains", ["domain_names"], [...new Set(domains.flat())].map(domain => [domain])),
      workbookTable("element_column_set_domain", ["pipeline_names", "dataset_names", "table_names", "column_names", "domain_names"],
        sources.flatMap((item, i) => item.columns.map((name, j) => [pipeline, item.dataset || "", item.name, name, domains[i][j]])))
    ])], "Record the designer's domain assignments without changing the source tables.");
    for (const group of trajectoryPhaseGroups(trajectory)) {
      const steps = group.indices.map(index => preparationRecords(trajectory)[index]).filter(step => !trajectoryStepSkipped(step));
      if (!steps.length) continue;
      const blocks = steps.map(step => trajectoryResultModel(trajectory,step,pipeline));
      add(group.title, blocks.flatMap(block => block.sections), group.domain ?
        "Surfontologise individual columns using a shared " + group.domain + " identifier mapping." : steps[0].description, blocks);
    }
  }
  const pushed = [];
  const identified = [];
  for (const step of history || []) {
    if (!step.kind) continue;
    const catalogue = trajectory ? trajectoryDownstreamCatalogueChanges(trajectory, history, step, project.name || "pipeline") : {before: [], after: []};
    if (step.kind === "pushdown") {
      const domain = history.find(item => !item.kind && item.column === step.column)?.domain || step.title.slice("Push down ".length);
      const before = [workbookTable(domain, ["bie_ids"], step.rows.map(([id]) => [id]))];
      if (pushed.length) before.push(workbookTable("cells_in_columns", ["cells", "columns"], [...pushed]));
      pushed.push(...step.rows);
      if (trajectory && !step.carried) add(step.title, [section("Before", [...before, ...catalogue.before]), section("After", [workbookTable("cells_in_columns", ["cells", "columns"], [...pushed]), ...catalogue.after])],
        "Relate the domain objects to the source column. The value mapping remains retained.");
    } else if (step.kind === "identify-column") {
      const rows = history.find(item => item.kind === "pushdown" && item.column === step.column)?.rows || [];
      identified.push([step.id, step.path]);
      if (trajectory) add(step.title, [section("Before", [workbookTable("cells_in_columns", ["cells", "columns"], rows), ...catalogue.before]), section("After", [
        workbookTable("cells_in_columns", ["cells", "columns"], rows.map(([id]) => [id, step.id])),
        workbookTable("column_objects", ["column_objects"], identified.map(([id]) => [id])),
        workbookTable("column_objects_values", ["bie_ids", "values"], [...identified]),
        ...(identified.length === trajectory.tables[0].columns.length ? [workbookTable("element_object_set_column", ["objects", "columns"],
          history.filter(item => item.kind === "pushdown").flatMap(item => item.rows.map(([value]) => [value, history.find(entry => entry.kind === "identify-column" && entry.column === item.column).id])))] : []), ...catalogue.after
      ])], "Give the source column its own object identifier.");
    } else if (step.kind === "tuple-reduction" && trajectory) {
      const item = trajectory.tables[0];
      const tupleName = completeness.find(table => table.headings.length === 1 && table.headings[0] === "tuples")?.heading || step.before.name + "_tuples";
      add(step.title, [section("Before", [workbookTable([item.dataset, item.name].filter(Boolean).join(" / "), step.before.columns, step.before.rows), ...catalogue.before]), section("After", [
        workbookTable(tupleName, ["tuples"], step.tuples),
        workbookTable("tuple_place_tuple_mapping", ["tuples", "objects", "places"], step.mapping),
        workbookTable("Places", ["Place", "Source column"], step.places),
        ...completeness.filter(table => table.heading === "object_source_provenance"), ...catalogue.after
      ])], "Replace each source row with a tuple identifier and record its objects and places.");
    }
  }
  if (!trajectory) for (const [title, phase] of recorded) {
    if (!skipped.has(title) && (!sourceTables.length || !["Load CSV", "Loaded table", "Loaded tables"].includes(title))) add(title, phase.sections, phase.description);
  }
  const finalInventory = completeness.find(table => table.heading === "inventory");
  add("Completeness", [section("", completeness.filter(table => table.heading !== "inventory"))], "Shows the final active tables and catalogue.");
  workbookPhaseInventories(sheets);
  if (finalInventory) {
    sheets.at(-1).inventory = {...finalInventory, rows: finalInventory.rows.filter(row => row[0] !== "transformation" || !skipped.has(row[2]))};
  }
  return sheets;
}

function workbookPhaseInventories(sheets) {
  const active = new Map();
  const catalogue = new Set(["pipelines", "datasets", "tables", "columns", "domains", "element_column_set_domain"]);
  const phaseName = title => title.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/_$/, "");
  const kind = table => catalogue.has(table.heading) ? "" : table.headings[0] === "tuples" && table.headings.length === 1 ? "reference tuples" :
    table.headings[0] === "bie_ids" ? (table.headings.length === 1 ? "reference objects" : "reference object-to-value mapping") : "";
  let previous = "";
  for (const sheet of sheets) {
    const phase = phaseName(sheet.title);
    if (sheet.metadata&&sheet.inventory) {
      for (const row of sheet.inventory.rows.filter(row=>row[0]==="catalogue table")) {
        active.set(row[2],{kind:"",phase:row[4]});
      }
      previous=phase;
      continue;
    }
    const before = sheet.sections.filter(section => section.label.startsWith("Before")).flatMap(section => section.tables);
    const after = sheet.sections.filter(section => !section.label.startsWith("Before")).flatMap(section => section.tables);
    const displayed = new Set([...before, ...after].map(table => table.heading));
    const retained = new Set(after.map(table => table.heading));
    const updated = new Set(after.filter(table => catalogue.has(table.heading) && before.some(input =>
      input.heading === table.heading && JSON.stringify(input.rows) !== JSON.stringify(table.rows))).map(table => table.heading));
    const retired = [];
    for (const table of before) {
      if (retained.has(table.heading)) continue;
      const prior = active.get(table.heading);
      active.delete(table.heading);
      retired.push(["table", prior?.kind || kind(table), table.heading, "retired", prior?.phase || previous, phase, "Input carrier replaced by this transformation."]);
    }
    const registryBefore = before.find(table => table.heading === "tables");
    const registryAfter = after.findLast(table => table.heading === "tables");
    if (registryBefore && registryAfter) {
      const namesAfter = new Set(registryAfter.rows.map(row => row[2]));
      for (const name of new Set(registryBefore.rows.map(row => row[2]))) {
        if (namesAfter.has(name) || !active.has(name) || retained.has(name)) continue;
        const prior = active.get(name);
        active.delete(name);
        retired.push(["table", prior.kind, name, "retired", prior.phase, phase, "The table was retired in the catalogue."]);
      }
    }
    for (const table of after) {
      const prior = active.get(table.heading);
      active.set(table.heading, {kind: prior?.kind || kind(table), phase: prior?.phase || phase});
    }
    const rows = [["transformation", "", phase, "", previous, "", sheet.description || sheet.title],
      ...[...active].map(([name, info]) => ["table", info.kind, name, "retained", info.phase,
        displayed.has(name) ? phase : "none", updated.has(name) ? "Catalogue rows updated on this worksheet." : displayed.has(name) ? "Shown on this worksheet." : "Retained from an earlier transformation."]),
      ...retired];
    sheet.inventory = workbookTable("inventory", ["carrier_kinds", "table_kinds", "carrier_names", "statuses", "input_from_transformations", "last_shown_on", "notes"], rows);
    previous = phase;
  }
}

function workbookXmlEscape(value) {
  return String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function workbookColumn(index) {
  let letter = "";
  for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) letter = String.fromCharCode(65 + (n - 1) % 26) + letter;
  return letter;
}

function workbookWorksheet(sheet) {
  const rows = [];
  const widths = [];
  const heights = new Map();
  function write(rowIndex, colIndex, contents, style = 0) {
    rows[rowIndex] ||= [];
    contents.forEach((value, offset) => {
      const column = colIndex + offset;
      const text = String(value ?? "");
      const address=workbookColumn(column)+(rowIndex+1);
      rows[rowIndex][column] = typeof value==="number"&&Number.isFinite(value)
        ? `<c r="${address}" s="${style}" t="n"><v>${value}</v></c>`
        : typeof value==="boolean" ? `<c r="${address}" s="${style}" t="b"><v>${value?1:0}</v></c>`
        : `<c r="${address}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${workbookXmlEscape(text)}</t></is></c>`;
      widths[column] = Math.max(widths[column] || 10, Math.min(55, text.length + 3));
    });
  }
  write(0, 0, ["# SC", sheet.metadata ? "metadata" : "data"], 1);
  let bottom = 2;
  if (sheet.metadata) {
    write(bottom, 0, ["## PL", sheet.pipeline], 1);
    bottom += 2;
  }
  for (const block of sheet.blocks || [{sections: sheet.sections}]) {
    if (block.label) write(bottom++, 0, [block.label], 2);
    let col = 0;
    let end = bottom;
    for (const section of block.sections) {
      let row = bottom;
      if (section.label) write(row++, col, [section.label], 2);
      for (const table of section.tables) {
        write(row++, col, ["=> TB", table.heading], 2);
        write(row++, col, table.headings, 1);
        for (const values of table.rows) write(row++, col, values);
        row++;
      }
      end = Math.max(end, row);
      col += Math.max(2, ...section.tables.map(table => table.headings.length)) + 1;
    }
    bottom = end;
  }
  if (sheet.inventory) {
    write(bottom++, 0, ["# SC", "process"], 1);
    bottom++;
    write(bottom++, 0, ["=> TB", sheet.inventory.heading], 2);
    write(bottom++, 0, sheet.inventory.headings, 1);
    for (const values of sheet.inventory.rows) {
      const notes=sheet.inventory.headings.indexOf("notes");
      if(notes===values.length-1&&notes>=0){
        write(bottom,0,values.slice(0,notes));
        write(bottom,notes,[values[notes]],3);
        const text=String(values[notes]??"");
        if(text.length){
          widths[notes]=55;
          // Conservative height for wrapped notes, including long catalogue paths.
          heights.set(bottom,Math.min(409,15*Math.max(1,Math.ceil(text.length/42))));
        }
        bottom++;
      }else write(bottom++,0,values);
    }
  }
  const columns = widths.map((width, i) => width ? `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>` : "").join("");
  const data = rows.map((cells, i) => cells ? `<row r="${i + 1}"${heights.has(i)?` ht="${heights.get(i)}" customHeight="1"`:""}>${cells.join("")}</row>` : "").join("");
  return `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${data}</sheetData></worksheet>`;
}

function workbookZip(files) {
  const encoder = new TextEncoder();
  const crcTable = Array.from({length: 256}, (_, i) => {
    let crc = i;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xEDB88320 ^ (crc >>> 1) : crc >>> 1;
    return crc >>> 0;
  });
  const chunks = [], directory = [];
  let offset = 0, directorySize = 0;
  for (const [name, text] of files) {
    const filename = encoder.encode(name), bytes = encoder.encode(text);
    let crc = 0xFFFFFFFF;
    for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
    crc = (crc ^ 0xFFFFFFFF) >>> 0;
    const header = new Uint8Array(30), local = new DataView(header.buffer);
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true);
    local.setUint16(12, 33, true); local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true); local.setUint32(22, bytes.length, true); local.setUint16(26, filename.length, true);
    chunks.push(header, filename, bytes);
    const record = new Uint8Array(46), central = new DataView(record.buffer);
    central.setUint32(0, 0x02014b50, true); central.setUint16(4, 20, true); central.setUint16(6, 20, true);
    central.setUint16(14, 33, true); central.setUint32(16, crc, true); central.setUint32(20, bytes.length, true);
    central.setUint32(24, bytes.length, true); central.setUint16(28, filename.length, true); central.setUint32(42, offset, true);
    directory.push(record, filename);
    offset += header.length + filename.length + bytes.length;
    directorySize += record.length + filename.length;
  }
  const end = new Uint8Array(22), final = new DataView(end.buffer);
  final.setUint32(0, 0x06054b50, true); final.setUint16(8, files.length, true); final.setUint16(10, files.length, true);
  final.setUint32(12, directorySize, true); final.setUint32(16, offset, true);
  return new Blob([...chunks, ...directory, end], {type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
}

function createTrajectoryWorkbook(sheets) {
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRel = "http://schemas.openxmlformats.org/package/2006/relationships";
  const files = [];
  const names = sheets.map((sheet, i) => {
    const prefix = i === sheets.length - 1 ? "T99 - " : `T${String(i + 1).padStart(2, "0")} - `;
    return prefix + sheet.title.replace(/[\\/:*?\[\]]/g, " ").slice(0, 31 - prefix.length);
  });
  files.push(["[Content_Types].xml", `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`]);
  files.push(["_rels/.rels", `<Relationships xmlns="${packageRel}"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  files.push(["xl/workbook.xml", `<workbook xmlns="${main}" xmlns:r="${rel}"><sheets>${names.map((name, i) => `<sheet name="${workbookXmlEscape(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`]);
  files.push(["xl/_rels/workbook.xml.rels", `<Relationships xmlns="${packageRel}">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`]);
  files.push(["xl/styles.xml", `<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><color rgb="FFFFFFFF"/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF195940"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF52645D"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  sheets.forEach((sheet, i) => files.push([`xl/worksheets/sheet${i + 1}.xml`, workbookWorksheet(sheet)]));
  return workbookZip(files);
}


function proformaWorkbookSheets(project, completeness, state, history) {
  const pipeline = project.name || "pipeline";
  const sheets = [];
  const section = (label,tables) => ({label,tables});
  const sources = state.originals;
  sheets.push(loadPhase(sources,pipeline));
  sheets.push(buildCataloguePhase(sources,pipeline));
  sheets.push(specifyDomainsPhase(sources,state.pieces,pipeline));
  const records=preparationRecords(state);
  for(const group of trajectoryPhaseGroups(state)) {
    const phase=proformaPreparationPhase(state,group,pipeline);
    if(phase)sheets.push(phase);
  }
  for(const step of history) {
    if(!["identify-columns","tuple-reduction"].includes(step.kind)) continue;
    sheets.push(proformaDownstreamModel(state,step,history,project));
  }
  if(completeness.length) {
    const ledger=proformaLedger(state,pipeline,records,history);
    const tables=completeness.filter(table=>table.heading!=="inventory");
    const description="Shows every active data and catalogue table.";
    sheets.push({title:"Completeness",sections:[section("",tables)],description,proforma:true,
      inventory:completeness.find(table=>table.heading==="inventory")||proformaInventory(ledger,"completeness",description,tables.map(table=>table.heading),true)});
  }
  return sheets;
}
