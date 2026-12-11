# Layout blocks for internal apps

The blocks a Desk, a Form-led tool and a Board are built from, each from the parts in `src/ui.tsx`. A playbook names the ones it uses; arrange them for the request.

## List and detail

`ListDetail` lays out three panes, the list, the record and the decision, at 4fr, 5fr and 4fr (two panes at 2fr and 3fr without a decision). On a phone it shows the list alone; choosing a row sets `open` and shows that row's record and decision with a back button.

- The list is a `ListPane` of `ListRow`s: the name, a `reason` with its age ("Arrived damaged · 2 d"), the amount as `value`, an `Avatar` or `Swatch` as `mark` when the rows are people, companies or stores. No header row and no columns: it is a list, not a table.
- The picked row sits on the look's tint. Pick the first row when the page opens, and the next one after a decision.
- Decided rows stay one click away: a `Segmented` "Pending / Decided" in the `ListPane`'s `meta`.
- The record's query runs for the picked row only (`useMetabaseQuery` with the row's id in its filter), wrapped in `QueryPanel`.

## The record as a document

Draw the picked item as the thing it is in its domain, so the reader recognises it before reading it:

| The item is …                 | Draw it as                                                                                            |
| ----------------------------- | ----------------------------------------------------------------------------------------------------- |
| An order, a refund, a bill    | A `Receipt`: its lines and amounts, the total, the customer's own words as its `note`                 |
| A request, a ticket           | A `Receipt` of the slip: what was asked, how much, by whom, when                                      |
| Two sources that should agree | A `Comparison` (below)                                                                                |
| An account, a store, a person | A `RecordPane` profile: `status` pill, a `meta` line, a small trend, its reasons as `StatusDot` lines |

A `RecordPane` holds the document: its `title` and `meta` name the item, its `status` is a `Pill` toned by `toneFor`, and the document goes in its body. A grid of label and value pairs (`FactGrid`) is for the few facts the document has no place for, never the record itself.

## A comparison with the difference marked

`Comparison` sets two `Receipt`s side by side on the tint, such as what was ordered and what was invoiced. Mark each line that differs with `differs: true`: it is struck through and set in the negative ink. Name the gap once, above or under the pair, in words: "Over-billed $10.00: gift wrap added at the till".

## A criteria checklist

`Checklist` lists the rules a decision rests on, each `met` or not, and counts them ("3 of 4 met"). Each rule reads as it applies to this record ("$14 above the $200 review threshold", not "Under threshold: no"), and each is worked out from the record's data with the thresholds the request or the data gives. It sits at the top of the decision pane, so the reader checks before deciding.

## A small chart inside a stat or a record

A trend that explains one number sits with it: a `Stat`'s `chart` (variances found per day, the last bar in the highlight) or a `RecordPane`'s `trend` (weekly active users since September). A small `StaticQuestion` in a `ChartFrame` about 72px high, or a `Sparkline` from `useMetabaseQuery` rows: no axis titles, no legend.

## An action pane that says what it does

`ActionPanel` is the decision: the `Checklist`, then any `Field`s, then the buttons, one `primary` named for what happens ("Mark approved", "Save renewal proposal") and at most one quiet alternative ("Mark denied", "Skip"). Its `caption` names the action and what it saves ('Runs "Record refund decision" · saves review status'), and its `status` says what the last decision did in words, with an Undo that runs the action back.
