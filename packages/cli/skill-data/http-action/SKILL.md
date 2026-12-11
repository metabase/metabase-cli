---
name: http-action
description: Write a Metabase HTTP action, a call to an outside service that Metabase sends for a data app, as a `defineHttpAction` export of the app's `src/metabase.http-actions.ts`, its YAML file generated into the app's collection. Each action calls a service - built-in (Slack, Linear) or a file under `services/`, changed in a commit of its own - and adds its call (parameters, a path, a GraphQL body, result fields, failure conditions, a cache). Covers paged reads, refused definitions, the commit with the app, who can run it, and the service's values. Triggers - "add an HTTP action", "the app needs an action that doesn't exist", "call an outside API from Metabase", "post to Slack", "read Linear", "a GraphQL action", "add a service", "set an API key".
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataAppHttpActions]
---

# HTTP actions

An **HTTP action** (Metabase 67 and later) is a call to an outside service that Metabase sends for a data app: post a Slack message, read a page of Linear projects, call the company's own API. Metabase holds the URL, the credentials and the request. The app sends parameters and gets back only the fields the action declares.

Every action calls a **service**, the setup shared by every call to one backend: its root URL, headers (the credentials), response handling, secrets and variables. The action adds its method, path, query, body, parameters and result.

Actions and services are files in the synced repository, read-only on the instance, which an import (`mb git-sync import`) brings in. An action is a TypeScript definition in its data app, its YAML file generated from it. Using an action in an app's code is separate work: use skill discovery. Pass `--profile <name>` to every `mb` command.

## When to write one

- The app must reach a service outside Metabase: send something to it, or read data that must be minutes old at most.
- A write to a database Metabase connects to is a data action instead. Data that can be an hour old belongs in the warehouse, synced there and read with a query. For both, use skill discovery.
- **An action belongs to one app.** The app defines it, its file is in the app's collection, and no other app runs it. An action two apps use is defined in each, with an `entity_id` each.
- **One service serves every action of a backend**: a built-in one, or a file under `services/` (_Services_).

## The definition

Each data app defines its HTTP actions in `data_apps/<slug>/src/metabase.http-actions.ts`, a `defineHttpAction` export each:

```ts
import { defineHttpAction } from "@metabase/embedding-sdk-react/data-app";

import { schema } from "./metabase.schema";

export const postSupportMessage = defineHttpAction({
  entity_id: "9aKt2LqWm4XzRb7NcV0pE",
  name: "postSupportMessage",
  description: "Post a message to the support channel",
  type: "http_action",
  http_action: {
    service: schema.services.slack.entityId,
    parameters: [{ slug: "text", type: "string", required: true, max_length: 40000 }],
    request: {
      method: "POST",
      path: "/chat.postMessage",
      body: { type: "json", content: { channel: "C0123456789", text: "{{params.text}}" } },
    },
    response: { result: { ts: "string" } },
  },
});
```

- It holds the keys of the action's YAML file, placeholders as written: `entity_id`, `name`, `description`, `type: "http_action"` and the `http_action` map. No `collection_id` (the app's collection gives it), `creator_id`, `model_id`, `public_uuid`, `parameters`, `parameter_mappings` or `visualization_settings`. `defineHttpAction` keeps its literal types: the app types the action's parameters and result from it.
- Every export of the file is an HTTP action. Its service is `schema.services.<key>.entityId` from the app's `src/metabase.schema.ts` (_Services_).
- Each `entity_id` comes from `mb nano-id`, never invented. Keep the action's when editing: the app runs the action by it. An ID can start with `-`: put `--` before it where a command takes it as an argument.
- `name`, the export's name, is camelCase: a letter, then letters, digits and underscores.

Then run `mb data-app generate-actions <slug>` from the repository's root. Run `npm install` in the app first: its Vite loads the definitions. It writes each action's YAML file into the app's collection as Metabase writes it, `collections/data_apps/data_app__<slug>/<name in lowercase>.yaml`, beside the app's table actions, and removes the action files no definition holds. Never write or edit an action's YAML file by hand: remote sync compares exact text, and `generate-actions` writes over it.

