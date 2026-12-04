---
name: data-test
description: Author, run and debug Metabase data tests via `mb test` — fixtures that stand in for the tables an entity reads, and expectations checked against what it outputs. Covers the body shape, every refusal and how to fix it, run results and history, how `mb ci run` treats a changed entity, and what differs for a card (a question, model or metric), a segment, a measure, a data action and a transform. Load when the user wants to test a card, question, model, metric, segment, measure, data action or transform, or debug such a test — "test this question", "add a test to my model", "test this segment", "test this action", "test a transform", "fix a failing transform test", "why does my card test fail", "card-test refused", or anything `mb test …` with an `--id` such as `card:…` or `card-test:…`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [transformTests]
---

# Data tests

A data test pins what an entity outputs or, for an action, what it does to the tables it modifies. Every table the entity's query reads or modifies is replaced by an `input` fixture, the query runs against those fixtures, and each `expectation` checks the output or the modified tables. This skill holds the rules every test type shares; the sections at the end hold what differs for each type. What to test is the `data-test-plan` skill's (`mb skills get data-test-plan`).

Flag conventions, body-input precedence and the `./.scratch` convention live in `core` (`mb skills get core`). `--id` names the entity under test as `<type>:<id>` (`card:12`, `transform:12`) for `list` and `create`, and the test itself as `<type>-test:<id>` (`card-test:34`) for every other verb. Only an entity on Postgres, MySQL, ClickHouse, Redshift or SQL Server can be tested.

```bash
mb test list --id <type>:<id> --profile <n> --json                   # --type <type> for every entity's; --include-archived adds archived entities'
mb test get --id <type>-test:<id> --full --profile <n> --json        # --full for inputs/expectations
mb test create --id <type>:<id> --file ./.scratch/test.json --profile <n> --json
mb test update --id <type>-test:<id> --file ./.scratch/patch.json --profile <n> --json
mb test delete --id <type>-test:<id> --yes --profile <n>
mb test run --id <type>-test:<id> --profile <n> --json               # exits 1 unless it passes
```

## Body

```json
{
  "name": "one row per order",
  "inputs": [
    {
      "table": { "schema": "public", "name": "orders" },
      "format": "rows",
      "columns": [
        { "name": "id", "cast_type": "INTEGER" },
        { "name": "total", "cast_type": "DOUBLE PRECISION" }
      ],
      "rows": [
        { "id": 1, "total": 10.5 },
        { "id": 2, "total": 0 }
      ]
    }
  ],
  "expectations": [
    {
      "type": "equals",
      "name": "both orders, by id",
      "format": "rows",
      "columns": [{ "name": "id", "cast_type": "INTEGER" }],
      "rows": [{ "id": 1 }, { "id": 2 }]
    }
  ]
}
```

- **`inputs`** — one per table the entity's query reads, each naming a `table` plus either `format: "rows"` with `columns` (each a `name` and a `cast_type`) and `rows`, or `format: "sql"` with `sql`. A `rows` input declares every column the query reads from its table, spelled as the table spells it, and every row carries exactly its declared columns. A `sql` input runs verbatim against the entity's database, so it may read real tables.
- **`cast_type` is a `CAST` target, not a column type**, and the two vocabularies differ per database: MySQL casts to `SIGNED` and reports `BIGINT`, and takes `DOUBLE` where the example's `DOUBLE PRECISION` suits Postgres; ClickHouse takes `Nullable(Int32)` for a column that is `Int64`. So a body is database-specific: never copy a run result's `database_type` into a `cast_type`, and don't expect one body to run everywhere.
- **`expectations`** — `type: "empty"` with the `sql` that must return no rows, or `type: "equals"` with `format: "rows"` and the `columns` and `rows` the output must hold. `equals` compares the rows as a multiset over the declared columns only, so an output column it does not declare is never checked. An `equals` without a `format` is refused. Expectation names are unique within a test.

<!-- requires: transformTestEqualsSql -->

- An `equals` may instead carry `format: "sql"` and a `sql`: the output must hold exactly the rows that query returns, over the columns it returns, matched to output columns by name.

