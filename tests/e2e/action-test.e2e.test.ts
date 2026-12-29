import { beforeAll, describe, expect, it } from "vitest";

import { DataActionCompact } from "@metabase/client/domain/data-action";
import {
  DATA_TEST_SCHEMAS,
  DataTestCompact,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";
import { TestSuiteCompact, TestSuiteRun } from "@metabase/client/domain/test-suite";
import { parseJson } from "@metabase/client/json";

import { TestListEnvelope } from "../../packages/cli/src/commands/test/list";
import {
  allowActionTests,
  ONE_RENAMED_RESULT,
  ONE_RENAMED_TEST,
  RENAME_CUSTOMER_ACTION,
  RENAME_PARAMETERS,
} from "./action-test-fixtures";
import { readBootstrap, type E2EBootstrap } from "./bootstrap-data";
import { cliErrorCategory, cliErrorMessage } from "./cli-error";
import { neverRunReadKeys } from "./data-test-cli";
import { type RunCliResult, runCliAsAdmin } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireServer, runsRelease } from "./server-gate";
import { updateWarehouse } from "./warehouse-connections";

const skipReason = requireServer("test › action tests", ["actionTests", "testSuites"]);

const EMPTY_LIST = {
  data: [],
  returned: 0,
  offset: 0,
  total: 0,
  has_more: false,
  next_offset: null,
};

// 66.1 to 66.3.1 open this message with "Data tests" and later servers with "Action tests", a
// difference inside one major that no feature tells apart, so a release is held to the rest of it.
const NO_WRITABLE_CONNECTION = runsRelease()
  ? " tests on this database require a writable connection."
  : "Action tests on this database require a writable connection.";
const NO_WRITABLE_CONNECTION_CODE = "action-test.shared-write-login";

function listOf(testId: number, actionId: number): object {
  return {
    ...EMPTY_LIST,
    data: [
      {
        test_type: "action",
        id: testId,
        target_id: actionId,
        name: "renames one customer",
        description: null,
      },
    ],
    returned: 1,
    total: 1,
  };
}

function savedTest(testId: number, actionId: number): object {
  return {
    ...ONE_RENAMED_TEST,
    id: testId,
    entity_id: expect.any(String),
    action_id: actionId,
    creator_id: expect.any(Number),
    description: null,
    now: null,
    created_at: expect.any(String),
    updated_at: expect.any(String),
  };
}

