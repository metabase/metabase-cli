import { BreakingSourceCompact } from "@metabase/client/domain/dependency";

import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { breakingSourceView } from "../../output/views/dependency";
import { collectForOutput } from "../../output/window";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

import { itemFilterFlags, readItemFilters } from "./filter-flags";
import { featureMention } from "../../runtime/command-help";

export const DependencyBreakingListEnvelope = listEnvelopeSchema(BreakingSourceCompact);

export default defineMetabaseCommand({
  meta: {
    name: "breaking",
    description: "List the entities whose dependents carry query errors, across the whole instance",
  },
  details: `Each row is a source of breakage with \`dependents_errors\`, the validation errors query analysis traced back to it, each naming the dependent it was found in. Without \`--types\`, cards and tables are listed, and on a server with ${featureMention("dependencySegmentMeasureActionErrorSources")} every kind that can be a source. A table, a card or a transform can be a source, and on such a server a segment, a measure or an action too; any other kind lists nothing. The server pages the answer, so \`total\` is its count and \`--limit\` / \`--offset\` size the request.`,
  docs: `Each error names its dependent as \`analyzed_entity_type\` and \`analyzed_entity_id\`, and carries an \`error_type\`. A transform can be a source only on a server with ${featureMention("dependencyTransformErrorSources")} and on some earlier patch releases.`,
  requires: ["dependency.breakingPages"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    ...itemFilterFlags,
  },
  outputSchema: DependencyBreakingListEnvelope,
  examples: [
    "mb dependency breaking",
    "mb dependency breaking --types table --json",
    "mb dependency breaking --sort-column dependents-errors --sort-direction desc --json",
  ],
  async run({ args, ctx, getClient }) {
    const filters = readItemFilters(args);
    const client = await getClient();
    const envelope = await collectForOutput(
      (request) => client.dependency.breakingPages(filters, request),
      breakingSourceView,
      ctx,
    );
    renderList(envelope, breakingSourceView, ctx);
  },
});
