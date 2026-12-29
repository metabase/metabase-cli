import type { ArgsDef, CommandDef } from "citty";

import { ConfigError } from "@metabase/client/errors";
import {
  FEATURE_NAMES,
  featureAvailability,
  featureImplies,
  type FeatureName,
} from "@metabase/client/version/features";

import type { Guide } from "../core/guides";
import { readMarkdownLines } from "../core/markdown";
import { readSections } from "../core/skills";
import {
  isShortAlias,
  kebabFlagName,
  LONG_PREFIX,
  NEGATION_PREFIX,
  resolveCitty,
  SHORT_PREFIX,
  toAliasArray,
} from "../runtime/citty";
import { getMetabaseAugment } from "../runtime/command-augment";
import {
  buildHelpEntry,
  buildHelpIndex,
  CLI_NAME,
  convertArgs,
  featureMention,
  OUTPUT_SCHEMA_FLAG,
  schemaCommand,
  skillCommand,
  type CommandHelpArg,
  type CommandHelpEntry,
  type CommandHelpSkill,
} from "../runtime/command-help";

// The Metabase docs site serves a section's landing page as `start`: a link to `index` does not resolve there.
const INDEX_PAGE = "start.md";
/** The folder under the Metabase docs site's `docs/` that the site copies these pages into. */
export const SITE_FOLDER = "cli";
/**
 * The CLI's overview page on the Metabase docs site, from `SITE_FOLDER`, where the landing page sits.
 * Relative, so each versioned copy of the docs links to its own version.
 */
export const OVERVIEW_PAGE = "../installation-and-operation/metabase-cli.md";
const PAGE_EXTENSION = ".md";
const INDEX_TITLE = "Metabase CLI command reference";
const INDEX_SUMMARY =
  "Each mb command, with its arguments, flags, examples, and the Metabase features it needs.";
const INDEX_INTRO = `\`mb\` is the command-line client for Metabase. To install it and log in, see [Metabase CLI](${OVERVIEW_PAGE}).`;
const FEATURES_PARAGRAPH =
  "Some commands and flags need a newer Metabase or a paid plan. Their text names the feature they need, with the servers that have it: `v59+` is Metabase 59 and later, and `token dependencies` is a license that includes the `dependencies` token feature.";
// A YAML comment, so it shows to a person who opens the file and to no reader of the page.
const GENERATED_COMMENT =
  "# Generated in https://github.com/metabase/metabase-cli. Edit it there: a change made here is lost.";
// The docs site hides its edit link on a page with this key.
const GENERATED_FIELD = "generated: true";
const BODY_SCHEMA_COMMAND = schemaCommand("<command>");
const OUTPUT_SCHEMA_COMMAND = `${BODY_SCHEMA_COMMAND} ${OUTPUT_SCHEMA_FLAG}`;
const SCHEMAS_PARAGRAPH = `\`${BODY_SCHEMA_COMMAND}\` prints the JSON Schema of the body a command reads, and \`${OUTPUT_SCHEMA_COMMAND}\` the schema of what it prints.`;
const SHARED_FLAGS_INTRO =
  "Many commands take one or more of these flag sets. Each page names the sets its commands take.";
// A page says once what every one of its commands takes or needs only when there is more than
// one command to say it for.
const MIN_COMMANDS_TO_HOIST = 2;

