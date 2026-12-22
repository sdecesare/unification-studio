# Code review: Surface Ontologisation v2.4.3

First written against commit `22b8633` (v2.4.3 as published). Updated on 2026-12-22 to match the restructured code at commit `06d206f` on branch `tests/browser-playwright`. All file names and line numbers refer to that commit, with the app in `app/`.

## How to use this document

This review is written to be acted on by a coding agent working in this repository, with the author deciding which findings to accept.

- Each finding has an ID, a status, a priority, evidence with file and line references, a recommended change, and a "done when" condition.
- Finding IDs are stable. The known-issue tests in `tests/` refer to them.
- Findings are independent unless a dependency is stated. The suggested order is in the last section.
- Findings A1 and D6 depend on decisions only the author can make. Ask before acting on them.

How the review was done:

- Every file was read in full except `legacy-workflow.js`, which was checked by outline and spot reads.
- Findings marked **Confirmed** were reproduced by running the code. Where a test now covers the behaviour, the test is named.
- The restructure described under "Changes since the first version" was checked by 109 engine tests and 14 browser journeys, with stored expected outputs for 48 pipeline cases unchanged before and after.
- Everything not marked **Confirmed** is from reading the code.

## Changes since the first version

| Finding | Status now |
| --- | --- |
| A2. Engine stops before the last two transformations | Done for the current presentation. Residue noted below. |
| A3. `app.js` and the script order carry the structure | Done. |
| A5. Completeness passes through the renderer | Partly done. |
| C1. No tests, linter or formatter | Tests exist. Gaps noted below. |
| C8. Small defects | One item removed (an unused function). |
| D9. Display placeholder reaches exported data | New. Found by the tests. |
| All other findings | Open. References updated. |

## Context and constraints

The app is an MVP in public testing: a static, dependency-free browser app that takes CSV tables through a designed sequence of transformation patterns and ends with a Completeness page, a graph, and an Excel export.

| Group | Files in `app/` | Lines |
| --- | --- | --- |
| State and data shapes | `model.js` | 169 |
| Engine (no page access) | `csv.js`, `proforma-rules.js`, `trajectory-engine.js`, `pattern-registry.js` | 612 |
| Evidence models (no page access) | `catalogue.js`, `proforma-catalogue.js`, `completeness-model.js`, `graph-model.js`, `workbook.js` | 1,061 |
| Pipeline files (no page access) | `storage.js` | 100 |
| Views | `dom.js`, `graph.js`, `trajectory-views.js`, `domain-specification.js`, `trajectory-designer.js`, `load-view.js`, `downstream-views.js`, `proforma-views.js`, `completeness-view.js`, `pattern-library.js`, `project.js` | 2,183 |
| Legacy | `legacy-model.js`, `legacy-workflow.js` | 1,283 |
| Startup | `elements.js`, `main.js` | 95 |
| Shell | `index.html`, `styles.css` | 291 |

Constraints any change should preserve:

- The app must work when `app/index.html` is opened directly from disk (README.md:7). ES modules do not load over `file://` in most browsers, so the code must stay as classic scripts unless the author drops that requirement. A browser test now checks this.
- No build step and no runtime dependencies. Playwright is a development dependency for the browser tests only.
- Pipelines already saved in a browser or downloaded as `.unification.json` files should either still open or be rejected with a clear message.
- `elements.js` and `main.js` must stay last in `index.html`. They are the only files that touch the page while loading, and a test enforces both points.

## Overall assessment

The structure is sound. A whole pipeline, from source tables to the Completeness tables and the workbook, now runs on the engine and model files with no page code, and the browser journeys confirm that the page shows exactly what the engine computes and downloads a byte-identical workbook.

Four things now limit the code, in this order:

1. **The stored expected outputs are unconfirmed.** The tests pin what the code does today. The README says University A was evaluated against the proforma contracts (README.md:18), but nobody has yet confirmed the stored outputs against them, so a passing run means "unchanged", not "correct" (C1).
2. **Saved pipelines grow much faster than the input.** A 300-row, 4-column table produces a saved pipeline of about 5.2 million characters, which is at the usual browser storage limit, and a 5.5 MB workbook (A4, **Confirmed**).
3. **Three generations of presentation share the same code paths.** The oldest workflows are isolated in their own files, but the pre-2.4 trajectory presentation is interleaved with the current one in eight files, selected by a version-equality test (A1, D1).
4. **Exported data carries a display placeholder.** An empty source value is written to the workbook, the graph and the saved pipeline as the text `(empty)` (D9, **Confirmed**).

