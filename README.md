# Surface Ontologisation v2.0

Open `index.html` in a browser or serve this directory as a static site. For GitHub Pages, publish these files together at the root of the chosen publishing folder. All assets use relative paths.

Add one or more CSVs and optionally name their datasets. Specify domains for the original cell values. Where a shared domain spans multiple columns in a table, the designer may unpivot those columns. Table and dataset names can also be pushed down into columns, with a domain and column name selected or created for each. Compatible tables can then be united. These structural transformations take place before any cell surfontologisation.

Surfontologise cells by domain, with a separate before-and-after comparison for each column within its domain phase. Then perform column pushdown, column surfontologisation and tuple arity reduction. The sidebar gives access to completed phases. Changes to the catalogue appear in collapsible before-and-after sections at the bottom of their phase panels.

Completeness includes the final data, full catalogue, inventory and source provenance, an interactive graph, and an Excel export with a worksheet for each executed phase. The identifiers are local demonstration identifiers.

Name a pipeline to autosave it in the browser. Download a pipeline file to keep a portable copy. Open a saved pipeline to review or resume it. Browser-local patterns can record and replay the transformation choices for compatible CSV inputs.

## Workflow differences between v1.0 and v2.0

| | v1.0 | v2.0 |
| --- | --- | --- |
| Domain specification | Cells, column headers, table names and dataset names may all be selected at the outset. | Initial domains are specified for cell values. Domains for pushed-down names are chosen during the corresponding transformation. |
| Table preparation | Selected pieces are recomposed into a new table before column-by-column surfontologisation. | Explicit, optional unpivot, table-name pushdown, dataset-name pushdown and union transformations prepare the tables. |
| Surfontologisation | Proceeds column by column after recomposition. | Takes place after structural transformation, grouped by domain while each column is shown separately. |
| Evidence and review | Completeness, graph and source provenance. | Adds before-and-after catalogue changes, an inventory for each exported worksheet and phase-by-phase Excel export. |

The version tags `v0.1`, `v0.1.1`, and `v1.0` preserve the earlier releases.
