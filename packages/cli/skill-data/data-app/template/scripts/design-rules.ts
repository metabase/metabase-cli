import ts from "typescript";

import type { LookSeeds } from "../src/kit/palette";
import { NO_PLAYBOOK, PLAYBOOK_NAMES, isPlaybookName } from "./brief";
import { brandOf, instanceOf, lookFromInstance } from "./instance-look";

const FIX = {
  look: "run `npm run brief -- --playbook <name>` to write src/look.ts again from BRIEF.md's Instance line, and never edit it or src/kit/tokens.ts: the look is the instance's (`visual-design.md`, section 1)",
  "arbitrary-value":
    "use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/",
  "raw-id": "join the entity's name in the query and show that",
  "pie-phone":
    'draw the pie\'s question as a `row` on a phone, where Metabase clips the pie\'s legend: `const narrow = useNarrow();` and `visualization: narrow ? "row" : "pie"`',
  brief:
    "run `npm run brief -- --playbook <name> --instance <the instance's look>` to start BRIEF.md and write src/look.ts (data-app-ui, references/visual-design.md, section 1), then fill in every line of BRIEF.md",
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
// Tailwind's arbitrary value or property after any variants and important mark: `md:w-[340px]`,
// `!text-[13px]`, `hover:bg-[var(--x)]/50`, `[mask-type:luminance]`.
const ARBITRARY_CLASS =
  /(?:^|:)!?(?:-?[a-z][a-z0-9-]*-\[[^\]\s]+\](?:\/\S+)?|\[[a-z][a-z-]*:[^\]\s]+\])!?$/;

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

// On a phone Metabase clips a pie's legend to bare percentages.
function isPieOnPhones(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) || node.name.getText() !== "visualization") {
    return false;
  }
  const values = literalValues(node.initializer);
  return values.includes("pie") && !values.includes("row");
}

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const isOwnPart = file.startsWith("src/components/");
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
    if (!isOwnPart && !isText) {
      for (const token of node.text.split(/\s+/).filter((part) => ARBITRARY_CLASS.test(part))) {
        add(node, "arbitrary-value", `A Tailwind arbitrary value: "${token}".`);
      }
    }
    const rawId = isText || isRendered(node) ? RAW_ID_TEXT.exec(node.text) : null;
    if (rawId) {
      add(node, "raw-id", `Shows a raw id: "${rawId[0]}".`);
    }
  }

  function visit(node: ts.Node) {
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
  return findings;
}

// `<the user's request, in one line>`, never a component such as `<LeadPanel>`.
const PLACEHOLDER = /<(?=[a-z0-9])[^<>=\n]*\s[^<>=\n]*>/;
const BRIEF_LABELS = ["Request", "Playbook", "Job", "Idea", "Instance", "Look", "Tell the user"];
const PLAYBOOK_LABEL = "Playbook:";

export function checkBrief(text: string | null, { name, accent }: LookSeeds): Finding[] {
  const findings: Finding[] = [];
  const add = (line: number, message: string) =>
    findings.push({ file: "BRIEF.md", line, rule: "brief", message });
  if (text === null) {
    add(1, "BRIEF.md is missing.");
    return findings;
  }
  const lines = text.split("\n");
  for (const label of BRIEF_LABELS) {
    if (!lines.some((line) => line.startsWith(`${label}:`))) {
      add(1, `No "${label}:" line.`);
    }
  }
  lines.forEach((line, index) => {
    const placeholder = PLACEHOLDER.exec(line);
    if (placeholder) {
      add(index + 1, `An unfilled placeholder: ${placeholder[0]}.`);
    }
    const playbook = line.startsWith(PLAYBOOK_LABEL)
      ? line.slice(PLAYBOOK_LABEL.length).trim()
      : null;
    if (playbook !== null && playbook !== NO_PLAYBOOK && !isPlaybookName(playbook)) {
      const names = [...PLAYBOOK_NAMES, NO_PLAYBOOK].join(", ");
      add(index + 1, `The Playbook line isn't exactly one of ${names}.`);
    }
    const namesLook = line.includes(name) && line.toUpperCase().includes(accent.toUpperCase());
    if (line.startsWith("Look:") && !namesLook) {
      add(
        index + 1,
        `The Look line doesn't name ${name} and its accent ${accent}, from src/look.ts.`,
      );
    }
  });
  return findings;
}

function lookFinding(message: string): Finding[] {
  return [{ file: "src/look.ts", line: 1, rule: "look", message }];
}

export function checkLook(seeds: LookSeeds, brief: string | null): Finding[] {
  let expected: LookSeeds;
  try {
    expected = lookFromInstance(instanceOf(brief), brandOf(brief));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return lookFinding(
      `BRIEF.md's Instance or Brand line isn't what \`npm run brief\` wrote: ${reason}`,
    );
  }
  return JSON.stringify(seeds) === JSON.stringify(expected)
    ? []
    : lookFinding("It isn't the look the instance gives.");
}
