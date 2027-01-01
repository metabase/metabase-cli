# Playbook: Monitor

A dashboard: a page people check to see how things are going, whether anything is wrong, and what to look at next. Sales by region, open escalations, response times, late invoices, regions behind target.

**Pick it when** the request says dashboard, monitor, overview, live, ops, status, health or "at a glance", or asks how something is trending or whether anything is late, low or failing. Not when each item needs a decision made in the app: that is an internal tool.

## Good practice

- **Lead with what the reader came to check.** A row of headline number tiles over the page is a habit to question, not a given: figures earn the top only when they are what the reader checks first, and then each against the period before it, so it reads as better or worse rather than just big. The lead may as well be the trend, the exceptions, or one question and its answer. A figure that is 0 or empty is a sentence ("Nothing is out of stock"), not a tile.
- **Show where it is heading.** The main measure over time, at a grain that fits the range, so a change reads as a trend rather than a blip.
- **Look at the data's shape before you choose what to show.** How each measure spreads, when it happens, how it splits and where it moves: show what has a shape, and say in a sentence what doesn't. A breakdown whose bars come out about the same is one sentence ("the four payment methods take about equal shares"), not a card.
- **Explain what drives it,** each question in the display its shape asks for (_Which chart_ in `visual-design.md`): a spread as a distribution, a time of day by hour, what happens to items as a flow, many subjects as small multiples. One bar chart per dimension, each in the same card, shows the reader the same picture over and over.
- **Point at what needs attention.** The exceptions, worst first, each with its number against its threshold and the detail one click away. When the data has rows people decide on, each exception carries its action (Approve, Flag) through `useAction`: the reader acts where they notice.
- **Set each item against its target** when the data has targets: a table of each item, its target and how far off it is reads at a glance.
- **One range for the page.** Every figure covers the range the page names, ending at the last complete period (`resolveRange`), with each change compared with the range before it. A region on another span says so in its note ("All time").

## Lay it out from the data

Read the data before the layout: what the reader checks, what it is measured against, how it splits and when it happens. That shape picks how many figures lead, which displays answer which question, and how the page is arranged:

- A few measures the reader checks first, each against the period before: headline figures over the main trend.
- An hour and a weekday: a heatmap of hour by weekday.
- Many subjects (stores, regions, products): small multiples, one small chart each on one shared `scale`, from the largest subject's value.
- A target: each subject's progress against it, the furthest behind first.
- Events in order (incidents, changes, deliveries): a timeline.
- Dates ahead (deliveries, renewals, shifts): a calendar or a schedule.
- Two sources that should match: the gap between them over time, and where it is widest.
- A few exceptions that matter more than the totals: the exceptions lead, the trend under them.
- One question the reader comes with: the question and its answer lead, the rest explains it.

## Floor

- A page with fewer than two Metabase charts (`check:design`: `chart-floor`).
- A chart of one series whose bars come out about the same length (`check:render`: `flat-chart`): say it in a sentence and chart where the data has a shape.
- More categories than an axis holds flat, so their names turn to fit (`check:render`: `crowded-axis`): draw a `row` chart, or only the categories the question is about.
- A box plot with more groups than its axis holds: draw a box per group one level up.
- A wall of cards that each hold many figures: give each card only what the reader compares across the wall.
- A wall of cards inside an outer card: set the wall on the page ground.
- A headline number small in a chart's full-size box: draw it with `Chart` at the `figure` size.
- Headline numbers side by side in one card with nothing between them: set each in a tile of its own, with the region gap between the tiles.
- A period or trend that ends partway through the data, so a partial period reads as a collapse (`check:render`: `partial-period`), or figures over a span with no range or period control (`no-range`).
- A threshold the request or the data's meaning doesn't give.
- A scatter of two measures that can't differ, such as profit against revenue.
- Money that doesn't read as money: a figure without `formatMoney`, an axis without `chartSettings`' `currency`, a Metabase table without `moneyColumns`.
- Gauges or sparklines standing in for a chart Metabase can draw.
- Rows people work through one by one: that page is an internal tool, whose list leads.
