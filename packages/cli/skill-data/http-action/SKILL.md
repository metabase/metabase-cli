---
name: http-action
description: Write a Metabase HTTP action, a call to an outside service that Metabase sends for the data apps that list it, as a YAML file under `collections/data_actions/<folder>/`, checked with `mb serialization lint` and `normalize` and tested with `mb http-action test`. Each action calls a service - built-in (Slack, Linear) or a file under `services/` - and adds its call (parameters, a path, a GraphQL body, result fields, failure conditions, a cache). Covers paged reads, refused definitions, the app's one commit, who can run it, and the service's values. Triggers - "add an HTTP action", "call an outside API from Metabase", "post to Slack", "read Linear", "a GraphQL action", "add a service", "set an API key".
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataAppHttpActions]
---

# HTTP actions

An **HTTP action** (Metabase 67 and later) is a call to an outside service that Metabase sends for a data app: post a Slack message, read a page of Linear projects, call the company's own API. Metabase holds the URL, the credentials and the request. The app sends parameters and gets back only the fields the action declares.

Every action calls a **service**, the setup shared by every call to one backend: its root URL, headers (the credentials), response handling, secrets and variables. The action adds its method, path, query, body, parameters and result.

Actions and services are YAML files in the synced repository, read-only on the instance, which an import (`mb git-sync import`) brings in. An action belongs to no app: it lives in a subcollection of Data actions, and each app that runs it lists it in its `data_app.yaml` `allowed_actions`. Listing an action in an app and using it in the app's code is separate work: use skill discovery. Pass `--profile <name>` to every command.

## When to write one

- The app must reach a service outside Metabase: send something to it, or read data that must be minutes old at most.
- A write to a database Metabase connects to is a data action instead. Data that can be an hour old belongs in the warehouse, synced there and read with a query. For both, use skill discovery.
- **One action serves every app that lists it.** Look for one that already makes the call (`grep -rl` under `collections/data_actions/`) and list it; never write a copy for a second app.
- **One service serves every action of a backend**: a built-in one, or a file under `services/` (_Services_).

## Subcollections

Settle the subcollections with the user before writing any action, once for all the actions of the task. A subcollection of Data actions decides who can run its actions (_Who can run it_), so the grouping is the user's choice. In the repository, a subcollection is a folder, `collections/data_actions/<folder>/`, beside its file `collections/data_actions/<folder>.yaml`:

1. Propose the default: one subcollection per service, named after the service, holding every action of that service. All Linear actions go in the subcollection `linear`: the folder `collections/data_actions/linear/`, beside its file `collections/data_actions/linear.yaml`. Use the service's subcollection when the repository already has it.
2. Ask the user one question: that grouping, or one of their own?
3. Suggest no other grouping, and give no example of one.
4. A user who wants their own grouping describes it. Follow it exactly.
5. Write no action and no subcollection file until the user has answered.

## The file

An action is a YAML file in a subcollection's folder, `collections/data_actions/<folder>/<name in lowercase>.yaml`, or at the Data actions root, `collections/data_actions/<name in lowercase>.yaml`:

```yaml
name: postSupportMessage
description: Post a message to the support channel
entity_id: 9aKt2LqWm4XzRb7NcV0pE
type: http_action
http_action:
  service: IV7OKnQHmFV6Q2_ugBPA_
  parameters:
    - slug: text
      type: string
      required: true
      max_length: 40000
  request:
    method: POST
    path: /chat.postMessage
    body:
      type: json
      content:
        channel: C0123456789
        text: "{{params.text}}"
  response:
    result:
      ts: string
serdes/meta:
  - model: Action
```

