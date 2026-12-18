import ts from "typescript";

const FIX = {
  "raw-id": "join the entity's name in the query and show that",
  "raw-id-text": "show the name the data gives, never an id written into the source",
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
]);

const RAW_ID_TEXT = /\b[a-z]+_\d+\b/g;
const ID_NAME = /^(?:id|.+_id|.+[a-z]Id)$/;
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
    const isBranchOfConditional =
      ts.isConditionalExpression(parent) && parent.condition !== current;
    const isPassThroughOperation =
      ts.isBinaryExpression(parent) && PASS_THROUGH_OPERATORS.has(parent.operatorToken.kind);
    const passes =
      ts.isParenthesizedExpression(parent) ||
      ts.isTemplateSpan(parent) ||
      ts.isTemplateExpression(parent) ||
      ts.isAsExpression(parent) ||
      isBranchOfConditional ||
      isPassThroughOperation;
    if (!passes) {
      return false;
    }
    current = parent;
  }
}

// "Order #{row.order_id}": a number people read, such as an order's, which the text marks with `#`.
function isReferenceNumber(node: ts.Node): boolean {
  const expression = node.parent;
  if (!ts.isJsxExpression(expression)) {
    return false;
  }
  const holder = expression.parent;
  if (!ts.isJsxElement(holder) && !ts.isJsxFragment(holder)) {
    return false;
  }
  const before = holder.children[holder.children.indexOf(expression) - 1];
  return before !== undefined && ts.isJsxText(before) && before.text.endsWith("#");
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
  const addAt = (position: number, rule: RuleName, message: string) => {
    const line = source.getLineAndCharacterOfPosition(position).line + 1;
    findings.push({ file, line, rule, message });
  };
  const add = (node: ts.Node, rule: RuleName, message: string) =>
    addAt(node.getStart(source), rule, message);

  function visitText(node: ts.Node) {
    const isText = ts.isJsxText(node);
    if (!isText && !ts.isStringLiteral(node) && !ts.isTemplateLiteralToken(node)) {
      return;
    }
    if (!isText && !isRendered(node)) {
      return;
    }
    // A string or a template part opens with one character, its quote, backtick or brace, before
    // its text.
    const textStart = node.getStart(source) + (isText ? 0 : 1);
    for (const rawId of node.text.matchAll(RAW_ID_TEXT)) {
      addAt(textStart + rawId.index, "raw-id-text", `Shows a raw id: "${rawId[0]}".`);
    }
  }

  function visit(node: ts.Node) {
    const name = accessName(node);
    if (name !== null && ID_NAME.test(name) && isRendered(node) && !isReferenceNumber(node)) {
      // An access a formatter broke over lines is quoted on one, so its FAIL line stays one line.
      add(node, "raw-id", `Shows a raw id: ${node.getText().replace(/\s+/g, "")}.`);
    }
    visitText(node);
    ts.forEachChild(node, visit);
  }

  visit(source);
  return findings;
}
