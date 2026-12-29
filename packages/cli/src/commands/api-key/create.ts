import { z } from "zod";

import { ApiKeyCreateInput, CreatedApiKey } from "@metabase/client/domain/api-key";
import { AbortError, ConfigError, errorMessage, FailedResultError } from "@metabase/client/errors";

import {
  allowPlaintext,
  type PlaintextConsent,
  probeKeyring,
  profilesFilePath,
  readProfileRecord,
  withoutConsent,
  writeProfile,
} from "../../core/auth/storage";
import { ENV_DISABLE_KEYRING } from "../../core/env";
import { warn } from "../../output/notice";
import { createdApiKeyView, StoredApiKey, storedApiKeyView } from "../../output/views/api-key";
import { renderSaved } from "../../output/render";
import { askForPlaintext, persistWithWarning } from "../auth/persist";
import { renderProfileUrl } from "../auth/render";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseOptionalText } from "../parse-text";
import { defineMetabaseCommand } from "../runtime";

const SAVE_AS_PROFILE_FLAG = "--save-as-profile";

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create an API key acting as a member of a group" },
  details: [
    "The JSON body needs `name` and `group_id` (2 is Administrators). The key has the permissions of its group and of All Users, whichever grants more. No later read returns the key: without --save-as-profile it's printed once, as `unmasked_key` under --json, so store it where it's needed and never paste it into chat. Admins only.",
    `With --save-as-profile, the key is stored the way \`mb auth login\` stores one, in the OS keychain, and only its \`masked_key\` is printed, with \`profile\` and \`url\` in place of \`unmasked_key\` under --json. A name that's already a profile is refused (exit 2) before any key is created. Without a keychain, a run whose stdin and stdout are both a terminal asks, before it creates the key, whether to write it in plaintext to the profiles file, and a no creates nothing; any other run is refused (exit 2) before any key is created, unless $${ENV_DISABLE_KEYRING}=1 allows the plaintext file. If the key is created but can't be stored, it's printed once on stderr to save by hand, and the command exits 1. If the output fails after the key is stored (a \`--fields\` path the result lacks, a small \`--max-bytes\`), the error names the profile that holds the key, and the command exits 2.`,
  ].join("\n\n"),
  docs: "Text output prints the key in the summary line, in the same form as `--json`.",
  requires: ["apiKey.create"],
  args: {
    ...outputFlags,
    ...profileFlag,
    ...connectionFlags,
    ...bodyInputFlags,
    "save-as-profile": {
      type: "string",
      description: "Store the key as a new profile with this name, for the same instance",
    },
  },
  inputSchema: ApiKeyCreateInput,
  outputSchema: z.union([CreatedApiKey, StoredApiKey]),
  examples: [
    'mb api-key create --body \'{"name":"ci","group_id":2}\' --json',
    'mb api-key create --body \'{"name":"ci","group_id":5}\' --save-as-profile ci',
  ],
  async run({ args, ctx, getClient, getResolvedConfig, readBody }) {
    const profile = parseOptionalText(args["save-as-profile"], SAVE_AS_PROFILE_FLAG);
    // Checked before the key exists, so a taken name never leaves a key nobody holds.
    if (profile !== undefined && (await readProfileRecord(profile)) !== null) {
      throw new ConfigError(
        `profile "${profile}" already exists; pass ${SAVE_AS_PROFILE_FLAG} a name no profile has`,
      );
    }
    const body = await readBody({ flag: args.body, file: args.file });
    const client = await getClient();
    const { url } = await getResolvedConfig();
    if (profile === undefined) {
      const created = await client.apiKey.create(body);
      renderSaved(
        created,
        createdApiKeyView,
        `Created API key ${created.id} "${created.name}": ${created.unmasked_key}`,
        ctx,
      );
      return;
    }
    const consent = await plaintextConsent(profile);
    const created = await client.apiKey.create(body);
    await storeAsProfile(created, profile, url, consent);

    const { unmasked_key: _unmasked, ...key } = created;
    const shownUrl = renderProfileUrl(url);
    renderSaved(
      { ...key, profile, url: shownUrl },
      storedApiKeyView,
      `Created API key ${key.id} "${key.name}" (${key.masked_key}) and stored it as profile "${profile}" for ${shownUrl}`,
      ctx,
    );
  },
});

// Asked before the key exists: once it does, a closed terminal or a killed process during the
// question would lose a key that stays valid on the server.
async function plaintextConsent(profile: string): Promise<PlaintextConsent> {
  const reason = probeKeyring(profile);
  if (reason === null) {
    return withoutConsent;
  }
  const path = profilesFilePath();
  const agreed = await askForPlaintext(
    { reason, path },
    `the OS keychain is unavailable (${reason}); no API key was created. Set ${ENV_DISABLE_KEYRING}=1 to store it in plaintext at ${path}`,
  );
  if (!agreed) {
    throw new AbortError("no API key was created");
  }
  return allowPlaintext;
}

async function storeAsProfile(
  created: CreatedApiKey,
  profile: string,
  url: string,
  consent: PlaintextConsent,
): Promise<void> {
  try {
    // The name was free before the key existed, but another run may have taken it since.
    if ((await readProfileRecord(profile)) !== null) {
      throw new ConfigError(`profile "${profile}" already exists`);
    }
    const location = await persistWithWarning(() =>
      writeProfile({ url, apiKey: created.unmasked_key }, profile, consent),
    );
    if (location.backend === "unsaved") {
      throw new ConfigError(
        `the OS keychain is unavailable (${location.reason}) and the key was not stored in plaintext; set ${ENV_DISABLE_KEYRING}=1 to allow the plaintext profiles file`,
      );
    }
  } catch (error) {
    warn(
      `API key ${created.id} "${created.name}" could not be stored as profile "${profile}". Save this key now, no later read returns it:\n  ${created.unmasked_key}`,
    );
    throw new FailedResultError(
      `could not store API key ${created.id} as profile "${profile}": ${errorMessage(error)}`,
    );
  }
}