- It holds `name`, `description`, `entity_id`, `type: http_action`, the `http_action` map, placeholders as written, and `serdes/meta`. An action in a subcollection has `collection_id`, the subcollection's `entity_id`; one at the root has none. No `creator_id`, `model_id`, `public_uuid`, `parameters`, `parameter_mappings`, `visualization_settings`, `query` or `implicit`: an HTTP action has none of them, and the lint refuses them.
- `http_action.service` is the service's entity ID (_Services_).
- Each `entity_id` comes from `mb nano-id`, never invented. Keep the action's when editing: apps list the action by it. An ID can start with `-`: put `--` before it where a command takes it as an argument.
- `name` is camelCase: a letter, then letters, digits and underscores. It names the action's export in an app's generated `src/metabase.actions.ts`.

Write each new subcollection's file, `collections/data_actions/<folder>.yaml`, as Metabase writes it: `<folder>` and `slug` are its name in lowercase with `_` for spaces, so keep the name to letters, digits and spaces. Its `entity_id`, from `mb nano-id`, is its actions' `collection_id`.

```yaml
name: Support
entity_id: Hq3vN8sLk2WpZ6tRm9YcB
slug: support
namespace: data-actions
serdes/meta:
  - model: Collection
```

## Services

`mb http-service list` lists the services on the instance with their entity IDs, `status` and `status_reasons`: `needs-setup` while a value they use isn't set, or while the service sends the user's identity and the instance can't sign it. That last is no value to enter: tell the user to set up JWT SSO.

### The built-in services

Every instance has these, with fixed entity IDs. Never write a file for one: an import refuses it.

**Slack** (`IV7OKnQHmFV6Q2_ugBPA_`), the Web API with a bot. Secret `slack_bot_token`: a bot token (`xoxb-`) with the `chat:write` scope, from a bot that is a member of the channel, allowed origin `https://slack.com`. Variable `slack_api_url`, default `https://slack.com/api`, is the URL.

**Slack incoming webhook** (`m6fW85CzwlYizI8R_xgke`) posts to its webhook's one channel. Secret `slack_webhook`: the webhook URL's part after `https://hooks.slack.com/services/` (`T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX`), allowed origin `https://hooks.slack.com`. Variable `slack_webhook_url`, default `https://hooks.slack.com/services`.

**Linear** (`912P1K0v8o8pu4tx42FtX`), the GraphQL API. Secret `linear_api_key`: a personal API key with Read permission (Settings > Account > Security & Access in Linear), sent with no `Bearer`, allowed origin `https://api.linear.app`; calls see what its user can see. Variable `linear_api_url`, default `https://api.linear.app`, to which the service adds `/graphql`. Its query cost and rate limits: `references/linear.md`.

### A service of its own

When neither a built-in nor a file under `services/` is for the backend, write `services/<name in lowercase>.yaml` (`_` for spaces) at the repository's root, as `references/services.md` says: one service per backend and credential, so a second Linear workspace is a second service.

### Change a service

A service, new or changed, is its own commit, imported before the app's one commit that needs it, so its values are set first; it never breaks its actions:

- List them first: `grep -rl <service entity_id> collections/data_actions --include='*.yaml'`.
- An import takes a change that breaks the service's actions without a word. After it, check each action's `status` (`mb data-action get <id> --full --json`) and test each (`mb http-action test <entity_id>`).
- A breaking change is a new service: one commit adds it; the next moves the actions to it and deletes the old service's file.
- After the import, set its new values with the user (step 5 of _Write, check, commit_).

## The action

```yaml
name: liveProjectLinks
description: A page of planned and started Linear projects with their external links
entity_id: Tg7pW2nKx9LcQ4vRb1ZsM
type: http_action
http_action:
  service: 912P1K0v8o8pu4tx42FtX
  parameters:
    - slug: first
      type: integer
      default: 50
      min: 1
      max: 50
    - slug: after
      type: string
  request:
    method: POST
    body:
      type: graphql
      query: |
        query LiveProjectLinks($first: Int!, $after: String) {
          projects(first: $first, after: $after, filter: { status: { type: { in: ["planned", "started"] } } }) {
            pageInfo { hasNextPage endCursor }
            nodes { id externalLinks(first: 50) { nodes { label url } } }
          }
        }
      # `after` is left out when the app sends none
      variables:
        first: "{{params.first}}"
        after: "{{params.after}}"
  response:
    result:
      nodes: { path: data.projects.nodes, type: json }
      has_next_page: { path: data.projects.pageInfo.hasNextPage, type: boolean }
      end_cursor: { path: data.projects.pageInfo.endCursor, type: string }
serdes/meta:
  - model: Action
```

