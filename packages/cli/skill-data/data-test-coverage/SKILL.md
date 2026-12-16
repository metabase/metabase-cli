---
name: data-test-coverage
description: Cover every entity behind a data app with data tests, and keep going until the coverage gate passes. The gate (`gate.mjs`, beside this file) fails while any card, transform, segment, measure or action the app depends on has tests too shallow to count, or a test that does not pass. Load to "test my data app", "test the data behind this app", "add tests for everything behind this app", "make the coverage gate pass", "why does the coverage gate fail", or to add a pre-commit hook that runs the gate. Testing the app's own components is `data-app-testing`.
requires: [dataApps, dataAppDependencyGraph, dataTestRuns]
---

# Covering a data app with tests

The work is done when the gate exits 0. Until then, take the entity it names first, plan its tests, write them, run them, and run the gate again.

This skill orders the work and says when it stops. What to test is the `data-test-plan` skill's, and how to write and run a test is the `data-test` skill's. Load both before the first test: `mb skills get data-test-plan --format text`, `mb skills get data-test --format text`.

## The gate

Run the gate with the `mb` you use for everything else, so the skill, the gate and their `mb test coverage` come from one install. Set `cli` once, then copy the second line with the app's slug and your profile. `mb skills path` takes no `--profile`; the gate passes it to every other call.

```bash
cli=mb   # the mb you run; its path (./bin/mb) when it is not the first mb on PATH
node "$("$cli" skills path data-test-coverage --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).data[0].dir')/gate.mjs" <app-slug> --mb "$cli" --profile <n>
```

`--kind transform` gates one kind of entity, `--kind question,segment` several. The gate passes every flag it does not take itself to `mb`.

It looks up the app's id with `mb data-app get <app-slug> --json`, reads `mb test coverage --id data-app:<id> --full --json` for the entities behind the app and their tests' bodies, checks the depth floor and the can't-fail lint, and runs every test with `mb test run`, one at a time, about a second a test.

| Exit | Meaning                                                                                                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | Every entity clears the depth floor, no test has a lint error, and every test passes.                                                                                                      |
| 1    | Not. Each `FAIL` line names the entity and what it lacks: `no test`, a depth rule, a lint error, a test the server refused, or a test that did not pass with the expectations that failed. |
| 2    | The gate could not check: `mb` is missing or failed, Metabase did not answer, the slug is unknown, or coverage lists nothing. Fix the cause. Exit 2 is never a test gap.                   |

### The depth floor

The floor stops a token test from counting as coverage. It does not say which columns to pin or which edges to cast: the plan does. An entity clears it when its tests, taken together, have:

| Rule                   | For                                    | Why                                                           |
| ---------------------- | -------------------------------------- | ------------------------------------------------------------- |
| an `equals`            | every kind but an action               | a test of `empty` expectations only passes on an empty output |
| an `empty`             | a transform, question, model or metric | an invariant holds when the cast changes                      |
| 4 cases                | an entity whose tests read a table     | a row on each side of one filter, one on its boundary, a NULL |
| 2 tests                | a measure                              | one value hides offsetting errors; the zero case gets its own |
| 2 `empty`, no `equals` | an action                              | rows with the wrong values, and the wrong number of rows      |

A test's cases are the distinct rows of its largest `rows` input or of its largest `rows` `equals`, whichever is larger. An entity's cases add up over its tests, and two identical tests count once. A `sql` or `fixture` input counts for nothing, since its size is unknown until a run: to count a saved fixture's rows, write them into the test as a `rows` input.

### The can't-fail lint

The floor counts cases; the lint finds parts of a test that cannot fail. An error is a `FAIL` line; a warning is a `warn` line and does not fail the gate, because a correct test can trip it.

