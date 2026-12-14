# Layout blocks

The blocks a Desk, a Form-led tool and a Board are made of, and the parts every story shares (_Story parts_, last): what each is for, and its anatomy. Each is the app's own component, named in `BRIEF.md`'s System and built in `src/components/`. A playbook names the blocks it uses; size and arrange them for the request.

## List and detail

**Intent:** work a queue one item at a time without losing your place.

**Anatomy:** three columns, the list, the record and the decision, about `minmax(280px, 360px) minmax(0, 1fr) minmax(300px, 380px)` with 20 to 24px between them (two columns without a decision). The list and the decision pane stay in view (`position: sticky`) while the record scrolls, and the record's own width stops near 640px. On a phone the list shows alone; choosing a row shows its record and decision with a way back.

- The list is a card like the other panes: `var(--app-surface)`, the panel radius, a soft shadow or a hairline border (one, never both), and 8px padding, so the rows' fills sit inset from its edges. Its head, `padding: 8px 12px 10px`, holds the count on the left ("72 waiting", at 600) and a compact segmented control on the right ("Pending · Decided"), so decided rows stay one click away.
- The list is rows, not a table: no header row and no columns, the rows stacked 2px apart. A row is a `<button>` across the card's width: `min-height: 56px`, `padding: 10px 12px`, a 12px radius, 12px between its parts, `cursor: pointer`. From the left: a 12px marker in the category's chart color, the two lines, the figure. The name at 600 in ink, `nowrap` with an ellipsis; under it, in the secondary ink at 13px, an id and the details that place it joined by " · " ("BBS-0096 · black tea · waited 6 days"); on the right the figure the reader decides on at 600 in tabular numerals. Group heads ("Urgent", "Normal") only when the request ranks them.
- The marker is a 12px square with a 3px radius, filled by the category the reader scans by (the vendor, the ingredient, the team) in the look's chart series: `tokens.charts[i]`, `i` the category's place among its distinct values sorted, so a category keeps its color on every page and in the charts. A list with no such category goes without.
- A row hovers to `var(--app-surface-hover)` under `@media (hover: hover)` and shows a 2px focus ring in `var(--app-accent-ink)` on `:focus-visible`. The picked row fills with `var(--app-accent-subtle)` at the row's radius, its name heavier, and carries `aria-selected` (in a `role="listbox"`) or `aria-current`: picked is a fill and a weight, never a text color or a stripe down its side. Pick the first row when the page opens, and the next one after a decision.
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

**Anatomy:** right in the 56px top bar (or the header, without one), three `<button>`s 36px tall, 2px apart, in `var(--radius-control)`: back, the label, next. Only the label is framed; never a `<select>`.

- **Steps.** 36px square, no border or fill, `var(--app-text-secondary)`; `aria-label` names its target ("Previous month, Mar 2026"); `disabled` at either end of the data, the chevron then `var(--app-border)`.
- **Label.** At least 132px wide, `padding: 0 10px 0 14px`, `1px solid var(--app-border)` on `var(--app-surface)`: a visually hidden "Month: ", the period at 14px/600 tabular, `nowrap` (`formatBucket`), a down chevron 6px on; `aria-haspopup="dialog"`, `aria-expanded`, `aria-controls`.
- **Chevrons.** 14px inline SVG, `viewBox="0 0 14 14"`, stroked `currentColor` at 1.6, round caps, `aria-hidden`: back `M8.5 3 4.5 7l4 4`, next `M5.5 3l4 4-4 4`, down `M3.5 5.5 7 9l3.5-3.5`.
- **Panel.** A `role="dialog"` 8px below, right-aligned, 320px wide, 16px padding, the panel radius, a shadow. Per year, a 13px/600 secondary heading over six columns of 34px buttons 4px apart ("Mar", `aria-label="March 2026"`): `disabled` at 45% opacity outside the data, the picked one filled `var(--app-accent)` in `var(--app-on-accent)`, `aria-pressed="true"`.
- **States.** Opening focuses the picked period; a pick or Escape closes it and refocuses the label; leaving the row closes it. Under `(hover: hover)` a step fills `var(--app-surface-hover)` and the label's border turns `var(--app-border-strong)`; under `(pointer: coarse)` all three are 44px; under 560px the label drops its minimum width and the panel spans the screen, 12px in.

