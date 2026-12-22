import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { type Refusal, refusalOf } from "../runtime/config-refusal";
import { readInput } from "../runtime/input";
import { validateQuery } from "./schema/validate";
import { BYTE_ORDER_MARK, nativeQuery, readSql, type SqlOrigin, sqlToRun } from "./sql-query";

const SQL_FILE: SqlOrigin = { kind: "file", path: "report.sql" };
const STDIN: SqlOrigin = { kind: "stdin" };
const NAMED_STDIN: SqlOrigin = { kind: "file", path: "-" };

function sqlRefusal(origin: SqlOrigin, text: string): Refusal {
  return refusalOf(() => sqlToRun(origin, text));
}

function inlineSql(text: string): SqlOrigin {
  return { kind: "inline", text };
}

function inlineRefusal(text: string): Refusal {
  return sqlRefusal(inlineSql(text), text);
}

const JSON_OBJECT_IN_FILE: Refusal = {
  code: "usage.invalid-value",
  message:
    "--db-id reads SQL, but --file report.sql holds a JSON object; pass a JSON query with --body or --file, without --db-id",
};
const JSON_OBJECT_ON_STDIN: Refusal = {
  code: "usage.invalid-value",
  message:
    "--db-id reads SQL, but stdin holds a JSON object; pass a JSON query with --body or --file, without --db-id",
};
const BLANK_STDIN: Refusal = { code: "usage.invalid-value", message: "stdin holds no SQL" };

describe("sqlToRun", () => {
  it("returns the SQL verbatim, surrounding whitespace included", () => {
    expect(sqlToRun(STDIN, "  select 1;\n")).toBe("  select 1;\n");
  });

  it("refuses stdin that carried nothing, naming every SQL source", () => {
    expect(sqlRefusal(STDIN, "")).toEqual({
      code: "usage.missing-argument",
      message:
        "--db-id needs SQL: pass --sql, --file, or pipe it on stdin; to wait for stdin that takes over 500 ms to start, pass --file -",
    });
  });

  it("refuses whitespace-only SQL on stdin", () => {
    expect(sqlRefusal(STDIN, " \n\t")).toEqual(BLANK_STDIN);
  });

  it("refuses empty or whitespace-only SQL on stdin named by --file -, as stdin", () => {
    expect(sqlRefusal(NAMED_STDIN, "")).toEqual(BLANK_STDIN);
    expect(sqlRefusal(NAMED_STDIN, " \n")).toEqual(BLANK_STDIN);
  });

  it("refuses empty or whitespace-only --sql, naming --sql", () => {
    const empty = { code: "usage.invalid-value", message: "--sql holds no SQL" };
    expect(inlineRefusal("")).toEqual(empty);
    expect(inlineRefusal(" \n\t")).toEqual(empty);
  });

  it("refuses an empty or whitespace-only SQL file, naming its path", () => {
    const empty = { code: "usage.invalid-value", message: "--file report.sql holds no SQL" };
    expect(sqlRefusal(SQL_FILE, "")).toEqual(empty);
    expect(sqlRefusal(SQL_FILE, " \n")).toEqual(empty);
  });

  it("refuses a file holding a JSON query body, naming its path", () => {
    expect(sqlRefusal(SQL_FILE, '{"lib/type": "mbql/query"}\n')).toEqual(JSON_OBJECT_IN_FILE);
  });

  it("refuses a file holding a JSON query body behind a byte order mark", () => {
    expect(sqlRefusal(SQL_FILE, `${BYTE_ORDER_MARK}{"lib/type": "mbql/query"}\n`)).toEqual(
      JSON_OBJECT_IN_FILE,
    );
  });

  it("refuses a file holding a JSON object with none of a query body's keys", () => {
    expect(sqlRefusal(SQL_FILE, '{"$match": {"status": "shipped"}}')).toEqual(JSON_OBJECT_IN_FILE);
  });

  it("refuses stdin holding a JSON object", () => {
    expect(sqlRefusal(STDIN, '{"lib/type": "mbql/query"}')).toEqual(JSON_OBJECT_ON_STDIN);
    expect(sqlRefusal(STDIN, '{"a": 1}')).toEqual(JSON_OBJECT_ON_STDIN);
  });

  it("refuses --sql holding a JSON object, naming --sql", () => {
    expect(inlineRefusal('{"a":1}')).toEqual({
      code: "usage.invalid-value",
      message:
        "--db-id reads SQL, but --sql holds a JSON object; pass a JSON query with --body or --file, without --db-id",
    });
  });

  it("names stdin, not --file -, for a JSON object on stdin named by --file -", () => {
    expect(sqlRefusal(NAMED_STDIN, '{"a": 1}')).toEqual(JSON_OBJECT_ON_STDIN);
  });

  it("takes a JSON array, a JSON string and SQL text for SQL", () => {
    expect(sqlToRun(SQL_FILE, "[1, 2]")).toBe("[1, 2]");
    expect(sqlToRun(SQL_FILE, '"select 1"')).toBe('"select 1"');
    expect(sqlToRun(SQL_FILE, "select 1")).toBe("select 1");
  });

  it("drops one leading byte order mark and keeps the rest verbatim", () => {
    expect(sqlToRun(SQL_FILE, `${BYTE_ORDER_MARK}  select 1;\n`)).toBe("  select 1;\n");
  });
});

