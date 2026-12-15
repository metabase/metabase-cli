# Playbook: Long read

## The job

A report read from top to bottom that builds one argument from the data: how the year went, why March fell, what changed after a new menu.

**Pick it when** the request says report, long read, explain, analysis, write-up, chapters, or a review that is read rather than presented. Not when it is presented (Deck) or tapped through (Story cards).

**The job:** make one argument in 3 to 7 chapters, each a claim, the evidence for it, and the figure that shows it. The playbook fixes the job, the regions and the floor; how the page is composed is yours.

## Information design

| Region             | Job                                                                                                          | States                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Opening            | The title as a claim or a name, and a standfirst of one or two sentences from the data.                      | The standfirst waits for its numbers.                         |
| Chapters (PRIMARY) | Each: a label, a headline claim with its number, two to four short paragraphs with live numbers, one figure. | A chapter whose query comes back empty is left out.           |
| Contents rail      | The chapters, the one being read marked, each a jump.                                                        | Hidden on a phone.                                            |
| Running head       | The title, the reading time and a progress bar.                                                              | In view as the reader scrolls, so they know how far they are. |

## What makes it work

Taste that has served this job, yours to replace with your own.

Editorial: a reading column under 70 characters, generous leading, charts on white plates breaking the column, each chart's main series in the accent and the comparison in the second series color. The running head stays quiet.

The figure's kind follows the chapter's claim: a fitted line for a turn in a trend, bars from 0 for a few amounts an audience reads by height, a sorted `row` for a ranking.

Shapes that work:

- **Column and rail.** The chapters in the column, each figure after its paragraphs. Suits four or more chapters.
- **Opening figure.** One wide chart in the first chapter that the later chapters take apart, turn by turn. Suits a story that is one series (a year's revenue) and its turns.
- **A figure per claim.** Each chapter's number as its own figure, its chart in a second only where the number can't carry the claim alone. Suits chapters that are a list of findings.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Article(title, standfirst, chapters)      the running head, the contents rail, the column
├─ Chapter "Spring"   headline · paragraphs with Num accent · Figure(value | chart)
├─ Chapter "Summer"   …
└─ Chapter "What it adds up to"
```

`Article` holds the page: the running head with the title, "Long read · 6 min" and a progress bar, the contents rail marking the chapter being read, and a column under 70 characters on the story's paper. It counts the reading time from the prose alone, and on a phone drops the rail. Inside it, in the template's parts (`components.md`, _A long read_):

- **`Chapter`.** A short `label` for the rail ("The hotels"), numbered on its own; a `headline` that is a claim with its number; two to four short paragraphs, every figure in a `Num accent`; then one `Figure`.
- **`Figure`.** One number (`value`) or one chart (`chart`, a `StaticQuestion` at the width it is given), never a number alone: its `label`, what makes it news (`note`), its `source` and its `period` from `formatWindow(completeWindow(…))`.

## Signature

An argument in chapters, each a claim, its evidence and one figure. `npm run check:design` holds a story to no chart floor, and flags a chapter over 220 words. Also check:

- Each chapter's headline is a claim with its number, never a topic ("Sales overview").
- Every number in the prose comes from a query, set off as _Story parts_ says.
- The column stays under 70 characters; one figure per chapter, captioned with its source and period.
- A chapter over about 220 words is split: `npm run check:design` flags it.
- The chapters build the argument in order, and the last one says what it adds up to.
