"use strict";

const catalogueSchemas={
  domains:["domain_names"],
  pipelines:["pipeline_names","constructed_on","retired_on"],
  datasets:["pipeline_names","dataset_paths","dataset_names","dataset_titles","dataset_descriptions","constructed_on","retired_on"],
  child_data_parent_dataset:["pipeline_names","parent_dataset_paths","child_kinds","child_names","child_ordinals","constructed_on","retired_on"],
  tables:["pipeline_names","dataset_paths","table_names","constructed_on","retired_on"],
  columns:["pipeline_names","dataset_paths","table_names","column_names","datatype_names","constructed_on","retired_on"],
  element_column_set_domain:["pipeline_names","dataset_paths","table_names","column_names","domain_names","constructed_on","retired_on"],
  tuple_place_tuple_mapping:["tuples","objects","places"],
  table_kinds:["table_kind_names","super_kind_names"],
  object_tables:["pipeline_names","dataset_paths","table_names","constructed_on","retired_on"],
  object_columns:["pipeline_names","dataset_paths","table_names","column_names","datatype_names","constructed_on","retired_on"],
  element_table_set_table_kind:["pipeline_names","dataset_paths","table_names","table_kind_names","constructed_on","retired_on"],
  surfontologisations:["pipeline_names","dataset_paths","table_names","column_names","reference_objects_table_names","mapping_table_names","constructed_on","retired_on"],
  pushdowns:["pipeline_names","dataset_paths","table_names","column_names","reference_objects_table_names","mapping_table_names","relation_table_names","constructed_on","retired_on"],
  tuple_arity_reductions:["pipeline_names","dataset_paths","table_names","tuple_table_names","mapping_table_names","constructed_on","retired_on"]
};
const catalogueKeyLengths={pipelines:1,datasets:2,child_data_parent_dataset:4,tables:3,columns:4,
  element_column_set_domain:4,object_tables:3,object_columns:4,
  element_table_set_table_kind:4,surfontologisations:6,pushdowns:7,tuple_arity_reductions:5};
const inventoryHeadings=["carrier_kinds","table_kinds","carrier_names","statuses","input_from_transformations","last_shown_on","notes"];
const phaseSlug=title=>title.toLowerCase().replace(/[^a-z0-9]+/g,"_").replace(/_$/,"");
const tupleTableName=step=>step.before.name.replace(/\.csv$/i,"")+"_tuples";
function proformaPhaseName(step){
  if(step.kind==="identifyCells")return "surfontologise_"+phaseSlug(step.domain);
  if(step.kind==="columnPushdown")return "push_down_"+phaseSlug(step.before[step.columnPushdown.tableIndex].columns[step.columnPushdown.column].name);
  return phaseSlug(step.title);
}

