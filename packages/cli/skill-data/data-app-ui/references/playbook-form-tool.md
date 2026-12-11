# Playbook: Form-led tool

## The job

An internal app built around one action that takes inputs: propose a renewal, raise a purchase order, log an incident, flag an account for follow-up, quote a price. The user picks what the entry is about, reads its record, fills the form, and saves.

**Pick it when** the request names an entry, a request, a log, submit, record, quote, a calculator, "a form to …", or one action the whole app exists to run. Not when the action is a yes or no on each item of a queue (Desk). For example:

- "Prepare renewal proposals for accounts renewing soon."
- "A form for office managers to raise a purchase order."
- "Flag an account for follow-up, with a reason."

## Information design

The page answers these, left to right:

1. **Which one?** The accounts, projects or products the entry can be about, the ones that need it most first.
2. **What is it?** The picked one's record: who and what it is, why it is here, and the measure the entry changes as a small trend.
3. **What do I enter?** The form: its choices from the data, its defaults and limits, and the button that saves it.
4. **Did it work?** The result in words, and the entry among the ones before it.

The header sentence carries the count and the headline: "Two accounts need a renewal proposal this week".

## Reference layout

```
Header    title · "Two accounts need a renewal proposal this week"
Stats     [ renewing ARR ] [ at risk ] [ forecast ] [ proposals saved ]      optional
Body      [ table 7fr: account · renews · health · signal · ARR ]   [ Record 5fr: name · status ·  ]
          [ the picked row on the tint                         ]   [ meta · trend · two reasons    ]
          [                                                    ]   [ Action: discount · term       ]
          [                                                    ]   [ [Save renewal proposal]       ]
          [                                                    ]   [ Runs "Save renewal proposal"  ]
Phone     the table as a list; choosing a row opens its record and the form
```

| Region | Anatomy                                                                                                                                                                                                                                           | States                                                                         |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Header | The title and one sentence from the data (`summarySentence`): the count and the headline.                                                                                                                                                         | Left out while loading.                                                        |
| Stats  | Optional: 3 or 4 tiles about what the entries change, one with a small chart inside when the flow matters (`layout-blocks.md`).                                                                                                                   | A skeleton at its height.                                                      |
| List   | List and detail (`layout-blocks.md`), or a compact table whose picked row sits on the tint: the name and its context in one cell, a toned score, the signal in words, the amount right-aligned. Three to five columns; no date or figure wraps.   | "Nothing to propose this week" as good news.                                   |
| Record | The PRIMARY region with the form: the picked item's profile, its status chip, its meta line, the measure the entry changes as a small trend, and its reasons as lines each with a toned dot (`layout-blocks.md`, _The record as a document_).     | A skeleton while the picked row's detail loads.                                |
| Form   | A `<form onSubmit>` under the record: sections of labelled fields when the entry has more than a few, choices from queries (`data-app-filters`), one filled button named for what it saves, and a caption naming the action (`data-app-actions`). | Choices loading; each field's error says how to fix it; pending, done, failed. |

**Variations that keep the signature**, for `BRIEF.md`: an entry about nothing in particular (log waste at the end of a shift) drops the list and leads with the form, its record the entries already logged today; a projection chart over a one-line action bar when the user needs to see the effect of a quantity before saving; a compact form across the top with the log under it when people enter many in a row.

**Components to name in the System:** the list row or table row (default, picked), the record, marked `(record)`, the field (default, focus, error, disabled), the submit bar with its one primary button and caption (idle, pending, done, failed), and the tiles if the page has them. `QueryPanel` around each query; `useAction` (`data-app-actions`) behind the submit.

## Aesthetic direction

An internal tool, focused and roomy: the neutral look (`visual-design.md`, section 2), white cards on a white page with the tint for the stat tiles, the list's well and the picked row. Labels above fields, the one filled primary button, in the look's second hue, full width at the foot of the form. Color only on scores and state, and the one highlight the look keeps.

## Signature

A list, the picked item's record, and the form that saves an entry about it. `npm run check:design` fails a form-led tool without a `<form>`, without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Choices come from queries, never a hard-coded list; every field has a label and an error that says how to fix it.
- The button reads as a button at a glance and says what happens, and the caption names the action it runs and what it saves.
- After a save: the result in words in a status line (`role="status"`), the form ready for the next entry, and the saved entry where the list or the log shows it.
- At 390px the list comes first, a row opens its record and form full width, and nothing overflows the page.
