export const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";
// mb-env reaches `mb` through its CLI alone, by this name on PATH.
export const MB = "mb";

// `<command>` may be an agent, whose environment reaches its inference provider, so it gets no
// secret `mb-env` was started with; the token store's URL is a CI secret too. `MB_WORKTREE_ID` is no
// secret, but `mb` applies it to any URL, and reads its `METABASE_` alias as well.
const REMOVED: ReadonlySet<string> = new Set([
  TOKEN_VARIABLE,
  "OP_SERVICE_ACCOUNT_TOKEN",
  "OP_CONNECT_TOKEN",
  "METASTORE_DEV_SERVER_URL",
  "MB_WORKTREE_ID",
  "METABASE_WORKTREE_ID",
]);
// `op signin` exports one session token per account, `OP_SESSION_<account>`: with it, `op read`
// opens the vault as the service account token does.
const OP_SESSION_PREFIX = "OP_SESSION_";
// What `mb` reads to pick a Metabase, a profile or a worktree, under its own name or its legacy
// `METABASE_` one.
const MB_SELECTION: ReadonlySet<string> = new Set(
  ["URL", "API_KEY", "PROFILE", "WORKTREE_ID"].flatMap((name) => [
    `MB_${name}`,
    `METABASE_${name}`,
  ]),
);
// Keychain entries are named by profile only, so a profile mb-env has `mb` write keeps its key in
// `profiles.json`, beside the record its logout removes.
const KEYRING_OFF = { MB_CLI_DISABLE_KEYRING: "1" } as const;

interface Handoff {
  url: string;
  apiKey: string;
  runId: string;
  // The variables `--db` read secrets from.
  secretVariables: readonly string[];
}

export type Environment = Record<string, string | undefined>;

// The caller's environment for a program mb-env runs on its own behalf (git, java, mb): every
// variable but the license token, which none of them, nor a hook they run, needs.
export function withoutToken(env: Environment): Environment {
  return Object.fromEntries(Object.entries(env).filter(([name]) => name !== TOKEN_VARIABLE));
}

// The environment of an `mb` call mb-env makes on its own behalf (`auth status`, `login`, `logout`):
// the caller's, less the license token and whatever would pick a Metabase, a profile or a worktree
// in place of the flags mb-env passes. A login would store the worktree `MB_WORKTREE_ID` names.
export function mbEnv(parent: Environment): Environment {
  const kept = Object.entries(withoutToken(parent)).filter(([name]) => !MB_SELECTION.has(name));
  return { ...Object.fromEntries(kept), ...KEYRING_OFF };
}

// A login inside `<command>` writes this profile, never `default`, and keeps it out of the
// keychain, whose entries are named by profile only.
export function runProfile(runId: string): string {
  return `env-${runId}`;
}

// `<command>`'s environment: the caller's, pointed at the throwaway Metabase. With `MB_URL` and
// `MB_API_KEY` both set, `mb` reads no stored profile, so even `mb -p prod` reaches the throwaway.
function isSecretVariable(name: string, handoff: Handoff): boolean {
  return (
    REMOVED.has(name) ||
    name.startsWith(OP_SESSION_PREFIX) ||
    handoff.secretVariables.includes(name)
  );
}

export function childEnv(parent: Environment, handoff: Handoff): Environment {
  const kept = Object.entries(parent).filter(([name]) => !isSecretVariable(name, handoff));
  return {
    ...Object.fromEntries(kept),
    MB_URL: handoff.url,
    MB_API_KEY: handoff.apiKey,
    MB_PROFILE: runProfile(handoff.runId),
    ...KEYRING_OFF,
  };
}
