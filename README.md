# Surface Ontologisation v2.4.3

The workbench is an experimental tool for exploring tabular transformation patterns, domain specification, alternative trajectories and their results.

[Open the public workbench](https://sdecesare.github.io/unification-studio/).

Open `app/index.html` directly from disk or serve the `app` directory as a static site. The app uses relative assets and runs in the browser without a build step or backend.

1. Name a pipeline and load one or more CSV tables. Dataset names and inferred column datatypes can be edited before loading.
2. Specify domains as sets of source columns. Domains may be shared across tables.
3. Design a trajectory using the supported micro-transformation patterns, with the standard sequence or an alternative order.
4. Run the phases and inspect the input and output tables. The phase inventory records the catalogue rows added and retired.
5. Review Completeness: active tables, full catalogue, provenance, inventory and interactive graph. Download a phase-by-phase Excel workbook or a portable pipeline file.
6. Save and replay compatible transformation patterns using the browser-local pattern library.

Version 2.4.3 follows the PF01, PF02 and PF04 presentation conventions for intermediate phases. It retains generic tuple places and the full catalogue in Completeness. The current PF02 interpretation requires a single prepared table with distinct final column domains before reference-column pushdown. The tool reports an applicability issue when that requirement is unmet.

Generated identifiers are local demonstration identifiers. University A was evaluated end to end against the selected proforma contracts. The other university cases remain open for further conformance evaluation.

Release history: v2.1 introduced direct column-domain specification, v2.2 composable trajectories, v2.3 the structured execution and evidence models, and v2.4 the proforma-aligned transformations. v2.4.1 and v2.4.2 refined the catalogue display, phase inventories and printing. v2.4.3 clarifies domain-based cell identification, phase history and the three-column tuple-place mapping.

## Repository layout

| Path | Contents |
| --- | --- |
| `app/` | The app: `index.html`, `styles.css` and the scripts. This folder is what is published. |
| `tests/` | The test suite, example pipelines and stored expected outputs. See `tests/README.md`. |
| `.github/workflows/` | `tests.yml` runs the engine and browser tests on every push and pull request. `pages.yml` publishes `app/`. |
| `package.json`, `playwright.config.js` | Development commands and test tooling only. The app has no dependencies. |

The scripts in `app/` are classic browser scripts that share one global scope, loaded in the order `index.html` lists them. They are grouped as follows, and each group may use the groups above it.

| Group | Files | Touches the page |
| --- | --- | --- |
| State and data shapes | `model.js` | No |
| Engine | `csv.js`, `proforma-rules.js`, `trajectory-engine.js`, `pattern-registry.js` | No |
| Evidence models | `catalogue.js`, `proforma-catalogue.js`, `completeness-model.js`, `workbook.js`, `graph-model.js` | No |
| Pipeline files | `storage.js` | No |
| Views | `dom.js`, `graph.js`, `trajectory-views.js`, `domain-specification.js`, `trajectory-designer.js`, `load-view.js`, `downstream-views.js`, `proforma-views.js`, `completeness-view.js`, `pattern-library.js`, `project.js` | When called |
| Earlier workflows, kept so that old saved pipelines open | `legacy-model.js`, `legacy-workflow.js` | When called |
| Startup | `elements.js`, `main.js` | While loading |

A whole pipeline, from source tables to the Completeness tables and the workbook, runs on the first four groups alone. `elements.js` and `main.js` are the only files that touch the page while loading, and they must stay last in `index.html`.

## Development

```
npm test
```

runs the engine tests with Node 22 or later. Nothing needs installing.

```
npm install
npx playwright install chromium
npm run test:browser
```

runs the browser tests. Playwright is a development dependency only; see `tests/README.md`.

## Publishing

The public site is published from `app/` by `.github/workflows/pages.yml` on every push to `main`, after the tests pass. This requires the repository setting **Settings > Pages > Source** to be **GitHub Actions**.
