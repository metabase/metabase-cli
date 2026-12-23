---
name: data-app-actions
description: Make a Metabase data app write data — a table action that inserts, updates or deletes a row, its `defineAction` export in `src/metabase.actions.ts` and its file in the app's collection, which `mb data-app generate-actions` writes one from the other, and the `useAction` hook from `@metabase/embedding-sdk-react/data-app` behind a form or a button, with typed inputs, the server's error shown as it comes, and every affected query refreshed. Also shared HTTP and table actions an app lists in `data_app.yaml`, and HTTP read hooks. Triggers — "a form that saves a row", "a button that updates a record", "delete an entry from the app", "submit doesn't refresh the list", "the action fails in the app", "use an HTTP action in the app". For the app's questions or its tests, use skill discovery.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps]
---

# Writes in a data app

<!-- requires: dataAppSchemaGeneration -->

A data app writes through **table actions**: an insert, update or delete of one row of a table published to the Library, by its primary key. It defines each one in `src/metabase.actions.ts`, one export per action:

```ts
import { defineAction } from "@metabase/embedding-sdk-react/data-app";

import { orders } from "./metabase.schema";

export const updateOrder = defineAction({
  entityId: "J2mXq8sLb0vT5nYcW4kRd",
  kind: "row/update",
  table: orders,
});
```

- `kind` is `row/create`, `row/update` or `row/delete`; `table` is a table of `src/metabase.schema.ts`, imported by its name, or `schema.tables.<table>` when the file exports only `schema`. The table needs exactly one primary key, and its database needs data actions turned on (_Data actions on the database_): settle both before writing the export. Show the user the table and kind and add it once they agree; a request that already names the write ("let me add a note") is that agreement.
- `entityId` comes from `mb nano-id`, never invented; keep it when editing the export. The export's name is the action's name in Metabase.
- There are no query actions and no SQL: a write a table action can't do (a computed value, several rows, a row matched by another column) is out of reach for the app — say so. Never copy an action from a data actions collection.
- To drop an action, delete its export.

The dev preview runs the action without saving it; Metabase runs it once the app is released (`data-app`, _Release_).

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, serializationLint -->

A data app writes through **table actions**: an insert, update or delete of one row of a table, by its primary key. An action is a YAML file in the app's collection folder, beside its questions, and the app runs only its own collection's actions and the shared actions its `data_app.yaml` lists; the app's TypeScript is generated from their files.

- The table needs exactly one primary key, and its database needs data actions turned on (_Data actions on the database_): settle both before writing the file. Show the user the table and kind and add the action once they agree; a request that already names the write ("let me add a note") is that agreement.
- There are no query actions and no SQL: a write a table action can't do (a computed value, several rows, a row matched by another column) is out of reach for the app — say so. Never copy an action from a data actions collection: an app lists a shared action instead (_Shared actions_).

Every command here runs from the repository root, with `--profile <name>`.

## Action files

Each action is one file in `collections/data_apps/data_app__<slug>/`, the folder of the app's questions (`data-app-data`, _Questions_).

1. Write `collections/data_apps/data_app__<slug>/<name>.yaml`:

   ```yaml
   name: Update order
   entity_id: <from mb nano-id>
   collection_id: <`collection` of the app's data_app.yaml>
   type: implicit
   implicit:
     - kind: row/update # or row/create, row/delete
       table_id: [<database name>, <schema>, <table name>]
   serdes/meta:
     - model: Action
   ```

2. `mb serialization normalize` fills in the rest and rewrites each action file as an export writes it. Choose what to pass as `data-app-data` says (_Questions_, step 4): by default the folder and collection file of each app the task changes, which an action needs until the first import, and `collections/data_apps` only when the task covers every app. When a file doesn't parse or doesn't match an action's schema (an unknown key, a bad `entity_id`, a malformed `table_id`), it rewrites none and exits 1 with Metabase's reason, naming the file. It doesn't report a table that doesn't exist: the next step refuses it, naming the file.
3. Generate `data_apps/<slug>/src/metabase.actions.ts`, whole, from every action file of the app's collection:

   ```bash
   mb data-app generate-actions <slug> --profile <name>
   ```

   ```text
   // Generated from the app's action files by `mb data-app generate-actions <slug>`. Do not edit: change those files and run the command again.
   import { defineAction } from "@metabase/embedding-sdk-react/data-app";

   export const updateOrder = defineAction({
     entityId: "5BBDsc9O5_HTcNpuHp9Cv",
     kind: "row/update",
     parameters: {
       "id": { jsType: "number", required: true },
       "status": { jsType: "string", required: false },
       "total": { jsType: "number", required: false },
     },
   });
   ```

