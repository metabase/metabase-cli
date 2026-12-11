import { AbortError } from "@metabase/client/errors";

import {
  consumeKeychainResidualWarning,
  type CredentialLocation,
  type KeyringUnavailable,
  keyringFallbackWarning,
} from "../../core/auth/storage";
import { warn } from "../../output/notice";
import { promptConfirm } from "../../output/prompt";

export type PersistCredential = () => Promise<CredentialLocation>;

// Cancelling the question is a no.
export async function confirmPlaintext({ reason, path }: KeyringUnavailable): Promise<boolean> {
  try {
    return await promptConfirm({
      message: `The OS keychain is unavailable (${reason}). Store the credential in plaintext at ${path}?`,
      initialValue: false,
    });
  } catch (error) {
    if (error instanceof AbortError) {
      return false;
    }
    throw error;
  }
}

// An `unsaved` location stored nothing, which the caller reports in its own terms.
export async function persistWithWarning(persist: PersistCredential): Promise<CredentialLocation> {
  const location = await persist();
  if (location.backend === "file") {
    warn(keyringFallbackWarning(location));
  }
  const residual = consumeKeychainResidualWarning();
  if (residual !== null) {
    warn(residual);
  }
  return location;
}
