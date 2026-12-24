import { z } from "zod";

import { assertCredentialHeaderSafe, type Credential } from "@metabase/client/auth/credential";
import { oauthLogin } from "@metabase/client/auth/oauth-login";
import { revokeOAuthCredential } from "@metabase/client/auth/oauth-session";
import {
  AbortError,
  ConfigError,
  errorMessage,
  NetworkError,
  TimeoutError,
} from "@metabase/client/errors";
import {
  OAUTH_MINIMUM_RELEASE,
  OAUTH_UNSUPPORTED_MESSAGE,
  tryDiscoverMetadata,
  type OAuthServerMetadata,
} from "@metabase/client/http/oauth";
import { maskUserinfo, normalizeUrl } from "@metabase/client/url";

import { DEFAULT_PROFILE } from "../../core/auth/default-profile";
import {
  type CredentialLocation,
  type PlaintextConsent,
  writeOAuthProfile,
  writeProbeFailure,
  writeProbeResult,
  writeProfile,
  writeProfileWorktree,
} from "../../core/auth/storage";
import { verifyAndProbe, type VerifyFailure, type VerifyWhich } from "../../core/auth/verify";
import { chosenWorktree, explicitProfileName, readEnvCredentials } from "../../core/config";
import { errorCodeFor } from "../../core/error-code";
import { ENV_API_KEY, ENV_DISABLE_KEYRING } from "../../core/env";
import { ProbedUser } from "../../core/auth/profile-record";
import { ServerSummary, summarizeServer } from "../../core/auth/server-summary";
import { OAUTH_CLIENT_NAME, USER_AGENT } from "../../core/user-agent";
import { warn } from "../../output/notice";
import { promptPassword, promptSelect, promptText } from "../../output/prompt";
import { renderSummary } from "../../output/render";
import { EMPTY_CELL } from "../../output/table";
import type { ResourceView } from "../../output/view";
import { CodedConfigError } from "../../runtime/coded-config-error";
import { interruptSignal } from "../../runtime/interrupt";
import { openBrowser } from "../../runtime/process";
import { apiKeyFromStdin, apiKeyReadsStdin, readInput } from "../../runtime/input";
import type { CommonContext } from "../context";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { defineMetabaseCommand } from "../runtime";
import { askForPlaintext, persistWithWarning, type PersistCredential } from "./persist";
import { renderSkew, renderUserName, renderUserRole, renderVersionTag } from "./render";

export const LoginResult = z.object({
  profile: z.string(),
  url: z.string(),
  authenticated: z.boolean(),
  user: ProbedUser.nullable(),
  ...ServerSummary.shape,
});
type LoginResultJson = z.infer<typeof LoginResult>;

// Which of the two reads `verifyAndProbe` runs came back bad, in the user's terms.
const VERIFY_STEP_LABEL: Readonly<Record<VerifyWhich, string>> = Object.freeze({
  user: "current user",
  server: "server properties",
});

const loginView: ResourceView<LoginResultJson> = {
  compactPick: LoginResult,
  tableColumns: [
    { key: "profile", label: "Profile" },
    { key: "url", label: "Metabase URL" },
    {
      key: "authenticated",
      label: "Authenticated",
      format: (value) => (value === true ? "credentials verified" : "saved without verification"),
    },
    { key: "user", label: "Logged in as", format: (value) => renderUserName(value) },
    { key: "user", label: "Role", format: (value) => renderUserRole(value) },
    { key: "version", label: "Version", format: (value) => renderVersionTag(value) },
    { key: "skew", label: "Skew", format: (value) => renderSkew(value) },
  ],
};

