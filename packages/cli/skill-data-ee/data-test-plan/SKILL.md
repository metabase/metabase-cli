---
name: data-test-plan
description: Plan the data tests that prove a transform or, where the server tests them, a question, model, metric, segment, measure or action right, from its declared design, alone or across a chain or data app. The plan holds the fixture cast, expectations, hand-derived expected rows and a coverage matrix. Covers input partitioning (zero-case, multiplicity, dirty rows), grain, conservation, recomputation and conformance checks, and known quirks. Load when the user wants tests planned or written — "write tests for my transforms", "plan tests for this question", "is my model right", "verify my transform", "add data quality checks", "write data tests for my data app". The `data-test` skill holds the `mb test` commands and body shapes; this one decides what to test.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [transformTests]
---

# Planning data tests

For the entity under test, write a fixture cast that proves its logic on small known rows, expectations that state the model's invariants, and a coverage matrix of what is checked and what is deliberately not. Load the `data-test` skill (`mb skills get data-test --format text`) before you author a test: it holds the `inputs`/`expectations` body shape, the closed create and update contract, and every `mb test` verb and its flags. This skill's two references, `references/checklist.md` and `references/checks.md`, come with `mb skills get data-test-plan --full --format text`, or read them from `mb skills path data-test-plan`.

Plan only for a type the server tests; it refuses any other:

- a transform

<!-- requires: cardTests -->

- a card: a question, model or metric

<!-- /requires -->

<!-- requires: segmentTests -->

- a segment

<!-- /requires -->

<!-- requires: measureTests -->

- a measure

<!-- /requires -->

<!-- requires: actionTests -->

- a query action

<!-- /requires -->

A plan covers one entity, a chain of transforms, or the entities a data app reads; each test covers one entity.

<!-- requires: testSuites -->

For a chain or a data app, the plan ends in one test suite that runs all of its tests.

<!-- /requires -->

Every check derives from what the model **declares**, detected from its SQL and confirmed with its owner, never from conformance to a modeling doctrine. One plan serves two moments: while the model is **built**, checks pin each design decision; once it is **deployed**, the same tests catch a change that breaks a decision.

## Operating rules

- **Detect, then derive.** Classify the entity and the conventions it uses with the checklist, and derive checks only from them. Star schema, one big table, partial denormalization: never flag a style.
- **Judgment calls go through the checklist.** The session's autonomy setting decides which answers you supply and which you ask the user for; it never makes the checklist a formality. Record each answer you supply in the plan as a stated assumption, beside the named expectation that enforces it, so that reversing the decision fails a test. Whatever the setting, ask when you are unsure: a wrong grain invalidates every check that depends on it.
- **Derive expected rows by hand** from the fixture story and the business meaning. Never capture them from the entity's output: such rows assert only that the entity equals itself.
- **Check only declared structure.** No snapshot-density checks without a snapshot, no version-history checks without effective, end or current columns, no bridge-weight checks without a bridge. Checks that don't apply bury the real findings, and an empty section is better than a speculative one.
- **The plan is a file kept with the project**, not in `./.scratch`. The stated assumptions, the cast's story table, the hand arithmetic, the coverage matrix, the known quirks and any deferred fix live there and nowhere else. Each saved test's `description` states its story in a sentence and names the plan file, so that a reader of a failure finds the arithmetic.

## The procedure

