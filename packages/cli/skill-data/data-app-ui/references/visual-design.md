<!-- Adapted from Impeccable and Anthropic's frontend-design skill (Apache-2.0) and Hallmark (MIT): see NOTICE-visual-design.md beside this skill. -->

# Visual design for a data app

A data app is a custom interface for data, not a dashboard. It is one of two things:

- **An app**: people come back to it to do a job, such as reviewing refunds, watching accounts for trouble, moving requests along or logging an entry.
- **A story**: people read it from start to end, or present it, such as a year in review, a board deck or a report that explains one change.

**The request's own words win.** Where it names a format, a layout, a visual, an order or a look, build exactly that, and confirm nothing it already says. This guide fills in only what the request leaves open. The data rules (`data-app-ui`, _What the app shows_) hold whatever it says: every figure comes from a query.

**Your harness's design skills.** If your harness has a dataviz or frontend design skill, use it for direction. Metabase charts come first, and this guide's data rules and floor win.

The work, in order: for a request that names no job, three ideas and a pick (section 0), then pick a playbook and its composition (section 1), compose the look (section 2), write the brief and the app's own design system (section 3), build that system and the page from it (section 4) on the floor (section 5 and `data-app-ui`'s _Floor_), then run `npm run check:design` and fix every FAIL (section 6).

## 0. A request with no job: three ideas

A request that names no job, reader or form ("Make me a data app from this database", "build a data app", even with a look such as "in dark theme") gets ideas before a playbook, never a generic dashboard. A request that names any of them (approvals, office managers, a deck, a year in review) skips this section.

1. Profile the data (`data-app-data`): what each table's rows are, the dates and the span they cover, the categories that recur, the measures that move, and the actions the instance has.
2. Write three ideas of different kinds: a tool people act in, built around a row it writes with an action (`data-app-actions`), such as a claim to approve or an account to flag (a Desk or Form-led tool), something people read (Story cards, a Long read or a Deck), and a Monitor of what can go wrong. Each is one line: its kind and playbook, a pitch that names this data ("Expense desk: the 72 pending claims, team by team, approved in one place"), who it's for, and what makes it striking, the one thing a generic dashboard of this data would never show.
3. Ask the user to pick one with the question tool (`AskUserQuestion`): one question, the three ideas as its options, the one you'd build first marked as recommended. When you're told not to ask, or no one can answer, don't stop: build the Monitor idea, to its playbook's guidance, since a dashboard is the one every request can use, and its exceptions still carry the action. An action writes only when its user clicks, so building one needs no one's go-ahead: "no one asked for writes" is no reason to leave the action out, and "data actions are off" is one only once you've read the database's toggle (`data-app-actions`) and no one can turn it on. Whichever idea you build, when the data has rows people decide on, it carries at least one action on them: a monitor's exceptions get their Flag or Approve.
4. Record the three as `BRIEF.md`'s `Ideas:` lines with the pick and its reason (section 3), then pick the picked idea's playbook below. The final message names the three and the one built.

## 1. Pick a playbook

A playbook gives the job, the questions the page answers, a reference layout, an aesthetic direction, and the signature `npm run check:design` verifies. Playbooks come in families: a dashboard people check, an internal app people work in, and a story people read. Start from its reference layout and adapt it to this request. Pick it from the request without stopping to ask, and in your final message tell the user in one line which playbook you built and why ("Built a Monitor: account managers need to spot the accounts in trouble today and flag one").

| Family       | Playbook      | The request …                                                                                    | Reference                            |
| ------------ | ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Dashboard    | Monitor       | says monitor, live, ops, status, health, "at a glance", or asks whether anything is wrong        | `references/playbook-monitor.md`     |
| Internal app | Desk          | names a queue, a review, approve, triage, reconcile or follow up: a decision per item            | `references/playbook-desk.md`        |
| Internal app | Form-led tool | names an entry, a request, a log, submit, a quote or a calculator: one action the app exists for | `references/playbook-form-tool.md`   |
| Internal app | Board         | names stages, statuses, a pipeline or "by status": items moving through steps                    | `references/playbook-board.md`       |
| Story        | Story cards   | says "a year in", recap, highlights, wrapped, or cards to tap through                            | `references/playbook-story-cards.md` |
| Story        | Deck          | says deck, slides, present, a board meeting or speaker notes                                     | `references/playbook-deck.md`        |
| Story        | Long read     | says report, long read, explain, analysis, write-up or chapters                                  | `references/playbook-long-read.md`   |

