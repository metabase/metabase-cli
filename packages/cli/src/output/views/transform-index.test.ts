import { describe, expect, it } from "vitest";

import type { TransformIndex } from "@metabase/client/domain/transform-index";

import { MALFORMED_CELL } from "../table";
import { transformIndexView } from "./transform-index";

function renderCell(key: keyof TransformIndex & string, value: unknown): string {
  const column = transformIndexView.tableColumns.find((candidate) => candidate.key === key);
  if (column?.format === undefined) {
    throw new Error(`transformIndexView declares no formatter for "${key}"`);
  }
  return column.format(value);
}

describe("transformIndexView columns cell", () => {
  it("renders the key columns in index order, comma-separated", () => {
    expect(renderCell("key_columns", ["created_at", "id"])).toBe("created_at, id");
  });

  it("marks a value that is not a list of column names as malformed", () => {
    expect(renderCell("key_columns", "created_at")).toBe(MALFORMED_CELL);
  });
});

describe("transformIndexView request cell", () => {
  it("renders a managed index's request as its id and build status", () => {
    expect(
      renderCell("request", {
        id: 3,
        transform_id: 7,
        index_name: "orders_created_at_idx",
        status: "create-pending",
        error_message: null,
      }),
    ).toBe("3 (create-pending)");
  });

  it("leaves the cell blank for an index Metabase does not manage", () => {
    expect(renderCell("request", undefined)).toBe("");
  });

  // A status this Metabase reports and the CLI does not know misses the closed enum. Blanking the
  // cell would read as "Metabase does not manage this index".
  it("marks a request whose status the CLI does not know as malformed", () => {
    expect(
      renderCell("request", {
        id: 3,
        transform_id: 7,
        index_name: "orders_created_at_idx",
        status: "queued",
        error_message: null,
      }),
    ).toBe(MALFORMED_CELL);
  });
});
