import { z } from "zod";

import { TransformIndexCompact } from "@metabase/client/domain/transform-index";

import { warn } from "../../output/notice";
import { renderListWithExtras } from "../../output/render";
import { listEnvelopeSchemaWithExtras } from "../../output/types";
import { transformIndexView } from "../../output/views/transform-index";
import { windowList } from "../../output/window";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export const TransformIndexListEnvelope = listEnvelopeSchemaWithExtras(TransformIndexCompact, {
  warehouse_error: z
    .string()
    .nullable()
    .describe(
      "Why the warehouse could not be read, in which case `data` holds only the Metabase-managed requests, each reported as absent; `null` when it was read.",
    ),
});
export type TransformIndexListEnvelope = z.infer<typeof TransformIndexListEnvelope>;

export default defineMetabaseCommand({
  meta: { name: "list", description: "List the indexes on a transform's output table" },
  details:
    "Each entry is an index the warehouse holds, a Metabase-managed index request, or both: `metabase_managed` and `present_in_warehouse` tell which. A managed entry carries its `request`, whose `status` says where the build stands; Metabase builds a requested index when it next writes the output table.",
  requires: ["transformIndex.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    "transform-id": {
      type: "string",
      description: "Transform whose output table's indexes to list",
      required: true,
    },
  },
  outputSchema: TransformIndexListEnvelope,
  examples: [
    "mb transform-index list --transform-id 1",
    "mb transform-index list --transform-id 1 --json",
  ],
  async run({ args, ctx, getClient }) {
    const transformId = parseId(args["transform-id"], "--transform-id");
    const client = await getClient();
    const unsaidInOutput = ctx.format !== "json";
    const { data, warehouse_error } = await client.transformIndex.list({
      "transform-id": transformId,
    });

    renderListWithExtras(windowList(data, ctx.range), { warehouse_error }, transformIndexView, ctx);

    if (warehouse_error !== null && unsaidInOutput) {
      warn(
        `Could not read the warehouse indexes (${warehouse_error}); only the Metabase-managed requests are listed.`,
      );
    }
  },
});