A dashboard leads with Metabase charts: every page shows at least two, and its lists and tables sit after them. An internal app is built around a list, the picked item's record and a decision: it leads with the work, draws the record as its domain's document, and runs an action; its charts are optional, small and beside the number they explain (`references/layout-blocks.md`). A monitoring request ("a live operations dashboard") is a Monitor, never a Desk. When the request fits two, pick the one whose job the user does most often. When it names no job ("make an app from this data"), build the idea picked in section 0.

Then sketch the reference layout adapted to this request, and a variation that keeps the playbook's signature, and pick the one that fits the job best. Run the mirror test on it: would a neighbouring request get exactly this? If so, name what in this request, rather than habit, decided it, or pick again. Read the playbook you picked:

```bash
mb skills get data-app-ui --full --max-bytes 0 --json \
  | jq -r '.data[0].references[] | select(.path == "references/playbook-monitor.md") | .content'
```

## 2. Compose the look

Compose this app's own palette in `src/look.ts`, by the rules below. A look lends the app its palette, its type and its top bar, never its layout or its controls. Your first idea for a subject is the one every run lands on, so you write five candidates and a die picks the one you build:

1. **Name the rut.** On `BRIEF.md`'s `Rut:` line, write the palette a dashboard of this category would ship (Metabase's blue on grey, a SaaS indigo, an ops screen's navy with a neon) and your own first instinct for this app. Both are out: no candidate may be either.
2. **Write five candidates**, `P1` to `P5` under `Palettes:`, each from a different reading of the subject: the products themselves, the places and their streets, the city at night, the people at work, the brand or its customers. One line each: the reading, then its band and ground, its accent and second as hex, and its type. Each holds every rule below on its own, so any of the five could ship.
3. **Roll.** `npm run roll` picks one at random and writes it on the `Roll:` line. Build that candidate as written, not a safer one or a blend, and never roll again. `npm run check:design` fails a `src/look.ts` whose accent isn't in the rolled line.

Every candidate holds these:

