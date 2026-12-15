---
name: data-test-plan
description: Plan the data tests that make sure a transform or, where the server tests them, a question, model, metric, segment, measure or action is right, from its declared design, alone or per chain or data app. The plan holds the fixture cast, expectations, hand-derived expected rows and a coverage matrix. Covers input partitioning (zero-case, multiplicity, dirty rows), grain / conservation / recomputation / conformance checks, and known-quirk conventions. Load when the user wants tests planned or written — "write tests for my transforms", "plan tests for this question", "is my model right", "make sure this transform is right", "verify my transform", "add data quality checks", "write data tests for my data app". The `data-test` skill holds the `mb test` commands and body shapes; this one decides what to test.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [transformTests]
---

# Planning data tests

Turn the entity under test into a fixture cast that proves the logic on small known rows, expectations that state the model's invariants, and a coverage matrix showing what's checked and what's deliberately not. Mechanics — the `inputs`/`expectations` body shape and every `mb test` verb — live in the `data-test` skill (`mb skills get data-test --format text`); load it before authoring, and never restate it here. The two references this skill routes through, `references/checklist.md` and `references/checks.md`, come with `mb skills get data-test-plan --full --format text`, or read them from `mb skills path data-test-plan`.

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

For a chain or a data app, the plan ends in one test suite that runs all of its tests (step 11).

<!-- /requires -->

Every check derives from what the model **declares** — detected from its SQL, confirmed with its owner — never from conformance to a modeling doctrine. One plan serves two moments: while the model is **built**, checks pin each design decision; once **deployed**, the same tests catch a change that breaks one.

## Operating rules

- **Detect, then derive.** Classify what the entity is and which conventions it uses (the checklist); derive checks only from that. Star, one-big-table, partial denormalization — all fine; never flag a style.
- **Judgment calls go through the checklist.** The session's autonomy setting governs which answers you supply yourself and which you bring to the user — it never makes the checklist a formality. Every answer you supply yourself is recorded in the plan as a stated assumption, paired with the named expectation that enforces it — reversing the decision then breaks a test, not a paragraph. And regardless of setting, when genuinely unsure, ask — a wrong-but-confident grain poisons every downstream check.
- **Expected rows are derived by hand** from the fixture story and business meaning — never captured from the entity's output, which asserts only that the entity equals itself.
- **Batteries stay off until declared structure switches them on.** No snapshot-density checks without a snapshot, no version-history checks without effective/end/current columns. An empty section beats a speculative one.
- **The plan is a file kept with the project**, not in `./.scratch`: the stated assumptions, the cast's story table, the hand arithmetic, the coverage matrix, the known quirks and any deferred fix live there and nowhere else. Each saved test's `description` states its story in a sentence and names the plan file, so a reader of a failure finds the arithmetic.

## The procedure

