# Playbook: Board

## The job

An internal app for items moving through stages, shown by where they stand: access requests from pending to granted, renewals from contacted to signed, tickets by status. The user sees where work piles up, opens an item, and moves it on.

**Pick it when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of 3 to 7 values that work moves through. Not when the user decides one item at a time from a sorted queue (Desk). For example:

- "Track access requests from pending to granted."
- "A pipeline of renewals by stage."
- "Onboarding tasks for new hires by start date."

## Information design

The page answers these, top to bottom:

1. **How much is at each stage?** The count per stage, and what is stuck.
2. **Where does each item stand?** The lanes, in the order work moves, with each card's age.
3. **What is this one, and does it meet the rules?** The picked card's record, and a checklist of what the next stage needs.
4. **Move it on.** The move as one button, with what it runs.

The header sentence carries the count and the headline: "12 requests are pending; 3 have waited over a week". Whether work is moving is a `ChartCard` of size `spark` beside the stage counts, or a line in that sentence.

## Reference layout

```
Header     title · "12 requests are pending; 3 have waited over a week"   [Owner]
Stage row  [ Pending 12 ] [ Approved 8 ] [ Shipped 5 ] [ Delivered 40 ]
Lanes      | Pending      | Approved     | Shipped      | Delivered    |   Record   [ picked card's record ]
           | card · age   | card · age   | card         | card         |            [ checklist · Move on   ]
Phone      the lanes scroll sideways; a card opens its record and move over the board, with a way back
```

As components: `AppShell(elevation="shadow", width="full") › PageHeader › KpiRow(KpiTile per stage) › the app's Board(Lane(BoardCard…)…) beside RecordPane(Receipt or Ledger) over DecisionPane(Checklist)`.

| Region    | Anatomy                                                                                                                                                                                                                                                                           | States                                                                                    |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Header    | `PageHeader`: the title, one sentence from the data (`summarySentence`), a filter in its `actions` (`data-app-filters`).                                                                                                                                                          | Left out while loading.                                                                   |
| Stage row | A `KpiRow`, a `KpiTile` per stage with its total count, its `change` a status toned where items are stuck; or a `ChartCard` of a `funnel` or stacked `row` question of the counts by stage.                                                                                       | A skeleton at its height.                                                                 |
| Lanes     | The PRIMARY region, about two thirds of the width: one `Lane` per stage in the order work moves, each a tinted column of the same width with its total; in it, `BoardCard`s with the name, its context, its age, a `StatusChip`, and the move on as a `RowAction` of kind `main`. | Every stage shows, an empty one too: "Nothing shipped yet". A lane shows its first cards. |
| Record    | Beside the board, a `RecordPane` with the picked card as its document (a `Receipt` or a `Ledger`), over a `DecisionPane` whose `Checklist` holds what the next stage needs and whose `primary` is the move; over the board on a phone.                                            | The first stuck card picked when the page opens.                                          |

**Variations that keep the signature**, for `BRIEF.md`: lanes by day (start dates, due dates) when work is planned by date; swimlanes, the lanes repeated per owner or team, when the question is who is stuck; a chart of items by stage over time under the board when the request asks whether work is moving.

**Components to name in the System:** shipped, `KpiTile` per stage (a stuck stage toned), `RecordPane` with a `Receipt` or `Ledger`, `DecisionPane` with a `Checklist`, `StatusChip` and `RowAction` (`main`). The app's own, from the primitives in `src/components/ui` and the scales in `src/index.css`: `Lane` (its count, its empty state) and `BoardCard` on `Card` (default, picked, stuck; its move). The record, marked `(record)`: `RecordPane`, or the app's own component built on it. Group the rows into lanes in the order work moves, empty ones too, and the statuses you didn't name after them. `QueryPanel` around each query; `useAction` (`data-app-actions`) behind each move.

## Aesthetic direction

An internal tool, orderly and spatial: the instance's look (`visual-design.md`, section 2), lanes as tinted columns on its near-white page, white cards inside them lifted on the shell's shadow, the same width per lane. The stage colors run left to right in one order on the stage row, the charts and the lane headers, so a stage reads the same everywhere. A stuck card's age is toned; nothing else on a card is colored but its identity mark.

## Signature

Lanes in the order work moves, under the stage counts, beside the picked card's record and its move. `npm run check:design` fails a board without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Lanes in the order work moves, every stage shown; a lane's count is its total, even when it shows fewer cards. On a phone the lanes scroll sideways inside the board, never the page.
- Moving an item runs an action (`data-app-actions`); nothing changes only in local state. Each card that can move carries its move, a `RowAction` of kind `main` named for the card ("Mark next step: Leeds"), apart from the button that opens it. A board whose only action sits behind a closed panel shows none on the page.
