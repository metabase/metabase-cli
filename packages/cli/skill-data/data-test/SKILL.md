---
name: data-test
description: Write, run and fix data tests via `mb test` of transforms and, where the server tests them, of cards (questions, models, metrics), segments, measures and data actions; where the server has suites, run tests together via `mb test-suite`. Covers the body, partial updates, every refusal and its fix, run results, how `mb ci run` treats a changed entity, what differs per type, and, where the server has them, run history and suites. Load to test any of these, or to debug such a test — "test a transform", "fix a failing transform test", "test this question", "add a test to my model", "why does my card test fail", "add this test to the nightly suite", or anything `mb test …`, `mb test-suite …` or `mb test-fixture …`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [transformTests]
---

# Data tests

A data test pins what an entity outputs. Every table the entity's query reads is replaced by an `input` fixture, the query runs against those fixtures, and each `expectation` checks the output. This skill holds the rules every test type shares; the last sections hold what differs per type. What to test is the `data-test-plan` skill's (`mb skills get data-test-plan --format text`).

Flag, body-input precedence and `./.scratch` conventions live in `core` (`mb skills get core --format text`). `--id` names the entity under test as `<type>:<id>` (`transform:12`, `card:12`) for `list` and `create`, and the test itself as `<type>-test:<id>` (`transform-test:34`) for `get`, `update`, `delete`, `run` and `runs`; `get-run` takes a run id as a positional argument. An entity on Postgres, MySQL, ClickHouse, Redshift or SQL Server can be tested; one on a database the server cannot test is refused (`unsupported-driver`).

The server tests these types, and refuses any other with exit 2:

- `transform`: a query transform, native SQL or MBQL

<!-- requires: cardTests -->

- `card`: a question, model or metric

<!-- /requires -->

<!-- requires: segmentTests -->

- `segment`

<!-- /requires -->

<!-- requires: measureTests -->

- `measure`

<!-- /requires -->

<!-- requires: actionTests -->

- `action`: a query action

An action test instead checks the tables its SQL modifies (Actions, below).

<!-- /requires -->

