"use strict";

// The Completeness screen: final tables, catalogue, inventory, graph and export.

function catalogueTables(scope, finalTable, dataTables, domainNames, assignments) {
  const tableKey = ["pipeline_names", "dataset_names", "table_names"];
  const columnKey = [...tableKey, "column_names"];
  return [
    grid("pipelines", ["pipeline_names"], [[scope[0]]]),
    grid("datasets", ["pipeline_names", "dataset_names"], [scope]),
    grid("tables", tableKey, [[...scope, finalTable]]),
    grid("domains", ["domain_names"], [...new Set(domainNames)].map(name => [name])),
    grid("columns", columnKey, dataTables.flatMap(([name, columns]) =>
      columns.map(column => [...scope, name, column]))),
    grid("element_column_set_domain", [...columnKey, "domain_names"],
      assignments.map(row => [...scope, ...row]))
  ];
}

function inventoryTable(rows) {
  return grid("inventory", ["carrier_kinds", "table_kinds", "carrier_names", "statuses",
    "input_from_transformations", "last_shown_on", "notes"], rows);
}

function showSingleCompleteness(step) {
  session.run.viewing = session.run.history.indexOf(step);
  page(5, "Completeness", "Review the final data tables, catalogue and process inventory.",false,undefined,"completeness");
  const views=completenessTableViews(step,session.run,currentProject());
  const result=views?.result || buildCompletenessModel(step,session.run,currentProject());
  const {data,inventory,layout,provenance,basename,finalTable,assignments}=result;
  const catalogue=result.catalogue ? result.catalogue.map(item=>grid(item.heading,item.headings,item.rows,
    item.heading==="tuple_place_tuple_mapping"?{originals:new Map([[0,"tuple"],[1,"value"]])}:{})) :
    catalogueTables([session.project.saved?.name || basename + "_pipeline", basename + "_dataset"],finalTable,data,assignments.map(row=>row[2]),assignments);
  const dataGrids=data.map(([name, columns, rows, , , kinds])=>grid(name,columns,rows,{
    originals:new Map(kinds.map((kind,column)=>[column,kind]))
  }));
  const place=result.placeTable||{heading:"Places",headings:["Place","Source column"],rows:step.places};
  dataGrids.push(grid(place.heading,place.headings,place.rows));
  const inventoryGrid=inventoryTable(inventory);
  const finalTables=views ? views.tables : [...dataGrids,...catalogue,inventoryGrid].map(node=>gridModels.get(node));
  session.ui.completeness={tables:finalTables};
  screen.append(el("h2","Data tables"),...dataGrids,el("h2","Catalogue"),...catalogue,
    el("p","The column-to-domain table records the domains used before tuple arity reduction."),
    el("h2","Process"),inventoryGrid);
  if (layout && !provenance) screen.append(el("p","Source provenance is unavailable for this saved pipeline because exact source selections could not be reconstructed."));
  addCompletenessGraph(screen,finalTables);
  addPatternAction(showSave);
  if (session.run.source?.trajectory?.plan) screen.append(trajectoryPlanSummary(session.run.source.trajectory,true));
  screen.scrollIntoView({block: "start"});
}

function addPatternAction(action) {
  const toolbar = el("div", undefined, "pattern-toolbar");
  toolbar.append(button("Save pattern", () => action()));
  const graph = screen.querySelector(".completeness-title .tuple-graph");
  if (graph) graph.before(toolbar);
  else screen.prepend(toolbar);
}

function addCompletenessGraph(parent, tables) {
  let heading = parent.querySelector(".completeness-title");
  if (!heading) {
    const title = parent.querySelector("h1");
    heading = el("div", undefined, "completeness-title");
    title.replaceWith(heading);
    heading.append(title);
  }
  heading.append(completenessGraph(tables));
  heading.append(button("Download spreadsheet", () => {
    if (!session.project.reviewing) captureProject();
    const project = currentProject();
    downloadTrajectoryWorkbook(project, tables, session.project.reviewing ? project.checkpoint?.source?.trajectory : session.run.source?.trajectory,
      session.project.reviewing ? project.checkpoint?.history : session.run.history);
  }));
}
