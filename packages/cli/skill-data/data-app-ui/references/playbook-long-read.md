# Playbook: Long read

A report read from top to bottom that builds one argument from the data: how the year went, why March fell, what changed after a new menu.

**Pick it when** the request says report, long read, explain, analysis, write-up, chapters, or a review that is read rather than presented. Not when it is presented (Deck) or tapped through (Story cards).

## Good practice

- **One argument across the chapters.** Find what the data says before you write: three to seven chapters build it in order, each a claim, the evidence for it and the figure that shows it, and the last says what it adds up to. A chapter that doesn't move the argument is cut, however true it is.
- **Open on the argument.** The title is a claim or a name, and a sentence or two from the data under it says where the read is going.
- **Each chapter's chart fits its claim.** A change as a line, a spread as a histogram or a box plot, a share as bars, a before and after as two marks on one scale. The claim's shape picks the display, not the chapter before it.
- **A recurring figure can carry the argument.** One figure built from the data that comes back in each chapter (the same scale with one more mark, each part's count on one axis, a timeline that fills in) shows the reader where each chapter sits in the whole. `Scale` draws one axis of marks for it; your own SVG from the primitives works too.
- **Color comes from one family of the instance's chart colors**, picked for the subject and named with its reason on `BRIEF.md`'s `Look:` line (_A story's colors_ in `visual-design.md`). `storyPalette` gives the paper, the grounds, the ink and the chart shades; the brand stays out of a story.
- **Numbers live in the prose.** Two to four short paragraphs a chapter, every number in them from a query, set in `Num`. A number the page can't compute is left out, never written in.
- **Keep the reader's place** on a long page: where they are, how much is left, and a way to jump to a chapter.
- **The form is yours.** The opening, how a chapter is laid out, where its figure sits and what recurs come from this argument. `Article` and `Chapter` are one example of a frame, never the layout a long read must take.

## Floor

- A topic headline ("Sales overview", "Revenue by region"): every headline is a claim with its number.
- A number without its source and its period: a figure carries both (`Figure`'s `source`, and `period` from `formatWindow(completeWindow(…))`), and a period that isn't a complete window is written out.
- The same chart type twice without a reason (`check:design`: `chart-repeat`): give the claim the display its shape asks for, or say on a line of `BRIEF.md` why the repeat helps, with "because".
- A number alone as a figure, with no label and nothing that makes it news.
- A chapter whose query comes back empty, shown blank: leave it out.
- A chart of one series whose bars come out about the same length (`check:render`: `flat-chart`): say it in a sentence.
- Something that runs past a phone's edge (`check:render`: `overflow`).
