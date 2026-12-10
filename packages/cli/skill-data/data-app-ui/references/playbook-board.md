# Playbook: Board

Items moving through stages, shown by where they stand: reorder requests from pending to shipped, renewals from contacted to signed, tickets by status.

**Fits when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of 3 to 7 values that work moves through. Not when the user decides one item at a time from a sorted list (Desk).

**The job:** see where every item stands and what is stuck, and move or act on one. The playbook fixes the job, the regions and the floor; how the regions sit is yours to compose for this request.

## Regions and their states

| Region          | Job                                                                                             | States                                                                                        |
| --------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Header          | The title and one sentence from the data: "12 requests are pending; 3 have waited over a week". | Left out while loading.                                                                       |
| Lanes (PRIMARY) | One lane per status or day, in the order work moves, each with its total count.                 | Every status shows, an empty one too: "Nothing shipped yet". Skeleton lanes.                  |
| Cards           | Each item's name, one line of context (store, owner, age), a toned badge and its key number.    | A lane shows its first cards, then "Show N more".                                             |
| Open item       | The picked card's record and the action that moves it on.                                       | Left out until a card is picked, never a "Pick a request" pane; the action's result in words. |
| Filter          | Narrow the board to one store, owner or period (`data-app-filters`).                            | "No requests match these filters" with a reset.                                               |

## Compositions

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **Board by day, record beside.** A lane per day (start dates, due dates), the picked card's record and its action in a side panel. Wins when the work is planned by date rather than by status, such as onboarding new hires.
- **Lanes and record.** Lanes per status across the page, the open card's record and action below. Wins with 3 to 6 statuses and up to about 50 items in each.
- **Swimlanes.** The lanes repeated in a row per owner or store, each row headed by its name and count. Wins when the question is "who is stuck", not "what is stuck".

## Start from

`groupIntoLanes(rows, (row) => row.status, ORDER)`; `Board`, `Lane` (`title`, `tone`, `count`, `emptyTitle`), `LaneCard` (`title`, `meta`, `mark`, `badge`, `value`, `onSelect`); `RecordPane`, `ActionPanel`; `Pill` with `toneFor`, `Avatar`, `Swatch`; `QueryPanel`.

## Checklist

- Lanes in the order work moves, from the request or the data, every status shown.
- A lane's count is its total, even when it shows fewer cards.
- Each card shows its age or value, toned against a threshold, so a stuck item stands out.
- Moving an item runs an action (`data-app-actions`); nothing changes only in local state.
- At 390px the board scrolls sideways inside itself, never the page.
