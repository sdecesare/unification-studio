# Code review: Surface Ontologisation v2.4.3

Reviewed at commit `22b8633` (branch `main`). All line numbers refer to that commit.

## How to use this document

This review is written to be acted on by a coding agent working in this repository, with the author deciding which findings to accept.

- Each finding has an ID, a priority, evidence with file and line references, a recommended change, and a "done when" condition.
- Findings are independent unless a dependency is stated. The suggested order is in the last section.
- Findings A1, A3 and D6 depend on decisions only the author can make. Ask before acting on them.

How the review was done:

- Every file was read in full except `legacy-workflow.js`, which was checked by outline and spot reads.
- The repository has no tests. Findings marked **Confirmed** were reproduced by executing the unmodified source files in Node 22, loading them in the order `index.html` lists them. The engine files ran with no DOM. End-to-end runs used a stand-in DOM object, not a browser.
- Everything not marked **Confirmed** is from reading the code.

## Context and constraints

The app is an MVP in public testing: a static, dependency-free browser app that takes CSV tables through a designed sequence of transformation patterns and ends with a Completeness page, a graph, and an Excel export.

| Layer | Files | Lines |
| --- | --- | --- |
| State and data shapes | `model.js` | 136 |
| Engine (no DOM) | `csv.js`, `proforma-rules.js`, `trajectory-engine.js`, `pattern-registry.js` | 576 |
| Evidence models (no DOM) | `catalogue.js`, `proforma-catalogue.js`, `completeness-model.js`, `graph-model.js`, `workbook.js` | 1,043 |
| Persistence | `storage.js` | 107 |
| Views | `app.js`, `domain-layout.js`, `domain-specification.js`, `patterns.js`, `proforma-views.js`, `graph.js` | 2,390 |
| Legacy | `legacy-model.js`, `legacy-workflow.js` | 1,268 |
| Shell | `index.html`, `styles.css`, `main.js` | 288 |

Constraints any change should preserve:

- The app must work when `index.html` is opened directly from disk (README.md:7). ES modules do not load over `file://` in most browsers, so the code must stay as classic scripts unless the author drops that requirement.
- No build step and no runtime dependencies.
- Pipelines already saved in a browser or downloaded as `.unification.json` files should either still open or be rejected with a clear message.

## Overall assessment

The structure is sound and the direction is right. The engine, the catalogue ledger and the workbook writer are separate from the views, application state is one `session` object, and transformations are described by a pattern registry. Every script except `app.js` and `main.js` loads in Node with no DOM (**Confirmed**), and a single-table pipeline ran from load to a ten-sheet workbook outside a browser (**Confirmed**).

Four things now limit the code, in this order:

1. **Nothing guards the conformance work.** The README says University A was evaluated end to end against the proforma contracts (README.md:18). The ledger and inventory logic that produces that result is the densest code in the repository and has no tests (C1).
2. **Saved pipelines grow much faster than the input.** A 300-row, 4-column table produces a saved pipeline of about 5.2 million characters, which is at the usual browser storage limit, and a 5.5 MB workbook (A4, **Confirmed**).
3. **Three generations of presentation share the same code paths.** The legacy workflows are isolated in their own files, but the pre-2.4 trajectory presentation is interleaved with the current one in eight files, selected by a version-equality test (A1, D1).
4. **The engine stops two transformations short.** Column identification and tuple reduction are executed by view code that reads global state, so a full pipeline cannot be run or tested without the view files (A2).

## What is done well (keep these)

