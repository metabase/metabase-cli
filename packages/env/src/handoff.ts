export const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";

// What `<command>` inherits, beyond the caller's own environment. With both `MB_URL` and
// `MB_API_KEY` set, `mb` reads no stored profile, so even `mb -p prod` reaches the throwaway.
const SET = {
  url: "MB_URL",
  apiKey: "MB_API_KEY",
  profile: "MB_PROFILE",
  disableKeyring: "MB_CLI_DISABLE_KEYRING",
} as const;

// `mb` applies a worktree id to any URL, and reads its `METABASE_` alias too. The secrets stay with
// `mb-env`, since `<command>` may be an agent.
const REMOVED = [
  "MB_WORKTREE_ID",
  "METABASE_WORKTREE_ID",
  TOKEN_VARIABLE,
  "OP_SERVICE_ACCOUNT_TOKEN",
] as const;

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

export function childEnv(parent: Environment, handoff: Handoff): Environment {
  const env: Environment = { ...parent };
  for (const name of REMOVED) {
    delete env[name];
  }
  env[SET.url] = handoff.url;
  env[SET.apiKey] = handoff.apiKey;
  env[SET.profile] = runProfile(handoff.runId);
  env[SET.disableKeyring] = "1";
  return env;
}
