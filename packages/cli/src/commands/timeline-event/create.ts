import { TimelineEvent, TimelineEventCreateInput } from "@metabase/client/domain/timeline";
import { timelineEventView } from "../../output/views/timeline";
import { renderSaved } from "../../output/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create a timeline event from JSON" },
  details:
    "The JSON body needs `name`, `timestamp` (ISO 8601), `timezone` (IANA name like UTC or America/New_York), `time_matters` (true when the time of day is significant, false when only the date is), and `timeline_id` (create the timeline first: none is created for you); optional fields: `description`, `icon` (star|cake|mail|warning|bell|cloud, default: the timeline's icon).",
  docs: `On a server with ${featureMention("timelineExtendedIcons")}, \`icon\` also takes \`mail_at\`, \`info\`, \`note\` and \`event\`.`,
  requires: ["timelineEvent.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
  },
  inputSchema: TimelineEventCreateInput,
  outputSchema: TimelineEvent,
  examples: [
    'mb timeline-event create --body \'{"name":"v2 launch","timestamp":"2026-07-01T00:00:00Z","timezone":"UTC","time_matters":false,"timeline_id":1}\'',
    "cat event.json | mb timeline-event create",
    "mb timeline-event create --file event.json",
  ],
  async run({ args, ctx, getClient, readBody }) {
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const created = await client.timelineEvent.create(body);
    renderSaved(
      created,
      timelineEventView,
      `Created timeline event ${created.id} "${created.name}".`,
      ctx,
    );
  },
});
