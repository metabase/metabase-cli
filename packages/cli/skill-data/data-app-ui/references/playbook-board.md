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

| Region          | What it shows                                                                                                                                                     | States                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Header          | The title and one sentence from the data, the count and the headline: "12 requests are pending; 3 have waited over a week". A filter if asked.                    | Left out while loading.                                                                                              |
| Stage counts    | Each stage's total, the stuck ones toned; whether work is moving, as a small trend beside them or a line in the header sentence.                                  | A placeholder at its height while loading.                                                                           |
| Lanes (PRIMARY) | A lane per stage in the order work moves, then the statuses the request didn't name; in each, cards with the name, its context, its age, its status and its move. | Every stage shows, an empty one too: "Nothing shipped yet". A lane shows its first cards; its count stays its total. |
| Record          | The picked card as the document it is, a checklist of what the next stage needs, and the move.                                                                    | The first stuck card is picked when the page opens. On a phone the record opens over the board, with a way back.     |

## What makes it work

Taste that has served this job, yours to replace with your own.

- **The board is the page.** Where work piles up is the answer, so the lanes get the room; the record sits beside them, so opening a card never hides the board.
- **Color carries order and age.** Stage colors in one left-to-right order on the counts, the charts and the lane headers make a stage read the same everywhere; on a card only a stuck age is toned, besides its identity mark, so the stuck ones stand out at a glance.
- **The move sits on the card.** A card that can move carries its move, named for the card ("Mark next step: Leeds"), apart from the button that opens it, so moving work on takes one click.
- **Orderly and spatial**, in the instance's look (`visual-design.md`, section 2): lanes as tinted columns of one width on its near-white page, white cards lifted inside them, read as a place work lives rather than a report.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Header     title · "12 requests are pending; 3 have waited over a week"   [Owner]
Stage row  [ Pending 12 ] [ Approved 8 ] [ Shipped 5 ] [ Delivered 40 ]
Lanes      | Pending      | Approved     | Shipped      | Delivered    |   Record   [ picked card's record ]
           | card · age   | card · age   | card         | card         |            [ checklist · Move on   ]
```

As components: `AppShell(elevation="shadow", width="full") › PageHeader(a filter in actions, data-app-filters) › KpiRow(KpiTile per stage, its change a status toned where items are stuck), or a ChartCard › Chart of a funnel or stacked row question › the app's Board(Lane(BoardCard…)…) beside RecordPane(Receipt or Ledger) over DecisionPane(Checklist, its primary the move)`.

If you use the template's parts: `KpiTile` per stage, `RecordPane` with a `Receipt` or `Ledger`, `DecisionPane` with a `Checklist`, `StatusChip`, `RowAction` (`main`) for a card's move, and a part of your own (`Lane` with its count and empty state, `BoardCard` on `Card`: default, picked, stuck) built from the primitives in `src/components/ui` and the theme's scales. The lane and the card are the board's own. The System marks the record component `(record)` whichever it is, `RecordPane` or your own. Each query sits in `QueryPanel` and each move runs through `useAction` (`data-app-actions`), whatever draws them.

**Variations that keep the signature**, for `BRIEF.md`: lanes by day (start dates, due dates) when work is planned by date; swimlanes, the lanes repeated per owner or team, when the question is who is stuck; a chart of items by stage over time under the board when the request asks whether work is moving.

## Signature

Lanes in the order work moves, under the stage counts, beside the picked card's record and its move. `npm run check:design` fails a board without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Every stage shows, empty ones too, and a lane's count is its total, even when it shows fewer cards. On a phone the board scrolls sideways inside itself, never the page.
- Moving an item runs an action (`data-app-actions`); nothing changes only in local state. A board whose only action sits behind a closed panel shows none on the page.