<!-- /requires -->

<!-- requires: transformTestEqualsRowsOnly -->

- An `equals` with `format: "sql"` is saved but reports `error` on every run, so its test can never pass.

<!-- /requires -->

- **Expectation SQL may only name the entity's output and its declared input tables.** Those are rewritten to the run's temp tables; how SQL names the output differs by type (below). Any other table is refused, and so is a column qualified by its table name (`people.id`), in expectation SQL and in the entity's own SQL alike: qualify by an alias (`FROM people p … p.id`) or leave the column bare.

<!-- requires: cardTests -->

- **`now`** fixes the time the entity reads as the current time, for an entity built with the query builder. One whose query is written in SQL, or built on one, cannot take it.

<!-- /requires -->

- Create and update bodies are closed at every level, and name no entity: `--id` does. To send a `get --full` body back, strip `id`, `entity_id`, `creator_id`, `created_at`, `updated_at`, `last_run` and the entity's id (`<type>_id`, such as `card_id`).

Derive the expected rows by hand from the fixtures, never from the entity's output.

## Refusals

A refusal means nothing ran. `mb` prints the server's message; with `MB_VERBOSE=1` the JSON error's `detail` also carries `errorCode` and, where the refusal names them, `tables`, `tableColumns`, `columns` or `placeholders`. Every code is prefixed by the test's type: `card-test.missing-inputs`, `transform-test.missing-inputs`.

| Code                       | Meaning                                                                                                                        | Fix                                                             |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `missing-inputs`           | The query reads a table with no input (`tables`).                                                                              | Add an input for each table named.                              |
| `unused-inputs`            | An input stands in for a table the query never reads (`tables`).                                                               | Remove it.                                                      |
| `duplicate-input-table`    | Two inputs stand in for one table (`tables`).                                                                                  | Merge them.                                                     |
| `missing-input-columns`    | A `rows` input lacks a column the query reads (`tableColumns`, keyed by table).                                                | Declare each column named, spelled as the table spells it.      |
| `unremapped-reference`     | SQL names a table that is not an input or the output, or qualifies a column by table name.                                     | Name only inputs and the output; qualify columns by an alias.   |
| `no-expectations`          | The test checks nothing.                                                                                                       | Add an expectation.                                             |
| `unparseable-source`       | The entity's SQL, or an expectation's SQL, could not be parsed.                                                                | Read the message; rewrite that SQL in a form the parser reads.  |
| `uncompilable-subject`     | The entity's query would not compile: for a card, often a parameter that needs a value and has no default, or no query at all. | Read the message; give such a parameter a default.              |
| `duplicate-output-columns` | The output has two columns of one name (`columns`); case aside on some databases.                                              | Alias the columns apart in the entity's query.                  |
| `now-on-native-sql`        | `now` on an entity written in SQL, or built on one.                                                                            | Drop `now`, or test an entity built with the query builder.     |
| `archived-subject`         | The entity is archived.                                                                                                        | Unarchive it, or delete the test.                               |
| `unsupported-transform`    | The transform is not a query transform (Python, say).                                                                          | Test only native SQL or MBQL transforms.                        |
| `unsupported-driver`       | The entity's database cannot run tests.                                                                                        | Test an entity on one of the databases listed above.            |
| `query-failed`             | The entity's query would not run against the fixtures.                                                                         | Read the message: usually a `cast_type` the column cannot hold. |
| `setup-failed`             | An input could not be loaded.                                                                                                  | Fix the input's `cast_type` or rows.                            |

A code missing here: read the message, which names what to fix.

A 403 is a permission, not a refusal: the identity lacks access to the entity, its query or its database.

## Results

`run` answers `status` `passed` or `failed`, each expectation's own `status`, and `tables`, which maps each temp table to what it stood in for: each input's table and, except for an action, the output. A failed `empty` expectation carries a `sample` of the rows it found; a failed `equals` carries `missing-rows`, `extra-rows` and `cell-mismatches`. An expectation that could not be checked reports `error` with the server's message, and the others still report: its own SQL failed, or an `equals` names a column the output lacks (`unknown-column`), holds twice (`ambiguous-column`), or declares one column twice (`colliding-columns`).

