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

When the request doesn't say, such as "make a data app from this data", ask before planning, in one question with your harness's question tool (`AskUserQuestion` in Claude Code), or in plain text where there is none. Offer the two, each with one line drawn from the data ("An app the team uses to reorder low stock", "A story of how the year went"), your pick first, and ask nothing else in that round. When you can't ask (a non-interactive run), build the app around the one job the data supports best, and say so in your handoff.

## 2. Plan before code

Write a short plan in your working notes, never as a file in the app, and check it against the request before writing code. Don't ask the user to approve it.

**An app.** Who uses it, and the job they come to do. Per screen:

1. The list of things that need attention, sorted by what matters most, the reason each one is on it, and its row range: how many rows on a typical day and at most.
2. The record the user opens from the list, and what helps them decide.
3. The action they take, if the app has one.
4. The sentence under the title, written from the data ("Two stores need a reorder this week"), with any zero as a clause ("Nothing is out of stock").
5. The region that leads, marked PRIMARY, and the rest ranked under it.
6. The default the app refuses, such as "KPI tiles over charts", and one signature move named concretely, such as "health as a tinted pill with a sparkline in every row".
7. One state worth seeing in the data (an overdue order, an account below its health target): it gives the color and the header sentence a job.
8. A text wireframe: regions top to bottom and left to right, each with its job and its states.

**A story.** Who reads it and what they should take away. Then:

1. The format: a long read in chapters, slides, or full-height story cards.
2. Three to seven claims the data supports, each as a headline sentence with its number and the query behind it, in the order that builds the argument.
3. One visual per claim that shows it, a Metabase question wherever one can draw it.
4. The identity (section 5): a palette of 4 to 6 named hex values, the type, and one signature element, all taken from the subject.

## 3. Tokens: one source for the app and its charts

`src/theme.ts` styles only the SDK's charts, and it never reaches your own elements (`data-app-ui`, _Theme_). So every color and font lives once, in `src/tokens.ts`, and the template builds both sides from it:

- `src/tokens.ts` exports `tokens`, the values of an app's look (section 4), and `rootTokenStyle`, the same values as CSS custom properties (`--app-bg`, `--app-accent`, `--font-sans`, …).
- `src/theme.ts` builds `sdkTheme` from `tokens`.
- The root element in `src/App.tsx` spreads `rootTokenStyle` into its `style`. Components read `var(--app-*)` in CSS modules (`*.module.css`). No hex literal appears anywhere else.

To change the look, change the values in `src/tokens.ts`, keeping every key. `npm run test:unit` checks every text color against its ground and that the page and its wells stay apart.

- Write colors in hex or `rgb()`, never `oklch()`: Metabase derives chart hover and tint colors with a library that can't parse it.
- Load no webfont: a font from a CDN shows as a `csp-violation` in the diagnostics feed. Use a font stack (section 5 lists some).
- Write no global selector (`body`, `h1`, `button`, `table`): the app's CSS shares the page with the SDK's components and would restyle them.
- Keep popovers, menus and drawers inside the root element, never `createPortal(…, document.body)`: outside it, they lose the custom properties.

## 4. An app

Something people use at work, again and again: a monitoring dashboard, a desk with a list and a record, a board, or a tool built around a form. Whatever its shape, it has a shell, a header written from the data, the numbers that matter first, a layout made for the task, and actions where the user acts on what they see. The user should know where everything is at a glance, and the data's own news should be the first thing they read.

**Start from the template's shell.** `src/ui.tsx` and `src/ui.module.css` ship the pieces below, styled from `src/tokens.ts`. Keep them for an app and fill them with the request's data. For a story or a requested look, restyle them or drop them.

| Piece            | Components                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------- |
| Shell            | `AppShell` (`layout="topbar"` or `"sidebar"`), `NavItem`, `SearchField`                       |
| Header           | `PageHeader` with `title`, `summary` (`summarySentence` in `src/format.ts`) and `actions`     |
| Headline numbers | `StatStrip` (`variant="tiles"` or `"split"`), `Stat`                                          |
| List and record  | `Workspace`, `ListPane` (`limit`), `ListRow` (`mark`, `badge`), `RecordPane`, `FactGrid`      |
| Action           | `ActionPanel`, `Field`, `Button`                                                              |
| Data panels      | `PanelGrid`, `Panel`, `QueryPanel`, `ChartFrame`, `ScrollArea`                                |
| Color in content | `Pill` with `toneFor` (`src/tones.ts`), `Delta`, `StatusDot`, `Avatar`, `Swatch`, `Sparkline` |
| Small pieces     | `EmptyState`, `Skeleton`                                                                      |

