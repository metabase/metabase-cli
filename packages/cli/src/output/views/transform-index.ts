import {
  type TransformIndex,
  TransformIndexCompact,
} from "@metabase/client/domain/transform-index";

import { MALFORMED_CELL } from "../table";
import type { ResourceView } from "../view";

export const transformIndexView: ResourceView<TransformIndex> = {
  compactPick: TransformIndexCompact,
  tableColumns: [
    { key: "name", label: "Name" },
    { key: "kind", label: "Kind" },
    { key: "key_columns", label: "Columns", format: formatColumns },
    { key: "is_unique", label: "Unique" },
    { key: "metabase_managed", label: "Managed" },
    { key: "present_in_warehouse", label: "In warehouse" },
    { key: "request", label: "Request", format: formatRequest },
  ],
};

function formatColumns(value: unknown): string {
  const parsed = TransformIndexCompact.shape.key_columns.safeParse(value);

  if (!parsed.success) {
    return MALFORMED_CELL;
  }

  return parsed.data.join(", ");
}

function formatRequest(value: unknown): string {
  const parsed = TransformIndexCompact.shape.request.safeParse(value);

  if (!parsed.success) {
    return MALFORMED_CELL;
  }

  const request = parsed.data;

  // An index Metabase does not manage carries no request at all.
  if (request === undefined) {
    return "";
  }

  return `${request.id} (${request.status})`;
}
