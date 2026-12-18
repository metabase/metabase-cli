import { z } from "zod";

import {
  DataTestAdhocRun,
  DataTestCompact,
  DataTestRunResult,
  DataTestType,
} from "@metabase/client/domain/data-test";

import type { AnyTest } from "../../core/data-test";
import type { ResourceView } from "../view";

export const anyTestView: ResourceView<AnyTest> = {
  compactPick: DataTestCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "name", label: "Name" },
    { key: "description", label: "Description" },
    { key: "now", label: "Now" },
  ],
};

// One row per test whatever its type, with the entity it tests under one name.
export const TestListItem = z
  .object({
    test_type: DataTestType,
    id: z.number().int(),
    target_id: z.number().int(),
    name: z.string(),
    description: z.string().nullable(),
  })
  .strip();
export type TestListItem = z.infer<typeof TestListItem>;

export type ListedTest = AnyTest & Pick<TestListItem, "test_type" | "target_id">;

export const testListItemView: ResourceView<ListedTest> = {
  compactPick: TestListItem,
  tableColumns: [
    { key: "test_type", label: "Type" },
    { key: "id", label: "ID" },
    { key: "target_id", label: "Entity" },
    { key: "name", label: "Name" },
    { key: "description", label: "Description" },
  ],
};

export const testRunResultView: ResourceView<DataTestRunResult> = {
  compactPick: DataTestRunResult,
  tableColumns: [{ key: "status", label: "Status" }],
};

export const adhocRunView: ResourceView<DataTestAdhocRun> = {
  compactPick: DataTestAdhocRun,
  tableColumns: [{ key: "status", label: "Status" }],
};
