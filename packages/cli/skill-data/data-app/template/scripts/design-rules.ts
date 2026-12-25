import ts from "typescript";

const FIX = {
  "raw-id":
    "join the entity's name in the query and show that, an empty one as \"Unknown\"; only a number people read, such as an order's, may show, with `#` right before it: `Order #{row.order_id}`",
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
