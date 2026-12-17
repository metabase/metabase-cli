import { HttpServiceCompact } from "@metabase/client/domain/http-service";

import { renderList } from "../../output/render";
import { listEnvelopeSchema } from "../../output/types";
import { httpServiceView } from "../../output/views/http-service";
import { windowList } from "../../output/window";
import { connectionFlags, listFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";

export const HttpServiceListEnvelope = listEnvelopeSchema(HttpServiceCompact);

export default defineMetabaseCommand({
  meta: { name: "list", description: "List the services HTTP actions call, in name order" },
  details:
    "A service holds the setup every HTTP action of one backend shares: the root of its URL, its headers and how its actions read the response, and the secrets and variables those use. Each action names one by its entity ID. `builtin` is the key of a service Metabase ships (Type Built-in), `null` for a custom one, which only the synced git repository's `services/` folder holds. `status` is `needs-setup` while a secret or variable that the service or its actions use has no value and no default, or while the service sends the user's identity and the instance can't sign it, and `status_reasons` says why: `mb http-service values` lists the secrets and variables. `action_count` counts the actions that call it, archived ones included. Admins only.",
  skills: [{ skill: "http-action", purpose: "pick a service for an action" }],
  requires: ["httpService.list"],
  args: { ...outputFlags, ...listFlags, ...profileFlag, ...connectionFlags },
  outputSchema: HttpServiceListEnvelope,
  examples: ["mb http-service list", "mb http-service list --json"],
  async run({ ctx, getClient }) {
    const client = await getClient();
    const { data, total } = await client.httpService.list();
    renderList(windowList(data, ctx.range, total), httpServiceView, ctx);
  },
});
