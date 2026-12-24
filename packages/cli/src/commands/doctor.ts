import type { CredentialRefresher } from "@metabase/client/auth/credential";
import {
  ConfigError,
  errorMessage,
  isNonInterruptFailure,
  MetabaseError,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
  toMetabaseError,
} from "@metabase/client/errors";
import { BAD_REQUEST_STATUS, HttpError } from "@metabase/client/http/errors";
import type { WorktreeChoice } from "@metabase/client/http/transport";
import { throwIfAborted } from "@metabase/client/signal";
import { displayUrl, requestBase } from "@metabase/client/url";
import { CapabilityError } from "@metabase/client/version/capability-error";
import { createServerProfile } from "@metabase/client/version/profile";
import { worktreeFailure } from "@metabase/client/version/requirement-check";

import packageJson from "../../package.json" with { type: "json" };
import {
  checkKeyring,
  isFileBacked,
  type KeyringCall,
  probeRecordKeyring,
  profilesFilePath,
  readProfileRecord,
} from "../core/auth/storage";
import { hooklessClient, verifyAndProbe } from "../core/auth/verify";
import { ENV_DISABLE_KEYRING, ENV_WORKTREE_ID } from "../core/env";
import {
  createCredentialRefresher,
  explicitProfileName,
  type ResolvedConfig,
  resolveProfileName,
} from "../core/config";
import {
  CHECK_PURPOSE,
  cliRelease,
  cliVersionCheck,
  CONFIG_FAILED,
  type ConfigLookup,
  configCheck,
  credentialCheck,
  type CredentialFacts,
  credentialStorageCheck,
  DoctorReport,
  entryRefused,
  keychainCheck,
  loginCommand,
  nodeCheck,
  premiumFeaturesCheck,
  type ReleaseLookup,
  serverCheck,
  type ServerOutcome,
  serverOutcome,
  serverVersionCheck,
  shownCheck,
  UNVERIFIED_REASON,
  type WorktreeLookup,
  worktreeCheck,
} from "../core/doctor";
import { errorCodeFor } from "../core/error-code";
import { fetchNpmDistTags, NpmRegistryError } from "../core/npm-registry";
import { configDir } from "../core/paths";
import { doctorReportLines, doctorReportView } from "../output/doctor";
import { pluralize } from "../output/pluralize";
import { renderVerdict, verdictFailure } from "../output/render";
import { featureMention } from "../runtime/command-help";
import { isSystemError } from "../runtime/input";
import { interruptSignal } from "../runtime/interrupt";
import { connectionFlags, formatFlags, profileFlag } from "./flags";
import { distTagsOptions, registryFlag } from "./registry-flag";
import { defineMetabaseCommand } from "./runtime";

// A registry that never answers costs the report a few seconds rather than the lookup's default
// timeout.
const REGISTRY_TIMEOUT_MS = 5_000;

const CHECK_LIST = new Intl.ListFormat("en", { type: "conjunction" }).format(
  Object.entries(CHECK_PURPOSE).map(([check, purpose]) => `\`${check}\` (${purpose})`),
);

