import { describe, expect, it } from "vitest";

import { DataTestAdhocRun, isAdhocFileResult } from "./data-test";

describe("isAdhocFileResult", () => {
  it("takes a missing test for a file result only when it names its subject", () => {
    const missing = {
      entity_id: "testKept000000000001",
      file: "collections/main/transforms/orders/kept.yaml",
      status: "missing",
      error: { message: "No transform transformOrders000001 in the archive or on the instance" },
    };
    const run = DataTestAdhocRun.parse({ status: "failed", results: [missing] });

    expect(run.results.map(isAdhocFileResult)).toEqual([false]);
  });
});