// Rebuild from event records; lifecycle rows are created and retired at the
// event that changes them. Displayed tables do not determine their existence.
function proformaLedger(state,pipeline,preparation=preparationRecords(state),downstream=[],specify=true) {
  const data=Object.fromEntries(catalogueNames.map(name=>[name,[]]));
  const carriers=new Map();
  const allCarriers=[];
  const changed=new Map(catalogueNames.map(name=>[name,"load"]));
  let ordinal=0;
  let phase="load";
  const activeRow=(name,key)=>data[name].find(row=>row.at(-1)===""&&key.every((value,i)=>row[i]===value));
  function retire(name,key){
    const row=activeRow(name,key);
    if(row){row[row.length-1]=phase;changed.set(name,phase);}
  }
  function put(name,values){
    const key=values.slice(0,catalogueKeyLengths[name]);
    const old=activeRow(name,key);
    if(old&&JSON.stringify(old.slice(0,-2))===JSON.stringify(values))return;
    if(old)retire(name,key);
    data[name].push([...values,phase,""]);changed.set(name,phase);
  }
  function domain(name){
    if(!data.domains.some(row=>row[0]===name)){data.domains.push([name]);changed.set("domains",phase);}
  }
  data.table_kinds.push(["reference",""],["reference objects","reference"],["reference object-to-value mapping","reference"],["reference tuples","reference objects"]);
  put("pipelines",[pipeline]);
  const keyFor=(dataset,name)=>[pipeline,datasetPath(dataset),name];
  const byKey=(dataset,name)=>JSON.stringify([dataset,name]);
  function ensureDataset(name,item={}){
    const path=datasetPath(name);
    if(!activeRow("datasets",[pipeline,path]))put("datasets",[pipeline,path,name,item.datasetTitle||"",item.datasetDescription||""]);
  }
  function retireCarrier(dataset,name){
    const key=keyFor(dataset,name);
    const carrier=carriers.get(byKey(dataset,name));
    if(!carrier)return;
    retire("tables",key);
    retire("child_data_parent_dataset",[pipeline,datasetPath(dataset),"table",name]);
    for(const field of carrier.fields){
      const columnKey=[...key,field.name];
      retire("columns",columnKey);retire("object_columns",columnKey);retire("element_column_set_domain",columnKey);
    }
    retire("object_tables",key);
    if(carrier.kind)retire("element_table_set_table_kind",[...key,carrier.kind]);
    carrier.retired=carrier.lastShown=phase;carriers.delete(byKey(dataset,name));
  }
  function registerCarrier(dataset,name,fields,kind="",source=false,item={}){
    ensureDataset(dataset,item);
    const key=keyFor(dataset,name);
    let carrier=carriers.get(byKey(dataset,name));
    if(!carrier){
      carrier={dataset,name,fields:[],kind,source,constructed:phase,lastOutput:phase,lastShown:phase,retired:""};
      carriers.set(byKey(dataset,name),carrier);allCarriers.push(carrier);
      put("tables",key);
      put("child_data_parent_dataset",[pipeline,datasetPath(dataset),"table",name,++ordinal]);
      if(kind)put("element_table_set_table_kind",[...key,kind]);
    }
    for(const old of carrier.fields.filter(field=>!fields.some(other=>other.name===field.name))){
      const columnKey=[...key,old.name];retire("columns",columnKey);retire("object_columns",columnKey);retire("element_column_set_domain",columnKey);
    }
    for(const field of fields){
      const columnKey=[...key,field.name];
      put("columns",[...columnKey,field.type]);
      if(field.type==="bie-ids")put("object_columns",[...columnKey,"bie-ids"]);
      else retire("object_columns",columnKey);
      if(field.domain){domain(field.domain);put("element_column_set_domain",[...columnKey,field.domain]);}
    }
    if(fields.length&&fields.every(field=>field.type==="bie-ids"))put("object_tables",key);
    else retire("object_tables",key);
    carrier.fields=fields;
    return carrier;
  }
  function sourceFields(item,domains){
    return item.columns.map((column,index)=>{
      const object=typeof column==="object";
      const identified=object&&item.rows.every(row=>row[index].identified);
      return {name:object?column.name:column,type:identified?"bie-ids":datatypeOf(item,index),
        domain:object?column.domain:domains?.[index]};
    });
  }
  state.originals.forEach(item=>registerCarrier(trajectoryDatasetName(item),item.name,sourceFields(item),"",true,item));
  if(specify){
    phase="specify_domains";
    const validation=trajectoryDomains(state.originals,state.pieces||[]);
    if(!validation.error)state.originals.forEach((item,index)=>registerCarrier(trajectoryDatasetName(item),item.name,
      sourceFields(item,validation.domains[index]),"",true,item));
    else for(const piece of state.pieces||[])if(piece.kind==="column"){
      const item=state.originals[piece.tableIndex];if(!item)continue;
      domain(piece.domain);put("element_column_set_domain",[...keyFor(trajectoryDatasetName(item),item.name),item.columns[piece.columnIndex],piece.domain]);
    }
    // Domain assignment is metadata; the original data tables have not changed.
    for(const carrier of carriers.values())if(carrier.source)carrier.lastShown=phase;
  }
  function reconcile(before,after){
    for(const item of before)if(!after.some(other=>trajectoryDatasetName(item)===trajectoryDatasetName(other)&&item.name===other.name))
      retireCarrier(trajectoryDatasetName(item),item.name);
    for(const item of after){
      const dataset=trajectoryDatasetName(item);
      const prior=before.find(other=>trajectoryDatasetName(other)===dataset&&other.name===item.name);
      const carrier=registerCarrier(dataset,item.name,sourceFields(item),"",true,item);
      if(!prior||JSON.stringify([prior.columns,prior.rows])!==JSON.stringify([item.columns,item.rows])){
        carrier.lastOutput=phase;
        carrier.lastShown=phase;
      }
    }
  }
  for(const step of preparation){
    if(trajectoryStepSkipped(step))continue;
    phase=proformaPhaseName(step);
    if(step.kind==="identifyCells"){
      reconcile(step.before,step.after);
      const ref=step.reference||referenceCarrier(state,step.domain);
      const target=step.before[step.target.tableIndex];
      const field=target.columns[step.target.column];
      registerCarrier(ref.dataset,ref.name,[{name:ref.column,type:"bie-ids"}],"reference objects").lastOutput=phase;
      registerCarrier(ref.dataset,ref.mapping,[{name:"bie_ids",type:"bie-ids"},{name:"values",type:datatypeOf(target,step.target.column)}],"reference object-to-value mapping").lastOutput=phase;
      carriers.get(byKey(ref.dataset,ref.name)).lastShown=phase;
      carriers.get(byKey(ref.dataset,ref.mapping)).lastShown=phase;
      put("surfontologisations",[...keyFor(trajectoryDatasetName(target),target.name),field.name,ref.name,ref.mapping]);
    }else if(step.kind==="columnPushdown"){
      const ref=step.reference||referenceCarrier(state,step.before[step.columnPushdown.tableIndex].columns[step.columnPushdown.column].domain);
      retireCarrier(ref.dataset,ref.name);
      const relation=registerCarrier(referenceDataset(state),"cells_in_columns",[{name:"cells",type:"bie-ids"},{name:"columns",type:"string"}]);
      relation.lastOutput=relation.lastShown=phase;
      put("pushdowns",[...keyFor(ref.dataset,ref.name),ref.column,ref.name,ref.mapping,"cells_in_columns"]);
    }else reconcile(step.before,step.after);
  }
  for(const step of downstream.filter(item=>item.kind&&!item.carried&&!item.projection)){
    phase=proformaPhaseName(step);
    if(step.kind==="identify-columns"){
      const dataset=referenceDataset(state);
      const relation=registerCarrier(dataset,"cells_in_columns",[{name:"cells",type:"bie-ids"},{name:"columns",type:"bie-ids"}]);
      relation.lastOutput=relation.lastShown=phase;
      registerCarrier(dataset,"column_objects",[{name:"column_objects",type:"bie-ids"}],"reference objects");
      registerCarrier(dataset,"column_objects_values",[{name:"bie_ids",type:"bie-ids"},{name:"values",type:"string"}],"reference object-to-value mapping");
      put("surfontologisations",[...keyFor(dataset,"cells_in_columns"),"columns","column_objects","column_objects_values"]);
    }else if(step.kind==="tuple-reduction"){
      const item=state.tables[0],dataset=trajectoryDatasetName(item),name=tupleTableName(step);
      retireCarrier(dataset,item.name);
      registerCarrier(dataset,name,[{name,type:"bie-ids"}],"reference tuples");
      registerCarrier(referenceDataset(state),"column_to_generic_place_mapping",[{name:"generic_places",type:"string"},{name:"columns",type:"string"}]);
      registerCarrier(referenceDataset(state),"object_source_provenance",[
        ...["tuples","objects","column_objects"].map(name=>({name,type:"bie-ids"})),
        ...["places","domain_names","source_dataset","source_table","source_kind","source_row","source_column","source_column_number","source_value"].map(name=>({name,type:"string"}))]);
      genericDomainNames.forEach(domain);
      data.tuple_place_tuple_mapping.push(...step.mapping);
      changed.set("tuple_place_tuple_mapping",phase);
      put("tuple_arity_reductions",[...keyFor(dataset,item.name),name,"tuple_place_tuple_mapping"]);
    }
  }
  return {tables:catalogueNames.map(name=>workbookTable(name,catalogueSchemas[name],data[name])),
    carriers:allCarriers,changed,phase,pipeline,datasets:[...new Set(state.originals.map(item=>trajectoryDatasetName(item)))]};
}