export default defineMetabaseCommand({
  meta: {
    name: "doctor",
    description: "Check the CLI's setup and its connection to Metabase",
  },
  details: [
    `Runs these checks in this order and reports each as \`ok\`, \`warn\`, \`fail\` or \`skipped\`: ${CHECK_LIST}. A check that needs an earlier one is skipped when that one didn't pass.`,
    `Under \`${ENV_DISABLE_KEYRING}=1\`, \`credential-storage\` warns and \`keychain\` is skipped. Text prints a line per check, then the fix for each warning and failure; JSON is the list of \`{check, status, detail, fix}\`. No output holds a secret. Exits 1 when a check failed, else 0: warnings don't fail. It changes nothing, except to save a refreshed OAuth token, as any command does.`,
    `It runs on every supported server, and needs ${featureMention("remoteSyncWorktrees")} only to look up a worktree id that \`--worktree\`, \`${ENV_WORKTREE_ID}\` or the profile sets. It asks the server for the worktree that's set, \`main\` included, so a server that lets only an admin choose a worktree fails the \`worktree\` check for anyone else.`,
  ].join("\n\n"),
  requires: ["user.current", "worktree.get"],
  args: {
    ...formatFlags,
    ...profileFlag,
    ...connectionFlags,
    ...registryFlag,
  },
  outputSchema: DoctorReport,
  examples: ["mb doctor", "mb doctor --json", "mb doctor --profile staging"],
  async run({ args, ctx, getResolvedConfig }) {
    const config = await lookUpConfig(getResolvedConfig);
    const [release, server] = await Promise.all([
      lookUpRelease(args.registry),
      contactServer(config),
    ]);
    const facts = await credentialFacts(config, checkKeyring(), resolveProfileName(ctx.profile));
    const worktree = await lookUpWorktree(config, server);
    const login = loginCommand(explicitProfileName(ctx.profile));
    const storage = { ...facts, profilesFile: profilesFilePath() };
    const checks = [
      nodeCheck(process.versions.node, packageJson.engines.node),
      cliVersionCheck(packageJson.version, release),
      configCheck(config, facts, login),
      credentialStorageCheck(storage, login),
      keychainCheck(facts.keyring, facts.holder),
      serverCheck(server),
      credentialCheck(server, login),
      serverVersionCheck(server, cliRelease(packageJson.version, release)),
      premiumFeaturesCheck(server),
      worktreeCheck(worktree),
    ].map(shownCheck);
    const failures = checks.filter((entry) => entry.status === "fail").length;
    renderVerdict(
      {
        item: checks,
        view: doctorReportView,
        summaryText: () => doctorReportLines(checks).join("\n"),
        failure:
          failures === 0
            ? null
            : verdictFailure(`doctor: ${pluralize(failures, "check", "checks")} failed`),
      },
      ctx,
    );
  },
});

async function lookUpRelease(registry: string | undefined): Promise<ReleaseLookup> {
  try {
    const tags = await fetchNpmDistTags(packageJson.name, {
      ...distTagsOptions(registry),
      timeoutMs: REGISTRY_TIMEOUT_MS,
    });
    return { kind: "found", latest: tags.latest };
  } catch (error) {
    if (
      error instanceof ConfigError ||
      error instanceof NetworkError ||
      error instanceof TimeoutError ||
      error instanceof NpmRegistryError ||
      error instanceof ResponseShapeError
    ) {
      return { kind: "unknown", reason: error.message };
    }
    throw error;
  }
}

async function lookUpConfig(resolve: () => Promise<ResolvedConfig>): Promise<ConfigLookup> {
  try {
    const config = await resolve();
    // `requestBase` refuses a URL that doesn't parse with a `ConfigError`, which fails the config
    // check, and `displayUrl` drops its userinfo.
    return { kind: "found", config, url: displayUrl(requestBase(config.url)) };
  } catch (error) {
    if (error instanceof ConfigError) {
      const code = errorCodeFor(toMetabaseError(error));
      return { kind: "failed", message: errorMessage(error), code };
    }
    // Reading the profiles file turns its system errors into a `ConfigError`, so one here comes from
    // saving a refreshed OAuth token.
    if (isSystemError(error)) {
      return { kind: "unsaved", message: errorMessage(error), directory: configDir() };
    }
    throw error;
  }
}

// A saved profile whose secret is in a keychain that is disabled or won't give it up resolves no
// credential, so the config check fails as not logged in, and the profile's record still says the
// secret is there. A keychain may serve the test entry and still refuse the profile's own.
async function credentialFacts(
  config: ConfigLookup,
  keyring: KeyringCall,
  profileName: string,
): Promise<CredentialFacts> {
  if (config.kind === "found") {
    const { sources, profile } = config.config;
    if (sources.credential !== "stored") {
      return { keyring, holder: sources.credential };
    }
    const fileBacked = isFileBacked(await readProfileRecord(profile));
    return { keyring, holder: fileBacked ? "file" : "keychain" };
  }
  if (config.kind === "unsaved" || config.code !== "auth.not-logged-in") {
    return { keyring, holder: null };
  }
  const record = await readProfileRecord(profileName);
  if (record === null || isFileBacked(record)) {
    return { keyring, holder: null };
  }
  if (keyring.kind !== "reached") {
    return { keyring, holder: "keychain" };
  }
  const entries = probeRecordKeyring(record);
  return entries.kind === "failed"
    ? { keyring: entryRefused(entries.reason), holder: "keychain" }
    : { keyring, holder: null };
}

