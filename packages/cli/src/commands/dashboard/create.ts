import {
  Dashboard,
  DashboardCreateInput,
  DashboardLayoutInput,
} from "@metabase/client/domain/dashboard";
import { dashboardView } from "../../output/views/dashboard";
import { renderSaved } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

import {
  CARD_REFERENCE_REFUSAL,
  DASHBOARD_LAYOUT_RULES,
  preflightDashcardCardReferences,
  wrapChainedDashboardWriteError,
} from "./preflight";

const DashboardCreateBody = DashboardCreateInput.extend(DashboardLayoutInput.shape);

export default defineMetabaseCommand({
  meta: {
    name: "create",
    description: "Create a dashboard from JSON",
  },
  details: [
    "Every dashcard must include card_id (a card id, or null for a virtual card). Any positive card_id is pre-flight-validated (exists and readable, not archived) before the dashboard is created.",
    CARD_REFERENCE_REFUSAL,
    DASHBOARD_LAYOUT_RULES,
    "The body takes the same `dashcards`, `tabs` and `parameters` as `mb dashboard update`, so one call can lay out the whole dashboard.",
  ].join(" "),
  docs: [
    "With dashcards in the body, a follow-up update applies them and the tabs, and the command prints the dashboard as that update left it; when that update fails, the dashboard still exists.",
    "If the follow-up update fails, the error reads `dashboard <id> created but the follow-up update to dashboard <id> failed: <reason>; dashcards not applied`. Send the layout again with `mb dashboard update <id> --body '{\"dashcards\":[…]}'`, or archive the dashboard with [`mb dashboard archive`](#mb-dashboard-archive).",
  ].join("\n\n"),
  skills: [
    {
      skill: "dashboard",
      purpose: "24-column grid layout, filters, cross-filtering, click behavior, tabs",
    },
    { skill: "visualization", purpose: "dashcard visualization_settings" },
  ],
  requires: ["dashboard.create", "dashboard.update", "dashboard.checkCardReferences"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
  },
  inputSchema: DashboardCreateBody,
  outputSchema: Dashboard,
  examples: [
    "cat dashboard.json | mb dashboard create",
    "mb dashboard create --file dashboard.json",
    'mb dashboard create --body \'{"name":"My Dashboard","collection_id":4}\'',
    'mb dashboard create --body \'{"name":"D","dashcards":[{"id":-1,"card_id":42,"row":0,"col":0,"size_x":12,"size_y":6}]}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    const { dashcards, tabs, ...createOnly } = body;
    const client = await getClient();
    await preflightDashcardCardReferences(client, dashcards);
    const created = await client.dashboard.create(createOnly);
    if (dashcards === undefined && tabs === undefined) {
      renderSaved(
        created,
        dashboardView,
        `Created dashboard ${created.id} "${created.name}".`,
        ctx,
      );
      return;
    }
    const updated = await client.dashboard
      .update(created.id, { dashcards, tabs })
      .catch((error: unknown) => {
        throw wrapChainedDashboardWriteError(error, created.id);
      });
    renderSaved(updated, dashboardView, `Created dashboard ${updated.id} "${updated.name}".`, ctx);
  },
});