export default defineMetabaseCommand({
  meta: { name: "login", description: "Log in to a Metabase instance for a profile" },
  details: `Interactive login offers browser OAuth (recommended; Metabase ${OAUTH_MINIMUM_RELEASE}+) or an API key — older servers fall back to the API key prompt automatically. Browser login opens Metabase, you sign in (password or SSO) and approve, and the CLI stores a refreshing access token. For CI/non-interactive use, supply an API key via --api-key (\`--api-key -\` reads it from stdin), piped stdin, or $MB_API_KEY (first non-empty wins); any of these skips the browser flow, even on a TTY. The URL comes from --url or $MB_URL, prompted when stdin is a TTY. The remote-sync worktree from --worktree or $MB_WORKTREE_ID is stored on the profile, and every command connecting through it works there; a login naming none stores none. A login that isn't on a terminal fails without an API key. Unless --skip-verify is given, login probes the server and saves no credential if the probe fails; an existing profile records the failure as \`lastFailure\`, and a login that saves the credential clears it. The credential goes to the OS keychain, which on Linux without a Secret Service is the kernel's in-memory key store, cleared by a reboot or about three days without use. Without a keychain, a login whose stdin and stdout are both a terminal asks before writing the credential in plaintext to the profiles file, and any other login fails (exit 2) unless $${ENV_DISABLE_KEYRING}=1 allows the plaintext file. A profile already stored in the plaintext file is re-saved there without a question.`,
  docs: "Create an API key in **Admin** > **Settings** > **Authentication** > **API keys**. `--api-key -` with the key piped in keeps it out of `ps`, and out of shell history too when the key isn't typed.",
  requires: ["user.current"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    // Login creates the profile, so neither falls back to what one stores.
    url: {
      ...connectionFlags.url,
      description:
        "Metabase URL, including any subpath the instance is served under (`https://example.com/metabase`)",
    },
    apiKey: { ...connectionFlags.apiKey },
    clientId: {
      type: "string",
      description: "Pre-registered OAuth client id (when dynamic registration is disabled)",
      alias: "client-id",
    },
    "skip-verify": {
      type: "boolean",
      default: false,
      description: "Save the credential without the probe that checks it",
    },
  },
  outputSchema: LoginResult,
  examples: [
    "mb auth login",
    "mb auth login --url https://metabase.example.com",
    "echo $MB_API_KEY | mb auth login --url https://metabase.example.com",
    "pass show metabase | mb auth login --url https://metabase.example.com --api-key -",
    "mb auth login --profile staging --url https://staging.example.com",
  ],
  async run({ args, ctx }) {
    // Read before any prompt, so `--api-key -` at a terminal refuses before asking for anything.
    const flagKey = apiKeyReadsStdin(args.apiKey)
      ? await apiKeyFromStdin(interruptSignal, TERMINAL_KEY_ADVICE)
      : args.apiKey;
    const profileName = await resolveLoginProfile(args.profile);
    const env = readEnvCredentials();
    const worktree = chosenWorktree(args.worktree);
    const storedWorktree = worktree === null ? null : String(worktree);
    const saving = (writeCredential: PersistCredential): LoginSave => ({
      writeCredential,
      worktree: storedWorktree,
    });

    if (args.apiKey && !apiKeyReadsStdin(args.apiKey)) {
      warn(
        "warning: --api-key is visible in shell history and process listings — pipe the key on stdin or set MB_API_KEY instead",
      );
    }

    const url = await resolveUrl(args.url, env.url);
    const apiKey = await nonInteractiveApiKey(flagKey, env.apiKey);

    if (apiKey !== null) {
      await completeLogin(
        profileName,
        url,
        { kind: "apiKey", apiKey },
        args["skip-verify"],
        ctx,
        saving(() => writeProfile({ url, apiKey }, profileName, consentToPlaintext("apiKey"))),
      );
      return;
    }

    if (!process.stdin.isTTY) {
      throw new CodedConfigError(
        "usage.missing-argument",
        "interactive login requires a TTY; pass --api-key or set MB_API_KEY for non-interactive login",
      );
    }

    const metadata = await probeOAuthSupport(url);
    const method = await chooseLoginMethod(metadata, args.clientId);

    if (method === "apiKey") {
      const promptedKey = await promptForApiKey();
      await completeLogin(
        profileName,
        url,
        { kind: "apiKey", apiKey: promptedKey },
        args["skip-verify"],
        ctx,
        saving(() =>
          writeProfile({ url, apiKey: promptedKey }, profileName, consentToPlaintext("apiKey")),
        ),
      );
      return;
    }

    const credential = await oauthLogin(
      {
        baseUrl: url,
        userAgent: USER_AGENT,
        clientName: OAUTH_CLIENT_NAME,
        ...(metadata !== null && { metadata }),
        ...(args.clientId !== undefined && { clientId: args.clientId }),
      },
      { openBrowser, onAuthorizeUrl: announceAuthorizeUrl, now: () => Date.now() },
    );
    await completeLogin(
      profileName,
      url,
      credential,
      args["skip-verify"],
      ctx,
      saving(() => writeOAuthProfile(url, credential, profileName, consentToPlaintext("oauth"))),
    );
  },
});

type LoginMethod = "oauth" | "apiKey";

interface LoginSave {
  writeCredential: PersistCredential;
  worktree: string | null;
}

