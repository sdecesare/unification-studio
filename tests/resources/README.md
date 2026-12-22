# Test resources

`example_pipelines/` holds 23 small example pipelines used as test inputs. They
were exported on 2026-12-11 (export stamp `20261211T171630Z`).

Layout of each example:

```
<pipeline>_pipeline/
  <dataset>/
    datapackage.json                         dataset description
    <dataset>.schema.csv                     dataset title and description
    <dataset>.child_data_parent_dataset.csv  tables in the dataset
    <table>/
      <table>.csv                            the data
      <table>.schema.csv                     declared type of each column
```

The tests read only `<table>.csv` and `<table>.schema.csv`. The other files are
kept so that each example stays complete. The per-dataset export reports from
the original export are not included.

The four `univ_*` examples are the federation of university databases from
Lakshmanan, Sadri & Subramanian (1996).
