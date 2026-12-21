---
name: data-test-coverage
description: Cover every entity behind a data app with data tests, and keep going until the coverage gate passes. The gate (`gate.mjs`, beside this file) fails while any card, transform, segment, measure or action the app depends on has tests too shallow to count, or a test that does not pass. Load to "test my data app", "test the data behind this app", "add tests for everything behind this app", "make the coverage gate pass", "why does the coverage gate fail", or to add a pre-commit hook that runs the gate. Testing the app's own components is `data-app-testing`.
requires: [dataApps, dataAppDependencyGraph, dataTestRuns]
---

# Covering a data app with tests

The work is done when a gate run that checks every test exits 0. Until then, work through its `FAIL` lines in the order the loop below gives: plan an entity's tests, write them, run them, and run the gate again.

This skill orders the work and says when it stops. What to test is the `data-test-plan` skill's, and how to write and run a test is the `data-test` skill's. Load both before the first test: `mb skills get data-test-plan --format text`, `mb skills get data-test --format text`.

## The gate

Run the gate with the `mb` you use for everything else, so the skill, the gate and their `mb test coverage` come from one install. Set `cli`, write the app's slug and your profile inside the single quotes, and run the block. The slug is the dash-cased name in the app's `/apps/<slug>` URL. `mb skills path` takes no `--profile`; the gate passes it to every other call.

```bash
cli=mb   # the mb you run; its path (./bin/mb) when it is not the first mb on PATH
(
  json=$("$cli" skills path data-test-coverage --json) || { echo "gate: $cli skills path failed" >&2; exit 2; }
  dir=$(printf '%s' "$json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).data[0].dir' 2>/dev/null)
  [ -f "$dir/gate.mjs" ] || { echo "gate: $cli names no data-test-coverage folder with gate.mjs" >&2; exit 2; }
  exec node "$dir/gate.mjs" '<app-slug>' --mb "$cli" --profile '<n>'
)
```

Read the gate's exit code from the block itself: piped, as in `… | tail -1; echo $?`, `$?` is the exit code of `tail`.

`--kind transform` gates one kind of entity; `--kind question,segment`, or `--kind` twice, several. `--timeout <ms>` goes to each `mb test run`, for a test that runs longer than mb's default. The gate passes every other flag it does not take itself to every `mb` call.

<!-- requires: dataTestAdhoc -->

`--folder <dir>`, from the root of a checkout of the app's repository and repeatable, reads the tests and entities in that folder's entity files and runs the tests with `mb serialization test`, in one request that saves nothing. `--file <path>`, repeatable too, adds one entity file, such as a collection's own file beside its folder. Each test runs against its entity from the folder, else the instance's. Some tests don't run from the folder:

