import {
  Collection,
  CollectionCreateInput,
  CollectionNamespace,
} from "@metabase/client/domain/collection";
import { collectionView } from "../../output/views/collection";
import { renderSaved } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { choiceArg } from "../../runtime/citty";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseEnumFlag } from "../parse-enum";
import { defineMetabaseCommand } from "../runtime";

const namespaceFlag = choiceArg(
  {
    type: "string",
    description: `Collection namespace: ${CollectionNamespace.options.join("|")} (omit for a normal collection)`,
  },
  CollectionNamespace.options,
);

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create a collection from a JSON spec" },
  details:
    'Body keys: `name` (required), `description`, `parent_id`, `authority_level`, `namespace`. Most collections use the default namespace (omit it). Pass `namespace: "transforms"` (or `--namespace transforms`) to create the kind of collection a transform\'s `collection_id` can point at — a regular collection is rejected there.',
  docs: "For the top level, omit `parent_id` or pass `null`.",
  requires: ["collection.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    namespace: namespaceFlag,
  },
  inputSchema: CollectionCreateInput,
  outputSchema: Collection,
  examples: [
    "cat collection.json | mb collection create",
    "mb collection create --file collection.json",
    'mb collection create --body \'{"name":"My Collection","parent_id":4}\'',
    'mb collection create --body \'{"name":"ETL"}\' --namespace transforms',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    if (typeof args.namespace === "string" && args.namespace !== "") {
      body.namespace = parseEnumFlag(args.namespace, namespaceFlag, "namespace");
    }
    const client = await getClient();
    const created = await client.collection.create(body);
    renderSaved(
      created,
      collectionView,
      `Created collection ${created.id} "${created.name}".`,
      ctx,
    );
  },
});
