# Layout blocks for internal apps

The blocks a Desk, a Form-led tool and a Board are made of: what each is for, and its anatomy. Each is the app's own component, named in `BRIEF.md`'s System and built in `src/components/`. A playbook names the blocks it uses; size and arrange them for the request.

## List and detail

**Intent:** work a queue one item at a time without losing your place.

**Anatomy:** three columns, the list, the record and the decision, about `minmax(280px, 360px) minmax(0, 1fr) minmax(300px, 380px)` with 20 to 24px between them (two columns without a decision). The list and the decision pane stay in view (`position: sticky`) while the record scrolls, and the record's own width stops near 640px. On a phone the list shows alone; choosing a row shows its record and decision with a way back.

- The list is rows, not a table: no header row and no columns. A row is two lines: the name at 600, `nowrap`, with the figure the reader decides on at the right in tabular numerals; under it, in the secondary text at 13px, the context that places it (the requester and the item, the reason and its age: "Arrived damaged · 2 d"). Rows split by hairlines; group heads ("Urgent", "Normal") only when the request ranks them.
- The picked row sits on the look's tint, its name heavier: picked is a fill and a weight, never a color. Pick the first row when the page opens, and the next one after a decision.
- Decided rows stay one click away: two or three tabs over the list ("Pending · Decided"), each with its count.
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

## A decision pane that says what it does

**Intent:** decide in one click, and know what happened.

**Anatomy:** the checklist, then any fields the action takes (labels above them, choices from queries), then the buttons: one filled primary named for what happens ("Approve 40 kg", "Save renewal proposal") and at most one framed alternative in neutral ink ("Reject", "Skip"), side by side at about `2fr 3fr` or the primary full width. Both read as buttons at a glance: a frame or a fill, 36 to 40px tall, a radius, a hover. Neither is green or red: the checklist and the record carry the state. When a check stops the item, the safer decision takes the fill ("Reject" filled, "Approve anyway" framed). A caption under them names the action and what it saves ('Runs "Record refund decision" · saves review status'), and after a decision a status line (`role="status"`) says what was decided in words, with an Undo that runs the action back.

## A table of rows to act on

**Intent:** decide many similar rows in place, when most get the same decision.

**Anatomy:** three to five columns: the row's identity in one cell (the name over a context line), the figure decided on, right-aligned and `nowrap`, at most one more that changes the decision, and the action last, framed and neutral, or one "Open" that opens the record where the decision is. No column for a code, an id or a date that only places the row: they join the identity cell. Dates short ("Dec 7") and never wrapped. A checkbox column only when the rows get a bulk decision, whose one filled button sits over the table. Ten rows a page with the count and a pager.
