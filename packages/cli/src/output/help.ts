import { renderUsage } from "citty";
import type { ArgsDef, CommandDef } from "citty";

import { flagSpellings, readArgv, resolveCitty } from "../runtime/citty";
import {
  getMetabaseAugment,
  type MetabaseAugment,
  type SkillPointer,
} from "../runtime/command-augment";
import {
  buildHelpEntry,
  buildHelpIndex,
  CLI_NAME,
  findSubCommand,
  OUTPUT_SCHEMA_FLAG,
  schemaCommand,
  skillCommand,
} from "../runtime/command-help";
import { TASK_GROUPS, type TaskGroupKey } from "../runtime/task-groups";
import { jsonLine } from "./render";
import { terminalWrapWidth, wrapText } from "./wrap";

export const ANSI_ESC = String.fromCharCode(27);
const ANSI_PATTERN = new RegExp(`${ANSI_ESC}\\[[0-9;]*m`, "g");

// Citty appends "<description> (<command name> [vX])" as the first line; the parenthetical
// duplicates the breadcrumb the user already typed to reach this --help.
const BREADCRUMB_SUFFIX = / \([^()]*\)\s*$/;
const TRAILING_WHITESPACE = /[ \t]+$/;

const PARAGRAPH_SEPARATOR = "\n\n";

// Citty renders multi-character flag aliases with a single leading dash (`-max-bytes`), a
// form node's parser does not accept. Collapse a `-foo-bar, --fooBar` pair to the single
// working `--foo-bar` form, re-padding so the right-aligned column keeps its width.
const ALIAS_PAIR = /-([a-z0-9]+(?:-[a-z0-9]+)+), --[A-Za-z0-9]+/g;

const USAGE_PREFIX = "USAGE ";
const OPTIONS_HEADER = "OPTIONS";
const COMMANDS_HEADER = "COMMANDS";
const ROW_NAME_END = /[,\s]/;
const LINE_PREFIX = "  ";
const COLUMN_GAP = "  ";
const COMMAND_PLACEHOLDER = "<command> [options]";

const HELP_FLAG_SPEC = "-h, --help";
export const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);
const HELP_FLAG_DESCRIPTION = "Show help for this command";

const GETTING_STARTED_HINT = `First time? Run \`${CLI_NAME} auth login\` to connect to a Metabase instance.`;

const DETAILS_HEADER = "DETAILS";
const SKILLS_HEADER = "AGENT SKILLS";
const SKILLS_LIST_ITEM = `${CLI_NAME} skills list — every bundled skill`;

interface UsageRewrite {
  cittyName: string;
  breadcrumb: string;
  hasSubCommands: boolean;
}

export async function showUsage<T extends ArgsDef = ArgsDef>(
  cmd: CommandDef<T>,
  parent?: CommandDef<T>,
  breadcrumb?: string,
): Promise<void> {
  const raw = (await renderUsage(cmd, parent)).replace(ANSI_PATTERN, "");
  const lines = raw.split("\n").map((line) => line.replace(TRAILING_WHITESPACE, ""));

  const cmdMeta = await resolveCitty(cmd.meta);
  const parentMeta = parent === undefined ? undefined : await resolveCitty(parent.meta);
  const cmdName = cmdMeta?.name ?? "";
  const cittyName = parentMeta?.name ? `${parentMeta.name} ${cmdName}` : cmdName;
  const hasSubCommands = Boolean(cmd.subCommands);
  const isRoot = parent === undefined && hasSubCommands;

  const augment = getMetabaseAugment(cmd);
  const details = augment?.details ?? null;
  const examples = augment?.examples ?? [];
  const skills = augment?.skills ?? [];
  const subCommandGroups = augment?.subCommandGroups ?? null;

  const rewritten = transformBody(lines, {
    cittyName,
    breadcrumb: breadcrumb ?? cittyName,
    hasSubCommands,
  });
  const transformed = groupCommandRows(rewritten, subCommandGroups);
  const body = withDetails(transformed, details).join("\n").trimEnd();

  const sections = [body];
  if (examples.length > 0) {
    sections.push(renderExamples(examples));
  }
  if (skills.length > 0) {
    sections.push(renderSkillsSection(skills, isRoot));
  }
  if (isRoot) {
    sections.push(GETTING_STARTED_HINT);
  }
  const schemas: DeclaredSchemas = {
    body: augment !== null && augment.input !== null,
    output: augment !== null && augment.outputSchema !== null,
  };
  sections.push(machineHelpHint(breadcrumb ?? cittyName, { hasSubCommands, schemas }));
  await writeUsage(sections.join("\n\n") + "\n");
}

