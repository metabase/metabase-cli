import { z } from "zod";

import { ImplicitActionKind } from "@metabase/client/domain/data-action";
import { DataAppHttpActionDefinition } from "@metabase/client/domain/data-app";
import { type DatasetQuery, ExternalQuery } from "@metabase/client/domain/query";
import { ConfigError } from "@metabase/client/errors";
import { featureGap, type ServerProfile } from "@metabase/client/version/profile";

const ENTITY_ID = z.string().regex(/^[A-Za-z0-9_-]{21}$/, "must be a 21-character entity ID");

/**
 * Whether `server` generates the files of an app's questions and actions from its TypeScript
 * exports, rather than its TypeScript from those files. A server of those majors without the
 * data-apps token is one, so its refusal names the token rather than a version.
 */
export function generatesFromExports(server: ServerProfile): boolean {
  const gap = featureGap(server, "dataAppSchemaGeneration");
  return gap === null || gap.kind === "token";
}

/** What a data app reads of a question's serialized file. */
export const SerializedQuestion = z
  .object({
    name: z.string(),
    entity_id: ENTITY_ID,
    dataset_query: ExternalQuery,
  })
  .loose();

// A table as a serialized file names it: its database, its schema, or null in a database without
// schemas, and its name.
const TablePath = z.tuple([z.string(), z.string().nullable(), z.string()]);
type TablePath = z.infer<typeof TablePath>;

const SerializedImplicitActionDetails = z
  .object({ kind: ImplicitActionKind, table_id: TablePath })
  .loose();

/** What a data app reads of an implicit action's serialized file; another type of action has no `implicit`. */
export const SerializedImplicitAction = z
  .object({
    name: z.string(),
    entity_id: ENTITY_ID,
    implicit: z.tuple([SerializedImplicitActionDetails]),
    visualization_settings: z.record(z.string(), z.unknown()).nullish(),
  })
  .loose();
export type SerializedImplicitAction = z.infer<typeof SerializedImplicitAction>;

/** What a data app reads of an HTTP action's serialized file: the keys Metabase declares it from. */
export const SerializedHttpAction = DataAppHttpActionDefinition.extend({
  entity_id: ENTITY_ID,
}).loose();
export type SerializedHttpAction = z.infer<typeof SerializedHttpAction>;

/** The external query that reads `table`, which the instance answers with the table's id in it. */
export function tableQuery(table: TablePath): ExternalQuery {
  return {
    "lib/type": "mbql/query",
    database: table[0],
    stages: [{ "lib/type": "mbql.stage/mbql", "source-table": table }],
  };
}

const TableQueryStage = z.object({ "source-table": z.number().int() }).loose();
const InstanceTableQuery = z.object({ stages: z.tuple([TableQueryStage]) }).loose();

/** The id the instance form of a `tableQuery` gives its table. */
export function tableQueryTableId(instanceQuery: DatasetQuery): number {
  return InstanceTableQuery.parse(instanceQuery).stages[0]["source-table"];
}

const NON_ALPHANUMERIC_RUN = /[^A-Za-z0-9]+(.)?/g;
const LEADING_CAPITAL = /^[A-Z]/;
const LEADING_DIGIT = /^[0-9]/;
// As Metabase checks the name of each export it generates.
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

// The words a module can't bind an export to.
const RESERVED_WORDS: ReadonlySet<string> = new Set([
  "arguments",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "eval",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "implements",
  "import",
  "in",
  "instanceof",
  "interface",
  "let",
  "new",
  "null",
  "package",
  "private",
  "protected",
  "public",
  "return",
  "static",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
]);

const GENERATED_FILE_IMPORTS: ReadonlySet<string> = new Set([
  "defineAction",
  "defineHttpAction",
  "defineQuery",
]);

function camelCase(name: string): string {
  return name
    .replace(NON_ALPHANUMERIC_RUN, (_run, next: string | undefined) =>
      next === undefined ? "" : next.toUpperCase(),
    )
    .replace(LEADING_CAPITAL, (first) => first.toLowerCase());
}

function unusableExport(exportName: string): string | null {
  if (exportName === "") {
    return "has no ASCII letter or digit to name its export";
  }
  if (LEADING_DIGIT.test(exportName)) {
    return `would be exported as \`${exportName}\`, which starts with a digit`;
  }
  if (RESERVED_WORDS.has(exportName)) {
    return `would be exported as \`${exportName}\`, a reserved word of JavaScript`;
  }
  if (GENERATED_FILE_IMPORTS.has(exportName)) {
    return `would be exported as \`${exportName}\`, a function the generated file imports`;
  }
  return null;
}

// An app whose questions and actions were written from its TypeScript exports has them named after
// those exports, which keep their names.
function exportNameOf(name: string): string {
  return IDENTIFIER.test(name) && unusableExport(name) === null ? name : camelCase(name);
}

interface NamedEntity {
  name: string;
}

interface EntitySource<T> {
  file: string;
  entity: T;
}

export interface EntityExport<T> {
  exportName: string;
  file: string;
  entity: T;
}

/**
 * Each of `sources` with the TypeScript export of its entity: its name when that is a JavaScript
 * identifier other than a reserved word or an import of the generated file, so `orders_by_month`
 * stays as it is, and otherwise the ASCII letters and digits of its name in camel case, so
 * `Big orders` is `bigOrders`. Refuses, naming the file, a name that gives no JavaScript
 * identifier, and two names that give one export.
 */
export function entityExports<T extends NamedEntity>(
  sources: readonly EntitySource<T>[],
): EntityExport<T>[] {
  const fileOf = new Map<string, string>();
  return sources.map(({ file, entity }) => {
    const exportName = exportNameOf(entity.name);
    const unusable = unusableExport(exportName);
    if (unusable !== null) {
      throw new ConfigError(`${file}: the name "${entity.name}" ${unusable}: rename it`);
    }
    const earlier = fileOf.get(exportName);
    if (earlier !== undefined) {
      throw new ConfigError(
        `${earlier} and ${file} would both be exported as \`${exportName}\`: rename one`,
      );
    }
    fileOf.set(exportName, file);
    return { exportName, file, entity };
  });
}