| Line says                                       | Level   | Means                                                                                              | Fix                                                                                                                                |
| ----------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `empty "..." never reads the output`            | error   | the SQL reads only inputs, so it passes whatever the entity does                                   | read the output: a transform's target table, `{{output}}` for a card, segment or measure, a modified table for an action           |
| `empty "..." has a constant-false WHERE`        | error   | `WHERE 1 = 0`, `WHERE false` or `WHERE 0` can never return a row                                   | state the invariant as the rows that break it                                                                                      |
| `sql input for ... reads the real table ...`    | error   | the fixture is live data: its expected rows can only come from a run, and they drift with the data | cast the rows as a `rows` input; a `sql` input may only generate rows: a table function, a recursive CTE or a subquery of literals |
| `equals "..." expects ..., a float printed ...` | warning | a value such as `0.30000000000000004` was likely copied from a run                                 | derive the value by hand from the fixture rows                                                                                     |
| `equals "..." repeats an input's rows`          | warning | the expected rows equal an input's, so the test proves only that rows pass through                 | fine for a card that only selects columns; otherwise cast a row the entity changes, drops or adds                                  |

A test can clear both and still prove little. A teeth check (below) is the last word.

## The loop

1. Run the gate. Each `FAIL` line is a piece of work.
2. Do transforms before cards, and within a kind, upstream first: a card's fixture rows come from the expected rows of the transform it reads (`data-test-plan`, _One entity at a time_). The gate lists entities by kind and name, not by lineage.
3. For `no test` or a depth rule: plan the entity with `data-test-plan`, write the test with `data-test`, run it with `mb test run --id <test-ref>` until it passes, and prove its teeth. To change a test, `mb test update` it: running `mb test create` again saves a second copy.
4. For a lint error: fix the test as the lint table says, with `mb test update`.
5. For a test that does not pass: read its run with `mb test get-run <last_run_id>`, where `mb test coverage --id data-app:<id> --json` gives the test's `last_run_id`. Its `missing-rows`, `extra-rows` and `cell-mismatches` show the difference. Decide whether the entity or the test is wrong. Never change an expected value to match the entity's output (`data-test-plan`, _When a check exposes a live bug_).
6. Run the gate again. Stop only when it exits 0.

An entity the server cannot test (a Python transform; `mb test create` refuses it with `unsupported-transform`) keeps the gate at exit 1. Cover every other entity, then report that entity and the gate's last output to the user. Do not report the app as covered.

### Proving a test's teeth

`mb test run` runs the saved test and takes no other body, so the check edits the saved test and puts it back:

1. Save the body: `mb test get --id <test-ref> --full --json`, keeping only the fields `update` takes (`data-test`, _Body_).
2. `mb test update` the test with one expected value changed, `mb test run` it, and check that it fails on exactly that column.
3. `mb test update` it with the saved body and run it again: it passes.

For a test with inputs, also change one input value, and check that only the expected cells it feeds fail. The failed runs stay in the test's run history.

## When the app changes

After a change to an entity behind the app (a transform's SQL, a card's query, a segment's filter), run the gate. A test that stops passing means the change broke a rule a test states. Either the change is wrong, or the rule changed on purpose: then derive the new expected rows by hand from the new rule, and update the test. An entity the change adds shows as `no test`.

## A pre-commit hook

Add one only when the user asks. In the data app's repository, with `cli`, the slug and the profile filled in:

```sh
hook="$(git rev-parse --git-path hooks)/pre-commit"
cat > "$hook" <<'HOOK'
#!/bin/sh
cli=mb
dir=$("$cli" skills path data-test-coverage --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).data[0].dir' 2>/dev/null) ||
  { echo "pre-commit: $cli did not give the data-test-coverage skill's path" >&2; exit 2; }
exec node "$dir/gate.mjs" <app-slug> --mb "$cli" --profile <n>
HOOK
chmod +x "$hook"
```

Git then refuses a commit while the gate exits 1 or 2, whoever commits. `git commit --no-verify` skips it. The tests live on the Metabase instance, not in the repository, so the hook checks the instance the profile names.
