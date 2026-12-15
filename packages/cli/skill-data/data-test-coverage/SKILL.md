---
name: data-test-coverage
description: Cover every entity behind a data app with data tests, and keep going until the coverage gate passes. The gate (`gate.mjs`, beside this file) fails while any card, transform, segment, measure or action the app depends on has tests too shallow to count, or a test that does not pass. Load to "test my data app", "add tests for everything behind this app", "make the coverage gate pass", "why does the coverage gate fail", or to add a pre-commit hook that runs the gate.
allowed-tools: Read, Write, Edit, Bash
requires: [dataApps, dataAppDependencyGraph, dataTestRuns]
---

# Covering a data app with tests

The work is done when the gate exits 0. Until then, take the entity it names first, plan its tests, write them, run them, and run the gate again.

This skill orders the work and says when it stops. What to test is the `data-test-plan` skill's, and how to write and run a test is the `data-test` skill's. Load both before the first test: `mb skills get data-test-plan --format text`, `mb skills get data-test --format text`.

## The gate

```bash
node <dir>/gate.mjs <app-slug> --profile <n>                    # <dir>: mb skills path data-test-coverage
node <dir>/gate.mjs <app-slug> --kind transform --profile <n>   # one kind, or several: --kind question,segment
```

It reads `mb test coverage <app-slug> --json` for the entities behind the app, reads their tests' bodies with `mb test list --full`, and runs every test with `mb test run`. It calls the `mb` on PATH, and passes it every flag it does not take itself. Each test runs on its own, about a second a test.

| Exit | Meaning                                                                                                                                                  |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Every entity clears the depth floor and every test passes.                                                                                               |
| 1    | Not. Each `FAIL` line names the entity and what it lacks: `no test`, a depth rule, or a test that did not pass with the expectations that failed.        |
| 2    | The gate could not check: `mb` is missing, the slug is unknown, or coverage lists nothing. Fix the cause. Never read exit 2 as a pass, or as a test gap. |

### The depth floor

The floor stops a token test from counting as coverage. It does not say which columns to pin or which edges to cast: the plan does. An entity clears it when its tests, taken together, have:

| Rule                   | For                                    | Why                                                           |
| ---------------------- | -------------------------------------- | ------------------------------------------------------------- |
| an `equals`            | every kind but an action               | a test of `empty` expectations only passes on an empty output |
| an `empty`             | a transform, question, model or metric | an invariant holds when the cast changes                      |
| 4 cases                | an entity whose tests read a table     | a row on each side of one filter, one on its boundary, a NULL |
| 2 tests                | a measure                              | one value hides offsetting errors; the zero case gets its own |
| 2 `empty`, no `equals` | an action                              | rows with the wrong values, and the wrong number of rows      |

A test's cases are its largest `rows` input or its largest `rows` `equals`, whichever is larger. An entity's cases add up over its tests. A `sql` or `fixture` input counts for nothing, since its size is unknown until a run.

A test that clears the floor can still miss the logic. Prove each test's teeth as `data-test-plan` says (corrupt one expected cell, see it fail, revert).

## The loop

1. Run the gate. Each `FAIL` line is a piece of work.
2. Take the entities in the order the gate lists them. Transforms come first, so a card's fixture rows can come from the expected rows of the transform it reads (`data-test-plan`, _One entity at a time_).
3. For `no test` or a depth rule: plan the entity with `data-test-plan`, write the test with `data-test`, run it with `mb test run --id <test-ref>` until it passes, and prove its teeth.
4. For a test that does not pass: read its run (`mb test get-run <run-id>`). Decide whether the entity or the test is wrong. Never change an expected value to match the entity's output (`data-test-plan`, _When a check exposes a live bug_).
5. Run the gate again. Stop only when it exits 0.

An entity the server cannot test (a Python transform; `mb test create` refuses it with `unsupported-transform`) keeps the gate at exit 1. Cover every other entity, then report that entity and the gate's last output to the user. Do not report the app as covered.

## When the app changes

After a change to an entity behind the app (a transform's SQL, a card's query, a segment's filter), run the gate. A test that stops passing means the change broke a rule a test states. Either the change is wrong, or the rule changed on purpose: then derive the new expected rows by hand from the new rule, and update the test. An entity the change adds shows as `no test`.

## A pre-commit hook

Add one only when the user asks. In the data app's repository, write `.git/hooks/pre-commit` and make it executable:

```sh
#!/bin/sh
dir=$(mb skills path data-test-coverage --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).data[0].dir')
exec node "$dir/gate.mjs" <app-slug> --profile <n>
```

Git then refuses a commit while the gate fails, whoever commits. `git commit --no-verify` skips it. The tests live on the Metabase instance, not in the repository, so the hook checks the instance the profile names.
