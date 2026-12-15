import { afterEach, beforeAll, describe, expect, it } from "vitest";

import { isTransformRunTerminal } from "@metabase/client/domain/transform";
import { TransformJobCompact } from "@metabase/client/domain/transform-job";
import { parseJson } from "@metabase/client/json";
import { pollUntil } from "@metabase/client/poll";

import { DeleteResult } from "../../packages/cli/src/commands/delete-runtime";
import { TransformJobListEnvelope } from "../../packages/cli/src/commands/transform-job/list";
import {
  TransformJobRunResult,
  type TransformJobRunResultJson,
} from "../../packages/cli/src/commands/transform-job/run";
import { TransformJobActiveResult } from "../../packages/cli/src/commands/transform-job/set-active";
import { TransformJobTransformsEnvelope } from "../../packages/cli/src/commands/transform-job/transforms";
import { TransformRunListEnvelope } from "../../packages/cli/src/commands/transform/runs";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cleanupConfigHome, mkTempConfigHome, runCli } from "./run-cli";
import { cliErrorMessage } from "./cli-error";
import { E2E_BUILTIN_TRANSFORM_JOBS } from "./seed/ids";
import { SEEDED } from "./seed/seeded";
import { requireServer, serverHas } from "./server-gate";

const VALID_CRON = "0 0 0 * * ?";
const SECOND_CRON = "0 0 6 * * ?";
const JOB_NAME = "e2e_job";
const FIRST_USER_JOB_ID = 5;
const HOURLY_JOB_ID = E2E_BUILTIN_TRANSFORM_JOBS.HOURLY;
const DAILY_JOB_ID = E2E_BUILTIN_TRANSFORM_JOBS.DAILY;
const DAILY_TAG_ID = 2;
const JOB_TRANSFORM_NAME = "e2e_job_transform";
const FIRST_JOB_RUN_ID = 1;
const RUN_STARTED_MESSAGE = "Job run started";

// One generation answers every run request with an opaque stub, so it can neither number a run
// nor say whether one started; the other names the run, or reports that nothing started.
const reportsRunId = serverHas("transformJobRunIdIsNumeric");

const STARTED_RUN: TransformJobRunResultJson = {
  message: RUN_STARTED_MESSAGE,
  started: reportsRunId ? true : null,
  run_id: reportsRunId ? FIRST_JOB_RUN_ID : null,
};

const NOTHING_TO_RUN: TransformJobRunResultJson = {
  message: RUN_STARTED_MESSAGE,
  started: reportsRunId ? false : null,
  run_id: null,
};

function requestedRunText(jobId: number): string {
  return `Requested a run of transform job ${jobId}; this server does not say whether one started.`;
}

function startedRunText(jobId: number): string {
  return reportsRunId
    ? `Started transform job ${jobId} as run ${FIRST_JOB_RUN_ID}.`
    : requestedRunText(jobId);
}

function nothingToRunText(jobId: number): string {
  return reportsRunId
    ? `Transform job ${jobId} was not started (already running, or it resolves to no transforms).`
    : requestedRunText(jobId);
}

interface JobTransformNativeQuery {
  type: "native";
  database: number;
  native: { query: string };
}

interface JobTransformBody {
  name: string;
  source: { type: "query"; query: JobTransformNativeQuery };
  target: { type: "table"; database: number; schema: string; name: string };
  tag_ids: number[];
}

const JOB_TRANSFORM_BODY: JobTransformBody = {
  name: JOB_TRANSFORM_NAME,
  source: {
    type: "query",
    query: { type: "native", database: SEEDED.warehouseDbId, native: { query: "SELECT 1 AS one" } },
  },
  target: {
    type: "table",
    database: SEEDED.warehouseDbId,
    schema: "public",
    name: JOB_TRANSFORM_NAME,
  },
  tag_ids: [DAILY_TAG_ID],
};

// One generation provisions the output table's row at creation, so its link is live before any run.
const JOB_TRANSFORM_COMPACT = {
  id: 1,
  name: JOB_TRANSFORM_NAME,
  description: null,
  source_type: "native",
  target_db_id: SEEDED.warehouseDbId,
  target: {
    type: "table",
    database: SEEDED.warehouseDbId,
    schema: "public",
    name: JOB_TRANSFORM_NAME,
  },
  target_table_id: serverHas("transformTargetTableLinkedOnCreate") ? expect.any(Number) : null,
} as const;