const BLOCK_SEPARATOR = "\n\n";
const VALUE_PLACEHOLDER = "<value>";
// A delimiter row needs three dashes per column.
const TABLE_RULE_MIN = 3;
const CODE_SPAN = /(`[^`]*`)/;
// The Metabase docs site sets prose typographically: `--` outside code becomes an en dash and a
// straight quote a curly one, so `--wait` would print as `–wait` and a JSON body would not copy.
// A backslash keeps the character as written. Three dashes or more are a table's rule.
const SMART_PUNCTUATION = /["']|(?<!-)--(?!-)|\.{3}/g;
const SENTENCE_END = /[.!?]$/;
// GitHub's heading anchors, which the docs site and lychee read the same way for the plain-text
// headings this reference writes: lowercase, punctuation other than `-` and `_` dropped, each
// space a hyphen.
const ANCHOR_DROPPED = /[^a-z0-9 _-]/g;
const ANCHOR_SPACE = / /g;
const LIST_FORMAT = new Intl.ListFormat("en", { style: "long", type: "conjunction" });
// A command's details and docs sit inside its own `##` section, so only a group's may head a
// section.
const MARKDOWN_HEADING = /^#{1,6} /;
// Terminal help prints `details` as wrapped paragraphs, so bold, a link or a line-based block
// (heading, table, list, quote, fence) would print its marks; such text goes in `docs`.
const TERMINAL_MARKDOWN = /\*\*\S|\]\(|^\s*(?:#{1,6} |\||[-*+] |\d+[.)] |>|`{3,}|~{3,})/m;
const CODE_SPANS = /`[^`]*`/g;
// A major written by hand goes stale when a feature rule changes, so the only versions a command's
// text may hold are the words `featureAvailability` gives a feature's servers. A release written
// in full, such as the one OAuth login needs, is no rule's major.
const HAND_WRITTEN_MAJOR = /\b(?:v|Metabase |versions? )\d{2,}\b(?!\.\d)/;
// Longest first, so the words of one feature never leave a piece of another's behind.
const FEATURE_SERVERS: readonly string[] = FEATURE_NAMES.map(featureAvailability).toSorted(
  (left, right) => right.length - left.length,
);
// The Metabase docs site runs Liquid over a page's body: it prints nothing for `{{snippet: Name}}`,
// and an unknown or unclosed tag stops the build of the whole site. A raw tag keeps the text as
// written.
const LIQUID = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}|\{[{%]/g;
const LIQUID_RAW = "{% raw %}$&{% endraw %}";

export interface SharedFlagSet {
  name: string;
  flags: ArgsDef;
  // Prose only the index prints, under the set's table: a flag's description prints in the help
  // of every command that takes the set.
  docs?: string;
}

interface ReferenceInput {
  root: CommandDef;
  // Largest first: a set is credited to a command only when no earlier set claimed its flags.
  sharedFlagSets: readonly SharedFlagSet[];
  guides: readonly Guide[];
}

interface ReferenceCommand {
  entry: CommandHelpEntry;
  docs: string | null;
  path: readonly string[];
  aliases: readonly string[];
  sharedSets: readonly SharedFlagSet[];
  ownArgs: readonly CommandHelpArg[];
  // Without the features another of them implies.
  features: readonly FeatureName[];
}

// What every command on a page takes and needs, which the page says once.
interface PageCommon {
  sets: readonly SharedFlagSet[];
  features: readonly FeatureName[];
}

const NOTHING_COMMON: PageCommon = { sets: [], features: [] };

interface GroupPage {
  kind: "group";
  file: string;
  name: string;
  description: string | null;
  details: string | null;
  docs: string | null;
  aliases: readonly string[];
  defaultCommand: string | null;
  skills: readonly CommandHelpSkill[];
  common: PageCommon;
  commands: readonly ReferenceCommand[];
}

interface LeafPage {
  kind: "leaf";
  file: string;
  name: string;
  command: ReferenceCommand;
}

type ReferencePage = GroupPage | LeafPage;

interface CommandNode {
  key: string;
  command: CommandDef;
}

/**
 * The command reference as Markdown pages by path: an index, then one page per top-level command
 * of `root`, then one per guide.
 */
export async function renderCommandReference(
  input: ReferenceInput,
): Promise<ReadonlyMap<string, string>> {
  const pages = await collectPages(input.root, input.sharedFlagSets);
  const rootIndex = await buildHelpIndex(input.root, []);
  const rootMeta = await resolveCitty(input.root.meta);
  const files = new Map<string, string>([
    [INDEX_PAGE, renderIndex(rootIndex.skills, rootMeta?.version, pages, input)],
  ]);
  for (const page of pages) {
    files.set(page.file, renderPage(page));
  }
  for (const guide of input.guides) {
    files.set(guide.file, renderGuide(guide));
  }
  return files;
}

export function anchorFor(heading: string): string {
  return heading.toLowerCase().replace(ANCHOR_DROPPED, "").replace(ANCHOR_SPACE, "-");
}

async function collectPages(
  root: CommandDef,
  sets: readonly SharedFlagSet[],
): Promise<ReferencePage[]> {
  const pages: ReferencePage[] = [];
  for (const node of await visibleSubCommands(root)) {
    pages.push(await collectPage(node, sets));
  }
  return pages;
}

async function collectPage(
  node: CommandNode,
  sets: readonly SharedFlagSet[],
): Promise<ReferencePage> {
  const path = [node.key];
  const file = `${node.key}${PAGE_EXTENSION}`;
  if (!(await isGroup(node.command))) {
    return {
      kind: "leaf",
      file,
      name: node.key,
      command: await collectCommand(node.command, path, sets),
    };
  }
  const meta = await resolveCitty(node.command.meta);
  const index = await buildHelpIndex(node.command, path);
  const defaultCommand = await resolveCitty(node.command.default);
  const commands = await collectCommands(node.command, path, sets);
  return {
    kind: "group",
    file,
    name: node.key,
    description: index.description,
    details: index.details ?? null,
    docs: readDocs(node.command),
    aliases: toAliasArray(meta?.alias),
    defaultCommand: defaultCommand ?? null,
    skills: index.skills,
    common: pageCommon(commands, sets),
    commands,
  };
}

async function collectCommands(
  group: CommandDef,
  path: readonly string[],
  sets: readonly SharedFlagSet[],
): Promise<ReferenceCommand[]> {
  const commands: ReferenceCommand[] = [];
  for (const node of await visibleSubCommands(group)) {
    const nodePath = [...path, node.key];
    if (await isGroup(node.command)) {
      commands.push(...(await collectCommands(node.command, nodePath, sets)));
    } else {
      commands.push(await collectCommand(node.command, nodePath, sets));
    }
  }
  return commands;
}

async function collectCommand(
  command: CommandDef,
  path: readonly string[],
  sets: readonly SharedFlagSet[],
): Promise<ReferenceCommand> {
  const entry = await buildHelpEntry(command, [...path]);
  const docs = readDocs(command);
  const details = entry.details ?? null;
  if (details !== null && TERMINAL_MARKDOWN.test(details.replaceAll(CODE_SPANS, ""))) {
    throw new ConfigError(
      `${commandName(path)} has Markdown in its details, which terminal help prints as plain text; move it to its docs`,
    );
  }
  if (docs !== null && hasHeading(docs)) {
    throw new ConfigError(
      `${commandName(path)} has a heading in its docs, which only a group's may hold`,
    );
  }
  const flagTexts = entry.args.map((arg) => arg.description);
  const version = handWrittenMajor([entry.description, details, docs, ...flagTexts]);
  if (version !== null) {
    throw new ConfigError(
      `${commandName(path)} names the version "${version}" by hand; name the feature with featureMention, which writes its servers`,
    );
  }
  const meta = await resolveCitty(command.meta);
  const argsDef = await resolveCitty(command.args);
  const sharedSets = argsDef === undefined ? [] : takenSharedSets(argsDef, sets);
  const sharedKeys = new Set(sharedSets.flatMap((set) => spreadKeys(argsDef, set)));
  return {
    entry,
    docs,
    path,
    aliases: toAliasArray(meta?.alias),
    sharedSets,
    ownArgs: entry.args.filter((arg) => !sharedKeys.has(arg.name)),
    features: entry.requires === null ? [] : essentialFeatures(entry.requires.features),
  };
}

