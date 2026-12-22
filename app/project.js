"use strict";

// The pipeline lifecycle in the page: checkpointing, autosave, review of a saved
// pipeline, resume, the open dialog and download.

function checkpointProject(state) {
  if (session.project.reviewing) return;
  currentProject().checkpoint = state;
  session.project.checkpointChanged = true;
  scheduleProjectCapture();
}

function scheduleProjectCapture() {
  if (session.ui.captureScheduled) return;
  session.ui.captureScheduled=true;
  queueMicrotask(()=>{
    session.ui.captureScheduled=false;
    captureProject();
  });
}

function saveProject() {
  const project = session.project.saved;
  const saved = writeProject(project, localStorage);
  projectStatus.textContent = project.name + (saved ? " · Saved in this browser"
    : " · Browser storage unavailable. Download to keep your changes.");
  return saved;
}

function nameDraft(title) {
  const id = globalThis.crypto?.randomUUID?.() || String(Date.now());
  session.project.saved = {...session.project.draft, format: "unification-studio", version: 2, id, name: title};
  session.project.reviewing = false;
  openProjectButton.hidden = true;
  exportProjectButton.hidden = false;
  session.project.checkpointChanged = true;
}

function projectSetup(checkpoint, afterSave) {
  const form = el("form", undefined, "project-setup");
  if (session.project.saved && !session.project.reviewing) {
    form.hidden = true;
    return form;
  }
  const field = el("label", "Pipeline name", "field");
  const name = el("input");
  name.type = "text";
  name.required = true;
  field.append(name);
  const save = el("button", afterSave ? "Name and download" : "Name pipeline", "primary");
  save.type = "submit";
  const message = el("p");
  message.setAttribute("role", "alert");
  form.append(field, el("p", "Your progress saves in this browser. Download a pipeline file whenever you need a copy."),
    save, message);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const title = name.value.trim();
    if (!title) {
      message.textContent = "Enter a pipeline name.";
      return;
    }
    nameDraft(title);
    form.hidden = true;
    checkpoint();
    captureProject();
    afterSave?.();
  });
  return form;
}

function projectTable(node) {
  if (gridModels.has(node)) return gridModels.get(node);
  const heading = node.caption?.querySelector(".table-caption > span")?.textContent || "";
  const headings = [...node.tHead.rows[0].cells].map(cell => cell.textContent);
  const originals = [];
  const rows = [...node.tBodies[0].rows].map((row, rowIndex) => [...row.cells].map((cell, columnIndex) => {
    const readable = cell.querySelector(".original-value");
    if (readable) originals.push([rowIndex, columnIndex, readable.textContent]);
    return cell.querySelector(".identifier-value")?.textContent ?? cell.textContent;
  }));
  return {heading, headings, rows, originals};
}

function captureProject() {
  if (session.project.reviewing) return;
  const project=currentProject();
  const authoritative=structuredPhaseSnapshots(project);
  if (authoritative) {
    if (!session.project.checkpointChanged && JSON.stringify(project.phases)===JSON.stringify(authoritative)) return;
    project.phases=authoritative;
    session.project.checkpointChanged=false;
    if (session.project.saved) saveProject();
    return;
  }
  if (session.project.reviewing || !screen.querySelector("h1") ||
      screen.querySelector(".project-review, .shared-review, .layout-phase-review")) return;
  const tables = [...screen.querySelectorAll("table")];
  const heading = screen.querySelector("h1").textContent;
  const phase = document.querySelector("#progress [aria-current]")?.textContent.trim() || heading;
  const sections = [];
  for (const tableNode of tables) {
    const panel = tableNode.closest(".pane");
    const label = panel?.querySelector("h2")?.textContent || "";
    if (sections.at(-1)?.panel !== panel) sections.push({panel, label, tables: []});
    if (!sections.length) sections.push({panel, label, tables: []});
    sections.at(-1).tables.push(projectTable(tableNode));
  }
  const graphs = [...screen.querySelectorAll(".tuple-graph")].map(graph => JSON.parse(graph.dataset.projectGraph));
  const description = screen.querySelector(":scope > p")?.textContent || "";
  const key = JSON.stringify([phase, heading, sections.some(section => section.label.startsWith("After"))]);
  const snapshot = {key, phase, heading, description,
    sections: sections.map(({label, tables}) => ({label, tables})), graphs};
  const existing = project.phases.findIndex(item => item.key === key);
  if (existing < 0) project.phases.push(snapshot);
  else {
    if (!session.project.checkpointChanged && JSON.stringify(project.phases[existing]) === JSON.stringify(snapshot)) return;
    project.phases[existing] = snapshot;
  }
  session.project.checkpointChanged = false;
  if (session.project.saved) saveProject();
}

