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

**Build it from** _Story parts_ in `layout-blocks.md` (a figure per chapter, every number in a sentence set off, a ranking) and this anatomy:

- **Running head.** Sticky at the top on the paper, a hairline (the ink at 14%) under it. A 3px progress bar, its fill the accent at `transform: scaleX(<progress>)` from the left; then a row up to 1200px wide, `padding: 12px 32px` (16px at the sides under 900px): the title in the story face at 18px italic with an ellipsis, and "Long read · 6 min" at 14px tabular in `--story-ink-muted`.
- **Layout.** A grid `200px minmax(0, 68ch)`, centred, 64px apart, `padding: 48px 32px 96px`; under 900px one column, `padding: 24px 16px 64px`, and no rail.
- **Rail.** Sticky at `top: 88px`: "Contents" at 12px/700, `letter-spacing: 0.1em`, uppercase, muted; the chapters as buttons on a hairline left border, `padding: 7px 12px`, 15px in `--story-ink-muted` behind a 2px transparent left border, numbered "01", "02" in tabular figures. The one being read takes the accent's border, the ink, 600 and `aria-current="true"`; a click scrolls its chapter in with `scrollIntoView({ block: "start" })`, smooth unless motion is reduced.
- **Column.** The story face at 18px/1.65. The title at `clamp(36px, 5vw, 56px)`/700, `line-height: 1.05`, `-0.015em`, balanced; the standfirst 16px under it at 21px/1.5 in `--ink-muted`, then 24px before the first chapter.
- **Chapter.** `padding-top: 48px`, `scroll-margin-top: 72px`. A kicker "Chapter 2 · The hotels" at 12px/700, `0.1em`, uppercase, in the emphasis color (a CSS counter numbers it); the headline at `clamp(28px, 4vw, 40px)`/700, `line-height: 1.12`, 20px over the body; paragraphs 24px apart. A figure in the column takes a 2px rule in the ink above it, 16px over its value.
- **Reading position.** The chapter being read is the last whose top has passed 30% of the viewport's height; the progress is `-top / (height - innerHeight)` of the read, clamped to 0 to 1 (1 when it fits). Update both on `window.addEventListener("scroll", update, { capture: true, passive: true })` and on `resize`: a scroll event doesn't bubble, and the window sees it while capturing whichever element scrolls. The reading time is the words outside `<figure>` over 230 a minute, at least 1: a chart's labels are text in the page, and counted they make a long read of charts hundreds of minutes long.

Name in the System each part you build (a progress mark, the plate a figure sits on): the stories that read best draw their own, from one object of their subject.

## Aesthetic direction

Editorial: a reading column under 70 characters in the story face, generous leading, figures in white cards breaking the column, each chart's main series in the accent and the comparison in the second hue. The running head stays quiet.

## Signature

An argument in chapters, each a claim, its evidence and one figure. `npm run check:design` holds a story to no chart floor, and flags a chapter over 220 words. Also check:

- Each chapter's headline is a claim with its number, never a topic ("Sales overview").
- Every number in the prose comes from a query, set off as _Story parts_ says.
- The column stays under 70 characters; one figure per chapter, captioned with its source and period.
- A chapter over about 220 words is split: `npm run check:design` flags it.
- The chapters build the argument in order, and the last one says what it adds up to.