## Services

`mb http-service list` lists the services on the instance with their entity IDs, `status` and `status_reasons`: `needs-setup` while a value they use isn't set, or while the service sends the user's identity and the instance can't sign it. That last is no value to enter: tell the user to set up JWT SSO in the admin settings. Its secrets and variables, shared by its actions, are set on each instance, never in a file. Each `{{secrets.<name>}}` or `{{variables.<name>}}` in the service or its actions names one of them, and a new name starts unset. A secret goes only to the origins allowed for it.

`mb data-app generate-schema <slug>` writes each service on the instance into the app's `src/metabase.schema.ts`, under the camelCase of its name (`slack`, `linear`, `slackIncomingWebhook`, `crm`) with its `entityId`: run it again once a new service is imported, and commit it with the app.

### The built-in services

Every instance has these, with fixed entity IDs. Never write a file for one: an import refuses it.

**Slack** (`IV7OKnQHmFV6Q2_ugBPA_`), the Web API with a bot. Secret `slack_bot_token`: a bot token (`xoxb-`) with the `chat:write` scope, from a bot that is a member of the channel, allowed origin `https://slack.com`. Variable `slack_api_url`, default `https://slack.com/api`, is the URL, so an action's `path` is the method (`/chat.postMessage`) and its body is `json`. Slack's `ok: false` fails the call with Slack's `error` as its message. No cache.

**Slack incoming webhook** (`m6fW85CzwlYizI8R_xgke`) posts to its webhook's one channel. Secret `slack_webhook`: the webhook URL's part after `https://hooks.slack.com/services/` (`T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX`), allowed origin `https://hooks.slack.com`. Variable `slack_webhook_url`, default `https://hooks.slack.com/services`. The URL is the whole webhook, so an action has no `path`; its body is `{ type: "json", content: { text: "{{params.text}}" } }`. No result and no cache. A refusal fails with Slack's status (404) and a message naming only it; the reason (`channel_not_found`) shows only in a test.

**Linear** (`912P1K0v8o8pu4tx42FtX`), the GraphQL API. Secret `linear_api_key`: a personal API key with Read permission (Settings > Account > Security & Access in Linear), sent with no `Bearer`, allowed origin `https://api.linear.app`; calls see what its user can see. Variable `linear_api_url`, default `https://api.linear.app`. The URL ends in `/graphql`, so an action has no `path` and a `graphql` body. Its actions keep a result for 300 seconds; a `mutation` sets `cache: false`. A read takes one page, filtered by arguments of the query (`filter: { status: { type: { eq: $statusType } } }`).

### A service of its own

When neither a built-in nor a file under `services/` is for the backend, write `services/<name in lowercase>.yaml` (`_` for spaces) at the repository's root, as `references/services.md` says: one service per backend and credential, so a second Linear workspace is a second service. Then run `mb http-service generate services/<name>.yaml` from the repository's root, which checks the file as an import does and rewrites it as Metabase writes it.

### Change a service

A service change is its own commit, imported before the actions and apps that need it, and never breaks its actions:

- List them first: `grep -rl <service entity_id> collections/data_apps --include='*.yaml'`.
- `mb http-service generate services/<name>.yaml` refuses a change that breaks an action of the service on the instance, naming each (a cache turned on while a write uses it). No check sees another host, API version or auth scheme, other response handling or a lower timeout: test each action after the import (`mb http-action test <entity_id>`).
- A breaking change is a new service: one commit adds it; the next moves the actions and their apps to it and deletes the old service's file.
- After the import, set its new values with the user (step 5 of _Write, generate, commit_).

## The action

