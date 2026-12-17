import { describe, expect, it } from "vitest";

import { type Refusal, refusalOf } from "../runtime/config-refusal";
import { type QuerySource, resolveQuerySource } from "./query-source";

type SourceArgs = Partial<Parameters<typeof resolveQuerySource>[0]>;

function resolve(overrides: SourceArgs): QuerySource {
  return resolveQuerySource({
    body: undefined,
    file: undefined,
    sql: undefined,
    "db-id": undefined,
    ...overrides,
  });
}

function refusal(overrides: SourceArgs): Refusal {
  return refusalOf(() => resolve(overrides));
}

const DB_ID_WITH_BODY: Refusal = {
  code: "usage.conflicting-flags",
  message: "--db-id cannot be combined with --body: a JSON body names its own database",
};
const TWO_SQL_SOURCES: Refusal = {
  code: "usage.conflicting-flags",
  message: "multiple SQL sources given (--sql, --file); pass exactly one",
};
const DB_ID_NOT_AN_INTEGER: Refusal = {
  code: null,
  message: 'invalid --db-id: "orders" (expected integer)',
};

describe("resolveQuerySource", () => {
  it("hands --body and --file to the JSON body reader when --db-id is absent", () => {
    expect(resolve({ body: "{}", file: "q.json" })).toEqual({
      kind: "body",
      sources: {
        flag: "{}",
        file: "q.json",
        missingInputMessage:
          "input required: pass a JSON body with --body, --file or stdin, or SQL with --db-id and --sql, --file or stdin",
      },
    });
  });

  it("refuses --sql without --db-id", () => {
    expect(refusal({ sql: "select 1" })).toEqual({
      code: "usage.missing-argument",
      message: "--db-id is required when using --sql",
    });
  });

  it("runs inline --sql on the --db-id database", () => {
    expect(resolve({ sql: "select 1", "db-id": "3" })).toEqual({
      kind: "sql",
      databaseId: 3,
      input: { kind: "inline", text: "select 1" },
    });
  });

  it("takes inline --sql holding a JSON object as SQL", () => {
    expect(resolve({ sql: '{"a":1}', "db-id": "3" })).toEqual({
      kind: "sql",
      databaseId: 3,
      input: { kind: "inline", text: '{"a":1}' },
    });
  });

  it("reads the SQL from the --file path under --db-id", () => {
    expect(resolve({ file: "report.sql", "db-id": "3" })).toEqual({
      kind: "sql",
      databaseId: 3,
      input: { kind: "file", path: "report.sql" },
    });
  });

  it("reads the SQL from stdin under --db-id when neither --sql nor --file is given", () => {
    expect(resolve({ "db-id": "3" })).toEqual({
      kind: "sql",
      databaseId: 3,
      input: { kind: "stdin" },
    });
  });

  it("reads the SQL from stdin, however long it takes to start, for --file - under --db-id", () => {
    expect(resolve({ file: "-", "db-id": "3" })).toEqual({
      kind: "sql",
      databaseId: 3,
      input: { kind: "file", path: "-" },
    });
  });

  it("takes an empty --body or --file under --db-id as not given", () => {
    expect(resolve({ body: "", file: "", "db-id": "3" })).toEqual({
      kind: "sql",
      databaseId: 3,
      input: { kind: "stdin" },
    });
  });

  it("refuses --db-id with --body", () => {
    expect(refusal({ body: "{}", "db-id": "3" })).toEqual(DB_ID_WITH_BODY);
  });

  it("refuses SQL from both --sql and --file", () => {
    expect(refusal({ sql: "select 1", file: "report.sql", "db-id": "3" })).toEqual(TWO_SQL_SOURCES);
  });

  it("refuses a --db-id that is not a positive integer", () => {
    expect(refusal({ sql: "select 1", "db-id": "orders" })).toEqual(DB_ID_NOT_AN_INTEGER);
    expect(refusal({ sql: "select 1", "db-id": "0" })).toEqual({
      code: null,
      message: "invalid --db-id: 0 (must be ≥ 1)",
    });
  });

  it("refuses empty or whitespace-only --sql", () => {
    const empty = { code: "usage.invalid-value", message: "--sql is empty" };
    expect(refusal({ sql: "", "db-id": "3" })).toEqual(empty);
    expect(refusal({ sql: " \n\t", "db-id": "3" })).toEqual(empty);
  });

  it("checks --body, then the SQL sources, then the id, then the --sql text", () => {
    expect(refusal({ body: "{}", sql: " ", file: "report.sql", "db-id": "orders" })).toEqual(
      DB_ID_WITH_BODY,
    );
    expect(refusal({ sql: " ", file: "report.sql", "db-id": "orders" })).toEqual(TWO_SQL_SOURCES);
    expect(refusal({ sql: " ", "db-id": "orders" })).toEqual(DB_ID_NOT_AN_INTEGER);
  });
});
