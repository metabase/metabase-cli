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
  "direct-cn": 'import `cn` from "@/lib/utils", which knows the theme\'s type sizes and shadows',
  "arbitrary-value":
    "use the scales in src/index.css (`text-label`, `gap-region`), or move the exact geometry into a part of your own in src/components/",
  "raw-id": "join the entity's name in the query and show it through displayName",
  "fixed-width":
    "size layout with fr, %, minmax(0, …) or max-width; a chart takes its width from ChartFrame",
  "text-heavy":
    "keep a region to its title and one sentence from the data; show the rest as a chart, a list or a figure",
  "chart-floor":
    'draw at least two Metabase charts on the page: `StaticQuestion` (or `InteractiveQuestion`) on a card with `visualization: "line"`, "bar", "area", "row", "combo" or another chart, never only tables, scalars and lists',
  signature:
    "give the page what its playbook's job needs (Signature, in references/playbook-<name>.md in data-app-ui), in its layout or your own, or name the playbook whose job the page does",
  "chart-settings":
    "give the card `visualizationSettings: chartSettings({ measure, xTitle, yTitle })` from src/kit/charts.ts (`scatterSettings` for a scatter, `boxplotSettings` for a box plot): axis titles in words and the measure in the look's accent",
  "read-only-table":
    "draw a table as a `StaticQuestion` with `visualization: \"table\"` (a plain bar per row is `show_mini_bar` in its `column_settings`); a `<table>` of your own is only for rows with a button that runs an action, or a cell that draws a visual Metabase's table can't",
  "state-button":
    "draw an action as a button in neutral ink, or the one primary decision in `var(--app-primary)`; green and red mark the record's state, never Approve and Reject",
  "pie-phone":
    'draw the pie\'s question as a `row` on a phone, where Metabase clips the pie\'s legend: `const narrow = useNarrow();` and `visualization: narrow ? "row" : "pie"`',
  "action-wiring":
    "run the action from the button or form that does it: `const { execute } = useAction(<action>)` and `await execute({ ... })` in its handler (`data-app-actions`), or delete the action",
  "dashboard-action":
    "give the dashboard's exceptions their action: a table of the rows people decide on, each with its framed Approve or Flag, run through `useAction` (`data-app-actions`)",
  "lone-nav":
    "drop the nav: an app of one page builds no `<nav>`. A nav earns its place from two pages, a link each",
  "chart-repeat":
    'draw each claim in the chart its shape asks for (a spread a histogram or a box plot, a share bars or a donut, a change a line), or give the repeat its reason on a line of BRIEF.md that names the chart and says "because"',
  brief:
    "run `npm run brief -- --playbook <name> --instance <the instance's look>` to start BRIEF.md and write src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md",
  system:
    "write BRIEF.md's System before building (data-app-ui, references/visual-design.md, section 3): the intent, the page as a tree of the components in src/components/app, and one `- Name: variants and states; why` line per component the app uses, each defined in src/ and drawn on a page",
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

// Wider than this, a fixed width overflows a phone or strands the rest of its row.
const FIXED_WIDTH_MIN_PX = 320;

// Fixed words in one region past which it reads as a page of text, not an app or a slide.
const DEFAULT_WORD_LIMIT = 60;
const WORD_LIMITS: Record<string, number> = {
  Card: 45,
  Slide: 45,
  Chapter: 220,
};

// A nav lists two pages or more; one page needs none.
const NAV_MIN_PAGES = 2;
// What a nav's items are: a link or a button.
const NAV_ITEM_TAGS = new Set(["a", "button", "Link", "NavLink", "DataAppLink"]);
// What earns a table drawn in React: a control on its rows. A component of the app's own in a cell
// counts too, as one Metabase's table can't draw.
const ROW_CONTROL_TAGS = new Set(["button", "input", "select", "textarea", "a", "DataAppLink"]);
const ROW_CONTROL_PROPS = new Set(["onClick", "onChange"]);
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
const QUESTION_TAGS = new Set(["StaticQuestion", "InteractiveQuestion"]);
// A story reads as figures and claims, so it holds no chart floor.
const STORY_PLAYBOOKS = new Set<PlaybookName>(["story-cards", "deck", "long-read"]);
// Charts every app page shows.
const MIN_CHARTS = 2;
// The template's plumbing: what it could render counts for no page until a page renders it.
const PART_FILES = new Set(["src/kit/ui.tsx"]);
const PAGE_DIR = /^src\/pages\/[^/]+\.tsx$/;
const APP_FILE = "src/App.tsx";

