"use strict";

// Startup: connects the fixed page controls to their actions and opens the
// first screen. Everything else only declares functions and constants.

loadStoredPatterns();

count.textContent = session.patterns.length;

document.querySelector("#open-library").addEventListener("click", openLibrary);

new MutationObserver(refreshValuesControl).observe(screen, {
  childList: true, subtree: true, attributes: true, attributeFilter: ["open"]
});

originalsToggle.addEventListener("click", () => {
  const visible = originalsToggle.getAttribute("aria-pressed") !== "true";
  originalsToggle.setAttribute("aria-pressed", String(visible));
  originalsToggle.textContent = visible ? "Show all IDs" : "Show values in all tables";
  screen.querySelectorAll("table:has(.table-display-toggle)").forEach(node => setTableDisplay(node, visible));
});

document.querySelector("#new-project").addEventListener("click", startNewProject);

document.querySelector("#save-and-new").addEventListener("click", () => {
  if (!session.project.saved) {
    const name = newProjectName.value.trim();
    if (!name) {
      newProjectError.textContent = "Enter a pipeline name.";
      newProjectName.focus();
      return;
    }
    nameDraft(name);
  }
  downloadProject();
  newProjectDialog.close();
  resetProject();
});

document.querySelector("#skip-and-new").addEventListener("click", () => {
  newProjectDialog.close();
  resetProject();
});

openProjectButton.addEventListener("click", () => {
  showProjectPicker();
  projectDialog.showModal();
});

projectFile.addEventListener("change", async () => {
  const [file] = projectFile.files;
  if (!file) return;
  try {
    viewProject(JSON.parse(await file.text()));
    projectDialog.close();
  } catch (error) {
    projectError.textContent = error.message;
  }
});

exportProjectButton.addEventListener("click", () => {
  if (session.project.saved) {
    downloadProject();
    return;
  }
  const dialog = document.querySelector("#name-download-dialog");
  const holder = document.querySelector("#name-download-form");
  holder.replaceChildren(projectSetup(() => {}, () => {
    dialog.close();
    downloadProject();
  }));
  dialog.showModal();
});

new MutationObserver(()=>{if (!usesStructuredPipeline(currentProject().checkpoint)) captureProject();}).observe(screen,{childList:true,subtree:true});

showLoad();
