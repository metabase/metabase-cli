export const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";

// `<command>` may be an agent, whose environment reaches its inference provider, so it gets no
// secret `mb-env` was started with; the token store's URL is a CI secret too. `MB_WORKTREE_ID` is no
// secret, but `mb` applies it to any URL, and reads its `METABASE_` alias as well.
const REMOVED: ReadonlySet<string> = new Set([
  TOKEN_VARIABLE,
  "OP_SERVICE_ACCOUNT_TOKEN",
  "METASTORE_DEV_SERVER_URL",
  "MB_WORKTREE_ID",
  "METABASE_WORKTREE_ID",
]);

export interface Handoff {
  url: string;
  apiKey: string;
  runId: string;
}

export type Environment = Record<string, string | undefined>;

// A login inside `<command>` writes this profile, never `default`, and keeps it out of the
// keychain, whose entries are named by profile only.
export function runProfile(runId: string): string {
  return `env-${runId}`;
}

// `<command>`'s environment: the caller's, pointed at the throwaway Metabase. With `MB_URL` and
// `MB_API_KEY` both set, `mb` reads no stored profile, so even `mb -p prod` reaches the throwaway.
export function childEnv(parent: Environment, handoff: Handoff): Environment {
  const kept = Object.entries(parent).filter(([name]) => !REMOVED.has(name));
  return {
    ...Object.fromEntries(kept),
    MB_URL: handoff.url,
    MB_API_KEY: handoff.apiKey,
    MB_PROFILE: runProfile(handoff.runId),
    MB_CLI_DISABLE_KEYRING: "1",
  };
}