function catalogueChangeNote(name,previous,current){
  const lifecycle=Object.hasOwn(catalogueKeyLengths,name);
  const identity=row=>JSON.stringify(lifecycle?row.slice(0,-1):row);
  const oldRows=new Map(previous.rows.map(row=>[identity(row),row]));
  const added=current.rows.filter(row=>!oldRows.has(identity(row)));
  const retired=lifecycle?current.rows.filter(row=>row.at(-1)&&!oldRows.get(identity(row))?.at(-1)):[];
  function describe(rows){
    if(name==="tuple_place_tuple_mapping")return "";
    const labels=new Set(rows.map(row=>{
      if(name==="child_data_parent_dataset")return row[1]+row[3];
      if(name==="datasets")return row[1];
      if(["columns","object_columns","element_column_set_domain"].includes(name))return row[1]+row[2]+"."+row[3]+" ("+row[4]+")";
      if(["surfontologisations","pushdowns"].includes(name))return row[1]+row[2]+"."+row[3];
      if(["tables","object_tables","element_table_set_table_kind","tuple_arity_reductions"].includes(name))return row[1]+row[2];
      return String(row[0]);
    }));
    const visible=[...labels].slice(0,4);
    return visible.length?" ("+visible.join(", ")+(labels.size>visible.length?", and "+(labels.size-visible.length)+" more":"")+")":"";
  }
  const changes=[];
  if(added.length)changes.push("Added "+added.length+(added.length===1?" row":" rows")+describe(added)+".");
  if(retired.length)changes.push("Retired "+retired.length+(retired.length===1?" row":" rows")+describe(retired)+".");
  return changes.join(" ");
}