- **Layering.** Engine and evidence-model files contain no DOM access. This is the property that makes tests possible.
- **One state object.** `session`, `createRunState`, `resetRun` and `currentProject` (model.js:12-31) replace loose globals.
- **Pattern registry.** `microPatterns` gives each pattern a title, an applicability test, an issue message and an executor (pattern-registry.js:3-50), and both the interactive path and replay call the same `applyNamePattern` and `applyUnionPattern`.
- **Event-sourced catalogue.** `proformaLedger` rebuilds lifecycle rows from transformation records instead of from what happens to be displayed (proforma-catalogue.js:32-34).
- **Applicability is reported, not assumed.** A trajectory that cannot proceed enters a `blocked` stage with a specific message (pattern-registry.js:75-99).
- **Input validation.** Checkpoints and stored patterns are validated on load (storage.js:93-107; app.js:15-21), and a failed resume is logged and falls back to review (app.js:1078-1084).
- **Careful key handling.** Domain names used as object keys go through `Object.create(null)`, `Object.hasOwn` and `defineProperty` (proforma-rules.js:41-48).
- **Datatype inference** preserves leading zeros and refuses integers outside the exact range (proforma-rules.js:8-16), and typed values reach Excel as numbers and booleans (workbook.js:160-163).
- **No HTML injection surface.** There is no `innerHTML` in any file; all text reaches the page through `textContent`.
- **Accessibility**: pressed and current states, alert and status roles, labelled controls.

---

## Architecture findings

### A1. Three presentation generations are still served, two of them interleaved
**Priority: high. Needs an author decision first.**

| Generation | Reached by | Where the code lives |
| --- | --- | --- |
| Legacy (v0.1 to v1.0): shared-domain workbench, cell-range recomposition, per-column selection | Resuming an old checkpoint only | `legacy-workflow.js` and `legacy-model.js` (1,268 lines, 23% of the JavaScript). Isolated. |
| Pre-2.4 trajectory: per-column `identify-column` steps, `Places`, six-table catalogue | Resuming a v2.0 to v2.3 checkpoint | Interleaved with current code. See below. |
| Current ("proforma", v2.4): reference carriers, single `identify-columns` step, lifecycle ledger | Every new pipeline, because `createCellTrajectory` always sets `conformanceVersion` (trajectory-engine.js:60) | `proforma-*.js` plus branches in the shared files |

The pre-2.4 generation has no file of its own. It is the `else` side of `isProformaState` tests, which appear 14 times in 8 files, and of `source.trajectory` tests, which appear 40 times in 7 files. Its main bodies:

- `trajectoryWorkbookSheets` lines 5-83 and all of `workbookPhaseInventories` (workbook.js:3-137)
- `trajectoryCatalogueSnapshot` after its first line, `legacyBuildCatalogue`, `trajectoryDomainCatalogue` (catalogue.js:19-77)
- `buildCompletenessModel` after its first line, `layoutInventory`, `trajectoryInventory` (completeness-model.js:3-18, 49-105; catalogue.js:3-13)
- `singleColumnPhases`, `recordColumnStep`, `showColumnResult`, `recordPushdownStep`, `showPushdownResult`, `catalogueTables`, and the second half of `showTupleResult` (app.js:50-63, 516-579, 609-646)
- The stage machine used when a state has no plan (trajectory-engine.js:111-135) and the old-pattern replay branch (domain-layout.js:506-532), together with the stages `initial`, `earlyColumnPushdown`, `reviewDomains` and the flags `structuralFirst` and `inlineColumnPushdown`, which current code never sets to anything but one value

Why it matters: a change to the current presentation has to be made while keeping the other side of each branch working, and nothing exercises that other side.

Recommended change: ask the author which saved formats must stay resumable. The lowest-cost answer for an MVP is: only v2.4 checkpoints resume; older pipelines open in read-only review, which needs just `viewProject` and their stored phase snapshots. Under that answer, delete the legacy files and the bodies listed above. If older checkpoints must resume, move the pre-2.4 bodies into a `legacy-trajectory.js` so the shared files have one path.

Done when: the decision is recorded, and each function in `catalogue.js`, `workbook.js`, `completeness-model.js` and the downstream part of `app.js` has one presentation path.

### A2. The engine stops before the last two transformations
**Priority: high.**

`microPatterns.identifyColumns`, `tupleReduction` and `completeness` have a title and description but no `execute`, `needed` or `issue` (pattern-registry.js:38-49). Their logic lives in view files and reads `session`:

