# Playbook: Deck

## The job

Slides presented to a room from live data: a board deck, a quarterly review, a monthly business review.

**Pick it when** the request says deck, slides, present, a board or team meeting, or speaker notes. Not when people read it alone at their own pace (Long read) or tap through it on a phone (Story cards).

**The job:** one claim per slide, shown, not written: a chart on most slides, the presenter's words in the notes. The playbook fixes the job, the regions and the floor; how each slide is composed is yours.

## Information design

| Region          | Job                                                                                                                      | States                                                                    |
| --------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| Slide (PRIMARY) | A headline claim with its number, one figure that shows it (a Metabase chart on most slides), and at most one more line. | A skeleton in the figure while it loads; a slide with no data is dropped. |
| Speaker notes   | What the presenter says over the slide, from the same queries: the why, the comparison, the caveat.                      | Toggled from the deck bar.                                                |
| Deck bar        | The deck's name, "Slide 3 of 12", the notes toggle and the arrows.                                                       | Always visible.                                                           |
| Title slide     | The deck's subject and period, on a story ground.                                                                        | Waits for the period's query.                                             |

## Reference layout

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **Claim and chart.** Every slide between the title and the close: the headline across the top, one chart filling the rest, its caption under it. Wins for a review that walks through trends.
- **Number, then why.** A big-number slide, then a chart slide that explains it, in pairs. Wins for a short deck of 3 or 4 headline results.
- **Section openers.** A title slide on a story ground for each area (sales, regions, products), then two or three chart slides under it. Wins for a long deck that covers several areas.

**Start from:** `Slides` of `Slide` (`headline`, `figure`, `notes`, `ground`); `Figure` with a `StoryChart` inside (a `StaticQuestion` in it), or with `value` for a number slide; `Ranking`; `Num`; `formatWindow(completeWindow(…))`. A story has no top bar. Name in the System the story parts you use and each component of your own (a progress mark, the plate a figure sits on): the stories that read best draw their own, from one object of their subject.

## Aesthetic direction

Built for the back of a room: a white slide on the near-neutral page, the headline at 28px or more, one chart filling the rest with few series and direct labels, nothing under 14px. Title and section slides take a story ground from the accent or the second hue.

## Signature

One claim per slide, shown by a chart. `npm run check:design` holds a story to no chart floor, and flags a slide over 45 words. Also check:

- A chart on at least two of every three slides; a slide of only words belongs in the notes.
- At most one supporting line on a slide: `npm run check:design` flags a slide over 45 words.
- Every number has its period and its source in the figure's caption.
- The arrow keys move the deck, and the counter says where the presenter is.
- Charts read from the back of the room: few series, direct labels, nothing under 14px.
