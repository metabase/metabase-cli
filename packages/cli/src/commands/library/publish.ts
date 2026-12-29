import { z } from "zod";

import { Collection, CollectionCompact } from "@metabase/client/domain/collection";
import type { ResourceView } from "../../output/view";
import { renderSaved } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { warnIfOutsideSyncScope } from "../git-sync/sync-scope";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

import { parseTableSelectors, tableSelectorFlags } from "../table-selector-flags";

export const LibraryPublishResult = z.object({
  target_collection: Collection.nullable(),
});
type LibraryPublishResultJson = z.infer<typeof LibraryPublishResult>;

const LibraryPublishResultCompact = z.object({
  target_collection: CollectionCompact.nullable(),
});

const libraryPublishResultView: ResourceView<LibraryPublishResultJson> = {
  compactPick: LibraryPublishResultCompact,
  tableColumns: [{ key: "target_collection", label: "Target collection" }],
};

export default defineMetabaseCommand({
  meta: {
    name: "publish",
    description:
      "Publish tables (and the tables their display values come from) to the Library Data collection",
  },
  details: [
    'Sets each selected table, and recursively every table that its foreign keys take display values from, into the Library Data collection, so they appear first in data pickers and rank up in search. The Library Data collection is resolved automatically (and the Library is created if it doesn\'t exist yet). Select with --table-ids, --db-ids, or --schemas (each schema id is "<db-id>:<schema>", e.g. 1:public); the filters are combined. Needs an admin or a data analyst with write and query permission on every table it changes; without that the server answers 403 and publishes no table.',
    `On a server with ${featureMention("remoteSyncFlagsAnyCollection")}, publishing does not add the Library to the git-sync scope: on an instance with remote sync configured, run \`mb git-sync add-collection <library-id>\` with the Library root's id, so exports carry the published tables' metadata and the rest of the Library. A newer server always syncs the Library.`,
  ].join(" "),
  docs: [
    "The selection is every table that any filter names.",
    "When remote sync is set up and the Library is outside its scope, the command warns with the `mb git-sync add-collection` command to run, if your credential can read the remote's URL.",
  ].join("\n\n"),
  requires: [
    "library.ensureDataCollectionId",
    "library.publishTables",
    "collection.get",
    "gitSync.remoteUrl",
  ],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...tableSelectorFlags,
  },
  outputSchema: LibraryPublishResult,
  examples: [
    "mb library publish --table-ids 1,2,3",
    "mb library publish --db-ids 1 --json",
    "mb library publish --schemas 1:public,1:analytics",
  ],
  async run({ args, ctx, getClient }) {
    const selectors = parseTableSelectors(args);
    const client = await getClient();
    const collectionId = await client.library.ensureDataCollectionId();
    const target = await client.library.publishTables({
      collection_id: collectionId,
      ...selectors,
    });

    const result: LibraryPublishResultJson = { target_collection: target };
    renderSaved(result, libraryPublishResultView, summaryLine(result), ctx);
    const rootId = libraryRootId(target);
    const root = rootId === null ? target : await client.collection.get(rootId).catch(() => target);
    await warnIfOutsideSyncScope(client, root);
  },
});

function libraryRootId(data: Collection | null): number | null {
  const rootId = data?.location?.match(/^\/(\d+)\/$/)?.[1];
  return rootId === undefined ? null : Number(rootId);
}

function summaryLine(result: LibraryPublishResultJson): string {
  const collection = result.target_collection;
  if (collection === null) {
    return "Published tables to the Library.";
  }
  return `Published tables to the Library (collection ${collection.id} "${collection.name}").`;
}
