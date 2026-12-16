import { describe, expect, it } from "vitest";

import type { SerializationLintReport } from "@metabase/client/domain/serialization";

import { serializationCheckFailure, serializationLintLines } from "./serialization-lint";

const PASSED: SerializationLintReport = {
  status: "passed",
  summary: { errors: 0, warnings: 0, files: 1 },
  rules: {},
  results: [],
};

const FAILED: SerializationLintReport = {
  status: "failed",
  summary: { errors: 2, warnings: 0, files: 3 },
  rules: {
    "read-error-type": { severity: "error", description: "The file holds no entity." },
    "schema-error-type": {
      severity: "error",
      description: "The entity does not match its model's schema.",
    },
  },
  results: [
    {
      rule_id: "read-error-type",
      file: "collections/data_actions/notes.yaml",
      message: "The file names no model",
      detail: null,
    },
    {
      rule_id: "schema-error-type",
      file: "collections/data_actions/update_order.yaml",
      message: "Action does not match its schema",
      detail: "entity_id: should be a 21-character NanoID",
    },
  ],
};

describe("serialization lint output", () => {
  it("prints a passed report as its verdict and the files checked", () => {
    expect(serializationLintLines(PASSED)).toEqual(["PASSED  1 file checked"]);
  });

  it("prints each faulted file, its cause under it, then the verdict with the error count", () => {
    expect(serializationLintLines(FAILED)).toEqual([
      "✗ collections/data_actions/notes.yaml: The file names no model (read-error-type)",
      "✗ collections/data_actions/update_order.yaml: Action does not match its schema (schema-error-type)",
      "    entity_id: should be a 21-character NanoID",
      "FAILED  2 errors in 3 files",
    ]);
  });

  it("marks a warning apart from an error, and counts warnings in a passed verdict", () => {
    const report: SerializationLintReport = {
      status: "passed",
      summary: { errors: 0, warnings: 1, files: 2 },
      rules: {
        "missing-table": {
          severity: "warning",
          description: "A table the entity refers to is missing.",
        },
      },
      results: [
        {
          rule_id: "missing-table",
          file: "collections/sales/big_orders.yaml",
          message: "Table PUBLIC.ORDERS is missing",
          detail: null,
        },
      ],
    };

    expect(serializationLintLines(report)).toEqual([
      "! collections/sales/big_orders.yaml: Table PUBLIC.ORDERS is missing (missing-table)",
      "PASSED  2 files checked, 1 warning",
    ]);
  });

  it("counts the warnings of a failed report beside its errors", () => {
    const report: SerializationLintReport = {
      ...FAILED,
      summary: { errors: 2, warnings: 1, files: 3 },
    };

    expect(serializationLintLines(report).at(-1)).toBe("FAILED  2 errors, 1 warning in 3 files");
  });

  it("escapes a control character the server put in a message or a cause", () => {
    const report: SerializationLintReport = {
      ...FAILED,
      results: [
        {
          rule_id: "schema-error-type",
          file: "collections/a.yaml",
          message: "bad\u001b[2J",
          detail: "worse\u001b[2J",
        },
      ],
    };

    expect(serializationLintLines(report)).toEqual([
      "✗ collections/a.yaml: bad\\u001b[2J (schema-error-type)",
      "    worse\\u001b[2J",
      "FAILED  2 errors in 3 files",
    ]);
  });

  it("has no failure for a passed report", () => {
    expect(serializationCheckFailure("serialization lint", PASSED)).toBeNull();
  });

  it("fails a failed report under the command that made it, with its error count", () => {
    const failure = serializationCheckFailure("serialization normalize", FAILED);

    expect(failure?.(null)).toBe("serialization normalize failed: 2 errors");
  });

  it("says when a failed report was not printed", () => {
    const failure = serializationCheckFailure("serialization lint", FAILED);

    expect(failure?.("the output is over --max-bytes")).toBe(
      "serialization lint failed: 2 errors. The report was not printed: the output is over --max-bytes",
    );
  });
});
