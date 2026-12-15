# Playbook: Deck

## The job

Slides presented to a room from live data: a board deck, a quarterly review, a monthly business review. One claim per slide, shown, not written: a chart on most slides, the presenter's words in the notes.

**Pick it when** the request says deck, slides, present, a board or team meeting, or speaker notes. Not when people read it alone at their own pace (Long read) or tap through it on a phone (Story cards).

## Information design

| Region          | Job                                                                                                                                       | States                                                                       |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Slide (PRIMARY) | A headline claim with its number, one figure that shows it (a Metabase chart on most slides), and little else: the talk carries the rest. | A placeholder in the figure while it loads; a slide with no data is dropped. |
| Speaker notes   | What the presenter says over the slide, from the same queries: the why, the comparison, the caveat.                                       | Shown or hidden from the deck bar.                                           |
| Deck bar        | The deck's name, "Slide 3 of 12", the notes toggle and the arrows.                                                                        | In view on every slide.                                                      |
| Title slide     | The deck's subject and period.                                                                                                            | Waits for the period's query.                                                |

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Deck                                  the app's own, with components.md's Stories of cards and slides
├─ deck bar
├─ Slide › Figure › StaticQuestion, Num
└─ speaker notes
```

## Signature

One claim per slide, shown by a chart. `npm run check:design` holds a story to no chart floor, and flags a slide over 45 words. Also check:

- Most slides show their claim in a chart; a slide of only words usually reads better as notes.
- Every number has its period and its source in the figure's caption.
- The arrow keys move the deck, and the counter says where the presenter is.
- Only the current slide is mounted; on a phone a slide grows with its content rather than keep a ratio.
- The speaker notes show at the start, and a toggle in the deck bar with `aria-pressed` shows and hides them.
- Charts read from the back of the room, their legends whole and their labels uncut.
