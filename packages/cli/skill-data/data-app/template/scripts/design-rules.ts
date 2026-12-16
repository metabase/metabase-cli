// The craft floor `npm run check:design` holds an app to, read from its source alone: nothing here
// renders the app. Each rule names what it found and the one-line fix.
import ts from "typescript";

import { INTERNAL_PLAYBOOKS, NO_PLAYBOOK, PLAYBOOK_NAMES, isPlaybookName } from "./brief";
import type { PlaybookName } from "./brief";

export const FIX = {
  look: "run `npm run brief -- --playbook <name>` to write src/look.ts again from BRIEF.md's Instance line, and never edit it or src/kit/tokens.ts: the look is the instance's (`visual-design.md`, section 2)",
  manifest:
    "quote the value or use a `>-` block; a colon followed by a space inside a plain value ends it",
  "color-literal":
    "use a var(--app-*) token in CSS or `tokens` in code; the look's colors are the instance's, in src/look.ts",
  "arbitrary-value":
    "use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/",
  "raw-id": "join the entity's name in the query and show it through displayName",
  "chart-floor":
    'draw at least two Metabase charts on each page of a dashboard: `StaticQuestion` (or `InteractiveQuestion`) on a card with `visualization: "line"`, "bar", "area", "row", "combo" or another chart, never only tables, scalars and lists; or name the playbook of the kind the app is, when it isn\'t a dashboard',
  "tool-action":
    "run the tool's action from the page: `const { execute } = useAction(<action>)` and `await execute({ ... })` in the handler of the button or form that does it (`data-app-actions`), or name the playbook of the kind the app is",
  "state-button":
    "draw an action as a button in neutral ink, or the one primary decision in `var(--app-primary)`; green and red mark the record's state, never Approve and Reject",
  "pie-phone":
    'draw the pie\'s question as a `row` on a phone, where Metabase clips the pie\'s legend: `const narrow = useNarrow();` and `visualization: narrow ? "row" : "pie"`',
  "action-wiring":
    "run the action from the button or form that does it: `const { execute } = useAction(<action>)` and `await execute({ ... })` in its handler (`data-app-actions`), or delete the action",
  "chart-repeat":
    'draw each claim in the chart its shape asks for (a spread a histogram or a box plot, a share bars or a donut, a change a line), or give the repeat its reason on a line of BRIEF.md that names the chart and says "because"',
  brief:
    "run `npm run brief -- --playbook <name> --instance <the instance's look>` to start BRIEF.md and write src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md",
} as const;

type RuleName = keyof typeof FIX;

export interface Finding {
  file: string;
  line: number;
  rule: RuleName;
  message: string;
}

// In line order, keeping the order found within a line.
function byLine(findings: Finding[]): Finding[] {
  const sorted: Finding[] = [];
  for (const finding of findings) {
    const at = sorted.findIndex((other) => other.line > finding.line);
    sorted.splice(at === -1 ? sorted.length : at, 0, finding);
  }
  return sorted;
}

const MANIFEST_FILE = "data_app.yaml";

// The error the SDK's dev config throws reading data_app.yaml, as the one finding it makes: its
// parser names the line and column, and until it parses, `npm run dev` serves nothing.
export function checkManifest(error: string | null): Finding[] {
  if (error === null) {
    return [];
  }
  const [first = error] = error.split("\n");
  const placed = /: ([^:]+?) \((\d+):(\d+)\)$/.exec(first);
  if (placed === null) {
    return [{ file: MANIFEST_FILE, line: 1, rule: "manifest", message: `${first}.` }];
  }
  const [, reason, line, column] = placed;
  return [
    {
      file: MANIFEST_FILE,
      line: Number(line),
      rule: "manifest",
      message: `The manifest doesn't parse, so \`npm run dev\` serves nothing: ${reason} at column ${column}.`,
    },
  ];
}

// `FAIL <rule> <file>:<line> <what> Fix: <fix>.`, one line each, so a runner can hand every FAIL
// line back to the agent.
export function formatFinding({ file, line, rule, message }: Finding): string {
  return `FAIL ${rule} ${file}:${line} ${message} Fix: ${FIX[rule]}.`;
}

