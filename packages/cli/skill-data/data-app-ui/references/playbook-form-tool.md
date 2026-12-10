# Playbook: Form-led tool

## The job

A tool built around one form that runs one action: request a reorder, log waste, flag a store for follow-up, quote a price. The data shapes the form, and the charts beside it show what the change affects before the user commits.

**Pick it when** the request names an entry, a request, a log, submit, record, quote, a calculator, "a form to …", or one action the whole app exists to run. Not when the action is one step in reviewing a queue (Desk). For example:

- "A form for store managers to request a reorder."
- "Log waste at the end of each shift."
- "Flag a store for follow-up, with a reason."

## Information design

The page answers these, left to right:

1. **What am I entering?** The form: its choices from the data, its defaults and limits.
2. **What does it affect?** For the choice in the form (the store, the product), the measure the action changes, over time and against its peers.
3. **Did it work, and what came before?** The result in words, and the recent entries the new one joins.

## Reference layout

```
Header   title · one sentence from the data
Body     [ Form                     ]   [ chart: the picked item over time    ]
         [ sections, fields, submit ]   [ chart: the picked item against peers ]
Log      [ recent entries, the new one marked, 10 rows                         ]
```

| Region | Build it from                                                                                                                                                                                             | States                                                                                            |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Header | `PageHeader` with `summarySentence`.                                                                                                                                                                      | Left out while loading.                                                                           |
| Form   | The PRIMARY region, at about 5fr: a `ToolForm` of `FormSection`s with `FieldRow`s, choices from queries (`data-app-filters`), ending in a `SubmitBar` that names the action it runs (`data-app-actions`). | Choices loading; each field's error says how to fix it; pending, done, failed.                    |
| Charts | Two `Panel`s stacked at about 4fr beside the form, each a `StaticQuestion` filtered to the form's current choice: a `line` of the measure over time, a sorted `bar` of it against its peers.              | Filtered to the form's default choice from the start; a skeleton at the chart's height; an error. |
| Log    | A `StaticQuestion` table of the recent entries, newest first, names joined in the query.                                                                                                                  | "No reorders yet" before the first; the new entry marked once saved.                              |

**Variations that keep the signature**, for `BRIEF.md`: a projection chart over a one-line action bar (product, quantity, supplier, Reorder) when the user needs to see the effect of the quantity before committing; a compact form across the top with the two charts and the log under it when people enter many in a row.

**Start from:** `StaticQuestion` in a `ChartFrame` inside a `Panel`; `ToolForm`, `FormSection`, `FieldRow`, `SubmitBar`; `PageHeader`; a `StaticQuestion` table for the log; `Pill`, `StatusDot`; `QueryPanel`. Lay the form and the charts out in your own grid with `minmax(0, 5fr) minmax(0, 4fr)`, stacking under 900px.

## Aesthetic direction

Focused and roomy: the form is one white card with generous spacing (24px between sections), labels above fields, the submit bar's primary button in the accent. The charts beside it are quieter, shorter cards that update as the choice changes, the picked item in the accent and its peers in a neutral. The log under them is a plain table.

## Signature

A form beside two charts of what it changes. `npm run check:design` fails a form-led tool without a `ToolForm` or `<form>`, and any app page with fewer than 2 Metabase charts. Also check:

- Choices come from queries, never a hard-coded list; every field has a label and an error that says how to fix it.
- The button says what happens, and the caption names the action it runs and what it saves.
- After a submit: the result in words, the form ready for the next entry, and the saved entry in the log.
