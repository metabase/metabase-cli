---
name: http-action
description: Write a Metabase HTTP action, a call to an outside service that Metabase sends for a data app, as a YAML file under the synced repository's `collections/data_actions/`, in the folder the user chooses. Each action calls a service - built-in (Slack, Linear) or written under `services/` - and adds its call (parameters, a path, a GraphQL body, result fields, failure conditions, a cache). Covers paged reads, the rules that refuse a file, the import, `allowed_http_actions`, who can run it, and setting and changing the service's values with the user. Triggers - "add an HTTP action", "the app needs an action that doesn't exist", "call an outside API from Metabase", "post to Slack", "read Linear", "a GraphQL action", "add a service", "set an API key".
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataAppHttpActions]
---

# HTTP actions

An **HTTP action** (Metabase 67 and later) is a call to an outside service that Metabase sends for a data app: post a Slack message, read a page of Linear projects, call the company's own API. Metabase holds the URL, the credentials and the request. The app sends parameters and gets back only the fields the action declares.

Every action calls a **service**, the setup that every call to one backend shares: the root of its URL, its headers (the credentials), how its actions read the response, and its secrets and variables. The action adds its method, a path after the service's URL, its query, body, parameters and result.

Actions and services are content of the instance: YAML files in the synced repository, imported with `mb git-sync import`. Using an action in an app's code is separate work: use skill discovery. Pass `--profile <name>` to every `mb` command.

## When to write one

- The app must reach a service outside Metabase: send something to it, or read data that must be minutes old at most.
- A write to a database Metabase connects to is a data action instead. Data that can be an hour old belongs in the warehouse, synced there and read with a query. For both, use skill discovery.
- **One action serves every app.** It belongs to the instance, and every app that calls it lists its entity ID. Reuse one that already makes the call; never write a copy for a second app.
- **One service serves every action of a backend**: a built-in one, or a file under `services/` (_Services_).

## The file

Write each new folder's file, `collections/data_actions/<folder>.yaml`, exactly as Metabase writes it: `<folder>` and `slug` are its name in lowercase with `_` for spaces, so keep the name to letters, digits and spaces:

```
name: Post support message
entity_id: Hq3vN8sLk2WpZ6tRm9YcB
slug: post_support_message
namespace: data-actions
serdes/meta:
- model: Collection
```

and each action in its folder's directory, `collections/data_actions/<folder>/<name in lowercase>.yaml` (at the root, `collections/data_actions/<name in lowercase>.yaml`):

```yaml
name: postSupportMessage
description: Post a message to the support channel
entity_id: 9aKt2LqWm4XzRb7NcV0pE
collection_id: Hq3vN8sLk2WpZ6tRm9YcB
type: http_action
http_action:
  service: IV7OKnQHmFV6Q2_ugBPA_ # Slack
  parameters:
    - { slug: text, type: string, required: true, max_length: 40000 }
  request:
    method: POST
    path: /chat.postMessage
    body:
      type: json
      content: { channel: C0123456789, text: "{{params.text}}" }
  response:
    result:
      ts: string
serdes/meta:
  - model: Action
```

- Each `entity_id` comes from `mb nano-id`, never invented. Keep the action's when editing: apps list the action by it. An ID can start with `-`: put `--` before it where a command takes it as an argument.
- `name` starts with a letter and holds only letters, digits and underscores. It is unique on the instance, ignoring case, and is the action's key in each app's generated schema: write it in camelCase.
- `type` is `http_action`, and the file holds only the `http_action` map. Its `service` is the entity ID of the service it calls.
- `collection_id` is the folder's `entity_id`, none at the root. No `creator_id`, `model_id`, `public_uuid`, `parameters`, `parameter_mappings` or `visualization_settings`: Metabase computes the parameters from the definition.
- Then run `mb http-action generate <file>` from the repository's root. It checks the file as an import does and rewrites it as Metabase writes it, at its path above: remote sync compares exact text, so a hand-written file reads as changed and later edits conflict. Comments go: keep notes in `description`. It needs the folder and the service on the instance: until it is imported, the collection "isn't on this instance yet", and a service is "missing".

## Services