**Structure.**

- **Shell.** The app's name beside a mark in the accent, then text tabs for 2 to 4 pages (`data-app-ui`, _Pages_), or a left nav with counts for more. A search field when the list is long.
- **Header.** The page title, and under it one sentence written from the data: "Two stores need a reorder this week", "3 orders don't match their invoice. Biggest gap: Leo Brandt was never billed $46.90." Build it from query results with `summarySentence`, and leave it out while they load. One secondary action, such as "Export", on the right.
- **Headline tiles.** Only the 3 to 5 numbers the job needs: a label, the number, and one line under it from the data: a `Delta` for a change ("+4 pt vs last quarter"), or a status with its `tone` ("2 below health 60"). A number that is 0 or empty is no tile (`Stat` renders nothing): it is a clause in the header sentence ("Nothing is out of stock").
- **A layout shaped by the task.** Review work (approve, reconcile, follow up) gets a list beside the open record. Monitoring gets a dashboard grid made for its users: the panel that answers the main question first and largest, the rest sized by importance, and a drill from any panel into the rows behind it. A board groups items by status; a form-led tool puts the form first. Pick from the request, never by habit.
- **List and record.** Each row shows a mark (`Avatar` for a person or company, `Swatch` for a store or product, `StatusDot` for a state), the name, one plain-words reason it is on the list, its score or status as a tinted `Pill`, and its key number; the selected row is a white card on the grey well. `ListPane` shows 25 rows, then "Show N more". The open record (`RecordPane`) shows, in order: its header with a status pill, why it is on the list, 4 to 6 `facts`, a `trend`, and then the action.
- **Action.** Wherever the user acts on what they see: on the record, on a row, or on a dashboard panel. A panel titled with the action's name, its inputs, and one `primary` button whose label says what happens ("Save renewal proposal", "Mark approved"). A caption under it names what runs and what it saves. A second choice ("Mark denied", "Skip") is a `secondary` button.
- **Visuals in the record.** The `trend` is a small Metabase question (`StaticQuestion` in a `ChartFrame`, about 120px high), bars and lines included; draw your own only what Metabase can't, such as a receipt in monospace or a timeline (`data-app-ui`, _A Metabase chart or your own_). A `Sparkline` from a query's rows fits where a Metabase chart can't sit: in a row or a tile. A checklist of criteria met is a list of `StatusDot`s, not a chart.

**Density.** 14px body and table text; 12, 14, 17, 20 and 28px sizes. Titles bold, not big. Spacing on a 4px step: 16 to 24px inside a panel.

## 5. A story

A story has an identity of its own, taken from its subject, and every number in it is live.

**Format.**

- **Long read.** A title bar with the story's name and the reading time, a progress bar along the top, a contents rail of chapters on the left at desktop width, and one claim per section.
- **Slides.** One headline number per slide, a slide counter, arrow keys on the deck's own element, and speaker notes beside or under each slide when the user asks for a deck.
- **Story cards.** Full-height cards in a row, one at a time in focus, with segment progress at the top of each, as in a year-in-review.

**Identity.** Work it out from the subject before writing code, then write it into `src/tokens.ts`, keeping every key it has:

- **Palette.** 4 to 6 named hex values from the subject's world: the night sky and a star's gold for the solar system, a tea shop's cream, brown sugar and matcha for boba. A dark ground when the subject calls for it, never by habit. Fill all 8 `charts` slots from it, distinct enough to tell apart.
- **Type.** A display face and a body face, from stacks the reader's machine has: serif `Charter, "Iowan Old Style", "Palatino Linotype", Georgia, serif`; a grotesk headline in `system-ui` at weight 800 with tight tracking (`-0.02em`); rounded `ui-rounded, "SF Pro Rounded", system-ui, sans-serif`; humanist `"Avenir Next", Avenir, "Segoe UI", system-ui, sans-serif`.
- **One signature element.** A starfield behind the long read, a waveform on the first card, a receipt edge on a shop story. Spend boldness there and keep the rest quiet.

**Writing.**

- Each headline is a claim with its number: "Matcha outsold taro in every store after March." Never a topic label such as "Sales overview".
- Numbers inside sentences come from queries and are set off in the accent or with a dotted underline. A small source badge names the metric or table under each visual ("Metric · Net revenue").
- One idea per section, slide or card. Body text stays under 70ch wide, with a little more line height for serif.

**Visuals.** Each claim gets the visual that shows it best: a Metabase question (`StaticQuestion`) wherever one can draw it, bars and lines included, and SVG from `useMetabaseQuery` rows only where it can't, such as a 24-hour clock or a figure to scale (`data-app-ui`, _A Metabase chart or your own_). In your own SVG, label marks directly and keep scales honest. Caption the source under every visual. A big number with a small label is right on a story card or a slide.