**`parameters`**: each has a `slug`, the key the app sends (a letter, then letters, digits and underscores), and a `type`: `string`, `integer`, `number`, `boolean`, `date` (`YYYY-MM-DD`), `datetime` (ISO 8601), `enum` with `values`, or `list` with `items: {type, <that type's limits>}`. Optional: `name`, `description`, `required`, `default`, `hidden` (with a `default`, a fixed value), `min` and `max` for numbers, `max_length` for strings (65536 characters without it). A list's items take any type but `boolean` and `list`; `min_items` and `max_items` bound its length, at most 100 without `max_items`. A list is one JSON array in a `json` body or a `graphql` variable (`ids: "{{params.ids}}"` with `$ids: [String!]` for an `in:` filter), and repeats its key as a whole query or form value. Metabase checks every value before the call, so put the service's limits here.

**`request`:**

- `method`, required: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`.
- `path`: what follows the service's URL, empty or a single `/` and more, with no `?` or `#`: `/deals/{{params.deal_id}}`. A value in the path can't be empty.
- `headers`: a map of name to value (placeholders allowed), added to the service's; one with the name of a service header, ignoring case, replaces it. Names that differ only in case are refused.
- `query`: a map of name to value (placeholders allowed). A missing optional value drops its name.
- `body`: `{type: json, content: <any JSON>}`, `{type: form, content: {<name>: <text>}}`, `{type: text, content: <text>}`, `{type: graphql, query, variables}` (_GraphQL_), or `{type: none}`, the default. A GET has no body. `Content-Type` follows the type unless a header sets it.
- `timeout_ms` (1 to 30000) replaces the service's.

### Placeholders

- `{{params.<slug>}}`: a parameter's value, its default applied.
- `{{user.id}}`, `{{user.email}}`, `{{user.first_name}}`, `{{user.last_name}}`, `{{user.groups}}`: the viewer.
- `{{variables.<name>}}`, `{{secrets.<name>}}`: the values of the service's variables and secrets on this instance. An action sends a secret only in a header.
- `{{request.id}}`: an idempotency key, one per submission, the same when the app resends it.
- `{{app.slug}}`, `{{app.entity_id}}`: the calling app. `{{action.entity_id}}`: the action.

Rules:

