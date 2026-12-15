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

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Article
└─ Chapter › Num, Figure
```

## Signature

An argument in chapters, each a claim, its evidence and one figure. `npm run check:design` holds a story to no chart floor, and flags a chapter over 220 words. Also check:

- Each chapter's headline is a claim with its number, never a topic ("Sales overview").
- Every number in the prose comes from a query, set off as _Story parts_ says.
- One figure per chapter, never a number alone: its label, what makes it news, its source and its period (`formatWindow(completeWindow(…))`).
- Two to four short paragraphs per chapter.
- A chapter over about 220 words is split: `npm run check:design` flags it.
- The chapters build the argument in order, and the last one says what it adds up to.