- `name` is the action's name in Metabase, and its export: as it is when it's a JavaScript identifier (`updateOrder`, `update_order`), and otherwise in camel case (`Update order` is `updateOrder`). Camel case keeps only ASCII letters and digits, so two actions of one app must differ in those, and `generate-actions` refuses, naming the file, a name it makes no JavaScript identifier of: one with none of them, one that starts with a digit, a reserved word (`delete`, `New!`), and `defineQuery` or `defineAction`, which the generated file imports. Name an action after its table too (`Delete order`).
- `entity_id` comes from `mb nano-id`, never invented; keep it when editing the file. `table_id` names the table as a file does: `mb table get <table-id> --json` gives its `schema` and `name`, and `mb db get <db-id> --json` the database's `name`; the schema is `null` in a database without schemas.
- Run `generate-actions` again after any change to an action's file, yours or one a `git pull` or an import brings, or to its table's columns; then `npm run typecheck` in the app. Never edit the generated file.
- To drop an action, delete its file and generate again.

The dev preview runs each action from its file; Metabase runs it once the repository is imported (`data-app`, _Release_).

<!-- /requires -->

## Data actions on the database

<!-- requires: dataAppSchemaGeneration -->

Before the first action on a database, read its toggle: `mb db get <db-id> --full --json --profile <name> | jq '.settings["database-enable-actions"]'` (`<db-id>` from `mb db list --profile <name> --json`, or `mb table get <table-id> --json --profile <name> | jq .db_id` once `src/metabase.schema.ts` gives the table's `id`). Anything but `true`, an unset `null` included, means it's off, and every action on that database fails with `Actions are not enabled.`, in the preview and in Metabase. Then ask the user with your agent's question tool ("Data actions are off on <database>. Turning them on lets anyone with access to its actions write to it."), offering:

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, serializationLint -->

Before the first action on a database, read its toggle: `mb db get <db-id> --full --json --profile <name> | jq '.settings["database-enable-actions"]'` (`<db-id>` from `mb db list --profile <name> --json`). Anything but `true`, an unset `null` included, means it's off, and every action on that database fails with `Actions are not enabled.`, in the preview and in Metabase. Then ask the user with your agent's question tool ("Data actions are off on <database>. Turning them on lets anyone with access to its actions write to it."), offering:

<!-- /requires -->

- **Turn them on now**: run `mb db set-data-actions <db-id> true --profile <name>`, then read the toggle again.
- **I'll turn them on**: the user does it in Admin → Databases → the database ("Allow data actions that use this database to be run"); wait for them, then read the toggle again before going on.
- **No writes**: build the app without actions, and tell the user which features that leaves out.

Never turn the toggle on without that yes.

## The hook

```tsx
import { useAction } from "@metabase/embedding-sdk-react/data-app";
import { updateOrder } from "../metabase.actions";

const { execute, isExecuting, result, error, reset } = useAction(updateOrder);
```

- **Import it from `/data-app`.** The main `@metabase/embedding-sdk-react` entry exports the general SDK `useAction`, which takes raw ids and isn't typed from the definition. Write no generics: the definition types `execute`'s keys and values.
- `execute(params)` resolves to the response body; on failure it both throws and sets `error`. It resolves to `null` without sending anything while the SDK is still starting, so guard a call that can happen at mount. It never runs on its own and has no `enabled`: return early in the handler to skip it.
- `isExecuting` is true until it settles: disable the trigger and show progress, so a double click can't send twice.
- `result` is the last response, `null` before the first call: `{ "created-row": <the new row> }` for an insert, `{ "rows-updated": <n> }` for an update, `{ "rows-deleted": <n> }` for a delete. `reset()` clears `result` and `error`, for example when the user dismisses a message.

## A form

```tsx
export function NoteForm({ orderId, onSaved }: { orderId: number; onSaved: () => Promise<void> }) {
  const { execute, isExecuting, error } = useAction(updateOrder);
  const [note, setNote] = useState("");
  const [isValid, setIsValid] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await execute({ id: orderId, note }); // keys are column names, in lowercase
      await onSaved(); // the parent refetches what the write changed
      setNote("");
      setIsValid(false);
    } catch {
      // shown from `error`
    }
  }

  return (
    <form onSubmit={onSubmit} onChange={(event) => setIsValid(event.currentTarget.checkValidity())}>
      <input type="text" required value={note} onChange={(event) => setNote(event.target.value)} />
      <button type="submit" disabled={isExecuting || !isValid}>
        {isExecuting ? "Saving…" : "Save"}
      </button>
      {error ? (
        <pre style={{ whiteSpace: "pre-wrap", margin: 0 }}>
          {error.data.message ?? "Action failed."}
        </pre>
      ) : null}
    </form>
  );
}
```

<!-- requires: dataAppSchemaGeneration -->

**Parameters.** The keys `execute` takes are the table's column names in lowercase (`CREATED_AT` becomes `created_at`; names already in lowercase stay as they are), each typed from its field's `jsType` in `src/metabase.schema.ts`, and all optional in the type. Pick each input from `jsType`, never from the name — a column called `email` with `jsType: "string"` is still `type="text"`.

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, serializationLint -->

**Parameters.** The keys `execute` takes are the `parameters` of the generated definition: the table's column names in lowercase (`CREATED_AT` becomes `created_at`), each typed from its `jsType`, and required in the type where `required` is `true`. Pick each input from `jsType`, never from the name — a column called `email` with `jsType: "string"` is still `type="text"`.

<!-- /requires -->

| `jsType`  | Input                                                      |
| --------- | ---------------------------------------------------------- |
| `string`  | `type="text"`; a `<textarea>` for long text such as a note |
| `number`  | `type="number"`, read with `valueAsNumber`                 |
| `boolean` | a checkbox or switch                                       |
| `Date`    | `type="date"`, or `datetime-local` when a time is expected |
| `unknown` | `type="text"`, converted at the call                       |

<!-- requires: dataAppSchemaGeneration -->

- **Insert** (`row/create`): every column but an auto-increment key and the columns the database fills when the form leaves them out, such as a `created_at` or `status` with a default. `mb table get <id> --include fields --full --json` gives each field's `database_required` and `database_default`. `result["created-row"]` holds the new row, its key among them.
- **Update** (`row/update`): the key and the columns to change.
  <!-- /requires -->
  <!-- requires: dataAppGeneratedTypeScript, serializationLint -->
- **Insert** (`row/create`): every column but an auto-increment key; the required ones are the NOT NULL columns without a default, and the rest may be left out, such as a `created_at` or `status` with a default. `result["created-row"]` holds the new row, its key among them.
- **Update** (`row/update`): every column, of which the key, which identifies the row, is required, and so is a column the action file gives a default (`visualization_settings.fields.<column>.defaultValue`): a run without it writes the default over the column. Send them with the columns to change.
<!-- /requires -->
- An edit form starts from the row's current values, read by the query on screen, and sends them all; a button that sets one column (mark as done) sends only the key and that column. A fixed value such as `"done"` comes from the column's values (`mb field values <field-id> --profile <name>`), never a guess. A `null` is dropped, so an update can't clear a column.
- **Delete** (`row/delete`): the key only. Ask the viewer to confirm first.

<!-- requires: dataAppSchemaGeneration -->

**Validation** is `required` on the key of an update or delete and on each `NOT NULL` column without a default in an insert, and nothing else — no length, range or format checks of your own. Disable submit from the browser's verdict, `form.checkValidity()`, never from hand-rolled checks. Anything stricter comes back from the server.

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, serializationLint -->

**Validation** is `required` on each required parameter, and nothing else — no length, range or format checks of your own. Disable submit from the browser's verdict, `form.checkValidity()`, never from hand-rolled checks. Anything stricter comes back from the server.

<!-- /requires -->

**Errors.** `error` is `{ status?, data: { message?, errors? }, isCancelled }` — read it without a cast. Refusals and constraint errors are 400s whose `data.message` carries the server's text (`Sorry, the row you're trying to update doesn't exist`): show it as it comes, in a `white-space: pre-wrap` element, since driver messages span lines — never "Something went wrong", `String(error)` or a friendlier paraphrase. `error.data.errors?.[parameter]`, when present, goes beside its field (`aria-invalid` on the input).

## Refresh

After a write succeeds, refetch every query on screen it could have changed: `await Promise.all([orders.refetch(), totals.refetch()])`, the `refetch` that `useMetabaseQuery` returns.

- Those queries live in a component above the trigger, which passes the refresh down; a query in the trigger's own component or below it can't be wired to it.
- A `StaticQuestion` panel has no `refetch`: give it a `key` the parent bumps after the write, which remounts it and runs the question again.
- Await the refresh before clearing the form or closing the modal, so stale rows never flash.
- Never prepend `result` to a local list instead: ids, timestamps and computed columns come from the server.

## When it doesn't work

<!-- requires: dataAppSchemaGeneration -->

1. Log `result`, `error` and the object passed to `execute`: every key is a lowercase column name, every value matches its `jsType`.
2. `execute` resolved to `null` and nothing was sent: it ran before the SDK started.
3. The screen doesn't update: see _Refresh_.
4. It works in the preview but not in Metabase: the app was released without running `mb data-app generate-actions` (`data-app`, _Release_).

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, serializationLint -->

1. Log `result`, `error` and the object passed to `execute`: every key is one of the definition's `parameters`, every value matches its `jsType`.
2. `execute` resolved to `null` and nothing was sent: it ran before the SDK started.
3. The screen doesn't update: see _Refresh_.
4. It works in the preview but not in Metabase: the action's file wasn't pushed and imported with the bundle (`data-app`, _Release_).

<!-- /requires -->

<!-- requires: dataAppGeneratedTypeScript, dataAppHttpActions -->

## Shared actions

An action in a subcollection of Data actions, an HTTP action or a table action, belongs to no app: an app runs one by listing it in its `data_app.yaml`, never by copying its file.

```yaml
allowed_actions:
  - action_id: 2cfpNUk0Pb5sItOz4jVAg
```

- List each by its `entity_id`, from its file under `collections/data_actions/`, sorted by entity ID, as Metabase writes the list.
- `mb data-app generate-actions <slug>` declares each listed action in `src/metabase.actions.ts` beside the app's own: `defineAction` for a table action, `defineHttpAction` for an HTTP action, with the types of its parameters and result. It refuses an entity ID that no file holds. Run it again after the list or a listed action's file changes.
- A new HTTP action is written with its own skill (use skill discovery), and its file and its subcollection's file go in the app's one commit with the list, never in a commit of their own. Set its service's values with the user before that commit.

### Calling an HTTP action

```tsx
import {
  useAction,
  useActionInfiniteQuery,
  useActionQuery,
} from "@metabase/embedding-sdk-react/data-app";
import { getDeal, listProjects, requestDiscount } from "../metabase.actions";

const { execute, isExecuting, result, error, canExecute } = useAction(requestDiscount);
const { data, isLoading } = useActionQuery(getDeal, { deal_id: 42 });
const { pages, hasNextPage, fetchNextPage } = useActionInfiniteQuery(listProjects, {
  params: { first: 50 },
  getNextParams: (last) => (last.has_next_page ? { first: 50, after: last.end_cursor } : null),
});
```

- `useAction` calls it on demand: `execute(params)` resolves to the result fields the action declares, and sends a request id, the same while the call runs or after it failed with the same parameters, so a double click or a retry is one submission.
- `useActionQuery` and `useActionInfiniteQuery` read an action that keeps a result (its own cache or its service's, not `cache: false`), as a page renders, every reader of the same parameters sharing one read; `refetch()` reads again.
- `canExecute` is false when the viewer can't run the action here: the app doesn't list it, it was archived, or none of the viewer's groups reads its subcollection. Hide or disable the control then; the call would fail with `not-allowed`, `action-missing` or `no-access`.
- `error.data.errorCode` names a failure: `not-allowed` (the app doesn't list it), `action-missing` (it was archived), `no-access` (the viewer can't read its subcollection), `invalid-parameters` with `errors` by parameter, `not-configured` (a value isn't set on the instance), `host-not-allowed` (the instance doesn't allow the host it calls), `upstream-rejected` with `upstreamStatus`, `upstream-unavailable`, `upstream-timeout`, `upstream-invalid-response`, `upstream-response-too-large` (over 2 MB), `too-many-requests`, and `not-cacheable` (a read hook's action keeps no result). A listed action that was deleted answers a plain 404, with no code.
- The dev preview runs a listed HTTP action from its file for an admin, and answers anyone else 403 `not-allowed`: mock the results in unit tests (use skill discovery for testing an app).
- **The dev preview calls the service for real**: it never caches, so every render and every page is a call, and each counts against the per-user limits (60 calls a minute that reach the service). Keep `useActionInfiniteQuery`'s `maxPages` small while developing, and submit an HTTP write in the preview only when the user says yes.

<!-- /requires -->

## Test

Every form and button that runs an action gets a unit test that mocks the action, drives the inputs, and checks the parameters it sends and the refresh that follows, plus one with `mockDataAppActionError` for the error shown as it comes (`data-app-testing`, _Actions_). The page's Playwright spec opens each form and checks its fields, and submits it only when the user has said the app's database may be written to (`data-app-testing`, _End-to-end tests_). Then release the app (`data-app`, _Release_).