## What is done well (keep these)

- **Layering.** Engine, evidence-model and pipeline-file code contains no page access, and every file except `elements.js` and `main.js` loads with no page at all. A test guards this.
- **One state object.** `session`, `createRunState`, `resetRun` and `currentProject` (model.js:12-31).
- **Pattern registry.** `microPatterns` gives every pattern, including the two final ones, a title, an applicability test and an executor (pattern-registry.js:3-52). The interactive path and replay call the same functions.
- **Event-sourced catalogue.** `proformaLedger` rebuilds lifecycle rows from transformation records instead of from what happens to be displayed (proforma-catalogue.js:32-34).
- **Applicability is reported, not assumed.** A trajectory that cannot proceed enters a `blocked` stage with a specific message (pattern-registry.js:77-101).
- **Input validation.** Checkpoints and stored patterns are validated on load (storage.js:86-100; pattern-library.js:7-15), and a failed resume is logged and falls back to review (project.js:245-251).
- **Careful key handling.** Domain names used as object keys go through `Object.create(null)`, `Object.hasOwn` and `defineProperty` (proforma-rules.js:41-48).
- **Datatype inference** preserves leading zeros and refuses integers outside the exact range (proforma-rules.js:8-16), and typed values reach Excel as numbers and booleans (workbook.js:160-163).
- **No HTML injection surface.** There is no `innerHTML` in any file; all text reaches the page through `textContent`.
- **Accessibility**: pressed and current states, alert and status roles, labelled controls. The browser tests find every control by its accessible name, which is only possible because these are in place.

---

## Architecture findings

### A1. Three presentation generations are still served, two of them interleaved
**Status: open. Priority: high. Needs an author decision first.**

| Generation | Reached by | Where the code lives |
| --- | --- | --- |
| Legacy (v0.1 to v1.0): shared-domain workbench, cell-range recomposition, per-column selection | Resuming an old checkpoint only | `legacy-workflow.js` and `legacy-model.js` (1,283 lines, 23% of the JavaScript). Isolated. |
| Pre-2.4 trajectory: per-column `identify-column` steps, `Places`, six-table catalogue | Resuming a v2.0 to v2.3 checkpoint | Interleaved with current code. See below. |
| Current ("proforma", v2.4): reference carriers, single `identify-columns` step, lifecycle ledger | Every new pipeline, because `createCellTrajectory` always sets `conformanceVersion` (trajectory-engine.js:60) | `proforma-*.js` plus branches in the shared files |

The pre-2.4 generation has no file of its own. It is the `else` side of `isProformaState` tests, which appear 16 times in 8 files, and of `source.trajectory` tests, which appear 42 times in 11 files. Its main bodies:

- `trajectoryWorkbookSheets` lines 5-83 and all of `workbookPhaseInventories` (workbook.js:3-137)
- `trajectoryCatalogueSnapshot` after its first line, `legacyBuildCatalogue`, `trajectoryDomainCatalogue` (catalogue.js:19-77)
- `buildCompletenessModel` after its first line, `layoutInventory`, `trajectoryInventory` (completeness-model.js:3-18, 49-105; catalogue.js:3-13)
- `singleColumnPhases`, `recordColumnStep`, `showColumnResult`, `recordPushdownStep`, `showPushdownResult`, the second halves of `runEntirePattern`, `recordTupleStep` and `showTupleResult` (downstream-views.js:6-19, 88-102, 156-220, 243-247, 256-277), and `catalogueTables` (completeness-view.js:5-18)
- The stage machine used when a state has no plan (trajectory-engine.js:111-135) and the old-pattern replay branch (trajectory-views.js:439-465), together with the stages `initial`, `earlyColumnPushdown`, `reviewDomains` and the flags `structuralFirst` and `inlineColumnPushdown`, which current code never sets to anything but one value

Nothing tests the two older generations. The engine tests and browser journeys all create new pipelines, which are always the current generation.