describe.skipIf(skipReason !== null)("test e2e, action tests", () => {
  let bootstrap: E2EBootstrap;

  beforeAll(async () => {
    bootstrap = await readBootstrap();
  });

  function mb(args: string[], stdin?: string): Promise<RunCliResult> {
    return runCliAsAdmin(bootstrap, args, stdin);
  }

  async function createAction(): Promise<number> {
    const action = await mb(
      ["data-action", "create", "--json"],
      JSON.stringify(RENAME_CUSTOMER_ACTION),
    );
    expect(action.exitCode, action.stderr).toBe(0);
    return parseJson(action.stdout, DataActionCompact).id;
  }

  async function createTestableAction(): Promise<number> {
    await allowActionTests(bootstrap);
    return createAction();
  }

  async function createTest(actionId: number, body: object): Promise<RunCliResult> {
    return mb(["test", "create", "--id", `action:${actionId}`, "--json"], JSON.stringify(body));
  }

  async function createActionTest(actionId: number): Promise<number> {
    const test = await createTest(actionId, ONE_RENAMED_TEST);
    expect(test.exitCode, test.stderr).toBe(0);
    return parseJson(test.stdout, DataTestCompact).id;
  }

  async function listTests(actionId: number, flags: string[] = []): Promise<unknown> {
    const list = await mb(["test", "list", "--id", `action:${actionId}`, "--json", ...flags]);
    expect(list.exitCode, list.stderr).toBe(0);
    return parseJson(list.stdout, TestListEnvelope);
  }

  it("creates an action test and lists it under its action", async () => {
    const actionId = await createTestableAction();
    const testId = await createActionTest(actionId);

    expect(await listTests(actionId)).toEqual(listOf(testId, actionId));
  });

  it("gets an action test in full, with its parameter values and no run yet", async () => {
    const actionId = await createTestableAction();
    const testId = await createActionTest(actionId);

    const get = await mb(["test", "get", "--id", `action-test:${testId}`, "--full", "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    expect(parseJson(get.stdout, DATA_TEST_SCHEMAS.action)).toEqual({
      ...savedTest(testId, actionId),
      ...neverRunReadKeys("action"),
    });
  });

  it("updates the parameter values alone, taking the null `now` a get prints", async () => {
    const actionId = await createTestableAction();
    const testId = await createActionTest(actionId);
    const parameters = { customer_id: 2, full_name: "Grace Hopper" };

    const update = await mb(
      ["test", "update", "--id", `action-test:${testId}`, "--full", "--json"],
      JSON.stringify({ parameters, now: null }),
    );

    expect(update.exitCode, update.stderr).toBe(0);
    expect(parseJson(update.stdout, DATA_TEST_SCHEMAS.action)).toEqual({
      ...savedTest(testId, actionId),
      parameters,
    });
  });

  it("runs an action on its fixtures with the test's parameter values", async () => {
    const testId = await createActionTest(await createTestableAction());

    const run = await mb(["test", "run", "--id", `action-test:${testId}`, "--json"]);

    expect(run.exitCode, run.stderr).toBe(0);
    const result = parseJson(run.stdout, DataTestRunResult);
    expect(result).toEqual({
      status: "passed",
      expectations: [ONE_RENAMED_RESULT],
      tables: expect.any(Object),
    });
    expect(Object.values(result.tables)).toEqual(["public.customers"]);
  });

  it.each([
    [
      "the table the action modifies has no input",
      { ...ONE_RENAMED_TEST, inputs: [] },
      "The query under test reads or modifies table(s) with no declared test input: public.customers. Add an input for each.",
    ],
    [
      "an `equals` expectation compares the output an action lacks",
      {
        ...ONE_RENAMED_TEST,
        expectations: [
          {
            type: "equals",
            name: "both customers",
            format: "rows",
            columns: [{ name: "id", cast_type: "INTEGER" }],
            rows: [{ id: 1 }, { id: 2 }],
          },
        ],
      },
      'Expectation "both customers" compares the output of the query under test, which modifies existing tables and has no output. Use an `empty` expectation whose SQL reads the tables the query under test modifies.',
    ],
  ])("refuses to create an action test when %s, saving nothing", async (_case, body, message) => {
    const actionId = await createTestableAction();

    const create = await createTest(actionId, body);

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toBe(message);
    expect(await listTests(actionId)).toEqual(EMPTY_LIST);
  });

  it("refuses a value for a parameter the action lacks, saving nothing", async () => {
    const actionId = await createTestableAction();

    const create = await createTest(actionId, {
      ...ONE_RENAMED_TEST,
      parameters: { ...RENAME_PARAMETERS, colour: "red" },
    });

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toContain(
      'The test\'s parameter values do not fit the action: No destination parameter found for #{"colour"}.',
    );
    expect(await listTests(actionId)).toEqual(EMPTY_LIST);
  });

  async function dropWritableConnection(): Promise<void> {
    await updateWarehouse(bootstrap, { write_data_details: null });
  }

  it("refuses to create an action test on a database with no writable connection", async () => {
    await dropWritableConnection();
    const enabled = await mb(["db", "set-data-actions", String(SEEDED.warehouseDbId), "true"]);
    expect(enabled.exitCode, enabled.stderr).toBe(0);
    const actionId = await createAction();

    const create = await createTest(actionId, ONE_RENAMED_TEST);

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toContain(NO_WRITABLE_CONNECTION);
    expect(await listTests(actionId)).toEqual(EMPTY_LIST);
  });

  it("reads a test on a database without a writable connection as one that cannot run, with the refusal every run of it gets", async () => {
    const actionId = await createTestableAction();
    const testId = await createActionTest(actionId);
    await dropWritableConnection();

    const get = await mb(["test", "get", "--id", `action-test:${testId}`, "--full", "--json"]);

    expect(get.exitCode, get.stderr).toBe(0);
    expect(parseJson(get.stdout, DATA_TEST_SCHEMAS.action)).toEqual({
      ...savedTest(testId, actionId),
      last_run: null,
      can_run: false,
      database_refusal: {
        message: expect.stringContaining(NO_WRITABLE_CONNECTION),
        error_code: NO_WRITABLE_CONNECTION_CODE,
        database_id: SEEDED.warehouseDbId,
      },
    });
  });

  it("refuses a run on a database without a writable connection with the server's message", async () => {
    const testId = await createActionTest(await createTestableAction());
    await dropWritableConnection();

    const run = await mb(["test", "run", "--id", `action-test:${testId}`, "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorCategory(run.stderr)).toBe("http");
    expect(cliErrorMessage(run.stderr)).toContain(NO_WRITABLE_CONNECTION);
  });

  it("refuses an update to a test's parameters on a database without a writable connection with the server's message", async () => {
    const testId = await createActionTest(await createTestableAction());
    await dropWritableConnection();

    const update = await mb(
      ["test", "update", "--id", `action-test:${testId}`, "--json"],
      JSON.stringify({ parameters: { customer_id: 2, full_name: "Grace Hopper" } }),
    );

    expect(update.exitCode).toBe(1);
    expect(cliErrorCategory(update.stderr)).toBe("http");
    expect(cliErrorMessage(update.stderr)).toContain(NO_WRITABLE_CONNECTION);
  });

  it("reports a suite member on a database without a writable connection as refused, with the code and message its own run gets", async () => {
    const testId = await createActionTest(await createTestableAction());
    const created = await mb(
      ["test-suite", "create", "--json"],
      JSON.stringify({ name: "renames", members: [{ test_type: "action", test_id: testId }] }),
    );
    expect(created.exitCode, created.stderr).toBe(0);
    const suiteId = parseJson(created.stdout, TestSuiteCompact).id;
    await dropWritableConnection();

    const run = await mb(["test-suite", "run", "--id", String(suiteId), "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe(`test suite ${suiteId} failed`);
    expect(parseJson(run.stdout, TestSuiteRun)).toEqual({
      id: expect.any(Number),
      suite_id: suiteId,
      status: "failed",
      members: [
        {
          test_type: "action",
          test_entity_id: expect.any(String),
          position: 0,
          test_id: testId,
          name: ONE_RENAMED_TEST.name,
          status: "refused",
          error: {
            error_code: NO_WRITABLE_CONNECTION_CODE,
            message: expect.stringContaining(NO_WRITABLE_CONNECTION),
          },
        },
      ],
    });
  });

  it("hides an archived action's tests unless --include-archived, and refuses to run them", async () => {
    const actionId = await createTestableAction();
    const testId = await createActionTest(actionId);
    const archived = await mb(["data-action", "archive", String(actionId), "--json"]);
    expect(archived.exitCode, archived.stderr).toBe(0);

    expect(await listTests(actionId)).toEqual(EMPTY_LIST);
    expect(await listTests(actionId, ["--include-archived"])).toEqual(listOf(testId, actionId));

    const run = await mb(["test", "run", "--id", `action-test:${testId}`, "--json"]);

    expect(run.exitCode).toBe(1);
    expect(cliErrorMessage(run.stderr)).toBe("The action is archived. Restore it to test it.");
  });
});
