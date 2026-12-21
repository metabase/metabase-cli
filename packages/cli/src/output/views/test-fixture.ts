import { type TestFixture, TestFixtureCompact } from "@metabase/client/domain/test-fixture";

import type { ResourceView } from "../view";

export const testFixtureView: ResourceView<TestFixture> = {
  compactPick: TestFixtureCompact,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "entity_id", label: "Entity ID" },
    { key: "name", label: "Name" },
    { key: "columns", label: "Columns", value: (fixture) => fixture.columns.length },
  ],
};
