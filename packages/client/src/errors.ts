import { core as zodCore, ZodError } from "zod";

import { escapeJsonPointerSegment } from "./json-pointer";
import { KNOWN_RANGE } from "./version/known-range";
import type { Skew } from "./version/profile";

export type ErrorCategory =
  | "network"
  | "http"
  | "validation"
  | "response-shape"
  | "timeout"
  | "config"
  | "capability"
  | "partial-write"
  | "abort"
  | "internal"
  | "failed"
  | "unknown";

export type NetworkErrorKind = "tls" | "unreachable";

export interface NetworkErrorDetail {
  method: string;
  url: string;
  cause: string;
}

export interface HttpTimeoutDetail {
  kind: "http";
  method: string;
  url: string;
  timeoutMs: number;
}

export interface PollingTimeoutDetail {
  kind: "polling";
  timeoutMs: number;
  attempts: number;
}

export type TimeoutErrorDetail = HttpTimeoutDetail | PollingTimeoutDetail;

export interface ValidationErrorDetail {
  source: string;
  zodIssues: ZodError["issues"];
}

export interface ZodResponseShapeDetail {
  kind: "zod";
  method: string;
  url: string;
  status: number;
  zodIssues: ZodError["issues"];
  // The server the reader was chosen for: the profile in force when the request started, which a
  // caller compares with a fresh probe to tell a stale choice from a shape the server changed.
  // `null` when no profile was in force and nothing else named the server.
  serverTag: string | null;
  serverSkew: Skew | null;
}

export interface DecodedResponseShapeDetail {
  kind: "decoded";
  source: string;
  value: string | null;
}

// A 2xx answer whose body is not JSON at all. Only its length is kept: the text can be a user's data.
export interface UnparseableResponseShapeDetail {
  kind: "unparseable";
  method: string;
  url: string;
  status: number;
  length: number;
}

export type ResponseShapeErrorDetail =
  | ZodResponseShapeDetail
  | DecodedResponseShapeDetail
  | UnparseableResponseShapeDetail;

export interface UnknownErrorDetail {
  originalMessage: string;
  stack: string | null;
}

export abstract class MetabaseError extends Error {
  abstract readonly category: ErrorCategory;
  abstract readonly isRetryable: boolean;
  abstract readonly developerDetail: unknown;

  get userMessage(): string {
    return this.message;
  }
}

export class NetworkError extends MetabaseError {
  readonly category = "network";
  readonly kind: NetworkErrorKind;
  readonly developerDetail: NetworkErrorDetail;

  constructor(message: string, kind: NetworkErrorKind, developerDetail: NetworkErrorDetail) {
    super(message);
    this.name = "NetworkError";
    this.kind = kind;
    this.developerDetail = developerDetail;
  }

  // A certificate the client will not trust fails the same way on every attempt.
  override get isRetryable(): boolean {
    return this.kind !== "tls";
  }
}

export class TimeoutError extends MetabaseError {
  readonly category = "timeout";
  readonly isRetryable = true;
  readonly developerDetail: TimeoutErrorDetail;

  constructor(message: string, developerDetail: TimeoutErrorDetail) {
    super(message);
    this.name = "TimeoutError";
    this.developerDetail = developerDetail;
  }
}

export class ValidationError extends MetabaseError {
  readonly category = "validation";
  readonly isRetryable = false;
  readonly developerDetail: ValidationErrorDetail;

  constructor(message: string, developerDetail: ValidationErrorDetail) {
    super(message);
    this.name = "ValidationError";
    this.developerDetail = developerDetail;
  }

  override get userMessage(): string {
    const issues = this.developerDetail.zodIssues;
    if (issues.length === 0) {
      return this.message;
    }
    return `${this.message}\n${formatIssueLines(issues, VALIDATION_ISSUE_FORMAT)}`;
  }
}

const VALIDATION_MAX_ISSUES = 10;
const RESPONSE_SHAPE_MAX_ISSUES = 5;

const VALIDATION_ISSUE_FORMAT: IssueListFormat<ZodError["issues"][number]> = {
  max: VALIDATION_MAX_ISSUES,
  formatIssue: (issue) => `${formatZodIssuePointer(issue.path)}: ${issue.message}`,
};

const RESPONSE_SHAPE_ISSUE_FORMAT: IssueListFormat<ZodError["issues"][number]> = {
  max: RESPONSE_SHAPE_MAX_ISSUES,
  formatIssue: formatZodIssue,
};

interface IssueListFormat<T> {
  max: number;
  formatIssue: (issue: T) => string;
}

function formatIssueLines<T>(issues: ReadonlyArray<T>, format: IssueListFormat<T>): string {
  const head = issues.slice(0, format.max).map(format.formatIssue);
  const overflow = issues.length - format.max;
  if (overflow > 0) {
    head.push(`... and ${overflow} more`);
  }
  return head.map((line) => `  ${line}`).join("\n");
}

function formatZodIssuePointer(path: ReadonlyArray<PropertyKey>): string {
  if (path.length === 0) {
    return "/";
  }
  return path.map((key) => `/${escapeJsonPointerSegment(key)}`).join("");
}

const RESPONSE_SHAPE_LEAD_UNKNOWN_VERSION = "Metabase returned unexpected response shape";

export class ResponseShapeError extends MetabaseError {
  readonly category = "response-shape";
  readonly isRetryable = false;
  readonly developerDetail: ResponseShapeErrorDetail;

  constructor(message: string, developerDetail: ResponseShapeErrorDetail) {
    super(message);
    this.name = "ResponseShapeError";
    this.developerDetail = developerDetail;
  }

