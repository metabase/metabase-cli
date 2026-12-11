export const TOKEN_VARIABLE = "MB_PREMIUM_EMBEDDING_TOKEN";
export const RUN_MODE_VARIABLE = "MB_RUN_MODE";
export const STORE_URL_VARIABLE = "METASTORE_DEV_SERVER_URL";
const OP_TOKEN_VARIABLE = "OP_SERVICE_ACCOUNT_TOKEN";
// mb-env reaches `mb` through its CLI alone, by this name on PATH.
export const MB = "mb";

// The secrets mb-env may be started with: the license token, the token store's URL, which CI keeps
// as a secret, and a 1Password service account's token.
const SECRET_VARIABLES = [TOKEN_VARIABLE, STORE_URL_VARIABLE, OP_TOKEN_VARIABLE] as const;
const SECRETS: ReadonlySet<string> = new Set(SECRET_VARIABLES);

// What picks a Metabase, a credential, a profile or a worktree for `mb`, under its `MB_` name and
// the deprecated `METABASE_` alias `mb` still reads. `childEnv` sets the run's own URL, key and
// profile in their place.
const SELECTION = [
  "MB_URL",
  "MB_API_KEY",
  "MB_PROFILE",
  "MB_WORKTREE_ID",
  "METABASE_URL",
  "METABASE_API_KEY",
  "METABASE_PROFILE",
  "METABASE_WORKTREE_ID",
] as const;

// `<command>` may be an agent, whose environment reaches its inference provider, so it gets none of
// the secrets, nor the caller's own selection: a `METABASE_API_KEY` for production is a secret too,
// and `mb` applies a worktree id to any URL. A 1Password Connect token opens a vault as the service
// account token does.
const REMOVED: ReadonlySet<string> = new Set([
  ...SECRET_VARIABLES,
  ...SELECTION,
  "OP_CONNECT_TOKEN",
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
// variable but the secrets, which none of them, nor a hook they run, needs.
export function withoutSecrets(env: Environment): Environment {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !SECRETS.has(name)));
}

// The caller's environment for a secret manager (`op`, `security`, `secret-tool`): every variable but
// the license token and the token store's URL. A 1Password token stays: `op` signs in with it.
export function forSecretManager(env: Environment): Environment {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => name !== TOKEN_VARIABLE && name !== STORE_URL_VARIABLE),
  );
}

// The values of the secrets the caller set, which no line mb-env prints may carry.
export function secretValues(env: Environment): string[] {
  return SECRET_VARIABLES.flatMap((name) => {
    const value = env[name];
    return value === undefined || value === "" ? [] : [value];
  });
}

// The environment of an `mb` call mb-env makes on its own behalf (`auth status`, `login`, `logout`):
// the caller's, less the secrets and whatever would pick a Metabase, a profile or a worktree in
// place of the flags mb-env passes. A login would store the worktree `MB_WORKTREE_ID` names.
export function mbEnv(parent: Environment): Environment {
  const kept = Object.entries(withoutSecrets(parent)).filter(([name]) => !MB_SELECTION.has(name));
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