```ts
export const liveProjectLinks = defineHttpAction({
  entity_id: "Tg7pW2nKx9LcQ4vRb1ZsM",
  name: "liveProjectLinks",
  description: "A page of planned and started Linear projects with their external links",
  type: "http_action",
  http_action: {
    service: schema.services.linear.entityId,
    parameters: [
      { slug: "first", type: "integer", default: 50, min: 1, max: 50 },
      { slug: "after", type: "string" },
    ],
    request: {
      method: "POST",
      body: {
        type: "graphql",
        query: `query LiveProjectLinks($first: Int!, $after: String) {
          projects(first: $first, after: $after, filter: { status: { type: { in: ["planned", "started"] } } }) {
            pageInfo { hasNextPage endCursor }
            nodes { id externalLinks(first: 50) { nodes { label url } } }
          }
        }`,
        // `after` is left out when the app sends none
        variables: { first: "{{params.first}}", after: "{{params.after}}" },
      },
    },
    response: {
      result: {
        nodes: { path: "data.projects.nodes", type: "json" },
        has_next_page: { path: "data.projects.pageInfo.hasNextPage", type: "boolean" },
        end_cursor: { path: "data.projects.pageInfo.endCursor", type: "string" },
      },
    },
  },
});
```

**`parameters`**: each has a `slug`, the key the app sends (a letter, then letters, digits and underscores), and a `type`: `string`, `integer`, `number`, `boolean`, `date` (`YYYY-MM-DD`), `datetime` (ISO 8601), `enum` with `values`, or `list` with `items: {type, <that type's limits>}`. Optional: `name`, `description`, `required`, `default`, `hidden` (with a `default`, a fixed value), `min` and `max` for numbers, `max_length` for strings (65536 characters without it). A list's items take any type but `boolean` and `list`; `min_items` and `max_items` bound its length, at most 100 without `max_items`. A list is one JSON array in a `json` body or a `graphql` variable (`variables: { ids: "{{params.ids}}" }` with `$ids: [String!]` for an `in:` filter), and repeats its key as a whole query or form value. Metabase checks every value before the call, so put the service's limits here.

**`request`:**

- `method`, required: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`.
- `path`: what follows the service's URL, empty or a single `/` and more, with no `?` or `#`: `/deals/{{params.deal_id}}`. A value in the path can't be empty.
- `headers`: a map of name to value (placeholders allowed), added to the service's; one with the name of a service header, ignoring case, replaces it. Names that differ only in case are refused.
- `query`: a map of name to value (placeholders allowed). A missing optional value drops its name.
- `body`: `{ type: "json", content: <any JSON> }`, `{ type: "form", content: { <name>: <text> } }`, `{ type: "text", content: <text> }`, `{ type: "graphql", query, variables }` (_GraphQL_), or `{ type: "none" }`, the default. A GET has no body. `Content-Type` follows the type unless a header sets it.
- `timeout_ms` (1 to 30000) replaces the service's.

### Placeholders

- `{{params.<slug>}}`: a parameter's value, its default applied.
- `{{user.id}}`, `{{user.email}}`, `{{user.first_name}}`, `{{user.last_name}}`, `{{user.groups}}`: the viewer.
- `{{variables.<name>}}`, `{{secrets.<name>}}`: the values of the service's variables and secrets on this instance. An action sends a secret only in a header.
- `{{request.id}}`: an idempotency key, one per submission, the same when the app resends it.
- `{{app.slug}}`, `{{app.entity_id}}`: the calling app. `{{action.entity_id}}`: the action.

Rules:

