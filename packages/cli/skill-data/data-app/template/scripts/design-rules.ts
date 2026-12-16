import ts from "typescript";

import { isPlaybookName } from "./brief";
import type { PlaybookName } from "./brief";

const FIX = {
  "raw-id":
    "join the entity's name in the query and show that, an empty one as \"Unknown\"; only a number people read, such as an order's, may show, with `#` right before it: `Order #{row.order_id}`",
  "chart-floor":
    'draw at least two Metabase charts on each page of a dashboard: `Chart` or `StaticQuestion` (or `InteractiveQuestion`) on a card with `visualization: "line"`, "bar", "area", "row", "combo" or another chart, never only tables, scalars and lists',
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

// Metabase's question components and the template's `Chart`: each element of one draws a question.
const QUESTION_TAGS: ReadonlySet<string> = new Set([
  "StaticQuestion",
  "InteractiveQuestion",
  "Chart",
]);
// The props that hand a question element its card: `StaticQuestion`'s `card`, `Chart`'s `spec`.
const CARD_PROPS: ReadonlySet<string> = new Set(["card", "spec"]);
// The SDK's card visualizations that are no chart: its table group and its single-number group.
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
// Charts every page of a dashboard shows.
const MIN_CHARTS = 2;
// An element drawn once per item of a list (`items.map((item) => <Chart … />)`) draws this many at
// the least.
const MAPPED_AT_LEAST = 2;
const LIST_METHODS: ReadonlySet<string> = new Set(["map", "flatMap"]);
// The import prefix tsconfig maps to src/.
const SOURCE_ALIAS = "@/";
// A page: `src/pages/<Name>.tsx`, or `src/pages/<Name>/index.tsx`, that default-exports its
// component.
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

// `./Orders` from `src/pages/Sales.tsx`, or `@/components/Orders` from anywhere, as the source
// file it names; null for a package.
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

// A name a module declares: what it draws is its declaration's.
interface DeclaredBinding {
  kind: "declared";
  node: ts.Node;
}

// A name a module imports from another app file, under the name that file exports it as.
interface ImportedBinding {
  kind: "imported";
  file: string;
  name: string;
}

type Binding = DeclaredBinding | ImportedBinding;

// A module's own declarations and imports by local name, and its exports by exported name.
interface ModuleScope {
  file: string;
  locals: Map<string, Binding>;
  exports: Map<string, Binding>;
  reexports: string[];
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === kind);
}

function declared(node: ts.Node): DeclaredBinding {
  return { kind: "declared", node };
}

function moduleScope(file: string, source: ts.SourceFile, files: Set<string>): ModuleScope {
  const scope: ModuleScope = { file, locals: new Map(), exports: new Map(), reexports: [] };
  const exportAs = (name: string, local: string) => {
    const binding = scope.locals.get(local);
    if (binding !== undefined) {
      scope.exports.set(name, binding);
    }
  };
  const pending: [string, string][] = [];
  for (const statement of source.statements) {
    const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    const byDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
    if (ts.isFunctionDeclaration(statement)) {
      const binding = declared(statement);
      if (statement.name !== undefined) {
        scope.locals.set(statement.name.text, binding);
      }
      const exportName = byDefault ? DEFAULT_EXPORT : statement.name?.text;
      if (exported && exportName !== undefined) {
        scope.exports.set(exportName, binding);
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name) && declaration.initializer !== undefined) {
          scope.locals.set(declaration.name.text, declared(declaration.initializer));
          if (exported) {
            scope.exports.set(declaration.name.text, declared(declaration.initializer));
          }
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      const expression = statement.expression;
      if (ts.isIdentifier(expression)) {
        pending.push([DEFAULT_EXPORT, expression.text]);
      } else {
        scope.exports.set(DEFAULT_EXPORT, declared(expression));
      }
    } else if (ts.isImportDeclaration(statement)) {
      readImport(statement, file, files, scope);
    } else if (ts.isExportDeclaration(statement)) {
      readExport(statement, file, files, scope, pending);
    }
  }
  for (const [name, local] of pending) {
    exportAs(name, local);
  }
  return scope;
}

function moduleFile(
  node: ts.ImportDeclaration | ts.ExportDeclaration,
  from: string,
  files: Set<string>,
): string | null {
  const specifier = node.moduleSpecifier;
  return specifier !== undefined && ts.isStringLiteral(specifier)
    ? resolveImport(from, specifier.text, files)
    : null;
}

function readImport(
  node: ts.ImportDeclaration,
  from: string,
  files: Set<string>,
  scope: ModuleScope,
) {
  const target = moduleFile(node, from, files);
  const clause = node.importClause;
  if (target === null || clause === undefined || clause.isTypeOnly) {
    return;
  }
  if (clause.name !== undefined) {
    scope.locals.set(clause.name.text, { kind: "imported", file: target, name: DEFAULT_EXPORT });
  }
  const bindings = clause.namedBindings;
  if (bindings !== undefined && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      const name = (element.propertyName ?? element.name).text;
      scope.locals.set(element.name.text, { kind: "imported", file: target, name });
    }
  }
}

