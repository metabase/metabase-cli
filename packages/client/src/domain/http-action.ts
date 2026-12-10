import { z } from "zod";

export const HttpActionType = z.enum(["http_action"]);
export type HttpActionType = z.infer<typeof HttpActionType>;

// The server checks a definition as a save would and names each wrong part by its path, so the
// client carries it as written.
const HttpActionDefinition = z.record(z.string(), z.unknown());

/** An HTTP action that isn't saved: its type and its definition, which names the service it calls. */
export const HttpActionDraft = z
  .object({
    type: HttpActionType,
    http_action: HttpActionDefinition.optional(),
  })
  .strict();
export type HttpActionDraft = z.infer<typeof HttpActionDraft>;

const HttpActionParameterScalar = z.union([z.string(), z.number(), z.boolean(), z.null()]);

/** Parameter values for a run of an HTTP action, keyed by its parameter slugs. */
export const HttpActionParameterValues = z.record(
  z.string(),
  z.union([HttpActionParameterScalar, z.array(HttpActionParameterScalar)]),
);
export type HttpActionParameterValues = z.infer<typeof HttpActionParameterValues>;

const SavedActionTest = z
  .object({
    action_id: z.number().int().positive(),
    parameters: HttpActionParameterValues.optional(),
  })
  .strict();

const DraftActionTest = z
  .object({
    action: HttpActionDraft,
    parameters: HttpActionParameterValues.optional(),
  })
  .strict();

/** A test of a saved action by its numeric id, or of a draft. */
export const HttpActionTestInput = z.union([SavedActionTest, DraftActionTest]);
export type HttpActionTestInput = z.infer<typeof HttpActionTestInput>;

/** The text of an HTTP action file to write as Metabase writes it. */
export const HttpActionGenerateInput = z.object({ contents: z.string() }).strict();
export type HttpActionGenerateInput = z.infer<typeof HttpActionGenerateInput>;

// Metabase keeps every HTTP action under collections/data_actions/, at the root or in its folder's
// directory, so a path anywhere else, or one that climbs out with a dot segment, isn't one a caller should write.
const ACTION_FILE_PATH = /^collections\/data_actions\/(?:(?!\.\.?\/)[^/\\]+\/)*[^/\\]+\.yaml$/;

/**
 * Whether an HTTP action can run on the instance: `needs-setup` while a secret or variable it uses
 * has no value there, or its identity can't be signed; `broken` while its service is missing or its
 * definition fails the checks. `reasons` says what, a sentence each.
 */
export const HttpActionStatus = z
  .object({ status: z.enum(["ok", "needs-setup", "broken"]), reasons: z.array(z.string()) })
  .strict();
export type HttpActionStatus = z.infer<typeof HttpActionStatus>;

/**
 * An HTTP action file as Metabase writes it: its path in the synced repository and its text, and
 * whether the action could run on the instance once imported.
 */
export const HttpActionFile = z
  .object({
    path: z.string().regex(ACTION_FILE_PATH),
    contents: z.string(),
    status: HttpActionStatus,
  })
  .strict();
export type HttpActionFile = z.infer<typeof HttpActionFile>;

// A whole body of a JSON media type arrives as its JSON value, with the content type application/json;
// any other as its text, with its media type, or null for none.
const HttpActionTestBody = {
  body: z.unknown(),
  content_type: z.string().nullable(),
};

export const HttpActionTestRequest = z
  .object({
    method: z.string(),
    url: z.string(),
    headers: z.record(z.string(), z.string()),
    ...HttpActionTestBody,
  })
  .loose();
export type HttpActionTestRequest = z.infer<typeof HttpActionTestRequest>;

// A header the service sent more than once arrives as the list of its values.
const HttpActionResponseHeaderValue = z.union([z.string(), z.array(z.string())]);

export const HttpActionTestResponse = z
  .object({
    status: z.number().int(),
    headers: z.record(z.string(), HttpActionResponseHeaderValue),
    ...HttpActionTestBody,
    // The body holds the first 2 MB of a longer response, as text.
    truncated: z.boolean(),
  })
  .loose();
export type HttpActionTestResponse = z.infer<typeof HttpActionTestResponse>;

/** The `failure_when` condition a success status matched, by its index in the list and its path. */
export const HttpActionFailureCondition = z
  .object({ index: z.number().int(), path: z.string() })
  .loose();
export type HttpActionFailureCondition = z.infer<typeof HttpActionFailureCondition>;

export const HttpActionTestError = z
  .object({
    message: z.string(),
    "error-code": z.string(),
    "failure-condition": HttpActionFailureCondition.optional(),
  })
  .loose();
export type HttpActionTestError = z.infer<typeof HttpActionTestError>;

/**
 * A test run of an HTTP action: the request as sent and, when one arrived, the raw response, then
 * either the `result` fields or, when the request failed once rendered, the `error`. Every secret
 * value, and the identity sent, is masked.
 */
export const HttpActionTestRun = z
  .object({
    request: HttpActionTestRequest,
    response: HttpActionTestResponse.optional(),
    result: z.record(z.string(), z.unknown()).optional(),
    error: HttpActionTestError.optional(),
  })
  .loose();
export type HttpActionTestRun = z.infer<typeof HttpActionTestRun>;
