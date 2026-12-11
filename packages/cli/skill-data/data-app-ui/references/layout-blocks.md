# Layout blocks for internal apps

The blocks a Desk, a Form-led tool and a Board are made of: what each is for, and its anatomy. Each is the app's own component, named in `BRIEF.md`'s System and built in `src/components/`. A playbook names the blocks it uses; size and arrange them for the request.

## List and detail

**Intent:** work a queue one item at a time without losing your place.

**Anatomy:** three columns, the list, the record and the decision, about `minmax(280px, 360px) minmax(0, 1fr) minmax(300px, 380px)` with 20 to 24px between them (two columns without a decision). The list and the decision pane stay in view (`position: sticky`) while the record scrolls, and the record's own width stops near 640px. On a phone the list shows alone; choosing a row shows its record and decision with a way back.

- The list is a card like the other panes: `var(--app-surface)`, the panel radius, a soft shadow or a hairline border (one, never both), and 8px padding, so the rows' fills sit inset from its edges. Its head, `padding: 8px 12px 10px`, holds the count on the left ("72 waiting", at 600) and a compact segmented control on the right ("Pending · Decided"), so decided rows stay one click away.
- The list is rows, not a table: no header row and no columns, the rows stacked 2px apart. A row is a `<button>` across the card's width: `min-height: 56px`, `padding: 10px 12px`, a 12px radius, 12px between its parts, `cursor: pointer`. From the left: a 12px marker, the two lines, the figure. The name at 600 in ink, `nowrap` with an ellipsis; under it, in the secondary ink at 13px, an id and the details that place it joined by " · " ("BBS-0096 · black tea · waited 6 days"); on the right the figure the reader decides on at 600 in tabular numerals. Group heads ("Urgent", "Normal") only when the request ranks them.
- The marker is a 12px square with a 3px radius, filled by the category the reader scans by (the vendor, the ingredient, the team) in the look's chart series: `tokens.charts[i]`, `i` the category's place among its distinct values sorted, so a category keeps its color on every page and in the charts. A list with no such category goes without.
- A row hovers to `var(--app-surface-hover)` under `@media (hover: hover)` and shows a 2px focus ring in the accent on `:focus-visible`. The picked row fills with `var(--app-accent-subtle)` at the row's radius, its name heavier, and carries `aria-selected` (in a `role="listbox"`) or `aria-current`: picked is a fill and a weight, never a text color or a stripe down its side. Pick the first row when the page opens, and the next one after a decision.
- The pager sits under the rows, right-aligned with 4px gaps: "1–10 of 72" in the secondary ink at 13px, tabular, then two 32px square buttons, framed (`1px solid var(--app-border)`, the control radius, `var(--app-surface)`), each a 16px SVG chevron with `aria-label` "Previous page" or "Next page"; the one that can't move is disabled at 50% opacity.
- The record's query runs for the picked row only (`useMetabaseQuery` with the row's id in its filter), wrapped in `QueryPanel`.

## The record as a document

**Intent:** the reader recognises the item before reading it.

**Anatomy:** draw the picked item as the thing it is in its domain, on the page's white or the tint, generous inside (28 to 40px), with its title in the display face.

| The item is …                  | Draw it as                                                                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| An order, a refund, a bill     | A receipt: its lines and amounts in monospace, `space-between`, sections split by dashed rules, the total heavier, the customer's own words under it |
| A request, a ticket            | The slip it came on: what was asked, how much, by whom, when, as a ledger of label and value                                                         |
| Two sources that should agree  | A comparison (below)                                                                                                                                 |
| An account, a vendor, a person | A profile: its status chip, a meta line, a small trend, its reasons as lines each with a toned dot                                                   |

A grid of label and value pairs is for the few facts the document has no place for, never the record itself. Codes and amounts in monospace; a project code can be a small outlined chip.

## A comparison with the difference marked

**Intent:** see at once where two things that should agree don't.

**Anatomy:** two documents side by side on the tint, such as what was ordered and what was invoiced. Each line that differs is struck through and set in the negative ink. The gap is named once, above or under the pair, in words: "Over-billed $10.00: gift wrap added at the till".

## A criteria checklist

**Intent:** check before deciding.

**Anatomy:** the rules a decision rests on, each a line with a mark (a pass in ink, a warning in amber, a stop in red, a ring while pending) and the rule as it applies to this record ("$14 above the $200 review threshold", not "Under threshold: no"), with a count ("3 of 4 met"). Each is worked out from the record's data with the thresholds the request or the data gives. Passing rules can fold to one quiet line, so the ones that fail lead. It sits at the top of the decision pane.

## A small chart inside a tile or a record

**Intent:** a trend that explains one number sits with it.

**Anatomy:** a small `StaticQuestion` in a `ChartFrame` about 72px high inside the tile or the record (variances found per day, weekly active users since September), or a sparkline of your own from `useMetabaseQuery` rows: no axis titles, no legend.

## A period picker

**Intent:** step through whole periods, one at a time, from the top bar.

