<!-- Adapted from Impeccable and Anthropic's frontend-design skill (Apache-2.0) and Hallmark (MIT): see NOTICE-visual-design.md beside this skill. -->

# Visual design for a data app

A data app is a custom interface for data, not a dashboard. It is one of two things:

- **An app**: people come back to it to do a job, such as reviewing refunds, watching accounts for trouble, moving requests along or logging an entry.
- **A story**: people read it from start to end, or present it, such as a year in review, a board deck or a report that explains one change.

**The request's own words win.** Where it names a format, a layout, a visual, an order or a look, build exactly that, and confirm nothing it already says. This guide fills in only what the request leaves open. The data rules (`data-app-ui`, _What the app shows_) hold whatever it says: every figure comes from a query.

**Your harness's design skills.** If your harness has a dataviz or frontend design skill, use it for direction. Metabase charts come first, and this guide's data rules and floor win.

A request that names no job starts at section 0; every other starts at section 1.

## 0. A request with no job: three ideas

A request that names no job, reader or form ("Make me a data app from this database", "build a data app", even with a look such as "in dark theme") gets ideas before a playbook, never a generic dashboard. A request that names any of them (approvals, office managers, a deck, a year in review) skips this section.

1. Profile the data (`data-app-data`): what each table's rows are, the dates and the span they cover, the categories that recur, the measures that move, and the actions the instance has.
2. Write three ideas of different kinds: a tool people act in, built around a row it writes with an action (`data-app-actions`), such as a claim to approve or an account to flag (a Desk or Form-led tool), something people read (Story cards, a Long read or a Deck), and a Monitor of what can go wrong. Each is one line: its kind and playbook, a pitch that names this data ("Expense desk: the 72 pending claims, team by team, approved in one place"), who it's for, and what makes it striking, the one thing a generic dashboard of this data would never show.
3. Ask the user to pick one with the question tool (`AskUserQuestion`): one question, the three ideas as its options, the one you'd build first marked as recommended. When you're told not to ask, or no one can answer, don't stop: build the Monitor idea, to its playbook's guidance, since a dashboard is the one every request can use, and its exceptions still carry the action. An action writes only when its user clicks, so building one needs no one's go-ahead: "no one asked for writes" is no reason to leave the action out, and "data actions are off" is one only once you've read the database's toggle (`data-app-actions`) and no one can turn it on. Whichever idea you build, when the data has rows people decide on, it carries at least one action on them: a monitor's exceptions get their Flag or Approve.
4. Record the three as `BRIEF.md`'s `Ideas:` lines with the pick and its reason (section 3), then pick the picked idea's playbook below. The final message names the three and the one built.

## 1. Pick a playbook

A playbook gives the job, the questions the page answers, what makes such a page work, one default way to build it, and the signature `npm run check:design` verifies. It is a default, not a script: with a stronger idea of the page that does the job, build that, and with no playbook at all, `npm run brief -- --playbook none`; the floor holds either way. Playbooks come in families: a dashboard people check, an internal app people work in, and a story people read.

| Family       | Playbook      | The request …                                                                                    | Reference                            |
| ------------ | ------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Dashboard    | Monitor       | says monitor, live, ops, status, health, "at a glance", or asks whether anything is wrong        | `references/playbook-monitor.md`     |
| Internal app | Desk          | names a queue, a review, approve, triage, reconcile or follow up: a decision per item            | `references/playbook-desk.md`        |
| Internal app | Form-led tool | names an entry, a request, a log, submit, a quote or a calculator: one action the app exists for | `references/playbook-form-tool.md`   |
| Internal app | Board         | names stages, statuses, a pipeline or "by status": items moving through steps                    | `references/playbook-board.md`       |
| Story        | Story cards   | says "a year in", recap, highlights, wrapped, or cards to tap through                            | `references/playbook-story-cards.md` |
| Story        | Deck          | says deck, slides, present, a board meeting or speaker notes                                     | `references/playbook-deck.md`        |
| Story        | Long read     | says report, long read, explain, analysis, write-up or chapters                                  | `references/playbook-long-read.md`   |

