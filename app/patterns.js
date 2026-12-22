"use strict";

// The registry describes the supported micro-transformations and their
// applicability. The existing transformation functions own the row changes.












// Determine the next applicable operation without applying it. Completion
// and skipping advance a cursor; reusable configurations are indexed by it.










function showTrajectoryDesigner(state) {
  const first = state.planCursor;
  let remaining = state.plan.slice(first);
  page(0, "Design trajectory", "Compose an ordered sequence of micro-transformation patterns. A pattern can be used again when a previous transformation introduces new values.", true);
  if (state.planStarted) renderTrajectoryNavigation(state, 3);
  else renderPhases(["Load CSV","Build catalogue","Specify domains","Design trajectory"], 3,
    new Map([[0,()=>showTrajectoryEarly(state,0)],[1,()=>showTrajectoryEarly(state,1)],
      [2,()=>showDomainLayout(state.originals,state.pieces,null,null,true)]]));
  const deck = el("div", undefined, "grid trajectory-designer");
  const libraryPanel = el("section",undefined,"pane");
  const planPanel = el("section",undefined,"pane after");
  const list = el("ol",undefined,"trajectory-plan");
  const message = el("p"); message.setAttribute("role","status");
  libraryPanel.append(el("h2","Micro-transformation patterns"));
  for (const id of composablePatternIds) {
    const pattern=microPatterns[id];
    const entry=el("div",undefined,"pattern-entry");
    entry.append(el("h3",pattern.title),el("p",pattern.description),button("Add " + pattern.title,()=>{
      remaining.push(id); render();
    }));
    libraryPanel.append(entry);
  }
  const presets=el("div",undefined,"actions");
  presets.append(button("Standard trajectory",()=>{remaining=[...standardPatternPlan];render();}),
    button("Identify original cells first",()=>{remaining=[...earlyIdentifyPlan];render();}));
  planPanel.append(el("h2",first ? "Remaining trajectory" : "Your trajectory"),presets,list,message);
  if (first) planPanel.prepend(el("p",state.plan.slice(0,first).map(id=>microPatterns[id].title).join(" → ") + " completed or passed."));
  deck.append(libraryPanel,planPanel);
  screen.append(deck);
  const start=button(state.planStarted ? "Continue trajectory" : "Start trajectory",()=>{
    state.planStarted=true;
    state.plan=[...state.plan.slice(0,first),...remaining];
    advanceTrajectoryStage(state);
    showTrajectoryStage(state);
  },"primary");
  screen.append(start);
  function render(){
    list.replaceChildren();
    state.plan=[...state.plan.slice(0,first),...remaining];
    remaining.forEach((id,index)=>{
      const row=el("li",undefined,"trajectory-plan-row");
      row.append(el("span",microPatterns[id].title));
      const actions=el("div",undefined,"actions");
      const move=(offset)=>{
        const target=index+offset;
        [remaining[index],remaining[target]]=[remaining[target],remaining[index]];
        render();
      };
      const up=button("Move up",()=>move(-1)); up.disabled=index===0;
      const down=button("Move down",()=>move(1)); down.disabled=index===remaining.length-1;
      actions.append(up,down,button("Remove",()=>{remaining.splice(index,1);render();}));
      row.append(actions);list.append(row);
    });
    for (const id of finalPatternIds) {
      const row=el("li",undefined,"trajectory-plan-row fixed-phase");
      row.append(el("span",microPatterns[id].title),el("small","Required final phase"));
      list.append(row);
    }
    message.textContent=state.planIssue || "The final phases require one fully identified table and complete cell-to-column relationships.";
    checkpointProject({mode:"trajectory-designer",state});
  }
  render();
}

function showBlockedTrajectory(state) {
  page(0,"Resolve trajectory",state.planIssue,true);
  renderTrajectoryNavigation(state, -1);
  screen.append(...state.tables.map(item=>trajectoryTable(item)),
    button("Edit remaining trajectory",()=>showTrajectoryDesigner(state),"primary"));
  checkpointProject({mode:"trajectory",state});
}


function trajectoryPlanSummary(state, complete = false) {
  const details=el("details",undefined,"trajectory-plan-summary");
  details.append(el("summary","Planned trajectory"));
  const list=el("ol");
  [...state.plan,...finalPatternIds].forEach((id,index)=>{
    let status="Pending";
    if (index<state.planCursor) {
      const records=preparationRecords(state).filter(step=>step.planIndex===index);
      status=records.some(step=>!step.skipped)?"Executed":records.length?"Skipped":"No applicable input";
    } else if (index===state.planCursor && index<state.plan.length) {
      status=state.planIssue?"Blocked":"Current";
    } else if (index>=state.plan.length) {
      const finalIndex=index-state.plan.length;
      const columnDone=session.run.source?.trajectory===state && session.run.history.filter(step=>step.kind==="identify-column").length===state.tables[0]?.columns.length;
      const tupleDone=session.run.source?.trajectory===state && session.run.history.some(step=>step.kind==="tuple-reduction");
      status=complete || (finalIndex===0 && columnDone) || (finalIndex===1 && tupleDone) ? "Executed" :
        state.stage==="downstream" && finalIndex===0 ? "Current" : "Pending";
    }
    list.append(el("li",microPatterns[id].title + " — " + status));
  });
  details.append(list);
  return details;
}

function showTrajectoryPlanReview(state, completed) {
  if (!state.planStarted) { showTrajectoryDesigner(state); return; }
  page(0,"Design trajectory","Review the pattern order chosen for this run.",true);
  renderTrajectoryNavigation(state,3,completed);
  const summary=trajectoryPlanSummary(state);
  summary.open=true;
  screen.append(summary);
  if (!completed) {
    screen.append(button("Return to current phase",()=>showTrajectoryStage(state),"primary"));
  }
}

function appendTrajectoryPlanControls(state, completed=false) {
  screen.append(trajectoryPlanSummary(state));
  if (!completed && state.stage!=="downstream" && !preparationRecords(state).some(step=>step.planIndex===state.planCursor)) {
    screen.append(button("Edit remaining trajectory",()=>showTrajectoryDesigner(state)));
  }
}