`npm run check:render` fails a frame anywhere but the label, or uneven heights (`picker-parts`), and a `<select>` showing the browser's arrow or no chevron (`bare-picker`).

## A decision pane that says what it does

**Intent:** decide in one click, and know what happened.

**Anatomy:** the checklist, then any fields the action takes (labels above them, choices from queries), then the buttons: one filled primary named for what happens ("Approve 40 kg", "Save renewal proposal") and at most one framed alternative in neutral ink ("Reject", "Skip"), side by side at about `2fr 3fr` or the primary full width. Both read as buttons at a glance: a frame or a fill, 36 to 40px tall, a radius, a hover. Neither is green or red: the checklist and the record carry the state. When a check stops the item, the safer decision takes the fill ("Reject" filled, "Approve anyway" framed). The pane is a card on the page's surface (`var(--app-surface)`, white on a light look) with the border or shadow of the other panes, and the tint (`var(--app-accent-subtle)`) marks only a picked row or a checked state. The primary is `var(--app-primary)` (`visual-design.md`, section 2) with its label in `var(--app-on-primary)`, never the ink: `low-contrast` fails text under 4.5:1, and dark text on a mid fill under APCA Lc 45. A caption under the buttons, in the secondary ink on the surface, names the action and what it saves ('Runs "Record refund decision" · saves review status'), and after a decision a status line (`role="status"`) says what was decided in words ("Approved $412.50 of travel for the Lisbon office"), with an Undo that runs the action back; the next item is picked.

## A table of rows to act on

**Intent:** decide many similar rows in place, when most get the same decision.

**Anatomy:** a card like the other panes, never the bare page, holding the row's identity in one cell, the figure decided on, at most one more column that changes the decision, and the action last, or one "Open" that opens the record where the decision is. A checkbox column only when the rows get a bulk decision, whose one filled button sits over the table.

**Measurements:**

- **Columns.** At most 4 data columns at 1440px and 2 at 390px, the checkbox and the buttons aside. The identity cell is two lines: the name at 14px/500 in ink, over one 13px detail line in secondary ink. A code, a vendor or a date that only places the row joins the detail line, or goes to the record.
- **Minimal text.** A cell holds a name, a figure or a short phrase, never a sentence. A long name ends in an ellipsis on one line, its full text in `title`.
- **Rows.** About 44px for one line and 56px for two: 10px × 12px cell padding, a hairline between rows.
- **Headers.** 12px/500 in secondary ink, in sentence case, over a stronger rule, never wrapped.
- **Figures.** Right-aligned, tabular numerals, `nowrap`. A wait is an age, "4 days", never a date such as "Dec 7, 2026"; a date the row needs is short, "Dec 7", the year only when it differs, and a column too narrow for its date is a column too many. A bar in a cell is about 64 × 6px, with a tick at the level it is compared against.
- **Paging.** A list the app draws needs a pager past 25 rows: page it at 10 to 25 rows with its count, or `limit` the question, so the card stays about one screen tall. A Metabase table on a page that reports shows at most 10 rows.
- **Row buttons.** 32px high, in neutral ink: the main verb framed and the second a ghost (Approve framed, Reject ghost), or one "Open" to the record. No row's button is filled: "one filled button per region" counts the table as one region, so only a bulk action over it, or the decision pane's primary, takes the fill. Never a green or red label.
- **Metabase's table.** Its card is tall enough for its header and every row it shows: its `limit` × about 36px a row, plus about 40px of header, or `limit` the question to fewer rows. Metabase draws its header: never restyle its cells.

`npm run check:render` fails a figure, a date or a header that wraps (`cell-wrap`), a body row taller than 72px (`row-height`), more than 5 cells a row at 1440px or 3 at 390px, the checkbox and the buttons aside (`column-budget`), a button drawn as bare colored text or with a green or red label (`bare-action`), a table whose rows run more than 4px past its card or whose card scrolls (`table-clipped`), and more than one filled button in a table or a card (`filled-buttons`), and a table, the app's or Metabase's, in no card (`table-outside-card`). A dashboard's table, Metabase's or the app's, keeps the same budget: at most 4 data columns at 1440px, 10 rows, the identity first. For a Metabase table, set it with `"table.columns"` (`tableColumns(shown, hidden)` from `src/kit/charts.ts`) and a `limit` in the query; `check:render` holds its columns and rows to it, and leaves its row height to Metabase.