function resetProject() {
  session.project.saved = undefined;
  session.project.draft = {sources: [], phases: []};
  session.project.reviewing = false;
  resetRun();
  session.project.checkpointChanged = false;
  projectStatus.textContent = "";
  exportProjectButton.hidden = true;
  showLoad();
}

function startNewProject() {
  if (!session.project.saved && !session.project.draft.sources.length && !session.project.draft.checkpoint?.files?.length) {
    resetProject();
    return;
  }
  newProjectError.textContent = "";
  newProjectName.value = session.project.saved?.name || "";
  newProjectName.closest("label").hidden = Boolean(session.project.saved);
  newProjectDialog.showModal();
}

function viewProject(project) {
  if (project?.format==="unification-studio" && ![1,2].includes(project.version)) throw Error("This pipeline file version is unsupported.");
  if (!validProject(project)) throw Error("Choose a valid Surface Ontologisation pipeline file.");
  session.project.saved = project;
  session.project.reviewing = true;
  openProjectButton.hidden = true;
  exportProjectButton.hidden = false;
  projectStatus.textContent = project.name + " · Reviewing saved pipeline";
  document.querySelector("#open-library").hidden = true;
  const snapshots = project.phases.filter(phase => phase.sections.length);
  const names = ["Source tables", ...snapshots.map(phase => phase.heading)];
  document.querySelector("#progress").closest("nav").hidden = false;

  function show(index) {
    screen.replaceChildren();
    const review = el("div", undefined, "project-review");
    const phase = snapshots[index - 1];
    screen.classList.toggle("completeness-page", phase?.heading === "Completeness");
    const title = el("h1", phase?.heading || "Source tables");
    title.id = "title";
    review.append(title);
    if (phase?.description) review.append(el("p", phase.description));
    if (phase) {
      const comparison = el("div", undefined, "grid");
      for (const section of phase.sections) {
        const pane = el("section", undefined, section.label?.startsWith("After") ? "pane after" : "pane");
        if(section.label==="Process")pane.classList.add("inventory-pane");
        if (section.label) pane.append(el("h2", section.label));
        const collapseCatalogue = !["Completeness", "Build catalogue", "Specify domains"].includes(phase.heading);
        const catalogue = [];
        for (const item of section.tables) {
          const values = new Map(item.originals.filter(Array.isArray).map(([row, column, value]) => [row + ":" + column, value]));
          const rendered = grid(item.heading, item.headings, item.rows, {
            originals: new Map(item.headings.map((_, column) => [column, "value"])),
            resolveOriginal: (_, row, column) => values.get(row + ":" + column)
          });
          if (collapseCatalogue && ["pipelines", "datasets", "tables", "columns", "domains", "element_column_set_domain"].includes(item.heading)) catalogue.push(rendered);
          else pane.append(rendered);
        }
        if (catalogue.length) pane.append(trajectoryCatalogueDetails(section.label?.startsWith("After") ? "Catalogue after" : "Catalogue before", catalogue));
        comparison.append(pane);
      }
      review.append(comparison);
      for (const graph of phase.graphs || []) {
        if (graph?.kind === "completeness" && Array.isArray(graph.tables) && graph.tables.every(item =>
          item && Array.isArray(item.headings) && Array.isArray(item.rows) && Array.isArray(item.originals))) {
          addCompletenessGraph(review, graph.tables);
        }
      }
    } else {
      for (const item of project.sources) review.append(grid(item.name, item.columns, item.rows));
      if (!project.sources.length) review.append(el("p", "No source tables had been loaded."));
    }
    const actions = el("div", undefined, "actions");
    if (project.checkpoint) actions.append(button("Resume pipeline", () => resumeProject(project), "primary"));
    review.append(actions);
    screen.append(review);
    renderPhases(names, index, new Map(names.map((_, i) => [i, () => show(i)])));
  }
  show(snapshots.length);
}

