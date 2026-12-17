import type { Writable } from "node:stream";

import { ConfigError, FailedResultError, hasErrorCode } from "@metabase/client/errors";
import type { ColumnDef, ResourceView } from "./view";

import { type CapFit, capListEnvelope, fitWithinCap } from "./cap";
import {
  appliedOversizeMessage,
  itemOversizeMessage,
  listTruncationNotice,
  savedOversizeNotice,
  warn,
} from "./notice";
import {
  applyProjection,
  fitSavedFields,
  isPlainObject,
  pickPath,
  projectForList,
} from "./projection";
import {
  escapeJsonForTerminal,
  formatCell,
  formatScalar,
  printable,
  printableLines,
  renderRows,
  renderTable,
} from "./table";
import type { ListEnvelope, RenderOptions } from "./types";

export { formatScalar } from "./table";

// Pretty-printing is pure token overhead for the machine consumers on the other side of a
// pipe (~40% of the bytes), so indentation is reserved for humans at a terminal.
export function serializeJson(value: unknown, pretty: boolean): string {
  return JSON.stringify(value, null, pretty ? 2 : undefined);
}

export function terminalJson(value: unknown, pretty: boolean): string {
  return escapeJsonForTerminal(serializeJson(value, pretty));
}

function stdoutPretty(): boolean {
  return process.stdout.isTTY === true;
}

export function jsonLine(value: unknown): string {
  return terminalJson(value, stdoutPretty()) + "\n";
}

export function writeJson(value: unknown): void {
  process.stdout.write(jsonLine(value));
}

// A reader that stops early (`| head -1`) closes the pipe: the lines after that have no reader and
// are dropped, so the caller still finishes its work instead of crashing on EPIPE.
export function lineWriter(stream: Writable): (line: string) => void {
  let readerGone = false;
  stream.on("error", (error) => {
    if (!hasErrorCode(error, "EPIPE")) {
      throw error;
    }
    readerGone = true;
  });
  return (line) => {
    if (!readerGone) {
      stream.write(line + "\n");
    }
  };
}

// One compact JSON value per line, whatever the terminal, so a stream stays line-parseable.
export function jsonLineWriter(stream: Writable): (value: unknown) => void {
  const writeLine = lineWriter(stream);
  return (value) => writeLine(terminalJson(value, false));
}

export function writeText(text: string): void {
  process.stdout.write(text + "\n");
}

type KeyValuePair = readonly [label: string, value: string];

export function renderItem<T>(item: T, view: ResourceView<T>, opts: RenderOptions): void {
  writeWithinMaxBytes(itemBody(item, view, opts), opts);
}

function itemBody<T>(item: T, view: ResourceView<T>, opts: RenderOptions): string {
  const projected = applyProjection(item, view, opts.full, opts.fields);
  return renderItemBody(item, view, projected, opts) + "\n";
}

// What `item` prints as under `opts`, measured, so a command can shorten parts of it to fit
// --max-bytes before it renders.
export function itemBytes<T>(item: T, view: ResourceView<T>, opts: RenderOptions): number {
  return Buffer.byteLength(itemBody(item, view, opts), "utf8");
}

/** Whether a summary prints the item itself, as `--json`, `--fields` and `--full` ask, not its text. */
export function rendersItem(opts: RenderOptions): boolean {
  return opts.format === "json" || opts.fields !== undefined || opts.full;
}

// Default text/human view prints `summaryText` — a bare scalar for single-value lookups
// (setting get, git-sync is-dirty) so the result composes in a shell
// (`URL=$(mb … --format text)`), or an action-confirmation sentence for mutations
// ("Archived card 1 …"). `--json`, `--fields`, and `--full` fall through to renderItem, which
// emits structured JSON under `--json` and the selected/all fields as key/value lines in text.
// Pass a thunk when the text is expensive to build (e.g. a rendered result table) so it is
// skipped entirely under `--json`/`--fields`/`--full`.
export function renderSummary<T>(
  item: T,
  view: ResourceView<T>,
  summaryText: string | (() => string),
  opts: RenderOptions,
): void {
  writeWithinMaxBytes(summaryBody(item, view, summaryText, opts), opts);
}

// renderSummary for a write the server has already applied, which must not read as a failure the
// caller would answer by sending the write again. Over the cap it exits 0: JSON keeps the leading
// fields that fit and names the rest under `truncated.omitted`, and text prints the summary alone.
export function renderSaved<T>(
  item: T,
  view: ResourceView<T>,
  summaryText: string | (() => string),
  opts: RenderOptions,
): void {
  const fitted = fieldsOrDefault(item, view, opts, "Saved");
  const body = summaryBody(item, view, summaryText, fitted);
  if (oversizeMessage(body, fitted) === null) {
    process.stdout.write(body);
    return;
  }
  const bytes = Buffer.byteLength(body, "utf8");
  if (fitted.format !== "json") {
    process.stdout.write(printableLines(summaryString(summaryText)) + "\n");
    warn(savedOversizeNotice(bytes, fitted.maxBytes, "everything but this summary"));
    return;
  }
  const projected = applyProjection(item, view, fitted.full, fitted.fields);
  const fit = fitSavedFields(projected, bytes, fitted.maxBytes, lineBytes);
  process.stdout.write(jsonLine(fit));
  warn(savedOversizeNotice(bytes, fitted.maxBytes, fit.truncated.omitted.join(", ")));
}

