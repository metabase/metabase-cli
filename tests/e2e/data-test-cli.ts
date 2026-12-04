import { expect } from "vitest";

import { DataTestCompact, type DataTestType } from "@metabase/client/domain/data-test";
import { parseJson } from "@metabase/client/json";

import { TestListEnvelope } from "../../packages/cli/src/commands/test/list";
import type { RunCliResult } from "./run-cli";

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