// A component or a class whose name ends in one of these draws a region of its own: `<StatTile>`,
// `styles.card`, `styles.storeTile`. A story's `Slide` is one too.
const CARD_NAME = /(?:^|[-_a-z])(?:card|panel|tile|Card|Panel|Tile)$/;
const CARD_PARTS = new Set(["Slide"]);

// Regions whose fixed text is counted together.
const REGION_PARTS = new Set(["Card", "Slide", "Chapter", "section", "article", "aside"]);

// Props whose value the parts put on the page.
// Props said aloud rather than shown, such as a slide's speaker notes: their words don't count
// toward the region's text.
const SPOKEN_PROPS = new Set(["notes"]);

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
const CSS_WIDTH = /(?<![-\w])(width|min-width|flex-basis)\s*:\s*(\d+(?:\.\d+)?)px/g;
const STYLE_WIDTH_KEYS = new Set(["width", "minWidth", "flexBasis"]);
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

function isCardLike(node: ts.JsxElement | ts.JsxSelfClosingElement): boolean {
  const tag = tagNameOf(node);
  if (CARD_PARTS.has(tag) || (/^[A-Z]/.test(tag) && CARD_NAME.test(tag))) {
    return true;
  }
  return classWords(node).some((word) => CARD_NAME.test(word));
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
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

// A style value in pixels: `960` or `"960px"`.
function stylePixels(value: ts.Expression): number | null {
  if (ts.isNumericLiteral(value)) {
    return Number(value.text);
  }
  const match = ts.isStringLiteral(value) ? /^(\d+(?:\.\d+)?)px$/.exec(value.text) : null;
  return match ? Number(match[1]) : null;
}

// The values a card's `visualization: …` can take; null for any other node.
function visualizationsOf(node: ts.Node): string[] | null {
  return ts.isPropertyAssignment(node) && propertyKey(node) === "visualization"
    ? literalValues(node.initializer)
    : null;
}

// A card's `visualization: "<chart>"` whose card sets no `visualizationSettings`.
function isDefaultChart(node: ts.Node): boolean {
  const isChart = visualizationsOf(node)?.some((value) => CHART_VISUALIZATIONS.has(value));
  const card = node.parent;
  return (
    isChart === true &&
    ts.isObjectLiteralExpression(card) &&
    !card.properties.some((property) => propertyKey(property) === "visualizationSettings")
  );
}

// A card that is a pie at every width: on a phone Metabase clips its legend to bare percentages.
function isPieOnPhones(node: ts.Node): boolean {
  const values = visualizationsOf(node);
  return values !== null && values.includes("pie") && !values.includes("row");
}

function propertyKey(property: ts.ObjectLiteralElementLike): string | null {
  return property.name === undefined ? null : property.name.getText().replace(/["']/g, "");
}

// Whether a `<table>` holds a control or a component of the app's own anywhere inside it.
function hasRowControl(node: ts.Node): boolean {
  if (isJsxNode(node)) {
    const tag = tagNameOf(node);
    const handles = attributesOf(node).properties.some(
      (property) => ts.isJsxAttribute(property) && ROW_CONTROL_PROPS.has(property.name.getText()),
    );
    if (ROW_CONTROL_TAGS.has(tag) || /^[A-Z]/.test(tag) || handles) {
      return true;
    }
  }
  return ts.forEachChild(node, hasRowControl) ?? false;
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

function declarationOf(source: ts.SourceFile, name: string): ts.Expression | null {
  let found: ts.Expression | null = null;
  const visit = (node: ts.Node) => {
    if (
      found === null &&
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer !== undefined
    ) {
      found = node.initializer;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

function unwrapped(node: ts.Expression): ts.Expression {
  if (
    ts.isParenthesizedExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node)
  ) {
    return unwrapped(node.expression);
  }
  return node;
}

// The array literal a `.map` runs over, written in place or held in a const in this file.
function mappedList(list: ts.Expression, source: ts.SourceFile): ts.ArrayLiteralExpression | null {
  const named = ts.isIdentifier(list) ? declarationOf(source, list.text) : list;
  const literal = named === null ? null : unwrapped(named);
  return literal !== null && ts.isArrayLiteralExpression(literal) ? literal : null;
}

function navItemTotal(nodes: readonly ts.Node[], source: ts.SourceFile): number | null {
  return nodes.reduce<number | null>((total, node) => {
    const count = navItemCount(node, source);
    return total === null || count === null ? null : total + count;
  }, 0);
}

// How many items a nav holds, or `null` when the file can't say: its links and buttons, and the
// length of each array literal it maps.
function navItemCount(node: ts.Node, source: ts.SourceFile): number | null {
  if (isJsxNode(node)) {
    if (NAV_ITEM_TAGS.has(tagNameOf(node))) {
      return 1;
    }
    return navItemTotal(ts.isJsxElement(node) ? node.children : [], source);
  }
  if (ts.isJsxFragment(node)) {
    return navItemTotal(node.children, source);
  }
  if (ts.isJsxText(node)) {
    return 0;
  }
  if (ts.isJsxExpression(node)) {
    return node.expression === undefined ? 0 : navItemCount(node.expression, source);
  }
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return navItemCount(node.expression, source);
  }
  if (ts.isArrayLiteralExpression(node)) {
    return navItemTotal(node.elements, source);
  }
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.name.text === "map"
  ) {
    return mappedList(node.expression.expression, source)?.elements.length ?? null;
  }
  return null;
}

// The items of a `<nav>`; `null` for any other element.
function navItemsOf(node: JsxNode, source: ts.SourceFile): number | null {
  return tagNameOf(node) === "nav" ? navItemCount(node, source) : null;
}

interface Region {
  tag: string;
  line: number;
  words: number;
}

// The one module that may import the class merger itself: it registers the theme's own sizes.
const CN_HOME = "src/lib/utils.ts";
const CN_IMPORT = /\bfrom\s+["']cn["']/;

// A file importing `cn` straight from its package merges with a merger that reads `text-label` as a
// color, so a component passing a size and a color loses the size without a word.
export function checkMergerImport(file: string, text: string): Finding[] {
  if (file === CN_HOME) {
    return [];
  }
  return text.split("\n").flatMap((line, index) =>
    CN_IMPORT.test(line)
      ? [
          {
            file,
            line: index + 1,
            rule: "direct-cn",
            message: `\`cn\` imported from its package: ${line.trim()}`,
          },
        ]
      : [],
  );
}

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const isTokenFile = TOKEN_FILES.has(file);
  // An app's own part, a signature part above all, may need exact geometry the scales don't hold.
  const isOwnPart = file.startsWith(COMPONENTS_DIR);
  const source = parse(file, text);
  const regions: Region[] = [];
  const add = (node: ts.Node, rule: RuleName, message: string) =>
    findings.push({ file, line: lineOf(source, node), rule, message });

  function visitText(node: ts.Node, region: Region | null) {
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
    if (region !== null) {
      region.words += wordCount(rendered);
    }
  }

  function visitJsx(node: JsxNode) {
    const tag = tagNameOf(node);
    if (tag === "table" && !hasRowControl(node)) {
      add(node, "read-only-table", "A <table> with no control on its rows and no cell of its own.");
    }
    if (isStateButton(node)) {
      add(node, "state-button", `A <${tag}> painted in a state's color.`);
    }
    const navItems = navItemsOf(node, source);
    if (navItems !== null && navItems < NAV_MIN_PAGES) {
      add(node, "lone-nav", `A nav of ${plural(navItems, "page")}, under ${NAV_MIN_PAGES}.`);
    }
    const style = attribute(node, "style");
    if (style?.initializer !== undefined) {
      checkStyleWidths(style.initializer);
    }
    const width = attribute(node, "width");
    const widthValue = width?.initializer;
    if (
      widthValue !== undefined &&
      ts.isJsxExpression(widthValue) &&
      widthValue.expression !== undefined &&
      ts.isNumericLiteral(widthValue.expression) &&
      Number(widthValue.expression.text) >= FIXED_WIDTH_MIN_PX
    ) {
      add(width ?? node, "fixed-width", `A fixed width of ${widthValue.expression.text}px.`);
    }
  }

  function checkStyleWidths(initializer: ts.JsxAttributeValue) {
    if (!ts.isJsxExpression(initializer) || initializer.expression === undefined) {
      return;
    }
    const object = initializer.expression;
    if (!ts.isObjectLiteralExpression(object)) {
      return;
    }
    for (const property of object.properties) {
      if (!ts.isPropertyAssignment(property) || !STYLE_WIDTH_KEYS.has(property.name.getText())) {
        continue;
      }
      const pixels = stylePixels(property.initializer);
      if (pixels !== null && pixels >= FIXED_WIDTH_MIN_PX) {
        add(property, "fixed-width", `A fixed width of ${pixels}px.`);
      }
    }
  }

  function visit(node: ts.Node, region: Region | null) {
    if (isJsxNode(node)) {
      visitJsx(node);
      const tag = tagNameOf(node);
      const ownsRegion =
        REGION_PARTS.has(tag) || isCardLike(node)
          ? { tag, line: lineOf(source, node), words: 0 }
          : region;
      if (ownsRegion !== region && ownsRegion !== null) {
        regions.push(ownsRegion);
      }
      // A part's props render wherever the part puts them, which may be outside its frame.
      for (const property of attributesOf(node).properties) {
        const spoken = ts.isJsxAttribute(property) && SPOKEN_PROPS.has(property.name.getText());
        visit(property, spoken ? null : ownsRegion);
      }
      const children = ts.isJsxElement(node) ? node.children : [];
      for (const child of children) {
        visit(child, ownsRegion);
      }
      return;
    }
    if (isDefaultChart(node)) {
      add(
        node,
        "chart-settings",
        "A chart card with Metabase's default axis titles and series color.",
      );
    }
    if (isPieOnPhones(node)) {
      add(node, "pie-phone", "A pie at every width: on a phone its legend loses the names.");
    }
    const name = accessName(node);
    if (name !== null && ID_NAME.test(name) && isRendered(node)) {
      add(node, "raw-id", `Shows a raw id: ${node.getText()}.`);
    }
    visitText(node, region);
    ts.forEachChild(node, (child) => visit(child, region));
  }

  visit(source, null);

  for (const region of regions) {
    const limit = WORD_LIMITS[region.tag] ?? DEFAULT_WORD_LIMIT;
    if (region.words > limit) {
      findings.push({
        file,
        line: region.line,
        rule: "text-heavy",
        message: `${region.words} words of fixed text in one <${region.tag}>, over ${limit}.`,
      });
    }
  }
  return byLine(findings);
}

// What one source file draws that the chart floor and the playbook signatures count.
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

// Every `visualization` a card or a chart component is given, the questions drawn, the forms and
// actions, and every component drawn.
function sourceFacts(file: string, text: string): SourceFacts {
  const source = parse(file, text);
  const facts: PageFacts = { ...NO_FACTS, tags: [] };
  const imports: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.startsWith(".") &&
      node.importClause?.isTypeOnly !== true
    ) {
      imports.push(node.moduleSpecifier.text);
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

// `./Orders` from `src/pages/Desk.tsx`, as the source file it names.
function resolveImport(from: string, specifier: string, files: Set<string>): string | null {
  const parts = from.split("/").slice(0, -1);
  for (const segment of specifier.split("/")) {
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

// What a page draws: its own file and every app file it imports, the parts left out.
function pageFacts(entry: string, facts: Map<string, SourceFacts>): PageFacts {
  const files = new Set(facts.keys());
  const seen = new Set<string>();
  const queue = [entry];
  let total = NO_FACTS;
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    const own = facts.get(file);
    if (seen.has(file) || own === undefined || PART_FILES.has(file)) {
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

// What each app playbook's page is known by, missing from the app. An internal app holds, whatever
// its playbook, the record a decision is about, drawn by the System's `(record)` component, and an
// action.
function signatureGaps(
  playbook: PlaybookName,
  app: PageFacts,
  system: SystemFacts | null,
): string[] {
  const drawn = new Set(app.tags);
  const record = (system?.components ?? []).some(
    (component) => component.record && drawn.has(component.name),
  );
  const internal = isInternal(playbook);
  const gaps: [boolean, string][] = [
    [playbook === "form-tool" && !app.form, "no form: a `<form>` the entry is saved from"],
    [
      internal && !record,
      "no record: a component BRIEF.md's System marks `(record)`, drawn on a page",
    ],
    [
      internal && app.actions === 0,
      "no action: `useAction` run from a button (`data-app-actions`)",
    ],
  ];
  return gaps.flatMap(([missing, gap]) => (missing ? [gap] : []));
}

// The floor and the signature, read across the app's files: a dashboard's every page draws two
// Metabase charts or more, and the app holds its playbook's signature. The playbook is the one
// BRIEF.md's `Playbook:` line names; without it a page is held to the dashboard's floor. An internal
// app's signature asks for a record and an action instead of charts; a story holds neither.
export function checkApp(
  sources: Map<string, string>,
  playbook: PlaybookName | null,
  system: SystemFacts | null,
): Finding[] {
  if (playbook !== null && STORY_PLAYBOOKS.has(playbook)) {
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
  // Without a playbook, an app that runs an action is a tool, whose charts are optional as an
  // internal app's are.
  const chartsOptional = isInternal(playbook) || (playbook === null && app.actions > 0);
  for (const [entry, page] of chartsOptional ? [] : pages) {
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
  if (playbook === null) {
    return findings;
  }
  const gaps = signatureGaps(playbook, app, system);
  if (gaps.length > 0) {
    findings.push({
      file: "BRIEF.md",
      line: 1,
      rule: "signature",
      message: `A ${playbook} without its signature: ${gaps.join("; ")}.`,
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

// The px values of `grid-template-columns` outside any function, so `minmax(min(100%, 360px), 1fr)`
// doesn't count.
function topLevelPixels(value: string): number[] {
  let depth = 0;
  let flat = "";
  for (const char of value) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    } else if (depth === 0) {
      flat += char;
    }
  }
  return [...flat.matchAll(/(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1]));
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
  const lines = stripped.split("\n");
  lines.forEach((line, index) => {
    const at = { file, line: index + 1 };
    if (COLOR_LITERAL.test(line)) {
      findings.push({ ...at, rule: "color-literal", message: "A color literal outside the look." });
    }
    if (line.trim().startsWith("@media") || line.trim().startsWith("@container")) {
      return;
    }
    for (const match of line.matchAll(CSS_WIDTH)) {
      if (Number(match[2]) >= FIXED_WIDTH_MIN_PX) {
        findings.push({ ...at, rule: "fixed-width", message: `${match[1]}: ${match[2]}px.` });
      }
    }
    const columns = /grid-template-columns\s*:([^;]*)/.exec(line);
    const wide = columns ? topLevelPixels(columns[1]).find((px) => px >= FIXED_WIDTH_MIN_PX) : null;
    if (wide !== undefined && wide !== null) {
      findings.push({ ...at, rule: "fixed-width", message: `A ${wide}px grid column.` });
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
const BRIEF_LABELS = [
  "Request",
  "Ideas",
  "Playbook",
  "Job",
  "Compositions",
  "Pick",
  "Mirror test",
  "Signature",
  "Look",
  "System",
  "Waivers",
  "Tell the user",
] as const;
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
// line, two or more compositions, and the look src/look.ts holds, by name and accent.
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
  const ideasAt = labelLine("Ideas");
  const ideas = lines.filter((line) => /^\s+[A-C]\.\s+\S/.test(line)).length;
  if (ideasAt > 0 && !/^none\b/i.test(valueOf("Ideas")) && ideas < 3) {
    brief(
      ideasAt,
      `${ideas} of 3 ideas: write one of each kind, or "Ideas: none" for a request that names its job.`,
    );
  }
  const compositions = lines.filter((line) => /^\s+\d\.\s+\S/.test(line)).length;
  if (compositions < 2) {
    const count = `${compositions} composition${compositions === 1 ? "" : "s"}`;
    brief(labelLine("Compositions") || 1, `${count}: sketch two or three.`);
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

// A monitor built for a request with no job carries the action its rows ask for: its brief's Ideas
// hold a tool built around a row it writes, and the app defines an action or names those ideas.
// One that runs no `useAction` reports and never acts.
export function checkDashboardAction(
  brief: string | null,
  actions: string | null,
  sources: Map<string, string>,
): Finding[] {
  if (brief === null || briefPlaybook(brief) !== "monitor") {
    return [];
  }
  const lines = brief.split("\n");
  const ideasAt = lines.findIndex((line) => line.startsWith("Ideas:"));
  const ideas = ideasAt >= 0 && !/^Ideas:\s*none\b/i.test(lines[ideasAt] ?? "");
  const defined = actions !== null && new RegExp(ACTION_DEFINITION.source).test(actions);
  const runs = [...sources.values()].some((text) => /\buseAction\(/.test(text));
  if ((!ideas && !defined) || runs) {
    return [];
  }
  const playbookAt = lines.findIndex((line) => line.startsWith("Playbook:"));
  return [
    {
      file: "BRIEF.md",
      line: playbookAt + 1,
      rule: "dashboard-action",
      message: defined
        ? "A monitor whose app defines an action runs none: no page calls `useAction`."
        : "A monitor built from three ideas runs no action: the data has rows people decide on, and no page calls `useAction`.",
    },
  ];
}

// The System section's own lines, each indented under `System:`.
const SYSTEM_LABELS = ["Intent", "Tree", "Components"] as const;
// One screenful: past this the System is a spec, not a sketch.
const SYSTEM_MAX_LINES = 30;
// `    - RecordPane (record): …`: a component the app uses, the record's marked.
const COMPONENT_LINE = /^\s+-\s+([A-Z][A-Za-z0-9]*)(\s+\(record\))?:\s*\S/;
const EXPORTED_COMPONENT = /export\s+(?:default\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9]*)/g;
const TREE_LINE = /^\s+Tree:(.*)$/;
const COMPONENT_NAME = /\b[A-Z][A-Za-z0-9]*\b/g;

interface SystemComponent {
  name: string;
  record: boolean;
  line: number;
}

// A line of BRIEF.md: where it is, and what follows its label.
interface SystemLine {
  line: number;
  text: string;
}

interface SystemFacts {
  // Where `System:` is in BRIEF.md, and how many lines the section runs to.
  line: number;
  length: number;
  labels: string[];
  tree: SystemLine | null;
  components: SystemComponent[];
}

// The System's Tree line, `body` being the section's lines under `System:` at line `start`.
function treeOf(body: string[], start: number): SystemLine | null {
  for (const [index, line] of body.entries()) {
    const match = TREE_LINE.exec(line);
    if (match !== null) {
      return { line: start + index + 2, text: match[1].trim() };
    }
  }
  return null;
}

// BRIEF.md's System section, from `System:` to the next unindented line; `null` without one.
export function systemOf(text: string | null): SystemFacts | null {
  const lines = text?.split("\n") ?? [];
  const start = lines.findIndex((line) => line.startsWith("System:"));
  if (start === -1) {
    return null;
  }
  const after = lines.slice(start + 1);
  const end = after.findIndex((line) => line.trim() !== "" && !/^\s/.test(line));
  const body = end === -1 ? after : after.slice(0, end);
  const labels = body.flatMap((line) => {
    const match = /^\s+([A-Z][a-z]+):/.exec(line);
    return match?.[1] === undefined ? [] : [match[1]];
  });
  const components = body.flatMap((line, index): SystemComponent[] => {
    const match = COMPONENT_LINE.exec(line);
    const name = match?.[1];
    return name === undefined
      ? []
      : [{ name, record: match?.[2] !== undefined, line: start + index + 2 }];
  });
  return {
    line: start + 1,
    length: body.length + 1,
    labels,
    tree: treeOf(body, start),
    components,
  };
}

function definesComponent(text: string, name: string): boolean {
  return new RegExp(`(?:function|const|class)\\s+${name}\\b`).test(text);
}

function drawsComponent(text: string, name: string): boolean {
  return new RegExp(`<${name}[\\s/>.]`).test(text);
}

// What is wrong with the Tree: it names no component, or none the app's own files draw; null when
// a page draws one it names.
function treeGap(tree: SystemLine, pages: string[]): string | null {
  const names = [...new Set([...tree.text.matchAll(COMPONENT_NAME)].map((match) => match[0]))];
  if (names.length === 0) {
    return "The Tree names no component: write the page as a tree of the parts it draws.";
  }
  const drawn = names.some((name) => pages.some((text) => drawsComponent(text, name)));
  const listed = names.map((name) => `\`${name}\``).join(", ");
  return drawn ? null : `The Tree names no component a page draws: ${listed}.`;
}

// The System section matches the code: its lines are there, it stays a screenful, its Tree names a
// component a page draws, and each component it names is defined in src/ and drawn on a page,
// while every component the app's own src/components/ exports is one it names.
export function checkSystem(system: SystemFacts | null, sources: Map<string, string>): Finding[] {
  const file = "BRIEF.md";
  if (system === null) {
    return [];
  }
  const findings: Finding[] = [];
  const add = (line: number, message: string) =>
    findings.push({ file, line, rule: "system", message });
  for (const label of SYSTEM_LABELS) {
    if (!system.labels.includes(label)) {
      add(system.line, `The System has no "${label}:" line.`);
    }
  }
  if (system.length > SYSTEM_MAX_LINES) {
    add(system.line, `The System runs ${system.length} lines, over ${SYSTEM_MAX_LINES}.`);
  }
  if (system.components.length === 0) {
    add(system.line, "The System names no component: one `- Name: variants and states; why` each.");
  }
  const pages = [...sources].flatMap(([path, text]) => (isTemplatePart(path) ? [] : [text]));
  const { tree } = system;
  if (tree !== null) {
    const gap = treeGap(tree, pages);
    if (gap !== null) {
      add(tree.line, gap);
    }
  }
  const texts = [...sources.values()];
  for (const { name, line } of system.components) {
    if (!texts.some((text) => definesComponent(text, name))) {
      add(line, `\`${name}\` is named in the System but defined nowhere in src/.`);
    } else if (!texts.some((text) => drawsComponent(text, name))) {
      add(line, `\`${name}\` is named in the System but no page draws it.`);
    }
  }
  const named = new Set(system.components.map((component) => component.name));
  for (const [path, text] of sources) {
    if (!path.startsWith(COMPONENTS_DIR) || isTemplatePart(path)) {
      continue;
    }
    for (const match of text.matchAll(EXPORTED_COMPONENT)) {
      const name = match[1];
      if (name !== undefined && !named.has(name)) {
        findings.push({
          file: path,
          line: lineAt(text, match.index),
          rule: "system",
          message: `\`${name}\` is a component the System doesn't name.`,
        });
      }
    }
  }
  return findings;
}