One piece of duplication was added by completing the engine: tuple reduction now exists once in the engine (pattern-registry.js:192-200) and once in the older branch of `recordTupleStep` (downstream-views.js:243-247). It goes when the older generations do.

Recommended change: ask the author which saved formats must stay resumable. The lowest-cost answer for an MVP is: only v2.4 checkpoints resume; older pipelines open in read-only review, which needs just `viewProject` and their stored phase snapshots. Under that answer, delete the legacy files and the bodies listed above. If older checkpoints must resume, first add one saved pipeline file from each earlier release as a test fixture, then move the pre-2.4 bodies into a `legacy-trajectory.js`.

Done when: the decision is recorded, and each function in `catalogue.js`, `workbook.js`, `completeness-model.js` and `downstream-views.js` has one presentation path.

### A2. The engine stops before the last two transformations
**Status: done for the current presentation.**

What was done:

- Column identification and tuple reduction have executors and `needed` tests in the registry (pattern-registry.js:38-47, 178-208). `completeTrajectory(state)` runs whichever has not run.
- The run state for the later phases is derived by a plain function, `downstreamRun(state)` (model.js:134-141), which the view applies with one assignment (trajectory-views.js:415-419).
- Identifier lookup is `resolveOriginalValue(run, id, kind)` (model.js:144-164); the view's `originalValue` delegates to it (dom.js:71-73).
- The whole-pipeline tests run with no page code loaded, and four tests check that the page route gives identical output.

Residue, all tied to other findings:

- The views for the later phases still work from a fabricated history, in which cell steps have identical `before` and `after` and there are `carried` and `projection` entries (`downstreamHistory`, model.js:114-131). It is now always derived, never pushed to, for current pipelines. Replacing it with views that read the records directly belongs with A1.
- The record kinds for the final patterns still differ from the registry ids (D4).

### A3. `app.js` and the script order carry the structure
**Status: done.**

- `app.js` was split into `dom.js`, `load-view.js`, `downstream-views.js`, `completeness-view.js`, `pattern-library.js` and `project.js`.
- Fixed page elements are looked up in `elements.js` and all listeners and observers are wired in `main.js`. No other file runs code while loading.
- `storage.js` no longer touches the page. `writeProject(project, storage)` returns whether it stored (storage.js:13-21); `saveProject` in `project.js` updates the status line (project.js:22-28).
- `domain-layout.js` became `trajectory-views.js` and `patterns.js` became `trajectory-designer.js`. Orphaned comments were removed.
- The app moved to `app/`, published by `.github/workflows/pages.yml`. The README has a file map with the allowed direction of use between groups.

Still true, and acceptable: the scripts share one global scope, and some engine files refer to each other in both directions (`trajectory-engine.js` and `pattern-registry.js`; `catalogue.js` and `proforma-catalogue.js`). This works because calls happen after all scripts have loaded. An undeclared-name check in CI (see C1) would guard it.

### A4. Saved pipelines and workbooks grow much faster than the input
**Status: open. Priority: medium, rising to high if testers use real datasets. Confirmed.**

Measured on v2.4.3 for one table with 4 columns, one domain per column, standard trajectory. The restructure did not change what is saved.

| Input rows | Saved pipeline (JSON characters) | Of which checkpoint | Workbook | Rebuilding snapshots for one autosave |
| --- | --- | --- | --- | --- |
| 30 | 0.59 million | 0.44 million | 0.86 MB | 22 ms |
| 300 | 5.20 million | 4.35 million | 5.46 MB | 161 ms |
| 1,500 | 25.90 million | 21.85 million | 26.05 MB | 623 ms |

Browsers typically allow about 5 MB of local storage per site, shared by every saved pipeline. Autosave therefore stops working at roughly 300 rows × 4 columns for a single pipeline. The failure is reported in the status line (project.js:22-28) and nothing is lost, but the user is left with download as the only way to keep work.

Causes:

