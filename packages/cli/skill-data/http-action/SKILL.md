---
name: http-action
description: Write a Metabase HTTP action, a call to an outside service that Metabase sends for a data app, as a YAML file under the synced repository's `collections/data_actions/`, in the folder the user chooses - from a shipped template (`http_action_provider`, for Slack and Linear) or as a request of its own (`http_action`, with parameters, secrets, variables, a GraphQL body, result fields, failure conditions and a cache). Covers when one fits, paged reads within the per-user limits, the rules that refuse a file, the import, `allowed_actions`, who can run it, and the secrets the user sets. Triggers - "add an HTTP action", "the app needs an action that doesn't exist", "call an outside API from Metabase", "post to Slack", "read Linear", "write an HTTP action file", "a GraphQL action".
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
requires: [dataAppHttpActions]
---

# HTTP actions

An **HTTP action** (Metabase 67 and later) is a call to an outside service that Metabase sends for a data app: post a Slack message, read a page of Linear projects, call the company's own API. Metabase holds the URL, the credentials and the request. The app sends parameters and gets back only the fields the action declares.

An action is content of the instance: a YAML file in the synced repository, imported with `mb git-sync import`. Using an action in an app's code is separate work: use skill discovery. Pass `--profile <name>` to every `mb` command.

## When to write one

- The app must reach a service outside Metabase: send something to it, or read data that must be minutes old at most.
- A write to a database Metabase connects to is a data action instead. Data that can be an hour old belongs in the warehouse, synced there and read with a query. For both, use skill discovery.
- **One action serves every app.** It belongs to the instance, and every app that calls it lists its entity ID. Reuse one that already makes the call; never write a copy for a second app.
- Use a template when one fits: the file is short, and the template gets Metabase's fixes. Write a request of its own when none fits, or for a call shaped to one app.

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
type: http_action_provider
http_action_provider:
  template: slack/post_message
  config: { channel: C0123456789 }
serdes/meta:
  - model: Action
```

- Each `entity_id` comes from `mb nano-id`, never invented. Keep the action's when editing: apps list the action by it. An ID can start with `-`: put `--` before it where a command takes it as an argument.
- `name` starts with a letter and holds only letters, digits and underscores. It is unique on the instance, ignoring case, and is the action's key in each app's generated schema: write it in camelCase.
- `type` is `http_action` or `http_action_provider`, and the file holds only the map of that name.
- `collection_id` is the folder's `entity_id`, none at the root. No `creator_id`, `model_id`, `public_uuid`, `parameters`, `parameter_mappings` or `visualization_settings`: Metabase computes the parameters from the definition.
- Then run `mb http-action generate <file>` from the repository's root. It checks the file as an import does and rewrites it as Metabase writes it, at its path above: remote sync compares exact text, so a hand-written file reads as changed and later edits conflict. Comments go: keep notes in `description`. It needs the folder on the instance: until it is imported, the collection "isn't on this instance yet".

## From a template (`http_action_provider`)

```yaml
http_action_provider:
  template: linear/list_issues
  parameters:
    first: { default: 250 }
    include_archived: { hidden: true, default: true }
    project_status_type: { hidden: true, default: planned }
```

- `template` is `provider/template`, from the list below. Never invent one: an unknown template imports, but the action is broken and never runs.
- `config` gives each of the template's config entries a value: a literal, or, in a string entry, text with `{{variables.<name>}}`. A required entry needs one.
- `timeout_ms` (1 to 30000) and `sign_identity` replace the template's.
- Nothing else changes: not the request, `result` or `failure_when`. To change those, write a request of its own from the template's definition.

### The shipped templates

Read one in full in Data Studio's template picker (Data actions, New, From a template…), or in `enterprise/backend/src/metabase_enterprise/http_actions/providers/<provider>.yaml` of the instance version's Metabase source; no `mb` command lists them.

**Slack.** Two ways to post, each with its own slots:

- `slack/post_message`, with a bot. Secret slot `slack_bot_token`: a bot token (`xoxb-`) with the `chat:write` scope, from a bot that is a member of the channel, allowed origin `https://slack.com`. Variable slot `slack_api_url`, default `https://slack.com/api`. Config `channel`, required: the channel's ID, such as `C0123456789`. Parameters `text` (string, required, at most 40000 characters) and `thread_ts` (the `ts` of the message to reply to). Result `ok`, `error`, `channel`, `ts`. No cache. Slack's `ok: false` fails the call with Slack's `error` as its message.
- `slack/post_webhook_message`, with an incoming webhook, which posts to the one channel it was made for. Secret slot `slack_webhook`: the webhook URL's part after `https://hooks.slack.com/services/`, such as `T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX`, allowed origin `https://hooks.slack.com`. Variable slot `slack_webhook_url`, default `https://hooks.slack.com/services`. Parameter `text` (string, required, at most 40000 characters). No result and no cache. A refusal fails the call with Slack's status, such as 404, and a message that names only the status; Slack's reason (`channel_not_found`) shows only in Data Studio's Test tab.