## 6. Shared rules

**Type and numbers.** `font-variant-numeric: tabular-nums` on every number, date and count that compares. Right-align numbers in tables. Labels and table headers are sentence case in the body face; all caps only for a story's chapter label. Monospace only for codes, ids and receipts.

**Color.** A grey screen with one accent is the category default, not restraint. An app's frame stays quiet in two layers, a white page and grey wells (`bg` and `surfaceSubtle`, never one tint for both), and may take a subject color on the rail or top bar (`shell`, with `onShell` text). The accent comes from the subject (a boba shop's taro, matcha or brown sugar) or the brand, set in the `subject` block at the top of `src/tokens.ts`, and marks the app's mark, selection, focus and the first chart series; the one primary button stays black. Everything else that is colored is content:

- **State**: a score or status in a `Pill` toned by `toneFor(value, { ok, bad, higherIsBetter })`, with thresholds the request or the data gives (`data-app-ui`, _What the app shows_), and a `StatusDot` beside its words.
- **Change**: a `Delta`, green when the measure improves and red when it worsens, so a drop in churn is green.
- **Identity**: an `Avatar` or `Swatch` whose hue comes from the entity's name, the same on every page.
- **Data**: the chart series, and the tinted fill of a `Sparkline`.

Color is never the only signal: a tone has its number or words. Contrast: 4.5:1 for text under 24px; 3:1 for large numbers, input borders and focus rings. Elevation once: a border or a soft shadow, never both. A story's palette may carry the whole screen.

**Dark.** In a dark design, make `accentSubtle` and `accentSubtleLight` dark tints (`data-app-ui`'s light-tint rule is for a light page), set `colorScheme: "dark"` on the root element, and lighten the chart colors until each reaches 3:1 on the surface. Text `#E8EAED` or warmer, never `#fff`; ground never `#000`.

**States.** Every panel has a loading state (a skeleton that keeps the content's height), an empty state that says which kind (no rows yet, none match the filters with "Reset filters", a choice still to make), an error, and its full state: `QueryPanel` renders them. Its error is a plain sentence and "Try again" (`onRetry={refetch}`), and the server's message stays in the diagnostics feed, never on the page. Format values through `src/format.ts`, which shows a missing one as "–"; `0` is a value.

**Controls.** Every control has hover, `:focus-visible`, active, selected (`aria-selected` or `aria-current`) and disabled styles, and a target of at least 24 by 24px. Keyboard handlers go on the app's own elements. Motion only for a change of state, 120 to 200ms, never `transition: all`, and honor `prefers-reduced-motion`.

**Words.** Humanize every column name, axis and header ("Net revenue", never `net_revenue`). Buttons say what happens. Errors say what failed and what to do. Sentence case, no filler, no exclamation marks.

## 7. A requested look

A named look replaces the values in `src/tokens.ts` and may change four things: the type (a font stack, still with no webfont), the palette, the density, and one signature element, such as a pixel-art frame or a terminal-style number strip. Controls stay standard: tables stay tables, buttons look pressable, filters look like filters. The SDK theme comes from the same tokens, so its charts stay readable on the look's ground. Apply only what the request names: "our brand red" changes the accent, not the type.

## 8. Leave out

- A grid of identical bordered cards as the page's structure; a card inside a card; a small all-caps label above every heading.
- In an app: a hero banner, welcome text, a huge number with a gradient, a tile reading 0, or a page tinted to match its wells.
- Gradient text, glass and blur, glows, a colored stripe down one side of a box, hard offset shadows.
- Emoji or Unicode glyphs as icons: draw icons as inline SVG.
- A violet accent or a purple-to-blue gradient, unless the subject brings it.
- Sparklines, rings or charts with no query behind them; a "live" or "updated 2 minutes ago" label no query supports.

## 9. Before handoff

Search `src/` and fix what turns up: a hex color outside `src/tokens.ts` (`rg -n '#[0-9a-fA-F]{3,8}\b' src -g '!tokens.ts'`), `oklch(`, `transition: all`, `createPortal`, and an `@import` or `<link>` of a font. Then check in the preview, at 1280px and 390px wide: the first screen says what matters without scrolling, nothing overflows the page (`document.documentElement.scrollWidth <= innerWidth`), and every chart's labels read clearly on their ground. Check the data too: every panel shows data, never a spinner, error text or `null`; trends end at the last complete period; no name repeats in a list or breakdown.