- `[[ ... ]]` is an optional block, dropped when a placeholder in it has no value. It must hold a placeholder.
- An unset variable or secret fails the call, even in an optional block. Outside one, a missing parameter fails it too, and any other missing value (a viewer's `user.last_name`) is empty.
- Values in the URL and `query` are URL-encoded, except variables and secrets before the URL's first `?`, which go in as they are, for a base URL or a secret path.
- In a `json` body or GraphQL `variables`, a string that is one placeholder alone (`"{{params.count}}"`) keeps the value's type, and a missing optional value drops its key. In longer text, a list such as `user.groups` is joined with commas.
- A value is never read for placeholders: a viewer who sends `{{secrets.x}}` sends that text.
- **Literal braces.** `\{{` is the text `{{`, and `\[[` is `[[`; `\\{{params.n}}` is a backslash, then the value. A lone `}}` or `]]` is text already; a lone `{{` or `[[` is refused. A TypeScript string writes each backslash twice: `text: "Use \\{{name}} as is"`.

### The response

```ts
response: {
  success_status: [200, 201], // default: any 2xx
  error_message: "error.message", // the message's path in an error body
  failure_when: [{ path: "ok", equals: false }],
  result: {
    id: "string", // the top-level field `id`
    stage: { path: "deal.stage.name", type: "string" },
  },
  cache: { ttl_seconds: 60 },
},
```

- Each key the action sets replaces its service's, but `cache` (below).
- `result` holds the only fields that reach the app. A type alone reads the top-level field of that name; `{ path, type }` reads a path. Types: `string`, `integer`, `number`, `boolean`, `json` (any value) and `enum` with `values`. A field the response lacks is left out; without `result`, its own or its service's, the app gets `{}`.
- A path is `a.b`, `a[0]` or `a['x.y']`: no `a.0`, wildcards or filters.
- `error_message` is the path of the message the viewer sees. When it finds nothing, a short text body is shown, or "The request failed with status N".
- `failure_when` fails a success status when any condition matches: `{ path }` on a value that isn't empty (missing, null, `false`, `""`, `[]` and `{}` are empty; `0` isn't), `{ path, equals: <JSON value, not null> }`, or `{ path, absent: true }` on a missing or null value. The app gets `upstream-rejected` with the `error_message`. `[]` means none.
- A response over 2 MB fails (`upstream-response-too-large`).
- **Cache.** An action keeps its service's cache: `cache: { ttl_seconds: 60 }` lowers it and `cache: false` keeps none; a higher TTL, or a cache without the service's, is refused. Viewers share a result unless the request names the user (`{{user.*}}`) or sends the identity; a failure is never kept. An app reads an action as a page renders only while it caches, so leave a read's cache on (`ttl_seconds: 1` for nearly fresh).
- Only a read may cache: a cache is refused with `{{request.id}}`, on `PUT`, `PATCH` and `DELETE`, and on a GraphQL `mutation` or `subscription`, so such a write of a service that caches sets `cache: false`, as does a POST that writes.

### GraphQL