- Tuple reduction: `recordTupleStep` (app.js:595-601)
- Column identification: `recordAllColumnsStep` (proforma-views.js:3-8), calling the pure `proformaColumnIdentification`
- Running everything: `runEntirePattern` (app.js:447-462), which ends by rendering a page

Around this, the older "single table" screens are reused for the last phases. `downstreamHistory` fabricates a history whose cell steps have identical `before` and `after`, plus `carried` and `projection` entries (model.js:111-131). `session.run.history` is both derived from the records and pushed to directly (model.js:98-104; proforma-views.js:7).

Consequences: replaying a saved pattern must go through `enterTrajectoryDownstream`, which renders (domain-layout.js:474-484); the review's end-to-end run needed a stand-in DOM for this reason; and the same pattern has two names, for example `identifyColumns` in the registry and `identify-columns` in the records (see D4).

Recommended change: add `execute` functions for column identification and tuple reduction to the engine, taking and updating `state` only. Make `downstreamHistory` the single way to obtain the history and stop pushing to `session.run.history`. Have the views call the registry for all eight patterns.

Done when: a test can take source tables, domains and a plan, and obtain the final tuples, mappings and provenance by loading only the engine and evidence-model files.

### A3. `app.js` and the script order still carry the structure
**Priority: medium. Ask the author about the load constraint before a larger change.**

- `index.html` lists 20 scripts in an order that is the only statement of the dependency graph (index.html:8-27). Several pairs depend on each other in both directions: `trajectory-engine.js` and `pattern-registry.js`; `catalogue.js` and `proforma-catalogue.js`; `completeness-model.js` and `proforma-catalogue.js`. This works because the calls happen after all scripts have loaded.
- `storage.js` is not self-contained. `writeProject` uses `projectPrefix` and the `projectStatus` element declared in `app.js` (storage.js:7-18; app.js:827-828), and `scheduleProjectCapture` calls `captureProject` in `app.js` (storage.js:84-91).
- `app.js` (1,195 lines) holds the DOM helpers, the table renderer, the CSV loading screen, the downstream screens, the Completeness screen, the pattern library and the whole project lifecycle. Startup code is spread through it (app.js:15-21, 808-823, 827-830, 944-977, 1087-1089, 1157-1195), while `main.js` is one call.
- File names no longer match contents. `domain-layout.js` holds the trajectory screens; the domain screen is in `domain-specification.js`. `patterns.js` holds the trajectory designer; the pattern definitions are in `pattern-registry.js`.
- The split left debris: comments describing functions that moved elsewhere, separated by runs of blank lines (for example domain-layout.js:3-18 and 535-550; patterns.js:3-27; app.js:8-13 and 440-446).

Recommended change, keeping classic scripts:

| New file | Taken from `app.js` |
| --- | --- |
| `dom.js` | `el`, `button`, `grid`, `setTableDisplay`, `renderPhases` |
| `load-view.js` | `stageCsvFiles` |
| `downstream-views.js` | `singlePhases` to `showTupleResult` |
| `completeness-view.js` | `showSingleCompleteness`, `addCompletenessGraph`, `addPatternAction` |
| `pattern-library.js` | `showSave`, `openLibrary`, pattern storage |
| `project.js` | `checkpointProject`, `captureProject`, `viewProject`, `resumeProject`, the picker and download |
| `main.js` | All element lookups, event listeners and observers |

Rename `domain-layout.js` to `trajectory-views.js` and `patterns.js` to `trajectory-designer.js`. Make `writeProject` return a result and let the caller update the status element. Remove the orphaned comments and blank runs. Add a short file map to the README.

Done when: `storage.js` loads and runs without `app.js`, only `main.js` executes code at load time, and no file contains a comment about a function defined elsewhere.

### A4. Saved pipelines and workbooks grow much faster than the input
**Priority: medium, rising to high if testers use real datasets. Confirmed.**

