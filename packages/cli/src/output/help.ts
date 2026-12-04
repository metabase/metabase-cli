import { renderUsage } from "citty";
import type { ArgsDef, CommandDef } from "citty";

import { flagSpellings, readArgv, resolveCitty } from "../runtime/citty";
import { getMetabaseAugment, type SkillPointer } from "../runtime/command-augment";
import {
  buildHelpEntry,
  buildHelpIndex,
  CLI_NAME,
  findSubCommand,
  OUTPUT_SCHEMA_FLAG,
  schemaCommand,
  skillCommand,
} from "../runtime/command-help";
import { jsonLine } from "./render";
import { wrapText, wrapWidth } from "./wrap";

export const ANSI_ESC = String.fromCharCode(27);
const ANSI_PATTERN = new RegExp(`${ANSI_ESC}\\[[0-9;]*m`, "g");

// Citty appends "<description> (<command name> [vX])" as the first line; the parenthetical
// duplicates the breadcrumb the user already typed to reach this --help.
const BREADCRUMB_SUFFIX = / \([^()]*\)\s*$/;
const TRAILING_WHITESPACE = /[ \t]+$/;

// Descriptions are Markdown for the command reference, which bolds a UI path
// (`**Admin** > **Settings**`); a terminal would print the marks. Bold text never starts or ends
// with a `/`, so a glob's `**/` stays.
const MARKDOWN_BOLD = /\*\*([^\s*/](?:[^*\n]*[^\s*/])?)\*\*/;
// The same pages link commands to each other's sections (`[mb db get](#mb-db-get)`), and a group
// heads the sections of its details with `##`; a terminal keeps the link's text and the heading's.
const MARKDOWN_LINK = /\[([^\]\n]+)\]\([^)\s]+\)/;
const MARKDOWN_CODE_SPAN = /`[^`]*`/;
// Markdown reads no mark inside a code span, so a span is found with the marks: of the three, the
// one that starts first is read whole.
const MARKDOWN_INLINE = new RegExp(
  [MARKDOWN_LINK, MARKDOWN_BOLD, MARKDOWN_CODE_SPAN].map((pattern) => pattern.source).join("|"),
  "g",
);
const MARKDOWN_HEADING = /^#{1,6} (.+)$/;
const MARKDOWN_BLOCK_SEPARATOR = "\n\n";
// A table row, a list item, a quote or a code fence.
const MARKDOWN_LINE_BLOCK = /^\s*(?:\||[-*+] |\d+[.)] |>|`{3,}|~{3,})/m;

// Citty renders multi-character flag aliases with a single leading dash (`-max-bytes`), a
// form node's parser does not accept. Collapse a `-foo-bar, --fooBar` pair to the single
// working `--foo-bar` form, re-padding so the right-aligned column keeps its width.
const ALIAS_PAIR = /-([a-z0-9]+(?:-[a-z0-9]+)+), --[A-Za-z0-9]+/g;

const USAGE_PREFIX = "USAGE ";
const OPTIONS_HEADER = "OPTIONS";
const LINE_PREFIX = "  ";
const SECTION_TEXT_PREFIX = `${LINE_PREFIX}${LINE_PREFIX}`;
const COLUMN_GAP = "  ";
const COMMAND_PLACEHOLDER = "<command> [options]";

