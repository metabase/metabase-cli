// How deep an entity's tests go, judged from their bodies alone. Each rule is a floor taken from
// the data-test-plan skill: it stops a token test from counting as coverage, and leaves which
// columns to pin to the plan.

// The smallest cast that proves one filter: a row on each side of it, one on its boundary and one
// with NULL in its column.
export const MIN_CASES = 4;
export const MIN_MEASURE_TESTS = 2;
export const MIN_ACTION_EMPTIES = 2;

// A segment's or measure's `equals` already states everything it keeps or computes; a transform's
// or card's output also holds invariants that survive a change to the cast.
const KINDS_NEEDING_INVARIANT = new Set(["transform", "question", "model", "metric"]);

function largest(numbers) {
  return numbers.reduce((max, n) => Math.max(max, n), 0);
}

// Four copies of one row prove one case.
function distinctRows(rows) {
  return new Set(rows.map((row) => JSON.stringify(row, Object.keys(row).toSorted()))).size;
}

// `mb test create` run twice saves two identical tests, which prove what one does.
function distinctBodies(bodies) {
  const byContent = new Map(
    bodies.map((body) => [JSON.stringify([body.inputs, body.expectations]), body]),
  );
  return [...byContent.values()];
}

// A test's cases: the distinct rows of its largest fixture table or of its largest pinned output,
// whichever is larger. A `sql` or `fixture` input and a `sql` equals count for nothing: their size
// is unknown until a run.
export function casesOf(body) {
  const fixtureRows = body.inputs
    .filter((input) => input.format === "rows")
    .map((input) => distinctRows(input.rows));
  const pinnedRows = body.expectations
    .filter((expectation) => expectation.type === "equals" && expectation.format === "rows")
    .map((expectation) => distinctRows(expectation.rows));
  return largest([...fixtureRows, ...pinnedRows]);
}

// What keeps `entity` (a `mb test coverage` entity) short of the floor, given the bodies of all
// its tests; an empty list when nothing does.
export function depthProblems(entity, savedBodies) {
  const bodies = distinctBodies(savedBodies);
  if (bodies.length === 0) {
    return ["no test"];
  }
  const expectations = bodies.flatMap((body) => body.expectations);
  const equalsCount = expectations.filter((expectation) => expectation.type === "equals").length;
  const emptyCount = expectations.filter((expectation) => expectation.type === "empty").length;
  const problems = [];

  if (entity.kind === "action") {
    if (emptyCount < MIN_ACTION_EMPTIES) {
      problems.push(
        `${emptyCount} empty expectation(s), needs ${MIN_ACTION_EMPTIES}: one for rows left with the wrong values, one for the wrong number of rows`,
      );
    }
  } else if (equalsCount === 0) {
    problems.push(
      "no equals expectation: pin the output with hand-derived rows, since an empty-only test passes on an empty output",
    );
  }
  if (KINDS_NEEDING_INVARIANT.has(entity.kind) && emptyCount === 0) {
    problems.push("no empty expectation: state an invariant the output must hold");
  }
  if (entity.kind === "measure" && bodies.length < MIN_MEASURE_TESTS) {
    problems.push(
      `${bodies.length} test(s), needs ${MIN_MEASURE_TESTS}: one value hides offsetting errors, so give the zero case a test of its own`,
    );
  }
  // An entity that reads no table, such as one that selects constants, has nothing to cast.
  const readsTables = bodies.some((body) => body.inputs.length > 0);
  const cases = bodies.reduce((sum, body) => sum + casesOf(body), 0);
  if (readsTables && cases < MIN_CASES) {
    problems.push(
      `${cases} case(s), needs ${MIN_CASES}: cast a row on each side of a filter, one on its boundary and one with NULL`,
    );
  }
  return problems;
}
