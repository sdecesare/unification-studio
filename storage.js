"use strict";

function safeProjectFilename(name) {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 100) + ".unification.json";
}

function writeProject() {
  const project = session.project.saved;
  try {
    project.updatedAt = new Date().toISOString();
    localStorage.setItem(projectPrefix + project.id, JSON.stringify(project));
    projectStatus.textContent = project.name + " · Saved in this browser";
    return true;
  } catch {
    projectStatus.textContent = project.name + " · Browser storage unavailable. Download to keep your changes.";
    return false;
  }
}

function validProject(project) {
  const strings = values => Array.isArray(values) && values.every(value => typeof value === "string");
  const scalars=values=>Array.isArray(values)&&values.every(value=>typeof value==="string"||typeof value==="number"||typeof value==="boolean");
  const tableData = item => item && strings(item.headings) && Array.isArray(item.rows) &&
    item.rows.every(scalars) && Array.isArray(item.originals);
  return project?.format === "unification-studio" && [1,2].includes(project.version) &&
    typeof project.name === "string" && Array.isArray(project.sources) && Array.isArray(project.phases) &&
    project.sources.every(table => table && typeof table.name === "string" && strings(table.columns) &&
      Array.isArray(table.rows) && table.rows.every(scalars)) &&
    project.phases.every(phase => phase && typeof phase.heading === "string" && typeof phase.phase === "string" &&
      Array.isArray(phase.sections) && phase.sections.every(section => section && Array.isArray(section.tables) &&
        section.tables.every(tableData))) && validCheckpoint(project.checkpoint,project.version);
}

function usesStructuredPipeline(checkpoint) {
  return Boolean(checkpoint && (
    checkpoint.mode==="trajectory" || checkpoint.mode==="trajectory-designer" ||
    checkpoint.mode==="trajectory-catalogue" ||
    (checkpoint.mode==="domain-layout" && checkpoint.cellOnly && Array.isArray(checkpoint.pieces) && checkpoint.pieces.every(piece=>piece.kind==="column")) ||
    (checkpoint.mode==="single" && checkpoint.source?.trajectory) ||
    checkpoint.mode==="load"));
}

// The current pipeline is saved from its checkpoint and a structured phase
// result, independent of headings, classes and the rendered table text.
function structuredPhaseSnapshots(project) {
  const checkpoint=project.checkpoint;
  if (!usesStructuredPipeline(checkpoint)) return null;
  const pipeline=project.name || "pipeline";
  const trajectory=checkpoint.state || checkpoint.source?.trajectory;
  const sources=trajectory?.originals || checkpoint.tables || project.sources || [];
  const section=(label,tables)=>({label,tables});
  let sheets=[];
  let finalModel=null;
  if (trajectory) {
    const history=checkpoint.mode==="single" && trajectory.records ? downstreamHistory(trajectory) : (checkpoint.history || []).map(step=>step.valueMapping?{...step,mapping:new Map(step.mapping)}:step);
    if (checkpoint.mode==="single" && history.some(step=>step.kind==="tuple-reduction")) {
      finalModel=session.ui.completeness || project.phases.find(phase=>phase.heading==="Completeness")?.graphs?.find(graph=>graph.kind==="completeness") || null;
    }
    sheets=trajectoryWorkbookSheets({...project,phases:[]},finalModel?.tables || [],trajectory,history);
    if (!finalModel) sheets=sheets.filter(sheet=>sheet.title!=="Completeness");
  } else if (sources.length) {
    sheets.push(loadPhase(sources,pipeline));
    if (checkpoint.mode!=="load") sheets.push(buildCataloguePhase(sources,pipeline));
    if (checkpoint.mode==="domain-layout") {
      sheets.push(specifyDomainsPhase(sources,checkpoint.pieces,pipeline));
    }
  }
  return sheets.map((sheet,index)=>{
    const heading=sheet.title==="Load"?"Loaded tables":sheet.title;
    const phase=(index+1)+"  "+heading;
    const complete=heading==="Completeness"?finalModel:null;
    const sections=sheet.sections.map(part=>({label:part.label,tables:part.tables.map(item=>
      tableView(item.heading,item.headings,item.rows,item.originals||[]))}));
    const inventory=complete?.tables.find(item=>item.heading==="inventory")||sheet.inventory;
    if (inventory) {
      const item=inventory;
      sections.push(section("Process",[tableView(item.heading,item.headings,item.rows)]));
    }
    return {key:JSON.stringify([index,heading]),phase,heading,description:sheet.description,sections,
      graphs:complete?[{kind:"completeness",tables:complete.tables}]:[]};
  });
}

function scheduleProjectCapture() {
  if (session.ui.captureScheduled) return;
  session.ui.captureScheduled=true;
  queueMicrotask(()=>{
    session.ui.captureScheduled=false;
    captureProject();
  });
}

function validCheckpoint(checkpoint,version) {
  if (!checkpoint) return true;
  const sourceTables=tables=>Array.isArray(tables)&&tables.every(table=>table&&Array.isArray(table.columns)&&Array.isArray(table.rows));
  const trajectory=state=>state&&sourceTables(state.originals)&&sourceTables(state.tables)&&Array.isArray(state.pieces)&&Array.isArray(state.maps)&&
    (Array.isArray(state.records)||Array.isArray(state.steps))&&(!state.plan||validatePatternPlan(state.plan));
  switch(checkpoint.mode){
    case "load":return Array.isArray(checkpoint.files);
    case "domain-layout":case "trajectory-catalogue":return sourceTables(checkpoint.tables)&&Array.isArray(checkpoint.pieces);
    case "trajectory":case "trajectory-designer":return trajectory(checkpoint.state);
    case "single":return !!checkpoint.source&&!!checkpoint.table&&
      (checkpoint.source.trajectory?trajectory(checkpoint.source.trajectory):Array.isArray(checkpoint.history));
    case "shared":return sourceTables(checkpoint.tables);
    default:return version===1;
  }
}