export async function showUsageJson<T extends ArgsDef = ArgsDef>(
  cmd: CommandDef<T>,
  breadcrumb: string,
): Promise<void> {
  const path = breadcrumbPath(breadcrumb);
  const subCommands = await resolveCitty(cmd.subCommands);
  const hasSubCommands = subCommands !== undefined && Object.keys(subCommands).length > 0;
  const payload = hasSubCommands
    ? await buildHelpIndex(cmd, path)
    : await buildHelpEntry(cmd, path);
  await writeUsage(jsonLine(payload));
}

// Citty exits the process right after the showUsage hook returns, which discards any stdout
// still buffered inside Node — a fire-and-forget write truncates payloads over the pipe
// buffer size. Resolving on the write callback guarantees the data reached the OS first.
function writeUsage(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    process.stdout.write(text, (error) => (error ? reject(error) : resolve()));
  });
}

function breadcrumbPath(breadcrumb: string): string[] {
  const segments = breadcrumb.split(" ").filter((segment) => segment.length > 0);
  return segments[0] === CLI_NAME ? segments.slice(1) : segments;
}

const MACHINE_HELP_INDEX_LABEL = "Machine-readable command index:";
const MACHINE_HELP_LEAF_LABEL = "Machine-readable help (flags):";

interface DeclaredSchemas {
  body: boolean;
  output: boolean;
}

interface MachineHelpTarget {
  hasSubCommands: boolean;
  schemas: DeclaredSchemas;
}

function machineHelpHint(breadcrumb: string, target: MachineHelpTarget): string {
  if (target.hasSubCommands) {
    return `${MACHINE_HELP_INDEX_LABEL} ${breadcrumb} --help --json`;
  }
  const helpLine = `${MACHINE_HELP_LEAF_LABEL} ${breadcrumb} --help --json`;
  const schemaLine = schemaHint(breadcrumbPath(breadcrumb).join(" "), target.schemas);
  return schemaLine === null ? helpLine : `${helpLine}\n${schemaLine}`;
}

function schemaHint(command: string, schemas: DeclaredSchemas): string | null {
  const schema = schemaCommand(command);
  if (schemas.body && schemas.output) {
    return `Body and output schemas: ${schema} [${OUTPUT_SCHEMA_FLAG}]`;
  }
  if (schemas.body) {
    return `Body schema: ${schema}`;
  }
  if (schemas.output) {
    return `Output schema: ${schema} ${OUTPUT_SCHEMA_FLAG}`;
  }
  return null;
}

function transformBody(lines: string[], rewrite: UsageRewrite): string[] {
  const mapped = lines.map((line, index) => {
    if (index === 0) {
      return line.replace(BREADCRUMB_SUFFIX, "");
    }
    if (line.startsWith(USAGE_PREFIX)) {
      return rewriteUsageLine(line, rewrite);
    }
    return fixAliasRow(line);
  });
  return injectHelpOption(mapped);
}

function rewriteUsageLine(line: string, rewrite: UsageRewrite): string {
  if (rewrite.hasSubCommands) {
    return `${USAGE_PREFIX}${rewrite.breadcrumb} ${COMMAND_PLACEHOLDER}`;
  }
  const content = line.slice(USAGE_PREFIX.length);
  if (!content.startsWith(rewrite.cittyName)) {
    return line;
  }
  const rest = content.slice(rewrite.cittyName.length);
  return `${USAGE_PREFIX}${rewrite.breadcrumb}${rest}`;
}

function fixAliasRow(line: string): string {
  return line.replace(ALIAS_PAIR, (match: string, kebab: string) =>
    `--${kebab}`.padStart(match.length),
  );
}

function injectHelpOption(lines: string[]): string[] {
  const block = rowBlock(lines, OPTIONS_HEADER);
  if (block === null) {
    return lines;
  }
  const sample = lines[block.start];
  if (sample === undefined) {
    return lines;
  }
  const layout = optionLayout(sample);
  if (layout === null) {
    return lines;
  }
  const helpRow =
    HELP_FLAG_SPEC.padStart(layout.flagEnd).padEnd(layout.descStart) + HELP_FLAG_DESCRIPTION;
  return [...lines.slice(0, block.end), helpRow, ...lines.slice(block.end)];
}

interface RowBlock {
  start: number;
  end: number;
}

