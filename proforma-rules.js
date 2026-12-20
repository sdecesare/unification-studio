"use strict";

const proformaVersion=4;
const genericDomainNames=["tuples","objects","places","place1","place2","place3","place4","place5","place6"];
const catalogueNames=["domains","pipelines","datasets","child_data_parent_dataset","tables","columns","element_column_set_domain","tuple_place_tuple_mapping","table_kinds","object_tables","object_columns","element_table_set_table_kind","surfontologisations","pushdowns","tuple_arity_reductions"];
const isProformaState=state=>state?.conformanceVersion===proformaVersion;

function inferDatatype(values) {
  const present=values.filter(value=>value!==""&&value!==null&&value!==undefined).map(String);
  if(!present.length)return "string";
  // Preserve leading zeros and integers outside JavaScript's exact range.
  if(present.every(value=>/^(?:0|-?[1-9]\d*)$/.test(value)&&Number.isSafeInteger(Number(value))))return "integer";
  if(present.every(value=>/^-?(?:0|[1-9]\d*)\.\d+$/.test(value)&&Number.isFinite(Number(value))))return "number";
  if(present.every(value=>value==="true"||value==="false"))return "boolean";
  return "string";
}
function datatypeOf(item,index) {
  const column=item.columns[index];
  return typeof column==="object" ? column.datatype||inferDatatype(item.rows.map(row=>row[index]?.origin?.value)) :
    item.columnTypes?.[index]||inferDatatype(item.rows.map(row=>row[index]));
}
function typedValue(value,type) {
  if(value===""||value==null)return "";
  if(type==="integer"&&/^(?:0|-?[1-9]\d*)$/.test(String(value))&&Number.isSafeInteger(Number(value)))return Number(value);
  if(type==="number"&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(String(value))&&Number.isFinite(Number(value)))return Number(value);
  if(type==="boolean"&&(value==="true"||value==="false"||typeof value==="boolean"))return value===true||value==="true";
  return String(value);
}
function sourceColumnTypes(rows,width,overrides=[]) {
  return Array.from({length:width},(_,index)=>overrides[index]||inferDatatype(rows.map(row=>row[index])));
}
function datasetPath(name){return "/"+(name?encodeURIComponent(name)+"/":"");}
function referenceDataset(state) {
  const datasets=[...new Set(state.originals.map(item=>item.dataset||""))];
  // Shared reference tables in a federation have a dedicated dataset.
  if(datasets.length===1)return datasets[0];
  let name="reference";while(datasets.includes(name))name+="_";
  return name;
}
function referenceCarrier(state,domain) {
  if(Object.hasOwn(state.referenceCarriers||{},domain))return state.referenceCarriers[domain];
  const used=new Set([...catalogueNames,...state.originals.map(item=>item.name),
    ...state.tables.map(item=>item.name),"column_objects","column_objects_values","cells_in_columns","column_to_generic_place_mapping","object_source_provenance",
    ...Object.values(state.referenceCarriers||{}).flatMap(item=>[item.name,item.mapping])]);
  let name=domain,mapping=domain+"_values";
  while(used.has(name)||used.has(mapping)){name+="_objects";mapping=name+"_values";}
  const carrier={dataset:referenceDataset(state),name,column:name,mapping};
  Object.defineProperty(state.referenceCarriers ||= Object.create(null),domain,{value:carrier,enumerable:true,writable:true,configurable:true});
  return carrier;
}
function referenceColumnPath(carrier){return datasetPath(carrier.dataset)+[carrier.name,carrier.column].map(encodeURIComponent).join("/");}
function referencePushdownIssue(state) {
  if(!isProformaState(state))return "";
  if(state.tables.length!==1)return "PF02 consumes a reference table. Complete structural transformations and union before reference-column pushdown.";
  if(new Set(state.tables[0].columns.map(column=>column.domain)).size!==state.tables[0].columns.length)
    return "PF02 requires an unambiguous reference carrier for each final column. Unpivot or specify distinct domains before pushdown.";
  return "";
}
function proformaColumnIdentification(state) {
  const before=trajectoryMembershipRows(state.tables);
  const idByPath=new Map();
  for(const [,value] of before)if(!idByPath.has(value))idByPath.set(value,"COL-"+(idByPath.size+1));
  const mapping=[...idByPath].map(([value,id])=>[id,value]);
  const columns=state.tables[0].columns.map((field,index)=>({column:index,path:field.pushedPath,id:idByPath.get(field.pushedPath)}));
  if(columns.some(field=>!field.id))throw Error("A column was not pushed down as a reference carrier.");
  return {kind:"identify-columns",title:"Surfontologise columns",beforeRows:before,
    afterRows:before.map(([cell,value])=>[cell,idByPath.get(value)]),mapping,columns};
}
