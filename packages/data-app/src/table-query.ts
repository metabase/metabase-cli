import { z } from "zod";

import type { DatasetQuery, ExternalQuery } from "@metabase/client/domain/query";

// A table as a serialized file names it: its database, its schema, or null in a database without
// schemas, and its name.
export const TablePath = z.tuple([z.string(), z.string().nullable(), z.string()]);
export type TablePath = z.infer<typeof TablePath>;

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
