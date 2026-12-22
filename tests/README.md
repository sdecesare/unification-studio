# Tests

The tests run the app's own script files in Node. Nothing is built, bundled or
installed, and the app itself is unchanged: it still has no dependencies and
still opens from `index.html`.

## Running

Node 22 or later is the only requirement for these tests. The browser tests,
described below, need Playwright installed.

```
npm test
```

or, without npm:

```
node --test "tests/**/*.test.js"
```

The whole suite takes about two seconds.

## How the app is loaded

The app is written as classic browser scripts that share one global scope.
`helpers/app.js` reads the script list from `app/index.html` and runs the files in
that order inside a Node context, the same way a browser would.

- `loadEngine()` loads every file that only declares functions and constants,
  with no page. A whole pipeline, up to the Completeness tables and the
  workbook, runs this way.
- `loadApp()` also loads `elements.js`, against a stand-in page
  (`helpers/stand-in-dom.js`). Use it to drive a pipeline the way the page
  does, through the view files. The stand-in accepts any call and draws
  nothing, so such tests check the data produced, not what is displayed.

Values returned from the app context belong to a different JavaScript realm.
Pass them through `plain()` before comparing them with `assert.deepStrictEqual`.

## What is covered

| File | Covers |
| --- | --- |
| `loader.test.js` | The script list in `index.html`, that only `elements.js` and `main.js` need a page while loading, and that the app starts |
| `csv.test.js` | CSV parsing, including every example CSV |
| `datatypes.test.js` | Type inference and conversion, and how inference compares with the examples' declared schemas |
| `trajectory-engine.test.js` | Domain validation, unpivot, name pushdown, union, shared identifiers |
| `pattern-plan.test.js` | Plan validation, advancing, replay, each condition that blocks a trajectory, and the final patterns |
| `ledger.test.js` | The catalogue ledger: registration, retyping, retirement, replay of a prefix |
| `storage.test.js` | Validation of pipeline files and checkpoints; save and reread of a finished pipeline |
| `workbook.test.js` | Column letters, escaping, typed cells, and the structure of the generated workbook |
| `golden.test.js` | Whole pipelines over the examples in `resources/` |

## Whole-pipeline tests

`golden.test.js` runs each case from the source CSVs to Completeness, on the
engine alone, and checks:

1. **Properties that must hold for any correct run.** There is one tuple per
   final row, one tuple-place row and one provenance row per final cell, every
   provenance row points at a real source cell with the right value, every
   source cell is accounted for, and every identifier resolves to one value.
2. **That the output equals the stored expected output** in `golden/`.

The cases are:

- `pipelines/` — each of the 23 examples, with decisions that need no
  judgement: one domain per column name, the standard trajectory, no name
  pushdowns, except that a pipeline with several tables pushes down its table
  names before the union. Five multi-table examples stop at Union under these
  decisions because their tables have different columns; that outcome is stored.
- `tables/` — each table of those five examples on its own, so that every
  example table reaches Completeness.
- `scenarios/` — three cases with decisions chosen by the reviewer to exercise
  unpivot and the identify-cells-first trajectory. These are illustrations and
  should be replaced by the author's own pipeline files.

The stored output for a case has two parts:

- `data` is the final result: tuples, mappings, column objects and provenance.
  It changes only when a transformation changes.
- The worksheets, with their catalogue tables and inventories, change whenever
  presentation changes. They are stored in full for the university cases
  (`*.sheets.json`) and as a short digest per worksheet for the others, so that
  a presentation-only change produces a reviewable diff.

Four further tests drive the same pipelines through the view files and check
that the result is identical to the engine's.

The stored outputs record what the code does now. They have not been checked
against the proforma contracts. Until the author confirms them, a passing run
means "unchanged", not "correct".

### After an intended change

```
npm run test:update-golden
```

This rewrites the stored outputs. Review the diff before committing it: each
table row is on its own line, so a changed cell shows as a one-line change.

## Known issues

Four tests are marked `todo`. Each asserts the behaviour that is wanted and
currently fails. They are reported but do not fail the run. When one is fixed,
remove its `todo` option.

| Test | Issue |
| --- | --- |
| `datatypes.test.js` | A column mixing whole and decimal numbers is inferred as text (review finding D6) |
| `ledger.test.js` | Two runs of one pattern share a phase name (review finding D2) |
| `ledger.test.js` | A source table named like a generated table is merged with it (review finding D5) |
| `golden.test.js` | An empty source value is exported as the text `(empty)` |

Finding numbers refer to the code review of v2.4.3.

## Browser tests

`tests/browser/` holds a small set of journeys run in a real browser with
Playwright. They open `app/index.html` straight from disk, so they also check
that the app works without a server.

Playwright is a development dependency. Install it once:

```
npm install
npx playwright install chromium
```

then run:

```
npm run test:browser
```

The 14 journeys take about six seconds. They cover:

| File | Journeys |
| --- | --- |
| `loading.spec.js` | The opening screen; a malformed CSV; the preview and column types; duplicate and reserved table names |
| `single-table.spec.js` | University A from a CSV to Completeness; the phase list; identifiers and readable values; the graph |
| `multi-table.spec.js` | University C with shared domains, table-name pushdown and union; a trajectory that stops at Union |
| `saving.spec.js` | Autosave and resume after a reload; a downloaded pipeline file opened in a fresh browser; saving and replaying a pattern |

The two full journeys compare what the page shows at Completeness with what the
engine computes for the same inputs, and check that the downloaded workbook is
byte-for-byte the workbook the engine builds. Every journey also fails if the
page reports a script error.

Keep this set small. Logic belongs in the engine tests, which are faster and do
not break when wording changes. Controls are found by their accessible names and
roles, so a journey needs updating when a button or heading is renamed. When a
journey fails, `test-results/` holds a trace that can be opened with
`npx playwright show-trace <path to trace.zip>`.

## Not covered yet

- Browsers other than Chromium.
- Resuming pipelines saved by earlier releases. That needs one saved file from
  each release as a fixture.
- The legacy workflows in `legacy-workflow.js`.
