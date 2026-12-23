import {
  COLLECTION_ITEM_FILTER_MODELS,
  COLLECTION_PINNED_STATES,
  CollectionItemCompact,
  CollectionItemFilterModel,
  CollectionPinnedState,
} from "@metabase/client/domain/collection";

import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { collectionItemView } from "../../output/views/collection";
import { collectForOutput } from "../../output/window";
import { choiceArg } from "../../runtime/citty";
import { LIST_SEPARATOR, parseEnumCsv } from "../../runtime/csv";
import { connectionFlags, listFlag, listFlags, outputFlags, profileFlag } from "../flags";
import { parseOptionalEnumFlag } from "../parse-enum";
import { defineMetabaseCommand } from "../runtime";
import { parseCollectionRef } from "./parse-ref";

export const CollectionItemListEnvelope = listEnvelopeSchema(CollectionItemCompact);

const pinnedStateFlag = choiceArg(
  {
    type: "string",
    description: `Pinned filter: ${COLLECTION_PINNED_STATES.join("|")}`,
  },
  CollectionPinnedState.options,
);

export default defineMetabaseCommand({
  meta: { name: "items", description: "List items inside a collection" },
  details: "Reads pages from the server only until the output cap or `--limit` is full.",
  docs: "The items under `root` carry `collection_id: null`.",
  requires: ["collection.itemPages"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    id: {
      type: "positional",
      description: 'Collection id, 21-char entity id, or one of: "root", "trash"',
      required: true,
    },
    models: listFlag({
      type: "string",
      description: `Comma-separated model filter: ${COLLECTION_ITEM_FILTER_MODELS.join(LIST_SEPARATOR)}`,
      alias: "m",
    }),
    archived: {
      type: "boolean",
      description: "Return archived items instead of unarchived",
      default: false,
    },
    "pinned-state": pinnedStateFlag,
  },
  outputSchema: CollectionItemListEnvelope,
  examples: [
    "mb collection items 4",
    "mb collection items root --json",
    "mb collection items trash --json",
    "mb collection items 4 --models card,dashboard --json",
    "mb collection items 4 --pinned-state is_pinned --json",
  ],
  async run({ args, ctx, getClient }) {
    const ref = parseCollectionRef(args.id);
    const models = parseEnumCsv(args.models, CollectionItemFilterModel, "--models");
    const pinnedState = parseOptionalEnumFlag(
      args["pinned-state"],
      pinnedStateFlag,
      "--pinned-state",
    );
    const client = await getClient();

    const envelope = await collectForOutput(
      (request) =>
        client.collection.itemPages(
          ref,
          { models, archived: args.archived ? true : undefined, pinned_state: pinnedState },
          request,
        ),
      collectionItemView,
      ctx,
    );
    renderList(envelope, collectionItemView, ctx);
  },
});
