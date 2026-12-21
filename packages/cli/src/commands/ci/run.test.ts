import { runCommand } from "citty";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { parseJson } from "@metabase/client/json";

import { type TempConfigHome, setupTempConfigHome } from "../../core/auth/temp-config-home";
import { CiEvent, type JobState } from "../../core/ci-events";
import type { ErrorCode } from "../../runtime/coded-config-error";
import { attachTerminalToStdin, pipeIntoStdin, restoreStdin } from "../../runtime/stdin-mock";
import { type TempGitRepo, createTempGitRepo } from "../../runtime/temp-git-repo";

interface StubbedState {
  value: JobState | null;
  // Runs the real plan with no stages, so a test of the plan needs no Metabase server.
  noStages: boolean;
}

const stubbed = vi.hoisted((): StubbedState => ({ value: null, noStages: false }));

vi.mock("./job", async (importOriginal) => {
  const real = await importOriginal<typeof import("./job")>();
  return {
    ...real,
    runJob: async (options: Parameters<typeof real.runJob>[0]) => {
      if (stubbed.value !== null) {
        return stubbed.value;
      }
      return real.runJob(
        stubbed.noStages
          ? { ...options, prepare: async () => ({ ...(await options.prepare()), stages: [] }) }
          : options,
      );
    },
  };
});

const { default: runCmd } = await import("./run");

const A = "7JwIkkAG-06-nsl4jzsaq";
const previousExitCode = process.exitCode;

interface CliRun {
  stdout: string;
  stderr: string;
  exitCode: number;
}

let repo: TempGitRepo;

beforeEach(async () => {
  repo = await createTempGitRepo();
  stubbed.value = null;
  stubbed.noStages = false;
  process.exitCode = undefined;
});

afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = previousExitCode;
  await repo.remove();
});

async function run(args: string[]): Promise<CliRun> {
  let stdout = "";
  let stderr = "";
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  try {
    await runCommand(runCmd, { rawArgs: args });
  } finally {
    vi.restoreAllMocks();
  }
  const exitCode = typeof process.exitCode === "number" ? process.exitCode : 0;
  return { stdout, stderr, exitCode };
}

function events(output: string): CiEvent[] {
  return output
    .trimEnd()
    .split("\n")
    .map((line) => parseJson(line, CiEvent));
}

function usageError(code: ErrorCode, message: string): string {
  const error = { category: "config", code, message, remedies: [], exitCode: 2 };
  return `${JSON.stringify({ ok: false, error })}\n`;
}

describe("ci run: exit codes", () => {
  it("exits 0 for a job that passed", async () => {
    stubbed.value = "passed";

    expect((await run(["--repo", repo.path, "--base", "main"])).exitCode).toBe(0);
  });

  it("exits 1 for a job that failed", async () => {
    stubbed.value = "failed";

    expect((await run(["--repo", repo.path, "--base", "main"])).exitCode).toBe(1);
  });

  it("exits 1 for a job that errored", async () => {
    stubbed.value = "errored";

    expect((await run(["--repo", repo.path, "--base", "main"])).exitCode).toBe(1);
  });

  it("exits 2 for a --base that is not a commit", async () => {
    expect((await run(["--repo", repo.path, "--base", "no-such-branch"])).exitCode).toBe(2);
  });

  it("refuses a run with neither --all nor --base as a missing argument", async () => {
    expect(await run(["--repo", repo.path, "--json"])).toEqual({
      stdout: "",
      stderr: usageError(
        "usage.missing-argument",
        "pass --base to check the entities a branch changed, or --all to check the whole instance",
      ),
      exitCode: 2,
    });
  });

  it.each([
    ["--base", "main"],
    ["--head", "HEAD"],
  ])("refuses --all with %s as conflicting flags", async (flag, ref) => {
    stubbed.noStages = true;
    expect(await run(["--repo", repo.path, "--all", flag, ref, "--json"])).toEqual({
      stdout: "",
      stderr: usageError(
        "usage.conflicting-flags",
        "--all cannot be combined with --base or --head",
      ),
      exitCode: 2,
    });
  });

  it("exits 1, not 2, when a changed content file does not parse", async () => {
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put("transforms/broken.yaml", "name: [unclosed\n");
    await repo.commitAll("add a file that does not parse");

    expect((await run(["--repo", repo.path, "--base", "main"])).exitCode).toBe(1);
  });
});

