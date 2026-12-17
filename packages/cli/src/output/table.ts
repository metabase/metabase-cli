import Table from "cli-table3";

import type { ColumnDef } from "./view";

// cli-table3 colorizes headers (red) and borders (grey) by default; empty arrays disable that so
// output stays plain ASCII — composable in pipes, free of ANSI for agents, deterministic in tests.
const PLAIN_TABLE_STYLE = { head: [], border: [] };

export function renderTable<T>(
  rows: ReadonlyArray<T>,
  columns: ReadonlyArray<ColumnDef<T>>,
): string {
  const head = columns.map((column) => column.label ?? column.key);
  const widths = columns.map((column) => column.width ?? null);
  const hasWidth = widths.some((width) => width !== null);
  const table = new Table(
    hasWidth
      ? { head, colWidths: widths, style: PLAIN_TABLE_STYLE }
      : { head, style: PLAIN_TABLE_STYLE },
  );
  for (const row of rows) {
    table.push(columns.map((column) => formatCell(row, column)));
  }
  return table.toString();
}

export function renderRows(
  head: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
): string {
  const table = new Table({ head: [...head], style: PLAIN_TABLE_STYLE });
  for (const row of rows) {
    table.push([...row]);
  }
  return table.toString();
}

export function formatCell<T>(row: T, column: ColumnDef<T>): string {
  const value = column.value === undefined ? row[column.key] : column.value(row);
  if (column.format !== undefined) {
    return printable(column.format(value));
  }
  return printable(formatScalar(value));
}

// A cell whose value failed its schema parse. Absence renders blank (see formatScalar), so drift
// between a domain schema and the server needs a rendering that cannot be read as "no value".
export const MALFORMED_CELL = "<malformed>";

// The auth summary tables render one fixed row per profile, where a blank cell reads as a broken
// renderer rather than as missing data, so they place this glyph instead.
export const EMPTY_CELL = "—";

const C0 = "\\u0000-\\u001f";
const DEL_C1_AND_BIDI = "\\u007f-\\u009f\\u202a-\\u202e\\u2066-\\u2069";
const CONTROL = new RegExp(`[${C0}${DEL_C1_AND_BIDI}]`, "g");
const CONTROL_BEYOND_C0 = new RegExp(`[${DEL_C1_AND_BIDI}]`, "g");

const LINE_START_COMMAND = /^((?:[^\S\r\n\u2028\u2029]|\u0085)*)::/gm;

const LINE_TEXT = /[^\n\t]+/g;

// GitHub Actions runs a `##[command]` found anywhere in a log line, and a `::command` that only
// whitespace precedes, as .NET trims it, which counts NEXT LINE (U+0085) as whitespace too. The escapes are JSON's own, so a JSON line still parses to the text it held.
function escapeRunnerCommands(text: string): string {
  return text.replaceAll("##[", "##\\u005b").replace(LINE_START_COMMAND, "$1\\u003a:");
}

// A terminal acts on a control character (newline, ESC, a C1 code, a bidi override), so a string
// that holds one could forge, hide or reorder lines; each control character prints as a `\uXXXX`
// escape. A bare scalar keeps its own characters, so a multi-line value still composes in a shell.
export function printable(text: string): string {
  return escapeRunnerCommands(text.replace(CONTROL, unicodeEscape));
}

// A message, a summary or a rendered table keeps the newlines and tabs that lay it out, and every
// other control character prints as `printable` prints it.
export function printableLines(text: string): string {
  return text.replace(LINE_TEXT, printable);
}

// JSON.stringify escapes only the C0 characters; the other controls take JSON's own escape here, so
// the JSON still parses to the text it held.
export function escapeJsonForTerminal(json: string): string {
  return escapeRunnerCommands(json.replace(CONTROL_BEYOND_C0, unicodeEscape));
}

function unicodeEscape(character: string): string {
  return `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`;
}

export function formatScalar(value: unknown): string {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return JSON.stringify(value);
}