1. **Profile the real inputs**: per table, row count; per column, min/max/distinct-count/null incidence; orphan counts across declared links (`mb field summary`, `mb query`). Profiling feeds domains, bounds, null partitions, and key candidates — and every fixture edge cites the real-data condition that warrants it, with its count ("the warehouse has 67 ship-before-order rows"). A count of zero does not remove an edge the query handles (an orphan for a join, a NULL for a filter): cast it anyway, and write "none today" as its count.
2. **Detect.** Read the entity's query (`mb <noun> get <id> --full --json`, with the noun of the entity's own command) for: grain candidates (`GROUP BY` or breakout keys, the joins' driving table), join types (orphan handling), correlated aggregates (stored aggregates), `<entity>_<attr>` naming (copies), effective/end/current columns (version history), `now()`/`current_date` (volatile columns). An entity whose grain you cannot state in one phrase is itself a finding — raise it before writing any test.
3. **Confirm.** Walk [references/checklist.md](references/checklist.md). Three stages: classify the model, per-table declarations, per-column declarations. Each question carries its detection hint; answer autonomously where the hint resolves, ask where it doesn't. In build-along mode these are design questions — treat an undecided answer as a decision to make together, not a blocker.
4. **Derive.** Route every output column through [references/checks.md](references/checks.md) — declared property → expectation shape, fixture implication, expected-row convention. Read it in full once per plan; it is the plan's content.
5. **Design the fixture cast**: one small cast per entity (≈5–10 rows per table), human-named rows ("Alice Premium"), every row a named edge — zero-case entities for every outer join and aggregation, ≥2-member groups for every grouping and join, one dirty row per screenable defect, boundary dates. Document it as a table (row → attributes → purpose) in the plan.

   Whatever the entity, the cast also holds:
   - For each filter condition (a `WHERE` clause, a card filter, a segment condition): a row on each side of it, one on its boundary, and one with NULL in its column, each meeting all the other conditions. Cast the NULL row even when the column is NOT NULL today.
   - In one group of two or more rows, two rows with the same value in each aggregated column, so a stray `DISTINCT` or dedupe shows.
   - Two grain entities that share every grouped column outside the grain key (two customers with one name), each reaching the output, so grouping on a column that is not the key shows as one merged row.
   - For each join, inner or outer: a row whose join key matches nothing on the other side (an order for customer 99), meeting every filter condition. Pin its fate (dropped, or kept with NULLs) in the `equals`, or, for an action, in an `empty` expectation on the table it modifies, and exclude it from any conservation tie. Cast it even when the warehouse has none today.

   Express the cast as literal rows rather than as a query, so the story stays legible in the test itself; a query is worth it only when the rows are mechanical to generate. A cast is written against one warehouse and does not carry to another.

   <!-- requires: dataTestFixtures -->

   For a chain of transforms or a data app, design one shared cast instead, and save each of its tables as a test fixture that every test of the chain or app names as that table's input (`format: "fixture"`; the `data-test` skill). The tests then tell one story, and their expected rows stay mutually derivable. Give each fixture every column that any test naming it reads. A test that needs rows the story should not carry, such as a measure's one-row test, keeps its own `rows` input.

   A changed fixture changes the input of every test that names it, and the server checks none of them against the new rows. List in the plan which tests name each fixture, rederive their expected rows after a change, and run them all.

   <!-- /requires -->

6. **Hand-derive the expected rows**, arithmetic recorded in the plan (premium: 3 orders / 350.50 / 3.0). Every fixture row's fate appears in some expected cell. Pin NULL-vs-0-vs-empty for every zero-case row — that cell is the null policy's only enforcement.
7. **Author the test.** Unless the type's notes below say otherwise, one test per entity, per coherent story: an `equals` pinning the output, declaring every output column, since `equals` compares only the columns it declares, and `empty` expectations stating the invariants that survive a change to the cast.

   Give each expectation a name that states the invariant, because the name is what a failure leads with ("revenue never negative", not "check 3"), and open each `empty` expectation's SQL with a `--` contract comment: the invariant, and the failure modes it catches ("catches both dropped orders and join fan-out").

   Where one invariant applies to several entities, duplicate the SQL. An expectation belongs to one test, so give each copy its own name and comment rather than one that only makes sense next to its twin.

8. **Screen the real tables** while you write the tests, when you can query them (`mb query`, native SQL). Run each `empty` expectation's SQL with the real tables in place of the run's temp tables: a transform's target table for its output (a card's output is a card reference, in the `native-sql` skill), the real input tables for the fixtures. These are one-off checks during authoring: nothing saves or schedules them, and the saved tests read only fixtures.
   - A structural invariant (grain, conservation ties, closed domains) must return no rows. A row it returns is a live bug (below), or an oddity nobody declared: confirm it with the owner, then cast it.
   - A tolerated oddity returns rows by design: count them, and record the count with its date in the known-quirks list. A later screen that finds a different count, higher or lower, is a finding to explain before you record the new one.
   - Where the source publishes an authoritative total (an official figure), tie the entity's headline figure to it. No bug in the chain can satisfy that tie by accident, and it tests the reading of the grain as well as the logic.
   - Where a copied attribute's owning table is rebuilt on its own, join the copy to that table and compare: the drift form of the denormalized-copy check, which a test cannot run.