<!-- requires: dataTestRuns -->

```bash
mb test runs --id <type>-test:<id> --profile <n> --json              # past runs, newest first
mb test runs --type <type> --statuses failed,error --start-time past7days~ --profile <n> --json
mb test get-run <run-id> --profile <n> --json                        # one past run, with its stored result
```

`get-run` takes a run's `id` from `test runs`, not a test's. Its `result` is what `run` answered, or the `message` and `error-code` of the refusal that ended the run. With `can_read_result: false`, this identity may not read the result: rerun the test instead.

<!-- /requires -->

## CI

`mb ci run` runs the tests of every entity the branch changed, and of every entity whose test it changed. An entity that stops compiling or running, or starts answering two columns of one name, fails its tests, since the change is at fault; so does a test whose SQL cannot be parsed, since Metabase gives both parse failures one code. An entity whose output loses a column an `equals` checks errors that expectation. Every other refusal refuses the check. An entity the branch archives while its tests remain is refused (`ci.entity-archived`): unarchive it or delete its tests in the same branch.

<!-- requires: cardTests -->

## Cards, segments, measures and actions

- In a card, segment or measure test, expectation SQL names the output `{{output}}` (`{{ output }}` works too). Any other `{{...}}` is refused (`unknown-placeholder`, naming them in `placeholders`): write `{{output}}`, or the input table's own name. An action has no output, so its expectation SQL takes no `{{...}}` (`unparseable-source`).
- Listing their tests needs Data Studio access.
- Running or editing an archived entity's test is refused (`archived-subject`), and `mb test list` leaves it out unless `--include-archived`.
- A git-synced test is saved in a folder beside its entity's file, named after it (`cards/order_totals.yaml`, `cards/order_totals/<test>.yaml`), so it travels with the entity.

## Cards

A card test covers a question, model or metric, built with the query builder or written in SQL. Its output is the card's query without remapped columns and without the default row limit.

```json
{
  "type": "empty",
  "name": "no negative totals",
  "sql": "SELECT * FROM {{output}} WHERE total < 0"
}
```

- **`inputs`** cover the tables of a question or model the card is built on, too.
- A card's result columns are named as the query names them: an MBQL count is `count`, a SQL alias is the alias. Run the card once (`mb card query <id> --json`) to read them before writing an `equals` expectation.
- Running a card test needs read access to the card and permission to run its query, which for a card written in SQL includes native query access.

<!-- /requires -->

<!-- requires: segmentTests -->

## Segments

A segment test checks which rows a segment keeps. Its output is the rows of the segment's table that match the filter.

```json
{
  "type": "equals",
  "name": "keeps the large order only",
  "format": "rows",
  "columns": [{ "name": "id", "cast_type": "INTEGER" }],
  "rows": [{ "id": 2 }]
}
```

- **`inputs`** cover the segment's table, and each table the filter reads through a foreign key.
- A `rows` input of the segment's table declares the filter's columns, the foreign key columns it reads through, and any column an expectation reads. The output has only the declared columns.
- A `sql` input of the segment's table returns every column of that table, and the output then has them all.
- An input of a table read through a foreign key, `rows` or `sql`, has every column of that table.
- Creating a segment test needs native query access to the segment's database. Running one needs read access to it and permission to query each table the segment reads.

<!-- /requires -->

<!-- requires: measureTests -->

## Measures

A measure test checks the value a measure computes. Its output is one row with one column, `result`, whatever the measure's aggregation is. For a measure that sums `total` over `public.orders`:

```json
{
  "name": "sums every order's total",
  "inputs": [
    {
      "table": { "schema": "public", "name": "orders" },
      "format": "rows",
      "columns": [{ "name": "total", "cast_type": "DOUBLE PRECISION" }],
      "rows": [{ "total": 10.5 }, { "total": 2 }]
    }
  ],
  "expectations": [
    {
      "type": "equals",
      "name": "the two totals added",
      "format": "rows",
      "columns": [{ "name": "result", "cast_type": "DOUBLE PRECISION" }],
      "rows": [{ "result": 12.5 }]
    }
  ]
}
```

