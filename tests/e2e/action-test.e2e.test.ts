import { beforeAll, describe, expect, it } from "vitest";

import { DataActionCompact } from "@metabase/client/domain/data-action";
import {
  DATA_TEST_SCHEMAS,
  DataTestCompact,
  DataTestRunResult,
} from "@metabase/client/domain/data-test";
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
import { cliErrorMessage } from "./cli-error";
import { neverRunReadKeys } from "./data-test-cli";
import { type RunCliResult, runCliAsAdmin } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { requireServer, serverHas } from "./server-gate";
import { updateWarehouse } from "./warehouse-connections";

const skipReason = requireServer("test › action tests", ["actionTests"]);

const EMPTY_LIST = {
  data: [],
  returned: 0,
  offset: 0,
  total: 0,
  has_more: false,
  next_offset: null,
};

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

  it("refuses to create an action test on a database with no writable connection", async () => {
    await updateWarehouse(bootstrap, { write_data_details: null });
    const enabled = await mb(["db", "set-data-actions", String(SEEDED.warehouseDbId), "true"]);
    expect(enabled.exitCode, enabled.stderr).toBe(0);
    const actionId = await createAction();

    const create = await createTest(actionId, ONE_RENAMED_TEST);

    expect(create.exitCode).toBe(1);
    expect(cliErrorMessage(create.stderr)).toBe(
      serverHas("dataTestsNeedWritableConnection")
        ? "Data tests on this database require a writable connection."
        : "A test of a query that modifies tables needs a writable connection on the database. Without one, the query writes through the connection that its tests run on.",
    );
    expect(await listTests(actionId)).toEqual(EMPTY_LIST);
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