```bash
mb test list --id <type>:<id> --profile <n> --json                   # --type <type> for every entity's; --include-archived adds archived entities'
mb test get --id <type>-test:<id> --full --profile <n> --json        # --full for inputs/expectations
mb test create --id <type>:<id> --file ./.scratch/test.json --profile <n> --json
mb test update --id <type>-test:<id> --file ./.scratch/patch.json --profile <n> --json  # patches only the fields the body carries
mb test delete --id <type>-test:<id> --yes --profile <n>
mb test run --id <type>-test:<id> --profile <n> --json               # result on stdout; exits 1 unless it passes, with an error envelope on stderr. Over --max-bytes stdout is empty and stderr names the cap: raise it or narrow with --fields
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
<!-- requires: dataTestFixtures -->

- An input may instead name a saved test fixture (`mb test-fixture create`): `format: "fixture"` and the fixture's `entity_id` as `fixture_id`, beside its `table`.

<!-- /requires -->

- **`expectations`** — `type: "empty"` with the `sql` that must return no rows, or `type: "equals"` with `format: "rows"` and the `columns` and `rows` the output must hold. `equals` compares the rows as a multiset over the declared columns only, so an output column it does not declare is never checked. An `equals` without a `format` is refused. Expectation names are unique within a test.

<!-- requires: transformTestEqualsSql -->

- An `equals` may instead carry `format: "sql"` and a `sql`: the output must hold exactly the rows that query returns, over the columns it returns, matched to output columns by name.

<!-- /requires -->

<!-- requires: transformTestEqualsRowsOnly -->

- An `equals` with `format: "sql"` is saved but reports `error` on every run, so its test can never pass.

<!-- /requires -->

- **Expectation SQL may only name the entity's output and its declared input tables.** Those are rewritten to the run's temp tables; how SQL names the output differs by type (below). Any other table is refused, and so is a column qualified by its table name (`people.id`), in expectation SQL and in the entity's own SQL alike: qualify by an alias (`FROM people p … p.id`) or leave the column bare.

<!-- requires: dataTestFixedClock -->

- **`now`** fixes the time the entity reads as the current time when a run compiles it, so a relative date filter such as "last 30 days" selects the same fixture rows on every run. It is an ISO-8601 date-time with an offset (`"now": "2026-10-13T00:00:00Z"`) from `1970-01-01T00:00:01Z` to `2038-01-19T03:14:07Z`; `null` clears it. It reaches the entity's own query only: input and expectation SQL read the database's clock. An entity whose query is written in SQL, or built on one, cannot take it (`now-on-native-sql`): drop `now`, or test an entity built with the query builder.

<!-- /requires -->

- Create and update bodies are closed at every level, and name no entity: `--id` does.
- **An update body may be partial.** It patches only the fields it carries and keeps the rest. `inputs` and `expectations` are each replaced whole, so to change one expectation, send every expectation the test keeps. `mb test update --id transform-test:34 --body '{"name":"one row per order, by id"}'` renames a test and keeps its fixtures.
- To send a `get --full` body back, keep only `name`, `description`, `now`, `inputs`, `expectations` and an action test's `parameters`: `update` refuses the rest.
- A write over `--max-bytes` is still saved and exits 0; `truncated.omitted` names the fields left out. Never resend it.

Derive the expected rows by hand from the fixtures, never from the entity's output.

## Refusals

A refusal means nothing ran. `mb` prints the server's message; with `MB_VERBOSE=1` the JSON error's `detail` also carries `errorCode` and, where the refusal names them, `tables`, `tableColumns`, `columns` or `placeholders`. Every code is prefixed by the test's type, such as `transform-test.missing-inputs`.

| Code                                 | Meaning                                                                                           | Fix                                                             |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `missing-inputs`                     | The query reads a table with no input (`tables`).                                                 | Add an input for each table named.                              |
| `unused-inputs`                      | An input stands in for a table the query never reads (`tables`).                                  | Remove it.                                                      |
| `duplicate-input-table`              | Two inputs stand in for one table (`tables`).                                                     | Merge them.                                                     |
| `missing-input-columns`              | A `rows` input lacks a column the query reads (`tableColumns`, keyed by table).                   | Declare each column named, spelled as the table spells it.      |
| `unremapped-reference`               | SQL names a table that is not an input or the output, or qualifies a column by table name.        | Name only inputs and the output; qualify columns by an alias.   |
| `no-expectations`                    | The test checks nothing.                                                                          | Add an expectation.                                             |
| `unparseable-source`                 | The entity's SQL, or an expectation's SQL, could not be parsed.                                   | Read the message; rewrite that SQL in a form the parser reads.  |
| `uncompilable-subject`               | The query would not compile: often a parameter with no value or default, or a card with no query. | Read the message; give such a parameter a default.              |
| `duplicate-output-columns`           | The output has two columns of one name (`columns`); case aside on some databases.                 | Alias the columns apart in the entity's query.                  |
| `unsupported-transform`              | The transform is not a query transform (Python, say).                                             | Test only native SQL or MBQL transforms.                        |
| `unsupported-driver`                 | The entity's database cannot run tests.                                                           | Test an entity on one of the databases listed above.            |
| `query-failed` or `transform-failed` | The entity's query would not run against the fixtures.                                            | Read the message: usually a `cast_type` the column cannot hold. |
| `setup-failed`                       | An input could not be loaded.                                                                     | Fix the input's `cast_type` or rows.                            |

<!-- requires: dataTestsNeedWritableConnection -->

A refusal of how the entity's database is set up (`shared-write-login`, `writable-default-login`, `privilege-check-failed`, `routing-database`), and a test's `database_refusal`: `references/database-setup.md` (`mb skills get data-test --full`).

<!-- /requires -->

A code missing here: read the message, which names what to fix.

A 403 is a permission, not a refusal: the identity lacks access to the entity, its query or its database.

## Results

`run` answers `status` `passed` or `failed`, each expectation's own `status`, and `tables`, which maps each temp table to what it stood in for: each input's table and the output. A failed `empty` expectation carries a `sample` of the rows it found; a failed `equals` carries `missing-rows`, `extra-rows` and `cell-mismatches`. An expectation that could not be checked reports `error` with the server's message, and the others still report: its own SQL failed, or an `equals` names a column the output lacks (`unknown-column`), holds twice (`ambiguous-column`), or declares one column twice (`colliding-columns`).

<!-- requires: dataTestRuns -->

```bash
mb test runs --id <type>-test:<id> --profile <n> --json              # past runs, newest first
mb test runs --type <type> --statuses failed,error --start-time past7days~ --profile <n> --json
mb test get-run <run-id> --profile <n> --json                        # one past run, with its stored result
```

`get-run` takes a run's `id` from `test runs`, not a test's. Its `result` is what `run` answered, or the `message` and `error-code` of the refusal that ended the run. With `can_read_result: false`, this identity may not read the result: rerun the test instead.

<!-- /requires -->

<!-- requires: testSuites -->

## Test suites

A test suite runs tests of any type, in order, as one run. A member names a test by its `test_type` and exactly one of `test_id` or `test_entity_id`, such as `{ "test_type": "transform", "test_id": 34 }`, and a test is in a suite at most once. Every verb but `list` and `create` takes the suite's numeric `--id`.

```bash
mb test-suite list --profile <n> --json
mb test-suite get --id <id> --profile <n> --json                         # its members, in run order
mb test-suite create --file ./.scratch/suite.json --profile <n> --json   # a name and its members
mb test-suite update --id <id> --file ./.scratch/suite-patch.json --profile <n> --json
mb test-suite delete --id <id> --yes --profile <n>                        # keeps the tests
mb test-suite run --id <id> --profile <n> --json                          # exits 1 unless every member passes
mb test-suite runs --id <id> --profile <n> --json                         # past runs, newest first
```

- **`members` replaces every member**, in the order given: an update that sends one member leaves a suite of one. Every other field is patched only when the body carries it. `members: []` removes every member and needs `--yes` off a terminal.
- To add a member, send the current members with the new one in its place. To put a new test at the front, so it runs first:

  ```bash
  mb test-suite get --id <id> --profile <n> --json \
    | jq '{members: ([{test_type: "transform", test_id: 34}] + [.members[] | {test_type, test_entity_id}])}' \
    > ./.scratch/suite-patch.json
  mb test-suite update --id <id> --file ./.scratch/suite-patch.json --profile <n> --json
  ```

  Name the current members by `test_entity_id`, as here: a member you cannot read, or whose test is missing, is kept only when named that way.

- `get` gives each member a `status`: `readable`, `unreadable` (you cannot read its test) or `missing`. Only a readable member has `test_id` and `name`.
- `run` reports each member as `passed`, `failed`, `refused` (its own run would have been refused), `error`, `forbidden` (you may not run it) or `missing` (the test, or what it tests, is gone).
- Where remote sync keeps synced content read-only, every suite write is refused with a plain 400 that carries no error code.

<!-- /requires -->

## CI

`mb ci run` runs the tests of every entity the branch changed or whose test it changed. An entity that stops compiling or running, or starts answering two columns of one name, fails its tests (the change is at fault); so does a test whose SQL cannot be parsed, as Metabase gives both parse failures one code. An entity whose output loses a column an `equals` checks errors that expectation. Any other refusal refuses the check. An entity the branch archives while its tests remain is refused (`ci.entity-archived`): unarchive it or delete its tests in the same branch.

`mb ci run --all --profile <n> --json` checks the whole instance without a git checkout: it lints, then runs every test of every type the credential can read, one at a time, as JSON lines (a `check.result` per test); exit 0 means every check passed.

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
- The `transform` skill (`mb skills get transform --format text`) covers the transform itself.

<!-- requires: cardTests -->

## Every type but transforms

- Where the entity has an output, expectation SQL names it `{{output}}` (`{{ output }}` works too). Any other `{{...}}` is refused (`unknown-placeholder`, naming them in `placeholders`): write `{{output}}`, or the input table's own name.
- Listing tests of any type but transforms needs Data Studio access.
- Running or editing the test of an archived entity is refused (`archived-subject`): unarchive the entity, or delete the test. `mb test list` leaves such a test out unless `--include-archived`.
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
- An input of a table read through a foreign key must have every column of that table: creation refuses a `rows` input that lacks one (`missing-input-columns`), and saves a `sql` input that lacks one, whose every run then fails (`query-failed`).
- A card's result columns are named as the query names them: an MBQL count is `count`, a SQL alias is the alias. To read the names before writing an `equals` expectation, run the card once (`mb card query <id> --json`), and take only the names: it reads the real tables, not the fixtures.
- When an `equals` expectation fails, its `missing-rows` and `extra-rows` show how the output over the fixtures differs from the expected rows: read them, not `mb card query`, to find the fault.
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
- **`expectations`** are `empty` only, since there is no output to compare (`no-output`). Their SQL reads the modified tables, each under the schema and name its input gives, and takes no `{{...}}` (`unparseable-source`). A run's `tables` maps the inputs only.
- The temp tables have no keys, constraints, defaults or triggers: a Postgres `ON CONFLICT (…)` fails to run, a generated id is NULL on Postgres and can be 0 on MySQL, and a write that breaks a constraint passes.
- Only a query action can be tested (`unsupported-action`), on a Postgres or MySQL database with data actions on (`actions-disabled`) and a writable connection (`shared-write-login`). An admin adds the connection in the database's settings, on a server with the `writable_connection` premium feature; a workspace instance needs none.
- Saving an action test needs an admin. Running one needs read access to the action and to any card its SQL includes, and unrestricted access to the data of every table in the action's database, whether or not the test reads it.

<!-- /requires -->
