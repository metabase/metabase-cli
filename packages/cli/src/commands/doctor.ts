import {
  ConfigError,
  errorMessage,
  isNonInterruptFailure,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
  toMetabaseError,
} from "@metabase/client/errors";
import { BAD_REQUEST_STATUS, HttpError } from "@metabase/client/http/errors";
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
  type CredentialHolder,
  credentialCheck,
  credentialStorageCheck,
  DoctorReport,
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
    `It runs on every supported server, and needs ${featureMention("remoteSyncWorktrees")} only to look up a worktree id that \`--worktree\`, \`${ENV_WORKTREE_ID}\` or the profile sets.`,
  ].join(" "),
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
    const keyring = checkKeyring();
    const holder = await credentialHolder(config, keyring, resolveProfileName(ctx.profile));
    const worktree = await lookUpWorktree(config, server);
    const login = loginCommand(explicitProfileName(ctx.profile));
    const storage = { keyring, profilesFile: profilesFilePath(), holder };
    const checks = [
      nodeCheck(process.versions.node, packageJson.engines.node),
      cliVersionCheck(packageJson.version, release),
      configCheck(config, holder, login),
      credentialStorageCheck(storage, login),
      keychainCheck(keyring, holder),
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
    // Resolving saves a refreshed OAuth token, so a file the OS won't write fails it too.
    if (error instanceof ConfigError || isSystemError(error)) {
      const code = errorCodeFor(toMetabaseError(error));
      return { kind: "failed", message: errorMessage(error), code };
    }
    throw error;
  }
}

// A saved profile whose secret is in a keychain that can't be read resolves no credential, so the
// config check fails as not logged in, and the profile's record still says the secret is there.
async function credentialHolder(
  config: ConfigLookup,
  keyring: KeyringCall,
  profileName: string,
): Promise<CredentialHolder> {
  if (config.kind === "failed") {
    if (config.code !== "auth.not-logged-in" || keyring.kind !== "failed") {
      return null;
    }
    const record = await readProfileRecord(profileName);
    return record === null || isFileBacked(record) ? null : "keychain";
  }
  const { sources, profile } = config.config;
  if (sources.credential !== "stored") {
    return sources.credential;
  }
  return isFileBacked(await readProfileRecord(profile)) ? "file" : "keychain";
}

// `verifyAndProbe` reports every failure as a result, an interrupt included, so an interrupt is
// rethrown here and the command ends as interrupted. It names no worktree, so a worktree the server
// lacks fails only the worktree check.
async function contactServer(config: ConfigLookup): Promise<ServerOutcome> {
  if (config.kind === "failed") {
    return { kind: "not-contacted" };
  }
  const { url, credential, profile } = config.config;
  const verification = await verifyAndProbe(url, credential, {
    refresh: createCredentialRefresher(profile),
    signal: interruptSignal,
  });
  throwIfAborted(interruptSignal);
  return serverOutcome(config, verification);
}

// The lookup runs on a client without the command's hooks, so it saves no probe to the profile and
// prints no skew notice. A server without worktrees ignores or refuses a request that names one, so
// the properties the server checks read decide first whether it has them.
async function lookUpWorktree(
  config: ConfigLookup,
  server: ServerOutcome,
): Promise<WorktreeLookup> {
  if (config.kind === "failed") {
    return { kind: "unchecked", reason: CONFIG_FAILED };
  }
  const choice = config.config.worktree;
  if (choice === null) {
    return { kind: "none" };
  }
  if (choice === "main") {
    return { kind: "main" };
  }
  if (server.kind !== "verified") {
    return { kind: "unchecked", reason: UNVERIFIED_REASON[server.kind] };
  }
  const unsupported = worktreeFailure(createServerProfile(server.server));
  if (unsupported !== null) {
    return { kind: "unsupported", id: choice, message: unsupported.detail };
  }
  const { url, credential, profile } = config.config;
  const client = hooklessClient(url, credential, {
    refresh: createCredentialRefresher(profile),
    signal: interruptSignal,
  });
  try {
    const { id, branch } = await client.worktree.get(choice, { signal: interruptSignal });
    return { kind: "found", id, branch };
  } catch (error) {
    return failedLookup(error, choice);
  }
}

function saysNoSuchWorktree(error: HttpError): boolean {
  return error.kind === "resource-missing" || error.status === BAD_REQUEST_STATUS;
}

// A server with worktrees answers a request naming one it lacks with a 400, and the client refuses
// the lookup on a server without them.
function failedLookup(error: unknown, id: number): WorktreeLookup {
  if (error instanceof CapabilityError) {
    return { kind: "unsupported", id, message: error.userMessage };
  }
  if (error instanceof HttpError && saysNoSuchWorktree(error)) {
    return { kind: "missing", id, message: error.userMessage };
  }
  if (isNonInterruptFailure(error)) {
    return { kind: "unknown", id, message: error.userMessage };
  }
  throw error;
}