// Files whose job is to hold the look's colors.
const TOKEN_FILES: ReadonlySet<string> = new Set([
  "src/kit/palette.ts",
  "src/look.ts",
  "src/kit/tokens.ts",
]);

// A button by its tag or class (`button`, `approveButton`, `btn`), or a decision by its class.
const BUTTON_WORD = /button|btn|^(?:approve|reject|accept|decline|deny)$/i;
const BUTTON_TAG = /^(?:[bB]utton|[A-Z]\w*Button)$/;
// A state's fill or ink given to what a button paints.
const STATE_PAINT =
  /(?:^|;)\s*(?:color|background|background-color|border-color|border)\s*:[^;]*--app-(?:positive|negative)/;
const STATE_TOKEN = /\btokens\.(?:positive|negative)\w*/;
const STATE_TONES = new Set(["positive", "negative", "success", "danger", "green", "red"]);
const TONE_PROPS = new Set(["tone", "data-tone", "variant", "intent", "color"]);

// What Metabase draws as a chart. A table, a pivot, a number or an object display isn't one.
const CHART_VISUALIZATIONS = new Set([
  "line",
  "area",
  "bar",
  "combo",
  "row",
  "pie",
  "scatter",
  "waterfall",
  "funnel",
  "sankey",
  "map",
  "boxplot",
]);
// Metabase's question components, and the template's parts that draw one: a page that draws
// `Chart` draws a Metabase question, whose `visualization` the page sets.
const QUESTION_TAGS = new Set(["StaticQuestion", "InteractiveQuestion", "Chart", "ChartCard"]);
// Charts every page of a dashboard shows.
const MIN_CHARTS = 2;
// The template's plumbing: what it could render counts for no page until a page renders it.
const PART_FILES = new Set(["src/kit/ui.tsx"]);
// The import prefix tsconfig maps to src/.
const SOURCE_ALIAS = "@/";
const PAGE_DIR = /^src\/pages\/[^/]+\.tsx$/;
const APP_FILE = "src/App.tsx";

const RENDERED_PROPS = new Set([
  "title",
  "summary",
  "headline",
  "label",
  "name",
  "value",
  "meta",
  "reason",
  "note",
  "caption",
  "emptyTitle",
  "emptyNote",
  "description",
  "hint",
  "standfirst",
  "okTitle",
]);

const COLOR_LITERAL =
  /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|\b(?:rgba?|hsla?|oklch|oklab|lch|lab)\(/;
const RAW_ID_TEXT = /\b[a-z]+_\d+\b/;
const ID_NAME = /^(?:id|.+_id|.+[a-z]Id)$/;
// A Tailwind class's variant (`md`, `hover`, `data-[state=open]`, `group-hover/row`, `[&>svg]`),
// and a utility that takes an arbitrary value (`w-[340px]`, `bg-[var(--x)]/50`) or property
// (`[mask-type:luminance]`).
const CLASS_VARIANT = /^(?:[a-z@*][\w-]*(?:\[[^\]\s]+\])?(?:\/[\w-]+)?|\[[^\]\s]+\])$/;
const ARBITRARY_UTILITY =
  /^-?(?:[a-z][a-z0-9-]*-\[[^\]\s]+\]|\[[a-z][a-z-]*:[^\]\s]+\])(?:\/\S+)?$/;
// Tailwind's important mark, before a class or after it.
const IMPORTANT_MARK = /^!|!$/g;

const COMPONENTS_DIR = "src/components/";

// The template's own parts: the primitives, the data-app components a page is composed of,
// and the theme bridge. The floor holds the app composed from them, not them.
const TEMPLATE_PART = /^src\/(?:components\/(?:ui|app)\/|index\.css$)/;

export function isTemplatePart(file: string): boolean {
  return TEMPLATE_PART.test(file);
}

interface ClassParts {
  variants: string[];
  utility: string;
}

