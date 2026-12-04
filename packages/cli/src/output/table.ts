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
    return column.format(value);
  }
  return printable(formatScalar(value));
}

// A cell whose value failed its schema parse. Absence renders blank (see formatScalar), so drift
// between a domain schema and the server needs a rendering that cannot be read as "no value".
export const MALFORMED_CELL = "<malformed>";

// The auth summary tables render one fixed row per profile, where a blank cell reads as a broken
// renderer rather than as missing data, so they place this glyph instead.
export const EMPTY_CELL = "—";

const C0_END = 0x1f;
const DEL = 0x7f;
const C1_END = 0x9f;
const BIDI_EMBEDDING_START = 0x202a;
const BIDI_EMBEDDING_END = 0x202e;
const BIDI_ISOLATE_START = 0x2066;
const BIDI_ISOLATE_END = 0x2069;

function isControl(code: number): boolean {
  return (
    code <= C0_END ||
    (code >= DEL && code <= C1_END) ||
    (code >= BIDI_EMBEDDING_START && code <= BIDI_EMBEDDING_END) ||
    (code >= BIDI_ISOLATE_START && code <= BIDI_ISOLATE_END)
  );
}

const LINE_START_COMMAND = /^([^\S\r\n\u2028\u2029]*)::/gm;

// GitHub Actions runs a `##[command]` found anywhere in a log line, and a `::command` that only
// whitespace precedes. The escapes are JSON's own, so a JSON line still parses to the text it held.
export function escapeRunnerCommands(text: string): string {
  return text.replaceAll("##[", "##\\u005b").replace(LINE_START_COMMAND, "$1\\u003a:");
}

// A terminal acts on a control character (newline, ESC, a C1 code, a bidi override), so a string
// that holds one could forge, hide or reorder lines; each control character prints as a `\uXXXX`
// escape. A bare scalar keeps its own characters, so a multi-line value still composes in a shell.
export function printable(text: string): string {
  return escapeRunnerCommands(escapeEach(text, isControl));
}

// JSON.stringify escapes only the C0 characters; the other controls take JSON's own escape here, so
// the JSON still parses to the text it held.
export function escapeJsonForTerminal(json: string): string {
  return escapeRunnerCommands(escapeEach(json, (code) => code > C0_END && isControl(code)));
}

function escapeEach(text: string, escapes: (code: number) => boolean): string {
  let out = "";
  for (const character of text) {
    const code = character.charCodeAt(0);
    out += escapes(code) ? `\\u${code.toString(16).padStart(4, "0")}` : character;
  }
  return out;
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
