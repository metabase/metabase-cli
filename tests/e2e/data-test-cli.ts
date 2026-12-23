import { expect } from "vitest";

import { DataTestCompact, type DataTestType } from "@metabase/client/domain/data-test";
import { parseJson } from "@metabase/client/json";

import { TestListEnvelope } from "../../packages/cli/src/commands/test/list";
import type { RunCliResult } from "./run-cli";
import { SEEDED } from "./seed/seeded";
import { serverHas } from "./server-gate";

export const EMPTY_TEST_LIST = {
  data: [],
  returned: 0,
  offset: 0,
  total: 0,
  has_more: false,
  next_offset: null,
};

export function testListOf(
  type: DataTestType,
  name: string,
  testId: number,
  targetId: number,
): object {
  return {
    ...EMPTY_TEST_LIST,
    data: [{ test_type: type, id: testId, target_id: targetId, name, description: null }],
    returned: 1,
    total: 1,
  };
}

// What a read in full adds to a test of `type` that has never run, on a database set up to run it. A
// server that checks the database gives every type `can_run` and `database_refusal`; an older one
// gives `can_run` to every type but transforms and actions.
export function neverRunReadKeys(type: DataTestType): object {
  if (serverHas("dataTestsNeedWritableConnection")) {
    return { last_run: null, can_run: true, database_refusal: null };
  }
  if (type === "transform" || type === "action") {
    return { last_run: null };
  }
  return { last_run: null, can_run: true };
}

// 66.4 sends keys that 66.1 to 66.3 leave out, a difference inside one major that no feature tells
// apart. Such a key is held to `expected` where the server sends it, and `toEqual` reads `undefined`
// as absent.
export function whenSent(sent: unknown, expected: unknown): unknown {
  return sent === undefined ? undefined : expected;
}

// The table a segment or measure test on orders names as its subject's.
export const ORDERS_SUBJECT_TABLE = {
  id: SEEDED.tables.orders,
  db_id: SEEDED.warehouseDbId,
  schema: "public",
};

type Mb = (args: string[], stdin?: string) => Promise<RunCliResult>;

export function entityTests(mb: Mb, type: DataTestType) {
  function create(entityId: number, body: object): Promise<RunCliResult> {
    return mb(["test", "create", "--id", `${type}:${entityId}`, "--json"], JSON.stringify(body));
  }

  async function createId(entityId: number, body: object): Promise<number> {
    const test = await create(entityId, body);
    expect(test.exitCode, test.stderr).toBe(0);
    return parseJson(test.stdout, DataTestCompact).id;
  }

  async function list(entityId: number, flags: string[] = []): Promise<unknown> {
    const listed = await mb(["test", "list", "--id", `${type}:${entityId}`, "--json", ...flags]);
    expect(listed.exitCode, listed.stderr).toBe(0);
    return parseJson(listed.stdout, TestListEnvelope);
  }

  return { create, createId, list };
}
