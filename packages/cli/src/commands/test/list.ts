import { DATA_TEST_TYPES, DataTestType, testedEntityId } from "@metabase/client/domain/data-test";

import { type AnyTest, isUnsupportedTestType } from "../../core/data-test";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { type ListedTest, TestListItem, testListItemView } from "../../output/views/data-test";
import { windowList } from "../../output/window";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { parseEntityRef, parseTypeFlag } from "../test-ref";
import { defineMetabaseCommand } from "../runtime";
import { ENTITY_REF_FORM } from "./ref-forms";

// The types whose list leaves out the tests of an archived entity unless asked.
const ARCHIVABLE_TYPES: readonly DataTestType[] = ["card", "segment", "measure", "action"];

function isArchivable(type: DataTestType): boolean {
  return ARCHIVABLE_TYPES.includes(type);
}

function listedTest(type: DataTestType, targetId: number, test: AnyTest): ListedTest {
  return { test_type: type, target_id: targetId, ...test };
}

export const TestListEnvelope = listEnvelopeSchema(TestListItem);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List data tests of every type" },
  details:
    "One row per test, with its `test_type` and the id of the entity it tests as `target_id`; `<type>-test:<id>`, with the row's `test_type` and `id`, names the test to `get`, `update`, `delete`, `run` and `runs`. Without --id or --type, a type the server is too old to test is left out, and a server that cannot test transforms fails the list.",
  requires: ["dataTest.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "string", description: `Only the tests of this entity, as ${ENTITY_REF_FORM}` },
    type: {
      type: "string",
      description: `Only tests of this type: ${DATA_TEST_TYPES.join(", ")}`,
    },
    "include-archived": {
      type: "boolean",
      description: `Also list the tests of archived entities (${ARCHIVABLE_TYPES.join(", ")} tests only)`,
    },
  },
  outputSchema: TestListEnvelope,
  examples: [
    "mb test list",
    "mb test list --id transform:5",
    "mb test list --type segment --include-archived --json",
  ],
  async run({ args, ctx, getClient }) {
    const entity = args.id === undefined ? null : parseEntityRef(args.id);
    const onlyType = parseTypeFlag(args.type, args.id, entity);
    const includeArchived = args["include-archived"] === true;
    const named = entity?.type ?? onlyType;
    if (includeArchived && named !== null && !isArchivable(named)) {
      throw new CodedConfigError(
        "usage.conflicting-flags",
        `--include-archived does not apply to ${named} tests, only to these types: ${ARCHIVABLE_TYPES.join(", ")}`,
      );
    }
    const client = await getClient();
    async function testsOf<T extends DataTestType>(
      type: T,
      entityId: number | null,
    ): Promise<ListedTest[]> {
      const params = includeArchived && isArchivable(type) ? { "include-archived": true } : {};
      const { data } = await client.dataTest.list(type, entityId, params, {
        signal: interruptSignal,
      });
      return data.map((test) => listedTest(type, testedEntityId(type, test), test));
    }

    async function testsOfEveryType(): Promise<ListedTest[]> {
      const lists = await Promise.all(
        DATA_TEST_TYPES.map(async (type) => {
          try {
            return await testsOf(type, null);
          } catch (error) {
            if (isUnsupportedTestType(type, error)) {
              return [];
            }
            throw error;
          }
        }),
      );
      return lists.flat();
    }
    function listed(): Promise<ListedTest[]> {
      if (entity !== null) {
        return testsOf(entity.type, entity.id);
      }
      return onlyType === null ? testsOfEveryType() : testsOf(onlyType, null);
    }
    const items = await listed();
    renderList(windowList(items, ctx.range), testListItemView, ctx);
  },
});