// Reaching the server but finding no CLI-capable OAuth server (before v62.3.3) degrades to the API key
// prompt; not reaching it at all is an error worth stopping on before any credential is collected.
// A server that answered, however badly, keeps the error that says how.
async function probeOAuthSupport(url: string): Promise<OAuthServerMetadata | null> {
  try {
    return await tryDiscoverMetadata(url, USER_AGENT);
  } catch (error) {
    if (error instanceof NetworkError || error instanceof TimeoutError) {
      throw new CodedConfigError(
        errorCodeFor(error),
        `could not reach ${maskUserinfo(url)}: ${errorMessage(error)}`,
      );
    }
    throw error;
  }
}

async function chooseLoginMethod(
  metadata: OAuthServerMetadata | null,
  clientId: string | undefined,
): Promise<LoginMethod> {
  if (metadata === null) {
    if (clientId !== undefined) {
      throw new ConfigError(`--client-id was given but ${OAUTH_UNSUPPORTED_MESSAGE}`);
    }
    warn(
      `This Metabase does not support browser login (requires Metabase ${OAUTH_MINIMUM_RELEASE} or newer); using an API key instead.`,
    );
    return "apiKey";
  }
  if (clientId !== undefined) {
    return "oauth";
  }
  const method = await promptSelect<LoginMethod>({
    message: "How do you want to log in?",
    choices: [
      {
        value: "oauth",
        label: "In your browser (recommended)",
        hint: "sign in to Metabase with password or SSO and approve the CLI",
      },
      {
        value: "apiKey",
        label: "With an API key",
        hint: "paste a key from Admin > Settings > Authentication > API keys",
      },
    ],
    initialValue: "oauth",
  });
  // Browser login needs a client id: one the user pre-registered and passed, or one the server
  // mints on demand. A server with dynamic registration disabled offers neither, and the client
  // raises the same refusal against its own `clientId` option — a spelling no CLI user can type.
  if (method === "oauth" && metadata.registration_endpoint === undefined) {
    throw new ConfigError(
      "this Metabase has dynamic client registration disabled; pass --client-id with a pre-registered native client",
    );
  }
  return method;
}

async function promptForApiKey(): Promise<string> {
  return promptPassword({
    message: "API key",
    mask: "•",
    validate: (input) => (input ? undefined : "API key is required"),
  });
}

async function completeLogin(
  profileName: string,
  url: string,
  credential: Credential,
  skipVerify: boolean,
  ctx: CommonContext,
  save: LoginSave,
): Promise<void> {
  // Before the save as well as the probe: `--skip-verify` would otherwise store a credential no
  // request can carry.
  assertCredentialHeaderSafe(credential);
  // A URL's userinfo is a password, which the summary never shows.
  const shownUrl = maskUserinfo(url);
  if (skipVerify) {
    await persistLogin(save, profileName, url, credential);
    renderSummary(
      {
        profile: profileName,
        url: shownUrl,
        authenticated: false,
        user: null,
        ...summarizeServer(null),
      },
      loginView,
      `Saved credentials for profile "${profileName}" (${shownUrl}) without verifying.`,
      ctx,
    );
    return;
  }

  const result = await verifyAndProbe(url, credential, { signal: interruptSignal });
  if (!result.ok) {
    await writeProbeFailure(profileName, { kind: result.kind, reason: result.message });
    await revokeUnsavedOAuthCredential(url, credential);
    throw new CodedConfigError(result.code, formatVerifyFailureMessage(profileName, result));
  }

  await persistLogin(save, profileName, url, credential);
  await writeProbeResult(profileName, { user: result.user, server: result.server });

  const who = renderUserName(result.user);
  const role = renderUserRole(result.user);
  const versionTag = renderVersionTag(result.server.version);
  const serverClause = versionTag === EMPTY_CELL ? "" : ` Server ${versionTag}.`;
  renderSummary(
    {
      profile: profileName,
      url: shownUrl,
      authenticated: true,
      user: result.user,
      ...summarizeServer(result.server),
    },
    loginView,
    `Logged in to ${shownUrl} as ${who} (${role}). Saved to profile "${profileName}".${serverClause}`,
    ctx,
  );
}

// The browser consent already minted live tokens; a failed verify, a refused or declined plaintext
// store, or a failed credential write means they will never be saved, so release the grant server-side rather
// than leaving it registered with no holder. Best-effort, mirroring logout — the failure is what the
// user needs to see.
async function revokeUnsavedOAuthCredential(url: string, credential: Credential): Promise<void> {
  if (credential.kind !== "oauth") {
    return;
  }
  try {
    const revoked = await revokeOAuthCredential(url, credential, USER_AGENT);
    if (!revoked) {
      warn(
        "server does not advertise a revocation endpoint; the unsaved tokens remain valid until they expire",
      );
    }
  } catch (error) {
    warn(`could not revoke the unsaved tokens server-side: ${errorMessage(error)}`);
  }
}

