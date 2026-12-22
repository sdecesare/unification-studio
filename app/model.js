"use strict";

const fullWorkflow="full-transformation";
const sharedWorkflow="shared-transformation";
const trajectoryWorkflow="domain-trajectory";

/** A source table has string column names and rows of source values.
 * A trajectory table has column-to-domain descriptors and cell records with provenance.
 * A table view has a heading, column headings, rows and optional original-value coordinates.
 * A transformation record contains its pattern identity and input/output carriers.
 */
function createRunState() {
  return {source:null,table:null,history:[],selection:null,activePattern:null,viewing:0,applySharedPattern:undefined};
}

const session = {
  run:createRunState(),
  project:{saved:undefined,draft:{sources:[],phases:[]},reviewing:false,checkpointChanged:false},
  ui:{completeness:null,captureScheduled:false},
  patterns:[],
  storageError:""
};

function resetRun() {
  session.run=createRunState();
  session.ui.completeness=null;
}

function currentProject() {
  return session.project.saved || session.project.draft;
}

function transformationRecord(kind, fields) {
  return {...fields, kind};
}

function tableView(heading, headings, rows, originals=[]) {
  return {heading, headings:[...headings], rows:rows.map(row=>[...row]), originals:originals.map(row=>[...row])};
}

function trajectoryTableView(item) {
  return tableView([item.dataset,item.name].filter(Boolean).join(" / "), item.columns.map(column=>column.name),
    item.rows.map(row=>row.map(cell=>cell.value)),
    item.rows.flatMap((row,r)=>row.flatMap((cell,c)=>cell.identified?[[r,c,cell.origin.value]]:[])));
}

// Presentation models are attached on creation; the renderer never has to
// reverse-engineer the values or original labels from generated DOM text.
const gridModels = new WeakMap();

function displayValue(value) {
  return value === "" ? "(empty)" : String(value ?? "");
}

function gridViewModel(title, columns, rows, options, resolveOriginal) {
  const originals=[];
  const displayRows=rows.map((values,r)=>values.map((value,c)=>{
    const kind=options.originals?.get(c);
    const original=kind && (options.resolveOriginal ? options.resolveOriginal(value,r,c) : resolveOriginal(value,kind));
    if (kind && original!==undefined) originals.push([r,c+(options.select?1:0),displayValue(original)]);
    return typeof value==="number"||typeof value==="boolean"?value:displayValue(value);
  }));
  return tableView(title,options.select?["Row",...columns]:columns,
    options.select?displayRows.map((row,i)=>[String(i+1),...row]):displayRows,originals);
}

function legacyPreparationKind(step) {
  if (step.patternId) return step.patternId;
  if (step.target || step.mapping) return "identifyCells";
  if (step.columnPushdown) return "columnPushdown";
  return {"Push down column names":"columnNames","Push down table names":"tableNames",
    "Push down dataset names":"datasetNames","Union":"union","Specify domains for introduced columns":"reviewDomains"}[step.title] || "legacy";
}

function ensureTransformationRecords(state, history=[]) {
  if (!state.records) {
    state.records=(state.steps || []).map(step=>transformationRecord(legacyPreparationKind(step),
      {...step,scope:"preparation",skipped:Boolean(step.skipped || step.description==="This pushdown was skipped.")}));
    state.records.push(...history.filter(step=>step.kind && !step.carried).map(step=>({...step,scope:"downstream"})));
    delete state.steps;
  }
  return state.records;
}

function preparationRecords(state) {
  return ensureTransformationRecords(state).filter(step=>step.scope==="preparation");
}

function addPreparationRecord(state, step) {
  const kind=legacyPreparationKind(step);
  ensureTransformationRecords(state).push(transformationRecord(kind,{...step,scope:"preparation",skipped:Boolean(step.skipped)}));
}

function replacePreparationRecords(state, records) {
  state.records=records.map(step=>transformationRecord(legacyPreparationKind(step),{...step,scope:"preparation"}));
}

function addDownstreamRecord(run, step) {
  if (run.source?.trajectory) {
    const recorded={...step,scope:"downstream"};
    ensureTransformationRecords(run.source.trajectory,run.history).push(recorded);
    run.history.push(recorded);
  } else run.history.push(step);
}

function downstreamTable(state) {
  const item=state.tables[0];
  return {name:item.name,columns:item.columns.map(column=>column.name),rows:item.rows.map(row=>row.map(cell=>cell.value))};
}

// The original downstream views use a synthetic history of value mappings and
// carried memberships. Derive it from the final preparation state and real
// downstream records instead of storing another execution history.
function downstreamHistory(state) {
  const item=state.tables[0];
  const table=downstreamTable(state);
  const history=item.columns.map((column,index)=>({column:index,before:table,after:table,
    mapping:new Map(state.maps.find(map=>map.domain===column.domain).entries),domain:column.domain}));
  if (state.inlineColumnPushdown) history.push(...item.columns.map((column,index)=>({
    kind:"pushdown",column:index,carried:true,title:"Push down "+column.name,
    rows:(column.pushedValues||[]).map(id=>[id,column.pushedPath || legacySourceColumnPath(table,column.name,index)])
  })));
  const downstream=ensureTransformationRecords(state).filter(step=>step.scope==="downstream");
  for(const step of downstream){
    if(step.kind==="identify-columns"){
      history.push(...step.columns.map(({column,path,id})=>({kind:"identify-column",column,path,id,projection:true})));
    }
    history.push(step);
  }
  return history;
}

// The run state for the phases after preparation, derived from a trajectory.
function downstreamRun(state) {
  const table=downstreamTable(state);
  return {table,
    source:{name:table.name,filename:table.name,trajectory:state,
      layout:{mode:"trajectory",tables:state.originals.map(item=>({name:item.name,dataset:item.dataset,rows:item.rows.length,columns:item.columns})),
        assignments:[],outputRows:table.rows.length}},
    history:downstreamHistory(state),selection:null,activePattern:null};
}

// The readable value behind an identifier, for the given run.
function resolveOriginalValue(run, id, kind) {
  if (kind === "column") {
    const step = run.history.find(item => item.kind === "identify-column" && item.id === id);
    return step && run.table.columns[step.column];
  }
  if (kind === "tuple") {
    const step = run.history.find(item => item.kind === "tuple-reduction");
    const index = step?.tuples.findIndex(([tuple]) => tuple === id);
    if (index >= 0) return step.before.rows[index].map(value => resolveOriginalValue(run, value, "value") ?? value).join(" | ");
    return undefined;
  }
  if (run.source?.trajectory) {
    for (const mapping of run.source.trajectory.maps) {
      const entry = mapping.entries.find(([, identifier]) => identifier === id);
      if (entry) return entry[0];
    }
  }
  const column = Number(/^C(\d+)-/.exec(id)?.[1]) - 1;
  const step = run.history.find(item => !item.kind && item.column === column);
  if (step) return [...step.mapping].find(([, identifier]) => identifier === id)?.[0];
}

function legacySourceColumnPath(table,name,column) {
  return "/"+[table.name,name].map(encodeURIComponent).join("/")+
    (table.columns.indexOf(name)!==table.columns.lastIndexOf(name)?"#"+(column+1):"");
}