const HELP_FLAG_SPEC = "-h, --help";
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

  const transformed = transformBody(lines, {
    cittyName,
    breadcrumb: breadcrumb ?? cittyName,
    hasSubCommands,
  });
  const body = plainText(transformed.join("\n").trimEnd());

  const sections = [body];
  if (examples.length > 0) {
    sections.push(renderExamples(examples));
  }
  if (details !== null) {
    sections.push(renderDetails(details, wrapWidth()));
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
  const headerIndex = lines.indexOf(OPTIONS_HEADER);
  if (headerIndex < 0) {
    return lines;
  }
  let firstRowIndex = headerIndex + 1;
  while (firstRowIndex < lines.length && lines[firstRowIndex] === "") {
    firstRowIndex += 1;
  }
  const sample = lines[firstRowIndex];
  if (sample === undefined) {
    return lines;
  }
  const layout = optionLayout(sample);
  if (layout === null) {
    return lines;
  }
  let endIndex = firstRowIndex;
  while (endIndex < lines.length && lines[endIndex] !== "") {
    endIndex += 1;
  }
  const helpRow =
    HELP_FLAG_SPEC.padStart(layout.flagEnd).padEnd(layout.descStart) + HELP_FLAG_DESCRIPTION;
  return [...lines.slice(0, endIndex), helpRow, ...lines.slice(endIndex)];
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

function plainText(markdown: string): string {
  return markdown.replaceAll(MARKDOWN_INLINE, plainInline);
}

// The text of a link or of bold text can hold marks of its own.
function plainInline(
  found: string,
  linkText: string | undefined,
  boldText: string | undefined,
): string {
  const marked = linkText ?? boldText;
  return marked === undefined ? found : plainText(marked);
}

// Laid out as a man page lays out a section: a heading at the indent of the commands list, the
// text under it one step further. Text before the first heading sits at the heading's indent.
function renderDetails(details: string, width: number): string {
  const blocks: string[] = [];
  let textPrefix = LINE_PREFIX;
  for (const block of plainText(details).split(MARKDOWN_BLOCK_SEPARATOR)) {
    const title = headingTitle(block);
    if (title === null) {
      blocks.push(renderDetailsBlock(block, textPrefix, width));
    } else {
      blocks.push(`${LINE_PREFIX}${title}`);
      textPrefix = SECTION_TEXT_PREFIX;
    }
  }
  return [DETAILS_HEADER, ...blocks].join(MARKDOWN_BLOCK_SEPARATOR);
}

function headingTitle(block: string): string | null {
  const match = MARKDOWN_HEADING.exec(block);
  return match?.[1] ?? null;
}

// Wrapping would join the lines of a block that is made of them, such as a table's rows.
function renderDetailsBlock(block: string, prefix: string, width: number): string {
  const lines = MARKDOWN_LINE_BLOCK.test(block)
    ? block.split("\n")
    : wrapText(block, width - prefix.length);
  return lines.map((line) => `${prefix}${line}`).join("\n");
}

function renderExamples(examples: readonly string[]): string {
  return ["EXAMPLES", "", ...examples.map((example) => `${LINE_PREFIX}${example}`)].join("\n");
}

interface CommandPath {
  segments: string[];
  unknownToken: string | null;
  command: CommandDef;
  // Where the reached command's own tokens begin: what citty hands it as `rawArgs`.
  argsStart: number;
}

// Citty's renderUsage only knows a command's immediate parent, so the leaf USAGE line drops
// the ancestry above it. Citty's own path walk (resolveSubCommand/findSubCommandIndex) is not
// exported, so we re-walk the tree from the root against rawArgs to recover the full breadcrumb
// (and to detect an unknown subcommand before citty's own colored handler fires).
async function walkCommandPath(root: CommandDef, rawArgs: readonly string[]): Promise<CommandPath> {
  const rootMeta = await resolveCitty(root.meta);
  const segments: string[] = rootMeta?.name === undefined ? [] : [rootMeta.name];
  let current: CommandDef = root;
  let index = 0;
  while (index < rawArgs.length) {
    const subCommands = await resolveCitty(current.subCommands);
    if (subCommands === undefined) {
      break;
    }
    const argsDef = (await resolveCitty(current.args)) ?? {};
    index = skipFlags(rawArgs, index, argsDef);
    const token = rawArgs[index];
    if (token === undefined) {
      break;
    }
    const match = await findSubCommand(subCommands, token);
    if (match === null) {
      return { segments, unknownToken: token, command: current, argsStart: index };
    }
    segments.push(match.name);
    current = match.command;
    index += 1;
  }
  return { segments, unknownToken: null, command: current, argsStart: index };
}

interface LeafArgv {
  argsDef: ArgsDef;
  argsStart: number;
}

// The command a run of `rawArgs` lands on and where its own tokens begin, or `null` when it lands
// on a group, which parses no arguments of its own.
export async function resolveLeafArgv(
  root: CommandDef,
  rawArgs: readonly string[],
): Promise<LeafArgv | null> {
  const path = await walkCommandPath(root, rawArgs);
  if (path.unknownToken !== null || (await resolveCitty(path.command.subCommands)) !== undefined) {
    return null;
  }
  const argsDef = (await resolveCitty(path.command.args)) ?? {};
  return { argsDef, argsStart: path.argsStart };
}

export async function resolveBreadcrumb(
  root: CommandDef,
  rawArgs: readonly string[],
): Promise<string> {
  const { segments } = await walkCommandPath(root, rawArgs);
  return segments.length > 0 ? segments.join(" ") : CLI_NAME;
}

export async function findUnknownCommand(
  root: CommandDef,
  rawArgs: readonly string[],
): Promise<string | null> {
  return (await walkCommandPath(root, rawArgs)).unknownToken;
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