// A class split at the colons outside its brackets: `md:grid-cols-[1fr_2fr]` is the variant `md`
// on the utility `grid-cols-[1fr_2fr]`.
function classParts(token: string): ClassParts {
  const variants: string[] = [];
  let depth = 0;
  let part = "";
  for (const char of token) {
    if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth -= 1;
    }
    if (char === ":" && depth === 0) {
      variants.push(part);
      part = "";
    } else {
      part += char;
    }
  }
  return { variants, utility: part };
}

// The classes in a string that take an arbitrary value or property. Only a whole class counts, so
// an ordinary string with brackets (`"rows[0]"`, `"[draft]"`) holds none.
function arbitraryTokens(text: string): string[] {
  return text.split(/\s+/).filter((token) => {
    const { variants, utility } = classParts(token.replace(IMPORTANT_MARK, ""));
    return (
      ARBITRARY_UTILITY.test(utility) && variants.every((variant) => CLASS_VARIANT.test(variant))
    );
  });
}

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function tagNameOf(node: ts.JsxElement | ts.JsxSelfClosingElement): string {
  const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
  return tag.getText();
}

function attributesOf(node: ts.JsxElement | ts.JsxSelfClosingElement): ts.JsxAttributes {
  return ts.isJsxElement(node) ? node.openingElement.attributes : node.attributes;
}

function attribute(
  node: ts.JsxElement | ts.JsxSelfClosingElement,
  name: string,
): ts.JsxAttribute | null {
  const found = attributesOf(node).properties.find(
    (property): property is ts.JsxAttribute =>
      ts.isJsxAttribute(property) && property.name.getText() === name,
  );
  return found ?? null;
}

function classWords(node: ts.JsxElement | ts.JsxSelfClosingElement): string[] {
  const className = attribute(node, "className");
  if (className === null || className.initializer === undefined) {
    return [];
  }
  return className.initializer.getText().match(/[A-Za-z][\w-]*/g) ?? [];
}

type JsxNode = ts.JsxElement | ts.JsxSelfClosingElement;

function isJsxNode(node: ts.Node): node is JsxNode {
  return ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node);
}

const PASS_THROUGH_OPERATORS = new Set([
  ts.SyntaxKind.PlusToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
]);

// Whether an expression's value lands on the page: it reaches a JSX child, or a rendered prop,
// through nothing but parentheses, templates, a ternary's branches and `+`, `??` or `||`.
function isRendered(node: ts.Node): boolean {
  let current = node;
  for (;;) {
    const parent = current.parent;
    if (parent === undefined) {
      return false;
    }
    if (ts.isJsxExpression(parent)) {
      const holder = parent.parent;
      if (ts.isJsxAttribute(holder)) {
        return RENDERED_PROPS.has(holder.name.getText());
      }
      return ts.isJsxElement(holder) || ts.isJsxFragment(holder);
    }
    if (ts.isJsxAttribute(parent)) {
      return RENDERED_PROPS.has(parent.name.getText());
    }
    const passes =
      ts.isParenthesizedExpression(parent) ||
      ts.isTemplateSpan(parent) ||
      ts.isTemplateExpression(parent) ||
      ts.isAsExpression(parent) ||
      (ts.isConditionalExpression(parent) && parent.condition !== current) ||
      (ts.isBinaryExpression(parent) && PASS_THROUGH_OPERATORS.has(parent.operatorToken.kind));
    if (!passes) {
      return false;
    }
    current = parent;
  }
}

function accessName(node: ts.Node): string | null {
  if (ts.isPropertyAccessExpression(node)) {
    return node.name.getText();
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
    return node.argumentExpression.text;
  }
  return null;
}

function textOf(node: ts.Node): string | null {
  const literal =
    ts.isJsxText(node) ||
    ts.isStringLiteral(node) ||
    ts.isNoSubstitutionTemplateLiteral(node) ||
    ts.isTemplateHead(node) ||
    ts.isTemplateMiddle(node) ||
    ts.isTemplateTail(node);
  return literal ? node.text : null;
}

