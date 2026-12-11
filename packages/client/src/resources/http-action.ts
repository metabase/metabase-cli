import {
  HttpActionFile,
  type HttpActionGenerateInput,
  type HttpActionTestInput,
  HttpActionTestRun,
} from "../domain/http-action";
import { HttpServiceFile, type HttpServiceGenerateInput } from "../domain/http-service";
import type { RequestOptions, Transport } from "../http/transport";
import { explainer } from "../version/refusal";

// An action waits up to 30 seconds on its service and the test answers once that wait ends, so the
// call outlasts the transport's default.
const TEST_TIMEOUT_MS = 60_000;

export function httpActionResource(transport: Transport) {
  const { explain } = explainer(transport, "httpAction");

  /**
   * Run an HTTP action, the saved one with `action_id` or the draft `action`, with `parameters`, and
   * return the request as sent, the raw response and the result, or the error when the request
   * failed once rendered, with secrets masked. Superusers only. Every run calls the service: it
   * neither reads nor writes the result cache, and no rate limit applies.
   */
  async function test(
    params: HttpActionTestInput,
    options: RequestOptions = {},
  ): Promise<HttpActionTestRun> {
    return transport.requestParsed(HttpActionTestRun, "/api/ee/http-action/test", {
      timeoutMs: TEST_TIMEOUT_MS,
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * The file of the HTTP action `definition` defines, as Metabase writes it: its `file_name` in its
   * folder's directory and its `contents`, those an export writes once an import reads them, so
   * remote sync finds it unchanged. The definition is checked as an import checks it, and a key an
   * import would drop is refused; its `collection_id` is written as given, and no collection by it
   * need be on this instance. Its `status` says whether it could run on this instance once
   * imported: `needs-setup` names the secrets and variables it uses that have no value here.
   * Nothing is saved. Superusers only.
   */
  async function generate(
    params: HttpActionGenerateInput,
    options: RequestOptions = {},
  ): Promise<HttpActionFile> {
    return transport.requestParsed(HttpActionFile, "/api/ee/http-action/generate", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  /**
   * The file of the service whose file text is `contents`, as Metabase writes it: its `path` in the
   * synced repository and its `contents`, those an export writes once an import reads `contents`.
   * It is checked as an import checks it, and so is every HTTP action of the instance that calls
   * the service, against the service as sent: a change that would break one is refused, naming it.
   * Nothing is saved. Superusers only.
   */
  async function generateService(
    params: HttpServiceGenerateInput,
    options: RequestOptions = {},
  ): Promise<HttpServiceFile> {
    return transport.requestParsed(HttpServiceFile, "/api/ee/http-action/generate-service", {
      ...options,
      method: "POST",
      body: params,
    });
  }

  return {
    test: explain("test", test),
    generate: explain("generate", generate),
    generateService: explain("generateService", generateService),
  };
}