9. **Emit the coverage matrix** in the plan: rows = output columns with the table's grain; columns = check classes (grain, conservation, recomputation, conformance, domains, referential integrity, temporal, screens); cells name the covering expectation or expected-row cell, or state `gap: <reason>`. For a chain or a data app, give each entity it serves that gets no test a row of its own with its reason. Scan shared-attribute columns across entities for cross-table agreement obligations. Empty cells are honest; silent gaps are not.
10. **Prove the tests have teeth.** Once per test, unless the type's notes below say otherwise: corrupt one expected cell, `run`, confirm `cell-mismatches` names exactly that column; revert. Then perturb one input cell and confirm exactly the declared output cells move. An `empty` expectation that only selects output rows passes against an empty output, so a green test can still be vacuous.

<!-- requires: testSuites -->

11. **Assemble the suite.** For a chain of transforms or a data app, put every test of it in one test suite (`mb test-suite`; the `data-test` skill), in the order the data flows. Give the suite a `description` that names the chain or app and the plan file.

<!-- /requires -->

## Severity: error, or the tolerated oddity

Every expectation is pass or fail, and one failure fails the run. **error** = forbidden, and it becomes an `empty` expectation. There is no warn severity, so **never author an expectation you expect to fire**: a permanently red test trains everyone to ignore the result, and a red run gates everyone else's work.

A tolerated-but-surfaced oddity — one the owner lives with, like orphan rows or ship-before-order dates — gets encoded the two ways that hold: **pin it in the `equals` rows** (an orphan passing through with NULLs is a cell in the expected output, so reversing the tolerance breaks the test), and **record it in the plan's known-quirks list** with its real-data count, so the tolerance stays a conscious choice.

Under budget pressure cut business-rule checks first, then cross-table structure checks; never single-column screens (domains, ranges, nulls) — cheapest, and the last line.

## When a check exposes a live bug

Non-negotiable: **never soften the test to green** — expected values state correct behavior; matching them to buggy output documents the bug as intended — and **surface the finding with its blast radius at both scales**, fixture ("1530.24 of 1600.74 fixture dollars survive") and warehouse ("908 of 2,050 orders dropped"). What happens next follows the session's terms, not a fixed protocol: propose and apply the fix now (when the user wants it or the autonomy setting covers it), or — when the fix must wait — hold the correct expectation and record the red in the plan with the minimal fix body. A stored test has no red-by-design state, so a deferred fix must be visible in the plan or the test reads as broken. Either way, once green the test stays as the regression guard.

<!-- requires: testSuites -->

Keep a test held red out of its suite until the fix lands, and say so in the plan: one red member turns the whole suite's run red.

<!-- /requires -->

## When the doctrine doesn't apply

The vocabulary follows Kimball's dimensional modeling (grain, additivity, conformed attributes, slowly changing dimensions) — precise, widely understood terms. Kimball's measure, a numeric column such as an amount, is a **measure column** here; a measure alone is a Metabase measure. Real models are Kimball-inspired at most; no check may score adherence:

- Full calendar date dimensions are rare. Never demand one; test date _semantics_ — ranges, orderings, volatile derivations.
- Surrogate keys are doctrine, natural-key joins are practice. Test whichever key the model declares; never flag natural-key joins.
- "No NULL FKs / no NULL attributes" is doctrine routinely dropped. Null policy is three independent declarations — measure columns, attributes, FKs — each detected and confirmed, never presumed.
- One-big-table is legitimate: it still has a grain, its copies still need agreement checks, its functional dependencies still hold.
- An `ORDER BY` in the entity's query has no testable effect — the output carries no row order and the `equals` comparison is a multiset. Flag it as probable dead weight (clustering hints aside); never write an ordering expectation.