`mb http-service list` lists the services on the instance with their entity IDs and `status` (`needs-setup` while a value they use isn't set). A service's secrets and variables are set on each instance, never in a file, and its actions share them. Every `{{secrets.<name>}}` and `{{variables.<name>}}` in the service or its actions names one of the service's: a name used for the first time is a new one, not set. A secret is sent only to the origins allowed for it.

### The built-in services

Every instance has these, with fixed entity IDs. Never write a file for one: an import refuses it.

**Slack** (`IV7OKnQHmFV6Q2_ugBPA_`), the Web API with a bot. Secret `slack_bot_token`: a bot token (`xoxb-`) with the `chat:write` scope, from a bot that is a member of the channel, allowed origin `https://slack.com`. Variable `slack_api_url`, default `https://slack.com/api`, is the URL, so an action's `path` is the method (`/chat.postMessage`) and its body is `json`. Slack's `ok: false` fails the call with Slack's `error` as its message. No cache.

**Slack incoming webhook** (`m6fW85CzwlYizI8R_xgke`), which posts to the one channel the webhook was made for. Secret `slack_webhook`: the webhook URL's part after `https://hooks.slack.com/services/` (`T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX`), allowed origin `https://hooks.slack.com`. Variable `slack_webhook_url`, default `https://hooks.slack.com/services`. The URL is the whole webhook, so an action has no `path`; its body is `{ type: json, content: { text: "{{params.text}}" } }`. No result and no cache. A refusal fails with Slack's status (404) and a message naming only it; the reason (`channel_not_found`) shows only in a test.

**Linear** (`912P1K0v8o8pu4tx42FtX`), the GraphQL API. Secret `linear_api_key`: a personal API key with Read permission (Settings > Account > Security & Access in Linear), sent with no `Bearer`, allowed origin `https://api.linear.app`; calls see what its user can see. Variable `linear_api_url`, default `https://api.linear.app`. The URL ends in `/graphql`, so an action has no `path` and a `graphql` body. Its actions keep a result for 300 seconds; a `mutation` sets `cache: false`. A read takes one page, filtered by arguments of the query (`filter: { status: { type: { eq: $statusType } } }`).

### A service of its own

When neither a built-in nor a file under `services/` is for the backend, write `services/<name in lowercase>.yaml` (`_` for spaces) at the repository's root, before its actions:

```yaml
name: CRM
description: The CRM's REST API, called with an API token
entity_id: cRmSeRvIcE0ExAmPlE0x1
secrets:
  - name: crm_api_token
    description: An API token, from the CRM's admin settings
    allowed_hosts: [https://crm.example.com]
variables:
  - name: crm_base_url
    description: The CRM's root URL
    default: https://crm.example.com
request:
  url: "{{variables.crm_base_url}}/api/v2"
  headers:
    Authorization: "Bearer {{secrets.crm_api_token}}"
response:
  error_message: error.message
  cache: { ttl_seconds: 300 } # its reads may keep a result; leave it out for a service that only writes
serdes/meta:
  - model: HttpService
```

- `entity_id` comes from `mb nano-id`; `name` is unique on the instance, ignoring case.
- `secrets` lists each secret the service and its actions use: `name`, a `description` saying where the user gets it, and `allowed_hosts`, the origins (`scheme://host[:port]`) it may be sent to, that of `request.url`. `variables` gives each variable a `description` and maybe a `default`. The lists only add details.
- `request.url` is the root each action's `path` follows: scheme and host literal or from `{{variables.*}}`, no query or fragment. `headers` holds what every call sends; `timeout_ms` and `sign_identity` (_The action_) apply to actions that don't set their own. No `{{params.*}}`: parameters belong to actions.
- `response` holds the defaults of its actions (_The response_). `cache: {ttl_seconds}` (1 to 3600) lets them keep a result: without it, none can. A service that caches can't use `{{request.id}}`.
- One service per backend and credential: a second Linear workspace is a second service. A change reaches its actions at the next import.

## The action

```yaml
name: liveProjectLinks
description: A page of planned and started Linear projects with their external links
entity_id: Tg7pW2nKx9LcQ4vRb1ZsM
type: http_action
http_action:
  service: 912P1K0v8o8pu4tx42FtX # Linear
  parameters:
    - { slug: first, type: integer, default: 50, min: 1, max: 50 }
    - { slug: after, type: string }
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
      variables:
        first: "{{params.first}}"
        after: "{{params.after}}" # left out when the app sends none
  response:
    result:
      nodes: { path: data.projects.nodes, type: json }
      has_next_page: { path: data.projects.pageInfo.hasNextPage, type: boolean }
      end_cursor: { path: data.projects.pageInfo.endCursor, type: string }
serdes/meta:
  - model: Action
```

**`parameters`**, a list. Each has a `slug`, the key the app sends (a letter, then letters, digits and underscores), and a `type`: `string`, `integer`, `number`, `boolean`, `date` (`YYYY-MM-DD`), `datetime` (ISO 8601), `enum` with `values`, or `list` with `items: {type, <that type's limits>}`. Optional: `name`, `description`, `required`, `default`, `hidden` (with a `default`, a fixed value), `min` and `max` for numbers, `max_length` for strings (65536 characters without it). A list's items take any type but `boolean` and `list`; `min_items` and `max_items` bound its length, at most 100 without `max_items`. A list sends an array as a whole JSON value (a `json` body value or a `graphql` variable, e.g. `variables: { ids: "{{params.ids}}" }` with `$ids: [String!]` for an `in:` filter), and repeats the key as a whole query or form value. Metabase checks every value before the call, so put the service's limits here.

**`request`:**

- `method`, required: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`.
- `path`: what follows the service's URL, empty or a single `/` and more, with no `?` or `#`: `/deals/{{params.deal_id}}`. A value in the path can't be empty.
- `headers`: a map of name to value (placeholders allowed), added to the service's; one with the name of a service header, ignoring case, replaces it. Names that differ only in case are refused.
- `query`: a map of name to value (placeholders allowed). A missing optional value drops its name.
- `body`: `{ type: json, content: <any JSON> }`, `{ type: form, content: { <name>: <text> } }`, `{ type: text, content: <text> }`, `{ type: graphql, query, variables }` (_GraphQL_), or `{ type: none }`, the default. A GET has no body. `Content-Type` follows the type unless a header sets it.
- `timeout_ms` (1 to 30000) replaces the service's.
- `sign_identity: true` sends `X-Metabase-Identity`, a JWT about the viewer signed with the instance's JWT SSO secret (JWT SSO must be on). The service verifies it with that secret and checks its `aud`, `htm` and `htu` claims against the request. Any holder of the secret can sign in to Metabase as anyone: send it only to a service that already holds it.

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
- **Literal braces.** `\{{` is the text `{{`, and `\[[` is `[[`; `\\{{params.n}}` is a backslash, then the value. A lone `}}` or `]]` is text already; a lone `{{` or `[[` is refused. In YAML, plain, single-quoted and block (`|`) strings keep the backslash (`text: 'Use \{{name}} as is'`); a double-quoted one needs `"\\{{"`.

### The response

```yaml
response:
  success_status: [200, 201] # default: any 2xx
  error_message: error.message # the message's path in an error body
  failure_when: [{ path: ok, equals: false }]
  result:
    id: string # the top-level field `id`
    stage: { path: deal.stage.name, type: string }
  cache: { ttl_seconds: 60 }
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

- `body: { type: graphql, query, variables }` sends `{"query": ..., "variables": ...}` as JSON.
- `query` is sent as written: nothing in it is a placeholder or needs a backslash, and a `{{params.x}}` in it is refused. Values go in as GraphQL variables (`$first`), filled from the body's `variables` as a `json` body is.
- An optional parameter with no value drops its variable, and GraphQL then leaves out the argument or input field that reads it: `filter: { project: { id: { eq: $projectId } } }` filters nothing without a `project_id`.
- By default a response with `errors` fails, partial `data` included, with `errors[0].message` as the message. To take partial data, set `failure_when: [{ path: data.projects, absent: true }]` (the query's root field) and add `errors: { path: errors, type: json }` to `result`. An action's own `failure_when`, or its service's, replaces the default, so list `{ path: errors }` in it beside other conditions.

**Check a query** without a key (optional), and size its pages for its cost, as `references/paged-reads.md` says (_Check a query_, _Cost_).

## What an import refuses

A file that breaks a rule fails its import, named: `The HTTP action "<name>" is invalid: <path>: <message>; ...` (`The HTTP service "<name>" ...` for a service). `mb http-action generate`, and `mb http-action test --file` without the name rules, answer an action's with the same messages before an import, and also refuse a missing service, which an import keeps as broken; `generate` refuses a key an import would drop. Every message you can meet: `references/import-errors.md` (`mb skills get http-action --full`, or `mb skills path http-action` and read the file).

## Paged reads

Before writing an action that reads page by page, read `references/paged-reads.md`: a full load must fit the per-user and the service's limits.

## Write, import, hand over

1. Look under `collections/data_actions/` for an action that already makes the call: `grep -rl "type: http_action" collections/data_actions`. Pick its service: a built-in, a file under `services/`, or a new one (_Services_).
2. Ask how to group the actions (_Who can run it_). Mint the IDs with `mb nano-id` (_The file_). For a new folder or a new service, write its file and import it alone first (steps 5 and 6).
3. Write the action, and run `mb http-action generate` on the action's file until it passes.
4. Optionally, check a GraphQL query without a key (_GraphQL_), or run the file before an import with `mb http-action test --file collections/data_actions/<folder>/<name>.yaml --params '<json>' --profile <name>`: it calls the service, so it needs its secrets (step 8), and a write writes (step 9).
5. `mb git-sync is-dirty --profile <name> --json`: export what it reports first, or the import refuses (use skill discovery for git sync). Then `git pull --ff-only` in the repository.
6. Commit the files to the branch the instance syncs, push, and run `mb git-sync import --profile <name>`. A refused file fails the import with its message: fix it, commit, push, import again. Then `is-dirty` reports nothing; if it lists files you wrote, such as a service's, Metabase writes them otherwise: export them and pull, or the next import refuses.
7. Check it: `mb eid --model action <entity_id> --profile <name> --json` gives its numeric ID, and `mb data-action get <id> --full --json --profile <name>` shows the definition and its `status`: `ok`, `needs-setup` with the names not set yet, or `broken`.
8. **Set the service's values with the user**, on every instance the app runs on. `mb http-service values <service> --profile <name>` (its name, entity ID or id) lists each secret and variable: `set` or not, a secret's `allowed_hosts`, a variable's `default`, and its Data Studio page (`url`). For each one the action uses that isn't set and has no default, ask the user how they want to enter it, saying what it holds (its `description`):
   - **Typed in the chat.** For a secret, first say plainly that this isn't secure: the value stays in this conversation and its logs. Show the origins it will be sent to (its `allowed_hosts`) and set it once the user agrees, piped on stdin, never as an argument: `printf '%s' '<value>' | mb http-service set-value <service> --secret <name> --allowed-host <origin> --profile <name>` (`printf` is a shell builtin, in no process list; write each `'` in the value as `'\''`). A variable takes `--variable <name>`.
   - **In Data Studio.** Open its `url` in the browser (`open`, or `xdg-open` on Linux); once the user says it's set, check with `values`.

   Never invent a value, never set one the user didn't give for it, and never print one back. With `sign_identity`, JWT SSO must be set up too, if the action's `status` says it isn't.

9. Once they are set, test it with an admin's profile: `mb http-action test <entity_id> --params '<json>' --profile <name>`, or the user runs its Test tab. An app gets only the error's code and one message (`errors[0].message` for GraphQL); a test shows the whole failure, secrets masked: the request sent, the response's status and headers (Linear's `X-Complexity`) and what the app gets; `--json` adds the bodies (a GraphQL error's `extensions`). Over `--max-bytes` it cuts the response body, then the result, to a prefix marked `cut` with its full size, enough to write `result` paths; `--max-bytes 0` prints it all, in a new call. A test always calls the service, cache or not: test a write only when the user agrees, with values they chose.
10. Have the user grant read on each new folder (_Who can run it_).
11. For each app that calls it, add its `entity_id` to `allowed_http_actions` in `data_apps/<slug>/data_app.yaml`, one per line, sorted in byte order (as `LC_ALL=C sort` sorts), then commit, push and import:

    ```yaml
    allowed_http_actions:
      - 9aKt2LqWm4XzRb7NcV0pE
      - Tg7pW2nKx9LcQ4vRb1ZsM
    ```

## Who can run it

An app runs an action for a viewer only when it lists the action and one of the viewer's groups can read the action's folder, or the Data actions root for an action there. So before writing any action, ask the user how to group the actions, once for all of them, naming each and what it reads or changes. Offer **Each action in a folder of its own**, named after it, so each one's access is its own, or a rule of their own, such as the root for actions every viewer may run (it often grants All Users), a folder per audience (Sales, Support), or an existing folder (its file gives its `entity_id`). Ask about any action their rule leaves unclear. Never choose the grouping yourself: whoever reads a folder runs every action in it.

Grants aren't in git. Once the actions are imported, tell the user which groups to give read on each new folder (Data Studio > Data actions, the folder's menu, Change permissions) on every instance the app runs on, such as dev and production. Until then a new folder has the root's access; an action at the root or in an existing folder runs at once for whoever reads it. Other viewers still open the app; its Permissions tab names the groups that can't run what it lists.

## Change or remove

- Edit the file, rerun `mb http-action generate`, and import; keep its `entity_id`. A new `name` renames the action's key in each app's generated schema, and new parameters or result fields change what apps send and read: tell whoever builds the apps. Each app sees the change only after an import of its own (use skill discovery).
- To delete an action, delete its file, and its folder's file and directory if they hold nothing else, then import. The apps that list it keep opening, and no viewer can run it there: leave their `allowed_http_actions` as they are, but name them to the user (`grep -l <entity_id> data_apps/*/data_app.yaml`).
- To change a value (`set-value` again, `rename-value`, `unset-value`, `delete-value`) or delete a service, follow `references/values.md`.
- Never write a secret, token or password in a file: name it in the service and set its value with the user (step 8).
