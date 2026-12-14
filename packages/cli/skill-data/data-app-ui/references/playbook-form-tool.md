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
Body      [ List: account · renews ]  [ Record: name · status       ]  [ Form: discount · term      ]
          [ the picked row filled   ]  [ meta · trend · two reasons  ]  [ [Save renewal proposal]   ]
          [ next account · ARR      ]  [                             ]  [ Runs "Save renewal proposal" ]
Phone     the list; choosing a row opens its record and the form, with a way back
```

As components: `AppShell(width="full") › PageHeader › KpiRow(KpiTile…, optional) › DeskPanes(list: QueueList(QueueItem…), record: RecordPane(ChartCard size spark, the reasons), decision: the app's form(DecisionPane(fields)))`.

| Region | Anatomy                                                                                                                                                                                                                                                                                                                                                               | States                                                                         |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Header | `PageHeader`: the title and one sentence from the data (`summarySentence`), the count and the headline.                                                                                                                                                                                                                                                               | Left out while loading.                                                        |
| Stats  | Optional: a `KpiRow` of 3 or 4 `KpiTile`s about what the entries change, and a `ChartCard` of size `spark` beside them when the flow matters.                                                                                                                                                                                                                         | Each tile's `value` is `null` while it loads.                                  |
| List   | `DeskPanes`' list: a `QueueList` of `QueueItem`s, the ones that need it most first: the name, the signal and its context in words as `detail` ("Health 42 · renews in 12 d"), the amount as `figure`. Many rows compared on their figures make a `DataTable` instead (`IdentityCell` first, at most 4 columns, an "Open" `RowAction`), the record beside it.          | "Nothing to propose this week" as good news.                                   |
| Record | The PRIMARY region with the form: a `RecordPane` with the picked item's profile, its `StatusChip`, its `meta` line, the measure the entry changes as a `ChartCard` of size `spark`, and its reasons as lines each with a toned dot.                                                                                                                                   | `RecordPane`'s `loading` while the picked row's detail loads.                  |
| Form   | `DeskPanes`' decision: a `<form onSubmit>` holding a `DecisionPane`, the fields as its children in labelled sections when the entry has more than a few, choices from queries (`data-app-filters`), `primary` named for what it saves with `type: "submit"`, no `alternative`, `caption` naming the action (`data-app-actions`). The save runs once, from `onSubmit`. | Choices loading; each field's error says how to fix it; pending, done, failed. |

**Variations that keep the signature**, for `BRIEF.md`: an entry about nothing in particular (log waste at the end of a shift) drops the list and leads with the form, its record the entries already logged today; a projection chart over a one-line action bar when the user needs to see the effect of a quantity before saving; a compact form across the top with the log under it when people enter many in a row.

**Components to name in the System:** shipped, `DeskPanes`, `QueueList` and `QueueItem` (default, picked) or `DataTable` with `RowAction`, `RecordPane` with `StatusChip` and a `ChartCard` of size `spark`, `DecisionPane` (idle, pending, done, failed), and `KpiTile` if the page has tiles. The app's own, from the primitives in `src/components/ui` (`npx shadcn add input label`, never `select`) and the scales in `src/index.css`: the field (default, focus, error, disabled) and the reasons list. The record, marked `(record)`: `RecordPane`, or the app's own component built on it. `QueryPanel` around each query; `useAction` (`data-app-actions`) behind the submit.

## Aesthetic direction

An internal tool, focused and roomy: the instance's look (`visual-design.md`, section 2), white panels on its near-white page with the tint for the picked row. Labels above fields, the one filled primary button at the foot of the form. Color only on scores and state, and the look's blue on the selection and the one primary.

## Signature

A list, the picked item's record, and the form that saves an entry about it. `npm run check:design` fails a form-led tool without a `<form>`, without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Choices come from queries, never a hard-coded list; every field has a label and an error that says how to fix it.
- After a save: the result in words in a status line (`role="status"`), the form ready for the next entry, and the saved entry where the list or the log shows it.
- On a phone the list comes first, a row opens its record and form across the screen, and nothing overflows the page.