const hasActivation = serverHas("transformJobActivation");
const ACTIVE = { active: hasActivation ? true : null };

// One generation starts the built-in jobs that no transform uses inactive.
const builtInsStartInactive = serverHas("builtInTransformJobsStartInactive");
const BUILT_IN_ACTIVE = { active: hasActivation ? !builtInsStartInactive : null };

const BUILT_IN_JOBS = [
  {
    ...BUILT_IN_ACTIVE,
    id: 1,
    name: "Hourly job",
    description: "Executes transforms tagged with 'hourly' every hour",
    schedule: "0 0 * * * ? *",
    ui_display_type: "cron/builder",
    built_in_type: "hourly",
  },
  {
    ...BUILT_IN_ACTIVE,
    id: 2,
    name: "Daily job",
    description: "Executes transforms tagged with 'daily' once per day",
    schedule: "0 0 0 * * ? *",
    ui_display_type: "cron/builder",
    built_in_type: "daily",
  },
  {
    ...BUILT_IN_ACTIVE,
    id: 3,
    name: "Weekly job",
    description: "Executes transforms tagged with 'weekly' once per week",
    schedule: "0 0 0 ? * 1 *",
    ui_display_type: "cron/builder",
    built_in_type: "weekly",
  },
  {
    ...BUILT_IN_ACTIVE,
    id: 4,
    name: "Monthly job",
    description: "Executes transforms tagged with 'monthly' once per month",
    schedule: "0 0 0 1 * ? *",
    ui_display_type: "cron/builder",
    built_in_type: "monthly",
  },
] as const;

const USER_JOB_COMPACT = {
  ...ACTIVE,
  id: FIRST_USER_JOB_ID,
  name: JOB_NAME,
  description: null,
  schedule: VALID_CRON,
  ui_display_type: "cron/raw",
  built_in_type: null,
} as const;

interface JobBody {
  name: string;
  schedule: string;
  ui_display_type?: "cron/raw" | "cron/builder";
}

const JOB_BODY: JobBody = {
  name: JOB_NAME,
  schedule: VALID_CRON,
};

const skipReason = requireServer("transform-job › transform-job e2e", ["transforms"]);
const setActiveSkipReason = requireServer("transform-job › set-active", ["transformJobActivation"]);

