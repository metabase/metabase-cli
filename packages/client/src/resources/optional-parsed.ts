import type { ZodType } from "zod";

import type { RequestOptions, Transport, TransportRequestOptions } from "../http/transport";
import { parseJsonOrPlain } from "../json";
import { redactUrl } from "../url";

const NO_CONTENT_STATUS = 204;

export type OptionalParsedOptions = RequestOptions & Pick<TransportRequestOptions, "query">;

// Endpoints that answer 204 for "the value is unset" rather than 404, with the value encoded by its
// runtime type (bare text for a string, JSON otherwise) on every supported server. `null` is the
// unset value, not an error.
export async function fetchOptionalParsed<T>(
  client: Transport,
  path: string,
  schema: ZodType<T>,
  options: OptionalParsedOptions = {},
): Promise<T | null> {
  const response = await client.requestText(path, {
    ...options,
    method: "GET",
    expectContentType: "binary",
  });
  if (response.status === NO_CONTENT_STATUS) {
    return null;
  }
  return parseJsonOrPlain(response.text, response.headers.get("content-type"), schema, {
    source: redactUrl(response.url),
  });
}
