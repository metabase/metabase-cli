// The craft floor `npm run check:design` holds an app to, read from its source alone: nothing here
// renders the app. Each rule names what it found and the one-line fix.
import ts from "typescript";

import {
  CANDIDATE_LABELS,
  PLAYBOOK_NAMES,
  candidatesOf,
  isPlaybookName,
  rolledLabel,
} from "./brief";
import type { PlaybookName } from "./brief";

export const FIX = {
  "color-literal":
    "use a var(--app-*) token in CSS or `tokens` in code; a new color is a seed in src/look.ts",
  "nested-card":
    "drop the inner frame: a heading and spacing, or the two regions side by side. A class ending in card, panel or tile reads as a frame, so a plain wrapper is named for what it holds (`visitBody`, not `visitPanel`)",
  emoji: "use words, a StatusDot, or an inline SVG icon",
  "raw-id": "join the entity's name in the query and show it through displayName",
  "snake-case": 'write it in sentence case ("Net revenue"), or pass the column through humanize()',
  "fixed-width":
    "size layout with fr, %, minmax(0, …) or max-width; a chart takes its width from ChartFrame",
  "text-heavy":
    "keep a region to its title and one sentence from the data; show the rest as a chart, a list or a figure",
  "transition-all": "name the properties that change: transition: background-color 150ms ease",
  portal: "render the popover inside the app's root element, never into document.body",
  webfont:
    "use the look's system font stack, or bundle the font file with the app: the sandbox's CSP blocks a font from another site",
  "chart-floor":
    'draw at least two Metabase charts on the page: `StaticQuestion` (or `InteractiveQuestion`) on a card with `visualization: "line"`, "bar", "area", "row", "combo" or another chart, never only tables, scalars and lists',
  signature:
    "build the playbook's reference layout around its signature (references/playbook-<name>.md in data-app-ui), or pick the playbook the page you built fits",
  "long-list":
    "page a list or a table at 10 rows: `ListPane`'s or `ActionTable`'s `pageSize` (10 by default), or `usePages(rows, pageSize, label)` from src/ui.tsx for a hand-built table",
  "chart-settings":
    "give the card `visualizationSettings: chartSettings({ measure, xTitle, yTitle })` from src/charts.ts (`scatterSettings` for a scatter, `boxplotSettings` for a box plot): axis titles in words and the measure in the look's accent",
  "read-only-table":
    "draw a table as a `StaticQuestion` with `visualization: \"table\"` (a plain bar per row is `show_mini_bar` in its `column_settings`); an `ActionTable` is for rows that carry `actions`, `bulkActions` or a `Drawer` through `onOpen`, or cells that draw a part Metabase's table can't, such as an `InlineBar` with a `marker`",
  "row-primary":
    "keep a row's actions quiet with the secondary `Button`; the one filled button goes in `bulkActions` or in the row's `Drawer`",
  "pie-phone":
    'draw the pie\'s question as a `row` on a phone, where Metabase clips the pie\'s legend: `const narrow = useNarrow();` and `visualization: narrow ? "row" : "pie"`',
  "action-wiring":
    "run the action from the button or form that does it: `const { execute } = useAction(<action>)` and `await execute({ ... })` in its handler (`data-app-actions`), or delete the action",
  "state-color":
    "fill a chart's series and steps from the look (`tokens.charts`, or `series` names for the hues a category's own name implies), and set a state's words in its ink (`tokens.negativeInk`); a state's fill marks only a `Pill`, a `StatusDot`, a `Delta` or an `InlineBar`",
  "lone-nav":
    "drop the nav: an app of one page has none, so `AppShell` takes no `nav` and the page builds no `<nav>`. A nav earns its place from two pages, a `NavItem` each",
  brief:
    "run `npm run brief -- --playbook <name>` to start BRIEF.md, write the Rut line and five candidate palettes, `npm run roll`, put the rolled palette's seeds in src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md",
} as const;

export type RuleName = keyof typeof FIX;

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