function handWrittenMajor(texts: readonly (string | null | undefined)[]): string | null {
  for (const text of texts) {
    const written = FEATURE_SERVERS.reduce(
      (left, servers) => left.replaceAll(servers, ""),
      text ?? "",
    );
    const version = HAND_WRITTEN_MAJOR.exec(written);
    if (version !== null) {
      return version[0];
    }
  }
  return null;
}

// Commands spread a shared set into their args, which keeps each flag's definition the very
// object the set holds. A command may redefine some of the set's flags, with the set's types, to
// say what they do there: it still takes the set, and documents those flags itself. One that
// redefines every flag, or gives one another type, takes nothing from the set.
function takenSharedSets(argsDef: ArgsDef, sets: readonly SharedFlagSet[]): SharedFlagSet[] {
  const claimed = new Set<string>();
  const taken: SharedFlagSet[] = [];
  for (const set of sets) {
    const keys = Object.keys(set.flags);
    const holdsSet = keys.every(
      (key) => !claimed.has(key) && argsDef[key]?.type === set.flags[key]?.type,
    );
    if (holdsSet && spreadKeys(argsDef, set).length > 0) {
      taken.push(set);
      for (const key of keys) {
        claimed.add(key);
      }
    }
  }
  return taken;
}

function spreadKeys(argsDef: ArgsDef | undefined, set: SharedFlagSet): string[] {
  return Object.keys(set.flags).filter((key) => argsDef?.[key] === set.flags[key]);
}

