# Note for Sergio: review, tests and restructure of v2.4.3

22 December 2026

Sergio, this is a summary of the work Chris did on the repository with Claude on 22 December, starting from v2.4.3 (commit `22b8633`), and what is needed from you. Nothing has been merged into `main`, and the public site is unchanged.

## Where everything is

All of it is on one branch: **`tests/browser-playwright`**. It contains:

| What | Where |
| --- | --- |
| A code review of v2.4.3, kept up to date with the restructure | `.docs/reviews/2026-12-22-code-review-v2.4.3.md` |
| The app, moved into its own folder and reorganised | `app/` |
| 109 engine tests, 23 example pipelines and stored expected outputs | `tests/` |
| 14 browser tests | `tests/browser/` |
| CI that runs both test suites, and a workflow that publishes the site | `.github/workflows/` |

Three earlier branches (`docs/code-review-2026-12-22`, `tests/engine-and-golden-tests`, `restructure/app-folder-and-engine`) are steps on the way to this one. They can be deleted once this branch is merged.

## What changed in the app

The app does exactly what v2.4.3 did. The stored outputs for 48 pipeline cases are identical before and after, and the browser tests confirm that the page shows what the engine computes and downloads a byte-identical workbook.

1. **The app is in `app/`.** Open `app/index.html` instead of `index.html`. It still runs straight from disk with no build step and no dependencies.
2. **`app.js` was split up**, and two files were renamed. If you have unpushed changes, this table shows where the code went:

   | Before | Now |
   | --- | --- |
   | `app.js`: `el`, `button`, `grid`, `page`, `renderPhases` | `dom.js` |
   | `app.js`: `stageCsvFiles` | `load-view.js` |
   | `app.js`: `singlePhases`, `showResult`, column and tuple screens | `downstream-views.js` |
   | `app.js`: `showSingleCompleteness` and the graph and export buttons | `completeness-view.js` |
   | `app.js`: `showSave`, `openLibrary` | `pattern-library.js` |
   | `app.js`: checkpointing, autosave, open, resume, download | `project.js` |
   | `app.js`: element lookups | `elements.js` |
   | `app.js`: event listeners and startup | `main.js` |
   | `domain-layout.js` | `trajectory-views.js` |
   | `patterns.js` | `trajectory-designer.js` |

   `elements.js` and `main.js` are the only files that touch the page while loading, and they must stay last in `index.html`.
3. **The engine now runs a whole pipeline on its own.** Column identification and tuple reduction have executors in the pattern registry (`executeColumnIdentification`, `executeTupleReduction`, `completeTrajectory` in `pattern-registry.js`), and the Completeness tables are built by a plain function (`completenessTableViews` in `completeness-model.js`). The views call these. This is what lets the tests run pipelines without a browser.
4. **`storage.js` no longer touches the page.** `writeProject(project, storage)` returns whether it saved; `saveProject()` in `project.js` updates the status line.

The README has a file map and the commands below.

## What you need to do

### 1. Before merging: change one GitHub setting

The site is currently published from the root of `main`. After the merge the app is in `app/`, so the site would show the README instead of the app.

In the repository on GitHub, go to **Settings > Pages > Build and deployment > Source** and choose **GitHub Actions**. Then merge. The workflow `.github/workflows/pages.yml` publishes `app/` on every push to `main`, after the tests pass. Check <https://sdecesare.github.io/unification-studio/> once it has run.

### 2. Try the branch, then merge it

Open `app/index.html` and run a pipeline you know well. The browser tests cover University A and University C from CSV to Completeness, autosave and resume, opening a downloaded pipeline file, and saving and replaying a pattern. They do not cover pipelines saved by earlier releases, so if you have old saved pipelines in your browser, opening one or two would be a useful check.

### 3. Send your own pipeline files for the four universities

The tests compare each run with a stored expected output. Those outputs record what the code does today, under decisions that needed no judgement (one domain per column name, standard trajectory), plus three scenarios Chris and Claude made up. Nobody has checked them against the proforma contracts, so at the moment a passing test means "unchanged", not "correct".

If you run each university in the app with the domains and trajectory you intend and download the pipeline file, those can replace the made-up scenarios. It would also help if you looked over `tests/golden/pipelines/univ_a_pipeline.sheets.json` and said whether it is right.

### 4. Decisions the review is waiting on

- **Old saved pipelines.** About a quarter of the JavaScript exists only to resume pipelines saved before v2.4, and none of it is tested. Which earlier versions, if any, must still resume? The cheapest answer is "none: older pipelines open read-only". (Review finding A1.)
- **Datatypes within a domain.** If an integer column and a text column share a domain, `1` and `"1"` get different identifiers. Is that intended? Related: against the declared schemas of the example pipelines, the app infers integer for 31 columns declared as text (zip codes, ID numbers, years). (Finding D6.)
- **Renaming a domain** to the name of an existing one merges the two without warning. Intended?

## Working with the tests

```
npm test
```

runs the engine tests in about two seconds. It needs Node 22 or later and nothing installed. Run it before pushing; CI runs it on every push as well.

When you change what the app outputs on purpose, the stored outputs will no longer match. Run

```
npm run test:update-golden
```

and review the diff before committing it. Each table row is on its own line, so a changed cell shows as a one-line change. The full worksheets are stored only for the university cases, so a presentation change produces a diff you can read.

The browser tests need a one-off install (`npm install`, then `npx playwright install chromium`) and run with `npm run test:browser`. They find controls by their visible names, so they need updating when a button or heading is renamed. `tests/README.md` has the details.

## Problems the work found

These are in the review with evidence and suggested fixes. Four have a test already written that will pass once the problem is fixed.

| Problem | Finding |
| --- | --- |
| An empty source cell is exported to the workbook and the saved pipeline as the text `(empty)`. Four of the example pipelines are affected. | D9 |
| A source table named like a generated table, for example `cells_in_columns`, is merged with it in the catalogue. | D5 |
| The proforma check is "version equals 4". Raising the version would silently send existing pipelines down the pre-2.4 code paths. | D1 |
| A 300-row, 4-column table produces a saved pipeline of about 5 MB, which is where browser autosave stops working, and a 5.5 MB workbook. | A4 |
| Running the same pattern twice gives two phases with the same name in the catalogue and inventories. | D2 |
| A column mixing whole and decimal numbers is inferred as text. | D6 |

The review's last section suggests an order for the rest.

## What was not done

- No behaviour was changed and none of the problems above was fixed.
- The legacy code was moved but not otherwise touched.
- The example pipelines in `tests/resources/` are Chris's export of 11 December, without the per-dataset export reports, which contained internal links.