Use the webhook when the instance has no Slack bot for the channel, or the admin prefers one; use the bot to pick the channel per action or to reply in a thread.

**Linear.** Secret slot `linear_api_key`: a personal API key with Read permission (Settings > Account > Security & Access in Linear); calls see what its user can see. Allowed origin `https://api.linear.app`. Variable slot `linear_api_url`, default `https://api.linear.app`.

Each Linear template reads one page, newest first, and caches it for 300 seconds. Its result is `nodes` (`json`, the page's items), `has_next_page` (`boolean`) and `end_cursor` (`string`): pass `end_cursor` as `after` for the next page.

- `linear/list_projects`. Parameters `first` (1 to 50, default 50), `after`, `include_archived` (default false) and `status_type`. Each node: `id`, `name`, `description`, `url`, `icon`, `color`, `status { name type }`, `health`, `progress`, `startDate`, `targetDate`, `createdAt`, `updatedAt`, `completedAt`, `canceledAt`, `lead { id name email }`, the first 10 `teams { id key name }` and `initiatives { id name }`, and the latest update, `projectUpdates.nodes[0]`: `{ id createdAt health body url user { name } }`.
- `linear/list_project_updates`. Parameters `first` (1 to 50, default 50), `after`, `project_id` and `project_status_type`. Each node: `id`, `createdAt`, `updatedAt`, `health`, `body`, `url`, `user { id name email }`, `project { id name url }`.
- `linear/list_issues`. Parameters `first` (1 to 250, default 50), `after`, `include_archived` (default false; a trashed issue is archived, with `trashed: true`), `project_id` and `project_status_type`. Each node: `id`, `identifier`, `title`, `url`, `priority`, `priorityLabel`, `estimate`, `createdAt`, `updatedAt`, `startedAt`, `completedAt`, `canceledAt`, `archivedAt`, `dueDate`, `trashed`, `state { id name type }`, `team { id key name }`, `project { id name }`, `assignee { id name email }`, and the first 10 `labels { id name }`.
- **Filters.** `status_type` and `project_status_type` are one of `backlog`, `planned`, `started`, `paused`, `completed` and `canceled`; `project_id` is a Linear project ID. Each takes one value, and one left out filters nothing: to read planned and started projects, call once for each. Linear has no issue count, so to count a project's issues, page through them filtered by project.

### Secrets and variables

A provider declares slots. A slot reads the instance secret or variable of its own name, unless the action binds it to another: `secrets: { slack_bot_token: slack_bot_token_support }` reads the secret `slack_bot_token_support`, and `variables` binds the same way. Bind only when the instance holds two values for one slot, such as a second Slack workspace. A variable slot with a default needs no value on the instance.

### Narrowing parameters

`parameters` changes the template's parameters by slug, and only narrows them:

- `min` only rises; `max` and `max_length` only fall; `values` keeps some of the template's. `min` and `max` apply to numbers, `max_length` to strings, `values` to enums.
- `required: true` makes a parameter required, and a required one stays so.
- `hidden: true` with a `default` fixes the value: the app can't send it. A parameter the template hides keeps the template's value.
- A list's `min_items` only rises and `max_items` only falls; `items` limits tighten (`items: {max_length: 10}`) and `items.values` keeps some. The item type can't change.
- `default` sets a default within the limits; `name` and `description` relabel it. An unknown slug is refused.

### Cache

A template action keeps the template's cache: 300 seconds for each Linear template, none for either Slack template.

- `cache: { ttl_seconds: 60 }` lowers it and `cache: false` turns it off. A higher TTL, or a cache on a template without one, is refused. Repeating the template's own TTL changes nothing: leave `cache` out.
- Apps read a cached action as a page renders, and those reads fail once the cache is off, until the app's code changes. For a read that must stay nearly fresh, set `ttl_seconds: 1` instead.

## A request of its own (`http_action`)

```yaml
name: liveProjectLinks
description: A page of planned and started Linear projects with their external links
entity_id: Tg7pW2nKx9LcQ4vRb1ZsM
type: http_action
http_action:
  parameters:
    - { slug: first, type: integer, default: 50, min: 1, max: 50 }
    - { slug: after, type: string }
  secrets: [linear_api_key]
  request:
    method: POST
    url: https://api.linear.app/graphql
    headers:
      Authorization: "{{secrets.linear_api_key}}" # a Linear personal key takes no Bearer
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
    cache: { ttl_seconds: 300 }
serdes/meta:
  - model: Action
```

**`parameters`**, a list. Each has a `slug`, the key the app sends (a letter, then letters, digits and underscores), and a `type`: `string`, `integer`, `number`, `boolean`, `date` (`YYYY-MM-DD`), `datetime` (ISO 8601), `enum` with `values`, or `list` with `items: {type, <that type's limits>}`. Optional: `name`, `description`, `required`, `default`, `hidden` (with a `default`, a fixed value), `min` and `max` for numbers, `max_length` for strings (65536 characters without it). A list's items take any type but `boolean` and `list`; `min_items` and `max_items` bound its length, at most 100 without `max_items`. A list sends an array as a whole JSON value (a `json` body value or a `graphql` variable, e.g. `variables: { ids: "{{params.ids}}" }` with `$ids: [String!]` for an `in:` filter), and repeats the key as a whole query or form value. A template's `config` entries can't be lists. Metabase checks every value before the call, so put the service's limits here.

**`secrets` and `variables`** list every name the request reads as `{{secrets.<name>}}` or `{{variables.<name>}}` (not a GraphQL body's `variables`). A value is set once per instance and shared by the actions that name it: reuse a template's slot name, such as `linear_api_key`, and one secret serves both. A secret is sent only to the origins the user allows for it. A variable fits what differs between instances, such as an API root.

**`request`:**

- `method`, required: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`.
- `url`, required, `http` or `https`. Its scheme and host are literal or come from `{{variables.*}}`, never from a parameter: `{{variables.crm_url}}/deals/{{params.deal_id}}`.
- `headers`: a map of name to template. Names that differ only in case are refused.
- `query`: a map of name to template, added to any query string in `url`; a name in both is refused. A missing optional value drops its name.
- `body`: `{ type: json, content: <any JSON> }`, `{ type: form, content: { <name>: <template> } }`, `{ type: text, content: <template> }`, `{ type: graphql, query, variables }` (_GraphQL_), or `{ type: none }`, the default. A GET has no body. `Content-Type` follows the type unless a header sets it.
- `timeout_ms`: 1 to 30000, default 10000.
- `sign_identity: true` sends `X-Metabase-Identity`, a JWT about the viewer signed with the instance's JWT SSO secret. It needs JWT SSO. The service verifies it with the same secret, and checks that its `aud`, `htm` and `htu` claims match the request it got. Any holder of that secret can sign in to Metabase as anyone, so send it only to a service that already holds it.

### Placeholders

- `{{params.<slug>}}`: a parameter's value, its default applied.
- `{{user.id}}`, `{{user.email}}`, `{{user.first_name}}`, `{{user.last_name}}`, `{{user.groups}}`: the viewer.
- `{{variables.<name>}}`, `{{secrets.<name>}}`: the instance's values of the listed names.
- `{{request.id}}`: an idempotency key, one per submission, the same when the app resends it.
- `{{app.slug}}`, `{{app.entity_id}}`: the calling app. `{{action.entity_id}}`: the action.

Rules:

- `[[ ... ]]` is an optional block, dropped when a placeholder in it has no value. It must hold a placeholder.
- An unset variable or secret fails the call, even in an optional block. Outside one, a missing parameter fails it too, and any other missing value (a viewer's `user.last_name`) is empty.
- Values in the URL and `query` are URL-encoded, except variables and secrets before the URL's first `?`, which go in as they are, for a base URL or a secret path.
- In a `json` body or GraphQL `variables`, a string that is one placeholder alone (`"{{params.count}}"`) keeps the value's type, and a missing optional value drops its key. In longer text, a list such as `user.groups` is joined with commas.
- A value is never read as a template: a viewer who sends `{{secrets.x}}` sends that text.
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
  cache: { ttl_seconds: 300 }
```

- `result` holds the only fields that reach the app. A type alone reads the top-level field of that name; `{ path, type }` reads a path. Types: `string`, `integer`, `number`, `boolean`, `json` (any value) and `enum` with `values`. A field the response lacks is left out; without `result` the app gets `{}`.
- A path is `a.b`, `a[0]` or `a['x.y']`: no `a.0`, wildcards or filters.
- `error_message` is the path of the message the viewer sees. When it finds nothing, a short text body is shown, or "The request failed with status N".
- `failure_when` fails a success status when any condition matches: `{ path }` on a value that isn't empty (missing, null, `false`, `""`, `[]` and `{}` are empty; `0` isn't), `{ path, equals: <JSON value, not null> }`, or `{ path, absent: true }` on a missing or null value. The app gets `upstream-rejected` with the `error_message`. `[]` means none.
- A response over 2 MB fails (`upstream-response-too-large`).
- `cache: { ttl_seconds: <1 to 3600> }` keeps a success's `result` that long, shared by viewers unless the request names the user (`{{user.*}}`) or sends the identity. A failure is never kept. An app reads an action as a page renders only when it caches, so give every read a cache.
- Only a read may cache: a cache is refused with `{{request.id}}` in the request, on `PUT`, `PATCH` and `DELETE`, and on a GraphQL `mutation` or `subscription`.

### GraphQL

- `body: { type: graphql, query, variables }` sends `{"query": ..., "variables": ...}` as JSON.
- `query` is sent as written: nothing in it is a placeholder or needs a backslash, and a `{{params.x}}` in it is refused. Values go in as GraphQL variables (`$first`), filled from the body's `variables` as a `json` body is.
- An optional parameter with no value drops its variable, and GraphQL then leaves out the argument or input field that reads it: `filter: { project: { id: { eq: $projectId } } }` filters nothing without a `project_id`.
- By default a response with `errors` fails, partial `data` included, with `errors[0].message` as the message. To take partial data, set `failure_when: [{ path: data.projects, absent: true }]` (the query's root field) and add `errors: { path: errors, type: json }` to `result`. An action's own `failure_when` replaces the default, so list `{ path: errors }` in it beside other conditions.

**Check a query** without a key (optional), and size its pages for its cost, as `references/paged-reads.md` says (_Check a query_, _Cost_).

## What an import refuses

A file that breaks a rule fails its import, named: `The HTTP action "<name>" is invalid: <path>: <message>; ...`. `mb http-action generate`, and `mb http-action test --file` without the name rules, answer with the same messages before an import. Both refuse an unknown template, which an import keeps as broken; `generate` refuses a key an import would drop. Every message you can meet: `references/import-errors.md` (`mb skills get http-action --full`, or `mb skills path http-action` and read the file).

## Paged reads

Before writing an action that reads page by page, read `references/paged-reads.md`: a full load must fit the per-user and the service's limits.

## Write, import, hand over

1. Look under `collections/data_actions/` for an action that already makes the call: `grep -rl "type: http_action" collections/data_actions`.
2. Ask how to group the actions (_Who can run it_). Mint the IDs with `mb nano-id` (_The file_). For a new folder, write its file and import it alone first (steps 5 and 6).
3. Write the action, and run `mb http-action generate` on the action's file until it passes.
4. Optionally, check a GraphQL query without a key (_GraphQL_), or run the file before an import with `mb http-action test --file collections/data_actions/<folder>/<name>.yaml --params '<json>' --profile <name>`: it calls the service, so it needs its secrets (step 8), and a write writes (step 9).
5. `mb git-sync is-dirty --profile <name> --json`: export what it reports first, or the import refuses (use skill discovery for git sync). Then `git pull --ff-only` in the repository.
6. Commit the files to the branch the instance syncs, push, and run `mb git-sync import --profile <name>`. A refused file fails the import with its message: fix it, commit, push, import again. Then `is-dirty` reports nothing; if it lists files you wrote, Metabase writes them otherwise: export them and pull, or the next import refuses.
7. Check it: `mb eid --model action <entity_id> --profile <name> --json` gives its numeric ID, and `mb data-action get <id> --full --json --profile <name>` shows the definition and its `status`: `ok`, `needs-setup` with the names not set yet, or `broken`.
8. Tell the user what to set in Data Studio > Data actions, on its Secrets and Variables tabs:
   - **Secrets**: each secret the action reads that isn't set, by name, with its allowed origins, each with its scheme (`https://api.linear.app`): a template slot's is listed above; otherwise it is the origin of the URL.
   - **Variables**: each variable without a default, by name, and what it holds.
   - With `sign_identity`: JWT SSO, in the admin settings, if the action's `status` says it isn't set up.

   Never set a secret or variable yourself, and never ask for a secret in the chat.

9. Once they are set, test it with an admin's profile: `mb http-action test <entity_id> --params '<json>' --profile <name>`, or the user runs its Test tab. An app gets only the error's code and one message (`errors[0].message` for GraphQL); a test shows the whole failure, secrets masked: the request sent, the response's status and headers (Linear's `X-Complexity`) and what the app gets; `--json` adds the bodies (a GraphQL error's `extensions`). Over `--max-bytes` it cuts the response body, then the result, to a prefix marked `cut` with its full size, enough to write `result` paths; `--max-bytes 0` prints it all, in a new call. A test always calls the service, cache or not: test a write only when the user agrees, with values they chose.
10. Have the user grant read on each new folder (_Who can run it_).
11. For each app that calls it, add its `entity_id` to `allowed_actions` in `data_apps/<slug>/data_app.yaml`, one per line, sorted in byte order (as `LC_ALL=C sort` sorts), then commit, push and import:

    ```yaml
    allowed_actions:
      - 9aKt2LqWm4XzRb7NcV0pE
      - Tg7pW2nKx9LcQ4vRb1ZsM
    ```

## Who can run it

An app runs an action for a viewer only when it lists the action and one of the viewer's groups can read the action's folder, or the Data actions root for an action there. So before writing any action, ask the user how to group the actions, once for all of them, naming each and what it reads or changes. Offer **Each action in a folder of its own**, named after it, so each one's access is its own, or a rule of their own, such as the root for actions every viewer may run (it often grants All Users), a folder per audience (Sales, Support), or an existing folder (its file gives its `entity_id`). Ask about any action their rule leaves unclear. Never choose the grouping yourself: whoever reads a folder runs every action in it.

Grants aren't in git. Once the actions are imported, tell the user which groups to give read on each new folder (Data Studio > Data actions, the folder's menu, Change permissions) on every instance the app runs on, such as dev and production. Until then a new folder has the root's access; an action at the root or in an existing folder runs at once for whoever reads it. Other viewers still open the app; its Permissions tab names the groups that can't run what it lists.

## Change or remove

- Edit the file, rerun `mb http-action generate`, and import; keep its `entity_id`. A new `name` renames the action's key in each app's generated schema, and new parameters or result fields change what apps send and read: tell whoever builds the apps. Each app sees the change only after an import of its own (use skill discovery).
- To delete an action, delete its file, and its folder's file and directory if they hold nothing else, then import. The apps that list it keep opening, and no viewer can run it there: leave their `allowed_actions` as they are, but name them to the user (`grep -l <entity_id> data_apps/*/data_app.yaml`).
- Never write a secret, token or password in a file: list its name and let the user set the value.