// A feature that another one in the list implies says nothing the other doesn't. Two that imply
// each other hold on the same servers but name different behaviours, so both stay.
function essentialFeatures(features: readonly FeatureName[]): FeatureName[] {
  return features.filter(
    (feature) =>
      !features.some((other) => featureImplies(other, feature) && !featureImplies(feature, other)),
  );
}

function pageCommon(
  commands: readonly ReferenceCommand[],
  sets: readonly SharedFlagSet[],
): PageCommon {
  if (commands.length < MIN_COMMANDS_TO_HOIST) {
    return NOTHING_COMMON;
  }
  const candidates = [...new Set(commands.flatMap((command) => command.features))];
  const features = candidates.filter((feature) =>
    commands.every((command) => command.features.some((own) => featureImplies(own, feature))),
  );
  return {
    sets: sets.filter((set) => commands.every((command) => command.sharedSets.includes(set))),
    features: essentialFeatures(features),
  };
}

async function visibleSubCommands(cmd: CommandDef): Promise<CommandNode[]> {
  const subCommands = await resolveCitty(cmd.subCommands);
  if (subCommands === undefined) {
    return [];
  }
  const nodes: CommandNode[] = [];
  for (const [key, lazy] of Object.entries(subCommands)) {
    const command = await resolveCitty(lazy);
    if (command === undefined) {
      continue;
    }
    const meta = await resolveCitty(command.meta);
    if (meta?.hidden !== true) {
      nodes.push({ key, command });
    }
  }
  return nodes;
}

async function isGroup(cmd: CommandDef): Promise<boolean> {
  const subCommands = await resolveCitty(cmd.subCommands);
  return subCommands !== undefined && Object.keys(subCommands).length > 0;
}

function renderIndex(
  skills: readonly CommandHelpSkill[],
  version: string | undefined,
  pages: readonly ReferencePage[],
  { sharedFlagSets, guides }: ReferenceInput,
): string {
  return pageText(frontMatter(INDEX_TITLE, INDEX_SUMMARY), [
    `# ${INDEX_TITLE}`,
    INDEX_INTRO,
    ...(version === undefined ? [] : [`These pages describe version ${version} of the CLI.`]),
    ...skillsBlocks(skills),
    ...guidesBlocks(guides),
    "## Commands",
    commandTable(pages),
    FEATURES_PARAGRAPH,
    SCHEMAS_PARAGRAPH,
    "## Shared flags",
    SHARED_FLAGS_INTRO,
    ...sharedFlagSets.flatMap((set) => [
      `### ${sharedSetHeading(set)}`,
      argTable(convertArgs(set.flags)),
      ...detailsBlocks(set.docs ?? null),
    ]),
  ]);
}

function guidesBlocks(guides: readonly Guide[]): string[] {
  if (guides.length === 0) {
    return [];
  }
  const rows = guides.map((guide) => [
    `[${escapeCell(guide.title)}](${guide.file})`,
    sentence(escapeCell(guide.summary)),
  ]);
  return ["## Guides", table(["Guide", "Description"], rows)];
}

function renderGuide(guide: Guide): string {
  return pageText(frontMatter(guide.title, guide.summary), [
    `# ${escapeText(guide.title)}`,
    guideBody(guide),
  ]);
}

// A `#` line inside a code block is a comment of the code.
function hasHeading(markdown: string): boolean {
  return readMarkdownLines(markdown).some(
    (line) => line.place === "prose" && MARKDOWN_HEADING.test(line.text),
  );
}