A dashboard leads with Metabase charts: every page shows at least two, and its lists and tables sit after them. An internal app is built around a list, the picked item's record and a decision: it leads with the work, draws the record as its domain's document, and runs an action; its charts are optional, small and beside the number they explain (`Chart` size `spark`, `references/components.md`). A monitoring request ("a live operations dashboard") is a Monitor, never a Desk. When the request fits two, pick the one whose job the user does most often. When it names no job ("make an app from this data"), build the idea picked in section 0.

Then sketch two or three compositions for this job and data, the playbook's default adapted among them or not, and pick the one that fits the job best. Run the mirror test on it: would a neighbouring request get exactly this? If so, name what in this request, rather than habit, decided it, or pick again. Read the playbook you picked:

```bash
mb skills get data-app-ui --full --max-bytes 0 --json \
  | jq -r '.data[0].references[] | select(.path == "references/playbook-monitor.md") | .content'
```

## 2. The instance's look

The app's colors and font are the Metabase instance's, so it reads as part of the Metabase it runs in: `npm run brief` writes them into `src/look.ts` from the instance's whitelabel colors and font, read once and handed in as `--instance` (`SKILL.md`, _Visual design_, step 2), and keeps the read in `BRIEF.md`'s `Instance:` line. Whatever the instance sets none of is Metabase's own. The look is data: never edit `src/look.ts` or `src/kit/tokens.ts`. `npm run check:design` fails a `src/look.ts` that differs from the look the Instance line gives, and `npm run brief` writes it again. The playbook, the composition and the System give the app its character, not its colors.