1. **Profile the real inputs**: per table, the row count; per column, min, max, distinct count and null count; orphan counts across declared links (`mb field summary`, `mb query`). The profile gives domains, bounds, null partitions and key candidates, and each fixture edge case cites the real-data condition behind it, with its count ("the warehouse has 67 ship-before-order rows"). A count of zero does not remove an edge case the query handles (an orphan for a join, a NULL for a filter): cast it anyway, with "none today" as its count.
2. **Detect.** Read the entity's query (`mb <noun> get <id> --full --json`, with the noun of the entity's own command) for: grain candidates (`GROUP BY` or breakout keys, the joins' driving table), join types (orphan handling), correlated aggregates (stored aggregates), `<entity>_<attr>` naming (copies), effective, end or current columns (version history), and `now()` or `current_date` (volatile columns). If you cannot state the entity's grain in one phrase, that is a finding: raise it before you write any test.
3. **Confirm.** Walk [references/checklist.md](references/checklist.md) in three stages: classify the model, then the per-table declarations, then the per-column declarations. Each question carries a detection hint: answer it yourself where the hint settles it, and ask where it doesn't. While the model is being built, these are design questions: treat an undecided answer as a decision to make with the owner, not as a blocker.
4. **Derive.** Route every output column through [references/checks.md](references/checks.md), from declared property to expectation shape, fixture implication and expected-row convention. Read it in full once per plan; it is the plan's content.
5. **Design the fixture cast**: one small cast per entity (about 5–10 rows per table), with human-named rows ("Alice Premium") and every row a named edge case. Cast zero-case entities for every outer join and aggregation, groups of two or more for every grouping and join, one dirty row per defect a screen can catch, and boundary dates. Document the cast in the plan as a table: row, attributes, purpose.

   Whatever the entity, the cast also holds:
   - For each filter condition (a `WHERE` clause, a card filter, a segment condition): a row on each side of it, one on its boundary, and one with NULL in its column, each meeting all the other conditions. Cast the NULL row even when the column is NOT NULL today.
   - In one group of two or more rows, two rows with the same value in each aggregated column, so that a stray `DISTINCT` or dedupe shows.
   - Two grain entities that share every grouped column outside the grain key (two customers with one name), each reaching the output, so that grouping on a column that is not the key shows as one merged row.
   - For each join, inner or outer: a row whose join key matches nothing on the other side (an order for customer 99), meeting every filter condition. Pin its fate (dropped, or kept with NULLs) in the `equals`, or, for an action, in an `empty` expectation on the table it modifies, and leave it out of any conservation tie.

   Write the cast as literal rows, not as a query, so that the story stays legible in the test itself; use a query only when the rows are mechanical to generate. A cast is written for one warehouse and does not carry over to another.

   <!-- requires: dataTestFixtures -->

   For a chain of transforms or a data app, design one shared cast instead, and save each of its tables as a test fixture that every test of the chain or app names as that table's input (`format: "fixture"`; the `data-test` skill). The tests then tell one story, and each test's expected rows can be derived from the others'. Give each fixture every column that any test naming it reads. A test that needs rows the story should not carry, such as a measure's one-row test, keeps its own `rows` input.

   A changed fixture changes the input of every test that names it, and the server checks none of them against the new rows. List in the plan which tests name each fixture; after a change, rederive their expected rows and run them all.

   <!-- /requires -->

6. **Hand-derive the expected rows**, with the arithmetic recorded in the plan (premium: 3 orders / 350.50 / 3.0). Every fixture row's fate appears in some expected cell. For every zero-case row, pin whether the cell is NULL, 0 or empty: that cell is the only check of the null policy.
7. **Author the test.** Unless the notes on the entity's type below say otherwise, write one test per entity and coherent story, with an `equals` that pins the output and `empty` expectations that state the invariants that survive a change to the cast. Declare every output column in the `equals`, since it compares only the columns it declares.

   Give each expectation a name that states the invariant, because a failure reports the name first ("revenue never negative", not "check 3"). Open each `empty` expectation's SQL with a `--` contract comment that states the invariant and the failures it catches ("catches both dropped orders and join fan-out").

   Where one invariant applies to several entities, give each test its own copy of the SQL, with a name and a comment that make sense without the other copies.

8. **Screen the real tables** while you write the tests, when you can query them (`mb query`, native SQL). Run each `empty` expectation's SQL with the real tables in place of the run's temp tables: a transform's target table for its output (a card's output is a card reference; see the `native-sql` skill), and the real input tables for the fixtures. Nothing saves or schedules these checks; the saved tests read only fixtures.
   - A structural invariant (grain, conservation ties, closed domains) must return no rows. A row it returns is a live bug (see below), or an oddity nobody declared: confirm the oddity with the owner, then cast it.
   - A tolerated oddity returns rows by design: count them, and record the count with its date in the known-quirks list. If a later screen finds a different count, higher or lower, explain the change before you record the new count.
   - Where the source publishes an authoritative total (an official figure), tie the entity's headline figure to it. No bug in the chain can satisfy that tie by accident, and the tie tests the reading of the grain as well as the logic.
   - Where a copied attribute's owning table is rebuilt on its own, join the copy to that table and compare. This drift check of a denormalized copy cannot run as a test.