- An action test runs only once saved, so a saved one runs by id. So does a card, segment or measure test on a server that runs only transform tests from files and refuses the others (`unsupported-test-type`). One that only a file holds counts toward its entity's depth and lint, and fails its entity: `only in a file; this Metabase can't run card tests from files`.
- With `--all`, a saved test the folder lacks runs by id. Without it, a test no change affects doesn't run.
- A server that can't run tests from files prints a `note` line, and the gate runs each saved test by id; a test only a file holds, or a saved test whose file changes it, then fails as not run, as a run by id would run the saved version.
- A test of an entity outside the app, or of a card, segment, measure or action that neither the instance nor the folder holds, is left out, and a `note` line counts them. `--kind` leaves out the tests of other kinds without one.

Depth and the can't-fail lint judge each test as its file states it, so a test that only a file holds counts, and a file wins over the saved test with its entity id, even one of another entity. An entity the instance lacks, new in the change, is gated from its file; one the instance holds but the app doesn't depend on stays out. The gate can't tell which app a new entity is for, so name in `--folder` only the folders of this app's content, or a new entity of another app fails this gate until it has tests.

Run it in two ways, with `.` standing for a checkout that holds only this app's content:

- While you work, run `--folder .`. It runs only the tests the uncommitted changes affect: a test whose file changed, the tests of an entity whose file changed, and the tests that read a fixture that changed. It exits 0 when no test is affected, so its exit 0 never means done.
- Before you commit, and to finish, run `--folder . --all`, which runs every test in the folder. Then run `mb serialization test --folder . --health --format text`, which prints each missed mutant's diff, and read each one: a planted bug no test caught is a case to add. Health is a report and fails nothing.

Write each test where the entity-file patterns pack it, as an export writes it: in the folder of its entity's file, named for the test, such as `collections/main/transforms/orders/kept.yaml` for a test of `collections/main/transforms/orders.yaml`. Never write one in a data app's source folder: Metabase reads no test there, and `mb serialization test` refuses the folder.

<!-- /requires -->

It looks up the app's id with `mb data-app get <app-slug> --json`, reads `mb test coverage --id data-app:<id> --full --json` for the entities behind the app and their tests' bodies, reads `mb transform list` for the target tables of the transforms among them, checks the depth floor and the can't-fail lint, and runs every test with `mb test run`, one at a time.

<!-- requires: dataTestAdhoc -->

With `--folder`, it runs the folder's transform, card, segment and measure tests in one `mb serialization test` request, and by id an action test or one the server refuses from files. It matches card, segment and measure files, and the entities of test files of those types and of actions, to their ids with `mb eid`.

<!-- /requires -->

| Exit | Meaning                                                                                                                                                                                                       |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Every entity clears the depth floor, no test has a lint error, and every test passes.                                                                                                                         |
| 1    | Not. Each `FAIL` line names the entity and what it lacks: `no test`, a depth rule, a lint error, a test the server refused, or a test that did not pass with the expectations that failed.                    |
| 2    | The gate could not check: `mb` is missing or failed, Metabase or a proxy did not answer or refused the credential, the slug is unknown, or coverage lists nothing. Fix the cause. Exit 2 is never a test gap. |

### The depth floor

The floor stops a token test from counting as coverage. It does not say which columns to pin or which edges to cast: the plan does. An entity clears it when its tests, taken together, have:

| Rule                   | For                                    | Why                                                           |
| ---------------------- | -------------------------------------- | ------------------------------------------------------------- |
| an `equals`            | every kind but an action               | a test of `empty` expectations only passes on an empty output |
| an `empty`             | a transform, question, model or metric | an invariant holds when the cast changes                      |
| 4 cases                | an entity whose tests read a table     | a row on each side of one filter, one on its boundary, a NULL |
| 2 tests                | a measure                              | one value hides offsetting errors; the zero case gets its own |
| 2 `empty`, no `equals` | an action                              | rows with the wrong values, and the wrong number of rows      |

A test's cases are the largest number of distinct rows in any one `rows` input or `rows` `equals`. An entity's cases add up over its tests, and two identical tests count once. A `sql` input counts for nothing, since its size is unknown until a run, and so does a `fixture` input, except with `--folder`, where it counts the rows of the fixture's file in the folders.

### The can't-fail lint

The floor counts cases; the lint finds parts of a test that cannot fail. An error is a `FAIL` line; a warning is a `warn` line and does not fail the gate, because a correct test can trip it.

| Line says                                       | Level   | Means                                                                                                             | Fix                                                                                                                                                           |
| ----------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `empty "..." never reads the output`            | error   | the SQL reads no table that holds the output, so it passes whatever the entity does                               | read the output: a transform's target table, by the name the transform gives it; `{{output}}` for a card, segment or measure; one of an action's input tables |
| `empty "..." has a constant-false WHERE`        | error   | a WHERE with a term that never holds (`false`, `0`, `NULL`, `NOT TRUE`, `1 = 0`, `1 <> 1`) can never return a row | state the invariant as the rows that break it                                                                                                                 |
| `sql input for ... reads the real table ...`    | error   | the input is live data: its expected rows can only come from a run, and they drift with the data                  | cast the rows as a `rows` input; a `sql` input may only generate rows: a table function, a recursive CTE or a subquery of literals                            |
| `equals "..." expects ..., a float printed ...` | warning | a value such as `0.30000000000000004` was likely copied from a run                                                | derive the value by hand from the fixture rows                                                                                                                |
| `equals "..." repeats an input's rows`          | warning | the expected rows equal an input's, so the test proves only that rows pass through                                | expected for a question that only selects columns; otherwise cast a row the entity changes, drops or adds                                                     |

For an action, the lint checks only that an `empty` reads one of its input tables: it cannot tell a table the action writes from one it only reads.

A test can clear both and still prove little. A teeth check (below) is the last word.

## The loop

1. Run the gate. Each `FAIL` line is a piece of work.
2. Do transforms before cards, and within a kind, upstream first: a card's fixture rows come from the expected rows of the transform it reads (`data-test-plan`, _One entity at a time_). The gate lists entities by kind and name, not by lineage; `data-test-plan`'s _A whole data app_ says how to read the order from the dependency graph.
3. For `no test` or a depth rule: plan the entity with `data-test-plan`, write the test with `data-test`, run it until it passes, and prove its teeth (`data-test-plan`, step 9).
4. For a lint error: fix the test as the lint table says.
5. For a test that does not pass: read its run's `missing-rows`, `extra-rows` and `cell-mismatches`. Decide whether the entity or the test is wrong. Never change an expected value to match the entity's output (`data-test-plan`, _When a check exposes a live bug_).
6. Run the gate again. Stop only when a run that checks every test exits 0.

