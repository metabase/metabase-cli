import { ConfigError } from "../errors";
import { discoverMetadata, refreshTokens, revokeToken } from "../http/oauth";

import {
  findUnsendableCharacter,
  oauthCredentialFromTokens,
  type OAuthCredential,
} from "./credential";

// Exchange the rotating refresh token for a fresh access token. The server rotates refresh tokens,
// so a new one is expected back; if the endpoint omits it we keep the current refresh token. An access
// token no header can carry is refused here, before a caller saves it over the current credential. The
// server chose it, so the message leaves out the advice for a value the user pasted.
export async function refreshOAuthCredential(
  baseUrl: string,
  credential: OAuthCredential,
  nowMs: number,
  userAgent: string,
): Promise<OAuthCredential> {
  const metadata = await discoverMetadata(baseUrl, userAgent);
  const tokens = await refreshTokens({
    tokenEndpoint: metadata.token_endpoint,
    refreshToken: credential.refreshToken,
    clientId: credential.clientId,
    userAgent,
  });
  const refreshed = oauthCredentialFromTokens(
    tokens,
    tokens.refresh_token ?? credential.refreshToken,
    credential.clientId,
    nowMs,
  );
  const unsendable = findUnsendableCharacter(refreshed);
  if (unsendable !== null) {
    const { index, codePoint } = unsendable;
    throw new ConfigError(
      `OAuth token refresh returned an access token with a character at index ${index} (${codePoint}) that cannot be sent in an HTTP header`,
    );
  }
  return refreshed;
}

// Revoke both tokens server-side on logout. Metabase revokes exactly the token it is handed (no
// refresh-to-access cascade), so each must be revoked explicitly or the access token stays live
// until expiry. Refresh token goes first: if the second call fails, the long-lived grant is
// already dead. Returns false when the server advertises no revocation endpoint (nothing was
// revoked); network/protocol failures propagate to the caller.
export async function revokeOAuthCredential(
  baseUrl: string,
  credential: OAuthCredential,
  userAgent: string,
): Promise<boolean> {
  const metadata = await discoverMetadata(baseUrl, userAgent);
  const revocationEndpoint = metadata.revocation_endpoint;
  if (revocationEndpoint === undefined) {
    return false;
  }
  await revokeToken({
    revocationEndpoint,
    token: credential.refreshToken,
    clientId: credential.clientId,
    userAgent,
  });
  await revokeToken({
    revocationEndpoint,
    token: credential.accessToken,
    clientId: credential.clientId,
    userAgent,
  });
  return true;
}