- `body: { type: "graphql", query, variables }` sends `{"query": ..., "variables": ...}` as JSON.
- `query` is sent as written, a template literal for one over several lines: nothing in it is a placeholder or needs a backslash, and a `{{params.x}}` in it is refused. Values go in as GraphQL variables (`$first`), filled from the body's `variables` as a `json` body is.
- An optional parameter with no value drops its variable, and GraphQL then leaves out the argument or input field that reads it: `filter: { project: { id: { eq: $projectId } } }` filters nothing without a `project_id`.
- By default a response with `errors` fails, partial `data` included, with `errors[0].message` as the message. To take partial data, set `failure_when: [{ path: "data.projects", absent: true }]` (the query's root field) and add `errors: { path: "errors", type: "json" }` to `result`. An action's own `failure_when`, or its service's, replaces the default, so list `{ path: "errors" }` in it beside other conditions.

**Check a query** without a key (optional), and size its pages for its cost, as `references/paged-reads.md` says (_Check a query_, _Cost_).

## What generate-actions refuses

`mb data-app generate-actions <slug>` refuses a definition that breaks a rule, writing nothing, with the message its import would give after the export's name: `These HTTP action definitions are invalid: <export>: The HTTP action definition is invalid: <path>: <message>; ...` (`The HTTP service "<name>" ...` from `mb http-service generate`). It also refuses a key an import would drop, a missing service, as `mb http-action test --file` does, and two actions whose files would have one name. Every message: `references/import-errors.md` (`mb skills get http-action --full`, or `mb skills path http-action` and read the file).

## Paged reads

Before writing an action that reads page by page, read `references/paged-reads.md`: a full load must fit the per-user and the service's limits.

## Write, generate, commit

1. Look in the app's `src/metabase.http-actions.ts` for an action that already makes the call. Pick its service: a built-in, a file under `services/`, or a new one, imported first on its own (_Change a service_). Run `mb data-app generate-schema <slug>` when the app's `src/metabase.schema.ts` lacks it.
2. Mint the IDs with `mb nano-id`.
3. Write each new or changed action in the app's `src/metabase.http-actions.ts` (_The definition_), and use it in the app's code (use skill discovery).
4. Run `mb data-app generate-actions <slug>` until it exits 0: it names each definition Metabase refuses. It names each HTTP action that couldn't run on the instance, with what it lacks: a secret or variable it says isn't set goes to step 5.
5. **Set the values with the user** before the commit: ask how they want to enter each secret and variable that isn't set, then check that every one is set before going on, as `references/values.md` says (_Enter a value_, _Check before going on_). Each other instance the app runs on gets its values the same way, after its import.
6. Optionally, check a GraphQL query without a key (_GraphQL_), or run a generated file before an import with `mb http-action test --file collections/data_apps/data_app__<slug>/<file>.yaml --params '<json>' --profile <name>`: it calls the service with the values of step 5, and a write writes (step 10).
7. Build and test the app (use skill discovery).
8. `mb git-sync is-dirty --profile <name> --json`: export what it reports first, or the import refuses (use skill discovery for git sync). Then `git pull --ff-only` in the repository.
9. Commit the app, its definitions and the files `generate-actions` wrote and removed together to the branch the instance syncs, push, and run `mb git-sync import --profile <name>`. A refused file fails the import: fix it, commit, push, import again. Then `is-dirty` reports nothing; if it lists files you wrote, Metabase writes them otherwise: export them and pull, or the next import refuses.
10. Check it: `mb eid --model action <entity_id> --profile <name> --json` gives its numeric ID, and `mb data-action get <id> --full --json --profile <name>` its definition and `status`: `ok`, `needs-setup` with the names not set, or `broken`. Test it with an admin's profile, `mb http-action test <entity_id> --params '<json>' --profile <name>`, or in its Test tab. An app gets only the error's code and one message; a test shows the whole failure, secrets masked: the request, the response's status and headers (Linear's `X-Complexity`) and what the app gets, and `--json` the bodies (a GraphQL error's `extensions`). Over `--max-bytes` it cuts the response body, then the result, to a prefix marked `cut` with its full size, enough to write `result` paths; `--max-bytes 0` prints it all, in a new call. A test always calls the service: test a write only when the user agrees, with values they chose.

## Who can run it

Anyone who can open the app runs its HTTP actions: the app runs the actions in its own collection for its viewers, and no other app runs them. Who opens the app is set on each instance, with the app's access. A check of who may do what, such as who approves a discount, belongs to the service, which gets the viewer from `{{user.*}}` placeholders or the signed identity (`sign_identity`, `references/services.md`). An action two apps use is defined in each.

## Change or remove

- Edit the definition, keeping its `entity_id`, run `mb data-app generate-actions <slug>`, and commit it with its file and the app, whose code typechecks against it: fix and rebuild it (use skill discovery).
- To delete an action, delete its definition and run `mb data-app generate-actions <slug>`, which removes its file; the import deletes the action. The app's typecheck fails while its code still uses the action: remove that use first.
- To change a value (`set-value --overwrite`, `rename-value`, `unset-value`, `delete-value`) or delete a service, follow `references/values.md` (_Change a value_).
- Never write a secret, token or password in a file: name it in the service and set its value with the user (step 5).
