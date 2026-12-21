import { z } from "zod";

import type { TransportCredential } from "../auth/credential";
import { ChainedRequestError, MetabaseError } from "../errors";
import { JSON_CONTENT_TYPE, parseJsonResult } from "../json";
import { isPlainObject } from "../predicates";
import { redactUrl } from "../url";
import type { SyncRefusal } from "../domain/git-sync";

import { ERROR_BODY_BYTE_CAP, errorBodyJson, keepErrorBodyJson } from "./error-body";
import { redactBody, redactHeaders, type RedactionContext } from "./sanitize";

// Public beside the classification of an HTTP answer, for a caller that runs its own fetch.
export { networkErrorKind } from "./network-error";

export type HttpErrorKind =
  | "redirect"
  | "route-missing"
  | "resource-missing"
  | "auth"
  | "forbidden"
  | "conflict"
  | "rate-limit"
  | "server-error"
  | "generic";

interface StatusClassification {
  retryable: boolean;
  message?: string;
}

export const BAD_REQUEST_STATUS = 400;
export const UNAUTHORIZED_STATUS = 401;
export const PAYMENT_REQUIRED_STATUS = 402;
export const FORBIDDEN_STATUS = 403;
export const NOT_FOUND_STATUS = 404;
export const REQUEST_TIMEOUT_STATUS = 408;
export const CONFLICT_STATUS = 409;
export const UNPROCESSABLE_CONTENT_STATUS = 422;
export const TOO_MANY_REQUESTS_STATUS = 429;
export const INTERNAL_SERVER_ERROR_STATUS = 500;
export const SERVICE_UNAVAILABLE_STATUS = 503;

// The statuses `fetch` follows. A 300 or a 304 names no single address to go to, so it is not one.
const FOLLOWED_REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);
const SERVER_ERROR_STATUSES_START = 500;
const SERVER_ERROR_STATUSES_END = 600;

const TEXT_CONTENT_TYPE = "text/plain";
const ROUTE_MISSING_LITERAL = "API endpoint does not exist.";
const RESOURCE_MISSING_LITERAL = "Not found.";

const STATUS_CLASSIFICATIONS: Record<number, StatusClassification> = {
  401: { retryable: false },
  403: {
    retryable: false,
    message: "The request was refused (403): the signed-in user is not allowed to do this.",
  },
  404: { retryable: false },
  409: {
    retryable: false,
    message: "The request was refused (409): it conflicts with what already exists.",
  },
  408: { retryable: true, message: "Metabase timed out responding." },
  425: { retryable: true },
  429: { retryable: true, message: "Metabase rate-limited the request." },
  500: { retryable: true },
  502: { retryable: true },
  503: { retryable: true },
  504: { retryable: true, message: "Metabase timed out responding." },
};

// A key of another type costs only itself: Metabase 58 answers a schema failure with `error` as a
// map beside a string `message`, and a JVM exception without a message serializes `message: null`.
const OptionalText = z.string().optional().catch(undefined);

const ErrorEnvelope = z
  .object({
    message: OptionalText,
    error: OptionalText,
    "error-message": OptionalText,
    via: z
      .array(z.object({ message: OptionalText }).loose())
      .optional()
      .catch(undefined),
    "specific-errors": z.unknown().optional(),
    errors: z.unknown().optional(),
    "error-code": OptionalText,
    "non-remote-synced-models": z.unknown().optional(),
    "remote-synced-models": z.unknown().optional(),
    tables: z.unknown().optional(),
    columns: z.unknown().optional(),
    placeholders: z.unknown().optional(),
  })
  .loose();

// The tables a data-test refusal names: the inputs a test is missing, declares unused, or declares
// twice.
const RefusedTables = z.array(z.string()).min(1);

// A data-test refusal names columns in one of two shapes under one key: a list of the output's
// columns, or the columns of each input table, keyed by the table's label.
const RefusedColumns = z.array(z.string()).min(1);
const RefusedTableColumns = z
  .record(z.string(), z.array(z.string()).min(1))
  .refine((byTable) => Object.keys(byTable).length > 0);

const RefusedPlaceholders = z.array(z.string()).min(1);

