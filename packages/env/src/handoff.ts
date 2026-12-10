// The throwaway Metabase `<command>` reaches, and the run whose profile name it borrows.
export interface Handoff {
  url: string;
  apiKey: string;
  runId: string;
}

// `<command>` may be an agent, whose environment reaches its inference provider, so it gets no
// secret `mb-env` was started with. `MB_WORKTREE_ID` is no secret, but `mb` applies it to any URL.
const REMOVED: ReadonlySet<string> = new Set([
  "MB_PREMIUM_EMBEDDING_TOKEN",
  "OP_SERVICE_ACCOUNT_TOKEN",
  "MB_WORKTREE_ID",
]);

// `<command>`'s environment: the caller's, pointed at the throwaway Metabase. With `MB_URL` and
// `MB_API_KEY` both set `mb` reads no stored profile, so even `mb -p prod` reaches the throwaway;
// an `mb auth login` inside `<command>` writes a profile named for this run, to the file only.
export function childEnvironment(parent: NodeJS.ProcessEnv, handoff: Handoff): NodeJS.ProcessEnv {
  const kept = Object.entries(parent).filter(([name]) => !REMOVED.has(name));
  return {
    ...Object.fromEntries(kept),
    MB_URL: handoff.url,
    MB_API_KEY: handoff.apiKey,
    MB_PROFILE: `env-${handoff.runId}`,
    MB_CLI_DISABLE_KEYRING: "1",
  };
}