9. **Write the coverage matrix** in the plan. Its rows are the output columns, with the table's grain; its columns are the check classes (grain, conservation, recomputation, conformance, domains, referential integrity, temporal, screens). Each cell names the expectation or expected-row cell that covers it, or states `gap: <reason>`. For a chain or a data app, give each entity it serves that gets no test a row of its own, with the reason. Scan the attribute columns that several entities share for values that must agree across tables. An empty cell is honest; a gap left unrecorded is not.
10. **Prove that each test can fail.** Once per test, unless the notes on the entity's type below say otherwise: change one expected cell, `run`, and confirm that `cell-mismatches` names exactly that column; revert. Then change one input cell, and confirm that exactly the declared output cells change. An `empty` expectation that only selects output rows passes against an empty output, so a passing test can still check nothing.

<!-- requires: testSuites -->

11. **Assemble the suite.** For a chain of transforms or a data app, put every test of it in one test suite (`mb test-suite`; the `data-test` skill), in the order the data flows. Give the suite a `description` that names the chain or app and the plan file.

<!-- /requires -->

## Severity: error, or the tolerated oddity

An expectation passes or fails, and one failure fails the run; there is no warning level. An `empty` expectation states what is forbidden. **Never write an expectation you expect to fail**: a test that is always red teaches everyone to ignore it, and a red run blocks everyone else's work.

Encode an oddity the owner tolerates, such as orphan rows or ship-before-order dates, in the two ways that hold. **Pin it in the `equals` rows**: an orphan that passes through with NULLs is a cell in the expected output, so reversing the tolerance fails the test. **Record it in the plan's known-quirks list** with its real-data count, so that the tolerance stays a conscious choice.

When the checks must be cut, cut business-rule checks first, then cross-table structure checks. Never cut single-column checks (domains, ranges, nulls): they cost the least and are the last line of defense.

## When a check exposes a live bug

**Never weaken the test until it passes.** Expected values state correct behavior; matching them to buggy output records the bug as intended. **Report the finding with its size at both scales**, the fixture ("1530.24 of 1600.74 fixture dollars survive") and the warehouse ("908 of 2,050 orders dropped"). Then follow the session's terms. Propose and apply the fix now, when the user wants it or the autonomy setting covers it. When the fix must wait, keep the correct expectation, and record the failure in the plan with the smallest fix. A stored test cannot be marked as expected to fail, so a deferred fix must show in the plan, or the test reads as broken. Either way, once the test passes, it stays as the regression test.

<!-- requires: testSuites -->

Keep a test that fails by design out of its suite until the fix lands, and say so in the plan: one failing member fails the whole suite's run.

<!-- /requires -->

## When the doctrine doesn't apply

The vocabulary is Kimball's dimensional modeling (grain, additivity, conformed attributes, slowly changing dimensions). Kimball's measure, a numeric column such as an amount, is a **measure column** here; "measure" alone means a Metabase measure. Real models follow Kimball loosely at most; no check may score adherence:

- Never demand a full calendar date dimension; test date _semantics_: ranges, orderings, volatile derivations.
- Surrogate keys are doctrine; natural-key joins are practice. Test whichever key the model declares, and never flag a natural-key join.
- Models routinely drop the doctrine of no NULL foreign keys and no NULL attributes. The null policy is three independent declarations, for measure columns, attributes and foreign keys, each detected and confirmed, never presumed.
- One big table is legitimate: it still has a grain, its copies still need agreement checks, and its functional dependencies still hold.
- An `ORDER BY` in the entity's query has no testable effect: the output has no row order, and the `equals` comparison ignores row order but counts duplicate rows. Flag the `ORDER BY` as probably unneeded (clustering hints aside), and never write an ordering expectation.