// `FAIL <rule> <file>:<line> <what> Fix: <fix>.`, one line each, so a runner can hand every FAIL
// line back to the agent.
export function formatFinding({ file, line, rule, message }: Finding): string {
  return `FAIL ${rule} ${file}:${line} ${message} Fix: ${FIX[rule]}.`;
}

// Files whose job is to hold the look's colors.
export const TOKEN_FILES = ["src/palette.ts", "src/look.ts", "src/tokens.ts"];

// Wider than this, a fixed width overflows a phone or strands the rest of its row.
export const FIXED_WIDTH_MIN_PX = 320;

// Fixed words in one region past which it reads as a page of text, not an app or a slide.
const DEFAULT_WORD_LIMIT = 60;
const WORD_LIMITS: Record<string, number> = {
  Card: 45,
  Slide: 45,
  Chapter: 220,
};

// Rows on one page of a list or a table: what a reader can weigh at once.
const PAGE_LIMIT = 10;
// Cards a lane, or leads a lead panel, shows before "Show N more".
const SHOW_MORE_LIMIT = 12;
// The parts file holds the parts' defaults, which are caps for every playbook at once.
const PARTS_FILE = "src/ui.tsx";
// A nav lists two pages or more; one page needs none.
const NAV_MIN_PAGES = 2;
// What a nav's items are: the template's part, a link, a button.
const NAV_ITEM_TAGS = new Set(["NavItem", "a", "button", "Link", "NavLink", "DataAppLink"]);
// A key that sets a color (`color`, `"waterfall.increase_color"`, `"pie.colors"`), and a state's
// fill given to it: green, amber and red fill only small marks, never a chart or a word.
const COLOR_KEY = /colou?rs?$/i;
const STATE_FILL = /^tokens\.(?:positive|warning|negative)$/;
// State holding how many rows show, as in `const [shown, setShown] = useState(PAGE)`.
const SHOWN_STATE = /^(?:shown|visible|showing|limit|pageSize|rowsShown|visibleCount|shownCount)$/i;
// The props that give an ActionTable's rows a decision or a drawer.
const ROW_DECISION_PROPS = ["actions", "bulkActions", "onOpen"];
// Parts a table cell draws that Metabase's own table can't, which earn a table drawn in React.
const CUSTOM_CELL_PARTS = new Set([
  "InlineBar",
  "Sparkline",
  "Pill",
  "StatusDot",
  "Delta",
  "Avatar",
  "Swatch",
]);
// A part's prop holding how many rows show, and the cap on it.
const ROW_PROPS: Record<string, number> = { pageSize: PAGE_LIMIT, limit: SHOW_MORE_LIMIT };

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
// A headline number: a KPI tile drawn by Metabase.
const KPI_VISUALIZATIONS = new Set(["scalar", "smartscalar", "gauge", "progress"]);
const QUESTION_TAGS = new Set(["StaticQuestion", "InteractiveQuestion"]);
// A story reads as figures and claims, so it holds no chart floor.
const STORY_PLAYBOOKS = new Set<PlaybookName>(["story-cards", "deck", "long-read"]);
// Internal apps: a list, a record and a decision. They need a record and an action that runs; a
// chart is theirs to add or leave out.
const INTERNAL_PLAYBOOKS = new Set<PlaybookName>(["desk", "form-tool", "board"]);
// The parts that draw the record a decision is about.
const RECORD_PARTS = new Set(["RecordPane", "Receipt", "Comparison"]);
// Charts every app page shows, and the more a monitor's page needs.
const MIN_CHARTS = 2;
const MONITOR_MIN_CHARTS = 3;
// Tiles in a monitor's KPI row.
const MIN_KPIS = 3;
// The template's parts: what they could render counts for no page until a page renders them.
const PART_FILES = new Set(["src/ui.tsx", "src/story.tsx"]);
const PAGE_DIR = /^src\/pages\/[^/]+\.tsx$/;
const APP_FILE = "src/App.tsx";

