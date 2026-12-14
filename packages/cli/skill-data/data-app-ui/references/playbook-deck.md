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

Compositions to adapt, for example:

- **Claim and chart.** Every slide between the title and the close: the headline across the top, one chart filling the rest, its caption under it. Wins for a review that walks through trends.
- **Number, then why.** A big-number slide, then a chart slide that explains it, in pairs. Wins for a short deck of 3 or 4 headline results.
- **Section openers.** A title slide on a story ground for each area (sales, regions, products), then two or three chart slides under it. Wins for a long deck that covers several areas.

**Build it from** components.md's _Stories of cards and slides_ (the deck bar and its keys, the story grounds for title and section slides, the word count), a `Figure` on each slide with a `StaticQuestion` as its `chart`, `Num` for a number in a sentence, and the deck's own `Deck` and `Slide`, from the primitives and the scales:

- **Stage.** The page is the paper with a touch of the ink. Under the deck bar, one slide centred, as large as the screen holds at 16:9. Only the current slide is mounted.
- **Slide.** 16:9, on the paper or its ground, rounded, lifted on a soft shadow in the ink, its parts in one column. The headline in the story face at `text-headline`, bold, on one or two lines; the `Figure` fills the middle; one line under it at `text-lead` in `--ink-muted`. A footer with the deck's name and the slide's number at either end, tabular, a hairline above. On a phone the slide drops its ratio and grows with its content.
- **Speaker notes.** Under the slide at its width, on the paper in a hairline frame, at `text-read`, under a "Speaker notes" `text-kicker` label in the muted ink. A "Speaker notes" `Button` in the deck bar, with `aria-pressed` and filled while on, shows and hides them; they start shown.

## Aesthetic direction

Built for the back of a room: a white slide on the near-neutral page, the headline at `text-headline` or larger, one chart filling the rest with few series and direct labels, no text smaller than body text. Title and section slides take a story ground from the accent or the second hue.

## Signature

One claim per slide, shown by a chart. `npm run check:design` holds a story to no chart floor, and flags a slide over 45 words. Also check:

- A chart on at least two of every three slides; a slide of only words belongs in the notes.
- At most one supporting line on a slide: `npm run check:design` flags a slide over 45 words.
- Every number has its period and its source in the figure's caption.
- The arrow keys move the deck, and the counter says where the presenter is.
- Charts read from the back of the room: few series, direct labels, no text smaller than body text.