Measured for one table with 4 columns, one domain per column, standard trajectory:

| Input rows | Saved pipeline (JSON characters) | Of which checkpoint | Workbook | Rebuilding snapshots for one autosave |
| --- | --- | --- | --- | --- |
| 30 | 0.59 million | 0.44 million | 0.86 MB | 22 ms |
| 300 | 5.20 million | 4.35 million | 5.46 MB | 161 ms |
| 1,500 | 25.90 million | 21.85 million | 26.05 MB | 623 ms |

Browsers typically allow about 5 MB of local storage per site, shared by every saved pipeline. Autosave therefore stops working at roughly 300 rows × 4 columns for a single pipeline. The failure is reported in the status line (storage.js:14-16) and nothing is lost, but the user is left with download as the only way to keep work.

Causes:

- Every transformation record stores complete `before` and `after` copies of every table, and every cell is an object with its own `origin` (trajectory-engine.js:47-53, 205, 222; pattern-registry.js:129, 142). The size is steps × cells × about 150 characters.
- The saved file also stores the phase snapshots and Completeness tables, which are derived from the records (storage.js:45-82).
- The workbook is an uncompressed ZIP with every cell as an inline string (workbook.js:160-163, 216-247).
- Each autosave rebuilds every phase snapshot. For each phase the ledger is replayed from the first record twice (proforma-catalogue.js:311-312), and twice more per step for catalogue changes (catalogue.js:84-88), each time comparing whole tables with `JSON.stringify` (proforma-catalogue.js:132). The time is acceptable at these sizes.

Recommended change, in order of value:

1. State the practical limit in the README and warn on the load screen above a threshold of cells.
2. Stop saving `before` and `after` in records. The engine is deterministic and `replayComposedPattern` already rebuilds state from source tables, a plan and the recorded choices (pattern-registry.js:148-172). Save those and derive the tables on open.
3. Stop saving phase snapshots for current pipelines; rebuild them on open.
4. Compress the workbook with the browser's built-in `CompressionStream("deflate-raw")`, which needs no dependency.

Done when: a 1,500-row, 4-column pipeline autosaves, and the README states the tested limit.

### A5. Completeness still passes through the renderer
**Priority: low.**

Saving is now built from structured data for current pipelines (storage.js:43-82), which removes the earlier dependence on scraping the page. Three remnants:

- The Completeness tables are obtained by rendering each grid and reading its model back from a `WeakMap` keyed by DOM node (app.js:661-668).
- `session.ui.completeness` is only set by rendering that page, and the saved Completeness phase depends on it (storage.js:56-60). A pipeline that reached tuple reduction but whose Completeness page was never shown saves without that phase.
- `completenessGraph` serialises every table into a `data-` attribute on each render (graph.js:5). Only the legacy capture path reads it (app.js:918).

Recommended change: add a pure `completenessTables(model)` that returns the table views, used by the page, the graph, the snapshot and the workbook. Remove the attribute. The legacy `MutationObserver` (app.js:1195) and `projectTable` (app.js:881-892) go with A1.

---

## Design findings

### D1. A version number is used as a feature switch
**Priority: high.**

`isProformaState` is `state?.conformanceVersion === proformaVersion`, with `proformaVersion = 4` (proforma-rules.js:3, 6). Every presentation branch in A1 depends on it. The first time `proformaVersion` is raised to 5, every pipeline saved with version 4 will stop matching and will be rendered, exported and inventoried by the pre-2.4 code paths, with records that contain reference carriers those paths do not understand. Nothing will report an error.

Recommended change: separate the two meanings. Keep a discriminator for the presentation (for example `state.presentation === "proforma"`) and treat the version as a number to migrate: on load, upgrade older versions step by step or reject them with a message.

Done when: raising the version constant cannot change which code path renders an existing pipeline.

### D2. Phase identity is derived from display titles
**Priority: medium. Confirmed.**