// The text a node puts on the page, or `null` when it is code: a class name, a key, an argument.
// A template's parts belong to the template.
function renderedText(node: ts.Node): string | null {
  const owner = ts.isTemplateHead(node)
    ? node.parent
    : ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
      ? node.parent.parent
      : node;
  return ts.isJsxText(node) || isRendered(owner) ? textOf(node) : null;
}

// The values a card's `visualization: …` can take; null for any other node.
function visualizationsOf(node: ts.Node): string[] | null {
  return ts.isPropertyAssignment(node) && propertyKey(node) === "visualization"
    ? literalValues(node.initializer)
    : null;
}

// A card that is a pie at every width: on a phone Metabase clips its legend to bare percentages.
function isPieOnPhones(node: ts.Node): boolean {
  const values = visualizationsOf(node);
  return values !== null && values.includes("pie") && !values.includes("row");
}

function propertyKey(property: ts.ObjectLiteralElementLike): string | null {
  return property.name === undefined ? null : property.name.getText().replace(/["']/g, "");
}

// A string literal a JSX attribute holds: `tone="positive"` or `tone={"positive"}`.
function attributeText(node: JsxNode, name: string): string | null {
  const value = attribute(node, name)?.initializer;
  if (value === undefined) {
    return null;
  }
  if (ts.isStringLiteral(value)) {
    return value.text;
  }
  const inner = ts.isJsxExpression(value) ? value.expression : undefined;
  return inner !== undefined && ts.isStringLiteral(inner) ? inner.text : null;
}

// A button painted by a state: a state tone prop, or a state token in its style.
function isStateButton(node: JsxNode): boolean {
  const tag = tagNameOf(node);
  const isButton = BUTTON_TAG.test(tag) || classWords(node).some((word) => BUTTON_WORD.test(word));
  if (!isButton) {
    return false;
  }
  const toned = [...TONE_PROPS].some((prop) => STATE_TONES.has(attributeText(node, prop) ?? ""));
  const style = attribute(node, "style")?.initializer;
  return toned || (style !== undefined && STATE_TOKEN.test(style.getText()));
}

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const isTokenFile = TOKEN_FILES.has(file);
  // An app's own part may need exact geometry the scales don't hold.
  const isOwnPart = file.startsWith(COMPONENTS_DIR);
  const source = parse(file, text);
  const add = (node: ts.Node, rule: RuleName, message: string) =>
    findings.push({ file, line: lineOf(source, node), rule, message });

  function visitText(node: ts.Node) {
    const raw = textOf(node);
    if (raw === null) {
      return;
    }
    if (!isTokenFile && COLOR_LITERAL.test(raw)) {
      add(node, "color-literal", `A color literal outside the look: "${raw.trim()}".`);
    }
    if (!isOwnPart && !ts.isJsxText(node)) {
      for (const token of arbitraryTokens(raw)) {
        add(node, "arbitrary-value", `A Tailwind arbitrary value: "${token}".`);
      }
    }
    const rendered = renderedText(node);
    if (rendered === null) {
      return;
    }
    const rawId = RAW_ID_TEXT.exec(rendered);
    if (rawId) {
      add(node, "raw-id", `Shows a raw id: "${rawId[0]}".`);
    }
  }

  function visit(node: ts.Node) {
    if (isJsxNode(node) && isStateButton(node)) {
      add(node, "state-button", `A <${tagNameOf(node)}> painted in a state's color.`);
    }
    if (isPieOnPhones(node)) {
      add(node, "pie-phone", "A pie at every width: on a phone its legend loses the names.");
    }
    const name = accessName(node);
    if (name !== null && ID_NAME.test(name) && isRendered(node)) {
      add(node, "raw-id", `Shows a raw id: ${node.getText()}.`);
    }
    visitText(node);
    ts.forEachChild(node, visit);
  }

  visit(source);

  return byLine(findings);
}

// What one source file draws that the chart floor and an internal tool's action count.
interface PageFacts {
  charts: number;
  questions: number;
  form: boolean;
  // `useAction` calls: the actions the app runs.
  actions: number;
  // Every component drawn as a JSX tag, so the System's components can be found on a page.
  tags: string[];
}

interface SourceFacts extends PageFacts {
  imports: string[];
}

const NO_FACTS: PageFacts = { charts: 0, questions: 0, form: false, actions: 0, tags: [] };

function addFacts(first: PageFacts, second: PageFacts): PageFacts {
  return {
    charts: first.charts + second.charts,
    questions: first.questions + second.questions,
    form: first.form || second.form,
    actions: first.actions + second.actions,
    tags: [...first.tags, ...second.tags],
  };
}

// The string literals an expression can take: `"line"`, or each branch of `wide ? "bar" : "row"`.
function literalValues(node: ts.Node): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [node.text];
  }
  const values: string[] = [];
  ts.forEachChild(node, (child) => {
    values.push(...literalValues(child));
  });
  return values;
}