function readExport(
  node: ts.ExportDeclaration,
  from: string,
  files: Set<string>,
  scope: ModuleScope,
  pending: [string, string][],
) {
  if (node.isTypeOnly) {
    return;
  }
  const target = node.moduleSpecifier === undefined ? null : moduleFile(node, from, files);
  const clause = node.exportClause;
  if (clause === undefined) {
    if (target !== null) {
      scope.reexports.push(target);
    }
    return;
  }
  if (!ts.isNamedExports(clause)) {
    return;
  }
  for (const element of clause.elements) {
    const local = (element.propertyName ?? element.name).text;
    if (target !== null) {
      scope.exports.set(element.name.text, { kind: "imported", file: target, name: local });
    } else if (node.moduleSpecifier === undefined) {
      pending.push([element.name.text, local]);
    }
  }
}

function isListCall(node: ts.Node): node is ts.CallExpression {
  return (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    LIST_METHODS.has(node.expression.name.text)
  );
}

// What a module's export draws, following re-exports.
type ExportedCount = (file: string, name: string) => number;

// The Metabase questions an app's files draw, read element by element through its own components.
interface ChartCounter {
  moduleOf: (file: string) => ModuleScope | null;
  exported: ExportedCount;
  drawn: (scope: ModuleScope, node: ts.Node) => number;
}

function chartCounter(sources: Map<string, ts.SourceFile>): ChartCounter {
  const files = new Set(sources.keys());
  const scopes = new Map<string, ModuleScope>();
  const drawing = new Set<ts.Node>();

  function moduleOf(file: string): ModuleScope | null {
    const known = scopes.get(file);
    const source = sources.get(file);
    if (known !== undefined || source === undefined) {
      return known ?? null;
    }
    const scope = moduleScope(file, source, files);
    scopes.set(file, scope);
    return scope;
  }

  // 0 for the template's own parts, whose `Chart` a page names by its tag.
  function exported(file: string, name: string, seen: Set<string> = new Set()): number {
    const key = `${file}#${name}`;
    const scope = moduleOf(file);
    if (scope === null || seen.has(key) || isTemplatePart(file)) {
      return 0;
    }
    seen.add(key);
    const binding = scope.exports.get(name);
    if (binding !== undefined) {
      return bound(scope, binding, seen);
    }
    return Math.max(0, ...scope.reexports.map((target) => exported(target, name, seen)));
  }

  function bound(scope: ModuleScope, binding: Binding, seen: Set<string>): number {
    return binding.kind === "declared"
      ? drawn(scope, binding.node)
      : exported(binding.file, binding.name, seen);
  }

  // One per question element, a component's own for each element of it, the larger branch of a
  // condition, and at least two for an element drawn per item of a list.
  function drawn(scope: ModuleScope, node: ts.Node): number {
    if (drawing.has(node)) {
      return 0;
    }
    drawing.add(node);
    try {
      return count(scope, node);
    } finally {
      drawing.delete(node);
    }
  }

  function count(scope: ModuleScope, node: ts.Node): number {
    if (ts.isConditionalExpression(node)) {
      const branch = Math.max(drawn(scope, node.whenTrue), drawn(scope, node.whenFalse));
      return drawn(scope, node.condition) + branch;
    }
    if (isListCall(node)) {
      const each = node.arguments.reduce((sum, argument) => sum + drawn(scope, argument), 0);
      return drawn(scope, node.expression) + each * MAPPED_AT_LEAST;
    }
    let children = 0;
    ts.forEachChild(node, (child) => {
      children += drawn(scope, child);
    });
    return isJsxNode(node) ? element(scope, node, tagNameOf(node)) + children : children;
  }

  // What one element draws by its tag: a question, unless its card is never a chart, or the app's
  // own component it names.
  function element(scope: ModuleScope, node: ts.Node, tag: string): number {
    if (QUESTION_TAGS.has(tag)) {
      return isNeverAChart(node) ? 0 : 1;
    }
    const binding = scope.locals.get(tag);
    return binding === undefined ? 0 : bound(scope, binding, new Set());
  }

  return { moduleOf, exported, drawn };
}

// Whether a question element's card is a table or a number at every value its `visualization`
// can take, read from the element's `card` or `spec` through the file's own declarations. A card
// whose visualization the file doesn't spell out counts as a chart.
function isNeverAChart(element: ts.Node): boolean {
  const values = cardProps(element).flatMap(
    (prop) => visualizationValues(prop, new Set()) ?? [null],
  );
  return values.length > 0 && values.every((value) => value !== null && NOT_A_CHART.has(value));
}

// The expressions an element's `card` and `spec` props hold.
function attributesOf(element: ts.Node): ts.JsxAttributes | null {
  if (ts.isJsxElement(element)) {
    return element.openingElement.attributes;
  }
  return ts.isJsxSelfClosingElement(element) ? element.attributes : null;
}