// The rows under `header`: from the first line after its blank lines up to the next blank line.
function rowBlock(lines: readonly string[], header: string): RowBlock | null {
  const headerIndex = lines.indexOf(header);
  if (headerIndex < 0) {
    return null;
  }
  let start = headerIndex + 1;
  while (start < lines.length && lines[start] === "") {
    start += 1;
  }
  let end = start;
  while (end < lines.length && lines[end] !== "") {
    end += 1;
  }
  return { start, end };
}

type SubCommandGroups = MetabaseAugment["subCommandGroups"];

// A row the map does not name stays on the page, after the last group and under no heading.
function groupCommandRows(lines: string[], groups: SubCommandGroups): string[] {
  if (groups === null) {
    return lines;
  }
  const block = rowBlock(lines, COMMANDS_HEADER);
  if (block === null) {
    return lines;
  }
  const rows = commandRows(lines.slice(block.start, block.end));
  const rowByCommand = new Map(rows.map((row) => [row.command, row.lines]));
  const sections: string[][] = [];
  for (const group of TASK_GROUPS) {
    const groupRows = commandsIn(groups, group.key).flatMap((command) => {
      const rowLines = rowByCommand.get(command);
      return rowLines === undefined ? [] : rowLines;
    });
    if (groupRows.length > 0) {
      sections.push([`${LINE_PREFIX}${group.title}`, ...groupRows]);
    }
  }
  const ungrouped = rows
    .filter((row) => !Object.hasOwn(groups, row.command))
    .flatMap((row) => row.lines);
  if (ungrouped.length > 0) {
    sections.push(ungrouped);
  }
  const regrouped: string[] = [];
  for (const section of sections) {
    if (regrouped.length > 0) {
      regrouped.push("");
    }
    regrouped.push(...section);
  }
  return [...lines.slice(0, block.start), ...regrouped, ...lines.slice(block.end)];
}

function commandsIn(groups: NonNullable<SubCommandGroups>, key: TaskGroupKey): string[] {
  return Object.entries(groups).flatMap(([command, group]) => (group === key ? [command] : []));
}

interface CommandRow {
  command: string;
  lines: string[];
}

// Citty right-aligns the names, so every row's name cell ends at the same column. A line whose
// first two-space gap, or whose end, falls on another column is read as the next line of the
// description above it; a description line that falls on that column is read as a row.
function commandRows(lines: readonly string[]): CommandRow[] {
  const [first] = lines;
  if (first === undefined) {
    return [];
  }
  const rowNameEnd = nameCellEnd(first);
  const rows: CommandRow[] = [];
  for (const line of lines) {
    const previous = rows.at(-1);
    if (previous !== undefined && nameCellEnd(line) !== rowNameEnd) {
      previous.lines.push(line);
    } else {
      rows.push({ command: rowCommand(line), lines: [line] });
    }
  }
  return rows;
}

function nameCellEnd(line: string): number {
  const namesStart = line.search(/\S/);
  const gap = line.indexOf(COLUMN_GAP, namesStart);
  return gap < 0 ? line.length : gap;
}

// A command row reads `<name>[, <alias>…]  <description>`, its names right-aligned in their column.
function rowCommand(row: string): string {
  const names = row.trimStart();
  const end = names.search(ROW_NAME_END);
  return end < 0 ? names : names.slice(0, end);
}

interface OptionLayout {
  flagEnd: number;
  descStart: number;
}

function optionLayout(row: string): OptionLayout | null {
  const firstNonSpace = row.search(/\S/);
  if (firstNonSpace < 0) {
    return null;
  }
  const flagEnd = row.indexOf(COLUMN_GAP, firstNonSpace);
  if (flagEnd < 0) {
    return null;
  }
  const gapRemainder = row.slice(flagEnd).search(/\S/);
  if (gapRemainder < 0) {
    return null;
  }
  return { flagEnd, descStart: flagEnd + gapRemainder };
}

function renderSkillsSection(skills: readonly SkillPointer[], includeListPointer: boolean): string {
  const items = skills.map((p) => `${LINE_PREFIX}${skillCommand(p.skill)} — ${p.purpose}`);
  if (includeListPointer) {
    items.push(`${LINE_PREFIX}${SKILLS_LIST_ITEM}`);
  }
  return [SKILLS_HEADER, "", ...items].join("\n");
}

// Details follow the description, ahead of the usage, so the first screen of help holds them.
function withDetails(lines: string[], details: string | null): string[] {
  const [summary, ...usage] = lines;
  if (details === null || summary === undefined) {
    return lines;
  }
  return [summary, "", renderDetails(details, terminalWrapWidth()), ...usage];
}