**Anatomy:** one control group, right-aligned in the 56px top bar (the header's right without a bar): a back chevron icon button, the period's label, and a next chevron icon button. The label opens the list of every whole period; a native `<select>` serves only when styled: `appearance: none`, the group's font, and a chevron of its own.

**Measurements:**

- **Group.** All three 32px tall, on the surface, inside one hairline frame (`--app-border`) with an 8px radius, a hairline between the parts.
- **Label.** 14px/500, tabular numerals, at a fixed minimum width (about 96px for "Sep 2026"), so the arrows hold still as the months change. It reads "Apr 2026", from `formatBucket`.
- **Steps.** 32 × 32px icon buttons, each a 16px chevron in `currentColor` named with `aria-label` ("Previous month", "Next month"): back is `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" /></svg>`, next the path `M6 3.5 10.5 8 6 12.5`.
- **Ends.** Next is disabled at the latest whole period with data, and back at the earliest: faded to about 40%, with `aria-disabled="true"`.

`npm run check:render` fails a `<select>` outside Metabase's components still drawn by the browser, its `appearance` not `none` (`bare-picker`), and a monitor's top bar holding a select with no step buttons beside it.

## A decision pane that says what it does

**Intent:** decide in one click, and know what happened.

**Anatomy:** the checklist, then any fields the action takes (labels above them, choices from queries), then the buttons: one filled primary named for what happens ("Approve 40 kg", "Save renewal proposal") and at most one framed alternative in neutral ink ("Reject", "Skip"), side by side at about `2fr 3fr` or the primary full width. Both read as buttons at a glance: a frame or a fill, 36 to 40px tall, a radius, a hover. Neither is green or red: the checklist and the record carry the state. When a check stops the item, the safer decision takes the fill ("Reject" filled, "Approve anyway" framed). The pane is a card on the page's surface (`var(--app-surface)`, white on a light look) with the border or shadow of the other panes: a panel never sits on a fill darker than the page, and the tint (`var(--app-accent-subtle)`) marks only a picked row or a checked state. The primary is `var(--app-primary)`, which keeps the look's hue: for an ink accent (OKLCH lightness under 0.3) `src/tokens.ts` fills it with the `second`, never a near-black block on a grey pane. A caption under the buttons, in the secondary ink on the surface, names the action and what it saves ('Runs "Record refund decision" · saves review status'), and after a decision a status line (`role="status"`) says what was decided in words, with an Undo that runs the action back.

## A table of rows to act on

**Intent:** decide many similar rows in place, when most get the same decision.

**Anatomy:** a card like the other panes, never the bare page, holding the row's identity in one cell, the figure decided on, at most one more column that changes the decision, and the action last, or one "Open" that opens the record where the decision is. A checkbox column only when the rows get a bulk decision, whose one filled button sits over the table.

**Measurements:**

- **Columns.** At most 4 data columns at 1440px and 2 at 390px, the checkbox and the buttons aside. The identity cell is two lines: the name at 14px/500 in ink, over one 13px detail line in secondary ink. A code, a vendor or a date that only places the row joins the detail line, or goes to the record.
- **Minimal text.** A cell holds a name, a figure or a short phrase, never a sentence. A long name ends in an ellipsis on one line, its full text in `title`.
- **Rows.** About 44px for one line and 56px for two: 10px × 12px cell padding, a hairline between rows.
- **Headers.** 12px/500 in secondary ink, in sentence case, over a stronger rule, never wrapped.
- **Figures.** Right-aligned, tabular numerals, `nowrap`. A wait is an age, "4 days", never a date such as "Dec 7, 2026". A bar in a cell is about 64 × 6px, with a tick at the level it is compared against.
- **Paging.** 10 rows a page, with the count and a pager, so the card stays about one screen tall.
- **Row buttons.** 32px high, in neutral ink: the main verb framed and the second a ghost (Approve framed, Reject ghost), or one "Open" to the record. No row's button is filled: "one filled button per region" counts the table as one region, so only a bulk action over it, or the decision pane's primary, takes the fill. Never a green or red label.
- **Metabase's table.** Its card is tall enough for its header and every row it shows: its `limit` × about 36px a row, plus about 40px of header, or `limit` the question to fewer rows. Metabase draws its header: never restyle its cells.

`npm run check:render` fails a figure, a date or a header that wraps (`cell-wrap`), a body row taller than 72px (`row-height`), more than 5 cells a row at 1440px or 3 at 390px, the checkbox and the buttons aside (`column-budget`), a button drawn as bare colored text or with a green or red label (`bare-action`), a table whose rows run more than 4px past its card or whose card scrolls (`table-clipped`), and more than one filled button in a table or a card (`filled-buttons`), and a table, the app's or Metabase's, in no card (`table-outside-card`). A dashboard's table, Metabase's or the app's, keeps the same budget: at most 4 data columns at 1440px, 10 rows, the identity first. For a Metabase table, set it with `"table.columns"` (`tableColumns(shown, hidden)` from `src/charts.ts`) and a `limit` in the query; `check:render` holds its columns and rows to it, and leaves its row height to Metabase.