- `[[ ... ]]` is an optional block, dropped when a placeholder in it has no value. It must hold a placeholder.
- A secret that isn't set fails the call, even in an optional block, and so does a variable that isn't set and has no default. Outside one, a missing parameter fails it too, and any other missing value (a viewer's `user.last_name`) is empty.
- Values in the URL and `query` are URL-encoded, except variables and secrets before the URL's first `?`, which go in as they are, for a base URL or a secret path.
- In a `json` body or GraphQL `variables`, a string that is one placeholder alone (`"{{params.count}}"`) keeps the value's type, and a missing optional value drops its key. In longer text, a list such as `user.groups` is joined with commas.
- A value is never read for placeholders: a viewer who sends `{{secrets.x}}` sends that text.
- Quote a value that starts with `{{` or `[[` (`text: "{{params.text}}"`), or YAML reads it as a map or a list.
- **Literal braces.** `\{{` is the text `{{`, and `\[[` is `[[`; `\\{{params.n}}` is a backslash, then the value. A lone `}}` or `]]` is text already; a lone `{{` or `[[` is refused. A double-quoted YAML string writes each backslash twice: `text: "Use \\{{name}} as is"`.

### The response

```yaml
response:
  success_status: [200, 201] # default: any 2xx
  error_message: error.message # the message's path in an error body
  failure_when:
    - { path: ok, equals: false }
  result:
    id: string # the top-level field `id`
    stage: { path: deal.stage.name, type: string }
  cache: { ttl_seconds: 60 }
```

- Each key the action sets replaces its service's, but `cache` (below).
- `result` holds the only fields that reach the app. A type alone reads the top-level field of that name; `{path, type}` reads a path. Types: `string`, `integer`, `number`, `boolean`, `json` (any value) and `enum` with `values`. A field the response lacks is left out; without `result`, its own or its service's, the app gets `{}`.
- A path is `a.b`, `a[0]` or `a['x.y']`: no `a.0`, wildcards or filters.
- `error_message` is the path of the message the viewer sees. When it finds nothing, a short text body is shown, or "The request failed with status N".
- `failure_when` fails a success status when any condition matches: `{path}` on a value that isn't empty (missing, null, `false`, `""`, `[]` and `{}` are empty; `0` isn't), `{path, equals: <JSON value, not null>}`, or `{path, absent: true}` on a missing or null value. The app gets `upstream-rejected` with the `error_message`. `[]` means none.
- A response over 2 MB fails (`upstream-response-too-large`).
- **Cache.** An action keeps its service's cache: `cache: {ttl_seconds: 60}` lowers it and `cache: false` keeps none; a higher TTL, or a cache without the service's, is refused. Viewers share a result unless the request names the user (`{{user.*}}`) or sends the identity; a failure is never kept. An app reads an action as a page renders only while it caches, so leave a read's cache on (`ttl_seconds: 1` for nearly fresh).
- Only a read may cache: a cache is refused with `{{request.id}}`, on `PUT`, `PATCH` and `DELETE`, and on a GraphQL `mutation` or `subscription`, so such a write of a service that caches sets `cache: false`, as does a POST that writes.

### GraphQL

