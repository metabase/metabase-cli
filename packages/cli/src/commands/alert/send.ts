import { z } from "zod";

import { NotificationSendOutcome } from "@metabase/client/domain/notification";

import type { ResourceView } from "../../output/view";
import { renderSummary } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export const AlertSendResult = z
  .object({ id: z.number().int() })
  .extend(NotificationSendOutcome.pick({ status: true, skip_reason: true }).shape);
type AlertSendResultJson = z.infer<typeof AlertSendResult>;

const alertSendResultView: ResourceView<AlertSendResultJson> = {
  compactPick: AlertSendResult,
  tableColumns: [
    { key: "id", label: "ID" },
    { key: "status", label: "Status" },
    { key: "skip_reason", label: "Skip reason" },
  ],
};

function sendSummary(id: number, outcome: NotificationSendOutcome): string {
  if (outcome.status === "skipped") {
    const reason = outcome.skip_reason === null ? "" : `: ${outcome.skip_reason}`;
    return `Skipped alert ${id}${reason}.`;
  }
  if (outcome.status === "sent") {
    return `Sent alert ${id}.`;
  }
  return `Sent alert ${id}, unless the server skipped it; this server does not say.`;
}

export default defineMetabaseCommand({
  meta: { name: "send", description: "Send a question alert now, off-schedule" },
  details:
    "Delivers to every handler on the alert, ignoring its schedule. The server still skips the delivery when the alert's card is archived or its send condition does not hold (no rows for has_result, goal not met); status reports sent or skipped with the server's skip_reason, in the server's language, or null where the server does not say. Requires the channel to be configured on the server (email needs SMTP set up). An id that names anything other than a card alert is refused (exit 2).",
  requires: ["notification.send"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Alert id", required: true },
  },
  outputSchema: AlertSendResult,
  examples: ["mb alert send 9", "mb alert send 9 --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const outcome = await client.notification.send(id);
    renderSummary({ id, ...outcome }, alertSendResultView, sendSummary(id, outcome), ctx);
  },
});
