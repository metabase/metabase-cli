import { DashboardDetail } from "@metabase/client/domain/dashboard";
import { dashboardView } from "../../output/views/dashboard";
import { renderItem } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "get", description: "Get a dashboard by id" },
  details:
    "The compact view leaves out the filters (`parameters`) and each dashcard's `series` and settings, so never send it back through `mb dashboard update`. Read the filters with `--fields parameters`.",
  docs: "The compact view carries `id`, `name`, `description`, `archived`, `collection_id`, and the `dashcards` and `tabs` in compact form (each dashcard's `id`, `card_id`, tab, position, size and `parameter_mappings`). `--full` returns the whole hydrated dashboard, each dashcard with its card.",
  requires: ["dashboard.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Dashboard id", required: true },
  },
  outputSchema: DashboardDetail,
  examples: ["mb dashboard get 1", "mb dashboard get 1 --json", "mb dashboard get 1 --json --full"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const dashboard = await client.dashboard.get(id);
    renderItem(dashboard, dashboardView, ctx);
  },
});
