import { DashboardCompact, DashboardListFilter } from "@metabase/client/domain/dashboard";
import { dashboardView } from "../../output/views/dashboard";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { choiceArg } from "../../runtime/citty";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { parseEnumFlag } from "../parse-enum";
import { defineMetabaseCommand } from "../runtime";

export const DashboardListEnvelope = listEnvelopeSchema(DashboardCompact);

const filterFlag = choiceArg(
  {
    type: "string",
    description: `Filter preset: ${DashboardListFilter.options.join("|")}`,
    default: "all",
  },
  DashboardListFilter.options,
);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List dashboards" },
  details:
    "Leaves out each dashboard's dashcards and tabs, which `mb dashboard get <id>` returns. `--filter archived` lists archived dashboards instead of active ones.",
  requires: ["dashboard.list"],
  args: {
    ...outputFlags,
    ...listFlags,
    ...profileFlag,
    ...connectionFlags,
    filter: filterFlag,
  },
  outputSchema: DashboardListEnvelope,
  examples: [
    "mb dashboard list",
    "mb dashboard list --json",
    "mb dashboard list --filter archived --json",
  ],
  async run({ args, ctx, getClient }) {
    const filter = parseEnumFlag(args.filter, filterFlag, "filter");
    const client = await getClient();
    const { data, total } = await client.dashboard.list({ f: filter });
    renderList(windowList(data, ctx.range, total), dashboardView, ctx);
  },
});
