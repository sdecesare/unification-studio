"use strict";

function showDomainLayout(tables,savedPieces=[],review=null,stagedFiles=null,cellOnly=false) {
  if (!cellOnly) return showLegacyDomainLayout(tables,savedPieces,review,stagedFiles,false);
  let assignments=savedPieces;
  if (savedPieces.some(piece=>piece.kind==="cells")) {
    const validation=legacyTrajectoryDomains(tables,savedPieces);
    if (validation.error) return showLegacyDomainLayout(tables,savedPieces,review,stagedFiles,true);
    assignments=columnAssignmentsFromDomains(validation.domains,[...new Set(savedPieces.map(piece=>piece.domain))]);
  }
  return showColumnDomainLayout(tables,assignments,review,stagedFiles);
}

function showColumnDomainLayout(tables,savedAssignments,review,stagedFiles) {
  let assignments=[...savedAssignments];
  let selected=[];
  const controls=[];
  const palette=["#d1fae5","#dbeafe","#fef3c7","#f3e8ff","#e6f0eb","#dce7f2"];
  const sourcePanel=el("section",undefined,"pane layout-source");
  const domainPanel=el("section",undefined,"pane layout-domains");
  const domainList=el("div");
  const preview=el("section",undefined,"pane after layout-preview");
  const tools=el("div",undefined,"actions layout-tools");
  tools.setAttribute("role","group");
  tools.setAttribute("aria-label","Assign selected columns to a domain");
  const domain=el("input");
  domain.setAttribute("aria-label","Domain name"); domain.setAttribute("list","layout-domain-names");
  domain.placeholder="Domain name";
  const suggestions=el("datalist"); suggestions.id="layout-domain-names";
  const notice=el("p"); notice.setAttribute("role","status");
  const same=(a,b)=>a.tableIndex===b.tableIndex&&a.columnIndex===b.columnIndex;
  const describe=assignment=>{
    const source=tables[assignment.tableIndex];
    return [source.dataset,source.name,source.columns[assignment.columnIndex]].filter(Boolean).join(" / ");
  };
  const assign=button("Assign to domain",()=>{
    const name=domain.value.trim();
    if (!selected.length || !name) {notice.textContent="Select at least one column and enter a domain name.";return;}
    if (selected.some(piece=>assignments.some(other=>other.domain!==name&&same(piece,other)))) {
      notice.textContent="Remove the existing domain assignment before reassigning a column.";
      return;
    }
    assignments.push(...selected.filter(piece=>!assignments.some(other=>same(piece,other))).map(piece=>({...piece,domain:name})));
    domain.value=""; selected=[]; update();
  },"primary");
  domain.addEventListener("keydown",event=>{if(event.key==="Enter")assign.click();});
  function clearSelection(){selected=[];highlight();}
  tools.addEventListener("keydown",event=>{if(event.key==="Escape")clearSelection();});
  tools.append(domain,suggestions,assign,button("Clear selection",clearSelection),notice);
  function choose(piece) {
    if (review) return;
    selected=selected.some(other=>same(piece,other))?selected.filter(other=>!same(piece,other)):[...selected,piece];
    highlight();
  }
  function highlight() {
    tools.hidden=!selected.length;
    const names=[...new Set(assignments.map(piece=>piece.domain))];
    for (const {assignment,control,col} of controls) {
      const assigned=assignments.find(piece=>same(piece,assignment));
      const picked=selected.some(piece=>same(piece,assignment));
      const color=assigned?palette[names.indexOf(assigned.domain)%palette.length]:"";
      control.setAttribute("aria-pressed",String(picked)); control.style.backgroundColor=color;
      control.title=assigned?assigned.domain:""; col.style.backgroundColor=picked?"#d2eae3":color;
    }
    notice.textContent=selected.length?selected.length+" selected: "+selected.map(describe).join(" · "):"Select columns from any source table.";
  }
  function renderSource() {
    sourcePanel.append(el("h2","Source tables"));
    const groups=new Map();
    tables.forEach((table,tableIndex)=>{
      const dataset=table.dataset||"";
      if(!groups.has(dataset)){
        const group=el("section",undefined,"layout-dataset");
        if(dataset)group.append(el("h3",dataset));
        const cards=el("div",undefined,"layout-table-cards");group.append(cards);sourcePanel.append(group);groups.set(dataset,cards);
      }
      const card=el("section",undefined,"layout-table-card");
      card.setAttribute("aria-label",[dataset,table.name].filter(Boolean).join(" / "));
      const scroller=el("div",undefined,"table-scroll");
      const matrix=el("table",undefined,"layout-matrix");
      matrix.append(el("caption",table.name));
      const colgroup=el("colgroup");colgroup.append(el("col"));matrix.append(colgroup);
      const head=matrix.createTHead().insertRow();head.append(el("th","Row"));
      table.columns.forEach((name,columnIndex)=>{
        const col=el("col");colgroup.append(col);
        const assignment={kind:"column",tableIndex,columnIndex};
        const control=button(name,()=>choose(assignment));
        control.setAttribute("aria-label","Select column "+name); control.disabled=Boolean(review);
        const header=el("th");header.scope="col";header.append(control);head.append(header);
        controls.push({assignment,control,col});
      });
      const body=matrix.createTBody();
      table.rows.forEach((row,index)=>{
        const line=body.insertRow();line.append(el("th",String(index+1)));row.forEach(value=>line.insertCell().textContent=value);
      });
      scroller.append(matrix);card.append(el("h3",table.name),scroller);groups.get(dataset).append(card);
    });
  }
  const addMore=button("Add more CSV files",()=>stageCsvFiles(stagedFiles||tables.map(item=>({
    filename:item.name+".csv",name:item.name,defaultName:item.name,dataset:item.dataset,
    rows:[item.columns,...item.rows],columnTypes:item.columnTypes,hasHeader:true})),true));
  function update(){
    const names=[...new Set(assignments.map(piece=>piece.domain))];
    suggestions.replaceChildren(...names.map(name=>{const node=el("option");node.value=name;return node;}));
    domainList.replaceChildren(el("h2","Domains and columns"));
    names.forEach((name,index)=>{
      const card=el("div",undefined,"layout-domain-card");card.style.backgroundColor=palette[index%palette.length];
      if(review)card.append(el("h3",name));
      else {
        const editor=el("div",undefined,"domain-name-editor");const input=el("input");input.type="text";input.value=name;
        input.setAttribute("aria-label","Domain name for "+name);
        const message=el("p");message.hidden=true;message.setAttribute("role","alert");
        const rename=()=>{
          const replacement=input.value.trim();
          if(!replacement){message.textContent="Enter a domain name.";message.hidden=false;return;}
          assignments=assignments.map(item=>item.domain===name?{...item,domain:replacement}:item);
          update();
        };
        input.addEventListener("keydown",event=>{if(event.key==="Enter")rename();});
        editor.append(input,button("Save name",rename));card.append(editor,message);
      }
      assignments.filter(piece=>piece.domain===name).forEach(piece=>{
        const line=el("div",undefined,"layout-piece");line.append(el("span",describe(piece)));
        if(!review)line.append(button("Remove",()=>{assignments=assignments.filter(other=>!same(piece,other));update();}));
        card.append(line);
      });
      domainList.append(card);
    });
    const validation=trajectoryDomains(tables,assignments);
    preview.replaceChildren(el("h2","Domain specification"));
    if(validation.error)preview.append(el("p",validation.error));
    const phase=specifyDomainsPhase(tables,assignments,trajectoryPipelineName());
    preview.append(...trajectoryCatalogueGrids(phase.sections[1].tables),phaseInventoryGrid(phase));
    if(!review){
      const next=button("Continue to design trajectory",()=>startCellTrajectory(tables,assignments),"primary");next.disabled=Boolean(validation.error);
      preview.append(next);addMore.hidden=Boolean(assignments.length);
      checkpointProject({mode:"domain-layout",tables,pieces:assignments,files:stagedFiles,cellOnly:true});
    }
    highlight();
  }
  if(!review)session.run.table=null;
  page(0,"Specify domains","Select whole columns by their headings and assign them to shared domains. The source tables remain intact. Column, table and dataset names are processed in later phases.",true);
  if(review)renderTrajectoryNavigation(review.state,2,review.completed);
  else renderPhases(["Load CSV","Build catalogue","Specify domains"],2,new Map([
    [0,()=>showTrajectoryCatalogue(tables,stagedFiles,assignments,true)],
    [1,()=>showTrajectoryCatalogue(tables,stagedFiles,assignments)]]));
  const layout=el("div",undefined,"domain-layout");if(review)layout.classList.add("layout-phase-review");
  domainPanel.append(tools,domainList);layout.append(sourcePanel,domainPanel);
  if(!review){
    screen.append(addMore);
    if(tables.length===1)screen.append(button("Use one domain per column",()=>{
      const names=new Set();
      assignments=tables[0].columns.map((name,column)=>{
        const base="d_"+name;let choice=base;
        for(let suffix=2;names.has(choice);suffix++)choice=base+"_"+suffix;
        names.add(choice);return columnAssignment(0,column,choice);
      });
      selected=[];update();
    }));
  }
  screen.append(layout,preview);renderSource();update();
}
