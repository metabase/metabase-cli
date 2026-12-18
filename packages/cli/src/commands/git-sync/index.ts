import { DEFAULT_MAX_INTERVAL_MS } from "@metabase/client/poll";

import { defineCommandGroup } from "../group";
import { featureMention } from "../../runtime/command-help";

export default defineCommandGroup({
  name: "git-sync",
  description: "Sync Metabase content with a git remote",
  docs: [
    "Only admins can run these commands: the server refuses anyone else (exit 1). The tracked branch is a setting only admins see, so a command that needs it refuses first (exit 2) when it can't read one.",
    "## Import and export use the tracked branch",
    `[mb git-sync import](#mb-git-sync-import), [mb git-sync export](#mb-git-sync-export) and [mb git-sync export-preflight](#mb-git-sync-export-preflight) work by default on the branch that git-sync tracks: a setting that the server's environment can also set. \`import --branch\` imports the branch you name instead, and once that import succeeds, git-sync tracks that branch. Only a server with ${featureMention("remoteSyncBranchGuard")} needs a tracked branch for an export, and only one with ${featureMention("remoteSyncImportRequiresBranchAssertion")} for an import. Elsewhere \`import\` goes through, and \`export\` writes to the branch the server tracks.`,
    "## Import, export and stash wait for their task",
    `[mb git-sync import](#mb-git-sync-import), [mb git-sync export](#mb-git-sync-export) and [mb git-sync stash](#mb-git-sync-stash) start a task on the server and wait for it to end, as [mb git-sync wait](#mb-git-sync-wait) does. A wait polls at once, then after \`--interval\`, and doubles the delay after each poll, up to ${DEFAULT_MAX_INTERVAL_MS} ms.`,
  ].join("\n\n"),
  skills: [
    { skill: "git-sync", purpose: "import/export round-trip and dirty checks" },
    { skill: "serialization", purpose: "lint a branch's files before an import" },
  ],
  subCommands: {
    status: () => import("./status").then((mod) => mod.default),
    "is-dirty": () => import("./is-dirty").then((mod) => mod.default),
    "has-remote-changes": () => import("./has-remote-changes").then((mod) => mod.default),
    dirty: () => import("./dirty").then((mod) => mod.default),
    "current-task": () => import("./current-task").then((mod) => mod.default),
    "cancel-task": () => import("./cancel-task").then((mod) => mod.default),
    wait: () => import("./wait").then((mod) => mod.default),
    import: () => import("./import").then((mod) => mod.default),
    export: () => import("./export").then((mod) => mod.default),
    "export-preflight": () => import("./export-preflight").then((mod) => mod.default),
    stash: () => import("./stash").then((mod) => mod.default),
    branches: () => import("./branches").then((mod) => mod.default),
    "create-branch": () => import("./create-branch").then((mod) => mod.default),
    "add-collection": () => import("./add-collection").then((mod) => mod.default),
    "remove-collection": () => import("./remove-collection").then((mod) => mod.default),
  },
});