`proformaPhaseName` builds the phase name used throughout the ledger and inventories by lower-casing the step's title (proforma-catalogue.js:24-30). Other code must then repeat the resulting strings as literals: `"specify_domains"`, `"build_catalogue"`, `"tuple_arity_reduction"` (proforma-catalogue.js:114, 219-222).

Observed: a table with two groups of same-domain columns needs "Push down column names" twice. Both steps get the phase name `push_down_column_names`, and the sidebar shows two entries with the identical title. `constructed_on`, `retired_on`, `input_from_transformations` and `last_shown_on` values then cannot say which of the two is meant. No wrong data resulted in the case tested.

Related places where behaviour still depends on display text:

- `page()` infers the saved route from its title when no route is passed, and tests for a title, `"Loaded table"`, that nothing passes any more (app.js:130-139).
- Labels are cut out of titles with `step.title.slice("Surfontologise ".length)` (catalogue.js:126; workbook.js:47).
- A column is treated as holding column identifiers when every value starts with `"COL-"` (proforma-views.js:29-30).
- Sheet and phase headings are matched by name: `"Load"`, `"Completeness"` (storage.js:69-71).

Recommended change: give each record a stable phase id when it is created, for example the plan index plus a run counter, which records already partly carry as `planIndex`. Keep the title for display only. Define the fixed phase ids once as constants.

Done when: renaming a title changes nothing but what the user reads, and two runs of one pattern have distinct phase ids.

### D3. Rows, inventories and result sets are positional arrays
**Priority: medium.**

- Completeness data is a list of six-element arrays, `[name, headings, rows, kind, phase, kinds]`, read back with gaps such as `([name, , , kind, phase])` (completeness-model.js:57-63, 101; proforma-catalogue.js:352-368; app.js:661). In the current path the fourth and fifth elements are never read, and the value `"surfontologise_cells"` (proforma-catalogue.js:360, 362) matches no real phase name.
- Inventory rows are seven-element arrays, built with nested conditionals and then corrected by index: `inventory.rows[0][4] = "load"`, `row[6] = ...`, `row[5] === "build_catalogue"` (proforma-catalogue.js:211-253, 276-285).
- Catalogue rows keep their lifecycle in the last two positions, addressed as `row.at(-1)` and `row.slice(0, -2)`, with a separate table of key lengths that must match the schemas (proforma-catalogue.js:3-22, 41-52).
- Two constructors make the same shape: `workbookTable` (catalogue.js:15-17) and `tableView` (model.js:37-39).
- Functions that accept two table shapes tell them apart by inspection (catalogue.js:27, 37; proforma-rules.js:19; proforma-catalogue.js:106). The comment at model.js:7-11 describes the shapes but nothing enforces them.

Recommended change: use objects with named fields inside the models and convert to arrays only where a table is rendered or exported. Add JSDoc `@typedef`s for source table, trajectory table, table view, transformation record and carrier, and put `// @ts-check` at the top of the engine and model files. This gives editor type checking with no build step.

### D4. Two vocabularies for transformation kinds
**Priority: medium. Do with A2.**

Preparation records use the registry's ids: `identifyCells`, `columnPushdown`, `columnNames`. Downstream records use a different set: `pushdown`, `identify-column`, `identify-columns`, `tuple-reduction`. Two of those differ by one letter and both are live: `identify-columns` is the real record and `identify-column` is a per-column projection of it (model.js:125-126). The registry calls the same patterns `identifyColumns` and `tupleReduction`.

Also:

- `legacyPreparationKind` classifies new records as well as old ones, falling back to a lookup by title when `patternId` is missing (model.js:67-73, 89-92). The old-pattern replay branch adds records without `patternId` (domain-layout.js:517, 525).
- `preparationRecords` is a getter that can migrate and mutate the state on any call (model.js:75-87), and it is called inside loops (catalogue.js:4-10).

Recommended change: use the registry ids as the only kinds. Require `patternId` when a record is added. Run the old-format migration once, when a checkpoint is loaded.

