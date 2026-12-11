import { z } from "zod";

import { ApiKeyCreateInput, CreatedApiKey } from "@metabase/client/domain/api-key";
import { ConfigError, errorMessage, FailedResultError } from "@metabase/client/errors";

import { type KeyringUnavailable, readProfileRecord, writeProfile } from "../../core/auth/storage";
import { ENV_DISABLE_KEYRING } from "../../core/env";
import { warn } from "../../output/notice";
import { createdApiKeyView, StoredApiKey, storedApiKeyView } from "../../output/views/api-key";
import { renderSummary } from "../../output/render";
import { confirmPlaintext, persistWithWarning } from "../auth/persist";
import { bodyInputFlags } from "../body-flags";
import { connectionFlags, outputFlags, profileFlag } from "../flags";
import { parseOptionalText } from "../parse-text";
import { defineMetabaseCommand } from "../runtime";

const SAVE_AS_PROFILE_FLAG = "--save-as-profile";

export default defineMetabaseCommand({
  meta: { name: "create", description: "Create an API key acting as a member of a group" },
  details: [
    "The JSON body needs `name` and `group_id` (2 is Administrators). No later read returns the key: without --save-as-profile it's printed once, as `unmasked_key` under --json, so store it where it's needed and never paste it into chat. Admins only.",
    `With --save-as-profile, the key is stored in the OS keychain, and only its \`masked_key\` is printed, with \`profile\` and \`url\` in place of \`unmasked_key\` under --json. Without a keychain, a run on a terminal asks before writing the key in plaintext to the profiles file, and any other run writes it there only with $${ENV_DISABLE_KEYRING}=1. A name that's already a profile is refused (exit 2) before any key is created. If the key is created but can't be stored, a declined question included, it's printed once on stderr to save by hand, and the command exits 1. If the output fails after the key is stored (a \`--fields\` path the result lacks, a small \`--max-bytes\`), the error names the profile that holds the key, and the command exits 2.`,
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
    const created = await client.apiKey.create(body);
    if (profile === undefined) {
      renderSummary(
        created,
        createdApiKeyView,
        `Created API key ${created.id} "${created.name}": ${created.unmasked_key}`,
        ctx,
      );
      return;
    }
    await storeAsProfile(created, profile, url);

    const { unmasked_key: _unmasked, ...key } = created;
    try {
      renderSummary(
        { ...key, profile, url },
        storedApiKeyView,
        `Created API key ${key.id} "${key.name}" (${key.masked_key}) and stored it as profile "${profile}" for ${url}`,
        ctx,
      );
    } catch (error) {
      if (!(error instanceof ConfigError)) {
        throw error;
      }
      throw new ConfigError(
        `API key ${key.id} is stored as profile "${profile}", but ${error.message}`,
      );
    }
  },
});

async function storeAsProfile(created: CreatedApiKey, profile: string, url: string): Promise<void> {
  try {
    // The name was free before the key existed, but another run may have taken it since.
    if ((await readProfileRecord(profile)) !== null) {
      throw new ConfigError(`profile "${profile}" already exists`);
    }
    const location = await persistWithWarning(() =>
      writeProfile({ url, apiKey: created.unmasked_key }, profile, consentOnTerminal),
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

// The key already exists, so off a terminal, where nobody can answer, the key is printed instead of
// stored.
async function consentOnTerminal(unavailable: KeyringUnavailable): Promise<boolean> {
  if (!process.stdin.isTTY) {
    return false;
  }
  return confirmPlaintext(unavailable);
}