// A section between `requires` markers opens with the servers it needs, under its own heading
// when it starts with one. The sentence is a paragraph of its own, whatever the marker stood next
// to.
function guideBody(guide: Guide): string {
  const out: string[] = [];
  let needs: string | null = null;
  let collapseBlank = false;
  for (const item of readSections(guide.body, guide.file)) {
    if (item.kind !== "text") {
      needs = item.kind === "open" ? `Needs ${featureList(item.features)}.` : null;
      // A marker ends the paragraph it follows, so text on either side of it never joins.
      endParagraph(out);
      collapseBlank = true;
      continue;
    }
    const { text } = item.line;
    const isBlank = text.trim() === "";
    if (isBlank && collapseBlank) {
      continue;
    }
    collapseBlank = false;
    if (needs === null || isBlank) {
      out.push(text);
      continue;
    }
    if (MARKDOWN_HEADING.test(text)) {
      out.push(text, "", needs, "");
      collapseBlank = true;
    } else {
      out.push(needs, "", text);
    }
    needs = null;
  }
  return out.join("\n").trim();
}

function endParagraph(lines: string[]): void {
  if (lines.length > 0 && lines[lines.length - 1] !== "") {
    lines.push("");
  }
}

function renderPage(page: ReferencePage): string {
  const title = commandName([page.name]);
  if (page.kind === "leaf") {
    const description = page.command.entry.description;
    return pageText(frontMatter(title, description), [
      `# ${title}`,
      ...descriptionBlocks(description),
      ...commandBlocks(page.command, NOTHING_COMMON, []),
    ]);
  }
  return pageText(frontMatter(title, page.description), [
    `# ${title}`,
    ...descriptionBlocks(page.description),
    ...aliasBlocks([], page.aliases),
    ...defaultCommandBlocks(page.name, page.defaultCommand),
    ...pageCommonBlocks(page.common),
    ...skillsBlocks(page.skills),
    ...detailsBlocks(page.details),
    ...detailsBlocks(page.docs),
    ...page.commands.flatMap((command) => [
      `## ${commandName(command.path)}`,
      ...descriptionBlocks(command.entry.description),
      ...commandBlocks(command, page.common, page.skills),
    ]),
  ]);
}

// Terminal help shows a command's skills without its group's, so a command repeats the group's
// pointers there; the page lists them once, in its header.
function commandBlocks(
  command: ReferenceCommand,
  common: PageCommon,
  pageSkills: readonly CommandHelpSkill[],
): string[] {
  const { entry } = command;
  const listed = new Set(pageSkills.map((pointer) => pointer.skill));
  const positionals = command.ownArgs.filter((arg) => arg.type === "positional");
  const flags = command.ownArgs.filter((arg) => arg.type !== "positional");
  const takesFlags = flags.length > 0 || command.sharedSets.length > 0;
  return [
    ...aliasBlocks(command.path.slice(0, -1), command.aliases),
    ...detailsBlocks(entry.details ?? null),
    ...detailsBlocks(command.docs),
    usageBlock(command.path, positionals, takesFlags),
    ...(command.ownArgs.length === 0 ? [] : [argTable([...positionals, ...flags])]),
    ...sharedSetBlocks(command.sharedSets, common.sets),
    ...requirementBlocks(command.features, common.features),
    ...skillsBlocks(entry.skills.filter((pointer) => !listed.has(pointer.skill))),
    ...exampleBlocks(entry.examples),
  ];
}

function frontMatter(title: string, summary: string | null): string {
  // A JSON string is a YAML double-quoted scalar, so any text survives the round trip.
  const lines = ["---", GENERATED_COMMENT, GENERATED_FIELD, `title: ${JSON.stringify(title)}`];
  if (summary !== null) {
    lines.push(`summary: ${JSON.stringify(sentence(summary))}`);
  }
  lines.push("---");
  return lines.join("\n");
}

function descriptionBlocks(description: string | null): string[] {
  return description === null ? [] : [sentence(escapeText(description))];
}

function aliasBlocks(parent: readonly string[], aliases: readonly string[]): string[] {
  if (aliases.length === 0) {
    return [];
  }
  const label = aliases.length === 1 ? "Alias" : "Aliases";
  const names = aliases.map((alias) => code(commandName([...parent, alias])));
  return [`${label}: ${names.join(", ")}.`];
}

