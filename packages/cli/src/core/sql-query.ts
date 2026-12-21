import { z } from "zod";

import { parseJsonResult } from "@metabase/client/json";
import { isBlank, isPlainObject } from "@metabase/client/predicates";

import { CodedConfigError } from "../runtime/coded-config-error";
import {
  DEFAULT_FLAG_NAME,
  readFileApartFromStdin,
  readInput,
  STDIN_ARG,
  STDIN_FIRST_CHUNK_TIMEOUT_MS,
  stdinHeldError,
} from "../runtime/input";
import { MBQL_QUERY_TYPE } from "./schema/validate";

export const SQL_FLAG = "--sql";
export const FILE_FLAG = "--file";
export const DB_ID_FLAG = "--db-id";

const NATIVE_STAGE_TYPE = "mbql.stage/native";

// Sent ahead of the statement, the mark is a syntax error on the warehouse; Postgres answers
// `syntax error at or near "\uFEFFselect"`.
export const BYTE_ORDER_MARK = "\uFEFF";

// FF and FE never occur in UTF-8, so read as UTF-8 a UTF-16 byte order mark (FF FE or FE FF) decodes
// to two U+FFFD; UTF-8 SQL opens with two replacement characters only by writing them.
const UTF16_BYTE_ORDER_MARK_READ_AS_UTF8 = "\uFFFD\uFFFD";

interface InlineSql {
  kind: "inline";
  text: string;
}

interface SqlFile {
  kind: "file";
  path: string;
}

// Stdin that no flag names counts only when it starts within the stdin wait. `--file -` is a
// `SqlFile`, and its stdin is read however long it takes to start.
interface SqlOnStdin {
  kind: "stdin";
}

export type SqlOrigin = InlineSql | SqlFile | SqlOnStdin;

export async function readSql(origin: SqlOrigin, stdinHoldsApiKey: boolean): Promise<string> {
  return sqlToRun(origin, await sqlText(origin, stdinHoldsApiKey));
}

async function sqlText(origin: SqlOrigin, stdinHoldsApiKey: boolean): Promise<string> {
  if (origin.kind === "inline") {
    return origin.text;
  }
  if (stdinHoldsApiKey) {
    return await sqlApartFromStdin(origin);
  }
  const file = origin.kind === "file" ? origin.path : undefined;
  return await readInput({ file, required: false, stdinHoldsApiKey: false });
}

// Under `--api-key -` stdin holds the key, which must never be read as SQL: neither stdin itself nor
// a `--file` path that opens it.
async function sqlApartFromStdin(origin: SqlFile | SqlOnStdin): Promise<string> {
  const refusal = stdinHeldError(`the SQL with ${SQL_FLAG} or ${FILE_FLAG}`);
  if (origin.kind === "stdin" || origin.path === STDIN_ARG) {
    throw refusal;
  }
  const bytes = await readFileApartFromStdin(origin.path, refusal);
  return bytes.toString("utf8");
}

export function sqlToRun(origin: SqlOrigin, text: string): string {
  const sql = text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text;
  // Checked on the raw text, before the mark is dropped: a stdin that carried only a byte order mark
  // carried something, so its SQL is blank rather than missing.
  if (origin.kind === "stdin" && text === "") {
    throw new CodedConfigError(
      "usage.missing-argument",
      `${DB_ID_FLAG} needs SQL: pass ${SQL_FLAG}, ${FILE_FLAG}, or pipe it on stdin; to wait for stdin that takes over ${STDIN_FIRST_CHUNK_TIMEOUT_MS} ms to start, pass ${FILE_FLAG} ${STDIN_ARG}`,
    );
  }
  if (text.startsWith(UTF16_BYTE_ORDER_MARK_READ_AS_UTF8)) {
    throw new CodedConfigError(
      "usage.invalid-value",
      `${originName(origin)} holds UTF-16 text; the SQL must be UTF-8 text`,
    );
  }
  if (isBlank(sql)) {
    throw new CodedConfigError("usage.invalid-value", `${originName(origin)} holds no SQL`);
  }
  if (holdsJsonObject(sql)) {
    throw new CodedConfigError(
      "usage.invalid-value",
      `${DB_ID_FLAG} reads SQL, but ${originName(origin)} holds a JSON object; pass a JSON query with ${DEFAULT_FLAG_NAME} or ${FILE_FLAG}, without ${DB_ID_FLAG}`,
    );
  }
  return sql;
}

function originName(origin: SqlOrigin): string {
  if (origin.kind === "inline") {
    return SQL_FLAG;
  }
  if (origin.kind === "stdin" || origin.path === STDIN_ARG) {
    return "stdin";
  }
  return `${FILE_FLAG} ${origin.path}`;
}

function holdsJsonObject(text: string): boolean {
  const parsed = parseJsonResult(text, z.unknown());
  return parsed.ok && isPlainObject(parsed.value);
}

export function nativeQuery(databaseId: number, sql: string) {
  return {
    "lib/type": MBQL_QUERY_TYPE,
    database: databaseId,
    stages: [{ "lib/type": NATIVE_STAGE_TYPE, native: sql }],
  };
}
