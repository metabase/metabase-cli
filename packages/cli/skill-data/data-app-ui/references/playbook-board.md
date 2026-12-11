# Playbook: Board

## The job

An internal app for items moving through stages, shown by where they stand: reorder requests from pending to shipped, renewals from contacted to signed, tickets by status. The user sees where work piles up, opens an item, and moves it on.

**Pick it when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of 3 to 7 values that work moves through. Not when the user decides one item at a time from a sorted queue (Desk). For example:

- "Track reorder requests from pending to delivered."
- "A pipeline of renewals by stage."
- "Onboarding tasks for new hires by start date."

## Information design

The page answers these, top to bottom:

1. **How much is at each stage?** The count per stage, and what is stuck.
2. **Where does each item stand?** The lanes, in the order work moves, with each card's age.
3. **What is this one, and does it meet the rules?** The picked card's record, and a checklist of what the next stage needs.
4. **Move it on.** The move as one button, with what it runs.

The header sentence carries the count and the headline: "12 requests are pending; 3 have waited over a week". Whether work is moving is a small chart inside a stage's stat, or a line in that sentence.

## Reference layout

```
Header     title · "12 requests are pending; 3 have waited over a week"   [Owner]
Stage row  [ Pending 12 ] [ Approved 8 ] [ Shipped 5 ] [ Delivered 40 ]
Lanes 8fr  | Pending      | Approved     | Shipped      | Delivered    |   Record 4fr  [ picked card's record ]
           | card · age   | card · age   | card         | card         |               [ checklist · Move on   ]
Phone      the lanes scroll sideways; a card opens its record and move in a drawer
```

| Region    | Build it from                                                                                                                                                                                        | States                                                                                    |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Header    | `PageHeader` with `summarySentence` and a filter (`data-app-filters`).                                                                                                                               | Left out while loading.                                                                   |
| Stage row | A `StatStrip` of one `Stat` per stage with its total count, toned where items are stuck; or a `funnel` or stacked `row` question of the counts by stage.                                             | A skeleton at its height.                                                                 |
| Lanes     | The PRIMARY region: a `Board` of `Lane`s (`groupIntoLanes`), each with its total and `LaneCard`s showing name, context, age, a toned badge, and the move to the next stage as the card's `action`.   | Every stage shows, an empty one too: "Nothing shipped yet". A lane shows its first cards. |
| Record    | Beside the board, the picked card's `RecordPane` as its document (`layout-blocks.md`), over an `ActionPanel` with a `Checklist` of what the next stage needs and the move; in a `Drawer` on a phone. | The first stuck card picked when the page opens.                                          |

**Variations that keep the signature**, for `BRIEF.md`: lanes by day (start dates, due dates) when work is planned by date; swimlanes, the lanes repeated per owner or store, when the question is who is stuck; a chart of items by stage over time under the board when the request asks whether work is moving.

**Start from:** `StatStrip` of `Stat`, one with a small chart inside (`chart`); `PageHeader`; `groupIntoLanes`, `Board`, `Lane`, `LaneCard`; `RecordPane` with `Receipt` or `Sparkline`; `ActionPanel` with `Checklist`; `Drawer` on a phone; `useAction` (`data-app-actions`); `Pill` with `toneFor`, `Avatar`, `Swatch`; `QueryPanel`.

## Aesthetic direction

An internal tool, orderly and spatial: the neutral look (`visual-design.md`, section 2), lanes as tinted columns on the white page, white cards inside them lifted on the soft shadow, the same width per lane. The stage colors run left to right in one order on the stage row, the charts and the lane headers, so a stage reads the same everywhere. A stuck card's age is toned; nothing else on a card is colored but its identity mark.

## Signature

Lanes in the order work moves, under the stage counts, beside the picked card's record and its move. `npm run check:design` fails a board without a `Board` or `Lane`, without a record, or without an action it runs; charts are optional. Also check:

- Lanes in the order work moves, every stage shown; a lane's count is its total, even when it shows fewer cards.
- Moving an item runs an action (`data-app-actions`); nothing changes only in local state.
- Each card that can move carries its move as its `action`, a quiet `Button` named for the card ("Mark next step: Leeds"). A board whose only action sits in a closed `Drawer` shows none on the page.
- At 390px the lanes scroll sideways inside the board, never the page.