function renderDetails(details: string, width: number | null): string {
  const paragraphs = details.split(PARAGRAPH_SEPARATOR).map((paragraph) => {
    const lines = width === null ? [paragraph] : wrapText(paragraph, width - LINE_PREFIX.length);
    return lines.map((line) => `${LINE_PREFIX}${line}`).join("\n");
  });
  return [DETAILS_HEADER, ...paragraphs].join(PARAGRAPH_SEPARATOR);
}

function renderExamples(examples: readonly string[]): string {
  return ["EXAMPLES", "", ...examples.map((example) => `${LINE_PREFIX}${example}`)].join("\n");
}

interface CommandPath {
  segments: string[];
  unknownToken: string | null;
  unknownIndex: number | null;
  command: CommandDef;
  parent: CommandDef | undefined;
  // Where the reached command's own tokens begin: what citty hands it as `rawArgs`.
  argsStart: number;
}

// Citty's renderUsage only knows a command's immediate parent, so the leaf USAGE line drops
// the ancestry above it. Citty's own path walk (resolveSubCommand/findSubCommandIndex) is not
// exported, so we re-walk the tree from the root against rawArgs to recover the full breadcrumb
// (and to detect an unknown subcommand before citty's own colored handler fires). `sharedFlags` are
// flags every command on the path accepts, skipped with their values wherever they sit.
export async function walkCommandPath(
  root: CommandDef,
  rawArgs: readonly string[],
  sharedFlags: ArgsDef,
): Promise<CommandPath> {
  const rootMeta = await resolveCitty(root.meta);
  const segments: string[] = rootMeta?.name === undefined ? [] : [rootMeta.name];
  let current: CommandDef = root;
  let parent: CommandDef | undefined;
  let index = 0;
  while (index < rawArgs.length) {
    const subCommands = await resolveCitty(current.subCommands);
    if (subCommands === undefined) {
      break;
    }
    const argsDef = (await resolveCitty(current.args)) ?? {};
    const tokenIndex = skipFlags(rawArgs, index, { ...sharedFlags, ...argsDef });
    const token = rawArgs[tokenIndex];
    if (token === undefined) {
      break;
    }
    const match = await findSubCommand(subCommands, token);
    if (match === null) {
      return {
        segments,
        unknownToken: token,
        unknownIndex: tokenIndex,
        command: current,
        parent,
        argsStart: index,
      };
    }
    segments.push(match.name);
    parent = current;
    current = match.command;
    index = tokenIndex + 1;
  }
  return {
    segments,
    unknownToken: null,
    unknownIndex: null,
    command: current,
    parent,
    argsStart: index,
  };
}

interface LeafArgv {
  argsDef: ArgsDef;
  argsStart: number;
}

// The command a run of `rawArgs` runs and where its own tokens begin, or `null` when it lands on
// a group with no default command, which runs nothing.
export async function resolveLeafArgv(
  root: CommandDef,
  rawArgs: readonly string[],
): Promise<LeafArgv | null> {
  const path = await walkCommandPath(root, rawArgs, {});
  if (path.unknownToken !== null) {
    return null;
  }
  const command = await commandToRun(path.command);
  if (command === null) {
    return null;
  }
  const argsDef = (await resolveCitty(command.args)) ?? {};
  return { argsDef, argsStart: path.argsStart };
}

// citty hands a group's tokens, as they are, to the group's default command.
async function commandToRun(command: CommandDef): Promise<CommandDef | null> {
  const subCommands = await resolveCitty(command.subCommands);
  if (subCommands === undefined) {
    return command;
  }
  const defaultName = await resolveCitty(command.default);
  if (defaultName === undefined) {
    return null;
  }
  const match = await findSubCommand(subCommands, defaultName);
  return match === null ? null : match.command;
}

export async function resolveBreadcrumb(
  root: CommandDef,
  rawArgs: readonly string[],
): Promise<string> {
  return breadcrumbOf((await walkCommandPath(root, rawArgs, {})).segments);
}

export function breadcrumbOf(segments: readonly string[]): string {
  return segments.length > 0 ? segments.join(" ") : CLI_NAME;
}

export async function findUnknownCommand(
  root: CommandDef,
  rawArgs: readonly string[],
): Promise<string | null> {
  return (await walkCommandPath(root, rawArgs, {})).unknownToken;
}

function skipFlags(rawArgs: readonly string[], start: number, argsDef: ArgsDef): number {
  for (const item of readArgv(rawArgs, flagSpellings(argsDef), start)) {
    if (item.kind === "positional") {
      return item.index;
    }
    if (item.kind === "separator") {
      return rawArgs.length;
    }
  }
  return rawArgs.length;
}
