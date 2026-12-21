import { type SetupInput, SetupResult } from "../domain/setup";
import { type RequestOptions, type Transport, withSecrets } from "../http/transport";

export function setupResource(transport: Transport) {
  /**
   * Complete the initial setup wizard on a fresh instance, creating its first admin user and
   * applying the instance preferences. The setup token is single-use. An error masks the setup token
   * and the admin's password where the server's answer quotes them.
   */
  async function create(params: SetupInput, options: RequestOptions = {}): Promise<SetupResult> {
    return transport.requestParsed(SetupResult, "/api/setup", {
      ...withSecrets(options, [params.token, params.user.password]),
      method: "POST",
      body: params,
    });
  }

  return { create };
}
