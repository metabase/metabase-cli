---
name: serialization
description: Check and tidy the YAML files of serialized Metabase content in a repository with `mb serialization lint` and `mb serialization normalize` — which entity files they send (`--folder`, `--file`), what lint reports, and normalize's all-or-nothing rewrite into the form an export writes, and `mb serialization import`, which lints, imports and lints the instance. Load when the user writes or edits serialized YAML by hand (questions, collections, actions, dashboards) and wants to "lint the YAML", "check the files before an import", "lint before a git-sync import", "import these files", "normalize the files", "write them as an export would", or anything `mb serialization …`.
allowed-tools: Read, Write, Edit, Bash
requires: [serializationLint]
---

# Serialized YAML files

A repository synced with Metabase holds its content as YAML files under an export's top-level folders, such as `collections/` and `databases/`. Two commands check those files against an instance before anything is imported. Both need an admin credential, and neither changes anything in Metabase.

- **`mb serialization normalize`** rewrites the files as an export writes them. Run it after writing or editing a file by hand.
- **`mb serialization lint`** reports what's wrong with the files and changes none. Run it before an import.

## Name the files

Run from the root of the repository, and name what to send; there's no default:

```bash
mb serialization lint --folder .                       # every entity file of the repository
mb serialization normalize --folder collections/sales  # the entity files under one folder
mb serialization normalize --file collections/sales/big_orders.yaml --file collections/sales.yaml
```

`--folder` and `--file` each repeat, and combine. Only entity files are sent: the files whose paths match the patterns Metabase reports, such as `collections/**/*.yaml` and `data_apps/**/data_app.yaml`, never a dotfile or a file under `node_modules`. A `--folder` that holds no entity file, or a `--file` that isn't one, is refused with its name; most often the command didn't run from the repository root.

## Write an entity file by hand

Start from a file of the same model that an export wrote, when the repository holds one, or else from `mb <noun> get <id> --full --json` of a like entity, then:

- Give it a new `entity_id` from `mb nano-id`, and the `creator_id` of another file in the repository, an email the instance knows.
- Name a database by its name, and a table or field by its path, never by id.
<!-- requires: queryFormConversion -->
- `mb serialization external-query` turns a query with the instance's ids into that form.
<!-- /requires -->
- End it with `serdes/meta`, one item naming its model, and put it where the repository's other files of that model are.

Then run `mb serialization normalize --file <file>`, which fills in what an export writes, and `mb serialization lint --folder .`. A native SQL transform:

```yaml
name: paid_orders
entity_id: hHANqYdmW2ngJPM1S59z9
creator_id: alice@example.com
source:
  type: query
  query:
    lib/type: mbql/query
    database: Warehouse
    stages:
      - lib/type: mbql.stage/native
        native: SELECT id, amount_cents FROM shop.orders WHERE status = 'paid'
target:
  type: table
  database: Warehouse
  schema: analytics
  name: paid_orders
serdes/meta:
  - model: Transform
```

## lint

`results` lists each problem with its file, the rule it breaks (described in `rules`) and the cause in `detail`. The errors are a file that doesn't read as an entity, an entity that doesn't match its model's schema (an unknown key, a bad `entity_id`, an invalid query), a reference to an entity that no file sent holds, and a dependency cycle. A reference to a database, table or field that no file sent holds is a warning. Only errors fail the run: `status` is `failed` and it exits 1.

References are checked only against the files sent, so lint the whole repository (`--folder .`) unless the files you name refer to nothing outside them.

## normalize

Metabase reads each entity file by its model's schema and answers it as an export writes it: keys the schema doesn't declare and values an export leaves out are dropped, and queries are normalized. The command rewrites the files whose content changed and lists them in `rewritten`; every other file stays as it is.

It's all or nothing. When one file doesn't read or doesn't match its model's schema, Metabase refuses them all: the command prints the reason in `reason`, naming the file, exits 1 and rewrites no file. Fix that file and run it again. Normalize doesn't check what a file refers to; lint does.

## import

`mb serialization import` sends the same files as lint and lints them first. On an error it stops with nothing imported (`imported: false`) and exits 1. Otherwise it imports them, creating or overwriting each entity they hold, then reads the instance's lint report (`mb lint`) into `lint`. An error on an entity the files hold, or caused by a card they hold, exits 1. An error on another entity, traced to a table, such as a transform's target, counts as elsewhere. When mb can't read a file's entity id, every error counts as the import's, and stderr names the file. `lint_errors` counts the import's errors apart from those elsewhere on the instance, which fail nothing. It changes the instance: confirm with the user first.

## Before `mb git-sync import`

Metabase reads a git-sync branch from git, so the import checks none of its files. Lint them first: run `mb serialization lint --folder .` in a checkout of the branch, and on exit 1 fix the branch instead of importing it.

<!-- requires: lintReport -->

After `mb git-sync import`, run `mb lint`.

<!-- /requires -->

<!-- requires: dataTestAdhoc -->

## test

`mb serialization test` sends the same files as lint and runs the tests among them against the entities the files hold, saving nothing; an action test runs only once saved. `--test <entity-id or file>` runs only the tests it names, `--dirty` only those the uncommitted changes affect, and `--base <ref>` only those the changes since that commit affect. Write each test in a `.yaml` file where an export writes it, in the folder beside its entity's file that has the file's name, such as `orders/` for `orders.yaml`. The command refuses a folder that holds a test outside the paths Metabase reads, such as beside a data app's source or in a `.yml` file. It doesn't look at a dotfile such as `.kept.yaml`, or a dot folder such as `.scratch` outside those paths, so a test there doesn't run, and nothing says so. The file's keys, with an example per type and a shared fixture, are in `data-test`'s `references/test-files.md` (`mb skills get data-test --full`).

<!-- /requires -->

<!-- requires: dataTestAdhoc, dataTestHealth -->

`--health` also plants bugs in each tested transform's query, one at a time, and reports which the tests catch; cards, segments and measures get no health entry.

<!-- /requires -->