- `body: {type: graphql, query, variables}` sends `{"query": ..., "variables": ...}` as JSON.
- `query` is sent as written, a block scalar (`query: |`) for one over several lines: nothing in it is a placeholder or needs a backslash, and a `{{params.x}}` in it is refused. Values go in as GraphQL variables (`$first`), filled from the body's `variables` as a `json` body is.
- An optional parameter with no value drops its variable, and GraphQL then leaves out the argument or input field that reads it: `filter: { project: { id: { eq: $projectId } } }` filters nothing without a `project_id`.
- By default a response with `errors` fails, partial `data` included, with `errors[0].message` as the message. To take partial data, set `failure_when: [{path: data.projects, absent: true}]` (the query's root field) and add `errors: {path: errors, type: json}` to `result`. An action's own `failure_when`, or its service's, replaces the default, so list `{path: errors}` in it beside other conditions.

**Size a query's pages** for its cost, as `references/paged-reads.md` says (_Cost_); `references/linear.md` also checks a Linear query without a key.

## What the checks refuse

- `mb serialization lint --folder .` checks each file's keys and types, and that each entity ID it names exists: a key an HTTP action can't have, a missing `http_action`, or a subcollection that isn't there. It reads the `http_action` map as any JSON.
- `mb serialization normalize` rewrites each file it gets as Metabase writes it, so the next export changes nothing. By default give it the files the task changes; give it all of `collections/data_actions` or `services` only when the task covers every action or service, telling the user first that other files change.
- `mb http-action test --file <file> --params '<json>'` checks the `http_action` map as an import does, against the service on the instance, and calls it.
- An import refuses what the test refuses, with the message `The HTTP action "<name>" is invalid: <path>: <message>; ...`. Every message: `references/import-errors.md` (`mb skills get http-action --full`, or `mb skills path http-action` and read the file).

## Paged reads

Before writing an action that reads page by page, read `references/paged-reads.md`: a full load must fit the per-user and the service's limits.

## Write, check, commit

1. Look under `collections/data_actions/` for an action that already makes the call, and list it instead. Pick its service: a built-in, a file under `services/`, or a new one, imported first on its own (_Change a service_).
2. Settle the subcollections with the user (_Subcollections_). Mint the IDs with `mb nano-id`, and write a new subcollection's file (_The file_).
3. Write each new or changed action's file, and list it in each app that runs it, in its `data_app.yaml` `allowed_actions` (use skill discovery).
4. Run `mb serialization lint --folder .` until it reports nothing for the files, then `mb serialization normalize --folder collections/data_actions/<folder> --file collections/data_actions/<folder>.yaml`, which rewrites them as Metabase writes them.
5. **Set the values with the user** before testing: ask how they want to enter each secret and variable that isn't set, then check that every one is set before going on, as `references/values.md` says (_Enter a value_, _Check before going on_). Each other instance gets its values the same way, after its import.
6. Run `mb http-action test --file collections/data_actions/<folder>/<file>.yaml --params '<json>'` for each new or changed action: it checks the definition against the service on the instance, and calls the service with this instance's values, so a write writes. Test a write only when the user agrees, with values they chose.
7. `mb git-sync is-dirty --json`: export what it reports first, or the import refuses (use skill discovery for git sync). Then `git pull --ff-only` in the repository.
8. **An action goes in one commit with the app that lists it**, never in a commit of its own before the app: the app's one commit holds the action files, their subcollections' files and the app (use skill discovery to release the app). Commit to the branch the instance syncs, push, and run `mb git-sync import`. A refused file fails the import: fix it, commit, push, import again. Then `is-dirty` reports nothing; if it lists files you wrote, Metabase writes them otherwise: export them and pull, or the next import refuses.
9. Check it: `mb eid --model action <entity_id> --json` gives its numeric ID, and `mb data-action get <id> --full --json` its definition and `status`: `ok`, `needs-setup` with the names not set, or `broken`. Test it with an admin's profile, `mb http-action test <entity_id> --params '<json>'`, or in its Test tab. An app gets only the error's code and one message; a test shows the whole failure, secrets masked: the request, the response's status and headers (a service's cost and rate-limit headers) and what the app gets, and `--json` the bodies (a GraphQL error's `extensions`). Over `--max-bytes` it cuts the response body, then the result, to a prefix marked `cut` with its full size, enough to write `result` paths; `--max-bytes 0` prints it all, in a new call.
10. Have the user grant read on each new subcollection whose viewers need it (_Who can run it_).

## Who can run it

An app runs an action for a viewer only when the app lists it in `allowed_actions` and one of the viewer's groups can read the action's subcollection (the Data actions root for an action there). The user settles the subcollections (_Subcollections_).

An imported subcollection starts with its parent's grants (the Data actions root's at the top). Grants aren't in git: after the import, tell the user which groups to give read on which subcollection, in Data Studio: the subcollection's **Change permissions** (the Data actions root's for an action there), or the app's **Permissions** tab. A tenant group may get read on a subcollection of Data actions too, though on no other collection outside the tenant namespaces. A subcollection that holds an HTTP action is read-only on the instance, but for its permissions.

A check of who may do what, such as who approves a discount, belongs to the service, which gets the viewer from `{{user.*}}` placeholders or the signed identity (`sign_identity`, `references/services.md`).

## Change or remove

- Edit the file, keeping its `entity_id`, and check it (steps 4 and 6). Each app that lists it generates its `src/metabase.actions.ts` again when its parameters or result change, and its code typechecks against them: fix and rebuild each (use skill discovery). The changed file and the apps' changes are one commit.
- To delete an action, take it out of every app's `allowed_actions` and code and delete its file, in one commit; the import deletes the action. Delete an emptied subcollection's file and folder in the same commit.
- To change a value (`set-value --overwrite`, `rename-value`, `delete-value`) or delete a service, follow `references/values.md` (_Change a value_).
- Never write a secret, token or password in a file: name it in the service and set its value with the user (step 5).
