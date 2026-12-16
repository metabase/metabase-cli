import ts from "typescript";

import { isPlaybookName } from "./brief";
import type { PlaybookName } from "./brief";

const FIX = {
  "raw-id":
    "join the entity's name in the query and show that, an empty one as \"Unknown\"; only a number people read, such as an order's, may show, with `#` right before it: `Order #{row.order_id}`",
  "chart-floor":
    'draw at least two Metabase charts on each page of a dashboard: `StaticQuestion` (or `InteractiveQuestion`) on a card with `visualization: "line"`, "bar", "area", "row", "combo" or another chart, never only tables, scalars and lists; or name the playbook of the kind the app is, when it isn\'t a dashboard',
} as const;

type RuleName = keyof typeof FIX;

export interface Finding {
  file: string;
  line: number;
  rule: RuleName;
  message: string;
}

export function formatFinding({ file, line, rule, message }: Finding): string {
  return `FAIL ${rule} ${file}:${line} ${message} Fix: ${FIX[rule]}.`;
}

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
  "name",
  "sentence",
  "figure",
  "aside",
]);
// A field a template part draws: a legend item's or a DataTable row's `name`, a column's `cell`.
const RENDERED_FIELDS = new Set(["name", "cell"]);

const ID_NAME = /^(?:id|.+_id)$/i;
// Case-sensitive: with `i`, it would match `paid` and `valid`.
const CAMEL_CASE_ID_NAME = /^.+[a-z]Id$/;
function tagNameOf(node: ts.JsxElement | ts.JsxSelfClosingElement): string {
  const tag = ts.isJsxElement(node) ? node.openingElement.tagName : node.tagName;
  return tag.getText();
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

function isRendered(node: ts.Node): boolean {
  let current = node;
  for (;;) {
    const parent = current.parent;
    if (parent === undefined) {
      return false;
    }
    if (ts.isJsxAttribute(parent)) {
      return RENDERED_PROPS.has(parent.name.getText());
    }
    if (ts.isJsxElement(parent) || ts.isJsxFragment(parent)) {
      return ts.isJsxExpression(current);
    }
    if (ts.isPropertyAssignment(parent)) {
      return RENDERED_FIELDS.has(parent.name.getText());
    }
    const isBranchOfConditional =
      ts.isConditionalExpression(parent) && parent.condition !== current;
    const isPassThroughOperation =
      ts.isBinaryExpression(parent) && PASS_THROUGH_OPERATORS.has(parent.operatorToken.kind);
    const isGuardedOperand =
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      parent.right === current;
    const isReturnedValue = ts.isArrowFunction(parent) && parent.body === current;
    const passes =
      ts.isJsxExpression(parent) ||
      ts.isParenthesizedExpression(parent) ||
      ts.isTemplateSpan(parent) ||
      ts.isTemplateExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent) ||
      isBranchOfConditional ||
      isPassThroughOperation ||
      isGuardedOperand ||
      isReturnedValue;
    if (!passes) {
      return false;
    }
    current = parent;
  }
}

function textBefore(node: ts.Node): string | null {
  const parent = node.parent;
  if (ts.isTemplateSpan(parent)) {
    const spans = parent.parent.templateSpans;
    const index = spans.indexOf(parent);
    return index === 0 ? parent.parent.head.text : (spans[index - 1]?.literal.text ?? null);
  }
  const holder = parent.parent;
  if (!ts.isJsxExpression(parent) || (!ts.isJsxElement(holder) && !ts.isJsxFragment(holder))) {
    return null;
  }
  const before = holder.children[holder.children.indexOf(parent) - 1];
  return before !== undefined && ts.isJsxText(before) ? before.text : null;
}

// "Order #{row.order_id}": a number people read, such as an order's, which the text marks with `#`.
function isReferenceNumber(node: ts.Node): boolean {
  return textBefore(node)?.endsWith("#") === true;
}

function isIdName(name: string): boolean {
  return ID_NAME.test(name) || CAMEL_CASE_ID_NAME.test(name);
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

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);

  function visit(node: ts.Node) {
    const name = accessName(node);
    if (name !== null && isIdName(name) && isRendered(node) && !isReferenceNumber(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      // An access a formatter broke over lines is quoted on one, so its FAIL line stays one line.
      const message = `Shows a raw id: ${node.getText().replace(/\s+/g, "")}.`;
      findings.push({ file, line, rule: "raw-id", message });
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return findings;
}

interface PageFacts {
  charts: number;
  questions: number;
}

interface SourceFacts extends PageFacts {
  imports: string[];
}

const NO_FACTS: PageFacts = { charts: 0, questions: 0 };

function addFacts(first: PageFacts, second: PageFacts): PageFacts {
  return {
    charts: first.charts + second.charts,
    questions: first.questions + second.questions,
  };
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

function literalValues(node: ts.Node): string[] {
  if (ts.isStringLiteralLike(node)) {
    return [node.text];
  }
  const values: string[] = [];
  ts.forEachChild(node, (child) => {
    values.push(...literalValues(child));
  });
  return values;
}

// Every `visualization` a card or a chart component is given, and the questions drawn.
function sourceFacts(file: string, text: string): SourceFacts {
  const source = parse(file, text);
  const facts: PageFacts = { ...NO_FACTS };
  const imports: string[] = [];
  const visit = (node: ts.Node) => {
    const specifier = appModuleOf(node);
    if (specifier !== null) {
      imports.push(specifier);
    }
    const visualizations =
      ts.isJsxAttribute(node) && node.name.getText() === "visualization" && node.initializer
        ? literalValues(node.initializer)
        : visualizationsOf(node);
    if (visualizations !== null) {
      facts.charts += visualizations.filter((value) => CHART_VISUALIZATIONS.has(value)).length;
    }
    if (isJsxNode(node) && QUESTION_TAGS.has(tagNameOf(node).split(".")[0])) {
      facts.questions += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { ...facts, imports };
}

// `./Orders` from `src/pages/Sales.tsx`, or `@/components/Orders` from anywhere, as the source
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

// The floor read across the app's files: a dashboard's every page draws two Metabase charts or
// more. The playbook is the one BRIEF.md's `Playbook:` line names; any other kind, or none, owes no
// charts.
export function checkApp(sources: Map<string, string>, playbook: PlaybookName | null): Finding[] {
  if (playbook !== "monitor") {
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
  for (const [entry, page] of pages) {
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
  return findings;
}

const PLAYBOOK_LABEL = "Playbook:";

export function briefPlaybook(text: string | null): PlaybookName | null {
  const line = text?.split("\n").find((candidate) => candidate.startsWith(PLAYBOOK_LABEL));
  const name = line?.slice(PLAYBOOK_LABEL.length).trim() ?? "";
  return isPlaybookName(name) ? name : null;
}
