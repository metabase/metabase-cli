# Playbook: Form-led tool

## The job

An internal app built around one action that takes inputs: propose a renewal, raise a purchase order, log an incident, flag an account for follow-up, quote a price. The user picks what the entry is about, reads its record, fills the form, and saves.

**Pick it when** the request names an entry, a request, a log, submit, record, quote, a calculator, "a form to …", or one action the whole app exists to run. Not when the action is a yes or no on each item of a queue (Desk). For example:

- "Prepare renewal proposals for accounts renewing soon."
- "A form for office managers to raise a purchase order."
- "Flag an account for follow-up, with a reason."

## Information design

The page answers these, in the order its user asks them:

1. **Which one?** The accounts, projects or products the entry can be about, the ones that need it most first.
2. **What is it?** The picked one's record: who and what it is, why it is here, and the measure the entry changes as a `spark` chart.
3. **What do I enter?** The form: its choices from the data, its defaults and limits, and the button that saves it.
4. **Did it work?** The result in words, and the entry among the ones before it.

| Region | What it shows                                                                                                                                         | States                                                                         |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Header | The title and one sentence from the data, the count and the headline: "Two accounts need a renewal proposal this week".                               | Left out while loading.                                                        |
| Stats  | Optional: 3 or 4 numbers about what the entries change, and a `spark` chart beside them when the flow matters.                                        | Each number blank while it loads.                                              |
| List   | The ones that need it most first: the name, the signal and its context in words ("Health 42 · renews in 12 d"), the amount.                           | "Nothing to propose this week" as good news.                                   |
| Record | With the form, the PRIMARY region: the picked item's profile, its status, who and when, the measure as a `spark` chart, its reasons.                  | Loading while the picked row's detail loads.                                   |
| Form   | The fields, in labelled sections when the entry has more than a few; choices from queries; the save, named for what it saves, and the action it runs. | Choices loading; each field's error says how to fix it; pending, done, failed. |

## One way to build it

A default tree. A better one for the same job wins: write it in `BRIEF.md`'s Compositions under this playbook. The job, the questions above, the signature's checks and the floor stay.

```
AppShell
├─ PageHeader
├─ KpiRow › KpiTile                   optional
└─ DeskPanes
   ├─ QueueList › QueueItem
   ├─ RecordPane (record) › StatusChip, Chart
   └─ form › Label, Input, NativeSelect, DateInput, Textarea › DecisionPane
```

## Signature

A list, the picked item's record, and the form that saves an entry about it. `npm run check:design` fails a form-led tool without a `<form>`, without the System's `(record)` component on its page, or without an action it runs; charts are optional. Also check:

- Choices come from queries, never a hard-coded list; every field has a label and an error that says how to fix it. The save runs once, from the form's `onSubmit`.
- After a save: the result in words in a status line (`role="status"`), the form ready for the next entry, and the saved entry where the list or the log shows it.
- On a phone a row opens its record and form across the screen, with a way back, and nothing overflows the page.
