import { TransformJobRunResult } from "@metabase/client/domain/transform-job";

import type { ResourceView } from "../../output/view";
import { renderSummary } from "../../output/render";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseId } from "../parse-id";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

// The e2e suite drives this command and parses its output against the result schema.
export { TransformJobRunResult };
export type TransformJobRunResultJson = TransformJobRunResult;

const transformJobRunResultView: ResourceView<TransformJobRunResultJson> = {
  compactPick: TransformJobRunResult,
  tableColumns: [
    { key: "started", label: "Started" },
    { key: "run_id", label: "Run" },
    { key: "message", label: "Message" },
  ],
};

function runSummary(id: number, result: TransformJobRunResult): string {
  if (result.started === null) {
    return `Requested a run of transform job ${id}; this server does not say whether one started.`;
  }
  if (!result.started) {
    return `Transform job ${id} was not started (already running, or it resolves to no transforms).`;
  }
  if (result.run_id === null) {
    return `Started transform job ${id}.`;
  }
  return `Started transform job ${id} as run ${result.run_id}.`;
}

export default defineMetabaseCommand({
  meta: { name: "run", description: "Trigger a transform job run by id" },
  details: [
    "Starts the job and returns immediately. The job runs every transform carrying one of its tags, plus those transforms' dependencies.",
    `A server with ${featureMention("transformJobRunSkipsFreshDependencies")} skips the dependencies that are already fresh unless --force-refresh is given; an older one runs every dependency, so the flag changes nothing there.`,
    `A server with ${featureMention("transformJobRunNeedsTags")} refuses with 403 a run of a job that has no tags, or one asked for from a remote-sync worktree other than the default, so a 403 there may mean the job has no tags rather than a missing permission.`,
    `An older server with ${featureMention("transformJobRunIdIsNumeric")} answers a job without tags as not started (\`started: false\`); one without it says only that the run was requested (\`started: null\`), whatever happened.`,
  ].join(" "),
  requires: ["transformJob.run"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    "force-refresh": {
      type: "boolean",
      description: "Re-run the whole plan, including dependencies that are already fresh",
      default: false,
    },
    id: { type: "positional", description: "Transform job id", required: true },
  },
  outputSchema: TransformJobRunResult,
  examples: ["mb transform-job run 1", "mb transform-job run 1 --force-refresh --json"],
  async run({ args, ctx, getClient }) {
    const id = parseId(args.id);
    const client = await getClient();
    const result = await client.transformJob.run(id, { run_all: args["force-refresh"] === true });
    renderSummary(result, transformJobRunResultView, runSummary(id, result), ctx);
  },
});
