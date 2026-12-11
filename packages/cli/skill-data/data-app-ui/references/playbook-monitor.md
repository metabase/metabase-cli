# Playbook: Monitor

## The job

A page people check to see how things are going and whether anything is wrong, then drill into what is: sales by region, open escalations, slow response times, late invoices, regions behind target.

**Pick it when** the request says monitor, dashboard, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app (Desk). For example:

- "A dashboard for account managers to see how their accounts are doing."
- "A live operations view: sign-ups today, escalations, response times."
- "Show me how the business is going, and which regions need attention."

## Information design

The page answers these, top to bottom:

1. **How are we doing?** The 3 or 4 headline numbers for the period, each with its change from the previous period.
2. **Where is it heading?** The main measure over time.
3. **What drives it?** The measure broken down by the subjects the data holds, such as its regions, its products and its customers, a section for each, each with two charts of different kinds.
4. **What needs attention?** The exceptions, worst first, each with its number against its threshold, and the detail one click away.

## Reference layout

One page, no nav, read top to bottom. At 1440 the content is 1280px wide, centred, with 32px gutters; at 390 it is 358px, with 16px gutters. Below 900px the KPI row goes two by two and every pair of charts stacks.

```
Top bar     [mark] App name                                       ‹ [ Apr 2026 ⌄ ] ›
Header      title · one sentence naming the period and the window the charts cover
KPI row     [ KPI ] [ KPI ] [ KPI ] [ KPI ]     label, value, change; a card picks the trend's measure
Trend       [ the picked measure over time, full width                       ]
Section     Subject one   [ chart ]  [ chart of another kind ]
Section     Subject two   [ chart ]  [ chart of another kind ]
Tables      [ exceptions: worst first, 10 rows ]                  last, after every chart
```

| Region   | At 1440                                                                                                                                                                                                                                                                                                                                | At 390                                                 |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Top bar  | 56px high, sticky, the full width: the app's name on the left (15px/650 beside a 26px mark in the accent, radius 8) and the period picker alone on the right (_A period picker_ in `layout-blocks.md`), required whenever the figures are for one period: "Through Apr 2026" as text is no picker (`missing-picker`). No tabs, no nav. | 16px gutters; the picker shortens to its month.        |
| Header   | The title, and 8px under it one sentence from the data, at most 80 characters a line; 12px over the KPI row.                                                                                                                                                                                                                           | The title at 24px.                                     |
| KPI row  | 3 or 4 cards, `repeat(4, minmax(0, 1fr))` with 16px gaps: about 308px each.                                                                                                                                                                                                                                                            | Two by two, 10px gaps: about 174px each.               |
| Trend    | One card the full width, its chart 260px high.                                                                                                                                                                                                                                                                                         | 220px.                                                 |
| Sections | A head, then two cards side by side, `minmax(0, 1fr) minmax(0, 1fr)` with 16px gaps: about 632px each. Charts 240 to 320px high, both cards of a pair at one height.                                                                                                                                                                   | One column; charts 220 to 260px.                       |
| Tables   | Last on the page, after every chart: the exceptions, the full width.                                                                                                                                                                                                                                                                   | The identity and the figure only (`layout-blocks.md`). |

**What each region holds.**

- **Header.** The title says what the page watches ("How the business is doing"), and the sentence (`summarySentence`, `formatSpan`) names the period the figures cover and the window the charts span: "Figures for April 2026, from completed orders. Charts by month cover every whole month from December 2024 to April 2026." It never repeats a KPI. While loading, an 18px skeleton line holds its place. A dimension filter the request asks for (`data-app-filters`) sits at the header's right.
- **KPI row.** The 3 or 4 headline numbers for the period, each a label, the value and its change from the previous period. When they share the trend's time axis, as a monitor's usually do, each card is a `<button aria-pressed>` that picks the measure the trend draws.
- **Trend.** A `line` with `fitted: true` by day, week or month, ending at the last complete period; its title names the pick ("Net revenue by month") and its caption the picked value ("Apr 2026: $167,393"). A target or the previous period as a second series.
- **Sections.** One per subject the data holds, named after it ("Regions", "Products", "Reviews"), each two charts of different kinds (`visual-design.md`, _Which chart_): a sorted `row` of the top or bottom with its values, a `scatter` of two measures per entity, a `pie` of a few parts, a Metabase table with "Lowest / Highest" in its head. A breakdown whose bars come out nearly equal is a non-finding: say so in the card's caption and chart something else.
- **Tables.** The rows behind the bad news, worst first: a Metabase table with `show_mini_bar` on the measure, or, when a row opens its detail or takes an action, a table of rows to act on (`layout-blocks.md`) with a framed "Open". Empty: "Every region is on target", as good news.

## Measurements

