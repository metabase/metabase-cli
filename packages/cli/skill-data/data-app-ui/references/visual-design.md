<!-- Adapted from Impeccable and Anthropic's frontend-design skill, both Apache-2.0: see NOTICE-visual-design.md beside this skill. -->

# Visual design for a data app

A data app is a custom interface for data, not a dashboard. It is one of two things:

- **An app**: people come back to it to do a job, such as reviewing refunds, preparing renewals, reordering stock or looking a customer up.
- **A story**: people read it from start to end, or present it, such as a year in review, a board deck or a report that explains one change.

**The request's own words win.** Where it names a format, a layout, a visual, an order or a look, build exactly that, and confirm nothing it already says. This guide fills in only what the request leaves open. The data rules (`data-app-ui`, _What the app shows_) hold whatever it says: every figure comes from a query.

## 1. App or story

Most requests say which one they want:

- **App.** The request names a job, a team or an action: "a tool", "a desk", "a queue", "track", "approve", "triage", "manage", "for the support team".
- **Story.** The request names a reading or a telling: "a report", "a long read", "a season review", "a year in", "a deck", "slides", "cards I tap through", "explain".

When the request doesn't say, such as "make a data app from this data", ask before planning, in one question with your harness's question tool (`AskUserQuestion` in Claude Code), or in plain text where there is none. Offer the two, each with one line drawn from the data:

- An app the team uses to do a job, such as reordering low stock.
- A story people read, such as how the year went.

Put your pick first, and ask nothing else in that round. When you can't ask (a non-interactive run), build the app around the one job the data supports best, and say so in your handoff.

## 2. Plan before code

Write a short plan in your working notes, never as a file in the app, and check it against the request before writing code. Don't ask the user to approve it.

**An app.** Who uses it, and the job they come to do. Per screen:

1. The list of things that need attention, sorted by what matters most, and the reason each one is on it.
2. The record the user opens from the list, and what helps them decide.
3. The action they take, if the app has one.
4. The sentence under the title, written from the data ("Two stores need a reorder this week").
5. A text wireframe: regions top to bottom and left to right, each with its job and its states.

**A story.** Who reads it and what they should take away. Then:

1. The format: a long read in chapters, slides, or full-height story cards.
2. Three to seven claims the data supports, each as a headline sentence with its number and the query behind it, in the order that builds the argument.
3. One visual per claim, made to show that claim.
4. The identity (section 5): a palette of 4 to 6 named hex values, the type, and one signature element, all taken from the subject.

## 3. Tokens: one source for the app and its charts

`src/theme.ts` styles only the SDK's charts, and it never reaches your own elements (`data-app-ui`, _Theme_). So every color and font lives once, in `src/tokens.ts`, and both sides are built from it:

- `src/tokens.ts` exports `tokens` (section 4 or 5 has the values) and `rootTokenStyle`, the same values as CSS custom properties.
- `src/theme.ts` builds `sdkTheme` from `tokens`.
- The root element spreads `rootTokenStyle` into its `style`. Components read `var(--app-*)` in CSS modules (`*.module.css`). No hex literal appears anywhere else.

`src/tokens.ts` ends with:

```ts
export const rootTokenStyle = {
  "--font-sans": tokens.fontSans,
  "--font-display": tokens.fontDisplay,
  "--font-mono": tokens.fontMono,
  "--radius-control": tokens.radiusControl,
  "--radius-panel": tokens.radiusPanel,
  "--app-bg": tokens.bg,
  "--app-surface": tokens.surface,
  "--app-surface-subtle": tokens.surfaceSubtle,
  "--app-surface-hover": tokens.surfaceHover,
  "--app-border": tokens.border,
  "--app-border-strong": tokens.borderStrong,
  "--app-text": tokens.text,
  "--app-text-secondary": tokens.textSecondary,
  "--app-primary": tokens.primary,
  "--app-on-primary": tokens.onPrimary,
  "--app-accent": tokens.accent,
  "--app-accent-strong": tokens.accentStrong,
  "--app-accent-subtle": tokens.accentSubtle,
  "--app-positive": tokens.positive,
  "--app-negative": tokens.negative,
  "--app-warning": tokens.warning,
} as CSSProperties;
```

`src/theme.ts`, keeping the export name `src/index.tsx` imports:

```ts
import type { MetabaseTheme } from "@metabase/embedding-sdk-react";
import { tokens } from "./tokens";

export const sdkTheme: MetabaseTheme = {
  fontFamily: tokens.fontSans,
  colors: {
    brand: tokens.accent,
    "brand-hover": tokens.accentSubtle,
    "brand-hover-light": tokens.accentSubtleLight,
    "text-primary": tokens.text,
    "text-secondary": tokens.textSecondary,
    "text-tertiary": tokens.textSecondary,
    "text-hover": tokens.text,
    background: tokens.surface,
    "background-secondary": tokens.surface,
    border: tokens.border,
    focus: tokens.accentStrong,
    positive: tokens.positive,
    negative: tokens.negative,
    charts: [...tokens.charts],
  },
};
```

