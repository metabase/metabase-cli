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
    // A pending downgrade notice reads the same as the warning just printed, so the command shell
    // would only repeat it. Without a file fallback here, the notice comes from an earlier write
    // (a refreshed source profile's tokens) and must still reach the user.
    consumeKeyringDowngradeWarning();
  }
  const residual = consumeKeychainResidualWarning();
  if (residual !== null) {
    warn(residual);
  }
}