- **Page.** The look's page ground, `--app-bg`: on a light look, paper, #F4F4F2. Body text 14px at 1.45, figures in tabular numerals. The page's top padding 36px and bottom 56px (24 and 40 at 390).
- **Cards.** Fill `--app-surface`, white on paper. Radius 14px. No border: one soft two-layer shadow in the ink, `0 1px 2px` at 5% under `0 6px 20px -8px` at 8%. Padding 18px 20px 16px (14px 14px 12px at 390). Cards in a row share a height.
- **Gaps.** 16px inside the lead (header, KPI row, trend) and between the cards of a row; 14px from a section's head to its cards; 48px between sections and between the lead and the first section (36px at 390). The gaps group the page before the headings name it.
- **Type.** The title 28px/650 at -0.02em (24px at 390), `text-wrap: balance`. The header sentence 15px in secondary ink. A section head 18px/650 at -0.01em. A card's title 15px/600. A KPI's label 13px/500 in secondary ink, its value 28px/650 at -0.02em, tabular (22px at 390), its change 13px/500 in its tone. Body 14px. A caption 13px in secondary ink.
- **Card head.** The title on the left and the caption on the right on one baseline, 10px over the chart; the caption `nowrap`, and on a phone under the title. A control that changes only this card ("Lowest / Highest") takes the caption's place: a segmented pair, 28px high (36px at 390), the picked one raised on the card's fill.
- **KPI card.** The card above, as a button. A head row: the label on the left and a 16px line-chart mark on the right in secondary ink. The value 6px under it, then the change line. Hover lifts it 1px with a deeper shadow, under `(hover: hover)` and never under `prefers-reduced-motion`. Picked: the accent's subtle fill (`--app-accent-subtle`), a 1.5px inset ring in the accent, the label and the mark in the accent's ink. Focused: a 2px outline in the ink, 3px out, so focus never looks like the pick. Loading: a 31px skeleton where the value goes. No figure: "No data for April 2026" at 14px in secondary ink, the card at its height.
- **Charts.** The trend 260px (220 at 390); a pair's charts 240 to 320px, a scatter at 320, a row chart at 280, a short bar chart at 240 (220 to 260 at 390), a Metabase table as tall as its header and rows (`layout-blocks.md`). Quiet axes, titles in words, and no legend where one series makes it plain.
- **A pie or a donut** takes a card at least about 520px wide, beside a narrow chart, never beside a table; when its labels are long or its card narrower, draw a `row` chart, whose labels have room.
- **A scatter** plots two measures that can differ: never profit against revenue, which is a straight line by construction. No bubble size past about 15 points, where the bubbles hide each other: `npm run check:render` fails it (`crowded-bubbles`).
- **Money** reads as money everywhere: a KPI's value through `formatMoney` (`src/format.ts`), a chart's axis and tooltips through `chartSettings({ …, currency: "USD" })` (`src/charts.ts`), and a Metabase table's cells through its `column_settings` with `number_style: "currency"`. "167,393" for net revenue reads as a count.

## Decisions that make it look finished

- **The KPI cards are the trend's switch.** One chart then answers the question each number raises, "how did it get here?", instead of four charts no one compares. The line mark on every card says it charts something, on a phone too, where there is no hover.
- **Every section pairs two charts of different kinds.** One chart per subject reads thin, three crowd the row, and two of one kind say the same thing twice: a ranking beside a relation, or a split beside a trend, gives the subject two angles.
- **Tables come after the charts.** Tables are for checking, not reading: one near the top pushes the picture below the fold and makes the page a spreadsheet.
- **One accent, meaning "the measure you picked".** The picked card, the trend's line and the picker's month take it; every other series keeps the look's chart colors, and status color lives in the exceptions alone. A second accent makes nothing stand out.
- **The change line carries a sign and a tone.** "+4.2% vs March", "−312 vs March": the sign, with a real minus, says the direction to a reader who can't tell the colors apart, and the tone (`changeTone`, with `higherIsBetter: false` for a measure that should fall, such as escalations or response time) says whether that is good. No change, or none to compare, is the secondary ink, never a 0% in green.
- **Captions on the card's right** say what the title leaves out: the scope ("Top 10", "All time", "Every month, 1 to 5 stars"), how to read the chart ("One dot per region"), or the picked value. The title stays a noun phrase, and a card on another span than the page's says so where the eye lands.

## A chart that switches on a click

The SDK keeps a question's last rows while the next one loads, so a chart whose measure switches draws the new card's settings over the old rows for a moment, its series in a fallback color. Key the chart by what it shows, and hold its height while the new question loads, or the card collapses and the page jumps. `ChartFrame` does both through `shows`; outside it, a fixed-height slot around a question keyed by the measure does the same.

```tsx
<ChartFrame height={height} shows={metric}>
  {(width) => <StaticQuestion card={card} width={width} height={height} />}
</ChartFrame>
```

**Variations that keep the signature**, for `BRIEF.md`: put the trend and one breakdown side by side at 2fr and 1fr when the trend is short; make the trend a `combo` of the measure and its target when the request names a target; swap a breakdown for small multiples (a few small charts on one scale) when regions' shapes over time differ.

**Components to name in the System:** the KPI card (the switch: picked, focused, loading, missing), the card that frames a chart (its title, its caption, its control), the section head, the period picker (a step back, a list of whole periods, a step on), and the exceptions row if the table is your own. Charts are `StaticQuestion` in `ChartFrame`; `QueryPanel` around each query.

## Signature

A KPI row over three or more Metabase charts, with the exceptions table under them. When the data has rows people decide on, the exceptions carry their action: each row's framed Approve or Flag, run through `useAction`. `npm run check:design` fails a monitor with fewer than 3 charts, and one built for a request with no job, or whose app defines an action, that runs no action (`dashboard-action`). Also check:

- The KPI row's numbers, the trend and every section cover the same period, named on the page, ending at the last complete period. A section on another span (all time, the last stock count) says so in its `meta`.
- A KPI row of 3 or 4 cards leads, over the trend, and picks the measure it draws.
- Tables come last: the exceptions table and any full-width table sit after every chart, at the bottom. Its rows hold few columns, the identity in one cell, and no date or figure wraps. Rows people work through one by one make the page a desk (`playbook-desk.md`), whose queue leads.
- Every threshold in the exceptions comes from the request or the data's meaning, never invented.
- Exceptions ranked by an average (slowest prep, lowest rating) aren't led by rows of one or two orders: rank by the volume behind it, or show each row's count beside its average (_Chart defaults_ in `visual-design.md`).
- The exceptions table shows 10 rows a page with its count; rows that share a name say what tells them apart.