### D5. The reserved-name check covers only some generated tables
**Priority: medium. Confirmed.**

The load screen rejects a source table whose name is one of the 15 catalogue tables (app.js:303). The app also generates `cells_in_columns`, `column_objects`, `column_objects_values`, `column_to_generic_place_mapping`, `object_source_provenance` and `<table>_tuples`. `referenceCarrier` knows about most of these (proforma-rules.js:42-44); the load check does not.

Observed: a source table named `cells_in_columns` loads without complaint. At the first column pushdown the ledger treats the generated relation as the same carrier: the source table's own columns are marked retired and replaced by `cells` and `columns`, and the single resulting carrier is still flagged as a source table.

Recommended change: one `reservedCarrierNames` list, used by both the load check and `referenceCarrier`, and a check that no source table name equals another's `_tuples` name.

Done when: loading a table with any generated name is rejected with the existing message.

### D6. Value equality inside a domain follows the column datatype
**Priority: medium. Confirmed behaviour; the intent needs the author.**

- Two columns assigned to one domain, one inferred as integer and one as text: the values `1` and `"1"` receive different identifiers (`C1-01` and `C1-03` in the test). The description shown to the user says equal domain values reuse identifiers (trajectory-engine.js:206).
- A column containing both `1` and `2.5` is inferred as `string`, because the pattern for `number` requires a decimal point in every value (proforma-rules.js:13). `typedValue` accepts both forms (proforma-rules.js:25), so the user can correct it by hand.

Recommended change: ask the author whether a domain should have one datatype. If so, validate that at domain specification and compare values in a canonical form. Let `number` inference accept integers when at least one value has a decimal part.

### D7. Graph node types are inferred from table and column names
**Priority: low.**

`fieldNode` decides whether a value is an identifier, place, domain, table or source column with a 50-line chain of tests on headings and field names, including a suffix test for `_tuples` (graph-model.js:38-90). The catalogue already records which columns hold identifiers (`object_columns`) and which domain each column belongs to, and the Completeness data already carries a per-column kind (the sixth element in D3). Have the Completeness model give each table its column roles and let the graph read them.

### D8. Failure is reported in five ways
**Priority: low.**

`{error}` (trajectoryDomains), `null` (unionTrajectory, sourceProvenance), `false` (applyUnionPattern), a message string where `undefined` means success (replayComposedPattern, applyTrajectoryPattern), and `throw`. Two of the throws are inside click handlers and would surface only in the console: `proformaColumnIdentification` (proforma-rules.js:65) and `startCellTrajectory` (domain-layout.js:98). Choose one result shape for expected failures and show the two thrown messages in the page.

---

## Clean-code findings

### C1. No tests, linter or formatter
**Priority: high. Prerequisite for A1, A2 and A4.**

There is no `package.json`, test or CI. The code is now in a state where tests need no tooling beyond Node: load the scripts named in `index.html`, in order, into one `node:vm` context, omitting `app.js` and `main.js`. That is how this review's checks were run.

Tests to write first:

1. **A golden test for the University A case.** Put the source CSVs, domain assignments and plan in the repository as a fixture, and assert the catalogue tables, each phase inventory, the tuples and the provenance rows. This turns the conformance claim in the README into something that fails when broken. It needs A2 for the last two phases, or a stand-in DOM until then.
2. `proformaLedger` and `proformaInventory` on small hand-checked cases: construct, retire, re-register with changed fields, the same pattern run twice.
3. `advanceComposedPlan`: not-needed patterns are passed, each `issue` blocks, the final checks block.
4. `replayComposedPattern`: missing choice, incompatible choice, successful replay.
5. `pushColumnNames`, `pushCarrierNames`, `unionTrajectory`, including the `origin` of every output cell.
6. `parseCsv`, `inferDatatype`, `typedValue`, including the cases in D6.
7. `validProject` and `validCheckpoint` with one saved file from each released version, kept as fixtures. This also answers A1 with evidence.
8. `workbookColumn`, `workbookXmlEscape` and a workbook that opens.

