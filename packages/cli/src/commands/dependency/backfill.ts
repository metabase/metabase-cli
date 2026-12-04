import { DependencyBackfillStatus } from "@metabase/client/domain/dependency";
import { DEFAULT_TIMEOUT_MS } from "@metabase/client/http/transport";

import { renderItem } from "../../output/render";
import { dependencyBackfillStatusView } from "../../output/views/dependency";
import { interruptSignal } from "../../runtime/interrupt";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";

export default defineMetabaseCommand({
  meta: {
    name: "backfill",
    description:
      "Backfill the dependency graph on demand instead of waiting for the background job",
  },
  details:
    "The server computes the dependencies of every pending entity before it answers, so the request waits for the whole drain. An attempt that outlasts the response-header limit is resent, and --timeout bounds every attempt together; raise it on an instance with a large backlog. Answers the backfill status in the shape `mb dependency backfill-status` prints: `complete` and the `failed` entities (`{ type, id }`) the job gave up on. Needs Metabase v67 or newer. Superusers only.",
  requires: ["dependency.backfill"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    timeout: {
      type: "string",
      description: "Deadline in ms across every attempt",
      default: String(DEFAULT_TIMEOUT_MS),
    },
  },
  outputSchema: DependencyBackfillStatus,
  examples: [
    "mb dependency backfill",
    "mb dependency backfill --json",
    "mb dependency backfill --timeout 300000",
  ],
  async run({ args, ctx, getClient }) {
    const timeoutMs = parseId(args.timeout, "timeout");
    const client = await getClient();
    const status = await client.dependency.backfill({ timeoutMs, signal: interruptSignal });
    renderItem(status, dependencyBackfillStatusView, ctx);
  },
});