// The flags a result that must reach the caller renders under: a `--fields` path the record lacks
// falls back to the default fields, with a warning that opens with `lead`.
function fieldsOrDefault<T>(
  item: T,
  view: ResourceView<T>,
  opts: RenderOptions,
  lead: string,
): RenderOptions {
  if (opts.fields === undefined) {
    return opts;
  }
  try {
    applyProjection(item, view, opts.full, opts.fields);
    return opts;
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    warn(`${lead}, but ${error.message}; the output shows the default fields instead.`);
    return { ...opts, fields: undefined };
  }
}

function lineBytes(value: unknown): number {
  return Buffer.byteLength(jsonLine(value), "utf8");
}

// The message of a verdict that did not pass, given `oversize`: the cap message, or null when the
// report was written.
export type VerdictFailure = (oversize: string | null) => string;

// The failure of a verdict whose result may have been too big to print, which then says so.
export function verdictFailure(failed: string): VerdictFailure {
  return (oversize) => {
    if (oversize === null) {
      return failed;
    }
    const lead = failed.endsWith(".") ? failed : `${failed}.`;
    return `${lead} The result was not printed: ${oversize}`;
  };
}

// `failure` is null for a verdict that passed.
interface VerdictReport<T> {
  item: T;
  view: ResourceView<T>;
  summaryText: string | (() => string);
  failure: VerdictFailure | null;
}

// renderSummary for a command whose result is a verdict. The work has already happened, so a failed
// verdict is reported as a failure at any size and under any `--fields`; a passed one over the cap
// is a ConfigError.
export function renderVerdict<T>(report: VerdictReport<T>, opts: RenderOptions): void {
  const { item, view, summaryText, failure } = report;
  if (failure !== null) {
    throw failedVerdict(report, failure, opts, (bytes, maxBytes) =>
      itemOversizeMessage(bytes, maxBytes, opts.oversizeHint),
    );
  }
  writeWithinMaxBytes(summaryBody(item, view, summaryText, opts), opts);
}

// renderVerdict for a write the server has already applied: a passed verdict renders as renderSaved
// does, and a failed one too big to print points at reading it back rather than at a rerun.
export function renderSavedVerdict<T>(report: VerdictReport<T>, opts: RenderOptions): void {
  const { item, view, summaryText, failure } = report;
  if (failure === null) {
    renderSaved(item, view, summaryText, opts);
    return;
  }
  throw failedVerdict(report, failure, opts, appliedOversizeMessage);
}

type OversizeText = (bytes: number, maxBytes: number) => string;

// A failed verdict, written when it fits, whose failure wins over the flags: a `--fields` path the
// result lacks falls back to the default fields, and a result over the cap is named in the failure.
function failedVerdict<T>(
  report: VerdictReport<T>,
  failure: VerdictFailure,
  opts: RenderOptions,
  oversizeText: OversizeText,
): FailedResultError {
  const { item, view, summaryText } = report;
  const shown = fieldsOrDefault(item, view, opts, "Failed");
  const body = summaryBody(item, view, summaryText, shown);
  const bytes = Buffer.byteLength(body, "utf8");
  if (shown.maxBytes > 0 && bytes > shown.maxBytes) {
    return new FailedResultError(failure(oversizeText(bytes, shown.maxBytes)));
  }
  process.stdout.write(body);
  return new FailedResultError(failure(null));
}

function summaryBody<T>(
  item: T,
  view: ResourceView<T>,
  summaryText: string | (() => string),
  opts: RenderOptions,
): string {
  if (rendersItem(opts)) {
    return itemBody(item, view, opts);
  }
  return printableLines(summaryString(summaryText)) + "\n";
}

function summaryString(summaryText: string | (() => string)): string {
  return typeof summaryText === "function" ? summaryText() : summaryText;
}

export function renderList<T>(
  envelope: ListEnvelope<T>,
  view: ResourceView<T>,
  opts: RenderOptions,
): void {
  renderListWithExtras(envelope, {}, view, opts);
}