// The server names the content blocking a move into remote sync by bare id, without its model.
const NonRemoteSyncedDependencies = z.array(z.number().int()).min(1);

// Model name to id. A dependent reached through a dashboard card names the card and its dashboard
// in one entry (`{"DashboardCard": 7, "Dashboard": 3}`).
const RemoteSyncedDependent = z.record(z.string(), z.number().int());
export type RemoteSyncedDependent = z.infer<typeof RemoteSyncedDependent>;

const RemoteSyncedDependents = z.array(RemoteSyncedDependent).min(1);

const MAX_LISTED_REMOTE_SYNC_ENTRIES = 20;
const REMOTE_SYNC_ENTRY_SEPARATOR = ", ";
const NON_REMOTE_SYNCED_REMEDY =
  "Move that content into a synced collection first, or move the collection that holds it.";
const REMOTE_SYNCED_REMEDY =
  "Update that content so it no longer uses this first, or move it out of sync along with this.";

interface FieldErrorBranch {
  [field: string]: FieldErrorNode;
}

// `specific-errors` is Malli's humanized explanation, which mirrors the value it explains: a map
// per map, and per list a list holding `null` where an item fits. A value that does not fit is a
// list of sentences.
type FieldErrorNode = string | null | FieldErrorNode[] | FieldErrorBranch;

const FieldErrorNodeSchema: z.ZodType<FieldErrorNode> = z.lazy(() =>
  z.union([
    z.string(),
    z.null(),
    z.array(FieldErrorNodeSchema),
    z.record(z.string(), FieldErrorNodeSchema),
  ]),
);

const FieldErrorTree = z.record(z.string(), FieldErrorNodeSchema);

// Field name to the message Metabase rejected it with. A nested rejection is keyed by its path, map
// keys dot-joined and list items by index (`prefs.site_locale`, `stages[0].aggregation[1][2]`), and
// a field the server gave several reasons for carries them joined, so one string always answers
// "what is wrong with this field".
export type FieldErrors = Record<string, string>;

