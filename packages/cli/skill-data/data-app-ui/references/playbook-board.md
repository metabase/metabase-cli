# Playbook: Board

## The job

Items moving through stages, shown by where they stand: reorder requests from pending to shipped, renewals from contacted to signed, tickets by status. The user sees where work piles up and moves an item on.

**Pick it when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of 3 to 7 values that work moves through. Not when the user decides one item at a time from a sorted queue (Desk). For example:

- "Track reorder requests from pending to delivered."
- "A pipeline of renewals by stage."
- "Onboarding tasks for new hires by start date."

## Information design

The page answers these, top to bottom:

1. **How much is at each stage?** The count per stage, and what is stuck.
2. **Is work moving?** Items entering and leaving stages over time, or the time spent in each.
3. **Where does each item stand, and what moves it on?** The lanes, in the order work moves, with each card's age and its action.

## Reference layout

```
Header     title · "12 requests are pending; 3 have waited over a week"   [Owner]
Stage row  [ Pending 12 ] [ Approved 8 ] [ Shipped 5 ] [ Delivered 40 ]
Charts     [ items by stage over time, stacked ]  [ days in each stage ]
Lanes      | Pending      | Approved     | Shipped      | Delivered    |
           | card · age   | card · age   | card         | card         |
```

| Region    | Build it from                                                                                                                                                                                      | States                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Header    | `PageHeader` with `summarySentence` and a filter (`data-app-filters`).                                                                                                                             | Left out while loading.                                                                   |
| Stage row | A `StatStrip` of one `Stat` per stage with its total count, toned where items are stuck; or a `funnel` or stacked `row` question of the counts by stage.                                           | A skeleton at its height.                                                                 |
| Charts    | Two `Panel`s in a `PanelGrid`, each a `StaticQuestion`: a stacked `bar` or `area` of items by stage over time, and a `bar` or `row` of days spent in each stage or items per owner.                | A skeleton at the chart's height; an error.                                               |
| Lanes     | The PRIMARY region: a `Board` of `Lane`s (`groupIntoLanes`), each with its total and `LaneCard`s showing name, context, age, a toned badge, and the move to the next stage as the card's `action`. | Every stage shows, an empty one too: "Nothing shipped yet". A lane shows its first cards. |
| Drawer    | A `Drawer` with the picked card's `RecordPane` (a checklist, its history) and an `ActionPanel` for anything more than the one move.                                                                | Closed until a card is picked: it takes no space.                                         |

**Variations that keep the signature**, for `BRIEF.md`: lanes by day (start dates, due dates) when work is planned by date; swimlanes, the lanes repeated per owner or store, when the question is who is stuck; the two charts side by side with the stage row folded into the first one's title when space is tight.

**Start from:** `StaticQuestion` in a `ChartFrame` inside a `Panel`; `PanelGrid`; `StatStrip` of `Stat`; `PageHeader`; `groupIntoLanes`, `Board`, `Lane`, `LaneCard`; `Drawer` with `RecordPane` and `ActionPanel`; `Pill` with `toneFor`, `Avatar`, `Swatch`; `QueryPanel`.

## Aesthetic direction

Orderly and spatial: lanes as outlined columns on the page, white cards inside them lifted on the soft shadow, the same width per lane. The stage colors run left to right in one order on the stage row, the charts and the lane headers, so a stage reads the same everywhere. A stuck card's age is toned; nothing else on a card is colored but its identity mark.

## Signature

Lanes in the order work moves, under the stage counts and a chart of the flow. `npm run check:design` fails a board without a `Board` or `Lane`, and any app page with fewer than 2 Metabase charts. Also check:

- Lanes in the order work moves, every stage shown; a lane's count is its total, even when it shows fewer cards.
- Moving an item runs an action (`data-app-actions`); nothing changes only in local state.
- Each card that can move carries its move as its `action`, a quiet `Button` named for the card ("Mark next step: Leeds"). A board whose only action sits in a closed `Drawer` shows none on the page.
- At 390px the lanes scroll sideways inside the board, never the page.
