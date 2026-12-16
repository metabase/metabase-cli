import {
  DATA_LAYER_TIER_GATE,
  TABLE_LIST_FILTER_FEATURES,
  TableCompact,
  TableDataLayer,
  TableDataLayerMedallion,
  TableDataLayerTier,
  TableDataSource,
  type TableListFilter,
  TableVisibilityType,
  VISIBILITY_TYPE_GATE,
} from "@metabase/client/domain/table";
import { featureMention } from "../../runtime/command-help";
import { tableView } from "../../output/views/table";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { choiceArg } from "../../runtime/citty";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { parseOptionalEnumFlag } from "../parse-enum";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export const TableListEnvelope = listEnvelopeSchema(TableCompact);

function filterNeeds(filter: TableListFilter): string {
  const feature = TABLE_LIST_FILTER_FEATURES[filter];
  return `needs ${featureMention(feature)}`;
}

const visibilityTypeFlag = choiceArg(
  {
    type: "string",
    description: `Only tables hidden this way, on a server with ${featureMention(VISIBILITY_TYPE_GATE.feature)}; a newer one takes --data-layer hidden. One of ${TableVisibilityType.options.join("|")}`,
  },
  TableVisibilityType.options,
);

const dataLayerFlag = choiceArg(
  {
    type: "string",
    description: `Only tables whose data_layer reads as this layer: ${TableDataLayerTier.options.join("|")}; a server without ${featureMention(DATA_LAYER_TIER_GATE.feature)} names them ${TableDataLayerMedallion.options.join("|")}`,
  },
  TableDataLayer.options,
);

const dataSourceFlag = choiceArg(
  {
    type: "string",
    description: `Only tables from this data source: ${TableDataSource.options.join("|")}`,
  },
  TableDataSource.options,
);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List tables, optionally filtered" },
  details: `Returns a flat, compact list without fields. When you know the schema, start with \`mb db schema-tables <db-id> <schema>\` instead. \`--db-id\` filters on the client, and so does \`--data-layer\` on a server with ${featureMention(VISIBILITY_TYPE_GATE.feature)}, which would filter on the layer it stores and miss a table hidden through \`visibility_type\`. The server applies the other filters. A boolean filter that needs a feature is refused before the request (exit 2) on a server without it. So are \`--visibility-type\` on a server without \`${VISIBILITY_TYPE_GATE.feature}\` and, where \`--data-layer\` filters on the client, a layer name the server doesn't use.`,
  requires: ["table.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    "db-id": { type: "string", description: "Filter by database id" },
    term: {
      type: "string",
      description:
        "Match table names and display names by prefix, and display names by the start of any word too (`ite` matches Order Items); `*` is a wildcard",
    },
    "visibility-type": visibilityTypeFlag,
    "data-layer": dataLayerFlag,
    "data-source": dataSourceFlag,
    "owner-user-id": { type: "string", description: "Only tables owned by this user id" },
    "owner-email": { type: "string", description: "Only tables owned by this email" },
    "orphan-only": { type: "boolean", description: "Only tables with no owner" },
    "unused-only": {
      type: "boolean",
      description: `Only tables nothing depends on; ${filterNeeds("unused-only")}`,
    },
    "published-only": {
      type: "boolean",
      description: `Only tables published to the library; ${filterNeeds("published-only")}`,
    },
    "can-query": {
      type: "boolean",
      description: `Only tables you can run queries against; ${filterNeeds("can-query")}`,
    },
    "can-write": {
      type: "boolean",
      description: `Only tables whose data model you can edit; ${filterNeeds("can-write")}`,
    },
    "include-transform-targets": {
      type: "boolean",
      description: `Also list the inactive tables a transform writes to, which carry \`active: false\`; ${filterNeeds("include-transform-targets")}`,
    },
  },
  outputSchema: TableListEnvelope,
  examples: [
    "mb table list",
    "mb table list --db-id 1 --json",
    "mb table list --term order --can-query --json",
    "mb table list --data-layer hidden --orphan-only --json",
  ],
  async run({ args, ctx, getClient }) {
    const dbIdFilter = args["db-id"] === undefined ? undefined : parseId(args["db-id"], "--db-id");
    const ownerUserId =
      args["owner-user-id"] === undefined
        ? undefined
        : parseId(args["owner-user-id"], "--owner-user-id");
    const client = await getClient();
    const { data } = await client.table.list({
      term: args.term,
      "visibility-type": parseOptionalEnumFlag(
        args["visibility-type"],
        visibilityTypeFlag,
        "--visibility-type",
      ),
      "data-layer": parseOptionalEnumFlag(args["data-layer"], dataLayerFlag, "--data-layer"),
      "data-source": parseOptionalEnumFlag(args["data-source"], dataSourceFlag, "--data-source"),
      "owner-user-id": ownerUserId,
      "owner-email": args["owner-email"],
      "orphan-only": args["orphan-only"] ? true : undefined,
      "unused-only": args["unused-only"] ? true : undefined,
      "published-only": args["published-only"] ? true : undefined,
      "can-query": args["can-query"] ? true : undefined,
      "can-write": args["can-write"] ? true : undefined,
      "include-transform-targets": args["include-transform-targets"] ? true : undefined,
    });
    const filtered =
      dbIdFilter === undefined ? data : data.filter((row) => row.db_id === dbIdFilter);
    renderList(windowList(filtered, ctx.range), tableView, ctx);
  },
});