const FIELD_MESSAGE_SEPARATOR = "; ";
export const FIELD_PATH_SEPARATOR = ".";
const TOP_LEVEL_FIELD_END = /[.[]/;

// A field message is a sentence or a few, each quoting one value. `errors` describes the whole
// schema a part had to fit instead, past 1 MB for a field ref, which no caller reads whole.
const MAX_FIELD_MESSAGE_LEN = 4096;

type FieldPathSegment = string | number;

// The request field a rejection's path starts at: `stages` for `stages[0].aggregation`.
export function topLevelField(path: string): string {
  const end = path.search(TOP_LEVEL_FIELD_END);
  return end === -1 ? path : path.slice(0, end);
}

function formatFieldPath(path: ReadonlyArray<FieldPathSegment>): string {
  return path
    .map((segment, position) => {
      if (typeof segment === "number") {
        return `[${segment}]`;
      }
      return position === 0 ? segment : `${FIELD_PATH_SEPARATOR}${segment}`;
    })
    .join("");
}

const MAX_EXTRACTED_MESSAGE_LEN = 500;
const ELLIPSIS = "…";

// A Metabase schema error quotes the rejected value after `got: `, and for a reference error that
// value is the whole normalized stage. The error sits inside a quoted EDN string, so the value runs
// to the first unescaped quote. A short value (`got: 0`) is the useful part and stays whole.
const GOT_VALUE_PATTERN = /got: ((?:[^"\\]|\\.)*)/g;
const MAX_QUOTED_VALUE_LEN = 60;

// A Malli sentence names the requirement first and quotes the value that arrived after it, which
// can be a whole stage, so each sentence in a message is cut to this and one value never crowds out
// the parts after it.
const MAX_MESSAGE_SENTENCE_LEN = 200;

export interface HttpErrorDetail {
  status: number;
  statusText: string;
  method: string;
  url: string;
  responseHeaders: Record<string, string>;
  body: string | null;
  fieldErrors: FieldErrors | null;
  specificFieldErrors: FieldErrors | null;
  errorCode: string | null;
  nonRemoteSyncedDependencies: number[] | null;
  remoteSyncedDependents: RemoteSyncedDependent[] | null;
  tables: string[] | null;
  columns: string[] | null;
  tableColumns: Record<string, string[]> | null;
  placeholders: string[] | null;
}

export interface HttpErrorInput {
  status: number;
  statusText: string;
  method: string;
  url: string;
  responseHeaders: Headers | Record<string, string>;
  rawBody: string | null;
  serverTag?: string | null;
  // What signed the request, so a rejected credential is named for what it was.
  credentialKind?: TransportCredential["kind"];
  overrideUserMessage?: string;
  redactionContext?: RedactionContext;
}

export class HttpError extends MetabaseError {
  readonly category = "http";
  readonly status: number;
  readonly kind: HttpErrorKind;
  // What the server itself said about the failure, from its envelope's message or field errors or
  // a plain-text body, or `null` when it said nothing and the message is this client's own.
  readonly serverMessage: string | null;
  readonly developerDetail: HttpErrorDetail;

  // An answer read off the wire, or one already read, which a subclass reading more of its body
  // takes over whole, or which a failure following an earlier success restates under its own message.
  constructor(input: HttpErrorInput | HttpError, restatedAs?: string) {
    const parts = input instanceof HttpError ? partsOf(input, restatedAs) : readParts(input);
    super(parts.message);
    this.name = "HttpError";
    this.status = parts.developerDetail.status;
    this.kind = parts.kind;
    this.serverMessage = parts.serverMessage;
    this.developerDetail = parts.developerDetail;
    keepErrorBodyJson(this, parts.bodyJson);
  }

  get isRetryable(): boolean {
    return isRetryableStatus(this.status);
  }

  // What the server said about each field it rejected, from the envelope's `errors` map: the
  // humanised requirement ("value must be a non-blank string.").
  get fieldErrors(): FieldErrors | null {
    return this.developerDetail.fieldErrors;
  }

  // The same fields from the envelope's `specific-errors` map, which names what arrived
  // ("missing required key, received: nil") rather than what was required, and for a query each
  // refused part inside it (`stages[0].aggregation[1][2]`).
  get specificFieldErrors(): FieldErrors | null {
    return this.developerDetail.specificFieldErrors;
  }

  get errorCode(): string | null {
    return this.developerDetail.errorCode;
  }

  // Ids of the cards, snippets, and actions that must enter remote sync before the content this
  // request moved or created into a synced collection can.
  get nonRemoteSyncedDependencies(): number[] | null {
    return this.developerDetail.nonRemoteSyncedDependencies;
  }

  // The synced content that uses what this request tried to archive or move out of remote sync.
  get remoteSyncedDependents(): RemoteSyncedDependent[] | null {
    return this.developerDetail.remoteSyncedDependents;
  }

  // The tables a data-test refusal names, such as the inputs a test is missing.
  get tables(): string[] | null {
    return this.developerDetail.tables;
  }

  // The output columns a data-test refusal names, such as two columns of one name.
  get columns(): string[] | null {
    return this.developerDetail.columns;
  }

  // The columns of each input table a data-test refusal names, such as those a rows input lacks.
  get tableColumns(): Record<string, string[]> | null {
    return this.developerDetail.tableColumns;
  }

  // The `{{...}}` placeholders a data-test refusal names as unknown.
  get placeholders(): string[] | null {
    return this.developerDetail.placeholders;
  }
}

// What an `HttpError` is made of, so a subclass can take over an answer already read.
interface HttpErrorParts {
  message: string;
  kind: HttpErrorKind;
  serverMessage: string | null;
  developerDetail: HttpErrorDetail;
  bodyJson: unknown;
}

function partsOf(error: HttpError, restatedAs: string | undefined): HttpErrorParts {
  return {
    message: restatedAs ?? error.message,
    kind: error.kind,
    serverMessage: error.serverMessage,
    developerDetail: error.developerDetail,
    bodyJson: errorBodyJson(error),
  };
}

// A redirect names its target, which may carry a password or a token as any URL may.
const LOCATION_HEADER = "location";

function redactResponseHeaders(headers: HttpErrorInput["responseHeaders"]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(redactHeaders(headers)).map(([name, value]) => [
      name,
      name.toLowerCase() === LOCATION_HEADER ? redactUrl(value) : value,
    ]),
  );
}

// Everything is read off the whole body: a body cut first does not parse, and its field errors,
// error code, refusal and message go with it. A malformed MBQL query's body runs past 1 MB, its
// `specific-errors`, the part naming what was wrong, coming last. Only the quoted body is capped.
// All of it is read off the sanitized body rather than the raw one, so a secret quoted back inside a
// field message is already redacted by the time it reaches a typed surface.
function readParts(input: HttpErrorInput): HttpErrorParts {
  const { text: sanitizedBody, json: bodyJson } = redactedBody(
    input.rawBody,
    input.redactionContext,
  );
  const redactedHeaders = redactResponseHeaders(input.responseHeaders);
  const envelope = parseOrNull(ErrorEnvelope, bodyJson);
  const answer: SanitizedAnswer = { body: sanitizedBody, headers: redactedHeaders, envelope };
  const kind = classifyKind(input.status, answer);
  const said: ServerSaid = {
    envelope: parseEnvelopeMessage(envelope),
    text: plainTextMessage(sanitizedBody, redactedHeaders),
  };
  const fields = extractEnvelopeViews(envelope);
  return {
    message: input.overrideUserMessage ?? buildUserMessage(kind, input, said),
    kind,
    serverMessage: said.envelope ?? said.text,
    developerDetail: {
      status: input.status,
      statusText: input.statusText,
      method: input.method,
      url: redactUrl(input.url),
      responseHeaders: redactedHeaders,
      body: storedBody(sanitizedBody),
      fieldErrors: fields.fieldErrors,
      specificFieldErrors: fields.specificFieldErrors,
      errorCode: fields.errorCode,
      nonRemoteSyncedDependencies: fields.nonRemoteSyncedDependencies,
      remoteSyncedDependents: fields.remoteSyncedDependents,
      tables: fields.tables,
      columns: fields.columns,
      tableColumns: fields.tableColumns,
      placeholders: fields.placeholders,
    },
    bodyJson,
  };
}

interface RedactedBody {
  text: string | null;
  json: unknown;
}

// JSON may escape any character of a secret (`\/`, `\u006d`), which hides it from the redaction of
// the raw text and gives it back whole once parsed, so the parsed body is redacted again as JSON
// re-serializes it, and where that finds a secret the body is kept in that redacted form.
function redactedBody(rawBody: string | null, ctx: RedactionContext | undefined): RedactedBody {
  const text = sanitizeBody(rawBody, ctx);
  const json = parseBodyJson(text);
  if (json === null || ctx === undefined) {
    return { text, json };
  }
  const decoded = JSON.stringify(json);
  const redacted = redactBody(decoded, ctx);
  return redacted === decoded ? { text, json } : { text: redacted, json: parseBodyJson(redacted) };
}

function parseBodyJson(sanitizedBody: string | null): unknown {
  if (sanitizedBody === null) {
    return null;
  }
  const result = parseJsonResult(sanitizedBody, z.unknown());
  return result.ok ? result.value : null;
}

function storedBody(sanitizedBody: string | null): string | null {
  if (sanitizedBody === null) {
    return null;
  }
  const bytes = Buffer.from(sanitizedBody, "utf8");
  if (bytes.byteLength <= ERROR_BODY_BYTE_CAP) {
    return sanitizedBody;
  }
  // Streamed, so a character the cut splits is dropped rather than kept as U+FFFD.
  return new TextDecoder().decode(bytes.subarray(0, ERROR_BODY_BYTE_CAP), { stream: true });
}

// A git-sync refusal the server marked as one, with what it named: an import refused on unpushed
// changes, a settings update refused on content the synced collections use but which is not synced,
// or a call naming a branch other than the one tracked. It is the `HttpError` the server answered,
// so a caller reading `status` or the server's message still finds them.
export class SyncRefusedError extends HttpError {
  readonly refusal: SyncRefusal;

  constructor(answer: HttpError, refusal: SyncRefusal) {
    super(answer);
    this.name = "SyncRefusedError";
    this.refusal = refusal;
  }
}

// Whether Metabase answered that no route serves the path, in its own words, which it always sends
// as a 404. The `route-missing` kind also takes a bare text 404 a route can send for a missing row,
// so a caller blaming the server's build for the 404 reads this instead.
export function isUnroutedAnswer(error: HttpError): boolean {
  return (
    error.status === NOT_FOUND_STATUS &&
    error.developerDetail.body?.includes(ROUTE_MISSING_LITERAL) === true
  );
}

// Answers the status alone. `HttpError.kind` splits the same 404 into `route-missing` (this
// Metabase does not serve the route) and `resource-missing` (it does, and the row is gone); a caller
// that has to tell those apart reads `kind` instead.
export function isHttpNotFound(error: unknown): boolean {
  return error instanceof HttpError && error.status === NOT_FOUND_STATUS;
}

// Reports a failure that followed an already-successful request under `message`, keeping the wire
// truth of the failure itself. An `HttpError` is restated from what was already read off its whole
// body rather than wrapped, because a caller that reads `status` or `fieldErrors` off the failure
// must still find them; every other error keeps its category and retryability through
// `ChainedRequestError`.
export function chainRequestFailure(cause: MetabaseError, message: string): MetabaseError {
  if (cause instanceof HttpError) {
    return new HttpError(cause, message);
  }
  return new ChainedRequestError(message, cause);
}

export function isRetryableStatus(status: number): boolean {
  return STATUS_CLASSIFICATIONS[status]?.retryable === true;
}

function sanitizeBody(rawBody: string | null, ctx: RedactionContext | undefined): string | null {
  if (rawBody === null) {
    return null;
  }
  if (ctx === undefined) {
    return rawBody;
  }
  return redactBody(rawBody, ctx);
}

// A failure's whole answer after redaction, with the envelope its body parsed to, if it was one.
interface SanitizedAnswer {
  body: string | null;
  headers: Record<string, string>;
  envelope: ErrorEnvelope | null;
}

export function isRedirectStatus(status: number): boolean {
  return FOLLOWED_REDIRECT_STATUSES.has(status);
}

function classifyKind(status: number, answer: SanitizedAnswer): HttpErrorKind {
  if (isRedirectStatus(status)) {
    return "redirect";
  }
  // 401: Metabase did not accept the credential. 403: it identified the user and refused the
  // request. 409: the request conflicts with existing state. None of the last two is about the key.
  if (status === UNAUTHORIZED_STATUS) {
    return "auth";
  }
  if (status === FORBIDDEN_STATUS) {
    return "forbidden";
  }
  if (status === CONFLICT_STATUS) {
    return "conflict";
  }
  if (status === NOT_FOUND_STATUS) {
    return isRouteMissingResponse(answer) ? "route-missing" : "resource-missing";
  }
  if (status === TOO_MANY_REQUESTS_STATUS) {
    return "rate-limit";
  }
  if (status >= SERVER_ERROR_STATUSES_START && status < SERVER_ERROR_STATUSES_END) {
    return "server-error";
  }
  return "generic";
}

function isRouteMissingResponse(answer: SanitizedAnswer): boolean {
  const { body: sanitizedBody, headers: redactedHeaders } = answer;
  if (sanitizedBody?.includes(ROUTE_MISSING_LITERAL)) {
    return true;
  }
  // Every supported Metabase answers a missing row through `check-404`, whose bare "Not found."
  // message is served as text/plain; a JSON envelope only appears when the throw site attached
  // data of its own. Without this the plain-text body falls through to the non-JSON branch below
  // and is misread as a missing route.
  if (sanitizedBody?.includes(RESOURCE_MISSING_LITERAL)) {
    return false;
  }
  if (redactedHeaders["content-type"]?.includes(JSON_CONTENT_TYPE)) {
    return false;
  }
  if (sanitizedBody === null || sanitizedBody.trim() === "") {
    return true;
  }
  return answer.envelope === null;
}

// The message a failure body carries, read once for the user message and `serverMessage` both.
interface ServerSaid {
  envelope: string | null;
  text: string | null;
}

function buildUserMessage(kind: HttpErrorKind, input: HttpErrorInput, said: ServerSaid): string {
  if (kind === "redirect") {
    return buildRedirectMessage(input);
  }
  if (kind === "route-missing") {
    return buildRouteMissingMessage(input);
  }
  if (kind === "resource-missing") {
    return `Not found: ${input.method} ${pathFromUrl(input.url)}.`;
  }
  // Messages we generate read as full sentences ending in a period; messages quoted from a
  // Metabase response envelope (parseEnvelopeMessage) are passed through verbatim, periods or not.
  if (said.envelope !== null) {
    return said.envelope;
  }
  if (kind === "auth") {
    return `${authFailure(input.credentialKind)} (host: ${hostFromUrl(input.url)}).`;
  }
  if (said.text !== null) {
    return said.text;
  }
  return defaultMessageForStatus(input.status);
}

function authFailure(credentialKind: TransportCredential["kind"] | undefined): string {
  if (credentialKind === "session") {
    return "Invalid or expired session";
  }
  if (credentialKind === "anonymous") {
    return "Authentication required, and the request carried no credential";
  }
  return "Invalid or unauthorized API key";
}

// Metabase answers some rejections — a query that fails normalization, for one — with a text/plain
// body that is nothing but the message. Only that content type is read as one: an HTML error page
// from whatever sits in front of Metabase is never a message.
function plainTextMessage(
  sanitizedBody: string | null,
  redactedHeaders: Record<string, string>,
): string | null {
  if (sanitizedBody === null || !redactedHeaders["content-type"]?.includes(TEXT_CONTENT_TYPE)) {
    return null;
  }
  const trimmed = sanitizedBody.trim();
  return trimmed === "" ? null : condenseMessage(trimmed);
}

function buildRouteMissingMessage(input: HttpErrorInput): string {
  const path = pathFromUrl(input.url);
  if (!input.serverTag) {
    return `This endpoint is not available on the connected Metabase: ${input.method} ${path}.`;
  }
  return (
    `This endpoint is not available on Metabase ${input.serverTag}: ${input.method} ${path}. ` +
    `It may require a newer Metabase major version.`
  );
}

// Only the target's origin is named; the path and query of a redirect are the server's own. A
// sign-in proxy redirects to its login page, often on the same origin, which is no address to use.
function buildRedirectMessage(input: HttpErrorInput): string {
  const path = pathFromUrl(input.url);
  const status = String(input.status);
  return `Metabase answered ${input.method} ${path} with a redirect (${status}) to ${redirectTarget(input)}, which this client does not follow. If Metabase moved, use its new address.`;
}

function redirectTarget(input: HttpErrorInput): string {
  const location = new Headers(input.responseHeaders).get(LOCATION_HEADER);
  if (location === null || !URL.canParse(location, input.url)) {
    return "another address";
  }
  const origin = new URL(location, input.url).origin;
  return origin === new URL(input.url).origin ? "another path on the same server" : origin;
}

// Read off the URL as sent and masked as the detail's URL is. A URL masked first may not parse: a
// `:` before an `@` past the host masks everything up to that `@`, host included.
function pathFromUrl(url: string): string {
  const parsed = new URL(url);
  return redactUrl(parsed.pathname + parsed.search);
}

function hostFromUrl(url: string): string {
  return new URL(url).host;
}

type ErrorEnvelope = z.infer<typeof ErrorEnvelope>;

interface EnvelopeViews {
  fieldErrors: FieldErrors | null;
  specificFieldErrors: FieldErrors | null;
  errorCode: string | null;
  nonRemoteSyncedDependencies: number[] | null;
  remoteSyncedDependents: RemoteSyncedDependent[] | null;
  tables: string[] | null;
  columns: string[] | null;
  tableColumns: Record<string, string[]> | null;
  placeholders: string[] | null;
}

const NO_ENVELOPE_VIEWS: EnvelopeViews = {
  fieldErrors: null,
  specificFieldErrors: null,
  errorCode: null,
  nonRemoteSyncedDependencies: null,
  remoteSyncedDependents: null,
  tables: null,
  columns: null,
  tableColumns: null,
  placeholders: null,
};

function extractEnvelopeViews(envelope: ErrorEnvelope | null): EnvelopeViews {
  if (envelope === null) {
    return NO_ENVELOPE_VIEWS;
  }
  return {
    fieldErrors: parseFieldErrors(envelope.errors),
    specificFieldErrors: parseFieldErrors(envelope["specific-errors"]),
    errorCode: envelope["error-code"] ?? null,
    nonRemoteSyncedDependencies: parseOrNull(
      NonRemoteSyncedDependencies,
      envelope["non-remote-synced-models"],
    ),
    remoteSyncedDependents: parseOrNull(RemoteSyncedDependents, envelope["remote-synced-models"]),
    tables: parseOrNull(RefusedTables, envelope.tables),
    columns: parseOrNull(RefusedColumns, envelope.columns),
    tableColumns: parseOrNull(RefusedTableColumns, envelope.columns),
    placeholders: parseOrNull(RefusedPlaceholders, envelope.placeholders),
  };
}

// Like the field errors, an unrecognised value costs only its own structured view.
function parseOrNull<T>(schema: z.ZodType<T>, value: unknown): T | null {
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

// An HTTP failure is already the error path, so a value the field-error shape does not recognise
// costs the caller the structured view and nothing else — the status and message it came for
// survive untouched.
function parseFieldErrors(value: unknown): FieldErrors | null {
  const parsed = FieldErrorTree.safeParse(value);
  if (!parsed.success) {
    return null;
  }
  const parts = collectRefusedParts(parsed.data);
  if (parts.length === 0) {
    return null;
  }
  return Object.fromEntries(
    parts.map((part) => [
      part.path,
      cutToLength(part.sentences.join(FIELD_MESSAGE_SEPARATOR), MAX_FIELD_MESSAGE_LEN),
    ]),
  );
}

function parseEnvelopeMessage(envelope: ErrorEnvelope | null): string | null {
  if (envelope === null) {
    return null;
  }
  const topLevel = envelope.message ?? envelope.error ?? envelope["error-message"];
  if (topLevel) {
    return appendRemoteSyncConflict(condenseMessage(topLevel), envelope);
  }
  const viaMessage = envelope.via?.find((entry) => entry.message)?.message;
  if (viaMessage) {
    return condenseMessage(viaMessage);
  }
  return formatErrorTree(envelope["specific-errors"]) ?? formatErrorTree(envelope.errors);
}

// The server's sentence says a remote-sync move was refused but not over which content, which the
// envelope carries alongside it. Appended after condensing so the list and remedy are never cut.
function appendRemoteSyncConflict(message: string, envelope: ErrorEnvelope): string {
  const dependencies = parseOrNull(
    NonRemoteSyncedDependencies,
    envelope["non-remote-synced-models"],
  );
  if (dependencies !== null) {
    const ids = listRemoteSyncEntries(dependencies.map(String));
    return `${withoutTrailingPeriod(message)}: ids ${ids}. ${NON_REMOTE_SYNCED_REMEDY}`;
  }
  const dependents = parseOrNull(RemoteSyncedDependents, envelope["remote-synced-models"]);
  if (dependents !== null) {
    const named = listRemoteSyncEntries([...new Set(dependents.map(formatRemoteSyncedDependent))]);
    return `${withoutTrailingPeriod(message)}: ${named}. ${REMOTE_SYNCED_REMEDY}`;
  }
  return message;
}

function formatRemoteSyncedDependent(dependent: RemoteSyncedDependent): string {
  return Object.entries(dependent)
    .map(([model, id]) => `${model} ${id}`)
    .join(" / ");
}

function listRemoteSyncEntries(entries: ReadonlyArray<string>): string {
  const listed = entries.slice(0, MAX_LISTED_REMOTE_SYNC_ENTRIES).join(REMOTE_SYNC_ENTRY_SEPARATOR);
  const unlisted = entries.length - MAX_LISTED_REMOTE_SYNC_ENTRIES;
  return unlisted > 0 ? `${listed}${REMOTE_SYNC_ENTRY_SEPARATOR}${andMore(unlisted)}` : listed;
}

function andMore(unlisted: number): string {
  return `and ${unlisted} more`;
}

function withoutTrailingPeriod(message: string): string {
  return message.endsWith(".") ? message.slice(0, -1) : message;
}

// One refused part of a request: where it sits, and each distinct sentence Metabase said of it.
interface RefusedPart {
  path: string;
  sentences: string[];
}

interface ErrorLeaf {
  path: FieldPathSegment[];
  sentences: ReadonlyArray<string>;
}

function collectRefusedParts(value: unknown): RefusedPart[] {
  return collectLeaves(value, []).flatMap((leaf) => {
    const distinct = distinctSentences(leaf.sentences);
    return distinct.length === 0 ? [] : [{ path: formatFieldPath(leaf.path), sentences: distinct }];
  });
}

function collectLeaves(value: unknown, path: FieldPathSegment[]): ErrorLeaf[] {
  if (typeof value === "string") {
    return [{ path, sentences: [value] }];
  }
  if (Array.isArray(value)) {
    if (value.every((entry) => typeof entry === "string")) {
      return [{ path, sentences: value }];
    }
    return value.flatMap((item, index) => collectLeaves(item, [...path, index]));
  }
  if (isPlainObject(value)) {
    return Object.entries(value).flatMap(([key, child]) => collectLeaves(child, [...path, key]));
  }
  return [];
}

// Malli names each schema a value failed, so a value failing two alternatives the same way repeats
// the sentence.
function distinctSentences(sentences: ReadonlyArray<string>): string[] {
  return [...new Set(sentences.map((sentence) => sentence.trim()))].filter(
    (sentence) => sentence !== "",
  );
}

// Each part is condensed on its own, so one long quoted value never crowds out the parts after it.
function formatErrorTree(value: unknown): string | null {
  const [first, ...rest] = collectRefusedParts(value).map(formatPartForMessage);
  if (first === undefined) {
    return null;
  }
  return listWithinBudget(first, rest);
}

function formatPartForMessage(part: RefusedPart): string {
  const description = part.sentences
    .map((sentence) => cutToLength(trimGotValues(sentence), MAX_MESSAGE_SENTENCE_LEN))
    .join(FIELD_MESSAGE_SEPARATOR);
  return part.path === "" ? description : `${part.path}: ${description}`;
}

// Whole parts while they fit, the rest counted, so no part is cut mid-sentence unless the first
// alone runs past the budget.
function listWithinBudget(first: string, rest: ReadonlyArray<string>): string {
  const firstBudget = MAX_EXTRACTED_MESSAGE_LEN - unlistedTail(rest.length).length;
  let listed = [cutToLength(first, firstBudget)];
  for (const [index, part] of rest.entries()) {
    const next = [...listed, part];
    if (withUnlisted(next, rest.length - index - 1).length > MAX_EXTRACTED_MESSAGE_LEN) {
      break;
    }
    listed = next;
  }
  return withUnlisted(listed, rest.length + 1 - listed.length);
}

function withUnlisted(listed: ReadonlyArray<string>, unlisted: number): string {
  return `${listed.join(FIELD_MESSAGE_SEPARATOR)}${unlistedTail(unlisted)}`;
}

function unlistedTail(unlisted: number): string {
  return unlisted > 0 ? `${FIELD_MESSAGE_SEPARATOR}${andMore(unlisted)}` : "";
}

function condenseMessage(message: string): string {
  return cutToLength(trimGotValues(message), MAX_EXTRACTED_MESSAGE_LEN);
}

function cutToLength(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return text.slice(0, maxLength - ELLIPSIS.length) + ELLIPSIS;
}

function trimGotValues(text: string): string {
  return text.replace(
    GOT_VALUE_PATTERN,
    (_match, value: string) => `got: ${clipQuotedValue(value)}`,
  );
}

function clipQuotedValue(value: string): string {
  return value.length <= MAX_QUOTED_VALUE_LEN
    ? value
    : value.slice(0, MAX_QUOTED_VALUE_LEN) + ELLIPSIS;
}

function defaultMessageForStatus(status: number): string {
  return STATUS_CLASSIFICATIONS[status]?.message ?? `Metabase returned ${status}.`;
}