An entity the server cannot test (a Python transform; it is refused with `unsupported-transform`) keeps the gate at exit 1. Cover every other entity, then report that entity and the gate's last output to the user. Do not report the app as covered.

<!-- requires: dataTestAdhoc -->

### Tests as files

When the app's content is in a repository, work on files and leave the instance as it is:

1. Write each test as a YAML file where an export writes it. The format, with an example per type and a shared fixture, is `references/test-files.md` in `data-test` (`mb skills get data-test --full`).
2. Run it with `mb serialization test --folder . --test <file> --json`, and edit the file until it passes. A failed run carries the result of each expectation.
3. To prove its teeth, edit the file, run it, and restore it with `git checkout`.

Never `mb test create` or `mb test update` a test you can run from a file. An action test runs only once saved, and a server that runs only transform tests from files refuses card, segment and measure tests too: write such a test as a file all the same. The gate judges its depth and lint, and fails its entity with `only in a file; this Metabase can't run card tests from files`. Don't run it any other way, such as compiling the entity and checking its rows yourself: that verdict isn't Metabase's. Report its entity as not yet run, and its teeth as not proven. Save such a test with `mb test create` only when the user asks for saved tests, and then prove its teeth as _Tests on the instance_ says. When every `FAIL` line left is such a line, the files are done: report those entities and the gate's last output to the user.

<!-- /requires -->

### Tests on the instance

Where the tests live only on the instance: create each with `mb test create`, run it with `mb test run --id <test-ref>`, and change it with `mb test update`, since `mb test create` again saves a second copy. For a test that does not pass, `mb test get-run <last_run_id>` reads its run, where `mb test coverage --id data-app:<id> --json` gives the test's `last_run_id`.

`mb test run` runs the saved test and takes no other body, so prove its teeth on the saved test and put it back:

1. Save the body: `mb test get --id <test-ref> --full --json`, keeping only the fields `update` takes (`data-test`, _Body_).
2. `mb test update` the test with the change, and `mb test run` it.
3. `mb test update` it with the saved body and run it again: it passes.

The failed runs stay in the test's run history.

## When the app changes

After a change to an entity behind the app (a transform's SQL, a card's query, a segment's filter), run the gate. A test that stops passing means the change broke a rule a test states. Either the change is wrong, or the rule changed on purpose: then derive the new expected rows by hand from the new rule, and update the test.

An entity the change adds appears in the gate's lines only once the server's dependency analysis has reached it, which can lag the change. Check that the gate lists the new entity before you trust exit 0.

## A pre-commit hook

Add one only when the user asks. A hook runs from the repository's top folder, so `cli` in it is an absolute path, such as the output of `command -v mb`. In the data app's repository, with `cli`, the slug and the profile filled in:

```sh
hook="$(git rev-parse --git-path hooks)/pre-commit"
if [ -e "$hook" ]; then echo "$hook exists: add the gate's lines to it rather than replace it"; else
cat > "$hook" <<'HOOK'
#!/bin/sh
cli=/absolute/path/to/mb
json=$("$cli" skills path data-test-coverage --json) || { echo "pre-commit: $cli skills path failed" >&2; exit 2; }
dir=$(printf '%s' "$json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).data[0].dir' 2>/dev/null)
[ -f "$dir/gate.mjs" ] || { echo "pre-commit: $cli names no data-test-coverage folder with gate.mjs" >&2; exit 2; }
exec node "$dir/gate.mjs" '<app-slug>' --mb "$cli" --profile '<n>'
HOOK
chmod +x "$hook"
fi
```

`git rev-parse --git-path hooks` names `.git/hooks`, or the folder that `core.hooksPath` sets, which a repository can commit (husky). Git then refuses a commit while the gate exits 1 or 2, in the clone where the hook was installed, and in every clone once a committed hooks folder carries it. CI does not run it. `git commit --no-verify` skips it. As written, the hook runs the tests saved on the instance the profile names.

<!-- requires: dataTestAdhoc -->

When the app's tests are files in the repository, as they are for an app built against a read-only instance, end the hook's `exec` line with `--folder . --all`. It then runs every test as the checkout states it; without it, each file-only test's entity fails as `no test`.

<!-- /requires -->