// Parts drawn as a framed box: one inside another is a card in a card.
const CARD_PARTS = new Set([
  "Panel",
  "LeadPanel",
  "RecordPane",
  "ActionPanel",
  "FormSection",
  "StatStrip",
  "LaneCard",
  "Card",
  "Slide",
]);
// A class name ending in one of these draws a box too: `styles.card`, `styles.storeTile`.
const CARD_CLASS = /(?:^|[-_a-z])(?:card|panel|tile|Card|Panel|Tile)$/;

// Regions whose fixed text is counted together.
const REGION_PARTS = new Set([
  ...CARD_PARTS,
  "Chapter",
  "EmptyState",
  "section",
  "article",
  "aside",
]);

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
const EMOJI = /(?![©®™])\p{Extended_Pictographic}/u;
const RAW_ID_TEXT = /\b[a-z]+_\d+\b/;
const SNAKE_CASE = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/;
const ID_NAME = /^(?:id|.+_id|.+[a-z]Id)$/;
const WEBFONT =
  /@import\s+url\(|fonts\.googleapis|fonts\.gstatic|@font-face[^}]*url\(\s*["']?https?:/;
const TRANSITION_ALL = /transition\s*:\s*["']?all\b/;
const CSS_WIDTH = /(?<![-\w])(width|min-width|flex-basis)\s*:\s*(\d+(?:\.\d+)?)px/g;
const STYLE_WIDTH_KEYS = new Set(["width", "minWidth", "flexBasis"]);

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
  if (CARD_PARTS.has(tagNameOf(node))) {
    return true;
  }
  return classWords(node).some((word) => CARD_CLASS.test(word));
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
  if (ts.isJsxText(node)) {
    return node.text;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
    return node.text;
  }
  return null;
}

// The expression a piece of literal text belongs to: a template's parts belong to the template.
function literalOwner(node: ts.Node): ts.Node {
  if (ts.isTemplateHead(node)) {
    return node.parent;
  }
  if (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
    return node.parent.parent;
  }
  return node;
}

// The text a node puts on the page, or `null` when it is code: a class name, a key, an argument.
function renderedText(node: ts.Node): string | null {
  const text = textOf(node);
  if (text === null) {
    return null;
  }
  if (ts.isJsxText(node) || isRendered(literalOwner(node))) {
    return text;
  }
  return null;
}

// A style value in pixels: `960` or `"960px"`.
function stylePixels(value: ts.Expression): number | null {
  if (ts.isNumericLiteral(value)) {
    return Number(value.text);
  }
  const match = ts.isStringLiteral(value) ? /^(\d+(?:\.\d+)?)px$/.exec(value.text) : null;
  return match ? Number(match[1]) : null;
}

// A card's `visualization: "<chart>"` whose card sets no `visualizationSettings`.
function isDefaultChart(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) || propertyKey(node) !== "visualization") {
    return false;
  }
  const isChart = literalValues(node.initializer).some((value) => CHART_VISUALIZATIONS.has(value));
  const card = node.parent;
  return (
    isChart &&
    ts.isObjectLiteralExpression(card) &&
    !card.properties.some((property) => propertyKey(property) === "visualizationSettings")
  );
}

// A card that is a pie at every width: on a phone Metabase clips its legend to bare percentages.
function isPieOnPhones(node: ts.Node): boolean {
  if (!ts.isPropertyAssignment(node) || propertyKey(node) !== "visualization") {
    return false;
  }
  const values = literalValues(node.initializer);
  return values.includes("pie") && !values.includes("row");
}

