"use strict";

// Saving a finished trajectory as a reusable pattern, and the pattern library dialog.

const storageKey = "unification-studio-domain-layout-patterns-v1";

function loadStoredPatterns() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
    if (!Array.isArray(stored)) throw Error("Invalid pattern storage.");
    session.patterns = stored.filter(item=>item && typeof item.name==="string" && typeof item.operation==="string");
  } catch {
    session.storageError = "Saved patterns could not be read from this browser.";
  }
}

function showSave(configuration) {
  const trajectory = configuration?.operation === trajectoryWorkflow || Boolean(session.run.source?.trajectory && !configuration);
  const shared = configuration?.operation === sharedWorkflow;
  const settings = configuration || (trajectory ? trajectoryPatternConfig(session.run.source.trajectory) : {
    operation: fullWorkflow, domain: "own", matching: "exact", phases: [...fullPhases, "Completeness"], columnScope: "all"
  });
  const dialog = document.querySelector("#save-pattern-dialog");
  const holder = document.querySelector("#save-pattern-form");
  const form = el("form");
  function field(labelText, defaultValue, multiline = false) {
    const label = el("label", labelText, "field");
    const input = el(multiline ? "textarea" : "input");
    if (!multiline) input.type = "text";
    input.value = defaultValue;
    input.required = true;
    label.append(input);
    form.append(label);
    return input;
  }
  const name = field("Pattern name", trajectory ? "Domain transformation" : shared ? "Multi-table transformation"
    : session.run.source?.name === "salary.csv" ? "University B transformation" : "Table transformation");
  const applies = field("Applies when",
    trajectory ? "The input tables have the same ordered column structure. The recorded domain and name-pushdown decisions apply." : shared ? "The input tables share the named columns used by these domains."
      : "Every column of a CSV should be identified, pushed down, and represented as a place in a tuple.", true);
  const check = field("Output check",
    trajectory ? "One tuple per final unified row, with a mapping and provenance record for each place." : "One tuple per input row and one tuple-place mapping per input cell.", true);
  const error = el("p");
  error.setAttribute("role", "alert");
  const save = el("button", "Save pattern", "primary");
  save.type = "submit";
  const actions = el("div", undefined, "actions");
  actions.append(save, button("Cancel", () => dialog.close()));
  form.append(el("h2", "Saved phases"));
  const phases = el("ul");
  phases.append(...settings.phases.map(phase => el("li", phase)));
  form.append(phases);
  form.append(el("p", trajectory ? "On reuse · Apply the saved domain declarations and name-pushdown choices, generating fresh identifiers and a new trajectory." : shared ? "On reuse · Apply the saved domains and matching rules to tables with the same names and columns."
    : "On reuse · Run each phase on all columns of a fresh CSV."),
    el("p", "Repository · " + (session.patterns.length || "Empty")), error, actions);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const pattern = {...settings, name: name.value.trim(), applies: applies.value.trim(), check: check.value.trim()};
    if (!pattern.name || !pattern.applies || !pattern.check) {
      error.textContent = "Complete all three fields.";
      return;
    }
    try {
      localStorage.setItem(storageKey, JSON.stringify([...session.patterns, pattern]));
    } catch {
      error.textContent = "This browser could not save the pattern. Your entries are still here.";
      return;
    }
    session.patterns.push(pattern);
    count.textContent = session.patterns.length;
    dialog.close();
    screen.querySelector(".pattern-save-status")?.remove();
    const saved = el("p", "Pattern saved.", "hint pattern-save-status");
    saved.setAttribute("role", "status");
    screen.prepend(saved);
  });
  holder.replaceChildren(form);
  dialog.showModal();
}

function openLibrary() {
  const list = document.querySelector("#patterns");
  count.textContent = session.patterns.length;
  list.replaceChildren();
  if (session.storageError) list.append(el("p", session.storageError));
  const apply = session.run.applySharedPattern;
  const matchingPatterns = session.patterns.filter(pattern => apply?.trajectory
    ? pattern.operation === trajectoryWorkflow || (apply.singleTable && pattern.operation === fullWorkflow)
    : pattern.operation !== trajectoryWorkflow && (pattern.operation === sharedWorkflow) === Boolean(apply));
  if (!matchingPatterns.length) list.append(el("p", "No saved patterns for this workflow yet."));
  for (const pattern of matchingPatterns) {
    const item = el("article");
    item.append(el("h3", pattern.name), el("p", pattern.applies));
    if (pattern.operation === fullWorkflow) item.append(el("p", [...fullPhases, "Completeness"].join(" → ")));
    if (pattern.operation === sharedWorkflow || pattern.operation === trajectoryWorkflow) item.append(el("p", pattern.phases.join(" → ")));
    const error = el("p");
    error.setAttribute("role", "alert");
    item.append(
      button("Use pattern", () => {
        if (apply) {
          const message = apply(pattern);
          if (message) error.textContent = message;
          else library.close();
          return;
        }
        session.run.activePattern = pattern;
        session.run.selection = null;
        library.close();
        if (session.run.table && (pattern.operation !== fullWorkflow || session.run.history.length === 0)) showSelect();
        else {
          session.run.source = null;
          showLoad();
          screen.insertBefore(el("p", "Load a CSV to use " + pattern.name + ".", "hint"), screen.children[2]);
        }
      }, "primary"), error);
    list.append(item);
  }
  library.showModal();
}
