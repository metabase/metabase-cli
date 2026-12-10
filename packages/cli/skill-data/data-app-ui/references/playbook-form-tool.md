# Playbook: Form-led tool

A tool built around one form that runs one action: log waste, request a reorder, flag a store for follow-up, quote a price. The data shapes the form: its choices, its defaults and limits, and what the user sees beside each choice.

**Fits when** the request names an entry, a request, a log, submit, record, quote, a calculator, "a form to …", or one action the whole app exists to run. Not when the action is one step in reviewing a list (Desk).

**The job:** fill the form in right the first time, with the data each choice depends on in view, and see what was saved. The playbook fixes the job, the regions and the floor; how the regions sit is yours to compose for this request.

## Regions and their states

| Region         | Job                                                                                                          | States                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Form (PRIMARY) | Sections of labelled fields, then a submit area whose button says what happens and names the action it runs. | Choices loading; "No stores to flag"; each field's error says how to fix it; pending, done, failed.                                       |
| Context        | The data the current choice depends on: the picked store's stock, its last flags, the price history.         | The store the form starts on, picked by default, or left out until one is picked, never a "Pick a store" pane; a skeleton; a plain error. |
| Result         | What the action saved, or the recent entries the new one joins.                                              | "No flags yet" before the first; the new entry marked once saved.                                                                         |

## Compositions

Sketch two or three for this request in `BRIEF.md`, adapting these, then pick the one that fits the job best and run the mirror test on it. For example:

- **Form and context.** The form at about 3fr, the context at 2fr beside it, following the form's choices. Wins when one choice (a store, a product) decides what matters.
- **Projection and action bar.** A chart of the measure the action changes (stock by day), with a "what if we order" line that follows the quantity typed, above a one-line action bar: product, quantity, supplier and Reorder. Wins when the user needs to see the effect before committing.
- **Form over the log.** A compact form across the top, the recent entries below in a list or table the new entry joins. Wins when people enter many in a row.

## Start from

`ToolForm`, `FormSection` (`title`, `description`), `FieldRow` (`label`, `hint`, `error`), `SubmitBar` (`label`, `pendingLabel`, `status`, `caption`); `Field` for a compact inline form; `Panel`, `ListPane`, `QueryPanel`, `Pill`, `StatusDot`. Choices from queries through `data-app-filters`; the action from `data-app-actions`.

## Checklist

- The form is the first thing on the page; no headline tiles above it.
- Choices come from queries, never a hard-coded list.
- Every field has a label, a hint where the format isn't obvious, and an error that says how to fix it.
- The button says what happens, and the caption names the action it runs and what it saves.
- After a submit: the result in words, the form ready for the next entry, and the saved entry in view.
