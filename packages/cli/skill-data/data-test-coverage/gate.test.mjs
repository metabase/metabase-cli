import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const GATE = fileURLToPath(new URL("./gate.mjs", import.meta.url));
const STUB_SOURCE = fileURLToPath(new URL("./gate.test-stub-mb.mjs", import.meta.url));
const EXECUTABLE = 0o755;

const COLUMNS = [
  { name: "id", cast_type: "Int32" },
  { name: "total", cast_type: "Float64" },
];
const CAST = {
  table: { schema: "raw", name: "orders" },
  format: "rows",
  columns: COLUMNS,
  rows: [
    { id: 1, total: 10 },
    { id: 2, total: -1 },
    { id: 3, total: 0 },
    { id: 4, total: null },
  ],
};
const KEPT = {
  type: "equals",
  name: "kept",
  format: "rows",
  columns: COLUMNS,
  rows: [
    { id: 1, total: 10 },
    { id: 3, total: 0 },
  ],
};
const NO_NEGATIVE = {
  type: "empty",
  name: "no negative totals",
  sql: "SELECT id FROM mart.orders WHERE total < 0",
};

function savedTest(ref, id, entityKey, entityId, inputs, expectations) {
  return {
    ref,
    id,
    entity_id: `e${id}`,
    creator_id: 1,
    name: `test ${id}`,
    description: null,
    now: null,
    inputs,
    expectations,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    [entityKey]: entityId,
    last_run: null,
    status: "passed",
    last_run_id: 100 + id,
    last_run_at: "2026-12-01T00:00:00Z",
  };
}

function entity(ref, type, kind, id, name, tests) {
  return { ref, type, kind, id, name, status: "passing", test_count: tests.length, tests };
}

const ORDERS_TEST = savedTest(
  "transform-test:1",
  1,
  "transform_id",
  7,
  [CAST],
  [KEPT, NO_NEGATIVE],
);
const ORDERS = entity("transform:7", "transform", "transform", 7, "orders", [ORDERS_TEST]);
const FINDINGS = entity("card:11", "card", "question", 11, "findings", [
  savedTest(
    "card-test:2",
    2,
    "card_id",
    11,
    [CAST],
    [
      KEPT,
      {
        type: "empty",
        name: "no negative totals",
        sql: "SELECT * FROM {{output}} o WHERE o.total < 0",
      },
    ],
  ),
]);
const LIVE_ORDER_TEST = savedTest("segment-test:505", 505, "segment_id", 30, [CAST], [KEPT]);

function liveOrder(name) {
  return entity("segment:30", "segment", "segment", 30, name, [LIVE_ORDER_TEST]);
}

function envelope(data, extras = {}) {
  return {
    returned: data.length,
    offset: 0,
    total: data.length,
    has_more: false,
    next_offset: null,
    ...extras,
    data,
  };
}

function coverage(data, overrides = {}) {
  const count = data.length;
  return {
    stdout: {
      ...envelope(data, {
        scope: { type: "data-app", id: 1, slug: "shop", name: "Shop" },
        summary: {
          entities: {
            total: count,
            covered: count,
            uncovered: 0,
            passing: count,
            failing: 0,
            unrun: 0,
          },
          tests: {
            total: count,
            passed: count,
            failed: 0,
            error: 0,
            timeout: 0,
            started: 0,
            "never-run": 0,
          },
          by_kind: {},
        },
      }),
      ...overrides,
    },
  };
}

const TRANSFORMS = {
  stdout: envelope([
    {
      id: 7,
      entity_id: "t7",
      target: { type: "table", database: 1, schema: "mart", name: "orders" },
    },
  ]),
};

function runResult(status, expectations) {
  return { status, expectations, tables: {} };
}

const PASSED_RESULT = runResult("passed", [
  {
    name: "kept",
    type: "equals",
    status: "passed",
    columns: [],
    "row-counts": { actual: 2, expected: 2 },
    "extra-rows": [],
    "missing-rows": [],
    "cell-mismatches": [],
    truncated: 0,
  },
  { name: "no negative totals", type: "empty", status: "passed" },
]);
const PASSED = { stdout: PASSED_RESULT };

function errorEnvelope(category, code, message, exitCode = 1) {
  return { ok: false, error: { category, code, message, remedies: [], exitCode } };
}

const REFUSAL = errorEnvelope(
  "http",
  "http.client-error",
  "The segment this test reads is archived.",
);
const VERSION_NOTICE =
  "Metabase v1.67.0 is newer than this CLI supports (up to v66); commands run as if it were v67. Run `mb upgrade` for a newer CLI.\n";
const LEGACY_KEY_WARNING = "warning: METABASE_API_KEY is deprecated; set MB_API_KEY instead\n";

const APP = { stdout: { id: 1, slug: "shop", name: "Shop" } };

const BASE = {
  "data-app get": APP,
  "test coverage": coverage([ORDERS]),
  "transform list": TRANSFORMS,
  "run:transform-test:1": PASSED,
};

function segmentScenario(run, name = "live_order") {
  return {
    "data-app get": APP,
    "test coverage": coverage([liveOrder(name)]),
    "run:segment-test:505": run,
  };
}

function runGate(scenario, args = ["shop"], { mb = null } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "gate-test-"));
  const stub = join(dir, "mb");
  copyFileSync(STUB_SOURCE, stub);
  chmodSync(stub, EXECUTABLE);
  const scenarioFile = join(dir, "scenario.json");
  const log = join(dir, "calls.log");
  writeFileSync(scenarioFile, JSON.stringify(scenario));
  writeFileSync(log, "");
  const result = spawnSync("node", [GATE, ...args, "--mb", mb ?? stub], {
    encoding: "utf8",
    env: { ...process.env, STUB_SCENARIO: scenarioFile, STUB_LOG: log },
  });
  const calls = readFileSync(log, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, calls };
}

const APP_CALL = ["data-app", "get", "shop", "--json"];
const COVERAGE_CALL = [
  "test",
  "coverage",
  "--id",
  "data-app:1",
  "--full",
  "--json",
  "--max-bytes",
  "0",
];
const TRANSFORM_CALL = [
  "transform",
  "list",
  "--json",
  "--fields",
  "id,entity_id,target",
  "--max-bytes",
  "0",
];
const RUN_CALL = ["test", "run", "--id", "transform-test:1", "--json", "--max-bytes", "0"];
const SEGMENT_RUN_CALL = ["test", "run", "--id", "segment-test:505", "--json", "--max-bytes", "0"];
const KIND_LIST = "transform, model, metric, question, segment, measure, action";
const REFUSED_SEGMENT_STDOUT =
  "FAIL segment:30 live_order (segment): segment-test:505 did not run: The segment this test reads is archived.\nFAIL shop: 0 of 1 entities short of the depth floor, 0 lint errors, 1 of 1 tests not passing, 0 lint warnings\n";