// The app module an import or a re-export names (`./Trend`, `@/queries`); null for a package, a
// type-only import, or another statement.
function appModuleOf(node: ts.Node): string | null {
  const named =
    (ts.isImportDeclaration(node) && node.importClause?.isTypeOnly !== true) ||
    (ts.isExportDeclaration(node) && !node.isTypeOnly);
  if (!named || node.moduleSpecifier === undefined || !ts.isStringLiteral(node.moduleSpecifier)) {
    return null;
  }
  const specifier = node.moduleSpecifier.text;
  return specifier.startsWith(".") || specifier.startsWith(SOURCE_ALIAS) ? specifier : null;
}

// Every `visualization` a card or a chart component is given, the questions drawn, the forms and
// actions, and every component drawn.
function sourceFacts(file: string, text: string): SourceFacts {
  const source = parse(file, text);
  const facts: PageFacts = { ...NO_FACTS, tags: [] };
  const imports: string[] = [];
  const visit = (node: ts.Node) => {
    const specifier = appModuleOf(node);
    if (specifier !== null) {
      imports.push(specifier);
    }
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "useAction"
    ) {
      facts.actions += 1;
    }
    const visualizations =
      ts.isJsxAttribute(node) && node.name.getText() === "visualization" && node.initializer
        ? literalValues(node.initializer)
        : visualizationsOf(node);
    if (visualizations !== null) {
      facts.charts += visualizations.filter((value) => CHART_VISUALIZATIONS.has(value)).length;
    }
    if (isJsxNode(node)) {
      const tag = tagNameOf(node);
      if (QUESTION_TAGS.has(tag.split(".")[0])) {
        facts.questions += 1;
      }
      facts.form ||= tag === "form";
      facts.tags.push(tag);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { ...facts, imports };
}

// `./Orders` from `src/pages/Desk.tsx`, or `@/components/Orders` from anywhere, as the source
// file it names.
function resolveImport(from: string, specifier: string, files: Set<string>): string | null {
  const aliased = specifier.startsWith(SOURCE_ALIAS);
  const parts = aliased ? ["src"] : from.split("/").slice(0, -1);
  const path = aliased ? specifier.slice(SOURCE_ALIAS.length) : specifier;
  for (const segment of path.split("/")) {
    if (segment === "..") {
      parts.pop();
    } else if (segment !== ".") {
      parts.push(segment);
    }
  }
  const base = parts.join("/");
  const candidates = [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`];
  return candidates.find((candidate) => files.has(candidate)) ?? null;
}

// What a page draws: its own file and every app file it imports, the template's parts and plumbing
// left out.
function pageFacts(entry: string, facts: Map<string, SourceFacts>): PageFacts {
  const files = new Set(facts.keys());
  const seen = new Set<string>();
  const queue = [entry];
  let total = NO_FACTS;
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const own = facts.get(file);
    if (seen.has(file) || own === undefined || PART_FILES.has(file) || isTemplatePart(file)) {
      continue;
    }
    seen.add(file);
    total = addFacts(total, own);
    for (const specifier of own.imports) {
      const target = resolveImport(file, specifier, files);
      if (target !== null) {
        queue.push(target);
      }
    }
  }
  return total;
}

// The pages a reader opens: each file in src/pages/, else src/App.tsx, else the whole app.
function pageEntries(files: string[]): string[] {
  const pages = files.filter((file) => PAGE_DIR.test(file));
  if (pages.length > 0) {
    return pages;
  }
  return files.includes(APP_FILE) ? [APP_FILE] : [];
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function isInternal(playbook: PlaybookName | null): boolean {
  return playbook !== null && INTERNAL_PLAYBOOKS.includes(playbook);
}

// What an internal tool is missing: people act in it, so it runs an action, and a form-led tool
// saves its entry from a `<form>`.
function toolGaps(playbook: PlaybookName, app: PageFacts): string[] {
  const gaps: [boolean, string][] = [
    [playbook === "form-tool" && !app.form, "no `<form>` the entry is saved from"],
    [isInternal(playbook) && app.actions === 0, "no `useAction` run from a button or a form"],
  ];
  return gaps.flatMap(([missing, gap]) => (missing ? [gap] : []));
}

// The floor read across the app's files: a dashboard's every page draws two Metabase charts or
// more, and an internal tool runs an action. The playbook is the one BRIEF.md's `Playbook:` line
// names; any other kind, or none, owes no charts.
export function checkApp(sources: Map<string, string>, playbook: PlaybookName | null): Finding[] {
  if (playbook === null) {
    return [];
  }
  const facts = new Map(
    [...sources].map(([file, text]): [string, SourceFacts] => [file, sourceFacts(file, text)]),
  );
  const app = [...facts]
    .filter(([file]) => !PART_FILES.has(file))
    .reduce((total, [, own]) => addFacts(total, own), NO_FACTS);
  const entries = pageEntries([...facts.keys()]);
  const pages: [string, PageFacts][] =
    entries.length > 0
      ? entries.map((entry) => [entry, pageFacts(entry, facts)])
      : [[APP_FILE, app]];
  const findings: Finding[] = [];
  for (const [entry, page] of playbook === "monitor" ? pages : []) {
    const charts = page.questions > 0 ? page.charts : 0;
    if (charts < MIN_CHARTS) {
      findings.push({
        file: entry,
        line: 1,
        rule: "chart-floor",
        message: `This page draws ${plural(charts, "Metabase chart")}, under ${MIN_CHARTS}.`,
      });
    }
  }
  const gaps = toolGaps(playbook, app);
  if (gaps.length > 0) {
    findings.push({
      file: "BRIEF.md",
      line: 1,
      rule: "tool-action",
      message: `A ${playbook} people act in, with ${gaps.join(" and ")}.`,
    });
  }
  return findings;
}

// The words a line of BRIEF.md may call each of Metabase's chart types by.
const CHART_WORDS: Record<string, readonly string[]> = {
  bar: ["bar", "bars", "histogram", "column", "columns"],
  row: ["row", "rows", "bar", "bars", "ranked", "ranking"],
  line: ["line", "lines", "trend"],
  area: ["area"],
  combo: ["combo"],
  pie: ["pie", "donut"],
  scatter: ["scatter"],
  boxplot: ["box", "boxplot", "boxes"],
  waterfall: ["waterfall"],
  funnel: ["funnel"],
  sankey: ["sankey"],
  map: ["map"],
};

interface DrawnChart {
  file: string;
  line: number;
  type: string;
}

// Each chart a card draws, by the type it takes at full width: the last branch of
// `narrow ? "row" : "pie"`.
function drawnCharts(file: string, text: string): DrawnChart[] {
  const source = parse(file, text);
  const charts: DrawnChart[] = [];
  const visit = (node: ts.Node) => {
    const values =
      ts.isJsxAttribute(node) && node.name.getText() === "visualization" && node.initializer
        ? literalValues(node.initializer)
        : visualizationsOf(node);
    const type = values?.[values.length - 1];
    if (type !== undefined && CHART_VISUALIZATIONS.has(type)) {
      charts.push({ file, line: lineOf(source, node), type });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return charts;
}

function briefWords(line: string): string[] {
  return line.toLowerCase().match(/\p{L}+/gu) ?? [];
}

// A long read draws each claim in the chart its shape asks for: a chart type drawn a second time
// needs a line of BRIEF.md that names it and gives the reason, with "because".
export function checkChartRepeat(
  brief: string | null,
  sources: Map<string, string>,
  playbook: PlaybookName | null,
): Finding[] {
  if (playbook !== "long-read") {
    return [];
  }
  const reasons = (brief ?? "")
    .split("\n")
    .filter((line) => /\bbecause\b/i.test(line))
    .map(briefWords);
  const own = [...sources].filter(([name]) => !isTemplatePart(name));
  const seen = new Map<string, DrawnChart>();
  const findings: Finding[] = [];
  for (const chart of own.flatMap(([name, text]) => drawnCharts(name, text))) {
    const first = seen.get(chart.type);
    if (first === undefined) {
      seen.set(chart.type, chart);
      continue;
    }
    const words = CHART_WORDS[chart.type] ?? [chart.type];
    if (!reasons.some((reason) => reason.some((word) => words.includes(word)))) {
      findings.push({
        file: chart.file,
        line: chart.line,
        rule: "chart-repeat",
        message: `A second ${chart.type} chart (the first at ${first.file}:${first.line}), and no line of BRIEF.md says why.`,
      });
    }
  }
  return byLine(findings);
}

// Comments blanked out, keeping every line where it was.
function stripCssComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

// Each innermost rule's selector, the line it starts on, and its declarations.
interface CssRule {
  selector: string;
  line: number;
  body: string;
}

function cssRules(text: string): CssRule[] {
  return [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => {
    const selector = match[1] ?? "";
    const leading = selector.length - selector.trimStart().length;
    return {
      selector: selector.trim(),
      line: lineAt(text, match.index + leading),
      body: match[2] ?? "",
    };
  });
}

// A rule that paints a button in a state's color: the selector names a button or a decision.
function paintsStateButton({ selector, body }: CssRule): boolean {
  const words = selector.match(/[A-Za-z][\w-]*/g) ?? [];
  return words.some((word) => BUTTON_WORD.test(word)) && STATE_PAINT.test(body.replace(/\n/g, ""));
}

export function checkCss(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const stripped = stripCssComments(text);
  stripped.split("\n").forEach((line, index) => {
    if (COLOR_LITERAL.test(line)) {
      findings.push({
        file,
        line: index + 1,
        rule: "color-literal",
        message: "A color literal outside the look.",
      });
    }
  });
  for (const rule of cssRules(stripped).filter(paintsStateButton)) {
    findings.push({
      file,
      line: rule.line,
      rule: "state-button",
      message: `\`${rule.selector}\` paints a button in a state's color.`,
    });
  }
  return byLine(findings);
}