  static fromZodIssues(developerDetail: ZodResponseShapeDetail): ResponseShapeError {
    return new ResponseShapeError(formatResponseShapeMessage(developerDetail), developerDetail);
  }
}

function formatResponseShapeMessage(detail: ZodResponseShapeDetail): string {
  const { zodIssues: issues, serverTag, serverSkew } = detail;
  const lead =
    serverTag === null
      ? RESPONSE_SHAPE_LEAD_UNKNOWN_VERSION
      : `On Metabase ${describeServer(serverTag, serverSkew)} the response shape was unexpected`;
  if (issues.length === 0) {
    return lead;
  }
  return `${lead}:\n${formatIssueLines(issues, RESPONSE_SHAPE_ISSUE_FORMAT)}`;
}

// A server above the known range answers with shapes this client has never been taught, so the
// lead says so before the issues are listed.
function describeServer(tag: string, skew: Skew | null): string {
  if (skew === "newer-than-known") {
    return `${tag} (newer than this client supports, up to v${KNOWN_RANGE.max})`;
  }
  if (skew === "development") {
    return `development build ${tag} (newer than every release)`;
  }
  return tag;
}

export class ConfigError extends MetabaseError {
  readonly category = "config";
  readonly isRetryable = false;
  readonly developerDetail = null;

  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

// A call refused before it is sent because the caller may not read what it needs, such as a
// setting only admins see.
export class PermissionError extends ConfigError {
  constructor(message: string) {
    super(message);
    this.name = "PermissionError";
  }
}

// A caller violated a library function's contract. Distinct from `ConfigError` so an agent can
// tell a bad flag apart from a CLI bug: nothing the user types can produce this one.
export class InternalError extends MetabaseError {
  readonly category = "internal";
  readonly isRetryable = false;
  readonly developerDetail = null;

  constructor(message: string) {
    super(message);
    this.name = "InternalError";
  }
}

// The operation ran to completion and what it reports is a negative result — a test that failed, a
// run that ended in error. Nothing went wrong in the client or its caller, so there is no detail to
// debug: the report is in the result the caller already has.
export class FailedResultError extends MetabaseError {
  readonly category = "failed";
  readonly isRetryable = false;
  readonly developerDetail = null;

  constructor(message: string) {
    super(message);
    this.name = "FailedResultError";
  }
}

export class AbortError extends MetabaseError {
  readonly category = "abort";
  readonly isRetryable = false;
  readonly developerDetail = null;

  constructor(message = "aborted") {
    super(message);
    this.name = "AbortError";
  }
}

// A failure from this taxonomy that is not an interrupt: what a caller treating a request as
// optional sets aside. An interrupt is the user's own and still ends the work, and an error outside
// the taxonomy is a bug and still surfaces.
export function isNonInterruptFailure(error: unknown): error is MetabaseError {
  return error instanceof MetabaseError && !(error instanceof AbortError);
}

export class ChainedRequestError extends MetabaseError {
  override readonly cause: MetabaseError;

  constructor(message: string, cause: MetabaseError) {
    super(message);
    this.name = "ChainedRequestError";
    this.cause = cause;
  }

  override get category(): ErrorCategory {
    return this.cause.category;
  }

  override get isRetryable(): boolean {
    return this.cause.isRetryable;
  }

  override get developerDetail(): unknown {
    return this.cause.developerDetail;
  }
}

export class UnknownError extends MetabaseError {
  readonly category = "unknown";
  readonly isRetryable = false;
  readonly developerDetail: UnknownErrorDetail;

  constructor(input: UnknownErrorDetail) {
    super(input.originalMessage);
    this.name = "UnknownError";
    this.developerDetail = input;
  }
}

// The value the server's answer reported for the field it left unwritten, `null` when it reported
// the field empty.
export interface PartialWriteReported {
  kind: "reported";
  value: number | null;
}

export type PartialWriteAnswer = PartialWriteReported;

export interface PartialWriteDetail {
  method: string;
  path: string;
  field: string;
  requested: number;
  answered: PartialWriteAnswer;
}

// The server answered success having written all but one field, so the request is neither a
// failure nor a success; repeating it rewrites what landed and still leaves the field as it was.
export class PartialWriteError extends MetabaseError {
  readonly category = "partial-write";
  readonly isRetryable = false;
  readonly developerDetail: PartialWriteDetail;

  constructor(message: string, developerDetail: PartialWriteDetail) {
    super(message);
    this.name = "PartialWriteError";
    this.developerDetail = developerDetail;
  }
}

export function toMetabaseError(error: unknown): MetabaseError {
  if (error instanceof MetabaseError) {
    return error;
  }
  if (error instanceof ZodError) {
    return new ConfigError(error.issues.map(formatZodIssue).join("; "));
  }
  if (error instanceof Error) {
    return new UnknownError({ originalMessage: error.message, stack: error.stack ?? null });
  }
  return new UnknownError({ originalMessage: String(error), stack: null });
}

export function formatZodIssue(issue: ZodError["issues"][number]): string {
  const path = zodCore.toDotPath(issue.path);
  return path === "" ? issue.message : `${path}: ${issue.message}`;
}

// Answers a question rather than narrowing a type: `NodeJS.ErrnoException` on the public surface would
// oblige every consumer to install `@types/node`, and no caller reads `.code` off the value anyway.
export function hasErrorCode(value: unknown, code: string): boolean {
  return value instanceof Error && "code" in value && value.code === code;
}

export function isFileNotFoundError(value: unknown): boolean {
  return hasErrorCode(value, "ENOENT");
}

export function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}