function proformaInventory(ledger,phase,description,displayed=[],final=false,previousLedger){
  const rows=[["transformation","",phase,"","","",description]];
  if(phase==="load"){
    rows.push(["pipeline","",ledger.pipeline,"loaded","","load",""]);
    ledger.datasets.forEach(name=>rows.push(["dataset","",name,"loaded","","load",""]));
  }
  const shown=new Set(displayed);
  const catalogueShownBefore=name=> {
    if(phase==="load"||phase==="build_catalogue")return "none";
    if(name==="pipelines"||name==="datasets")return "build_catalogue";
    if((name==="domains"||name==="element_column_set_domain")&&phase!=="specify_domains")return "specify_domains";
    if(name==="tuple_place_tuple_mapping"&&previousLedger?.tables.find(table=>table.heading===name)?.rows.length)return "tuple_arity_reduction";
    return "none";
  };
  for(const name of catalogueNames){
    const current=ledger.tables.find(table=>table.heading===name);
    const previous=previousLedger?.tables.find(table=>table.heading===name);
    let note=previous?catalogueChangeNote(name,previous,current):ledger.changed.get(name)===phase&&phase!=="load"?"Catalogue updated.":"";
    if(previous&&note&&!shown.has(name))note+=" Inventory only.";
    if(phase==="load")note=current.rows.length?"Loaded "+current.rows.length+(current.rows.length===1?" catalogue row.":" catalogue rows."):"No rows for this pipeline yet.";
    // The inventory records the scope of this transformation. Unchanged
    // catalogue tables continue to be available in the final catalogue.
    if(!final&&previousLedger&&!note&&!shown.has(name)&&!['pipelines','datasets'].includes(name))continue;
    const input=phase==="load"?"":final?ledger.changed.get(name):previous&&note?previousLedger.changed.get(name):phase==="build_catalogue"?"load":"";
    rows.push(["catalogue table","",name,phase==="load"?"loaded":"retained",
      input||"",shown.has(name)?phase:catalogueShownBefore(name),note]);
  }
  const counts=new Map();
  ledger.carriers.forEach(carrier=>counts.set(carrier.name,(counts.get(carrier.name)||0)+1));
  for(const carrier of ledger.carriers){
    if(carrier.retired&&carrier.retired!==phase&&!final)continue;
    const name=counts.get(carrier.name)>1?[carrier.dataset,carrier.name].filter(Boolean).join(" / "):carrier.name;
    const status=carrier.retired?"retired":phase==="load"?"loaded":carrier.constructed===phase?"constructed":"retained";
    const displayedName=[carrier.dataset,carrier.name].filter(Boolean).join(" / ");
    const isShown=shown.has(name)||shown.has(displayedName);
    const prior=previousLedger?.carriers.find(item=>item.dataset===carrier.dataset&&item.name===carrier.name&&item.constructed===carrier.constructed);
    const last=carrier.retired||(final||isShown?phase:carrier.lastShown||"none");
    const input=status==="loaded"||status==="constructed"?"":final?carrier.lastOutput:
      (isShown||carrier.retired===phase)?prior?.lastOutput||carrier.constructed:"";
    rows.push(["table",carrier.kind||"",name,status,input,last,""]);
  }
  return workbookTable("inventory",inventoryHeadings,rows);
}
function loadLedger(tables,pipeline){
  return proformaLedger({originals:tables,tables,pieces:[],records:[]},pipeline,[],[],false);
}

