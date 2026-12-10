import { SyncRemoteChanges } from "@metabase/client/domain/git-sync";

import { renderSummary } from "../../output/render";
import { syncRemoteChangesView } from "../../output/views/git-sync";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { featureMention } from "../../runtime/command-help";

export default defineMetabaseCommand({
  meta: {
    name: "has-remote-changes",
    description: "Check whether the remote branch has unimported changes",
  },
  docs: "Compares the latest version on the remote branch with the version Metabase last synced, by an import or an export. The server may respond from a short-lived cache, and `cached` says when it did.",
  requires: ["gitSync.hasRemoteChanges"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    forceRefresh: {
      type: "boolean",
      description: `Bypass the server's cache and re-check the remote, where the server has ${featureMention("remoteSyncChangesCache")}`,
      default: false,
      alias: "force-refresh",
    },
  },
  outputSchema: SyncRemoteChanges,
  examples: [
    "mb git-sync has-remote-changes",
    "mb git-sync has-remote-changes --force-refresh --json",
  ],
  async run({ args, ctx, getClient }) {
    const mb = await getClient();
    const result = await mb.gitSync.hasRemoteChanges({ "force-refresh": args.forceRefresh });
    const base = result.has_changes
      ? `The remote branch has changes not yet imported (remote ${result.remote_version ?? "?"}, local ${result.local_version ?? "?"}).`
      : "Up to date with the remote branch.";
    renderSummary(result, syncRemoteChangesView, result.cached ? `${base} (cached)` : base, ctx);
  },
});