- **The brand is the accent** (`var(--app-accent)`): the selection, a picked item, the app's mark, the one filled button (`var(--app-primary)`) and the first chart series. It fills a shape as it is, however pale, under whichever ink reads on it (`var(--app-on-primary)`, `var(--app-on-accent)`); text, links and focus rings take it deepened until it reads (`var(--app-accent-ink)`). Without a brand it is Metabase's blue, `#509EE3`, and its text and filled button take the deeper `#3B75A7`. Most of the screen is neutral.
- **The chart series** (`tokens.charts`): the brand, then the instance's chart colors in their order, then Metabase's (`#509EE3`, `#88BF4D`, `#A989C5`, `#EF8C8C`, `#F9D45C`, `#F2A86F`, `#98D9D9`, `#7172AD`) for the slots left. Metabase gets them through the theme, and `valueColors` hands them to a breakout's values in that order.
- **Light grounds and slate text**, Metabase's: white panels on a near-white page, `#F9F9FA`, with `#DCDFE0` hairlines; text `#2F3C45`, and `#656F76` for secondary labels. No dark theme, gradient, texture or tinted page.
- **The font**: the instance's, else Lato, which the app loads from the instance so it draws on every page, a Metabase component or not. Headings are bold rather than large.
- `src/kit/tokens.ts` derives the rest: the fill inside a panel, the selected row's tint (`var(--app-accent-subtle)`) and a row's hover (`var(--app-accent-hover)`), the strong border, the primary's hover, each state's fill, ink and chip, the identity hues, the story grounds, and `src/kit/theme.ts` the SDK's theme.
- **Green, amber and red are states, and mark small things only**: a chip, a dot, a change, a bar in a cell. They never fill a chart or a button: a waterfall's steps take the look's first two series. `npm run check:design` fails a state's fill set as a color. A state's fill (`tokens.positive`) draws its mark, its ink (`tokens.positiveInk`) its words, and `tokens.positiveSubtle` the chip under them; `warning` and `negative` take the same three. A light look's warning fill is an amber too light for text, so a state's words always take its ink.
- **Color is never the only code**: a tone has its number or its words beside it, a series its name in the legend or at the line's end, a status dot its label.
- A brand the request names goes in the same way, as the instance's would: `--instance '{"application-colors":{"brand":"#RRGGBB"}}'`.
- Load no webfont (a CDN font is a `csp-violation` in the diagnostics feed), write no global selector (`body`, `h1`, `button`: the SDK's components share the page), and keep popovers inside the root element, never `createPortal(…, document.body)`, where they lose the tokens.

<!-- requires: whitelabelLook -->

Lato and the instance's own font files load from the instance, and the app's root element declares them for the whole page, the SDK's components included. Any other font Metabase ships draws where the SDK has loaded it, and Lato where it hasn't.

<!-- /requires -->

## 3. Write the brief

`npm run brief -- --playbook <name or none> --instance <look>` (section 2) starts `BRIEF.md` at the app's root: the picks block, one recital of every decision, and the System, this app's own design system. Fill in every `<…>` before writing UI code, and build from it; later changes read it and don't re-pick. Keep each label at the start of its line:

- `Request:` the user's request in one line.
- `Ideas:` `none` when the request names its job, reader or form; otherwise the letter of the idea built, why, and whether it has actions, over the three ideas as lines `A.`, `B.` and `C.` (section 0).
- `Playbook:` its name alone, such as `Playbook: monitor`. Runners read this line.
- `Job:` the job in the request the playbook serves.
- `Compositions:` the playbook's tree adapted to this request, and one or two variations that keep its signature, one numbered line each: which charts lead, what sits under them, what the user opens.
- `Pick:` the composition you build, and why it fits this job and this data best.
- `Mirror test:` what in this request, not habit, decided the pick.
- `Signature:` the one object the app is known by, from the playbook: the KPI row over the charts, the list with the record and its decision, the board by stage.
- `Instance:` the instance read, as `npm run brief` writes it. Leave it as it is: `src/look.ts` is written from it.
- `Look:` the look's name and accent, as `npm run brief` writes them, then where the brand goes in this app: the primary action, the selection, the first series. `npm run check:design` checks that it names the look and its accent.
- `System:` how this app composes the design system (below).
- `Waivers:` each Reflex you waive and why (`data-app-ui`, _Floor_), or `none`.
- `Tell the user:` the line your final message ends with: the playbook you built and why it fits ("Built a Monitor: account managers need to spot the accounts in trouble today and flag one").

### The System

The template ships a vocabulary: the shadcn/ui primitives in `src/components/ui`, and the data-app parts built from them in `src/components/app` (`references/components.md`), all in the instance's look. The System says what this app draws, its parts the template's or its own, one screenful at most:

- `Intent:` one line: what the interface should feel like to the person using it, and why. "A quiet ledger a buyer trusts at a glance: the request reads like the slip it came on."
- `Tree:` the page as a tree of the parts it draws, with the variants that matter, for example: `AppShell › PageHeader › KpiRow(4 KpiTile) › Lead(PageHeader, KpiRow(4 KpiTile), ChartCard › Chart(trend)) › Section(pair: ChartCard, ChartCard) › Section(stack: DataTable)`.
- `Components:` one line per component the page draws, `- Name: the variants and states this app uses; why the job needs it`. An internal app marks the component that draws the record `(record)`. A part of the app's own, such as a board's lane, a story's card or a hero figure, is built in `src/components/` from the primitives and the scales, and named here like the rest.

```
System:
  Intent: a quiet ledger a finance lead trusts at a glance; the claim reads like the receipt it came on.
  Tree: AppShell(hairline, full) › PageHeader › DeskPanes(QueueList, RecordPane, DecisionPane)
  Components:
    - RecordPane (record): the claim as its Receipt, with the employee's note; loading
    - QueueList: Pending · Decided, a pager past 10; QueueItem marked by team
    - DecisionPane: Checklist of 4 rules; Approve filled, Reject framed, swapped when a rule stops it
```

Ask of each component: does the job need it, and would a reader know what it does at a glance? `npm run check:design` holds the section to the code: its lines are there, it fits a screen, each component it names is defined in `src/` and drawn on a page, every component of the app's own in `src/components/` is named, and an internal app draws its `(record)` component.

## 4. Build the page

Build the page from the System's tree, Metabase charts first. The template's parts (`import { … } from "@/components/app"`) hold their own spacing, type, states and phone layout, so one used as it is needs no styling, and a card wrapped round one makes a card in a card. Lay out the page with Tailwind classes from the scales in `src/index.css` and Tailwind's own steps (`grid gap-region md:grid-cols-3`); a value in brackets belongs in a part of your own, never a page file. `src/kit/ui.tsx` is plumbing: `AppRoot` (the tokens, the page ground, a reset scoped to the app), `QueryPanel`, `PageNotice` and `Skeleton` for a data region's states, `ChartFrame`, `useNarrow`, and `AppError`. The helpers are `src/kit/format.ts`, `src/kit/periods.ts`, `src/kit/route.ts`, `src/kit/charts.ts` and `src/kit/tones.ts`.

- **Shell.** A top bar (`AppShell` draws one): the app's name and its mark, and the page's period alone on the right. Its mark is an inline SVG of the data's subject (a chart line, a cup, a store, a box), drawn in the mark's ink; never an empty fill (`blank-mark`). Text tabs start at two pages (`data-app-ui`, _Pages_), a left nav with counts only past about seven, and `npm run check:design` fails a nav of one page; tabs are the `Tabs` primitive.
- **Signature.** The object the playbook names and `BRIEF.md` repeats: a monitor's KPI row over its charts, a desk's list beside the record and its decision, a board's lanes beside the picked card, a tool's record over its form.
- **Header.** The page title (`PageHeader` draws one), and under it one sentence written from the data: "Two accounts need a renewal this week". Build it with `summarySentence` (`src/kit/format.ts`), `null` while the queries load; it is announced when a picker changes it. When the only sentence left would repeat the KPIs, state what the figures cover instead: "Figures for April 2026, from completed orders. Charts by month cover every whole month from December 2024 to April 2026." This sentence is where the period is named, with `formatSpan` for the window; no other line restates it. One secondary action, such as "Export", on the right.
- **Numbers.** A row of 3 or 4 headline numbers (`KpiRow` of `KpiTile`s), the ones the job needs, each its value and one line from the data under it: the change ("+4 pt vs last month", toned by `changeTone`), or a status with its tone ("2 below health 60"). A number that is 0 or empty is no tile: it is a clause in the header sentence ("Nothing is out of stock").
- **Period.** When the numbers are per period, the page shows one at a time in a period picker (`PeriodPicker`, back · period · next, since the sandbox blocks a dropdown), with no label or window line beside it. Its periods are `bucketsIn(completeWindow({ firstDate, lastDate, unit, count: "all" }), unit)`, the dates from a min and max question, so a partial last period never reads as a collapse; `formatBucket` names each. A region that ignores the period says so in its note ("All months").
- **The path.** The page's choices, such as the period, the picked measure and a region's toggle, go in the path with `readRoute` and `writeRoute` (`src/kit/route.ts`), so a view can be linked to and survives a reload: `/2026-03/orders/highest`. The data app router carries no query string. A missing or unknown value opens its fallback, and so does a period the data lacks.
- **Tables last.** On a page that reports, a monitor or an overview, the charts come first and the tables after them, at the bottom: an exceptions table, a full-width Metabase table, a list of rows. A ranked table paired with a chart inside a subject's section, such as regions lowest first beside a scatter of regions, is that section's second region. A page whose rows are the work keeps them as its main region: a desk's queue, a board's lanes, a tool's form.
- **Region notes.** A region's note says where the reader is: the picked value ("Apr 2026: $167,393"), how to read the chart ("One dot per account"), or that it ignores the period. Never a definition. A choice that changes only one region, such as a ranked list's "Lowest / Highest" flipping its question's `orderBy`, is a `SegmentedControl` in its card's `control`.
- **Actions** sit where the user acts on what they see: on the record, on a row, in a monitor's drill, or as the whole page in a form-led tool. An action is a button (`Button` from `@/components/ui/button`): `default` filled for the one decision in a region, `outline` framed, `ghost` for a second verb; in a table a `RowAction`, in a desk the `DecisionPane`. Its label says what happens ("Approve 40 kg"). Text alone is for Undo and "Show more", never a decision. An icon button draws its icon as inline SVG in `currentColor` and names itself with `aria-label`; `check:render` fails a button that draws nothing (`blank-icon-button`).
- **Visuals.** A sparkline of your own only in a row or a tile, where a chart can't sit, and one value is a tile, never a one-bar chart; every other form comes from the data (_Which chart_, below).

**Which chart.** A bar or row compares one measure across categories, and more than about seven of them are a sorted bar or a table; a line or area follows it over time. Categories named in more than a word or two (accounts, vendors, products) are a `row`: a bar chart turns their labels 45°. Metabase's own `table` of more than 3 columns spans the full width, and on a phone (`useNarrow`) shows its 3 that matter, the rest in `tableColumns`' `hidden`: past the card's edge it cuts columns off. Reach past them when the question is one of these:

| Chart       | Answers                                                                                                                                            | Query                                                                                        | Settings                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scatter`   | How two measures relate across entities, and which entities stand apart: orders against average order, per account                                 | Two aggregations, each with a `name`, broken out by the entity                               | `scatterSettings({ x, y, xTitle, yTitle, size })` from `src/kit/charts.ts`; `size` names a third measure that sizes each dot; `currency: { x: "USD" }` reads a money axis as money                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `boxplot`   | How spread out a measure is across entities, per group: account revenue by region, with its median, quartiles and outliers, which an average hides | One aggregation broken out by the group, then by the entity; Metabase computes the quartiles | `boxplotSettings({ measure, xTitle, yTitle })` from `src/kit/charts.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `waterfall` | What moved a total: signed steps, up and down, that add up to it, such as the change in stock by reason                                            | One aggregation that is already signed per step, broken out by the step                      | `"waterfall.show_total": true`, `"waterfall.increase_color": tokens.charts[0]`, `"waterfall.decrease_color": tokens.charts[1]`: the look's own colors, never a state's. A series that only grows, such as revenue by month, is a line                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `combo`     | Two measures on one axis of time or categories at different scales: orders as bars, average order as a line                                        | Two aggregations, one breakout                                                               | `chartSettings`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `pie`       | How one whole splits at one moment, in at most about 6 parts: sales by product category this month. Metabase draws it as a donut with the total    | One aggregation broken out by the part                                                       | `"pie.colors": valueColors(["active", "paused", "closed"])` (`src/kit/charts.ts`), a hue of the look per part, or `tokens.hues` where the parts' names imply hues (`{ lime: tokens.hues.green, grape: tokens.hues.purple }`). Parts that mean good and bad take the look's colors too, named in the legend, never a state's colors. Metabase clips its legend's names in a narrow panel, so it takes a `ChartCard` in a `pair` beside a narrow chart, or a `Split` beside a `Legend` of its parts with its own legend off (`"pie.show_legend": false`), never a full-width panel, and on a phone (`useNarrow`) the same question draws as a `row`. `"pie.dimension"` and `"pie.metric"` name its columns: a released app doesn't guess them |

A scatter ignores column titles on its axes, so without `scatterSettings` they read "Count" and "Average of Net Amount"; a box plot's read "Account → Region" and "Sum of Net Amount" without `boxplotSettings`. For any other chart, check its settings type before you set a key: `rg -n "declare type (Scatter|Boxplot|Waterfall|Funnel|Sankey)VisualizationSettings" -A 12 node_modules/@metabase/embedding-sdk-react/dist/index.d.ts`.

**A map.** Rows with a latitude and a longitude, such as offices, are a pin map: `visualization: "map"` with `"map.type": "pin"` and `"map.latitude_column"` and `"map.longitude_column"` naming the result's columns. The SDK types a map's settings as `column_settings` alone, so the `map.*` keys travel in a typed spread beside `column_settings: {}`. Metabase fits the map to its pins; one pin, or pins spread around the world, takes `"map.center_latitude"`, `"map.center_longitude"` and `"map.zoom"` (it zooms out no further than 2). A pin that opens its place makes the map an `InteractiveQuestion` with `plugins={{ mapQuestionClickActions }}`, which reads the pin's row from `point.data`; a `StaticQuestion` takes no click. Leaflet makes each pin an unnamed tab stop, so a list beside the map opens the same places by keyboard. The first pins take 10 to 15 seconds: the map's panel keeps its height while they load.

**Chart defaults.** Metabase gets these wrong for an app, and `chartSettings` undoes each:

- A measure with no fixed scale over time, such as revenue by month, is a `line` with `fitted: true` (`graph.y_axis.unpin_from_zero`): its axis fits the data. Metabase pins every chart but a scatter to 0, where a 6% change reads flat, and never unpins bars or an area, so it is never bars from $0.
- A short series, under about 6 points, or a deck's or story's headline chart that an audience reads by height, is bars from 0, not a fitted line.
- A ranking of an average or a rate, such as days to pay per invoice, puts the rows with one or two invoices on top, which tells the reader nothing. Rank by the volume behind it (invoices, then the average beside them), or show the count beside each average so the reader sees which are one-offs.
- A measure on a fixed scale (stars, a 0–100 score, a percentage) takes `scale: [min, max]`, the whole scale, so a tenth of a star reads as the wobble it is.
- 3 to 7 ordered categories that each show their value, such as reviews by star rating, take `labelled: true`: values on the bars and no y axis to repeat them.

A key Metabase applies that the installed type leaves out, such as `graph.y_axis.axis_enabled` on a bar, travels in a typed spread, as `src/kit/charts.ts` does, never a cast: `const extra: AxisKeys = { … }; visualizationSettings: { ...extra, ...chartSettings({ … }) }`.

## 5. Craft

What makes any page read well, whatever the playbook. The part every app must hold is `data-app-ui`'s _Floor_, which the checks enforce; the rest here is craft to follow unless a better idea for this page says otherwise.

**Hierarchy.** One PRIMARY region, first and largest; the rest sized by how much the job needs them. Titles bold, not big: the type scale's names, never a size of your own. Past the lead (header, KPIs and the chart they drive), group regions by their subject under a heading named after what they hold (`Section`) ("Regions", "What sold", "Reviews" over review charts, not "Customers"), never by chart type, so the gaps group the page before the headings name it. One gap between every card reads as a plain dashboard.

**Type and numbers.** `font-variant-numeric: tabular-nums` on every number, date and count that compares; numbers right-aligned in tables. Labels and headers in sentence case in the body face. Monospace only for codes, ids and receipts. A reading column stays under 70 characters.

**Color.** The frame is a near-neutral page, white cards on a soft shadow, and the look's top bar; everything else that is colored is content, so a page of grey lists with one accent button is unfinished:

- **State**: a score or status in a chip toned by `toneFor(value, { ok, bad, higherIsBetter })` (`src/kit/tones.ts`), with thresholds the request or the data gives: its words in the state's ink on its subtle fill, or a dot in its fill beside its words.
- **Change**: toned by `changeTone`, green when the measure improves and red when it worsens, so a drop in churn is green.
- **Identity**: a mark whose hue comes from `identityColor(name)`, the same on every page.
- **Data**: the chart series in the look's order, the brand first, and a story's grounds, which may carry whole cards.
- **Category**: a marker in the chart series beside each row of a list, the same category the same color (`QueueItem`'s `marker`).

The app's own UI carries the look's color beyond its charts: at least one of category markers, toned status chips, the one filled button in `var(--app-primary)`, or the accent itself on the picked row, such as its marker; a tint alone is too pale to count. A page whose own UI is all ink and grey reads as unfinished, and its color comes from the look's tokens, never ad hoc. `npm run check:render` fails a view whose own UI, outside Metabase's components and the charts, paints nothing at OKLCH chroma 0.06 or more.

**States.** Every region that loads data has four: a loading state that keeps its height, an empty state that says which kind (no rows yet, none match the filters with a reset, a choice still to make), a plain error with "Try again", and its full state: `QueryPanel` renders them. When every region depends on one query, such as the period list, its failure or emptiness is the page's: say it once with `PageNotice` under the header and draw no regions. The server's message stays in the diagnostics feed. Every chart's region takes an `aria-label` (a `<section aria-label>` names it for `npm run check:render` too) and an `aria-describedby`, its values in words for a screen reader, built from rows the page already reads. Values go through `src/kit/format.ts`, which shows a missing one as "–"; `0` is a value.

**Controls.** Every control has hover, `:focus-visible`, active, selected (`aria-selected`, `aria-current` or `aria-pressed`) and disabled styles, and a target big enough to tap: the primitives and components have them, so a control of your own starts from a primitive. Motion only for a change of state, 120 to 200ms, never `transition: all`, and `prefers-reduced-motion` honored.

**Words.** Buttons say what happens; errors say what failed and what to do. Sentence case, no filler, no exclamation marks.

**Leave out:**

- In an app: a hero banner, welcome text, a tile reading 0, wells darker than the page under cards, lists or the top bar.
- A small all-caps label above every heading, gradient text, glass and blur, glows, a colored stripe down one side of a box, hard offset shadows.
- Paragraphs of fixed text in an app's region or on a slide: show it as a chart, a list or a figure.

## 6. Before handoff

Run `npm run check:design` in the app and fix every FAIL until it passes. It reads the source and `BRIEF.md`, and prints `FAIL <rule> <file>:<line>` and the fix for a dashboard page with fewer than two Metabase charts, an app missing its playbook's signature (an internal app's record and action among them), a System that doesn't match the code, a button painted in a state's color, a table of your own with no control on its rows, a look in `src/look.ts` whose colors don't read, a color outside the look's files, a Tailwind arbitrary value outside the components, a raw id on the page, a fixed width wider than a phone, too much fixed text in one region, and a brief with a line missing or unfilled.

Then polish what the page drew, which the source can't show, in two rounds at most:

1. With `npm run dev` running, run `npm run check:render`. It opens the page at the URL `npm run dev` wrote to `.dev-url`, at a desktop's width and a phone's, reads it without clicking anything, and prints `FAIL <rule> <view>` and the fix for: something running past a phone's edge; a chart series in a color the look doesn't hold, which usually means a `measure` that names no result column; Metabase's own axis titles ("Count", "Created At: Month"); an error on the page; a region still loading once the page settled; a list the app draws past 25 rows with no pager; a Metabase table on a page that reports showing more than 10 rows; a table above the last chart, unless it is paired with a chart in its section; outside a story, a dark panel on the light ground (`dark-panel`); a page whose own UI, outside Metabase's components and the charts, shows no color (`no-colour`); a table cut by its card (`table-clipped`); a chart legend cut short with an ellipsis (`legend-truncated`); a loud page-wide bar (`loud-bar`); a button that draws nothing (`blank-icon-button`); and an app mark that is empty or near-black (`blank-mark`). Fix every FAIL.
2. When you can see images, open `.render/desktop.png` and `.render/mobile.png` and check them against: one thing leads the first screen and answers the playbook's question; the page looks like this app's System and look, not a default; are interactive elements obvious at a glance, every action a button you'd click without hovering it first; no date or figure wraps, and no table has a column it could fold into the row's identity; no number shows twice; every chart's labels read, and a trend ends at the last complete period, never a partial one read as a drop; each action's button is in sight and says what it does. Fix what fails.
3. Run `npm run check:render` once more. Stop there, and name anything left in your final message.
