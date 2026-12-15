import { CollectionDetail } from "@metabase/client/domain/collection";
import { collectionView } from "../../output/views/collection";
import { renderSummary } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "archive", description: "Archive (soft-delete) a collection by id" },
  details: "Takes the integer id only; `root`, `trash`, and entity ids are refused.",
  docs: "Moves the collection to the trash, where `collection list --filter archived` lists it; `mb collection update <id> --archived false` restores it.",
  requires: ["collection.archive"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Collection id", required: true },
  },
  outputSchema: CollectionDetail,
  examples: ["mb collection archive 4", "mb collection archive 4 --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const updated = await client.collection.archive(id);
    renderSummary(
      updated,
      collectionView,
      `Archived collection ${updated.id} "${updated.name}".`,
      ctx,
    );
  },
});