- Every transformation record stores complete `before` and `after` copies of every table, and every cell is an object with its own `origin` (trajectory-engine.js:47-53, 205, 222; pattern-registry.js:131, 144). The size is steps × cells × about 150 characters.
- The saved file also stores the phase snapshots and Completeness tables, which are derived from the records (storage.js:48-85).
- The workbook is an uncompressed ZIP with every cell as an inline string (workbook.js:160-163, 216-247).
- Each autosave rebuilds every phase snapshot. For each phase the ledger is replayed from the first record twice (proforma-catalogue.js:311-312), and twice more per step for catalogue changes (catalogue.js:84-88), each time comparing whole tables with `JSON.stringify` (proforma-catalogue.js:132). The time is acceptable at these sizes.

Recommended change, in order of value:

1. State the practical limit in the README and warn on the load screen above a threshold of cells.
2. Stop saving `before` and `after` in records. The engine is deterministic, and `replayComposedPattern` plus `completeTrajectory` already rebuild the whole state from source tables, a plan and the recorded choices (pattern-registry.js:150-174, 203-208). Save those and derive the tables on open.
3. Stop saving phase snapshots for current pipelines; rebuild them on open.
4. Compress the workbook with the browser's built-in `CompressionStream("deflate-raw")`, which needs no dependency.

Add a test that fixes an upper bound on saved size for a set input, so the improvement cannot regress.

Done when: a 1,500-row, 4-column pipeline autosaves, and the README states the tested limit.

### A5. Completeness still passes through the renderer
**Status: partly done. Priority: low.**

Done: `completenessTableViews(step, run, project)` builds the Completeness tables as data (completeness-model.js:111-124). The page uses them for the graph and the workbook instead of reading them back from rendered grids (completeness-view.js:26-41).

Remaining:

- `session.ui.completeness` is still only set by showing the Completeness page, and the saved Completeness phase depends on it (storage.js:59-63). A pipeline that reached tuple reduction but whose Completeness page was never shown saves without that phase. `structuredPhaseSnapshots` can now call `completenessTableViews` itself.
- `completenessGraph` serialises every table into a `data-` attribute on each render (graph.js:5). Only the legacy capture path reads it (project.js:109).
- The table views are still built by `gridViewModel`, which applies display formatting. That is the cause of D9.

The legacy `MutationObserver` (main.js:75) and `projectTable` (project.js:72-83) go with A1.

---

## Design findings

### D1. A version number is used as a feature switch
**Status: open. Priority: high.**

`isProformaState` is `state?.conformanceVersion === proformaVersion`, with `proformaVersion = 4` (proforma-rules.js:3, 6). Every presentation branch in A1 depends on it. The first time `proformaVersion` is raised to 5, every pipeline saved with version 4 will stop matching and will be rendered, exported and inventoried by the pre-2.4 code paths, with records that contain reference carriers those paths do not understand. Nothing will report an error.

Recommended change: separate the two meanings. Keep a discriminator for the presentation (for example `state.presentation === "proforma"`) and treat the version as a number to migrate: on load, upgrade older versions step by step or reject them with a message.

Done when: raising the version constant cannot change which code path renders an existing pipeline.

### D2. Phase identity is derived from display titles
**Status: open. Priority: medium. Confirmed; known-issue test in `tests/ledger.test.js`.**

`proformaPhaseName` builds the phase name used throughout the ledger and inventories by lower-casing the step's title (proforma-catalogue.js:24-30). Other code must then repeat the resulting strings as literals: `"specify_domains"`, `"build_catalogue"`, `"tuple_arity_reduction"` (proforma-catalogue.js:114, 219-222).

Observed: a table with two groups of same-domain columns needs "Push down column names" twice. Both steps get the phase name `push_down_column_names`, and the sidebar shows two entries with the identical title. `constructed_on`, `retired_on`, `input_from_transformations` and `last_shown_on` values then cannot say which of the two is meant. No wrong data resulted in the case tested.

Related places where behaviour still depends on display text:

- `page()` infers the saved route from its title when no route is passed, and tests for a title, `"Loaded table"`, that nothing passes any more (dom.js:47-56).
- Labels are cut out of titles with `step.title.slice("Surfontologise ".length)` (catalogue.js:126; workbook.js:47).
- A column is treated as holding column identifiers when every value starts with `"COL-"` (proforma-views.js:28-29).
- Sheet and phase headings are matched by name: `"Load"`, `"Completeness"` (storage.js:72-74).

Recommended change: give each record a stable phase id when it is created, for example the plan index plus a run counter, which records already partly carry as `planIndex`. Keep the title for display only. Define the fixed phase ids once as constants.