describe("readSql", () => {
  it("reads --sql verbatim, surrounding whitespace included", async () => {
    expect(await readSql(inlineSql("  select 1  "), false)).toBe("  select 1  ");
  });
});

// What Windows PowerShell 5.1's `>` writes: a byte order mark, then UTF-16 code units.
const UTF16_SQL = "select 1";
const UTF16LE_BYTES = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(UTF16_SQL, "utf16le")]);
const UTF16BE_BYTES = Buffer.concat([
  Buffer.from([0xfe, 0xff]),
  Buffer.from(UTF16_SQL, "utf16le").swap16(),
]);
const UTF8_SQL = "select 'café', '日本' as x;\n";

describe("sqlToRun on a file as the input reader reads it", () => {
  let tempDir: string;

  beforeAll(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "mb-sql-query-"));
  });

  afterAll(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  async function readSqlFile(name: string, bytes: Buffer): Promise<string> {
    const path = join(tempDir, name);
    await writeFile(path, bytes);
    return await readInput({ file: path, stdinHoldsApiKey: false });
  }

  it.each([
    ["little-endian", UTF16LE_BYTES],
    ["big-endian", UTF16BE_BYTES],
  ])("refuses %s UTF-16 SQL, naming the file", async (_order, bytes) => {
    const text = await readSqlFile("report.sql", bytes);
    expect(sqlRefusal(SQL_FILE, text)).toEqual({
      code: "usage.invalid-value",
      message: "--file report.sql holds UTF-16 text; the SQL must be UTF-8 text",
    });
  });

  it("refuses UTF-16 SQL on stdin, naming stdin", async () => {
    const text = await readSqlFile("piped.sql", UTF16LE_BYTES);
    expect(sqlRefusal(STDIN, text)).toEqual({
      code: "usage.invalid-value",
      message: "stdin holds UTF-16 text; the SQL must be UTF-8 text",
    });
  });

  it("takes UTF-8 SQL holding characters beyond ASCII verbatim", async () => {
    const text = await readSqlFile("utf8.sql", Buffer.from(UTF8_SQL, "utf8"));
    expect(sqlToRun(SQL_FILE, text)).toBe(UTF8_SQL);
  });
});

describe("nativeQuery", () => {
  it("builds one native stage carrying the SQL verbatim, with no template tags", () => {
    expect(nativeQuery(3, "select count(*) from orders;\n")).toEqual({
      "lib/type": "mbql/query",
      database: 3,
      stages: [{ "lib/type": "mbql.stage/native", native: "select count(*) from orders;\n" }],
    });
  });

  it("builds a body the bundled query schema accepts", () => {
    expect(validateQuery(nativeQuery(3, "select 1"))).toEqual({ ok: true, errors: [] });
  });
});
