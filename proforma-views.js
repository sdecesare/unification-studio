"use strict";

function recordAllColumnsStep(){
  const state=session.run.source.trajectory;
  const step=proformaColumnIdentification(state);
  addDownstreamRecord(session.run,step);
  session.run.history=downstreamHistory(state);
}
function showColumnIdentification(){
  const state=session.run.source.trajectory;
  const previous=session.run.history.findIndex(step=>step.kind==="identify-columns");
  if(previous>=0){showResult(previous);return;}
  page(3,"Surfontologise columns","Surfontologise the columns field of cells_in_columns in one operation.",false,undefined,"columns");
  screen.append(grid("cells_in_columns",["cells","columns"],trajectoryMembershipRows(state.tables),{originals:new Map([[0,"value"]])}),
    button("Run column surfontologisation",()=>{
      recordAllColumnsStep();
      showResult(session.run.history.findIndex(step=>step.kind==="identify-columns"));
    },"primary"));
}
function renderProformaDownstream(step){
  const view=proformaDownstreamModel(session.run.source.trajectory,step,session.run.history,currentProject());
  const result=el("section");
  const layout=el("div",undefined,"grid");
  function renderTable(item){
    const kinds=new Map();
    item.headings.forEach((name,index)=>{
      if(name==="tuples"||item.heading.endsWith("_tuples"))kinds.set(index,"tuple");
      else if(name==="objects"||name==="cells")kinds.set(index,"value");
      else if(name==="column_objects"||(name==="columns"&&item.heading==="cells_in_columns"&&step.kind==="identify-columns"&&
        item.rows.every(row=>String(row[index]).startsWith("COL-"))))kinds.set(index,"column");
      else if(name==="bie_ids"&&item.heading==="column_objects_values")kinds.set(index,"column");
    });
    return grid(item.heading,item.headings,item.rows,{originals:kinds});
  }
  view.data.forEach((tables,index)=>{
    const panel=el("section",undefined,index?"pane after":"pane");
    panel.append(el("h2",index?"After":"Before"),...tables.map(renderTable));
    layout.append(panel);
  });
  result.append(layout,phaseInventoryGrid(view));
  return result;
}
function showAllColumnsResult(step){
  page(3,step.title,"Re-present each distinct pushed-down reference column path as an object identifier.",false,undefined,"result");
  screen.append(renderProformaDownstream(step),singleContinuation(3));
}