Done when: renaming a title changes nothing but what the user reads, two runs of one pattern have distinct phase ids, and the known-issue test passes with its `todo` removed.

### D3. Rows, inventories and result sets are positional arrays
**Status: open. Priority: medium.**

- Completeness data is a list of six-element arrays, `[name, headings, rows, kind, phase, kinds]`, read back with gaps such as `([name, , , kind, phase])` (completeness-model.js:57-63, 101, 116-117; proforma-catalogue.js:352-368; completeness-view.js:34). In the current path the fourth and fifth elements are never read, and the value `"surfontologise_cells"` (proforma-catalogue.js:360, 362) matches no real phase name.
- Inventory rows are seven-element arrays, built with nested conditionals and then corrected by index: `inventory.rows[0][4] = "load"`, `row[6] = ...`, `row[5] === "build_catalogue"` (proforma-catalogue.js:211-253, 276-285).
- Catalogue rows keep their lifecycle in the last two positions, addressed as `row.at(-1)` and `row.slice(0, -2)`, with a separate table of key lengths that must match the schemas (proforma-catalogue.js:3-22, 41-52).
- Two constructors make the same shape: `workbookTable` (catalogue.js:15-17) and `tableView` (model.js:37-39).
- Functions that accept two table shapes tell them apart by inspection (catalogue.js:27, 37; proforma-rules.js:19; proforma-catalogue.js:106). The comment at model.js:7-11 describes the shapes but nothing enforces them.

Recommended change: use objects with named fields inside the models and convert to arrays only where a table is rendered or exported. Add JSDoc `@typedef`s for source table, trajectory table, table view, transformation record and carrier, and put `// @ts-check` at the top of the engine and model files. This gives editor type checking with no build step.

### D4. Two vocabularies for transformation kinds
**Status: open. Priority: medium.**

Preparation records use the registry's ids: `identifyCells`, `columnPushdown`, `columnNames`. Records for the final patterns use a different set: `identify-columns` and `tuple-reduction` (pattern-registry.js:188-200), while the registry calls the same patterns `identifyColumns` and `tupleReduction`. The fabricated history adds `pushdown` and `identify-column`, the second of which differs from a real kind by one letter (model.js:125-126).

Also:

- `legacyPreparationKind` classifies new records as well as old ones, falling back to a lookup by title when `patternId` is missing (model.js:67-73, 89-92). The old-pattern replay branch adds records without `patternId` (trajectory-views.js:450, 458).
- `preparationRecords` is a getter that can migrate and mutate the state on any call (model.js:75-87), and it is called inside loops (catalogue.js:4-10).

Recommended change: use the registry ids as the only kinds, with a one-off migration for saved pipelines. Require `patternId` when a record is added. Run the old-format migration once, when a checkpoint is loaded.

### D5. The reserved-name check covers only some generated tables
**Status: open. Priority: medium. Confirmed; known-issue test in `tests/ledger.test.js`.**

The load screen rejects a source table whose name is one of the 15 catalogue tables (load-view.js:39). The app also generates `cells_in_columns`, `column_objects`, `column_objects_values`, `column_to_generic_place_mapping`, `object_source_provenance` and `<table>_tuples`. `referenceCarrier` knows about most of these (proforma-rules.js:42-44); the load check does not.

Observed: a source table named `cells_in_columns` loads without complaint. At the first column pushdown the ledger treats the generated relation as the same carrier: the source table's own columns are marked retired and replaced by `cells` and `columns`, and the single resulting carrier is still flagged as a source table.

Recommended change: one `reservedCarrierNames` list, used by both the load check and `referenceCarrier`, and a check that no source table name equals another's `_tuples` name. Move the check out of the click handler into a plain function so it can be tested directly.

Done when: loading a table with any generated name is rejected with the existing message.

### D6. Column datatypes: inference, and equality inside a domain
**Status: open. Priority: medium. Confirmed behaviour; the intent needs the author.**

