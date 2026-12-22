# A data test as a file

A repository of serialized content holds each data test as a YAML file beside its entity's file. Write a test there by hand.

<!-- requires: serializationLint -->

Check it with `mb serialization normalize`.

<!-- /requires -->

<!-- requires: dataTestAdhoc -->

Run it from the file with `mb serialization test`, which saves nothing on the instance.

<!-- /requires -->

## Where it goes

- A test: in the folder of its entity's file, named for the test. A test of `collections/transforms/orders.yaml` goes in `collections/transforms/orders/`, such as `collections/transforms/orders/one_row_per_order.yaml`. A segment's or measure's file is under its table, such as `databases/<db>/schemas/<schema>/tables/<table>/segments/<segment>.yaml`, and its tests go in `segments/<segment>/` beside it.
<!-- requires: dataTestFixtures -->
- A test fixture: `data_test_fixtures/<fixture>.yaml`.
<!-- /requires -->
- Never in a data app's source folder: Metabase reads no test there.

## The keys

| Key                      | Value                                                                                                                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                   | The test's name, as in the body.                                                                                                                                                                                                                         |
| `entity_id`              | A new NanoID from `mb nano-id`, unique among the files.                                                                                                                                                                                                  |
| the entity's key (below) | The `entity_id` in the entity's own file.                                                                                                                                                                                                                |
| `creator_id`             | The `creator_id` in the entity's own file, which is always a user the instance knows; your own Metabase email only if you already know it. An import credits the test to this user, and creates an inactive user for an email the instance doesn't know. |
| `inputs`, `expectations` | As in the body (`data-test`, _Body_), in YAML.                                                                                                                                                                                                           |
| `description`, `now`     | Optional, as in the body.                                                                                                                                                                                                                                |
| `serdes/meta`            | One item, the test's model (below).                                                                                                                                                                                                                      |

The entity's key and the model, per type:

- transform: `transform_id`, `TransformTest`

<!-- requires: cardTests -->

- card: `card_id`, `CardTest`

<!-- /requires -->

<!-- requires: segmentTests -->

- segment: `segment_id`, `SegmentTest`

<!-- /requires -->

<!-- requires: measureTests -->

- measure: `measure_id`, `MeasureTest`

<!-- /requires -->

<!-- requires: actionTests -->

- action: `action_id`, `ActionTest`, and an optional `parameters` in place of `now`

<!-- /requires -->

A test of the transform in `collections/transforms/orders.yaml`, whose file holds `entity_id: 9YntuX8IQvmu82PjXjUnP` and `creator_id: alice@example.com`, and which writes `mart.orders` from `public.orders`:

```yaml
name: one row per order
entity_id: kWLi8qweQFIaclQqUT28m
transform_id: 9YntuX8IQvmu82PjXjUnP
creator_id: alice@example.com
inputs:
  - table: { schema: public, name: orders }
    format: rows
    columns:
      - { name: id, cast_type: INTEGER }
      - { name: total, cast_type: DOUBLE PRECISION }
    rows:
      - { id: 1, total: 10.5 }
      - { id: 2, total: 0 }
expectations:
  - type: equals
    name: both orders, by id
    format: rows
    columns:
      - { name: id, cast_type: INTEGER }
    rows:
      - { id: 1 }
      - { id: 2 }
  - type: empty
    name: no null ids
    sql: SELECT id FROM mart.orders WHERE id IS NULL
serdes/meta:
  - model: TransformTest
```

<!-- requires: dataTestFixtures -->

## A test fixture

When several tests read the same rows, such as an upstream transform's expected rows that each downstream test casts as its input, keep them once in a fixture. Each test names it in an input with `format: fixture` and the fixture's `entity_id` as `fixture_id`, beside the input's `table`. A fixture holds `name`, a new `entity_id`, `creator_id`, `format: rows`, the `columns` and the `rows`:

```yaml
name: staged orders
entity_id: Qm3d8vZp0LtXc2RkW9aYb
creator_id: alice@example.com
format: rows
columns:
  - { name: order_id, cast_type: INTEGER }
  - { name: net_cents, cast_type: INTEGER }
rows:
  - { order_id: 101, net_cents: 4500 }
  - { order_id: 105, net_cents: 0 }
serdes/meta:
  - model: TestFixture
```

<!-- /requires -->

<!-- requires: serializationLint -->

## Check it

From the root of the repository, `mb serialization normalize --file <test-file> --json` rewrites the file as an export would, or names the key it lacks.

<!-- /requires -->

<!-- requires: dataTestAdhoc -->

## Run it

Send the whole repository with `--folder .`, so a test finds its fixture's file:

```bash
mb serialization test --folder . --test <test-file> --json   # runs it against its entity in the files, else the instance's
```

Metabase runs transform, card, segment and measure tests from files. An action test in a file is refused with `unsupported-test-type`: it runs only once saved with `mb test create`. A server that runs only transform tests from files refuses the others the same way.

<!-- /requires -->
