// The craft floor `npm run check:design` holds an app to, read from its source alone: nothing here
// renders the app. Each rule names what it found and the one-line fix.
import ts from "typescript";

import { NO_PLAYBOOK, PLAYBOOK_NAMES, isPlaybookName } from "./brief";

export const FIX = {
  look: "run `npm run brief -- --playbook <name>` to write src/look.ts again from BRIEF.md's Instance line, and never edit it or src/kit/tokens.ts: the look is the instance's (`visual-design.md`, section 1)",
  manifest:
    "quote the value or use a `>-` block; a colon followed by a space inside a plain value ends it",
  "color-literal":
    "use a var(--app-*) token in CSS or `tokens` in code; the look's colors are the instance's, in src/look.ts",
  "arbitrary-value":
    "use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/",
  "raw-id": "join the entity's name in the query and show it through displayName",
  "pie-phone":
    'draw the pie\'s question as a `row` on a phone, where Metabase clips the pie\'s legend: `const narrow = useNarrow();` and `visualization: narrow ? "row" : "pie"`',
  "action-wiring":
    "run the action from the button or form that does it: `const { execute } = useAction(<action>)` and `await execute({ ... })` in its handler (`data-app-actions`), or delete the action",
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

function stripCssComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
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
  return byLine(findings);
}

// `<the user's request, in one line>`, never a component such as `<LeadPanel>`.
const PLACEHOLDER = /<(?=[a-z0-9])[^<>=\n]*\s[^<>=\n]*>/;
// The picks block's lines, each starting its own line. The eval reads `Playbook: <name>`.
const BRIEF_LABELS = ["Request", "Playbook", "Job", "Idea", "Look", "Tell the user"] as const;
type BriefLabel = (typeof BRIEF_LABELS)[number];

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
      `The Playbook line isn't exactly one of ${[...PLAYBOOK_NAMES, NO_PLAYBOOK].join(", ")}.`,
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
