import type { DataAppQueryDefinition } from "@metabase/client/domain/data-app";

import { entityExports, SerializedQuestion } from "../../core/data-app-definitions";
import { dataAppCollectionDir } from "../../runtime/data-app-project";
import { readEntities } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { GeneratedFileResult, resolveForFile, writeGeneratedFile } from "./generated-file";
import { parseSlug, slugArg } from "./slug";

const QUESTION_MODEL = "Card";

export default defineMetabaseCommand({
  meta: {
    name: "generate-queries",
    description: "Write a data app's src/metabase.queries.ts from its question files",
  },
  details:
    "Run from the root of the synced git repository. Reads the question files in the app's folder under `collections/data_apps/` and writes the app's `src/metabase.queries.ts`: one `defineQuery` export per question, named after it in camel case (`Big orders` is `bigOrders`), with its entity ID and the columns it returns. The instance resolves each question's query, so the tables and fields it names must exist there. A name that gives no export is refused, with its file: one without an ASCII letter or digit, one that starts with a digit, and a reserved word of JavaScript, such as `Delete`. So are two questions whose names give the same export. Changes nothing in Metabase. Requires an admin credential.",
  skills: [{ skill: "data-app-data", purpose: "writing the question files" }],
  requires: ["dataApp.generateQueries", "dataset.instanceQuery"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...slugArg },
  outputSchema: GeneratedFileResult,
  examples: ["mb data-app generate-queries sales-overview"],
  async run({ args, ctx, getClient }) {
    const slug = parseSlug(args.slug);
    const questions = await readEntities(
      [dataAppCollectionDir(slug)],
      QUESTION_MODEL,
      SerializedQuestion,
    );
    const exports = entityExports(questions);
    const client = await getClient();
    const queries: DataAppQueryDefinition[] = [];
    for (const { exportName, file, entity } of exports) {
      const query = await resolveForFile(file, () =>
        client.dataset.instanceQuery(entity.dataset_query, { signal: interruptSignal }),
      );
      queries.push({ name: exportName, entity_id: entity.entity_id, query });
    }
    const file = await client.dataApp.generateQueries({ queries }, { signal: interruptSignal });
    await writeGeneratedFile(slug, file, ctx);
  },
});
