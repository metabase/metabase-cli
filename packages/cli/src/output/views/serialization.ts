import { SerializationLintReport } from "@metabase/client/domain/serialization";

import type { ResourceView } from "../view";

export const serializationLintReportView: ResourceView<SerializationLintReport> = {
  compactPick: SerializationLintReport,
  tableColumns: [{ key: "status", label: "Status" }],
};
