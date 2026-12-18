import {
  ConfigError,
  isNonInterruptFailure,
  NetworkError,
  ResponseShapeError,
  TimeoutError,
} from "@metabase/client/errors";
import { BAD_REQUEST_STATUS, HttpError } from "@metabase/client/http/errors";
import { throwIfAborted } from "@metabase/client/signal";
import { displayUrl, requestBase } from "@metabase/client/url";
import { CapabilityError } from "@metabase/client/version/capability-error";

import packageJson from "../../package.json" with { type: "json" };
import {
  checkKeyring,
  isFileBacked,
  profilesFilePath,
  readProfileRecord,
} from "../core/auth/storage";
import { verifyAndProbe } from "../core/auth/verify";
import { ENV_DISABLE_KEYRING } from "../core/env";
import {
  createCredentialRefresher,
  explicitProfileName,
  type ResolvedConfig,
} from "../core/config";
import {
  cliVersionCheck,
  CONFIG_FAILED,
  type ConfigFound,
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
  type ServerContact,
  serverVersionCheck,
  verifiedOrReason,
  type WorktreeLookup,
  worktreeCheck,
} from "../core/doctor";
import { errorCodeFor } from "../core/error-code";
import { fetchNpmDistTags, NpmRegistryError } from "../core/npm-registry";
import { doctorReportLines, doctorReportView } from "../output/doctor";
import { pluralize } from "../output/pluralize";
import { renderVerdict, verdictFailure } from "../output/render";
import { interruptSignal } from "../runtime/interrupt";
import { connectionFlags, formatFlags, profileFlag } from "./flags";
import { distTagsOptions, registryFlag } from "./registry-flag";
import { type ClientGetter, defineMetabaseCommand } from "./runtime";

// A registry that never answers costs the report a few seconds rather than the lookup's default
// timeout.
const REGISTRY_TIMEOUT_MS = 5_000;

export default defineMetabaseCommand({
  meta: {
    name: "doctor",
    description: "Check the CLI's setup and its connection to Metabase",
  },
  details: [
    "Runs ten checks in this order and reports each as `ok`, `warn`, `fail` or `skipped`: `node` (the Node version satisfies the CLI's `engines`), `cli-version` (the CLI is the latest release on npm; skipped when the registry can't be reached), `config` (a profile, a URL and a credential are found, and where each came from), `credential-storage` (the credential is in the OS keychain, or in the plaintext profiles file, which warns), `keychain` (the OS keychain writes, reads and deletes a test entry no profile uses), `server` (the server answers), `credential` (the server accepts the credential: its user, and whether they're an admin), `server-version` (the server is in the range this CLI supports), `premium-features` (what the server's license grants, for information) and `worktree` (a configured worktree exists on the server). A check that needs an earlier one is skipped when that one didn't pass.",
    `Under \`${ENV_DISABLE_KEYRING}=1\`, \`credential-storage\` warns and \`keychain\` is skipped. Text prints a line per check, then the fix for each warning and failure; JSON is the list of \`{check, status, detail, fix}\`. No output holds a secret. Exits 1 when a check failed, else 0: warnings don't fail. It repairs nothing.`,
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
  async run({ args, ctx, getClient, getResolvedConfig }) {
    const release = await lookUpRelease(args.registry);
    const config = await lookUpConfig(getResolvedConfig);
    const holder = await credentialHolder(config);
    const contact = config.kind === "found" ? await contactServer(config) : null;
    const worktree = await lookUpWorktree(config, contact, getClient);
    const login = loginCommand(explicitProfileName(ctx.profile));
    const keyring = checkKeyring();
    const storage = { keyring, profilesFile: profilesFilePath(), holder };
    const checks = [
      nodeCheck(process.versions.node, packageJson.engines.node),
      cliVersionCheck(packageJson.version, release),
      configCheck(config, login),
      credentialStorageCheck(storage, login),
      keychainCheck(keyring),
      serverCheck(contact),
      credentialCheck(contact, login),
      serverVersionCheck(contact),
      premiumFeaturesCheck(contact),
      worktreeCheck(worktree),
    ];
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
    // `requestBase` refuses a URL no request could be made to, and `displayUrl` drops its userinfo.
    return { kind: "found", config, url: displayUrl(requestBase(config.url)) };
  } catch (error) {
    if (error instanceof ConfigError) {
      return { kind: "failed", message: error.message, code: errorCodeFor(error) };
    }
    throw error;
  }
}

async function credentialHolder(config: ConfigLookup): Promise<CredentialHolder> {
  if (config.kind === "failed") {
    return null;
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
async function contactServer(found: ConfigFound): Promise<ServerContact> {
  const { url, credential, profile } = found.config;
  const verification = await verifyAndProbe(url, credential, {
    refresh: createCredentialRefresher(profile),
    signal: interruptSignal,
  });
  throwIfAborted(interruptSignal);
  return { url: found.url, verification, credentialSource: found.config.sources.credential };
}

async function lookUpWorktree(
  config: ConfigLookup,
  contact: ServerContact | null,
  getClient: ClientGetter,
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
  const verified = verifiedOrReason(contact);
  if (typeof verified === "string") {
    return { kind: "unchecked", reason: verified };
  }
  try {
    const client = await getClient();
    const { id, branch } = await client.worktree.get(choice, { signal: interruptSignal });
    return { kind: "found", id, branch };
  } catch (error) {
    return worktreeFailure(error, choice);
  }
}

function saysNoSuchWorktree(error: HttpError): boolean {
  return error.kind === "resource-missing" || error.status === BAD_REQUEST_STATUS;
}

// A server with worktrees answers a request naming one it lacks with a 400, and the client refuses
// the lookup on a server without them.
function worktreeFailure(error: unknown, id: number): WorktreeLookup {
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