- The output has its one row whatever the input. Over an input with no row, a count or distinct count is 0, and a sum, `count-where` or `sum-where` is NULL. Over rows that all fail the condition of a `count-where` or `sum-where`, it is 0.
- Pin the value with an `equals` on `result`. In `empty` SQL, compare with `IS DISTINCT FROM`: `WHERE result <> 12.5` returns no row for a NULL `result`, so the expectation passes.
- A `rows` input of the measure's table must declare the columns the aggregation reads and the foreign key columns it reads through, or creation refuses it (`missing-input-columns`). An input of a table read through a foreign key must have every column of that table: creation refuses a `rows` input that lacks one (`missing-input-columns`), and saves a `sql` input that lacks one, whose every run then fails (`query-failed`).
- Creating a measure test needs native query access to the measure's database. Running one needs read access to the measure and permission to query each table it reads, but not native query access.

<!-- /requires -->

<!-- requires: actionTests -->

## Actions

An action test runs a query action's SQL on the fixtures and checks the tables it modified. The SQL runs on temp tables, in a transaction that is rolled back. Where the database's main connection can write, a function, sequence or `COMMIT` in the SQL can still change real data: read the SQL before running its tests. For an action that runs `UPDATE public.orders SET note = {{note}} WHERE id = {{order_id}}`:

```json
{
  "name": "sets the note of one order",
  "parameters": { "order_id": 1, "note": "rush" },
  "inputs": [
    {
      "table": { "schema": "public", "name": "orders" },
      "format": "rows",
      "columns": [
        { "name": "id", "cast_type": "INTEGER" },
        { "name": "note", "cast_type": "TEXT" }
      ],
      "rows": [
        { "id": 1, "note": "gift" },
        { "id": 2, "note": "gift" }
      ]
    }
  ],
  "expectations": [
    {
      "type": "empty",
      "name": "order 1 is rush and order 2 is still gift",
      "sql": "SELECT * FROM public.orders WHERE note IS DISTINCT FROM CASE id WHEN 1 THEN 'rush' ELSE 'gift' END"
    },
    {
      "type": "empty",
      "name": "both orders remain",
      "sql": "SELECT 1 AS wrong WHERE (SELECT COUNT(*) FROM public.orders) <> 2"
    }
  ]
}
```

- **`parameters`** holds the action's values, by parameter id or slug. One left out takes its default; if it has none and the SQL needs a value, the test is refused (`uncompilable-subject`): give the value here. A value for a hidden or unknown parameter is refused (`invalid-parameters`).
- An action test takes no `now`: its SQL reads the real clock.
- **`inputs`** cover every table the SQL reads or modifies, and declare the columns it writes as well as those it reads.
- **`expectations`** are `empty` only, since there is no output to compare (`no-output`). Their SQL reads the modified tables, each under the schema and name its input gives.
- The temp tables have no keys, constraints, defaults or triggers: a Postgres `ON CONFLICT (…)` fails to run, a generated id is NULL on Postgres and can be 0 on MySQL, and a write that breaks a constraint passes.
- Only a query action can be tested (`unsupported-action`), on a Postgres or MySQL database with data actions on (`actions-disabled`) and a writable connection (`shared-write-login`). An admin adds the connection in the database's settings, on a server with the `writable_connection` premium feature; a workspace instance needs none.
- Saving an action test needs an admin. Running one needs read access to the action and to any card its SQL includes, and unrestricted access to the data of every table in the action's database, whether or not the test reads it.

<!-- /requires -->

## Transforms

A transform test runs the transform into a temp table and checks that output. Only query transforms (native SQL or MBQL) can be tested (`unsupported-transform`). Expectation SQL names the output by the transform's target table, as the transform names it; a transform has no `{{output}}`.

```json
{
  "type": "empty",
  "name": "no null ids",
  "sql": "SELECT * FROM public.adults WHERE id IS NULL"
}
```

- To fix a column qualified by its table name in the transform's own SQL, edit the transform.
- The `transform` skill (`mb skills get transform`) covers the transform itself.
