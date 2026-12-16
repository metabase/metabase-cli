import ts from "typescript";

import { isPlaybookName } from "./brief";
import type { PlaybookName } from "./brief";

const FIX = {
  "raw-id":
    "join the entity's name in the query and show that, an empty one as \"Unknown\"; only a number people read, such as an order's, may show, with `#` right before it: `Order #{row.order_id}`",
  "chart-floor":
    'draw at least two Metabase charts on each page of a dashboard: `Chart` or `StaticQuestion` (or `InteractiveQuestion`) on a card with `visualization: "line"`, "bar", "area", "row", "combo" or another chart, never only tables, scalars and lists',
  "chart-repeat":
    'draw each claim in the chart its shape asks for (a spread a histogram or a box plot, a share bars or a donut, a change a line), or give the repeat its reason on a line of BRIEF.md that names the chart and says "because"',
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

const QUESTION_TAGS: ReadonlySet<string> = new Set([
  "StaticQuestion",
  "InteractiveQuestion",
  "Chart",
]);
const CARD_PROPS: ReadonlySet<string> = new Set(["card", "spec"]);
// The SDK's table and single-number visualizations.
const NOT_A_CHART: ReadonlySet<string> = new Set([
  "table",
  "pivot",
  "object",
  "list",
  "scalar",
  "smartscalar",
  "gauge",
  "progress",
]);
const MIN_CHARTS = 2;
const MAPPED_AT_LEAST = 2;
const LIST_METHODS: ReadonlySet<string> = new Set(["map", "flatMap"]);
// tsconfig maps it to src/.
const SOURCE_ALIAS = "@/";
const PAGE_FILE = /^src\/pages\/(?:[^/]+\.tsx|[^/]+\/index\.tsx)$/;
const APP_FILE = "src/App.tsx";
const DEFAULT_EXPORT = "default";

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

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const source = parse(file, text);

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

function resolveImport(from: string, specifier: string, files: Set<string>): string | null {
  const aliased = specifier.startsWith(SOURCE_ALIAS);
  if (!aliased && !specifier.startsWith(".")) {
    return null;
  }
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

function isDefaultFunction(node: ts.FunctionDeclaration): boolean {
  return (node.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
}

function isListCall(node: ts.Node): boolean {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    LIST_METHODS.has(node.expression.name.text)
  );
}

// The one declaration of a name in its file; null when there are none or several.
function declarationOf(name: ts.Identifier): ts.Node | null {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === name.text && node.initializer) {
      found.push(node.initializer);
    } else if (ts.isFunctionDeclaration(node) && node.name?.text === name.text) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(name.getSourceFile());
  return found.length === 1 ? (found[0] ?? null) : null;
}

function propertyKey(property: ts.ObjectLiteralElementLike): string | null {
  return property.name === undefined ? null : property.name.getText().replace(/["']/g, "");
}

function visualizationsUnder(node: ts.Node): string[] {
  const values: string[] = [];
  const visit = (child: ts.Node) => {
    if (ts.isPropertyAssignment(child) && propertyKey(child) === "visualization") {
      values.push(...literalValues(child.initializer));
    } else {
      ts.forEachChild(child, visit);
    }
  };
  visit(node);
  return values;
}

// A card that spells out only tables and numbers; a card it can't read counts as a chart.
function isNeverAChart(element: JsxNode): boolean {
  const attributes = ts.isJsxElement(element)
    ? element.openingElement.attributes
    : element.attributes;
  const cards = attributes.properties.flatMap((attribute) => {
    const expression =
      ts.isJsxAttribute(attribute) &&
      CARD_PROPS.has(attribute.name.getText()) &&
      attribute.initializer !== undefined &&
      ts.isJsxExpression(attribute.initializer)
        ? attribute.initializer.expression
        : undefined;
    if (expression === undefined) {
      return [];
    }
    const card = ts.isIdentifier(expression) ? declarationOf(expression) : expression;
    return [card === null ? [] : visualizationsUnder(card)];
  });
  return (
    cards.length > 0 &&
    cards.every((values) => values.length > 0 && values.every((value) => NOT_A_CHART.has(value)))
  );
}

// Counts each question element, the larger branch of a condition, an element drawn per item of a
// list as two, and an element of the app's own component as what that component draws.
function chartCounter(sources: Map<string, ts.SourceFile>) {
  const files = new Set(sources.keys());
  const active = new Set<ts.Node>();

  // What `name` is at the top of `file`: its declaration, or what an import or re-export names.
  function find(file: string, name: string, seen: Set<string> = new Set()): ts.Node | null {
    const source = sources.get(file);
    const key = `${file}#${name}`;
    if (source === undefined || seen.has(key)) {
      return null;
    }
    seen.add(key);
    const follow = (node: ts.ImportDeclaration | ts.ExportDeclaration, imported: string) => {
      const specifier = node.moduleSpecifier;
      const target =
        specifier !== undefined && ts.isStringLiteral(specifier)
          ? resolveImport(file, specifier.text, files)
          : null;
      return target === null ? null : find(target, imported, seen);
    };
    for (const statement of source.statements) {
      let found: ts.Node | null = null;
      if (ts.isFunctionDeclaration(statement)) {
        const isNamed = statement.name?.text === name;
        found =
          isNamed || (name === DEFAULT_EXPORT && isDefaultFunction(statement)) ? statement : null;
      } else if (ts.isVariableStatement(statement)) {
        const declaration = statement.declarationList.declarations.find(
          (d) => d.name.getText() === name,
        );
        found = declaration?.initializer ?? null;
      } else if (ts.isExportAssignment(statement) && name === DEFAULT_EXPORT) {
        const expression = statement.expression;
        found = ts.isIdentifier(expression) ? find(file, expression.text, seen) : expression;
      } else if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        const bindings = clause?.namedBindings;
        const element =
          bindings !== undefined && ts.isNamedImports(bindings)
            ? bindings.elements.find((e) => e.name.text === name)
            : undefined;
        if (clause?.name?.text === name) {
          found = follow(statement, DEFAULT_EXPORT);
        } else if (element !== undefined) {
          found = follow(statement, (element.propertyName ?? element.name).text);
        }
      } else if (ts.isExportDeclaration(statement)) {
        const clause = statement.exportClause;
        const element =
          clause !== undefined && ts.isNamedExports(clause)
            ? clause.elements.find((e) => e.name.text === name)
            : undefined;
        if (clause === undefined) {
          found = follow(statement, name);
        } else if (element?.propertyName !== undefined && statement.moduleSpecifier === undefined) {
          found = find(file, element.propertyName.text, seen);
        } else if (element !== undefined) {
          found = follow(statement, (element.propertyName ?? element.name).text);
        }
      }
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  function count(node: ts.Node): number {
    if (active.has(node)) {
      return 0;
    }
    active.add(node);
    try {
      if (ts.isConditionalExpression(node)) {
        return count(node.condition) + Math.max(count(node.whenTrue), count(node.whenFalse));
      }
      let children = 0;
      ts.forEachChild(node, (child) => {
        children += count(child);
      });
      const own = isJsxNode(node) ? drawnBy(node) : 0;
      return own + children * (isListCall(node) ? MAPPED_AT_LEAST : 1);
    } finally {
      active.delete(node);
    }
  }

  function drawnBy(node: JsxNode): number {
    const tag = tagNameOf(node);
    if (QUESTION_TAGS.has(tag)) {
      return isNeverAChart(node) ? 0 : 1;
    }
    const declared = find(node.getSourceFile().fileName, tag);
    return declared === null ? 0 : count(declared);
  }

  return { find, count };
}

export function checkApp(sources: Map<string, string>, playbook: PlaybookName | null): Finding[] {
  if (playbook !== "monitor") {
    return [];
  }
  const parsed = new Map(
    [...sources].map(([file, text]): [string, ts.SourceFile] => [file, parse(file, text)]),
  );
  const { find, count } = chartCounter(parsed);
  const pages = [...parsed.keys()].filter(
    (file) => PAGE_FILE.test(file) && find(file, DEFAULT_EXPORT) !== null,
  );
  return (pages.length > 0 ? pages : [APP_FILE]).flatMap((file): Finding[] => {
    const page = find(file, DEFAULT_EXPORT) ?? parsed.get(file);
    const charts = page === undefined ? 0 : count(page);
    if (charts >= MIN_CHARTS) {
      return [];
    }
    const drawn = `${charts} Metabase chart${charts === 1 ? "" : "s"}`;
    const message = `This page draws ${drawn}, under ${MIN_CHARTS}.`;
    return [{ file, line: 1, rule: "chart-floor", message }];
  });
}

// The words a BRIEF.md line uses for each chart type.
const CHART_WORDS: Readonly<Record<string, readonly string[]>> = {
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

const CHART_TYPES: ReadonlySet<string> = new Set(Object.keys(CHART_WORDS));

interface DrawnChart {
  file: string;
  line: number;
  type: string;
}

// Each chart a card spells out, by the type it takes at full width: the last branch of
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
    if (type !== undefined && CHART_TYPES.has(type)) {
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

const PLAYBOOK_LABEL = "Playbook:";

export function briefPlaybook(text: string | null): PlaybookName | null {
  const line = text?.split("\n").find((candidate) => candidate.startsWith(PLAYBOOK_LABEL));
  const name = line?.slice(PLAYBOOK_LABEL.length).trim() ?? "";
  return isPlaybookName(name) ? name : null;
}