function propertyKey(property: ts.ObjectLiteralElementLike): string | null {
  return property.name === undefined ? null : property.name.getText().replace(/["']/g, "");
}

// Whether an ActionTable's `columns` draw nothing but text: an array written in place, or a
// variable declared in the same file. Columns it can't see count as drawing a part.
function columnsArePlain(node: JsxNode, source: ts.SourceFile): boolean {
  const value = attribute(node, "columns")?.initializer;
  if (value === undefined || !ts.isJsxExpression(value) || value.expression === undefined) {
    return false;
  }
  const columns = ts.isIdentifier(value.expression)
    ? declarationOf(source, value.expression.text)
    : value.expression;
  return columns !== null && !drawsPart(columns, CUSTOM_CELL_PARTS);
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
  let total = 0;
  for (const node of nodes) {
    const count = navItemCount(node, source);
    if (count === null) {
      return null;
    }
    total += count;
  }
  return total;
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

// The items of a `<nav>`, or of the `nav` an `AppShell` is given; `null` for any other element.
function navItemsOf(node: JsxNode, source: ts.SourceFile): number | null {
  const tag = tagNameOf(node);
  if (tag === "nav") {
    return navItemCount(node, source);
  }
  const nav = tag === "AppShell" ? attribute(node, "nav")?.initializer : undefined;
  return nav === undefined ? null : navItemCount(nav, source);
}

function drawsPart(node: ts.Node, parts: Set<string>): boolean {
  if (isJsxNode(node) && parts.has(tagNameOf(node))) {
    return true;
  }
  return ts.forEachChild(node, (child) => drawsPart(child, parts)) ?? false;
}

// Whether a JSX value renders a `<Button variant="primary">` anywhere inside it.
function hasPrimaryButton(node: ts.Node): boolean {
  if (isJsxNode(node) && tagNameOf(node) === "Button") {
    const variant = attribute(node, "variant")?.initializer;
    if (variant !== undefined && ts.isStringLiteral(variant) && variant.text === "primary") {
      return true;
    }
  }
  return ts.forEachChild(node, hasPrimaryButton) ?? false;
}

// Every `const NAME = <number>` in the file, so a cap held in a constant is read as its number.
function numericConstants(source: ts.SourceFile): Map<string, number> {
  const constants = new Map<string, number>();
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      ts.isNumericLiteral(node.initializer)
    ) {
      constants.set(node.name.text, Number(node.initializer.text));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return constants;
}

function numberOf(expression: ts.Expression, constants: Map<string, number>): number | null {
  if (ts.isNumericLiteral(expression)) {
    return Number(expression.text);
  }
  return ts.isIdentifier(expression) ? (constants.get(expression.text) ?? null) : null;
}

interface Region {
  tag: string;
  line: number;
  words: number;
}

export function checkSource(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const isTokenFile = TOKEN_FILES.includes(file);
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const regions: Region[] = [];
  const add = (node: ts.Node, rule: RuleName, message: string) =>
    findings.push({ file, line: lineOf(source, node), rule, message });
  const constants = numericConstants(source);
  const rowCount = (expression: ts.Expression | undefined): number | null =>
    expression === undefined ? null : numberOf(expression, constants);
  const checkRows = (node: ts.Node, rows: number | null, cap: number, what: string) => {
    if (file !== PARTS_FILE && rows !== null && rows > cap) {
      add(node, "long-list", `${what} shows ${rows} rows at once, over ${cap}.`);
    }
  };

  function visitText(node: ts.Node, region: Region | null) {
    const raw = textOf(node);
    if (raw === null) {
      return;
    }
    const emoji = EMOJI.exec(raw);
    if (emoji) {
      add(node, "emoji", `Emoji in UI text: "${emoji[0]}".`);
    }
    if (!isTokenFile && COLOR_LITERAL.test(raw)) {
      add(node, "color-literal", `A color literal outside the look: "${raw.trim()}".`);
    }
    if (TRANSITION_ALL.test(raw)) {
      add(node, "transition-all", "A transition on all properties.");
    }
    if (WEBFONT.test(raw)) {
      add(node, "webfont", "A webfont loaded from outside the bundle.");
    }
    const rendered = renderedText(node);
    if (rendered === null) {
      return;
    }
    const rawId = RAW_ID_TEXT.exec(rendered);
    const snake = SNAKE_CASE.exec(rendered);
    if (rawId) {
      add(node, "raw-id", `Shows a raw id: "${rawId[0]}".`);
    } else if (snake) {
      add(node, "snake-case", `A raw column name in UI text: "${snake[0]}".`);
    }
    if (region !== null) {
      region.words += wordCount(rendered);
    }
  }

  function visitJsx(node: JsxNode, cardDepthOwner: string | null) {
    const tag = tagNameOf(node);
    for (const [prop, cap] of Object.entries(ROW_PROPS)) {
      const rows = attribute(node, prop);
      const rowsValue = rows?.initializer;
      if (rows !== null && rowsValue !== undefined && ts.isJsxExpression(rowsValue)) {
        checkRows(rows, rowCount(rowsValue.expression), cap, `A <${tag}>'s \`${prop}\``);
      }
    }
    const actions = attribute(node, "actions");
    if (tag === "ActionTable" && actions !== null && hasPrimaryButton(actions)) {
      add(actions, "row-primary", "A filled button on every row of an <ActionTable>.");
    }
    const decides = ROW_DECISION_PROPS.some((prop) => attribute(node, prop) !== null);
    if (tag === "ActionTable" && !decides && columnsArePlain(node, source)) {
      add(
        node,
        "read-only-table",
        "An <ActionTable> with no decision and no cell Metabase can't draw.",
      );
    }
    const navItems = file === PARTS_FILE ? null : navItemsOf(node, source);
    if (navItems !== null && navItems < NAV_MIN_PAGES) {
      add(node, "lone-nav", `A nav of ${plural(navItems, "page")}, under ${NAV_MIN_PAGES}.`);
    }
    const cardLike = isCardLike(node);
    if (cardLike && cardDepthOwner !== null) {
      add(node, "nested-card", `A <${tag}> inside a <${cardDepthOwner}>: a card in a card.`);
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

  function visit(node: ts.Node, cardOwner: string | null, region: Region | null) {
    if (isJsxNode(node)) {
      visitJsx(node, cardOwner);
      const tag = tagNameOf(node);
      const ownsCard = isCardLike(node) ? tag : cardOwner;
      const ownsRegion = REGION_PARTS.has(tag)
        ? { tag, line: lineOf(source, node), words: 0 }
        : region;
      if (ownsRegion !== region && ownsRegion !== null) {
        regions.push(ownsRegion);
      }
      // A part's props render wherever the part puts them, which may be outside its frame.
      for (const property of attributesOf(node).properties) {
        const spoken = ts.isJsxAttribute(property) && SPOKEN_PROPS.has(property.name.getText());
        visit(property, cardOwner, spoken ? null : ownsRegion);
      }
      const children = ts.isJsxElement(node) ? node.children : [];
      for (const child of children) {
        visit(child, ownsCard, ownsRegion);
      }
      return;
    }
    if (ts.isCallExpression(node) && node.expression.getText().endsWith("createPortal")) {
      const target = node.arguments[1];
      if (target !== undefined && target.getText().startsWith("document.")) {
        add(node, "portal", "A portal into the document, outside the app's tokens.");
      }
    }
    if (isDefaultChart(node)) {
      add(
        node,
        "chart-settings",
        "A chart card with Metabase's default axis titles and series color.",
      );
    }
    if (
      ts.isPropertyAssignment(node) &&
      COLOR_KEY.test(node.name.getText().replace(/["']/g, "")) &&
      STATE_FILL.test(node.initializer.getText())
    ) {
      add(node, "state-color", `A state's fill set as a color: ${node.getText()}.`);
    }
    if (isPieOnPhones(node)) {
      add(node, "pie-phone", "A pie at every width: on a phone its legend loses the names.");
    }
    if (ts.isCallExpression(node) && node.expression.getText() === "usePages") {
      checkRows(node, rowCount(node.arguments[1]), PAGE_LIMIT, "usePages");
    }
    if (
      ts.isVariableDeclaration(node) &&
      ts.isArrayBindingPattern(node.name) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText() === "useState"
    ) {
      const state = node.name.elements[0]?.getText() ?? "";
      if (SHOWN_STATE.test(state)) {
        checkRows(
          node,
          rowCount(node.initializer.arguments[0]),
          PAGE_LIMIT,
          `A list paged by \`${state}\``,
        );
      }
    }
    const name = accessName(node);
    if (name !== null && ID_NAME.test(name) && isRendered(node)) {
      add(node, "raw-id", `Shows a raw id: ${node.getText()}.`);
    }
    visitText(node, region);
    ts.forEachChild(node, (child) => visit(child, cardOwner, region));
  }

  visit(source, null, null);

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
  kpis: number;
  questions: number;
  kpiRow: boolean;
  board: boolean;
  form: boolean;
  record: boolean;
  // `useAction` calls: the actions the app runs.
  actions: number;
}

interface SourceFacts extends PageFacts {
  imports: string[];
}

const NO_FACTS: PageFacts = {
  charts: 0,
  kpis: 0,
  questions: 0,
  kpiRow: false,
  board: false,
  form: false,
  record: false,
  actions: 0,
};

function addFacts(first: PageFacts, second: PageFacts): PageFacts {
  return {
    charts: first.charts + second.charts,
    kpis: first.kpis + second.kpis,
    questions: first.questions + second.questions,
    kpiRow: first.kpiRow || second.kpiRow,
    board: first.board || second.board,
    form: first.form || second.form,
    record: first.record || second.record,
    actions: first.actions + second.actions,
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

function isInsideMap(node: ts.Node): boolean {
  for (let current = node.parent; current !== undefined; current = current.parent) {
    if (
      ts.isCallExpression(current) &&
      ts.isPropertyAccessExpression(current.expression) &&
      current.expression.name.text === "map"
    ) {
      return true;
    }
  }
  return false;
}

// Every `visualization` a card or a chart component is given, the KPI tiles, the questions drawn,
// and the parts that make each playbook's signature.
function sourceFacts(file: string, text: string): SourceFacts {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const facts: PageFacts = { ...NO_FACTS };
  const imports: string[] = [];
  const count = (values: string[]) => {
    facts.charts += values.filter((value) => CHART_VISUALIZATIONS.has(value)).length;
    facts.kpis += values.filter((value) => KPI_VISUALIZATIONS.has(value)).length;
  };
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
    if (
      ts.isPropertyAssignment(node) &&
      node.name.getText().replace(/["']/g, "") === "visualization"
    ) {
      count(literalValues(node.initializer));
    }
    if (ts.isJsxAttribute(node) && node.name.getText() === "visualization" && node.initializer) {
      count(literalValues(node.initializer));
    }
    if (isJsxNode(node)) {
      const tag = tagNameOf(node);
      if (QUESTION_TAGS.has(tag.split(".")[0])) {
        facts.questions += 1;
      }
      if (tag === "Stat") {
        facts.kpis += 1;
        facts.kpiRow ||= isInsideMap(node);
      }
      facts.kpiRow ||= tag === "StatStrip";
      facts.board ||= tag === "Board" || tag === "Lane";
      facts.form ||= tag === "ToolForm" || tag === "ActionPanel" || tag === "form";
      facts.record ||= RECORD_PARTS.has(tag);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { ...facts, kpiRow: facts.kpiRow || facts.kpis >= MIN_KPIS, imports };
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

// What an internal app holds whatever its playbook: the record a decision is about, and an action.
function internalGaps(app: PageFacts): string[] {
  return [
    ...(app.record ? [] : ["no record: a `RecordPane`, a `Receipt` or a `Comparison`"]),
    ...(app.actions > 0 ? [] : ["no action: `useAction` run from a button (`data-app-actions`)"]),
  ];
}

// What each app playbook's page is known by, missing from the app.
function signatureGaps(playbook: PlaybookName, app: PageFacts): string[] {
  const internal = INTERNAL_PLAYBOOKS.has(playbook) ? internalGaps(app) : [];
  const gaps: Partial<Record<PlaybookName, string[]>> = {
    monitor: [
      ...(app.kpiRow ? [] : [`no KPI row: ${MIN_KPIS} or more \`Stat\`s or KPI questions`]),
      ...(app.charts >= MONITOR_MIN_CHARTS
        ? []
        : [`${plural(app.charts, "chart")}, under the ${MONITOR_MIN_CHARTS} a monitor shows`]),
    ],
    board: app.board ? [] : ["no lanes: a `Board` of `Lane`s"],
    "form-tool": app.form ? [] : ["no form: a `ToolForm`, an `ActionPanel` or a `<form>`"],
  };
  return [...(gaps[playbook] ?? []), ...internal];
}

// The floor and the signature, read across the app's files: a dashboard's every page draws two
// Metabase charts or more, and the app holds its playbook's signature. The playbook is the one
// BRIEF.md's `Playbook:` line names; without it a page is held to the dashboard's floor. An internal
// app's signature asks for a record and an action instead of charts; a story holds neither.
export function checkApp(sources: Map<string, string>, playbook: PlaybookName | null): Finding[] {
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
  const chartsOptional = playbook !== null && INTERNAL_PLAYBOOKS.has(playbook);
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
  const gaps = signatureGaps(playbook, app);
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

export function checkCss(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  const lines = stripCssComments(text).split("\n");
  lines.forEach((line, index) => {
    const at = { file, line: index + 1 };
    if (COLOR_LITERAL.test(line)) {
      findings.push({ ...at, rule: "color-literal", message: "A color literal outside the look." });
    }
    if (TRANSITION_ALL.test(line)) {
      findings.push({ ...at, rule: "transition-all", message: "A transition on all properties." });
    }
    if (WEBFONT.test(line)) {
      findings.push({
        ...at,
        rule: "webfont",
        message: "A webfont loaded from outside the bundle.",
      });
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
  return findings;
}

// `<the user's request, in one line>`, never a component such as `<LeadPanel>`.
const PLACEHOLDER = /<(?=[a-z0-9])[^<>=\n]*\s[^<>=\n]*>/;
// The name src/look.ts ships with, before a look is picked.
const STARTER_LOOK = "starter";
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
  "Rut",
  "Palettes",
  "Roll",
  "Look",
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
export interface LookNames {
  name: string;
  accent: string;
}

// BRIEF.md: written by `npm run brief`, every line there and filled, a known playbook alone on its
// line, two or more compositions, and the look src/look.ts holds, by name and accent.
export function checkBrief(text: string | null, { name: lookName, accent }: LookNames): Finding[] {
  const file = "BRIEF.md";
  const starter = lookName === STARTER_LOOK;
  const findings: Finding[] = starter
    ? [
        {
          file: "src/look.ts",
          line: 1,
          rule: "brief",
          message: "The starter look: src/look.ts still holds the template's seeds.",
        },
      ]
    : [];
  if (text === null) {
    return [...findings, { file, line: 1, rule: "brief", message: "BRIEF.md is missing." }];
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
  if (playbookAt > 0 && !isPlaybookName(valueOf("Playbook"))) {
    brief(playbookAt, `The Playbook line isn't exactly one of ${PLAYBOOK_NAMES.join(", ")}.`);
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
  if (lookAt > 0 && !starter && !valueOf("Look").includes(lookName)) {
    brief(lookAt, `The Look line doesn't name "${lookName}", the look in src/look.ts.`);
  }
  if (lookAt > 0 && !starter && !valueOf("Look").toUpperCase().includes(accent.toUpperCase())) {
    brief(lookAt, `The Look line doesn't give the accent ${accent}, the one in src/look.ts.`);
  }
  const candidates = candidatesOf(text);
  if (candidates.length < CANDIDATE_LABELS.length) {
    brief(
      labelLine("Palettes") || 1,
      `${candidates.length} of ${CANDIDATE_LABELS.length} candidate palettes: write P1 to P5, each from its own reading of the subject.`,
    );
  }
  const rollAt = labelLine("Roll");
  const rolled = rolledLabel(text);
  const built = candidates.find((candidate) => candidate.label === rolled);
  if (rollAt > 0 && rolled === null) {
    brief(rollAt, "No roll: run `npm run roll` once the five candidates are written.");
  }
  if (built !== undefined && !starter && !built.line.toUpperCase().includes(accent.toUpperCase())) {
    brief(
      rollAt,
      `src/look.ts's accent ${accent} isn't in the rolled ${built.label}: build that palette.`,
    );
  }
  if (rolled !== null && lookAt > 0 && !valueOf("Look").includes(rolled)) {
    brief(lookAt, `The Look line doesn't name the rolled ${rolled}.`);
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
