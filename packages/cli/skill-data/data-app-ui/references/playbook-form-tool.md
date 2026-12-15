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

| Region | What it shows                                                                                                                                         | States                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Header | The title and one sentence from the data, the count and the headline: "Two accounts need a renewal proposal this week".                               | Left out while loading.                                                        |
| Stats  | Optional: 3 or 4 numbers about what the entries change, and a small trend beside them when the flow matters.                                          | Each number blank while it loads.                                              |
| List   | The ones that need it most first: the name, the signal and its context in words ("Health 42 · renews in 12 d"), the amount.                           | "Nothing to propose this week" as good news.                                   |
| Record | With the form, the PRIMARY region: the picked item's profile, its status, who and when, the measure as a small trend, its reasons.                    | Loading while the picked row's detail loads.                                   |
| Form   | The fields, in labelled sections when the entry has more than a few; choices from queries; the save, named for what it saves, and the action it runs. | Choices loading; each field's error says how to fix it; pending, done, failed. |

## What makes it work

Taste that has served this job, yours to replace with your own.

- **Pick, read, then enter.** The list, the record and the form sit side by side, so the reader checks the record while filling the form and never loses the list.
- **Focused and roomy**, in the instance's look (`visual-design.md`, section 2): white panels on its near-white page, the tint on the picked row, labels above fields, and the one filled button at the foot of the form, so the eye ends where the entry is saved.
- **Color means something.** Kept to scores and state, and the look's blue on the selection and the one primary, a colored mark is always worth reading.

## One way to build it

A default layout. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
Header    title · "Two accounts need a renewal proposal this week"
Stats     [ renewing ARR ] [ at risk ] [ forecast ] [ proposals saved ]      optional
Body      [ List: account · renews ]  [ Record: name · status       ]  [ Form: discount · term      ]
          [ the picked row filled   ]  [ meta · trend · two reasons  ]  [ [Save renewal proposal]   ]
          [ next account · ARR      ]  [                             ]  [ Runs "Save renewal proposal" ]
Phone     the list; choosing a row opens its record and the form, with a way back
```

As components: `AppShell(width="full") › PageHeader › KpiRow(KpiTile…, optional) › DeskPanes(list: QueueList(QueueItem…), record: RecordPane(StatusChip, Chart size spark, the reasons as lines each with a toned dot), decision: <form onSubmit>(DecisionPane(fields, primary type "submit", no alternative)))`. Many rows compared on their figures suit a `DataTable` instead (`IdentityCell` first, up to 4 columns, an "Open" `RowAction`), the record beside it.

If you use the template's parts: `DeskPanes`, `QueueList` and `QueueItem` (default, picked) or `DataTable` with `RowAction`, `RecordPane` with `StatusChip` and a `Chart` of size `spark`, `DecisionPane` (idle, pending, done, failed), `KpiTile` if the page has tiles, and a part of your own (the field: default, focus, error, disabled; the reasons list) built from the primitives in `src/components/ui` (`npx shadcn add input label`, not `select`, whose overlay the sandbox blocks) and the theme's scales. The System marks the record component `(record)` whichever it is, `RecordPane` or your own. Each query sits in `QueryPanel`, the choices come through `data-app-filters`, and the submit runs through `useAction` (`data-app-actions`), whatever draws them.

**Variations that keep the signature**, for `BRIEF.md`: an entry about nothing in particular (log waste at the end of a shift) drops the list and leads with the form, its record the entries already logged today; a projection chart over a one-line action bar when the user needs to see the effect of a quantity before saving; a compact form across the top with the log under it when people enter many in a row.

## Signature

A list, the picked item's record, and the form that saves an entry about it. `npm run check:design` fails a form-led tool without a `<form>`, without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Choices come from queries, never a hard-coded list; every field has a label and an error that says how to fix it. The save runs once, from the form's `onSubmit`.
- After a save: the result in words in a status line (`role="status"`), the form ready for the next entry, and the saved entry where the list or the log shows it.
- On a phone a row opens its record and form across the screen, with a way back, and nothing overflows the page.