1. **Light or dark from the scene.** Each reading has its own: who uses the app, where, under what light. Let it set `band`: `white`, `light`, `mid` or `dark`. Never pick it from the category ("ops screens are dark") or by habit.
2. **A strategy.** Restrained is the floor for an app: near-neutral grounds and one vivid accent, with color spent on real jobs (the series, the state, the selection, the primary action). Committed is one saturated color owning a region of content, such as a hero number or a story's cards, never the top bar. A grey screen with one accent button is the category's default without its polish, not restraint.
3. **Not guessable.** If someone could guess the palette from the category alone, or from the category plus what you avoided, it is the rut again.
4. **Hue from the reading.** Take the accent's hue from what that reading of the product means to the people who use it. Never from a category reflex: green for money, blue for trust, red for an alert.
5. **Tuned, never stock.** Set the hue, lightness and chroma for this reading. Never copy a swatch from a named palette (Open Color, Tailwind, Material): `npm run test:unit` fails an accent or second that is exactly one of theirs.
6. **The mood lives in the accent and the type, not the ground.** Grounds stay near white or near black: `ground` is `neutral`, which on a light band is paper, #F4F4F2, the near-white to reach for, or `cool`, and only a dark band may lean `warm`. A light ground leaning warm is cream, and `npm run test:unit` fails it. `type` carries the voice: `sans`, `grotesk`, `humanist`, `editorial` (serif headlines), `serif` or `rounded`.
7. **No muddy mid-tones.** A taupe, mushroom, dusty sage or slate accent reads weak: `npm run test:unit` fails an `accent` or `second` at OKLCH lightness 0.45 to 0.72 under chroma 0.10. `second` is a hue that contrasts with the accent's, as vivid.
8. **An internal app is neutral.** A Desk, Form-led tool or Board takes `band: "white"`, a white page with one neutral tint for its fills, the picked row and a `tint` bar, and an `accent` near black for the selection and accent text, at OKLCH lightness under 0.3; its `second` is the one highlight, and `src/tokens.ts` fills the primary button with it, so the one filled button keeps a hue and never reads as a black block. Color is then only state and that highlight. Its five candidates differ in the ground (`neutral` tints #F5F5F3, `cool` a blue-grey), the highlight and the type, and the roll still picks.
9. **Not an AI palette.** Cream with brown, forest green on cream, purple on white, navy and cream with an orange accent, and near-black with one neon accent are what generated apps land on whatever their subject. Use one only when the request names it.

Then write the seeds, every color as `#RRGGBB` (Metabase can't parse `oklch()`), and run `npm run test:unit`. It checks every text color against its ground and fails a cream ground, a stock swatch or a muddy accent; fix the seeds within the rolled candidate, never `src/tokens.ts`.

```ts
export const look: LookSeeds = {
  name: "Night shift", // your own name for it, which the Look line repeats
  band: "dark", // light, mid or dark, from the scene
  ground: "cool", // neutral or cool; warm only on a dark band
  accent: "#3DD6C4", // vivid, from what the product means
  second: "#F2A541", // a contrasting hue, as vivid
  shell: "quiet", // quiet, or tint at most: the top bar is never a saturated fill
  type: "grotesk",
};
```

- `src/tokens.ts` derives everything from the seeds: the grounds, the shell and its text, every text level, the accent ink for accent text, each state's fill, ink and chip, the identity hues, the chart series, the story grounds, the fonts, and `src/theme.ts` the SDK's theme. Each text color is nudged until it reads on its ground.
- **Chart series come from the look**: the accent, the second hue, then shades of each and the accent's neighbours (`tokens.charts`), which Metabase gets through the theme. There is no shared rainbow, so a chart reads as this app's.
- **Green, amber and red are states, and mark small things only**: a chip, a dot, a change, a bar in a cell. They never fill a chart or a button: a breakout by status (approved, pending, rejected) keeps the look's series and names each value in its legend, and a waterfall's steps take the look's first two series. `npm run check:design` fails a state's fill set as a color. A state's fill (`tokens.positive`) draws its mark, its ink (`tokens.positiveInk`) its words, and `tokens.positiveSubtle` the chip under them; `warning` and `negative` take the same three. A light look's warning fill is an amber too light for text, so a state's words always take its ink.
- **Color is never the only code**: a tone has its number or its words beside it, a series its name in the legend or at the line's end, a status dot its label.
- A look the request names, such as a brand color or "dark": write those seeds as named and compose the rest by these rules. Apply only what it names: "our brand red" changes the accent, not the type.
- Never set a color anywhere else. Components read `var(--app-*)`, `var(--font-*)` and `var(--story-*)` in CSS modules (`*.module.css`), or `tokens` in code; `AppRoot` (`src/ui.tsx`) sets them on the root element.
- Load no webfont (a CDN font is a `csp-violation` in the diagnostics feed), write no global selector (`body`, `h1`, `button`: the SDK's components share the page), and keep popovers inside the root element, never `createPortal(…, document.body)`, where they lose the tokens.

## 3. Write the brief

`npm run brief -- --playbook <name>` starts `BRIEF.md` at the app's root: the picks block, one recital of every decision, and the System, this app's own design system. Fill in every `<…>` before writing UI code, and build from it; later changes read it and don't re-pick. Keep each label at the start of its line:

- `Request:` the user's request in one line.
- `Ideas:` `none` when the request names its job, reader or form; otherwise the letter of the idea built, why, and whether it has actions, over the three ideas as lines `A.`, `B.` and `C.` (section 0).
- `Playbook:` its name alone, such as `Playbook: monitor`. Runners read this line.
- `Job:` the job in the request the playbook serves.
- `Compositions:` the playbook's reference layout adapted to this request, and one or two variations that keep its signature, one numbered line each: which charts lead, what sits under them, what the user opens.
- `Pick:` the composition you build, and why it fits this job and this data best.
- `Mirror test:` what in this request, not habit, decided the pick.
- `Signature:` the one object the app is known by, from the playbook: the KPI row over the charts, the list with the record and its decision, the board by stage.
- `Rut:` the category's default palette and your own first instinct, both excluded (section 2).
- `Palettes:` five candidates, `P1` to `P5`, one line each: the reading, its band and ground, its accent and second as hex, and its type.
- `Roll:` written by `npm run roll`: the candidate you build.
- `Look:` the look's name from `src/look.ts` and the rolled candidate (`P3`), then the scene that sets its band, the strategy and any committed region, the accent's hex and what it means, and the second's hex. `npm run check:design` checks that it names the look, its accent and the roll.
- `System:` the app's own small design system (below).
- `Waivers:` each Reflex you waive and why (`data-app-ui`, _Floor_), or `none`.
- `Tell the user:` the line your final message ends with: the playbook you built and why it fits.

### The System

The template ships no layout or presentation components: a kit's parts get taken as they are, and then every app looks like the kit. Each app writes its own small system instead, with intent, and builds it. Write it before any UI code, one screenful at most:

- `Intent:` one line: what the interface should feel like to the person using it, and why. "A quiet ledger a buyer trusts at a glance: the request reads like the slip it came on."
- `Type:`, `Space:` and `Shape:` are the tokens the look leaves open; the look covers colour (section 2). Type: the faces the look's `type` gives, and each size in use with its job. Space: the step and the gaps inside a region, between regions and between sections. Shape: the radii, the one elevation (a hairline border or a soft shadow, never both), and the page's widths.
- `Components:` one line per component the app builds, `- Name: variants; states; why`: its variants (primary and neutral, compact and full), the states it draws (hover, focus, selected, disabled, loading, empty, failed), and the job in this request that needs it. An internal app marks the component that draws the record `(record)`. Name only what earns its place: a desk needs four or five, a monitor three or four.

```
System:
  Intent: a quiet ledger a finance lead trusts at a glance; the claim reads like the receipt it came on.
  Type: the look's humanist; 26 the title, 17 a pane's title, 14 body and rows, 12 labels.
  Space: 4px step; 12 inside a row, 20 inside a pane, 24 between panes.
  Shape: 10px radii; hairline borders, no shadow; a 1480px page, a 640px record.
  Components:
    - ClaimSlip (record): pending, decided; loading, no receipts; the claim as the receipt it came on
    - QueueRow: default, picked, decided; hover, focus; the person over the expense and its age, the amount right
    - CheckLine: pass, warn, stop, pending; each rule the decision rests on, from the record's data
    - DecisionBar: Approve primary and Reject framed, swapped when a check stops it; pending, done, failed
```

Ask of each component: does the job need it, and would a reader know what it does at a glance? `npm run check:design` holds the section to the code: its lines are there, it fits a screen, each component it names is defined in `src/` and drawn on a page, every component `src/components/` exports is named, and an internal app draws its `(record)` component.

## 4. Build the system, then the page

Build each component the System names in `src/components/<Name>.tsx`, styled by a CSS module from the tokens, then compose the page from them, Metabase charts first, in your own grid. `src/ui.tsx` is plumbing, not parts: `AppRoot` (the tokens, the page ground, a reset scoped to the app), `QueryPanel`, `PageNotice` and `Skeleton` for a data region's states, `ChartFrame` for a chart's width, `useNarrow`, and `AppError`. The helpers are `src/format.ts`, `src/periods.ts`, `src/route.ts`, `src/charts.ts` and `src/tones.ts`. A story builds from `src/story.tsx`'s `StoryCards`, `Slides`, `LongRead`, `Figure`, `StoryChart`, `Ranking`, `HourClock` and `Num`, with no top bar, KPI row or grid of panels.

- **Shell.** A top bar, when the app has one, holds the app's name and mark on the left and the page's period alone on the right. It is the page's surface (`shell: "quiet"`, white on a light look) with a hairline under it, the accent only in the app's 26px mark, or at most `tint`: never a full-width saturated fill, which `npm run check:render` fails (`loud-bar`); an internal app may drop it and lead with its title. The mark is a 26px square, radius 8, in `var(--app-mark)`: the accent, or the second hue when the accent is an ink, as the primary button is. It holds a 14px glyph from the data in white (`var(--app-on-mark)`), drawn as inline SVG, such as a chart line: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 10.5 5.5 7l2.5 2.5L12 4" /></svg>`. A cup, a store or a box serves as well; an empty fill or a near-black square does not (`blank-mark`). Text tabs start at two pages (`data-app-ui`, _Pages_), a left nav with counts only past about seven, and `npm run check:design` fails a nav of one page. The current tab is a filled chip, never an underline under a rounded one.
- **Signature.** The object the playbook names and `BRIEF.md` repeats: a monitor's KPI row over its charts, a desk's list beside the record and its decision, a board's lanes beside the picked card, a tool's record over its form.
- **Header.** The page title, and under it one sentence written from the data: "Two accounts need a renewal this week". Build it with `summarySentence` (`src/format.ts`), and hold its line in an `aria-live` region while the queries load, so the sentence is announced when a picker changes it. When the only sentence left would repeat the KPIs, state what the figures cover instead: "Figures for April 2026, from completed orders. Charts by month cover every whole month from December 2024 to April 2026." This sentence is where the period is named, with `formatSpan` for the window; no other line restates it. One secondary action, such as "Export", on the right.
- **Numbers.** A KPI row of 3 or 4 tiles, the ones the job needs, each its value and one line from the data under it: the change ("+4 pt vs last month", toned by `changeTone`), or a status with its tone ("2 below health 60"). A number that is 0 or empty is no tile: it is a clause in the header sentence ("Nothing is out of stock"). When the tiles are measures on one time axis, the row can pick the one the trend under it draws: each tile a button with `aria-pressed`, the row a group named for what the pick drives, the chart's title the picked measure, its `ChartFrame` `shows` the measure, and a tile with no figure saying so in its place. Tiles of unlike things, such as open tickets and an average rating, stay status tiles.
- **Period.** When the numbers are per period, the page shows one at a time: a step back, a `<select>` of every whole period, a step on, alone on the top bar's right (the header's right without a bar), with no label or window line beside it. Its periods are `bucketsIn(completeWindow({ firstDate, lastDate, unit, count: "all" }), unit)`, the dates from a min and max question, so a partial last period never reads as a collapse; `formatBucket` names each. The header sentence names the picked period and the window. A region that ignores the period says so in its note ("All months").
- **The path.** The page's choices, such as the period, the picked measure and a region's toggle, go in the path with `readRoute` and `writeRoute` (`src/route.ts`), so a view can be linked to and survives a reload: `/2026-03/orders/highest`. The data app router carries no query string. A missing or unknown value opens its fallback, and so does a period the data lacks.
- **Tables last.** On a page that reports, a monitor or an overview, the charts come first and the tables after them, at the bottom: an exceptions table, a full-width Metabase table, a list of rows. A ranked table paired with a chart inside a subject's section, such as regions lowest first beside a scatter of regions, is that section's second region. A page whose rows are the work keeps them as its main region: a desk's queue, a board's lanes, a tool's form.
- **Tables and lists.** A table drawn in React is for rows the reader acts on; every other table is a Metabase question. Few columns, three to five: the row's identity in one cell (the name at 600, a line of context under it in the secondary text, 13px: the requester and the item, the age), the figure the reader decides on, right-aligned, and the action last. Codes, ids, second names and dates that only place the row join the identity cell, never a column of their own. A date or a figure never wraps: `white-space: nowrap` and tabular numerals, dates short ("Dec 7", the year only when it differs), and `<time>` and `<data>` already hold both under `AppRoot`. A column too narrow for its date is a column too many. Hierarchy lives in the row: the name and the decided-on figure in the text color, everything else secondary. On a phone a row stacks: identity, figure, action.
- **Region notes.** A region's note says where the reader is: the picked value ("Apr 2026: $167,393"), how to read the chart ("One dot per account"), or that it ignores the period. Never a definition. A choice that changes only one region, such as a ranked list's "Lowest / Highest" flipping its question's `orderBy`, sits in that region's head as two or three buttons with `aria-pressed`.
- **Actions** sit where the user acts on what they see: on the record, on a row, in a monitor's drill, or as the whole page in a form-led tool. An action looks like a button at a glance: a frame (`--app-border-strong`) or a fill, padding, a radius, a hover and a focus ring, at least 32px tall, and a label that says what happens ("Approve 40 kg"). Text alone is for Undo and "Show more", never a decision. An icon button draws its icon as inline SVG in `currentColor` and names itself with `aria-label`: a 16px chevron is `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>` for back and `M6 3.5 10.5 8 6 12.5` for next; `check:render` fails a button that draws nothing (`blank-icon-button`). One filled button per region, the decision, in `--app-primary`, and a table is one region; its alternative framed in neutral ink. Never Approve in green beside Reject in red: state colors mark the record (a check that fails, an amount over its threshold), never the buttons that change it. When a check stops the item, the safer decision becomes the filled one ("Reject" filled, "Approve anyway" framed). A caption names what runs and what it saves, and after it runs a status line (`role="status"`) says what was decided, with Undo. The accent marks the primary action, the selection and state, nothing else.
- **Visuals.** At least two Metabase charts on every dashboard page; an internal app's charts are optional. A Metabase question (`StaticQuestion` in a `ChartFrame`) for every chart, KPI and table it can draw, bars and lines included; your own SVG from `useMetabaseQuery` rows only for what it can't, such as a 24-hour clock or a receipt (`data-app-ui`, _A Metabase chart or your own_). A sparkline of your own only in a row or a tile, where a chart can't sit. Pick the form from the data: one value is a tile, never a one-bar chart; a series over time is a line; parts of one whole at one moment, at most about 6, may be a pie, and more parts, or parts over time, a stacked or row bar; more than about seven categories is a table or a sorted bar; two measures per entity are a scatter, a measure's spread across entities a box plot, and what moved a total a waterfall (_Which chart_, below).
- **A story** is written in claims: each headline a sentence with its number ("Annual plans outsold monthly in every region after March"), never a topic label. Every number is a `Figure` with its label, period, note and source, or a `Num` in a sentence; one idea per card, slide or chapter.

**Which chart.** A bar or row compares one measure across categories; a line or area follows it over time. Categories named in more than a word or two (accounts, vendors, products) are a `row`: a bar chart turns their labels 45°. Metabase's own `table` of more than 3 columns spans the full width, and on a phone (`useNarrow`) shows its 3 that matter, the rest in `tableColumns`' `hidden`: past the card's edge it cuts columns off. Reach past them when the question is one of these:

| Chart       | Answers                                                                                                                                            | Query                                                                                        | Settings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scatter`   | How two measures relate across entities, and which entities stand apart: orders against average order, per account                                 | Two aggregations, each with a `name`, broken out by the entity                               | `scatterSettings({ x, y, xTitle, yTitle, size })` from `src/charts.ts`; `size` names a third measure that sizes each dot                                                                                                                                                                                                                                                                                                                                                                                                |
| `boxplot`   | How spread out a measure is across entities, per group: account revenue by region, with its median, quartiles and outliers, which an average hides | One aggregation broken out by the group, then by the entity; Metabase computes the quartiles | `boxplotSettings({ measure, xTitle, yTitle })` from `src/charts.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `waterfall` | What moved a total: signed steps, up and down, that add up to it, such as the change in stock by reason                                            | One aggregation that is already signed per step, broken out by the step                      | `"waterfall.show_total": true`, `"waterfall.increase_color": tokens.charts[0]`, `"waterfall.decrease_color": tokens.charts[1]`: the look's own colors, never a state's. A series that only grows, such as revenue by month, is a line                                                                                                                                                                                                                                                                                   |
| `combo`     | Two measures on one axis of time or categories at different scales: orders as bars, average order as a line                                        | Two aggregations, one breakout                                                               | `chartSettings`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `pie`       | How one whole splits at one moment, in at most about 6 parts: sales by product category this month. Metabase draws it as a donut with the total    | One aggregation broken out by the part                                                       | `"pie.colors": seriesColors({ … })` from `src/charts.ts` only when the parts' names imply hues (`{ lime: "green", grape: "purple" }`); otherwise the look's own series. Parts that mean good and bad keep those series too, named in the legend, never a state's colors. Metabase clips its legend's names in a narrow panel, so it takes a full-width panel, and on a phone (`useNarrow`) the same question draws as a `row`. `"pie.dimension"` and `"pie.metric"` name its columns: a released app doesn't guess them |

A scatter ignores column titles on its axes, so without `scatterSettings` they read "Count" and "Average of Net Amount"; a box plot's read "Account → Region" and "Sum of Net Amount" without `boxplotSettings`. For any other chart, check its settings type before you set a key: `rg -n "declare type (Scatter|Boxplot|Waterfall|Funnel|Sankey)VisualizationSettings" -A 12 node_modules/@metabase/embedding-sdk-react/dist/index.d.ts`.

**A map.** Rows with a latitude and a longitude, such as offices, are a pin map: `visualization: "map"` with `"map.type": "pin"` and `"map.latitude_column"` and `"map.longitude_column"` naming the result's columns. The SDK types a map's settings as `column_settings` alone, so the `map.*` keys travel in a typed spread beside `column_settings: {}`. Metabase fits the map to its pins; one pin, or pins spread around the world, takes `"map.center_latitude"`, `"map.center_longitude"` and `"map.zoom"` (it zooms out no further than 2). A pin that opens its place makes the map an `InteractiveQuestion` with `plugins={{ mapQuestionClickActions }}`, which reads the pin's row from `point.data`; a `StaticQuestion` takes no click. Leaflet makes each pin an unnamed tab stop, so a list beside the map opens the same places by keyboard. The first pins take 10 to 15 seconds: the map's panel keeps its height while they load.

**Chart defaults.** Metabase gets these wrong for an app, and `chartSettings` undoes each:

- A measure with no fixed scale over time, such as revenue by month, is a `line` with `fitted: true` (`graph.y_axis.unpin_from_zero`): its axis fits the data. Metabase pins every chart but a scatter to 0, where a 6% change reads flat, and never unpins bars or an area, so it is never bars from $0.
- A short series, under about 6 points, or a deck's or story's headline chart that an audience reads by height, is bars from 0, not a fitted line.
- Money takes `currency: "USD"` (the data's currency): its axis and values read "$170,000", never a bare "170,000".
- A ranking of an average or a rate, such as days to pay per invoice, puts the rows with one or two invoices on top, which tells the reader nothing. Rank by the volume behind it (invoices, then the average beside them), or show the count beside each average so the reader sees which are one-offs.
- A measure on a fixed scale (stars, a 0–100 score, a percentage) takes `scale: [min, max]`, the whole scale, so a tenth of a star reads as the wobble it is.
- 3 to 7 ordered categories that each show their value, such as reviews by star rating, take `labelled: true`: values on the bars and no y axis to repeat them.
- Categories whose names imply a color (fruit, paint finishes, brand lines) take it through `series: { lime: "green", grape: "purple" }`, muted under the accent, the hue names in `CATEGORY_SEEDS` (`src/palette.ts`). Categories with no such meaning keep the look's chart colors.

A key Metabase applies that the installed type leaves out, such as `graph.y_axis.axis_enabled` on a bar, travels in a typed spread, as `src/charts.ts` does, never a cast: `const extra: AxisKeys = { … }; visualizationSettings: { ...extra, ...chartSettings({ … }) }`.

## 5. The floor

Whatever the playbook and the look, every app and story holds these, with the tiered rules in `data-app-ui`'s _Floor_.

**Hierarchy.** One PRIMARY region, first and largest; the rest sized by how much the job needs them. Titles bold, not big: 12, 13, 15, 18 and 28px, 14px body and table text, spacing on a 4px step, 16 to 24px inside a panel. Past the lead (header, KPIs and the chart they drive), group regions by their subject under a section heading named after what they hold ("Regions", "What sold", "Reviews" over review charts, not "Customers"), never by chart type: 48px between sections and 16px between the panels inside one, so the gaps group the page before the headings name it. One gap between every card reads as a plain dashboard. A story's display figures may go far larger.

**Type and numbers.** `font-variant-numeric: tabular-nums` on every number, date and count that compares; numbers right-aligned in tables. Labels and headers in sentence case in the body face. Monospace only for codes, ids and receipts. A reading column stays under 70 characters.

**Color.** The frame is a near-neutral page, white cards on a soft shadow, and the look's top bar; everything else that is colored is content, so a page of grey lists with one accent button is unfinished:

- **State**: a score or status in a chip toned by `toneFor(value, { ok, bad, higherIsBetter })` (`src/tones.ts`), with thresholds the request or the data gives: its words in the state's ink on its subtle fill, or a dot in its fill beside its words.
- **Change**: toned by `changeTone`, green when the measure improves and red when it worsens, so a drop in churn is green.
- **Identity**: a mark whose hue comes from `identityColor(name)`, the same on every page.
- **Data**: the chart series, the accent first and the second hue next, and a story's grounds, which may carry whole cards.
- **Category**: a marker in the chart series beside each row of a list, the same category the same color (`layout-blocks.md`, _List and detail_).

The app's own UI carries the look's color beyond its charts: at least one of category markers, toned status chips, the one filled button in `var(--app-primary)` (the second hue when the accent is an ink), or the accent itself on the picked row, such as its marker; a tint alone is too pale to count. A page whose own UI is all ink and grey reads as unfinished, and its color comes from the look's tokens, never ad hoc. `npm run check:render` fails a view whose own UI, outside Metabase's components and the charts, paints nothing at OKLCH chroma 0.06 or more.

Color is never the only signal: a tone has its number or its words. Elevation once: a border or a soft shadow, never both.

**States.** Every region that loads data has four: a loading state that keeps its height, an empty state that says which kind (no rows yet, none match the filters with a reset, a choice still to make), a plain error with "Try again", and its full state: `QueryPanel` renders them. When every region depends on one query, such as the period list, its failure or emptiness is the page's: say it once with `PageNotice` under the header and draw no regions. The server's message stays in the diagnostics feed. Every chart's region takes an `aria-label` (a `<section aria-label>` names it for `npm run check:render` too) and an `aria-describedby`, its values in words for a screen reader, built from rows the page already reads. Values go through `src/format.ts`, which shows a missing one as "–"; `0` is a value.

**Controls.** Every control has hover, `:focus-visible`, active, selected (`aria-selected`, `aria-current` or `aria-pressed`) and disabled styles, and a target of at least 24 by 24px. Motion only for a change of state, 120 to 200ms, never `transition: all`, and `prefers-reduced-motion` honored.

**Layout.** Widths come from `fr`, `%`, `minmax(0, …)` and `max-width`, never a fixed width wider than a phone; a chart's width from `ChartFrame`. Any grid or flex child of your own gets `min-width: 0`. A table with row buttons or cells Metabase can't draw is your own `<table>`, whose rows stack when narrow or which scrolls inside its region (`overflow-x: auto`); every other table must be a `StaticQuestion`. At 390px everything stacks and nothing overflows the page.

**Words.** Names joined in the query, never ids. Every column name, axis and header humanized ("Net revenue", never `net_revenue`). Buttons say what happens; errors say what failed and what to do. Sentence case, no filler, no exclamation marks.

**Leave out:**

- A card inside a card, and a grid of identical bordered cards as the page's structure.
- In an app: a hero banner, welcome text, a tile reading 0, wells darker than the page under cards, lists or the top bar.
- A small all-caps label above every heading, gradient text, glass and blur, glows, a colored stripe down one side of a box, hard offset shadows.
- Emoji or Unicode glyphs as icons: draw icons as inline SVG.
- Paragraphs of fixed text in an app's region or on a slide: show it as a chart, a list or a figure.
- Sparklines, rings or charts with no query behind them; a "live" or "updated 2 minutes ago" label no query supports.

## 6. Before handoff

Run `npm run check:design` in the app and fix every FAIL until it passes. It reads the source and `BRIEF.md`, and prints `FAIL <rule> <file>:<line>` and the fix for a dashboard page with fewer than two Metabase charts, an app missing its playbook's signature (an internal app's record and action among them), a System that doesn't match the code, a button painted in a state's color, a table of your own with no control on its rows, a color outside the look's files, a card inside a card, emoji, a raw id or `snake_case` label on the page, a fixed width wider than a phone, too much fixed text in one region, `transition: all`, a portal into the document, a webfont, and a brief with a line missing or unfilled.

Then polish what the page drew, which the source can't show, in two rounds at most:

1. With `npm run dev` running, run `npm run check:render` (pass the preview's URL when it isn't `http://localhost:5174/`). It opens the page at 1440px and 390px wide, reads it without clicking anything, and prints `FAIL <rule> <view>` and the fix for: something running past a phone's edge; a chart series in a color the look doesn't hold, which usually means a `measure` that names no result column; Metabase's own axis titles ("Count", "Created At: Month"); an error on the page; a region still loading once the page settled; a list over 25 rows with no pager; in a table the app draws, a figure, date or header that wraps, a row taller than 72px, too many columns, and a button drawn as bare or green or red text; a table above the last chart, unless it is paired with a chart in its section; cards side by side at different heights, and on a monitor a section of one chart or of three side by side; outside a story, a panel at least 240 × 160 on a fill more than 0.06 OKLCH lightness darker than the light ground behind it; three or more clickable rows with no frame, no hairline between them and no fill of their own; a page whose own UI, outside Metabase's components and the charts, shows no color (`no-colour`); a table cut by its card (`table-clipped`); a chart legend cut short with an ellipsis (`legend-truncated`); a page-wide bar at OKLCH chroma 0.08 or more (`loud-bar`); more than one filled button in a table or a card (`filled-buttons`); a button that draws nothing (`blank-icon-button`); a `<select>` the browser still draws (`bare-picker`); and an app mark that is empty or near-black (`blank-mark`). Fix every FAIL.
2. When you can see images, open `.render/desktop.png` and `.render/mobile.png` and check them against: one thing leads the first screen and answers the playbook's question; the page looks like this app's System and look, not a default; are interactive elements obvious at a glance, every action a button you'd click without hovering it first; no date or figure wraps, and no table has a column it could fold into the row's identity; no number shows twice; every chart's labels read, and a trend ends at the last complete period, never a partial one read as a drop; each action's button is in sight and says what it does. Fix what fails.
3. Run `npm run check:render` once more. Stop there, and name anything left in your final message.

Last, end your final message with the brief's "Tell the user" line.