// The plan's part of `job.start`: the rest names the run, not what it found.
function planOf(output: string) {
  const first = events(output)[0];
  if (first?.type !== "job.start" || first.mode !== "branch") {
    throw new Error(`expected a branch job.start first, got ${output}`);
  }
  return { checked: first.checked, warnings: first.warnings };
}

describe("ci run: committed content only", () => {
  it("lists no untracked transform, warns about it and exits 0, then checks it once committed", async () => {
    await repo.put(
      "transforms/a.yaml",
      `name: Alpha\nentity_id: ${A}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    stubbed.noStages = true;

    const before = await run(["--repo", repo.path, "--base", "main"]);

    expect(before.exitCode).toBe(0);
    expect(planOf(before.stdout)).toEqual({
      checked: [],
      warnings: [
        {
          code: "no-content-changes",
          message: "the change touches no Metabase content files",
        },
        {
          code: "uncommitted-content",
          message:
            "1 content file has uncommitted changes, which CI does not see; it checks the committed version: transforms/a.yaml",
        },
      ],
    });

    await repo.git("checkout", "-q", "-b", "feature");
    await repo.commitAll("add A");
    const after = await run(["--repo", repo.path, "--base", "main"]);

    expect(after.exitCode).toBe(0);
    expect(planOf(after.stdout)).toEqual({
      checked: [{ type: "transform", entity_id: A, name: "Alpha" }],
      warnings: [],
    });
  });
});

function textOutput(sha: string): string {
  const short = sha.slice(0, 7);
  return `mb ci run  base ${short}  head ${short}  0 entities checked\n⚠ the change touches no Metabase content files\nPASSED (exit 0)\n`;
}

async function withTty<T>(isTty: boolean, body: () => Promise<T>): Promise<T> {
  const previous = process.stdout.isTTY;
  process.stdout.isTTY = isTty;
  try {
    return await body();
  } finally {
    process.stdout.isTTY = previous;
  }
}

describe("ci run: output format", () => {
  it("writes the events as lines for a person under --format text", async () => {
    stubbed.noStages = true;

    const result = await run(["--repo", repo.path, "--base", "main", "--format", "text"]);

    expect(result.stdout).toBe(textOutput(await repo.git("rev-parse", "HEAD")));
  });

  it("writes the --results file as JSON under --format text", async () => {
    stubbed.noStages = true;
    const resultsPath = join(repo.path, "results.json");

    await run([
      "--repo",
      repo.path,
      "--base",
      "main",
      "--format",
      "text",
      "--results",
      resultsPath,
    ]);

    const written = parseJson(await readFile(resultsPath, "utf8"), z.array(CiEvent));
    expect(written.map((event) => event.type)).toEqual(["job.start", "job.end"]);
  });

  it("logs the run under .scratch/ci-runs, and not under --no-run-log", async () => {
    stubbed.noStages = true;

    await run(["--repo", repo.path, "--base", "main", "--json", "--no-run-log"]);
    await expect(readdir(join(repo.path, ".scratch"))).rejects.toThrow("ENOENT");

    await run(["--repo", repo.path, "--base", "main", "--json"]);
    const logs = await readdir(join(repo.path, ".scratch", "ci-runs"));
    expect(logs.filter((name) => name.endsWith(".jsonl"))).toHaveLength(1);
  });

  it("writes one JSON event per line under --json", async () => {
    stubbed.noStages = true;

    const result = await run(["--repo", repo.path, "--base", "main", "--json"]);

    expect(events(result.stdout).map((event) => event.type)).toEqual(["job.start", "job.end"]);
  });

  it("writes text by default on a terminal", async () => {
    stubbed.noStages = true;

    const result = await withTty(true, () => run(["--repo", repo.path, "--base", "main"]));

    expect(result.stdout).toBe(textOutput(await repo.git("rev-parse", "HEAD")));
  });

  it("writes JSON by default when stdout is not a terminal", async () => {
    stubbed.noStages = true;

    const result = await withTty(false, () => run(["--repo", repo.path, "--base", "main"]));

    expect(events(result.stdout).map((event) => event.type)).toEqual(["job.start", "job.end"]);
  });
});

const MB_URL = "https://mb.example.com";
const TRANSFORM_ID = 3;
const TEST_ID = 4;

const LICENSED = {
  version: { tag: "v1.65.0" },
  "token-features": { transforms: true, "transforms-testing": true },
};

// A release whose version and token claim the lint report.
const LICENSED_WITH_LINT = {
  version: { tag: "v1.66.0" },
  "token-features": { transforms: true, "transforms-testing": true, dependencies: true },
};

const TRANSFORM = {
  id: TRANSFORM_ID,
  name: "Alpha",
  description: null,
  source: { type: "query", query: { database: 1, type: "native", native: { query: "select 1" } } },
  target: { type: "table", database: 1, schema: "public", name: "alpha" },
  source_type: "native",
  entity_id: A,
  created_at: "2026-10-30T12:00:00Z",
  updated_at: "2026-10-30T12:00:00Z",
  creator_id: 1,
  collection_id: null,
  target_table_id: 42,
};

const TEST = {
  id: TEST_ID,
  entity_id: "test-4xxxxxxxxxxxxxxxx",
  transform_id: TRANSFORM_ID,
  creator_id: 1,
  name: "total adds tax",
  description: null,
  now: null,
  inputs: [],
  expectations: [],
  created_at: "2026-10-30T12:00:00Z",
  updated_at: "2026-10-30T12:00:00Z",
};

const PASSED_RUN = {
  status: "passed",
  tables: {},
  expectations: [{ name: "e", type: "empty", status: "passed" }],
};

const FAILED_RUN = {
  status: "failed",
  tables: {},
  expectations: [
    { name: "e", type: "empty", status: "failed", columns: [], sample: [], truncated: 0 },
  ],
};

const MANY_ROWS_RUN = {
  status: "failed",
  tables: {},
  expectations: [
    {
      name: "e",
      type: "empty",
      status: "failed",
      columns: [{ name: "id", database_type: "int8" }],
      sample: [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 3 }],
      truncated: 0,
    },
  ],
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const CLEAN_LINT_REPORT = {
  status: "passed",
  summary: { errors: 0, warnings: 0, entities: 0 },
  entities: {},
  rules: {},
  results: [],
};

const BROKEN_CARD_ID = "Cd7kW2pLmX7sYb4nC8dE1";

const BROKEN_LINT_REPORT = {
  status: "failed",
  summary: { errors: 1, warnings: 0, entities: 1 },
  entities: {
    [BROKEN_CARD_ID]: { id: 310, type: "card", data: { name: "Revenue by day", collection_id: 5 } },
  },
  rules: {
    "missing-column": {
      severity: "error",
      description: "A query reads a column its source does not have.",
    },
  },
  results: [
    {
      rule_id: "missing-column",
      entity_id: BROKEN_CARD_ID,
      message: 'Column TOTAL is not on transform "Alpha"',
      detail: "TOTAL",
      cause: null,
    },
  ],
};

const MISSING_CARD_ID = "Mx9kW2pLmX7sYb4nC8dE2";

// A report with a result whose entity, or whose rule, the report does not describe.
const REPORT_MISSING_ENTITY = {
  ...BROKEN_LINT_REPORT,
  results: [{ ...BROKEN_LINT_REPORT.results[0], entity_id: MISSING_CARD_ID }],
};

const REPORT_MISSING_RULE = { ...BROKEN_LINT_REPORT, rules: {} };

const NO_CREDENTIAL_LINT_STOP = {
  code: "ci.no-credential",
  message: expect.stringContaining(
    "no Metabase credential, so the lint report was not read: Not authenticated for profile",
  ),
};

interface FakeMetabase {
  properties: unknown;
  lint: () => Response;
  list: () => Response;
  run: () => Response;
}

// Answers by route, so a test does not depend on how many probes the client makes.
function serveMetabase(fake: FakeMetabase): void {
  vi.stubGlobal("fetch", async (input: string | URL | Request) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = new URL(url).pathname;
    if (path === "/api/session/properties") {
      return json(fake.properties);
    }
    if (path === "/api/eid-translation/translate") {
      return json({ entity_ids: { [A]: { status: "ok", type: "transform", id: TRANSFORM_ID } } });
    }
    if (path === `/api/transform/${TRANSFORM_ID}`) {
      return json(TRANSFORM);
    }
    if (path === "/api/ee/lint") {
      return fake.lint();
    }
    if (path === "/api/ee/transform-test") {
      return fake.list();
    }
    if (path === `/api/ee/transform-test/${TEST_ID}/run`) {
      return fake.run();
    }
    return json("API endpoint does not exist.", 404);
  });
}

// The detail of the unit stage's one check, the sixth event of a job that checks one transform.
function unitDetail(all: readonly CiEvent[]): unknown {
  const check = all[5];
  if (check?.type !== "check.result") {
    throw new Error(`expected a check.result sixth, got ${JSON.stringify(all)}`);
  }
  return check.detail;
}

function serveRun(answer: () => Response): void {
  serveMetabase({
    properties: LICENSED,
    lint: () => json(CLEAN_LINT_REPORT),
    list: () => json([TEST]),
    run: answer,
  });
}

describe("ci run: a changed transform tested on Metabase", () => {
  let home: TempConfigHome;

  beforeEach(async () => {
    home = setupTempConfigHome();
    process.env["MB_URL"] = MB_URL;
    process.env["MB_API_KEY"] = "mb_ci_test_key";
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put(
      "transforms/a.yaml",
      `name: Alpha\nentity_id: ${A}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    await repo.put(
      "transforms/a/test.yaml",
      `entity_id: aRvM7DLesF1fOV4kRHidq\ntransform_id: ${A}\nexpectations:\n- name: e\n  type: empty\nserdes/meta:\n- model: TransformTest\n`,
    );
    await repo.commitAll("add A");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    home.cleanup();
  });

  function lastTwo(output: string): CiEvent[] {
    return events(output).slice(-2);
  }

  const envelope = { job: expect.any(String), at: expect.any(String) };

  it("checks the transform, and a failed expectation ends the job failed with exit code 1", async () => {
    serveRun(() => json(FAILED_RUN));

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(events(result.stdout).map((event) => event.type)).toEqual([
      "job.start",
      "stage.start",
      "check.result",
      "stage.end",
      "stage.start",
      "check.result",
      "stage.end",
      "job.end",
    ]);
    expect(planOf(result.stdout).checked).toEqual([
      { type: "transform", entity_id: A, name: "Alpha" },
    ]);
    expect(lastTwo(result.stdout)).toEqual([
      {
        ...envelope,
        seq: 6,
        type: "stage.end",
        stage: "unit",
        status: "failed",
        stopped: null,
        skipped: null,
      },
      { ...envelope, seq: 7, type: "job.end", state: "failed", counts: { checks: 2, warnings: 0 } },
    ]);
  });

  it("ends the job passed with exit code 0 when the test passes", async () => {
    serveRun(() => json(PASSED_RUN));

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([result.exitCode, events(result.stdout).at(-1)]).toEqual([
      0,
      { ...envelope, seq: 7, type: "job.end", state: "passed", counts: { checks: 2, warnings: 0 } },
    ]);
  });

  it("refuses a test Metabase will not run, ending the job errored with exit code 1", async () => {
    serveRun(() =>
      json(
        {
          message: "An input is declared for a table the transform never reads.",
          "error-code": "transform-test.unused-inputs",
        },
        400,
      ),
    );

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(events(result.stdout).slice(5)).toEqual([
      {
        ...envelope,
        seq: 5,
        type: "check.result",
        stage: "unit",
        check: { kind: "transform-test", id: String(TEST_ID), label: "Alpha: total adds tax" },
        verdict: "refused",
        warnings: [],
        ms: expect.any(Number),
        detail: {
          error_code: "transform-test.unused-inputs",
          message: "An input is declared for a table the transform never reads.",
          tables: null,
          table_columns: null,
          columns: null,
          placeholders: null,
        },
      },
      {
        ...envelope,
        seq: 6,
        type: "stage.end",
        stage: "unit",
        status: "errored",
        stopped: null,
        skipped: null,
      },
      {
        ...envelope,
        seq: 7,
        type: "job.end",
        state: "errored",
        counts: { checks: 2, warnings: 0 },
      },
    ]);
  });

  it("reports a 500 from a test run as an error check, ending the job errored with a results file", async () => {
    serveRun(() => json({ message: "boom" }, 500));
    const resultsPath = join(repo.path, "results.json");

    const result = await run(["--repo", repo.path, "--base", "main", "--results", resultsPath]);

    expect(result.exitCode).toBe(1);
    expect(events(result.stdout).at(5)).toEqual({
      ...envelope,
      seq: 5,
      type: "check.result",
      stage: "unit",
      check: { kind: "transform-test", id: String(TEST_ID), label: "Alpha: total adds tax" },
      verdict: "error",
      warnings: [],
      ms: expect.any(Number),
      detail: { error_code: "ci.http-error", status: 500, message: "boom" },
    });
    expect(parseJson(await readFile(resultsPath, "utf8"), z.array(CiEvent))).toEqual(
      events(result.stdout),
    );
  });

  it("writes every row to JSON stdout whatever --max-rows says", async () => {
    serveRun(() => json(MANY_ROWS_RUN));

    const result = await run(["--repo", repo.path, "--base", "main", "--json", "--max-rows", "1"]);

    expect(unitDetail(events(result.stdout))).toEqual(MANY_ROWS_RUN);
  });

  it("shows --max-rows rows of a failed expectation under --format text", async () => {
    serveRun(() => json(MANY_ROWS_RUN));

    const result = await run([
      "--repo",
      repo.path,
      "--base",
      "main",
      "--format",
      "text",
      "--max-rows",
      "1",
    ]);

    expect(result.stdout.split("\n").filter((line) => line.startsWith("          "))).toEqual([
      "          row  id=0",
      "          +3 more",
    ]);
  });

  it("exits 2 for a negative --max-rows", async () => {
    expect((await run(["--repo", repo.path, "--base", "main", "--max-rows", "-1"])).exitCode).toBe(
      2,
    );
  });

  it("stops the unit stage on a rejected credential, ending the job errored with a results file", async () => {
    serveRun(() => json({ message: "Unauthenticated" }, 401));
    const resultsPath = join(repo.path, "results.json");

    const result = await run(["--repo", repo.path, "--base", "main", "--results", resultsPath]);

    expect(result.exitCode).toBe(1);
    expect(lastTwo(result.stdout)).toEqual([
      {
        ...envelope,
        seq: 5,
        type: "stage.end",
        stage: "unit",
        status: "errored",
        stopped: { code: "ci.unauthorized", message: "Unauthenticated" },
        skipped: null,
      },
      {
        ...envelope,
        seq: 6,
        type: "job.end",
        state: "errored",
        counts: { checks: 1, warnings: 0 },
      },
    ]);
    expect(parseJson(await readFile(resultsPath, "utf8"), z.array(CiEvent))).toEqual(
      events(result.stdout),
    );
  });

  it("stops the unit stage on a server without transform testing, exiting 1 rather than 2", async () => {
    serveMetabase({
      properties: { version: { tag: "v1.65.0" }, "token-features": { transforms: true } },
      lint: () => json(CLEAN_LINT_REPORT),
      list: () => json("This API endpoint is only enabled if you have a premium token.", 402),
      run: () => json(PASSED_RUN),
    });

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([result.exitCode, lastTwo(result.stdout)]).toEqual([
      1,
      [
        {
          ...envelope,
          seq: 5,
          type: "stage.end",
          stage: "unit",
          status: "errored",
          stopped: {
            code: "ci.unsupported-server",
            message:
              "This operation requires the 'transforms-testing' premium feature (not enabled on this server).",
          },
          skipped: null,
        },
        {
          ...envelope,
          seq: 6,
          type: "job.end",
          state: "errored",
          counts: { checks: 1, warnings: 0 },
        },
      ],
    ]);
  });

  it("refuses the transform when the instance lists none of the tests the branch holds, ending the job errored", async () => {
    serveMetabase({
      properties: LICENSED,
      lint: () => json(CLEAN_LINT_REPORT),
      list: () => json([]),
      run: () => json(PASSED_RUN),
    });

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect(result.exitCode).toBe(1);
    expect(events(result.stdout).slice(5)).toEqual([
      {
        ...envelope,
        seq: 5,
        type: "check.result",
        stage: "unit",
        check: { kind: "transform-test", id: A, label: "Alpha" },
        verdict: "refused",
        warnings: [],
        ms: expect.any(Number),
        detail: {
          error_code: "ci.no-tests-on-instance",
          message:
            "the branch has a test for this entity, but the Metabase instance lists none, so no test ran; load the branch into it first",
        },
      },
      {
        ...envelope,
        seq: 6,
        type: "stage.end",
        stage: "unit",
        status: "errored",
        stopped: null,
        skipped: null,
      },
      {
        ...envelope,
        seq: 7,
        type: "job.end",
        state: "errored",
        counts: { checks: 2, warnings: 0 },
      },
    ]);
  });

  it("ends both stages and the job errored, not exit 2, when no Metabase credential is configured", async () => {
    delete process.env["MB_URL"];
    delete process.env["MB_API_KEY"];
    serveRun(() => json(PASSED_RUN));

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([result.exitCode, events(result.stdout).slice(2)]).toEqual([
      1,
      [
        {
          ...envelope,
          seq: 2,
          type: "stage.end",
          stage: "lint",
          status: "errored",
          stopped: NO_CREDENTIAL_LINT_STOP,
          skipped: null,
        },
        { ...envelope, seq: 3, type: "stage.start", stage: "unit" },
        {
          ...envelope,
          seq: 4,
          type: "stage.end",
          stage: "unit",
          status: "errored",
          stopped: {
            code: "ci.no-credential",
            message: expect.stringContaining(
              "no Metabase credential, so the tests did not run: Not authenticated for profile",
            ),
          },
          skipped: null,
        },
        {
          ...envelope,
          seq: 5,
          type: "job.end",
          state: "errored",
          counts: { checks: 0, warnings: 0 },
        },
      ],
    ]);
  });

  it.each([
    {
      stdin: "an empty pipe",
      attach: () => pipeIntoStdin(""),
      refusal: "--api-key - read nothing from stdin; pipe the API key in",
    },
    {
      stdin: "a terminal",
      attach: attachTerminalToStdin,
      refusal:
        "--api-key - reads the key from piped stdin, but stdin is a terminal; pipe the key in",
    },
  ])(
    "ends both stages and the job errored, not exit 2, when --api-key - finds $stdin on stdin",
    async ({ attach, refusal }) => {
      delete process.env["MB_API_KEY"];
      serveRun(() => json(PASSED_RUN));
      attach();

      const result = await run(["--repo", repo.path, "--base", "main", "--api-key", "-"]).finally(
        restoreStdin,
      );

      expect([result.exitCode, events(result.stdout).slice(2)]).toEqual([
        1,
        [
          {
            ...envelope,
            seq: 2,
            type: "stage.end",
            stage: "lint",
            status: "errored",
            stopped: {
              code: "ci.no-credential",
              message: `no Metabase credential, so the lint report was not read: ${refusal}`,
            },
            skipped: null,
          },
          { ...envelope, seq: 3, type: "stage.start", stage: "unit" },
          {
            ...envelope,
            seq: 4,
            type: "stage.end",
            stage: "unit",
            status: "errored",
            stopped: {
              code: "ci.no-credential",
              message: `no Metabase credential, so the tests did not run: ${refusal}`,
            },
            skipped: null,
          },
          {
            ...envelope,
            seq: 5,
            type: "job.end",
            state: "errored",
            counts: { checks: 0, warnings: 0 },
          },
        ],
      ]);
    },
  );

  it("skips lint on a server without the lint report, passing the job on its tests", async () => {
    serveMetabase({
      properties: LICENSED,
      lint: () => json("API endpoint does not exist.", 404),
      list: () => json([TEST]),
      run: () => json(PASSED_RUN),
    });

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([result.exitCode, events(result.stdout).slice(1, 3)]).toEqual([
      0,
      [
        { ...envelope, seq: 1, type: "stage.start", stage: "lint" },
        {
          ...envelope,
          seq: 2,
          type: "stage.end",
          stage: "lint",
          status: "passed",
          stopped: null,
          skipped: {
            code: "ci.lint-unsupported",
            message: expect.stringContaining("v66"),
          },
        },
      ],
    ]);
  });

  it("skips lint on a server whose version claims the lint report but does not route it, passing the job", async () => {
    serveMetabase({
      properties: LICENSED_WITH_LINT,
      lint: () => json("API endpoint does not exist.", 404),
      list: () => json([TEST]),
      run: () => json(PASSED_RUN),
    });

    const result = await run(["--repo", repo.path, "--base", "main"]);
    const stream = events(result.stdout);

    expect([result.exitCode, stream.slice(1, 3), stream.at(-1)]).toEqual([
      0,
      [
        { ...envelope, seq: 1, type: "stage.start", stage: "lint" },
        {
          ...envelope,
          seq: 2,
          type: "stage.end",
          stage: "lint",
          status: "passed",
          stopped: null,
          skipped: { code: "ci.lint-unsupported", message: expect.any(String) },
        },
      ],
      { ...envelope, seq: 6, type: "job.end", state: "passed", counts: { checks: 1, warnings: 0 } },
    ]);
  });

  it.each([
    ["an entity", REPORT_MISSING_ENTITY],
    ["a rule", REPORT_MISSING_RULE],
  ])(
    "stops lint on a report whose result names %s the report does not describe, and still runs the tests",
    async (_missing, report) => {
      serveMetabase({
        properties: LICENSED,
        lint: () => json(report),
        list: () => json([TEST]),
        run: () => json(PASSED_RUN),
      });

      const result = await run(["--repo", repo.path, "--base", "main"]);

      expect([result.exitCode, result.stderr, events(result.stdout).slice(2)]).toEqual([
        1,
        expect.stringContaining('"message":"ci job errored"'),
        [
          {
            ...envelope,
            seq: 2,
            type: "stage.end",
            stage: "lint",
            status: "errored",
            stopped: { code: "ci.unreadable-answer", message: expect.any(String) },
            skipped: null,
          },
          { ...envelope, seq: 3, type: "stage.start", stage: "unit" },
          {
            ...envelope,
            seq: 4,
            type: "check.result",
            stage: "unit",
            check: { kind: "transform-test", id: String(TEST_ID), label: "Alpha: total adds tax" },
            verdict: "passed",
            warnings: [],
            ms: expect.any(Number),
            detail: PASSED_RUN,
          },
          {
            ...envelope,
            seq: 5,
            type: "stage.end",
            stage: "unit",
            status: "passed",
            stopped: null,
            skipped: null,
          },
          {
            ...envelope,
            seq: 6,
            type: "job.end",
            state: "errored",
            counts: { checks: 1, warnings: 0 },
          },
        ],
      ]);
    },
  );

  it("passes a branch that adds a transform without a test, reporting no check for it", async () => {
    await repo.git("checkout", "-q", "-b", "untested", "main");
    await repo.put(
      "transforms/a.yaml",
      `name: Alpha\nentity_id: ${A}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    await repo.commitAll("add A without a test");
    serveMetabase({
      properties: LICENSED,
      lint: () => json(CLEAN_LINT_REPORT),
      list: () => json([]),
      run: () => {
        throw new Error("the instance lists no test, so none may run");
      },
    });

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([
      result.exitCode,
      planOf(result.stdout).checked,
      events(result.stdout).slice(4),
    ]).toEqual([
      0,
      [{ type: "transform", entity_id: A, name: "Alpha" }],
      [
        { ...envelope, seq: 4, type: "stage.start", stage: "unit" },
        {
          ...envelope,
          seq: 5,
          type: "stage.end",
          stage: "unit",
          status: "passed",
          stopped: null,
          skipped: null,
        },
        {
          ...envelope,
          seq: 6,
          type: "job.end",
          state: "passed",
          counts: { checks: 1, warnings: 0 },
        },
      ],
    ]);
  });

  it("fails the job on a saved query the instance reports broken, naming the entity and its error", async () => {
    serveMetabase({
      properties: LICENSED,
      lint: () => json(BROKEN_LINT_REPORT),
      list: () => json([TEST]),
      run: () => json(PASSED_RUN),
    });

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([
      result.exitCode,
      events(result.stdout).slice(2, 4),
      events(result.stdout).at(-1),
    ]).toEqual([
      1,
      [
        {
          ...envelope,
          seq: 2,
          type: "check.result",
          stage: "lint",
          check: { kind: "broken-refs", id: BROKEN_CARD_ID, label: 'card "Revenue by day"' },
          verdict: "failed",
          warnings: [],
          ms: 0,
          detail: {
            entity: BROKEN_LINT_REPORT.entities[BROKEN_CARD_ID],
            errors: BROKEN_LINT_REPORT.results,
          },
        },
        {
          ...envelope,
          seq: 3,
          type: "stage.end",
          stage: "lint",
          status: "failed",
          stopped: null,
          skipped: null,
        },
      ],
      { ...envelope, seq: 7, type: "job.end", state: "failed", counts: { checks: 2, warnings: 0 } },
    ]);
  });
});

describe("ci run: a change that touches no content, with no Metabase credential", () => {
  let home: TempConfigHome;
  const envelope = { job: expect.any(String), at: expect.any(String) };

  beforeEach(() => {
    home = setupTempConfigHome();
    delete process.env["MB_URL"];
    delete process.env["MB_API_KEY"];
    delete process.env["MB_PROFILE"];
    process.env["MB_CLI_DISABLE_KEYRING"] = "1";
  });

  afterEach(() => {
    home.cleanup();
  });

  it("runs only the lint stage when the change touches no content file, which stops errored without a credential", async () => {
    await repo.put(
      "transforms/a.yaml",
      `name: Alpha\nentity_id: ${A}\nsource:\n  type: query\ntarget:\n  name: t\nserdes/meta:\n- model: Transform\n`,
    );
    await repo.commitAll("an untested transform on main");
    await repo.git("checkout", "-q", "-b", "feature");
    await repo.put("README.md", "changed\n");
    await repo.commitAll("touch no content file");

    const result = await run(["--repo", repo.path, "--base", "main"]);

    expect([result.exitCode, events(result.stdout).slice(1)]).toEqual([
      1,
      [
        { ...envelope, seq: 1, type: "stage.start", stage: "lint" },
        {
          ...envelope,
          seq: 2,
          type: "stage.end",
          stage: "lint",
          status: "errored",
          stopped: {
            code: "ci.no-credential",
            message: expect.stringContaining(
              "no Metabase credential, so the lint report was not read: Not authenticated",
            ),
          },
          skipped: null,
        },
        {
          ...envelope,
          seq: 3,
          type: "job.end",
          state: "errored",
          counts: { checks: 0, warnings: 1 },
        },
      ],
    ]);
  });
});