- **Mixed types in one domain.** Two columns assigned to one domain, one inferred as integer and one as text: the values `1` and `"1"` receive different identifiers. The description shown to the user says equal domain values reuse identifiers (trajectory-engine.js:206).
- **Mixed whole and decimal numbers.** A column containing both `1` and `2.5` is inferred as `string`, because the pattern for `number` requires a decimal point in every value (proforma-rules.js:13). `typedValue` accepts both forms (proforma-rules.js:25). Known-issue test in `tests/datatypes.test.js`.
- **Inference against declared schemas.** The 23 example pipelines each declare a type per column. Inference disagrees in 46 columns: in 31 the schema says text and the app infers integer (zip codes, identification numbers, years, street numbers), and in 15 the schema says date, for which the app has no type. The full list is stored in `tests/golden/datatype-differences.json`. Combined with the first point, an identifier column typed as integer in one table and as text in another would not share identifiers.

Recommended change: ask the author whether a domain should have one datatype. If so, validate that at domain specification and compare values in a canonical form. Let `number` inference accept integers when at least one value has a decimal part. Consider reading a table's `.schema.csv` when one is supplied, so declared types take precedence over inference.

### D7. Graph node types are inferred from table and column names
**Status: open. Priority: low.**

`fieldNode` decides whether a value is an identifier, place, domain, table or source column with a 50-line chain of tests on headings and field names, including a suffix test for `_tuples` (graph-model.js:38-90). The catalogue already records which columns hold identifiers (`object_columns`) and which domain each column belongs to, and the Completeness data already carries a per-column kind (the sixth element in D3). Have the Completeness model give each table its column roles and let the graph read them.

### D8. Failure is reported in five ways
**Status: open. Priority: low.**

`{error}` (trajectoryDomains), `null` (unionTrajectory, sourceProvenance), `false` (applyUnionPattern), a message string where `undefined` means success (replayComposedPattern, applyTrajectoryPattern), and `throw`. Two of the throws are inside click handlers and would surface only in the console: `proformaColumnIdentification` (proforma-rules.js:65) and `startCellTrajectory` (trajectory-views.js:84). Choose one result shape for expected failures and show the two thrown messages in the page.

### D9. A display placeholder reaches the exported data
**Status: new. Priority: medium. Confirmed; known-issue test in `tests/golden.test.js`.**

The table views used for the workbook, the graph and the saved pipeline are built by `gridViewModel`, which passes every value through `displayValue` (model.js:51-62). `displayValue` turns an empty value into the text `(empty)`, which is right for the page and wrong for data.

Observed: four example pipelines contain empty cells (`chwab`, `salesman_21`, `stock_schema_iii`, `stocks_3`). In each, the `object_source_provenance` table at Completeness gives the source value as `(empty)`. That text goes into the downloaded workbook and the saved pipeline, where it cannot be told apart from a cell that really contains `(empty)`.

Recommended change: keep data and display separate. Build the table views from the raw values, and apply `displayValue` only in `grid` when a cell is drawn.

Done when: the known-issue test passes with its `todo` removed, and the stored expected outputs for those four pipelines show an empty string.

---

## Clean-code findings

### C1. Tests, linter and formatter
**Status: tests exist; gaps remain. Priority: high for the first gap.**

In place:

- 109 engine tests run with Node's built-in runner and no dependencies (`npm test`, about two seconds). They load the app's own scripts in `index.html` order.
- Whole-pipeline tests cover all 23 example pipelines with stored expected outputs, and check for every run that no source cell is lost.
- 14 browser journeys run in Chromium from disk (`npm run test:browser`, about six seconds).
- Both run in GitHub Actions on every push and pull request. `tests/README.md` describes the suite.

Gaps, most important first:

1. **The stored outputs have not been confirmed.** They record current behaviour under decisions that needed no judgement, plus three scenarios chosen by the reviewer. The author should supply his own pipeline file for each university and confirm the outputs against the proforma contracts. Until then the suite detects change, not error.
2. **Nothing covers pipelines saved by earlier releases** or the two older generations (A1). One saved file per release, kept as a fixture, would cover both.
3. **`proformaInventory` is tested only through whole pipelines.** It is the densest function in the repository (C3) and deserves direct cases: construct, retire, re-register with changed fields, a pattern run twice.
4. **No linter or formatter.** Add ESLint with the recommended rules plus `no-undef`, `no-unused-vars` and `no-shadow`. With 26 scripts sharing one global scope, `no-undef` with the shared names declared is the check that catches a misspelt or missing function before the browser does. Add Prettier (see C2).
5. **Only Chromium** is used for the browser journeys.

