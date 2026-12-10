import { Notification } from "@metabase/client/domain/notification";
import { notificationView } from "../../output/views/notification";
import { renderItem } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: { name: "get", description: "Get a question alert by id" },
  details:
    "`--full` includes the hydrated card the alert watches, alongside its schedules and handlers. An id that names anything other than a card alert is refused (exit 2).",
  docs: "The compact view holds `id`, `payload_type`, `active`, `creator_id`, the `payload` (`card_id`, `send_condition`, `send_once`), the cron `subscriptions`, and the `handlers` with their recipients.",
  requires: ["notification.get"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    id: { type: "positional", description: "Alert id", required: true },
  },
  outputSchema: Notification,
  examples: ["mb alert get 9", "mb alert get 9 --full --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const alert = await client.notification.get(id);
    renderItem(alert, notificationView, ctx);
  },
});
