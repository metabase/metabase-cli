import type { ZodType } from "zod";

import { ResponseShapeError, ValidationError } from "../errors";
import { parseJsonResult } from "../json";
import { redactUrl } from "../url";
import type { Skew } from "../version/profile";

import type { HttpMethod, ServerTagResolver } from "./transport";

export const NO_SERVER_TAG: ServerTagResolver = async () => null;

export interface ResponseContext {
  method: HttpMethod;
  url: string;
  status: number;
  getServerTag: ServerTagResolver;
  serverSkew: Skew | null;
}

// The runtime's message for invalid JSON quotes the text around the fault, which can be a user's
// data, so the error gives only the length. The server tag is resolved lazily: naming the version costs a request, and only a failed parse
// has anything to name it in.
export async function parseJsonResponse<T>(
  text: string,
  schema: ZodType<T>,
  context: ResponseContext,
): Promise<T> {
  const url = redactUrl(context.url);
  const result = parseJsonResult(text, schema, { source: url });
  if (result.ok) {
    return result.value;
  }
  if (result.error instanceof ValidationError) {
    throw ResponseShapeError.fromZodIssues({
      kind: "zod",
      method: context.method,
      url,
      status: context.status,
      zodIssues: result.error.developerDetail.zodIssues,
      serverTag: await context.getServerTag(),
      serverSkew: context.serverSkew,
    });
  }
  throw new ResponseShapeError(`${url}: invalid JSON in a response of ${text.length} characters`, {
    kind: "unparseable",
    method: context.method,
    url,
    status: context.status,
    length: text.length,
  });
}