Add ESLint (recommended rules plus `no-unused-vars` and `no-shadow`) and Prettier. These are development tools and do not affect the no-build constraint.

Done when: `node --test` passes locally and in a GitHub Actions workflow, and test 1 exists.

### C2. Two code styles
**Priority: medium.**

Older code is conventionally spaced. Code added since v2.0 is written compressed, without spaces and with several statements per line, sometimes in the same file. Examples: domain-specification.js:75 and :94, app.js:361, proforma-catalogue.js:228-249, patterns.js:79-80. Across the JavaScript, 321 lines exceed 120 characters.

Recommended change: run Prettier once with a 100 or 120 column limit, in a commit containing nothing else, before other work. Then name the intermediate values in the longest expressions it exposes, starting with `proformaInventory`.

### C3. Long functions
**Priority: medium.**

| Function | Location | Lines |
| --- | --- | --- |
| `proformaLedger`: eleven inner functions sharing mutable maps | proforma-catalogue.js:34-184 | 151 |
| `proformaInventory` | proforma-catalogue.js:211-253 | 43, with chains of nested conditionals (lines 228, 234, 248-249) |
| `completenessGraph` | graph.js:3-230 | 228 |
| `stageCsvFiles` | app.js:273-429 | 157 |
| `showColumnDomainLayout` | domain-specification.js:14-162 | 149 |
| `showTrajectoryStage` | domain-layout.js:323-446 | 124 |
| `showSharedDomainWorkbench`, `showLegacyDomainLayout` (legacy) | legacy-workflow.js:3-617, 619-1094 | 615 and 476 |

`proformaLedger` matters most. Suggested shape: a small `Ledger` object holding `data`, `carriers` and `phase` with methods `put`, `retire`, `registerCarrier` and `retireCarrier`, and one function per record kind that applies that record to the ledger. That also allows the ledger to be advanced one record at a time, which removes the repeated replays in A4. In `showTrajectoryStage`, separate "which choices are available" and "is this choice valid", which are pure, from building the form.

### C4. Positional and boolean parameters
**Priority: medium.**

Call sites that cannot be read without the definition: `showDomainLayout(tables, pieces, null, files, true)` (domain-layout.js:70); `page(3, title, text, false, undefined, "result")` (proforma-views.js:44); `proformaLedger(state, pipeline, [], [], false)` (proforma-catalogue.js:255); `proformaInventory(ledger, phase, description, shown, false, previous)` (proforma-catalogue.js:301); `trajectoryTable(item, undefined, undefined, undefined, column)` (domain-layout.js:351). Use an options object, as `grid` already does, and separate functions where a boolean selects a mode.

### C5. Duplication
**Priority: medium.** Each row is a small, safe extraction.

| Repeated code | Occurrences | Suggested single definition |
| --- | --- | --- |
| The 12 provenance column names | app.js:623; catalogue.js:72; completeness-model.js:88; proforma-catalogue.js:174, 339, 366 | `PROVENANCE_COLUMNS` |
| The 7 inventory column names | app.js:649; workbook.js:134, although `inventoryHeadings` exists (proforma-catalogue.js:23) | use the constant |
| Table label `[dataset, name].filter(Boolean).join(" / ")` | 15 places in 7 files | `tableLabel(item)` |
| Blob download | app.js:1175; domain-layout.js:608; legacy-workflow.js:1038 | `downloadBlob(blob, filename)` |
| Filename cleaning, two different character sets | storage.js:4; domain-layout.js:611 | `safeFilename(name, extension)` |
| Title to phase slug | `phaseSlug` (proforma-catalogue.js:24); `phaseName` (workbook.js:89) | one function |
| Tuple table name | `tupleTableName` exists (proforma-catalogue.js:25); rebuilt at completeness-model.js:50-51, catalogue.js:69, app.js:616 | use the function |
| Rebuilding staged files from tables | domain-layout.js:86-88; domain-specification.js:99-101; legacy-workflow.js:650-653 | `tablesToStagedFiles(tables)` |
| Link highlighting | app.js:481-487; domain-layout.js:265-269 | `highlightLinks(root, id)` |
| Clearing run fields by hand | domain-layout.js:177-178, 221-222; legacy-workflow.js:1143-1146 | `resetRun()` |
| Current project | `session.project.saved||session.project.draft` at domain-layout.js:174 | `currentProject()` |
| Integer pattern, written twice | proforma-rules.js:12, 24 | one constant |
| Identifier prefixes `C`, `COL-`, `TUP-` | trajectory-engine.js:183; proforma-rules.js:62; app.js:519, 597; proforma-views.js:30 | one `identifiers` helper |