// `<the user's request, in one line>`, never a component such as `<LeadPanel>`.
const PLACEHOLDER = /<(?=[a-z0-9])[^<>=\n]*\s[^<>=\n]*>/;
// The picks block's lines, each starting its own line. The eval reads `Playbook: <name>`.
const BRIEF_LABELS = ["Request", "Playbook", "Job", "Idea", "Look", "Tell the user"] as const;
type BriefLabel = (typeof BRIEF_LABELS)[number];

// The playbook BRIEF.md names, when its line names a known one.
export function briefPlaybook(text: string | null): PlaybookName | null {
  const line = text?.split("\n").find((candidate) => candidate.startsWith("Playbook:"));
  const name = line?.slice("Playbook:".length).trim() ?? "";
  return isPlaybookName(name) ? name : null;
}

// What BRIEF.md's Look line must name: the look src/look.ts holds and its accent.
interface LookNames {
  name: string;
  accent: string;
}

// BRIEF.md: written by `npm run brief`, every line there and filled, a known playbook alone on its
// line, and the look src/look.ts holds, by name and accent.
export function checkBrief(text: string | null, { name: lookName, accent }: LookNames): Finding[] {
  const file = "BRIEF.md";
  const findings: Finding[] = [];
  if (text === null) {
    return [{ file, line: 1, rule: "brief", message: "BRIEF.md is missing." }];
  }
  const lines = text.split("\n");
  const brief = (line: number, message: string) =>
    findings.push({ file, line, rule: "brief", message });
  lines.forEach((line, index) => {
    const placeholder = PLACEHOLDER.exec(line);
    if (placeholder) {
      brief(index + 1, `An unfilled placeholder: ${placeholder[0]}.`);
    }
  });
  const labelLine = (label: BriefLabel) =>
    lines.findIndex((line) => line.startsWith(`${label}:`)) + 1;
  const valueOf = (label: BriefLabel) => {
    const line = lines[labelLine(label) - 1] ?? "";
    return line.slice(label.length + 1).trim();
  };
  for (const label of BRIEF_LABELS) {
    if (labelLine(label) === 0) {
      brief(1, `No "${label}:" line.`);
    }
  }
  const playbookAt = labelLine("Playbook");
  const named = valueOf("Playbook");
  if (playbookAt > 0 && named !== NO_PLAYBOOK && !isPlaybookName(named)) {
    brief(
      playbookAt,
      `The Playbook line isn't exactly one of ${PLAYBOOK_NAMES.join(", ")}, ${NO_PLAYBOOK}.`,
    );
  }
  const lookAt = labelLine("Look");
  if (lookAt > 0 && !valueOf("Look").includes(lookName)) {
    brief(lookAt, `The Look line doesn't name "${lookName}", the look in src/look.ts.`);
  }
  if (lookAt > 0 && !valueOf("Look").toUpperCase().includes(accent.toUpperCase())) {
    brief(lookAt, `The Look line doesn't give the accent ${accent}, the one in src/look.ts.`);
  }
  return byLine(findings);
}

