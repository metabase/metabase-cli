import type { Writable } from "node:stream";

import { ConfigError, FailedResultError } from "@metabase/client/errors";
import type { ColumnDef, ResourceView } from "./view";

import { type CapFit, capListEnvelope, fitWithinCap } from "./cap";
import { itemOversizeMessage, listTruncationNotice, savedOversizeNotice, warn } from "./notice";
import {
  applyProjection,
  fitSavedFields,
  isPlainObject,
  pickPath,
  projectForList,
} from "./projection";
import {
  escapeJsonForTerminal,
  escapeRunnerCommands,
  formatCell,
  formatScalar,
  printable,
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

function isBrokenPipe(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "EPIPE";
}

// A reader that stops early (`| head -1`) closes the pipe: the lines after that have no reader and
// are dropped, so the caller still finishes its work instead of crashing on EPIPE.
export function lineWriter(stream: Writable): (line: string) => void {
  let readerGone = false;
  stream.on("error", (error) => {
    if (!isBrokenPipe(error)) {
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

// renderSummary for a write the server has already saved, which must not read as a failure the
// caller would answer by sending the write again. Over the cap it exits 0: JSON keeps the leading
// fields that fit and names the rest under `truncated.omitted`, and text prints the summary alone.
// A `--fields` path the record lacks falls back to the default fields, with a warning.
export function renderSaved<T>(
  item: T,
  view: ResourceView<T>,
  summaryText: string,
  opts: RenderOptions,
): void {
  const body = savedBody(item, view, summaryText, opts);
  if (body === null) {
    renderSaved(item, view, summaryText, { ...opts, fields: undefined });
    return;
  }
  if (oversizeMessage(body, opts) === null) {
    process.stdout.write(body);
    return;
  }
  const bytes = Buffer.byteLength(body, "utf8");
  if (opts.format !== "json") {
    process.stdout.write(escapeRunnerCommands(summaryText) + "\n");
    warn(savedOversizeNotice(bytes, opts.maxBytes, "everything but this summary"));
    return;
  }
  const projected = applyProjection(item, view, opts.full, opts.fields);
  const fit = fitSavedFields(projected, bytes, opts.maxBytes, lineBytes);
  process.stdout.write(jsonLine(fit));
  warn(savedOversizeNotice(bytes, opts.maxBytes, fit.truncated.omitted.join(", ")));
}

// The saved record as the flags ask for it, or null when `--fields` names a path it lacks.
function savedBody<T>(
  item: T,
  view: ResourceView<T>,
  summaryText: string,
  opts: RenderOptions,
): string | null {
  try {
    return summaryBody(item, view, summaryText, opts);
  } catch (error) {
    if (opts.fields === undefined || !(error instanceof ConfigError)) {
      throw error;
    }
    warn(`Saved, but ${error.message}; the output shows the default fields instead.`);
    return null;
  }
}

function lineBytes(value: unknown): number {
  return Buffer.byteLength(jsonLine(value), "utf8");
}

// The message of a verdict that did not pass, given `oversize`: the cap message, or null when the
// report was written.
export type VerdictFailure = (oversize: string | null) => string;

// `failure` is null for a verdict that passed.
interface VerdictReport<T> {
  item: T;
  view: ResourceView<T>;
  summaryText: string | (() => string);
  failure: VerdictFailure | null;
}

// renderSummary for a command whose result is a verdict. The work has already happened, so a failed
// verdict too big to print is still reported as a failure; a passed one over the cap is a ConfigError.
export function renderVerdict<T>(report: VerdictReport<T>, opts: RenderOptions): void {
  const { item, view, summaryText, failure } = report;
  const body = summaryBody(item, view, summaryText, opts);
  const oversize = oversizeMessage(body, opts);
  if (oversize === null) {
    process.stdout.write(body);
  }
  if (failure !== null) {
    throw new FailedResultError(failure(oversize));
  }
  if (oversize !== null) {
    throw new ConfigError(oversize);
  }
}

function summaryBody<T>(
  item: T,
  view: ResourceView<T>,
  summaryText: string | (() => string),
  opts: RenderOptions,
): string {
  if (opts.format === "json" || opts.fields !== undefined || opts.full) {
    return itemBody(item, view, opts);
  }
  const summary = typeof summaryText === "function" ? summaryText() : summaryText;
  return escapeRunnerCommands(summary) + "\n";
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