// Cancelling the question is a no, so the minted OAuth tokens are revoked either way. A browser login
// holds no API key, so only an API-key login is pointed at passing the key through the environment.
function consentToPlaintext(kind: Credential["kind"]): PlaintextConsent {
  return (unavailable) => {
    const refusal = `the OS keychain is unavailable (${unavailable.reason}); the profile was not saved or updated. Set ${ENV_DISABLE_KEYRING}=1 to store the credential in plaintext at ${unavailable.path}`;
    const apiKeyRoute =
      kind === "apiKey" ? `, or skip login and pass the key through ${ENV_API_KEY}` : "";
    return askForPlaintext(unavailable, `${refusal}${apiKeyRoute}`);
  };
}

// Only a credential that was not stored is revoked: a throw from the credential write leaves the
// profile as it was, while the worktree write runs after the profile holds the new grant.
async function persistLogin(
  save: LoginSave,
  profileName: string,
  url: string,
  credential: Credential,
): Promise<void> {
  let location: CredentialLocation;
  try {
    location = await persistWithWarning(save.writeCredential);
  } catch (error) {
    await revokeUnsavedOAuthCredential(url, credential);
    throw error;
  }
  if (location.backend === "unsaved") {
    await revokeUnsavedOAuthCredential(url, credential);
    throw new AbortError(`login cancelled; profile "${profileName}" was not saved or updated`);
  }
  await writeProfileWorktree(profileName, save.worktree);
}

function announceAuthorizeUrl(url: string, opened: boolean): void {
  if (opened) {
    warn(`Opening your browser to finish login. If it didn't open, visit:\n  ${url}`);
    return;
  }
  warn(`Open this URL in your browser to finish login:\n  ${url}`);
}

function formatVerifyFailureMessage(profileName: string, failure: VerifyFailure): string {
  const label = VERIFY_STEP_LABEL[failure.which];
  const which = failure.endpoint === undefined ? label : `${label}, ${failure.endpoint}`;
  return `verification failed (${which}): ${failure.message} — credentials were not saved for profile "${profileName}"`;
}

async function resolveLoginProfile(flagProfile: string | undefined): Promise<string> {
  const explicit = explicitProfileName(flagProfile);
  if (explicit !== null) {
    return explicit;
  }
  if (!process.stdin.isTTY) {
    return DEFAULT_PROFILE;
  }
  const entered = (
    await promptText({
      message: "Profile name",
      placeholder: DEFAULT_PROFILE,
      defaultValue: DEFAULT_PROFILE,
    })
  ).trim();
  return entered === "" ? DEFAULT_PROFILE : entered;
}

async function resolveUrl(flagUrl: string | undefined, envUrl: string | null): Promise<string> {
  if (flagUrl) {
    return normalizeUrl(flagUrl);
  }
  if (envUrl) {
    return normalizeUrl(envUrl);
  }
  return promptForUrl();
}

// Unlike other commands, login prompts for the key when `--api-key` is left out.
const TERMINAL_KEY_ADVICE = "pipe the key in or omit --api-key to be prompted";

async function nonInteractiveApiKey(
  flagKey: string | undefined,
  envKey: string | null,
): Promise<string | null> {
  if (flagKey) {
    return flagKey;
  }
  if (!process.stdin.isTTY) {
    const piped = (await readInput({ required: false, stdinHoldsApiKey: false })).trim();
    if (piped) {
      return piped;
    }
  }
  if (envKey) {
    if (process.stdin.isTTY) {
      warn("using the API key from $MB_API_KEY; unset it to choose browser login");
    }
    return envKey;
  }
  return null;
}

async function promptForUrl(): Promise<string> {
  if (!process.stdin.isTTY) {
    throw new CodedConfigError(
      "usage.missing-argument",
      "--url is required when stdin is not a TTY (cannot prompt interactively)",
    );
  }
  const value = await promptText({
    message: "Metabase URL",
    placeholder: "https://metabase.example.com",
    validate(input) {
      if (!input) {
        return "URL is required";
      }
      try {
        normalizeUrl(input);
      } catch (error) {
        return errorMessage(error);
      }
      return undefined;
    },
  });
  return normalizeUrl(value);
}
