import { featureMention } from "../../runtime/command-help";

type SyncRun = "import" | "export";

export function mergeRefusal(run: SyncRun): string {
  return `\`--merge\` is refused (exit 2) on a server without ${featureMention("remoteSyncMerge")}, which would run a plain ${run} instead.`;
}
