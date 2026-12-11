import {
  consumeKeychainResidualWarning,
  consumeKeyringDowngradeWarning,
  type CredentialLocation,
  keyringFallbackWarning,
} from "../../core/auth/storage";
import { warn } from "../../output/notice";

export type PersistCredential = () => Promise<CredentialLocation>;

export async function persistWithWarning(persist: PersistCredential): Promise<void> {
  const location = await persist();
  if (location.backend === "file") {
    warn(keyringFallbackWarning(location));
  }
  const residual = consumeKeychainResidualWarning();
  if (residual !== null) {
    warn(residual);
  }
  // The location warning above already covers an at-login plaintext fallback; discard the pending
  // downgrade notice so the command shell doesn't print the same thing a second time.
  consumeKeyringDowngradeWarning();
}