Done when: the author has confirmed the university outputs, and a fixture exists for each release that must stay resumable.

### C2. Two code styles
**Status: open. Priority: medium.**

Older code is conventionally spaced. Code added since v2.0 is written compressed, without spaces and with several statements per line, sometimes in the same file. Examples: domain-specification.js:75 and :94, load-view.js:97, proforma-catalogue.js:228-249, trajectory-designer.js:56-57. Across the JavaScript, 323 lines exceed 120 characters.

Recommended change: run Prettier once with a 100 or 120 column limit, in a commit containing nothing else. The tests make this safe: the stored outputs must not change. Then name the intermediate values in the longest expressions it exposes, starting with `proformaInventory`.

### C3. Long functions
**Status: open. Priority: medium.**

| Function | Location | Lines |
| --- | --- | --- |
| `proformaLedger`: eleven inner functions sharing mutable maps | proforma-catalogue.js:34-184 | 151 |
| `proformaInventory` | proforma-catalogue.js:211-253 | 43, with chains of nested conditionals (lines 228, 234, 248-249) |
| `completenessGraph` | graph.js:3-230 | 228 |
| `stageCsvFiles` | load-view.js:9-165 | 157 |
| `showColumnDomainLayout` | domain-specification.js:14-162 | 149 |
| `showTrajectoryStage` | trajectory-views.js:264-387 | 124 |
| `showSharedDomainWorkbench`, `showLegacyDomainLayout` (legacy) | legacy-workflow.js:3-617, 619-1094 | 615 and 476 |

`proformaLedger` matters most. Suggested shape: a small `Ledger` object holding `data`, `carriers` and `phase` with methods `put`, `retire`, `registerCarrier` and `retireCarrier`, and one function per record kind that applies that record to the ledger. That also allows the ledger to be advanced one record at a time, which removes the repeated replays in A4. In `showTrajectoryStage`, separate "which choices are available" and "is this choice valid", which are pure, from building the form. In `stageCsvFiles`, the inner `asTable` function is the rule for turning a parsed CSV into a typed source table; the tests had to restate it (`tests/helpers/examples.js`), so move it to the engine.

### C4. Positional and boolean parameters
**Status: open. Priority: medium.**

Call sites that cannot be read without the definition: `showDomainLayout(tables, pieces, null, files, true)` (trajectory-views.js:56); `page(3, title, text, false, undefined, "result")` (proforma-views.js:43); `proformaLedger(state, pipeline, [], [], false)` (proforma-catalogue.js:255); `proformaInventory(ledger, phase, description, shown, false, previous)` (proforma-catalogue.js:301); `trajectoryTable(item, undefined, undefined, undefined, column)` (trajectory-views.js:292). Use an options object, as `grid` already does, and separate functions where a boolean selects a mode.

### C5. Duplication
**Status: open. Priority: medium.** Each row is a small, safe extraction.

| Repeated code | Occurrences | Suggested single definition |
| --- | --- | --- |
| The 12 provenance column names | downstream-views.js:270; catalogue.js:72; completeness-model.js:88; proforma-catalogue.js:174, 339, 366 | `PROVENANCE_COLUMNS` |
| The 7 inventory column names | completeness-view.js:21; workbook.js:134, although `inventoryHeadings` exists (proforma-catalogue.js:23) | use the constant |
| Table label `[dataset, name].filter(Boolean).join(" / ")` | about 15 places in 7 files | `tableLabel(item)` |
| Blob download | project.js:324; trajectory-views.js:498; legacy-workflow.js:1038 | `downloadBlob(blob, filename)` |
| Filename cleaning, two different character sets | storage.js:7; trajectory-views.js:501 | `safeFilename(name, extension)` |
| Title to phase slug | `phaseSlug` (proforma-catalogue.js:24); `phaseName` (workbook.js:89) | one function |
| Tuple table name | `tupleTableName` exists (proforma-catalogue.js:25); rebuilt at completeness-model.js:50-51, catalogue.js:69, downstream-views.js:263 | use the function |
| Rebuilding staged files from tables | trajectory-views.js:72-74; domain-specification.js:99-101; legacy-workflow.js:650-653 | `tablesToStagedFiles(tables)` |
| Link highlighting | downstream-views.js:121-127; trajectory-views.js:218-222 | `highlightLinks(root, id)` |
| Clearing run fields by hand | trajectory-views.js:132-133, 176-177; legacy-workflow.js:1143-1146 | `resetRun()` |
| Current project | `session.project.saved||session.project.draft` at trajectory-views.js:129 | `currentProject()` |
| Integer pattern, written twice | proforma-rules.js:12, 24 | one constant |
| Identifier prefixes `C`, `COL-`, `TUP-` | trajectory-engine.js:183; proforma-rules.js:62; pattern-registry.js:195; downstream-views.js:159, 244; proforma-views.js:29 | one `identifiers` helper |

