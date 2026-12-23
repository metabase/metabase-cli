import { DataActionCompact } from "@metabase/client/domain/data-action";
import { dataActionView } from "../../output/views/data-action";
import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { windowList } from "../../output/window";
import { featureMention } from "../../runtime/command-help";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export const DataActionListEnvelope = listEnvelopeSchema(DataActionCompact);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List data actions" },
  details: `Lists the unarchived data actions the credential can read. For an admin, a server with ${featureMention("dataAppHttpActions")} lists its HTTP actions too, with \`type\` \`http_action\`: only an import of the synced repository writes one, and \`mb http-action test\` runs one.`,
  requires: ["dataAction.list"],
  args: { ...outputFlags, ...listFlags, ...profileFlag, ...connectionFlags },
  outputSchema: DataActionListEnvelope,
  examples: ["mb data-action list", "mb data-action list --json"],
  async run({ ctx, getClient }) {
    const client = await getClient();
    const { data, total } = await client.dataAction.list();
    renderList(windowList(data, ctx.range, total), dataActionView, ctx);
  },
});