function loadPhase(tables,pipeline){
  const ledger=loadLedger(tables,pipeline);
  const sourceTables=tables.map(item=>workbookTable([item.dataset,item.name].filter(Boolean).join(" / "),item.columns,item.rows));
  const description="Load the original tables.";
  return {title:"Load",description,sections:[{label:"",tables:sourceTables}],proforma:true,
    inventory:proformaInventory(ledger,"load",description,sourceTables.map(table=>table.heading))};
}

// PF01 T02 presents the pipeline and dataset names. The full starter catalogue
// remains in the ledger and is accounted for in the inventory.
function buildCataloguePhase(tables,pipeline){
  const ledger=loadLedger(tables,pipeline);
  const shown=[
    workbookTable("pipelines",["pipeline_names"],ledger.tables.find(table=>table.heading==="pipelines").rows.map(row=>[row[0]])),
    workbookTable("datasets",["pipeline_names","dataset_names"],ledger.tables.find(table=>table.heading==="datasets").rows.map(row=>[row[0],row[2]]))
  ];
  const description="Build the catalogue from the loaded source tables.";
  const inventory=proformaInventory(ledger,"build_catalogue",description,shown.map(table=>table.heading));
  inventory.rows[0][4]="load";
  for(const row of inventory.rows){
    if(row[0]==="table"){
      row[6]="Loaded source table from which the catalogue is built.";
      continue;
    }
    if(row[0]!=="catalogue table")continue;
    const carrier=ledger.tables.find(table=>table.heading===row[2]);
    row[6]=row[5]==="build_catalogue" ? "Filled for this pipeline." : carrier.rows.length ?
      "Retained from load; recorded in the catalogue." : "No rows for this pipeline yet.";
  }
  return {title:"Build catalogue",description,sections:[{label:"",tables:shown}],inventory,
    proforma:true,metadata:true,pipeline};
}
function domainLedger(tables,pieces,pipeline){
  return proformaLedger({originals:tables,tables,pieces,records:[]},pipeline,[],[],true);
}

function specifyDomainsPhase(tables,pieces,pipeline){
  const previous=loadLedger(tables,pipeline);
  const ledger=domainLedger(tables,pieces,pipeline);
  const sourceTables=tables.map(item=>workbookTable([item.dataset,item.name].filter(Boolean).join(" / "),item.columns,item.rows));
  const assignments=ledger.tables.filter(table=>["domains","element_column_set_domain"].includes(table.heading));
  const description="Record the domain assignments without changing the source tables.";
  return {title:"Specify domains",description,sections:[{label:"Source tables",tables:sourceTables},{label:"Domain assignments",tables:assignments}],
    proforma:true,inventory:proformaInventory(ledger,"specify_domains",description,[...sourceTables,...assignments].map(table=>table.heading),false,previous)};
}

function proformaPreparationPhase(state,group,pipeline){
  const records=preparationRecords(state);
  const indices=group.indices.filter(index=>!trajectoryStepSkipped(records[index]));
  if(!indices.length)return null;
  const first=indices[0],last=indices.at(-1);
  const blocks=indices.map(index=>trajectoryResultModel(state,records[index],pipeline));
  const sections=blocks.flatMap(block=>block.sections);
  const previous=proformaLedger(state,pipeline,records.slice(0,first),[]);
  const ledger=proformaLedger(state,pipeline,records.slice(0,last+1),[]);
  const description=records[last].description||group.title;
  return {title:group.title,description,sections,blocks,proforma:true,
    inventory:proformaInventory(ledger,proformaPhaseName(records[last]),description,sections.flatMap(section=>section.tables.map(table=>table.heading)),false,previous)};
}

