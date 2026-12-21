// A user and a password written into a Metabase URL, which no output may repeat.
export const URL_USERINFO = "e2e-user:e2e-pass";

export function withUserinfo(baseUrl: string): string {
  return baseUrl.replace("://", `://${URL_USERINFO}@`);
}

// The URL as an error or a summary names it, its userinfo masked.
export function withMaskedUserinfo(baseUrl: string): string {
  return baseUrl.replace("://", "://***@");
}
