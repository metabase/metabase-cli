# Playbook: Form-led tool

## The job

An internal app built around one action that takes inputs: propose a renewal, request a reorder, log waste, flag a store for follow-up, quote a price. The user picks what the entry is about, reads its record, fills the form, and saves.

**Pick it when** the request names an entry, a request, a log, submit, record, quote, a calculator, "a form to …", or one action the whole app exists to run. Not when the action is a yes or no on each item of a queue (Desk). For example:

- "Prepare renewal proposals for accounts renewing soon."
- "A form for store managers to request a reorder."
- "Flag a store for follow-up, with a reason."

## Information design

The page answers these, left to right:

1. **Which one?** The accounts, stores or products the entry can be about, the ones that need it most first.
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

| Region | Build it from                                                                                                                                                                                                                                                                           | States                                                                         |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Header | `PageHeader` with `summarySentence`: the count and the headline.                                                                                                                                                                                                                        | Left out while loading.                                                        |
| Stats  | Optional: a `StatStrip` of 3 or 4 `Stat`s about what the entries change, one with a small chart inside (`chart`) when the flow matters.                                                                                                                                                 | A skeleton at its height.                                                      |
| List   | `ListDetail` with a `ListPane` of `ListRow`s, or a compact table whose picked row sits on the tint: the name with its `Avatar`, the date, a toned score, the signal in words, the amount.                                                                                               | "Nothing to propose this week" as good news.                                   |
| Record | The PRIMARY region with the form: a `RecordPane` with its `status` `Pill`, its `meta` line, the measure the entry changes as `trend` (a small `StaticQuestion` or a `Sparkline`), and its reasons as `StatusDot` lines (`layout-blocks.md`, _The record as a document_).                | A skeleton while the picked row's detail loads.                                |
| Form   | An `ActionPanel` under the record, or a `ToolForm` of `FormSection`s when the entry has more than a few fields: choices from queries (`data-app-filters`), each `Field` labelled, one `primary` button named for what it saves, and a `caption` naming the action (`data-app-actions`). | Choices loading; each field's error says how to fix it; pending, done, failed. |

**Variations that keep the signature**, for `BRIEF.md`: an entry about nothing in particular (log waste at the end of a shift) drops the list and leads with the form, its record the entries already logged today; a projection chart over a one-line action bar when the user needs to see the effect of a quantity before saving; a compact form across the top with the log under it when people enter many in a row.

**Start from:** `ListDetail`; `ListPane`, `ListRow`, `Avatar`, `Pill` with `toneFor`; `RecordPane` with `trend` and `StatusDot`; `ActionPanel` with `Field`s, or `ToolForm`, `FormSection`, `FieldRow`, `SubmitBar`; `StatStrip` and `Stat` with `chart`; `PageHeader`; `useAction` (`data-app-actions`); `QueryPanel`.

## Aesthetic direction

An internal tool, focused and roomy: the neutral look (`visual-design.md`, section 2), white cards on a white page with the tint for the stat tiles, the list's well and the picked row. Labels above fields, the one near-black primary button full width at the foot of the form. Color only on scores and state, and the one highlight the look keeps.

## Signature

A list, the picked item's record, and the form that saves an entry about it. `npm run check:design` fails a form-led tool without a `ToolForm` or `<form>` (an `ActionPanel` is one), without a record, or without an action it runs; charts are optional. Also check:

- Choices come from queries, never a hard-coded list; every field has a label and an error that says how to fix it.
- The button says what happens, and the caption names the action it runs and what it saves.
- After a save: the result in words in the panel's `status`, the form ready for the next entry, and the saved entry where the list or the log shows it.
- At 390px the list comes first, a row opens its record and form full width, and nothing overflows the page.
