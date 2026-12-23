import { DashboardDetail, DashboardUpdateInput } from "@metabase/client/domain/dashboard";
import { dashboardView } from "../../output/views/dashboard";
import { renderSaved } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

import {
  CARD_REFERENCE_REFUSAL,
  DASHBOARD_LAYOUT_RULES,
  preflightDashcardCardReferences,
} from "./preflight";

export default defineMetabaseCommand({
  meta: {
    name: "update",
    description: "Update a dashboard (and optionally its dashcards/tabs) by id",
  },
  details: [
    "dashcards, tabs and parameters each replace the whole list, and an entry the list leaves out is deleted. To change one dashcard, use `mb dashboard update-dashcard`. To change a list, read it with `mb dashboard get <id> --json --fields parameters,dashcards,tabs --max-bytes 0`, edit it and send all of it. Never send back the output of a plain `get --json`: it leaves out `parameters` and each dashcard's `series` and settings, so the filters and overlaid series would be lost. The `dashboard` skill shows how to trim what you read.",
    "A body with dashcards and no tabs keeps the current tabs, and on a dashboard with several tabs every dashcard then needs its dashboard_tab_id. Send tabs to change them, or [] with every dashboard_tab_id null to remove them all.",
    [
      "Every dashcard must include card_id (a card id, or null for a virtual card). Any positive card_id is pre-flight-validated (exists and readable, not archived) before the PUT.",
      CARD_REFERENCE_REFUSAL,
    ].join(" "),
    DASHBOARD_LAYOUT_RULES,
  ].join("\n\n"),
  skills: [
    {
      skill: "dashboard",
      purpose: "24-column grid layout, filters, cross-filtering, click behavior, tabs",
    },
    { skill: "visualization", purpose: "dashcard visualization_settings" },
  ],
  requires: ["dashboard.update", "dashboard.checkCardReferences"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    id: { type: "positional", description: "Dashboard id", required: true },
  },
  inputSchema: DashboardUpdateInput,
  outputSchema: DashboardDetail,
  examples: [
    "cat patch.json | mb dashboard update 1",
    "mb dashboard update 1 --file patch.json",
    'mb dashboard update 1 --body \'{"name":"renamed"}\'',
    'mb dashboard update 1 --body \'{"dashcards":[{"id":-1,"card_id":42,"row":0,"col":0,"size_x":12,"size_y":6}]}\'',
  ],
  async run({ args, ctx, getClient, readBody }) {
    const id = parseId(args.id);
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    await preflightDashcardCardReferences(client, body.dashcards);
    const updated = await client.dashboard.update(id, body);
    renderSaved(updated, dashboardView, `Updated dashboard ${updated.id} "${updated.name}".`, ctx);
  },
});