describe("gate exit 0", () => {
  it("passes an app whose every entity is deep enough, lint-clean and green", () => {
    expect(runGate(BASE)).toEqual({
      status: 0,
      stdout:
        "ok   transform:7 orders (transform)\nPASS shop: 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 0 lint warnings\n",
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it("passes an app whose only lint findings are warnings, printing each as a warn line", () => {
    const passThrough = savedTest(
      "transform-test:1",
      1,
      "transform_id",
      7,
      [CAST],
      [{ ...KEPT, rows: CAST.rows }, NO_NEGATIVE],
    );
    const result = runGate({
      ...BASE,
      "test coverage": coverage([{ ...ORDERS, tests: [passThrough] }]),
    });
    expect(result).toEqual({
      status: 0,
      stdout:
        'ok   transform:7 orders (transform)\nwarn transform:7 orders (transform): transform-test:1 equals "kept" repeats an input\'s rows, so it proves only that they pass through\nPASS shop: 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 1 lint warnings\n',
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });
});

describe("gate exit 1", () => {
  it.each([
    [
      "failed",
      {
        name: "kept",
        type: "equals",
        status: "failed",
        columns: [],
        "row-counts": { actual: 1, expected: 2 },
        "extra-rows": [],
        "missing-rows": [{ id: 3, total: 0 }],
        "cell-mismatches": [],
        truncated: 0,
      },
    ],
    [
      "error",
      {
        name: "kept",
        type: "equals",
        status: "error",
        error: { type: "sql", message: "no such column" },
      },
    ],
  ])("fails a test whose run is %s, naming the expectation", (runStatus, kept) => {
    const run = {
      stdout: runResult(runStatus, [
        kept,
        { name: "no negative totals", type: "empty", status: "passed" },
      ]),
      stderr: errorEnvelope("failed", "result.failed", `transform-test:1 ${runStatus}`),
      exit: 1,
    };
    expect(runGate({ ...BASE, "run:transform-test:1": run })).toEqual({
      status: 1,
      stdout: `FAIL transform:7 orders (transform): transform-test:1 ${runStatus}: "kept" ${kept.status}\nFAIL shop: 0 of 1 entities short of the depth floor, 0 lint errors, 1 of 1 tests not passing, 0 lint warnings\n`,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it("fails a shallow entity even when its test passes", () => {
    const token = savedTest(
      "transform-test:1",
      1,
      "transform_id",
      7,
      [{ ...CAST, rows: [{ id: 1, total: 10 }] }],
      [KEPT],
    );
    const result = runGate({ ...BASE, "test coverage": coverage([{ ...ORDERS, tests: [token] }]) });
    expect(result).toEqual({
      status: 1,
      stdout:
        "FAIL transform:7 orders (transform): no empty expectation: state an invariant the output must hold; 2 case(s), needs 4: cast a row on each side of a filter, one on its boundary and one with NULL\nFAIL shop: 1 of 1 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 0 lint warnings\n",
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it("fails a lint error even when the entity is deep enough and green", () => {
    const blind = savedTest(
      "transform-test:1",
      1,
      "transform_id",
      7,
      [CAST],
      [KEPT, { type: "empty", name: "blind", sql: "SELECT id FROM raw.payments WHERE id < 0" }],
    );
    const result = runGate({ ...BASE, "test coverage": coverage([{ ...ORDERS, tests: [blind] }]) });
    expect(result).toEqual({
      status: 1,
      stdout:
        'FAIL transform:7 orders (transform): transform-test:1 empty "blind" never reads the output, so it passes whatever the entity does\nFAIL shop: 0 of 1 entities short of the depth floor, 1 lint errors, 0 of 1 tests not passing, 0 lint warnings\n',
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it("keeps a server refusal of a run as a verdict on the test", () => {
    expect(runGate(segmentScenario({ stderr: REFUSAL, exit: 1 }))).toEqual({
      status: 1,
      stdout: REFUSED_SEGMENT_STDOUT,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, SEGMENT_RUN_CALL],
    });
  });

  it.each([
    ["a newer server's version notice", VERSION_NOTICE],
    ["a deprecated variable's warning", LEGACY_KEY_WARNING],
  ])("keeps a server refusal a verdict when mb prints %s before the envelope", (_line, warning) => {
    const refused = { stderr: `${warning}${JSON.stringify(REFUSAL)}\n`, exit: 1 };
    expect(runGate(segmentScenario(refused))).toEqual({
      status: 1,
      stdout: REFUSED_SEGMENT_STDOUT,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, SEGMENT_RUN_CALL],
    });
  });
});

describe("gate exit 2", () => {
  it.each([
    "network",
    "timeout",
    "abort",
    "config",
    "capability",
    "response-shape",
    "internal",
    "unknown",
  ])("reaches no verdict when a run fails with category %s", (category) => {
    const failed = { stderr: errorEnvelope(category, category, "boom"), exit: 1 };
    expect(runGate({ ...BASE, "run:transform-test:1": failed })).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: mb test run --id transform-test:1 --json --max-bytes 0 failed: boom\n",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it.each([
    ["a 503", errorEnvelope("http", "http.server-error", "Metabase returned 503.")],
    ["a 429", errorEnvelope("http", "http.rate-limited", "Too many requests")],
    [
      "a 401",
      errorEnvelope(
        "http",
        "auth.rejected",
        "Invalid or unauthorized API key (host: 127.0.0.1:18213).",
      ),
    ],
  ])("reaches no verdict when Metabase answers a run with %s", (_status, error) => {
    const result = runGate(segmentScenario({ stderr: error, exit: 1 }));
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 2,
      stderr: `gate: mb test run --id segment-test:505 --json --max-bytes 0 failed: ${error.error.message}\n`,
    });
  });

  it("reaches no verdict when a run fails with no JSON error", () => {
    const result = runGate({
      ...BASE,
      "run:transform-test:1": { stderr: "segfault\n", exit: 139 },
    });
    expect(result).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: mb test run --id transform-test:1 --json --max-bytes 0 failed: segfault\n",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it.each([
    ["exits 3", { stdout: PASSED_RESULT, stderr: "crash after rendering\n", exit: 3 }],
    ["dies by SIGKILL", { stdout: PASSED_RESULT, signal: "SIGKILL" }],
  ])("reaches no verdict when a run prints a passed result and then %s", (_how, run) => {
    expect(runGate({ ...BASE, "run:transform-test:1": run }).status).toBe(2);
  });

  it("refuses a partial coverage list and runs no test", () => {
    const result = runGate({
      ...BASE,
      "test coverage": coverage([ORDERS], { has_more: true, next_offset: 1 }),
    });
    expect(result).toEqual({
      status: 2,
      stdout: "",
      stderr:
        "gate: mb test coverage --id data-app:1 --full --json --max-bytes 0 returned a partial list\n",
      calls: [APP_CALL, COVERAGE_CALL],
    });
  });

  it.each([
    [
      "a test without its body",
      { ...ORDERS, tests: [{ ...ORDERS_TEST, inputs: undefined, expectations: undefined }] },
    ],
    ["an entity without its tests", { ...ORDERS, tests: undefined }],
  ])("refuses coverage that lists %s and runs no test", (_shape, broken) => {
    expect(runGate({ ...BASE, "test coverage": coverage([broken]) })).toEqual({
      status: 2,
      stdout: "",
      stderr:
        "gate: mb test coverage --id data-app:1 --full --json --max-bytes 0 printed an entity or test without its body\n",
      calls: [APP_CALL, COVERAGE_CALL],
    });
  });

  it("refuses a partial transform list and runs no test", () => {
    const partial = { stdout: { ...TRANSFORMS.stdout, has_more: true, next_offset: 1 } };
    expect(runGate({ ...BASE, "transform list": partial })).toEqual({
      status: 2,
      stdout: "",
      stderr:
        "gate: mb transform list --json --fields id,entity_id,target --max-bytes 0 returned a partial list\n",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL],
    });
  });

  it("refuses a transform that coverage lists and transform list does not", () => {
    expect(runGate({ ...BASE, "transform list": { stdout: envelope([]) } })).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: transform:7 is in mb test coverage but not in mb transform list\n",
      calls: [APP_CALL, COVERAGE_CALL, TRANSFORM_CALL],
    });
  });

  it("reaches no verdict when the slug names no data app", () => {
    const missing = {
      stderr: errorEnvelope("http", "http.not-found", "Not found: GET /api/ee/apps/shop."),
      exit: 1,
    };
    expect(runGate({ ...BASE, "data-app get": missing })).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: mb data-app get shop --json failed: Not found: GET /api/ee/apps/shop.\n",
      calls: [APP_CALL],
    });
  });

  it("reaches no verdict when mb data-app get prints no id", () => {
    expect(runGate({ ...BASE, "data-app get": { stdout: { slug: "shop" } } })).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: mb data-app get shop printed no app id\n",
      calls: [APP_CALL],
    });
  });

  it("refuses coverage that lists no entity", () => {
    expect(runGate({ ...BASE, "test coverage": coverage([]) })).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: mb test coverage lists no entity behind shop: nothing to gate\n",
      calls: [APP_CALL, COVERAGE_CALL],
    });
  });

  it("reaches no verdict when coverage fails, even with a server refusal", () => {
    const failed = { stderr: errorEnvelope("http", "http.not-found", "No data app shop"), exit: 1 };
    expect(runGate({ ...BASE, "test coverage": failed })).toEqual({
      status: 2,
      stdout: "",
      stderr:
        "gate: mb test coverage --id data-app:1 --full --json --max-bytes 0 failed: No data app shop\n",
      calls: [APP_CALL, COVERAGE_CALL],
    });
  });

  it("reaches no verdict when coverage prints no JSON", () => {
    const result = runGate({ ...BASE, "test coverage": { stdout: "not json" } });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain(
      "gate: mb test coverage --id data-app:1 --full --json --max-bytes 0 printed no valid JSON: ",
    );
  });

  it("refuses to start without a slug", () => {
    expect(runGate(BASE, [])).toEqual({
      status: 2,
      stdout: "",
      stderr: `gate: usage: node gate.mjs <app-slug> [--kind <kind>[,<kind>...]] [--folder <dir>]... [--file <path>]... [--all] [--mb <path>] [mb flags, such as --profile <name>]\nkinds: ${KIND_LIST}\n--folder: run the transform tests in the entity files there that the uncommitted changes affect, in one request; a saved test of another type runs by id\n--file: send this entity file too, such as a collection's own file beside its folder\n--all: with --folder or --file, run every test there, and by id each saved test the folder lacks, as before a commit\nexit: 0 every entity deep enough, no lint error and every test that ran green; 1 not; 2 could not check\n`,
      calls: [],
    });
  });

  it("names an mb it could not start", () => {
    expect(runGate(BASE, ["shop"], { mb: "/nonexistent/mb" })).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: could not start /nonexistent/mb: spawnSync /nonexistent/mb ENOENT\n",
      calls: [],
    });
  });

  it("refuses an unknown --kind and calls no mb", () => {
    expect(runGate(BASE, ["shop", "--kind", "dashboard"])).toEqual({
      status: 2,
      stdout: "",
      stderr: `gate: --kind takes one or more of: ${KIND_LIST}\n`,
      calls: [],
    });
  });

  it("refuses a --kind that matches no entity of the app", () => {
    expect(runGate(BASE, ["shop", "--kind=segment"])).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: mb test coverage lists no segment behind shop: nothing to gate\n",
      calls: [APP_CALL, COVERAGE_CALL],
    });
  });
});

describe("gate flags", () => {
  it("gates only the kinds --kind names, and reads no transform list without a transform", () => {
    const scenario = {
      "data-app get": APP,
      "test coverage": coverage([ORDERS, FINDINGS]),
      "run:card-test:2": PASSED,
    };
    expect(runGate(scenario, ["shop", "--kind", "question"])).toEqual({
      status: 0,
      stdout:
        "ok   card:11 findings (question)\nPASS shop (question): 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 0 lint warnings\n",
      stderr: "",
      calls: [
        APP_CALL,
        COVERAGE_CALL,
        ["test", "run", "--id", "card-test:2", "--json", "--max-bytes", "0"],
      ],
    });
  });

  it("gates every kind that a repeated --kind names", () => {
    const uncovered = entity("transform:7", "transform", "transform", 7, "orders", []);
    const scenario = {
      ...BASE,
      "test coverage": coverage([uncovered, FINDINGS]),
      "run:card-test:2": PASSED,
    };
    const result = runGate(scenario, ["shop", "--kind", "transform", "--kind", "question"]);
    expect([1, 2]).toContain(result.status);
  });

  it("passes every flag it does not take to every mb call, after the gate's own", () => {
    const result = runGate(BASE, ["shop", "--profile", "staging", "--kind", "transform"]);
    expect({ status: result.status, calls: result.calls }).toEqual({
      status: 0,
      calls: [
        [...APP_CALL, "--profile", "staging"],
        [...COVERAGE_CALL, "--profile", "staging"],
        [...TRANSFORM_CALL, "--profile", "staging"],
        [...RUN_CALL, "--profile", "staging"],
      ],
    });
  });

  it("passes --timeout to mb test run, which alone takes it", () => {
    const result = runGate(BASE, ["shop", "--timeout", "120000"]);
    expect({
      status: result.status,
      runCalls: result.calls.filter((call) => call[1] === "run"),
    }).toEqual({
      status: 0,
      runCalls: [[...RUN_CALL, "--timeout", "120000"]],
    });
  });
});

describe("gate output", () => {
  const verdict =
    "FAIL shop: 0 of 1 entities short of the depth floor, 0 lint errors, 1 of 1 tests not passing, 0 lint warnings\n";

  it.each([
    [
      "a newline and a forged PASS line",
      "live_order\nPASS shop: 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 0 lint warnings",
      "live_order\\u000aPASS shop: 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 0 lint warnings",
    ],
    [
      "an erase-line sequence and a carriage return",
      "live_order\u001b[2K\rok   zz",
      "live_order\\u001b[2K\\u000dok   zz",
    ],
    [
      "GitHub Actions runner commands",
      "live ##[error]forged\n::error title=gate::forged",
      "live ##\\u005berror]forged\\u000a::error title=gate::forged",
    ],
  ])("escapes %s in an entity's name as the CLI's printable does", (_what, name, escaped) => {
    const result = runGate(segmentScenario({ stderr: REFUSAL, exit: 1 }, name));
    expect(result.stdout).toBe(
      `FAIL segment:30 ${escaped} (segment): segment-test:505 did not run: The segment this test reads is archived.\n${verdict}`,
    );
  });

  it("escapes a server's error message as the CLI's printable does", () => {
    const hostile = errorEnvelope(
      "http",
      "http.client-error",
      "archived.\u001b]0;forged-title\u0007\nok   transform:100 forged",
    );
    const result = runGate(segmentScenario({ stderr: hostile, exit: 1 }));
    expect(result.stdout).toBe(
      `FAIL segment:30 live_order (segment): segment-test:505 did not run: archived.\\u001b]0;forged-title\\u0007\\u000aok   transform:100 forged\n${verdict}`,
    );
  });
});

function summaryLine(status, tests) {
  return `${status} shop: 0 of 1 entities short of the depth floor, 0 lint errors, ${tests} tests not passing, 0 lint warnings\n`;
}

function twoEntitySummary(status, tests) {
  return `${status} shop: 0 of 2 entities short of the depth floor, 0 lint errors, ${tests} tests not passing, 0 lint warnings\n`;
}

describe("gate --folder", () => {
  const FOLDER_CALL = [
    "serialization",
    "test",
    "--folder",
    "collections",
    "--dirty",
    "--json",
    "--max-bytes",
    "0",
  ];
  const ALL_CALL = FOLDER_CALL.filter((arg) => arg !== "--dirty");
  const LIST_CALL = [
    "serialization",
    "test",
    "--folder",
    "collections",
    "--list",
    "--json",
    "--max-bytes",
    "0",
  ];
  const NO_FILES = { stdout: { tests: [], transforms: [], fixtures: [] } };
  const DIRTY_NOTE =
    "note: ran only the tests the uncommitted changes affect; pass --all before you commit\n";
  const SUBJECT = { entity_id: "t7", from: "archive" };

  function folderEntry(entityId, name, status, outcome) {
    return {
      test_type: "transform",
      entity_id: entityId,
      name,
      file: `collections/transforms/orders/${name}.yaml`,
      subject: SUBJECT,
      status,
      ...outcome,
    };
  }

  const SAVED_PASSED = folderEntry("e1", "test 1", "passed", { result: PASSED_RESULT });
  const SAVED_FAILED = folderEntry("e1", "test 1", "failed", {
    result: runResult("failed", [{ name: "kept", type: "equals", status: "failed" }]),
  });
  const UNSAVED_REFUSED = folderEntry("n1", "reads orders", "refused", {
    error: { error_code: "transform-test.missing-inputs", message: "no input for raw.orders" },
  });

  function folderScenario(run, listing = NO_FILES) {
    const { "run:transform-test:1": _byId, ...rest } = BASE;
    return { ...rest, "serialization test": run, "serialization test --list": listing };
  }

  it("runs only the tests the uncommitted changes affect, in one call, by default", () => {
    const result = runGate(
      folderScenario({ stdout: { status: "passed", results: [SAVED_PASSED] } }),
      ["shop", "--folder", "collections"],
    );
    expect(result).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, FOLDER_CALL],
    });
  });

  it("runs no saved test that no change affects", () => {
    const result = runGate(folderScenario({ stdout: { status: "passed", results: [] } }), [
      "shop",
      "--folder",
      "collections",
    ]);
    expect(result).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 0")}`,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, FOLDER_CALL],
    });
  });

  it("fails a saved test as the folder's version of it ran", () => {
    const result = runGate(
      folderScenario({ stdout: { status: "failed", results: [SAVED_FAILED] }, exit: 1 }),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 1,
      stdout: `${DIRTY_NOTE}FAIL transform:7 orders (transform): transform-test:1 failed: "kept" failed\n${summaryLine("FAIL", "1 of 1")}`,
    });
  });

  it("judges a test that only the folder holds under its transform", () => {
    const readsOrders = testFile("n1", "collections/transforms/orders/reads orders.yaml", "t7", [
      KEPT,
      NO_NEGATIVE,
    ]);
    const result = runGate(
      folderScenario(
        { stdout: { status: "failed", results: [SAVED_PASSED, UNSAVED_REFUSED] }, exit: 1 },
        { stdout: { tests: [readsOrders], transforms: [], fixtures: [] } },
      ),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 1,
      stdout: `${DIRTY_NOTE}FAIL transform:7 orders (transform): collections/transforms/orders/reads orders.yaml refused: no input for raw.orders\n${summaryLine("FAIL", "1 of 2")}`,
    });
  });

  it("runs every test in the folder with --all", () => {
    const result = runGate(
      folderScenario({ stdout: { status: "passed", results: [SAVED_PASSED] } }),
      ["shop", "--folder", "collections", "--all"],
    );
    expect(result).toEqual({
      status: 0,
      stdout: `ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, ALL_CALL],
    });
  });

  it("with --all, runs a saved test by id when the folder holds no test, which mb exits 1 on", () => {
    const result = runGate(
      {
        ...BASE,
        "serialization test": { stdout: { status: "passed", results: [] }, exit: 1 },
        "serialization test --list": NO_FILES,
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, calls: result.calls }).toEqual({
      status: 0,
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, ALL_CALL, RUN_CALL],
    });
  });

  it("runs each saved test, with a note, on a server that cannot run test files", () => {
    const tooOld = errorEnvelope(
      "capability",
      "server.version-too-old",
      "This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.",
      2,
    );
    const scenario = {
      ...BASE,
      "serialization test": { stderr: tooOld, exit: 2 },
      "serialization test --list": NO_FILES,
    };
    const result = runGate(scenario, ["shop", "--folder", "collections"]);
    expect({ status: result.status, stdout: result.stdout, calls: result.calls }).toEqual({
      status: 0,
      stdout: `note: ran each saved test instead of --folder: This operation requires Metabase v67+ (this server is v1.66.0). Upgrade Metabase to use it.\nok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, FOLDER_CALL, RUN_CALL],
    });
  });

  it("reaches no verdict when the server refuses the folder's files", () => {
    const refused = errorEnvelope(
      "http",
      "http.client-error",
      "Failed to read file: collections/x.yaml",
    );
    const result = runGate(folderScenario({ stderr: refused, exit: 1 }), [
      "shop",
      "--folder",
      "collections",
    ]);
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 2,
      stderr: `gate: mb ${FOLDER_CALL.join(" ")} failed: Failed to read file: collections/x.yaml\n`,
    });
  });

  function testFile(entityId, file, transformEntityId, expectations) {
    return {
      file,
      entity_id: entityId,
      test_type: "transform",
      subject_entity_id: transformEntityId,
      name: entityId,
      inputs: [CAST],
      expectations,
      now: null,
    };
  }

  const FILE_TEST = testFile("f1", "collections/transforms/orders/f1.yaml", "t7", [
    KEPT,
    NO_NEGATIVE,
  ]);

  function withoutSavedTests() {
    return coverage([{ ...ORDERS, test_count: 0, tests: [] }]);
  }

  it("counts a test only a file holds toward its transform's depth", () => {
    const ranFile = folderEntry("f1", "f1", "passed", { result: PASSED_RESULT });
    const result = runGate(
      {
        ...folderScenario(
          { stdout: { status: "passed", results: [ranFile] } },
          { stdout: { tests: [FILE_TEST], transforms: [], fixtures: [] } },
        ),
        "test coverage": withoutSavedTests(),
      },
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
    });
  });

  it("lints a saved test as its file in the folder states it", () => {
    const blind = { type: "empty", name: "blind", sql: "SELECT 1 WHERE 1 = 0" };
    const edited = testFile("e1", "collections/transforms/orders/test_1.yaml", "t7", [
      KEPT,
      NO_NEGATIVE,
      blind,
    ]);
    const result = runGate(
      folderScenario(
        { stdout: { status: "passed", results: [SAVED_PASSED] } },
        { stdout: { tests: [edited], transforms: [], fixtures: [] } },
      ),
      ["shop", "--folder", "collections"],
    );
    expect(result.status).toBe(1);
    expect(result.stdout).toContain(
      'FAIL transform:7 orders (transform): collections/transforms/orders/test_1.yaml empty "blind" never reads the output',
    );
  });

  it("gates a transform the instance lacks, from its file, with its target from the file", () => {
    const file = "collections/transforms/refunds.yaml";
    const target = { type: "table", schema: "mart", name: "orders" };
    const refundsTest = testFile("f2", "collections/transforms/refunds/f2.yaml", "tNew", [
      KEPT,
      NO_NEGATIVE,
    ]);
    const ranFile = folderEntry("f2", "f2", "passed", { result: PASSED_RESULT });
    const result = runGate(
      folderScenario(
        { stdout: { status: "passed", results: [SAVED_PASSED, ranFile] } },
        {
          stdout: {
            tests: [refundsTest],
            transforms: [{ file, entity_id: "tNew", name: "refunds", target }],
            fixtures: [],
          },
        },
      ),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\nok   ${file} refunds (transform)\n${summaryLine("PASS", "0 of 2").replace("of 1 entities", "of 2 entities")}`,
    });
  });

  it("leaves out a transform file the instance holds but the app doesn't depend on", () => {
    const transforms = {
      stdout: envelope([
        ...TRANSFORMS.stdout.data,
        { id: 8, entity_id: "t8", target: { type: "table", schema: "mart", name: "other" } },
      ]),
    };
    const result = runGate(
      {
        ...folderScenario(
          { stdout: { status: "passed", results: [SAVED_PASSED] } },
          {
            stdout: {
              tests: [],
              transforms: [
                {
                  file: "collections/transforms/other.yaml",
                  entity_id: "t8",
                  name: "other",
                  target: { schema: "mart", name: "other" },
                },
              ],
              fixtures: [],
            },
          },
        ),
        "transform list": transforms,
      },
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
    });
  });

  it("fails a test only a file holds when the server cannot run the files", () => {
    const tooOld = errorEnvelope(
      "capability",
      "server.version-too-old",
      "This operation requires Metabase v67+ (this server is v1.66.0).",
      2,
    );
    const result = runGate(
      {
        ...BASE,
        "test coverage": withoutSavedTests(),
        "serialization test": { stderr: tooOld, exit: 2 },
        "serialization test --list": {
          stdout: { tests: [FILE_TEST], transforms: [], fixtures: [] },
        },
      },
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 1,
      stdout: `note: ran each saved test instead of --folder: This operation requires Metabase v67+ (this server is v1.66.0).\nFAIL transform:7 orders (transform): collections/transforms/orders/f1.yaml did not run: only a run of the folder's files can run it\n${summaryLine("FAIL", "1 of 1")}`,
    });
  });

  const TOO_OLD = errorEnvelope(
    "capability",
    "server.version-too-old",
    "This operation requires Metabase v67+ (this server is v1.66.0).",
    2,
  );
  const TOO_OLD_NOTE =
    "note: ran each saved test instead of --folder: This operation requires Metabase v67+ (this server is v1.66.0).\n";
  const SAVED_FILE = "collections/transforms/orders/test_1.yaml";

  it("fails a saved test whose file changes its body when the server cannot run the files", () => {
    const wrongRow = { ...KEPT, rows: [{ id: 1, total: 11 }, KEPT.rows[1]] };
    const edited = testFile("e1", SAVED_FILE, "t7", [wrongRow, NO_NEGATIVE]);
    const result = runGate(
      {
        ...BASE,
        "serialization test": { stderr: TOO_OLD, exit: 2 },
        "serialization test --list": { stdout: { tests: [edited], transforms: [], fixtures: [] } },
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, stdout: result.stdout, calls: result.calls }).toEqual({
      status: 1,
      stdout: `${TOO_OLD_NOTE}FAIL transform:7 orders (transform): ${SAVED_FILE} did not run: only a run of the folder's files can run it\n${summaryLine("FAIL", "1 of 1")}`,
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, ALL_CALL],
    });
  });

  it("runs a saved test by id when its file states the saved body, in any key order", () => {
    const reordered = Object.fromEntries(Object.entries(KEPT).toReversed());
    const same = testFile("e1", SAVED_FILE, "t7", [reordered, NO_NEGATIVE]);
    const result = runGate(
      {
        ...BASE,
        "serialization test": { stderr: TOO_OLD, exit: 2 },
        "serialization test --list": { stdout: { tests: [same], transforms: [], fixtures: [] } },
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, stdout: result.stdout, run: result.calls.at(-1) }).toEqual({
      status: 0,
      stdout: `${TOO_OLD_NOTE}ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
      run: RUN_CALL,
    });
  });

  it("credits a test whose file moves it to another transform to that transform alone", () => {
    const refunds = entity("transform:8", "transform", "transform", 8, "refunds", []);
    const transforms = {
      stdout: envelope([
        ...TRANSFORMS.stdout.data,
        { id: 8, entity_id: "t8", target: { type: "table", schema: "mart", name: "refunds" } },
      ]),
    };
    const noNegativeRefunds = {
      ...NO_NEGATIVE,
      sql: "SELECT id FROM mart.refunds WHERE total < 0",
    };
    const moved = testFile("e1", SAVED_FILE, "t8", [KEPT, noNegativeRefunds]);
    const ran = { ...SAVED_PASSED, subject: { entity_id: "t8", from: "archive" } };
    const result = runGate(
      {
        ...folderScenario(
          { stdout: { status: "passed", results: [ran] } },
          { stdout: { tests: [moved], transforms: [], fixtures: [] } },
        ),
        "test coverage": coverage([ORDERS, refunds]),
        "transform list": transforms,
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 1,
      stdout: `FAIL transform:7 orders (transform): no test\nok   transform:8 refunds (transform)\nFAIL shop: 1 of 2 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 0 lint warnings\n`,
    });
  });

  it("fails a test whose file only moves it to another transform when the server cannot run the files", () => {
    const readsBoth = {
      ...NO_NEGATIVE,
      sql: "SELECT o.id FROM mart.orders o JOIN mart.refunds r ON r.id = o.id WHERE o.total < 0",
    };
    const savedOnOrders = savedTest(
      "transform-test:1",
      1,
      "transform_id",
      7,
      [CAST],
      [KEPT, readsBoth],
    );
    const staysOnOrders = savedTest(
      "transform-test:3",
      3,
      "transform_id",
      7,
      [CAST],
      [KEPT, NO_NEGATIVE],
    );
    const file = "collections/transforms/refunds/test_1.yaml";
    const moved = testFile("e1", file, "t8", [KEPT, readsBoth]);
    const result = runGate(
      {
        ...BASE,
        "test coverage": coverage([
          { ...ORDERS, tests: [savedOnOrders, staysOnOrders] },
          entity("transform:8", "transform", "transform", 8, "refunds", []),
        ]),
        "transform list": {
          stdout: envelope([
            ...TRANSFORMS.stdout.data,
            { id: 8, entity_id: "t8", target: { type: "table", schema: "mart", name: "refunds" } },
          ]),
        },
        "run:transform-test:3": PASSED,
        "serialization test": { stderr: TOO_OLD, exit: 2 },
        "serialization test --list": { stdout: { tests: [moved], transforms: [], fixtures: [] } },
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, stdout: result.stdout, calls: result.calls }).toEqual({
      status: 1,
      stdout: `${TOO_OLD_NOTE}ok   transform:7 orders (transform)\nFAIL transform:8 refunds (transform): ${file} did not run: only a run of the folder's files can run it\n${twoEntitySummary("FAIL", "1 of 2")}`,
      calls: [
        APP_CALL,
        COVERAGE_CALL,
        LIST_CALL,
        TRANSFORM_CALL,
        ALL_CALL,
        ["test", "run", "--id", "transform-test:3", "--json", "--max-bytes", "0"],
      ],
    });
  });

  it("gates no folder test of an entity that --kind leaves out", () => {
    const result = runGate(
      {
        ...folderScenario({ stdout: { status: "failed", results: [SAVED_FAILED] }, exit: 1 }),
        "test coverage": coverage([ORDERS, FINDINGS]),
      },
      ["shop", "--folder", "collections", "--kind", "question"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   card:11 findings (question)\nPASS shop (question): 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 0 tests not passing, 0 lint warnings\n`,
    });
  });

  const CARD_REFUSED = {
    test_type: "card",
    entity_id: "e2",
    name: "test 2",
    file: "collections/cards/findings/test_2.yaml",
    subject: { entity_id: "c11", from: null },
    status: "refused",
    error: {
      error_code: "card-test.unsupported-test-type",
      message: "Ad hoc runs do not run card tests yet, only transform tests.",
    },
  };
  const CARD_RUN_CALL = ["test", "run", "--id", "card-test:2", "--json", "--max-bytes", "0"];
  const CARD_BY_ID_NOTE =
    "note card:11 findings (question): card-test:2 ran by id, against the instance's version of it, not its file in the folder\n";

  it("runs a saved card test by id when the folder run refuses its type, and says it ran by id", () => {
    const result = runGate(
      {
        ...folderScenario({ stdout: { status: "failed", results: [CARD_REFUSED] }, exit: 1 }),
        "test coverage": coverage([ORDERS, FINDINGS]),
        "run:card-test:2": PASSED,
      },
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout, run: result.calls.at(-1) }).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\nok   card:11 findings (question)\n${CARD_BY_ID_NOTE}${twoEntitySummary("PASS", "0 of 1")}`,
      run: CARD_RUN_CALL,
    });
  });

  it("says that a saved test the folder lacks ran by id with --all", () => {
    const result = runGate(
      {
        ...BASE,
        "serialization test": { stdout: { status: "passed", results: [] }, exit: 1 },
        "serialization test --list": NO_FILES,
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `ok   transform:7 orders (transform)\nnote transform:7 orders (transform): transform-test:1 ran by id, against the instance's version of it, not its file in the folder\n${summaryLine("PASS", "0 of 1")}`,
    });
  });

  it("runs a card's saved test by id when a segment's test file has the same entity id", () => {
    const file = "collections/segments/live_order/kept.yaml";
    const segmentEntityId = "segmentLiveOrder00011";
    const segmentTest = { ...testFile("e2", file, segmentEntityId, [KEPT]), test_type: "segment" };
    const segmentRan = {
      ...folderEntry("e2", "kept", "passed", { result: PASSED_RESULT }),
      test_type: "segment",
      file,
      subject: { entity_id: segmentEntityId, from: "instance" },
    };
    const result = runGate(
      {
        ...folderScenario(
          { stdout: { status: "passed", results: [SAVED_PASSED, segmentRan] } },
          { stdout: { tests: [segmentTest], transforms: [], fixtures: [] } },
        ),
        "test coverage": coverage([ORDERS, FINDINGS]),
        eid: {
          stdout: { entity_ids: { [segmentEntityId]: { status: "ok", type: "segment", id: 11 } } },
        },
        "run:card-test:2": {
          stdout: runResult("failed", [{ name: "kept", type: "equals", status: "failed" }]),
          exit: 1,
        },
      },
      ["shop", "--folder", "collections", "--all"],
    );
    expect({ status: result.status, stdout: result.stdout, run: result.calls.at(-1) }).toEqual({
      status: 1,
      stdout: `note: the gate leaves out 1 test in the folder: of entities outside the app, or of a card, segment, measure or action the instance lacks\nok   transform:7 orders (transform)\nFAIL card:11 findings (question): card-test:2 failed: "kept" failed\n${CARD_BY_ID_NOTE}${twoEntitySummary("FAIL", "1 of 2")}`,
      run: CARD_RUN_CALL,
    });
  });

  const FINDINGS_EID = "cardFindings000000011";
  const CARD_FILE = "collections/cards/findings/kept.yaml";
  const CARD_FILE_TEST = {
    ...testFile("n2", CARD_FILE, FINDINGS_EID, [
      KEPT,
      {
        type: "empty",
        name: "no negative totals",
        sql: "SELECT * FROM {{output}} o WHERE o.total < 0",
      },
    ]),
    test_type: "card",
  };
  const CARD_FILE_REFUSED = {
    ...CARD_REFUSED,
    entity_id: "n2",
    file: CARD_FILE,
    subject: { entity_id: FINDINGS_EID, from: null },
  };
  const EID_CALL = [
    "eid",
    "--body",
    JSON.stringify({ entity_ids: { card: [FINDINGS_EID] } }),
    "--json",
    "--max-bytes",
    "0",
  ];
  const FINDINGS_ID = {
    stdout: { entity_ids: { [FINDINGS_EID]: { status: "ok", type: "card", id: 11 } } },
  };

  it("fails a card test only a file holds as one Metabase can't run from files yet, judging its depth", () => {
    const result = runGate(
      {
        ...folderScenario(
          { stdout: { status: "failed", results: [SAVED_PASSED, CARD_FILE_REFUSED] }, exit: 1 },
          { stdout: { tests: [CARD_FILE_TEST], transforms: [], fixtures: [] } },
        ),
        "test coverage": coverage([ORDERS, { ...FINDINGS, test_count: 0, tests: [] }]),
        eid: FINDINGS_ID,
      },
      ["shop", "--folder", "collections"],
    );
    expect(result).toEqual({
      status: 1,
      stdout: `${DIRTY_NOTE}ok   transform:7 orders (transform)\nFAIL card:11 findings (question): ${CARD_FILE} only in a file; Metabase can't run card tests from files yet\nFAIL shop: 0 of 2 entities short of the depth floor, 0 lint errors, 0 of 1 tests not passing, 1 only in files Metabase can't run yet, 0 lint warnings\n`,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, EID_CALL, FOLDER_CALL],
    });
  });

  const REFUND_EID = "actionRefund000000040";
  const ACTION_FILE = "collections/actions/refund/test_6.yaml";
  const ACTION_EMPTIES = [
    { type: "empty", name: "no negative totals", sql: "SELECT id FROM raw.orders WHERE total < 0" },
    { type: "empty", name: "no extra rows", sql: "SELECT id FROM raw.orders WHERE id > 4" },
  ];
  const REFUND = entity("action:40", "action", "action", 40, "refund", [
    {
      ...savedTest("action-test:6", 6, "action_id", 40, [CAST], ACTION_EMPTIES),
      parameters: { id: 1 },
    },
  ]);
  const ACTION_REFUSED = {
    ...CARD_REFUSED,
    test_type: "action",
    entity_id: "e6",
    file: ACTION_FILE,
    subject: { entity_id: REFUND_EID, from: null },
    error: {
      error_code: "action-test.unsupported-test-type",
      message: "Ad hoc runs do not run action tests.",
    },
  };

  function actionScenario(fileTest) {
    return {
      ...folderScenario(
        { stdout: { status: "failed", results: [ACTION_REFUSED] }, exit: 1 },
        { stdout: { tests: [fileTest], transforms: [], fixtures: [] } },
      ),
      "test coverage": coverage([REFUND]),
      eid: { stdout: { entity_ids: { [REFUND_EID]: { status: "ok", type: "action", id: 40 } } } },
      "run:action-test:6": PASSED,
    };
  }

  function actionFile(expectations, parameters) {
    return {
      ...testFile("e6", ACTION_FILE, REFUND_EID, expectations),
      test_type: "action",
      parameters,
    };
  }

  const ACTION_ONLY_IN_FILE = `FAIL action:40 refund (action): ${ACTION_FILE} only in a file; Metabase can't run action tests from files yet\nFAIL shop: 0 of 1 entities short of the depth floor, 0 lint errors, 0 of 0 tests not passing, 1 only in files Metabase can't run yet, 0 lint warnings\n`;

  it("runs no saved action test by id when its file changes its expectations", () => {
    const edited = actionFile([ACTION_EMPTIES[0], { ...ACTION_EMPTIES[1], name: "none past 4" }], {
      id: 1,
    });
    const result = runGate(actionScenario(edited), ["shop", "--folder", "collections", "--all"]);
    expect({ status: result.status, stdout: result.stdout, run: result.calls.at(-1) }).toEqual({
      status: 1,
      stdout: ACTION_ONLY_IN_FILE,
      run: ALL_CALL,
    });
  });

  it("runs no saved action test by id when its file changes only its parameters", () => {
    const edited = actionFile(ACTION_EMPTIES, { id: 2 });
    const result = runGate(actionScenario(edited), ["shop", "--folder", "collections", "--all"]);
    expect({ status: result.status, stdout: result.stdout, run: result.calls.at(-1) }).toEqual({
      status: 1,
      stdout: ACTION_ONLY_IN_FILE,
      run: ALL_CALL,
    });
  });

  it("counts the rows of a fixture file toward the depth of a test that reads it", () => {
    const fixtureInput = {
      table: CAST.table,
      format: "fixture",
      fixture_id: "fixtureRawOrders00001",
    };
    const readsFixture = {
      ...FILE_TEST,
      inputs: [fixtureInput],
      expectations: [{ ...KEPT, rows: [KEPT.rows[0]] }, NO_NEGATIVE],
    };
    const ranFile = folderEntry("f1", "f1", "passed", { result: PASSED_RESULT });
    const fixture = {
      file: "data_test_fixtures/raw_orders.yaml",
      entity_id: "fixtureRawOrders00001",
      name: "raw orders",
      rows: CAST.rows,
    };
    const scenario = (fixtures) => ({
      ...folderScenario(
        { stdout: { status: "passed", results: [ranFile] } },
        { stdout: { tests: [readsFixture], transforms: [], fixtures } },
      ),
      "test coverage": withoutSavedTests(),
    });
    const args = ["shop", "--folder", "collections", "--folder", "data_test_fixtures"];
    expect([runGate(scenario([fixture]), args).stdout, runGate(scenario([]), args).stdout]).toEqual(
      [
        `${DIRTY_NOTE}ok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
        `${DIRTY_NOTE}FAIL transform:7 orders (transform): 1 case(s), needs 4: cast a row on each side of a filter, one on its boundary and one with NULL\n${summaryLine("FAIL", "0 of 1").replace("0 of 1 entities", "1 of 1 entities")}`,
      ],
    );
  });

  it("leaves out a folder test of a transform the app doesn't depend on, with a note", () => {
    const outside = {
      ...folderEntry("x9", "elsewhere", "failed", {
        result: runResult("failed", [{ name: "kept", type: "equals", status: "failed" }]),
      }),
      subject: { entity_id: "tOther", from: "instance" },
    };
    const result = runGate(
      folderScenario({ stdout: { status: "failed", results: [SAVED_PASSED, outside] }, exit: 1 }),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `${DIRTY_NOTE}note: the gate leaves out 1 test in the folder: of entities outside the app, or of a card, segment, measure or action the instance lacks\nok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
    });
  });

  it("runs each saved test, with a note, when the server has no route for the folder run", () => {
    const routeMissing = errorEnvelope(
      "http",
      "server.route-missing",
      "This endpoint is not available on the connected Metabase: POST /api/ee/data-test-run/adhoc.",
    );
    const result = runGate(
      {
        ...BASE,
        "serialization test": { stderr: routeMissing, exit: 1 },
        "serialization test --list": NO_FILES,
      },
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 0,
      stdout: `note: ran each saved test instead of --folder: This endpoint is not available on the connected Metabase: POST /api/ee/data-test-run/adhoc.\nok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
    });
  });

  it("runs each saved test, with a note, on a server that does not report its entity files", () => {
    const featureMissing = errorEnvelope(
      "config",
      "server.feature-missing",
      "this Metabase doesn't report which files are entity files (the serialization-entity-files setting): it is too old for the mb serialization commands that send entity files, or not an enterprise build",
      2,
    );
    const result = runGate(
      { ...BASE, "serialization test --list": { stderr: featureMissing, exit: 2 } },
      ["shop", "--folder", "collections", "--all"],
    );
    expect(result).toEqual({
      status: 0,
      stdout: `note: ran each saved test instead of --folder: ${featureMissing.error.message}\nok   transform:7 orders (transform)\n${summaryLine("PASS", "0 of 1")}`,
      stderr: "",
      calls: [APP_CALL, COVERAGE_CALL, LIST_CALL, TRANSFORM_CALL, RUN_CALL],
    });
  });

  it("reaches no verdict when the listing fails for another reason", () => {
    const refused = errorEnvelope("http", "http.client-error", "Failed to read the folder.");
    const result = runGate({ ...BASE, "serialization test --list": { stderr: refused, exit: 1 } }, [
      "shop",
      "--folder",
      "collections",
    ]);
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 2,
      stderr: `gate: mb ${LIST_CALL.join(" ")} failed: Failed to read the folder.\n`,
    });
  });

  it.each([
    ["error", "The query timed out."],
    ["missing", "No test with this entity id in the request."],
  ])("fails a saved test that the folder run ends as %s, with its reason", (status, message) => {
    const ended = folderEntry("e1", "test 1", status, { error: { message } });
    const result = runGate(
      folderScenario({ stdout: { status: "failed", results: [ended] }, exit: 1 }),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stdout: result.stdout }).toEqual({
      status: 1,
      stdout: `${DIRTY_NOTE}FAIL transform:7 orders (transform): transform-test:1 ${status}: ${message}\n${summaryLine("FAIL", "1 of 1")}`,
    });
  });

  it("reaches no verdict when the folder run exits 1 on a passed run", () => {
    const result = runGate(
      folderScenario({ stdout: { status: "passed", results: [SAVED_PASSED] }, exit: 1 }),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 2,
      stderr: `gate: mb ${FOLDER_CALL.join(" ")} printed a passed run and exited 1\n`,
    });
  });

  it("reaches no verdict when a folder result lacks what its status needs", () => {
    const { result: _result, ...withoutResult } = SAVED_FAILED;
    const result = runGate(
      folderScenario({ stdout: { status: "failed", results: [withoutResult] }, exit: 1 }),
      ["shop", "--folder", "collections"],
    );
    expect({ status: result.status, stderr: result.stderr }).toEqual({
      status: 2,
      stderr: `gate: mb ${FOLDER_CALL.join(" ")} printed a failed result for e1 without its result\n`,
    });
  });

  it("names an error that came with no message", () => {
    const noMessage = folderEntry("e1", "test 1", "error", { error: { message: null } });
    const result = runGate(
      folderScenario({ stdout: { status: "failed", results: [noMessage] }, exit: 1 }),
      ["shop", "--folder", "collections"],
    );
    expect(result.stdout).toContain("transform-test:1 error: no message");
  });

  it("sends each --file with the folders, in the order given, to the listing and the run", () => {
    const file = "collections/transforms.yaml";
    const result = runGate(
      folderScenario({ stdout: { status: "passed", results: [SAVED_PASSED] } }),
      ["shop", "--folder", "collections", "--file", file, "--all"],
    );
    const withFile = (call) => [...call.slice(0, 4), "--file", file, ...call.slice(4)];
    expect({ status: result.status, calls: result.calls }).toEqual({
      status: 0,
      calls: [APP_CALL, COVERAGE_CALL, withFile(LIST_CALL), TRANSFORM_CALL, withFile(ALL_CALL)],
    });
  });

  it("refuses --file without a file and calls no mb", () => {
    const result = runGate(BASE, ["shop", "--file="]);
    expect(result).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: --file takes an entity file, from the root of the repository\n",
      calls: [],
    });
  });

  it("refuses --folder without a folder and calls no mb", () => {
    const result = runGate(BASE, ["shop", "--folder", ""]);
    expect(result).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: --folder takes a folder, from the root of the repository\n",
      calls: [],
    });
  });

  it("refuses --all without --folder and calls no mb", () => {
    const result = runGate(BASE, ["shop", "--all"]);
    expect(result).toEqual({
      status: 2,
      stdout: "",
      stderr: "gate: --all runs every test in the --folder and --file files; pass one too\n",
      calls: [],
    });
  });
});
