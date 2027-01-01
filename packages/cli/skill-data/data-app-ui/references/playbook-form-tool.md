# Playbook: Form-led tool

An internal tool built around one action that takes inputs: propose a renewal, raise a purchase order, log an incident, flag an account for follow-up, quote a price. The user picks what the entry is about, reads it, fills the form, and saves.

**Pick it when** the request names an entry, a request, a log, submit, record, quote, a calculator, "a form to …", or one action the whole app exists to run. Not when the action is a yes or no on each item of a queue (Desk).

## Good practice

- **Keep what the entry is about in view.** The record the entry changes (who or what it is, its status, the measure the entry moves, why it needs an entry now) beside or above the form, so the user fills it in knowing the facts: who or what the entry is about heads the form as its title, and each subject with more than a name (the stock and its trend, its recent deliveries) is a small card, not one card of everything, its facts a `Facts`.
- **Open on something to act on, its choices made.** Each picker opens on its likeliest choice from the data, never blank: a transfer opens with both stores picked, the one running short and the one with the most to spare, each shown against its threshold. The ones that need an entry most across everything (the lowest stock, the oldest request) are each a click from their entry, with recent entries under them.
- **Offer the ones that need it most first,** each with the signal in words ("Health 42 · renews in 12 d").
- **Take choices from the data.** Options from queries and defaults from the record, fields in labelled groups once there are more than a few: the user never types what the app already knows.
- **One save, named for what it saves** ("Propose renewal"), run once from the form's `onSubmit`. A tool without actions (`data-app-ui`, _Floor_ 10) has no save, and says what that leaves out.
- **Say it worked.** The result in words in a status line (`role="status"`), the form ready for the next entry, and the saved entry where the list or log shows it.

## Lay it out from the data

Read the entry's data before the layout: what the entry changes, what it is chosen from, what it is checked against. The form leads the page, and a list to pick from is a field or a step of it, not a column beside it; that shape picks the rest:

- One record the entry changes: the record over its form.
- An entry built from choices that narrow each other (the place, then the item, then the amount): steps, one at a time, with where the user is.
- An amount worked out from inputs: a calculator whose result updates as it is filled.
- Entries that pile up over time: a log, newest first, with its entry row on top.
- A count to set against what the data says (stock counted on the shelf, cash in the till): the two side by side, the difference worked out as it is typed.
- The same entry for many items at once: a table with one input per row and one save, or the rows picked and acted on from the table's head.
- A form and its record in one column: the narrow page (`AppShell width="narrow"`), its bar with it.

## Floor

- No `<form>` around the fields.
- A field without a label, or an error that doesn't say how to fix it.
- A hard-coded list of choices the data holds.
- A first screen of a picker and its help text, waiting for a pick, or pickers that all open blank (`check:render`: `empty-start`).
- A card that holds only a name or one line: it is the form's title.
- A label and its value at a wide card's two edges (`check:render`: `spread-row`), or a narrow form on a wide page (`sparse-card`).
- A save disabled until the form changes, which reads as faded on load: it stays enabled and says what is missing.
- A form cut off or a page that overflows on a phone (`check:render`: `overflow`).