function defaultCommandBlocks(name: string, defaultCommand: string | null): string[] {
  if (defaultCommand === null) {
    return [];
  }
  const group = code(commandName([name]));
  const runs = code(commandName([name, defaultCommand]));
  return [`Without a command, ${group} runs ${runs}.`];
}

function pageCommonBlocks(common: PageCommon): string[] {
  const blocks: string[] = [];
  if (common.sets.length > 0) {
    blocks.push(`Every command on this page takes the ${setLinks(common.sets)} flags.`);
  }
  if (common.features.length > 0) {
    blocks.push(`Every command on this page needs ${featureList(common.features)}.`);
  }
  return blocks;
}

function detailsBlocks(text: string | null): string[] {
  return text === null ? [] : [escapeText(text)];
}

function readDocs(command: CommandDef): string | null {
  return getMetabaseAugment(command)?.docs ?? null;
}

function skillsBlocks(skills: readonly CommandHelpSkill[]): string[] {
  if (skills.length === 0) {
    return [];
  }
  const items = skills.map(
    (pointer) => `- ${code(skillCommand(pointer.skill))}: ${escapeText(pointer.purpose)}`,
  );
  return ["Agent skills:", items.join("\n")];
}

function usageBlock(
  path: readonly string[],
  positionals: readonly CommandHelpArg[],
  takesFlags: boolean,
): string {
  const tokens = [commandName(path), ...positionals.map(positionalToken)];
  if (takesFlags) {
    tokens.push("[flags]");
  }
  return shellBlock([tokens.join(" ")]);
}

function positionalToken(arg: CommandHelpArg): string {
  return arg.required ? `<${arg.name}>` : `[${arg.name}]`;
}

function argTable(args: readonly CommandHelpArg[]): string {
  return table(
    [argColumnHeading(args), "Description"],
    args.map((arg) => [code(argSpelling(arg)), argDescription(arg)]),
  );
}

function argColumnHeading(args: readonly CommandHelpArg[]): string {
  const positionals = args.filter((arg) => arg.type === "positional").length;
  if (positionals === args.length) {
    return "Argument";
  }
  return positionals === 0 ? "Flag" : "Argument or flag";
}

function argSpelling(arg: CommandHelpArg): string {
  return arg.type === "positional" ? positionalToken(arg) : flagSpelling(arg);
}

// The spellings citty binds that a reader needs: the one-letter alias, the kebab-case name (and
// any other long alias), the value it takes, and the negation a flag that defaults to on is
// turned off with.
function flagSpelling(arg: CommandHelpArg): string {
  const aliases = toAliasArray(arg.alias);
  const short = aliases.filter(isShortAlias).map((alias) => `${SHORT_PREFIX}${alias}`);
  const longNames = new Set([
    kebabFlagName(arg.name),
    ...aliases.filter((alias) => !isShortAlias(alias)),
  ]);
  const long = [...longNames].map((name) => `${LONG_PREFIX}${name}`);
  const spelling = [...short, ...long].join(", ");
  if (arg.type === "string" || arg.type === "enum") {
    return `${spelling} ${VALUE_PLACEHOLDER}`;
  }
  if (arg.default === true) {
    return `${spelling}, ${NEGATION_PREFIX}${kebabFlagName(arg.name)}`;
  }
  return spelling;
}

function argDescription(arg: CommandHelpArg): string {
  const parts: string[] = [];
  if (arg.required && arg.type !== "positional") {
    parts.push("Required.");
  }
  if (arg.description !== undefined) {
    parts.push(sentence(escapeCell(arg.description)));
  }
  if (arg.options !== undefined) {
    parts.push(`One of ${arg.options.map(code).join(", ")}.`);
  }
  // A flag that is off unless given has nothing to say about its default.
  if (arg.default !== undefined && arg.default !== false) {
    parts.push(`Default: ${code(String(arg.default))}.`);
  }
  return parts.join(" ");
}

function sharedSetBlocks(
  sets: readonly SharedFlagSet[],
  pageSets: readonly SharedFlagSet[],
): string[] {
  const own = sets.filter((set) => !pageSets.includes(set));
  if (own.length === 0) {
    return [];
  }
  const verb = pageSets.length === 0 ? "Takes" : "Also takes";
  return [`${verb} the ${setLinks(own)} flags.`];
}

