import {
  CollectionCompact,
  CollectionListFilter,
  CollectionNamespace,
} from "@metabase/client/domain/collection";

import { collectionView } from "../../output/views/collection";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { choiceArg } from "../../runtime/citty";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { parseEnumFlag } from "../parse-enum";
import { givenValue } from "../../runtime/input";
import { defineMetabaseCommand } from "../runtime";

export const CollectionListEnvelope = listEnvelopeSchema(CollectionCompact);

const filterFlag = choiceArg(
  {
    type: "string",
    description: `Filter preset: ${CollectionListFilter.options.join("|")}`,
    default: "all",
  },
  CollectionListFilter.options,
);

const namespaceFlag = choiceArg(
  {
    type: "string",
    description: `List one namespace's collections: ${CollectionNamespace.options.join("|")} (omit for normal collections)`,
  },
  CollectionNamespace.options,
);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List collections" },
  details:
    "`--filter archived` lists the archived collections and the trash, and `--filter personal` only personal collections; neither includes the root collection. Every preset includes the Library collections that match it.",
  requires: ["collection.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    filter: filterFlag,
    namespace: namespaceFlag,
  },
  outputSchema: CollectionListEnvelope,
  examples: [
    "mb collection list",
    "mb collection list --json",
    "mb collection list --filter archived --json",
    "mb collection list --namespace transforms --json",
  ],
  async run({ args, ctx, getClient }) {
    const filter = parseEnumFlag(args.filter, filterFlag, "filter");
    const namespaceValue = givenValue(args.namespace);
    const namespace =
      namespaceValue === null
        ? undefined
        : parseEnumFlag(namespaceValue, namespaceFlag, "namespace");
    const client = await getClient();
    const collections = await client.collection.list({ filter, namespace });
    renderList(windowList(collections.data, ctx.range), collectionView, ctx);
  },
});