function proformaDownstreamModel(state,step,history,project) {
  const pipeline=project.name||"pipeline";
  const records=preparationRecords(state);
  const position=history.indexOf(step);
  const previous=proformaLedger(state,pipeline,records,history.slice(0,position));
  const ledger=proformaLedger(state,pipeline,records,history.slice(0,position+1));
  let before=[],after=[];
  if(step.kind==="identify-columns"){
    before=[workbookTable("cells_in_columns",["cells","columns"],step.beforeRows)];
    after=[workbookTable("cells_in_columns",["cells","columns"],step.afterRows),
      workbookTable("column_objects",["column_objects"],step.mapping.map(([id])=>[id])),
      workbookTable("column_objects_values",["bie_ids","values"],step.mapping)];
  } else if(step.kind==="tuple-reduction"){
    before=[trajectoryTableView(state.tables[0])];
    const tupleName=tupleTableName(step);
    const provenance=sourceProvenance(step,new Map(history.filter(item=>item.kind==="identify-column").map(item=>[item.column,item.id])),
      new Map(history.filter(item=>!item.kind).map(item=>[item.column,item.domain])),
      {history,source:{trajectory:state,layout:{mode:"trajectory"}}},project);
    after=[workbookTable(tupleName,[tupleName],step.tuples),
      ledger.tables.find(table=>table.heading==="tuple_place_tuple_mapping"),
      workbookTable("column_to_generic_place_mapping",["generic_places","columns"],step.places)];
    if(provenance)after.push(workbookTable("object_source_provenance",["tuples","objects","column_objects","places","domain_names",
      "source_dataset","source_table","source_kind","source_row","source_column","source_column_number","source_value"],provenance));
  }
  const sections=[{label:"Before",tables:before},{label:"After",tables:after}];
  return {title:step.title,description:step.title,sections,data:[before,after],proforma:true,
    inventory:proformaInventory(ledger,proformaPhaseName(step),step.title,[...before,...after].map(table=>table.heading),false,previous)};
}

function proformaCompletenessModel(step,run,project){
  const state=run.source.trajectory;
  const ledger=proformaLedger(state,project.name||"pipeline",preparationRecords(state),run.history);
  const identified=run.history.find(item=>item.kind==="identify-columns");
  const tupleName=tupleTableName(step);
  const data=[
    [tupleName,[tupleName],step.tuples,"reference tuples","tuple_arity_reduction",["tuple"]],
    ["cells_in_columns",["cells","columns"],identified.afterRows,"","surfontologise_columns",["value","column"]],
    ["column_objects",["column_objects"],identified.mapping.map(([id])=>[id]),"reference objects","surfontologise_columns",["column"]],
    ["column_objects_values",["bie_ids","values"],identified.mapping,"reference object-to-value mapping","surfontologise_columns",["column"]]
  ];
  for(const map of state.maps){
    const ref=referenceCarrier(state,map.domain);
    data.push([ref.mapping,["bie_ids","values"],map.entries.map(([value,id])=>[id,value]),"reference object-to-value mapping","surfontologise_cells",["value"]]);
    const carrier=ledger.carriers.find(item=>item.name===ref.name&&item.dataset===ref.dataset&&!item.retired);
    if(carrier)data.push([ref.name,[ref.column],map.entries.map(([,id])=>[id]),"reference objects","surfontologise_cells",["value"]]);
  }
  const provenance=sourceProvenance(step,new Map(identified.columns.map(item=>[item.column,item.id])),
    new Map(state.tables[0].columns.map((item,index)=>[index,item.domain])),run,project);
  if(provenance)data.push(["object_source_provenance",["tuples","objects","column_objects","places","domain_names","source_dataset",
    "source_table","source_kind","source_row","source_column","source_column_number","source_value"],provenance,
    "reference source provenance","tuple_arity_reduction",["tuple","value","column"]]);
  const placeTable=workbookTable("column_to_generic_place_mapping",["generic_places","columns"],step.places);
  // All fourteen catalogue components named in vocabulary v0.10 are
  // presented, with the existing arity-reduction log as an app extension.
  // Historical catalogue rows remain available, as required for retirement
  // accounting; the graph and workbook share the same table collection.
  const catalogue=ledger.tables;
  const inventory=proformaInventory(ledger,"completeness","Shows every active data and catalogue table.",
    [...data.map(item=>item[0]),placeTable.heading,...catalogue.map(item=>item.heading)],true).rows;
  return {data,catalogue,inventory,placeTable,layout:run.source.layout,provenance};
}