function setLinks(sets: readonly SharedFlagSet[]): string {
  return LIST_FORMAT.format(
    sets.map((set) => `[${set.name}](${INDEX_PAGE}#${anchorFor(sharedSetHeading(set))})`),
  );
}

function sharedSetHeading(set: SharedFlagSet): string {
  return `${set.name.charAt(0).toUpperCase()}${set.name.slice(1)} flags`;
}

function requirementBlocks(
  features: readonly FeatureName[],
  pageFeatures: readonly FeatureName[],
): string[] {
  const own = features.filter((feature) => !pageFeatures.includes(feature));
  if (own.length === 0) {
    return [];
  }
  const verb = pageFeatures.length === 0 ? "Needs" : "Also needs";
  return [`${verb} ${featureList(own)}.`];
}

function featureList(features: readonly FeatureName[]): string {
  return LIST_FORMAT.format(features.map(featureMention));
}

function exampleBlocks(examples: readonly string[]): string[] {
  return examples.length === 0 ? [] : ["Examples:", shellBlock(examples)];
}

function commandTable(pages: readonly ReferencePage[]): string {
  return table(
    ["Command", "Description"],
    pages.map((page) => {
      const description = page.kind === "leaf" ? page.command.entry.description : page.description;
      const link = `[${commandName([page.name])}](${page.file})`;
      return [link, description === null ? "" : sentence(escapeCell(description))];
    }),
  );
}

// Each column is padded to its widest cell, as a formatter lays out a table by hand, so the
// Markdown reads as a table before it is rendered too.
function table(header: readonly string[], rows: readonly (readonly string[])[]): string {
  const body = [header, ...rows].map((cells) => cells.map(escapePipes));
  const widths = header.map((_, column) =>
    Math.max(TABLE_RULE_MIN, ...body.map((cells) => cellAt(cells, column).length)),
  );
  const line = (cells: readonly string[]): string =>
    `| ${widths.map((width, column) => cellAt(cells, column).padEnd(width)).join(" | ")} |`;
  const rule = `| ${widths.map((width) => "-".repeat(width)).join(" | ")} |`;
  const [head, ...rest] = body.map(line);
  return [head, rule, ...rest].join("\n");
}

function cellAt(cells: readonly string[], column: number): string {
  const cell = cells[column];
  if (cell === undefined) {
    throw new Error(`a table row has ${cells.length} cells, short of column ${column + 1}`);
  }
  return cell;
}

function shellBlock(lines: readonly string[]): string {
  return ["```sh", ...lines, "```"].join("\n");
}

function commandName(path: readonly string[]): string {
  return [CLI_NAME, ...path].join(" ");
}

function code(text: string): string {
  return `\`${text}\``;
}

function sentence(text: string): string {
  return SENTENCE_END.test(text) ? text : `${text}.`;
}

// Liquid reads the body only, so the YAML front matter keeps its text as it is.
function pageText(front: string, body: readonly string[]): string {
  const blocks = [front, ...body.map((block) => block.replaceAll(LIQUID, LIQUID_RAW))];
  return `${blocks.join(BLOCK_SEPARATOR)}\n`;
}

// Markdown reads a `<` outside code as the start of an HTML tag, which GitHub then strips, so
// `"<db-id>:<schema>"` would render as `":"`. Inside a code block, `&lt;` would print as it is.
function escapeText(text: string): string {
  return readMarkdownLines(text)
    .map((line) => (line.place === "prose" ? escapeProse(line.text) : line.text))
    .join("\n");
}

function escapeProse(line: string): string {
  // Splitting on a capturing pattern alternates the text between code spans with the spans.
  return line
    .split(CODE_SPAN)
    .map((part, index) => (isOdd(index) ? part : escapeOutsideCode(part)))
    .join("");
}

function escapeOutsideCode(text: string): string {
  return text.replaceAll("<", "&lt;").replaceAll(SMART_PUNCTUATION, "\\$&");
}

function isOdd(index: number): boolean {
  return index % 2 === 1;
}

function escapeCell(text: string): string {
  return escapeText(text).replaceAll("\n", " ");
}

// A table cell ends at a bare `|`, inside a code span too, so every pipe in a cell is escaped.
function escapePipes(cell: string): string {
  return cell.replaceAll("|", "\\|");
}
