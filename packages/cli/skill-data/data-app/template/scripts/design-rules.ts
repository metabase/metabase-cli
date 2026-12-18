import ts from "typescript";

const FIX = {
  "raw-id": "join the entity's name in the query and show that",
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

const RAW_ID_TEXT = /\b[a-z]+_\d+\b/;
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

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const add = (node: ts.Node, rule: RuleName, message: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    findings.push({ file, line, rule, message });
  };

  function visitText(node: ts.Node) {
    const isText = ts.isJsxText(node);
    if (!isText && !ts.isStringLiteral(node) && !ts.isTemplateLiteralToken(node)) {
      return;
    }
    const rawId = isText || isRendered(node) ? RAW_ID_TEXT.exec(node.text) : null;
    if (rawId) {
      add(node, "raw-id", `Shows a raw id: "${rawId[0]}".`);
    }
  }

  function visit(node: ts.Node) {
    const name = accessName(node);
    if (name !== null && ID_NAME.test(name) && isRendered(node)) {
      add(node, "raw-id", `Shows a raw id: ${node.getText()}.`);
    }
    visitText(node);
    ts.forEachChild(node, visit);
  }

  visit(source);
  return findings;
}
