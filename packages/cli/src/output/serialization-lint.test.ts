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

  it("prints the notes between the faulted files and the verdict", () => {
    expect(serializationLintLines(PASSED, ["Rewrote collections/sales.yaml"])).toEqual([
      "Rewrote collections/sales.yaml",
      "PASSED  1 file checked",
    ]);
  });

  it("marks a warning apart from an error and counts it in the verdict", () => {
    const report: SerializationLintReport = {
      status: "passed",
      summary: { errors: 0, warnings: 1, files: 2 },
      rules: {
        "missing-database": {
          severity: "warning",
          description: "The entity refers to a database that no other file has.",
        },
      },
      results: [
        {
          rule_id: "missing-database",
          file: "collections/main/cards/orders.yaml",
          message: "Missing Database Sample",
          detail: null,
        },
      ],
    };

    expect(serializationLintLines(report)).toEqual([
      "! collections/main/cards/orders.yaml: Missing Database Sample (missing-database)",
      "PASSED  1 warning in 2 files",
    ]);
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
