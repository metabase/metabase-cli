import type { DataAppQueryDefinition } from "@metabase/client/domain/data-app";

import { entityExports, SerializedQuestion } from "../../core/data-app-definitions";
import { readDataAppEntities } from "../../runtime/data-app-project";
import { CURRENT_DIR } from "../../runtime/entity-files";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { GeneratedFileResult, resolveForFile, writeGeneratedFile } from "./generated-file";
import { parseSlug, slugArg } from "./slug";

export default defineMetabaseCommand({
  meta: {
    name: "generate-queries",
    description: "Write a data app's src/metabase.queries.ts from its question files",
  },
  details:
    "Run from the root of the synced git repository. Reads the question files under `collections/data_apps/`, but for dotfiles, which an import skips, whose `collection_id` is the collection the app's `data_app.yaml` names: the questions the app runs. Writes the app's `src/metabase.queries.ts`: one `defineQuery` export per question, named after it: as it is when the name is a JavaScript identifier (`orders_by_month`), and otherwise in camel case (`Big orders` is `bigOrders`), with its entity ID and the columns it returns. With no such question, the file is written with no query. The instance resolves each question's query, so the tables and fields it names must exist there. A question in the folder of the app's collection whose `collection_id` is missing or another collection's is refused, with its file. So is a name that gives no export: one without an ASCII letter or digit, one that starts with a digit, a reserved word of JavaScript, such as `delete`, and `defineQuery` or `defineAction`, which the generated file imports. So are two questions whose names give the same export. Changes nothing in Metabase. Requires an admin credential.",
  skills: [{ skill: "data-app-data", purpose: "writing the question files" }],
  requires: ["dataApp.generateQueries", "dataset.instanceQuery"],
  args: { ...outputFlags, ...profileFlag, ...connectionFlags, ...slugArg },
  outputSchema: GeneratedFileResult,
  examples: ["mb data-app generate-queries sales-overview"],
  async run({ args, ctx, getClient }) {
    const slug = parseSlug(args.slug);
    const questions = await readDataAppEntities(CURRENT_DIR, slug, "Card", SerializedQuestion);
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