- Write colors in hex or `rgb()`, never `oklch()`: Metabase derives chart hover and tint colors with a library that can't parse it.
- Load no webfont: a font from a CDN shows as a `csp-violation` in the diagnostics feed. Use a font stack (section 5 lists some).
- Write no global selector (`body`, `h1`, `button`, `table`): the app's CSS shares the page with the SDK's components and would restyle them.
- Keep popovers, menus and drawers inside the root element, never `createPortal(…, document.body)`: outside it, they lose the custom properties.

## 4. An app

A calm working surface: the user should know where everything is at a glance, and the data's own news should be the first thing they read.

**Look.** Start from these values, all checked for contrast. Change the accent when the user names a brand color.

```ts
import type { CSSProperties } from "react";

export const tokens = {
  fontSans:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  fontDisplay: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  radiusControl: "8px",
  radiusPanel: "16px",

  bg: "#F4F3F1", // warm grey frame and wells
  surface: "#FFFFFF", // panels, the selected list row
  surfaceSubtle: "#EFEEEB", // headline tiles, list wells, inactive controls
  surfaceHover: "#F8F7F5",
  border: "#E6E4E0",
  borderStrong: "#8A867F", // input outlines, 3.3:1

  text: "#1C1B1A",
  textSecondary: "#67645E",

  primary: "#1C1B1A", // the one filled button per region
  onPrimary: "#FFFFFF",
  accent: "#2F6FDB", // the selected tab, focus, chart series 1
  accentStrong: "#2560C2", // links and accent text, 5.1:1 or more on every surface
  accentSubtle: "#E6EEFC", // selected tab and row tint, with `text` on it
  accentSubtleLight: "#F3F6FD",

  positive: "#2E7A3C",
  negative: "#B8432F",
  warning: "#8F6500",

  charts: ["#2F6FDB", "#D46F26", "#17917F", "#D6455D", "#8661C9", "#B08712", "#2B8FC4", "#6F8A2E"],
};
```

**Structure.**

- **Shell.** The app's name beside a small mark, then text tabs for 2 to 4 pages (`data-app-ui`, _Pages_), or a left nav with counts for more. A search field when the list is long.
- **Header.** The page title, and under it one sentence written from the data: "Two stores need a reorder this week", "3 orders don't match their invoice. Biggest gap: Leo Brandt was never billed $46.90." Build it from query results, and leave it out while they load. One secondary action, such as "Export", on the right.
- **Headline tiles.** Only the 3 to 5 numbers the job needs, on filled `surfaceSubtle` tiles with no border: a label, the number, and one line under it from the data, colored only when it is a status ("2 below target" in `negative`, "+4 pt vs last quarter" in `positive`).
- **List and record.** The list sits on a `surfaceSubtle` well. Each row shows the name, one plain-words reason it is on the list, and its key number; the selected row is a white `surface` card. A score or status is a small tinted pill with its number. People and companies get an initials avatar colored from `charts`. The open record shows its header with a status pill, why it is on the list, one small visual made for it, and then the action.
- **Action.** A panel titled with the action's name, its inputs, and one full-width `primary` button whose label says what happens ("Save renewal proposal", "Mark approved"). A caption under it names what runs and what it saves. A second choice ("Mark denied", "Skip") is a white button with a border.
- **Visuals made for the record.** Prefer a visual that makes the one point the record needs over a general chart: ordered beside invoiced with the difference in `negative`, a receipt in monospace, a week of bars with today in the accent, a checklist of criteria met. A breakdown or a trend the user explores is a Metabase chart (`data-app-ui`, _A Metabase chart or your own_).

**Density.** 14px body and table text; 12, 14, 17, 20 and 28px sizes. Titles bold, not big. Spacing on a 4px step: 16 to 24px inside a panel.

## 5. A story

A story has an identity of its own, taken from its subject, and every number in it is live.

**Format.**

- **Long read.** A title bar with the story's name and the reading time, a progress bar along the top, a contents rail of chapters on the left at desktop width, and one claim per section.
- **Slides.** One headline number per slide, a slide counter, arrow keys on the deck's own element, and speaker notes beside or under each slide when the user asks for a deck.
- **Story cards.** Full-height cards in a row, one at a time in focus, with segment progress at the top of each, as in a year-in-review.

