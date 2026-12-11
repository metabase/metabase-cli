import { DatabaseCompact, DatabaseListInclude } from "@metabase/client/domain/database";
import { databaseView } from "../../output/views/database";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { parseEnum } from "../../runtime/csv";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export const DatabaseListEnvelope = listEnvelopeSchema(DatabaseCompact);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List databases" },
  docs: "`--saved` adds the Saved Questions virtual database: id `-1337`, no `engine`, and under `--include tables` its tables are the saved questions, each with a `card__<id>` string id.",
  requires: ["database.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    include: {
      type: "string",
      description: `Hydrate related entities: ${DatabaseListInclude.options.join("|")} (each database with its compact table map)`,
    },
    saved: {
      type: "boolean",
      description: `Include the Saved Questions virtual database, where the server has ${featureMention("savedQuestionsDatabase")}`,
    },
  },
  outputSchema: DatabaseListEnvelope,
  examples: [
    "mb db list",
    "mb db list --json",
    "mb db list --include tables --json",
    "mb db list --saved --json",
  ],
  async run({ args, ctx, getClient }) {
    const include = parseEnum(args.include, DatabaseListInclude, "--include");
    const saved = args.saved ? true : undefined;
    const client = await getClient();
    const { data, total } = await client.database.list({ include, saved });

    renderList(windowList(data, ctx.range, total), databaseView, ctx);
  },
});