## Story parts

**Intent:** the parts Story cards, a Deck and a Long read share. Each is the story's own component in `src/components/`, named in the System, and so is each part a story adds (a progress mark, the plate a figure sits on): the stories that read best draw their own, from one object of their subject. Each headline is a claim with its number ("Annual plans outsold monthly in every region after March"), never a topic label, one idea to a card, slide or chapter. A story has no top bar, KPI row or grid of panels: those turn it into a dashboard.

- **Names.** Call the card, the slide and the chapter `Card`, `Slide` and `Chapter`: `npm run check:design` counts the fixed words inside each, 45 on a card or a slide and 220 in a chapter, and leaves a slide's `notes` prop out.
- **Paper and grounds.** A story sits on `var(--story-paper)` in `var(--story-ink)`, 16px/1.5 in the sans. A card, or a deck's title and section slides, fills itself with the next of `tokens.storyGrounds` (`import { tokens } from "../kit/tokens"`: accent, pale, deep, soft and ink, each with its own readable inks), so no two neighbours share one: set `--ground`, `--ink` and `--ink-muted` inline from its `ground`, `ink` and `inkMuted`, and draw everything inside from those. Emphasis is `var(--app-accent-ink)` on the paper and the ground's own ink on a ground.
- **A figure.** One number or one visual, with what it means: a `<figure>`, its parts 8px apart. The value, then a caption in the sans: the label (15px/600, what it counts), the note (15px, what makes it news), and a meta line (13px, `--ink-muted`, tabular) holding the source in a chip (`padding: 1px 8px`, 6px radius, the ink at 10% behind it) and the period from `formatWindow(completeWindow(…))`. No number goes without all four.
- **The value.** The display face at 800, `line-height: 0.95`, `letter-spacing: -0.03em`, tabular lining numerals, `nowrap`, in the emphasis color, sized to fit its length: `font-size: min(<max>, <fit> / <chars>)`, `<chars>` its character count and at least 4. Max and fit are 56px and 320px in a column, `30cqi` and `140cqi` on a card, `15cqi` and `90cqi` on a slide, the card or slide a `container-type: inline-size`. Until its query answers, a skeleton bar 60% wide and as tall as the max, 12px radius, the ink at 12%.
- **A number in a sentence.** The emphasis color at 700, tabular, `text-decoration: underline dotted` 4px below.
- **A chart.** A `StaticQuestion` in a `ChartFrame` (`src/kit/ui.tsx`) inside the figure, straight on the paper. The SDK draws it with no ground of its own, in the one theme's inks for the paper, so on a filled ground its labels sink: there it sits on a plate of `var(--app-surface)`, 12px padding, 16px radius.
- **A ranking.** A list 14px apart, five by default, each row a grid `2ch minmax(0, 1fr) auto` with 12px gaps: the place in the display face at 22px/800, the name at 17px/700 over a 14px detail in `--ink-muted`, the value tabular at 700.
- **The deck bar** (cards and slides). `padding: 14px 24px` (`12px 16px` under 720px): the name at 15px/700 with an ellipsis; on the right "Card 2 of 6" at 14px tabular in `var(--story-ink-muted)` (hidden under 720px), then 36px round icon buttons, a 16px chevron on a transparent fill with a hairline (the ink at 14%), the ink at 8% on hover. An arrow at either end stays focusable, `aria-disabled="true"` at 40% opacity, never `disabled`, so focus and the keys stay in the deck.
- **Keys.** The deck is a `<section tabIndex={0}>` with `aria-roledescription` ("story", "slide deck") and `aria-label`, focused on mount with `focus({ preventScroll: true })` and no outline of its own. → ↓ PageDown and Space go on, ← ↑ PageUp back, Home and End to either end, never past one; Space on a focused button presses the button instead. Buttons show `box-shadow: 0 0 0 2px var(--story-paper), 0 0 0 4px var(--app-accent-ink)` on `:focus-visible`.
- **Motion.** Moves take 200ms `ease-out`, and none under `prefers-reduced-motion: reduce`, the skeleton's pulse included.
