"use strict";

// The screen for choosing, naming and typing CSV files before a pipeline starts.

function showLoad() {
  stageCsvFiles();
}

function stageCsvFiles(files = [], openPicker = false) {
  page(0, "Load CSV files", "Add CSVs one at a time or in batches. Remove any table you don’t want to load.");
  document.querySelector("#progress").closest("nav").hidden = true;
  exportProjectButton.hidden = !session.project.saved;
  const input = el("input");
  input.type = "file";
  input.accept = ".csv,text/csv";
  input.multiple = true;
  input.setAttribute("aria-label", "Choose CSV files");
  const previews = el("div", undefined, "grid");
  const message = el("p");
  message.setAttribute("role", "alert");
  let reading = false;

  function asTable(file) {
    const [first, ...rest] = file.rows;
    const rawRows=file.hasHeader?rest:file.rows;
    const columnTypes=sourceColumnTypes(rawRows,first.length,file.columnTypes);
    return {
      name: file.name.trim(),
      dataset: file.dataset?.trim() || "",
      columns: file.hasHeader ? first : first.map((_, index) => "Column " + (index + 1)),
      columnTypes,
      rows: rawRows.map(row=>row.map((value,index)=>typedValue(value,columnTypes[index])))
    };
  }

  const load = button("Load tables", () => {
    const candidates = files.map(asTable);
    const keys = candidates.map(item => JSON.stringify([item.dataset, item.name]));
    if(candidates.some(item=>catalogueNames.includes(item.name))){
      message.textContent="A source table name conflicts with a catalogue table. Choose a distinct table name.";return;
    }
    if (candidates.some(item => !item.name) || new Set(keys).size !== keys.length) {
      message.textContent = "Give each table a non-empty name that is unique within its dataset.";
      return;
    }
    resetRun();
    openProjectButton.hidden = true;
    exportProjectButton.hidden = false;
    if (!session.project.reviewing) currentProject().sources = candidates;
    document.querySelector("#progress").closest("nav").hidden = false;
    showTrajectoryCatalogue(candidates, files);
  }, "primary");

  function updateLoadButton() {
    openProjectButton.hidden = reading || files.length > 0 || Boolean(session.project.saved);
    load.disabled = reading || !files.length || files.some(file => !asTable(file).rows.length);
    load.textContent = files.length === 1 ? "Load table" :
      files.length > 1 ? "Load " + files.length + " tables" : "Load tables";
  }

  function refresh() {
    previews.replaceChildren();
    files.forEach((file, index) => {
      const pane = el("section", undefined, "pane");
      const nameLabel = el("label", "Table name", "field");
      const name = el("input");
      name.type = "text";
      name.value = file.name;
      name.addEventListener("input", () => { file.name = name.value; });
      nameLabel.append(name);
      const datasetLabel = el("label", "Dataset name", "field");
      const dataset = el("input");
      dataset.type = "text";
      dataset.value = file.dataset || "";
      dataset.placeholder = "Optional, e.g. uni_a";
      dataset.addEventListener("input", () => {
        file.dataset = dataset.value;
        checkpointProject({mode: "load", files});
      });
      datasetLabel.append(dataset);
      const headerLabel = el("label");
      const header = el("input");
      header.type = "checkbox";
      header.checked = file.hasHeader;
      headerLabel.append(header, " First row contains column names");
      const preview = el("div");
      const typePanel=el("details",undefined,"field");
      typePanel.append(el("summary","Column data types"));
      function updateTypes(){
        const candidate=asTable(file);
        typePanel.replaceChildren(el("summary","Column data types"));
        candidate.columns.forEach((name,index)=>{
          const label=el("label",name,"field");
          const select=el("select");
          select.setAttribute("aria-label","Data type for "+name);
          for(const type of ["string","integer","number","boolean"]){
            const option=el("option",type);option.value=type;select.append(option);
          }
          select.value=candidate.columnTypes[index];
          select.addEventListener("change",()=>{
            const raw=file.hasHeader?file.rows.slice(1):file.rows;
            if(select.value!=="string"&&raw.some(row=>row[index]!==""&&typeof typedValue(row[index],select.value)==="string")){
              message.textContent="Some values are incompatible with "+select.value+" in "+name+".";
              select.value=asTable(file).columnTypes[index];return;
            }
            (file.columnTypes ||= [...candidate.columnTypes])[index]=select.value;
            updatePreview();checkpointProject({mode:"load",files});
          });
          label.append(select);typePanel.append(label);
        });
      }
      function updatePreview() {
        const candidate = asTable(file);
        preview.replaceChildren(grid(file.filename + " · " + candidate.rows.length + " rows",
          candidate.columns, candidate.rows.slice(0, 20)));
        if (!candidate.rows.length) preview.append(el("p", "This table needs at least one data row."));
        if (candidate.rows.length > 20) preview.append(el("p", "Showing the first 20 rows."));
        updateLoadButton();
      }
      header.addEventListener("change", () => {
        file.hasHeader = header.checked;
        file.columnTypes=undefined;
        updateTypes();updatePreview();
      });
      pane.append(nameLabel, datasetLabel, headerLabel, typePanel,preview, button("Remove " + file.filename, () => {
        files.splice(index, 1);
        refresh();
      }));
      previews.append(pane);
      updateTypes();updatePreview();
    });
    updateLoadButton();
    checkpointProject({mode: "load", files});
  }

  input.addEventListener("change", async () => {
    const chosen = [...input.files];
    if (!chosen.length) return;
    reading = true;
    input.disabled = true;
    updateLoadButton();
    const errors = [];
    for (const file of chosen) {
      try {
        const rows = parseCsv(await file.text());
        const defaultName = file.name.replace(/\.csv$/i, "");
        files.push({filename: file.name, name: defaultName, defaultName, rows, hasHeader: true});
      } catch (error) {
        errors.push(file.name + " · " + error.message);
      }
    }
    if (!input.isConnected) return;
    reading = false;
    input.value = "";
    input.disabled = false;
    message.textContent = errors.join(" ");
    refresh();
  });

  const actions = el("div", undefined, "actions");
  actions.append(input);
  screen.append(projectSetup(() => checkpointProject({mode: "load", files})), actions, message, previews, load);
  refresh();
  if (openPicker) input.click();
}