### C6. Names and terms
**Status: open. Priority: low.**

- "Proforma", PF01, PF02, PF04 and "vocabulary v0.10" (proforma-catalogue.js:266, 370; README.md:16) are used without definition. Add a short glossary to the README, with a pointer to the source documents.
- The same thing has several names: `project` in code and "pipeline" in the UI; `identify` in code and "surfontologise" in the UI; `single` and `shared` as mode names when the live mode is the trajectory.
- `workbookTable` builds tables for the page, the ledger and the graph as well as the workbook.
- `legacyPreparationKind` and `legacySourceColumnPath` are called on current data (model.js:90, 121).

### C7. Magic values
**Status: open. Priority: low.**

- Navigation offsets: `position + (state.plan ? 4 : 3)` (trajectory-views.js:190, 280) and `renderTrajectoryNavigation(state, -1)` (trajectory-designer.js:72).
- Phase numbers passed to `page()` and the group number `0.5` (downstream-views.js:25, 49-50).
- Two different colour palettes for the same purpose (domain-specification.js:18; legacy-workflow.js:632).
- Graph layout constants `285`, `36`, `360`, `800`, `1120` (graph.js:147-201).
- Output name `"unified.csv"` (trajectory-engine.js:270).

### C8. Small defects and leftovers
**Status: open. Priority: low.**

- No callers: `trajectoryBuildCatalogue` (catalogue.js:132-134).
- Unreachable line: project.js:106, because the line before it has already pushed when `sections` is empty.
- `.graph-arrow` in `styles.css` is not used.
- Renaming a domain to the name of an existing domain merges the two without warning (domain-specification.js:113-118). Confirm with the author whether that is intended.
- The graph `<svg>` has `role="img"` (graph.js:155) but contains focusable `role="button"` nodes. Use `role="group"` with the same label.
- `validProject` does not require `id` (storage.js:28), and `writeProject` builds the storage key from it (storage.js:16). An imported file without an id would be stored under a key ending in `undefined`.
- `validProject` returns a truthy or falsy value, not always a boolean (storage.js:23-35). Harmless today; a caller comparing with `=== false` would be wrong.
- The version string is hard-coded in three places (index.html:6, 36; README.md:1).

---

## Suggested order of work

| Step | Findings | Why this position |
| --- | --- | --- |
| 1 | C1 gap 1: author's pipeline files and confirmed outputs | Turns the suite from "unchanged" into "correct". Needs the author, not code. |
| 2 | D9 | A confirmed defect in exported data, with a small fix and a test waiting. |
| 3 | D1 | A one-line risk with a small fix; do it before the version constant is next raised. |
| 4 | C2 formatter commit, C1 gap 4 linter | Mechanical, and safe now that outputs are pinned. Makes every later diff readable. |
| 5 | C1 gap 2 fixtures, then A1 decision and removal or isolation | The author's decision. Fixtures first, so the decision is made with evidence. |
| 6 | D2, D3, D4, C3 for `proformaLedger` | Restructure the ledger and unify kinds with the pipeline tests in place. |
| 7 | A4 | Smaller saved files; easiest once the ledger can advance one record at a time. |
| 8 | D5, D6, D7, D8, A5 remainder, C4 to C8 | Individually small; can be taken at any time. |

Steps 1 to 3 are worth doing now. D5 and D9 are the confirmed defects that produce wrong output; D5 needs an unusual table name to trigger, and D9 needs only an empty cell. A4 is the one most likely to be met by a tester.