function cardProps(element: ts.Node): ts.Expression[] {
  const attributes = attributesOf(element);
  if (attributes === null) {
    return [];
  }
  return attributes.properties.flatMap((attribute) =>
    ts.isJsxAttribute(attribute) &&
    CARD_PROPS.has(attribute.name.getText()) &&
    attribute.initializer !== undefined &&
    ts.isJsxExpression(attribute.initializer) &&
    attribute.initializer.expression !== undefined
      ? [attribute.initializer.expression]
      : [],
  );
}

// Every value the `visualization` keys under an expression can take; null where one isn't a
// literal the file spells out, or where no such key is found.
function visualizationValues(node: ts.Node, seen: Set<ts.Node>): string[] | null {
  if (ts.isIdentifier(node)) {
    const declaration = declarationOf(node, seen);
    return declaration === null
      ? null
      : visualizationValues(declaration, new Set(seen).add(declaration));
  }
  const keys: ts.Expression[] = [];
  const collect = (child: ts.Node) => {
    if (ts.isPropertyAssignment(child) && propertyKey(child) === "visualization") {
      keys.push(child.initializer);
    } else {
      ts.forEachChild(child, collect);
    }
  };
  ts.forEachChild(node, collect);
  if (keys.length === 0) {
    return null;
  }
  const values: string[] = [];
  for (const key of keys) {
    const resolved = literalsOf(key, seen);
    if (resolved === null) {
      return null;
    }
    values.push(...resolved);
  }
  return values;
}

// The strings an expression can take: a literal, either branch of a condition, or a `const` the
// file declares; null for anything else.
function literalsOf(node: ts.Expression, seen: Set<ts.Node>): string[] | null {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return [node.text];
  }
  if (ts.isParenthesizedExpression(node)) {
    return literalsOf(node.expression, seen);
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = literalsOf(node.whenTrue, seen);
    const whenFalse = literalsOf(node.whenFalse, seen);
    return whenTrue === null || whenFalse === null ? null : [...whenTrue, ...whenFalse];
  }
  if (ts.isIdentifier(node)) {
    const declaration = declarationOf(node, seen);
    return declaration !== null && ts.isExpression(declaration)
      ? literalsOf(declaration, new Set(seen).add(declaration))
      : null;
  }
  return null;
}

// What the one declaration of a name in the same file holds: a variable's initializer or a
// function; null when the file declares the name never or more than once, or when resolving it
// already passed through it.
function declarationOf(name: ts.Identifier, seen: Set<ts.Node>): ts.Node | null {
  const found: ts.Node[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name.text &&
      node.initializer !== undefined
    ) {
      found.push(node.initializer);
    } else if (ts.isFunctionDeclaration(node) && node.name?.text === name.text) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(name.getSourceFile());
  const [only] = found;
  return found.length === 1 && only !== undefined && !seen.has(only) ? only : null;
}

// What a page draws: its default-exported component, or the whole file where it exports none.
function pageDraws(
  counter: ChartCounter,
  entry: string,
  source: ts.SourceFile | undefined,
): number {
  const scope = counter.moduleOf(entry);
  if (scope === null || source === undefined) {
    return 0;
  }
  return scope.exports.has(DEFAULT_EXPORT)
    ? counter.exported(entry, DEFAULT_EXPORT)
    : counter.drawn(scope, source);
}

// Whether a file default-exports its component, as a page does.
function hasDefaultExport(scope: ModuleScope | null): boolean {
  return scope !== null && scope.exports.has(DEFAULT_EXPORT);
}

// The pages a reader opens: each page in src/pages/, else src/App.tsx.
function pageEntries(counter: ChartCounter, files: string[]): string[] {
  const pages = files.filter(
    (file) => PAGE_FILE.test(file) && hasDefaultExport(counter.moduleOf(file)),
  );
  return pages.length > 0 ? pages : [APP_FILE];
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

// The floor read across the app's files: a dashboard's every page draws two Metabase charts or
// more, counted by the question elements its component renders through the app's own components.
// The playbook is the one BRIEF.md's `Playbook:` line names; any other kind, or none, owes no
// charts.
export function checkApp(sources: Map<string, string>, playbook: PlaybookName | null): Finding[] {
  if (playbook !== "monitor") {
    return [];
  }
  const parsed = new Map(
    [...sources].map(([file, text]): [string, ts.SourceFile] => [file, parse(file, text)]),
  );
  const counter = chartCounter(parsed);
  return pageEntries(counter, [...parsed.keys()]).flatMap((entry): Finding[] => {
    const charts = pageDraws(counter, entry, parsed.get(entry));
    return charts >= MIN_CHARTS
      ? []
      : [
          {
            file: entry,
            line: 1,
            rule: "chart-floor",
            message: `This page draws ${plural(charts, "Metabase chart")}, under ${MIN_CHARTS}.`,
          },
        ];
  });
}

const PLAYBOOK_LABEL = "Playbook:";

export function briefPlaybook(text: string | null): PlaybookName | null {
  const line = text?.split("\n").find((candidate) => candidate.startsWith(PLAYBOOK_LABEL));
  const name = line?.slice(PLAYBOOK_LABEL.length).trim() ?? "";
  return isPlaybookName(name) ? name : null;
}