**Identity.** Work it out from the subject before writing code, then write it into `src/tokens.ts` with every key section 4's example has:

- **Palette.** 4 to 6 named hex values from the subject's world: the night sky and a star's gold for the solar system, a tea shop's cream, brown sugar and matcha for boba. A dark ground when the subject calls for it, never by habit. Fill all 8 `charts` slots from it, distinct enough to tell apart.
- **Type.** A display face and a body face, from stacks the reader's machine has:
  - Serif: `Charter, "Iowan Old Style", "Palatino Linotype", Georgia, serif`
  - Grotesk headline: `system-ui` at weight 800 with tight tracking (`-0.02em`)
  - Rounded: `ui-rounded, "SF Pro Rounded", system-ui, sans-serif`
  - Humanist sans: `"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif`
- **One signature element.** A starfield behind the long read, a waveform on the first card, a receipt edge on a shop story. Spend boldness there and keep the rest quiet.

**Writing.**

- Each headline is a claim with its number: "Matcha outsold taro in every store after March." Never a topic label such as "Sales overview".
- Numbers inside sentences come from queries and are set off in the accent or with a dotted underline. A small source badge names the metric or table under each visual ("Metric · Net revenue").
- One idea per section, slide or card. Body text stays under 70ch wide, with a little more line height for serif.

**Visuals.** Each claim gets the visual that shows it best, drawn from `useMetabaseQuery` rows in SVG: a 24-hour clock for listening by hour, bars to scale, a ranked list with album art for top songs. Label marks directly rather than through a legend, keep scales honest, and caption the source. A big number with a small label is right on a story card or a slide.

## 6. Shared rules

**Type and numbers.** `font-variant-numeric: tabular-nums` on every number, date and count that compares. Right-align numbers in tables. Labels and table headers are sentence case in the body face; all caps only for a story's chapter label. Monospace only for codes, ids and receipts.

**Color.** Neutrals carry most of an app; a story's palette may carry the whole screen. Status colors only for a status or change the data defines, with a text label. Contrast: 4.5:1 for text under 24px; 3:1 for large numbers, input borders and focus rings. Elevation once: a border or a soft shadow, never both.

**Dark.** In a dark design, make `accentSubtle` and `accentSubtleLight` dark tints (`data-app-ui`'s light-tint rule is for a light page), set `colorScheme: "dark"` on the root element, and lighten the chart colors until each reaches 3:1 on the surface. Text `#E8EAED` or warmer, never `#fff`; ground never `#000`.

**States.** Every panel has a loading state (a skeleton in the content's shape that keeps its height), an empty state (one line on what is missing, and "Reset filters" when a filter is on), an error (`errorComponent` for SDK questions, an inline message for a `useMetabaseQuery` panel), and its full state. A `null` measure shows "–"; `0` is a value.

**Controls.** Every control has hover, `:focus-visible`, active, selected (`aria-selected` or `aria-current`) and disabled styles, and a target of at least 24 by 24px. Keyboard handlers go on the app's own elements. Motion only for a change of state, 120 to 200ms, never `transition: all`, and honor `prefers-reduced-motion`.

**Words.** Humanize every column name, axis and header ("Net revenue", never `net_revenue`). Buttons say what happens. Errors say what failed and what to do. Sentence case, no filler, no exclamation marks.

## 7. A requested look

A named look replaces section 4's or section 5's values and may change four things: the type (a font stack, still with no webfont), the palette, the density, and one signature element, such as a pixel-art frame or a terminal-style number strip. Controls stay standard: tables stay tables, buttons look pressable, filters look like filters. The SDK theme comes from the same tokens, so its charts stay readable on the look's ground. Apply only what the request names: "our brand red" changes the accent, not the type.

## 8. Leave out

- A grid of identical bordered cards as the page's structure; a card inside a card.
- In an app: a hero banner, welcome text, or a huge number with a gradient.
- A small all-caps label above every heading.
- Gradient text, glass and blur, glows, a colored stripe down one side of a box, hard offset shadows.
- Emoji or Unicode glyphs as icons: draw icons as inline SVG.
- A violet accent or a purple-to-blue gradient, unless the subject brings it.
- Sparklines, rings or charts with no query behind them; a "live" or "updated 2 minutes ago" label no query supports.

## 9. Before handoff

Search `src/` and fix what turns up: a hex color outside `src/tokens.ts` (`rg -n '#[0-9a-fA-F]{3,8}\b' src -g '!tokens.ts'`), `oklch(`, `transition: all`, `createPortal`, and an `@import` or `<link>` of a font. Then check in the preview, at 1280px and 375px wide: the first screen says what matters without scrolling, nothing overflows the page, and every chart's labels read clearly on their ground.