<!-- requires: dataApps, dataAppDependencyGraph, dataTestRuns -->

## A whole data app

To write data tests for a data app, start from `mb test coverage --id data-app:<id> --profile <n> --json`, with the app's `id` from `mb data-app get <slug> --profile <n> --json`. Its `data` has a row for each card, transform, segment, measure and query action the app depends on, directly or not, with that entity's tests and their newest run; `summary` holds the counts. `--id` also takes any other entity that the dependency graph takes, such as `card:12`, to cover what that entity reads. The app's own Vitest and Playwright tests belong to the `data-app-testing` skill. Plan each `uncovered` entity in turn, upstream first, since a downstream test's inputs come from the upstream test's expected rows (see "One entity at a time"). The report is in kind-then-name order: take the dependency order from the `edges` of `mb dependency graph data-app <scope.id> --profile <n> --json`, each of which runs from an entity to one that it reads. Fix each `failing` entity before you add tests to it.

- Pass an entity's `ref` to `mb test create --id`, a test's `ref` to `mb test run --id`, and its `last_run_id` to `mb test get-run`.
- A test's `status` is its newest run's, or `never-run`. An entity is `uncovered` (no test), `failing` (a test's newest run failed, errored or timed out), `unrun` (otherwise, when a test never ran or its newest run has not finished) or `passing`. `summary` counts every row, whatever the window: `--limit 1 --fields ref` prints it with little else. While `has_more` is true, more rows remain: pass `--offset <next_offset>`, or, where `next_offset` is `null`, raise `--max-bytes`, since one row is larger than the cap.
- `mb test coverage` runs no test: after you run the tests, run `mb test coverage` again to see their new status.
- `mb test coverage` reports a Python transform as `uncovered`, like any other transform, though it can't be tested. `mb transform get <id>` shows a transform's `source_type`: record a `python` transform as a gap instead of planning tests for it.

<!-- /requires -->

## One entity at a time

Each test covers one entity. When the entity under test reads a transform's output, that target table is an input like any other: declare it and fake it. Derive its rows from that transform's own expected output, so that the two tests tell one story, and note the coupling in both plans: a change to the upstream test's expected rows changes this test's input.

<!-- requires: dataTestFixtures -->

With a shared cast, save those expected rows as the target table's fixture, for every test that reads the table. The upstream test's `equals` repeats the rows, since an expectation cannot name a fixture: change both together.

<!-- /requires -->

No test runs a chain end to end: each test of a chain reads, in place of its upstream table, the rows that the upstream test pins.

<!-- requires: dataApps, cardTests -->

## A data app

A data app's numbers come from the entities it reads; test those one at a time, as above. The app's own unit and end-to-end tests (the `data-app-testing` skill) check that its pieces fit, not that its numbers are right.

- Its questions are the `defineQuery` exports of `src/metabase.queries.ts`. Each is a card built with the query builder, found by its `entityId` (`mb eid --model card`), so a relative date filter in it takes `now`.
- A question's test covers the question as saved, without the runtime clauses that the app's hooks add.
- Its writes are the `defineAction` exports of `src/metabase.actions.ts`. These are table actions, not query actions, so the server refuses their tests (`unsupported-action`). List them in the coverage matrix as not checked.
- Upstream of the questions are the metrics, measures and segments they use, and the transforms that build the tables they read.
- Choose with the owner which of these get tests (the checklist's question on served entities).

<!-- /requires -->

<!-- requires: dataApps, cardTests, dependencyGraph -->

`mb dependency graph card <id>` lists everything a question reads, transforms included.

<!-- /requires -->

## Worked example, condensed

`orders` + `customers` → _enriched_orders_, a transform (order grain; a LEFT JOIN attaches `customer_name` and `tier`).

The cast has 7 orders: two tiers; Alice and Carol with 2 orders each (multiplicity); two orders never shipped (the zero case for the shipping join); order 106 shipped before it was ordered (a real oddity, its warehouse count cited); and order 107, whose `customer_id` matches no customer (an orphan). There are two `rows` inputs, one per source table.

Derived from the checks reference: grain uniqueness on `order_id`; row and amount conservation from input to output, as scalar subqueries over the target and the seeded input; the `tier` domain ⊆ {standard, premium}; the orphan kept with NULLs, so an expected row pins the NULL pass-through; ship-before-order tolerated, so it goes in the plan's known-quirks list with the warehouse count. One `equals` pins the whole output, every column, computed by hand, with the arithmetic in the plan. The zero-case rows exist to catch an inner join where a LEFT JOIN belongs, which drops unshipped orders from revenue without a trace.

<!-- requires: cardTests -->

## Cards

- A card built on another question or model is tested through it: its inputs are the base's tables, so the plan detects, confirms and fixtures the base's query as part of the card's.
- A question's grain is its breakout. With an aggregation and no breakout, it is one row; with neither, it is the grain of its source after its joins.
- A metric is an aggregation: recompute it from the fixtures (A3 in the checks reference) and, where it is additive, reconcile its sum with the inputs (A2).
- A relative date filter ("last 30 days") on a card built with the query builder depends on the run's time: fix the time with `now`, and place the cast's dates on both sides of the window's edges, rather than leaving the filtered rows out.

<!-- /requires -->

<!-- requires: segmentTests -->

## Segments

- A segment is a filter: its grain is its table's, and the plan is which rows it keeps. Cast step 5's filter rows for each of its conditions.
- Pin the kept rows with one `equals` on the table's key. An `empty` expectation that only selects output rows passes against a segment that keeps nothing.
- A relative date filter ("last 30 days") depends on the run's time: fix the time with `now`, and place the cast's dates on both sides of the window's edges.

<!-- /requires -->

<!-- requires: measureTests -->

## Measures

- A measure is one aggregation with no breakout: its output is one value, and the plan is what that value is over each cast. Recompute it by hand from the fixtures.
- One value hides errors that cancel out, so give each kind of row a small test of its own: a row the aggregation takes; a row it must leave out; a row with NULL in the aggregated column; for a distinct count, a value repeated across rows.
- Give the zero case two tests: an input with no rows, and, for a `count-where` or `sum-where`, rows that all fail its condition. The two give different values; the `data-test` skill gives each.
- A relative date filter ("last 30 days") depends on the run's time: fix the time with `now`, and place the cast's dates on both sides of the window's edges.

<!-- /requires -->

<!-- requires: actionTests -->

## Actions

- An action is a write: the plan is which rows it changes, to what, and which it leaves alone. Read its SQL with `mb data-action get`. Cast a row the parameters match, one they nearly match, and, for a join or subquery, one with no counterpart.
- An action has no output, so it has no `equals`. Pin the table after the write from both sides: an `empty` expectation for rows with the wrong values, and one for the wrong number of rows. The first alone passes against an action that deletes everything.
- Prove that the test can fail without an expected cell: change one value in an `empty` expectation's SQL (the note it expects, say), `run`, and confirm that expectation fails; revert.
- Give each optional parameter a test with a value and a test without one.
- The fixtures enforce no constraint, so uniqueness, foreign keys and generated values are out of scope: list them in the coverage matrix as not checked.

<!-- /requires -->

## Don't

- Don't let a fixture cast be all clean: a cast with no zero case, no orphan and no dirty row proves only the happy path, and the bugs are in the edge cases.
- Don't save a screen of the real tables as a test, or report the two together: a failing test means wrong logic, and rows from a screen mean the data changed.
- Don't show the user a bare check id ("per C3…"): name the check in plain words. The ids are for your cross-references, not for the user.