// `verifyAndProbe` reports every failure as a result, an interrupt included, so an interrupt is
// rethrown here and the command ends as interrupted. It names no worktree, so a worktree the server
// lacks fails only the worktree check.
async function contactServer(config: ConfigLookup): Promise<ServerOutcome> {
  if (config.kind !== "found") {
    return { kind: "not-contacted" };
  }
  const { url, credential, profile } = config.config;
  const renewal = watchedRefresher(profile);
  const verification = await verifyAndProbe(url, credential, {
    refresh: renewal.refresh,
    signal: interruptSignal,
  });
  throwIfAborted(interruptSignal);
  const unsaved = renewal.saveFailure();
  if (unsaved !== null && !verification.ok) {
    return {
      kind: "unsaved",
      url: config.url,
      message: errorMessage(unsaved),
      directory: configDir(),
      server: verification.server,
    };
  }
  return serverOutcome(config, verification);
}

interface WatchedRefresher {
  refresh: CredentialRefresher;
  // The system error saving a renewed token raised, or `null`.
  saveFailure: () => Error | null;
}

// The server answers 401 to an access token it no longer takes, however long the token has left to
// run, and the transport renews it then. The refresher's own refusals are `MetabaseError`s, some with
// a `code`, and reading the profiles file turns its system errors into one, so any other system
// error comes from saving the renewed token. It fails whichever read asked for the renewal.
function watchedRefresher(profile: string): WatchedRefresher {
  const refresh = createCredentialRefresher(profile);
  let saveFailure: Error | null = null;
  return {
    refresh: async () => {
      try {
        return await refresh();
      } catch (error) {
        if (!(error instanceof MetabaseError) && isSystemError(error)) {
          saveFailure = error;
        }
        throw error;
      }
    },
    saveFailure: () => saveFailure,
  };
}

// The lookup names the worktree as every other command does, on a client without the command's
// hooks, so it saves no probe to the profile and prints no skew notice. A server that lets only an
// admin choose a worktree refuses anyone else a request naming one, `main` included. A server
// without worktrees either ignores the name and works in the main app, or refuses any id but
// `main`'s, so the properties the server check read decide first whether it has the id.
async function lookUpWorktree(
  config: ConfigLookup,
  server: ServerOutcome,
): Promise<WorktreeLookup> {
  if (config.kind !== "found") {
    return { kind: "unchecked", reason: CONFIG_FAILED };
  }
  const choice = config.config.worktree;
  if (choice === null) {
    return { kind: "none" };
  }
  if (server.kind !== "verified") {
    return { kind: "unchecked", reason: UNVERIFIED_REASON[server.kind] };
  }
  const probed = createServerProfile(server.server);
  if (choice !== "main") {
    const unsupported = worktreeFailure(probed);
    if (unsupported !== null) {
      return { kind: "unsupported", id: choice, message: unsupported.detail };
    }
  }
  const { url, credential, profile } = config.config;
  const client = hooklessClient(url, credential, {
    refresh: createCredentialRefresher(profile),
    signal: interruptSignal,
    worktree: choice,
    trustedServer: probed,
  });
  try {
    if (choice === "main") {
      await client.user.current({ signal: interruptSignal });
      return { kind: "main" };
    }
    const { id, branch } = await client.worktree.get(choice, { signal: interruptSignal });
    return { kind: "found", id, branch };
  } catch (error) {
    return failedLookup(error, choice);
  }
}

// The client refuses an id on a server without worktrees, and the server answers the rest. An
// answer the client can't read is the server's answer all the same.
function failedLookup(error: unknown, choice: WorktreeChoice): WorktreeLookup {
  if (error instanceof HttpError) {
    return answeredLookup(error, choice);
  }
  if (error instanceof ResponseShapeError) {
    return { kind: "failed", worktree: choice, message: error.userMessage };
  }
  if (error instanceof CapabilityError && choice !== "main") {
    return { kind: "unsupported", id: choice, message: error.userMessage };
  }
  if (isNonInterruptFailure(error)) {
    return { kind: "unknown", worktree: choice, message: error.userMessage };
  }
  throw error;
}

// A server with worktrees answers a request naming an id it lacks with a 400.
function answeredLookup(error: HttpError, choice: WorktreeChoice): WorktreeLookup {
  if (error.kind === "forbidden") {
    return { kind: "forbidden", message: error.userMessage };
  }
  const saysNoSuchWorktree =
    error.kind === "resource-missing" || error.status === BAD_REQUEST_STATUS;
  if (saysNoSuchWorktree && choice !== "main") {
    return { kind: "missing", id: choice, message: error.userMessage };
  }
  return { kind: "failed", worktree: choice, message: error.userMessage };
}