const ACTION_DEFINITION = /export const (\w+) = defineAction\(/g;
const ACTION_HOOK = /const\s+(?:\{([^}]*)\}|(\w+))\s*=\s*useAction\(\s*(\w+)/g;
const EXECUTE_BINDING = /\bexecute\b(?:\s*:\s*(\w+))?/;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export const ACTIONS_FILE = "src/metabase.actions.ts";

function lineAt(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

// A call of a `useAction` hook's `execute`, by the name the source gives it, or null when the
// source never takes it.
function executeCall(
  destructured: string | undefined,
  variable: string | undefined,
): RegExp | null {
  if (variable !== undefined) {
    return new RegExp(`\\b${escapeRegExp(variable)}\\.execute\\(`);
  }
  if (destructured === undefined) {
    return null;
  }
  const binding = EXECUTE_BINDING.exec(destructured);
  if (binding === null) {
    return null;
  }
  return new RegExp(`\\b${escapeRegExp(binding[1] ?? "execute")}\\(`);
}

// An action the app defines must run from the page: one no `useAction` reaches, or whose `execute`
// is never called, is a button that does nothing or a form that saves nothing.
export function checkActions(actions: string | null, sources: Map<string, string>): Finding[] {
  if (actions === null) {
    return [];
  }
  const findings: Finding[] = [];
  const used = new Set<string>();
  for (const [file, text] of sources) {
    for (const hook of text.matchAll(ACTION_HOOK)) {
      const [, destructured, variable, action] = hook;
      if (action === undefined) {
        continue;
      }
      used.add(action);
      const call = executeCall(destructured, variable);
      if (call === null || !call.test(text.slice(hook.index + hook[0].length))) {
        findings.push({
          file,
          line: lineAt(text, hook.index),
          rule: "action-wiring",
          message: `\`${action}\` is taken with useAction but never run.`,
        });
      }
    }
  }
  for (const definition of actions.matchAll(ACTION_DEFINITION)) {
    const name = definition[1];
    if (name !== undefined && !used.has(name)) {
      findings.push({
        file: ACTIONS_FILE,
        line: lineAt(actions, definition.index),
        rule: "action-wiring",
        message: `\`${name}\` is defined but no page runs it.`,
      });
    }
  }
  return findings;
}
