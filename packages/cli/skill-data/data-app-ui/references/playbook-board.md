# Playbook: Board

## The job

An internal app for items moving through stages, shown by where they stand: access requests from pending to granted, renewals from contacted to signed, tickets by status. The user sees where work piles up, opens an item, and moves it on.

**Pick it when** the request names statuses, stages, a pipeline, a board, "by status" or "by day", or the data has a status column of 3 to 7 values that work moves through. Not when the user decides one item at a time from a sorted queue (Desk). For example:

- "Track access requests from pending to granted."
- "A pipeline of renewals by stage."
- "Onboarding tasks for new hires by start date."

## Information design

The page answers these, in the order its user asks them:

1. **How much is at each stage?** The count per stage, and what is stuck.
2. **Where does each item stand?** The lanes, in the order work moves, with each card's age.
3. **What is this one, and does it meet the rules?** The picked card's record, and a checklist of what the next stage needs.
4. **Move it on.** The move as one button, with what it runs.

| Region          | What it shows                                                                                                                                                     | States                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Header          | The title and one sentence from the data, the count and the headline: "12 requests are pending; 3 have waited over a week". A filter if asked.                    | Left out while loading.                                                                                              |
| Stage counts    | Each stage's total, the stuck ones toned; whether work is moving, as a `spark` chart beside them or a line in the header sentence.                                | A placeholder at its height while loading.                                                                           |
| Lanes (PRIMARY) | A lane per stage in the order work moves, then the statuses the request didn't name; in each, cards with the name, its context, its age, its status and its move. | Every stage shows, an empty one too: "Nothing shipped yet". A lane shows its first cards; its count stays its total. |
| Record          | The picked card as the document it is, a checklist of what the next stage needs, and the move.                                                                    | The first stuck card is picked when the page opens. On a phone the record opens over the board, with a way back.     |

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
AppShell
├─ PageHeader
├─ KpiRow › KpiTile
├─ Board › Lane › BoardCard          the app's own
├─ RecordPane (record) › Receipt | Ledger
└─ DecisionPane › Checklist
```

## Signature

Lanes in the order work moves, under the stage counts, beside the picked card's record and its move. `npm run check:design` fails a board without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Every stage shows, empty ones too, and a lane's count is its total, even when it shows fewer cards. On a phone the board scrolls sideways inside itself, never the page.
- A card that can move carries its move, named for the card ("Mark next step: Leeds"), apart from the button that opens it.
- Moving an item runs an action (`data-app-actions`); nothing changes only in local state. A board whose only action sits behind a closed panel shows none on the page.
