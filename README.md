# Surface Ontologisation v2.4.3

The workbench is an experimental tool for exploring tabular transformation patterns, domain specification, alternative trajectories and their results.

[Open the public workbench](https://sdecesare.github.io/unification-studio/).

Open `index.html` directly from disk or serve this directory as a static site. The app uses relative assets and runs in the browser without a build step or backend.

1. Name a pipeline and load one or more CSV tables. Dataset names and inferred column datatypes can be edited before loading.
2. Specify domains as sets of source columns. Domains may be shared across tables.
3. Design a trajectory using the supported micro-transformation patterns, with the standard sequence or an alternative order.
4. Run the phases and inspect the input and output tables. The phase inventory records the catalogue rows added and retired.
5. Review Completeness: active tables, full catalogue, provenance, inventory and interactive graph. Download a phase-by-phase Excel workbook or a portable pipeline file.
6. Save and replay compatible transformation patterns using the browser-local pattern library.

Version 2.4.3 follows the PF01, PF02 and PF04 presentation conventions for intermediate phases. It retains generic tuple places and the full catalogue in Completeness. The current PF02 interpretation requires a single prepared table with distinct final column domains before reference-column pushdown. The tool reports an applicability issue when that requirement is unmet.

Generated identifiers are local demonstration identifiers. University A was evaluated end to end against the selected proforma contracts. The other university cases remain open for further conformance evaluation.

Release history: v2.1 introduced direct column-domain specification, v2.2 composable trajectories, v2.3 the structured execution and evidence models, and v2.4 the proforma-aligned transformations. v2.4.1 and v2.4.2 refined the catalogue display, phase inventories and printing. v2.4.3 clarifies domain-based cell identification, phase history and the three-column tuple-place mapping.
