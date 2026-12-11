# Playbook: Long read

## The job

A report read from top to bottom that builds one argument from the data: how the year went, why March fell, what changed after a new menu.

**Pick it when** the request says report, long read, explain, analysis, write-up, chapters, or a review that is read rather than presented. Not when it is presented (Deck) or tapped through (Story cards).

**The job:** make one argument in 3 to 7 chapters, each a claim, the evidence for it, and the figure that shows it. The playbook fixes the job, the regions and the floor; how the page is composed is yours.

## Information design

| Region             | Job                                                                                                          | States                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Opening            | The title as a claim or a name, and a standfirst of one or two sentences from the data.                      | The standfirst waits for its numbers.               |
| Chapters (PRIMARY) | Each: a label, a headline claim with its number, two to four short paragraphs with live numbers, one figure. | A chapter whose query comes back empty is left out. |
| Contents rail      | The chapters, the one being read marked, each a jump.                                                        | Hidden under 900px.                                 |
| Running head       | The title, the reading time and a progress bar.                                                              | Always visible.                                     |

## Reference layout

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **Column and rail.** A 65-character column, the contents rail on the left at desktop width, each figure in the column after its paragraphs. Wins for four or more chapters.
- **Figures in the margin.** The prose column with each figure beside its paragraph at desktop width, and inline on a phone. Wins when every chapter has a small chart the prose points at.
- **Opening figure.** One wide chart under the title that the chapters then take apart, turn by turn. Wins when the story is one series (a year's revenue) and its turns.

**Start from:** `LongRead` (`title`, `standfirst`) of `Chapter` (`label`, `headline`); `Num` for every number in a sentence; `Figure` with a `StoryChart` inside, or with `value`; `Ranking`; `formatWindow(completeWindow(…))`. A story has no top bar. Name in the System the story parts you use and each component of your own (a progress mark, the plate a figure sits on): the stories that read best draw their own, from one object of their subject.

## Aesthetic direction

Editorial: a reading column under 70 characters in the story face, generous leading, figures in white cards breaking the column, each chart's main series in the accent and the comparison in the second hue. The running head stays quiet.

## Signature

An argument in chapters, each a claim, its evidence and one figure. `npm run check:design` holds a story to no chart floor, and flags a chapter over 220 words. Also check:

- Each chapter's headline is a claim with its number, never a topic ("Sales overview").
- Every number in the prose is a `Num` from a query.
- The column stays under 70 characters; one figure per chapter, captioned with its source and period.
- A chapter over about 220 words is split: `npm run check:design` flags it.
- The chapters build the argument in order, and the last one says what it adds up to.