describe.skipIf(skipReason !== null)("transform-job e2e", () => {
  let bootstrap: E2EBootstrap;
  const tempDirs: string[] = [];

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map(cleanupConfigHome));
  });

  async function makeIsolatedConfigHome(): Promise<string> {
    const dir = await mkTempConfigHome();
    tempDirs.push(dir);
    return dir;
  }

  function authEnv(): Record<string, string> {
    return {
      MB_URL: bootstrap.baseUrl,
      MB_API_KEY: bootstrap.adminApiKey,
    };
  }

  async function createSeedJob(): Promise<TransformJobCompact> {
    const result = await runCli({
      args: ["transform-job", "create", "--json"],
      stdin: JSON.stringify(JOB_BODY),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    const created = parseJson(result.stdout, TransformJobCompact);
    expect(created).toEqual(USER_JOB_COMPACT);
    return created;
  }

  it("list returns the four built-in jobs and the just-created user job", async () => {
    await createSeedJob();

    const result = await runCli({
      args: ["transform-job", "list", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    const envelope = parseJson(result.stdout, TransformJobListEnvelope);
    expect({
      ...envelope,
      data: [...envelope.data].toSorted((left, right) => left.id - right.id),
    }).toEqual({
      data: [...BUILT_IN_JOBS, USER_JOB_COMPACT],
      returned: BUILT_IN_JOBS.length + 1,
      offset: 0,
      total: BUILT_IN_JOBS.length + 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("create + get round-trip returns the same job by id", async () => {
    await createSeedJob();

    const result = await runCli({
      args: ["transform-job", "get", String(FIRST_USER_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });

    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, TransformJobCompact)).toEqual(USER_JOB_COMPACT);
  });

  it("update changes the schedule and the change is visible via get", async () => {
    await createSeedJob();

    const updateResult = await runCli({
      args: ["transform-job", "update", String(FIRST_USER_JOB_ID), "--json"],
      stdin: JSON.stringify({ schedule: SECOND_CRON }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(updateResult.exitCode, updateResult.stderr).toBe(0);
    expect(parseJson(updateResult.stdout, TransformJobCompact)).toEqual({
      ...USER_JOB_COMPACT,
      schedule: SECOND_CRON,
    });

    const getResult = await runCli({
      args: ["transform-job", "get", String(FIRST_USER_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(getResult.exitCode, getResult.stderr).toBe(0);
    expect(parseJson(getResult.stdout, TransformJobCompact)).toEqual({
      ...USER_JOB_COMPACT,
      schedule: SECOND_CRON,
    });
  });

  it("delete --yes removes the job; subsequent get returns 404", async () => {
    await createSeedJob();

    const deleteResult = await runCli({
      args: ["transform-job", "delete", String(FIRST_USER_JOB_ID), "--yes", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(deleteResult.exitCode, deleteResult.stderr).toBe(0);
    expect(parseJson(deleteResult.stdout, DeleteResult)).toEqual({
      deleted: true,
      aborted: false,
      id: FIRST_USER_JOB_ID,
    });

    const getResult = await runCli({
      args: ["transform-job", "get", String(FIRST_USER_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(getResult.exitCode).toBe(1);
    expect(cliErrorMessage(getResult.stderr)).toBe(
      `Not found: GET /api/transform-job/${FIRST_USER_JOB_ID}.`,
    );
  });

  it("create with body missing required schedule fails on Zod validation", async () => {
    const result = await runCli({
      args: ["transform-job", "create", "--json"],
      stdin: JSON.stringify({ name: "missing-schedule" }),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe(
      "request body: value did not match expected schema\n  /schedule: Invalid input: expected string, received undefined",
    );
    expect(result.stdout).toBe("");
  });

  it("get with a non-integer id fails fast with ConfigError", async () => {
    const result = await runCli({
      args: ["transform-job", "get", "abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid id: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("get against a missing id surfaces a 404 HttpError", async () => {
    const result = await runCli({
      args: ["transform-job", "get", "9999999", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe("Not found: GET /api/transform-job/9999999.");
  });

  it("delete without --yes refuses in non-TTY and exits 2 (explicit confirmation required)", async () => {
    const result = await runCli({
      args: ["transform-job", "delete", String(FIRST_USER_JOB_ID), "--json"],
      stdin: "",
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe(
      `refusing to delete ${FIRST_USER_JOB_ID} without confirmation — pass --yes to proceed non-interactively`,
    );
    expect(result.stdout).toBe("");
  });

  async function createJobTransform(): Promise<void> {
    const result = await runCli({
      args: ["transform", "create", "--json"],
      stdin: JSON.stringify(JOB_TRANSFORM_BODY),
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
  }

  // A run outlives the test that starts it unless the test waits. One that finishes after the next
  // test's restore links its output table to the transform that test creates under the same id.
  async function waitForJobTransformRun(): Promise<void> {
    const configHome = await makeIsolatedConfigHome();
    await pollUntil(
      async () => {
        const result = await runCli({
          args: ["transform", "runs", "--transform-id", String(JOB_TRANSFORM_COMPACT.id), "--json"],
          configHome,
          env: authEnv(),
        });
        expect(result.exitCode, result.stderr).toBe(0);
        return parseJson(result.stdout, TransformRunListEnvelope);
      },
      (runs) =>
        runs.data.length > 0 && runs.data.every((run) => isTransformRunTerminal(run.status)),
      { intervalMs: 500, timeoutMs: 60_000 },
    );
  }

  it("run starts a job that resolves to transforms", async () => {
    await createJobTransform();

    const result = await runCli({
      args: ["transform-job", "run", String(DAILY_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, TransformJobRunResult)).toEqual(STARTED_RUN);
    await waitForJobTransformRun();
  });

  it("run --force-refresh starts a job that resolves to transforms", async () => {
    await createJobTransform();

    const result = await runCli({
      args: ["transform-job", "run", String(DAILY_JOB_ID), "--force-refresh", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, TransformJobRunResult)).toEqual(STARTED_RUN);
    await waitForJobTransformRun();
  });

  it("run reports a job that resolves to no transforms", async () => {
    const result = await runCli({
      args: ["transform-job", "run", String(HOURLY_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, TransformJobRunResult)).toEqual(NOTHING_TO_RUN);
  });

  it("run in text names the run it started", async () => {
    await createJobTransform();

    const result = await runCli({
      args: ["transform-job", "run", String(DAILY_JOB_ID), "--format", "text"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(startedRunText(DAILY_JOB_ID));
    await waitForJobTransformRun();
  });

  it("run in text says whether a job with no transforms started", async () => {
    const result = await runCli({
      args: ["transform-job", "run", String(HOURLY_JOB_ID), "--format", "text"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.stdout).toBe(nothingToRunText(HOURLY_JOB_ID));
  });

  it("run with a non-integer id fails fast with ConfigError", async () => {
    const result = await runCli({
      args: ["transform-job", "run", "abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid id: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("run against a missing id surfaces a 404 HttpError", async () => {
    const result = await runCli({
      args: ["transform-job", "run", "9999999", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe("Not found: POST /api/transform-job/9999999/run.");
  });

  it("transforms lists the transforms a job resolves to by tag", async () => {
    await createJobTransform();

    const result = await runCli({
      args: ["transform-job", "transforms", String(DAILY_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, TransformJobTransformsEnvelope)).toEqual({
      data: [JOB_TRANSFORM_COMPACT],
      returned: 1,
      offset: 0,
      total: 1,
      has_more: false,
      next_offset: null,
    });
  });

  it("transforms is empty for a job with no tagged transforms", async () => {
    const result = await runCli({
      args: ["transform-job", "transforms", String(HOURLY_JOB_ID), "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(parseJson(result.stdout, TransformJobTransformsEnvelope)).toEqual({
      data: [],
      returned: 0,
      offset: 0,
      total: 0,
      has_more: false,
      next_offset: null,
    });
  });

  it("transforms with a non-integer id fails fast with ConfigError", async () => {
    const result = await runCli({
      args: ["transform-job", "transforms", "abc", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(2);
    expect(cliErrorMessage(result.stderr)).toBe('invalid id: "abc" (expected integer)');
    expect(result.stdout).toBe("");
  });

  it("transforms against a missing id surfaces a 404 HttpError", async () => {
    const result = await runCli({
      args: ["transform-job", "transforms", "9999999", "--json"],
      configHome: await makeIsolatedConfigHome(),
      env: authEnv(),
    });
    expect(result.exitCode).toBe(1);
    expect(cliErrorMessage(result.stderr)).toBe(
      "Not found: GET /api/transform-job/9999999/transforms.",
    );
  });

  describe.skipIf(setActiveSkipReason !== null)("set-active", () => {
    it("set-active false deactivates every job", async () => {
      const activated = await runCli({
        args: ["transform-job", "set-active", "true", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(activated.exitCode, activated.stderr).toBe(0);

      const result = await runCli({
        args: ["transform-job", "set-active", "false", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(parseJson(result.stdout, TransformJobActiveResult)).toEqual({
        updated: BUILT_IN_JOBS.length,
        failed: 0,
      });

      const listResult = await runCli({
        args: ["transform-job", "list", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(listResult.exitCode, listResult.stderr).toBe(0);
      const listed = parseJson(listResult.stdout, TransformJobListEnvelope);
      // Deactivating is an update, and the server's first update to a built-in job drops
      // `built_in_type` so the name and description stop being re-translated.
      expect([...listed.data].toSorted((left, right) => left.id - right.id)).toEqual(
        BUILT_IN_JOBS.map((job) => Object.assign({}, job, { active: false, built_in_type: null })),
      );
    });

    it("set-active true activates every inactive job, then is a no-op", async () => {
      const first = await runCli({
        args: ["transform-job", "set-active", "true", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(first.exitCode, first.stderr).toBe(0);
      expect(parseJson(first.stdout, TransformJobActiveResult)).toEqual({
        updated: builtInsStartInactive ? BUILT_IN_JOBS.length : 0,
        failed: 0,
      });

      const second = await runCli({
        args: ["transform-job", "set-active", "true", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(second.exitCode, second.stderr).toBe(0);
      expect(parseJson(second.stdout, TransformJobActiveResult)).toEqual({
        updated: 0,
        failed: 0,
      });
    });

    it("set-active with an invalid value fails fast with ConfigError", async () => {
      const result = await runCli({
        args: ["transform-job", "set-active", "maybe", "--json"],
        configHome: await makeIsolatedConfigHome(),
        env: authEnv(),
      });
      expect(result.exitCode).toBe(2);
      expect(cliErrorMessage(result.stderr)).toBe(
        'invalid active: "maybe" (expected one of: true, false)',
      );
      expect(result.stdout).toBe("");
    });
  });
});