<!-- requires: dataApps, dataAppDependencyGraph, dataTestRuns -->

## A whole data app

To write data tests for a data app, start from `mb test coverage --id data-app:<id> --profile <n> --json`, with the app's `id` from `mb data-app get <slug> --profile <n> --json`: one row in `data` for every card, transform, segment, measure and query action the app depends on, directly or through other entities, each with its tests and their newest run, and the counts in `summary`. `--id` takes any other entity the dependency graph takes too, such as `card:12`, to cover what it reads. The app's own Vitest and Playwright tests are the `data-app-testing` skill's. Plan each `uncovered` entity in turn, upstream first, since a downstream test's inputs come from the upstream test's expected rows (below). The report is in kind-then-name order, not dependency order: take the order from the `edges` of `mb dependency graph data-app <scope.id> --profile <n> --json`, each of which runs from an entity to one it reads. Fix each `failing` entity before you add to it.

- Pass an entity's `ref` to `mb test create --id`, a test's `ref` to `mb test run --id`, and its `last_run_id` to `mb test get-run`.
- A test's `status` is its newest run's, or `never-run`. An entity is `uncovered` (no test), `failing` (a test's newest run failed, errored or timed out), `unrun` (otherwise, a test never ran or its newest run has not finished) or `passing`. `summary` counts every row whatever the window: `--limit 1 --fields ref` prints it with little else. While `has_more` is true, more rows remain: pass `--offset <next_offset>`, or, where `next_offset` is `null`, raise `--max-bytes`, since one row is larger than the cap.
- `mb test coverage` runs no test: after you run the tests, run `mb test coverage` again to see their new status.
- `mb test coverage` reports a Python transform as `uncovered`, like any other transform, though it can't be tested. `mb transform get <id>` shows a transform's `source_type`: record a `python` one as a gap instead of planning tests for it.

<!-- /requires -->

## One entity at a time

Each test covers one entity. When the entity under test reads a transform's output, that target table is an input like any other: declare it and fake it. Derive those rows from that transform's own expected output, so the two tests tell one story, and note the coupling in both plans — changing the base's expected rows means changing this test's input.

<!-- requires: dataTestFixtures -->

With a shared cast, save those expected rows as the fixture of the target table, for every test that reads it. The base's `equals` repeats the rows, since an expectation cannot name a fixture: change both together.

<!-- /requires -->

No test runs a chain end to end: each test of a chain reads, in place of its upstream table, the rows that the test upstream of it pins.

<!-- requires: dataApps, cardTests -->

## A data app

A data app's numbers come from the entities it reads; test those one at a time, as above. The app's own unit and end-to-end tests (the `data-app-testing` skill) check that its pieces fit, not that its numbers are right.

- Its questions are the `defineQuery` exports of `src/metabase.queries.ts`. Each is a card built with the query builder, found by its `entityId` (`mb eid --model card`), so a relative date filter in it takes `now`.
- A question's test covers the question as saved. The runtime clauses the app's hooks add are not part of it.
- Its writes are the `defineAction` exports of `src/metabase.actions.ts`: table actions, not query actions, so the server refuses their tests (`unsupported-action`). List them in the coverage matrix as not checked.
- Upstream of the questions are the metrics, measures and segments they use, and the transforms that build the tables they read.
- Choose with the owner which of these get tests (the checklist's question on served entities).

<!-- /requires -->

<!-- requires: dataApps, cardTests, dependencyGraph -->

`mb dependency graph card <id>` lists everything a question reads, transforms included.

<!-- /requires -->

## Worked example, condensed

`orders` + `customers` → _enriched_orders_, a transform (order grain; LEFT JOIN attaches `customer_name`, `tier`).

Cast, 7 orders: two tiers; Alice and Carol with 2 orders each (multiplicity); two never shipped (zero-case for the shipping join); order 106 shipped before ordered (real oddity, count cited); order 107's customer_id matches no customer (orphan). Two `rows` inputs, one per source table.

Derived, per catalog: grain uniqueness on `order_id`; row and amount conservation from input to output, as scalar subqueries over the target and the seeded input; `tier` domain ⊆ {standard, premium}; orphan = keep-with-NULLs → an expected row pinning the NULL pass-through; ship-before-order tolerated → the plan's known-quirks list with the warehouse count. The whole output, every column, pinned in one `equals`, hand-computed, arithmetic in the plan. The inner-vs-LEFT-join bug this cast catches — unshipped orders silently dropped from revenue — is what the zero-case rows exist for.

<!-- requires: cardTests -->

## Cards

- A card built on another question or model is tested through it: its inputs are the base's tables, so the plan detects, confirms and fixtures the base's query as part of the card's.
- A question's grain is its breakout. With an aggregation and no breakout it is one row; with neither, it is the grain of its source after its joins.
- A metric is an aggregation: recompute it from the fixtures (A3) and reconcile its sum with the inputs where it is additive (A2).
- A relative date filter ("last 30 days") on a card built with the query builder depends on the run's time: fix it with `now` and place the cast's dates on both sides of the window's edges, rather than leaving the filtered rows out.

<!-- /requires -->

<!-- requires: segmentTests -->

## Segments

- A segment is a filter: its grain is its table's, and the plan is which rows it keeps: cast step 5's rows for each of its conditions.
- Pin the kept rows with one `equals` on the table's key. An `empty` expectation that only selects output rows passes against a segment that keeps nothing.
- A relative date filter ("last 30 days") depends on the run's time: fix it with `now` and place the cast's dates on both sides of the window's edges.

<!-- /requires -->

<!-- requires: measureTests -->

## Measures

- A measure is one aggregation with no breakout: its output is one value, and the plan is what that value is over each cast. Recompute it by hand from the fixtures.
- One value hides offsetting errors, so give each kind of row a small test of its own: a row the aggregation takes; a row it must leave out; a row with NULL in the aggregated column; for a distinct count, a value repeated across rows.
- Give the zero case two tests: an input with no row, and, for a `count-where` or `sum-where`, rows that all fail its condition. The two answer different values; the `data-test` skill gives each.
- A relative date filter ("last 30 days") depends on the run's time: fix it with `now` and place the cast's dates on both sides of the window's edges.

<!-- /requires -->

<!-- requires: actionTests -->

## Actions

- An action is a write: the plan is which rows it changes, to what, and which it leaves alone. Read its SQL with `mb data-action get`. Cast a row the parameters match, one they nearly match, and, for a join or subquery, one with no counterpart.
- An action has no output, so no `equals`. Pin the table after the write from both sides: an `empty` expectation for rows with the wrong values, and one for the wrong number of rows. The first alone passes against an action that deletes everything.
- Prove the teeth without an expected cell: change one value in an `empty` expectation's SQL (the note it expects, say), `run`, confirm that expectation fails; revert.
- Give each optional parameter a test with a value and a test without.
- The fixtures enforce no constraint, so uniqueness, foreign keys and generated values are out of scope: list them in the coverage matrix as not checked.

<!-- /requires -->

## Don't

- Don't author expectations before loading the `data-test` skill — the body shape, the closed create/update contract, and the verb flags live there.
- Don't capture expected rows from the entity's own output — hand-derive them or they assert nothing.
- Don't emit checks for structure the model doesn't declare (snapshot density, version history, bridge weights) — an inapplicable battery buries real findings.
- Don't let a fixture cast go all-clean — no zero-case, no orphan, no dirty row proves the happy path and nothing else; the bugs live in the edges.
- Don't write an expectation you expect to fail.
- Don't save a screen of the real tables as a test, or report the two together: a red test means wrong logic, and rows from a screen mean the data moved.
- Don't surface bare check-ids ("per C3…") to the user — name the check in plain words; the ids are for your cross-referencing, not their reading.