// `extras` are fields the JSON envelope carries beside the window; the text rendering is the
// window alone, so a command with something to say there says it itself.
export function renderListWithExtras<T, X extends object>(
  envelope: ListEnvelope<T>,
  extras: X,
  view: ResourceView<T>,
  opts: RenderOptions,
): void {
  if (opts.format === "json") {
    renderJsonEnvelope(envelope, extras, view, opts);
    return;
  }

  if (envelope.data.length === 0) {
    process.stdout.write("(no results)\n");
    return;
  }

  if (opts.fields !== undefined) {
    renderProjectedTable(envelope, view, opts.fields, opts);
    return;
  }

  // The budget is spent on the projection, not on the raw `.loose()` item: a `Card` carries its
  // `dataset_query` and `result_metadata` into the cap while the table renders two columns of it.
  // Rows are then rendered from the raw items the cut kept, since the columns read the raw shape.
  const fit = fitWithinCap(projectedEnvelope(envelope, view, opts), opts.maxBytes);
  const kept = envelope.data.slice(0, fit.count);
  process.stdout.write(renderTable(kept, view.tableColumns) + "\n");
  warnIfCut(fit, envelope.offset, opts.oversizeHint);
}

// A window the cap emptied has no offset to resume from, so the notice reports the cut without
// one: the table prints its header and the remedy says how to ask for less.
function warnIfCut(fit: CapFit, offset: number, hint?: string): void {
  if (!fit.cut) {
    return;
  }
  warn(listTruncationNotice(fit.fullBytes, fit.count === 0 ? null : offset + fit.count, hint));
}

function renderProjectedTable<T>(
  envelope: ListEnvelope<T>,
  view: ResourceView<T>,
  fields: string[],
  opts: RenderOptions,
): void {
  const projected = projectedEnvelope(envelope, view, opts);
  const fit = fitWithinCap(projected, opts.maxBytes);
  const rows = projected.data
    .slice(0, fit.count)
    .map((item) => fields.map((path) => printable(formatScalar(pickPath(item, path.split("."))))));
  process.stdout.write(renderRows(fields, rows) + "\n");
  warnIfCut(fit, envelope.offset, opts.oversizeHint);
}

function projectedEnvelope<T>(
  envelope: ListEnvelope<T>,
  view: ResourceView<T>,
  opts: RenderOptions,
): ListEnvelope<unknown> {
  return { ...envelope, data: envelope.data.map((item) => projectForList(item, view, opts)) };
}

function renderJsonEnvelope<T, X extends object>(
  envelope: ListEnvelope<T>,
  extras: X,
  view: ResourceView<T>,
  opts: RenderOptions,
): void {
  // The extras are printed too, so they count against the cap.
  const capped = capListEnvelope(
    { ...projectedEnvelope(envelope, view, opts), ...extras },
    opts.maxBytes,
  );
  // Metadata precedes `data` so counts and the truncation marker survive when a downstream
  // consumer (an agent harness, a pager) cuts the tail of the output.
  const ordered: ListEnvelope<unknown> & X = {
    returned: capped.returned,
    offset: capped.offset,
    limit: capped.limit,
    total: capped.total,
    has_more: capped.has_more,
    next_offset: capped.next_offset,
    truncated: capped.truncated,
    ...extras,
    data: capped.data,
  };
  process.stdout.write(terminalJson(ordered, stdoutPretty()) + "\n");
  if (capped.truncated !== undefined) {
    warn(listTruncationNotice(capped.truncated.bytes, capped.next_offset, opts.oversizeHint));
  }
}

function renderItemBody<T>(
  item: T,
  view: ResourceView<T>,
  projected: unknown,
  opts: RenderOptions,
): string {
  if (opts.format === "json") {
    return terminalJson(projected, stdoutPretty());
  }
  if (opts.fields !== undefined || opts.full) {
    return keyValueLines(objectPairs(projected)).join("\n");
  }
  return keyValueLines(columnPairs(item, view.tableColumns)).join("\n");
}

function columnPairs<T>(item: T, columns: ColumnDef<T>[]): KeyValuePair[] {
  return columns.map((column) => [column.label ?? column.key, formatCell(item, column)]);
}

function objectPairs(value: unknown): KeyValuePair[] {
  if (!isPlainObject(value)) {
    const scalar = formatScalar(value);
    return scalar === "" ? [] : [["", scalar]];
  }
  return Object.entries(value).map(([key, raw]) => [printable(key), printable(formatScalar(raw))]);
}

export function keyValueLines(pairs: ReadonlyArray<KeyValuePair>): string[] {
  const padding = Math.max(...pairs.map(([label]) => label.length));
  return pairs.map(([label, value]) => `${label.padEnd(padding)}  ${value}`);
}

function writeWithinMaxBytes(body: string, opts: RenderOptions): void {
  const oversize = oversizeMessage(body, opts);
  if (oversize !== null) {
    throw new ConfigError(oversize);
  }
  process.stdout.write(body);
}

function oversizeMessage(body: string, opts: RenderOptions): string | null {
  if (opts.maxBytes <= 0) {
    return null;
  }
  const bytes = Buffer.byteLength(body, "utf8");
  if (bytes <= opts.maxBytes) {
    return null;
  }
  return itemOversizeMessage(bytes, opts.maxBytes, opts.oversizeHint);
}
