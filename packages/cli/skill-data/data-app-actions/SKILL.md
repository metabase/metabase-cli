---
name: data-app-actions
description: Make a Metabase data app write data — a table action that inserts, updates or deletes a row of a published table, defined with `defineAction` in `src/metabase.actions.ts`, and the `useAction` hook from `@metabase/embedding-sdk-react/data-app` behind a form or a button, with inputs typed from each parameter, the server's error shown as it comes, every affected query refreshed, and an HTTP action (a call to an outside service such as Slack) run from its definition. Triggers — "a form that saves a row", "a button that updates a record", "delete an entry from the app", "submit doesn't refresh the list", "the action fails in the app", "post to Slack from the app", "call an HTTP action". Reads are `data-app-data`; tests are `data-app-testing`.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataApps]
---

# Writes in a data app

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

## Data actions on the database

Before the first action on a database, read its toggle: `mb db get <db-id> --full --json --profile <name> | jq '.settings["database-enable-actions"]'` (`<db-id>` from `mb db list --profile <name> --json`, or `mb table get <table-id> --json --profile <name> | jq .db_id` once `src/metabase.schema.ts` gives the table's `id`). Anything but `true`, an unset `null` included, means it's off, and every action on that database fails with `Actions are not enabled.`, in the preview and in Metabase. Then ask the user with your agent's question tool ("Data actions are off on <database>. Turning them on lets anyone with access to its actions write to it."), offering:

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

**Parameters.** The keys `execute` takes are the table's column names in lowercase (`CREATED_AT` becomes `created_at`; names already in lowercase stay as they are), each typed from its field's `jsType` in `src/metabase.schema.ts`, and all optional in the type. Pick each input from `jsType`, never from the name — a column called `email` with `jsType: "string"` is still `type="text"`.

| `jsType`  | Input                                                      |
| --------- | ---------------------------------------------------------- |
| `string`  | `type="text"`; a `<textarea>` for long text such as a note |
| `number`  | `type="number"`, read with `valueAsNumber`                 |
| `boolean` | a checkbox or switch                                       |
| `Date`    | `type="date"`, or `datetime-local` when a time is expected |
| `unknown` | `type="text"`, converted at the call                       |

- **Insert** (`row/create`): every column but an auto-increment key and the columns the database fills when the form leaves them out, such as a `created_at` or `status` with a default. `mb table get <id> --include fields --full --json` gives each field's `database_required` and `database_default`. `result["created-row"]` holds the new row, its key among them.
- **Update** (`row/update`): the key and the columns to change. An edit form starts from the row's current values, read by the query on screen, and sends them all; a button that sets one column (mark as done) sends only the key and that column. A fixed value such as `"done"` comes from the column's values (`mb field values <field-id> --profile <name>`), never a guess. A `null` is dropped, so an update can't clear a column.
- **Delete** (`row/delete`): the key only. Ask the viewer to confirm first.

**Validation** is `required` on the key of an update or delete and on each `NOT NULL` column without a default in an insert, and nothing else — no length, range or format checks of your own. Disable submit from the browser's verdict, `form.checkValidity()`, never from hand-rolled checks. Anything stricter comes back from the server.

**Errors.** `error` is `{ status?, data: { message?, errors? }, isCancelled }` — read it without a cast. Refusals and constraint errors are 400s whose `data.message` carries the server's text (`Sorry, the row you're trying to update doesn't exist`): show it as it comes, in a `white-space: pre-wrap` element, since driver messages span lines — never "Something went wrong", `String(error)` or a friendlier paraphrase. `error.data.errors?.[parameter]`, when present, goes beside its field (`aria-invalid` on the input).

## Refresh

After a write succeeds, refetch every query on screen it could have changed: `await Promise.all([orders.refetch(), totals.refetch()])`, the `refetch` that `useMetabaseQuery` returns.

- Those queries live in a component above the trigger, which passes the refresh down; a query in the trigger's own component or below it can't be wired to it.
- A `StaticQuestion` panel has no `refetch`: give it a `key` the parent bumps after the write, which remounts it and runs the question again.
- Await the refresh before clearing the form or closing the modal, so stale rows never flash.
- Never prepend `result` to a local list instead: ids, timestamps and computed columns come from the server.

## HTTP actions

<!-- requires: dataAppHttpActions -->

An **HTTP action** (Metabase 67 and later) calls an outside service, such as posting a message to Slack, and runs on Metabase, which holds the URL, the credentials and the request. The app never sees them. HTTP actions and their custom services are defined only as files in the synced repository, which an import brings to the instance: each action as a definition in the `metabase.http-actions.ts` of its folder under `collections/data_actions/`, from which its YAML file is generated, never in the app's own code. There is no `defineAction` for them and nothing to write in `src/metabase.actions.ts`. Neither an action nor its service can change on the instance, only the service's values: its secrets and variables are set on the instance, in Data Studio. An action runs only when the app lists it, and only for a viewer one of whose groups can read the action's folder in Data actions.

**Use one.**

1. The action's definition must exist in its folder's `metabase.http-actions.ts`: writing or changing one is data-engineering work, found through skill discovery, and ships in the same commit as the app.
2. Import each action the app runs in its `src/metabase.http-actions.ts` through `defineHttpAction`, and export it. That file is the app's list of HTTP actions:

   ```ts
   import { defineHttpAction } from "@metabase/embedding-sdk-react/data-app";

   import { postSupportMessage as postSupportMessageDefinition } from "../../../collections/data_actions/support/metabase.http-actions";

   export const postSupportMessage = defineHttpAction(postSupportMessageDefinition);
   ```

3. `mb data-app generate-actions <slug> --profile <name>` lists their entity IDs under `allowed_http_actions` in the app's `data_app.yaml`, the only HTTP actions the app runs, at release with its table actions. Never edit that list by hand.
4. Pass the export to `useAction`, imported from `/data-app` like any action:

```tsx
import { useAction } from "@metabase/embedding-sdk-react/data-app";
import { postSupportMessage } from "../metabase.http-actions";

const { execute, isExecuting, result, error, reset } = useAction(postSupportMessage);
await execute({ text: "Order 42 shipped" }); // the action fixes the channel; the app can't send one
```

- `execute`'s keys are the slugs of the definition's `parameters`, but hidden ones: a parameter with `required: true` is a required key, the rest are optional. Each is typed from its `type`: a string for `string`, `date` and `datetime`, a number for `integer` and `number`, a boolean, `unknown` for `json`, the union of its `values` for `enum`. A list parameter's key takes an array of its item type (`readonly T[]`); the server checks each item, and an error names it (`Item 3: ...`). `result` holds the fields of its `response.result`, each optional, `null` before the first call.
- A form is the same as for a table action: `isExecuting` disables the submit, `error` is shown as it comes, and `reset()` clears both. The SDK sends one request ID per submission, so a double click or a retry after a network error isn't sent twice as a new request; only pass your own `execute(params, { requestId })`, a UUID the app stored, to resubmit after a reload.
- **Errors.** Show `error.data.message` as it comes, in a `white-space: pre-wrap` element, with `error.data.errors?.[slug]` beside its field. `error.data.errorCode` names the failure (`invalid-parameters`, `upstream-rejected`, `upstream-unavailable`, `upstream-timeout`, `upstream-response-too-large`, `upstream-invalid-response`, `too-many-requests`, `not-allowed`, `no-access`, `action-missing`, `not-configured`, `host-not-allowed`, `not-cacheable`) and `error.data.upstreamStatus` is the status the service answered with, when it did. Branch on `errorCode` to decide what to offer (retry on `upstream-unavailable` or `upstream-timeout`, a fix of the input on `invalid-parameters`), never on the message text.
- **Limits.** Each viewer may make 120 HTTP-action calls a minute, cached answers included, and 60 that reach the service. Past either, or when the service itself asks to slow down, the call fails with `errorCode` `too-many-requests` and `error.retryAfter`, the seconds to wait. Show the message and leave the next call to the viewer: never retry a 429 in a loop. A page that calls an action per row runs out.
- **A failure on a success status.** An action can declare `response.failure_when`, conditions that turn a 200 into an error, such as Slack's `ok: false` (the built-in Slack service sets it for its actions). A GraphQL action fails that way on any `errors` in the answer, by default even when `data` came with them, with the first error's message; if the page should show partial data, ask for an action that takes it and returns `errors` in its result. Either arrives as `upstream-rejected` with `upstreamStatus` 200 and the service's message, so the app shows `error.data.message` as for any rejection, and a failed Slack post throws instead of returning `result.ok === false`. Nothing in the error says which condition matched, and a failed answer is never cached.
- `not-configured`, `host-not-allowed`, `not-allowed` and `no-access` are the instance's to fix: a secret of the action's service not set or the service missing, a host the instance doesn't let actions reach, the action missing from the app's `allowed_http_actions`, or none of the viewer's groups reading the action's folder. `upstream-response-too-large` (over 2 MB) and `upstream-invalid-response` (not JSON) are the action's. Tell the user; don't work around them in the app. `action-missing` means the action was archived or deleted: the app keeps opening, and no viewer can run it.
- To see the request and the raw response behind an error, an admin runs `mb http-action test <entity_id> --params '<json>'`. It calls the service, secrets masked. Fixing the action is separate work: use skill discovery.
- Refresh as for any write only when the call changed data the app reads; most HTTP actions don't.

**In the dev preview.** The dev preview runs the definition the app imports, not the saved action, so a new or changed action runs before its import, for an admin. A non-admin's preview runs no HTTP action: each call ends with no result and no error, and the diagnostics feed says so once. Check every HTTP action's result and error states in unit tests, which mock them: `mockDataAppAction(postSupportMessage, { ts: "1712345678.000100" })`.

**Viewers who can't run it.** Who can run an action is set on each instance, so the app must work for a viewer who can't.

- For each HTTP action the app uses, ask the user what a viewer who can't run it should see: the control hidden, the control disabled with a reason, or another view. Skip the question only when the user says every viewer can run them all.
- `useAction`, `useActionQuery` and `useActionInfiniteQuery` return `canExecute`: whether this viewer can run the action. Build the answer on it, never on group names, which the app can't see. A read hook with `canExecute` false reads nothing and isn't loading.
- A call can still fail with `no-access`, when a grant is taken away while the app is open: every hook of that action then turns `canExecute` false, so the same branch shows.
- An admin's dev preview runs every action the app imports, so it never shows that branch. Prove it with a unit test that mocks the action with `mockDataAppActionNoAccess`.

**When the action changes.** A change to an action's parameters or result changes the app's types at once, as the app imports its definition: fix what they break, run `mb http-action generate`, and rebuild. Then the definition, its YAML file and the app go in one commit and one import.

**Read with a cache.** A read keeps its result when its service caches (Linear's does, Slack's doesn't): the action takes the service's TTL, and can only lower it (`cache: { ttl_seconds: 60 }`) or keep none (`cache: false`), in its definition. The app reads such an action with `useActionQuery` or `useActionInfiniteQuery`, imported from `/data-app` like `useAction`, so the read runs on render and keeps its result for the TTL. Use them only for a read whose definition keeps a result: a cache is refused on PUT, PATCH, DELETE, a GraphQL mutation, and a request that uses `{{request.id}}`, and a read hook on an action that keeps none fails with `not-cacheable`.

```tsx
import { useActionInfiniteQuery, useActionQuery } from "@metabase/embedding-sdk-react/data-app";
import { listIssues, listProjects, projectDetail } from "../metabase.http-actions"; // reads of the Linear service

// One read. `enabled: false` holds it back until the parameters are known.
const { data, error, isLoading, isFetching, fetchedAt, refetch } = useActionQuery(
  projectDetail,
  { id: projectId },
  { enabled: projectId !== "" },
);

// A list of known size, such as every started project, read whole. `getNextParams` returns
// the next page's parameters, or null at the end; `fetchAllPages` reads each next page itself.
const startedProjects = useActionInfiniteQuery(listProjects, {
  params: { first: 50, status_type: "started" },
  getNextParams: (lastPage) =>
    lastPage.has_next_page
      ? { first: 50, status_type: "started", after: lastPage.end_cursor }
      : null,
  fetchAllPages: true,
});
// `toProjects` is a function the app writes: `nodes` is JSON, typed `unknown`, so it narrows
// each page's nodes without a cast.
const projects = startedProjects.pages.flatMap((page) => toProjects(page.nodes));

// A list without a known end, such as every issue: one page more per click.
const issues = useActionInfiniteQuery(listIssues, {
  params: { first: 50 },
  getNextParams: (lastPage) =>
    lastPage.has_next_page ? { first: 50, after: lastPage.end_cursor } : null,
});
const loadMore = issues.hasNextPage && (
  <button disabled={issues.isFetching} onClick={() => issues.fetchNextPage()}>
    Load more
  </button>
);
```

- Pass the action's filters in `params`, here `status_type`, so the service returns only the rows the page shows: every page is a call against the viewer's limits. An action filters by its parameters alone: ask for one that takes the filter a page needs rather than reading everything.
- `fetchAllPages: true` reads a list the page shows whole, each next page as soon as the one before it arrives. It stops at a page that fails, `too-many-requests` included, and doesn't read it again until the app calls `fetchNextPage()` or the reader mounts again. It also stops at 20 pages, with `hasNextPage` still `true`; `fetchAllPages: { pageLimit: 5 }` sets a limit that fits the list. From either stop, `fetchNextPage()` continues: it reads the failed page again, and reading goes on once it arrives, or it reads one page more past the limit. So show the error, and a "Load more" button while `hasNextPage` is `true`. `pages` grows while it reads, and the list is whole only when `hasNextPage` is `false`, so don't show its totals as final before then.
- Never read pages from a `useEffect` loop that calls `fetchNextPage`: `fetchAllPages` stops where such a loop doesn't. Join the pages with `pages.flatMap(...)`, since each action's result has its own shape.
- A page that repeats ends the list. When `getNextParams` gives the parameters of a page already in the list, as a service that answers with the same cursor again does, `hasNextPage` is `false`, with or without `fetchAllPages`.
- `data` (or each entry of `pages`) is the action's `result`, `null` before the first read. It stays while a read replaces it. `isLoading` is the first read only, `isFetching` any read.
- Show "as of" from `fetchedAt` (a `Date`, or `null`), the oldest page's with `useActionInfiniteQuery`, since the server reuses results too. A Refresh button calls `refetch()`. That respects the server's cache, so it can return the same result; only a superuser's `refetch({ fresh: true })` skips it, and it is ignored for anyone else.
- Viewers share one cached result, unless the action's request names the viewer (`{{user.*}}`) or its service signs their identity (`sign_identity`): then each viewer has their own.
- There is no read-your-writes. A viewer's own change made through a write action may show in a read only after the TTL, so say so where it matters ("Updates can take up to 5 minutes to show").
- With `useActionInfiniteQuery`, a later page can be older than the first, so an item that moved can show twice or not at all until the TTL ends. Dedupe by id when that matters.
- If the action's cache is turned off, a read hook gets `error.data.errorCode` `not-cacheable`: call the action with `useAction` from an event handler instead. An app that must stay nearly fresh asks for `ttl_seconds: 1` instead.
- Test a read with `mockDataAppAction(definition, result)`; `result` can be a function of the parameters, which is how a test serves one page per cursor: `mockDataAppAction(listProjects, ({ after }) => (after === undefined ? firstPage : lastPage))`. `mockDataAppActionError(definition, { status: 429, errorCode: "too-many-requests", retryAfter: 30 })` checks the error state.

**Services.** Every HTTP action calls a service, which holds the root of its URL, its credentials and how its answers read: Metabase ships Slack (with a bot), Slack incoming webhook (one channel, no result) and Linear, and an admin adds others. A service holds no calls: each action writes its own request and result, so a paged read returns the fields its action declares, here `nodes`, `has_next_page` and `end_cursor`. Read an action's parameters and result from its definition, never from its service's name.

<!-- /requires -->

## When it doesn't work

1. Log `result`, `error` and the object passed to `execute`: every key is a lowercase column name, every value matches its `jsType`.
2. `execute` resolved to `null` and nothing was sent: it ran before the SDK started.
3. The screen doesn't update: see _Refresh_.
4. It works in the preview but not in Metabase: the app was released without running `mb data-app generate-actions` (`data-app`, _Release_).

## Test

Every form and button that runs an action gets a unit test that mocks the action, drives the inputs, and checks the parameters it sends and the refresh that follows, plus one with `mockDataAppActionError` for the error shown as it comes (`data-app-testing`, _Actions_). The page's Playwright spec opens each form and checks its fields, and submits it only when the user has said the app's database may be written to (`data-app-testing`, _End-to-end tests_). Then release the app (`data-app`, _Release_).
