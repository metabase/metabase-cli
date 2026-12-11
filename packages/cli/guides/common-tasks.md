---
title: "Get common tasks done"
summary: "Short command sequences that export a question's results, upload a CSV, build a dashboard, test a transform, check a branch, and set up an AI agent."
---

Each task takes two to four commands. Where a command prints an id that the next one needs, the code shows a placeholder in its place. The linked pages hold each command's flags and what it needs from the server.

## Export a question's results to CSV

Find the question with [`mb search`](../search.md), then stream its results to a file with [`mb card query`](../card.md#mb-card-query), using the id the search prints:

```sh
mb search revenue --models card
mb card query <card-id> --export-format csv > results.csv
```

## Upload a CSV file as a table

[`mb upload csv`](../upload.md#mb-upload-csv) creates a table and a model over it in a collection, and prints the model's id. Query the model like any other question. Leave out `--collection` to put the model in the root collection.

```sh
mb upload csv --file data.csv --collection <collection-id>
mb card query <model-id>
```

## Create a dashboard from a JSON file

[`mb schema`](../schema.md) prints the JSON Schema of the body that [`mb dashboard create`](../dashboard.md#mb-dashboard-create) accepts. Write `dashboard.json` to match, create the dashboard, then read it back with [`mb dashboard get`](../dashboard.md#mb-dashboard-get), using the id the create command prints:

```sh
mb schema dashboard create
mb dashboard create --file dashboard.json
mb dashboard get <dashboard-id>
```

<!-- requires: transforms -->

## Run and test a transform

Create the transform with [`mb transform create`](../transform.md#mb-transform-create), then run it to completion with [`mb transform run`](../transform.md#mb-transform-run), using the id the create command prints:

```sh
mb transform create --file transform.json
mb transform run <transform-id> --wait
```

<!-- /requires -->

<!-- requires: transformTests -->

Create a test for the transform with [`mb test create`](../test.md#mb-test-create), naming the transform as `transform:` and its id, and run it with [`mb test run`](../test.md#mb-test-run), naming the test as `transform-test:` and the id the create command prints:

```sh
mb test create --id transform:<transform-id> --file test.json
mb test run --id transform-test:<test-id>
```

<!-- /requires -->

<!-- requires: remoteSyncWorktrees, lintReport -->

## Check a branch before merging

Load the branch into a worktree: [`mb worktree create`](../worktree.md#mb-worktree-create) prints the worktree's id, and [`mb git-sync import`](../git-sync.md#mb-git-sync-import) pulls the branch's content into it. Then run [`mb lint`](../lint.md) on the worktree's content, and run [`mb dependency breaking`](../dependency.md#mb-dependency-breaking) to list the tables, questions and transforms whose dependents fail, with each dependent's error:

```sh
mb worktree create --branch <branch>
mb git-sync import --worktree <worktree-id>
mb lint --worktree <worktree-id>
mb dependency breaking --worktree <worktree-id>
```

<!-- /requires -->

## Use the CLI from an AI agent

Point the agent at the bundled `core` skill with [`mb skills get`](../skills.md#mb-skills-get), at the machine-readable command tree that `mb --help --json` prints, and at the JSON Schema of a command's body with [`mb schema`](../schema.md):

```sh
mb skills get core
mb --help --json
mb schema card create
```