### C6. Names and terms
**Priority: low.**

- "Proforma", PF01, PF02, PF04 and "vocabulary v0.10" (proforma-catalogue.js:266, 370; README.md:16) are used without definition. Add a short glossary to the README, with a pointer to the source documents.
- The same thing has several names: `project` in code and "pipeline" in the UI; `identify` in code and "surfontologise" in the UI; `single` and `shared` as mode names when the live mode is the trajectory.
- `workbookTable` builds tables for the page, the ledger and the graph as well as the workbook.
- `legacyPreparationKind` and `legacySourceColumnPath` are called on current data (model.js:90, 121).

### C7. Magic values
**Priority: low.**

- Navigation offsets: `position + (state.plan ? 4 : 3)` (domain-layout.js:237, 339) and `renderTrajectoryNavigation(state, -1)` (patterns.js:95).
- Phase numbers passed to `page()` and the group number `0.5` (app.js:69, 93-94).
- Two different colour palettes for the same purpose (domain-specification.js:18; legacy-workflow.js:632).
- Graph layout constants `285`, `36`, `360`, `800`, `1120` (graph.js:147-201).
- Output name `"unified.csv"` (trajectory-engine.js:270).

### C8. Small defects and leftovers
**Priority: low.**

- No callers: `trajectoryBuildCatalogue` (catalogue.js:132-134) and `trajectoryMembershipGrid` (domain-layout.js:114-120).
- Unreachable line: app.js:915, because the line before it has already pushed when `sections` is empty.
- `.graph-arrow` in `styles.css` is not used.
- Renaming a domain to the name of an existing domain merges the two without warning (domain-specification.js:113-118). Confirm with the author whether that is intended.
- The graph `<svg>` has `role="img"` (graph.js:155) but contains focusable `role="button"` nodes. Use `role="group"` with the same label.
- `validProject` does not require `id` (storage.js:25), and `writeProject` builds the storage key from it (storage.js:11). An imported file without an id would be stored under a key ending in `undefined`.
- The version string is hard-coded in three places (index.html:6, 30; README.md:1).

---

## Suggested order of work

| Step | Findings | Why this position |
| --- | --- | --- |
| 1 | C2 formatter commit | Makes every later diff readable. Mechanical. |
| 2 | C1 tests 2 to 8, with the test loader | A safety net using code that already runs without a DOM. |
| 3 | A1 decision, then removal or isolation | The author's decision. Removes the second path from every shared function. |
| 4 | D1 | One-line risk with a small fix; do it before the version constant is next raised. |
| 5 | A2, D4 | Completes the engine, then C1 test 1 (the University A golden test) can run without a DOM. |
| 6 | D2, D3, C3 for `proformaLedger` | Restructure the ledger with the golden test in place. |
| 7 | A4 | Smaller saved files; easiest once the ledger can advance one record at a time. |
| 8 | A3 | File moves and renames, safe once tests exist. |
| 9 | D5, D6, D7, D8, A5, C4 to C8 | Individually small; can be taken at any time after step 2. |

Steps 1, 2 and 4 are worth doing now. D5 is the only confirmed defect that produces wrong catalogue output, and it needs an unusual table name to trigger. A4 is the one most likely to be met by a tester.
