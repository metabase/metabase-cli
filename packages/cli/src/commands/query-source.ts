import type { bodyInputFlags } from "./body-flags";
import type { FlagValues } from "./flag-values";

import { isBlank } from "@metabase/client/predicates";

import { DB_ID_FLAG, FILE_FLAG, SQL_FLAG, type SqlOrigin } from "../core/sql-query";
import { multipleSourcesError } from "../runtime/body";
import { hintedArg } from "../runtime/citty";
import { CodedConfigError } from "../runtime/coded-config-error";
import { DEFAULT_FLAG_NAME, givenValue, type InputSources } from "../runtime/input";
import { parseId } from "./parse-id";

const SQL_MISSING_VALUE_HINT = `${SQL_FLAG} takes the SQL itself; to run a SQL file, pass ${FILE_FLAG} with ${DB_ID_FLAG}, for example: mb query ${FILE_FLAG} report.sql ${DB_ID_FLAG} 1`;

export const sqlSourceFlags = {
  sql: hintedArg(
    { type: "string", description: "SQL to run on the --db-id database" },
    SQL_MISSING_VALUE_HINT,
  ),
  "db-id": {
    type: "string",
    description:
      "Id of the database to run SQL on; the input is then SQL from --sql, --file or stdin",
  },
} as const;

const MISSING_QUERY_INPUT_MESSAGE = `input required: pass a JSON body with ${DEFAULT_FLAG_NAME}, ${FILE_FLAG} or stdin, or SQL with ${DB_ID_FLAG} and ${SQL_FLAG}, ${FILE_FLAG} or stdin`;

interface BodySource {
  kind: "body";
  sources: InputSources;
}

interface InlineSql {
  kind: "inline";
  text: string;
}

export type SqlInput = InlineSql | SqlOrigin;

interface SqlSource {
  kind: "sql";
  databaseId: number;
  input: SqlInput;
}

export type QuerySource = BodySource | SqlSource;

type QuerySourceArgs = FlagValues<typeof bodyInputFlags & typeof sqlSourceFlags>;

export function resolveQuerySource(args: QuerySourceArgs): QuerySource {
  const dbId = args["db-id"];
  if (dbId === undefined) {
    if (args.sql !== undefined) {
      throw new CodedConfigError(
        "usage.missing-argument",
        `${DB_ID_FLAG} is required when using ${SQL_FLAG}`,
      );
    }
    return {
      kind: "body",
      sources: {
        flag: args.body,
        file: args.file,
        missingInputMessage: MISSING_QUERY_INPUT_MESSAGE,
      },
    };
  }
  if (givenValue(args.body) !== null) {
    throw new CodedConfigError(
      "usage.conflicting-flags",
      `${DB_ID_FLAG} cannot be combined with ${DEFAULT_FLAG_NAME}: a JSON body names its own database`,
    );
  }
  const file = givenValue(args.file);
  if (args.sql !== undefined && file !== null) {
    throw multipleSourcesError("SQL", [SQL_FLAG, FILE_FLAG]);
  }
  const databaseId = parseId(dbId, DB_ID_FLAG);
  return { kind: "sql", databaseId, input: sqlInput(args.sql, file) };
}

function sqlInput(sql: string | undefined, file: string | null): SqlInput {
  if (sql !== undefined) {
    if (isBlank(sql)) {
      throw new CodedConfigError("usage.invalid-value", `${SQL_FLAG} is empty`);
    }
    return { kind: "inline", text: sql };
  }
  if (file !== null) {
    return { kind: "file", path: file };
  }
  return { kind: "stdin" };
}
