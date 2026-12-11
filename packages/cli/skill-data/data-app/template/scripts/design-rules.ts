// The craft floor `npm run check:design` holds an app to, read from its source alone: nothing here
// renders the app. Each rule names what it found and the one-line fix.
import ts from "typescript";

import {
  CANDIDATE_LABELS,
  INTERNAL_PLAYBOOKS,
  PLAYBOOK_NAMES,
  candidatesOf,
  isPlaybookName,
  rolledLabel,
} from "./brief";
import type { PlaybookName } from "./brief";

export const FIX = {
  look: "change the seeds in src/look.ts within the rolled candidate, never src/tokens.ts (`visual-design.md`, section 2)",
  manifest:
    "quote the value or use a `>-` block; a colon followed by a space inside a plain value ends it",
  "color-literal":
    "use a var(--app-*) token in CSS or `tokens` in code; a new color is a seed in src/look.ts",
  "nested-card":
    "drop the inner frame: a heading and spacing, or the two regions side by side. A class ending in card, panel or tile reads as a frame, so a plain wrapper is named for what it holds (`visitBody`, not `visitPanel`)",
  emoji: "use words or an inline SVG icon",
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
  "long-list": "page a list or a table at 10 rows, with its count and a pager",
  "chart-settings":
    "give the card `visualizationSettings: chartSettings({ measure, xTitle, yTitle })` from src/charts.ts (`scatterSettings` for a scatter, `boxplotSettings` for a box plot): axis titles in words and the measure in the look's accent",
  "read-only-table":
    "draw a table as a `StaticQuestion` with `visualization: \"table\"` (a plain bar per row is `show_mini_bar` in its `column_settings`); a `<table>` of your own is for rows that carry a button, or cells that draw a component of your own Metabase's table can't",
  "state-button":
    "draw an action as a button in neutral ink, or the one primary decision in `var(--app-primary)`; green and red mark the record's state, never Approve and Reject",
  "pie-phone":
    'draw the pie\'s question as a `row` on a phone, where Metabase clips the pie\'s legend: `const narrow = useNarrow();` and `visualization: narrow ? "row" : "pie"`',
  "action-wiring":
    "run the action from the button or form that does it: `const { execute } = useAction(<action>)` and `await execute({ ... })` in its handler (`data-app-actions`), or delete the action",
  "dashboard-action":
    "give the dashboard's exceptions their action: a table of the rows people decide on, each with its framed Approve or Flag, run through `useAction` (`data-app-actions`)",
  "state-color":
    "fill a chart's series and steps from the look (`tokens.charts`, or `series` names for the hues a category's own name implies), and set a state's words in its ink (`tokens.negativeInk`); a state's fill marks only a small thing: a chip, a dot, a change, a bar in a cell",
  "lone-nav":
    "drop the nav: an app of one page builds no `<nav>`. A nav earns its place from two pages, a link each",
  brief:
    "run `npm run brief -- --playbook <name>` to start BRIEF.md, write the Rut line and five candidate palettes, `npm run roll`, put the rolled palette's seeds in src/look.ts (data-app-ui, references/visual-design.md, section 2), then fill in every line of BRIEF.md",
  system:
    "write BRIEF.md's System before building (data-app-ui, references/visual-design.md, section 3): the intent, the type, space and shape tokens, and one `- Name: variants; states; why` line per component the app builds, each defined in src/components/ and drawn on a page",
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
export const MANIFEST_FILE = "data_app.yaml";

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
// A nav lists two pages or more; one page needs none.
const NAV_MIN_PAGES = 2;
// What a nav's items are: a link or a button.
const NAV_ITEM_TAGS = new Set(["a", "button", "Link", "NavLink", "DataAppLink"]);
// A key that sets a color (`color`, `"waterfall.increase_color"`, `"pie.colors"`), and a state's
// fill given to it: green, amber and red fill only small marks, never a chart or a word.
const COLOR_KEY = /colou?rs?$/i;
const STATE_FILL = /^tokens\.(?:positive|warning|negative)$/;
// State holding how many rows show, as in `const [shown, setShown] = useState(PAGE)`.
const SHOWN_STATE = /^(?:shown|visible|showing|limit|pageSize|rowsShown|visibleCount|shownCount)$/i;
// What earns a table drawn in React: a control on its rows. A component of the app's own in a cell
// counts too, as one Metabase's table can't draw.
const ROW_CONTROL_TAGS = new Set(["button", "input", "select", "textarea", "a", "DataAppLink"]);
const ROW_CONTROL_PROPS = new Set(["onClick", "onChange"]);
// A prop holding how many rows show.
const ROW_PROPS = new Set(["pageSize", "rowsPerPage"]);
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
// Charts every app page shows, and the more a monitor's page needs.
const MIN_CHARTS = 2;
const MONITOR_MIN_CHARTS = 3;
// The template's plumbing and story parts: what they could render counts for no page until a page
// renders them.
const PART_FILES = new Set(["src/ui.tsx", "src/story.tsx"]);
const PAGE_DIR = /^src\/pages\/[^/]+\.tsx$/;
const APP_FILE = "src/App.tsx";

// A component or a class whose name ends in one of these draws a framed box: `<StatTile>`,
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

// The items of a `<nav>`; `null` for any other element.
function navItemsOf(node: JsxNode, source: ts.SourceFile): number | null {
  return tagNameOf(node) === "nav" ? navItemCount(node, source) : null;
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
  const checkRows = (node: ts.Node, rows: number | null, what: string) => {
    if (rows !== null && rows > PAGE_LIMIT) {
      add(node, "long-list", `${what} shows ${rows} rows at once, over ${PAGE_LIMIT}.`);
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
    for (const prop of ROW_PROPS) {
      const rows = attribute(node, prop);
      const rowsValue = rows?.initializer;
      if (rows !== null && rowsValue !== undefined && ts.isJsxExpression(rowsValue)) {
        checkRows(rows, rowCount(rowsValue.expression), `A <${tag}>'s \`${prop}\``);
      }
    }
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
    if (
      ts.isVariableDeclaration(node) &&
      ts.isArrayBindingPattern(node.name) &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText() === "useState"
    ) {
      const state = node.name.elements[0]?.getText() ?? "";
      if (SHOWN_STATE.test(state)) {
        checkRows(node, rowCount(node.initializer.arguments[0]), `A list paged by \`${state}\``);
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
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const facts: PageFacts = { ...NO_FACTS, tags: [] };
  const imports: string[] = [];
  const count = (values: string[]) => {
    facts.charts += values.filter((value) => CHART_VISUALIZATIONS.has(value)).length;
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

// What an internal app holds whatever its playbook: the record a decision is about, drawn by the
// System's `(record)` component, and an action.
function internalGaps(app: PageFacts, system: SystemFacts | null): string[] {
  const drawn = new Set(app.tags);
  const records = system?.components.filter((component) => component.record) ?? [];
  const record = records.some((component) => drawn.has(component.name));
  return [
    ...(record
      ? []
      : ["no record: a component BRIEF.md's System marks `(record)`, drawn on a page"]),
    ...(app.actions > 0 ? [] : ["no action: `useAction` run from a button (`data-app-actions`)"]),
  ];
}

// What each app playbook's page is known by, missing from the app.
function signatureGaps(
  playbook: PlaybookName,
  app: PageFacts,
  system: SystemFacts | null,
): string[] {
  const internal = isInternal(playbook) ? internalGaps(app, system) : [];
  const gaps: Partial<Record<PlaybookName, string[]>> = {
    monitor:
      app.charts >= MONITOR_MIN_CHARTS
        ? []
        : [`${plural(app.charts, "chart")}, under the ${MONITOR_MIN_CHARTS} a monitor shows`],
    "form-tool": app.form ? [] : ["no form: a `<form>` the entry is saved from"],
  };
  return [...(gaps[playbook] ?? []), ...internal];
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
  const chartsOptional = isInternal(playbook);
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
const SYSTEM_LABELS = ["Intent", "Type", "Space", "Shape", "Components"] as const;
// One screenful: past this the System is a spec, not a sketch.
const SYSTEM_MAX_LINES = 30;
// `    - RequestSlip (record): …`: a component the app builds, the record's marked.
const COMPONENT_LINE = /^\s+-\s+([A-Z][A-Za-z0-9]*)(\s+\(record\))?:\s*\S/;
const COMPONENTS_DIR = "src/components/";
const EXPORTED_COMPONENT = /export\s+(?:default\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9]*)/g;

export interface SystemComponent {
  name: string;
  record: boolean;
  line: number;
}

export interface SystemFacts {
  // Where `System:` is in BRIEF.md, and how many lines the section runs to.
  line: number;
  length: number;
  labels: string[];
  components: SystemComponent[];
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
  return { line: start + 1, length: body.length + 1, labels, components };
}

function definesComponent(text: string, name: string): boolean {
  return new RegExp(`(?:function|const|class)\\s+${name}\\b`).test(text);
}

function drawsComponent(text: string, name: string): boolean {
  return new RegExp(`<${name}[\\s/>.]`).test(text);
}

// The System section matches the code: its lines are there, it stays a screenful, and each
// component it names is defined in src/ and drawn on a page, while every component
// src/components/ exports is one it names.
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
    add(system.line, "The System names no component: one `- Name: variants; states; why` each.");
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
    if (!path.startsWith(COMPONENTS_DIR)) {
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