function resumeProject(project) {
  const state = project.checkpoint;
  try {
    session.project.reviewing = false;
    resetRun();
    if (state.mode === "load") stageCsvFiles(state.files);
    else {
      document.querySelector("#progress").closest("nav").hidden = false;
      if (state.mode === "domain-layout") showDomainLayout(state.tables, state.pieces, null, state.files, state.cellOnly);
      else if (state.mode === "trajectory-catalogue") showTrajectoryCatalogue(state.tables, state.files, state.pieces, state.loadOnly);
      else if (state.mode === "trajectory-designer") showTrajectoryDesigner(state.state);
      else if (state.mode === "trajectory") {
        if (state.resultIndex !== undefined) showTrajectoryResult(state.state, state.resultIndex);
        else showTrajectoryStage(state.state);
      }
      else if (state.mode === "shared") showSharedDomainWorkbench(state.tables, state);
      else if (state.mode === "single") {
        ({table: session.run.table, source: session.run.source, selection: session.run.selection, activePattern: session.run.activePattern, viewing: session.run.viewing} = state);
        const previousHistory=(state.history || []).map(step=>step.valueMapping?{...step,mapping:new Map(step.mapping)}:step);
        if (session.run.source?.trajectory) {
          const trajectory=session.run.source.trajectory;
          ensureTransformationRecords(trajectory,previousHistory);
          session.run.history=downstreamHistory(trajectory);
        } else session.run.history=previousHistory;
        if (state.route === "select") showSelect();
        else if (state.route === "tuple") showTupleReduction();
        else if(state.route==="columns")showColumnIdentification();
        else if (state.route === "completeness") showSingleCompleteness(session.run.history[session.run.viewing]);
        else if (state.route === "save") {
          showResult(session.run.viewing);
          showSave();
        }
        else showResult(session.run.viewing);
      } else throw Error("Unknown saved workflow.");
    }
    if (usesStructuredPipeline(project.checkpoint)) project.version=2;
    captureProject();
  } catch (error) {
    console.error("Pipeline resume failed",error);
    viewProject(project);
    const message = el("p", "This checkpoint could not be resumed. The saved results are available for review.");
    message.setAttribute("role", "alert");
    screen.prepend(message);
  }
}

function showProjectPicker(keepOlderOpen = false) {
  projectError.textContent = "";
  projectFile.value = "";
  const list = document.querySelector("#local-projects");
  list.replaceChildren();
  try {
    const projects = Object.keys(localStorage).filter(key => key.startsWith(projectPrefix))
      .reverse().map(storageKey => {
        try { return {storageKey, project: JSON.parse(localStorage.getItem(storageKey))}; }
        catch { return null; }
      }).filter(entry => entry && validProject(entry.project));
    projects.sort((a, b) => String(b.project.updatedAt || "").localeCompare(String(a.project.updatedAt || "")));
    const names = new Set();
    const recent = el("div", undefined, "project-list");
    const older = el("details");
    const archive = el("div", undefined, "project-list");
    for (const {project, storageKey} of projects) {
      const key = project.name.trim().toLocaleLowerCase();
      const previous = names.has(key);
      names.add(key);
      const item = button(project.name, () => {
        viewProject(project);
        projectDialog.close();
      });
      const savedAt = Date.parse(project.updatedAt);
      if (Number.isFinite(savedAt)) item.append(el("small", new Date(savedAt).toLocaleString()));
      const row = el("div", undefined, "project-row");
      const remove = button("Delete", () => {
        const confirmation = el("div", undefined, "project-confirm actions");
        confirmation.append(el("span", "Delete the browser copy of " + project.name + "?"),
          button("Confirm delete", () => {
            try {
              localStorage.removeItem(storageKey);
              if (!session.project.reviewing && session.project.saved && storageKey === projectPrefix + session.project.saved.id) {
                session.project.draft = session.project.saved;
                session.project.saved = undefined;
                projectStatus.textContent = "Browser copy deleted. This run is still open.";
                exportProjectButton.hidden = true;
              }
              showProjectPicker(previous);
            } catch {
              projectError.textContent = "The browser copy could not be deleted.";
            }
          }), button("Cancel deletion", () => {
            confirmation.remove();
            remove.focus();
          }));
        row.querySelector(".project-confirm")?.remove();
        row.append(confirmation);
        confirmation.querySelector("button").focus();
      }, "project-delete");
      remove.setAttribute("aria-label", "Delete " + project.name);
      row.append(item, remove);
      (previous ? archive : recent).append(row);
    }
    if (recent.childElementCount) list.append(el("h3", "Saved in this browser"), recent);
    if (archive.childElementCount) {
      older.append(el("summary", "Older copies (" + archive.childElementCount + ")"), archive);
      older.open = keepOlderOpen;
      list.append(older);
    }
  } catch {
    projectError.textContent = "Browser copies could not be read. You can still choose a pipeline file.";
  }
}

function downloadProject() {
  if (!session.project.saved) return;
  if (!session.project.reviewing) captureProject();
  if (screen.querySelector(".layout-phase-review")) saveProject();
  const url = URL.createObjectURL(new Blob([JSON.stringify(session.project.saved, null, 2)], {type: "application/json"}));
  const link = el("a");
  link.href = url;
  link.download = safeProjectFilename(session.project.saved.name);
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
